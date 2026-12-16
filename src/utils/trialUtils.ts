import { BAND_PORTAL_BILLING } from '../config/billingMatrix';
import { safeSetLocalStorageItem } from './safeStorage';
import { executeWithSchemaResilience } from '../services/schemaResilienceService';
import { isClientAdmin } from './apiConfig';

export const TRIAL_DURATION_DAYS = 14;
export const TRIAL_DURATION_MS = TRIAL_DURATION_DAYS * 24 * 60 * 60 * 1000;
export const DAY_MS = 24 * 60 * 60 * 1000;

export const TRIAL_START_STORAGE_PREFIX = 'nexus_trial_started_at_';
export const TRIAL_WELCOME_SEEN_PREFIX = 'nexus_trial_welcome_seen_';
export const TRIAL_REMINDER_DISMISSED_PREFIX = 'nexus_trial_reminder_dismissed_';
export const ADMIN_TRIAL_PREVIEW_CLOSED_PREFIX = 'nexus_admin_trial_preview_closed_';

export type AccountBillingState =
  | 'trial_active'
  | 'trial_expired_free'
  | 'subscribed';

export type EffectiveBandTier =
  | 'touring_pro'
  | 'touring_pro_plus'
  | 'per_tour'
  | 'per_show'
  | 'free_for_life';

export interface AccountBillingStatus {
  state: AccountBillingState;
  daysRemaining: number;
  trialStartedAt: string | null;
  trialEndsAt: string | null;
  effectiveTier: EffectiveBandTier;
  isWriteLocked: boolean;
  bandProfileLimit: number;
  teamSeatLimit: number;
  monthlyBoostTokens: number;
  formattedTrialEndDate: string | null;
  isLifetimeComp?: boolean;
  promoCode?: string | null;
  promoExpiresAt?: string | null;
  formattedPromoEndDate?: string | null;
}

const resolveUserStorageKey = (userProfile?: any): string => {
  const id = userProfile?.id || userProfile?.uid || userProfile?.email || 'guest';
  return String(id).trim().toLowerCase().replace(/[^a-z0-9_-]/g, '_');
};

const parseIsoOrEpochMs = (val: unknown): number | null => {
  if (typeof val === 'number' && Number.isFinite(val) && val > 0) {
    return val;
  }
  if (typeof val === 'string' && val.trim()) {
    const asNum = Number(val);
    if (Number.isFinite(asNum) && asNum > 1_000_000_000_000) {
      return asNum;
    }
    const parsed = Date.parse(val);
    if (!Number.isNaN(parsed)) {
      return parsed;
    }
  }
  return null;
};

export const formatTrialDate = (isoOrDate: string | Date | null | undefined): string | null => {
  if (!isoOrDate) return null;
  const d = typeof isoOrDate === 'string' ? new Date(isoOrDate) : isoOrDate;
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
};

const normalizePaidTier = (raw?: string | null): EffectiveBandTier | null => {
  const cleaned = String(raw || '').trim().toLowerCase().replace(/-/g, '_');
  if (!cleaned) return null;
  if (cleaned === 'touring_pro_plus' || cleaned === 'band_pro_plus') return 'touring_pro_plus';
  if (
    cleaned === 'touring_pro' ||
    cleaned === 'band_pro' ||
    cleaned === 'power_user_pro' ||
    cleaned === 'enterprise_circuit'
  ) {
    return 'touring_pro';
  }
  if (cleaned === 'per_tour') return 'per_tour';
  if (cleaned === 'per_show') return 'per_show';
  return null;
};

/**
 * Resolves the authoritative trial start and end timestamps for a user profile.
 * Priority: explicit trial_started_at/trial_ends_at -> profiles.created_at -> user-scoped localStorage -> legacy storage.
 */
