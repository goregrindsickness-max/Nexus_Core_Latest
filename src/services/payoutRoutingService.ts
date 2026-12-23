import { getStoredWallets, UserWalletsState, WalletCard } from './digitalWalletService';
import { supabase } from '../lib/supabaseClient';
import { PLATFORM_PAYOUT_FEE_RATE } from '../constants/fees';
import { authFetch } from '../utils/apiConfig';

export type PayoutMethodType =
  | 'stripe'
  | 'paypal'
  | 'google_wallet'
  | 'apple_wallet'
  | 'bank_card';

export type ConnectEntityType = 'band' | 'profile' | 'promoter' | 'label' | 'creative';

export interface OwnedConnectEntity {
  entityType: ConnectEntityType;
  entityId: string;
  entityName: string;
  roleLabel: string;
  stripeAccountId?: string;
  chargesEnabled?: boolean;
  payoutsEnabled?: boolean;
  detailsSubmitted?: boolean;
}

export interface PayoutLedgerEntry {
  id: string;
  order_id?: string;
  contract_id?: string;
  show_id?: string;
  transfer_group?: string;
  direction: 'incoming' | 'outgoing' | string;
  source_module: string;
  recipient_entity_type: string;
  recipient_entity_id?: string;
  recipient_name: string;
  payer_user_id?: string;
  payer_name?: string;
  payout_method: string;
  destination_label?: string;
  stripe_account_id?: string;
  stripe_payment_intent_id?: string;
  stripe_transfer_id?: string;
  gross_cents: number;
  platform_fee_cents: number;
  shipping_credit_cents: number;
  net_cents: number;
  currency: string;
  payout_status: 'pending_confirmation' | 'clearing' | 'ready_for_payout' | 'paid' | 'disputed' | 'refunded' | string;
  unlocks_at?: string;
  confirmed_at?: string;
  paid_at?: string;
  label_id?: string;
  band_id?: string;
  items?: any[];
  metadata?: Record<string, any>;
  created_at: string;
}

export interface PayoutLedgerSummary {
  pendingConfirmationCents: number;
  clearingCents: number;
  readyForPayoutCents: number;
  paidToDateCents: number;
}

export interface SellerPayoutRoute {
  entityKey: string; // e.g., "band:virulent excision" or "profile:bdmceo"
  entityId?: string;
  entityName: string;
  entityType: ConnectEntityType;
  preferredMethod: PayoutMethodType;
  stripeAccountId?: string;
  paypalEmail?: string;
  walletProvider?: 'google' | 'apple' | 'paypal';
  walletCardId?: string;
  destinationLabel: string;
  cardBrand?: string;
  cardLast4?: string;
  fundingType?: 'credit' | 'debit' | 'balance' | 'bank';
  bankName?: string;
  routingLast4?: string;
  accountHolderName?: string;
  updatedAt: string;
}

export interface PayoutSettlementRecord {
  id: string;
  orderId: string;
  transactionId: string;
  recipientName: string;
  recipientId?: string;
  recipientType: 'band' | 'seller';
  payoutMethod: PayoutMethodType;
  destinationLabel: string;
  stripeAccountId?: string;
  grossAmount: number;
  platformFee: number;
  shippingCredit: number;
  netPayout: number;
  buyerPaymentMethod: string;
  status: 'settled_instant' | 'stripe_transfer_queued' | 'wallet_disbursed';
  items: Array<{
    id?: string;
    name: string;
    quantity: number;
    price: number;
    selectedSize?: string;
  }>;
  createdAt: string;
}

export const PAYOUT_ROUTES_STORAGE_KEY = 'nexus_payout_routes_v1';
export const PAYOUT_LEDGER_STORAGE_KEY = 'nexus_payout_ledger_v1';

