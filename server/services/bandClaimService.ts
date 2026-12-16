import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import { SupabaseClient } from '@supabase/supabase-js';
import { atomicWriteJsonFile, dataDir } from '../lib/clients';
import { ADMIN_EMAILS, AuthenticatedUser } from '../lib/supabaseAdmin';
import { INITIAL_COMMUNITY_BANDS } from '../seeds/seedBandsData';

const CLAIMS_FILE_PATH = path.join(dataDir, 'band_claims.json');
const TRIAL_DURATION_MS = 14 * 24 * 60 * 60 * 1000;
const CLAIM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export interface StoredBandClaim {
  band_id: string;
  band_name: string;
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
  owner_id?: string | null;
  reviewed_at?: string;
  reviewed_by?: string;
  rejection_reason?: string;
}

export function generateServerClaimToken(): string {
  let code = '';
  const bytes = crypto.randomBytes(6);
  for (let i = 0; i < 6; i++) {
    code += CLAIM_CODE_ALPHABET[bytes[i] % CLAIM_CODE_ALPHABET.length];
  }
  return `NX-CLAIM-${code}`;
}

export async function isServerBandClaimAdmin(
  supabase: SupabaseClient | null,
  authUser?: AuthenticatedUser | null
): Promise<boolean> {
  if (!authUser) return false;
  if (authUser.isAdmin) return true;
  const email = String(authUser.email || '').trim().toLowerCase();
  if (
    email &&
    (ADMIN_EMAILS.has(email) ||
      email === 'goregrindsickness@gmail.com' ||
      email === 'admin@nexus.com' ||
      email === 'admin@nexuscore.fm')
  ) {
    return true;
  }
  if (authUser.id === '5403162d-1947-43aa-b5f6-38a1bd2a1b80') {
    return true;
  }
  if (supabase && authUser.id) {
    try {
      const { data: profileRow } = await supabase
        .from('profiles')
        .select('id, is_internal_admin, is_admin, role')
        .eq('id', authUser.id)
        .maybeSingle();
      if (
        profileRow &&
        (profileRow.is_internal_admin === true ||
          profileRow.is_admin === true ||
          String(profileRow.role || '').toLowerCase() === 'admin')
      ) {
        return true;
      }
    } catch {
      // Ignore schema differences
    }
  }
  return false;
}

