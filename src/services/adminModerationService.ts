import { authFetch } from '../utils/apiConfig';

export type BlacklistEntityType =
  | 'email'
  | 'handle'
  | 'band'
  | 'creator'
  | 'promoter'
  | 'label';

export type BanDurationKey = '14d' | '30d' | 'permanent';

export type ModerationActionKey =
  | 'warning'
  | 'ban_14d'
  | 'ban_30d'
  | 'permaban'
  | 'dismiss'
  | 'reopen';

export interface AdminBlacklistRecord {
  id: string;
  type: BlacklistEntityType;
  value: string;
  reason?: string;
  duration?: BanDurationKey;
  expires_at?: string | null;
  created_by?: string;
  created_at: string;
}

export interface AdminModerationReport {
  id: string;
  reporterId?: string;
  reportedProfileId?: string;
  reportedProfileName: string;
  targetType?: string;
  targetValue?: string;
  reason: string;
  details?: string;
  status: 'pending' | 'resolved';
  resolution?: string;
  resolutionNotes?: string;
  resolvedBy?: string;
  resolvedAt?: string;
  timestamp: string;
}

export type ModerationSyncSource = 'server-supabase' | 'server-local' | 'offline-local';

export const LOCAL_BLACKLIST_STORAGE_KEY = 'nexus_admin_blacklist_v2';
export const LOCAL_REPORTS_STORAGE_KEY = 'nexus_admin_reports_v2';

export const BLACKLIST_TYPE_OPTIONS: {
  value: BlacklistEntityType;
  label: string;
  placeholder: string;
}[] = [
  { value: 'email', label: 'Email Address', placeholder: 'target@domain.com' },
  { value: 'handle', label: 'Account Handle', placeholder: '@username' },
  { value: 'band', label: 'Band Account', placeholder: 'Band name or slug' },
  { value: 'creator', label: 'Creative / Creator', placeholder: '@creatorhandle' },
  { value: 'promoter', label: 'Promoter / Venue', placeholder: 'Venue or promoter name' },
  { value: 'label', label: 'Record Label', placeholder: 'Label name' },
];

export const BAN_DURATION_OPTIONS: { value: BanDurationKey; label: string }[] = [
  { value: 'permanent', label: 'Permanent' },
  { value: '30d', label: '30 Days' },
  { value: '14d', label: '14 Days' },
];

export const MODERATION_ACTION_LABELS: Record<ModerationActionKey, string> = {
  warning: 'Warning Issued',
  ban_14d: '14-Day Ban',
  ban_30d: '30-Day Ban',
  permaban: 'Permanent Ban',
  dismiss: 'Dismissed',
  reopen: '',
};

export function normalizeRestrictionTarget(type: BlacklistEntityType, raw: string): string {
  const trimmed = String(raw || '').trim().slice(0, 160);
  if (!trimmed) return '';
  if (type === 'email') return trimmed.toLowerCase();
  if (type === 'handle') {
    const lower = trimmed.toLowerCase();
    return lower.startsWith('@') ? lower : `@${lower}`;
  }
  return trimmed.toLowerCase();
}

export function computeBanExpiryIso(duration: BanDurationKey): string | null {
  if (duration === '14d') {
    return new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString();
  }
  if (duration === '30d') {
    return new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
  }
  return null;
}

export function isRecordExpired(record: AdminBlacklistRecord, nowMs = Date.now()): boolean {
  if (!record.expires_at) return false;
  const exp = new Date(record.expires_at).getTime();
  return Number.isFinite(exp) && exp < nowMs;
}

export function isBlacklistTargetMatched(
  records: AdminBlacklistRecord[],
  candidate: { email?: string; handle?: string; name?: string }
): AdminBlacklistRecord | null {
  const nowMs = Date.now();
  const cleanEmail = String(candidate.email || '').trim().toLowerCase();
  const rawHandle = String(candidate.handle || '').trim().toLowerCase();
  const cleanHandle = rawHandle ? (rawHandle.startsWith('@') ? rawHandle : `@${rawHandle}`) : '';
  const cleanName = String(candidate.name || '').trim().toLowerCase();

  for (const rec of records) {
    if (!rec?.value || isRecordExpired(rec, nowMs)) continue;
    const val = rec.value.trim().toLowerCase();
    if (rec.type === 'email' && cleanEmail && val === cleanEmail) return rec;
    if (rec.type === 'handle' && cleanHandle && val === cleanHandle) return rec;
    if (
      (rec.type === 'band' || rec.type === 'creator' || rec.type === 'promoter' || rec.type === 'label') &&
      cleanName &&
      val === cleanName
    ) {
      return rec;
    }
  }
  return null;
}

