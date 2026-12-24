import React from 'react';
import StripeConnectPayoutSection from '../../StripeConnectPayoutSection';
import { useSessionStore } from '../../../store/useSessionStore';
import { useNotificationStore } from '../../../store/useNotificationStore';
import { useSettingsAccent } from '../SettingsShell';
import { PersistedWorkspaceKey } from '../../../utils/workspacePreference';

export interface SharedPayoutsBillingPanelProps {
  workspace?: PersistedWorkspaceKey | string;
  role: 'band' | 'promoter' | 'creative' | 'label';
  portalLabel?: string;
  clearanceLevel?: number;
  showClearanceLockoutBanner?: boolean;
  collapsiblePanels?: boolean;
  /** Optional fallback profile when rendered outside hydrated session store (e.g. isolated unit tests). */
  userProfile?: any;
  /** Optional legacy callback mirror; Zustand `useSessionStore.patchUserProfile` is always called first. */
  onProfilePatched?: (nextProfile: any) => void;
  /** Optional extra workspace-specific payout gateways (PayPal OAuth, Bank Transfer, Deferred checkbox, etc.). */
  children?: React.ReactNode;
}

/**
 * Shared Payouts & Billing panel uniting Stripe Connect + clearance lockout notice
 * across Band, Promoter, Creative, and Label settings, directly wired to
 * `useSessionStore` and `useNotificationStore`.
 */
export const SharedPayoutsBillingPanel: React.FC<SharedPayoutsBillingPanelProps> = ({
  workspace,
  role,
  portalLabel,
  clearanceLevel = 5,
  showClearanceLockoutBanner = false,
  collapsiblePanels = false,
  userProfile: propProfile,
  onProfilePatched,
  children,
}) => {
  const storeProfile = useSessionStore((s) => s.userProfile);
  const effectiveProfile = storeProfile || propProfile || {};
  const accent = useSettingsAccent(workspace || role);

  const handleSetProfile = (updaterOrNext: any) => {
    if (typeof updaterOrNext === 'function') {
      useSessionStore.getState().patchUserProfile((prev) => updaterOrNext(prev || effectiveProfile));
    } else if (updaterOrNext && typeof updaterOrNext === 'object') {
      useSessionStore.getState().patchUserProfile(updaterOrNext);
    }
    if (onProfilePatched) {
      const latest = useSessionStore.getState().userProfile;
      onProfilePatched(latest || updaterOrNext);
    }
  };

  const handleNotify = (msg: string) => {
    useNotificationStore.getState().showToast(msg, 'info');
  };

  return (
    <div className="space-y-4">
      {showClearanceLockoutBanner && clearanceLevel < 5 && (
        <div className="p-3 bg-red-950/15 border border-red-950/40 rounded-xl text-red-400 text-[10px] leading-relaxed font-sans text-left">
          ⚠️ <strong>FINANCIAL ACCOUNT LOCKOUT:</strong> Level 5 Owner privilege is required to
          disconnect or update merchant payout routers. Level {clearanceLevel} has view-only
          telemetry rights over billing parameters.
        </div>
      )}

      <StripeConnectPayoutSection
        userProfile={effectiveProfile}
        setUserProfile={handleSetProfile}
        triggerNotification={handleNotify}
        showLocalToast={handleNotify}
        role={role}
        portalLabel={portalLabel}
        theme={accent.stripeTheme}
        accentColor={accent.stripeAccentColor}
        collapsiblePanels={collapsiblePanels}
        clearanceLevel={clearanceLevel}
      />

      {children}
    </div>
  );
};
