import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Landmark,
  CheckCircle2,
  AlertCircle,
  ExternalLink,
  RefreshCw,
  ShieldCheck,
  DollarSign,
  ArrowUpRight,
  Lock,
  Loader2,
  Wallet,
  CreditCard,
  Plus,
  Building2,
  Users,
  Sparkles,
  Clock,
  Send,
  Link2,
  Globe,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import { supabase } from '../lib/supabaseClient';
import { authFetch } from '../utils/apiConfig';
import {
  STRIPE_CONNECT_COUNTRIES,
  STRIPE_CONNECT_COUNTRY_CODES,
  normalizeCountryCode,
} from '../constants/location';
import { formatCurrency, useLocalePreferences } from '../utils/localePreferences';
import {
  getStoredWallets,
  addCardToWallet,
  connectWalletWithOAuth,
  UserWalletsState,
  WalletCard,
} from '../services/digitalWalletService';
import {
  ConnectEntityType,
  OwnedConnectEntity,
  PayoutLedgerEntry,
  PayoutLedgerSummary,
  PayoutMethodType,
  SellerPayoutRoute,
  resolvePayoutRouteForSeller,
  savePayoutRoute,
  getPayoutMethodDisplayLabel,
  fetchOwnedConnectEntitiesFromServer,
  fetchPayoutLedgerFromServer,
  confirmLedgerEntryOnServer,
  disburseLedgerOnServer,
} from '../services/payoutRoutingService';

export interface StripeConnectPayoutSectionProps {
  userProfile: any;
  setUserProfile?: (updater: any) => void;
  portalLabel?: string;
  accentColor?: 'emerald' | 'purple' | 'amber' | 'sky' | 'rose' | 'pink';
  compact?: boolean;
  collapsiblePanels?: boolean;
  onNotify?: (title: string, message: string, type?: string) => void;
  triggerNotification?: (msg: any, subtitle?: string, icon?: string) => void;
  showLocalToast?: (msg: string) => void;
  role?: string;
  theme?: string;
  clearanceLevel?: number;
}

interface ConnectAccountStatus {
  connected: boolean;
  accountId?: string;
  chargesEnabled?: boolean;
  payoutsEnabled?: boolean;
  detailsSubmitted?: boolean;
  email?: string | null;
  country?: string;
  defaultCurrency?: string;
  warning?: string;
}

const ENTITY_TABLE_BY_TYPE: Record<ConnectEntityType, string> = {
  profile: 'profiles',
  band: 'bands',
  promoter: 'promoters',
  label: 'labels',
  creative: 'creatives',
};

const SOURCE_MODULE_LABELS: Record<string, string> = {
  all: 'All Modules',
  pos: 'Live POS',
  distro_shop: 'Distro / Shop',
  CLOSET_P2P: 'Scene Exchange / Closet',
  ticketing: 'Ticketing',
  TICKET_RESALE: 'Ticket Resale',
  AFFILIATE_SHARE: 'Share & Earn',
  show_settlements: 'Show Settlements',
  creative_crew: 'Creative / Crew',
  CREATIVE_GIG: 'Creative Packages',
  STREET_TEAM: 'Street Team',
  label_splits: 'Label Splits',
};

const STATUS_BADGE_STYLES: Record<string, { label: string; className: string }> = {
  pending_confirmation: {
    label: 'Pending Confirmation',
    className: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
  },
  clearing: {
    label: 'Clearing (7-Day Buffer)',
    className: 'bg-purple-500/15 text-purple-300 border-purple-500/30',
  },
  ready_for_payout: {
    label: 'Ready for Payout',
    className: 'bg-[#00ffcc]/15 text-[#00ffcc] border-[#00ffcc]/40',
  },
  paid: {
    label: 'Paid',
    className: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  },
  disputed: {
    label: 'Disputed',
    className: 'bg-[#E11D48]/15 text-rose-300 border-[#E11D48]/40',
  },
  refunded: {
    label: 'Refunded',
    className: 'bg-zinc-800 text-zinc-400 border-zinc-700',
  },
};

function formatCountdownRemaining(unlocksAt?: string): string {
  if (!unlocksAt) return '7d buffer';
  const diffMs = new Date(unlocksAt).getTime() - Date.now();
  if (!Number.isFinite(diffMs) || diffMs <= 0) return 'Unlocked';
  const totalHours = Math.ceil(diffMs / (1000 * 60 * 60));
  const days = Math.floor(totalHours / 24);
  const hours = totalHours % 24;
  return `${days}d ${hours}h remaining`;
}