function safeReadStorage<T>(key: string, fallback: T): T {
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function safeWriteStorage(key: string, value: unknown): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore quota errors
  }
}

function collectLocalUserSubmittedReports(): AdminModerationReport[] {
  if (typeof window === 'undefined') return [];
  const collected: AdminModerationReport[] = [];
  try {
    for (let i = 0; i < localStorage.length; i += 1) {
      const k = localStorage.key(i);
      if (!k || !k.startsWith('nexus_user_reports_')) continue;
      const parsed = JSON.parse(localStorage.getItem(k) || '[]');
      if (!Array.isArray(parsed)) continue;
      parsed.forEach((item: any) => {
        if (!item?.id) return;
        collected.push({
          id: String(item.id),
          reporterId: item.reporter_id || item.reporterId,
          reportedProfileId: item.reportedProfileId || item.targetId || item.postId,
          reportedProfileName:
            item.reportedProfileName || item.targetName || item.authorName || 'Reported Account',
          targetType: item.targetType || 'handle',
          targetValue: item.targetValue || item.reportedProfileHandle,
          reason: String(item.reason || 'Policy violation'),
          details: item.details ? String(item.details) : undefined,
          status: item.status === 'resolved' ? 'resolved' : 'pending',
          resolution: item.resolution,
          timestamp: item.timestamp || item.submittedAt || new Date().toISOString(),
        });
      });
    }
  } catch {
    // ignore storage read issues
  }
  return collected;
}

export function loadLocalModerationSnapshot(): {
  blacklist: AdminBlacklistRecord[];
  reports: AdminModerationReport[];
} {
  const blacklist = safeReadStorage<AdminBlacklistRecord[]>(LOCAL_BLACKLIST_STORAGE_KEY, []);
  const storedReports = safeReadStorage<AdminModerationReport[]>(LOCAL_REPORTS_STORAGE_KEY, []);
  const submittedReports = collectLocalUserSubmittedReports();

  const reportMap = new Map<string, AdminModerationReport>();
  submittedReports.forEach((r) => reportMap.set(r.id, r));
  storedReports.forEach((r) => reportMap.set(r.id, r));

  const reports = Array.from(reportMap.values()).sort(
    (a, b) => new Date(b.timestamp || 0).getTime() - new Date(a.timestamp || 0).getTime()
  );

  return { blacklist, reports };
}

export function saveLocalModerationSnapshot(params: {
  blacklist?: AdminBlacklistRecord[];
  reports?: AdminModerationReport[];
}): void {
  if (params.blacklist) {
    safeWriteStorage(LOCAL_BLACKLIST_STORAGE_KEY, params.blacklist);
  }
  if (params.reports) {
    safeWriteStorage(LOCAL_REPORTS_STORAGE_KEY, params.reports);
  }
}

function mergeBlacklist(
  primary: AdminBlacklistRecord[],
  secondary: AdminBlacklistRecord[]
): AdminBlacklistRecord[] {
  const map = new Map<string, AdminBlacklistRecord>();
  secondary.forEach((r) => {
    if (r?.id) map.set(r.id, r);
  });
  primary.forEach((r) => {
    if (r?.id) map.set(r.id, r);
  });
  return Array.from(map.values()).sort(
    (a, b) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime()
  );
}

function mergeReports(
  primary: AdminModerationReport[],
  secondary: AdminModerationReport[]
): AdminModerationReport[] {
  const map = new Map<string, AdminModerationReport>();
  secondary.forEach((r) => {
    if (r?.id) map.set(r.id, r);
  });
  primary.forEach((r) => {
    if (r?.id) map.set(r.id, r);
  });
  return Array.from(map.values()).sort(
    (a, b) => new Date(b.timestamp || 0).getTime() - new Date(a.timestamp || 0).getTime()
  );
}

