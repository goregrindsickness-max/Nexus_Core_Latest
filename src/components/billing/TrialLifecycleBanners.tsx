import React, { useEffect } from 'react';
import { X, ArrowRight, ShieldCheck, Clock, Lock } from 'lucide-react';
import { AccountBillingStatus } from '../../utils/trialUtils';

interface TrialWelcomeModalProps {
  isOpen: boolean;
  billingStatus: AccountBillingStatus;
  onDismiss: () => void;
  onViewPlans: () => void;
}

export const TrialWelcomeModal: React.FC<TrialWelcomeModalProps> = ({
  isOpen,
  billingStatus,
  onDismiss,
  onViewPlans,
}) => {
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onDismiss();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onDismiss]);

  if (!isOpen || billingStatus.state !== 'trial_active') return null;

  const endDateLabel = billingStatus.formattedTrialEndDate || '14 days from today';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="trial-welcome-title"
      className="fixed inset-0 z-[210] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
    >
      <div className="w-full max-w-md rounded-2xl border border-emerald-400/35 bg-[#090a0f] p-6 shadow-2xl space-y-5">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-400/10 border border-emerald-400/30 flex items-center justify-center text-emerald-400 shrink-0">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <p className="text-xs font-medium text-emerald-400">
                14-Day Free Trial
              </p>
              <h2
                id="trial-welcome-title"
                className="text-base sm:text-lg font-bold text-white leading-snug"
              >
                Your 14-Day Touring Pro Trial is Active
              </h2>
            </div>
          </div>
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Close trial welcome"
            className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/5 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-xs sm:text-sm text-zinc-300 leading-relaxed">
          Full access to multi-band touring, POS, settlements, and Studio until{' '}
          <strong className="text-white">{endDateLabel}</strong>. No credit card required.
        </p>

        <div className="rounded-xl border border-white/10 bg-[#10121a] px-4 py-3 text-xs text-zinc-400 flex items-center justify-between gap-3">
          <span>Trial access included</span>
          <span className="text-emerald-400 font-semibold font-mono tabular-nums">
            {billingStatus.daysRemaining}{' '}
            {billingStatus.daysRemaining === 1 ? 'day' : 'days'} remaining
          </span>
        </div>

        <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2.5 pt-1">
          <button
            type="button"
            onClick={onViewPlans}
            className="px-4 py-2.5 rounded-xl border border-white/15 bg-[#10121a] hover:bg-[#171b26] text-xs font-semibold text-zinc-200 transition-colors cursor-pointer"
          >
            View Plans
          </button>
          <button
            type="button"
            onClick={onDismiss}
            className="px-4 py-2.5 rounded-xl bg-emerald-400 hover:bg-emerald-300 text-[#090a0f] text-xs font-bold transition-colors cursor-pointer inline-flex items-center justify-center gap-1.5"
          >
            <span>Enter Workspace</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
};

interface TrialWorkspaceStatusBannerProps {
  billingStatus: AccountBillingStatus;
  reminderDismissed: boolean;
  onDismissReminder: () => void;
  onOpenPlans: () => void;
  isUnrestrictedAdmin?: boolean;
  expiredBannerDismissed?: boolean;
  onDismissExpiredBanner?: () => void;
}