export function normalizeEntityToken(value?: string | null): string {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

export function buildEntityKey(
  entityType: ConnectEntityType,
  nameOrId?: string | null
): string {
  const token = normalizeEntityToken(nameOrId) || 'default';
  return `${entityType}:${token}`;
}

export function getPayoutMethodDisplayLabel(method: PayoutMethodType): string {
  switch (method) {
    case 'stripe':
      return 'Stripe Connect';
    case 'paypal':
      return 'PayPal Payouts';
    case 'google_wallet':
      return 'Google Wallet';
    case 'apple_wallet':
      return 'Apple Wallet';
    case 'bank_card':
      return 'Direct Bank / Debit Card';
    default:
      return 'Stripe Connect';
  }
}

export function getPayoutRoutesMap(): Record<string, SellerPayoutRoute> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = localStorage.getItem(PAYOUT_ROUTES_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, SellerPayoutRoute>;
    }
  } catch {
    // Ignore parse errors
  }
  return {};
}

export function savePayoutRoute(
  routeInput: Omit<SellerPayoutRoute, 'entityKey' | 'updatedAt'> & {
    entityKey?: string;
    updatedAt?: string;
  },
  options?: { syncBackend?: boolean }
): SellerPayoutRoute {
  const normalizedName = normalizeEntityToken(routeInput.entityName);
  const normalizedId = normalizeEntityToken(routeInput.entityId);
  const primaryKey =
    routeInput.entityKey ||
    buildEntityKey(routeInput.entityType, normalizedName || normalizedId);

  const savedRoute: SellerPayoutRoute = {
    ...routeInput,
    entityKey: primaryKey,
    updatedAt: routeInput.updatedAt || new Date().toISOString(),
  };

  if (typeof window !== 'undefined') {
    try {
      const current = getPayoutRoutesMap();
      current[primaryKey] = savedRoute;
      if (normalizedName) {
        current[buildEntityKey(routeInput.entityType, normalizedName)] = savedRoute;
      }
      if (normalizedId) {
        current[buildEntityKey(routeInput.entityType, normalizedId)] = savedRoute;
      }
      localStorage.setItem(PAYOUT_ROUTES_STORAGE_KEY, JSON.stringify(current));

      window.dispatchEvent(
        new CustomEvent('nexus_payout_routes_updated', { detail: savedRoute })
      );
    } catch {
      // Ignore storage quota issues
    }
  }

  if (options?.syncBackend !== false && supabase && routeInput.entityId) {
    const tableByType: Record<ConnectEntityType, string> = {
      band: 'bands',
      profile: 'profiles',
      promoter: 'promoters',
      label: 'labels',
      creative: 'creatives',
    };
    const targetTable = tableByType[routeInput.entityType];
    if (targetTable) {
      const dbUpdatePayload: Record<string, any> = {
        payout_method: savedRoute.preferredMethod,
        updated_at: new Date().toISOString(),
      };
      if (savedRoute.stripeAccountId) {
        dbUpdatePayload.stripe_account_id = savedRoute.stripeAccountId;
      }
      Promise.resolve(
        supabase
          .from(targetTable)
          .update(dbUpdatePayload)
          .eq('id', routeInput.entityId)
      ).catch(() => {});
    }
  }

  return savedRoute;
}

