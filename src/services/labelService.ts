import { getSupabase } from './clientService';
import { ensureUUID, generateUUID } from './schemaResilienceService';
import {
  DEFAULT_QUERY_TTL_MS,
  LABEL_CARD_COLUMNS,
  LABEL_DETAIL_COLUMNS,
  cachedSupabaseQuery,
  invalidateSupabaseQueryCache,
  isMissingColumnQueryError,
} from '../lib/supabaseQueryCache';
import { useModalStore } from '../store/useModalStore';

export * from './labelWorkspaceService';

export type LabelVerificationStatus =
  | 'community_archive'
  | 'unclaimed'
  | 'pending_verification'
  | 'verified_official';

export interface CommunityLabelRecord {
  id: string;
  owner_id?: string | null;
  label_name: string;
  name?: string;
  company_name?: string;
  custom_slug: string;
  slug?: string;
  handle?: string;
  logo_url?: string | null;
  avatar_url?: string | null;
  cover_url?: string | null;
  banner_url?: string | null;
  bio?: string | null;
  founded_year?: number | null;
  location?: string | null;
  headquarters?: string | null;
  city?: string | null;
  state_province?: string | null;
  country?: string | null;
  contact_email?: string | null;
  website?: string | null;
  bandcamp?: string | null;
  instagram?: string | null;
  spotify?: string | null;
  genres?: string[];
  verification_status: LabelVerificationStatus;
  is_verified: boolean;
  metadata?: Record<string, any>;
  created_at?: string;
  updated_at?: string;
}

export interface LabelSeedSuggestion {
  recordLabel: string;
  normalizedKey: string;
  matchingBands: any[];
  unlinkedBands: any[];
  existingLabel: CommunityLabelRecord | null;
  suggestedSlug: string;
}

export const LABELS_CACHE_KEY = 'nexus_community_labels_v1';

export const VALID_LABEL_COLUMNS = new Set([
  'id',
  'owner_id',
  'creator_id',
  'user_id',
  'name',
  'company_name',
  'label_name',
  'slug',
  'custom_slug',
  'handle',
  'logo_url',
  'avatar_url',
  'cover_url',
  'banner_url',
  'bio',
  'founded_year',
  'location',
  'headquarters',
  'city',
  'state_province',
  'country',
  'contact_email',
  'website',
  'bandcamp',
  'instagram',
  'spotify',
  'genres',
  'verification_status',
  'is_verified',
  'metadata',
  'created_at',
  'updated_at',
]);

// Minimal baseline column set guaranteed on legacy pre-migration public.labels tables.
const LEGACY_LABEL_COLUMNS = new Set([
  'id',
  'owner_id',
  'creator_id',
  'user_id',
  'name',
  'company_name',
  'slug',
  'handle',
  'logo_url',
  'avatar_url',
  'banner_url',
  'bio',
  'founded_year',
  'headquarters',
  'contact_email',
  'genres',
  'metadata',
  'created_at',
  'updated_at',
]);