export async function fetchAdminModerationState(options?: {
  offlineReadOnly?: boolean;
  existingBlacklist?: AdminBlacklistRecord[];
  existingReports?: AdminModerationReport[];
}): Promise<{
  blacklist: AdminBlacklistRecord[];
  reports: AdminModerationReport[];
  source: ModerationSyncSource;
  notice?: string;
}> {
  const local = loadLocalModerationSnapshot();
  const baseBlacklist = mergeBlacklist(options?.existingBlacklist || [], local.blacklist);
  const baseReports = mergeReports(options?.existingReports || [], local.reports);

  if (options?.offlineReadOnly) {
    saveLocalModerationSnapshot({ blacklist: baseBlacklist, reports: baseReports });
    return {
      blacklist: baseBlacklist,
      reports: baseReports,
      source: 'offline-local',
      notice: 'Offline dev mode active — showing local moderation registry.',
    };
  }

  try {
    const res = await authFetch('/api/admin/moderation/state', { method: 'GET' });
    if (res.ok) {
      const json = await res.json();
      const serverBlacklist = Array.isArray(json?.blacklist) ? json.blacklist : [];
      const serverReports = Array.isArray(json?.reports) ? json.reports : [];
      const mergedBlacklist = mergeBlacklist(serverBlacklist, baseBlacklist);
      const mergedReports = mergeReports(serverReports, baseReports);
      saveLocalModerationSnapshot({ blacklist: mergedBlacklist, reports: mergedReports });
      return {
        blacklist: mergedBlacklist,
        reports: mergedReports,
        source: json?.syncedWithSupabase ? 'server-supabase' : 'server-local',
      };
    }

    if (res.status === 401 || res.status === 403) {
      return {
        blacklist: baseBlacklist,
        reports: baseReports,
        source: 'offline-local',
        notice: 'Server session not active — viewing local admin cache.',
      };
    }
  } catch {
    // Offline fallback
  }

  return {
    blacklist: baseBlacklist,
    reports: baseReports,
    source: 'offline-local',
    notice: 'Backend unreachable — viewing local moderation cache.',
  };
}

