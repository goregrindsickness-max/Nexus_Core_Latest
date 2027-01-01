import express from 'express';
import crypto from 'crypto';
import path from 'path';
import fs from 'fs';
import { getSupabaseService } from '../lib/supabaseAdmin';
import { dataDir } from '../lib/clients';
import { requireAdmin, requireAuth } from '../middleware/auth';
import { apiMutationLimiter } from '../middleware/security';

export const adminRouter = express.Router();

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

interface AdminModerationStore {
  blacklist: AdminBlacklistRecord[];
  reports: AdminModerationReport[];
}

export const ALLOWED_BLACKLIST_TYPES = new Set<BlacklistEntityType>([
  'email',
  'handle',
  'band',
  'creator',
  'promoter',
  'label',
]);

export const ALLOWED_BAN_DURATIONS = new Set<BanDurationKey>([
  '14d',
  '30d',
  'permanent',
]);

export const MODERATION_ACTION_LABELS: Record<ModerationActionKey, string> = {
  warning: 'Warning Issued',
  ban_14d: '14-Day Ban',
  ban_30d: '30-Day Ban',
  permaban: 'Permanent Ban',
  dismiss: 'Dismissed',
  reopen: '',
};

const MODERATION_STORE_PATH = path.join(dataDir, 'admin_moderation_store.json');

function computeExpiresAt(duration: BanDurationKey): string | null {
  if (duration === '14d') {
    return new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString();
  }
  if (duration === '30d') {
    return new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
  }
  return null;
}

function normalizeBlacklistValue(type: BlacklistEntityType, raw: string): string {
  const trimmed = String(raw || '').trim().slice(0, 160);
  if (!trimmed) return '';
  if (type === 'email') return trimmed.toLowerCase();
  if (type === 'handle') {
    const clean = trimmed.toLowerCase();
    return clean.startsWith('@') ? clean : `@${clean}`;
  }
  return trimmed.toLowerCase();
}

async function loadModerationStore(): Promise<AdminModerationStore> {
  try {
    if (!fs.existsSync(MODERATION_STORE_PATH)) {
      return { blacklist: [], reports: [] };
    }
    const raw = await fs.promises.readFile(MODERATION_STORE_PATH, 'utf8');
    const parsed = JSON.parse(raw);
    return {
      blacklist: Array.isArray(parsed?.blacklist) ? parsed.blacklist : [],
      reports: Array.isArray(parsed?.reports) ? parsed.reports : [],
    };
  } catch (err) {
    console.warn('[ADMIN MODERATION STORE] Read warning:', err);
    return { blacklist: [], reports: [] };
  }
}

async function saveModerationStore(store: AdminModerationStore): Promise<void> {
  try {
    await fs.promises.mkdir(path.dirname(MODERATION_STORE_PATH), { recursive: true });
    await fs.promises.writeFile(
      MODERATION_STORE_PATH,
      JSON.stringify(
        {
          blacklist: store.blacklist.slice(0, 500),
          reports: store.reports.slice(0, 500),
        },
        null,
        2
      ),
      'utf8'
    );
  } catch (err) {
    console.warn('[ADMIN MODERATION STORE] Write warning:', err);
  }
}

function normalizeSupabaseReport(row: any): AdminModerationReport {
  return {
    id: String(row.id || crypto.randomUUID()),
    reporterId: row.reporter_id || row.reporterId || undefined,
    reportedProfileId: row.target_id || row.reportedProfileId || undefined,
    reportedProfileName:
      row.reported_profile_name ||
      row.reportedProfileName ||
      row.target_name ||
      row.target_id ||
      'Reported Account',
    targetType: row.target_type || row.targetType || 'handle',
    targetValue: row.target_value || row.targetValue || undefined,
    reason: String(row.reason || 'Policy violation'),
    details: row.details ? String(row.details) : undefined,
    status: row.status === 'resolved' ? 'resolved' : 'pending',
    resolution: row.resolution ? String(row.resolution) : undefined,
    resolutionNotes: row.resolution_notes || row.resolutionNotes || undefined,
    resolvedBy: row.resolved_by || row.resolvedBy || undefined,
    resolvedAt: row.resolved_at || row.resolvedAt || undefined,
    timestamp: row.created_at || row.timestamp || new Date().toISOString(),
  };
}

