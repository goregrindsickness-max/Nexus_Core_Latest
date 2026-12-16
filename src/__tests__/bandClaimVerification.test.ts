import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import os from 'os';
import path from 'path';
import fs from 'fs';
import {
  isBandUnclaimedSeeded,
  isBandClaimPending,
  isBandVerified,
  canUserEditBand,
  generateBandClaimToken,
  isValidClaimTokenFormat,
} from '../utils/bandClaimUtils';
import {
  canStartTrialOnBandVerification,
  applyVerifiedBandClaimTrial,
  DAY_MS,
  TRIAL_DURATION_DAYS,
} from '../utils/trialUtils';
import {
  submitBandClaimRequest,
  approveBandClaimRequest,
  rejectBandClaimRequest,
  loadBandClaimsStore,
} from '../../server/services/bandClaimService';
import {
  mockSupabaseClient,
  seedSupabaseTable,
  getSupabaseTableRows,
} from './mocks';

describe('Seeded Band Claim, Anti-Hijack Lock & Trial Verification Flow', () => {
  let tempClaimsDir: string;
  let tempClaimsFile: string;

  const claimantUser = {
    id: 'user-claimant-001',
    email: 'vocalist@crypticdoom.com',
    isAdmin: false,
    userMetadata: { full_name: 'Elena Vance' },
  };

  const hijackUser = {
    id: 'user-hijacker-999',
    email: 'hijack@badactor.net',
    isAdmin: false,
    userMetadata: { full_name: 'Bad Actor' },
  };

  const adminUser = {
    id: 'admin-curator-001',
    email: 'admin@nexuscore.fm',
    isAdmin: true,
    userMetadata: { full_name: 'Nexus Admin' },
  };

  beforeEach(() => {
    tempClaimsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-band-claims-test-'));
    tempClaimsFile = path.join(tempClaimsDir, 'band_claims.json');
  });

  afterEach(() => {
    try {
      fs.rmSync(tempClaimsDir, { recursive: true, force: true });
    } catch {
      // Ignore cleanup errors
    }
  });

  it('detects unclaimed seeded vs pending vs verified bands and enforces anti-hijack edit locks', () => {
    const unclaimedBand = {
      id: 'band-seed-1',
      name: 'Cryptic Doom',
      is_seeded: true,
      owner_id: null,
      verification_status: 'unclaimed',
      is_verified: false,
    };

    expect(isBandUnclaimedSeeded(unclaimedBand)).toBe(true);
    expect(isBandClaimPending(unclaimedBand)).toBe(false);
    expect(isBandVerified(unclaimedBand)).toBe(false);
    expect(canUserEditBand(unclaimedBand, { id: claimantUser.id, email: claimantUser.email })).toBe(false);

    const pendingBand = {
      ...unclaimedBand,
      verification_status: 'pending_verification',
      claimed_by_user_id: claimantUser.id,
      owner_id: null,
    };

    expect(isBandUnclaimedSeeded(pendingBand)).toBe(false);
    expect(isBandClaimPending(pendingBand)).toBe(true);
    expect(isBandVerified(pendingBand)).toBe(false);
    // Strict anti-hijack lock: even the claimant cannot edit until admin approves
    expect(canUserEditBand(pendingBand, { id: claimantUser.id, email: claimantUser.email })).toBe(false);
    expect(canUserEditBand(pendingBand, { id: hijackUser.id, email: hijackUser.email })).toBe(false);

    const verifiedBand = {
      ...pendingBand,
      verification_status: 'verified',
      is_verified: true,
      owner_id: claimantUser.id,
    };

    expect(isBandUnclaimedSeeded(verifiedBand)).toBe(false);
    expect(isBandClaimPending(verifiedBand)).toBe(false);
    expect(isBandVerified(verifiedBand)).toBe(true);
    expect(canUserEditBand(verifiedBand, { id: claimantUser.id, email: claimantUser.email })).toBe(true);
    expect(canUserEditBand(verifiedBand, { id: hijackUser.id, email: hijackUser.email })).toBe(false);
    expect(canUserEditBand(verifiedBand, { id: adminUser.id, email: adminUser.email, is_admin: true })).toBe(true);

    const token = generateBandClaimToken();
    expect(isValidClaimTokenFormat(token)).toBe(true);
  });

  it('submits pending claim without transferring ownership and blocks duplicate claims (409)', async () => {
    seedSupabaseTable('bands', [
      {
        id: 'band-seed-101',
        band_name: 'Tombstone Ritual',
        owner_id: null,
        creator_id: null,
        verification_status: 'unclaimed',
        is_verified: false,
      },
    ]);

    const invalidResult = await submitBandClaimRequest({
      supabase: mockSupabaseClient,
      bandId: 'band-seed-101',
      user: claimantUser,
      bandRole: 'Vocals',
      contactEmail: 'invalid-email',
      bandcampUrl: 'https://tombstoneritual.bandcamp.com',
      claimsFilePath: tempClaimsFile,
    });
    expect(invalidResult.statusCode).toBe(400);

    const missingLinkResult = await submitBandClaimRequest({
      supabase: mockSupabaseClient,
      bandId: 'band-seed-101',
      user: claimantUser,
      bandRole: 'Vocals',
      contactEmail: 'vocals@tombstoneritual.com',
      claimsFilePath: tempClaimsFile,
    });
    expect(missingLinkResult.statusCode).toBe(400);

    const submitResult = await submitBandClaimRequest({
      supabase: mockSupabaseClient,
      bandId: 'band-seed-101',
      user: claimantUser,
      bandName: 'Tombstone Ritual',
      bandRole: 'Vocals / Guitar',
      contactEmail: 'vocals@tombstoneritual.com',
      bandcampUrl: 'https://tombstoneritual.bandcamp.com',
      proofNotes: 'Code posted in Bandcamp bio',
      claimsFilePath: tempClaimsFile,
    });

    expect(submitResult.statusCode).toBe(200);
    expect(submitResult.body.success).toBe(true);
    expect(submitResult.body.claim.verification_status).toBe('pending_verification');
    expect(submitResult.body.claim.claimed_by_user_id).toBe(claimantUser.id);
    expect(submitResult.body.claim.owner_id).toBeNull();
    expect(submitResult.body.claim.claim_token).toMatch(/^NX-CLAIM-[A-Z0-9]{6}$/);

    // Verify Supabase band row stays locked (owner_id still null, is_verified false)
    const bandRows = getSupabaseTableRows('bands');
    expect(bandRows[0].owner_id).toBeNull();
    expect(bandRows[0].is_verified).toBe(false);
    expect(bandRows[0].verification_status).toBe('pending_verification');
    expect(bandRows[0].claimed_by_user_id).toBe(claimantUser.id);

    // Duplicate claim by a hijacker must be blocked with 409
    const duplicateResult = await submitBandClaimRequest({
      supabase: mockSupabaseClient,
      bandId: 'band-seed-101',
      user: hijackUser,
      bandRole: 'Manager',
      contactEmail: 'hijack@badactor.net',
      instagramUrl: 'https://instagram.com/fake',
      claimsFilePath: tempClaimsFile,
    });
    expect(duplicateResult.statusCode).toBe(409);
  });

  it('enforces admin guard and code check on approval, transfers owner_id, and starts 14-day trial for eligible claimant', async () => {
    const nowMs = Date.parse('2026-12-15T18:00:00.000Z');
    seedSupabaseTable('bands', [
      {
        id: 'band-seed-202',
        band_name: 'Rot Chapel',
        owner_id: null,
        creator_id: null,
        verification_status: 'unclaimed',
        is_verified: false,
      },
    ]);
    seedSupabaseTable('profiles', [
      {
        id: claimantUser.id,
        email: claimantUser.email,
        sub_tier: 'free_for_life',
        subscription_tier: 'free_for_life',
        had_paid_subscription: false,
        prior_verified_band_trial: false,
        created_at: new Date(nowMs - 20 * DAY_MS).toISOString(),
        band_metadata: {},
      },
    ]);

    const sub = await submitBandClaimRequest({
      supabase: mockSupabaseClient,
      bandId: 'band-seed-202',
      user: claimantUser,
      bandName: 'Rot Chapel',
      bandRole: 'Drums',
      contactEmail: 'drums@rotchapel.com',
      metalArchivesUrl: 'https://www.metal-archives.com/bands/Rot_Chapel/1',
      claimsFilePath: tempClaimsFile,
    });
    const issuedToken = sub.body.claim.claim_token;

    // Non-admin approval must fail with 403
    const nonAdminApprove = await approveBandClaimRequest({
      supabase: mockSupabaseClient,
      bandId: 'band-seed-202',
      adminUser: hijackUser,
      verificationCode: issuedToken,
      nowMs,
      claimsFilePath: tempClaimsFile,
    });
    expect(nonAdminApprove.statusCode).toBe(403);

    // Mismatched verification code must fail with 400
    const badCodeApprove = await approveBandClaimRequest({
      supabase: mockSupabaseClient,
      bandId: 'band-seed-202',
      adminUser,
      verificationCode: 'NX-CLAIM-WRONG1',
      nowMs,
      claimsFilePath: tempClaimsFile,
    });
    expect(badCodeApprove.statusCode).toBe(400);

    // Valid admin approval transfers ownership & triggers 14-day Touring Pro Trial
    const approved = await approveBandClaimRequest({
      supabase: mockSupabaseClient,
      bandId: 'band-seed-202',
      adminUser,
      verificationCode: issuedToken,
      nowMs,
      claimsFilePath: tempClaimsFile,
    });

    expect(approved.statusCode).toBe(200);
    expect(approved.body.band.owner_id).toBe(claimantUser.id);
    expect(approved.body.band.verification_status).toBe('verified');
    expect(approved.body.band.is_verified).toBe(true);
    expect(approved.body.trialApplied).toBe(true);
    expect(approved.body.trialStartedAt).toBe(new Date(nowMs).toISOString());
    expect(approved.body.trialEndsAt).toBe(new Date(nowMs + TRIAL_DURATION_DAYS * DAY_MS).toISOString());

    const bandRows = getSupabaseTableRows('bands');
    expect(bandRows[0].owner_id).toBe(claimantUser.id);
    expect(bandRows[0].verification_status).toBe('verified');
    expect(bandRows[0].is_verified).toBe(true);

    const profileRows = getSupabaseTableRows('profiles');
    expect(profileRows[0].trial_started_at).toBe(new Date(nowMs).toISOString());
    expect(profileRows[0].trial_ends_at).toBe(new Date(nowMs + TRIAL_DURATION_DAYS * DAY_MS).toISOString());
    expect(profileRows[0].prior_verified_band_trial).toBe(true);

    // Subsequent claim attempt on already-verified band must fail with 409
    const postVerifyClaim = await submitBandClaimRequest({
      supabase: mockSupabaseClient,
      bandId: 'band-seed-202',
      user: hijackUser,
      bandRole: 'Bass',
      contactEmail: 'bass@rotchapel.com',
      bandcampUrl: 'https://rotchapel.bandcamp.com',
      claimsFilePath: tempClaimsFile,
    });
    expect(postVerifyClaim.statusCode).toBe(409);
  });

  it('does NOT reset 14-day trial on approval if claimant had a prior paid subscription or prior verified band trial', async () => {
    const nowMs = Date.parse('2026-12-15T18:00:00.000Z');
    seedSupabaseTable('bands', [
      {
        id: 'band-seed-303',
        band_name: 'Ash Coffin',
        owner_id: null,
        verification_status: 'unclaimed',
        is_verified: false,
      },
      {
        id: 'band-seed-304',
        band_name: 'Iron Gallows',
        owner_id: null,
        verification_status: 'unclaimed',
        is_verified: false,
      },
    ]);
    seedSupabaseTable('profiles', [
      {
        id: 'user-prior-paid',
        email: 'paid@ashcoffin.com',
        had_paid_subscription: true,
        sub_tier: 'free_for_life',
        band_metadata: {},
      },
      {
        id: 'user-prior-trial',
        email: 'repeat@irongallows.com',
        had_paid_subscription: false,
        prior_verified_band_trial: true,
        band_metadata: { trial_approved_band_id: 'other-band-1' },
      },
    ]);

    await submitBandClaimRequest({
      supabase: mockSupabaseClient,
      bandId: 'band-seed-303',
      user: { id: 'user-prior-paid', email: 'paid@ashcoffin.com', isAdmin: false },
      bandRole: 'Guitar',
      contactEmail: 'paid@ashcoffin.com',
      bandcampUrl: 'https://ashcoffin.bandcamp.com',
      claimsFilePath: tempClaimsFile,
    });

    const paidApproval = await approveBandClaimRequest({
      supabase: mockSupabaseClient,
      bandId: 'band-seed-303',
      adminUser,
      nowMs,
      claimsFilePath: tempClaimsFile,
    });
    expect(paidApproval.statusCode).toBe(200);
    expect(paidApproval.body.band.owner_id).toBe('user-prior-paid');
    expect(paidApproval.body.trialApplied).toBe(false);

    await submitBandClaimRequest({
      supabase: mockSupabaseClient,
      bandId: 'band-seed-304',
      user: { id: 'user-prior-trial', email: 'repeat@irongallows.com', isAdmin: false },
      bandRole: 'Vocals',
      contactEmail: 'repeat@irongallows.com',
      instagramUrl: 'https://instagram.com/irongallows',
      claimsFilePath: tempClaimsFile,
    });

    const repeatApproval = await approveBandClaimRequest({
      supabase: mockSupabaseClient,
      bandId: 'band-seed-304',
      adminUser,
      nowMs,
      claimsFilePath: tempClaimsFile,
    });
    expect(repeatApproval.statusCode).toBe(200);
    expect(repeatApproval.body.band.owner_id).toBe('user-prior-trial');
    expect(repeatApproval.body.trialApplied).toBe(false);
  });

  it('rejects claims with admin guard and unlocks the band back to unclaimed archive', async () => {
    seedSupabaseTable('bands', [
      {
        id: 'band-seed-404',
        band_name: 'Vile Altar',
        owner_id: null,
        verification_status: 'unclaimed',
        is_verified: false,
      },
    ]);

    await submitBandClaimRequest({
      supabase: mockSupabaseClient,
      bandId: 'band-seed-404',
      user: hijackUser,
      bandRole: 'Manager',
      contactEmail: 'fake@badactor.net',
      facebookUrl: 'https://facebook.com/vilealtar',
      claimsFilePath: tempClaimsFile,
    });

    const nonAdminReject = await rejectBandClaimRequest({
      supabase: mockSupabaseClient,
      bandId: 'band-seed-404',
      adminUser: claimantUser,
      reason: 'Unauthorized',
      claimsFilePath: tempClaimsFile,
    });
    expect(nonAdminReject.statusCode).toBe(403);

    const rejected = await rejectBandClaimRequest({
      supabase: mockSupabaseClient,
      bandId: 'band-seed-404',
      adminUser,
      reason: 'Token not found on Bandcamp bio',
      claimsFilePath: tempClaimsFile,
    });
    expect(rejected.statusCode).toBe(200);
    expect(rejected.body.claim.verification_status).toBe('rejected');

    const bandRows = getSupabaseTableRows('bands');
    expect(bandRows[0].verification_status).toBe('unclaimed');
    expect(bandRows[0].owner_id).toBeNull();
    expect(bandRows[0].is_verified).toBe(false);

    const storedClaims = await loadBandClaimsStore(tempClaimsFile);
    expect(storedClaims[0].verification_status).toBe('rejected');
  });

  it('client trial helper evaluates eligibility and applies verified band trial cleanly', () => {
    const nowMs = Date.parse('2026-12-15T18:00:00.000Z');
    const eligibleProfile = {
      id: 'client-user-1',
      sub_tier: 'free_for_life',
      had_paid_subscription: false,
      prior_verified_band_trial: false,
    };

    expect(canStartTrialOnBandVerification(eligibleProfile, 'band-x')).toBe(true);
    const applied = applyVerifiedBandClaimTrial(eligibleProfile, 'band-x', nowMs);
    expect(applied.trialApplied).toBe(true);
    expect(applied.updatedProfile.prior_verified_band_trial).toBe(true);
    expect(applied.trial_ends_at).toBe(new Date(nowMs + TRIAL_DURATION_DAYS * DAY_MS).toISOString());

    // Second band claim for same profile should not restart trial
    expect(canStartTrialOnBandVerification(applied.updatedProfile, 'band-y')).toBe(false);
    const secondApplied = applyVerifiedBandClaimTrial(applied.updatedProfile, 'band-y', nowMs + DAY_MS);
    expect(secondApplied.trialApplied).toBe(false);

    // Prior paid user should not restart trial
    expect(
      canStartTrialOnBandVerification(
        { id: 'client-paid-1', stripe_subscription_id: 'sub_123' },
        'band-z'
      )
    ).toBe(false);
  });
});
