export const LABEL_BILLING_MATRIX = {
  trialPeriodDays: 30, // Full 30-day lifecycle trial to evaluate value tools
  tiers: {
    independent_imprint: {
      name: 'INDEPENDENT LABEL',
      monthlyPrice: 29.99,
      annualMonthlyPrice: 23.99, // ~20% savings, billed annually at $287.90
      annualTotalPrice: 287.90,
      rosterArtistLimit: 10,
      adminSeatLimit: 3,
      features: ['catalog_delivery', 'unified_inventory_sheets', 'basic_metrics']
    },
    underground_syndicate: {
      name: 'UNDERGROUND SYNDICATE',
      monthlyPrice: 59.99,
      annualMonthlyPrice: 47.99, // ~20% savings, billed annually at $575.90
      annualTotalPrice: 575.90,
      rosterArtistLimit: 25,
      adminSeatLimit: 10,
      features: ['catalog_delivery', 'unified_inventory_sheets', 'roster_accounting_analytics', 'global_push_rights', 'tour_coordinator']
    },
    sovereign_record_group: {
      name: 'ELITE RECORD LABEL',
      monthlyPrice: 89.99,
      annualMonthlyPrice: 71.99, // 20% savings, billed annually at $863.88
      annualTotalPrice: 863.88,
      rosterArtistLimit: 99999, // Unlimited
      adminSeatLimit: 99999,     // Unlimited
      features: ['all_features', 'sub_label_clearance', 'priority_geo_targeting', 'bulk_distro_exports']
    }
  }
};

export type LabelTierId = keyof typeof LABEL_BILLING_MATRIX.tiers;

export interface LabelSubscriptionSummary {
  tierId: LabelTierId;
  tierName: string;
  rosterLimit: number;
  rosterLimitLabel: string;
  seatLimit: number;
  seatLimitLabel: string;
  statusKind: 'active' | 'trial' | 'past_due' | 'expired' | 'inactive' | 'owner';
  statusTone: 'emerald' | 'amber' | 'rose' | 'zinc';
  statusLabel: string;
  statusSublabel: string;
  trialDaysRemaining: number | null;
}

export function resolveLabelTierId(profile?: any): LabelTierId {
  const rawSubTier = String(profile?.sub_tier || '').toLowerCase().trim();
  if (
    rawSubTier === 'independent_imprint' ||
    rawSubTier === 'underground_syndicate' ||
    rawSubTier === 'sovereign_record_group'
  ) {
    return rawSubTier;
  }

  const rawPlan = String(profile?.label_plan_tier || '').toUpperCase().trim();
  if (rawPlan === 'APEX' || rawPlan === 'SOVEREIGN_RECORD_GROUP' || rawPlan === 'ELITE') {
    return 'sovereign_record_group';
  }
  if (rawPlan === 'SYNDICATE' || rawPlan === 'UNDERGROUND_SYNDICATE') {
    return 'underground_syndicate';
  }
  return 'independent_imprint';
}