// ============================================================
// GET /api/admin/moderation/state
// ============================================================
adminRouter.get('/api/admin/moderation/state', requireAdmin, async (_req, res) => {
  try {
    const store = await loadModerationStore();
    const supabase = getSupabaseService();
    let syncedWithSupabase = false;

    const blacklistMap = new Map<string, AdminBlacklistRecord>();
    store.blacklist.forEach((rec) => {
      if (rec?.id) blacklistMap.set(rec.id, rec);
    });

    const reportMap = new Map<string, AdminModerationReport>();
    store.reports.forEach((rep) => {
      if (rep?.id) reportMap.set(rep.id, rep);
    });

    if (supabase) {
      try {
        const { data: blData, error: blErr } = await supabase
          .from('app_blacklist')
          .select('id, type, value, reason, created_at')
          .order('created_at', { ascending: false })
          .limit(200);

        if (!blErr && Array.isArray(blData)) {
          syncedWithSupabase = true;
          blData.forEach((row: any) => {
            if (!row?.id) return;
            const existing = blacklistMap.get(String(row.id));
            const rawType = String(row.type || 'email').toLowerCase() as BlacklistEntityType;
            const safeType: BlacklistEntityType = ALLOWED_BLACKLIST_TYPES.has(rawType)
              ? rawType
              : 'email';
            blacklistMap.set(String(row.id), {
              ...(existing || {}),
              id: String(row.id),
              type: safeType,
              value: String(row.value || '').toLowerCase(),
              reason: row.reason || existing?.reason || undefined,
              duration: existing?.duration || 'permanent',
              expires_at: existing?.expires_at ?? null,
              created_by: existing?.created_by,
              created_at: row.created_at || existing?.created_at || new Date().toISOString(),
            });
          });
        }
      } catch (_) {
        // Offline/quota fallback to local server store
      }

      try {
        const { data: repData, error: repErr } = await supabase
          .from('nexus_reports')
          .select('*')
          .order('created_at', { ascending: false })
          .limit(200);

        if (!repErr && Array.isArray(repData)) {
          syncedWithSupabase = true;
          repData.forEach((row: any) => {
            const normalized = normalizeSupabaseReport(row);
            const existing = reportMap.get(normalized.id);
            reportMap.set(normalized.id, {
              ...normalized,
              ...(existing && existing.status === 'resolved' ? existing : {}),
            });
          });
        }
      } catch (_) {
        // Optional table or offline fallback
      }
    }

    const blacklist = Array.from(blacklistMap.values()).sort(
      (a, b) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime()
    );
    const reports = Array.from(reportMap.values()).sort(
      (a, b) => new Date(b.timestamp || 0).getTime() - new Date(a.timestamp || 0).getTime()
    );

    if (blacklist.length !== store.blacklist.length || reports.length !== store.reports.length) {
      await saveModerationStore({ blacklist, reports });
    }

    return res.json({
      success: true,
      syncedWithSupabase,
      blacklist,
      reports,
    });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Failed to load moderation state.' });
  }
});

// ============================================================
// POST /api/admin/moderation/blacklist
// ============================================================
adminRouter.post(
  '/api/admin/moderation/blacklist',
  requireAdmin,
  apiMutationLimiter,
  async (req, res) => {
    try {
      const rawType = String(req.body?.type || 'email').trim().toLowerCase() as BlacklistEntityType;
      const type: BlacklistEntityType = ALLOWED_BLACKLIST_TYPES.has(rawType) ? rawType : 'email';
      const value = normalizeBlacklistValue(type, req.body?.value);

      if (!value || value === '@') {
        return res.status(400).json({ error: 'A valid target identifier is required.' });
      }

      const rawDuration = String(req.body?.duration || 'permanent')
        .trim()
        .toLowerCase() as BanDurationKey;
      const duration: BanDurationKey = ALLOWED_BAN_DURATIONS.has(rawDuration)
        ? rawDuration
        : 'permanent';
      const reason = String(req.body?.reason || '').trim().slice(0, 300) || undefined;

      const store = await loadModerationStore();
      const duplicate = store.blacklist.find(
        (rec) => rec.type === type && rec.value.toLowerCase() === value.toLowerCase()
      );
      if (duplicate) {
        return res.status(409).json({
          error: `${value} is already restricted under ${type}.`,
          record: duplicate,
        });
      }

      const record: AdminBlacklistRecord = {
        id: crypto.randomUUID(),
        type,
        value,
        reason,
        duration,
        expires_at: computeExpiresAt(duration),
        created_by: req.authUser?.email || req.authUser?.id || 'admin',
        created_at: new Date().toISOString(),
      };

      let syncedWithSupabase = false;
      const supabase = getSupabaseService();
      if (supabase) {
        try {
          const { data: inserted, error: insertErr } = await supabase
            .from('app_blacklist')
            .insert({
              type: record.type,
              value: record.value,
              reason: record.reason || `${duration} restriction`,
            })
            .select('id, created_at')
            .single();

          if (!insertErr && inserted?.id) {
            record.id = String(inserted.id);
            if (inserted.created_at) record.created_at = inserted.created_at;
            syncedWithSupabase = true;
          }
        } catch (_) {
          // Offline / quota fallback — still persisted in server store
        }
      }

      store.blacklist = [record, ...store.blacklist];
      await saveModerationStore(store);

      return res.status(201).json({
        success: true,
        syncedWithSupabase,
        record,
      });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Failed to add restriction.' });
    }
  }
);

