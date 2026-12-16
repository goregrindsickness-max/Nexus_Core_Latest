import React, { useState, useEffect, useMemo } from 'react';
import {
  ChevronLeft,
  ChevronDown,
  ChevronUp,
  Check,
  Shield,
  RefreshCw,
  CreditCard,
  Sliders,
  Layers,
  X,
  AlertTriangle,
  ExternalLink,
  Gift,
  Copy,
  Trash2,
  Plus,
  Sparkles,
} from 'lucide-react';
import { Band, UserProfile, UserReview } from '../types';
import { BAND_PORTAL_BILLING, getAccountBillingStatus } from '../config/billingMatrix';
import { isUnrestrictedBillingAccount } from '../utils/trialUtils';
import { safeSetLocalStorageItem } from '../utils/safeStorage';
import { authFetch, isClientAdmin } from '../utils/apiConfig';

export interface PlansViewProps {
  onBack: () => void;
  triggerNotification: (msg: string) => void;
  addLog: (msg: string) => void;
  userReviews?: UserReview[];
  setUserReviews?: React.Dispatch<React.SetStateAction<UserReview[]>>;
  activePlan?: string;
  onSelectPlan?: (planCode: string) => void;
  userProfile?: UserProfile | null;
  setUserProfile?: React.Dispatch<React.SetStateAction<UserProfile | null>>;
  activeBand?: Band | null;
  activeClearanceLevel?: number;
}

type CanonicalBandTier =
  | 'free_for_life'
  | 'touring_pro'
  | 'touring_pro_plus'
  | 'per_tour'
  | 'per_show';

const normalizeBandTier = (raw?: string | null): CanonicalBandTier => {
  const cleaned = String(raw || '').trim().toLowerCase().replace(/-/g, '_');
  if (cleaned === 'touring_pro_plus' || cleaned === 'band_pro_plus') return 'touring_pro_plus';
  if (cleaned === 'touring_pro' || cleaned === 'band_pro') return 'touring_pro';
  if (cleaned === 'per_tour') return 'per_tour';
  if (cleaned === 'per_show') return 'per_show';
  return 'free_for_life';
};

const TIER_DISPLAY_NAMES: Record<CanonicalBandTier, string> = {
  free_for_life: 'Free Plan',
  touring_pro: BAND_PORTAL_BILLING.tiers.touring_pro.name,
  touring_pro_plus: BAND_PORTAL_BILLING.tiers.touring_pro_plus.name,
  per_tour: BAND_PORTAL_BILLING.singleUsePasses.per_tour.name,
  per_show: BAND_PORTAL_BILLING.singleUsePasses.per_show.name,
};

const FAQ_ITEMS = [
  {
    id: 'trial',
    question: 'What happens when my 14-day trial ends?',
    answer:
      'Your workspace moves to the Free tier with standard limits. None of your shows, merch inventory, audio files, or rosters are deleted—you can upgrade at any time to unlock full capacity.',
  },
  {
    id: 'manage',
    question: 'How do I manage or cancel my subscription?',
    answer:
      'Click "Manage Subscription" at the top of this page to open the Stripe Billing Portal. You can update payment methods, download invoices, switch plans, or cancel anytime with no cancellation fees.',
  },
  {
    id: 'passes',
    question: 'How do Per Show and Per Tour passes work?',
    answer: `Per Show ($${BAND_PORTAL_BILLING.singleUsePasses.per_show.price.toFixed(2)}) unlocks full POS, live tally, and settlement exports for ${BAND_PORTAL_BILLING.singleUsePasses.per_show.showLimit} show. Per Tour ($${BAND_PORTAL_BILLING.singleUsePasses.per_tour.price.toFixed(2)}) covers up to ${BAND_PORTAL_BILLING.singleUsePasses.per_tour.dateLimit} dates as a one-time payment with no recurring billing.`,
  },
  {
    id: 'switching',
    question: 'Can I switch between Touring Pro, Touring Pro Ultra, or billing cycles?',
    answer:
      'Yes. Upgrades, downgrades, and monthly-to-annual switches are prorated automatically through Stripe so you only pay the difference.',
  },
  {
    id: 'payments',
    question: 'What payment methods are accepted?',
    answer:
      'We accept Visa, Mastercard, American Express, Apple Pay, and Google Pay processed securely through Stripe Checkout.',
  },
] as const;