export function resolveTrialWindow(userProfile?: any): {
  trialStartedAtMs: number | null;
  trialEndsAtMs: number | null;
} {
  const explicitStart =
    parseIsoOrEpochMs(userProfile?.trial_started_at) ??
    parseIsoOrEpochMs(userProfile?.band_metadata?.trial_started_at) ??
    parseIsoOrEpochMs(userProfile?.billing?.trial_started_at);

  const explicitEnd =
    parseIsoOrEpochMs(userProfile?.trial_ends_at) ??
    parseIsoOrEpochMs(userProfile?.band_metadata?.trial_ends_at) ??
    parseIsoOrEpochMs(userProfile?.billing?.trial_ends_at);

  if (explicitStart && explicitEnd) {
    return { trialStartedAtMs: explicitStart, trialEndsAtMs: explicitEnd };
  }
  if (explicitStart) {
    return {
      trialStartedAtMs: explicitStart,
      trialEndsAtMs: explicitStart + TRIAL_DURATION_MS,
    };
  }
  if (explicitEnd) {
    return {
      trialStartedAtMs: explicitEnd - TRIAL_DURATION_MS,
      trialEndsAtMs: explicitEnd,
    };
  }

  const createdMs = parseIsoOrEpochMs(userProfile?.created_at);
  if (createdMs) {
    return {
      trialStartedAtMs: createdMs,
      trialEndsAtMs: createdMs + TRIAL_DURATION_MS,
    };
  }

  if (typeof window !== 'undefined') {
    try {
      const userKey = resolveUserStorageKey(userProfile);
      const userStored = parseIsoOrEpochMs(
        localStorage.getItem(`${TRIAL_START_STORAGE_PREFIX}${userKey}`)
      );
      if (userStored) {
        return {
          trialStartedAtMs: userStored,
          trialEndsAtMs: userStored + TRIAL_DURATION_MS,
        };
      }
      const legacyStored = parseIsoOrEpochMs(localStorage.getItem('tally_trial_start_time'));
      if (legacyStored) {
        return {
          trialStartedAtMs: legacyStored,
          trialEndsAtMs: legacyStored + TRIAL_DURATION_MS,
        };
      }
    } catch {
      // Ignore storage access errors
    }
  }

  return { trialStartedAtMs: null, trialEndsAtMs: null };
}

export function isUnrestrictedBillingAccount(userProfile?: any): boolean {
  if (!userProfile || typeof userProfile !== 'object') return false;
  if (isClientAdmin(userProfile)) return true;
  if (
    userProfile.unrestricted_access === true ||
    userProfile.band_metadata?.unrestricted_access === true
  ) {
    return true;
  }
  return false;
}

/**
 * Single source of truth for a Band Workspace account's 14-day trial and subscription status.
 */