export function slugifyLabelName(name: string): string {
  return String(name || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function normalizeVerificationStatus(
  statusInput?: any,
  isVerifiedInput?: boolean
): LabelVerificationStatus {
  const raw = String(statusInput || '').trim().toLowerCase();
  if (raw === 'verified_official' || raw === 'verified') return 'verified_official';
  if (raw === 'pending_verification' || raw === 'claim_pending' || raw === 'pending') {
    return 'pending_verification';
  }
  if (raw === 'unclaimed') return 'unclaimed';
  if (raw === 'community_archive' || raw === 'community' || raw === 'seeded') {
    return 'community_archive';
  }
  if (isVerifiedInput === true) return 'verified_official';
  return 'community_archive';
}

export function isLabelVerified(label: any): boolean {
  if (!label || typeof label !== 'object') return false;
  const status = String(label.verification_status || '').trim().toLowerCase();
  return label.is_verified === true || status === 'verified_official' || status === 'verified';
}

export function getBandRecordLabelText(band: any): string {
  if (!band || typeof band !== 'object') return '';
  const raw = band.record_label ?? band.label_name ?? band.label ?? '';
  return typeof raw === 'string' ? raw.trim() : '';
}

function getBandIdValue(band: any): string {
  return String(band?.id || band?.band_id || '').trim();
}

function getBandNameValue(band: any): string {
  return String(band?.band_name || band?.name || '').trim();
}

function normalizeImageUrl(raw: any): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const lower = trimmed.toLowerCase();
  if (lower === 'null' || lower === 'undefined' || lower.startsWith('data:')) {
    return null;
  }
  return trimmed;
}

function normalizeOptionalString(raw: any): string | null {
  if (raw === null || raw === undefined) return null;
  const trimmed = String(raw).trim();
  return trimmed.length > 0 ? trimmed : null;
}

function normalizeGenres(input: any): string[] {
  if (!input) return [];
  if (Array.isArray(input)) {
    return Array.from(
      new Set(input.map((g) => String(g || '').trim()).filter(Boolean))
    );
  }
  if (typeof input === 'string') {
    try {
      const parsed = JSON.parse(input);
      if (Array.isArray(parsed)) return normalizeGenres(parsed);
    } catch {
      // comma-separated fallback
    }
    return Array.from(
      new Set(input.split(',').map((g) => g.trim()).filter(Boolean))
    );
  }
  return [];
}

/**
 * Partial-safe sanitizer for public.labels payloads.
 * When `options.partial` is true, omitted fields (logo_url, cover_url, bio,
 * is_verified, verification_status, social links, etc.) are NEVER added or
 * coerced to null / [] / false.
 */
export function sanitizeLabelPayload(
  rawPayload: any,
  options?: { partial?: boolean }
): Record<string, any> {
  if (!rawPayload || typeof rawPayload !== 'object') return {};

  const isPartial = Boolean(options?.partial);
  const hasAny = (...keys: string[]) =>
    keys.some((k) => rawPayload[k] !== undefined);

  const clean: Record<string, any> = {};

  if (rawPayload.id !== undefined && rawPayload.id !== null && String(rawPayload.id).trim() !== '') {
    clean.id = ensureUUID(String(rawPayload.id).trim());
  }

  if (!isPartial || hasAny('owner_id')) {
    const rawOwner = rawPayload.owner_id;
    clean.owner_id = rawOwner ? ensureUUID(String(rawOwner).trim()) : null;
  }

  if (!isPartial || hasAny('label_name', 'name', 'company_name')) {
    const resolvedName =
      normalizeOptionalString(rawPayload.label_name) ||
      normalizeOptionalString(rawPayload.company_name) ||
      normalizeOptionalString(rawPayload.name) ||
      (isPartial ? null : 'Unnamed Label');
    if (resolvedName !== null) {
      clean.label_name = resolvedName;
      clean.name = resolvedName;
      clean.company_name = resolvedName;
    } else if (!isPartial) {
      clean.label_name = 'Unnamed Label';
      clean.name = 'Unnamed Label';
      clean.company_name = 'Unnamed Label';
    }
  }

  if (!isPartial || hasAny('custom_slug', 'slug', 'handle')) {
    const rawSlug =
      rawPayload.custom_slug ??
      rawPayload.slug ??
      rawPayload.handle ??
      (clean.label_name && !isPartial ? slugifyLabelName(clean.label_name) : null);
    const cleanedSlug = rawSlug ? slugifyLabelName(String(rawSlug).replace(/^@+/, '')) : '';
    if (cleanedSlug) {
      clean.custom_slug = cleanedSlug;
      clean.slug = cleanedSlug;
      clean.handle = `@${cleanedSlug}`;
    } else if (hasAny('custom_slug', 'slug', 'handle')) {
      clean.custom_slug = null;
      clean.slug = null;
      clean.handle = null;
    }
  }

  if (!isPartial || hasAny('logo_url', 'avatar_url')) {
    const resolvedLogo = normalizeImageUrl(
      rawPayload.logo_url !== undefined ? rawPayload.logo_url : rawPayload.avatar_url
    );
    clean.logo_url = resolvedLogo;
    clean.avatar_url = resolvedLogo;
  }

  if (!isPartial || hasAny('cover_url', 'banner_url')) {
    const resolvedCover = normalizeImageUrl(
      rawPayload.cover_url !== undefined ? rawPayload.cover_url : rawPayload.banner_url
    );
    clean.cover_url = resolvedCover;
    clean.banner_url = resolvedCover;
  }

  if (!isPartial || hasAny('bio')) {
    clean.bio = normalizeOptionalString(rawPayload.bio);
  }

  if (!isPartial || hasAny('founded_year')) {
    const rawYear = rawPayload.founded_year;
    if (rawYear !== undefined && rawYear !== null && String(rawYear).trim() !== '') {
      const parsed = parseInt(String(rawYear), 10);
      clean.founded_year = !Number.isNaN(parsed) && parsed > 1900 && parsed <= 2100 ? parsed : null;
    } else {
      clean.founded_year = null;
    }
  }

  if (!isPartial || hasAny('location', 'headquarters')) {
    const resolvedLoc =
      normalizeOptionalString(rawPayload.location) ??
      normalizeOptionalString(rawPayload.headquarters);
    clean.location = resolvedLoc;
    clean.headquarters = resolvedLoc;
  }

  if (!isPartial || hasAny('city')) {
    clean.city = normalizeOptionalString(rawPayload.city);
  }
  if (!isPartial || hasAny('state_province')) {
    clean.state_province = normalizeOptionalString(rawPayload.state_province);
  }
  if (!isPartial || hasAny('country')) {
    clean.country = normalizeOptionalString(rawPayload.country);
  }

  if (!isPartial || hasAny('contact_email', 'email')) {
    const val = rawPayload.contact_email !== undefined ? rawPayload.contact_email : rawPayload.email;
    clean.contact_email = normalizeOptionalString(val);
  }
  if (!isPartial || hasAny('website', 'website_url')) {
    const val = rawPayload.website !== undefined ? rawPayload.website : rawPayload.website_url;
    clean.website = normalizeOptionalString(val);
  }
  if (!isPartial || hasAny('bandcamp', 'bandcamp_url')) {
    const val = rawPayload.bandcamp !== undefined ? rawPayload.bandcamp : rawPayload.bandcamp_url;
    clean.bandcamp = normalizeOptionalString(val);
  }
  if (!isPartial || hasAny('instagram', 'instagram_url')) {
    const val = rawPayload.instagram !== undefined ? rawPayload.instagram : rawPayload.instagram_url;
    clean.instagram = normalizeOptionalString(val);
  }
  if (!isPartial || hasAny('spotify', 'spotify_url')) {
    const val = rawPayload.spotify !== undefined ? rawPayload.spotify : rawPayload.spotify_url;
    clean.spotify = normalizeOptionalString(val);
  }

  if (!isPartial || hasAny('genres')) {
    clean.genres = normalizeGenres(rawPayload.genres);
  }

  if (!isPartial || hasAny('verification_status', 'is_verified')) {
    const status = normalizeVerificationStatus(
      rawPayload.verification_status,
      rawPayload.is_verified
    );
    clean.verification_status = status;
    clean.is_verified =
      rawPayload.is_verified !== undefined
        ? Boolean(rawPayload.is_verified)
        : status === 'verified_official';
  }

  if (!isPartial || hasAny('metadata')) {
    clean.metadata =
      rawPayload.metadata && typeof rawPayload.metadata === 'object' && !Array.isArray(rawPayload.metadata)
        ? { ...rawPayload.metadata }
        : {};
  }

  if (rawPayload.created_at) {
    clean.created_at = new Date(rawPayload.created_at).toISOString();
  }
  clean.updated_at = rawPayload.updated_at
    ? new Date(rawPayload.updated_at).toISOString()
    : new Date().toISOString();

  for (const key of Object.keys(clean)) {
    if (!VALID_LABEL_COLUMNS.has(key)) {
      delete clean[key];
    }
  }

  return clean;
}

/**
 * Normalizes a Supabase row (or local record) into a consistent CommunityLabelRecord,
 * reading optional columns from metadata JSONB when the database hasn't been migrated yet.
 */
export function mapLabelData(row: any): CommunityLabelRecord | null {
  if (!row || typeof row !== 'object') return null;
  const meta = row.metadata && typeof row.metadata === 'object' && !Array.isArray(row.metadata)
    ? row.metadata
    : {};

  const labelName = String(
    row.label_name || row.company_name || row.name || meta.label_name || meta.label_company_name || ''
  ).trim();
  if (!labelName && !row.id) return null;

  const finalName = labelName || 'Unnamed Label';
  const customSlug = slugifyLabelName(
    String(row.custom_slug || row.slug || row.handle || meta.custom_slug || finalName).replace(/^@+/, '')
  );
  const logoUrl = normalizeImageUrl(row.logo_url ?? row.avatar_url ?? meta.logo_url);
  const coverUrl = normalizeImageUrl(row.cover_url ?? row.banner_url ?? meta.cover_url);
  const location =
    normalizeOptionalString(row.location ?? row.headquarters ?? meta.location ?? meta.headquarters) ||
    [row.city, row.state_province, row.country].filter(Boolean).join(', ') ||
    null;

  const rawStatus = row.verification_status ?? meta.verification_status;
  const rawVerified = row.is_verified !== undefined ? row.is_verified : meta.is_verified;
  const verificationStatus = normalizeVerificationStatus(rawStatus, rawVerified);

  return {
    id: row.id ? ensureUUID(String(row.id)) : generateUUID(),
    owner_id: row.owner_id || null,
    label_name: finalName,
    name: finalName,
    company_name: finalName,
    custom_slug: customSlug || slugifyLabelName(finalName),
    slug: customSlug || slugifyLabelName(finalName),
    handle: customSlug ? `@${customSlug}` : `@${slugifyLabelName(finalName)}`,
    logo_url: logoUrl,
    avatar_url: logoUrl,
    cover_url: coverUrl,
    banner_url: coverUrl,
    bio: normalizeOptionalString(row.bio ?? meta.bio),
    founded_year: row.founded_year ?? meta.founded_year ?? null,
    location,
    headquarters: location,
    city: normalizeOptionalString(row.city ?? meta.city),
    state_province: normalizeOptionalString(row.state_province ?? meta.state_province),
    country: normalizeOptionalString(row.country ?? meta.country),
    contact_email: normalizeOptionalString(row.contact_email ?? meta.contact_email ?? meta.email),
    website: normalizeOptionalString(row.website ?? meta.website),
    bandcamp: normalizeOptionalString(row.bandcamp ?? meta.bandcamp),
    instagram: normalizeOptionalString(row.instagram ?? meta.instagram),
    spotify: normalizeOptionalString(row.spotify ?? meta.spotify),
    genres: normalizeGenres(row.genres ?? meta.genres),
    verification_status: verificationStatus,
    is_verified:
      rawVerified !== undefined ? Boolean(rawVerified) : verificationStatus === 'verified_official',
    metadata: meta,
    created_at: row.created_at || undefined,
    updated_at: row.updated_at || undefined,
  };
}

function readLocalLabelsCache(): CommunityLabelRecord[] {
  if (typeof window === 'undefined' || !window.localStorage) return [];
  try {
    const raw = window.localStorage.getItem(LABELS_CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((item) => mapLabelData(item))
      .filter((item): item is CommunityLabelRecord => Boolean(item));
  } catch {
    return [];
  }
}

function writeLocalLabelsCache(labels: CommunityLabelRecord[]): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(LABELS_CACHE_KEY, JSON.stringify(labels));
  } catch {
    // ignore storage quota errors
  }
}

