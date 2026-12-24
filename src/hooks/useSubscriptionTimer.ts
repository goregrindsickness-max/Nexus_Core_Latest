import { useState, useEffect, useCallback, useMemo } from 'react';
import { getAccountBillingStatus, TRIAL_DURATION_MS } from '../utils/trialUtils';
import { useSessionStore } from '../store/useSessionStore';

export interface UseSubscriptionTimerReturn {
  activePlan: string;
  setActivePlan: React.Dispatch<React.SetStateAction<string>>;
  trialStartTime: number;
  currentTime: Date;
  getTrialCountdownStr: () => string;
  isTrialExpired: boolean;
}

export function useSubscriptionTimer(userProfile?: any): UseSubscriptionTimerReturn {
  const activePlan = useSessionStore((s) => s.activePlan);
  const setSessionActivePlan = useSessionStore((s) => s.setActivePlan);
  const storeUserProfile = useSessionStore((s) => s.userProfile);
  const effectiveProfile = userProfile ?? storeUserProfile;

  const setActivePlan: React.Dispatch<React.SetStateAction<string>> = useCallback(
    (updater) => {
      const next =
        typeof updater === 'function'
          ? updater(useSessionStore.getState().activePlan)
          : updater;
      setSessionActivePlan(next);
    },
    [setSessionActivePlan]
  );

  const [trialStartTime] = useState<number>(() => {
    try {
      const saved = localStorage.getItem('tally_trial_start_time');
      if (saved) {
        const parsed = parseInt(saved, 10);
        if (!isNaN(parsed)) return parsed;
      }
    } catch (_) {}

    const now = Date.now();
    try {
      localStorage.setItem('tally_trial_start_time', now.toString());
    } catch (_) {}
    return now;
  });

  const [currentTime, setCurrentTime] = useState<Date>(() => new Date());

  useEffect(() => {
    const timer = setInterval(() => {
      setCurrentTime(new Date());
    }, 5000);
    return () => {
      clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    const tier = String(
      effectiveProfile?.sub_tier || effectiveProfile?.subscription_tier || ''
    ).toLowerCase();
    if (tier === 'touring_pro_plus' && activePlan !== 'touring-pro-plus') {
      setSessionActivePlan('touring-pro-plus');
    } else if (tier === 'touring_pro' && activePlan !== 'touring-pro') {
      setSessionActivePlan('touring-pro');
    } else if ((tier === 'free_for_life' || tier === 'free') && activePlan !== '') {
      setSessionActivePlan('');
    }
  }, [effectiveProfile?.sub_tier, effectiveProfile?.subscription_tier, activePlan, setSessionActivePlan]);

  const getTrialCountdownStr = useCallback(() => {
    const now = Date.now();
    const billingStatus = getAccountBillingStatus(userProfile, activePlan, now);

    if (billingStatus.state === 'subscribed') {
      try {
        const isPromoGated = localStorage.getItem('nexus_core_promo_gated') === 'true';
        if (isPromoGated) {
          const yearInMs = 365 * 24 * 60 * 60 * 1000;
          const endTime = trialStartTime + yearInMs;
          const timeLeft = Math.max(0, endTime - now);
          if (timeLeft <= 0) return 'Expired (1 Year)';

          const days = Math.floor(timeLeft / (24 * 60 * 60 * 1000));
          const hours = Math.floor((timeLeft % (24 * 60 * 60 * 1000)) / (60 * 60 * 1000));
          return `${days}d ${hours}h Promo`;
        }
      } catch (_) {}
      return 'Active (No Exp.)';
    }

    if (billingStatus.state === 'trial_expired_free') {
      return 'Expired';
    }

    const endMs = billingStatus.trialEndsAt
      ? Date.parse(billingStatus.trialEndsAt)
      : trialStartTime + TRIAL_DURATION_MS;
    const timeLeft = Math.max(0, endMs - now);

    if (timeLeft <= 0) {
      return 'Expired';
    }

    const days = Math.floor(timeLeft / (24 * 60 * 60 * 1000));
    const hours = Math.floor((timeLeft % (24 * 60 * 60 * 1000)) / (60 * 60 * 1000));
    const minutes = Math.floor((timeLeft % (60 * 60 * 1000)) / (60 * 1000));

    return `${days}d ${hours}h ${minutes}m`;
  }, [activePlan, trialStartTime, userProfile]);

  const isTrialExpired = useMemo(() => {
    const status = getAccountBillingStatus(userProfile, activePlan, currentTime.getTime());
    return status.state === 'trial_expired_free';
  }, [userProfile, activePlan, currentTime]);

  return {
    activePlan,
    setActivePlan,
    trialStartTime,
    currentTime,
    getTrialCountdownStr,
    isTrialExpired,
  };
}
