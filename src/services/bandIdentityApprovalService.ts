export const APPROVAL_GATED_IDENTITY_FIELDS = [
  'name',
  'band_name',
  'custom_slug',
  'handle',
  'slug',
  'owner_id',
  'creator_id',
] as const;

export type ApprovalGatedIdentityField = (typeof APPROVAL_GATED_IDENTITY_FIELDS)[number];

export const INSTANT_LIVE_IDENTITY_FIELDS = [
  'bio',
  'city',
  'state_province',
  'country',
  'homebase',
  'founded_year',
  'scene_category',
  'booking_email',
  'booking_phone',
  'featured_youtube_url',
  'streaming_url',
  'tech_rider_url',
  'tech_rider_json',
  'tour_vehicle',
  'metal_archives_url',
  'spotify',
  'spotify_url',
  'bandcamp',
  'bandcamp_url',
  'micro_genres',
  'genre_tags',
  'cover_url',
  'logo_url',
  'avatar_url',
  'banner_url',
  'update_ticker',
  'lineup',
  'is_verified',
  'verification_platform',
] as const;

export type PendingBandIdentityStatus = 'pending' | 'approved' | 'rejected';

export interface PendingBandIdentityChange {
  id: string;
  band_id: string;
  submitted_by: string;
  proposed_changes: Record<string, any>;
  reason: string | null;
  status: PendingBandIdentityStatus;
  reviewed_by: string | null;
  reviewed_at: string | null;
  created_at: string;
}

const GATED_FIELD_SET = new Set<string>(APPROVAL_GATED_IDENTITY_FIELDS);

export const GATED_FIELD_LABELS: Record<string, string> = {
  name: 'Band Name',
  band_name: 'Band Name',
  custom_slug: 'Handle / URL Slug',
  handle: 'Handle / URL Slug',
  slug: 'Handle / URL Slug',
  owner_id: 'Ownership Transfer',
  creator_id: 'Ownership Transfer',
};

function normalizeComparableString(val: any): string {
  return String(val ?? '').trim();
}

function normalizeSlugComparable(val: any): string {
  return String(val ?? '').replace(/^@+/, '').trim().toLowerCase();
}

export function classifyBandIdentityChanges(
  currentBand: Record<string, any> | null | undefined,
  proposedPatch: Record<string, any>
): {
  instantLivePatch: Record<string, any>;
  gatedPatch: Record<string, any>;
  gatedFieldKeys: string[];
  hasInstantLiveChanges: boolean;
  hasGatedChanges: boolean;
} {
  const current = currentBand || {};
  const instantLivePatch: Record<string, any> = {};
  const gatedPatch: Record<string, any> = {};
  const gatedFieldKeys: string[] = [];

  for (const [key, nextVal] of Object.entries(proposedPatch || {})) {
    if (nextVal === undefined) continue;

    if (GATED_FIELD_SET.has(key)) {
      let changed = false;
      if (key === 'name' || key === 'band_name') {
        const currentName = normalizeComparableString(current.name ?? current.band_name);
        const nextName = normalizeComparableString(nextVal);
        changed = Boolean(nextName) && nextName !== currentName;
      } else if (key === 'custom_slug' || key === 'handle' || key === 'slug') {
        const currentSlug = normalizeSlugComparable(
          current.custom_slug ?? current.handle ?? current.slug
        );
        const nextSlug = normalizeSlugComparable(nextVal);
        changed = nextSlug !== currentSlug;
      } else {
        const currentOwner = normalizeComparableString(current[key]);
        const nextOwner = normalizeComparableString(nextVal);
        changed = Boolean(nextOwner) && nextOwner !== currentOwner;
      }

      if (changed) {
        gatedPatch[key] =
          key === 'custom_slug' || key === 'handle' || key === 'slug'
            ? String(nextVal).replace(/^@+/, '').trim().toLowerCase()
            : String(nextVal).trim();
        gatedFieldKeys.push(key);
      }
    } else {
      instantLivePatch[key] = nextVal;
    }
  }

  return {
    instantLivePatch,
    gatedPatch,
    gatedFieldKeys,
    hasInstantLiveChanges: Object.keys(instantLivePatch).length > 0,
    hasGatedChanges: gatedFieldKeys.length > 0,
  };
}

function canonicalGatedFieldGroup(fieldKey: string): string {
  if (fieldKey === 'name' || fieldKey === 'band_name') return 'band_name';
  if (fieldKey === 'custom_slug' || fieldKey === 'handle' || fieldKey === 'slug') return 'slug';
  if (fieldKey === 'owner_id' || fieldKey === 'creator_id') return 'ownership';
  return fieldKey;
}

export function findConflictingPendingFields(
  existingPendingRows: PendingBandIdentityChange[],
  proposedGatedPatch: Record<string, any>
): string[] {
  const proposedKeys = Object.keys(proposedGatedPatch || {});
  if (proposedKeys.length === 0) return [];

  const pendingGroups = new Set<string>();
  for (const row of existingPendingRows || []) {
    if (row?.status !== 'pending') continue;
    const changes = row?.proposed_changes;
    if (!changes || typeof changes !== 'object') continue;
    for (const k of Object.keys(changes)) {
      if (GATED_FIELD_SET.has(k)) {
        pendingGroups.add(canonicalGatedFieldGroup(k));
      }
    }
  }

  const conflicts = new Set<string>();
  for (const key of proposedKeys) {
    const group = canonicalGatedFieldGroup(key);
    if (pendingGroups.has(group)) {
      conflicts.add(group);
    }
  }
  return Array.from(conflicts);
}