export function getAccountBillingStatus(
  userProfile?: any,
  activePlanFallback?: string | null,
  nowMs: number = Date.now()
): AccountBillingStatus {
  if (isUnrestrictedBillingAccount(userProfile)) {
    return {
      state: 'subscribed',
      daysRemaining: 0,
      trialStartedAt: null,
      trialEndsAt: null,
      effectiveTier: 'touring_pro_plus',
      isWriteLocked: false,
      bandProfileLimit: 999,
      teamSeatLimit: 999,
      monthlyBoostTokens: 999,
      formattedTrialEndDate: null,
      isLifetimeComp: true,
      promoCode: null,
      promoExpiresAt: null,
      formattedPromoEndDate: null,
    };
  }

  // Evaluate gifted promo membership grant (1 month, 6 months, 1 year, or lifetime)
  const promoGrant =
    userProfile?.promo_grant ||
    userProfile?.band_metadata?.promo_grant ||
    null;

  const hasActiveStripeSub =
    typeof userProfile?.stripe_subscription_id === 'string' &&
    userProfile.stripe_subscription_id.trim().startsWith('sub_');

  let hasExpiredPromoOnly = false;
  if (promoGrant && typeof promoGrant === 'object') {
    const promoTier = normalizePaidTier(promoGrant.tier);
    const isLifetimePromo = promoGrant.isLifetime === true || promoGrant.is_lifetime === true;
    const promoEndMs = parseIsoOrEpochMs(promoGrant.expiresAt ?? promoGrant.expires_at);

    if (promoTier && (isLifetimePromo || (promoEndMs !== null && promoEndMs > nowMs))) {
      const tierCfg =
        promoTier === 'touring_pro_plus'
          ? BAND_PORTAL_BILLING.tiers.touring_pro_plus
          : promoTier === 'touring_pro'
            ? BAND_PORTAL_BILLING.tiers.touring_pro
            : null;
      const promoIso = promoEndMs ? new Date(promoEndMs).toISOString() : null;
      return {
        state: 'subscribed',
        daysRemaining: promoEndMs ? Math.max(1, Math.ceil((promoEndMs - nowMs) / DAY_MS)) : 0,
        trialStartedAt: null,
        trialEndsAt: null,
        effectiveTier: promoTier,
        isWriteLocked: false,
        bandProfileLimit: tierCfg ? tierCfg.bandProfileLimit : 1,
        teamSeatLimit: tierCfg ? tierCfg.teamSeatLimit : 10,
        monthlyBoostTokens: tierCfg ? tierCfg.monthlyBoostTokens : 0,
        formattedTrialEndDate: null,
        isLifetimeComp: isLifetimePromo,
        promoCode: typeof promoGrant.code === 'string' ? promoGrant.code : null,
        promoExpiresAt: promoIso,
        formattedPromoEndDate: promoIso ? formatTrialDate(promoIso) : null,
      };
    }

    if (promoEndMs !== null && promoEndMs <= nowMs && !hasActiveStripeSub) {
      hasExpiredPromoOnly = true;
    }
  }

  const rawSubStatus = String(userProfile?.subscription_status || '').toLowerCase().trim();
  const isExplicitlyCanceled = rawSubStatus === 'canceled' || rawSubStatus === 'unpaid';

  const rawTierStr = String(
    userProfile?.sub_tier || userProfile?.subscription_tier || activePlanFallback || ''
  )
    .trim()
    .toLowerCase();

  const paidTier = !isExplicitlyCanceled && !hasExpiredPromoOnly
    ? normalizePaidTier(userProfile?.sub_tier) ||
      normalizePaidTier(userProfile?.subscription_tier) ||
      normalizePaidTier(activePlanFallback)
    : null;

  if (paidTier) {
    const isEnterprise = rawTierStr === 'enterprise_circuit';
    const tierCfg =
      paidTier === 'touring_pro_plus'
        ? BAND_PORTAL_BILLING.tiers.touring_pro_plus
        : paidTier === 'touring_pro'
          ? BAND_PORTAL_BILLING.tiers.touring_pro
          : null;

    return {
      state: 'subscribed',
      daysRemaining: 0,
      trialStartedAt: null,
      trialEndsAt: null,
      effectiveTier: paidTier,
      isWriteLocked: false,
      bandProfileLimit: isEnterprise ? 999 : tierCfg ? tierCfg.bandProfileLimit : 1,
      teamSeatLimit: isEnterprise ? 999 : tierCfg ? tierCfg.teamSeatLimit : 10,
      monthlyBoostTokens: tierCfg ? tierCfg.monthlyBoostTokens : 0,
      formattedTrialEndDate: null,
      isLifetimeComp: false,
      promoCode: null,
      promoExpiresAt: null,
      formattedPromoEndDate: null,
    };
  }

  const { trialStartedAtMs, trialEndsAtMs } = resolveTrialWindow(userProfile);

  // If no timestamp exists yet (brand-new session before initialization), treat as Day 1 active trial
  const effectiveStartMs = trialStartedAtMs ?? nowMs;
  const effectiveEndMs = trialEndsAtMs ?? effectiveStartMs + TRIAL_DURATION_MS;
  const trialStartedAt = new Date(effectiveStartMs).toISOString();
  const trialEndsAt = new Date(effectiveEndMs).toISOString();
  const formattedTrialEndDate = formatTrialDate(trialEndsAt);

  const remainingMs = effectiveEndMs - nowMs;
  if (remainingMs > 0) {
    const daysRemaining = Math.max(1, Math.ceil(remainingMs / DAY_MS));
    return {
      state: 'trial_active',
      daysRemaining,
      trialStartedAt,
      trialEndsAt,
      effectiveTier: 'touring_pro',
      isWriteLocked: false,
      bandProfileLimit: BAND_PORTAL_BILLING.tiers.touring_pro.bandProfileLimit,
      teamSeatLimit: BAND_PORTAL_BILLING.tiers.touring_pro.teamSeatLimit,
      monthlyBoostTokens: BAND_PORTAL_BILLING.tiers.touring_pro.monthlyBoostTokens,
      formattedTrialEndDate,
    };
  }

  return {
    state: 'trial_expired_free',
    daysRemaining: 0,
    trialStartedAt,
    trialEndsAt,
    effectiveTier: 'free_for_life',
    isWriteLocked: true,
    bandProfileLimit: 1,
    teamSeatLimit: 1,
    monthlyBoostTokens: 0,
    formattedTrialEndDate,
  };
}

/**
 * Ensures trial_started_at and trial_ends_at are persisted once per user (falling back to profiles.created_at).
 */