function mergeLabelIntoLocalCache(record: CommunityLabelRecord): CommunityLabelRecord[] {
  const existing = readLocalLabelsCache();
  const idx = existing.findIndex(
    (l) => l.id === record.id || (record.custom_slug && l.custom_slug === record.custom_slug)
  );
  const next = [...existing];
  if (idx >= 0) {
    next[idx] = { ...next[idx], ...record };
  } else {
    next.unshift(record);
  }
  writeLocalLabelsCache(next);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('nexus_labels_updated', { detail: { labels: next } }));
  }
  return next;
}

/**
 * Case-insensitive helper that suggests bands whose `record_label` text matches
 * `labelName` and are not already linked to `currentLabelId`.
 */
export function suggestUnlinkedBandsForLabel(
  labelName: string,
  bands: any[],
  currentLabelId?: string | null
): any[] {
  const needle = String(labelName || '').trim().toLowerCase();
  if (!needle || !Array.isArray(bands)) return [];

  const targetId = currentLabelId ? String(currentLabelId).trim().toLowerCase() : '';
  return bands
    .filter((band) => {
      if (!band || typeof band !== 'object') return false;
      const bandLabelText = getBandRecordLabelText(band).toLowerCase();
      if (!bandLabelText || bandLabelText !== needle) return false;
      const linkedLabelId = String(band.label_id || '').trim().toLowerCase();
      if (targetId && linkedLabelId === targetId) return false;
      if (!targetId && linkedLabelId) return false;
      return true;
    })
    .sort((a, b) => getBandNameValue(a).localeCompare(getBandNameValue(b)));
}

