import { describe, it, expect, beforeEach } from 'vitest';
import {
  getAccountBillingStatus,
  hasSeenTrialWelcome,
  markTrialWelcomeSeen,
  isTrialReminderDismissedToday,
  dismissTrialReminderForToday,
  isUnrestrictedBillingAccount,
  hasClosedAdminTrialPreview,
  closeAdminTrialPreview,
  TRIAL_DURATION_DAYS,
  DAY_MS,
} from '../utils/trialUtils';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { BAND_PORTAL_BILLING } from '../config/billingMatrix';
import {
  createPromoCodeRecord,
  redeemPromoCodeForUser,
  revokePromoCodeRecord,
} from '../../server/services/promoCodeService';

describe('14-Day Free Trial Lifecycle & getAccountBillingStatus', () => {
  const BASE_NOW = Date.parse('2026-12-15T12:00:00.000Z');

  beforeEach(() => {
    localStorage.clear();
  });

  it('grants active 14-day Touring Pro trial access from created_at with full write access', () => {
    const startedAt = new Date(BASE_NOW - 2 * DAY_MS).toISOString();
    const status = getAccountBillingStatus(
      { id: 'user_trial_1', created_at: startedAt, sub_tier: 'free_for_life' },
      null,
      BASE_NOW
    );

    expect(status.state).toBe('trial_active');
    expect(status.effectiveTier).toBe('touring_pro');
    expect(status.daysRemaining).toBe(TRIAL_DURATION_DAYS - 2);
    expect(status.isWriteLocked).toBe(false);
    expect(status.bandProfileLimit).toBe(BAND_PORTAL_BILLING.tiers.touring_pro.bandProfileLimit);
    expect(status.trialStartedAt).toBe(startedAt);
    expect(status.formattedTrialEndDate).toBeTruthy();
  });

  it('accurately computes <= 3 days remaining reminder threshold from trial_started_at', () => {
    const startedAt = new Date(BASE_NOW - 11.5 * DAY_MS).toISOString();
    const status = getAccountBillingStatus(
      { id: 'user_trial_soon', trial_started_at: startedAt, sub_tier: 'free_for_life' },
      null,
      BASE_NOW
    );

    expect(status.state).toBe('trial_active');
    expect(status.daysRemaining).toBe(3);
    expect(status.isWriteLocked).toBe(false);
  });

  it('transitions cleanly to trial_expired_free with write lock after 14 days when unsubscribed', () => {
    const startedAt = new Date(BASE_NOW - 16 * DAY_MS).toISOString();
    const status = getAccountBillingStatus(
      { id: 'user_expired_1', created_at: startedAt, sub_tier: 'free_for_life' },
      null,
      BASE_NOW
    );

    expect(status.state).toBe('trial_expired_free');
    expect(status.effectiveTier).toBe('free_for_life');
    expect(status.daysRemaining).toBe(0);
    expect(status.isWriteLocked).toBe(true);
    expect(status.bandProfileLimit).toBe(1);
    expect(status.teamSeatLimit).toBe(1);
  });

  it('unlocks subscribed accounts (Touring Pro, Touring Pro Ultra, Per Tour, Per Show) even past 14 days', () => {
    const oldCreatedAt = new Date(BASE_NOW - 90 * DAY_MS).toISOString();

    const proStatus = getAccountBillingStatus(
      { id: 'u_pro', created_at: oldCreatedAt, sub_tier: 'touring_pro', subscription_status: 'active' },
      null,
      BASE_NOW
    );
    expect(proStatus.state).toBe('subscribed');
    expect(proStatus.isWriteLocked).toBe(false);
    expect(proStatus.bandProfileLimit).toBe(BAND_PORTAL_BILLING.tiers.touring_pro.bandProfileLimit);

    const proPlusStatus = getAccountBillingStatus(
      { id: 'u_pro_plus', created_at: oldCreatedAt, subscription_tier: 'touring_pro_plus' },
      null,
      BASE_NOW
    );
    expect(proPlusStatus.state).toBe('subscribed');
    expect(proPlusStatus.effectiveTier).toBe('touring_pro_plus');
    expect(proPlusStatus.bandProfileLimit).toBe(
      BAND_PORTAL_BILLING.tiers.touring_pro_plus.bandProfileLimit
    );

    const perTourStatus = getAccountBillingStatus(
      { id: 'u_pass', created_at: oldCreatedAt, sub_tier: 'per_tour' },
      null,
      BASE_NOW
    );
    expect(perTourStatus.state).toBe('subscribed');
    expect(perTourStatus.effectiveTier).toBe('per_tour');
    expect(perTourStatus.isWriteLocked).toBe(false);
  });

  it('tracks Day-0 trial welcome and daily reminder dismissal per user ID', () => {
    const userA = { id: 'user_a_123' };
    const userB = { id: 'user_b_456' };

    expect(hasSeenTrialWelcome(userA)).toBe(false);
    markTrialWelcomeSeen(userA);
    expect(hasSeenTrialWelcome(userA)).toBe(true);
    expect(hasSeenTrialWelcome(userB)).toBe(false);

    expect(isTrialReminderDismissedToday(userA)).toBe(false);
    dismissTrialReminderForToday(userA);
    expect(isTrialReminderDismissedToday(userA)).toBe(true);
    expect(isTrialReminderDismissedToday(userB)).toBe(false);
  });

  it('grants unrestricted non-locked status to admin accounts and persists banner preview close', () => {
    const adminProfile = {
      id: '5403162d-1947-43aa-b5f6-38a1bd2a1b80',
      email: 'goregrindsickness@gmail.com',
      created_at: new Date(BASE_NOW - 120 * DAY_MS).toISOString(),
      sub_tier: 'free_for_life',
    };

    expect(isUnrestrictedBillingAccount(adminProfile)).toBe(true);
    const status = getAccountBillingStatus(adminProfile, null, BASE_NOW);
    expect(status.state).toBe('subscribed');
    expect(status.isWriteLocked).toBe(false);
    expect(status.bandProfileLimit).toBe(999);
    expect(status.teamSeatLimit).toBe(999);

    expect(hasClosedAdminTrialPreview(adminProfile)).toBe(false);
    closeAdminTrialPreview(adminProfile);
    expect(hasClosedAdminTrialPreview(adminProfile)).toBe(true);
  });
});

