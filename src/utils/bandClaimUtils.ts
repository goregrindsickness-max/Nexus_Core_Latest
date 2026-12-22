export type CanonicalBandVerificationStatus =
  | 'unclaimed'
  | 'pending_verification'
  | 'verified'
  | 'rejected'
  | 'community_archive'
  | 'claim_pending'
  | 'verified_official';

export interface BandClaimDetails {
  claim_id?: string;
  claim_type?: 'band_ownership' | 'lineup_member';
  band_id: string;
  band_name?: string;
  claimed_by_user_id: string;
  claimant_name?: string;
  claimant_account_name?: string;
  band_role: string;
  lineup_slot_id?: string | null;
  lineup_slot_index?: number | null;
  lineup_slot_name?: string | null;
  stage_name?: string | null;
  keep_existing_lineup_name?: boolean;
  contact_email: string;
  bandcamp_url?: string;
  instagram_url?: string;
  facebook_url?: string;
  metal_archives_url?: string;
  website_url?: string;
  proof_notes?: string;
  claim_token: string;
  claim_submitted_at: string;
  verification_status: 'pending_verification' | 'verified' | 'rejected';
  reviewed_at?: string;
  reviewed_by?: string;
  rejection_reason?: string;
}

export function normalizeVerificationStatus(rawStatus?: unknown): string {
  return String(rawStatus || '')
    .trim()
    .toLowerCase();
}

export function isBandVerified(band?: any): boolean {
  if (!band) return false;
  if (band.is_verified === true) return true;
  const status = normalizeVerificationStatus(band.verification_status);
  return status === 'verified' || status === 'verified_official';
}

export function isBandClaimPending(band?: any): boolean {
  if (!band || isBandVerified(band)) return false;
  const status = normalizeVerificationStatus(band.verification_status);
  if (status === 'pending_verification' || status === 'claim_pending') {
    return true;
  }
  if (
    band.claimed_by_user_id &&
    !band.owner_id &&
    status !== 'unclaimed' &&
    status !== 'community_archive' &&
    status !== 'rejected'
  ) {
    return true;
  }
  return false;
}

export function isBandUnclaimedSeeded(band?: any): boolean {
  if (!band) return false;
  if (isBandVerified(band) || isBandClaimPending(band)) return false;
  const status = normalizeVerificationStatus(band.verification_status);
  const hasOwner = Boolean(band.owner_id || band.creator_id);
  if (
    status === 'unclaimed' ||
    status === 'community_archive' ||
    status === 'rejected' ||
    band.is_seeded === true ||
    band.is_community_archive === true ||
    Boolean(band.curated_by)
  ) {
    return !band.owner_id;
  }
  return !hasOwner;
}

const CANONICAL_VERIFIED_BAND_IDS = new Set([
  'cbddb810-259b-4230-9968-3d402dfdb872', // Virulent Excision
]);

/**
 * Returns true when a band's catalog releases belong to an unclaimed / seeded archive band
 * that does not yet have a verified owner controlling storefront pricing & fulfillment.
 */
export function isBandCatalogComingSoon(band?: any): boolean {
  if (!band) return false;
  const bandId = String(band.id || band.band_id || '').trim().toLowerCase();
  const bandName = String(band.band_name || band.name || '').trim().toLowerCase();
  if (CANONICAL_VERIFIED_BAND_IDS.has(bandId) || bandName === 'virulent excision') {
    return false;
  }
  if (isBandVerified(band)) return false;
  return isBandUnclaimedSeeded(band) || isBandClaimPending(band);
}

export function canUserEditBand(band?: any, userProfile?: any): boolean {
  if (!band || !userProfile) return false;
  const uid = String(userProfile.id || userProfile.user_id || '').trim();
  const email = String(userProfile.email || '').trim().toLowerCase();
  const isAdmin =
    userProfile.is_internal_admin === true ||
    userProfile.is_admin === true ||
    String(userProfile.role || '').trim().toLowerCase() === 'admin' ||
    uid === '5403162d-1947-43aa-b5f6-38a1bd2a1b80' ||
    email === 'goregrindsickness@gmail.com' ||
    email === 'm3dina99@gmail.com' ||
    email === 'miguel@thenexuscoreapp.com' ||
    email === 'admin@thenexuscoreapp.com' ||
    email === 'admin@nexus.com' ||
    email === 'admin@nexuscore.fm';
  if (isAdmin) return true;
  if (!uid) return false;

  // Anti-hijack lock: pending claim or unclaimed seeded archive does NOT grant edit/delete permissions until verified
  if (isBandClaimPending(band)) return false;
  if (isBandUnclaimedSeeded(band)) return false;

  if (band.owner_id && String(band.owner_id) === uid) return true;
  if (band.creator_id && String(band.creator_id) === uid) {
    return true;
  }
  return false;
}

export function isLineupMemberClaimed(member?: any): boolean {
  if (!member || typeof member !== 'object') return false;
  const linkedUid = String(member.claimed_by_user_id || member.user_id || '').trim();
  return Boolean(linkedUid);
}

