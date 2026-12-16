export type CanonicalBandVerificationStatus =
  | 'unclaimed'
  | 'pending_verification'
  | 'verified'
  | 'rejected'
  | 'community_archive'
  | 'claim_pending'
  | 'verified_official';

export interface BandClaimDetails {
  band_id: string;
  band_name?: string;
  claimed_by_user_id: string;
  claimant_name?: string;
  band_role: string;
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
