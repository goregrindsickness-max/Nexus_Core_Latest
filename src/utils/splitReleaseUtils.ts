export interface ReleaseSplitShare {
  band_id: string | null;
  band_name: string;
  share_percent: number;
  is_primary?: boolean;
  is_external?: boolean;
}

export interface SplitPayoutAllocation {
  band_id: string | null;
  band_name: string;
  share_percent: number;
  amount_cents: number;
  is_primary: boolean;
  is_external: boolean;
}

const VALID_UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const RELEASE_TYPES = ['Album', 'EP', 'Demo', 'Split', 'Single'] as const;
export type ReleaseFormatType = (typeof RELEASE_TYPES)[number];

export function isValidUuid(value?: string | null): value is string {
  return typeof value === 'string' && VALID_UUID_REGEX.test(value.trim());
}

function normalizeBandNameKey(name?: string | null): string {
  return String(name || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]/g, '');
}

function roundToTwoDecimals(val: number): number {
  return Math.round((Number.isFinite(val) ? val : 0) * 100) / 100;
}

export function isSplitRelease(release?: { type?: string | null; split_shares?: any; formats?: any } | null): boolean {
  if (!release) return false;
  if (String(release.type || '').trim().toLowerCase() === 'split') return true;
  const shares = getReleaseSplitShares(release);
  return shares.length > 1;
}

/**
 * Computes equal split percentages across N participants rounded to 2 decimals.
 * Any rounding remainder (e.g. 0.01% for 3 bands -> 33.34 / 33.33 / 33.33) is assigned
 * to the primary band (index 0) so shares always total exactly 100.00%.
 */
export function computeEqualSplitShares(
  participants: Array<{
    band_id?: string | null;
    band_name: string;
    is_primary?: boolean;
    is_external?: boolean;
  }>
): ReleaseSplitShare[] {
  const deduped: Array<{
    band_id: string | null;
    band_name: string;
    is_primary: boolean;
    is_external: boolean;
  }> = [];
  const seenIds = new Set<string>();
  const seenNames = new Set<string>();

  for (const raw of participants) {
    const cleanName = String(raw?.band_name || '').trim();
    const cleanId = isValidUuid(raw?.band_id) ? raw!.band_id!.trim() : null;
    if (!cleanName && !cleanId) continue;

    const normName = normalizeBandNameKey(cleanName);
    if (cleanId && seenIds.has(cleanId.toLowerCase())) continue;
    if (!cleanId && normName && seenNames.has(normName)) continue;

    if (cleanId) seenIds.add(cleanId.toLowerCase());
    if (normName) seenNames.add(normName);

    deduped.push({
      band_id: cleanId,
      band_name: cleanName || 'Unknown Band',
      is_primary: Boolean(raw?.is_primary),
      is_external: raw?.is_external !== undefined ? Boolean(raw.is_external) : !cleanId,
    });
  }

  if (deduped.length === 0) return [];

  // Ensure primary band is at index 0 so rounding remainder lands predictably on the host
  const primaryIdx = deduped.findIndex((p) => p.is_primary);
  if (primaryIdx > 0) {
    const [primary] = deduped.splice(primaryIdx, 1);
    deduped.unshift(primary);
  } else if (primaryIdx === -1) {
    deduped[0].is_primary = true;
  }

  const totalBasisPoints = 10000; // 100.00%
  const baseBp = Math.floor(totalBasisPoints / deduped.length);
  const remainderBp = totalBasisPoints - baseBp * deduped.length;

  return deduped.map((p, idx) => ({
    band_id: p.band_id,
    band_name: p.band_name,
    share_percent: (baseBp + (idx === 0 ? remainderBp : 0)) / 100,
    is_primary: idx === 0 ? true : p.is_primary,
    is_external: p.is_external,
  }));
}

/**
 * Sanitizes and deduplicates an editable split_shares array (preserving custom percentages).
 */