function buildFallbackRouteFromWallets(
  entityType: ConnectEntityType,
  entityName: string,
  entityId: string | undefined,
  wallets: UserWalletsState,
  preferredHint?: PayoutMethodType,
  stripeAccountId?: string
): SellerPayoutRoute {
  const now = new Date().toISOString();
  const entityKey = buildEntityKey(entityType, entityName || entityId);

  const pickCardLabel = (
    providerLabel: string,
    cards: WalletCard[],
    selectedCardId?: string,
    fallbackEmail?: string
  ): {
    card?: WalletCard;
    label: string;
  } => {
    const defaultCard =
      cards.find((c) => c.id === selectedCardId) ||
      cards.find((c) => c.isDefault) ||
      cards.find((c) => c.fundingType === 'bank' || c.fundingType === 'debit') ||
      cards[0];
    if (defaultCard) {
      const fundingTag =
        defaultCard.fundingType === 'bank'
          ? 'Bank Account'
          : defaultCard.fundingType === 'balance'
          ? 'Wallet Balance'
          : defaultCard.fundingType === 'debit'
          ? 'Debit Card'
          : 'Connected Card';
      return {
        card: defaultCard,
        label: `${providerLabel} • ${defaultCard.brand} •••• ${defaultCard.last4} (${fundingTag})`,
      };
    }
    return {
      label: fallbackEmail
        ? `${providerLabel} (${fallbackEmail})`
        : `${providerLabel} Connected Account`,
    };
  };

  if (preferredHint === 'paypal' || (!preferredHint && !stripeAccountId && wallets.paypal?.linked)) {
    const { card, label } = pickCardLabel(
      'PayPal',
      wallets.paypal?.cards || [],
      wallets.paypal?.selectedCardId,
      wallets.paypal?.accountEmail
    );
    return {
      entityKey,
      entityId,
      entityName,
      entityType,
      preferredMethod: 'paypal',
      stripeAccountId,
      paypalEmail: wallets.paypal?.accountEmail,
      walletProvider: 'paypal',
      walletCardId: card?.id,
      destinationLabel: label,
      cardBrand: card?.brand,
      cardLast4: card?.last4,
      fundingType: card?.fundingType,
      updatedAt: now,
    };
  }

  if (preferredHint === 'google_wallet' || (!preferredHint && !stripeAccountId && wallets.google?.linked)) {
    const { card, label } = pickCardLabel(
      'Google Wallet',
      wallets.google?.cards || [],
      wallets.google?.selectedCardId,
      wallets.google?.accountEmail
    );
    return {
      entityKey,
      entityId,
      entityName,
      entityType,
      preferredMethod: 'google_wallet',
      stripeAccountId,
      walletProvider: 'google',
      walletCardId: card?.id,
      destinationLabel: label,
      cardBrand: card?.brand,
      cardLast4: card?.last4,
      fundingType: card?.fundingType,
      updatedAt: now,
    };
  }

  if (preferredHint === 'apple_wallet' || (!preferredHint && !stripeAccountId && wallets.apple?.linked)) {
    const { card, label } = pickCardLabel(
      'Apple Wallet',
      wallets.apple?.cards || [],
      wallets.apple?.selectedCardId,
      wallets.apple?.accountEmail
    );
    return {
      entityKey,
      entityId,
      entityName,
      entityType,
      preferredMethod: 'apple_wallet',
      stripeAccountId,
      walletProvider: 'apple',
      walletCardId: card?.id,
      destinationLabel: label,
      cardBrand: card?.brand,
      cardLast4: card?.last4,
      fundingType: card?.fundingType,
      updatedAt: now,
    };
  }

  if (stripeAccountId) {
    const shortAcct =
      stripeAccountId.length > 14
        ? `${stripeAccountId.slice(0, 9)}...${stripeAccountId.slice(-4)}`
        : stripeAccountId;
    return {
      entityKey,
      entityId,
      entityName,
      entityType,
      preferredMethod: 'stripe',
      stripeAccountId,
      destinationLabel: `Stripe Connect (${shortAcct})`,
      updatedAt: now,
    };
  }

  return {
    entityKey,
    entityId,
    entityName,
    entityType,
    preferredMethod: 'stripe',
    destinationLabel: `${entityName} Direct Artist Account (92.23% Payout Split)`,
    updatedAt: now,
  };
}

export interface ResolvePayoutContext {
  bandId?: string;
  bandName?: string;
  creativeId?: string;
  creativeName?: string;
  sellerId?: string;
  sellerName?: string;
  bands?: any[];
  creatives?: any[];
  allProfiles?: any[];
  userProfile?: any;
}