/**
 * Scans distinct non-empty `record_label` values across bands, counts matching bands,
 * and flags whether a `public.labels` record already exists (case-insensitive).
 */
export function computeLabelSeedSuggestions(
  bands: any[],
  existingLabels: CommunityLabelRecord[] = []
): LabelSeedSuggestion[] {
  if (!Array.isArray(bands) || bands.length === 0) return [];

  const labelByKey = new Map<string, CommunityLabelRecord>();
  for (const lbl of existingLabels) {
    const kName = String(lbl.label_name || lbl.name || lbl.company_name || '').trim().toLowerCase();
    const kSlug = slugifyLabelName(lbl.custom_slug || lbl.slug || '');
    if (kName) labelByKey.set(kName, lbl);
    if (kSlug) labelByKey.set(`slug:${kSlug}`, lbl);
  }

  const grouped = new Map<string, { displayName: string; bands: any[] }>();
  for (const band of bands) {
    const rawLabel = getBandRecordLabelText(band);
    if (!rawLabel) continue;
    const key = rawLabel.toLowerCase();
    if (key === 'unsigned' || key === 'independent' || key === 'self-released' || key === 'none') {
      continue;
    }
    const existing = grouped.get(key);
    if (existing) {
      existing.bands.push(band);
    } else {
      grouped.set(key, { displayName: rawLabel, bands: [band] });
    }
  }

  const suggestions: LabelSeedSuggestion[] = [];
  for (const [normalizedKey, entry] of grouped.entries()) {
    const suggestedSlug = slugifyLabelName(entry.displayName);
    const existingLabel =
      labelByKey.get(normalizedKey) || labelByKey.get(`slug:${suggestedSlug}`) || null;
    const unlinkedBands = existingLabel
      ? suggestUnlinkedBandsForLabel(entry.displayName, entry.bands, existingLabel.id)
      : entry.bands.filter((b) => !String(b?.label_id || '').trim());

    suggestions.push({
      recordLabel: entry.displayName,
      normalizedKey,
      matchingBands: entry.bands,
      unlinkedBands,
      existingLabel,
      suggestedSlug,
    });
  }

  return suggestions.sort((a, b) => {
    const newDiff = Number(Boolean(a.existingLabel)) - Number(Boolean(b.existingLabel));
    if (newDiff !== 0) return newDiff;
    const countDiff = b.matchingBands.length - a.matchingBands.length;
    if (countDiff !== 0) return countDiff;
    return a.recordLabel.localeCompare(b.recordLabel);
  });
}