export const TrialWorkspaceStatusBanner: React.FC<TrialWorkspaceStatusBannerProps> = ({
  billingStatus,
  reminderDismissed,
  onDismissReminder,
  onOpenPlans,
  isUnrestrictedAdmin = false,
  expiredBannerDismissed = false,
  onDismissExpiredBanner,
}) => {
  // Case 1: Active trial with <= 3 days remaining (subtle, dismissible top bar)
  if (
    billingStatus.state === 'trial_active' &&
    billingStatus.daysRemaining <= 3 &&
    !reminderDismissed
  ) {
    return (
      <div
        role="status"
        className="w-full border-b border-violet-400/25 bg-[#10111c] px-4 py-2"
      >
        <div className="max-w-6xl mx-auto flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0 text-xs">
            <Clock className="w-3.5 h-3.5 text-violet-400 shrink-0" />
            <p className="text-zinc-200 truncate">
              <span className="font-semibold text-white tabular-nums">
                {billingStatus.daysRemaining}{' '}
                {billingStatus.daysRemaining === 1 ? 'day' : 'days'} left
              </span>{' '}
              in your Touring Pro trial
              {billingStatus.formattedTrialEndDate
                ? ` (ends ${billingStatus.formattedTrialEndDate})`
                : ''}
              .
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onOpenPlans}
              className="px-3 py-1 rounded-lg bg-violet-500 hover:bg-violet-400 text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
            >
              View Plans
            </button>
            <button
              type="button"
              onClick={onDismissReminder}
              aria-label="Dismiss trial reminder"
              className="p-1 rounded-md text-zinc-400 hover:text-white hover:bg-white/5 transition-colors cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Case 2: Trial expired -> honest View-Only / Free Tier Active banner (or one-time dismissible preview for unrestricted admins)
  const shouldShowExpiredBanner =
    (billingStatus.state === 'trial_expired_free' || isUnrestrictedAdmin) &&
    !expiredBannerDismissed;

  if (shouldShowExpiredBanner) {
    return (
      <div
        role="status"
        className="relative w-full border-b border-emerald-400/25 bg-[#090a0f]/95 px-4 py-3.5"
      >
        {onDismissExpiredBanner && (
          <button
            type="button"
            onClick={onDismissExpiredBanner}
            aria-label="Close trial status notice"
            title="Close notice"
            className="absolute top-2.5 right-2.5 p-2 rounded-lg text-zinc-400 hover:text-white hover:bg-white/5 transition-colors cursor-pointer flex items-center justify-center min-h-[36px] min-w-[36px]"
          >
            <X className="w-4 h-4" />
          </button>
        )}

        <div className="max-w-3xl mx-auto flex flex-col items-center text-center gap-2.5 px-6">
          <div className="inline-flex items-center justify-center gap-2">
            <Lock className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            <span className="text-xs sm:text-sm font-semibold text-white">
              Trial Ended — View-Only / Free Tier Active
            </span>
          </div>

          <p className="text-xs text-zinc-300 leading-relaxed max-w-xl">
            All existing shows, sales, merch, settlements, and stems remain readable and exportable. Upgrade to create new records or add bands.
          </p>

          <button
            type="button"
            onClick={onOpenPlans}
            className="mt-0.5 px-5 py-2 rounded-xl bg-emerald-400 hover:bg-emerald-300 text-[#090a0f] text-xs font-bold transition-colors cursor-pointer whitespace-nowrap"
          >
            Upgrade Plan
          </button>
        </div>
      </div>
    );
  }

  return null;
};

interface TrialUpgradePromptModalProps {
  actionLabel: string | null;
  billingStatus: AccountBillingStatus;
  onClose: () => void;
  onOpenPlans: () => void;
}

export const TrialUpgradePromptModal: React.FC<TrialUpgradePromptModalProps> = ({
  actionLabel,
  billingStatus,
  onClose,
  onOpenPlans,
}) => {
  useEffect(() => {
    if (!actionLabel) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [actionLabel, onClose]);

  if (!actionLabel) return null;

  const isExpired = billingStatus.state === 'trial_expired_free';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="trial-upgrade-prompt-title"
      className="fixed inset-0 z-[220] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
    >
      <div className="w-full max-w-md rounded-2xl border border-white/15 bg-[#090a0f] p-6 shadow-2xl space-y-5">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-violet-500/15 border border-violet-400/35 flex items-center justify-center text-violet-300 shrink-0">
              <Lock className="w-5 h-5" />
            </div>
            <div>
              <p className="text-xs font-medium text-violet-300">
                {isExpired ? 'Free Tier · View-Only' : 'Plan Limit Reached'}
              </p>
              <h3
                id="trial-upgrade-prompt-title"
                className="text-base font-bold text-white"
              >
                Upgrade to Continue
              </h3>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close upgrade prompt"
            className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/5 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-2.5 text-xs sm:text-sm text-zinc-300 leading-relaxed">
          <p>
            <strong className="text-white">{actionLabel}</strong> requires an active Touring Pro plan or a Per-Show / Per-Tour pass.
          </p>
          <p className="text-zinc-400 text-xs">
            Your existing bands, shows, merch catalog, settlements, and Studio files are completely safe and remain readable and exportable on the Free Tier.
          </p>
        </div>

        <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2.5 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2.5 rounded-xl border border-white/15 bg-[#10121a] hover:bg-[#171b26] text-xs font-semibold text-zinc-200 transition-colors cursor-pointer"
          >
            Continue Viewing
          </button>
          <button
            type="button"
            onClick={onOpenPlans}
            className="px-4 py-2.5 rounded-xl bg-emerald-400 hover:bg-emerald-300 text-[#090a0f] text-xs font-bold transition-colors cursor-pointer inline-flex items-center justify-center gap-1.5"
          >
            <span>View Plans &amp; Upgrade</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
};