export function resolvePayoutRouteForSeller(
  ctx: ResolvePayoutContext
): SellerPayoutRoute {
  const routesMap = getPayoutRoutesMap();

  const cleanBandName = String(ctx.bandName || '').trim();
  const cleanCreativeName = String(ctx.creativeName || '').trim();
  const cleanSellerName = String(ctx.sellerName || '').trim();
  const normBandName = normalizeEntityToken(cleanBandName);
  const normBandId = normalizeEntityToken(ctx.bandId);
  const normCreativeName = normalizeEntityToken(cleanCreativeName);
  const normCreativeId = normalizeEntityToken(ctx.creativeId);
  const normSellerName = normalizeEntityToken(cleanSellerName);
  const normSellerId = normalizeEntityToken(ctx.sellerId);

  const genericNames = new Set([
    '',
    'independent artist',
    'official merch',
    'community seller',
    'artist',
    'band',
    'creative',
    'unknown',
  ]);

  const hasSpecificBand =
    Boolean(normBandId) || (Boolean(normBandName) && !genericNames.has(normBandName));
  const hasSpecificCreative =
    Boolean(normCreativeId) || (Boolean(normCreativeName) && !genericNames.has(normCreativeName));

  // 1. Check explicit stored routes for the band first
  if (hasSpecificBand) {
    const byBandName = normBandName
      ? routesMap[buildEntityKey('band', normBandName)]
      : undefined;
    const byBandId = normBandId
      ? routesMap[buildEntityKey('band', normBandId)]
      : undefined;
    if (byBandName) return byBandName;
    if (byBandId) return byBandId;
  }

  // 2. Check explicit stored routes for the creative entity
  const byCreativeName = (normCreativeName || (!hasSpecificBand ? normSellerName : ''))
    ? routesMap[buildEntityKey('creative', normCreativeName || normSellerName)]
    : undefined;
  const byCreativeId = (normCreativeId || (!hasSpecificBand ? normSellerId : ''))
    ? routesMap[buildEntityKey('creative', normCreativeId || normSellerId)]
    : undefined;
  if (hasSpecificCreative && (byCreativeName || byCreativeId)) {
    return (byCreativeName || byCreativeId)!;
  }

  // 3. Check explicit stored routes for the seller profile (and fallback creative route by seller token)
  const bySellerName = normSellerName
    ? routesMap[buildEntityKey('profile', normSellerName)]
    : undefined;
  const bySellerId = normSellerId
    ? routesMap[buildEntityKey('profile', normSellerId)]
    : undefined;
  if (!hasSpecificBand && !hasSpecificCreative) {
    if (bySellerName || bySellerId) {
      return (bySellerName || bySellerId)!;
    }
    if (byCreativeName || byCreativeId) {
      return (byCreativeName || byCreativeId)!;
    }
  }

  // 4. Look up band record from provided bands list
  let matchedBand: any = null;
  const candidateBands: any[] = Array.isArray(ctx.bands) ? [...ctx.bands] : [];

  if (hasSpecificBand && candidateBands.length > 0) {
    matchedBand = candidateBands.find((b: any) => {
      const bId = normalizeEntityToken(b?.id);
      const bName = normalizeEntityToken(b?.name || b?.band_name);
      return (
        (normBandId && bId === normBandId) ||
        (normBandName && bName === normBandName)
      );
    });
  }

  if (matchedBand?.payout_route && typeof matchedBand.payout_route === 'object') {
    return matchedBand.payout_route as SellerPayoutRoute;
  }

  // 5. Look up creative record from provided creatives list
  let matchedCreative: any = null;
  const candidateCreatives: any[] = Array.isArray(ctx.creatives) ? [...ctx.creatives] : [];
  if (candidateCreatives.length > 0) {
    matchedCreative = candidateCreatives.find((c: any) => {
      const cId = normalizeEntityToken(c?.id);
      const cUserId = normalizeEntityToken(c?.user_id || c?.creator_id);
      const cName = normalizeEntityToken(c?.business_name || c?.creative_name || c?.name);
      return (
        (normCreativeId && (cId === normCreativeId || cUserId === normCreativeId)) ||
        (normCreativeName && cName === normCreativeName) ||
        (!hasSpecificBand && normSellerId && (cId === normSellerId || cUserId === normSellerId)) ||
        (!hasSpecificBand && normSellerName && cName === normSellerName)
      );
    });
  }

  if (
    (hasSpecificCreative || !hasSpecificBand) &&
    matchedCreative?.payout_route &&
    typeof matchedCreative.payout_route === 'object'
  ) {
    return matchedCreative.payout_route as SellerPayoutRoute;
  }

  // 6. Look up seller profile strictly from allProfiles (never inject the buyer's ctx.userProfile)
  let matchedProfile: any = null;
  const candidateProfiles: any[] = Array.isArray(ctx.allProfiles)
    ? [...ctx.allProfiles]
    : [];
  if (candidateProfiles.length > 0) {
    matchedProfile = candidateProfiles.find((p: any) => {
      const pId = normalizeEntityToken(p?.id);
      const pCreativeId = normalizeEntityToken(p?.creative_id || p?.registered_creative_id);
      const pName = normalizeEntityToken(
        p?.name || p?.username || p?.handle || p?.displayName
      );
      const pCreativeName = normalizeEntityToken(
        p?.creative_name || p?.creative_metadata?.business_name
      );
      return (
        (normSellerId && pId === normSellerId) ||
        (normCreativeId && (pCreativeId === normCreativeId || pId === normCreativeId)) ||
        (normSellerName && pName === normSellerName) ||
        (normCreativeName && (pCreativeName === normCreativeName || pName === normCreativeName)) ||
        (normBandName && pName === normBandName)
      );
    });
  }

  // Check if creative route exists when resolving a creative context that didn't match earlier
  if (hasSpecificCreative && (bySellerName || bySellerId)) {
    const sellerRoute = (bySellerName || bySellerId)!;
    return {
      ...sellerRoute,
      entityType: 'creative',
      entityKey: buildEntityKey('creative', cleanCreativeName || ctx.creativeId || sellerRoute.entityName),
      entityName: cleanCreativeName || sellerRoute.entityName,
      entityId: ctx.creativeId || matchedCreative?.id || sellerRoute.entityId,
    };
  }

  // Also check if seller profile has a configured route when band wasn't explicitly configured
  if (bySellerName || bySellerId) {
    const sellerRoute = (bySellerName || bySellerId)!;
    if (hasSpecificBand) {
      return {
        ...sellerRoute,
        entityType: 'band',
        entityName: cleanBandName || sellerRoute.entityName,
        entityId: ctx.bandId || sellerRoute.entityId,
      };
    }
    return sellerRoute;
  }

  const isCreativeTarget = !hasSpecificBand && (hasSpecificCreative || Boolean(matchedCreative));

  const resolvedStripeAccountId = isCreativeTarget
    ? matchedCreative?.stripe_account_id ||
      matchedCreative?.stripeAccountId ||
      matchedProfile?.creative_metadata?.stripe_account_id ||
      matchedProfile?.stripe_account_id ||
      matchedProfile?.stripeAccountId ||
      undefined
    : matchedBand?.stripe_account_id ||
      matchedBand?.stripeAccountId ||
      matchedProfile?.stripe_account_id ||
      matchedProfile?.stripeAccountId ||
      matchedProfile?.creative_metadata?.stripe_account_id ||
      matchedProfile?.promoter_metadata?.stripe_account_id ||
      undefined;

  const preferredMethodHint: PayoutMethodType | undefined = isCreativeTarget
    ? matchedCreative?.payout_method ||
      matchedProfile?.creative_metadata?.payout_method ||
      matchedProfile?.payout_method ||
      undefined
    : matchedBand?.payout_method ||
      matchedProfile?.payout_method ||
      matchedProfile?.creative_metadata?.payout_method ||
      matchedProfile?.promoter_metadata?.payout_method ||
      undefined;

  const recipientType: 'band' | 'creative' | 'profile' = hasSpecificBand
    ? 'band'
    : isCreativeTarget
      ? 'creative'
      : 'profile';
  const recipientName =
    (hasSpecificBand
      ? cleanBandName
      : isCreativeTarget
        ? cleanCreativeName || matchedCreative?.business_name || matchedCreative?.name || cleanSellerName
        : cleanSellerName) ||
    matchedBand?.name ||
    matchedCreative?.business_name ||
    matchedCreative?.name ||
    matchedProfile?.creative_name ||
    matchedProfile?.name ||
    matchedProfile?.username ||
    'Independent Artist';
  const recipientId = hasSpecificBand
    ? ctx.bandId || matchedBand?.id
    : isCreativeTarget
      ? ctx.creativeId || matchedCreative?.id || ctx.sellerId || matchedProfile?.id
      : ctx.sellerId || matchedProfile?.id;

  // Only consult stored personal wallets when the seller explicitly matched IS the currently
  // authenticated user viewing their own personal/creative payout settings and has an explicit wallet hint.
  const selfMatchId = isCreativeTarget ? normCreativeId || normSellerId : normSellerId;
  const isSelfPersonalProfilePayout =
    !hasSpecificBand &&
    Boolean(selfMatchId) &&
    Boolean(ctx.userProfile?.id) &&
    (selfMatchId === normalizeEntityToken(ctx.userProfile.id) ||
      selfMatchId === normalizeEntityToken(ctx.userProfile?.creative_id)) &&
    (preferredMethodHint === 'paypal' ||
      preferredMethodHint === 'google_wallet' ||
      preferredMethodHint === 'apple_wallet');

  if (isSelfPersonalProfilePayout) {
    const wallets = getStoredWallets(ctx.userProfile);
    return buildFallbackRouteFromWallets(
      recipientType,
      recipientName,
      recipientId,
      wallets,
      preferredMethodHint,
      resolvedStripeAccountId
    );
  }

  const entityKey = buildEntityKey(recipientType, recipientName || recipientId || 'default');
  const now = new Date().toISOString();
  if (resolvedStripeAccountId) {
    const shortAcct =
      resolvedStripeAccountId.length > 14
        ? `${resolvedStripeAccountId.slice(0, 9)}...${resolvedStripeAccountId.slice(-4)}`
        : resolvedStripeAccountId;
    return {
      entityKey,
      entityId: recipientId,
      entityName: recipientName,
      entityType: recipientType,
      preferredMethod: 'stripe',
      stripeAccountId: resolvedStripeAccountId,
      destinationLabel: `Stripe Connect (${shortAcct})`,
      updatedAt: now,
    };
  }

  return {
    entityKey,
    entityId: recipientId,
    entityName: recipientName,
    entityType: recipientType,
    preferredMethod: 'stripe',
    destinationLabel: `${recipientName} Direct Artist Account (92.23% Payout Split)`,
    updatedAt: now,
  };
}