// ============================================================
// DELETE /api/admin/moderation/blacklist/:id
// ============================================================
adminRouter.delete(
  '/api/admin/moderation/blacklist/:id',
  requireAdmin,
  apiMutationLimiter,
  async (req, res) => {
    try {
      const id = String(req.params?.id || '').trim();
      if (!id) {
        return res.status(400).json({ error: 'Restriction ID is required.' });
      }

      const store = await loadModerationStore();
      const removed = store.blacklist.find((rec) => rec.id === id);
      store.blacklist = store.blacklist.filter((rec) => rec.id !== id);
      await saveModerationStore(store);

      let syncedWithSupabase = false;
      const supabase = getSupabaseService();
      if (supabase) {
        try {
          const { error } = await supabase.from('app_blacklist').delete().eq('id', id);
          if (!error) syncedWithSupabase = true;
        } catch (_) {
          // Offline fallback
        }
      }

      return res.json({
        success: true,
        syncedWithSupabase,
        id,
        removed: removed || null,
      });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Failed to remove restriction.' });
    }
  }
);

// ============================================================
// PATCH /api/admin/moderation/reports/:id
// ============================================================
adminRouter.patch(
  '/api/admin/moderation/reports/:id',
  requireAdmin,
  apiMutationLimiter,
  async (req, res) => {
    try {
      const id = String(req.params?.id || '').trim();
      const action = String(req.body?.action || '').trim().toLowerCase() as ModerationActionKey;

      if (!id || !(action in MODERATION_ACTION_LABELS)) {
        return res.status(400).json({ error: 'Valid report ID and moderation action are required.' });
      }

      const notes = String(req.body?.notes || '').trim().slice(0, 300) || undefined;
      const alsoBlacklist = Boolean(req.body?.alsoBlacklist);
      const rawTargetType = String(req.body?.targetType || 'handle')
        .trim()
        .toLowerCase() as BlacklistEntityType;
      const targetType: BlacklistEntityType = ALLOWED_BLACKLIST_TYPES.has(rawTargetType)
        ? rawTargetType
        : 'handle';
      const fallbackName = String(req.body?.reportedProfileName || '').trim().slice(0, 160);

      const store = await loadModerationStore();
      const isReopen = action === 'reopen';
      const resolution = isReopen ? undefined : MODERATION_ACTION_LABELS[action];
      const nextStatus: 'pending' | 'resolved' = isReopen ? 'pending' : 'resolved';
      const nowIso = new Date().toISOString();
      const actor = req.authUser?.email || req.authUser?.id || 'admin';

      let updatedReport: AdminModerationReport | null = null;
      const idx = store.reports.findIndex((r) => r.id === id);

      if (idx >= 0) {
        updatedReport = {
          ...store.reports[idx],
          status: nextStatus,
          resolution,
          resolutionNotes: isReopen ? undefined : notes || store.reports[idx].resolutionNotes,
          resolvedBy: isReopen ? undefined : actor,
          resolvedAt: isReopen ? undefined : nowIso,
        };
        store.reports[idx] = updatedReport;
      } else {
        updatedReport = {
          id,
          reportedProfileName: fallbackName || 'Reported Account',
          reason: String(req.body?.reason || 'Moderation review').slice(0, 300),
          status: nextStatus,
          resolution,
          resolutionNotes: isReopen ? undefined : notes,
          resolvedBy: isReopen ? undefined : actor,
          resolvedAt: isReopen ? undefined : nowIso,
          timestamp: String(req.body?.timestamp || nowIso),
        };
        store.reports = [updatedReport, ...store.reports];
      }

      let createdBlacklistRecord: AdminBlacklistRecord | null = null;
      const isBanAction = action === 'ban_14d' || action === 'ban_30d' || action === 'permaban';
      if (alsoBlacklist && isBanAction) {
        const rawTarget = String(
          req.body?.targetValue || updatedReport.targetValue || updatedReport.reportedProfileName || ''
        );
        const normalizedTarget = normalizeBlacklistValue(targetType, rawTarget);
        if (normalizedTarget && normalizedTarget !== '@') {
          const duration: BanDurationKey =
            action === 'ban_14d' ? '14d' : action === 'ban_30d' ? '30d' : 'permanent';
          const alreadyExists = store.blacklist.find(
            (rec) => rec.type === targetType && rec.value.toLowerCase() === normalizedTarget.toLowerCase()
          );
          if (!alreadyExists) {
            createdBlacklistRecord = {
              id: crypto.randomUUID(),
              type: targetType,
              value: normalizedTarget,
              reason: notes || `${resolution}: ${updatedReport.reason}`.slice(0, 300),
              duration,
              expires_at: computeExpiresAt(duration),
              created_by: actor,
              created_at: nowIso,
            };
            store.blacklist = [createdBlacklistRecord, ...store.blacklist];
          }
        }
      }

      let syncedWithSupabase = false;
      const supabase = getSupabaseService();
      if (supabase) {
        try {
          const { error: repErr } = await supabase
            .from('nexus_reports')
            .update({
              status: nextStatus,
              resolution: resolution || null,
            })
            .eq('id', id);
          if (!repErr) syncedWithSupabase = true;
        } catch (_) {}

        if (createdBlacklistRecord) {
          try {
            const { data: blInserted, error: blErr } = await supabase
              .from('app_blacklist')
              .insert({
                type: createdBlacklistRecord.type,
                value: createdBlacklistRecord.value,
                reason: createdBlacklistRecord.reason || resolution,
              })
              .select('id, created_at')
              .single();
            if (!blErr && blInserted?.id) {
              createdBlacklistRecord.id = String(blInserted.id);
              syncedWithSupabase = true;
            }
          } catch (_) {}
        }
      }

      await saveModerationStore(store);

      return res.json({
        success: true,
        syncedWithSupabase,
        report: updatedReport,
        blacklistRecord: createdBlacklistRecord,
      });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Failed to update report.' });
    }
  }
);

