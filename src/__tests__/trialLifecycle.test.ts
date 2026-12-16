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
import { BAND_PORTAL_BILLING } from '../config/billingMatrix';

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

  it('unlocks subscribed accounts (Touring Pro, Touring Pro+, Per Tour, Per Show) even past 14 days', () => {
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