export function formatPendingFieldLabels(fields: string[]): string[] {
  const labels = new Set<string>();
  for (const key of fields || []) {
    if (key === 'band_name' || key === 'name') labels.add('Band Name');
    else if (key === 'slug' || key === 'custom_slug' || key === 'handle')
      labels.add('Handle / URL Slug');
    else if (key === 'ownership' || key === 'owner_id' || key === 'creator_id')
      labels.add('Ownership Transfer');
    else if (GATED_FIELD_LABELS[key]) labels.add(GATED_FIELD_LABELS[key]);
  }
  return Array.from(labels);
}

export function normalizePendingBandChange(row: any): PendingBandIdentityChange {
  const rawStatus = String(row?.status || 'pending').toLowerCase();
  const status: PendingBandIdentityStatus =
    rawStatus === 'approved' || rawStatus === 'rejected' ? rawStatus : 'pending';
  return {
    id: String(row?.id || ''),
    band_id: String(row?.band_id || ''),
    submitted_by: String(row?.submitted_by || ''),
    proposed_changes:
      row?.proposed_changes && typeof row.proposed_changes === 'object'
        ? row.proposed_changes
        : {},
    reason: row?.reason ? String(row.reason) : null,
    status,
    reviewed_by: row?.reviewed_by ? String(row.reviewed_by) : null,
    reviewed_at: row?.reviewed_at ? String(row.reviewed_at) : null,
    created_at: String(row?.created_at || new Date().toISOString()),
  };
}

function isMissingTableError(error: any): boolean {
  const code = String(error?.code || '');
  const msg = String(error?.message || '').toLowerCase();
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    msg.includes('pending_band_identity_changes') &&
      (msg.includes('does not exist') || msg.includes('schema cache'))
  );
}

export async function fetchPendingBandIdentityChanges(
  supabase: any,
  bandId: string
): Promise<PendingBandIdentityChange[]> {
  if (!supabase || !bandId) return [];
  try {
    const { data, error } = await supabase
      .from('pending_band_identity_changes')
      .select('id, band_id, submitted_by, proposed_changes, reason, status, reviewed_by, reviewed_at, created_at')
      .eq('band_id', String(bandId))
      .eq('status', 'pending')
      .order('created_at', { ascending: false });
    if (error) {
      if (isMissingTableError(error)) return [];
      console.warn('[bandIdentityApproval] Failed to fetch pending changes:', error.message);
      return [];
    }
    return Array.isArray(data) ? data.map(normalizePendingBandChange) : [];
  } catch {
    return [];
  }
}

export async function submitPendingBandIdentityChange(
  supabase: any,
  params: {
    bandId: string;
    submittedBy: string;
    proposedChanges: Record<string, any>;
    reason?: string | null;
    existingPending?: PendingBandIdentityChange[];
  }
): Promise<{
  ok: boolean;
  record?: PendingBandIdentityChange;
  conflictingFields?: string[];
  error?: string;
}> {
  const { bandId, submittedBy, proposedChanges, reason } = params;
  if (!bandId || !submittedBy) {
    return { ok: false, error: 'Missing band or account identifier.' };
  }

  const sanitizedProposed: Record<string, any> = {};
  for (const [k, v] of Object.entries(proposedChanges || {})) {
    if (GATED_FIELD_SET.has(k) && v !== undefined && v !== null) {
      sanitizedProposed[k] = String(v).trim();
    }
  }
  if (Object.keys(sanitizedProposed).length === 0) {
    return { ok: false, error: 'No approval-gated changes to submit.' };
  }

  const existing =
    params.existingPending ?? (await fetchPendingBandIdentityChanges(supabase, bandId));
  const conflictingFields = findConflictingPendingFields(existing, sanitizedProposed);
  if (conflictingFields.length > 0) {
    return {
      ok: false,
      conflictingFields,
      error: `A pending request already exists for: ${formatPendingFieldLabels(conflictingFields).join(', ')}.`,
    };
  }

  if (!supabase) {
    return { ok: false, error: 'Database connection unavailable.' };
  }

  const insertPayload = {
    band_id: String(bandId),
    submitted_by: String(submittedBy),
    proposed_changes: sanitizedProposed,
    reason: reason ? String(reason).trim().slice(0, 500) : null,
    status: 'pending' as const,
  };

  try {
    const { data, error } = await supabase
      .from('pending_band_identity_changes')
      .insert(insertPayload)
      .select('id, band_id, submitted_by, proposed_changes, reason, status, reviewed_by, reviewed_at, created_at')
      .single();
    if (error) {
      return { ok: false, error: error.message || 'Failed to queue change for admin review.' };
    }
    return { ok: true, record: normalizePendingBandChange(data) };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Failed to queue change for admin review.' };
  }
}

export async function adminReviewPendingBandIdentityChange(params: {
  changeId: string;
  decision: 'approved' | 'rejected';
  accessToken?: string | null;
  reason?: string | null;
}): Promise<{ ok: boolean; error?: string; record?: PendingBandIdentityChange }> {
  const { changeId, decision, accessToken, reason } = params;
  if (!changeId) return { ok: false, error: 'Missing change ID.' };
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (accessToken) {
    headers.Authorization = `Bearer ${accessToken}`;
  }
  const res = await fetch(
    `/api/admin/band-identity-changes/${encodeURIComponent(changeId)}/review`,
    {
      method: 'POST',
      headers,
      body: JSON.stringify({ decision, reason: reason || undefined }),
    }
  );
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    return { ok: false, error: data?.error || 'Failed to review pending band identity change.' };
  }
  return {
    ok: true,
    record: data?.record ? normalizePendingBandChange(data.record) : undefined,
  };
}