export const StripeConnectPayoutSection: React.FC<StripeConnectPayoutSectionProps> = ({
  userProfile,
  setUserProfile,
  portalLabel = 'Creator & Seller',
  accentColor = 'emerald',
  compact = false,
  collapsiblePanels = false,
  onNotify,
  triggerNotification,
  showLocalToast,
  role,
  theme,
}) => {
  const isCreativePink = accentColor === 'pink' || theme === 'pink' || role === 'creative';
  const resolvedAccentColor = isCreativePink ? 'pink' : accentColor;
  const [isWalletHubOpen, setIsWalletHubOpen] = useState(!collapsiblePanels);
  const [isLedgerOpen, setIsLedgerOpen] = useState(!collapsiblePanels);
  const notifyUser = useCallback(
    (title: string, message: string, type?: string) => {
      if (onNotify) {
        onNotify(title, message, type);
      } else if (showLocalToast) {
        showLocalToast(`${title}: ${message}`);
      } else if (triggerNotification) {
        triggerNotification(`${title}: ${message}`);
      }
    },
    [onNotify, showLocalToast, triggerNotification]
  );

  const { preferences: localePrefs } = useLocalePreferences(null, userProfile);
  const [status, setStatus] = useState<ConnectAccountStatus | null>(null);
  const [loading, setLoading] = useState(false);
  const [onboardingLoading, setOnboardingLoading] = useState(false);
  const [linkingPrimary, setLinkingPrimary] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [payoutCountry, setPayoutCountry] = useState<string>(() => {
    const normalized = normalizeCountryCode(userProfile?.country || 'US', 'US');
    return STRIPE_CONNECT_COUNTRY_CODES.has(normalized) ? normalized : 'US';
  });

  useEffect(() => {
    if (status?.country) {
      const normalized = normalizeCountryCode(status.country);
      if (normalized && STRIPE_CONNECT_COUNTRY_CODES.has(normalized)) {
        setPayoutCountry(normalized);
      }
    }
  }, [status?.country]);

  const activeCurrency = (status?.defaultCurrency || localePrefs.currency || 'USD').toUpperCase();
  const formatPayoutCents = useCallback(
    (cents: number, currencyOverride?: string | null) =>
      formatCurrency((Number(cents) || 0) / 100, currencyOverride || activeCurrency),
    [activeCurrency]
  );

  const [serverEntities, setServerEntities] = useState<OwnedConnectEntity[]>([]);
  const [selectedEntityIndex, setSelectedEntityIndex] = useState<number>(0);

  // 3-State Payout Ledger & Filters
  const [ledgerEntries, setLedgerEntries] = useState<PayoutLedgerEntry[]>([]);
  const [ledgerSummary, setLedgerSummary] = useState<PayoutLedgerSummary>({
    pendingConfirmationCents: 0,
    clearingCents: 0,
    readyForPayoutCents: 0,
    paidToDateCents: 0,
  });
  const [ledgerLoading, setLedgerLoading] = useState(false);
  const [confirmingLedgerId, setConfirmingLedgerId] = useState<string | null>(null);
  const [disbursingLedger, setDisbursingLedger] = useState(false);
  const [directionFilter, setDirectionFilter] = useState<string>('all');
  const [sourceModuleFilter, setSourceModuleFilter] = useState<string>('all');

  const loadEntities = useCallback(async () => {
    const entities = await fetchOwnedConnectEntitiesFromServer();
    if (entities.length > 0) {
      setServerEntities(entities);
    }
  }, []);

  useEffect(() => {
    if (userProfile?.id) {
      loadEntities();
    }
  }, [userProfile?.id, loadEntities]);

  const entityOptions = useMemo<OwnedConnectEntity[]>(() => {
    if (serverEntities.length > 0) return serverEntities;
    const profileName =
      userProfile?.name ||
      userProfile?.username ||
      userProfile?.displayName ||
      userProfile?.handle ||
      'Primary Profile';
    return [
      {
        entityType: 'profile',
        entityId: String(userProfile?.id || 'profile'),
        entityName: profileName,
        roleLabel: `${portalLabel} Profile`,
        stripeAccountId:
          userProfile?.stripe_account_id ||
          userProfile?.creative_metadata?.stripe_account_id ||
          userProfile?.promoter_metadata?.stripe_account_id ||
          undefined,
        chargesEnabled: Boolean(userProfile?.stripe_charges_enabled),
        payoutsEnabled: Boolean(userProfile?.stripe_payouts_enabled),
        detailsSubmitted: Boolean(userProfile?.stripe_details_submitted),
      },
    ];
  }, [serverEntities, userProfile, portalLabel]);

  const activeEntity = entityOptions[selectedEntityIndex] || entityOptions[0];
  const primaryProfileEntity = useMemo(
    () => entityOptions.find((e) => e.entityType === 'profile') || entityOptions[0],
    [entityOptions]
  );

  const [wallets, setWallets] = useState<UserWalletsState>(() =>
    getStoredWallets(userProfile)
  );

  const [activeRoute, setActiveRoute] = useState<SellerPayoutRoute>(() =>
    resolvePayoutRouteForSeller({
      bandId: activeEntity.entityType === 'band' ? activeEntity.entityId : undefined,
      bandName: activeEntity.entityType === 'band' ? activeEntity.entityName : undefined,
      sellerId: activeEntity.entityType === 'profile' ? activeEntity.entityId : undefined,
      sellerName: activeEntity.entityType === 'profile' ? activeEntity.entityName : undefined,
      userProfile,
    })
  );

  const [selectedMethod, setSelectedMethod] = useState<PayoutMethodType>(
    activeRoute.preferredMethod || 'stripe'
  );
  const [paypalEmailInput, setPaypalEmailInput] = useState<string>(
    activeRoute.paypalEmail || (activeEntity.entityType === 'profile' ? userProfile?.email || '' : '')
  );
  const [selectedWalletCardId, setSelectedWalletCardId] = useState<string>(
    activeRoute.walletCardId || ''
  );

  const [bankNameInput, setBankNameInput] = useState<string>(
    activeRoute.bankName || ''
  );
  const [accountHolderInput, setAccountHolderInput] = useState<string>(
    activeRoute.accountHolderName || activeEntity.entityName
  );
  const [routingLast4Input, setRoutingLast4Input] = useState<string>(
    activeRoute.routingLast4 || ''
  );
  const [accountLast4Input, setAccountLast4Input] = useState<string>(
    activeRoute.cardLast4 || ''
  );
  const [bankFundingType, setBankFundingType] = useState<'bank' | 'debit'>(
    activeRoute.fundingType === 'debit' ? 'debit' : 'bank'
  );

  const [showAddWalletInstrument, setShowAddWalletInstrument] = useState(false);
  const [newInstrumentBrand, setNewInstrumentBrand] = useState('Visa Debit');
  const [newInstrumentLast4, setNewInstrumentLast4] = useState('');
  const [newInstrumentFunding, setNewInstrumentFunding] = useState<'debit' | 'bank'>('debit');
  const [newInstrumentNickname, setNewInstrumentNickname] = useState('');

  const loadLedger = useCallback(async () => {
    if (!userProfile?.id) return;
    setLedgerLoading(true);
    try {
      const data = await fetchPayoutLedgerFromServer({
        entityId: activeEntity?.entityType !== 'profile' ? activeEntity?.entityId : undefined,
        direction: directionFilter,
        sourceModule: sourceModuleFilter,
      });
      setLedgerEntries(data.entries);
      setLedgerSummary(data.summary);
    } finally {
      setLedgerLoading(false);
    }
  }, [userProfile?.id, activeEntity?.entityType, activeEntity?.entityId, directionFilter, sourceModuleFilter]);

  useEffect(() => {
    loadLedger();
  }, [loadLedger]);

  // Sync when entity changes
  useEffect(() => {
    const resolved = resolvePayoutRouteForSeller({
      bandId: activeEntity.entityType === 'band' ? activeEntity.entityId : undefined,
      bandName: activeEntity.entityType === 'band' ? activeEntity.entityName : undefined,
      sellerId: activeEntity.entityType !== 'band' ? activeEntity.entityId : undefined,
      sellerName: activeEntity.entityType !== 'band' ? activeEntity.entityName : undefined,
      userProfile,
    });
    if (activeEntity.stripeAccountId && !resolved.stripeAccountId) {
      resolved.stripeAccountId = activeEntity.stripeAccountId;
    }
    setActiveRoute(resolved);
    setSelectedMethod(resolved.preferredMethod || 'stripe');
    setPaypalEmailInput(
      resolved.paypalEmail || (activeEntity.entityType === 'profile' ? userProfile?.email || '' : '')
    );
    setSelectedWalletCardId(resolved.walletCardId || '');
    setBankNameInput(resolved.bankName || '');
    setAccountHolderInput(resolved.accountHolderName || activeEntity.entityName);
    setRoutingLast4Input(resolved.routingLast4 || '');
    setAccountLast4Input(resolved.cardLast4 || '');
  }, [activeEntity, userProfile]);

  useEffect(() => {
    const refreshWalletsAndLedger = () => {
      setWallets(getStoredWallets(userProfile));
      loadLedger();
    };
    window.addEventListener('nexus-wallets-changed', refreshWalletsAndLedger);
    window.addEventListener('nexus_payout_ledger_updated', refreshWalletsAndLedger);
    window.addEventListener('nexus_payout_routes_updated', refreshWalletsAndLedger);
    return () => {
      window.removeEventListener('nexus-wallets-changed', refreshWalletsAndLedger);
      window.removeEventListener('nexus_payout_ledger_updated', refreshWalletsAndLedger);
      window.removeEventListener('nexus_payout_routes_updated', refreshWalletsAndLedger);
    };
  }, [userProfile, loadLedger]);

  const getStoredAccountId = useCallback((): string | null => {
    if (activeEntity?.stripeAccountId) return activeEntity.stripeAccountId;
    if (activeRoute.stripeAccountId) return activeRoute.stripeAccountId;
    if (activeEntity?.entityType === 'profile') {
      if (userProfile?.stripe_account_id) return userProfile.stripe_account_id;
      if (userProfile?.creative_metadata?.stripe_account_id) {
        return userProfile.creative_metadata.stripe_account_id;
      }
      if (userProfile?.promoter_metadata?.stripe_account_id) {
        return userProfile.promoter_metadata.stripe_account_id;
      }
    }
    return null;
  }, [userProfile, activeEntity, activeRoute]);

  const persistAccountId = useCallback(
    async (
      accountId: string,
      fullStatus?: ConnectAccountStatus,
      targetEntity?: { entityType: ConnectEntityType; entityId?: string }
    ) => {
      const entityType = targetEntity?.entityType || activeEntity.entityType;
      const entityId = targetEntity?.entityId || activeEntity.entityId;

      if (setUserProfile && entityType === 'profile') {
        setUserProfile((prev: any) => {
          if (!prev) return prev;
          return {
            ...prev,
            stripe_account_id: accountId,
            stripe_charges_enabled: fullStatus?.chargesEnabled ?? prev.stripe_charges_enabled,
            stripe_payouts_enabled: fullStatus?.payoutsEnabled ?? prev.stripe_payouts_enabled,
            stripe_details_submitted: fullStatus?.detailsSubmitted ?? prev.stripe_details_submitted,
            creative_metadata: {
              ...(prev.creative_metadata || {}),
              stripe_account_id: accountId,
              stripe_charges_enabled: fullStatus?.chargesEnabled ?? false,
              stripe_payouts_enabled: fullStatus?.payoutsEnabled ?? false,
            },
            promoter_metadata: {
              ...(prev.promoter_metadata || {}),
              stripe_account_id: accountId,
              stripe_charges_enabled: fullStatus?.chargesEnabled ?? false,
              stripe_payouts_enabled: fullStatus?.payoutsEnabled ?? false,
            },
          };
        });
      }

      if (supabase && entityId) {
        const targetTable = ENTITY_TABLE_BY_TYPE[entityType];
        if (targetTable) {
          try {
            await supabase
              .from(targetTable)
              .update({
                stripe_account_id: accountId,
                ...(fullStatus
                  ? {
                      stripe_charges_enabled: Boolean(fullStatus.chargesEnabled),
                      stripe_payouts_enabled: Boolean(fullStatus.payoutsEnabled),
                      stripe_details_submitted: Boolean(fullStatus.detailsSubmitted),
                    }
                  : {}),
                updated_at: new Date().toISOString(),
              })
              .eq('id', entityId);
          } catch {
            // Non-blocking if column absent
          }
        }
      }
    },
    [setUserProfile, activeEntity]
  );

  const fetchAccountStatus = useCallback(
    async (
      accountId: string,
      targetEntity?: { entityType: ConnectEntityType; entityId?: string }
    ) => {
      if (!accountId) return;
      setLoading(true);
      setErrorMsg(null);
      try {
        const res = await authFetch(
          `/api/stripe/connect/account-status/${encodeURIComponent(accountId)}`
        );
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data?.error || 'Could not verify Stripe Connect status');
        }
        setStatus(data);
        await persistAccountId(accountId, data, targetEntity);
        await loadEntities();
      } catch (err: any) {
        setErrorMsg(err.message || 'Unable to load payout status');
      } finally {
        setLoading(false);
      }
    },
    [persistAccountId, loadEntities]
  );

  useEffect(() => {
    const existingId = getStoredAccountId();
    if (existingId) {
      fetchAccountStatus(existingId);
    } else {
      setStatus(null);
    }
  }, [activeEntity?.entityType, activeEntity?.entityId, getStoredAccountId, fetchAccountStatus]);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const stripeConnectState = params.get('stripe_connect');
      const returnedAccountId = params.get('account_id');
      const returnedEntityType = params.get('entity_type') as ConnectEntityType | null;
      const returnedEntityId = params.get('entity_id') || undefined;
      if (stripeConnectState === 'return' && returnedAccountId) {
        fetchAccountStatus(
          returnedAccountId,
          returnedEntityType ? { entityType: returnedEntityType, entityId: returnedEntityId } : undefined
        );
        notifyUser(
          'Stripe Connect Updated',
          'Your payout account status has been verified.',
          'success'
        );
        const cleanUrl =
          window.location.origin + window.location.pathname + window.location.hash;
        window.history.replaceState({}, document.title, cleanUrl);
      }
    }
  }, [fetchAccountStatus, notifyUser]);

  const handleConnectOrResume = async () => {
    setOnboardingLoading(true);
    setErrorMsg(null);
    try {
      const existingAccountId = getStoredAccountId();
      const res = await authFetch('/api/stripe/connect/create-account', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          entityType: activeEntity.entityType,
          entityId: activeEntity.entityId,
          country: payoutCountry,
          email: userProfile?.email || undefined,
          name: activeEntity.entityName || userProfile?.name || userProfile?.username || 'Nexus Creator',
          existingAccountId: existingAccountId || undefined,
          businessType: activeEntity.entityType === 'label' ? 'company' : 'individual',
          returnUrl: `${window.location.origin}/?stripe_connect=return&entity_type=${encodeURIComponent(
            activeEntity.entityType
          )}&entity_id=${encodeURIComponent(activeEntity.entityId || '')}`,
          refreshUrl: `${window.location.origin}/?stripe_connect=refresh&entity_type=${encodeURIComponent(
            activeEntity.entityType
          )}&entity_id=${encodeURIComponent(activeEntity.entityId || '')}`,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to initialize Stripe Connect onboarding.');
      }

      if (data.accountId) {
        await persistAccountId(data.accountId);
      }

      const redirectUrl = data.url || data.onboardingUrl;
      if (redirectUrl) {
        window.location.href = redirectUrl;
        return;
      }

      if (data.accountId) {
        await fetchAccountStatus(data.accountId);
        const saved = savePayoutRoute({
          entityType: activeEntity.entityType,
          entityId: activeEntity.entityId,
          entityName: activeEntity.entityName,
          preferredMethod: 'stripe',
          stripeAccountId: data.accountId,
          destinationLabel: `Stripe Connect (${data.accountId.slice(0, 10)}...)`,
        });
        setActiveRoute(saved);
        notifyUser(
          'Stripe Connect Linked',
          `Payout account active for ${activeEntity.entityName}.`,
          'success'
        );
      }
    } catch (err: any) {
      setErrorMsg(err.message || 'Could not start Stripe Connect onboarding');
      notifyUser('Payout Setup Error', err.message || 'Failed to connect Stripe', 'error');
    } finally {
      setOnboardingLoading(false);
    }
  };

  const handleUsePrimaryPayoutAccount = async () => {
    const primaryAcctId =
      primaryProfileEntity?.stripeAccountId || userProfile?.stripe_account_id;
    if (!primaryAcctId || !activeEntity?.entityId) return;

    setLinkingPrimary(true);
    setErrorMsg(null);
    try {
      const res = await authFetch('/api/stripe/connect/create-account', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          entityType: activeEntity.entityType,
          entityId: activeEntity.entityId,
          usePrimaryAccountId: primaryAcctId,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to link primary payout account');
      }

      const saved = savePayoutRoute({
        entityType: activeEntity.entityType,
        entityId: activeEntity.entityId,
        entityName: activeEntity.entityName,
        preferredMethod: 'stripe',
        stripeAccountId: data.accountId || primaryAcctId,
        destinationLabel: `Stripe Connect (${String(data.accountId || primaryAcctId).slice(0, 10)}...)`,
      });
      setActiveRoute(saved);
      await loadEntities();
      await fetchAccountStatus(data.accountId || primaryAcctId);
      notifyUser(
        'Primary Payout Account Linked',
        `${activeEntity.entityName} now routes directly to your verified Stripe Connect account.`,
        'success'
      );
    } catch (err: any) {
      setErrorMsg(err.message || 'Unable to link primary payout account');
      notifyUser('Link Error', err.message || 'Could not link primary account', 'error');
    } finally {
      setLinkingPrimary(false);
    }
  };

  const handleConfirmEntry = async (ledgerId: string) => {
    setConfirmingLedgerId(ledgerId);
    try {
      const res = await confirmLedgerEntryOnServer(ledgerId);
      if (!res.success) {
        notifyUser('Confirmation Error', res.error || 'Could not confirm entry', 'error');
        return;
      }
      notifyUser(
        'Delivery / Show Confirmed',
        'Payout moved into 7-day clearing protection window.',
        'success'
      );
      await loadLedger();
    } finally {
      setConfirmingLedgerId(null);
    }
  };

  const handleDisburseReady = async (ledgerIds?: string[]) => {
    setDisbursingLedger(true);
    setErrorMsg(null);
    try {
      const res = await disburseLedgerOnServer({
        ledgerIds,
        entityId: activeEntity?.entityType !== 'profile' ? activeEntity?.entityId : undefined,
      });
      if (res.error) {
        setErrorMsg(res.error);
        notifyUser('Disbursement Error', res.error, 'error');
        return;
      }
      const count = res.disbursedCount || 0;
      const formattedTotal = formatPayoutCents(res.totalDisbursedCents || 0);
      if (count > 0) {
        notifyUser(
          'Payouts Disbursed',
          `Transferred ${formattedTotal} across ${count} settled ${count === 1 ? 'entry' : 'entries'}.`,
          'success'
        );
      } else if (res.skipped && res.skipped.length > 0) {
        notifyUser('No Transfers Executed', res.skipped[0].reason, 'error');
      } else {
        notifyUser('Up to Date', 'No unlocked ready-for-payout balances pending.', 'success');
      }
      await loadLedger();
    } finally {
      setDisbursingLedger(false);
    }
  };

  const getCardsForWalletMethod = (method: PayoutMethodType): WalletCard[] => {
    if (method === 'google_wallet') return wallets.google?.cards || [];
    if (method === 'apple_wallet') return wallets.apple?.cards || [];
    if (method === 'paypal') return wallets.paypal?.cards || [];
    return [];
  };

  const handleSavePreferredRoute = (methodOverride?: PayoutMethodType, cardOverride?: WalletCard) => {
    const targetMethod = methodOverride || selectedMethod;
    const cards = getCardsForWalletMethod(targetMethod);
    const chosenCard =
      cardOverride ||
      cards.find((c) => c.id === selectedWalletCardId) ||
      cards.find((c) => c.isDefault) ||
      cards[0];

    let destinationLabel = '';
    const stripeAccountId =
      status?.accountId || getStoredAccountId() || activeRoute.stripeAccountId;

    if (targetMethod === 'stripe') {
      if (!stripeAccountId) {
        notifyUser(
          'Stripe Onboarding Required',
          'Complete Stripe Express onboarding or use your primary verified Connect account before setting Stripe as default.',
          'error'
        );
        return;
      }
      const shortId =
        stripeAccountId.length > 14
          ? `${stripeAccountId.slice(0, 9)}...${stripeAccountId.slice(-4)}`
          : stripeAccountId;
      destinationLabel = `Stripe Connect (${shortId})`;
    } else if (targetMethod === 'paypal') {
      const cleanEmail = paypalEmailInput.trim();
      if (!cleanEmail) {
        notifyUser('PayPal Email Required', 'Enter your PayPal payout email first.', 'error');
        return;
      }
      if (chosenCard) {
        const typeTag =
          chosenCard.fundingType === 'bank'
            ? 'Bank'
            : chosenCard.fundingType === 'balance'
            ? 'Balance'
            : 'Debit';
        destinationLabel = `PayPal (${cleanEmail}) • ${chosenCard.brand} •••• ${chosenCard.last4} (${typeTag})`;
      } else {
        destinationLabel = `PayPal Payouts (${cleanEmail})`;
      }
    } else if (targetMethod === 'google_wallet') {
      if (chosenCard) {
        const typeTag = chosenCard.fundingType === 'bank' ? 'Bank Account' : 'Debit Card';
        destinationLabel = `Google Wallet • ${chosenCard.brand} •••• ${chosenCard.last4} (${typeTag})`;
      } else {
        destinationLabel = `Google Wallet (${wallets.google?.accountEmail || 'Connected Account'})`;
      }
    } else if (targetMethod === 'apple_wallet') {
      if (chosenCard) {
        const typeTag = chosenCard.fundingType === 'bank' ? 'Bank Account' : 'Apple Cash / Debit';
        destinationLabel = `Apple Wallet • ${chosenCard.brand} •••• ${chosenCard.last4} (${typeTag})`;
      } else {
        destinationLabel = `Apple Wallet (${wallets.apple?.accountEmail || 'Apple Cash'})`;
      }
    } else if (targetMethod === 'bank_card') {
      const cleanBank = bankNameInput.trim() || 'Connected Bank';
      const cleanLast4 = accountLast4Input.replace(/\D/g, '').slice(-4);
      if (cleanLast4.length !== 4) {
        notifyUser('Account Last 4 Required', 'Enter the last 4 digits of your bank account or debit card.', 'error');
        return;
      }
      const kindLabel = bankFundingType === 'debit' ? 'Instant Debit Card' : 'Bank Account / IBAN';
      destinationLabel = `${cleanBank} •••• ${cleanLast4} (${kindLabel})`;
    }

    const saved = savePayoutRoute({
      entityType: activeEntity.entityType,
      entityId: activeEntity.entityId,
      entityName: activeEntity.entityName,
      preferredMethod: targetMethod,
      stripeAccountId,
      paypalEmail: targetMethod === 'paypal' ? paypalEmailInput.trim() : activeRoute.paypalEmail,
      walletProvider:
        targetMethod === 'google_wallet'
          ? 'google'
          : targetMethod === 'apple_wallet'
          ? 'apple'
          : targetMethod === 'paypal'
          ? 'paypal'
          : undefined,
      walletCardId: chosenCard?.id,
      destinationLabel,
      cardBrand:
        targetMethod === 'bank_card' ? bankNameInput.trim() : chosenCard?.brand,
      cardLast4:
        targetMethod === 'bank_card'
          ? accountLast4Input.replace(/\D/g, '').slice(-4)
          : chosenCard?.last4,
      fundingType:
        targetMethod === 'bank_card' ? bankFundingType : chosenCard?.fundingType,
      bankName: targetMethod === 'bank_card' ? bankNameInput.trim() : undefined,
      routingLast4:
        targetMethod === 'bank_card'
          ? routingLast4Input.replace(/\D/g, '').slice(-4)
          : undefined,
      accountHolderName:
        targetMethod === 'bank_card' ? accountHolderInput.trim() : activeEntity.entityName,
    });

    setActiveRoute(saved);

    if (setUserProfile && activeEntity.entityType === 'profile') {
      setUserProfile((prev: any) =>
        prev
          ? {
              ...prev,
              payout_method: saved.preferredMethod,
              payout_destination: saved.destinationLabel,
            }
          : prev
      );
    }

    notifyUser(
      'Payout Route Saved',
      `${activeEntity.entityName} sales will now route to ${saved.destinationLabel}.`,
      'success'
    );
  };

  const handleAddInstrumentToWallet = () => {
    const provider: 'google' | 'apple' | 'paypal' =
      selectedMethod === 'google_wallet'
        ? 'google'
        : selectedMethod === 'apple_wallet'
        ? 'apple'
        : 'paypal';

    const cleanLast4 = newInstrumentLast4.replace(/\D/g, '').slice(-4);
    if (cleanLast4.length !== 4) {
      notifyUser('Invalid Last 4 Digits', 'Please enter the last 4 digits of your card or bank account.', 'error');
      return;
    }

    if (!wallets[provider]?.linked) {
      connectWalletWithOAuth(
        provider,
        {
          accountEmail:
            provider === 'paypal'
              ? paypalEmailInput || userProfile?.email || ''
              : userProfile?.email || '',
          accountName:
            userProfile?.full_name ||
            userProfile?.legal_name ||
            userProfile?.username ||
            activeEntity.entityName,
        },
        userProfile
      );
    }

    const normalizedBrand: WalletCard['brand'] =
      newInstrumentFunding === 'bank'
        ? 'Bank Account'
        : newInstrumentBrand.toLowerCase().includes('master')
        ? 'Mastercard'
        : newInstrumentBrand.toLowerCase().includes('amex')
        ? 'Amex'
        : newInstrumentBrand.toLowerCase().includes('discover')
        ? 'Discover'
        : newInstrumentBrand.toLowerCase().includes('apple')
        ? 'Apple Card'
        : newInstrumentBrand.toLowerCase().includes('paypal')
        ? 'PayPal Balance'
        : 'Visa';

    const updatedWallets = addCardToWallet(
      provider,
      {
        brand: normalizedBrand,
        last4: cleanLast4,
        expiry: '12/29',
        cardholderName: activeEntity.entityName,
        isDefault: true,
        fundingType: newInstrumentFunding,
        nickname:
          newInstrumentNickname.trim() ||
          `${activeEntity.entityName} ${newInstrumentFunding === 'bank' ? 'Checking' : 'Instant Debit'}`,
      },
      userProfile
    );

    setWallets(updatedWallets);
    const addedCards = updatedWallets[provider]?.cards || [];
    const newestCard = addedCards[addedCards.length - 1];
    if (newestCard) {
      setSelectedWalletCardId(newestCard.id);
      handleSavePreferredRoute(selectedMethod, newestCard);
    }
    setNewInstrumentLast4('');
    setNewInstrumentNickname('');
    setShowAddWalletInstrument(false);
  };

  const isFullyActive = Boolean(
    status?.connected && status?.chargesEnabled && status?.payoutsEnabled
  );
  const isPendingVerification = Boolean(status?.connected && !isFullyActive);
  const canLinkPrimary =
    activeEntity.entityType !== 'profile' &&
    !activeEntity.stripeAccountId &&
    Boolean(primaryProfileEntity?.stripeAccountId || userProfile?.stripe_account_id);

  const accentClasses = {
    emerald: {
      button: 'bg-[#00ffcc] hover:bg-[#00e6b8] text-black font-black',
      border: 'border-zinc-800',
      icon: 'text-[#00ffcc]',
      focus: 'focus:border-[#00ffcc]',
      selectedCard: 'bg-[#18181b] border-[#00ffcc] ring-1 ring-[#00ffcc]/30',
      tag: 'text-[#00ffcc]',
    },
    purple: {
      button: 'bg-[#A855F7] hover:bg-purple-500 text-white font-black',
      border: 'border-zinc-800',
      icon: 'text-[#A855F7]',
      focus: 'focus:border-[#A855F7]',
      selectedCard: 'bg-[#18181b] border-[#A855F7] ring-1 ring-[#A855F7]/30',
      tag: 'text-[#A855F7]',
    },
    pink: {
      button: 'bg-gradient-to-r from-pink-600 to-fuchsia-600 hover:from-pink-500 hover:to-fuchsia-500 text-white font-black',
      border: 'border-zinc-800/90',
      icon: 'text-pink-400',
      focus: 'focus:border-pink-500',
      selectedCard: 'bg-pink-500/10 border-pink-500/70 ring-1 ring-pink-500/25',
      tag: 'text-pink-400',
    },
    amber: {
      button: 'bg-amber-500 hover:bg-amber-400 text-black font-black',
      border: 'border-zinc-800',
      icon: 'text-amber-400',
      focus: 'focus:border-amber-500',
      selectedCard: 'bg-[#18181b] border-amber-500 ring-1 ring-amber-500/30',
      tag: 'text-amber-400',
    },
    sky: {
      button: 'bg-sky-500 hover:bg-sky-400 text-black font-black',
      border: 'border-zinc-800',
      icon: 'text-sky-400',
      focus: 'focus:border-sky-500',
      selectedCard: 'bg-[#18181b] border-sky-500 ring-1 ring-sky-500/30',
      tag: 'text-sky-400',
    },
    rose: {
      button: 'bg-[#E11D48] hover:bg-rose-600 text-white font-black',
      border: 'border-zinc-800',
      icon: 'text-[#E11D48]',
      focus: 'focus:border-[#E11D48]',
      selectedCard: 'bg-[#18181b] border-[#E11D48] ring-1 ring-[#E11D48]/30',
      tag: 'text-[#E11D48]',
    },
  }[resolvedAccentColor];

  const methodTabs: Array<{
    id: PayoutMethodType;
    label: string;
    sub: string;
  }> = [
    { id: 'stripe', label: 'Stripe Connect', sub: 'Auto Split Transfer' },
    { id: 'paypal', label: 'PayPal', sub: 'Balance / Bank / Card' },
    { id: 'google_wallet', label: 'Google Wallet', sub: 'Connected Card / Bank' },
    { id: 'apple_wallet', label: 'Apple Wallet', sub: 'Apple Cash / Bank' },
    { id: 'bank_card', label: 'Direct Bank / Debit', sub: 'IBAN / Local Bank / Debit' },
  ];

  const activeWalletCards = getCardsForWalletMethod(selectedMethod);
  const pendingConfirmationEntries = ledgerEntries.filter(
    (e) => e.payout_status === 'pending_confirmation'
  );
  const clearingEntries = ledgerEntries.filter((e) => e.payout_status === 'clearing');

  return (
    <div
      className={
        collapsiblePanels
          ? 'space-y-3 min-w-0'
          : `rounded-xl bg-[#121216] border ${accentClasses.border} ${
              compact ? 'p-4' : 'p-4 sm:p-6'
            } space-y-5 min-w-0`
      }
    >
      {/* Wallet & Payouts Hub Panel */}
      <div
        className={
          collapsiblePanels
            ? 'rounded-xl bg-[#090a0f] border border-zinc-800/90 overflow-hidden'
            : 'space-y-5'
        }
      >
        {/* Top Header */}
        <div
          className={
            collapsiblePanels
              ? `flex flex-col gap-3 p-3 sm:p-4 ${isWalletHubOpen ? 'border-b border-zinc-800/80' : ''}`
              : 'flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-zinc-800/80 pb-4'
          }
        >
          <div className="flex items-start justify-between gap-3 min-w-0">
            <button
              type="button"
              onClick={() => collapsiblePanels && setIsWalletHubOpen((prev) => !prev)}
              className={`flex items-start gap-3 min-w-0 text-left flex-1 ${
                collapsiblePanels ? 'cursor-pointer' : 'cursor-default'
              }`}
            >
              <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-lg bg-[#11131b] border border-zinc-800 flex items-center justify-center shrink-0">
                <Landmark className={`w-4 h-4 sm:w-5 sm:h-5 ${accentClasses.icon}`} />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <h3 className="text-xs sm:text-sm font-black text-white uppercase tracking-tight">
                    Wallet &amp; Payouts Hub
                  </h3>
                  <span className="text-[10px] font-mono uppercase tracking-wider text-emerald-400 flex items-center gap-1">
                    <CheckCircle2 className="w-3 h-3 shrink-0" />
                    {getPayoutMethodDisplayLabel(activeRoute.preferredMethod)}
                  </span>
                </div>
                <p className="text-[11px] text-zinc-400 mt-0.5 leading-snug">
                  {collapsiblePanels && !isWalletHubOpen
                    ? `Ready: ${formatPayoutCents(ledgerSummary.readyForPayoutCents)} · 92.23% direct split routing`
                    : 'Route 92.23% of every merch drop, distro order, show guarantee, or creative milestone directly to your verified Stripe Connect, PayPal, or Wallet payout destination.'}
                </p>
              </div>
            </button>

            {collapsiblePanels && (
              <button
                type="button"
                onClick={() => setIsWalletHubOpen((prev) => !prev)}
                aria-label={isWalletHubOpen ? 'Collapse Wallet & Payouts Hub' : 'Expand Wallet & Payouts Hub'}
                className="p-1.5 rounded-lg bg-zinc-900/80 border border-zinc-800 text-zinc-400 hover:text-white shrink-0 cursor-pointer"
              >
                {isWalletHubOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
              </button>
            )}
          </div>

          {/* Entity Selector (Configure per Profile, Band, Promoter, Label, or Creative) */}
          {entityOptions.length > 0 && (!collapsiblePanels || isWalletHubOpen) && (
            <div className="flex flex-col gap-1 w-full sm:w-auto sm:min-w-[220px] min-w-0">
              <label className="text-[10px] font-mono uppercase tracking-wider text-zinc-400 flex items-center gap-1">
                <Users className={`w-3 h-3 shrink-0 ${accentClasses.tag}`} /> Payout Entity
              </label>
              <select
                value={selectedEntityIndex}
                onChange={(e) => setSelectedEntityIndex(Number(e.target.value))}
                className={`w-full min-w-0 bg-[#09090b] border border-zinc-700 hover:border-zinc-500 rounded-lg px-2.5 py-2 text-xs font-bold text-white focus:outline-none ${accentClasses.focus} cursor-pointer`}
              >
                {entityOptions.map((opt, idx) => (
                  <option key={`${opt.entityType}-${opt.entityId}-${idx}`} value={idx}>
                    {opt.roleLabel}: {opt.entityName}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        {(!collapsiblePanels || isWalletHubOpen) && (
          <div className={collapsiblePanels ? 'p-3 sm:p-4 space-y-4' : 'space-y-5'}>
            {/* 3-State Summary Strip */}
            {!compact && (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 sm:gap-3">
                {/* Card 1: Pending Confirmation */}
                <div className="p-3 sm:p-4 rounded-xl bg-[#12131a] border border-zinc-800/80 flex flex-col justify-between gap-2.5">
                  <div>
                    <div className="flex items-center justify-between text-[10px] font-mono uppercase tracking-wider text-amber-400">
                      <span>Pending Confirmation</span>
                      <Clock className="w-3.5 h-3.5 shrink-0" />
                    </div>
                    <div className="text-xl sm:text-2xl font-black text-white font-mono tabular-nums mt-1">
                      {formatPayoutCents(ledgerSummary.pendingConfirmationCents)}
                    </div>
                    <div className="text-[11px] text-zinc-400 mt-0.5">
                      {pendingConfirmationEntries.length}{' '}
                      {pendingConfirmationEntries.length === 1 ? 'entry' : 'entries'} awaiting show or delivery confirmation
                    </div>
                  </div>
                  {pendingConfirmationEntries.length > 0 && (
                    <button
                      type="button"
                      disabled={confirmingLedgerId === pendingConfirmationEntries[0].id}
                      onClick={() => handleConfirmEntry(pendingConfirmationEntries[0].id)}
                      className="w-full py-2 px-3 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-300 text-[11px] font-bold uppercase tracking-wider cursor-pointer disabled:opacity-50"
                    >
                      {confirmingLedgerId === pendingConfirmationEntries[0].id
                        ? 'Confirming...'
                        : 'Confirm Show / Delivery Completed'}
                    </button>
                  )}
                </div>

                {/* Card 2: Clearing (7-Day Buffer) */}
                <div className="p-3 sm:p-4 rounded-xl bg-[#12131a] border border-zinc-800/80 flex flex-col justify-between gap-2.5">
                  <div>
                    <div className={`flex items-center justify-between text-[10px] font-mono uppercase tracking-wider ${accentClasses.tag}`}>
                      <span>Clearing (7-Day Buffer)</span>
                      <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                    </div>
                    <div className="text-xl sm:text-2xl font-black text-white font-mono tabular-nums mt-1">
                      {formatPayoutCents(ledgerSummary.clearingCents)}
                    </div>
                    <div className="text-[11px] text-zinc-400 mt-0.5 font-mono">
                      {clearingEntries.length > 0
                        ? `Next unlock: ${formatCountdownRemaining(clearingEntries[0].unlocks_at)}`
                        : 'Dispute-protection settlement window'}
                    </div>
                  </div>
                  <div className="text-[10px] font-mono text-zinc-500 uppercase">
                    Releases automatically after 7 days
                  </div>
                </div>

                {/* Card 3: Ready for Payout + Paid to Date */}
                <div className="p-3 sm:p-4 rounded-xl bg-[#12131a] border border-zinc-800/80 flex flex-col justify-between gap-2.5">
                  <div>
                    <div className="flex items-center justify-between text-[10px] font-mono uppercase tracking-wider text-emerald-400">
                      <span>Ready for Payout ({activeCurrency})</span>
                      <DollarSign className="w-3.5 h-3.5 shrink-0" />
                    </div>
                    <div className="flex flex-wrap items-baseline justify-between gap-2 mt-1">
                      <div className="text-xl sm:text-2xl font-black text-emerald-400 font-mono tabular-nums">
                        {formatPayoutCents(ledgerSummary.readyForPayoutCents)}
                      </div>
                      <div className="text-xs font-mono text-zinc-400 tabular-nums">
                        Paid: {formatPayoutCents(ledgerSummary.paidToDateCents)}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={disbursingLedger || ledgerSummary.readyForPayoutCents <= 0}
                    onClick={() => handleDisburseReady()}
                    className="w-full py-2 px-3 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-black text-[11px] font-black uppercase tracking-wider flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    {disbursingLedger ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        Disbursing...
                      </>
                    ) : (
                      <>
                        <Send className="w-3.5 h-3.5" />
                        Disburse Ready Payouts
                      </>
                    )}
                  </button>
                </div>
              </div>
            )}

            {/* Active Payout Destination Banner */}
            <div className="p-3 rounded-xl bg-[#0c0d14] border border-zinc-800/80 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div className="space-y-0.5 min-w-0">
                <div className="text-[10px] font-mono uppercase tracking-wider text-emerald-400 font-bold flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">Active Destination for {activeEntity.entityName}</span>
                </div>
                <div className="text-xs sm:text-sm font-bold text-white font-mono break-words">
                  {activeRoute.stripeAccountId && selectedMethod === 'stripe'
                    ? `Stripe Connect (${activeRoute.stripeAccountId})`
                    : activeRoute.destinationLabel}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 font-mono tabular-nums shrink-0">
                <div className="px-2.5 py-1 rounded-lg bg-[#151621] border border-zinc-800">
                  <div className="text-[9px] text-zinc-500 uppercase">Seller Share</div>
                  <div className="text-xs font-black text-emerald-400">92.23% + 100% Ship</div>
                </div>
                <div className="px-2.5 py-1 rounded-lg bg-[#151621] border border-zinc-800">
                  <div className="text-[9px] text-zinc-500 uppercase">Platform Fee</div>
                  <div className="text-xs font-bold text-zinc-300">7.77%</div>
                </div>
              </div>
            </div>

            {/* Method Selector Grid */}
            <div className="space-y-2">
              <div className="text-[10px] font-mono uppercase tracking-wider text-zinc-400 font-bold">
                Preferred Payout Channel for {activeEntity.entityName}
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                {methodTabs.map((tab) => {
                  const isSelected = selectedMethod === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setSelectedMethod(tab.id)}
                      className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer min-w-0 ${
                        isSelected
                          ? accentClasses.selectedCard
                          : 'bg-[#09090b] border-zinc-800 hover:border-zinc-700'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-1">
                        <span className="text-[11px] sm:text-xs font-black text-white leading-tight break-words">
                          {tab.label}
                        </span>
                        {activeRoute.preferredMethod === tab.id && (
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                        )}
                      </div>
                      <div className="text-[10px] text-zinc-400 font-mono leading-tight mt-0.5 break-words">
                        {tab.sub}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Method-Specific Configuration Panel */}
            <div className={`${collapsiblePanels ? 'pt-3 border-t border-zinc-800/80' : 'p-4 rounded-xl bg-[#09090b] border border-zinc-800'} space-y-3`}>
              {selectedMethod === 'stripe' && (
                <div className="space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-white flex flex-wrap items-center gap-2">
                        <span>Stripe Connect Express Split Payouts</span>
                        {status?.accountId && (
                          <span className={`text-[10px] font-mono px-2 py-0.5 rounded border ${isCreativePink ? 'bg-pink-500/15 text-pink-300 border-pink-500/30' : 'bg-purple-500/15 text-purple-300 border-purple-500/30'}`}>
                            {status.accountId}
                          </span>
                        )}
                        {isFullyActive && (
                          <span className="text-[10px] font-mono text-emerald-400">
                            VERIFIED · TRANSFERS ENABLED
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-zinc-400 mt-0.5">
                        Splits checkout payments directly into {activeEntity.entityName}&apos;s verified bank account (IBAN, Sort Code, BSB, Routing) or debit card via Stripe Connect.
                      </p>
                    </div>
                    <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2 shrink-0 w-full sm:w-auto">
                      <div className="flex items-center gap-1.5 bg-[#121216] border border-zinc-700 rounded-lg px-2.5 py-2 w-full sm:w-auto min-w-0">
                        <Globe className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                        <select
                          aria-label="Payout Country"
                          value={payoutCountry}
                          onChange={(e) => setPayoutCountry(e.target.value)}
                          disabled={Boolean(status?.accountId && isFullyActive)}
                          className="w-full min-w-0 bg-transparent text-xs font-mono font-bold text-white focus:outline-none cursor-pointer disabled:opacity-60"
                        >
                          {STRIPE_CONNECT_COUNTRIES.map((c) => (
                            <option key={c.code} value={c.code} className="bg-[#121216] text-white">
                              {c.code} — {c.name}
                            </option>
                          ))}
                        </select>
                      </div>
                      {canLinkPrimary && (
                  <button
                    type="button"
                    onClick={handleUsePrimaryPayoutAccount}
                    disabled={linkingPrimary}
                    className="px-3 py-2 rounded-lg bg-[#A855F7]/15 hover:bg-[#A855F7]/25 border border-[#A855F7]/40 text-purple-200 text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <Link2 className="w-3.5 h-3.5" />
                    {linkingPrimary ? 'Linking...' : 'Use My Primary Payout Account'}
                  </button>
                )}
                {status?.accountId && (
                  <button
                    type="button"
                    onClick={() => fetchAccountStatus(status.accountId!)}
                    disabled={loading}
                    className="p-2 rounded-lg bg-[#18181b] hover:bg-zinc-800 border border-zinc-700 text-zinc-300 hover:text-white transition-colors cursor-pointer"
                    title="Refresh Stripe Connect Status"
                  >
                    <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleConnectOrResume}
                  disabled={onboardingLoading}
                  className={`w-full sm:w-auto justify-center px-3.5 py-2 rounded-lg text-xs flex items-center gap-1.5 transition-all cursor-pointer ${accentClasses.button} disabled:opacity-50`}
                >
                  {onboardingLoading ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Connecting...</span>
                    </>
                  ) : isFullyActive ? (
                    <>
                      <span>Update Stripe Express</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </>
                  ) : isPendingVerification ? (
                    <>
                      <span>Complete Verification</span>
                      <ArrowUpRight className="w-3.5 h-3.5" />
                    </>
                  ) : (
                    <>
                      <span>Link Stripe Connect</span>
                      <ArrowUpRight className="w-3.5 h-3.5" />
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => handleSavePreferredRoute('stripe')}
                  className="w-full sm:w-auto px-3.5 py-2 rounded-lg bg-[#18181b] hover:bg-zinc-800 text-white border border-zinc-700 text-xs font-bold cursor-pointer transition-colors"
                >
                  Set as Default
                </button>
              </div>
            </div>
          </div>
        )}

        {selectedMethod === 'paypal' && (
          <div className="space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-end gap-3">
              <div className="flex-1">
                <label className="text-[10px] font-mono uppercase tracking-wider text-zinc-400 block mb-1">
                  PayPal Payout Email / Merchant Handle for {activeEntity.entityName}
                </label>
                <input
                  type="email"
                  value={paypalEmailInput}
                  onChange={(e) => setPaypalEmailInput(e.target.value)}
                  placeholder="payouts@example.com"
                  className="w-full bg-[#121216] border border-zinc-700 rounded-lg px-3 py-2 text-xs text-white font-mono focus:outline-none focus:border-sky-500"
                />
              </div>
              <button
                type="button"
                onClick={() => handleSavePreferredRoute('paypal')}
                className="px-4 py-2 rounded-lg bg-[#0079C1] hover:bg-[#006099] text-white text-xs font-bold cursor-pointer transition-colors shrink-0"
              >
                Save PayPal Route
              </button>
            </div>

            <div className="space-y-2 pt-2 border-t border-zinc-800/80">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-mono uppercase tracking-wider text-zinc-400">
                  Linked PayPal Deposit Instruments
                </span>
                <button
                  type="button"
                  onClick={() => setShowAddWalletInstrument(!showAddWalletInstrument)}
                  className="text-[10px] font-mono text-sky-400 hover:text-sky-300 flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3 h-3" /> Add Bank or Card
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {activeWalletCards.map((card) => {
                  const isPicked =
                    (selectedWalletCardId || activeRoute.walletCardId) === card.id;
                  return (
                    <button
                      key={card.id}
                      type="button"
                      onClick={() => {
                        setSelectedWalletCardId(card.id);
                        handleSavePreferredRoute('paypal', card);
                      }}
                      className={`p-2.5 rounded-lg border text-left flex items-center justify-between transition-all cursor-pointer ${
                        isPicked
                          ? 'bg-sky-950/30 border-sky-500/60 text-white'
                          : 'bg-[#121216] border-zinc-800 text-zinc-300 hover:border-zinc-700'
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <Wallet className="w-4 h-4 text-sky-400 shrink-0" />
                        <div className="min-w-0">
                          <div className="text-xs font-bold truncate">
                            {card.nickname || `${card.brand} •••• ${card.last4}`}
                          </div>
                          <div className="text-[10px] text-zinc-400 font-mono">
                            {card.brand} •••• {card.last4} · {card.fundingType.toUpperCase()}
                          </div>
                        </div>
                      </div>
                      {isPicked && <CheckCircle2 className="w-4 h-4 text-sky-400 shrink-0" />}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {(selectedMethod === 'google_wallet' || selectedMethod === 'apple_wallet') && (
          <div className="space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <div className="text-xs font-bold text-white">
                  {selectedMethod === 'google_wallet'
                    ? 'Google Wallet Connected Card or Bank Account'
                    : 'Apple Wallet / Apple Cash Connected Card or Bank Account'}
                </div>
                <p className="text-[11px] text-zinc-400">
                  Select which linked debit card or bank account receives payout disbursements for {activeEntity.entityName}.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowAddWalletInstrument(!showAddWalletInstrument)}
                className="px-3 py-1.5 rounded-lg bg-[#18181b] hover:bg-zinc-800 border border-zinc-700 text-xs font-bold text-[#00ffcc] flex items-center gap-1 cursor-pointer shrink-0"
              >
                <Plus className="w-3.5 h-3.5" /> Link Card / Bank
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {activeWalletCards.map((card) => {
                const isPicked =
                  (selectedWalletCardId || activeRoute.walletCardId) === card.id;
                return (
                  <button
                    key={card.id}
                    type="button"
                    onClick={() => {
                      setSelectedWalletCardId(card.id);
                      handleSavePreferredRoute(selectedMethod, card);
                    }}
                    className={`p-3 rounded-lg border text-left flex items-center justify-between transition-all cursor-pointer ${
                      isPicked
                        ? 'bg-emerald-950/30 border-[#00ffcc]/60 text-white'
                        : 'bg-[#121216] border-zinc-800 text-zinc-300 hover:border-zinc-700'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <CreditCard className="w-4 h-4 text-[#00ffcc] shrink-0" />
                      <div className="min-w-0">
                        <div className="text-xs font-bold truncate">
                          {card.nickname || `${card.brand} •••• ${card.last4}`}
                        </div>
                        <div className="text-[10px] text-zinc-400 font-mono">
                          {card.brand} •••• {card.last4} ·{' '}
                          {card.fundingType === 'bank' ? 'BANK ACCOUNT' : 'INSTANT DEBIT'}
                        </div>
                      </div>
                    </div>
                    {isPicked && <CheckCircle2 className="w-4 h-4 text-[#00ffcc] shrink-0" />}
                  </button>
                );
              })}
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => handleSavePreferredRoute(selectedMethod)}
                className="px-4 py-2 rounded-lg bg-[#00ffcc] hover:bg-[#00e6b8] text-black text-xs font-black cursor-pointer transition-colors"
              >
                Route Payouts to {selectedMethod === 'google_wallet' ? 'Google Wallet' : 'Apple Wallet'}
              </button>
            </div>
          </div>
        )}

        {showAddWalletInstrument &&
          (selectedMethod === 'google_wallet' ||
            selectedMethod === 'apple_wallet' ||
            selectedMethod === 'paypal') && (
            <div className="p-3.5 rounded-lg bg-[#18181b] border border-zinc-700 space-y-3">
              <div className="text-xs font-bold text-white flex items-center justify-between">
                <span>
                  Link New Payout Card or Bank Account to{' '}
                  {getPayoutMethodDisplayLabel(selectedMethod)}
                </span>
                <button
                  type="button"
                  onClick={() => setShowAddWalletInstrument(false)}
                  className="text-[10px] font-mono text-zinc-400 hover:text-white cursor-pointer"
                >
                  Cancel
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
                <div>
                  <label className="text-[9px] font-mono uppercase text-zinc-400 block mb-1">
                    Instrument Type
                  </label>
                  <select
                    value={newInstrumentFunding}
                    onChange={(e) =>
                      setNewInstrumentFunding(e.target.value as 'debit' | 'bank')
                    }
                    className="w-full bg-[#09090b] border border-zinc-700 rounded-lg px-2.5 py-1.5 text-xs text-white font-mono"
                  >
                    <option value="debit">Instant Debit Card</option>
                    <option value="bank">Connected Bank Account</option>
                  </select>
                </div>
                <div>
                  <label className="text-[9px] font-mono uppercase text-zinc-400 block mb-1">
                    Bank / Network
                  </label>
                  <input
                    type="text"
                    value={newInstrumentBrand}
                    onChange={(e) => setNewInstrumentBrand(e.target.value)}
                    placeholder="Visa / Chase / Wells Fargo"
                    className="w-full bg-[#09090b] border border-zinc-700 rounded-lg px-2.5 py-1.5 text-xs text-white font-mono"
                  />
                </div>
                <div>
                  <label className="text-[9px] font-mono uppercase text-zinc-400 block mb-1">
                    Last 4 Digits *
                  </label>
                  <input
                    type="text"
                    maxLength={4}
                    value={newInstrumentLast4}
                    onChange={(e) => setNewInstrumentLast4(e.target.value)}
                    placeholder="4821"
                    className="w-full bg-[#09090b] border border-zinc-700 rounded-lg px-2.5 py-1.5 text-xs text-white font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label className="text-[9px] font-mono uppercase text-zinc-400 block mb-1">
                    Label / Nickname
                  </label>
                  <input
                    type="text"
                    value={newInstrumentNickname}
                    onChange={(e) => setNewInstrumentNickname(e.target.value)}
                    placeholder={`${activeEntity.entityName} Tour Fund`}
                    className="w-full bg-[#09090b] border border-zinc-700 rounded-lg px-2.5 py-1.5 text-xs text-white font-mono"
                  />
                </div>
              </div>
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={handleAddInstrumentToWallet}
                  className="px-3.5 py-1.5 rounded-lg bg-[#00ffcc] hover:bg-[#00e6b8] text-black text-xs font-black cursor-pointer"
                >
                  Attach &amp; Route Payouts Here
                </button>
              </div>
            </div>
          )}

        {selectedMethod === 'bank_card' && (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <div className="text-xs font-bold text-white flex items-center gap-1.5">
                  <Building2 className="w-4 h-4 text-[#00ffcc]" /> Direct Bank Account (IBAN / Sort Code / Routing) or Debit Card
                </div>
                <p className="text-[11px] text-zinc-400">
                  Route {activeEntity.entityName}&apos;s payouts directly to a local/international bank account or Visa/Mastercard debit card.
                </p>
              </div>
              <div className="flex gap-1 bg-[#18181b] p-1 rounded-lg border border-zinc-800">
                <button
                  type="button"
                  onClick={() => setBankFundingType('bank')}
                  className={`px-2.5 py-1 rounded text-[10px] font-bold cursor-pointer ${
                    bankFundingType === 'bank'
                      ? 'bg-[#00ffcc] text-black'
                      : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  Bank Account
                </button>
                <button
                  type="button"
                  onClick={() => setBankFundingType('debit')}
                  className={`px-2.5 py-1 rounded text-[10px] font-bold cursor-pointer ${
                    bankFundingType === 'debit'
                      ? 'bg-[#00ffcc] text-black'
                      : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  Debit Card
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
              <div>
                <label className="text-[9px] font-mono uppercase text-zinc-400 block mb-1">
                  Account Holder / Entity
                </label>
                <input
                  type="text"
                  value={accountHolderInput}
                  onChange={(e) => setAccountHolderInput(e.target.value)}
                  placeholder={activeEntity.entityName}
                  className="w-full bg-[#121216] border border-zinc-700 rounded-lg px-2.5 py-1.5 text-xs text-white font-mono"
                />
              </div>
              <div>
                <label className="text-[9px] font-mono uppercase text-zinc-400 block mb-1">
                  {bankFundingType === 'bank' ? 'Bank Name' : 'Card Network & Bank'}
                </label>
                <input
                  type="text"
                  value={bankNameInput}
                  onChange={(e) => setBankNameInput(e.target.value)}
                  placeholder="Barclays / Deutsche Bank / Chase"
                  className="w-full bg-[#121216] border border-zinc-700 rounded-lg px-2.5 py-1.5 text-xs text-white font-mono"
                />
              </div>
              <div>
                <label className="text-[9px] font-mono uppercase text-zinc-400 block mb-1">
                  {bankFundingType === 'bank' ? 'Routing / Sort / IBAN Prefix' : 'Card Bin (First 4)'}
                </label>
                <input
                  type="text"
                  maxLength={8}
                  value={routingLast4Input}
                  onChange={(e) => setRoutingLast4Input(e.target.value)}
                  placeholder="e.g. DE89 / 0210"
                  className="w-full bg-[#121216] border border-zinc-700 rounded-lg px-2.5 py-1.5 text-xs text-white font-mono tabular-nums"
                />
              </div>
              <div>
                <label className="text-[9px] font-mono uppercase text-zinc-400 block mb-1">
                  {bankFundingType === 'bank' ? 'Account / IBAN Last 4' : 'Debit Card Last 4'}
                </label>
                <input
                  type="text"
                  maxLength={4}
                  value={accountLast4Input}
                  onChange={(e) => setAccountLast4Input(e.target.value)}
                  placeholder="8842"
                  className="w-full bg-[#121216] border border-zinc-700 rounded-lg px-2.5 py-1.5 text-xs text-white font-mono tabular-nums"
                />
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => handleSavePreferredRoute('bank_card')}
                className="px-4 py-2 rounded-lg bg-[#00ffcc] hover:bg-[#00e6b8] text-black text-xs font-black cursor-pointer transition-colors"
              >
                Save Direct {bankFundingType === 'bank' ? 'Bank Account' : 'Debit Card'} Route
              </button>
            </div>
          </div>
        )}
            </div>
          </div>
        )}
      </div>

      {/* Unified Activity Ledger with Direction & Source Module Filters */}
      {!compact && (
        <div className="rounded-xl bg-[#090a0f] border border-zinc-800/90 overflow-hidden">
          <div
            className={`flex flex-wrap items-center justify-between gap-2.5 p-3 sm:p-4 ${
              !collapsiblePanels || isLedgerOpen ? 'border-b border-zinc-800/80' : ''
            }`}
          >
            <button
              type="button"
              onClick={() => collapsiblePanels && setIsLedgerOpen((prev) => !prev)}
              className={`flex items-center gap-2 text-left min-w-0 ${
                collapsiblePanels ? 'cursor-pointer' : 'cursor-default'
              }`}
            >
              <span className="text-xs font-black uppercase tracking-wider text-white">
                Activity Ledger
              </span>
              <span className="text-[11px] font-mono text-zinc-400">
                ({ledgerEntries.length} {ledgerEntries.length === 1 ? 'entry' : 'entries'})
              </span>
            </button>

            <div className="flex flex-wrap items-center gap-2">
              {(!collapsiblePanels || isLedgerOpen) && (
                <>
                  {/* Filter 1: Direction */}
                  <select
                    value={directionFilter}
                    onChange={(e) => setDirectionFilter(e.target.value)}
                    aria-label="Filter ledger by direction"
                    className={`bg-[#18181b] border border-zinc-700 rounded-lg px-2.5 py-1.5 text-[11px] font-mono text-white cursor-pointer focus:outline-none ${accentClasses.focus} max-w-full`}
                  >
                    <option value="all">Direction: All</option>
                    <option value="incoming">Direction: Incoming</option>
                    <option value="outgoing">Direction: Outgoing</option>
                    <option value="pending_confirmation">Direction: Pending Confirmation</option>
                  </select>

                  {/* Filter 2: Source Module */}
                  <select
                    value={sourceModuleFilter}
                    onChange={(e) => setSourceModuleFilter(e.target.value)}
                    aria-label="Filter ledger by source module"
                    className={`bg-[#18181b] border border-zinc-700 rounded-lg px-2.5 py-1.5 text-[11px] font-mono text-white cursor-pointer focus:outline-none ${accentClasses.focus} max-w-full`}
                  >
                    {Object.entries(SOURCE_MODULE_LABELS).map(([key, label]) => (
                      <option key={key} value={key}>
                        Source: {label}
                      </option>
                    ))}
                  </select>

                  <button
                    type="button"
                    onClick={loadLedger}
                    disabled={ledgerLoading}
                    className="p-1.5 rounded-lg bg-[#18181b] hover:bg-zinc-800 border border-zinc-700 text-zinc-300 cursor-pointer"
                    title="Refresh Ledger"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${ledgerLoading ? 'animate-spin' : ''}`} />
                  </button>
                </>
              )}

              {collapsiblePanels && (
                <button
                  type="button"
                  onClick={() => setIsLedgerOpen((prev) => !prev)}
                  aria-label={isLedgerOpen ? 'Collapse Activity Ledger' : 'Expand Activity Ledger'}
                  className="p-1.5 rounded-lg bg-zinc-900/80 border border-zinc-800 text-zinc-400 hover:text-white cursor-pointer"
                >
                  {isLedgerOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                </button>
              )}
            </div>
          </div>

          {(!collapsiblePanels || isLedgerOpen) && (
            <div className="p-3 sm:p-4">

          {ledgerEntries.length === 0 ? (
            <div className="p-6 text-center rounded-lg bg-[#121216] border border-zinc-800/80 text-xs font-mono text-zinc-500">
              {ledgerLoading
                ? 'Loading ledger settlements...'
                : 'No payout ledger entries match the active filters.'}
            </div>
          ) : (
            <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
              {ledgerEntries.map((entry) => {
                const badge =
                  STATUS_BADGE_STYLES[entry.payout_status] || STATUS_BADGE_STYLES.clearing;
                const entryCurrency = (entry as any).currency || activeCurrency;
                const formattedNet = formatPayoutCents(Number(entry.net_cents) || 0, entryCurrency);
                const formattedGross = formatPayoutCents(Number(entry.gross_cents) || 0, entryCurrency);
                const sourceLabel =
                  SOURCE_MODULE_LABELS[entry.source_module] || entry.source_module;

                return (
                  <div
                    key={entry.id}
                    className="p-3 rounded-lg bg-[#18181b] border border-zinc-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs font-mono tabular-nums"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="font-bold text-white flex flex-wrap items-center gap-2">
                        <span className="truncate">{entry.recipient_name}</span>
                        <span className="text-[#00ffcc]">{formattedNet} Net</span>
                        <span className="text-[10px] text-zinc-500">({formattedGross} Gross)</span>
                      </div>
                      <div className="text-[10px] text-zinc-400 truncate">
                        {sourceLabel} · Order {entry.order_id || entry.id.slice(0, 10)}
                        {entry.payout_status === 'clearing' && entry.unlocks_at
                          ? ` · ${formatCountdownRemaining(entry.unlocks_at)}`
                          : ''}
                        {entry.stripe_transfer_id ? ` · Transfer ${entry.stripe_transfer_id}` : ''}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {entry.payout_status === 'pending_confirmation' && (
                        <button
                          type="button"
                          disabled={confirmingLedgerId === entry.id}
                          onClick={() => handleConfirmEntry(entry.id)}
                          className="px-2.5 py-1 rounded bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-amber-200 text-[10px] font-bold cursor-pointer"
                        >
                          {confirmingLedgerId === entry.id ? 'Confirming...' : 'Confirm Completed'}
                        </button>
                      )}
                      {entry.payout_status === 'ready_for_payout' && (
                        <button
                          type="button"
                          disabled={disbursingLedger}
                          onClick={() => handleDisburseReady([entry.id])}
                          className="px-2.5 py-1 rounded bg-[#00ffcc] hover:bg-[#00e6b8] text-black text-[10px] font-black cursor-pointer"
                        >
                          Disburse
                        </button>
                      )}
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] uppercase font-bold border ${badge.className}`}
                      >
                        {badge.label}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
            </div>
          )}
        </div>
      )}

      {!compact && !collapsiblePanels && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <div className="p-3 rounded-lg bg-[#09090b] border border-zinc-800 flex items-center gap-2.5">
            <DollarSign className="w-4 h-4 text-[#00ffcc] shrink-0" />
            <div>
              <div className="text-[10px] font-bold uppercase text-zinc-400 tracking-wider">
                92.23% Direct Payouts
              </div>
              <div className="text-xs font-bold text-white">
                7.77% platform fee + 100% shipping
              </div>
            </div>
          </div>
          <div className="p-3 rounded-lg bg-[#09090b] border border-zinc-800 flex items-center gap-2.5">
            <ShieldCheck className="w-4 h-4 text-[#A855F7] shrink-0" />
            <div>
              <div className="text-[10px] font-bold uppercase text-zinc-400 tracking-wider">
                7-Day Clearing Guard
              </div>
              <div className="text-xs font-bold text-white">
                Protected settlement &amp; dispute window
              </div>
            </div>
          </div>
          <div className="p-3 rounded-lg bg-[#09090b] border border-zinc-800 flex items-center gap-2.5">
            <Lock className="w-4 h-4 text-zinc-300 shrink-0" />
            <div>
              <div className="text-[10px] font-bold uppercase text-zinc-400 tracking-wider">
                Verified Split Routing
              </div>
              <div className="text-xs font-bold text-white">
                Multi-seller cart &amp; label royalty splits
              </div>
            </div>
          </div>
        </div>
      )}

      {errorMsg && (
        <div className="p-3 rounded-lg bg-[#E11D48]/10 border border-[#E11D48]/40 text-xs text-rose-300 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 text-[#E11D48] shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}
    </div>
  );
};

export default StripeConnectPayoutSection;