// ============================================================
// POST /api/moderation/reports (Authenticated user report intake)
// ============================================================
adminRouter.post(
  '/api/moderation/reports',
  requireAuth,
  apiMutationLimiter,
  async (req, res) => {
    try {
      const reason = String(req.body?.reason || '').trim().slice(0, 300);
      const reportedProfileName = String(
        req.body?.reportedProfileName || req.body?.targetName || 'Reported Account'
      )
        .trim()
        .slice(0, 160);

      if (!reason) {
        return res.status(400).json({ error: 'Report reason is required.' });
      }

      const report: AdminModerationReport = {
        id: String(req.body?.id || crypto.randomUUID()),
        reporterId: req.authUser?.id,
        reportedProfileId: req.body?.reportedProfileId
          ? String(req.body.reportedProfileId).slice(0, 120)
          : undefined,
        reportedProfileName,
        targetType: String(req.body?.targetType || 'handle').slice(0, 40),
        targetValue: req.body?.targetValue
          ? String(req.body.targetValue).slice(0, 160)
          : undefined,
        reason,
        details: req.body?.details ? String(req.body.details).slice(0, 1000) : undefined,
        status: 'pending',
        timestamp: new Date().toISOString(),
      };

      const store = await loadModerationStore();
      store.reports = [report, ...store.reports.filter((r) => r.id !== report.id)];
      await saveModerationStore(store);

      return res.status(201).json({ success: true, report });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Failed to submit report.' });
    }
  }
);

const ALLOWED_BAND_IDENTITY_PATCH_KEYS = new Set([
  'name',
  'band_name',
  'custom_slug',
  'handle',
  'slug',
  'owner_id',
  'creator_id',
]);