describe('Founder Lifetime Comp & Gift Promo Code Redemption', () => {
  const BASE_NOW = Date.parse('2026-12-16T12:00:00.000Z');

  it('automatically assigns Touring Pro Ultra Free for Life to founder account even if DB sub_tier is free', () => {
    const founderProfile = {
      id: '5403162d-1947-43aa-b5f6-38a1bd2a1b80',
      email: 'goregrindsickness@gmail.com',
      created_at: new Date(BASE_NOW - 180 * DAY_MS).toISOString(),
      sub_tier: 'free_for_life',
    };

    const status = getAccountBillingStatus(founderProfile, null, BASE_NOW);
    expect(status.state).toBe('subscribed');
    expect(status.effectiveTier).toBe('touring_pro_plus');
    expect(status.isLifetimeComp).toBe(true);
    expect(status.isWriteLocked).toBe(false);
    expect(status.bandProfileLimit).toBe(999);
  });

  it('unlocks active 1-month/6-month/1-year promo grants and cleanly expires them once past expiresAt', () => {
    const oldCreatedAt = new Date(BASE_NOW - 60 * DAY_MS).toISOString();
    const futureExpiry = new Date(BASE_NOW + 30 * DAY_MS).toISOString();
    const pastExpiry = new Date(BASE_NOW - 2 * DAY_MS).toISOString();

    const activeGiftStatus = getAccountBillingStatus(
      {
        id: 'gifted_user_1',
        created_at: oldCreatedAt,
        sub_tier: 'touring_pro',
        band_metadata: {
          promo_grant: {
            code: 'NEXUS-1M-TEST1234',
            tier: 'touring_pro',
            durationPreset: '1_month',
            grantedAt: new Date(BASE_NOW).toISOString(),
            expiresAt: futureExpiry,
            isLifetime: false,
          },
        },
      },
      null,
      BASE_NOW
    );
    expect(activeGiftStatus.state).toBe('subscribed');
    expect(activeGiftStatus.effectiveTier).toBe('touring_pro');
    expect(activeGiftStatus.isWriteLocked).toBe(false);
    expect(activeGiftStatus.promoCode).toBe('NEXUS-1M-TEST1234');
    expect(activeGiftStatus.formattedPromoEndDate).toBeTruthy();

    const expiredGiftStatus = getAccountBillingStatus(
      {
        id: 'gifted_user_2',
        created_at: oldCreatedAt,
        sub_tier: 'touring_pro',
        band_metadata: {
          promo_grant: {
            code: 'NEXUS-1M-OLD12345',
            tier: 'touring_pro',
            durationPreset: '1_month',
            grantedAt: new Date(BASE_NOW - 32 * DAY_MS).toISOString(),
            expiresAt: pastExpiry,
            isLifetime: false,
          },
        },
      },
      null,
      BASE_NOW
    );
    expect(expiredGiftStatus.state).toBe('trial_expired_free');
    expect(expiredGiftStatus.effectiveTier).toBe('free_for_life');
    expect(expiredGiftStatus.isWriteLocked).toBe(true);
  });

  it('creates, redeems, prevents duplicate/over-limit use, and revokes gift promo codes on server store', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-promo-test-'));
    const storeFile = path.join(tmpDir, 'billing_promo_codes.json');

    try {
      const created1M = createPromoCodeRecord(
        {
          tier: 'touring_pro',
          durationPreset: '1_month',
          maxUses: 1,
          note: 'Free month gift',
          createdBy: 'goregrindsickness@gmail.com',
        },
        storeFile
      );
      expect(created1M.error).toBeUndefined();
      expect(created1M.record?.code).toMatch(/^NEXUS-1M-[A-Z0-9]{8}$/);
      expect(created1M.record?.durationDays).toBe(30);

      const redeemed = redeemPromoCodeForUser(
        {
          code: created1M.record!.code,
          userId: 'user_gift_recipient_1',
          userEmail: 'band@example.com',
          nowMs: BASE_NOW,
        },
        storeFile
      );
      expect(redeemed.error).toBeUndefined();
      expect(redeemed.grant?.tier).toBe('touring_pro');
      expect(redeemed.grant?.isLifetime).toBe(false);
      expect(redeemed.grant?.expiresAt).toBe(new Date(BASE_NOW + 30 * DAY_MS).toISOString());

      // Same user or second user cannot reuse a 1-use code
      const duplicate = redeemPromoCodeForUser(
        {
          code: created1M.record!.code,
          userId: 'user_gift_recipient_2',
          nowMs: BASE_NOW,
        },
        storeFile
      );
      expect(duplicate.error).toBeTruthy();

      // 6-month and 1-year gifts + revocation
      const created1Y = createPromoCodeRecord(
        {
          tier: 'touring_pro_plus',
          durationPreset: '1_year',
          maxUses: 2,
          customCode: 'VIP-YEAR-2026',
          createdBy: 'goregrindsickness@gmail.com',
        },
        storeFile
      );
      expect(created1Y.record?.code).toBe('VIP-YEAR-2026');
      expect(created1Y.record?.durationDays).toBe(365);

      const revoked = revokePromoCodeRecord('VIP-YEAR-2026', storeFile);
      expect(revoked.revoked).toBe(true);

      const afterRevoke = redeemPromoCodeForUser(
        {
          code: 'VIP-YEAR-2026',
          userId: 'user_after_revoke',
          nowMs: BASE_NOW,
        },
        storeFile
      );
      expect(afterRevoke.error).toMatch(/no longer active/i);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
