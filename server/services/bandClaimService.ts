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
  claim_id?: string;
  claim_type?: 'band_ownership' | 'lineup_member';
  band_id: string;
  band_name: string;
  claimed_by_user_id: string;
  claimant_name?: string;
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

export function applyServerClaimedUserToLineup(
  rawLineup: any,
  params: {
    userId: string;
    accountName?: string | null;
    stageName?: string | null;
    bandRole?: string | null;
    lineupSlotId?: string | null;
    lineupSlotIndex?: number | null;
    lineupSlotName?: string | null;
    keepExistingLineupName?: boolean;
  }
): any[] {
  let parsed: any[] = [];
  if (Array.isArray(rawLineup)) {
    parsed = rawLineup.map((m) => (m && typeof m === 'object' ? { ...m } : { name: String(m || ''), role: 'Member' }));
  } else if (typeof rawLineup === 'string' && rawLineup.trim()) {
    try {
      const json = JSON.parse(rawLineup);
      if (Array.isArray(json)) {
        parsed = json.map((m) => (m && typeof m === 'object' ? { ...m } : { name: String(m || ''), role: 'Member' }));
      }
    } catch {
      parsed = [];
    }
  }

  const uid = String(params.userId || '').trim();
  if (!uid) return parsed;

  const cleanSlotId = params.lineupSlotId ? String(params.lineupSlotId).trim() : '';
  const cleanSlotName = params.lineupSlotName ? String(params.lineupSlotName).trim().toLowerCase() : '';
  const cleanStageName = params.stageName ? String(params.stageName).trim() : '';
  const cleanAccountName = params.accountName ? String(params.accountName).trim() : '';
  const cleanRole = params.bandRole ? String(params.bandRole).trim() : '';
  const keepExisting = params.keepExistingLineupName !== false;
  const nowIso = new Date().toISOString();

  let targetIdx = -1;
  if (cleanSlotId) {
    targetIdx = parsed.findIndex((m) => String(m?.id || '').trim() === cleanSlotId);
  }
  if (
    targetIdx === -1 &&
    typeof params.lineupSlotIndex === 'number' &&
    Number.isInteger(params.lineupSlotIndex) &&
    params.lineupSlotIndex >= 0 &&
    params.lineupSlotIndex < parsed.length
  ) {
    targetIdx = params.lineupSlotIndex;
  }
  if (targetIdx === -1 && cleanSlotName) {
    targetIdx = parsed.findIndex((m) => String(m?.name || '').trim().toLowerCase() === cleanSlotName);
  }
  if (targetIdx === -1) {
    targetIdx = parsed.findIndex(
      (m) =>
        String(m?.claimed_by_user_id || '').trim() === uid ||
        String(m?.user_id || '').trim() === uid
    );
  }

  if (targetIdx >= 0) {
    const existing = parsed[targetIdx];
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

    parsed[targetIdx] = {
      ...existing,
      name: resolvedBillingName,
      role: existing?.role || cleanRole || 'Member',
      user_id: uid,
      claimed_by_user_id: uid,
      claimed_at: nowIso,
      ...(resolvedStageName ? { stage_name: resolvedStageName, alias: resolvedStageName } : {}),
    };
    return parsed;
  }

  // Only append if claimant wasn't listed and isn't already linked in the roster
  const shouldAppend = Boolean(cleanStageName || cleanAccountName) && cleanSlotId !== '__skip_lineup__';
  if (shouldAppend) {
    const alreadyLinked = parsed.some(
      (m) =>
        String(m?.claimed_by_user_id || '').trim() === uid ||
        String(m?.user_id || '').trim() === uid
    );
    if (!alreadyLinked) {
      parsed.push({
        id: `mem-${uid.slice(0, 8)}-${Date.now()}`,
        name: cleanStageName || cleanAccountName || 'Band Member',
        role: cleanRole || 'Member',
        status: 'active',
        user_id: uid,
        claimed_by_user_id: uid,
        claimed_at: nowIso,
        ...(cleanStageName ? { stage_name: cleanStageName, alias: cleanStageName } : {}),
      });
    }
  }

  return parsed;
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

export async function isServerBandOwner(
  supabase: SupabaseClient | null,
  bandId: string,
  authUser?: AuthenticatedUser | null,
  claimsFilePath: string = CLAIMS_FILE_PATH
): Promise<boolean> {
  if (!authUser?.id || !bandId) return false;
  const claims = await loadBandClaimsStore(claimsFilePath);
  const verifiedOwnerClaim = claims.find(
    (c) =>
      c.band_id === bandId &&
      (c.claim_type || 'band_ownership') === 'band_ownership' &&
      c.verification_status === 'verified' &&
      String(c.owner_id || c.claimed_by_user_id || '') === String(authUser.id)
  );
  if (verifiedOwnerClaim) return true;

  if (supabase) {
    try {
      const { data: bandRow } = await supabase
        .from('bands')
        .select('id, owner_id, creator_id, is_verified, verification_status')
        .eq('id', bandId)
        .maybeSingle();
      if (bandRow) {
        const verif = String(bandRow.verification_status || '').toLowerCase().trim();
        const isVerif = bandRow.is_verified === true || verif === 'verified' || verif === 'verified_official';
        if (
          isVerif &&
          (String(bandRow.owner_id || '') === String(authUser.id) ||
            String(bandRow.creator_id || '') === String(authUser.id))
        ) {
          return true;
        }
      }
    } catch {
      // Ignore missing columns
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
  claimType?: 'band_ownership' | 'lineup_member';
  bandRole: string;
  lineupSlotId?: string | null;
  lineupSlotIndex?: number | null;
  lineupSlotName?: string | null;
  stageName?: string | null;
  keepExistingLineupName?: boolean;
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
    claimType,
    bandRole,
    lineupSlotId,
    lineupSlotIndex,
    lineupSlotName,
    stageName,
    keepExistingLineupName = true,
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
  const cleanRole = String(bandRole || '').trim() || (lineupSlotName ? 'Band Member' : '');
  if (!cleanRole) {
    return { statusCode: 400, body: { error: 'Please specify your role in the band.' } };
  }
  const cleanEmail = String(contactEmail || '').trim();
  if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    return { statusCode: 400, body: { error: 'A valid contact email is required.' } };
  }
  const cleanProofNotes = String(proofNotes || '').trim();
  const hasAnyProof = Boolean(
    String(bandcampUrl || '').trim() ||
      String(instagramUrl || '').trim() ||
      String(facebookUrl || '').trim() ||
      String(metalArchivesUrl || '').trim() ||
      String(websiteUrl || '').trim() ||
      cleanProofNotes.length >= 6
  );
  if (!hasAnyProof) {
    return {
      statusCode: 400,
      body: {
        error: 'Provide at least one official social/band link or a brief verification note.',
      },
    };
  }

  const claims = await loadBandClaimsStore(claimsFilePath);
  const existingOwnershipClaim = claims.find(
    (c) => c.band_id === cleanBandId && (c.claim_type || 'band_ownership') === 'band_ownership'
  );

  let isBandAlreadyVerified = existingOwnershipClaim?.verification_status === 'verified';
  let isOwnershipPending = existingOwnershipClaim?.verification_status === 'pending_verification';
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
          isBandAlreadyVerified = true;
        } else if (verif === 'pending_verification' || verif === 'claim_pending') {
          isOwnershipPending = true;
        }
      }
    } catch {
      try {
        const { data: minRow } = await supabase
          .from('bands')
          .select('id, band_name, is_verified')
          .eq('id', cleanBandId)
          .maybeSingle();
        if (minRow) {
          resolvedBandName = resolvedBandName || minRow.band_name || '';
          if (minRow.is_verified === true) {
            isBandAlreadyVerified = true;
          }
        }
      } catch {}
    }
  }

  const resolvedClaimType: 'band_ownership' | 'lineup_member' =
    claimType === 'lineup_member' || isBandAlreadyVerified ? 'lineup_member' : 'band_ownership';

  // Never reject based on display-name mismatch; only prevent duplicate ownership claims
  if (resolvedClaimType === 'band_ownership') {
    if (isBandAlreadyVerified) {
      return {
        statusCode: 409,
        body: { error: 'This band page is already verified. Submit a lineup member slot claim instead.' },
      };
    }
    if (isOwnershipPending) {
      return {
        statusCode: 409,
        body: {
          error: 'Ownership verification is already pending for this band page. Duplicate ownership claims are locked.',
        },
      };
    }
  } else {
    // Lineup member claim: prevent same user spamming identical pending slot claim
    const duplicateSlotPending = claims.find(
      (c) =>
        c.band_id === cleanBandId &&
        c.claim_type === 'lineup_member' &&
        c.verification_status === 'pending_verification' &&
        c.claimed_by_user_id === user.id &&
        String(c.lineup_slot_name || '').toLowerCase() === String(lineupSlotName || '').toLowerCase()
    );
    if (duplicateSlotPending) {
      return {
        statusCode: 409,
        body: { error: 'You already have a pending lineup claim for this roster slot.' },
      };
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
  const claimId = `claim-${resolvedClaimType === 'lineup_member' ? 'slot' : 'own'}-${crypto.randomBytes(4).toString('hex')}`;
  const newClaim: StoredBandClaim = {
    claim_id: claimId,
    claim_type: resolvedClaimType,
    band_id: cleanBandId,
    band_name: resolvedBandName || 'Band Archive',
    claimed_by_user_id: user.id,
    claimant_name:
      String(user.userMetadata?.full_name || user.userMetadata?.name || user.email || 'User'),
    band_role: cleanRole,
    lineup_slot_id: lineupSlotId ? String(lineupSlotId).trim() : null,
    lineup_slot_index: typeof lineupSlotIndex === 'number' ? lineupSlotIndex : null,
    lineup_slot_name: lineupSlotName ? String(lineupSlotName).trim() : null,
    stage_name: stageName ? String(stageName).trim() : null,
    keep_existing_lineup_name: keepExistingLineupName !== false,
    contact_email: cleanEmail,
    bandcamp_url: String(bandcampUrl || '').trim() || undefined,
    instagram_url: String(instagramUrl || '').trim() || undefined,
    facebook_url: String(facebookUrl || '').trim() || undefined,
    metal_archives_url: String(metalArchivesUrl || '').trim() || undefined,
    website_url: String(websiteUrl || '').trim() || undefined,
    proof_notes: cleanProofNotes || undefined,
    claim_token: normalizedToken,
    claim_submitted_at: claimSubmittedAt,
    verification_status: 'pending_verification',
    owner_id: null,
  };

  let nextClaims: StoredBandClaim[];
  if (resolvedClaimType === 'band_ownership') {
    nextClaims = claims.filter(
      (c) => !(c.band_id === cleanBandId && (c.claim_type || 'band_ownership') === 'band_ownership')
    );
  } else {
    nextClaims = [...claims];
  }
  nextClaims.unshift(newClaim);
  await saveBandClaimsStore(nextClaims, claimsFilePath);

  // Only update bands.verification_status for ownership claims (never downgrade an already-verified band!)
  if (supabase && resolvedClaimType === 'band_ownership') {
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
  claimId?: string;
  verificationCode?: string;
  keepExistingLineupName?: boolean;
  lineupSlotId?: string | null;
  lineupSlotIndex?: number | null;
  lineupSlotName?: string | null;
  stageName?: string | null;
  nowMs?: number;
  claimsFilePath?: string;
}): Promise<{ statusCode: number; body: any }> {
  const {
    supabase,
    bandId,
    adminUser,
    claimId,
    verificationCode,
    keepExistingLineupName,
    lineupSlotId,
    lineupSlotIndex,
    lineupSlotName,
    stageName,
    nowMs = Date.now(),
    claimsFilePath = CLAIMS_FILE_PATH,
  } = params;

  const cleanBandId = String(bandId || '').trim();
  const isAdmin = await isServerBandClaimAdmin(supabase, adminUser);
  const isBandOwner = !isAdmin ? await isServerBandOwner(supabase, cleanBandId, adminUser, claimsFilePath) : false;

  if (!isAdmin && !isBandOwner) {
    return { statusCode: 403, body: { error: 'Forbidden: Platform Admin or Verified Band Owner privileges required.' } };
  }

  const claims = await loadBandClaimsStore(claimsFilePath);
  const claimIdx = claimId
    ? claims.findIndex((c) => c.band_id === cleanBandId && c.claim_id === claimId)
    : claims.findIndex((c) => c.band_id === cleanBandId && c.verification_status === 'pending_verification');

  let targetClaim = claimIdx >= 0 ? claims[claimIdx] : undefined;

  // Band owners (non-platform-admins) can approve lineup_member claims for their own band only
  if (!isAdmin && targetClaim && (targetClaim.claim_type || 'band_ownership') !== 'lineup_member') {
    return { statusCode: 403, body: { error: 'Forbidden: Only platform admins can approve full band ownership claims.' } };
  }

  let claimedByUserId = targetClaim?.claimed_by_user_id || '';
  let expectedToken = targetClaim?.claim_token || '';
  let resolvedBandName = targetClaim?.band_name || '';
  const isLineupMemberClaim = targetClaim?.claim_type === 'lineup_member';

  if (!targetClaim && supabase && isAdmin) {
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
    return { statusCode: 404, body: { error: 'No pending claim found for this band.' } };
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

  const effectiveKeepExisting =
    typeof keepExistingLineupName === 'boolean'
      ? keepExistingLineupName
      : targetClaim?.keep_existing_lineup_name !== false;
  const effectiveSlotId = lineupSlotId ?? targetClaim?.lineup_slot_id ?? null;
  const effectiveSlotIndex = lineupSlotIndex ?? targetClaim?.lineup_slot_index ?? null;
  const effectiveSlotName = lineupSlotName ?? targetClaim?.lineup_slot_name ?? null;
  const effectiveStageName = stageName ?? targetClaim?.stage_name ?? null;

  const reviewedAt = new Date(nowMs).toISOString();
  const approvedClaim: StoredBandClaim = {
    ...(targetClaim || {
      claim_id: claimId || `claim-${cleanBandId}-${nowMs}`,
      claim_type: isLineupMemberClaim ? 'lineup_member' : 'band_ownership',
      band_id: cleanBandId,
      band_name: resolvedBandName || 'Band Archive',
      claimed_by_user_id: claimedByUserId,
      band_role: 'Member',
      contact_email: '',
      claim_token: expectedToken || 'ADMIN-APPROVED',
      claim_submitted_at: reviewedAt,
    }),
    lineup_slot_id: effectiveSlotId,
    lineup_slot_index: effectiveSlotIndex,
    lineup_slot_name: effectiveSlotName,
    stage_name: effectiveStageName,
    keep_existing_lineup_name: effectiveKeepExisting,
    verification_status: 'verified',
    owner_id: isLineupMemberClaim ? (targetClaim?.owner_id ?? null) : claimedByUserId,
    reviewed_at: reviewedAt,
    reviewed_by: adminUser.id,
  };

  if (claimIdx >= 0) {
    claims[claimIdx] = approvedClaim;
  } else {
    claims.unshift(approvedClaim);
  }
  await saveBandClaimsStore(claims, claimsFilePath);

  // Sync lineup slot binding (and ownership if ownership claim) to Supabase bands table without duplicating rows
  let updatedLineupForResponse: any[] | undefined;
  if (supabase) {
    try {
      const { data: currentBandRow } = await supabase
        .from('bands')
        .select('id, lineup, owner_id, creator_id')
        .eq('id', cleanBandId)
        .maybeSingle();

      const shouldBindLineup = Boolean(
        effectiveSlotId ||
          typeof effectiveSlotIndex === 'number' ||
          effectiveSlotName ||
          effectiveStageName ||
          isLineupMemberClaim
      );
      if (shouldBindLineup) {
        updatedLineupForResponse = applyServerClaimedUserToLineup(currentBandRow?.lineup, {
          userId: claimedByUserId,
          accountName: approvedClaim.claimant_name || null,
          stageName: effectiveStageName,
          bandRole: approvedClaim.band_role,
          lineupSlotId: effectiveSlotId,
          lineupSlotIndex: effectiveSlotIndex,
          lineupSlotName: effectiveSlotName,
          keepExistingLineupName: effectiveKeepExisting,
        });
      }

      if (isLineupMemberClaim) {
        if (updatedLineupForResponse) {
          await resilientUpdateRow(supabase, 'bands', 'id', cleanBandId, {
            lineup: updatedLineupForResponse,
            updated_at: reviewedAt,
          });
        }
      } else {
        await resilientUpdateRow(supabase, 'bands', 'id', cleanBandId, {
          owner_id: claimedByUserId,
          creator_id: claimedByUserId,
          verification_status: 'verified',
          is_verified: true,
          verification_platform: 'Nexus Verified Band Claim',
          ...(updatedLineupForResponse ? { lineup: updatedLineupForResponse } : {}),
          updated_at: reviewedAt,
        });
      }
    } catch (err) {
      console.warn('[bandClaimService] Supabase bands update warning:', err);
    }
  }

  // Start / Reset 14-day Touring Pro trial upon band ownership approval if eligible
  let trialApplied = false;
  let trialStartedAt: string | null = null;
  let trialEndsAt: string | null = null;

  if (supabase && claimedByUserId && !isLineupMemberClaim) {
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
        ...(isLineupMemberClaim
          ? {}
          : {
              owner_id: claimedByUserId,
              creator_id: claimedByUserId,
              verification_status: 'verified',
              is_verified: true,
            }),
        ...(updatedLineupForResponse ? { lineup: updatedLineupForResponse } : {}),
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
  claimId?: string;
  reason?: string;
  nowMs?: number;
  claimsFilePath?: string;
}): Promise<{ statusCode: number; body: any }> {
  const {
    supabase,
    bandId,
    adminUser,
    claimId,
    reason,
    nowMs = Date.now(),
    claimsFilePath = CLAIMS_FILE_PATH,
  } = params;

  const cleanBandId = String(bandId || '').trim();
  const isAdmin = await isServerBandClaimAdmin(supabase, adminUser);
  const isBandOwner = !isAdmin ? await isServerBandOwner(supabase, cleanBandId, adminUser, claimsFilePath) : false;

  if (!isAdmin && !isBandOwner) {
    return { statusCode: 403, body: { error: 'Forbidden: Platform Admin or Verified Band Owner privileges required.' } };
  }

  const claims = await loadBandClaimsStore(claimsFilePath);
  const claimIdx = claimId
    ? claims.findIndex((c) => c.band_id === cleanBandId && c.claim_id === claimId)
    : claims.findIndex((c) => c.band_id === cleanBandId && c.verification_status === 'pending_verification');
  if (claimIdx === -1) {
    return { statusCode: 404, body: { error: 'Claim record not found.' } };
  }

  const targetClaim = claims[claimIdx];
  const isLineupMemberClaim = targetClaim.claim_type === 'lineup_member';
  if (!isAdmin && !isLineupMemberClaim) {
    return { statusCode: 403, body: { error: 'Forbidden: Only platform admins can reject ownership claims.' } };
  }

  const reviewedAt = new Date(nowMs).toISOString();
  const rejectedClaim: StoredBandClaim = {
    ...targetClaim,
    verification_status: 'rejected',
    owner_id: null,
    reviewed_at: reviewedAt,
    reviewed_by: adminUser.id,
    rejection_reason: String(reason || '').trim() || undefined,
  };
  claims[claimIdx] = rejectedClaim;
  await saveBandClaimsStore(claims, claimsFilePath);

  // Never downgrade a verified band when rejecting a lineup member slot claim
  if (supabase && !isLineupMemberClaim) {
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