/**
 * Extracts band name from item fields or a title prefix like "Virulent Excision - Xenomorph TS"
 */
export function inferRecipientFromItem(item: any): {
  bandId?: string;
  bandName?: string;
  sellerId?: string;
  sellerName?: string;
} {
  if (!item) return {};
  const explicitBandId = item.bandId || item.band_id || undefined;
  let explicitBandName = String(
    item.band || item.bandName || item.band_name || item.artist || ''
  ).trim();
  const sellerId =
    item.sellerId || item.seller_id || item.authorId || item.user_id || undefined;
  const sellerName = String(
    item.sellerName || item.authorName || item.seller || ''
  ).trim();

  const genericNames = new Set([
    '',
    'independent artist',
    'official merch',
    'community seller',
  ]);

  // If explicitBandName matches sellerName or is generic, inspect title pattern "Band Name - Merch Title"
  const rawName = String(item.name || item.title || '').trim();
  if (
    (!explicitBandName ||
      genericNames.has(explicitBandName.toLowerCase()) ||
      (sellerName &&
        explicitBandName.toLowerCase() === sellerName.toLowerCase())) &&
    rawName.includes(' - ')
  ) {
    const prefix = rawName.split(' - ')[0].trim();
    if (prefix.length >= 2 && prefix.length <= 45) {
      explicitBandName = prefix;
    }
  }

  return {
    bandId: explicitBandId,
    bandName: explicitBandName || undefined,
    sellerId,
    sellerName: sellerName || undefined,
  };
}