export function normalizeSplitShares(
  rawShares: unknown,
  primaryBand?: { band_id?: string | null; band_name?: string | null }
): ReleaseSplitShare[] {
  let list: any[] = [];
  if (Array.isArray(rawShares)) {
    list = rawShares;
  } else if (typeof rawShares === 'string' && rawShares.trim()) {
    try {
      const parsed = JSON.parse(rawShares);
      if (Array.isArray(parsed)) list = parsed;
    } catch {
      list = [];
    }
  }

  const cleaned: ReleaseSplitShare[] = [];
  const seenIds = new Set<string>();
  const seenNames = new Set<string>();

  for (const entry of list) {
    if (!entry || typeof entry !== 'object') continue;
    const rawId = entry.band_id ?? entry.bandId ?? null;
    const cleanId = isValidUuid(rawId) ? rawId.trim() : null;
    const cleanName = String(entry.band_name ?? entry.bandName ?? entry.name ?? '').trim();
    if (!cleanName && !cleanId) continue;

    const normName = normalizeBandNameKey(cleanName);
    if (cleanId && seenIds.has(cleanId.toLowerCase())) continue;
    if (!cleanId && normName && seenNames.has(normName)) continue;

    if (cleanId) seenIds.add(cleanId.toLowerCase());
    if (normName) seenNames.add(normName);

    const parsedPct = Number(entry.share_percent ?? entry.sharePercent ?? entry.percent ?? 0);
    const clampedPct = Number.isFinite(parsedPct) ? Math.max(0, Math.min(100, roundToTwoDecimals(parsedPct))) : 0;

    cleaned.push({
      band_id: cleanId,
      band_name: cleanName || 'Unknown Band',
      share_percent: clampedPct,
      is_primary: Boolean(entry.is_primary ?? entry.isPrimary),
      is_external: entry.is_external !== undefined ? Boolean(entry.is_external) : !cleanId,
    });
  }

  if (primaryBand && (isValidUuid(primaryBand.band_id) || String(primaryBand.band_name || '').trim())) {
    const pId = isValidUuid(primaryBand.band_id) ? primaryBand.band_id!.trim() : null;
    const pName = String(primaryBand.band_name || '').trim();
    const pNorm = normalizeBandNameKey(pName);
    const existingIdx = cleaned.findIndex(
      (s) =>
        (pId && s.band_id && s.band_id.toLowerCase() === pId.toLowerCase()) ||
        (pNorm && normalizeBandNameKey(s.band_name) === pNorm)
    );
    if (existingIdx >= 0) {
      cleaned[existingIdx].is_primary = true;
      if (pId && !cleaned[existingIdx].band_id) {
        cleaned[existingIdx].band_id = pId;
        cleaned[existingIdx].is_external = false;
      }
      if (pName && (!cleaned[existingIdx].band_name || cleaned[existingIdx].band_name === 'Unknown Band')) {
        cleaned[existingIdx].band_name = pName;
      }
    } else if (cleaned.length > 0) {
      cleaned.unshift({
        band_id: pId,
        band_name: pName || 'Primary Band',
        share_percent: 0,
        is_primary: true,
        is_external: !pId,
      });
    }
  }

  const primaryIdx = cleaned.findIndex((s) => s.is_primary);
  if (primaryIdx > 0) {
    const [primary] = cleaned.splice(primaryIdx, 1);
    cleaned.unshift(primary);
  } else if (primaryIdx === -1 && cleaned.length > 0) {
    cleaned[0].is_primary = true;
  }

  return cleaned;
}

export function getSplitSharesTotal(shares: ReleaseSplitShare[]): number {
  return roundToTwoDecimals(
    shares.reduce((sum, s) => sum + (Number.isFinite(Number(s.share_percent)) ? Number(s.share_percent) : 0), 0)
  );
}

/**
 * Extracts unique valid platform band UUIDs from split_shares for collaborator_band_ids.
 */
export function extractCollaboratorBandIds(shares: ReleaseSplitShare[]): string[] {
  const ids = new Set<string>();
  for (const s of shares) {
    if (isValidUuid(s?.band_id)) {
      ids.add(s.band_id.trim());
    }
  }
  return Array.from(ids);
}

/**
 * Reads normalized split_shares from either top-level `release.split_shares`
 * (or legacy `collaborators`), falling back to `release.formats.split_shares`
 * for pre-migration databases.
 */
export function getReleaseSplitShares(release: any): ReleaseSplitShare[] {
  if (!release || typeof release !== 'object') return [];
  const rawFormats =
    typeof release.formats === 'object' && release.formats && !Array.isArray(release.formats)
      ? release.formats
      : typeof release.formats === 'string'
        ? (() => {
            try {
              return JSON.parse(release.formats);
            } catch {
              return {};
            }
          })()
        : {};

  const source =
    (Array.isArray(release.split_shares) && release.split_shares.length > 0
      ? release.split_shares
      : null) ??
    (Array.isArray(release.splitShares) && release.splitShares.length > 0
      ? release.splitShares
      : null) ??
    (Array.isArray(release.collaborators) && release.collaborators.length > 0
      ? release.collaborators
      : null) ??
    (Array.isArray(rawFormats?.split_shares) && rawFormats.split_shares.length > 0
      ? rawFormats.split_shares
      : null) ??
    release.split_shares ??
    rawFormats?.split_shares ??
    [];

  return normalizeSplitShares(source);
}

/**
 * Reads participating UUIDs from `collaborator_band_ids` plus `split_shares`.
 */
export function getReleaseCollaboratorBandIds(release: any): string[] {
  if (!release || typeof release !== 'object') return [];
  const ids = new Set<string>();

  const rawCollabIds = release.collaborator_band_ids ?? release.collaboratorBandIds ?? release.formats?.collaborator_band_ids;
  if (Array.isArray(rawCollabIds)) {
    for (const id of rawCollabIds) {
      if (isValidUuid(id)) ids.add(id.trim());
    }
  }

  for (const s of getReleaseSplitShares(release)) {
    if (isValidUuid(s.band_id)) ids.add(s.band_id.trim());
  }

  return Array.from(ids);
}

/**
 * Returns true if the given band (by ID/UUID or normalized name) is either the
 * primary uploader OR a participating collaborator on a Split release.
 */