export interface LineupSlotBindingParams {
  userId: string;
  accountName?: string | null;
  stageName?: string | null;
  bandRole?: string | null;
  lineupSlotId?: string | null;
  lineupSlotIndex?: number | null;
  lineupSlotName?: string | null;
  keepExistingLineupName?: boolean;
  avatarUrl?: string | null;
}

/**
 * Binds an approved claimant to an existing lineup roster slot by user_id / claimed_by_user_id
 * without ever duplicating roster rows or gating on display-name equality.
 */
export function applyClaimedUserToLineup(
  existingLineup: any[] | undefined | null,
  params: LineupSlotBindingParams
): any[] {
  const list = Array.isArray(existingLineup) ? existingLineup.map((m) => ({ ...m })) : [];
  const uid = String(params.userId || '').trim();
  if (!uid) return list;

  const cleanSlotId = params.lineupSlotId ? String(params.lineupSlotId).trim() : '';
  const cleanSlotName = params.lineupSlotName ? String(params.lineupSlotName).trim().toLowerCase() : '';
  const cleanStageName = params.stageName ? String(params.stageName).trim() : '';
  const cleanAccountName = params.accountName ? String(params.accountName).trim() : '';
  const cleanRole = params.bandRole ? String(params.bandRole).trim() : '';
  const keepExisting = params.keepExistingLineupName !== false;
  const nowIso = new Date().toISOString();

  // 1. Locate target existing slot by id, index, case-insensitive billing name, or existing user link
  let targetIdx = -1;
  if (cleanSlotId) {
    targetIdx = list.findIndex((m) => String(m?.id || '').trim() === cleanSlotId);
  }
  if (
    targetIdx === -1 &&
    typeof params.lineupSlotIndex === 'number' &&
    Number.isInteger(params.lineupSlotIndex) &&
    params.lineupSlotIndex >= 0 &&
    params.lineupSlotIndex < list.length
  ) {
    targetIdx = params.lineupSlotIndex;
  }
  if (targetIdx === -1 && cleanSlotName) {
    targetIdx = list.findIndex(
      (m) => String(m?.name || '').trim().toLowerCase() === cleanSlotName
    );
  }
  if (targetIdx === -1) {
    targetIdx = list.findIndex(
      (m) =>
        String(m?.claimed_by_user_id || '').trim() === uid ||
        String(m?.user_id || '').trim() === uid
    );
  }

  if (targetIdx >= 0) {
    const existing = list[targetIdx];
    const existingName = String(existing?.name || '').trim();
    const resolvedBillingName = keepExisting
      ? (existingName || cleanStageName || cleanAccountName || 'Band Member')
      : (cleanAccountName || cleanStageName || existingName || 'Band Member');
    const resolvedStageName =
      cleanStageName ||
      existing?.stage_name ||
      existing?.alias ||
      (keepExisting && existingName && cleanAccountName && existingName.toLowerCase() !== cleanAccountName.toLowerCase()
        ? existingName
        : undefined);

    list[targetIdx] = {
      ...existing,
      name: resolvedBillingName,
      role: existing?.role || cleanRole || 'Member',
      user_id: uid,
      claimed_by_user_id: uid,
      claimed_at: nowIso,
      ...(resolvedStageName ? { stage_name: resolvedStageName, alias: resolvedStageName } : {}),
      ...(params.avatarUrl && !existing?.avatar_url ? { avatar_url: params.avatarUrl } : {}),
    };
    return list;
  }

  // 2. If claimant chose "Not listed yet" and wants to be added as a band member, append once (no duplicates)
  const shouldAppend = Boolean(cleanStageName || cleanAccountName) && params.lineupSlotId !== '__skip_lineup__';
  if (shouldAppend) {
    const alreadyLinked = list.some(
      (m) =>
        String(m?.claimed_by_user_id || '').trim() === uid ||
        String(m?.user_id || '').trim() === uid
    );
    if (!alreadyLinked) {
      const displayBilling = cleanStageName || cleanAccountName || 'Band Member';
      list.push({
        id: `mem-${uid.slice(0, 8)}-${Date.now()}`,
        name: displayBilling,
        role: cleanRole || 'Member',
        status: 'active',
        user_id: uid,
        claimed_by_user_id: uid,
        claimed_at: nowIso,
        ...(cleanStageName ? { stage_name: cleanStageName, alias: cleanStageName } : {}),
        ...(params.avatarUrl ? { avatar_url: params.avatarUrl } : {}),
      });
    }
  }

  return list;
}

const CLAIM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function generateBandClaimToken(): string {
  let code = '';
  for (let i = 0; i < 6; i++) {
    const idx = Math.floor(Math.random() * CLAIM_CODE_ALPHABET.length);
    code += CLAIM_CODE_ALPHABET[idx];
  }
  return `NX-CLAIM-${code}`;
}

export function isValidClaimTokenFormat(token?: string | null): boolean {
  if (!token || typeof token !== 'string') return false;
  return /^NX-CLAIM-[A-Z0-9]{4,10}$/i.test(token.trim());
}

export function normalizeClaimUrl(raw?: string | null): string {
  if (!raw || typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (trimmed.startsWith('@')) {
    return `https://instagram.com/${trimmed.slice(1)}`;
  }
  return `https://${trimmed}`;
}