export async function loadBandClaimsStore(filePath: string = CLAIMS_FILE_PATH): Promise<StoredBandClaim[]> {
  try {
    if (!fs.existsSync(filePath)) return [];
    const raw = await fs.promises.readFile(filePath, 'utf8');
    if (!raw || !raw.trim()) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export async function saveBandClaimsStore(
  claims: StoredBandClaim[],
  filePath: string = CLAIMS_FILE_PATH
): Promise<void> {
  await atomicWriteJsonFile(filePath, claims);
}

const PAID_TIER_SET = new Set([
  'touring_pro',
  'touring_pro_plus',
  'band_pro',
  'band_pro_plus',
  'power_user_pro',
  'enterprise_circuit',
  'per_tour',
  'per_show',
  'label_starter',
  'label_pro',
  'creative_pro',
  'promoter_pro',
]);

export function canStartTrialForProfileOnApproval(profileRow: any, approvedBandId: string): boolean {
  if (!profileRow || typeof profileRow !== 'object') return false;
  if (profileRow.had_paid_subscription === true) return false;
  if (profileRow.band_metadata?.had_paid_subscription === true) return false;
  if (typeof profileRow.stripe_subscription_id === 'string' && profileRow.stripe_subscription_id.trim()) {
    return false;
  }
  const subTier = String(profileRow.sub_tier || '').trim().toLowerCase().replace(/-/g, '_');
  const subscriptionTier = String(profileRow.subscription_tier || '').trim().toLowerCase().replace(/-/g, '_');
  if (PAID_TIER_SET.has(subTier) || PAID_TIER_SET.has(subscriptionTier)) {
    return false;
  }
  const subStatus = String(profileRow.subscription_status || '').trim().toLowerCase();
  if (subStatus === 'active' || subStatus === 'trialing' || subStatus === 'past_due') {
    return false;
  }
  if (profileRow.prior_verified_band_trial === true) return false;
  if (profileRow.band_metadata?.prior_verified_band_trial === true) return false;
  const prevBandId = profileRow.band_metadata?.trial_approved_band_id;
  if (prevBandId && String(prevBandId) !== String(approvedBandId)) {
    return false;
  }
  return true;
}

async function resilientUpdateRow(
  supabase: SupabaseClient | null,
  table: string,
  idColumn: string,
  idValue: string,
  payload: Record<string, any>
): Promise<{ ok: boolean; error?: string }> {
  if (!supabase) return { ok: false, error: 'Supabase unavailable' };
  const working = { ...payload };
  for (let attempt = 0; attempt < 8; attempt++) {
    const keys = Object.keys(working);
    if (keys.length === 0) return { ok: true };
    const { error } = await supabase.from(table).update(working).eq(idColumn, idValue);
    if (!error) return { ok: true };
    const msg = String(error.message || '');
    const colMatch =
      msg.match(/column ["']?([a-zA-Z0-9_]+)["']? of relation/i) ||
      msg.match(/Could not find the ['"]?([a-zA-Z0-9_]+)['"]? column/i);
    if (colMatch && colMatch[1] && colMatch[1] in working) {
      delete working[colMatch[1]];
      continue;
    }
    return { ok: false, error: msg };
  }
  return { ok: false, error: 'Exceeded column fallback retries' };
}

export async function submitBandClaimRequest(params: {
  supabase: SupabaseClient | null;
  bandId: string;
  user: AuthenticatedUser;
  bandName?: string;
  bandRole: string;
  contactEmail: string;
  bandcampUrl?: string;
  instagramUrl?: string;
  facebookUrl?: string;
  metalArchivesUrl?: string;
  websiteUrl?: string;
  proofNotes?: string;
  claimToken?: string;
  claimsFilePath?: string;
}): Promise<{ statusCode: number; body: any }> {
  const {
    supabase,
    bandId,
    user,
    bandName,
    bandRole,
    contactEmail,
    bandcampUrl,
    instagramUrl,
    facebookUrl,
    metalArchivesUrl,
    websiteUrl,
    proofNotes,
    claimToken,
    claimsFilePath = CLAIMS_FILE_PATH,
  } = params;

  const cleanBandId = String(bandId || '').trim();
  if (!cleanBandId) {
    return { statusCode: 400, body: { error: 'Band ID is required.' } };
  }
  if (!bandRole || !String(bandRole).trim()) {
    return { statusCode: 400, body: { error: 'Please specify your role in the band.' } };
  }
  const cleanEmail = String(contactEmail || '').trim();
  if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    return { statusCode: 400, body: { error: 'A valid official contact email is required.' } };
  }
  const hasAnyLink = Boolean(
    String(bandcampUrl || '').trim() ||
      String(instagramUrl || '').trim() ||
      String(facebookUrl || '').trim() ||
      String(metalArchivesUrl || '').trim() ||
      String(websiteUrl || '').trim()
  );
  if (!hasAnyLink) {
    return {
      statusCode: 400,
      body: {
        error: 'Provide at least one official Bandcamp, Instagram, Facebook, or Metal Archives URL.',
      },
    };
  }

  const claims = await loadBandClaimsStore(claimsFilePath);
  const existingClaim = claims.find((c) => c.band_id === cleanBandId);
  if (existingClaim) {
    if (existingClaim.verification_status === 'verified') {
      return { statusCode: 409, body: { error: 'This band page is already verified.' } };
    }
    if (existingClaim.verification_status === 'pending_verification') {
      return {
        statusCode: 409,
        body: {
          error: 'Verification is already pending for this band page. Duplicate claims are locked.',
        },
      };
    }
  }

  let resolvedBandName = String(bandName || '').trim();
  if (supabase) {
    try {
      const { data: bandRow } = await supabase
        .from('bands')
        .select('id, band_name, is_verified, creator_id, owner_id, verification_status')
        .eq('id', cleanBandId)
        .maybeSingle();

      if (bandRow) {
        resolvedBandName = resolvedBandName || bandRow.band_name || '';
        const verif = String(bandRow.verification_status || '').toLowerCase().trim();
        if (bandRow.is_verified === true || verif === 'verified' || verif === 'verified_official') {
          return { statusCode: 409, body: { error: 'This band page is already verified.' } };
        }
        if (verif === 'pending_verification' || verif === 'claim_pending') {
          return {
            statusCode: 409,
            body: {
              error: 'Verification is already pending for this band page. Duplicate claims are locked.',
            },
          };
        }
      }
    } catch {
      // Ignore optional missing columns on bands select; retry minimal check
      try {
        const { data: minRow } = await supabase
          .from('bands')
          .select('id, band_name, is_verified')
          .eq('id', cleanBandId)
          .maybeSingle();
        if (minRow) {
          resolvedBandName = resolvedBandName || minRow.band_name || '';
          if (minRow.is_verified === true) {
            return { statusCode: 409, body: { error: 'This band page is already verified.' } };
          }
        }
      } catch {}
    }
  }

  if (!resolvedBandName) {
    const seedMatch = INITIAL_COMMUNITY_BANDS.find((b) => b.id === cleanBandId);
    if (seedMatch) resolvedBandName = seedMatch.name;
  }

  const normalizedToken =
    claimToken && /^NX-CLAIM-[A-Z0-9]{4,10}$/i.test(claimToken.trim())
      ? claimToken.trim().toUpperCase()
      : generateServerClaimToken();

  const claimSubmittedAt = new Date().toISOString();
  const newClaim: StoredBandClaim = {
    band_id: cleanBandId,
    band_name: resolvedBandName || 'Band Archive',
    claimed_by_user_id: user.id,
    claimant_name:
      String(user.userMetadata?.full_name || user.userMetadata?.name || user.email || 'User'),
    band_role: String(bandRole).trim(),
    contact_email: cleanEmail,
    bandcamp_url: String(bandcampUrl || '').trim() || undefined,
    instagram_url: String(instagramUrl || '').trim() || undefined,
    facebook_url: String(facebookUrl || '').trim() || undefined,
    metal_archives_url: String(metalArchivesUrl || '').trim() || undefined,
    website_url: String(websiteUrl || '').trim() || undefined,
    proof_notes: String(proofNotes || '').trim() || undefined,
    claim_token: normalizedToken,
    claim_submitted_at: claimSubmittedAt,
    verification_status: 'pending_verification',
    owner_id: null,
  };

  const nextClaims = claims.filter((c) => c.band_id !== cleanBandId);
  nextClaims.unshift(newClaim);
  await saveBandClaimsStore(nextClaims, claimsFilePath);

  // Sync pending status to Supabase bands WITHOUT granting owner_id, creator_id, or is_verified
  if (supabase) {
    await resilientUpdateRow(supabase, 'bands', 'id', cleanBandId, {
      verification_status: 'pending_verification',
      claimed_by_user_id: user.id,
      claim_token: normalizedToken,
      claim_submitted_at: claimSubmittedAt,
      is_verified: false,
      updated_at: claimSubmittedAt,
    });
  }

  return {
    statusCode: 200,
    body: {
      success: true,
      claim: newClaim,
    },
  };
}

export async function approveBandClaimRequest(params: {
  supabase: SupabaseClient | null;
  bandId: string;
  adminUser: AuthenticatedUser;
  verificationCode?: string;
  nowMs?: number;
  claimsFilePath?: string;
}): Promise<{ statusCode: number; body: any }> {
  const {
    supabase,
    bandId,
    adminUser,
    verificationCode,
    nowMs = Date.now(),
    claimsFilePath = CLAIMS_FILE_PATH,
  } = params;

  const isAdmin = await isServerBandClaimAdmin(supabase, adminUser);
  if (!isAdmin) {
    return { statusCode: 403, body: { error: 'Forbidden: Admin privileges required.' } };
  }

  const cleanBandId = String(bandId || '').trim();
  const claims = await loadBandClaimsStore(claimsFilePath);
  const claimIdx = claims.findIndex((c) => c.band_id === cleanBandId);

  let targetClaim = claimIdx >= 0 ? claims[claimIdx] : undefined;
  let claimedByUserId = targetClaim?.claimed_by_user_id || '';
  let expectedToken = targetClaim?.claim_token || '';
  let resolvedBandName = targetClaim?.band_name || '';

  if (!targetClaim && supabase) {
    try {
      const { data: bandRow } = await supabase
        .from('bands')
        .select('id, band_name, claimed_by_user_id, claim_token, verification_status')
        .eq('id', cleanBandId)
        .maybeSingle();
      if (bandRow && bandRow.claimed_by_user_id) {
        claimedByUserId = bandRow.claimed_by_user_id;
        expectedToken = bandRow.claim_token || '';
        resolvedBandName = bandRow.band_name || '';
      }
    } catch {}
  }

  if (!claimedByUserId) {
    return { statusCode: 404, body: { error: 'No pending ownership claim found for this band.' } };
  }

  if (
    verificationCode &&
    String(verificationCode).trim() &&
    expectedToken &&
    String(verificationCode).trim().toUpperCase() !== expectedToken.toUpperCase()
  ) {
    return {
      statusCode: 400,
      body: { error: 'Verification code does not match the submitted claim token.' },
    };
  }

  const reviewedAt = new Date(nowMs).toISOString();
  const approvedClaim: StoredBandClaim = {
    ...(targetClaim || {
      band_id: cleanBandId,
      band_name: resolvedBandName || 'Band Archive',
      claimed_by_user_id: claimedByUserId,
      band_role: 'Member',
      contact_email: '',
      claim_token: expectedToken || 'ADMIN-APPROVED',
      claim_submitted_at: reviewedAt,
    }),
    verification_status: 'verified',
    owner_id: claimedByUserId,
    reviewed_at: reviewedAt,
    reviewed_by: adminUser.id,
  };

  if (claimIdx >= 0) {
    claims[claimIdx] = approvedClaim;
  } else {
    claims.unshift(approvedClaim);
  }
  await saveBandClaimsStore(claims, claimsFilePath);

  if (supabase) {
    await resilientUpdateRow(supabase, 'bands', 'id', cleanBandId, {
      owner_id: claimedByUserId,
      creator_id: claimedByUserId,
      verification_status: 'verified',
      is_verified: true,
      verification_platform: 'Nexus Verified Band Claim',
      updated_at: reviewedAt,
    });
  }

  // Start / Reset 14-day Touring Pro trial upon verification approval if eligible
  let trialApplied = false;
  let trialStartedAt: string | null = null;
  let trialEndsAt: string | null = null;

  if (supabase && claimedByUserId) {
    try {
      const { data: profileRow } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', claimedByUserId)
        .maybeSingle();

      if (profileRow && canStartTrialForProfileOnApproval(profileRow, cleanBandId)) {
        trialStartedAt = new Date(nowMs).toISOString();
        trialEndsAt = new Date(nowMs + TRIAL_DURATION_MS).toISOString();
        const prevMeta =
          profileRow.band_metadata && typeof profileRow.band_metadata === 'object'
            ? profileRow.band_metadata
            : {};

        await resilientUpdateRow(supabase, 'profiles', 'id', claimedByUserId, {
          trial_started_at: trialStartedAt,
          trial_ends_at: trialEndsAt,
          prior_verified_band_trial: true,
          band_metadata: {
            ...prevMeta,
            trial_started_at: trialStartedAt,
            trial_ends_at: trialEndsAt,
            prior_verified_band_trial: true,
            trial_approved_band_id: cleanBandId,
            trial_welcome_seen: false,
          },
        });
        trialApplied = true;
      }
    } catch (err) {
      console.warn('[bandClaimService] Trial reset on approval warning:', err);
    }
  }

  return {
    statusCode: 200,
    body: {
      success: true,
      claim: approvedClaim,
      band: {
        id: cleanBandId,
        owner_id: claimedByUserId,
        creator_id: claimedByUserId,
        verification_status: 'verified',
        is_verified: true,
      },
      trialApplied,
      trialStartedAt,
      trialEndsAt,
    },
  };
}

export async function rejectBandClaimRequest(params: {
  supabase: SupabaseClient | null;
  bandId: string;
  adminUser: AuthenticatedUser;
  reason?: string;
  nowMs?: number;
  claimsFilePath?: string;
}): Promise<{ statusCode: number; body: any }> {
  const {
    supabase,
    bandId,
    adminUser,
    reason,
    nowMs = Date.now(),
    claimsFilePath = CLAIMS_FILE_PATH,
  } = params;

  const isAdmin = await isServerBandClaimAdmin(supabase, adminUser);
  if (!isAdmin) {
    return { statusCode: 403, body: { error: 'Forbidden: Admin privileges required.' } };
  }

  const cleanBandId = String(bandId || '').trim();
  const claims = await loadBandClaimsStore(claimsFilePath);
  const claimIdx = claims.findIndex((c) => c.band_id === cleanBandId);
  if (claimIdx === -1) {
    return { statusCode: 404, body: { error: 'Claim record not found.' } };
  }

  const reviewedAt = new Date(nowMs).toISOString();
  const rejectedClaim: StoredBandClaim = {
    ...claims[claimIdx],
    verification_status: 'rejected',
    owner_id: null,
    reviewed_at: reviewedAt,
    reviewed_by: adminUser.id,
    rejection_reason: String(reason || '').trim() || undefined,
  };
  claims[claimIdx] = rejectedClaim;
  await saveBandClaimsStore(claims, claimsFilePath);

  if (supabase) {
    await resilientUpdateRow(supabase, 'bands', 'id', cleanBandId, {
      verification_status: 'unclaimed',
      is_verified: false,
      owner_id: null,
      claimed_by_user_id: null,
      claim_token: null,
      claim_submitted_at: null,
      updated_at: reviewedAt,
    });
  }

  return {
    statusCode: 200,
    body: {
      success: true,
      claim: rejectedClaim,
    },
  };
}