export async function persistTrialStartIfMissing(
  userProfile: any,
  supabase?: any
): Promise<{ trial_started_at: string; trial_ends_at: string } | null> {
  if (!userProfile) return null;

  const existingStart =
    parseIsoOrEpochMs(userProfile.trial_started_at) ??
    parseIsoOrEpochMs(userProfile.band_metadata?.trial_started_at);
  const existingEnd =
    parseIsoOrEpochMs(userProfile.trial_ends_at) ??
    parseIsoOrEpochMs(userProfile.band_metadata?.trial_ends_at);

  const userKey = resolveUserStorageKey(userProfile);
  const createdMs = parseIsoOrEpochMs(userProfile.created_at);
  const storedMs =
    typeof window !== 'undefined'
      ? parseIsoOrEpochMs(localStorage.getItem(`${TRIAL_START_STORAGE_PREFIX}${userKey}`))
      : null;

  const startMs = existingStart ?? createdMs ?? storedMs ?? Date.now();
  const endMs = existingEnd ?? startMs + TRIAL_DURATION_MS;
  const trial_started_at = new Date(startMs).toISOString();
  const trial_ends_at = new Date(endMs).toISOString();

  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(`${TRIAL_START_STORAGE_PREFIX}${userKey}`, trial_started_at);
      localStorage.setItem('tally_trial_start_time', String(startMs));
    } catch {
      // Ignore storage write errors
    }
  }

  // Only perform DB write if missing from profile/band_metadata
  if (existingStart && existingEnd) {
    return { trial_started_at, trial_ends_at };
  }

  const mergedBandMetadata = {
    ...(userProfile.band_metadata && typeof userProfile.band_metadata === 'object'
      ? userProfile.band_metadata
      : {}),
    trial_started_at,
    trial_ends_at,
  };

  if (typeof window !== 'undefined') {
    try {
      const updatedLocal = {
        ...userProfile,
        trial_started_at,
        trial_ends_at,
        band_metadata: mergedBandMetadata,
      };
      safeSetLocalStorageItem('nexus_core_user_profile', updatedLocal);
    } catch {
      // Ignore localStorage failures
    }
  }

  const userId = userProfile.id;
  if (
    supabase &&
    typeof userId === 'string' &&
    userId.length >= 32 &&
    !userId.startsWith('profile_') &&
    !userId.startsWith('guest_')
  ) {
    try {
      await executeWithSchemaResilience(
        async (payload) => await supabase.from('profiles').update(payload).eq('id', userId),
        {
          trial_started_at,
          trial_ends_at,
          band_metadata: mergedBandMetadata,
        }
      );
    } catch {
      // Non-fatal: localStorage + created_at fallback remains authoritative
    }
  }

  return { trial_started_at, trial_ends_at };
}

export function hasSeenTrialWelcome(userProfile?: any): boolean {
  if (typeof window === 'undefined' || !userProfile) return true;
  if (userProfile?.band_metadata?.trial_welcome_seen === true) return true;
  const userKey = resolveUserStorageKey(userProfile);
  try {
    return localStorage.getItem(`${TRIAL_WELCOME_SEEN_PREFIX}${userKey}`) === '1';
  } catch {
    return false;
  }
}

export function markTrialWelcomeSeen(userProfile?: any, supabase?: any): void {
  if (typeof window === 'undefined' || !userProfile) return;
  const userKey = resolveUserStorageKey(userProfile);
  try {
    localStorage.setItem(`${TRIAL_WELCOME_SEEN_PREFIX}${userKey}`, '1');
  } catch {
    // Ignore storage errors
  }

  const userId = userProfile.id;
  if (
    supabase &&
    typeof userId === 'string' &&
    userId.length >= 32 &&
    !userId.startsWith('profile_') &&
    !userId.startsWith('guest_')
  ) {
    const mergedBandMetadata = {
      ...(userProfile.band_metadata && typeof userProfile.band_metadata === 'object'
        ? userProfile.band_metadata
        : {}),
      trial_welcome_seen: true,
    };
    executeWithSchemaResilience(
      async (payload) => await supabase.from('profiles').update(payload).eq('id', userId),
      { band_metadata: mergedBandMetadata }
    ).catch(() => {});
  }
}

export function isTrialReminderDismissedToday(userProfile?: any): boolean {
  if (typeof window === 'undefined' || !userProfile) return false;
  const userKey = resolveUserStorageKey(userProfile);
  const todayKey = new Date().toISOString().slice(0, 10);
  try {
    return localStorage.getItem(`${TRIAL_REMINDER_DISMISSED_PREFIX}${userKey}`) === todayKey;
  } catch {
    return false;
  }
}

export function dismissTrialReminderForToday(userProfile?: any): void {
  if (typeof window === 'undefined' || !userProfile) return;
  const userKey = resolveUserStorageKey(userProfile);
  const todayKey = new Date().toISOString().slice(0, 10);
  try {
    localStorage.setItem(`${TRIAL_REMINDER_DISMISSED_PREFIX}${userKey}`, todayKey);
  } catch {
    // Ignore storage errors
  }
}