export default function PlansView({
  onBack,
  triggerNotification,
  addLog,
  activePlan,
  onSelectPlan,
  userProfile: userProfileProp,
  setUserProfile: setUserProfileProp,
  activeBand,
  activeClearanceLevel,
}: PlansViewProps) {
  const [localProfile, setLocalProfile] = useState<any>(() => {
    if (userProfileProp) return userProfileProp;
    try {
      const stored = localStorage.getItem('nexus_core_user_profile');
      return stored ? JSON.parse(stored) : null;
    } catch {
      return null;
    }
  });

  useEffect(() => {
    if (userProfileProp) {
      setLocalProfile(userProfileProp);
    }
  }, [userProfileProp]);

  useEffect(() => {
    const handleProfileSync = (e: Event) => {
      const detail = (e as CustomEvent<any>).detail;
      if (detail && typeof detail === 'object') {
        setLocalProfile(detail);
      }
    };
    window.addEventListener('nexus_core_user_profile_updated', handleProfileSync);
    return () => window.removeEventListener('nexus_core_user_profile_updated', handleProfileSync);
  }, []);

  const effectiveProfile = userProfileProp || localProfile;

  // True Band Ownership Check — verifies IDs / ownership metadata / clearance, NEVER role string matching
  const canManageBilling = useMemo(() => {
    if (!effectiveProfile) return true;

    const userId = effectiveProfile.id || effectiveProfile.uid;
    const workspace = String(
      effectiveProfile.active_workspace || effectiveProfile.account_type || ''
    )
      .trim()
      .toLowerCase();

    // Personal / Promoter / Label / Creative account owners manage their own billing directly
    if (!activeBand || (workspace && workspace !== 'band' && workspace !== 'artist')) {
      return true;
    }

    const bandAny = activeBand as any;
    const ownerId =
      bandAny.owner_id || bandAny.creator_id || bandAny.created_by || bandAny.user_id || null;

    if (ownerId && userId && String(ownerId) === String(userId)) {
      return true;
    }

    if (typeof activeClearanceLevel === 'number' && activeClearanceLevel >= 5) {
      return true;
    }

    // Legacy/local band without an explicit remote owner_id belongs to the current account
    if (!ownerId) {
      return true;
    }

    if (
      effectiveProfile.band_id &&
      activeBand.id &&
      String(effectiveProfile.band_id) === String(activeBand.id) &&
      (typeof activeClearanceLevel !== 'number' || activeClearanceLevel >= 4)
    ) {
      return true;
    }

    return false;
  }, [effectiveProfile, activeBand, activeClearanceLevel]);

  const [billingCycle, setBillingCycle] = useState<'monthly' | 'yearly'>('yearly');
  const [isProcessing, setIsProcessing] = useState<string | null>(null);
  const [portalLoading, setPortalLoading] = useState<boolean>(false);
  const [cancelLoading, setCancelLoading] = useState<boolean>(false);
  const [showCancelModal, setShowCancelModal] = useState<boolean>(false);
  const [showCalculator, setShowCalculator] = useState<boolean>(false);
  const [showsPerMonth, setShowsPerMonth] = useState<number>(8);
  const [openFaqId, setOpenFaqId] = useState<string | null>(null);

  // Promo / Gift Code Redemption state
  const [promoCodeInput, setPromoCodeInput] = useState<string>('');
  const [promoRedeeming, setPromoRedeeming] = useState<boolean>(false);
  const [promoFeedback, setPromoFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // Admin Gift Code Studio state (strictly visible to verified admin/founder accounts)
  const isAdminAccount = useMemo(() => isClientAdmin(effectiveProfile), [effectiveProfile]);
  const [showAdminGiftPanel, setShowAdminGiftPanel] = useState<boolean>(false);
  const [adminCodes, setAdminCodes] = useState<any[]>([]);
  const [adminCodesLoading, setAdminCodesLoading] = useState<boolean>(false);
  const [adminCreatingCode, setAdminCreatingCode] = useState<boolean>(false);
  const [giftTier, setGiftTier] = useState<'touring_pro' | 'touring_pro_plus'>('touring_pro');
  const [giftDuration, setGiftDuration] = useState<'1_month' | '6_months' | '1_year' | 'lifetime'>('1_month');
  const [giftMaxUses, setGiftMaxUses] = useState<number>(1);
  const [giftCustomCode, setGiftCustomCode] = useState<string>('');
  const [giftNote, setGiftNote] = useState<string>('');
  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  const touringPro = BAND_PORTAL_BILLING.tiers.touring_pro;
  const touringProPlus = BAND_PORTAL_BILLING.tiers.touring_pro_plus;
  const perShow = BAND_PORTAL_BILLING.singleUsePasses.per_show;
  const perTour = BAND_PORTAL_BILLING.singleUsePasses.per_tour;

  const isAnnual = billingCycle === 'yearly';

  const billingStatus = useMemo(
    () => getAccountBillingStatus(effectiveProfile, activePlan),
    [effectiveProfile, activePlan]
  );

  const isLifetimeFounder = useMemo(
    () => isUnrestrictedBillingAccount(effectiveProfile),
    [effectiveProfile]
  );

  const currentTier: CanonicalBandTier = useMemo(() => {
    if (billingStatus.state === 'subscribed' && billingStatus.effectiveTier !== 'free_for_life') {
      return billingStatus.effectiveTier;
    }
    const profileTier = normalizeBandTier(
      effectiveProfile?.sub_tier || effectiveProfile?.subscription_tier
    );
    if (profileTier !== 'free_for_life') return profileTier;
    return normalizeBandTier(activePlan);
  }, [billingStatus, effectiveProfile, activePlan]);

  const hasPaidPlan = billingStatus.state === 'subscribed';
  const hasStripeManagedBilling =
    hasPaidPlan &&
    !isLifetimeFounder &&
    (!billingStatus.promoCode ||
      Boolean(
        effectiveProfile?.stripe_subscription_id &&
          String(effectiveProfile.stripe_subscription_id).startsWith('sub_')
      ));
  const hasRecurringPlan =
    currentTier === 'touring_pro' || currentTier === 'touring_pro_plus';

  const trialInfo = useMemo(
    () => ({
      inTrial: billingStatus.state === 'trial_active',
      expired: billingStatus.state === 'trial_expired_free',
      daysLeft: billingStatus.daysRemaining,
      endDateLabel: billingStatus.formattedTrialEndDate,
    }),
    [billingStatus]
  );

  const loadAdminPromoCodes = async () => {
    if (!isAdminAccount) return;
    setAdminCodesLoading(true);
    try {
      const res = await authFetch('/api/billing/promo-codes');
      if (res.ok) {
        const data = await res.json().catch(() => ({}));
        setAdminCodes(Array.isArray(data.codes) ? data.codes : []);
      }
    } catch {
      // ignore transient network errors
    } finally {
      setAdminCodesLoading(false);
    }
  };

  useEffect(() => {
    if (showAdminGiftPanel && isAdminAccount) {
      void loadAdminPromoCodes();
    }
  }, [showAdminGiftPanel, isAdminAccount]);

  const handleRedeemPromoCode = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = promoCodeInput.trim().toUpperCase();
    if (!trimmed) {
      setPromoFeedback({ type: 'error', message: 'Enter a promo or gift code first.' });
      return;
    }
    if (!canManageBilling) {
      setPromoFeedback({
        type: 'error',
        message: 'Only the band owner can redeem membership codes for this workspace.',
      });
      return;
    }

    setPromoRedeeming(true);
    setPromoFeedback(null);
    addLog(`[BILLING] Submitting promo code redemption...`);

    try {
      const response = await authFetch('/api/billing/promo-codes/redeem', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: trimmed }),
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.error || 'That promo code could not be redeemed.');
      }

      const grantedTier = normalizeBandTier(data.sub_tier || data.subscription_tier);
      const planSlug =
        grantedTier === 'touring_pro_plus'
          ? 'touring-pro-plus'
          : grantedTier === 'touring_pro'
            ? 'touring-pro'
            : grantedTier;

      if (onSelectPlan) {
        onSelectPlan(planSlug);
      }
      try {
        localStorage.setItem('nexus_core_active_plan', planSlug);
        window.dispatchEvent(new CustomEvent('nexus_core_active_plan_updated', { detail: planSlug }));
      } catch {
        // Ignore storage errors
      }

      const nextProfile = effectiveProfile
        ? {
            ...effectiveProfile,
            sub_tier: grantedTier,
            subscription_tier: grantedTier,
            subscription_status: 'active' as any,
            promo_grant: data.promo_grant || null,
            band_metadata: {
              ...(effectiveProfile.band_metadata && typeof effectiveProfile.band_metadata === 'object'
                ? effectiveProfile.band_metadata
                : {}),
              ...(data.band_metadata && typeof data.band_metadata === 'object'
                ? data.band_metadata
                : {}),
              promo_grant: data.promo_grant || null,
            },
          }
        : null;

      if (nextProfile) {
        setLocalProfile(nextProfile);
        if (setUserProfileProp) {
          setUserProfileProp(nextProfile);
        }
        safeSetLocalStorageItem('nexus_core_user_profile', nextProfile);
        window.dispatchEvent(
          new CustomEvent('nexus_core_user_profile_updated', { detail: nextProfile })
        );
      }

      const tierLabel = TIER_DISPLAY_NAMES[grantedTier];
      const durationLabel = data.durationLabel || (data.promo_grant?.isLifetime ? 'Free for Life' : 'Gifted Access');
      const expText = data.promo_grant?.expiresAt
        ? ` (active through ${new Date(data.promo_grant.expiresAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })})`
        : '';

      setPromoCodeInput('');
      setPromoFeedback({
        type: 'success',
        message: `${tierLabel} unlocked — ${durationLabel}${expText}.`,
      });
      triggerNotification(`Promo applied! ${tierLabel} unlocked (${durationLabel}).`);
      addLog(`[BILLING] Redeemed promo code for ${tierLabel} (${durationLabel}).`);

      if (showAdminGiftPanel && isAdminAccount) {
        void loadAdminPromoCodes();
      }
    } catch (err: any) {
      const msg = err?.message || 'Unable to redeem promo code right now.';
      setPromoFeedback({ type: 'error', message: msg });
      triggerNotification(msg);
      addLog(`[BILLING PROMO ERROR] ${msg}`);
    } finally {
      setPromoRedeeming(false);
    }
  };

  const handleCreateGiftCode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdminAccount) return;
    setAdminCreatingCode(true);
    try {
      const res = await authFetch('/api/billing/promo-codes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tier: giftTier,
          durationPreset: giftDuration,
          maxUses: giftMaxUses,
          customCode: giftCustomCode.trim() || undefined,
          note: giftNote.trim() || undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.promoCode) {
        throw new Error(data.error || 'Failed to create gift code.');
      }
      setAdminCodes((prev) => [data.promoCode, ...prev]);
      setGiftCustomCode('');
      setGiftNote('');
      setGiftMaxUses(1);
      triggerNotification(`Created gift code: ${data.promoCode.code}`);
      addLog(`[BILLING ADMIN] Created gift promo code ${data.promoCode.code}`);
    } catch (err: any) {
      triggerNotification(err?.message || 'Could not create gift code.');
    } finally {
      setAdminCreatingCode(false);
    }
  };

  const handleRevokeGiftCode = async (code: string) => {
    if (!isAdminAccount) return;
    try {
      const res = await authFetch(`/api/billing/promo-codes/${encodeURIComponent(code)}`, {
        method: 'DELETE',
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || 'Failed to revoke code.');
      }
      setAdminCodes((prev) =>
        prev.map((c) => (c.code === code ? { ...c, isActive: false } : c))
      );
      triggerNotification(`Revoked promo code ${code}.`);
    } catch (err: any) {
      triggerNotification(err?.message || 'Could not revoke promo code.');
    }
  };

  const handleCopyGiftCode = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCode(code);
      triggerNotification(`Copied ${code} to clipboard.`);
      setTimeout(() => setCopiedCode((curr) => (curr === code ? null : curr)), 2000);
    } catch {
      triggerNotification(`Code: ${code}`);
    }
  };

  useEffect(() => {
    if (!showCancelModal) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !cancelLoading) {
        setShowCancelModal(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showCancelModal, cancelLoading]);

  const handleSelectPlan = async (tierId: string) => {
    if (!canManageBilling) {
      triggerNotification(
        'Only the band owner can modify subscription plans for this workspace.'
      );
      return;
    }

    setIsProcessing(tierId);
    addLog(`[BILLING] Initializing Stripe checkout session for "${tierId}" (${billingCycle})...`);

    try {
      const stripeCustomerId =
        effectiveProfile?.stripe_customer_id ||
        effectiveProfile?.creative_metadata?.stripe_customer_id ||
        null;

      const response = await authFetch('/api/payments/create-billing-checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tierId,
          billingCycle:
            tierId === 'touring_pro' || tierId === 'touring_pro_plus'
              ? billingCycle
              : 'monthly',
          role: 'band',
          stripeCustomerId,
          customerEmail: effectiveProfile?.email,
        }),
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.error || 'Checkout session could not be initialized.');
      }

      if (data.url) {
        addLog('[BILLING] Redirecting to Stripe Checkout.');
        window.location.assign(data.url);
      } else {
        throw new Error('Stripe Checkout did not return a redirect URL.');
      }
    } catch (err: any) {
      console.error('[PLANS CHECKOUT ERROR]', err);
      addLog(`[BILLING ERROR] ${err.message}`);
      triggerNotification(err.message || 'Unable to start checkout. Please try again.');
    } finally {
      setIsProcessing(null);
    }
  };

  const handleManageSubscription = async () => {
    if (!canManageBilling) {
      triggerNotification('Only the band owner can manage billing for this workspace.');
      return;
    }

    setPortalLoading(true);
    addLog('[BILLING] Requesting Stripe Customer Portal session...');

    try {
      const response = await authFetch('/api/stripe/customer-portal', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          returnUrl: window.location.origin,
        }),
      });

      const data = await response.json().catch(() => ({}));
      if (response.ok && data.url) {
        addLog('[BILLING] Redirecting to Stripe Billing Portal.');
        window.location.assign(data.url);
        return;
      }

      // If no Stripe customer is linked yet (e.g. promo/local plan), show in-app confirmation modal fallback
      if (
        response.status === 404 ||
        response.status === 503 ||
        data.code === 'no_stripe_customer' ||
        data.code === 'stripe_unconfigured'
      ) {
        setShowCancelModal(true);
        return;
      }

      throw new Error(data.error || 'Unable to open Stripe Billing Portal.');
    } catch (err: any) {
      console.error('[BILLING PORTAL ERROR]', err);
      addLog(`[BILLING PORTAL WARN] ${err.message}`);
      setShowCancelModal(true);
    } finally {
      setPortalLoading(false);
    }
  };

  const handleConfirmCancelSubscription = async () => {
    setCancelLoading(true);
    addLog('[BILLING] Submitting subscription cancellation...');

    try {
      const response = await authFetch('/api/stripe/cancel-subscription', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      });

      if (!response.ok) {
        const errData = await response.json().catch(() => ({}));
        throw new Error(errData.error || 'Subscription cancellation failed.');
      }

      if (onSelectPlan) {
        onSelectPlan('');
      }
      try {
        localStorage.setItem('nexus_core_active_plan', '');
        window.dispatchEvent(new CustomEvent('nexus_core_active_plan_updated', { detail: '' }));
      } catch {
        // Ignore storage errors
      }

      const nextProfile = effectiveProfile
        ? {
            ...effectiveProfile,
            sub_tier: 'free_for_life' as any,
            subscription_tier: 'free',
            subscription_status: 'canceled' as any,
            stripe_subscription_id: null,
          }
        : null;

      if (nextProfile) {
        setLocalProfile(nextProfile);
        if (setUserProfileProp) {
          setUserProfileProp(nextProfile);
        }
        safeSetLocalStorageItem('nexus_core_user_profile', nextProfile);
        window.dispatchEvent(
          new CustomEvent('nexus_core_user_profile_updated', { detail: nextProfile })
        );
      }

      setShowCancelModal(false);
      addLog('[BILLING] Subscription canceled and account synced to Free Plan.');
      triggerNotification('Subscription canceled. Your account is now on the Free Plan.');
    } catch (err: any) {
      console.error('[CANCEL SUBSCRIPTION ERROR]', err);
      addLog(`[BILLING ERROR] ${err.message}`);
      triggerNotification(err.message || 'Unable to cancel subscription right now.');
    } finally {
      setCancelLoading(false);
    }
  };

  // Accurate Savings Calculator math driven directly by BAND_PORTAL_BILLING
  const calc = useMemo(() => {
    const perShowMonthlyCost = showsPerMonth * perShow.price;
    const perTourMonthlyEquivalent = (showsPerMonth / perTour.dateLimit) * perTour.price;
    const proMonthly = isAnnual ? touringPro.annualMonthlyPrice : touringPro.monthlyPrice;
    const proPlusMonthly = isAnnual
      ? touringProPlus.annualMonthlyPrice
      : touringProPlus.monthlyPrice;

    let recommendedKey: 'per_show' | 'per_tour' | 'touring_pro' | 'touring_pro_plus' =
      'touring_pro';
    if (showsPerMonth <= 2) {
      recommendedKey = 'per_show';
    } else if (showsPerMonth <= 9) {
      recommendedKey = 'per_tour';
    } else if (showsPerMonth >= 22) {
      recommendedKey = 'touring_pro_plus';
    } else {
      recommendedKey = 'touring_pro';
    }

    const recommendedName =
      recommendedKey === 'per_show'
        ? perShow.name
        : recommendedKey === 'per_tour'
          ? perTour.name
          : recommendedKey === 'touring_pro_plus'
            ? touringProPlus.name
            : touringPro.name;

    const savingsVsPerShow = Math.max(0, perShowMonthlyCost - proMonthly);

    return {
      perShowMonthlyCost,
      perTourMonthlyEquivalent,
      proMonthly,
      proPlusMonthly,
      recommendedKey,
      recommendedName,
      savingsVsPerShow,
    };
  }, [showsPerMonth, isAnnual, perShow, perTour, touringPro, touringProPlus]);

  const touringProPrice = isAnnual ? touringPro.annualMonthlyPrice : touringPro.monthlyPrice;
  const touringProAnnualTotal = touringPro.annualMonthlyPrice * 12;
  const touringProPlusPrice = isAnnual
    ? touringProPlus.annualMonthlyPrice
    : touringProPlus.monthlyPrice;
  const touringProPlusAnnualTotal = touringProPlus.annualMonthlyPrice * 12;

  const comparisonRows = [
    {
      label: 'Band Profiles',
      free: '1',
      pro: String(touringPro.bandProfileLimit),
      proPlus: String(touringProPlus.bandProfileLimit),
    },
    {
      label: 'Team Members & Crew Seats',
      free: '1',
      pro: String(touringPro.teamSeatLimit),
      proPlus: String(touringProPlus.teamSeatLimit),
    },
    {
      label: 'Priority Feed Boost Tokens / mo',
      free: '0',
      pro: String(touringPro.monthlyBoostTokens),
      proPlus: String(touringProPlus.monthlyBoostTokens),
    },
    {
      label: 'Shows, Merch POS & Live Tally',
      free: '14-Day Trial',
      pro: 'Unlimited',
      proPlus: 'Unlimited',
    },
    {
      label: 'Offline Sync & Day-Sheet Exports',
      free: '—',
      pro: 'Included',
      proPlus: 'Included',
    },
    {
      label: 'Cloud Studio & Audio Vault',
      free: 'Basic',
      pro: 'Full Access',
      proPlus: 'Full Access',
    },
    {
      label: 'Multi-Band Roster & P&L Analytics',
      free: '—',
      pro: 'Standard',
      proPlus: 'Advanced',
    },
  ];

  return (
    <div
      id="plans-view-container"
      className="min-h-screen bg-[#090a0f] text-zinc-100 font-sans selection:bg-emerald-400/20 selection:text-emerald-300 pb-28"
    >
      <div className="max-w-4xl mx-auto px-4 sm:px-6 pt-5 sm:pt-8 space-y-6">
        {/* Top Navigation Row */}
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={onBack}
              aria-label="Go Back"
              className="w-10 h-10 rounded-xl border border-white/10 bg-[#11131b] hover:bg-[#171a25] hover:border-white/20 flex items-center justify-center text-zinc-200 transition-colors cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-white truncate">
                Plans &amp; Billing
              </h1>
              <p className="text-xs sm:text-sm text-zinc-400 truncate">
                Scale your band operations, multi-band rosters, and tour tools.
              </p>
            </div>
          </div>

          {hasStripeManagedBilling && canManageBilling && (
            <button
              type="button"
              onClick={handleManageSubscription}
              disabled={portalLoading}
              className="px-3.5 py-2 rounded-lg border border-white/15 bg-[#121520] hover:bg-[#191d2b] text-xs font-semibold text-zinc-100 transition-colors flex items-center gap-2 cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
            >
              {portalLoading ? (
                <RefreshCw className="w-3.5 h-3.5 animate-spin text-emerald-400" />
              ) : (
                <CreditCard className="w-3.5 h-3.5 text-emerald-400" />
              )}
              <span>Manage Subscription</span>
            </button>
          )}
        </div>

        {/* Non-Owner Operator Notice (Only when true band owner_id / creator_id differs) */}
        {!canManageBilling && (
          <div className="rounded-xl border border-emerald-500/25 bg-[#0d1615] px-4 py-3.5 flex items-start gap-3">
            <Shield className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
            <div className="text-xs text-zinc-300 leading-relaxed">
              <span className="font-semibold text-white">Roster-sponsored seat.</span>{' '}
              Billing for <span className="text-white font-medium">{activeBand?.name || 'this band'}</span> is managed by the primary band owner. Plan options below are view-only for your seat.
            </div>
          </div>
        )}

        {/* Slim Account Status + Monthly/Annual Toggle Bar (Above the Fold) */}
        <div className="rounded-xl border border-white/10 bg-[#10121a] px-4 py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs">
            <span className="text-zinc-400">Account status</span>
            <span aria-hidden="true" className="text-zinc-600">·</span>
            <span className="font-semibold text-white">
              {TIER_DISPLAY_NAMES[currentTier]}
            </span>
            {isLifetimeFounder ? (
              <>
                <span aria-hidden="true" className="text-zinc-600">·</span>
                <span className="text-emerald-400 font-semibold inline-flex items-center gap-1">
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Free for Life</span>
                </span>
              </>
            ) : billingStatus.promoCode ? (
              <>
                <span aria-hidden="true" className="text-zinc-600">·</span>
                <span className="text-emerald-400 font-medium">
                  {billingStatus.isLifetimeComp
                    ? 'Gifted · Free for Life'
                    : billingStatus.formattedPromoEndDate
                      ? `Gifted · Active until ${billingStatus.formattedPromoEndDate}`
                      : 'Gifted · Active'}
                </span>
              </>
            ) : hasPaidPlan ? (
              <>
                <span aria-hidden="true" className="text-zinc-600">·</span>
                <span className="text-emerald-400 font-medium">
                  {effectiveProfile?.subscription_status === 'past_due'
                    ? 'Payment past due'
                    : 'Active'}
                </span>
              </>
            ) : trialInfo.inTrial ? (
              <>
                <span aria-hidden="true" className="text-zinc-600">·</span>
                <span className="text-emerald-400 font-medium tabular-nums">
                  Touring Pro Trial ({trialInfo.daysLeft} {trialInfo.daysLeft === 1 ? 'day' : 'days'} left
                  {trialInfo.endDateLabel ? ` · ends ${trialInfo.endDateLabel}` : ''})
                </span>
              </>
            ) : (
              <>
                <span aria-hidden="true" className="text-zinc-600">·</span>
                <span className="text-zinc-400">
                  {trialInfo.expired ? 'Trial ended · View-Only / Free Tier' : 'Standard limits'}
                </span>
              </>
            )}
          </div>

          <div
            role="group"
            aria-label="Billing cycle"
            className="inline-grid grid-cols-2 p-1 rounded-lg bg-[#090a0f] border border-white/10 self-start sm:self-auto shrink-0"
          >
            <button
              type="button"
              onClick={() => setBillingCycle('monthly')}
              className={`px-3.5 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 ${
                !isAnnual
                  ? 'bg-emerald-400 text-[#090a0f] font-bold'
                  : 'text-zinc-400 hover:text-zinc-100'
              }`}
            >
              Monthly
            </button>
            <button
              type="button"
              onClick={() => setBillingCycle('yearly')}
              className={`px-3.5 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap flex items-center justify-center gap-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 ${
                isAnnual
                  ? 'bg-emerald-400 text-[#090a0f] font-bold'
                  : 'text-zinc-400 hover:text-zinc-100'
              }`}
            >
              <span>Annual</span>
              <span
                className={`text-[10px] font-bold ${
                  isAnnual ? 'text-[#090a0f]/80' : 'text-emerald-400'
                }`}
              >
                Save 20%
              </span>
            </button>
          </div>
        </div>

        {/* 1. ABOVE-THE-FOLD 2-COLUMN SUBSCRIPTION TIER DECK */}
        <div
          id="tiers-deck-wrapper"
          className="grid grid-cols-1 md:grid-cols-2 gap-6 items-stretch"
        >
          {/* TOURING PRO (Emerald Accent) */}
          <div
            className={`rounded-2xl border bg-[#10131b] p-6 flex flex-col justify-between transition-colors ${
              currentTier === 'touring_pro'
                ? 'border-emerald-400/70'
                : 'border-emerald-500/35 hover:border-emerald-400/60'
            }`}
          >
            <div>
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-medium text-emerald-400">
                    For active touring bands
                  </p>
                  <h2 className="text-xl font-bold text-white mt-1">
                    {touringPro.name}
                  </h2>
                </div>
                {currentTier === 'touring_pro' ? (
                  <span className="text-xs font-semibold text-emerald-400 whitespace-nowrap shrink-0">
                    Current Plan
                  </span>
                ) : (
                  <span className="text-xs font-medium text-zinc-400 whitespace-nowrap shrink-0">
                    Most popular
                  </span>
                )}
              </div>

              <div className="mt-5 flex items-baseline gap-1.5 font-mono tabular-nums">
                <span className="text-4xl font-bold text-white tracking-tight">
                  ${touringProPrice.toFixed(2)}
                </span>
                <span className="text-xs text-zinc-400">/ month</span>
              </div>

              <p className="mt-1.5 text-xs text-zinc-400 font-mono tabular-nums">
                {isAnnual
                  ? `Billed $${touringProAnnualTotal.toFixed(2)}/year · Save 20% on Annual`
                  : `Billed $${touringPro.monthlyPrice.toFixed(2)} monthly · Cancel anytime`}
              </p>

              <div className="mt-5">
                {currentTier === 'touring_pro' ? (
                  <button
                    type="button"
                    disabled
                    className="w-full py-2.5 px-4 rounded-xl border border-emerald-400/40 bg-emerald-400/10 text-emerald-300 text-xs font-bold cursor-default flex items-center justify-center gap-2"
                  >
                    <Check className="w-4 h-4" />
                    <span>Current Plan</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => handleSelectPlan('touring_pro')}
                    disabled={isProcessing !== null || !canManageBilling}
                    className="w-full py-2.5 px-4 rounded-xl bg-emerald-400 hover:bg-emerald-300 text-[#090a0f] text-xs font-bold transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300"
                  >
                    {isProcessing === 'touring_pro' ? (
                      <>
                        <RefreshCw className="w-4 h-4 animate-spin" />
                        <span>Opening Checkout...</span>
                      </>
                    ) : (
                      <span>
                        {hasRecurringPlan
                          ? `Switch to ${touringPro.name}`
                          : `Upgrade to ${touringPro.name}`}
                      </span>
                    )}
                  </button>
                )}
              </div>

              <div className="mt-6 pt-5 border-t border-white/10 space-y-2.5 text-xs text-zinc-300">
                <div className="flex items-start gap-2.5">
                  <Check className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                  <span>
                    Manage up to <strong className="text-white tabular-nums">{touringPro.bandProfileLimit}</strong> separate band profiles
                  </span>
                </div>
                <div className="flex items-start gap-2.5">
                  <Check className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                  <span>
                    Team collaboration for up to <strong className="text-white tabular-nums">{touringPro.teamSeatLimit}</strong> members &amp; crew
                  </span>
                </div>
                <div className="flex items-start gap-2.5">
                  <Check className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                  <span>
                    <strong className="text-white tabular-nums">{touringPro.monthlyBoostTokens}</strong> Priority Feed Boost tokens / month
                  </span>
                </div>
                <div className="flex items-start gap-2.5">
                  <Check className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                  <span>Unlimited shows, merch POS, inventory &amp; settlement exports</span>
                </div>
                <div className="flex items-start gap-2.5">
                  <Check className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                  <span>Offline sync, Cloud Studio stems &amp; Audio Vault</span>
                </div>
              </div>
            </div>
          </div>

          {/* TOURING PRO ULTRA (Violet Accent) */}
          <div
            className={`rounded-2xl border bg-[#11111d] p-6 flex flex-col justify-between transition-colors ${
              currentTier === 'touring_pro_plus'
                ? 'border-violet-400/80'
                : 'border-violet-500/35 hover:border-violet-400/60'
            }`}
          >
            <div>
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-medium text-violet-400">
                    For multi-project rosters &amp; managers
                  </p>
                  <h2 className="text-xl font-bold text-white mt-1">
                    {touringProPlus.name}
                  </h2>
                </div>
                {currentTier === 'touring_pro_plus' ? (
                  <span className="text-xs font-semibold text-violet-300 whitespace-nowrap shrink-0">
                    Current Plan
                  </span>
                ) : (
                  <span className="text-xs font-medium text-zinc-400 whitespace-nowrap shrink-0">
                    Full roster suite
                  </span>
                )}
              </div>

              <div className="mt-5 flex items-baseline gap-1.5 font-mono tabular-nums">
                <span className="text-4xl font-bold text-white tracking-tight">
                  ${touringProPlusPrice.toFixed(2)}
                </span>
                <span className="text-xs text-zinc-400">/ month</span>
              </div>

              <p className="mt-1.5 text-xs text-zinc-400 font-mono tabular-nums">
                {isAnnual
                  ? `Billed $${touringProPlusAnnualTotal.toFixed(2)}/year · Save 20% on Annual`
                  : `Billed $${touringProPlus.monthlyPrice.toFixed(2)} monthly · Cancel anytime`}
              </p>

              <div className="mt-5">
                {currentTier === 'touring_pro_plus' ? (
                  <button
                    type="button"
                    disabled
                    className="w-full py-2.5 px-4 rounded-xl border border-violet-400/40 bg-violet-500/15 text-violet-200 text-xs font-bold cursor-default flex items-center justify-center gap-2"
                  >
                    <Check className="w-4 h-4" />
                    <span>
                      {isLifetimeFounder || billingStatus.isLifetimeComp
                        ? 'Current Plan · Free for Life'
                        : 'Current Plan'}
                    </span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => handleSelectPlan('touring_pro_plus')}
                    disabled={isProcessing !== null || !canManageBilling}
                    className="w-full py-2.5 px-4 rounded-xl bg-violet-500 hover:bg-violet-400 text-white text-xs font-bold transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400"
                  >
                    {isProcessing === 'touring_pro_plus' ? (
                      <>
                        <RefreshCw className="w-4 h-4 animate-spin" />
                        <span>Opening Checkout...</span>
                      </>
                    ) : (
                      <span>Upgrade to {touringProPlus.name}</span>
                    )}
                  </button>
                )}
              </div>

              <div className="mt-6 pt-5 border-t border-white/10 space-y-2.5 text-xs text-zinc-300">
                <div className="flex items-start gap-2.5">
                  <Check className="w-4 h-4 text-violet-400 shrink-0 mt-0.5" />
                  <span>
                    Manage up to <strong className="text-white tabular-nums">{touringProPlus.bandProfileLimit}</strong> separate band profiles
                  </span>
                </div>
                <div className="flex items-start gap-2.5">
                  <Check className="w-4 h-4 text-violet-400 shrink-0 mt-0.5" />
                  <span>
                    Team collaboration for up to <strong className="text-white tabular-nums">{touringProPlus.teamSeatLimit}</strong> members &amp; crew
                  </span>
                </div>
                <div className="flex items-start gap-2.5">
                  <Check className="w-4 h-4 text-violet-400 shrink-0 mt-0.5" />
                  <span>
                    <strong className="text-white tabular-nums">{touringProPlus.monthlyBoostTokens}</strong> Priority Feed Boost tokens / month
                  </span>
                </div>
                <div className="flex items-start gap-2.5">
                  <Check className="w-4 h-4 text-violet-400 shrink-0 mt-0.5" />
                  <span>Everything in {touringPro.name}, plus multi-band roster controls</span>
                </div>
                <div className="flex items-start gap-2.5">
                  <Check className="w-4 h-4 text-violet-400 shrink-0 mt-0.5" />
                  <span>Advanced tour P&amp;L reporting &amp; priority booking routing</span>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* 1B. PROMO / GIFT CODE REDEMPTION BAR (+ ADMIN GIFT GENERATOR FOR FOUNDER) */}
        <section
          aria-labelledby="promo-code-heading"
          className="rounded-xl border border-white/10 bg-[#10121a] p-4 sm:p-5 space-y-3"
        >
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-emerald-400/10 border border-emerald-400/25 flex items-center justify-center text-emerald-400 shrink-0">
                <Gift className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h2 id="promo-code-heading" className="text-sm font-semibold text-white">
                  Have a Promo or Gift Code?
                </h2>
                <p className="text-xs text-zinc-400">
                  Redeem a gifted 1-month, 6-month, 1-year, or lifetime membership pass.
                </p>
              </div>
            </div>

            {isAdminAccount && (
              <button
                type="button"
                onClick={() => setShowAdminGiftPanel((prev) => !prev)}
                className="self-start sm:self-auto px-3 py-1.5 rounded-lg border border-violet-400/30 bg-violet-500/10 hover:bg-violet-500/20 text-violet-200 text-xs font-semibold transition-colors cursor-pointer flex items-center gap-1.5 shrink-0"
              >
                <Sparkles className="w-3.5 h-3.5 text-violet-300" />
                <span>{showAdminGiftPanel ? 'Hide Gift Generator' : 'Issue Gift Codes'}</span>
              </button>
            )}
          </div>

          <form onSubmit={handleRedeemPromoCode} className="flex flex-col sm:flex-row gap-2.5">
            <input
              type="text"
              value={promoCodeInput}
              onChange={(e) => {
                setPromoCodeInput(e.target.value.toUpperCase());
                if (promoFeedback) setPromoFeedback(null);
              }}
              placeholder="ENTER CODE (E.G. NEXUS-1M-XXXX)"
              disabled={promoRedeeming || !canManageBilling}
              maxLength={48}
              aria-label="Promo or gift code"
              className="flex-1 px-3.5 py-2.5 rounded-lg bg-[#090a0f] border border-white/10 focus:border-emerald-400/70 text-xs sm:text-sm font-mono uppercase tracking-wider text-white placeholder:text-zinc-500 focus:outline-none disabled:opacity-50"
            />
            <button
              type="submit"
              disabled={promoRedeeming || !promoCodeInput.trim() || !canManageBilling}
              className="px-4 py-2.5 rounded-lg bg-emerald-400 hover:bg-emerald-300 text-[#090a0f] text-xs font-bold uppercase tracking-wider transition-colors cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300"
            >
              {promoRedeeming ? (
                <>
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  <span>Redeeming...</span>
                </>
              ) : (
                <span>Apply Code</span>
              )}
            </button>
          </form>

          {promoFeedback && (
            <div
              role="status"
              className={`rounded-lg px-3.5 py-2.5 text-xs flex items-center gap-2 border ${
                promoFeedback.type === 'success'
                  ? 'bg-emerald-500/10 border-emerald-400/30 text-emerald-300'
                  : 'bg-rose-500/10 border-rose-400/30 text-rose-300'
              }`}
            >
              {promoFeedback.type === 'success' ? (
                <Check className="w-4 h-4 shrink-0" />
              ) : (
                <AlertTriangle className="w-4 h-4 shrink-0" />
              )}
              <span>{promoFeedback.message}</span>
            </div>
          )}

          {/* Admin-only Gift Membership Code Studio */}
          {isAdminAccount && showAdminGiftPanel && (
            <div className="mt-3 pt-4 border-t border-white/10 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-xs font-bold uppercase tracking-wider text-violet-300">
                    Admin Gift Code Generator
                  </h3>
                  <p className="text-[11px] text-zinc-400 mt-0.5">
                    Create server-verified 1-month, 6-month, 1-year, or lifetime membership gifts.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={loadAdminPromoCodes}
                  disabled={adminCodesLoading}
                  className="p-1.5 rounded-lg border border-white/10 bg-[#090a0f] hover:bg-white/5 text-zinc-400 hover:text-white transition-colors cursor-pointer"
                  title="Refresh gift codes"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${adminCodesLoading ? 'animate-spin' : ''}`} />
                </button>
              </div>

              <form onSubmit={handleCreateGiftCode} className="space-y-3 rounded-xl bg-[#090a0f] border border-white/10 p-3.5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[10px] font-mono uppercase tracking-wider text-zinc-400 mb-1.5">
                      Membership Tier
                    </label>
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={() => setGiftTier('touring_pro')}
                        className={`py-2 px-2.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                          giftTier === 'touring_pro'
                            ? 'bg-emerald-400/15 border-emerald-400/50 text-emerald-300'
                            : 'bg-[#10121a] border-white/10 text-zinc-400 hover:text-white'
                        }`}
                      >
                        {touringPro.name}
                      </button>
                      <button
                        type="button"
                        onClick={() => setGiftTier('touring_pro_plus')}
                        className={`py-2 px-2.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                          giftTier === 'touring_pro_plus'
                            ? 'bg-violet-500/20 border-violet-400/60 text-violet-200'
                            : 'bg-[#10121a] border-white/10 text-zinc-400 hover:text-white'
                        }`}
                      >
                        {touringProPlus.name}
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="block text-[10px] font-mono uppercase tracking-wider text-zinc-400 mb-1.5">
                      Gift Duration
                    </label>
                    <div className="grid grid-cols-4 gap-1.5">
                      {(
                        [
                          { id: '1_month', label: '1 Mo' },
                          { id: '6_months', label: '6 Mos' },
                          { id: '1_year', label: '1 Yr' },
                          { id: 'lifetime', label: 'Life' },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setGiftDuration(opt.id)}
                          className={`py-2 px-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                            giftDuration === opt.id
                              ? 'bg-emerald-400 text-[#090a0f] border-emerald-400 font-bold'
                              : 'bg-[#10121a] border-white/10 text-zinc-400 hover:text-white'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <input
                    type="text"
                    value={giftCustomCode}
                    onChange={(e) => setGiftCustomCode(e.target.value.toUpperCase())}
                    placeholder="Custom code (optional)"
                    maxLength={32}
                    className="px-3 py-2 rounded-lg bg-[#10121a] border border-white/10 text-xs font-mono uppercase text-white placeholder:text-zinc-500 focus:outline-none focus:border-violet-400/60"
                  />
                  <input
                    type="text"
                    value={giftNote}
                    onChange={(e) => setGiftNote(e.target.value)}
                    placeholder="Recipient / note (optional)"
                    maxLength={140}
                    className="px-3 py-2 rounded-lg bg-[#10121a] border border-white/10 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-violet-400/60"
                  />
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      min={1}
                      max={500}
                      value={giftMaxUses}
                      onChange={(e) => setGiftMaxUses(Math.max(1, Number(e.target.value) || 1))}
                      aria-label="Maximum redemptions"
                      title="Max redemptions"
                      className="w-20 px-2.5 py-2 rounded-lg bg-[#10121a] border border-white/10 text-xs font-mono text-white text-center focus:outline-none focus:border-violet-400/60"
                    />
                    <button
                      type="submit"
                      disabled={adminCreatingCode}
                      className="flex-1 py-2 px-3 rounded-lg bg-violet-500 hover:bg-violet-400 text-white text-xs font-bold transition-colors cursor-pointer flex items-center justify-center gap-1.5 disabled:opacity-50"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>{adminCreatingCode ? 'Creating...' : 'Generate'}</span>
                    </button>
                  </div>
                </div>
              </form>

              {adminCodes.length > 0 && (
                <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                  {adminCodes.map((item) => {
                    const durationText =
                      item.durationPreset === '1_month'
                        ? '1 Month'
                        : item.durationPreset === '6_months'
                          ? '6 Months'
                          : item.durationPreset === '1_year'
                            ? '1 Year'
                            : 'Lifetime';
                    const tierText =
                      item.tier === 'touring_pro_plus' ? touringProPlus.name : touringPro.name;
                    return (
                      <div
                        key={item.code}
                        className="rounded-lg border border-white/10 bg-[#090a0f] px-3 py-2.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2"
                      >
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-xs font-bold text-white tracking-wider">
                              {item.code}
                            </span>
                            <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-violet-500/15 text-violet-300 border border-violet-400/25">
                              {tierText} · {durationText}
                            </span>
                            <span
                              className={`text-[10px] font-mono px-1.5 py-0.5 rounded border ${
                                item.isActive
                                  ? 'bg-emerald-500/10 text-emerald-300 border-emerald-400/25'
                                  : 'bg-zinc-800 text-zinc-400 border-white/10'
                              }`}
                            >
                              {item.isActive
                                ? `Active (${item.usesCount}/${item.maxUses})`
                                : item.usesCount >= item.maxUses
                                  ? `Redeemed (${item.usesCount}/${item.maxUses})`
                                  : 'Revoked'}
                            </span>
                          </div>
                          {item.note && (
                            <p className="text-[11px] text-zinc-400 truncate">{item.note}</p>
                          )}
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleCopyGiftCode(item.code)}
                            className="px-2.5 py-1.5 rounded-md border border-white/10 bg-[#10121a] hover:bg-white/10 text-[11px] font-mono text-zinc-200 transition-colors cursor-pointer flex items-center gap-1"
                          >
                            {copiedCode === item.code ? (
                              <>
                                <Check className="w-3 h-3 text-emerald-400" />
                                <span className="text-emerald-300">Copied</span>
                              </>
                            ) : (
                              <>
                                <Copy className="w-3 h-3" />
                                <span>Copy</span>
                              </>
                            )}
                          </button>
                          {item.isActive && (
                            <button
                              type="button"
                              onClick={() => handleRevokeGiftCode(item.code)}
                              className="p-1.5 rounded-md border border-white/10 bg-[#10121a] hover:bg-rose-500/15 hover:border-rose-500/30 text-zinc-400 hover:text-rose-300 transition-colors cursor-pointer"
                              title="Revoke code"
                              aria-label={`Revoke ${item.code}`}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </section>

        {/* 2. HORIZONTAL PAY-AS-YOU-GO PASSES STRIP */}
        <section aria-labelledby="pay-as-you-go-heading" className="space-y-3">
          <div className="flex items-baseline justify-between gap-4">
            <h2
              id="pay-as-you-go-heading"
              className="text-sm font-semibold text-white"
            >
              Touring Seasonally? Pay-As-You-Go Passes
            </h2>
            <span className="text-xs text-zinc-400 hidden sm:inline">
              One-time payment · No recurring billing
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Per Show Pass */}
            <div className="rounded-xl border border-white/10 bg-[#10121a] p-4 flex items-center justify-between gap-4">
              <div className="min-w-0">
                <div className="flex items-baseline gap-2">
                  <h3 className="text-sm font-semibold text-white">
                    {perShow.name}
                  </h3>
                  <span className="text-sm font-bold text-emerald-400 font-mono tabular-nums">
                    ${perShow.price.toFixed(2)}
                  </span>
                </div>
                <p className="text-xs text-zinc-400 mt-1 leading-relaxed">
                  {perShow.showLimit} show credit · Full POS, live tally &amp; settlement export.
                </p>
              </div>
              <button
                type="button"
                onClick={() => handleSelectPlan('per_show')}
                disabled={isProcessing !== null || !canManageBilling}
                className="px-3.5 py-2 rounded-lg border border-white/15 bg-[#171a26] hover:bg-[#202434] text-xs font-semibold text-white transition-colors cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
              >
                {isProcessing === 'per_show' ? 'Opening...' : 'Buy Pass'}
              </button>
            </div>

            {/* Per Tour Pass */}
            <div className="rounded-xl border border-white/10 bg-[#10121a] p-4 flex items-center justify-between gap-4">
              <div className="min-w-0">
                <div className="flex items-baseline gap-2">
                  <h3 className="text-sm font-semibold text-white">
                    {perTour.name}
                  </h3>
                  <span className="text-sm font-bold text-violet-400 font-mono tabular-nums">
                    ${perTour.price.toFixed(2)}
                  </span>
                </div>
                <p className="text-xs text-zinc-400 mt-1 leading-relaxed">
                  Up to <span className="tabular-nums">{perTour.dateLimit}</span> shows · Full tour routing, inventory &amp; analytics.
                </p>
              </div>
              <button
                type="button"
                onClick={() => handleSelectPlan('per_tour')}
                disabled={isProcessing !== null || !canManageBilling}
                className="px-3.5 py-2 rounded-lg border border-white/15 bg-[#171a26] hover:bg-[#202434] text-xs font-semibold text-white transition-colors cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400"
              >
                {isProcessing === 'per_tour' ? 'Opening...' : 'Buy Pass'}
              </button>
            </div>
          </div>
        </section>

        {/* 3. SAVINGS CALCULATOR (Collapsible, Below the Cards) */}
        <section className="rounded-xl border border-white/10 bg-[#10121a] overflow-hidden">
          <button
            type="button"
            onClick={() => setShowCalculator((prev) => !prev)}
            className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-white/[0.02] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-400"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <Sliders className="w-4 h-4 text-emerald-400 shrink-0" />
              <span className="text-sm font-semibold text-white">
                Plan Savings Calculator
              </span>
              <span className="text-xs text-zinc-400 hidden sm:inline">
                Estimate the lowest-cost option for your show schedule
              </span>
            </div>
            {showCalculator ? (
              <ChevronUp className="w-4 h-4 text-zinc-400 shrink-0" />
            ) : (
              <ChevronDown className="w-4 h-4 text-zinc-400 shrink-0" />
            )}
          </button>

          {showCalculator && (
            <div className="px-4 pb-5 pt-3 border-t border-white/10 space-y-4">
              <div className="flex items-center justify-between gap-4">
                <label
                  htmlFor="shows-per-month-slider"
                  className="text-xs font-medium text-zinc-300"
                >
                  Shows played per month
                </label>
                <span className="text-sm font-bold text-emerald-400 font-mono tabular-nums">
                  {showsPerMonth} {showsPerMonth === 1 ? 'show' : 'shows'} / mo
                </span>
              </div>

              <input
                id="shows-per-month-slider"
                type="range"
                min={1}
                max={40}
                value={showsPerMonth}
                onChange={(e) => setShowsPerMonth(Number(e.target.value))}
                className="w-full accent-emerald-400 cursor-pointer"
              />

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs font-mono tabular-nums">
                <div className="rounded-lg border border-white/10 bg-[#090a0f] p-3">
                  <div className="text-zinc-400 font-sans">Per Show total</div>
                  <div className="text-base font-bold text-white mt-1">
                    ${calc.perShowMonthlyCost.toFixed(2)}/mo
                  </div>
                </div>
                <div className="rounded-lg border border-white/10 bg-[#090a0f] p-3">
                  <div className="text-zinc-400 font-sans">
                    {touringPro.name} ({isAnnual ? 'Annual' : 'Monthly'})
                  </div>
                  <div className="text-base font-bold text-emerald-400 mt-1">
                    ${calc.proMonthly.toFixed(2)}/mo
                  </div>
                </div>
                <div className="rounded-lg border border-white/10 bg-[#090a0f] p-3">
                  <div className="text-zinc-400 font-sans">Est. monthly savings</div>
                  <div className="text-base font-bold text-violet-300 mt-1">
                    ${calc.savingsVsPerShow.toFixed(2)}/mo
                  </div>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pt-2 border-t border-white/10">
                <div className="text-xs text-zinc-300">
                  Best value for {showsPerMonth} shows/month:{' '}
                  <strong className="text-white">{calc.recommendedName}</strong>
                </div>
                <button
                  type="button"
                  onClick={() => handleSelectPlan(calc.recommendedKey)}
                  disabled={
                    isProcessing !== null ||
                    !canManageBilling ||
                    currentTier === calc.recommendedKey
                  }
                  className="px-3.5 py-2 rounded-lg bg-emerald-400 hover:bg-emerald-300 text-[#090a0f] text-xs font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {currentTier === calc.recommendedKey
                    ? 'Current Plan'
                    : `Select ${calc.recommendedName}`}
                </button>
              </div>
            </div>
          )}
        </section>

        {/* 4. 3-COLUMN FEATURE COMPARISON MATRIX (Single Source of Truth from billingMatrix.ts) */}
        <section className="rounded-xl border border-white/10 bg-[#10121a] overflow-hidden">
          <div className="px-4 py-3.5 border-b border-white/10 flex items-center gap-2.5">
            <Layers className="w-4 h-4 text-violet-400 shrink-0" />
            <h2 className="text-sm font-semibold text-white">
              Plan Comparison
            </h2>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-white/10 text-zinc-400">
                  <th className="py-3 px-4 font-medium">Feature</th>
                  <th className="py-3 px-4 font-medium text-right">Free</th>
                  <th className="py-3 px-4 font-semibold text-right text-emerald-400">
                    {touringPro.name}
                  </th>
                  <th className="py-3 px-4 font-semibold text-right text-violet-400">
                    {touringProPlus.name}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06]">
                {comparisonRows.map((row) => (
                  <tr key={row.label} className="hover:bg-white/[0.02]">
                    <td className="py-3 px-4 text-zinc-200 font-medium">
                      {row.label}
                    </td>
                    <td className="py-3 px-4 text-right text-zinc-400 font-mono tabular-nums">
                      {row.free}
                    </td>
                    <td className="py-3 px-4 text-right text-white font-mono tabular-nums font-medium">
                      {row.pro}
                    </td>
                    <td className="py-3 px-4 text-right text-white font-mono tabular-nums font-semibold">
                      {row.proPlus}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* 5. CRISP 5-ITEM FAQ ACCORDION */}
        <section aria-labelledby="billing-faq-heading" className="space-y-3">
          <h2 id="billing-faq-heading" className="text-sm font-semibold text-white">
            Frequently Asked Questions
          </h2>

          <div className="rounded-xl border border-white/10 bg-[#10121a] divide-y divide-white/[0.07] overflow-hidden">
            {FAQ_ITEMS.map((item) => {
              const isOpen = openFaqId === item.id;
              return (
                <div key={item.id}>
                  <button
                    type="button"
                    onClick={() => setOpenFaqId(isOpen ? null : item.id)}
                    aria-expanded={isOpen}
                    className="w-full px-4 py-3.5 flex items-center justify-between gap-4 text-left hover:bg-white/[0.02] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-400"
                  >
                    <span className="text-xs sm:text-sm font-medium text-zinc-100">
                      {item.question}
                    </span>
                    {isOpen ? (
                      <ChevronUp className="w-4 h-4 text-emerald-400 shrink-0" />
                    ) : (
                      <ChevronDown className="w-4 h-4 text-zinc-500 shrink-0" />
                    )}
                  </button>
                  {isOpen && (
                    <div className="px-4 pb-4 text-xs text-zinc-400 leading-relaxed">
                      {item.answer}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>

        {/* 6. HONEST STRIPE PAYMENT FOOTER & SUBSCRIPTION MANAGEMENT */}
        <footer className="pt-4 border-t border-white/10 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 text-xs text-zinc-400">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="text-zinc-300 font-medium">Secured by Stripe</span>
            <span aria-hidden="true" className="text-zinc-600">·</span>
            <span>Visa</span>
            <span aria-hidden="true" className="text-zinc-600">·</span>
            <span>Mastercard</span>
            <span aria-hidden="true" className="text-zinc-600">·</span>
            <span>Amex</span>
            <span aria-hidden="true" className="text-zinc-600">·</span>
            <span>Apple Pay</span>
            <span aria-hidden="true" className="text-zinc-600">·</span>
            <span>Google Pay</span>
          </div>

          {hasStripeManagedBilling && canManageBilling && (
            <button
              type="button"
              onClick={handleManageSubscription}
              disabled={portalLoading}
              className="text-xs text-zinc-300 hover:text-white underline underline-offset-4 transition-colors cursor-pointer inline-flex items-center gap-1.5 self-start sm:self-auto disabled:opacity-50"
            >
              <span>Manage or cancel subscription</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </button>
          )}
        </footer>
      </div>

      {/* IN-APP CONFIRMATION MODAL FALLBACK (Never uses window.confirm) */}
      {showCancelModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="cancel-sub-modal-title"
          className="fixed inset-0 z-[200] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div className="w-full max-w-md rounded-2xl border border-white/15 bg-[#10121a] p-6 space-y-5 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0" />
                <h3
                  id="cancel-sub-modal-title"
                  className="text-base font-bold text-white"
                >
                  Cancel Subscription?
                </h3>
              </div>
              <button
                type="button"
                onClick={() => !cancelLoading && setShowCancelModal(false)}
                aria-label="Close dialog"
                className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/5 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs sm:text-sm text-zinc-300 leading-relaxed">
              Your workspace is currently on{' '}
              <strong className="text-white">{TIER_DISPLAY_NAMES[currentTier]}</strong>.
              Canceling will end any active Stripe recurring billing and revert your
              account to the Free Plan. None of your shows, inventory, or audio files will
              be deleted.
            </p>

            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setShowCancelModal(false)}
                disabled={cancelLoading}
                className="px-4 py-2 rounded-lg border border-white/15 bg-[#171a26] hover:bg-[#202434] text-xs font-semibold text-zinc-200 transition-colors cursor-pointer disabled:opacity-50"
              >
                Keep Plan
              </button>
              <button
                type="button"
                onClick={handleConfirmCancelSubscription}
                disabled={cancelLoading}
                className="px-4 py-2 rounded-lg bg-red-600 hover:bg-red-500 text-xs font-semibold text-white transition-colors cursor-pointer flex items-center gap-2 disabled:opacity-50"
              >
                {cancelLoading && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
                <span>{cancelLoading ? 'Canceling...' : 'Confirm Cancellation'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}