function stripToLegacyColumnsWithMetadata(
  payload: Record<string, any>
): Record<string, any> {
  const legacy: Record<string, any> = {};
  const meta: Record<string, any> =
    payload.metadata && typeof payload.metadata === 'object' ? { ...payload.metadata } : {};

  for (const [key, value] of Object.entries(payload)) {
    if (LEGACY_LABEL_COLUMNS.has(key)) {
      legacy[key] = value;
    } else if (value !== undefined) {
      meta[key] = value;
    }
  }
  legacy.metadata = meta;
  return legacy;
}

export async function fetchLabelsFromDatabase(options?: {
  authoritative?: boolean;
  limit?: number;
}): Promise<CommunityLabelRecord[]> {
  const supabase = getSupabase();
  if (!supabase) {
    return readLocalLabelsCache();
  }

  const limit = Math.min(500, Math.max(1, options?.limit ?? 300));
  const loader = async (): Promise<CommunityLabelRecord[]> => {
    let queryRes: any = await supabase
      .from('labels')
      .select(LABEL_DETAIL_COLUMNS)
      .order('created_at', { ascending: false })
      .limit(limit);

    if (queryRes?.error && isMissingColumnQueryError(queryRes.error)) {
      queryRes = await supabase
        .from('labels')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(limit);
      if (queryRes?.error && isMissingColumnQueryError(queryRes.error)) {
        queryRes = await supabase
          .from('labels')
          .select(LABEL_CARD_COLUMNS)
          .limit(limit);
      }
    }

    if (queryRes?.error || !Array.isArray(queryRes?.data)) {
      console.warn('[labelService] fetchLabelsFromDatabase fallback to local cache:', queryRes?.error?.message);
      return readLocalLabelsCache();
    }

    const mapped = queryRes.data
      .map((row: any) => mapLabelData(row))
      .filter((item: CommunityLabelRecord | null): item is CommunityLabelRecord => Boolean(item));

    writeLocalLabelsCache(mapped);
    return mapped;
  };

  if (options?.authoritative) {
    invalidateSupabaseQueryCache('labels:');
    return loader();
  }

  return cachedSupabaseQuery(`labels:hub:${limit}`, loader, DEFAULT_QUERY_TTL_MS);
}

/**
 * Safely updates ONLY explicitly provided fields on a public.labels row
 * without ever coercing omitted columns (logo_url, cover_url, bio, is_verified,
 * verification_status, etc.) to null, [], or false.
 */
export async function patchLabelFields(
  labelId: string,
  partial: Record<string, any>,
  options?: { triggerNotification?: (msg: string) => void }
): Promise<{ success: boolean; data?: CommunityLabelRecord | Record<string, any>; error?: any }> {
  const cleanId = String(labelId || '').trim();
  if (!cleanId || !partial || typeof partial !== 'object') {
    return { success: false, error: new Error('Invalid label patch arguments') };
  }

  const targetId = ensureUUID(cleanId);
  const patchPayload = sanitizeLabelPayload(partial, { partial: true });
  delete patchPayload.id;

  if (Object.keys(patchPayload).length === 0) {
    return { success: true, data: { id: targetId } };
  }

  // Merge strictly patched fields into local cache (preserving omitted fields)
  const existingLocal = readLocalLabelsCache();
  const idx = existingLocal.findIndex((l) => l.id === targetId);
  const mergedLocal =
    idx >= 0
      ? { ...existingLocal[idx], ...patchPayload, id: targetId }
      : { ...patchPayload, id: targetId };

  if (idx >= 0) {
    const next = [...existingLocal];
    next[idx] = mapLabelData(mergedLocal) || existingLocal[idx];
    writeLocalLabelsCache(next);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('nexus_labels_updated', { detail: { labels: next } }));
    }
  }
  invalidateSupabaseQueryCache('labels:');

  const supabase = getSupabase();
  if (!supabase) {
    return { success: true, data: mergedLocal };
  }

  try {
    let updateRes = await supabase
      .from('labels')
      .update(patchPayload)
      .eq('id', targetId)
      .select('*');

    if (updateRes?.error && isMissingColumnQueryError(updateRes.error)) {
      const legacyPayload = stripToLegacyColumnsWithMetadata(patchPayload);
      updateRes = await supabase
        .from('labels')
        .update(legacyPayload)
        .eq('id', targetId)
        .select('*');
    }

    if (!updateRes?.error && Array.isArray(updateRes?.data) && updateRes.data.length > 0) {
      const mapped = mapLabelData(updateRes.data[0]) || (mergedLocal as CommunityLabelRecord);
      mergeLabelIntoLocalCache(mapped);
      return { success: true, data: mapped };
    }

    const errMsg = updateRes?.error?.message || 'Label patch affected 0 rows';
    options?.triggerNotification?.(`Label update failed: ${errMsg}`);
    return { success: false, data: mergedLocal, error: errMsg };
  } catch (err: any) {
    const errMsg = err?.message || String(err);
    options?.triggerNotification?.(`Label update error: ${errMsg}`);
    return { success: false, data: mergedLocal, error: errMsg };
  }
}

