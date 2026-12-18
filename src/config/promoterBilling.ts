export type CanonicalPromoterTierId =
  | 'local_booking_agent'
  | 'regional_talent_buyer'
  | 'enterprise_network';

export const PROMOTER_TIER_ALIASES: Record<string, CanonicalPromoterTierId> = {
  local_booking_agent: 'local_booking_agent',
  regional_talent_buyer: 'regional_talent_buyer',
  promoter_power: 'regional_talent_buyer',
  enterprise_network: 'enterprise_network',
  promoter_enterprise: 'enterprise_network',
};

export const normalizePromoterTierKey = (rawTier?: string | null): string => {
  if (!rawTier || typeof rawTier !== 'string') return 'free_for_life';
  const cleaned = rawTier.trim().toLowerCase().replace(/-/g, '_');
  return PROMOTER_TIER_ALIASES[cleaned] || cleaned || 'free_for_life';
};

export const PROMOTER_BILLING_MATRIX = {
  trialPeriodDays: 30,
  tiers: {
    local_booking_agent: {
      name: 'Local Booking Agent',
      foundingPrice: 19.99,
      retailPrice: 29.99,
      monthlyPrice: 19.99,
      annualMonthlyPrice: 15.99, // 20% savings off founding monthly
      retailAnnualMonthlyPrice: 23.99,
      rollingActiveShowLimit: 6,   // Increased headroom for concurrent confirmed dates
      teamSeatLimit: 5,            // Expanded local crew allocation
      features: ['artist_queries', 'basic_contracts']
    },
    regional_talent_buyer: {
      name: 'Regional Talent Buyer',
      foundingPrice: 49.00,
      retailPrice: 89.00,
      monthlyPrice: 49.00,
      annualMonthlyPrice: 39.20, // 20% savings off founding monthly
      retailAnnualMonthlyPrice: 71.20,
      rollingActiveShowLimit: 24,  // Expanded rolling live show slots
      teamSeatLimit: 15,           // Full production team capacity
      features: ['artist_queries', 'basic_contracts', 'source_split_settlements', 'geo_push_notifications']
    },
    enterprise_network: {
      name: 'Enterprise Network',
      foundingPrice: 99.00,
      retailPrice: 249.00,
      monthlyPrice: 99.00,
      annualMonthlyPrice: 79.20, // 20% savings off founding monthly
      retailAnnualMonthlyPrice: 199.20,
      rollingActiveShowLimit: 99999, // Unlimited
      teamSeatLimit: 99999,          // Unlimited collaborative infrastructure
      features: ['all_features', 'native_festival_planner', 'advanced_analytics']
    }
  },
  oneOffUpgrades: {
    single_festival_pass: {
      name: 'Multi-Day Festival Pass Upgrade',
      price: 29.99,
      lifecycleBound: true // Pass is tied directly to the show lifecycle, NOT an arbitrary time limit
    }
  }
};

export const resolvePromoterTierConfig = (rawTier?: string | null) => {
  const normalized = normalizePromoterTierKey(rawTier);
  if (normalized in PROMOTER_BILLING_MATRIX.tiers) {
    return {
      tierId: normalized as CanonicalPromoterTierId,
      ...PROMOTER_BILLING_MATRIX.tiers[normalized as CanonicalPromoterTierId],
    };
  }
  return null;
};