export async function createAdminBlacklistEntry(params: {
  type: BlacklistEntityType;
  value: string;
  reason?: string;
  duration: BanDurationKey;
  actorEmail?: string;
  offlineReadOnly?: boolean;
  currentRecords: AdminBlacklistRecord[];
}): Promise<{
  record?: AdminBlacklistRecord;
  records: AdminBlacklistRecord[];
  source: ModerationSyncSource;
  error?: string;
}> {
  const normalizedValue = normalizeRestrictionTarget(params.type, params.value);
  if (!normalizedValue || normalizedValue === '@') {
    return {
      records: params.currentRecords,
      source: 'offline-local',
      error: 'Enter a valid email, handle, or account name.',
    };
  }

  const duplicate = params.currentRecords.find(
    (r) => r.type === params.type && r.value.toLowerCase() === normalizedValue.toLowerCase()
  );
  if (duplicate) {
    return {
      records: params.currentRecords,
      source: 'offline-local',
      error: `${normalizedValue} is already restricted.`,
    };
  }

  if (!params.offlineReadOnly) {
    try {
      const res = await authFetch('/api/admin/moderation/blacklist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: params.type,
          value: normalizedValue,
          reason: params.reason?.trim() || undefined,
          duration: params.duration,
        }),
      });
      if (res.ok) {
        const json = await res.json();
        const created: AdminBlacklistRecord = json.record;
        const nextRecords = [created, ...params.currentRecords.filter((r) => r.id !== created.id)];
        saveLocalModerationSnapshot({ blacklist: nextRecords });
        return {
          record: created,
          records: nextRecords,
          source: json?.syncedWithSupabase ? 'server-supabase' : 'server-local',
        };
      }
      if (res.status === 400 || res.status === 409) {
        const errJson = await res.json().catch(() => ({}));
        return {
          records: params.currentRecords,
          source: 'server-local',
          error: errJson?.error || 'Could not add restriction.',
        };
      }
    } catch {
      // fall through to offline local save
    }
  }

  const localRecord: AdminBlacklistRecord = {
    id:
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `bl_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    type: params.type,
    value: normalizedValue,
    reason: params.reason?.trim() || undefined,
    duration: params.duration,
    expires_at: computeBanExpiryIso(params.duration),
    created_by: params.actorEmail || 'admin',
    created_at: new Date().toISOString(),
  };
  const nextRecords = [localRecord, ...params.currentRecords];
  saveLocalModerationSnapshot({ blacklist: nextRecords });
  return {
    record: localRecord,
    records: nextRecords,
    source: 'offline-local',
  };
}

export async function removeAdminBlacklistEntry(params: {
  id: string;
  offlineReadOnly?: boolean;
  currentRecords: AdminBlacklistRecord[];
}): Promise<{
  records: AdminBlacklistRecord[];
  source: ModerationSyncSource;
}> {
  let source: ModerationSyncSource = 'offline-local';

  if (!params.offlineReadOnly) {
    try {
      const res = await authFetch(
        `/api/admin/moderation/blacklist/${encodeURIComponent(params.id)}`,
        { method: 'DELETE' }
      );
      if (res.ok) {
        const json = await res.json().catch(() => ({}));
        source = json?.syncedWithSupabase ? 'server-supabase' : 'server-local';
      }
    } catch {
      // offline fallback
    }
  }

  const nextRecords = params.currentRecords.filter((r) => r.id !== params.id);
  saveLocalModerationSnapshot({ blacklist: nextRecords });
  return { records: nextRecords, source };
}

export async function resolveAdminModerationReport(params: {
  report: AdminModerationReport;
  action: ModerationActionKey;
  notes?: string;
  alsoBlacklist?: boolean;
  targetType?: BlacklistEntityType;
  targetValue?: string;
  actorEmail?: string;
  offlineReadOnly?: boolean;
  currentReports: AdminModerationReport[];
  currentBlacklist: AdminBlacklistRecord[];
}): Promise<{
  reports: AdminModerationReport[];
  blacklist: AdminBlacklistRecord[];
  source: ModerationSyncSource;
  blacklistAdded: boolean;
}> {
  const isReopen = params.action === 'reopen';
  const resolution = isReopen ? undefined : MODERATION_ACTION_LABELS[params.action];
  const nextStatus: 'pending' | 'resolved' = isReopen ? 'pending' : 'resolved';
  const nowIso = new Date().toISOString();

  if (!params.offlineReadOnly) {
    try {
      const res = await authFetch(
        `/api/admin/moderation/reports/${encodeURIComponent(params.report.id)}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: params.action,
            notes: params.notes?.trim() || undefined,
            alsoBlacklist: Boolean(params.alsoBlacklist),
            targetType: params.targetType || 'handle',
            targetValue: params.targetValue || params.report.targetValue || params.report.reportedProfileName,
            reportedProfileName: params.report.reportedProfileName,
            reason: params.report.reason,
            timestamp: params.report.timestamp,
          }),
        }
      );
      if (res.ok) {
        const json = await res.json();
        const updatedReport: AdminModerationReport = json.report;
        const nextReports = params.currentReports.map((r) =>
          r.id === updatedReport.id ? updatedReport : r
        );
        let nextBlacklist = params.currentBlacklist;
        let blacklistAdded = false;
        if (json.blacklistRecord) {
          blacklistAdded = true;
          nextBlacklist = [
            json.blacklistRecord,
            ...params.currentBlacklist.filter((b) => b.id !== json.blacklistRecord.id),
          ];
        }
        saveLocalModerationSnapshot({ blacklist: nextBlacklist, reports: nextReports });
        return {
          reports: nextReports,
          blacklist: nextBlacklist,
          source: json?.syncedWithSupabase ? 'server-supabase' : 'server-local',
          blacklistAdded,
        };
      }
    } catch {
      // offline fallback
    }
  }

  const nextReports = params.currentReports.map((r) =>
    r.id === params.report.id
      ? {
          ...r,
          status: nextStatus,
          resolution,
          resolutionNotes: isReopen ? undefined : params.notes?.trim() || r.resolutionNotes,
          resolvedBy: isReopen ? undefined : params.actorEmail || 'admin',
          resolvedAt: isReopen ? undefined : nowIso,
        }
      : r
  );

  let nextBlacklist = params.currentBlacklist;
  let blacklistAdded = false;
  const isBanAction =
    params.action === 'ban_14d' || params.action === 'ban_30d' || params.action === 'permaban';
  if (params.alsoBlacklist && isBanAction) {
    const type: BlacklistEntityType = params.targetType || 'handle';
    const rawVal = params.targetValue || params.report.targetValue || params.report.reportedProfileName;
    const normalized = normalizeRestrictionTarget(type, rawVal);
    const exists = params.currentBlacklist.some(
      (b) => b.type === type && b.value.toLowerCase() === normalized.toLowerCase()
    );
    if (normalized && normalized !== '@' && !exists) {
      const duration: BanDurationKey =
        params.action === 'ban_14d' ? '14d' : params.action === 'ban_30d' ? '30d' : 'permanent';
      const newRec: AdminBlacklistRecord = {
        id:
          typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
            ? crypto.randomUUID()
            : `bl_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        type,
        value: normalized,
        reason: params.notes?.trim() || `${resolution}: ${params.report.reason}`,
        duration,
        expires_at: computeBanExpiryIso(duration),
        created_by: params.actorEmail || 'admin',
        created_at: nowIso,
      };
      nextBlacklist = [newRec, ...params.currentBlacklist];
      blacklistAdded = true;
    }
  }

  saveLocalModerationSnapshot({ blacklist: nextBlacklist, reports: nextReports });
  return {
    reports: nextReports,
    blacklist: nextBlacklist,
    source: 'offline-local',
    blacklistAdded,
  };
}