export async function upsertLabelToDatabase(
  labelInput: Partial<CommunityLabelRecord> & Record<string, any>,
  options?: { isNew?: boolean; triggerNotification?: (msg: string) => void }
): Promise<{ success: boolean; data?: CommunityLabelRecord; error?: any }> {
  if (!labelInput || typeof labelInput !== 'object') {
    return { success: false, error: new Error('Invalid label input') };
  }

  const targetId = labelInput.id ? ensureUUID(String(labelInput.id)) : generateUUID();
  const basePayload = sanitizeLabelPayload({ ...labelInput, id: targetId });
  const labelName = String(basePayload.label_name || '').trim();
  if (!labelName || labelName.toLowerCase() === 'unnamed label') {
    return { success: false, error: 'Label name is required.' };
  }

  // Always mirror hub fields inside metadata JSONB so pre-migration schemas retain everything
  const mirroredMetadata: Record<string, any> = {
    ...(basePayload.metadata && typeof basePayload.metadata === 'object' ? basePayload.metadata : {}),
    label_name: basePayload.label_name,
    custom_slug: basePayload.custom_slug,
    logo_url: basePayload.logo_url,
    cover_url: basePayload.cover_url,
    location: basePayload.location,
    contact_email: basePayload.contact_email,
    website: basePayload.website,
    bandcamp: basePayload.bandcamp,
    instagram: basePayload.instagram,
    spotify: basePayload.spotify,
    verification_status: basePayload.verification_status,
    is_verified: basePayload.is_verified,
  };
  basePayload.metadata = mirroredMetadata;

  const localRecord = mapLabelData(basePayload)!;
  mergeLabelIntoLocalCache(localRecord);
  invalidateSupabaseQueryCache('labels:');

  const supabase = getSupabase();
  if (!supabase) {
    return { success: true, data: localRecord };
  }

  try {
    let existingRowId: string | null = null;
    const { data: byId } = await supabase
      .from('labels')
      .select('id')
      .eq('id', targetId)
      .maybeSingle();
    if (byId?.id) {
      existingRowId = byId.id;
    }

    if (!existingRowId && basePayload.custom_slug && !options?.isNew) {
      const { data: bySlug } = await supabase
        .from('labels')
        .select('id')
        .eq('custom_slug', basePayload.custom_slug)
        .maybeSingle();
      if (bySlug?.id) {
        existingRowId = bySlug.id;
        basePayload.id = bySlug.id;
      }
    }

    if (existingRowId) {
      const partialUpdate = sanitizeLabelPayload({ ...labelInput }, { partial: true });
      delete partialUpdate.id;
      partialUpdate.metadata = mirroredMetadata;

      let updateRes = await supabase
        .from('labels')
        .update(partialUpdate)
        .eq('id', existingRowId)
        .select('*');

      if (updateRes?.error && isMissingColumnQueryError(updateRes.error)) {
        const legacyPayload = stripToLegacyColumnsWithMetadata(partialUpdate);
        updateRes = await supabase
          .from('labels')
          .update(legacyPayload)
          .eq('id', existingRowId)
          .select('*');
      }

      if (!updateRes?.error && Array.isArray(updateRes?.data) && updateRes.data.length > 0) {
        const mapped = mapLabelData(updateRes.data[0]) || localRecord;
        mergeLabelIntoLocalCache(mapped);
        return { success: true, data: mapped };
      }

      const errMsg = updateRes?.error?.message || 'Label update failed.';
      options?.triggerNotification?.(`Label update failed: ${errMsg}`);
      return { success: false, data: localRecord, error: errMsg };
    }

    let insertRes = await supabase.from('labels').insert([basePayload]).select('*');
    if (insertRes?.error && isMissingColumnQueryError(insertRes.error)) {
      const legacyPayload = stripToLegacyColumnsWithMetadata(basePayload);
      insertRes = await supabase.from('labels').insert([legacyPayload]).select('*');
    }

    if (!insertRes?.error && Array.isArray(insertRes?.data) && insertRes.data.length > 0) {
      const mapped = mapLabelData(insertRes.data[0]) || localRecord;
      mergeLabelIntoLocalCache(mapped);
      return { success: true, data: mapped };
    }

    const errMsg = insertRes?.error?.message || 'Label creation failed.';
    options?.triggerNotification?.(`Label creation failed: ${errMsg}`);
    return { success: false, data: localRecord, error: errMsg };
  } catch (err: any) {
    const errMsg = err?.message || String(err);
    options?.triggerNotification?.(`Label save error: ${errMsg}`);
    return { success: false, data: localRecord, error: errMsg };
  }
}