export function hasClosedAdminTrialPreview(userProfile?: any): boolean {
  if (typeof window === 'undefined' || !userProfile) return false;
  const userKey = resolveUserStorageKey(userProfile);
  try {
    return localStorage.getItem(`${ADMIN_TRIAL_PREVIEW_CLOSED_PREFIX}${userKey}`) === '1';
  } catch {
    return false;
  }
}

export function closeAdminTrialPreview(userProfile?: any): void {
  if (typeof window === 'undefined' || !userProfile) return;
  const userKey = resolveUserStorageKey(userProfile);
  try {
    localStorage.setItem(`${ADMIN_TRIAL_PREVIEW_CLOSED_PREFIX}${userKey}`, '1');
  } catch {
    // Ignore storage errors
  }
}

export function hasCompletedPaidSubscription(userProfile?: any): boolean {
  if (!userProfile || typeof userProfile !== 'object') return false;
  if (userProfile.had_paid_subscription === true) return true;
  if (userProfile.band_metadata?.had_paid_subscription === true) return true;
  if (typeof userProfile.stripe_subscription_id === 'string' && userProfile.stripe_subscription_id.trim().length > 0) {
    return true;
  }
  const paidSubTier = normalizePaidTier(userProfile.sub_tier) || normalizePaidTier(userProfile.subscription_tier);
  if (paidSubTier) return true;
  const rawSubStatus = String(userProfile.subscription_status || '').toLowerCase().trim();
  if (rawSubStatus === 'active' || rawSubStatus === 'trialing' || rawSubStatus === 'past_due') {
    return true;
  }
  return false;
}

export function hasPriorVerifiedBandTrial(userProfile?: any, bandId?: string): boolean {
  if (!userProfile || typeof userProfile !== 'object') return false;
  if (userProfile.prior_verified_band_trial === true) return true;
  if (userProfile.band_metadata?.prior_verified_band_trial === true) return true;
  const prevApprovedBand = userProfile.band_metadata?.trial_approved_band_id;
  if (prevApprovedBand && (!bandId || String(prevApprovedBand) !== String(bandId))) {
    return true;
  }
  return false;
}

export function canStartTrialOnBandVerification(userProfile?: any, bandId?: string): boolean {
  if (!userProfile) return false;
  return !hasCompletedPaidSubscription(userProfile) && !hasPriorVerifiedBandTrial(userProfile, bandId);
}

export function applyVerifiedBandClaimTrial<T extends Record<string, any>>(
  userProfile: T,
  approvedBandId: string,
  nowMs: number = Date.now()
): {
  trialApplied: boolean;
  trial_started_at?: string;
  trial_ends_at?: string;
  updatedProfile: T;
} {
  if (!canStartTrialOnBandVerification(userProfile, approvedBandId)) {
    return {
      trialApplied: false,
      updatedProfile: userProfile,
    };
  }

  const trial_started_at = new Date(nowMs).toISOString();
  const trial_ends_at = new Date(nowMs + TRIAL_DURATION_MS).toISOString();

  const updatedProfile: T = {
    ...userProfile,
    trial_started_at,
    trial_ends_at,
    prior_verified_band_trial: true,
    band_metadata: {
      ...(userProfile?.band_metadata && typeof userProfile.band_metadata === 'object'
        ? userProfile.band_metadata
        : {}),
      trial_started_at,
      trial_ends_at,
      prior_verified_band_trial: true,
      trial_approved_band_id: approvedBandId,
      trial_welcome_seen: false,
    },
  };

  if (typeof window !== 'undefined') {
    try {
      const userKey = resolveUserStorageKey(userProfile);
      localStorage.setItem(`${TRIAL_START_STORAGE_PREFIX}${userKey}`, trial_started_at);
      localStorage.setItem('tally_trial_start_time', String(nowMs));
      localStorage.removeItem(`${TRIAL_WELCOME_SEEN_PREFIX}${userKey}`);
      const storedRaw = localStorage.getItem('nexus_core_user_profile');
      if (storedRaw) {
        const parsed = JSON.parse(storedRaw);
        if (parsed && String(parsed.id || '') === String(userProfile?.id || '')) {
          safeSetLocalStorageItem('nexus_core_user_profile', {
            ...parsed,
            ...updatedProfile,
          });
        }
      }
    } catch {
      // Ignore storage errors
    }
  }

  return {
    trialApplied: true,
    trial_started_at,
    trial_ends_at,
    updatedProfile,
  };
}