export function resolvePayoutRouteForItem(
  item: any,
  options?: Omit<ResolvePayoutContext, 'bandId' | 'bandName' | 'sellerId' | 'sellerName'>
): SellerPayoutRoute {
  const inferred = inferRecipientFromItem(item);
  return resolvePayoutRouteForSeller({
    ...inferred,
    ...options,
  });
}

export function getPayoutLedger(filterEntityNameOrId?: string): PayoutSettlementRecord[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(PAYOUT_LEDGER_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    if (!filterEntityNameOrId) return parsed;
    const normFilter = normalizeEntityToken(filterEntityNameOrId);
    if (!normFilter) return parsed;
    return parsed.filter(
      (rec: PayoutSettlementRecord) =>
        normalizeEntityToken(rec.recipientName) === normFilter ||
        normalizeEntityToken(rec.recipientId) === normFilter
    );
  } catch {
    return [];
  }
}

export function recordOrderPayoutSettlements(params: {
  items: any[];
  orderId: string;
  transactionId: string;
  buyerPaymentMethod: string;
  shippingTotal?: number;
  fulfillmentMap?: Record<string, 'ship' | 'pickup'>;
  shippingCostPerBand?: number;
  bands?: any[];
  allProfiles?: any[];
  userProfile?: any;
}): PayoutSettlementRecord[] {
  const {
    items,
    orderId,
    transactionId,
    buyerPaymentMethod,
    shippingTotal = 0,
    fulfillmentMap,
    shippingCostPerBand = 6.99,
    bands,
    allProfiles,
    userProfile,
  } = params;

  if (!Array.isArray(items) || items.length === 0) return [];

  // Group items by resolved recipient entityKey
  const groups = new Map<
    string,
    {
      route: SellerPayoutRoute;
      groupBandKey: string;
      items: Array<{
        id?: string;
        name: string;
        quantity: number;
        price: number;
        selectedSize?: string;
      }>;
      grossSubtotal: number;
    }
  >();

  for (const rawItem of items) {
    const route = resolvePayoutRouteForItem(rawItem, {
      bands,
      allProfiles,
      userProfile,
    });
    const key = route.entityKey;
    const price = Number(rawItem?.price) || 0;
    const quantity = Math.max(1, Number(rawItem?.quantity) || 1);
    const lineGross = Math.round(price * quantity * 100) / 100;
    const itemBandName = String(
      rawItem?.band || rawItem?.bandName || route.entityName || 'Independent Artist'
    );

    const existing = groups.get(key);
    if (existing) {
      existing.items.push({
        id: rawItem?.id != null ? String(rawItem.id) : undefined,
        name: String(rawItem?.name || rawItem?.title || 'Merch Item'),
        quantity,
        price,
        selectedSize: rawItem?.selectedSize,
      });
      existing.grossSubtotal =
        Math.round((existing.grossSubtotal + lineGross) * 100) / 100;
    } else {
      groups.set(key, {
        route,
        groupBandKey: itemBandName,
        items: [
          {
            id: rawItem?.id != null ? String(rawItem.id) : undefined,
            name: String(rawItem?.name || rawItem?.title || 'Merch Item'),
            quantity,
            price,
            selectedSize: rawItem?.selectedSize,
          },
        ],
        grossSubtotal: lineGross,
      });
    }
  }

  const now = new Date().toISOString();
  const groupCount = groups.size;
  const records: PayoutSettlementRecord[] = [];

  groups.forEach((group, idxKey) => {
    const { route, groupBandKey, items: groupItems, grossSubtotal } = group;
    const platformFee = Math.round(grossSubtotal * PLATFORM_PAYOUT_FEE_RATE * 100) / 100;

    let shippingCredit = 0;
    if (fulfillmentMap && groupBandKey in fulfillmentMap) {
      shippingCredit =
        fulfillmentMap[groupBandKey] === 'ship' ? shippingCostPerBand : 0;
    } else if (shippingTotal > 0 && groupCount > 0) {
      shippingCredit = Math.round((shippingTotal / groupCount) * 100) / 100;
    }

    const netPayout =
      Math.round((grossSubtotal - platformFee + shippingCredit) * 100) / 100;

    const status: PayoutSettlementRecord['status'] =
      route.preferredMethod === 'stripe' && route.stripeAccountId
        ? 'stripe_transfer_queued'
        : route.preferredMethod === 'paypal' ||
          route.preferredMethod === 'google_wallet' ||
          route.preferredMethod === 'apple_wallet'
        ? 'wallet_disbursed'
        : 'settled_instant';

    records.push({
      id: `PO-${Date.now()}-${Math.random().toString(36).substring(2, 7).toUpperCase()}-${idxKey.slice(0, 4).toUpperCase()}`,
      orderId,
      transactionId,
      recipientName: route.entityName,
      recipientId: route.entityId,
      recipientType: route.entityType === 'band' ? 'band' : 'seller',
      payoutMethod: route.preferredMethod,
      destinationLabel: route.destinationLabel,
      stripeAccountId: route.stripeAccountId,
      grossAmount: grossSubtotal,
      platformFee,
      shippingCredit,
      netPayout,
      buyerPaymentMethod,
      status,
      items: groupItems,
      createdAt: now,
    });
  });

  if (typeof window !== 'undefined') {
    try {
      const existing = getPayoutLedger();
      const deduplicated = existing.filter(
        (r) =>
          !(
            r.orderId === orderId &&
            records.some((nr) => nr.recipientName === r.recipientName)
          )
      );
      const nextLedger = [...records, ...deduplicated].slice(0, 200);
      localStorage.setItem(PAYOUT_LEDGER_STORAGE_KEY, JSON.stringify(nextLedger));
      window.dispatchEvent(
        new CustomEvent('nexus_payout_ledger_updated', { detail: records })
      );
    } catch {
      // Ignore quota errors
    }

    // Best-effort authenticated sync to backend ledger endpoint
    try {
      authFetch('/api/payments/payout-settlements', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ settlements: records }),
      }).catch(() => {});
    } catch {
      // Ignore network errors
    }
  }

  return records;
}