export async function linkBandsToLabel(
  labelId: string,
  bandIds: string[],
  options?: {
    previousBandIds?: string[];
    labelName?: string;
    triggerNotification?: (msg: string) => void;
  }
): Promise<{ success: boolean; linkedIds: string[]; unlinkedIds: string[]; error?: any }> {
  const cleanLabelId = ensureUUID(String(labelId || '').trim());
  const nextIds = Array.from(
    new Set(bandIds.map((id) => String(id || '').trim()).filter(Boolean).map((id) => ensureUUID(id)))
  );
  const prevIds = Array.from(
    new Set(
      (options?.previousBandIds || [])
        .map((id) => String(id || '').trim())
        .filter(Boolean)
        .map((id) => ensureUUID(id))
    )
  );
  const toUnlink = prevIds.filter((id) => !nextIds.includes(id));

  // Optimistically update local community bands cache
  try {
    const commRaw = localStorage.getItem('nexus_community_bands_v2');
    if (commRaw) {
      const list = JSON.parse(commRaw);
      if (Array.isArray(list)) {
        const nextSet = new Set(nextIds);
        const unlinkSet = new Set(toUnlink);
        const updated = list.map((b: any) => {
          const bid = b?.id ? ensureUUID(String(b.id)) : '';
          if (bid && nextSet.has(bid)) {
            return {
              ...b,
              label_id: cleanLabelId,
              ...(options?.labelName && !b.record_label ? { record_label: options.labelName } : {}),
            };
          }
          if (bid && unlinkSet.has(bid)) {
            return { ...b, label_id: null };
          }
          return b;
        });
        localStorage.setItem('nexus_community_bands_v2', JSON.stringify(updated));
      }
    }
    invalidateSupabaseQueryCache('bands:');
    invalidateSupabaseQueryCache('communityBands:');
  } catch {
    // ignore storage errors
  }

  const supabase = getSupabase();
  if (!supabase) {
    return { success: true, linkedIds: nextIds, unlinkedIds: toUnlink };
  }

  try {
    if (nextIds.length > 0) {
      const linkPatch: Record<string, any> = {
        label_id: cleanLabelId,
        updated_at: new Date().toISOString(),
      };
      const linkRes = await supabase
        .from('bands')
        .update(linkPatch)
        .in('id', nextIds);
      if (linkRes?.error) {
        if (isMissingColumnQueryError(linkRes.error)) {
          options?.triggerNotification?.(
            'Run 20261230_community_label_hub.sql in Supabase to enable bands.label_id linking.'
          );
          return {
            success: false,
            linkedIds: [],
            unlinkedIds: [],
            error: 'bands.label_id column missing — run migration first.',
          };
        }
        return { success: false, linkedIds: [], unlinkedIds: [], error: linkRes.error.message };
      }
    }

    if (toUnlink.length > 0) {
      const unlinkRes = await supabase
        .from('bands')
        .update({ label_id: null, updated_at: new Date().toISOString() })
        .in('id', toUnlink)
        .eq('label_id', cleanLabelId);
      if (unlinkRes?.error && !isMissingColumnQueryError(unlinkRes.error)) {
        return { success: false, linkedIds: nextIds, unlinkedIds: [], error: unlinkRes.error.message };
      }
    }

    return { success: true, linkedIds: nextIds, unlinkedIds: toUnlink };
  } catch (err: any) {
    return { success: false, linkedIds: [], unlinkedIds: [], error: err?.message || String(err) };
  }
}