export function releaseIncludesBand(
  release: any,
  bandId?: string | null,
  bandName?: string | null,
  bandSlug?: string | null
): boolean {
  if (!release || typeof release !== 'object') return false;

  const cleanId = String(bandId || '').toLowerCase().trim();
  const cleanUuid = isValidUuid(bandId) ? bandId.trim().toLowerCase() : '';
  const normName = normalizeBandNameKey(bandName);
  const normSlug = normalizeBandNameKey(bandSlug);

  // 1. Primary band_id / band name
  const rBandId = String(release.band_id || release.bandId || '').toLowerCase().trim();
  if (cleanId && rBandId === cleanId) return true;
  if (cleanUuid && rBandId === cleanUuid) return true;

  const rBandName = String(release.band || release.band_name || release.artist || release.artist_name || '').trim();
  const normRelBand = normalizeBandNameKey(rBandName);
  if (normName.length > 2 && normRelBand.length > 2 && normName === normRelBand) return true;
  if (normSlug.length > 2 && normRelBand.length > 2 && normSlug === normRelBand) return true;

  // 2. Participating collaborator_band_ids
  const collabIds = getReleaseCollaboratorBandIds(release);
  if (cleanId && collabIds.some((id) => id.toLowerCase() === cleanId)) return true;
  if (cleanUuid && collabIds.some((id) => id.toLowerCase() === cleanUuid)) return true;

  // 3. Participating split_shares (covers external / plain-text bands and name matches)
  const shares = getReleaseSplitShares(release);
  for (const s of shares) {
    if (cleanId && s.band_id && s.band_id.toLowerCase() === cleanId) return true;
    if (cleanUuid && s.band_id && s.band_id.toLowerCase() === cleanUuid) return true;
    const shareNorm = normalizeBandNameKey(s.band_name);
    if (normName.length > 2 && shareNorm.length > 2 && normName === shareNorm) return true;
    if (normSlug.length > 2 && shareNorm.length > 2 && normSlug === shareNorm) return true;
  }

  return false;
}

/**
 * Formats co-artist credit for UI display (e.g., "Band A / Band B / Band C").
 */
export function formatSplitArtistCredit(
  primaryBandName: string,
  shares?: ReleaseSplitShare[] | null
): string {
  const list = Array.isArray(shares) ? shares.filter((s) => String(s?.band_name || '').trim().length > 0) : [];
  if (list.length <= 1) {
    return String(primaryBandName || list[0]?.band_name || '').trim();
  }
  return list.map((s) => s.band_name.trim()).join(' / ');
}

/**
 * Returns the other participating band names (excluding the currently viewed band).
 */
export function getCoArtistNames(
  release: any,
  currentBandId?: string | null,
  currentBandName?: string | null
): string[] {
  const shares = getReleaseSplitShares(release);
  if (shares.length <= 1) return [];
  const cleanId = String(currentBandId || '').toLowerCase().trim();
  const normName = normalizeBandNameKey(currentBandName);
  return shares
    .filter((s) => {
      if (cleanId && s.band_id && s.band_id.toLowerCase() === cleanId) return false;
      if (normName && normalizeBandNameKey(s.band_name) === normName) return false;
      return true;
    })
    .map((s) => s.band_name);
}

/**
 * Computes exact integer-cent proportional payout allocations for digital sales or stream payouts.
 * Uses largest-remainder method so allocated cents sum EXACTLY to `grossCents`.
 */
export function computeSplitPayoutAllocations(
  grossCents: number,
  release: any
): SplitPayoutAllocation[] {
  const totalCents = Math.max(0, Math.round(Number(grossCents) || 0));
  const shares = getReleaseSplitShares(release);

  if (shares.length === 0) {
    return [
      {
        band_id: isValidUuid(release?.band_id) ? release.band_id.trim() : null,
        band_name: String(release?.band || release?.band_name || release?.artist || 'Artist').trim(),
        share_percent: 100,
        amount_cents: totalCents,
        is_primary: true,
        is_external: !isValidUuid(release?.band_id),
      },
    ];
  }

  const totalPct = getSplitSharesTotal(shares);
  const weightSum = totalPct > 0 ? totalPct : shares.length;

  const provisional = shares.map((s, idx) => {
    const weight = totalPct > 0 ? Math.max(0, Number(s.share_percent) || 0) : 1;
    const exact = (totalCents * weight) / weightSum;
    const floored = Math.floor(exact);
    return {
      idx,
      share: s,
      floored,
      remainder: exact - floored,
    };
  });

  let remaining = totalCents - provisional.reduce((acc, p) => acc + p.floored, 0);
  const byRemainder = [...provisional].sort(
    (a, b) => b.remainder - a.remainder || (a.share.is_primary ? -1 : 1) || a.idx - b.idx
  );
  for (let i = 0; i < byRemainder.length && remaining > 0; i += 1) {
    byRemainder[i].floored += 1;
    remaining -= 1;
  }

  return provisional.map((p) => ({
    band_id: p.share.band_id,
    band_name: p.share.band_name,
    share_percent: p.share.share_percent,
    amount_cents: p.floored,
    is_primary: Boolean(p.share.is_primary),
    is_external: Boolean(p.share.is_external),
  }));
}