export function resolveLabelSubscriptionSummary(profile?: any): LabelSubscriptionSummary {
  const tierId = resolveLabelTierId(profile);
  const tierSpec = LABEL_BILLING_MATRIX.tiers[tierId];
  const isOwner = Boolean(profile?.is_internal_admin);
  const rawStatus = String(profile?.subscription_status || '').toLowerCase().trim();
  const hasPaidStripeSub = Boolean(
    profile?.stripe_subscription_id ||
    profile?.label_stripe_subscription_id ||
    rawStatus === 'active'
  );

  const rosterLimitLabel = tierSpec.rosterArtistLimit >= 99999 ? 'UNLIMITED' : String(tierSpec.rosterArtistLimit);
  const seatLimitLabel = tierSpec.adminSeatLimit >= 99999 ? 'UNLIMITED' : String(tierSpec.adminSeatLimit);

  if (isOwner) {
    return {
      tierId: 'sovereign_record_group',
      tierName: LABEL_BILLING_MATRIX.tiers.sovereign_record_group.name,
      rosterLimit: 99999,
      rosterLimitLabel: 'UNLIMITED',
      seatLimit: 99999,
      seatLimitLabel: 'UNLIMITED',
      statusKind: 'owner',
      statusTone: 'amber',
      statusLabel: 'OWNER ACCESS',
      statusSublabel: 'SUBSCRIPTION STATUS',
      trialDaysRemaining: null,
    };
  }

  if (hasPaidStripeSub) {
    return {
      tierId,
      tierName: tierSpec.name,
      rosterLimit: tierSpec.rosterArtistLimit,
      rosterLimitLabel,
      seatLimit: tierSpec.adminSeatLimit,
      seatLimitLabel,
      statusKind: 'active',
      statusTone: 'emerald',
      statusLabel: 'ACTIVE PLAN',
      statusSublabel: 'SUBSCRIPTION STATUS',
      trialDaysRemaining: null,
    };
  }

  if (rawStatus === 'past_due') {
    return {
      tierId,
      tierName: tierSpec.name,
      rosterLimit: tierSpec.rosterArtistLimit,
      rosterLimitLabel,
      seatLimit: tierSpec.adminSeatLimit,
      seatLimitLabel,
      statusKind: 'past_due',
      statusTone: 'rose',
      statusLabel: 'PAYMENT PAST DUE',
      statusSublabel: 'BILLING ATTENTION',
      trialDaysRemaining: 0,
    };
  }

  // Dynamically compute real remaining trial days from explicit trial_ends_at, trial_start_time, or account created_at
  const trialPeriodDays = Number(profile?.label_trial_period_days) || LABEL_BILLING_MATRIX.trialPeriodDays;
  const nowMs = Date.now();
  let trialEndMs: number | null = null;

  const rawEnd = profile?.label_trial_ends_at || profile?.trial_ends_at || profile?.subscription_trial_end;
  if (rawEnd) {
    const parsed = typeof rawEnd === 'number' ? rawEnd : Date.parse(String(rawEnd));
    if (Number.isFinite(parsed)) {
      trialEndMs = parsed < 1e12 ? parsed * 1000 : parsed;
    }
  }

  if (trialEndMs === null) {
    const rawStart =
      profile?.label_trial_start_time ||
      profile?.trial_started_at ||
      profile?.created_at ||
      profile?.label_metadata?.trial_started_at;
    if (rawStart) {
      const parsedStart = typeof rawStart === 'number' ? rawStart : Date.parse(String(rawStart));
      if (Number.isFinite(parsedStart)) {
        const startMs = parsedStart < 1e12 ? parsedStart * 1000 : parsedStart;
        trialEndMs = startMs + trialPeriodDays * 86_400_000;
      }
    }
  }

  if (rawStatus === 'inactive') {
    return {
      tierId,
      tierName: tierSpec.name,
      rosterLimit: tierSpec.rosterArtistLimit,
      rosterLimitLabel,
      seatLimit: tierSpec.adminSeatLimit,
      seatLimitLabel,
      statusKind: 'inactive',
      statusTone: 'zinc',
      statusLabel: 'NO ACTIVE PLAN',
      statusSublabel: 'BILLING STATUS',
      trialDaysRemaining: 0,
    };
  }

  if (trialEndMs !== null) {
    const remainingMs = trialEndMs - nowMs;
    const daysLeft = Math.max(0, Math.ceil(remainingMs / 86_400_000));
    if (daysLeft <= 0) {
      return {
        tierId,
        tierName: tierSpec.name,
        rosterLimit: tierSpec.rosterArtistLimit,
        rosterLimitLabel,
        seatLimit: tierSpec.adminSeatLimit,
        seatLimitLabel,
        statusKind: 'expired',
        statusTone: 'rose',
        statusLabel: 'TRIAL ENDED',
        statusSublabel: 'ACTIVATE BILLING',
        trialDaysRemaining: 0,
      };
    }
    return {
      tierId,
      tierName: tierSpec.name,
      rosterLimit: tierSpec.rosterArtistLimit,
      rosterLimitLabel,
      seatLimit: tierSpec.adminSeatLimit,
      seatLimitLabel,
      statusKind: 'trial',
      statusTone: 'amber',
      statusLabel: `${daysLeft} ${daysLeft === 1 ? 'DAY' : 'DAYS'} LEFT`,
      statusSublabel: 'TRIAL REMAINING',
      trialDaysRemaining: daysLeft,
    };
  }

  // Unconnected billing account with no trial timestamp yet
  return {
    tierId,
    tierName: tierSpec.name,
    rosterLimit: tierSpec.rosterArtistLimit,
    rosterLimitLabel,
    seatLimit: tierSpec.adminSeatLimit,
    seatLimitLabel,
    statusKind: 'inactive',
    statusTone: 'zinc',
    statusLabel: 'SETUP BILLING',
    statusSublabel: 'SUBSCRIPTION',
    trialDaysRemaining: null,
  };
}