export async function seedLabelFromRecordLabel(
  suggestion: LabelSeedSuggestion,
  options?: { triggerNotification?: (msg: string) => void }
): Promise<{
  success: boolean;
  label?: CommunityLabelRecord;
  linkedCount: number;
  error?: any;
}> {
  let targetLabel = suggestion.existingLabel;
  if (!targetLabel) {
    const createRes = await upsertLabelToDatabase(
      {
        label_name: suggestion.recordLabel,
        custom_slug: suggestion.suggestedSlug,
        verification_status: 'community_archive',
        is_verified: false,
      },
      { isNew: true, triggerNotification: options?.triggerNotification }
    );
    if (!createRes.success || !createRes.data) {
      return { success: false, linkedCount: 0, error: createRes.error };
    }
    targetLabel = createRes.data;
  }

  const bandIdsToLink = suggestion.matchingBands
    .map((b) => getBandIdValue(b))
    .filter(Boolean);
  if (bandIdsToLink.length > 0) {
    const linkRes = await linkBandsToLabel(targetLabel.id, bandIdsToLink, {
      labelName: targetLabel.label_name,
      triggerNotification: options?.triggerNotification,
    });
    if (!linkRes.success) {
      return {
        success: false,
        label: targetLabel,
        linkedCount: 0,
        error: linkRes.error,
      };
    }
  }

  return {
    success: true,
    label: targetLabel,
    linkedCount: bandIdsToLink.length,
  };
}

export async function deleteLabelFromDatabase(
  labelId: string
): Promise<{ success: boolean; error?: any }> {
  const targetId = ensureUUID(String(labelId || '').trim());
  const next = readLocalLabelsCache().filter((l) => l.id !== targetId);
  writeLocalLabelsCache(next);
  invalidateSupabaseQueryCache('labels:');
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('nexus_labels_updated', { detail: { labels: next } }));
  }

  const supabase = getSupabase();
  if (!supabase) return { success: true };

  try {
    const { error } = await supabase.from('labels').delete().eq('id', targetId);
    if (error) return { success: false, error: error.message };
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || String(err) };
  }
}

export async function resolveLabelByIdOrName(
  labelId?: string | null,
  labelName?: string | null
): Promise<CommunityLabelRecord | null> {
  const cleanId = String(labelId || '').trim();
  const cleanName = String(labelName || '').trim().toLowerCase();
  if (!cleanId && !cleanName) return null;

  const cached = readLocalLabelsCache();
  if (cleanId) {
    const byId = cached.find((l) => l.id === cleanId);
    if (byId) return byId;
  }
  if (cleanName) {
    const byName = cached.find(
      (l) =>
        l.label_name.toLowerCase() === cleanName ||
        (l.custom_slug && l.custom_slug === slugifyLabelName(cleanName))
    );
    if (byName) return byName;
  }

  const allLabels = await fetchLabelsFromDatabase();
  if (cleanId) {
    const byId = allLabels.find((l) => l.id === cleanId);
    if (byId) return byId;
  }
  if (cleanName) {
    return (
      allLabels.find(
        (l) =>
          l.label_name.toLowerCase() === cleanName ||
          (l.custom_slug && l.custom_slug === slugifyLabelName(cleanName))
      ) || null
    );
  }
  return null;
}

export function openLabelPublicProfile(
  labelInput: Partial<CommunityLabelRecord> & { id?: string; name?: string; label_name?: string },
  options?: { triggerNotification?: (msg: string) => void }
): void {
  const labelName = String(
    labelInput.label_name || labelInput.company_name || labelInput.name || 'Record Label'
  ).trim();
  const slug = slugifyLabelName(labelInput.custom_slug || labelInput.slug || labelName);
  const verified = isLabelVerified(labelInput);

  const detailPayload = {
    ...labelInput,
    id: labelInput.id || undefined,
    label_id: labelInput.id || undefined,
    name: labelName,
    label_name: labelName,
    label_company_name: labelName,
    slug,
    custom_slug: slug,
    label_url_slug: slug,
    handle: slug ? `@${slug}` : undefined,
    avatar: labelInput.logo_url || labelInput.avatar_url || undefined,
    avatar_url: labelInput.logo_url || labelInput.avatar_url || undefined,
    logo_url: labelInput.logo_url || labelInput.avatar_url || undefined,
    banner: labelInput.cover_url || labelInput.banner_url || undefined,
    banner_url: labelInput.cover_url || labelInput.banner_url || undefined,
    cover_url: labelInput.cover_url || labelInput.banner_url || undefined,
    headquarters: labelInput.location || labelInput.headquarters || undefined,
    location: labelInput.location || labelInput.headquarters || undefined,
    bio: labelInput.bio || undefined,
    founded_year: labelInput.founded_year || undefined,
    contact_email: labelInput.contact_email || undefined,
    website: labelInput.website || undefined,
    bandcamp: labelInput.bandcamp || undefined,
    instagram: labelInput.instagram || undefined,
    spotify: labelInput.spotify || undefined,
    verification_status: normalizeVerificationStatus(labelInput.verification_status, verified),
    is_verified: verified,
    role: 'Record Label',
    account_type: 'label',
    type: 'label',
    portalRole: 'label',
    workspace_type: 'label',
    isLabelProfile: true,
    isPersonal: false,
    isBandProfile: false,
    isCommunityArchive: !verified,
  };

  useModalStore.getState().openPublicProfile({ profile: detailPayload });
  options?.triggerNotification?.(`Opening ${labelName} label profile`);
}