export function applyAllowedBandIdentityPatch(
  proposedChanges: Record<string, any> | null | undefined
): Record<string, string> {
  const safePatch: Record<string, string> = {};
  if (!proposedChanges || typeof proposedChanges !== 'object') return safePatch;
  for (const [key, value] of Object.entries(proposedChanges)) {
    if (!ALLOWED_BAND_IDENTITY_PATCH_KEYS.has(key)) continue;
    if (value === null || value === undefined) continue;
    const trimmed = String(value).trim();
    if (!trimmed) continue;
    if (key === 'custom_slug' || key === 'handle' || key === 'slug') {
      safePatch[key] = trimmed.replace(/^@+/, '').toLowerCase().slice(0, 100);
    } else if (key === 'name' || key === 'band_name') {
      safePatch[key] = trimmed.slice(0, 140);
    } else {
      safePatch[key] = trimmed.slice(0, 120);
    }
  }
  return safePatch;
}

// ============================================================
// GET /api/admin/band-identity-changes (Admin-only queue read)
// ============================================================
adminRouter.get('/api/admin/band-identity-changes', requireAdmin, async (req, res) => {
  try {
    const supabase = getSupabaseService();
    if (!supabase) {
      return res.json({ changes: [], warning: 'Supabase service client unavailable.' });
    }
    const statusFilter = String(req.query?.status || 'pending').trim().toLowerCase();
    let query = supabase
      .from('pending_band_identity_changes')
      .select('id, band_id, submitted_by, proposed_changes, reason, status, reviewed_by, reviewed_at, created_at')
      .order('created_at', { ascending: false })
      .limit(100);
    if (['pending', 'approved', 'rejected'].includes(statusFilter)) {
      query = query.eq('status', statusFilter);
    }
    const { data, error } = await query;
    if (error) {
      const msg = String(error.message || '').toLowerCase();
      if (msg.includes('pending_band_identity_changes') && msg.includes('does not exist')) {
        return res.json({ changes: [], migrationMissing: true });
      }
      return res.status(500).json({ error: error.message || 'Failed to load pending changes.' });
    }
    return res.json({ changes: Array.isArray(data) ? data : [] });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Failed to load pending changes.' });
  }
});

// ============================================================
// POST /api/admin/band-identity-changes/:id/review (Admin-only)
// ============================================================
adminRouter.post(
  '/api/admin/band-identity-changes/:id/review',
  requireAdmin,
  apiMutationLimiter,
  async (req, res) => {
    try {
      const id = String(req.params.id || '').trim();
      const decision = String(req.body?.decision || '').trim().toLowerCase();
      const reason = req.body?.reason ? String(req.body.reason).trim().slice(0, 500) : null;

      if (!id) {
        return res.status(400).json({ error: 'Change request ID is required.' });
      }
      if (decision !== 'approved' && decision !== 'rejected') {
        return res.status(400).json({ error: 'Decision must be "approved" or "rejected".' });
      }

      const supabase = getSupabaseService();
      if (!supabase) {
        return res.status(503).json({ error: 'Supabase service client unavailable.' });
      }

      const { data: existing, error: fetchErr } = await supabase
        .from('pending_band_identity_changes')
        .select('id, band_id, submitted_by, proposed_changes, reason, status, reviewed_by, reviewed_at, created_at')
        .eq('id', id)
        .single();

      if (fetchErr || !existing) {
        return res.status(404).json({ error: 'Pending band identity change not found.' });
      }
      if (existing.status !== 'pending') {
        return res.status(409).json({ error: `Change request is already ${existing.status}.` });
      }

      if (decision === 'approved') {
        const bandPatch = applyAllowedBandIdentityPatch(existing.proposed_changes);
        if (Object.keys(bandPatch).length === 0) {
          return res.status(400).json({ error: 'No valid identity fields found to apply.' });
        }
        const { error: bandErr } = await supabase
          .from('bands')
          .update(bandPatch)
          .eq('id', existing.band_id);
        if (bandErr) {
          return res.status(500).json({ error: bandErr.message || 'Failed to apply approved band changes.' });
        }
      }

      const reviewedBy = req.authUser?.id || null;
      const reviewedAt = new Date().toISOString();
      const updatePayload: Record<string, any> = {
        status: decision,
        reviewed_by: reviewedBy,
        reviewed_at: reviewedAt,
      };
      if (reason !== null) {
        updatePayload.reason = reason;
      }

      const { data: updated, error: updErr } = await supabase
        .from('pending_band_identity_changes')
        .update(updatePayload)
        .eq('id', id)
        .select('id, band_id, submitted_by, proposed_changes, reason, status, reviewed_by, reviewed_at, created_at')
        .single();

      if (updErr) {
        return res.status(500).json({ error: updErr.message || 'Failed to update change request status.' });
      }

      return res.json({ success: true, record: updated });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Failed to review pending band identity change.' });
    }
  }
);