export async function fetchOwnedConnectEntitiesFromServer(): Promise<OwnedConnectEntity[]> {
  try {
    const res = await authFetch('/api/stripe/connect/entities');
    if (!res.ok) return [];
    const data = await res.json();
    return Array.isArray(data?.entities) ? data.entities : [];
  } catch {
    return [];
  }
}

export async function fetchPayoutLedgerFromServer(filters?: {
  entityId?: string;
  direction?: string;
  sourceModule?: string;
}): Promise<{ entries: PayoutLedgerEntry[]; summary: PayoutLedgerSummary }> {
  const emptySummary: PayoutLedgerSummary = {
    pendingConfirmationCents: 0,
    clearingCents: 0,
    readyForPayoutCents: 0,
    paidToDateCents: 0,
  };
  try {
    const qs = new URLSearchParams();
    if (filters?.entityId) qs.set('entityId', filters.entityId);
    if (filters?.direction && filters.direction !== 'all') qs.set('direction', filters.direction);
    if (filters?.sourceModule && filters.sourceModule !== 'all') qs.set('sourceModule', filters.sourceModule);
    const queryStr = qs.toString();
    const res = await authFetch(`/api/payments/ledger${queryStr ? `?${queryStr}` : ''}`);
    if (!res.ok) return { entries: [], summary: emptySummary };
    const data = await res.json();
    const rawSummary = data?.summary || emptySummary;
    const toSafeCents = (val: unknown): number => {
      const n = Number(val);
      return Number.isFinite(n) ? n : 0;
    };
    return {
      entries: Array.isArray(data?.entries) ? data.entries : [],
      summary: {
        pendingConfirmationCents: toSafeCents(rawSummary.pendingConfirmationCents),
        clearingCents: toSafeCents(rawSummary.clearingCents),
        readyForPayoutCents: toSafeCents(rawSummary.readyForPayoutCents),
        paidToDateCents: toSafeCents(rawSummary.paidToDateCents),
      },
    };
  } catch {
    return { entries: [], summary: emptySummary };
  }
}

export async function confirmLedgerEntryOnServer(ledgerId: string): Promise<{
  success: boolean;
  entry?: PayoutLedgerEntry;
  error?: string;
}> {
  try {
    const res = await authFetch(`/api/payments/ledger/${encodeURIComponent(ledgerId)}/confirm`, {
      method: 'POST',
    });
    const data = await res.json();
    if (!res.ok) return { success: false, error: data?.error || 'Confirmation failed' };
    return { success: true, entry: data.entry };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Network error confirming payout' };
  }
}

export async function disburseLedgerOnServer(payload: {
  ledgerIds?: string[];
  entityId?: string;
  labelId?: string;
}): Promise<{
  disbursedCount?: number;
  totalDisbursedCents?: number;
  transfers?: Array<{ ledgerId: string; transferId: string; destination: string; amountCents: number }>;
  skipped?: Array<{ ledgerId: string; reason: string }>;
  error?: string;
}> {
  try {
    const res = await authFetch('/api/payments/disburse-ledger', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) return { error: data?.error || 'Disbursement failed' };
    return data;
  } catch (err: any) {
    return { error: err?.message || 'Network error disbursing payouts' };
  }
}
