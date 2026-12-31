import express from 'express';
import crypto from 'crypto';
import path from 'path';
import fs from 'fs';
import Stripe from 'stripe';
import {
  getSupabaseService,
  getVaultSecret,
  getUserOwnedEntityIds,
  assertBandOrEntityOwner,
  hasAnyOwnershipMatch,
  stripEntityPrefix,
} from '../lib/supabaseAdmin';
import {
  getStripeAsync,
  uploadsDir,
  dataDir,
  decodeValidatedBase64Image,
} from '../lib/clients';
import {
  requireAuth,
  requireAdmin,
  optionalAuth,
} from '../middleware/auth';
import {
  readPromoCodesFromStore,
  createPromoCodeRecord,
  revokePromoCodeRecord,
  redeemPromoCodeForUser,
} from '../services/promoCodeService';
import {
  sendOrderReceiptEmail,
  sendSellerOrderAlertEmail,
  sendTicketConfirmationEmail,
  sendRefundConfirmationEmail,
  sendInvoicePaidEmail,
  sendPayoutSettledEmail,
} from '../services/emailService';
import {
  resolveSafeAppOrigin,
  resolveSafeRedirectUrl,
  paymentLimiter,
  apiMutationLimiter,
} from '../middleware/security';

export const paymentsRouter = express.Router();

export const PLATFORM_PAYOUT_FEE_RATE = 0.0777;

const processedWebhookEventIds = new Set<string>();

export function resetProcessedWebhookEvents(): void {
  processedWebhookEventIds.clear();
}

export type ConnectEntityType = 'profile' | 'band' | 'promoter' | 'label' | 'creative';

const ENTITY_TABLE_MAP: Record<ConnectEntityType, string> = {
  profile: 'profiles',
  band: 'bands',
  promoter: 'promoters',
  label: 'labels',
  creative: 'creatives',
};

function normalizeEntityType(raw: unknown): ConnectEntityType {
  const val = String(raw || 'profile').trim().toLowerCase();
  if (val === 'band' || val === 'bands') return 'band';
  if (val === 'promoter' || val === 'promoters') return 'promoter';
  if (val === 'label' || val === 'labels') return 'label';
  if (val === 'creative' || val === 'creatives') return 'creative';
  return 'profile';
}

const SERVER_COUNTRY_ALIASES_TO_ISO2: Record<string, string> = {
  USA: 'US',
  'UNITED STATES': 'US',
  'UNITED STATES OF AMERICA': 'US',
  CAN: 'CA',
  CANADA: 'CA',
  GBR: 'GB',
  UK: 'GB',
  'UNITED KINGDOM': 'GB',
  'GREAT BRITAIN': 'GB',
  DEU: 'DE',
  GERMANY: 'DE',
  FRA: 'FR',
  FRANCE: 'FR',
  AUS: 'AU',
  AUSTRALIA: 'AU',
  JPN: 'JP',
  JAPAN: 'JP',
  MEX: 'MX',
  MEXICO: 'MX',
  NLD: 'NL',
  NETHERLANDS: 'NL',
  CHE: 'CH',
  SWITZERLAND: 'CH',
  ESP: 'ES',
  SPAIN: 'ES',
  SWE: 'SE',
  SWEDEN: 'SE',
  NOR: 'NO',
  NORWAY: 'NO',
  FIN: 'FI',
  FINLAND: 'FI',
  DNK: 'DK',
  DENMARK: 'DK',
  BEL: 'BE',
  BELGIUM: 'BE',
  AUT: 'AT',
  AUSTRIA: 'AT',
  POL: 'PL',
  POLAND: 'PL',
  ITA: 'IT',
  ITALY: 'IT',
  IRL: 'IE',
  IRELAND: 'IE',
  PRT: 'PT',
  PORTUGAL: 'PT',
  CZE: 'CZ',
  'CZECH REPUBLIC': 'CZ',
  CZECHIA: 'CZ',
  BRA: 'BR',
  BRAZIL: 'BR',
  NZL: 'NZ',
  'NEW ZEALAND': 'NZ',
  SGP: 'SG',
  SINGAPORE: 'SG',
  ARE: 'AE',
  UAE: 'AE',
  BGR: 'BG',
  CYP: 'CY',
  EST: 'EE',
  GRC: 'GR',
  GREECE: 'GR',
  HKG: 'HK',
  HRV: 'HR',
  HUN: 'HU',
  HUNGARY: 'HU',
  IDN: 'ID',
  LTU: 'LT',
  LUX: 'LU',
  LVA: 'LV',
  MLT: 'MT',
  MYS: 'MY',
  ROU: 'RO',
  ROMANIA: 'RO',
  SVN: 'SI',
  SVK: 'SK',
  THA: 'TH',
  KOR: 'KR',
  ZAF: 'ZA',
  IND: 'IN',
  ARG: 'AR',
  CHL: 'CL',
  COL: 'CO',
  ISL: 'IS',
};

export const STRIPE_CONNECT_EXPRESS_SUPPORTED_COUNTRIES = new Set<string>([
  'US', 'CA', 'GB', 'DE', 'FR', 'AU', 'JP', 'MX', 'NL', 'CH',
  'ES', 'SE', 'NO', 'FI', 'DK', 'BE', 'AT', 'PL', 'IT', 'IE',
  'PT', 'CZ', 'BR', 'NZ', 'SG', 'AE', 'BG', 'CY', 'EE', 'GR',
  'HK', 'HR', 'HU', 'ID', 'LT', 'LU', 'LV', 'MT', 'MY', 'RO',
  'SI', 'SK', 'TH', 'LI', 'GI',
]);

export function normalizeStripeConnectCountry(rawCountry: unknown): string | null {
  const cleaned = String(rawCountry || '').trim().toUpperCase();
  if (!cleaned) return 'US';
  if (SERVER_COUNTRY_ALIASES_TO_ISO2[cleaned]) {
    return SERVER_COUNTRY_ALIASES_TO_ISO2[cleaned];
  }
  if (/^[A-Z]{2}$/.test(cleaned)) {
    return cleaned;
  }
  return null;
}

const STRIPE_SHIPPING_ALLOWED_COUNTRIES: Stripe.Checkout.SessionCreateParams.ShippingAddressCollection.AllowedCountry[] = [
  'US', 'CA', 'GB', 'DE', 'FR', 'AU', 'JP', 'MX', 'NL', 'CH',
  'ES', 'SE', 'NO', 'FI', 'DK', 'BE', 'AT', 'PL', 'IT', 'IE',
  'PT', 'CZ', 'BR', 'NZ', 'KR', 'SG', 'ZA', 'IN', 'AR', 'CL',
  'CO', 'EE', 'GR', 'HU', 'IS', 'ID', 'IL', 'LV', 'LT', 'LU',
  'MY', 'MT', 'PE', 'PH', 'RO', 'SA', 'SK', 'SI', 'TH', 'TR',
  'AE', 'UY', 'VN', 'BG', 'HR', 'CY', 'HK', 'TW',
];

function isLiveConnectDestination(accountId?: string): boolean {
  if (!accountId || typeof accountId !== 'string') return false;
  return (
    accountId.startsWith('acct_') &&
    !accountId.startsWith('acct_sandbox_') &&
    !accountId.startsWith('acct_live_') &&
    !accountId.startsWith('acct_stripe_') &&
    !accountId.startsWith('acct_express_') &&
    !accountId.startsWith('acct_label_oauth_')
  );
}

export const ZERO_DECIMAL_CURRENCIES = new Set<string>([
  'JPY', 'KRW', 'VND', 'CLP', 'ISK', 'UGX', 'RWF', 'PYG', 'GNF', 'XAF', 'XOF', 'XPF',
]);

export const STRIPE_SUPPORTED_CURRENCIES = new Set<string>([
  'USD', 'EUR', 'GBP', 'CAD', 'AUD', 'MXN', 'JPY', 'CHF', 'SEK', 'NOK', 'DKK',
  'PLN', 'CZK', 'BRL', 'NZD', 'KRW', 'SGD', 'ZAR', 'INR', 'ARS', 'CLP', 'COP',
  'HKD', 'HUF', 'IDR', 'ILS', 'ISK', 'MYR', 'PHP', 'RON', 'THB', 'TWD', 'AED',
  'VND', 'UGX', 'RWF', 'PYG', 'GNF', 'XAF', 'XOF', 'XPF',
]);

const STRIPE_MIN_MINOR_UNITS: Record<string, number> = {
  usd: 50,
  eur: 50,
  gbp: 30,
  cad: 50,
  aud: 50,
  chf: 50,
  nzd: 50,
  sgd: 50,
  mxn: 1000,
  brl: 50,
  sek: 300,
  nok: 300,
  dkk: 250,
  pln: 200,
  czk: 1500,
  jpy: 50,
  krw: 500,
  vnd: 12000,
  clp: 500,
  isk: 100,
};

export function normalizeStripeCurrency(rawCurrency: unknown, fallback = 'usd'): string {
  const cleaned = String(rawCurrency || '').trim().toUpperCase();
  const match = cleaned.match(/^([A-Z]{3})\b/);
  const code = match ? match[1] : cleaned;
  if (code && STRIPE_SUPPORTED_CURRENCIES.has(code)) {
    return code.toLowerCase();
  }
  const cleanFallback = String(fallback || 'usd').trim().toUpperCase();
  return STRIPE_SUPPORTED_CURRENCIES.has(cleanFallback) ? cleanFallback.toLowerCase() : 'usd';
}

export function isZeroDecimalCurrency(currency?: unknown): boolean {
  const code = normalizeStripeCurrency(currency, 'usd').toUpperCase();
  return ZERO_DECIMAL_CURRENCIES.has(code);
}

export function getStripeMinimumMinorUnits(currency?: unknown): number {
  const code = normalizeStripeCurrency(currency, 'usd');
  return STRIPE_MIN_MINOR_UNITS[code] ?? 50;
}

export function toStripeMinorUnits(amount: number, currency?: unknown): number {
  const safe = Number.isFinite(amount) ? Math.max(0, amount) : 0;
  return isZeroDecimalCurrency(currency) ? Math.round(safe) : Math.round(safe * 100);
}

export function fromStripeMinorUnits(minor: number, currency?: unknown): number {
  const safe = Number.isFinite(minor) ? minor : 0;
  return isZeroDecimalCurrency(currency) ? Math.round(safe) : safe / 100;
}

async function resolveDynamicCurrency(
  supabase: ReturnType<typeof getSupabaseService>,
  opts: {
    requestedCurrency?: unknown;
    itemCurrency?: unknown;
    bandId?: string;
    sellerId?: string;
    showId?: string;
  }
): Promise<string> {
  if (opts.itemCurrency && String(opts.itemCurrency).trim()) {
    return normalizeStripeCurrency(opts.itemCurrency, 'usd');
  }
  if (supabase) {
    try {
      if (opts.showId) {
        const { data: showRow } = await supabase
          .from('shows')
          .select('currency')
          .eq('id', stripEntityPrefix(opts.showId))
          .maybeSingle();
        if (showRow?.currency) {
          return normalizeStripeCurrency(showRow.currency, 'usd');
        }
      }
    } catch {
      // column may not exist on older schema
    }
    try {
      if (opts.bandId && opts.bandId !== 'unlinked') {
        const { data: bandRow } = await supabase
          .from('bands')
          .select('default_currency')
          .eq('id', stripEntityPrefix(opts.bandId))
          .maybeSingle();
        if (bandRow?.default_currency) {
          return normalizeStripeCurrency(bandRow.default_currency, 'usd');
        }
      }
    } catch {
      // column may not exist on older schema
    }
    try {
      if (opts.sellerId) {
        const { data: profileRow } = await supabase
          .from('profiles')
          .select('preferred_currency')
          .eq('id', stripEntityPrefix(opts.sellerId))
          .maybeSingle();
        if (profileRow?.preferred_currency) {
          return normalizeStripeCurrency(profileRow.preferred_currency, 'usd');
        }
      }
    } catch {
      // column may not exist on older schema
    }
  }
  return normalizeStripeCurrency(opts.requestedCurrency, 'usd');
}

function computePlatformFeeCents(grossCents: number): number {
  return Math.max(0, Math.round(grossCents * PLATFORM_PAYOUT_FEE_RATE));
}

export interface ResaleSettlementBreakdown {
  faceValueCents: number;
  resalePriceCents: number;
  markupCents: number;
  platformFeeCents: number;
  artistCutCents: number;
  promoterCutCents: number;
  sellerNetCents: number;
}

export function computeResaleSettlementBreakdown(
  faceValueCents: number,
  resalePriceCents: number
): ResaleSettlementBreakdown {
  const safeFace = Math.max(0, Math.round(Number(faceValueCents) || 0));
  const safeResale = Math.max(50, Math.round(Number(resalePriceCents) || 0));
  const platformFeeCents = computePlatformFeeCents(safeResale);
  const markupCents = Math.max(0, safeResale - safeFace);
  const artistCutCents = markupCents > 0 ? Math.round(markupCents * 0.03) : 0;
  const promoterCutCents = markupCents > 0 ? Math.round(markupCents * 0.02) : 0;
  const sellerNetCents = Math.max(0, safeResale - platformFeeCents - artistCutCents - promoterCutCents);
  return {
    faceValueCents: safeFace,
    resalePriceCents: safeResale,
    markupCents,
    platformFeeCents,
    artistCutCents,
    promoterCutCents,
    sellerNetCents,
  };
}

function addSevenDaysIso(fromDate = new Date()): string {
  return new Date(fromDate.getTime() + 7 * 24 * 60 * 60 * 1000).toISOString();
}

function addSevenDaysAfterShowDate(showDateRaw?: string | null): string {
  if (showDateRaw) {
    const parsed = Date.parse(String(showDateRaw));
    if (Number.isFinite(parsed)) {
      return addSevenDaysIso(new Date(parsed));
    }
  }
  return addSevenDaysIso();
}

function generateTicketQrSecret(): string {
  return `nxs_tkt_${crypto.randomBytes(24).toString('base64url')}`;
}

// Authoritative server-side billing catalog (never trust client-submitted price amounts)
interface BillingCatalogEntry {
  canonicalTier: string;
  tierName: string;
  mode: 'subscription' | 'payment';
  monthlyCents: number;
  retailMonthlyCents?: number;
  isFoundingRate?: boolean;
  annualTotalCents?: number;
  envPriceMonthly?: string;
  envPriceAnnual?: string;
  envPriceOneTime?: string;
}

const normalizeAppSubTier = (rawTier?: string | null): string | undefined => {
  if (!rawTier || typeof rawTier !== 'string') return undefined;
  const cleaned = rawTier.trim().toLowerCase().replace(/-/g, '_');
  if (!cleaned) return undefined;
  if (cleaned === 'band_pro' || cleaned === 'touring_pro') return 'touring_pro';
  if (cleaned === 'band_pro_plus' || cleaned === 'touring_pro_plus') return 'touring_pro_plus';
  if (cleaned === 'free' || cleaned === 'free_for_life' || cleaned === 'canceled') return 'free_for_life';
  if (cleaned === 'regional_talent_buyer' || cleaned === 'promoter_power') return 'promoter_power';
  if (cleaned === 'enterprise_network' || cleaned === 'promoter_enterprise') return 'promoter_enterprise';
  return cleaned;
};

const syncProfileBillingColumns = async (
  supabase: any,
  matchColumn: 'id' | 'stripe_customer_id',
  matchValue: string,
  fields: {
    subscriptionTier?: string;
    subTier?: string;
    stripeCustomerId?: string;
    stripeSubscriptionId?: string | null;
    subscriptionStatus?: string;
  }
) => {
  if (!supabase || !matchValue) return { error: null };

  const basePayload: Record<string, any> = {
    updated_at: new Date().toISOString(),
  };
  if (fields.subscriptionStatus !== undefined) {
    basePayload.subscription_status = fields.subscriptionStatus;
  }
  if (fields.stripeCustomerId) {
    basePayload.stripe_customer_id = fields.stripeCustomerId;
  }
  if (fields.stripeSubscriptionId !== undefined) {
    basePayload.stripe_subscription_id = fields.stripeSubscriptionId;
  }
  if (fields.subscriptionTier !== undefined) {
    basePayload.subscription_tier = fields.subscriptionTier;
  }
  if (fields.subTier !== undefined) {
    basePayload.sub_tier = fields.subTier;
  }

  let payload = { ...basePayload };
  for (let attempt = 0; attempt < 4; attempt++) {
    const result = await supabase
      .from('profiles')
      .update(payload)
      .eq(matchColumn, matchValue);
    const err = result?.error;
    if (!err) return { error: null };

    const msg = String(err.message || err.details || '');
    const missingColMatch =
      msg.match(/column ["']?([a-zA-Z0-9_]+)["']? of relation/i) ||
      msg.match(/Could not find the ['"]([a-zA-Z0-9_]+)['"] column/i);
    const missingCol = missingColMatch?.[1];
    if (missingCol && missingCol in payload) {
      delete payload[missingCol];
      if (Object.keys(payload).length <= 1) return { error: err };
      continue;
    }
    return { error: err };
  }
  return { error: null };
};

const BILLING_PLAN_CATALOG: Record<string, BillingCatalogEntry> = {
  touring_pro: {
    canonicalTier: 'touring_pro',
    tierName: 'Touring Pro',
    mode: 'subscription',
    monthlyCents: 1899,
    annualTotalCents: 18228, // $15.19/mo billed annually
    envPriceMonthly: 'STRIPE_PRICE_TOURING_PRO_MONTHLY',
    envPriceAnnual: 'STRIPE_PRICE_TOURING_PRO_ANNUAL',
  },
  band_pro: {
    canonicalTier: 'touring_pro',
    tierName: 'Touring Pro',
    mode: 'subscription',
    monthlyCents: 1899,
    annualTotalCents: 18228,
    envPriceMonthly: 'STRIPE_PRICE_TOURING_PRO_MONTHLY',
    envPriceAnnual: 'STRIPE_PRICE_TOURING_PRO_ANNUAL',
  },
  touring_pro_plus: {
    canonicalTier: 'touring_pro_plus',
    tierName: 'Touring Pro Ultra',
    mode: 'subscription',
    monthlyCents: 2999,
    annualTotalCents: 28788, // $23.99/mo billed annually (20% savings)
    envPriceMonthly: 'STRIPE_PRICE_TOURING_PRO_PLUS_MONTHLY',
    envPriceAnnual: 'STRIPE_PRICE_TOURING_PRO_PLUS_ANNUAL',
  },
  band_pro_plus: {
    canonicalTier: 'touring_pro_plus',
    tierName: 'Touring Pro Ultra',
    mode: 'subscription',
    monthlyCents: 2999,
    annualTotalCents: 28788,
    envPriceMonthly: 'STRIPE_PRICE_TOURING_PRO_PLUS_MONTHLY',
    envPriceAnnual: 'STRIPE_PRICE_TOURING_PRO_PLUS_ANNUAL',
  },
  per_tour: {
    canonicalTier: 'per_tour',
    tierName: 'Per Tour Pass',
    mode: 'payment',
    monthlyCents: 4999,
    envPriceOneTime: 'STRIPE_PRICE_PER_TOUR',
  },
  per_show: {
    canonicalTier: 'per_show',
    tierName: 'Per Show Pass',
    mode: 'payment',
    monthlyCents: 599,
    envPriceOneTime: 'STRIPE_PRICE_PER_SHOW',
  },
  local_booking_agent: {
    canonicalTier: 'local_booking_agent',
    tierName: 'Local Booking Agent (Founding Promoter)',
    mode: 'subscription',
    monthlyCents: 1999, // Founding Promoter ($29.99 retail)
    retailMonthlyCents: 2999,
    isFoundingRate: true,
    annualTotalCents: 19188, // $15.99/mo billed annually (20% savings)
    envPriceMonthly: 'STRIPE_PRICE_LOCAL_BOOKING_AGENT_MONTHLY',
    envPriceAnnual: 'STRIPE_PRICE_LOCAL_BOOKING_AGENT_ANNUAL',
  },
  regional_talent_buyer: {
    canonicalTier: 'promoter_power',
    tierName: 'Regional Talent Buyer (Founding Promoter)',
    mode: 'subscription',
    monthlyCents: 4900, // Founding Promoter ($89.00 retail)
    retailMonthlyCents: 8900,
    isFoundingRate: true,
    annualTotalCents: 47040, // $39.20/mo billed annually (20% savings)
    envPriceMonthly: 'STRIPE_PRICE_PROMOTER_POWER_MONTHLY',
    envPriceAnnual: 'STRIPE_PRICE_PROMOTER_POWER_ANNUAL',
  },
  promoter_power: {
    canonicalTier: 'promoter_power',
    tierName: 'Regional Talent Buyer (Founding Promoter)',
    mode: 'subscription',
    monthlyCents: 4900, // Founding Promoter ($89.00 retail)
    retailMonthlyCents: 8900,
    isFoundingRate: true,
    annualTotalCents: 47040,
    envPriceMonthly: 'STRIPE_PRICE_PROMOTER_POWER_MONTHLY',
    envPriceAnnual: 'STRIPE_PRICE_PROMOTER_POWER_ANNUAL',
  },
  enterprise_network: {
    canonicalTier: 'promoter_enterprise',
    tierName: 'Enterprise Network (Founding Promoter)',
    mode: 'subscription',
    monthlyCents: 9900, // Founding Promoter ($249.00 retail)
    retailMonthlyCents: 24900,
    isFoundingRate: true,
    annualTotalCents: 95040, // $79.20/mo billed annually (20% savings)
    envPriceMonthly: 'STRIPE_PRICE_PROMOTER_ENTERPRISE_MONTHLY',
    envPriceAnnual: 'STRIPE_PRICE_PROMOTER_ENTERPRISE_ANNUAL',
  },
  promoter_enterprise: {
    canonicalTier: 'promoter_enterprise',
    tierName: 'Enterprise Network (Founding Promoter)',
    mode: 'subscription',
    monthlyCents: 9900, // Founding Promoter ($249.00 retail)
    retailMonthlyCents: 24900,
    isFoundingRate: true,
    annualTotalCents: 95040,
    envPriceMonthly: 'STRIPE_PRICE_PROMOTER_ENTERPRISE_MONTHLY',
    envPriceAnnual: 'STRIPE_PRICE_PROMOTER_ENTERPRISE_ANNUAL',
  },
  single_festival_pass: {
    canonicalTier: 'single_festival_pass',
    tierName: 'Multi-Day Festival Pass Upgrade',
    mode: 'payment',
    monthlyCents: 2999,
    envPriceOneTime: 'STRIPE_PRICE_SINGLE_FESTIVAL_PASS',
  },
  show_blast_24h: {
    canonicalTier: 'show_blast_24h',
    tierName: '24-Hour Show Blast',
    mode: 'payment',
    monthlyCents: 399,
    envPriceOneTime: 'STRIPE_PRICE_SHOW_BLAST_24H',
  },
  tour_announcement_72h: {
    canonicalTier: 'tour_announcement_72h',
    tierName: '72-Hour Tour Announcement',
    mode: 'payment',
    monthlyCents: 799,
    envPriceOneTime: 'STRIPE_PRICE_TOUR_ANNOUNCEMENT_72H',
  },
};

async function syncConnectAccountFieldsToDb(
  supabase: ReturnType<typeof getSupabaseService>,
  accountId: string,
  fields: {
    chargesEnabled?: boolean;
    payoutsEnabled?: boolean;
    detailsSubmitted?: boolean;
  },
  target?: { entityType?: ConnectEntityType; entityId?: string; userId?: string }
): Promise<void> {
  if (!supabase || !accountId) return;
  const now = new Date().toISOString();
  const patch: Record<string, any> = {
    stripe_account_id: accountId,
    updated_at: now,
  };
  if (typeof fields.chargesEnabled === 'boolean') {
    patch.stripe_charges_enabled = fields.chargesEnabled;
  }
  if (typeof fields.payoutsEnabled === 'boolean') {
    patch.stripe_payouts_enabled = fields.payoutsEnabled;
  }
  if (typeof fields.detailsSubmitted === 'boolean') {
    patch.stripe_details_submitted = fields.detailsSubmitted;
  }

  // If a specific target entity was provided, update that exact row
  if (target?.entityType && target?.entityId) {
    const table = ENTITY_TABLE_MAP[target.entityType];
    try {
      await supabase.from(table).update(patch).eq('id', stripEntityPrefix(target.entityId));
    } catch {
      // Fallback if table or columns aren't ready
    }
    return;
  }

  // Otherwise sync across all entity tables matching stripe_account_id (e.g. account.updated webhook)
  const syncPayload: Record<string, any> = { updated_at: now };
  if (typeof fields.chargesEnabled === 'boolean') {
    syncPayload.stripe_charges_enabled = fields.chargesEnabled;
  }
  if (typeof fields.payoutsEnabled === 'boolean') {
    syncPayload.stripe_payouts_enabled = fields.payoutsEnabled;
  }
  if (typeof fields.detailsSubmitted === 'boolean') {
    syncPayload.stripe_details_submitted = fields.detailsSubmitted;
  }

  for (const table of Object.values(ENTITY_TABLE_MAP)) {
    try {
      await supabase.from(table).update(syncPayload).eq('stripe_account_id', accountId);
    } catch {
      // Ignore tables without matching column in older schemas
    }
  }
}

async function resolveEntityStripeAccount(
  supabase: ReturnType<typeof getSupabaseService>,
  opts: {
    entityType?: ConnectEntityType;
    entityId?: string;
    bandId?: string;
    sellerId?: string;
    labelId?: string;
    explicitStripeId?: string;
  }
): Promise<{ stripeAccountId?: string; recipientName?: string; entityType: ConnectEntityType; entityId?: string }> {
  if (opts.explicitStripeId && isLiveConnectDestination(opts.explicitStripeId)) {
    return {
      stripeAccountId: opts.explicitStripeId,
      entityType: opts.entityType || (opts.bandId ? 'band' : opts.labelId ? 'label' : 'profile'),
      entityId: opts.entityId || opts.bandId || opts.labelId || opts.sellerId,
    };
  }

  if (!supabase) {
    return {
      stripeAccountId: opts.explicitStripeId,
      entityType: opts.entityType || 'profile',
      entityId: opts.entityId || opts.bandId || opts.sellerId,
    };
  }

  const cleanBandId = opts.bandId ? stripEntityPrefix(opts.bandId) : undefined;
  const cleanLabelId = opts.labelId ? stripEntityPrefix(opts.labelId) : undefined;
  const cleanSellerId = opts.sellerId ? stripEntityPrefix(opts.sellerId) : undefined;
  const cleanEntityId = opts.entityId ? stripEntityPrefix(opts.entityId) : undefined;

  try {
    if (opts.entityType && cleanEntityId && opts.entityType !== 'profile') {
      const tbl = ENTITY_TABLE_MAP[opts.entityType];
      const { data } = await supabase
        .from(tbl)
        .select('id, name, stripe_account_id')
        .eq('id', cleanEntityId)
        .maybeSingle();
      if (data?.stripe_account_id) {
        return {
          stripeAccountId: data.stripe_account_id,
          recipientName: data.name,
          entityType: opts.entityType,
          entityId: data.id,
        };
      }
    }

    if (cleanBandId) {
      const { data: bandRow } = await supabase
        .from('bands')
        .select('id, name, stripe_account_id, owner_id, created_by, user_id')
        .eq('id', cleanBandId)
        .maybeSingle();
      if (bandRow?.stripe_account_id) {
        return {
          stripeAccountId: bandRow.stripe_account_id,
          recipientName: bandRow.name,
          entityType: 'band',
          entityId: bandRow.id,
        };
      }
      // Inherit band owner's primary Connect account if band itself doesn't have a separate account
      const ownerId = bandRow?.owner_id || bandRow?.created_by || bandRow?.user_id;
      if (ownerId) {
        const { data: ownerProf } = await supabase
          .from('profiles')
          .select('id, name, username, stripe_account_id')
          .eq('id', ownerId)
          .maybeSingle();
        if (ownerProf?.stripe_account_id) {
          return {
            stripeAccountId: ownerProf.stripe_account_id,
            recipientName: bandRow?.name || ownerProf.name || ownerProf.username,
            entityType: 'band',
            entityId: bandRow?.id || cleanBandId,
          };
        }
      }
    }

    if (cleanLabelId) {
      const { data: labelRow } = await supabase
        .from('labels')
        .select('id, name, stripe_account_id')
        .eq('id', cleanLabelId)
        .maybeSingle();
      if (labelRow?.stripe_account_id) {
        return {
          stripeAccountId: labelRow.stripe_account_id,
          recipientName: labelRow.name,
          entityType: 'label',
          entityId: labelRow.id,
        };
      }
    }

    if (cleanSellerId || cleanEntityId) {
      const targetProfileId = cleanSellerId || cleanEntityId!;
      const { data: profileRow } = await supabase
        .from('profiles')
        .select('id, name, username, stripe_account_id')
        .eq('id', targetProfileId)
        .maybeSingle();
      if (profileRow?.stripe_account_id) {
        return {
          stripeAccountId: profileRow.stripe_account_id,
          recipientName: profileRow.name || profileRow.username,
          entityType: 'profile',
          entityId: profileRow.id,
        };
      }
    }
  } catch {
    // Ignore DB lookup errors cleanly
  }

  return {
    stripeAccountId: undefined,
    entityType: opts.entityType || (cleanBandId ? 'band' : cleanLabelId ? 'label' : 'profile'),
    entityId: cleanEntityId || cleanBandId || cleanLabelId || cleanSellerId,
  };
}

async function isStripeAccountOwnedByUser(
  supabase: ReturnType<typeof getSupabaseService>,
  user: NonNullable<express.Request['authUser']>,
  stripeAccountId: string
): Promise<boolean> {
  if (user.isAdmin) return true;
  if (!supabase || !stripeAccountId) return false;

  try {
    const ownedIds = await getUserOwnedEntityIds(supabase, user);
    const { data: prof } = await supabase
      .from('profiles')
      .select('stripe_account_id')
      .eq('id', user.id)
      .maybeSingle();
    if (prof?.stripe_account_id === stripeAccountId) return true;

    const entityTables: Array<{ table: string }> = [
      { table: 'bands' },
      { table: 'promoters' },
      { table: 'labels' },
      { table: 'creatives' },
    ];

    for (const { table } of entityTables) {
      try {
        const { data: rows } = await supabase
          .from(table)
          .select('id, owner_id, user_id, created_by, stripe_account_id')
          .eq('stripe_account_id', stripeAccountId)
          .limit(20);
        if (
          Array.isArray(rows) &&
          rows.some((r: any) =>
            hasAnyOwnershipMatch(user, ownedIds, [r.id, r.owner_id, r.user_id, r.created_by])
          )
        ) {
          return true;
        }
      } catch {
        // Ignore tables not present in schema
      }
    }
  } catch {
    return false;
  }
  return false;
}

async function resolveAuthoritativeCatalogItem(
  supabase: ReturnType<typeof getSupabaseService>,
  opts: { itemId?: string; sourceTable?: string; fallbackCurrency?: string }
): Promise<{
  found: boolean;
  sold?: boolean;
  priceCents?: number;
  shippingCents?: number;
  currency?: string;
  sellerId?: string;
  bandId?: string;
  title?: string;
}> {
  const cleanId = String(opts.itemId || '').trim();
  if (!supabase || !cleanId) return { found: false };

  const tablesToCheck = opts.sourceTable
    ? [opts.sourceTable]
    : ['user_marketplace_items', 'shop_merch', 'nexus_shop_items', 'inventory'];

  for (const tbl of tablesToCheck) {
    try {
      if (tbl === 'user_marketplace_items') {
        const { data } = await supabase
          .from('user_marketplace_items')
          .select('*')
          .eq('id', cleanId)
          .maybeSingle();
        if (data) {
          const sold = data.is_sold === true || String(data.status || '').toLowerCase() === 'sold';
          const itemCurrency = normalizeStripeCurrency(data.currency || opts.fallbackCurrency, 'usd');
          const minMinor = getStripeMinimumMinorUnits(itemCurrency);
          return {
            found: true,
            sold,
            priceCents: Math.max(minMinor, toStripeMinorUnits(Number(data.price) || 0, itemCurrency)),
            shippingCents: Math.max(0, toStripeMinorUnits(Number(data.shipping_price) || 0, itemCurrency)),
            currency: itemCurrency,
            sellerId: data.seller_id ? String(data.seller_id) : undefined,
            title: data.title ? String(data.title) : undefined,
          };
        }
      } else if (tbl === 'shop_merch' || tbl === 'nexus_shop_items') {
        const { data } = await supabase
          .from(tbl)
          .select('*')
          .eq('id', cleanId)
          .maybeSingle();
        if (data) {
          const itemCurrency = normalizeStripeCurrency(data.currency || opts.fallbackCurrency, 'usd');
          const minMinor = getStripeMinimumMinorUnits(itemCurrency);
          return {
            found: true,
            priceCents: Math.max(minMinor, toStripeMinorUnits(Number(data.price) || 0, itemCurrency)),
            currency: itemCurrency,
            bandId: data.band_id ? String(data.band_id) : undefined,
            sellerId: data.seller_id || data.owner_id ? String(data.seller_id || data.owner_id) : undefined,
            title: String(data.name || data.title || 'Merch Item'),
          };
        }
      } else if (tbl === 'inventory') {
        const { data } = await supabase
          .from('inventory')
          .select('*')
          .eq('id', cleanId)
          .maybeSingle();
        if (data) {
          const itemCurrency = normalizeStripeCurrency(data.currency || opts.fallbackCurrency, 'usd');
          const minMinor = getStripeMinimumMinorUnits(itemCurrency);
          return {
            found: true,
            priceCents: Math.max(minMinor, toStripeMinorUnits(Number(data.price) || 0, itemCurrency)),
            currency: itemCurrency,
            bandId: data.band_id ? String(data.band_id) : undefined,
            sellerId: data.owner_id ? String(data.owner_id) : undefined,
            title: String(data.name || 'Merch Item'),
          };
        }
      }
    } catch {
      // Table may not exist in older schemas
    }
  }

  return { found: false };
}

async function executeTransfersForOrder(
  supabase: ReturnType<typeof getSupabaseService>,
  stripe: Stripe | null,
  orderId: string,
  options?: { onlyReady?: boolean }
): Promise<Array<{ ledgerId: string; transferId: string; destination: string; amountCents: number }>> {
  const executed: Array<{ ledgerId: string; transferId: string; destination: string; amountCents: number }> = [];
  if (!supabase || !stripe || !orderId) return executed;

  try {
    const { data: entries } = await supabase
      .from('payout_ledger_entries')
      .select('*')
      .eq('order_id', orderId);

    if (!Array.isArray(entries) || entries.length === 0) return executed;

    for (const entry of entries) {
      if (entry.stripe_transfer_id || entry.payout_status === 'paid') continue;
      if (options?.onlyReady && entry.payout_status !== 'ready_for_payout') continue;

      const dest = entry.stripe_account_id;
      const netCents = Number(entry.net_cents) || 0;
      if (!isLiveConnectDestination(dest) || netCents < 1) continue;

      try {
        const transfer = await stripe.transfers.create({
          amount: netCents,
          currency: String(entry.currency || 'usd').toLowerCase(),
          destination: dest,
          transfer_group: entry.transfer_group || `order_${orderId}`,
          metadata: {
            orderId,
            ledgerEntryId: String(entry.id),
            recipientEntityType: String(entry.recipient_entity_type || 'profile'),
            recipientEntityId: String(entry.recipient_entity_id || ''),
            sourceModule: String(entry.source_module || 'distro_shop'),
          },
        });

        await supabase
          .from('payout_ledger_entries')
          .update({
            stripe_transfer_id: transfer.id,
            payout_status: 'paid',
            paid_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          })
          .eq('id', entry.id);

        executed.push({
          ledgerId: String(entry.id),
          transferId: transfer.id,
          destination: dest,
          amountCents: netCents,
        });
      } catch (xferErr: any) {
        console.warn(`[STRIPE TRANSFER DEFERRED] Ledger ${entry.id}:`, xferErr?.message);
      }
    }
  } catch {
    // Ignore if ledger table doesn't exist yet
  }
  return executed;
}

// ============================================================
// STRIPE WEBHOOK LISTENER (RAW BUFFER REQUIRED)
// ============================================================
paymentsRouter.post(
  '/api/webhooks/stripe',
  express.raw({ type: 'application/json' }),
  async (req, res) => {
    const sig = req.headers['stripe-signature'];
    const webhookSecret =
      (await getVaultSecret('stripe_webhook_secret')) || process.env.STRIPE_WEBHOOK_SECRET;
    const stripe = await getStripeAsync();

    if (!stripe) {
      return res.status(400).send('Stripe not configured.');
    }
    if (!webhookSecret) {
      console.error('[STRIPE WEBHOOK REJECTED]: STRIPE_WEBHOOK_SECRET is not configured.');
      return res.status(503).json({
        error: 'Webhook signature verification secret is not configured on this server.',
      });
    }
    if (!sig || typeof sig !== 'string') {
      return res.status(400).json({ error: 'Missing stripe-signature header.' });
    }

    let event: Stripe.Event;

    try {
      event = stripe.webhooks.constructEvent(req.body, sig, webhookSecret);
    } catch (err: any) {
      console.error(`Webhook signature verification failed: ${err.message}`);
      return res.status(400).send(`Webhook Error: ${err.message}`);
    }

    // Idempotency guard: prevent duplicate webhook events from crediting orders or payouts twice
    if (event.id && processedWebhookEventIds.has(event.id)) {
      return res.json({ received: true, duplicate: true });
    }

    const supabase = getSupabaseService();
    if (supabase && event.id) {
      try {
        const { data: existingEvt } = await supabase
          .from('stripe_webhook_events')
          .select('event_id')
          .eq('event_id', event.id)
          .maybeSingle();
        if (existingEvt?.event_id) {
          processedWebhookEventIds.add(event.id);
          return res.json({ received: true, duplicate: true });
        }
      } catch {
        // Fallback to in-memory deduplication if table doesn't exist in older schemas
      }
    }

    try {
      switch (event.type) {
        case 'account.updated': {
          const account = event.data.object as Stripe.Account;
          if (supabase && account?.id) {
            await syncConnectAccountFieldsToDb(supabase, account.id, {
              chargesEnabled: Boolean(account.charges_enabled),
              payoutsEnabled: Boolean(account.payouts_enabled),
              detailsSubmitted: Boolean(account.details_submitted),
            });
          }
          break;
        }

        case 'checkout.session.completed': {
          const session = event.data.object as Stripe.Checkout.Session;
          const userId = session.metadata?.userId || session.client_reference_id;
          const tier = session.metadata?.tier || session.metadata?.canonicalTier;
          const customerId = session.customer as string;
          const subscriptionId = session.subscription as string;
          const orderId = session.metadata?.orderId;
          const escrowId =
            session.metadata?.escrowId ||
            session.metadata?.payoutContractId ||
            session.metadata?.contractId;
          const amountTotal = typeof session.amount_total === 'number' ? session.amount_total : 0;
          const paymentIntentId =
            typeof session.payment_intent === 'string'
              ? session.payment_intent
              : session.payment_intent?.id;

          console.log(`[STRIPE WEBHOOK] Checkout completed for user: ${userId}, Tier: ${tier || 'n/a'}`);

          if (supabase && userId && (tier || subscriptionId)) {
            await syncProfileBillingColumns(supabase, 'id', userId, {
              ...(tier ? { subscriptionTier: tier, subTier: normalizeAppSubTier(tier) } : {}),
              ...(customerId ? { stripeCustomerId: customerId } : {}),
              ...(subscriptionId ? { stripeSubscriptionId: subscriptionId } : {}),
              subscriptionStatus: 'active',
            });
          }

          if (supabase && orderId) {
            const { data: existingOrder } = await supabase
              .from('orders')
              .select('*')
              .eq('id', orderId)
              .maybeSingle();

            const rawStripeShipping =
              (session as any).shipping_details ||
              (session as any).collected_information?.shipping_details ||
              null;
            const stripeShippingAddress = rawStripeShipping
              ? (() => {
                  const addr = rawStripeShipping.address || {};
                  const out: Record<string, string> = {};
                  if (typeof rawStripeShipping.name === 'string' && rawStripeShipping.name.trim()) {
                    out.name = rawStripeShipping.name.trim().slice(0, 120);
                  }
                  if (typeof rawStripeShipping.phone === 'string' && rawStripeShipping.phone.trim()) {
                    out.phone = rawStripeShipping.phone.trim().slice(0, 40);
                  }
                  if (typeof addr.line1 === 'string' && addr.line1.trim()) {
                    out.line1 = addr.line1.trim().slice(0, 200);
                    out.street = out.line1;
                  }
                  if (typeof addr.line2 === 'string' && addr.line2.trim()) {
                    out.line2 = addr.line2.trim().slice(0, 200);
                  }
                  if (typeof addr.city === 'string' && addr.city.trim()) {
                    out.city = addr.city.trim().slice(0, 100);
                  }
                  if (typeof addr.state === 'string' && addr.state.trim()) {
                    out.state = addr.state.trim().slice(0, 60);
                  }
                  if (typeof addr.postal_code === 'string' && addr.postal_code.trim()) {
                    out.postal_code = addr.postal_code.trim().slice(0, 30);
                    out.zip = out.postal_code;
                  }
                  if (typeof addr.country === 'string' && addr.country.trim()) {
                    out.country = addr.country.trim().slice(0, 40);
                  }
                  return Object.keys(out).length > 0 ? out : null;
                })()
              : null;

            if (existingOrder && existingOrder.status !== 'paid' && existingOrder.status !== 'completed') {
              await supabase
                .from('orders')
                .update({
                  status: 'paid',
                  credited_amount: (Number(existingOrder.credited_amount) || 0) + amountTotal,
                  stripe_session_id: session.id,
                  ...(paymentIntentId ? { payment_intent_id: paymentIntentId } : {}),
                  ...(stripeShippingAddress ? { shipping_address: stripeShippingAddress } : {}),
                  updated_at: new Date().toISOString(),
                })
                .eq('id', orderId);
            } else if (existingOrder && stripeShippingAddress && !existingOrder.shipping_address) {
              await supabase
                .from('orders')
                .update({
                  shipping_address: stripeShippingAddress,
                  updated_at: new Date().toISOString(),
                })
                .eq('id', orderId);
            }

            // Keep milestone gigs AND Shop/Closet physical orders in pending_confirmation
            // until dual-side confirmation (or 7-day auto-advance / 48h street team window).
            const orderType =
              session.metadata?.orderType ||
              session.metadata?.order_type ||
              existingOrder?.order_type ||
              'cart';
            const subType = session.metadata?.subType || existingOrder?.metadata?.subType || '';
            const isDualConfirmOrder =
              orderType === 'creative_gig' ||
              orderType === 'cart' ||
              orderType === 'merch' ||
              orderType === 'closet';
            const isInstantSettle = orderType === 'pos' || orderType === 'ticket' || orderType === 'ticket_resale';
            const unlocksAt = isInstantSettle ? new Date().toISOString() : addSevenDaysIso();
            try {
              if (isDualConfirmOrder) {
                await supabase
                  .from('payout_ledger_entries')
                  .update({
                    ...(paymentIntentId ? { stripe_payment_intent_id: paymentIntentId } : {}),
                    ...(orderType !== 'creative_gig' ? { unlocks_at: unlocksAt } : {}),
                    updated_at: new Date().toISOString(),
                  })
                  .eq('order_id', orderId)
                  .in('payout_status', ['pending_confirmation', 'pending_payment']);
              } else {
                await supabase
                  .from('payout_ledger_entries')
                  .update({
                    payout_status: isInstantSettle ? 'ready_for_payout' : 'clearing',
                    unlocks_at: unlocksAt,
                    ...(paymentIntentId ? { stripe_payment_intent_id: paymentIntentId } : {}),
                    updated_at: new Date().toISOString(),
                  })
                  .eq('order_id', orderId)
                  .in('payout_status', ['pending_confirmation', 'pending_payment']);
              }
            } catch {
              // Ignore if ledger table missing
            }

            // Ensure live Merch Table POS Stripe Checkout orders are persisted into public.sales
            if (orderType === 'pos' && amountTotal > 0) {
              try {
                const posBandId = String(session.metadata?.bandId || existingOrder?.band_id || '').trim();
                const posShowId = String(session.metadata?.showId || '').trim() || null;
                const totalUsd = Number((amountTotal / 100).toFixed(2));
                const feeUsd = Number(((Number(session.metadata?.platformFeeCents) || Math.round(amountTotal * 0.0777)) / 100).toFixed(2));
                const netUsd = Number((totalUsd - feeUsd).toFixed(2));
                await supabase.from('sales').upsert(
                  [
                    {
                      id: orderId,
                      band_id: posBandId && posBandId !== 'unlinked' ? posBandId : null,
                      show_id: posShowId,
                      total_amount: totalUsd,
                      platform_fee: feeUsd,
                      net_amount: netUsd,
                      payment_method: 'stripe_card',
                      stripe_session_id: session.id,
                      stripe_payment_intent_id: paymentIntentId || null,
                      status: 'completed',
                      created_at: new Date().toISOString(),
                    },
                  ],
                  { onConflict: 'id', ignoreDuplicates: true }
                );
              } catch (posSalesErr) {
                console.warn('[POS WEBHOOK SALES SYNC WARN]:', posSalesErr);
              }
            }

            // Atomically mark purchased Profile Closet / Scene Exchange items as sold
            try {
              const rawMetaIds = session.metadata?.marketplaceItemIds;
              const fromSession =
                typeof rawMetaIds === 'string' && rawMetaIds.trim().length > 0
                  ? rawMetaIds
                      .split(',')
                      .map((id: string) => id.trim())
                      .filter(Boolean)
                  : [];
              const fromOrderMeta = Array.isArray(existingOrder?.metadata?.marketplaceItemIds)
                ? existingOrder.metadata.marketplaceItemIds.map((id: any) => String(id).trim()).filter(Boolean)
                : [];
              const marketplaceItemIds = Array.from(new Set([...fromSession, ...fromOrderMeta]));
              if (marketplaceItemIds.length > 0) {
                const soldNow = new Date().toISOString();
                await supabase
                  .from('user_marketplace_items')
                  .update({
                    is_sold: true,
                    status: 'sold',
                    buyer_id: userId || existingOrder?.user_id || null,
                    order_id: orderId,
                    sold_at: soldNow,
                    updated_at: soldNow,
                  })
                  .in('id', marketplaceItemIds)
                  .eq('is_sold', false);
              }
            } catch (closetErr) {
              console.warn('[CLOSET SOLD-STATE WEBHOOK WARN]:', closetErr);
            }

            // Activate funded Street Team Flyer Run (awaiting_funding -> open)
            if (orderType === 'creative_gig' && subType === 'street_team_gig') {
              try {
                const gigId = String(session.metadata?.gigId || existingOrder?.metadata?.gigId || '').trim();
                if (gigId) {
                  await supabase
                    .from('street_team_gigs')
                    .update({
                      status: 'open',
                      stripe_session_id: session.id,
                      updated_at: new Date().toISOString(),
                    })
                    .eq('id', gigId)
                    .eq('status', 'awaiting_funding');
                }
              } catch (stgErr) {
                console.warn('[STREET TEAM FUNDING WEBHOOK WARN]:', stgErr);
              }
            }

            // Activate funded Creative Service Package Order (awaiting_payment -> funded)
            if (orderType === 'creative_gig' && subType === 'creative_package_order') {
              try {
                const packageOrderId = String(
                  session.metadata?.packageOrderId || existingOrder?.metadata?.packageOrderId || ''
                ).trim();
                const packageId = String(
                  session.metadata?.packageId || existingOrder?.metadata?.packageId || ''
                ).trim();
                if (packageOrderId) {
                  await supabase
                    .from('creative_package_orders')
                    .update({
                      status: 'funded',
                      stripe_session_id: session.id,
                      updated_at: new Date().toISOString(),
                    })
                    .eq('id', packageOrderId)
                    .eq('status', 'awaiting_payment');
                }
                if (packageId) {
                  const { data: pkg } = await supabase
                    .from('creative_service_packages')
                    .select('id, orders_count')
                    .eq('id', packageId)
                    .maybeSingle();
                  if (pkg) {
                    await supabase
                      .from('creative_service_packages')
                      .update({
                        orders_count: (Number(pkg.orders_count) || 0) + 1,
                        updated_at: new Date().toISOString(),
                      })
                      .eq('id', packageId);
                  }
                }
              } catch (pkgErr) {
                console.warn('[CREATIVE PACKAGE FUNDING WEBHOOK WARN]:', pkgErr);
              }
            }

            // Native Ticket Issuance & Affiliate Commission Crediting (orderType === 'ticket')
            if (orderType === 'ticket' && userId) {
              try {
                const { data: existingTickets } = await supabase
                  .from('show_tickets')
                  .select('id')
                  .eq('order_id', orderId)
                  .limit(1);

                const orderMeta = (existingOrder?.metadata || {}) as Record<string, any>;
                const showId = String(session.metadata?.showId || orderMeta.showId || '').trim();
                const ticketQty = Math.min(
                  20,
                  Math.max(1, Number(session.metadata?.ticketQty || session.metadata?.quantity || orderMeta.ticketQty || 1))
                );
                const faceValueCents =
                  Number(session.metadata?.faceValueCents || orderMeta.faceValueCents) ||
                  Math.max(50, Math.round(amountTotal / ticketQty));
                const showTitle = String(session.metadata?.showTitle || session.metadata?.tourName || orderMeta.showTitle || 'Live Show Pass');
                const showDate = String(session.metadata?.showDate || orderMeta.showDate || '');
                const venueName = String(session.metadata?.venueName || session.metadata?.venue || orderMeta.venueName || '');
                const cityName = String(session.metadata?.city || orderMeta.city || '');
                const bandId = session.metadata?.bandId || orderMeta.bandId || null;
                const promoterId = session.metadata?.promoterId || orderMeta.promoterId || null;
                const tierName = String(session.metadata?.tierName || orderMeta.tierName || 'General Admission');
                const attendeeEmail = session.customer_details?.email || session.customer_email || null;
                const attendeeName = session.customer_details?.name || attendeeEmail?.split('@')[0] || 'Ticket Holder';

                if (!existingTickets || existingTickets.length === 0) {
                  const ticketRows = Array.from({ length: ticketQty }).map(() => ({
                    show_id: showId || `show_${orderId}`,
                    order_id: orderId,
                    owner_user_id: userId,
                    original_buyer_id: userId,
                    attendee_name: attendeeName,
                    attendee_email: attendeeEmail,
                    tier_name: tierName,
                    face_value_cents: faceValueCents,
                    status: 'valid',
                    qr_secret: generateTicketQrSecret(),
                    show_title: showTitle,
                    show_date: showDate || null,
                    venue_name: venueName || null,
                    city: cityName || null,
                    band_id: bandId,
                    promoter_id: promoterId,
                  }));
                  await supabase.from('show_tickets').insert(ticketRows);

                  // Increment show tickets_sold counter & process Share & Earn affiliate commission
                  if (showId) {
                    const { data: showRow } = await supabase
                      .from('shows')
                      .select('id, date, tickets_sold, share_earn_enabled, share_earn_commission_pct')
                      .eq('id', showId)
                      .maybeSingle();

                    if (showRow) {
                      await supabase
                        .from('shows')
                        .update({ tickets_sold: (Number(showRow.tickets_sold) || 0) + ticketQty })
                        .eq('id', showId);

                      const affiliateRef = String(session.metadata?.affiliateRef || orderMeta.affiliateRef || '')
                        .trim()
                        .replace(/^@/, '')
                        .replace(/[^a-zA-Z0-9._-]/g, '');

                      if (affiliateRef && showRow.share_earn_enabled) {
                        const { data: refProfile } = await supabase
                          .from('profiles')
                          .select('id, console_handle, display_name, stripe_account_id')
                          .ilike('console_handle', affiliateRef)
                          .maybeSingle();

                        // Prevent self-referral payouts
                        if (refProfile && String(refProfile.id) !== String(userId)) {
                          const commissionPct = Math.min(50, Math.max(1, Number(showRow.share_earn_commission_pct) || 5));
                          const grossForAffiliate = amountTotal > 0 ? amountTotal : faceValueCents * ticketQty;
                          const commissionCents = Math.max(1, Math.round(grossForAffiliate * (commissionPct / 100)));

                          const { data: existingRef } = await supabase
                            .from('affiliate_referrals')
                            .select('*')
                            .eq('show_id', showId)
                            .eq('referrer_handle', affiliateRef)
                            .maybeSingle();

                          const nowIso = new Date().toISOString();
                          if (existingRef) {
                            await supabase
                              .from('affiliate_referrals')
                              .update({
                                referrer_user_id: refProfile.id,
                                tickets_sold_count: (Number(existingRef.tickets_sold_count) || 0) + ticketQty,
                                total_earned_cents: (Number(existingRef.total_earned_cents) || 0) + commissionCents,
                                updated_at: nowIso,
                              })
                              .eq('id', existingRef.id);
                          } else {
                            await supabase.from('affiliate_referrals').insert({
                              show_id: showId,
                              referrer_user_id: refProfile.id,
                              referrer_handle: affiliateRef,
                              clicks_count: 1,
                              tickets_sold_count: ticketQty,
                              total_earned_cents: commissionCents,
                              commission_pct: commissionPct,
                              updated_at: nowIso,
                            });
                          }

                          // Credit referrer into unified 3-State Wallet & Payouts hub (unlocks 7 days after show_date)
                          await supabase.from('payout_ledger_entries').insert({
                            order_id: orderId,
                            transfer_group: session.metadata?.transferGroup || `order_${orderId}`,
                            recipient_entity_type: 'profile',
                            recipient_entity_id: refProfile.id,
                            recipient_name: refProfile.display_name || `@${affiliateRef}`,
                            payer_user_id: userId,
                            stripe_account_id: isLiveConnectDestination(refProfile.stripe_account_id)
                              ? refProfile.stripe_account_id
                              : null,
                            source_module: 'AFFILIATE_SHARE',
                            direction: 'incoming',
                            payout_status: 'clearing',
                            gross_cents: commissionCents,
                            platform_fee_cents: 0,
                            net_cents: commissionCents,
                            currency: normalizeStripeCurrency(session.currency || existingOrder?.currency || (showRow as any)?.currency, 'usd'),
                            unlocks_at: addSevenDaysAfterShowDate(showRow.date || showDate),
                            ...(paymentIntentId ? { stripe_payment_intent_id: paymentIntentId } : {}),
                          });
                        }
                      }
                    }
                  }
                }
              } catch (ticketErr) {
                console.warn('[TICKET ISSUANCE / AFFILIATE WEBHOOK WARN]:', ticketErr);
              }
            }

            // Anti-Scalp QR Ticket Resale Transfer & Fair-Share Settlement (orderType === 'ticket_resale')
            if (orderType === 'ticket_resale' && userId) {
              try {
                const ticketId = String(session.metadata?.ticketId || existingOrder?.metadata?.ticketId || '').trim();
                if (ticketId) {
                  const { data: ticketRow } = await supabase
                    .from('show_tickets')
                    .select('*')
                    .eq('id', ticketId)
                    .maybeSingle();

                  if (ticketRow && ticketRow.status === 'listed_for_resale') {
                    const sellerUserId = String(ticketRow.owner_user_id);
                    const freshBuyerQr = generateTicketQrSecret();
                    const nowIso = new Date().toISOString();
                    const buyerEmail = session.customer_details?.email || session.customer_email || null;
                    const buyerName = session.customer_details?.name || buyerEmail?.split('@')[0] || 'Verified Buyer';

                    const { data: transferred } = await supabase
                      .from('show_tickets')
                      .update({
                        owner_user_id: userId,
                        attendee_name: buyerName,
                        attendee_email: buyerEmail,
                        status: 'valid',
                        qr_secret: freshBuyerQr,
                        resale_price_cents: null,
                        resale_listed_at: null,
                        order_id: orderId,
                        updated_at: nowIso,
                      })
                      .eq('id', ticketId)
                      .eq('status', 'listed_for_resale')
                      .select('*')
                      .maybeSingle();

                    if (transferred) {
                      const breakdown = computeResaleSettlementBreakdown(
                        Number(ticketRow.face_value_cents) || 0,
                        Number(ticketRow.resale_price_cents) || amountTotal
                      );
                      const transferGroup = session.metadata?.transferGroup || `order_${orderId}`;
                      const resaleLedgerRows: Array<Record<string, any>> = [];

                      const sellerResolved = await resolveEntityStripeAccount(supabase, {
                        entityType: 'profile',
                        sellerId: sellerUserId,
                      });

                      const resaleCurrency = normalizeStripeCurrency(
                        session.currency || existingOrder?.currency || ticketRow.currency,
                        'usd'
                      );
                      resaleLedgerRows.push({
                        order_id: orderId,
                        transfer_group: transferGroup,
                        recipient_entity_type: 'profile',
                        recipient_entity_id: sellerUserId,
                        recipient_name: sellerResolved.recipientName || 'Ticket Reseller',
                        payer_user_id: userId,
                        stripe_account_id: sellerResolved.stripeAccountId || null,
                        source_module: 'TICKET_RESALE',
                        direction: 'incoming',
                        payout_status: 'ready_for_payout',
                        gross_cents: breakdown.resalePriceCents,
                        platform_fee_cents: breakdown.platformFeeCents,
                        net_cents: breakdown.sellerNetCents,
                        currency: resaleCurrency,
                        unlocks_at: nowIso,
                        ...(paymentIntentId ? { stripe_payment_intent_id: paymentIntentId } : {}),
                      });

                      // Fair-share above-face markup cuts: 3% Artist + 2% Promoter
                      if (breakdown.artistCutCents > 0 && ticketRow.band_id) {
                        const artistResolved = await resolveEntityStripeAccount(supabase, {
                          entityType: 'band',
                          bandId: ticketRow.band_id,
                        });
                        resaleLedgerRows.push({
                          order_id: orderId,
                          transfer_group: transferGroup,
                          recipient_entity_type: 'band',
                          recipient_entity_id: stripEntityPrefix(ticketRow.band_id),
                          recipient_name: artistResolved.recipientName || 'Artist Resale Cut (3%)',
                          payer_user_id: userId,
                          stripe_account_id: artistResolved.stripeAccountId || null,
                          source_module: 'TICKET_RESALE',
                          direction: 'incoming',
                          payout_status: 'ready_for_payout',
                          gross_cents: breakdown.artistCutCents,
                          platform_fee_cents: 0,
                          net_cents: breakdown.artistCutCents,
                          currency: resaleCurrency,
                          unlocks_at: nowIso,
                          ...(paymentIntentId ? { stripe_payment_intent_id: paymentIntentId } : {}),
                        });
                      }

                      if (breakdown.promoterCutCents > 0 && ticketRow.promoter_id) {
                        const promoterResolved = await resolveEntityStripeAccount(supabase, {
                          entityType: 'promoter',
                          sellerId: ticketRow.promoter_id,
                        });
                        resaleLedgerRows.push({
                          order_id: orderId,
                          transfer_group: transferGroup,
                          recipient_entity_type: 'promoter',
                          recipient_entity_id: stripEntityPrefix(ticketRow.promoter_id),
                          recipient_name: promoterResolved.recipientName || 'Promoter Resale Cut (2%)',
                          payer_user_id: userId,
                          stripe_account_id: promoterResolved.stripeAccountId || null,
                          source_module: 'TICKET_RESALE',
                          direction: 'incoming',
                          payout_status: 'ready_for_payout',
                          gross_cents: breakdown.promoterCutCents,
                          platform_fee_cents: 0,
                          net_cents: breakdown.promoterCutCents,
                          currency: resaleCurrency,
                          unlocks_at: nowIso,
                          ...(paymentIntentId ? { stripe_payment_intent_id: paymentIntentId } : {}),
                        });
                      }

                      await supabase.from('payout_ledger_entries').insert(resaleLedgerRows);
                    }
                  }
                }
              } catch (resaleErr) {
                console.warn('[TICKET RESALE WEBHOOK WARN]:', resaleErr);
              }
            }

            if (isInstantSettle) {
              await executeTransfersForOrder(supabase, stripe, orderId, { onlyReady: true });
            }

            // Fire-and-forget transactional email safety net (idempotent per orderId)
            void (async () => {
              try {
                let buyerEmail = String(
                  session.customer_details?.email ||
                    session.customer_email ||
                    existingOrder?.buyer_email ||
                    existingOrder?.customer_email ||
                    ''
                )
                  .trim()
                  .toLowerCase();
                if (!buyerEmail && userId) {
                  const { data: bp } = await supabase
                    .from('profiles')
                    .select('email')
                    .eq('id', userId)
                    .maybeSingle();
                  buyerEmail = String(bp?.email || '').trim().toLowerCase();
                }

                const resolvedItems = Array.isArray(existingOrder?.items)
                  ? existingOrder.items
                  : Array.isArray(existingOrder?.metadata?.items)
                    ? existingOrder.metadata.items
                    : [];
                const resolvedCurrency = String(session.currency || existingOrder?.currency || 'usd');
                const buyerName = String(session.customer_details?.name || '').trim() || undefined;

                if (buyerEmail && (orderType === 'ticket' || orderType === 'ticket_resale')) {
                  await sendTicketConfirmationEmail({
                    to: buyerEmail,
                    showTitle: String(
                      session.metadata?.showTitle ||
                        existingOrder?.metadata?.showTitle ||
                        'Live Show'
                    ),
                    showDate: session.metadata?.showDate || existingOrder?.metadata?.showDate || undefined,
                    venueName: session.metadata?.venueName || existingOrder?.metadata?.venueName || undefined,
                    city: session.metadata?.city || existingOrder?.metadata?.city || undefined,
                    tierName: session.metadata?.tierName || existingOrder?.metadata?.tierName || 'General Admission',
                    quantity: Number(session.metadata?.quantity || existingOrder?.metadata?.quantity || 1) || 1,
                    orderId,
                    amountCents: amountTotal,
                    currency: resolvedCurrency,
                  });
                } else if (buyerEmail && amountTotal > 0) {
                  await sendOrderReceiptEmail({
                    to: buyerEmail,
                    orderId,
                    orderType: String(orderType),
                    amountCents: amountTotal,
                    currency: resolvedCurrency,
                    items: resolvedItems,
                    shippingAddress: stripeShippingAddress || existingOrder?.shipping_address,
                    buyerName,
                  });
                }

                // Notify seller/band/label of new order via payout_ledger_entries
                if (amountTotal > 0 && orderType !== 'pos') {
                  const { data: ledgerRows } = await supabase
                    .from('payout_ledger_entries')
                    .select('recipient_entity_type, recipient_entity_id, recipient_name, gross_cents')
                    .eq('order_id', orderId)
                    .limit(5);
                  const itemSummary =
                    resolvedItems.length > 0
                      ? resolvedItems
                          .slice(0, 4)
                          .map((it: any) => `${Number(it?.quantity ?? it?.qty ?? 1) || 1}× ${it?.name || it?.title || 'Item'}`)
                          .join(', ')
                      : undefined;
                  for (const lr of ledgerRows || []) {
                    const entId = String(lr.recipient_entity_id || '').trim();
                    if (!entId) continue;
                    let sellerEmail = '';
                    if (lr.recipient_entity_type === 'profile') {
                      const { data: sp } = await supabase
                        .from('profiles')
                        .select('email')
                        .eq('id', entId)
                        .maybeSingle();
                      sellerEmail = String(sp?.email || '').trim().toLowerCase();
                    } else if (lr.recipient_entity_type === 'band') {
                      const { data: b } = await supabase
                        .from('bands')
                        .select('contact_email, owner_id, creator_id, user_id')
                        .eq('id', entId)
                        .maybeSingle();
                      sellerEmail = String(b?.contact_email || '').trim().toLowerCase();
                      const ownerUid = b?.owner_id || b?.creator_id || b?.user_id;
                      if (!sellerEmail && ownerUid) {
                        const { data: op } = await supabase
                          .from('profiles')
                          .select('email')
                          .eq('id', ownerUid)
                          .maybeSingle();
                        sellerEmail = String(op?.email || '').trim().toLowerCase();
                      }
                    } else if (lr.recipient_entity_type === 'label') {
                      const { data: l } = await supabase
                        .from('labels')
                        .select('contact_email, email, owner_id')
                        .eq('id', entId)
                        .maybeSingle();
                      sellerEmail = String(l?.contact_email || l?.email || '').trim().toLowerCase();
                      if (!sellerEmail && l?.owner_id) {
                        const { data: lp } = await supabase
                          .from('profiles')
                          .select('email')
                          .eq('id', l.owner_id)
                          .maybeSingle();
                        sellerEmail = String(lp?.email || '').trim().toLowerCase();
                      }
                    }
                    if (sellerEmail && sellerEmail !== buyerEmail) {
                      await sendSellerOrderAlertEmail({
                        to: sellerEmail,
                        sellerName: lr.recipient_name || undefined,
                        orderId,
                        amountCents: Number(lr.gross_cents) || amountTotal,
                        currency: resolvedCurrency,
                        buyerEmail: buyerEmail || undefined,
                        shippingAddress: stripeShippingAddress || existingOrder?.shipping_address,
                        itemSummary,
                      });
                    }
                  }
                }
              } catch (emailErr) {
                console.warn('[STRIPE WEBHOOK EMAIL WARN]:', emailErr);
              }
            })();
          }

          if (supabase && escrowId) {
            const { data: existingContract } = await supabase
              .from('creative_contracts_v1')
              .select('*')
              .eq('id', escrowId)
              .maybeSingle();

            if (
              existingContract &&
              existingContract.status !== 'escrow_funded' &&
              existingContract.status !== 'released'
            ) {
              await supabase
                .from('creative_contracts_v1')
                .update({
                  status: 'escrow_funded',
                  escrow_credited_amount:
                    (Number(existingContract.escrow_credited_amount) || 0) + amountTotal,
                  ...(paymentIntentId ? { payment_intent_id: paymentIntentId } : {}),
                  updated_at: new Date().toISOString(),
                })
                .eq('id', escrowId);
            }
          }
          break;
        }

        case 'invoice.paid': {
          const invoice = event.data.object as Stripe.Invoice;
          const customerId = invoice.customer as string;
          const firstLine: any = invoice.lines?.data?.[0];
          const priceId = String(firstLine?.pricing?.price_details?.price || firstLine?.price?.id || '');
          const metaTier = firstLine?.metadata?.tier || invoice.metadata?.tier;

          if (supabase && customerId) {
            let targetTier = metaTier || undefined;
            if (!targetTier && priceId) {
              const priceLower = priceId.toLowerCase();
              if (priceLower.includes('pro_plus') || priceLower.includes('pro-plus')) {
                targetTier = 'touring_pro_plus';
              } else if (priceLower.includes('touring_pro') || priceLower.includes('band_pro')) {
                targetTier = 'touring_pro';
              } else if (priceLower.includes('enterprise')) {
                targetTier = 'promoter_enterprise';
              } else if (priceLower.includes('power') || priceLower.includes('regional')) {
                targetTier = 'promoter_power';
              }
            }

            await syncProfileBillingColumns(supabase, 'stripe_customer_id', customerId, {
              subscriptionStatus: 'active',
              ...(targetTier
                ? { subscriptionTier: targetTier, subTier: normalizeAppSubTier(targetTier) }
                : {}),
            });

            void (async () => {
              try {
                let recipientEmail = String(invoice.customer_email || '').trim().toLowerCase();
                if (!recipientEmail) {
                  const { data: prof } = await supabase
                    .from('profiles')
                    .select('email')
                    .eq('stripe_customer_id', customerId)
                    .maybeSingle();
                  recipientEmail = String(prof?.email || '').trim().toLowerCase();
                }
                if (recipientEmail && Number(invoice.amount_paid) > 0) {
                  await sendInvoicePaidEmail({
                    to: recipientEmail,
                    invoiceId: invoice.id,
                    amountCents: Number(invoice.amount_paid) || 0,
                    currency: invoice.currency || 'usd',
                    planName: targetTier ? String(targetTier).replace(/_/g, ' ').toUpperCase() : undefined,
                    hostedInvoiceUrl: invoice.hosted_invoice_url,
                  });
                }
              } catch (invEmailErr) {
                console.warn('[INVOICE EMAIL WARN]:', invEmailErr);
              }
            })();
          }
          break;
        }

        case 'customer.subscription.deleted':
        case 'customer.subscription.updated': {
          const subscription = event.data.object as Stripe.Subscription;
          const customerId = subscription.customer as string;
          const status = subscription.status;

          console.log(`[STRIPE WEBHOOK] Subscription ${subscription.id} updated to status: ${status}`);

          if (supabase && customerId) {
            const isActiveSub = status === 'active' || status === 'trialing';
            const metaTier = subscription.metadata?.tier || subscription.metadata?.canonicalTier;
            await syncProfileBillingColumns(supabase, 'stripe_customer_id', customerId, {
              subscriptionStatus: status,
              ...(isActiveSub
                ? metaTier
                  ? { subscriptionTier: metaTier, subTier: normalizeAppSubTier(metaTier) }
                  : {}
                : { subscriptionTier: 'free', subTier: 'free_for_life' }),
            });
          }
          break;
        }

        case 'payment_intent.succeeded': {
          const paymentIntent = event.data.object as Stripe.PaymentIntent;
          const orderId = paymentIntent.metadata?.orderId;
          const escrowId =
            paymentIntent.metadata?.escrowId ||
            paymentIntent.metadata?.payoutContractId ||
            paymentIntent.metadata?.contractId;
          const amount = typeof paymentIntent.amount === 'number' ? paymentIntent.amount : 0;

          console.log(`[STRIPE WEBHOOK] PaymentIntent succeeded: ${paymentIntent.id}`);

          if (supabase && orderId) {
            const { data: existingOrder } = await supabase
              .from('orders')
              .select('*')
              .eq('id', orderId)
              .maybeSingle();

            if (existingOrder && existingOrder.status !== 'paid' && existingOrder.status !== 'completed') {
              await supabase
                .from('orders')
                .update({
                  status: 'paid',
                  credited_amount: (Number(existingOrder.credited_amount) || 0) + amount,
                  payment_intent_id: paymentIntent.id,
                  updated_at: new Date().toISOString(),
                })
                .eq('id', orderId);
            }

            try {
              const orderType =
                paymentIntent.metadata?.orderType ||
                paymentIntent.metadata?.order_type ||
                existingOrder?.order_type ||
                'cart';
              const isInstant = orderType === 'pos' || orderType === 'ticket' || orderType === 'ticket_resale';
              const unlocksAt = isInstant ? new Date().toISOString() : addSevenDaysIso();
              await supabase
                .from('payout_ledger_entries')
                .update({
                  payout_status: isInstant ? 'ready_for_payout' : 'clearing',
                  unlocks_at: unlocksAt,
                  stripe_payment_intent_id: paymentIntent.id,
                  updated_at: new Date().toISOString(),
                })
                .eq('order_id', orderId)
                .in('payout_status', ['pending_confirmation', 'pending_payment']);

              if (isInstant) {
                await executeTransfersForOrder(supabase, stripe, orderId, { onlyReady: true });
              }
            } catch {
              // Ignore ledger error on legacy schemas
            }
          }

          if (supabase && escrowId) {
            const { data: existingContract } = await supabase
              .from('creative_contracts_v1')
              .select('*')
              .eq('id', escrowId)
              .maybeSingle();

            if (
              existingContract &&
              existingContract.status !== 'escrow_funded' &&
              existingContract.status !== 'released'
            ) {
              await supabase
                .from('creative_contracts_v1')
                .update({
                  status: 'escrow_funded',
                  escrow_credited_amount:
                    (Number(existingContract.escrow_credited_amount) || 0) + amount,
                  payment_intent_id: paymentIntent.id,
                  updated_at: new Date().toISOString(),
                })
                .eq('id', escrowId);
            }
          }
          break;
        }

        case 'transfer.created': {
          const transfer = event.data.object as Stripe.Transfer;
          const ledgerEntryId = transfer.metadata?.ledgerEntryId;
          const orderId = transfer.metadata?.orderId;
          if (supabase) {
            if (ledgerEntryId) {
              await supabase
                .from('payout_ledger_entries')
                .update({
                  stripe_transfer_id: transfer.id,
                  payout_status: 'paid',
                  paid_at: new Date().toISOString(),
                  updated_at: new Date().toISOString(),
                })
                .eq('id', ledgerEntryId);
            } else if (orderId && transfer.destination) {
              await supabase
                .from('payout_ledger_entries')
                .update({
                  stripe_transfer_id: transfer.id,
                  payout_status: 'paid',
                  paid_at: new Date().toISOString(),
                  updated_at: new Date().toISOString(),
                })
                .eq('order_id', orderId)
                .eq('stripe_account_id', String(transfer.destination));
            }
          }
          break;
        }

        case 'payout.paid': {
          const payout = event.data.object as Stripe.Payout;
          const connectAccountId = (event as any).account as string | undefined;
          if (supabase && connectAccountId) {
            await supabase
              .from('payout_ledger_entries')
              .update({
                payout_status: 'paid',
                paid_at: new Date().toISOString(),
                updated_at: new Date().toISOString(),
              })
              .eq('stripe_account_id', connectAccountId)
              .eq('payout_status', 'ready_for_payout');
            console.log(`[STRIPE WEBHOOK] Payout ${payout.id} settled to Connect account ${connectAccountId}`);
            void (async () => {
              try {
                const { data: prof } = await supabase
                  .from('profiles')
                  .select('email, full_name, display_name')
                  .eq('stripe_account_id', connectAccountId)
                  .maybeSingle();
                const email = String(prof?.email || '').trim().toLowerCase();
                if (email) {
                  await sendPayoutSettledEmail({
                    to: email,
                    payoutId: payout.id,
                    amountCents: Number(payout.amount) || 0,
                    currency: payout.currency || 'usd',
                    recipientName: prof?.display_name || prof?.full_name || undefined,
                  });
                }
              } catch (payoutEmailErr) {
                console.warn('[PAYOUT EMAIL WARN]:', payoutEmailErr);
              }
            })();
          }
          break;
        }

        case 'charge.dispute.created': {
          const dispute = event.data.object as Stripe.Dispute;
          const paymentIntentId =
            typeof dispute.payment_intent === 'string'
              ? dispute.payment_intent
              : dispute.payment_intent?.id;
          if (supabase && paymentIntentId) {
            await supabase
              .from('orders')
              .update({
                status: 'disputed',
                updated_at: new Date().toISOString(),
              })
              .eq('payment_intent_id', paymentIntentId);

            await supabase
              .from('payout_ledger_entries')
              .update({
                payout_status: 'disputed',
                updated_at: new Date().toISOString(),
              })
              .eq('stripe_payment_intent_id', paymentIntentId);
          }
          break;
        }

        case 'charge.refunded': {
          const charge = event.data.object as Stripe.Charge;
          const paymentIntentId =
            typeof charge.payment_intent === 'string'
              ? charge.payment_intent
              : charge.payment_intent?.id;
          if (supabase && paymentIntentId) {
            await supabase
              .from('orders')
              .update({
                status: 'refunded',
                updated_at: new Date().toISOString(),
              })
              .eq('payment_intent_id', paymentIntentId);

            await supabase
              .from('payout_ledger_entries')
              .update({
                payout_status: 'refunded',
                updated_at: new Date().toISOString(),
              })
              .eq('stripe_payment_intent_id', paymentIntentId);

            void (async () => {
              try {
                const { data: ord } = await supabase
                  .from('orders')
                  .select('id, buyer_email, customer_email')
                  .eq('payment_intent_id', paymentIntentId)
                  .maybeSingle();
                const buyerEmail = String(
                  charge.billing_details?.email ||
                    charge.receipt_email ||
                    ord?.buyer_email ||
                    ord?.customer_email ||
                    ''
                )
                  .trim()
                  .toLowerCase();
                if (buyerEmail) {
                  await sendRefundConfirmationEmail({
                    to: buyerEmail,
                    chargeId: charge.id,
                    amountCents: Number(charge.amount_refunded || charge.amount) || 0,
                    currency: charge.currency || 'usd',
                    orderId: ord?.id || undefined,
                  });
                }
              } catch (refundEmailErr) {
                console.warn('[REFUND EMAIL WARN]:', refundEmailErr);
              }
            })();
          }
          break;
        }

        case 'payment_intent.payment_failed': {
          const paymentIntent = event.data.object as Stripe.PaymentIntent;
          const orderId = paymentIntent.metadata?.orderId;
          if (supabase && orderId) {
            await supabase
              .from('orders')
              .update({
                status: 'failed',
                updated_at: new Date().toISOString(),
              })
              .eq('id', orderId);
          }
          break;
        }

        case 'checkout.session.expired': {
          const session = event.data.object as Stripe.Checkout.Session;
          const orderId = session.metadata?.orderId;
          if (supabase && orderId) {
            await supabase
              .from('orders')
              .update({
                status: 'expired',
                updated_at: new Date().toISOString(),
              })
              .eq('id', orderId);
          }
          break;
        }

        default:
          console.log(`[STRIPE WEBHOOK] Unhandled event type ${event.type}`);
      }

      if (event.id) {
        processedWebhookEventIds.add(event.id);
        if (supabase) {
          try {
            await supabase.from('stripe_webhook_events').upsert(
              [
                {
                  event_id: event.id,
                  event_type: event.type,
                  livemode: Boolean(event.livemode),
                  payload: {
                    id: event.id,
                    type: event.type,
                    created: event.created,
                  },
                  processed_at: new Date().toISOString(),
                },
              ],
              { onConflict: 'event_id' }
            );
          } catch {
            // Non-blocking if table does not exist in mock or older DB
          }
        }
      }

      res.json({ received: true });
    } catch (err: any) {
      console.error(`[STRIPE WEBHOOK] Error processing event: ${err.message}`);
      res.status(500).json({ error: 'Webhook handler failed' });
    }
  }
);

// ============================================================
// STRIPE CONNECT ONBOARDING, ENTITY LINKING & STATUS
// ============================================================
async function handleCreateConnectAccount(req: express.Request, res: express.Response) {
  try {
    const stripe = await getStripeAsync();
    if (!stripe) {
      return res.status(503).json({
        error: 'Stripe is not configured on the server. Set STRIPE_SECRET_KEY to enable Connect onboarding.',
      });
    }

    const user = req.authUser!;
    const supabase = getSupabaseService();
    const rawBody = req.body || {};

    const entityType = normalizeEntityType(rawBody.entityType || rawBody.entity_type);
    const entityId = rawBody.entityId || rawBody.entity_id || rawBody.bandId || rawBody.labelId || (entityType === 'profile' ? user.id : undefined);
    const existingAccountId = rawBody.existingAccountId || rawBody.existing_account_id;
    const usePrimaryAccountId = rawBody.usePrimaryAccountId || rawBody.use_primary_account_id;

    // Verify ownership when attaching Connect account to an entity or profile
    if (entityType === 'profile') {
      const requestedProfileId = stripEntityPrefix(String(entityId || user.id));
      if (!user.isAdmin && requestedProfileId !== user.id) {
        return res.status(403).json({
          error: 'Forbidden: You can only configure Stripe Connect for your own profile.',
        });
      }
    } else if (entityId) {
      const isOwner = await assertBandOrEntityOwner(supabase, user, String(entityId));
      if (!isOwner && !user.isAdmin) {
        return res.status(403).json({
          error: 'Forbidden: You are not authorized to configure payouts for this entity.',
        });
      }
    }

    // 1-Click: Link existing primary user Stripe Connect account onto another role/entity
    if (usePrimaryAccountId && typeof usePrimaryAccountId === 'string') {
      if (!/^acct_[a-zA-Z0-9_]+$/.test(usePrimaryAccountId) || !isLiveConnectDestination(usePrimaryAccountId)) {
        return res.status(400).json({ error: 'Invalid primary Stripe Connect account ID.' });
      }
      if (!user.isAdmin) {
        const ownsAccount = await isStripeAccountOwnedByUser(supabase, user, usePrimaryAccountId);
        if (!ownsAccount) {
          return res.status(403).json({
            error: 'Forbidden: Primary Stripe Connect account is not verified on any entity you own.',
          });
        }
      }

      const acct = await stripe.accounts.retrieve(usePrimaryAccountId);
      await syncConnectAccountFieldsToDb(
        supabase,
        acct.id,
        {
          chargesEnabled: Boolean(acct.charges_enabled),
          payoutsEnabled: Boolean(acct.payouts_enabled),
          detailsSubmitted: Boolean(acct.details_submitted),
        },
        { entityType, entityId: entityId ? String(entityId) : user.id, userId: user.id }
      );

      return res.json({
        linkedPrimary: true,
        accountId: acct.id,
        entityType,
        entityId: entityId || user.id,
        chargesEnabled: Boolean(acct.charges_enabled),
        payoutsEnabled: Boolean(acct.payouts_enabled),
        detailsSubmitted: Boolean(acct.details_submitted),
      });
    }

    const safeOrigin = resolveSafeAppOrigin(req);
    let targetAccountId: string | undefined;
    if (typeof existingAccountId === 'string' && existingAccountId.trim()) {
      if (!/^acct_[a-zA-Z0-9_]+$/.test(existingAccountId) || !isLiveConnectDestination(existingAccountId)) {
        return res.status(400).json({ error: 'Invalid existing Stripe Connect account ID.' });
      }
      if (!user.isAdmin) {
        const ownsExisting = await isStripeAccountOwnedByUser(supabase, user, existingAccountId);
        if (!ownsExisting) {
          return res.status(403).json({
            error: 'Forbidden: You are not authorized to manage this Stripe Connect account.',
          });
        }
      }
      targetAccountId = existingAccountId;
    }

    if (!targetAccountId) {
      const normalizedCountry = normalizeStripeConnectCountry(rawBody.country);
      if (!normalizedCountry || !STRIPE_CONNECT_EXPRESS_SUPPORTED_COUNTRIES.has(normalizedCountry)) {
        return res.status(400).json({
          error: `Stripe Connect Express payouts are not currently supported for country "${String(
            rawBody.country || ''
          ).trim() || 'UNKNOWN'}". Please select a supported ISO-2 payout country (e.g. US, CA, GB, DE, FR, AU, JP, MX, IE, SE, NL) or use PayPal payouts.`,
        });
      }
      const country = normalizedCountry;
      const businessType =
        rawBody.businessType === 'company' || rawBody.business_type === 'company' || entityType === 'label'
          ? 'company'
          : 'individual';

      const account = await stripe.accounts.create({
        type: 'express',
        country,
        email: rawBody.email || user.email || undefined,
        business_type: businessType,
        capabilities: {
          card_payments: { requested: true },
          transfers: { requested: true },
        },
        metadata: {
          userId: user.id,
          email: user.email || '',
          entityType,
          entityId: entityId ? String(entityId) : user.id,
          entityName: String(rawBody.name || rawBody.entityName || '').slice(0, 120),
        },
      });
      targetAccountId = account.id;
    }

    // Persist immediately onto the target entity row
    await syncConnectAccountFieldsToDb(
      supabase,
      targetAccountId,
      {
        chargesEnabled: false,
        payoutsEnabled: false,
        detailsSubmitted: false,
      },
      { entityType, entityId: entityId ? String(entityId) : user.id, userId: user.id }
    );

    const defaultReturn = `${safeOrigin}/?stripe_connect=return&account_id=${encodeURIComponent(
      targetAccountId
    )}&entity_type=${encodeURIComponent(entityType)}&entity_id=${encodeURIComponent(
      String(entityId || user.id)
    )}`;
    const defaultRefresh = `${safeOrigin}/?stripe_connect=refresh&account_id=${encodeURIComponent(
      targetAccountId
    )}&entity_type=${encodeURIComponent(entityType)}&entity_id=${encodeURIComponent(
      String(entityId || user.id)
    )}`;

    const resolvedReturnUrl = resolveSafeRedirectUrl(
      rawBody.returnUrl || rawBody.return_url,
      safeOrigin,
      defaultReturn.replace(safeOrigin, '')
    );
    const resolvedRefreshUrl = resolveSafeRedirectUrl(
      rawBody.refreshUrl || rawBody.refresh_url,
      safeOrigin,
      defaultRefresh.replace(safeOrigin, '')
    );

    const accountLink = await stripe.accountLinks.create({
      account: targetAccountId,
      refresh_url: resolvedRefreshUrl,
      return_url: resolvedReturnUrl,
      type: 'account_onboarding',
    });

    res.json({
      url: accountLink.url,
      onboardingUrl: accountLink.url,
      accountId: targetAccountId,
      entityType,
      entityId: entityId || user.id,
    });
  } catch (e: any) {
    console.error('[STRIPE CONNECT CREATE ERROR]:', e);
    res.status(500).json({ error: e.message || 'Failed to initialize Stripe Connect account.' });
  }
}

paymentsRouter.post(
  '/api/stripe/connect/create-account',
  requireAuth,
  paymentLimiter,
  handleCreateConnectAccount
);

paymentsRouter.post(
  '/api/payments/create-connect-account',
  requireAuth,
  paymentLimiter,
  handleCreateConnectAccount
);

paymentsRouter.get(
  '/api/stripe/connect/account-status/:accountId',
  requireAuth,
  async (req, res) => {
    try {
      const accountId = String(req.params.accountId || '').trim();
      if (!accountId || !/^acct_[a-zA-Z0-9_]+$/.test(accountId)) {
        return res.status(400).json({ error: 'Invalid Stripe Connect account ID.' });
      }
      if (!isLiveConnectDestination(accountId)) {
        return res.status(400).json({
          error: 'Simulated or placeholder Connect account IDs are not valid. Please link a live Stripe Express account.',
        });
      }

      const stripe = await getStripeAsync();
      if (!stripe) {
        return res.status(503).json({ error: 'Stripe is not configured on the server.' });
      }

      const account = await stripe.accounts.retrieve(accountId);
      const chargesEnabled = Boolean(account.charges_enabled);
      const payoutsEnabled = Boolean(account.payouts_enabled);
      const detailsSubmitted = Boolean(account.details_submitted);

      const supabase = getSupabaseService();
      await syncConnectAccountFieldsToDb(supabase, accountId, {
        chargesEnabled,
        payoutsEnabled,
        detailsSubmitted,
      });

      res.json({
        connected: true,
        accountId: account.id,
        chargesEnabled,
        payoutsEnabled,
        detailsSubmitted,
        email: account.email || null,
        country: account.country || 'US',
        defaultCurrency: account.default_currency || 'usd',
      });
    } catch (e: any) {
      console.error('[STRIPE CONNECT STATUS ERROR]:', e);
      res.status(500).json({ error: e.message || 'Failed to verify Stripe Connect status.' });
    }
  }
);

paymentsRouter.get('/api/stripe/connect/entities', requireAuth, async (req, res) => {
  try {
    const user = req.authUser!;
    const supabase = getSupabaseService();
    const entities: Array<{
      entityType: ConnectEntityType;
      entityId: string;
      entityName: string;
      roleLabel: string;
      stripeAccountId?: string;
      chargesEnabled?: boolean;
      payoutsEnabled?: boolean;
      detailsSubmitted?: boolean;
    }> = [];

    if (!supabase) {
      return res.json({ entities });
    }

    const seen = new Set<string>();
    const addEntity = (item: (typeof entities)[number]) => {
      const key = `${item.entityType}:${item.entityId}`;
      if (seen.has(key)) return;
      seen.add(key);
      entities.push(item);
    };

    try {
      const { data: prof } = await supabase
        .from('profiles')
        .select('id, name, username, stripe_account_id, stripe_charges_enabled, stripe_payouts_enabled, stripe_details_submitted')
        .eq('id', user.id)
        .maybeSingle();

      addEntity({
        entityType: 'profile',
        entityId: user.id,
        entityName: prof?.name || prof?.username || user.email || 'Primary Profile',
        roleLabel: 'Primary User Profile',
        stripeAccountId: prof?.stripe_account_id || undefined,
        chargesEnabled: Boolean(prof?.stripe_charges_enabled),
        payoutsEnabled: Boolean(prof?.stripe_payouts_enabled),
        detailsSubmitted: Boolean(prof?.stripe_details_submitted),
      });
    } catch {
      // ignore
    }

    try {
      const { data: bands } = await supabase
        .from('bands')
        .select('id, name, stripe_account_id, stripe_charges_enabled, stripe_payouts_enabled, stripe_details_submitted')
        .or(`owner_id.eq.${user.id},created_by.eq.${user.id},user_id.eq.${user.id}`);

      if (Array.isArray(bands)) {
        for (const b of bands) {
          if (!b?.id) continue;
          addEntity({
            entityType: 'band',
            entityId: String(b.id),
            entityName: b.name || 'Band Profile',
            roleLabel: 'Band / Artist',
            stripeAccountId: b.stripe_account_id || undefined,
            chargesEnabled: Boolean(b.stripe_charges_enabled),
            payoutsEnabled: Boolean(b.stripe_payouts_enabled),
            detailsSubmitted: Boolean(b.stripe_details_submitted),
          });
        }
      }
    } catch {
      // ignore
    }

    const extraRoleTables: Array<{ type: ConnectEntityType; table: string; label: string }> = [
      { type: 'promoter', table: 'promoters', label: 'Promoter Agency' },
      { type: 'label', table: 'labels', label: 'Record Label' },
      { type: 'creative', table: 'creatives', label: 'Creative / Crew' },
    ];

    for (const cfg of extraRoleTables) {
      try {
        const { data: rows } = await supabase
          .from(cfg.table)
          .select('id, name, stripe_account_id, stripe_charges_enabled, stripe_payouts_enabled, stripe_details_submitted')
          .or(`owner_id.eq.${user.id},user_id.eq.${user.id},created_by.eq.${user.id},id.eq.${user.id}`);
        if (Array.isArray(rows)) {
          for (const row of rows) {
            if (!row?.id) continue;
            addEntity({
              entityType: cfg.type,
              entityId: String(row.id),
              entityName: row.name || cfg.label,
              roleLabel: cfg.label,
              stripeAccountId: row.stripe_account_id || undefined,
              chargesEnabled: Boolean(row.stripe_charges_enabled),
              payoutsEnabled: Boolean(row.stripe_payouts_enabled),
              detailsSubmitted: Boolean(row.stripe_details_submitted),
            });
          }
        }
      } catch {
        // ignore if table/column absent
      }
    }

    res.json({ entities });
  } catch (e: any) {
    res.status(500).json({ error: e.message || 'Failed to load payout entities.' });
  }
});

// ============================================================
// PAYOUT INTENTS, CONTRACT RELEASES & LEDGER DISBURSEMENT
// ============================================================
async function handleCreatePayoutIntent(req: express.Request, res: express.Response) {
  try {
    const {
      amount,
      currency = 'usd',
      connectAccountId,
      contractId,
      creativeId,
      bandId,
      projectTitle,
      sourceModule = 'creative_crew',
    } = req.body;
    const numericAmount = Number(amount);
    if (!Number.isFinite(numericAmount) || numericAmount <= 0 || numericAmount > 500000) {
      return res.status(400).json({ error: 'Invalid payout amount.' });
    }
    if (
      connectAccountId &&
      (typeof connectAccountId !== 'string' || !/^acct_[a-zA-Z0-9_]+$/.test(connectAccountId))
    ) {
      return res.status(400).json({ error: 'Invalid Stripe Connect account format.' });
    }

    const stripe = await getStripeAsync();
    if (!stripe) {
      return res.status(503).json({ error: 'Stripe is not configured on the server.' });
    }

    const safeCurrency = normalizeStripeCurrency(currency, 'usd');
    const minMinor = getStripeMinimumMinorUnits(safeCurrency);
    const amountInCents = Math.max(minMinor, toStripeMinorUnits(numericAmount, safeCurrency));
    const platformFeeCents = computePlatformFeeCents(amountInCents);
    const netPayoutCents = Math.max(0, amountInCents - platformFeeCents);
    const transferGroup = contractId ? `contract_${contractId}` : `payout_${Date.now()}`;

    const paymentIntent = await stripe.paymentIntents.create({
      amount: amountInCents,
      currency: safeCurrency,
      automatic_payment_methods: { enabled: true },
      transfer_group: transferGroup,
      description: `Nexus Core Protected Payout${projectTitle ? ` // ${String(projectTitle).slice(0, 80)}` : ''}`,
      metadata: {
        userId: req.authUser!.id,
        connectAccountId: connectAccountId ? String(connectAccountId) : '',
        contractId: contractId ? String(contractId) : '',
        payoutContractId: contractId ? String(contractId) : '',
        bandId: bandId ? String(bandId) : '',
        creativeId: creativeId ? String(creativeId) : '',
        sourceModule: String(sourceModule),
        platformFeeCents: String(platformFeeCents),
        netPayoutCents: String(netPayoutCents),
        currency: safeCurrency,
        type: 'protected_payout',
      },
    });

    const supabase = getSupabaseService();
    if (supabase) {
      try {
        await supabase.from('payout_ledger_entries').insert([
          {
            order_id: contractId ? String(contractId) : paymentIntent.id,
            transfer_group: transferGroup,
            stripe_payment_intent_id: paymentIntent.id,
            recipient_entity_type: creativeId ? 'creative' : 'profile',
            recipient_entity_id: String(creativeId || req.authUser!.id),
            recipient_name: String(projectTitle || 'Creative Contractor'),
            payer_user_id: req.authUser!.id,
            stripe_account_id: connectAccountId || null,
            source_module: String(sourceModule),
            direction: 'outgoing',
            payout_status: 'pending_confirmation',
            gross_cents: amountInCents,
            platform_fee_cents: platformFeeCents,
            net_cents: netPayoutCents,
            currency: safeCurrency,
            unlocks_at: addSevenDaysIso(),
          },
        ]);
      } catch {
        // Ignore if table not migrated yet
      }
    }

    res.json({
      clientSecret: paymentIntent.client_secret,
      paymentIntentId: paymentIntent.id,
      platformFeeCents,
      netPayoutCents,
    });
  } catch (e: any) {
    console.error('[PAYOUT INTENT ERROR]:', e);
    res.status(500).json({ error: e.message || 'Failed to create payout payment intent.' });
  }
}

paymentsRouter.post(
  '/api/payments/create-payout-intent',
  requireAuth,
  paymentLimiter,
  handleCreatePayoutIntent
);

paymentsRouter.post(
  '/api/payments/create-escrow-intent',
  requireAuth,
  paymentLimiter,
  handleCreatePayoutIntent
);

async function handleReleasePayout(req: express.Request, res: express.Response) {
  try {
    const rawContractId = req.body?.contractId ? String(req.body.contractId).trim() : '';
    const rawLedgerEntryId = req.body?.ledgerEntryId ? String(req.body.ledgerEntryId).trim() : '';

    if (!rawContractId && !rawLedgerEntryId) {
      return res.status(400).json({
        error: 'A valid contractId or ledgerEntryId is required to release a payout.',
      });
    }

    const supabase = getSupabaseService();
    if (!supabase) {
      return res.status(503).json({ error: 'Database unavailable.' });
    }

    const user = req.authUser!;
    const ownedIds = await getUserOwnedEntityIds(supabase, user);

    let contract: any = null;
    let ledgerEntry: any = null;

    if (rawContractId) {
      const { data: contractRow } = await supabase
        .from('creative_contracts_v1')
        .select('*')
        .eq('id', rawContractId)
        .maybeSingle();
      contract = contractRow || null;
    }

    if (rawLedgerEntryId) {
      const { data: ledgerRow } = await supabase
        .from('payout_ledger_entries')
        .select('*')
        .eq('id', rawLedgerEntryId)
        .maybeSingle();
      ledgerEntry = ledgerRow || null;
    } else if (rawContractId) {
      const { data: ledgerRow } = await supabase
        .from('payout_ledger_entries')
        .select('*')
        .eq('order_id', rawContractId)
        .maybeSingle();
      ledgerEntry = ledgerRow || null;
    }

    if (!contract && !ledgerEntry) {
      return res.status(404).json({
        error: 'Verified contract or payout ledger record not found.',
      });
    }

    // Only the paying client or an authenticated administrator may release a payout (never the payee alone)
    if (!user.isAdmin) {
      const payerMatchesLedger =
        ledgerEntry && String(ledgerEntry.payer_user_id || '') === user.id;
      const payerMatchesContract =
        contract &&
        hasAnyOwnershipMatch(user, ownedIds, [
          contract.client_id,
          contract.payer_id,
          contract.band_id,
        ]);

      if (!payerMatchesLedger && !payerMatchesContract) {
        return res.status(403).json({
          error: 'Forbidden: Only the paying client or an administrator can release this payout.',
        });
      }
    }

    if (ledgerEntry) {
      const status = String(ledgerEntry.payout_status || '').toLowerCase();
      if (status === 'paid') {
        return res.status(409).json({ error: 'This payout has already been released.' });
      }
      if (['pending_payment', 'disputed', 'refunded', 'cancelled'].includes(status)) {
        return res.status(409).json({
          error: `Payout cannot be released while status is "${ledgerEntry.payout_status}".`,
        });
      }
    }

    if (contract && String(contract.status || '').toLowerCase() === 'released') {
      return res.status(409).json({ error: 'This contract payout has already been released.' });
    }

    // Derive authoritative amount strictly from verified database records (never trust req.body.amount)
    let amountInCents = 0;
    let feeInCents = 0;
    let netPayoutCents = 0;

    if (ledgerEntry && Number(ledgerEntry.gross_cents) > 0) {
      amountInCents = Math.round(Number(ledgerEntry.gross_cents));
      feeInCents =
        Number(ledgerEntry.platform_fee_cents) >= 0
          ? Math.round(Number(ledgerEntry.platform_fee_cents))
          : computePlatformFeeCents(amountInCents);
      netPayoutCents =
        Number(ledgerEntry.net_cents) > 0
          ? Math.round(Number(ledgerEntry.net_cents))
          : Math.max(1, amountInCents - feeInCents);
    } else if (contract) {
      const rawCents = Number(contract.amount_cents ?? contract.total_cents);
      const rawDollars = Number(
        contract.agreed_price ?? contract.amount ?? contract.total_amount ?? contract.budget ?? contract.price
      );
      const contractCurrency = normalizeStripeCurrency(contract.currency || ledgerEntry?.currency, 'usd');
      amountInCents =
        Number.isFinite(rawCents) && rawCents > 0
          ? Math.round(rawCents)
          : Number.isFinite(rawDollars) && rawDollars > 0
            ? toStripeMinorUnits(rawDollars, contractCurrency)
            : 0;
      feeInCents = computePlatformFeeCents(amountInCents);
      netPayoutCents = Math.max(1, amountInCents - feeInCents);
    }

    const releaseCurrency = normalizeStripeCurrency(ledgerEntry?.currency || contract?.currency, 'usd');
    const releaseMinMinor = getStripeMinimumMinorUnits(releaseCurrency);
    if (amountInCents < releaseMinMinor || netPayoutCents < 1) {
      return res.status(400).json({
        error: 'Verified contract or ledger record does not contain a valid funded payout amount.',
      });
    }

    // Derive destination Stripe Connect account strictly from Postgres (never trust req.body.connectAccountId)
    let resolvedConnectId: string | undefined = isLiveConnectDestination(ledgerEntry?.stripe_account_id)
      ? ledgerEntry.stripe_account_id
      : undefined;

    if (!resolvedConnectId && ledgerEntry?.recipient_entity_id) {
      const resolved = await resolveEntityStripeAccount(supabase, {
        entityType: normalizeEntityType(ledgerEntry.recipient_entity_type),
        entityId: String(ledgerEntry.recipient_entity_id),
        sellerId: String(ledgerEntry.recipient_entity_id),
      });
      resolvedConnectId = resolved.stripeAccountId;
    }

    if (!resolvedConnectId && contract?.creative_id) {
      const resolvedCreative = await resolveEntityStripeAccount(supabase, {
        entityType: 'creative',
        entityId: String(contract.creative_id),
        sellerId: String(contract.creative_id),
      });
      resolvedConnectId = resolvedCreative.stripeAccountId;
    }

    if (!resolvedConnectId || !isLiveConnectDestination(resolvedConnectId)) {
      return res.status(400).json({
        error: 'Recipient must have a verified live Stripe Connect account linked before releasing funds.',
      });
    }

    const stripe = await getStripeAsync();
    if (!stripe) {
      return res.status(503).json({ error: 'Stripe is not configured on the server.' });
    }

    const contractPaymentIntentId =
      contract?.payment_intent_id || ledgerEntry?.stripe_payment_intent_id || '';
    const transferGroup =
      ledgerEntry?.transfer_group ||
      (rawContractId ? `contract_${rawContractId}` : `release_${ledgerEntry?.id || Date.now()}`);

    const transfer = await stripe.transfers.create({
      amount: netPayoutCents,
      currency: releaseCurrency,
      destination: resolvedConnectId,
      transfer_group: transferGroup,
      description: `Nexus Core Protected Payout Release${rawContractId ? ` (${rawContractId})` : ''}`,
      metadata: {
        releasedByUserId: user.id,
        contractId: rawContractId,
        ledgerEntryId: String(ledgerEntry?.id || rawLedgerEntryId || ''),
        platformFeeCents: String(feeInCents),
        grossCents: String(amountInCents),
        paymentIntentId: String(contractPaymentIntentId),
      },
    });

    const now = new Date().toISOString();
    if (rawContractId && contract) {
      await supabase
        .from('creative_contracts_v1')
        .update({
          status: 'released',
          updated_at: now,
        })
        .eq('id', rawContractId);
    }
    if (ledgerEntry?.id) {
      await supabase
        .from('payout_ledger_entries')
        .update({
          stripe_account_id: resolvedConnectId,
          stripe_transfer_id: transfer.id,
          payout_status: 'paid',
          confirmed_at: now,
          paid_at: now,
          updated_at: now,
        })
        .eq('id', String(ledgerEntry.id));
    }

    res.json({
      success: true,
      transferId: transfer.id,
      grossCents: amountInCents,
      platformFeeCents: feeInCents,
      netPayoutCents,
    });
  } catch (e: any) {
    console.error('[PAYOUT RELEASE ERROR]:', e);
    res.status(500).json({ error: e.message || 'Failed to execute Stripe payout transfer.' });
  }
}

paymentsRouter.post(
  '/api/payments/release-payout',
  requireAuth,
  paymentLimiter,
  handleReleasePayout
);

paymentsRouter.post(
  '/api/payments/release-escrow',
  requireAuth,
  paymentLimiter,
  handleReleasePayout
);

// ============================================================
// PAYOUT LEDGER QUERIES, CONFIRMATION & DISBURSEMENT
// ============================================================
paymentsRouter.get('/api/payments/ledger', requireAuth, async (req, res) => {
  try {
    const user = req.authUser!;
    const supabase = getSupabaseService();
    if (!supabase) {
      return res.json({ entries: [], summary: { pendingConfirmationCents: 0, clearingCents: 0, readyForPayoutCents: 0, paidToDateCents: 0 } });
    }

    const ownedIds = await getUserOwnedEntityIds(supabase, user);
    const entityIdFilter = req.query.entityId ? stripEntityPrefix(String(req.query.entityId)) : undefined;
    const directionFilter = String(req.query.direction || 'all').toLowerCase();
    const sourceFilter = String(req.query.sourceModule || 'all').toLowerCase();

    // Auto-unlock any clearing rows whose 7-day buffer has elapsed
    const nowIso = new Date().toISOString();
    try {
      const { data: clearingRows } = await supabase
        .from('payout_ledger_entries')
        .select('id, unlocks_at')
        .eq('payout_status', 'clearing');
      if (Array.isArray(clearingRows)) {
        const readyIds = clearingRows
          .filter((r) => r.unlocks_at && new Date(r.unlocks_at).getTime() <= Date.now())
          .map((r) => r.id);
        if (readyIds.length > 0) {
          await supabase
            .from('payout_ledger_entries')
            .update({ payout_status: 'ready_for_payout', updated_at: nowIso })
            .in('id', readyIds);
        }
      }
    } catch {
      // Ignore if unlocks_at check not supported
    }

    const { data: allRows, error } = await supabase
      .from('payout_ledger_entries')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(250);

    if (error) {
      return res.status(500).json({ error: error.message });
    }

    const visibleRows = (allRows || []).filter((row: any) => {
      if (user.isAdmin) return true;
      const isParticipant =
        row.payer_user_id === user.id ||
        hasAnyOwnershipMatch(user, ownedIds, [row.recipient_entity_id, row.label_id]);
      if (!isParticipant) return false;
      if (entityIdFilter) {
        return stripEntityPrefix(row.recipient_entity_id) === entityIdFilter || stripEntityPrefix(row.label_id) === entityIdFilter;
      }
      return true;
    });

    const filtered = visibleRows.filter((row: any) => {
      if (directionFilter === 'incoming' && row.payer_user_id === user.id && !hasAnyOwnershipMatch(user, ownedIds, [row.recipient_entity_id])) {
        return false;
      }
      if (directionFilter === 'outgoing' && row.payer_user_id !== user.id) {
        return false;
      }
      if (directionFilter === 'pending_confirmation' && row.payout_status !== 'pending_confirmation') {
        return false;
      }
      if (sourceFilter !== 'all' && String(row.source_module || '').toLowerCase() !== sourceFilter) {
        return false;
      }
      return true;
    });

    const summary = visibleRows.reduce(
      (acc, row: any) => {
        const net = Number(row.net_cents) || 0;
        if (row.payout_status === 'pending_confirmation') acc.pendingConfirmationCents += net;
        else if (row.payout_status === 'clearing') acc.clearingCents += net;
        else if (row.payout_status === 'ready_for_payout') acc.readyForPayoutCents += net;
        else if (row.payout_status === 'paid') acc.paidToDateCents += net;
        return acc;
      },
      { pendingConfirmationCents: 0, clearingCents: 0, readyForPayoutCents: 0, paidToDateCents: 0 }
    );

    res.json({ entries: filtered, summary });
  } catch (e: any) {
    res.status(500).json({ error: e.message || 'Failed to load payout ledger.' });
  }
});

paymentsRouter.post(
  '/api/payments/ledger/:id/confirm',
  requireAuth,
  apiMutationLimiter,
  async (req, res) => {
    try {
      const ledgerId = String(req.params.id || '');
      const user = req.authUser!;
      const supabase = getSupabaseService();
      if (!supabase) return res.status(503).json({ error: 'Database unavailable.' });

      const { data: entry } = await supabase
        .from('payout_ledger_entries')
        .select('*')
        .eq('id', ledgerId)
        .maybeSingle();

      if (!entry) {
        return res.status(404).json({ error: 'Payout ledger entry not found.' });
      }

      if (!user.isAdmin && String(entry.payer_user_id || '') !== user.id) {
        return res.status(403).json({
          error: 'Forbidden: Only the paying user or an administrator can confirm this payout entry.',
        });
      }

      const currentStatus = String(entry.payout_status || '').toLowerCase();
      if (!['pending_confirmation', 'clearing'].includes(currentStatus)) {
        return res.status(409).json({
          error: `Payout entry cannot be confirmed from status "${entry.payout_status}".`,
        });
      }

      const now = new Date();
      const unlocksAt = entry.unlocks_at && new Date(entry.unlocks_at) <= now
        ? entry.unlocks_at
        : addSevenDaysIso(now);
      const nextStatus = new Date(unlocksAt) <= now ? 'ready_for_payout' : 'clearing';

      const { data: updated, error } = await supabase
        .from('payout_ledger_entries')
        .update({
          payout_status: nextStatus,
          confirmed_at: now.toISOString(),
          unlocks_at: unlocksAt,
          updated_at: now.toISOString(),
        })
        .eq('id', ledgerId)
        .in('payout_status', ['pending_confirmation', 'clearing'])
        .select()
        .single();

      if (error) return res.status(500).json({ error: error.message });
      res.json({ success: true, entry: updated });
    } catch (e: any) {
      res.status(500).json({ error: e.message || 'Failed to confirm payout entry.' });
    }
  }
);

paymentsRouter.post(
  '/api/payments/disburse-ledger',
  requireAuth,
  paymentLimiter,
  async (req, res) => {
    try {
      const user = req.authUser!;
      const supabase = getSupabaseService();
      const stripe = await getStripeAsync();
      if (!supabase) return res.status(503).json({ error: 'Database unavailable.' });
      if (!stripe) return res.status(503).json({ error: 'Stripe is not configured on the server.' });

      const { ledgerIds, entityId, labelId } = req.body || {};
      const ownedIds = await getUserOwnedEntityIds(supabase, user);

      const { data: candidateRows, error } = await supabase
        .from('payout_ledger_entries')
        .select('*')
        .in('payout_status', ['ready_for_payout', 'clearing']);

      if (error) return res.status(500).json({ error: error.message });

      const nowMs = Date.now();
      const eligible = (candidateRows || []).filter((row: any) => {
        if (Array.isArray(ledgerIds) && ledgerIds.length > 0 && !ledgerIds.includes(row.id)) {
          return false;
        }
        if (entityId && stripEntityPrefix(row.recipient_entity_id) !== stripEntityPrefix(entityId)) {
          return false;
        }
        if (labelId && stripEntityPrefix(row.label_id) !== stripEntityPrefix(labelId)) {
          return false;
        }
        if (!user.isAdmin) {
          const isOwner = hasAnyOwnershipMatch(user, ownedIds, [row.recipient_entity_id, row.label_id]) || row.payer_user_id === user.id;
          if (!isOwner) return false;
        }
        if (row.payout_status === 'ready_for_payout') return true;
        return row.unlocks_at && new Date(row.unlocks_at).getTime() <= nowMs;
      });

      const transfers: Array<{ ledgerId: string; transferId: string; destination: string; amountCents: number }> = [];
      const skipped: Array<{ ledgerId: string; reason: string }> = [];

      for (const entry of eligible) {
        let dest = entry.stripe_account_id;
        if (!isLiveConnectDestination(dest)) {
          const resolved = await resolveEntityStripeAccount(supabase, {
            entityType: normalizeEntityType(entry.recipient_entity_type),
            entityId: entry.recipient_entity_id,
          });
          dest = resolved.stripeAccountId;
        }

        if (!isLiveConnectDestination(dest)) {
          skipped.push({ ledgerId: entry.id, reason: 'Recipient has no linked live Stripe Connect account.' });
          continue;
        }

        const netCents = Number(entry.net_cents) || 0;
        if (netCents < 1) {
          skipped.push({ ledgerId: entry.id, reason: 'Net payout amount is zero.' });
          continue;
        }

        try {
          const transfer = await stripe.transfers.create({
            amount: netCents,
            currency: String(entry.currency || 'usd').toLowerCase(),
            destination: dest,
            transfer_group: entry.transfer_group || `order_${entry.order_id}`,
            metadata: {
              ledgerEntryId: String(entry.id),
              orderId: String(entry.order_id || ''),
              disbursedByUserId: user.id,
            },
          });

          const nowIso = new Date().toISOString();
          await supabase
            .from('payout_ledger_entries')
            .update({
              stripe_account_id: dest,
              stripe_transfer_id: transfer.id,
              payout_status: 'paid',
              paid_at: nowIso,
              updated_at: nowIso,
            })
            .eq('id', entry.id);

          transfers.push({
            ledgerId: String(entry.id),
            transferId: transfer.id,
            destination: dest,
            amountCents: netCents,
          });
        } catch (err: any) {
          skipped.push({ ledgerId: entry.id, reason: err?.message || 'Stripe transfer failed.' });
        }
      }

      const totalNetCents = transfers.reduce((acc, t) => acc + t.amountCents, 0);
      res.json({
        success: true,
        disbursedCount: transfers.length,
        totalNetCents,
        transfers,
        skipped,
      });
    } catch (e: any) {
      res.status(500).json({ error: e.message || 'Failed to disburse payouts.' });
    }
  }
);

// ============================================================
// PAYMENT INTENTS & MULTI-SELLER CART CHECKOUT
// ============================================================
paymentsRouter.post(
  '/api/payments/create-payment-intent',
  requireAuth,
  paymentLimiter,
  async (req, res) => {
    try {
      const { amount, currency = 'usd', metadata = {}, itemId, productId, marketplaceItemId, sourceTable, quantity = 1 } = req.body;
      const stripe = await getStripeAsync();
      if (!stripe) {
        return res.status(503).json({ error: 'Stripe is not configured on the server.' });
      }

      const supabase = getSupabaseService();
      const lookupItemId = String(marketplaceItemId || itemId || productId || metadata?.itemId || metadata?.productId || '').trim();
      const safeQty = Math.min(50, Math.max(1, Math.round(Number(quantity) || 1)));

      let amountInCents = 0;
      let resolvedBandId = req.body?.bandId;
      let resolvedSellerId = req.body?.sellerId || metadata?.sellerId;
      let resolvedCurrency = await resolveDynamicCurrency(supabase, {
        requestedCurrency: currency,
        bandId: resolvedBandId ? String(resolvedBandId) : undefined,
        sellerId: resolvedSellerId ? String(resolvedSellerId) : undefined,
        showId: metadata?.showId ? String(metadata.showId) : undefined,
      });

      if (lookupItemId && supabase) {
        const catalogItem = await resolveAuthoritativeCatalogItem(supabase, {
          itemId: lookupItemId,
          sourceTable: typeof sourceTable === 'string' ? sourceTable : undefined,
          fallbackCurrency: resolvedCurrency,
        });
        if (!catalogItem.found) {
          return res.status(404).json({ error: 'Referenced catalog item not found.' });
        }
        if (catalogItem.sold) {
          return res.status(409).json({ error: 'This item has already been sold.' });
        }
        if (catalogItem.currency) {
          resolvedCurrency = catalogItem.currency;
        }
        const minMinor = getStripeMinimumMinorUnits(resolvedCurrency);
        amountInCents = (catalogItem.priceCents || minMinor) * safeQty + (catalogItem.shippingCents || 0);
        if (catalogItem.bandId) resolvedBandId = catalogItem.bandId;
        if (catalogItem.sellerId) resolvedSellerId = catalogItem.sellerId;
      } else {
        const numericAmount = Number(amount);
        if (!Number.isFinite(numericAmount) || numericAmount <= 0 || numericAmount > 50000000) {
          return res.status(400).json({ error: 'Invalid payment amount.' });
        }
        const minMinor = getStripeMinimumMinorUnits(resolvedCurrency);
        amountInCents = Math.max(minMinor, toStripeMinorUnits(numericAmount, resolvedCurrency));
      }

      const platformFeeCents = computePlatformFeeCents(amountInCents);
      const sellerNetCents = Math.max(0, amountInCents - platformFeeCents);

      // Resolve Stripe Connect account strictly from Postgres (never trust client-submitted stripeAccountId)
      const resolved = await resolveEntityStripeAccount(supabase, {
        entityType: normalizeEntityType(req.body?.payoutRoute?.entityType || req.body?.entityType),
        entityId: req.body?.payoutRoute?.entityId || req.body?.entityId,
        bandId: resolvedBandId,
        sellerId: resolvedSellerId,
        labelId: req.body?.labelId,
      });

      const recipientName = String(
        resolved.recipientName ||
          req.body?.payoutRoute?.entityName ||
          req.body?.recipientName ||
          req.body?.bandName ||
          'Independent Artist'
      );
      const payoutMethod = String(req.body?.payoutRoute?.preferredMethod || req.body?.payoutMethod || 'stripe');
      const payoutDestination = String(
        req.body?.payoutRoute?.destinationLabel ||
          req.body?.payoutDestination ||
          `${recipientName} (Stripe Connect)`
      );
      const orderId = String(metadata?.orderId || `ORD-${Date.now()}`);
      const transferGroup = `order_${orderId}`;

      const baseIntentParams: Stripe.PaymentIntentCreateParams = {
        amount: amountInCents,
        currency: resolvedCurrency,
        automatic_payment_methods: { enabled: true },
        transfer_group: transferGroup,
        metadata: {
          ...(metadata && typeof metadata === 'object' ? metadata : {}),
          orderId,
          userId: req.authUser!.id,
          app: 'Nexus-Core',
          recipientName: recipientName.slice(0, 120),
          payoutMethod: payoutMethod.slice(0, 50),
          payoutDestination: payoutDestination.slice(0, 200),
          sellerNetCents: String(sellerNetCents),
          platformFeeCents: String(platformFeeCents),
        },
      };

      let paymentIntent: Stripe.PaymentIntent;
      if (payoutMethod === 'stripe' && isLiveConnectDestination(resolved.stripeAccountId)) {
        try {
          paymentIntent = await stripe.paymentIntents.create({
            ...baseIntentParams,
            application_fee_amount: platformFeeCents,
            transfer_data: {
              destination: resolved.stripeAccountId!,
            },
          });
        } catch (connectErr: any) {
          console.warn(
            '[STRIPE CONNECT FALLBACK]: Destination transfer rejected, creating transfer_group intent:',
            connectErr?.message
          );
          paymentIntent = await stripe.paymentIntents.create(baseIntentParams);
        }
      } else {
        paymentIntent = await stripe.paymentIntents.create(baseIntentParams);
      }

      res.json({
        clientSecret: paymentIntent.client_secret,
        paymentIntentId: paymentIntent.id,
        orderId,
        transferGroup,
        payoutRouting: {
          recipientName,
          payoutMethod,
          payoutDestination,
          sellerNetCents,
          platformFeeCents,
        },
      });
    } catch (e: any) {
      console.error('[STRIPE PAYMENT INTENT ERROR]:', e);
      res.status(500).json({ error: e.message || 'Failed to create payment intent.' });
    }
  }
);

function sanitizeShippingAddressPayload(raw: any): Record<string, string> | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const fieldLimits: Record<string, number> = {
    name: 120,
    street: 200,
    line1: 200,
    line2: 200,
    city: 100,
    state: 60,
    zip: 30,
    postal_code: 30,
    country: 40,
    phone: 40,
    email: 160,
    pickupMode: 40,
    showTitle: 160,
    venue: 160,
  };
  const out: Record<string, string> = {};
  for (const [key, maxLen] of Object.entries(fieldLimits)) {
    const val = raw[key];
    if (typeof val === 'string') {
      const trimmed = val.trim().slice(0, maxLen);
      if (trimmed) out[key] = trimmed;
    }
  }
  if (out.street && !out.line1) out.line1 = out.street;
  if (out.line1 && !out.street) out.street = out.line1;
  if (out.zip && !out.postal_code) out.postal_code = out.zip;
  if (out.postal_code && !out.zip) out.zip = out.postal_code;
  return Object.keys(out).length > 0 ? out : null;
}

paymentsRouter.post(
  '/api/payments/create-cart-checkout',
  optionalAuth,
  paymentLimiter,
  async (req, res) => {
    try {
      const {
        cartItems = [],
        customerEmail,
        stripeCustomerId,
        orderType = 'cart',
        shippingCost = 0,
        taxAmount = 0,
        discountAmount = 0,
        promoCode,
        shippingAddress,
        successUrl,
        cancelUrl,
        currency: requestedCartCurrency,
      } = req.body;

      const userId = req.authUser?.id || null;
      const cleanCustomerEmail = typeof customerEmail === 'string' ? customerEmail.trim() : '';
      if (!req.authUser && (!cleanCustomerEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanCustomerEmail))) {
        return res.status(400).json({ error: 'Please provide a valid contact email address for guest checkout.' });
      }

      const cleanShippingAddress = sanitizeShippingAddressPayload(shippingAddress);
      if (!Array.isArray(cartItems) || cartItems.length === 0) {
        return res.status(400).json({ error: 'Cart is empty.' });
      }

      const stripe = await getStripeAsync();
      const safeOrigin = resolveSafeAppOrigin(req);
      if (!stripe) {
        return res.status(503).json({ error: 'Stripe is not configured on the server.' });
      }

      const supabase = getSupabaseService();
      const orderId = `ORD-${Date.now()}-${Math.random().toString(36).substring(2, 6).toUpperCase()}`;
      const transferGroup = `order_${orderId}`;

      const rawCleanItems = cartItems.slice(0, 50);
      const marketplaceItemIds: string[] = [];
      let inferredClosetShipping = 0;

      // Authoritatively validate & hydrate Profile Closet, Inventory, and Release items from Postgres
      const cleanItems: any[] = [];
      for (const rawItem of rawCleanItems) {
        const isClosetItem =
          rawItem?.sourceTable === 'user_marketplace_items' ||
          rawItem?.source_table === 'user_marketplace_items' ||
          Boolean(rawItem?.marketplaceItemId || rawItem?.marketplace_item_id);
        const closetId = String(
          rawItem?.marketplaceItemId || rawItem?.marketplace_item_id || (isClosetItem ? rawItem?.id || rawItem?.productId : '')
        ).trim();

        if (isClosetItem && closetId && supabase) {
          const { data: closetRow } = await supabase
            .from('user_marketplace_items')
            .select('*')
            .eq('id', closetId)
            .maybeSingle();

          if (closetRow) {
            if (closetRow.is_sold === true || String(closetRow.status || '').toLowerCase() === 'sold') {
              return res.status(409).json({
                error: `"${closetRow.title || rawItem.name || 'Item'}" has already been sold.`,
              });
            }
            if (userId && String(closetRow.seller_id || '') === userId) {
              return res.status(400).json({
                error: 'You cannot purchase your own Profile Closet listing.',
              });
            }
            marketplaceItemIds.push(String(closetRow.id));
            const isLocalOnly =
              String(closetRow.shipping_scope || '').toLowerCase().includes('local') ||
              String(rawItem?.fulfillmentMode || '').toLowerCase() === 'local_pickup';
            const rowShipping = isLocalOnly ? 0 : Math.max(0, Number(closetRow.shipping_price) || 0);
            inferredClosetShipping += rowShipping;

            cleanItems.push({
              ...rawItem,
              id: String(closetRow.id),
              marketplaceItemId: String(closetRow.id),
              sourceTable: 'user_marketplace_items',
              title: closetRow.title || rawItem.title || rawItem.name,
              name: closetRow.title || rawItem.name || rawItem.title,
              price: Number(closetRow.price) >= 0 ? Number(closetRow.price) : 0,
              currency: closetRow.currency || rawItem.currency,
              shippingPrice: rowShipping,
              shippingScope: closetRow.shipping_scope || rawItem.shippingScope,
              sellerId: String(closetRow.seller_id),
              sellerName: closetRow.seller_name || rawItem.sellerName || rawItem.bandName || 'Closet Seller',
              selectedSize: rawItem.selectedSize || rawItem.size || closetRow.size || undefined,
              image: closetRow.image_url || rawItem.image || rawItem.thumbnail,
              quantity: 1,
            });
            continue;
          }
          // Fallback if row not yet synced in test stub
          marketplaceItemIds.push(closetId);
        }

        const itemLookupId = String(rawItem?.productId || rawItem?.id || '').trim();
        const shouldLookupCatalog =
          !isClosetItem &&
          Boolean(itemLookupId) &&
          !itemLookupId.startsWith('mock_') &&
          !itemLookupId.startsWith('m_') &&
          Boolean(supabase);
        if (shouldLookupCatalog && supabase) {
          const rawVariantId = String(rawItem?.variantId || rawItem?.variant_id || '').trim().toLowerCase();
          const rawFormatLabel = String(rawItem?.selectedSize || rawItem?.size || '').trim().toLowerCase();
          const detectedFormatKey: 'vinyl' | 'cd' | 'cassette' | 'digital' | null =
            rawFormatLabel.includes('vinyl') || rawFormatLabel.includes('12"') || rawFormatLabel.includes('7"') || /\blp\b/.test(rawFormatLabel)
              ? 'vinyl'
              : rawFormatLabel.includes('cd') || rawFormatLabel.includes('digipak') || rawFormatLabel.includes('compact disc')
              ? 'cd'
              : rawFormatLabel.includes('cassette') || rawFormatLabel.includes('tape')
              ? 'cassette'
              : rawFormatLabel.includes('digital') || rawFormatLabel.includes('mp3') || rawFormatLabel.includes('wav') || rawFormatLabel.includes('flac')
              ? 'digital'
              : null;

          const resolveServerFormatPrice = (
            baseDbPrice: number | null,
            formatsObj: any,
            variantsArr?: any[]
          ): number => {
            if (Array.isArray(variantsArr) && variantsArr.length > 0) {
              const enabledVars = variantsArr.filter((v: any) => v && v.enabled !== false);
              const matchById = rawVariantId
                ? enabledVars.find((v: any) => String(v?.id || '').trim().toLowerCase() === rawVariantId)
                : undefined;
              const matchByLabel = rawFormatLabel
                ? enabledVars.find((v: any) => {
                    const fmt = String(v?.format || v?.size || '').trim();
                    const lbl = String(v?.label || '').trim();
                    const combo = lbl && lbl.toLowerCase() !== fmt.toLowerCase() ? `${fmt} · ${lbl}`.toLowerCase() : fmt.toLowerCase();
                    return (
                      combo === rawFormatLabel ||
                      fmt.toLowerCase() === rawFormatLabel ||
                      (lbl && lbl.toLowerCase() === rawFormatLabel) ||
                      String(v?.size || '').trim().toLowerCase() === rawFormatLabel
                    );
                  })
                : undefined;
              const matchByFormatKey =
                !matchById && !matchByLabel && detectedFormatKey
                  ? enabledVars.find((v: any) =>
                      String(v?.format || v?.size || '').trim().toLowerCase().includes(detectedFormatKey)
                    )
                  : undefined;
              const matchedVar = matchById || matchByLabel || matchByFormatKey;
              const varPrice = Number(matchedVar?.price);
              if (Number.isFinite(varPrice) && varPrice >= 0) {
                return varPrice;
              }
            }
            if (detectedFormatKey && formatsObj && typeof formatsObj === 'object') {
              const explicitFmt = Number(formatsObj?.[detectedFormatKey]?.price);
              if (Number.isFinite(explicitFmt) && explicitFmt >= 0) {
                return explicitFmt;
              }
            }
            if (detectedFormatKey === 'cd') {
              if (baseDbPrice !== null) {
                return baseDbPrice >= 20 ? 15 : Math.max(10, Math.round(baseDbPrice * 0.6));
              }
              return 15;
            }
            if (detectedFormatKey === 'cassette') {
              if (baseDbPrice !== null) {
                return baseDbPrice >= 20 ? 12 : Math.max(8, Math.round(baseDbPrice * 0.48));
              }
              return 12;
            }
            if (detectedFormatKey === 'digital') {
              return baseDbPrice !== null ? Math.min(baseDbPrice, 10) : 10;
            }
            if (baseDbPrice !== null) return baseDbPrice;
            const rawPriceNum = Number(rawItem?.price);
            return Number.isFinite(rawPriceNum) && rawPriceNum >= 0 ? rawPriceNum : 0;
          };

          try {
            let invRes: { data: any; error: any } = await supabase
              .from('inventory')
              .select('id, name, price, currency, band_id, image_url, item_type, variants')
              .eq('id', itemLookupId)
              .maybeSingle();
            if (invRes.error) {
              invRes = await supabase
                .from('inventory')
                .select('id, name, price, band_id, image_url, item_type, variants')
                .eq('id', itemLookupId)
                .maybeSingle();
            }
            const invRow = invRes.data;
            if (invRow) {
              const rawInvPrice = Number(invRow.price);
              const validInvBase =
                invRow.price !== null && invRow.price !== undefined && Number.isFinite(rawInvPrice) && rawInvPrice >= 0
                  ? rawInvPrice
                  : null;
              const invTypeStr = String((invRow as any).item_type || '').toLowerCase();
              const isMediaInventory =
                invTypeStr.includes('vinyl') ||
                invTypeStr.includes('cd') ||
                invTypeStr.includes('cassette') ||
                invTypeStr.includes('tape') ||
                invTypeStr.includes('digital') ||
                invTypeStr.includes('split') ||
                invTypeStr.includes('single') ||
                invTypeStr.includes('ep') ||
                rawFormatLabel.includes('digipak') ||
                rawFormatLabel.includes('cassette tape') ||
                rawFormatLabel.includes('vinyl lp') ||
                rawFormatLabel.includes('digital');
              const parsedVariants = Array.isArray((invRow as any).variants) ? (invRow as any).variants : undefined;
              const finalInvPrice =
                isMediaInventory || (parsedVariants && parsedVariants.some((v: any) => v?.price !== undefined))
                  ? resolveServerFormatPrice(validInvBase, null, parsedVariants)
                  : validInvBase ?? (Number.isFinite(Number(rawItem.price)) ? Math.max(0, Number(rawItem.price)) : 0);

              cleanItems.push({
                ...rawItem,
                id: String(invRow.id),
                name: invRow.name || rawItem.name,
                price: finalInvPrice,
                currency: invRow.currency || rawItem.currency,
                bandId: invRow.band_id || rawItem.bandId || rawItem.band_id,
                image: invRow.image_url || rawItem.image || rawItem.thumbnail,
              });
              continue;
            }

            let relRes: { data: any; error: any } = await supabase
              .from('releases')
              .select('id, title, band_id, cover_url, cover_image, formats, variants, price')
              .eq('id', itemLookupId)
              .maybeSingle();
            if (relRes.error) {
              relRes = await supabase
                .from('releases')
                .select('id, title, band_id, cover_url, cover_image, formats')
                .eq('id', itemLookupId)
                .maybeSingle();
            }
            const relRow = relRes.data;
            if (relRow) {
              let parsedFormats: any = (relRow as any).formats;
              if (typeof parsedFormats === 'string') {
                try {
                  parsedFormats = JSON.parse(parsedFormats);
                } catch {
                  parsedFormats = null;
                }
              }
              let parsedRelVariants: any[] | undefined = Array.isArray((relRow as any).variants)
                ? (relRow as any).variants
                : undefined;
              if (!parsedRelVariants && typeof (relRow as any).variants === 'string') {
                try {
                  const p = JSON.parse((relRow as any).variants);
                  if (Array.isArray(p)) parsedRelVariants = p;
                } catch {
                  parsedRelVariants = undefined;
                }
              }
              if (!parsedRelVariants && Array.isArray(parsedFormats?.meta?.variants)) {
                parsedRelVariants = parsedFormats.meta.variants;
              }
              const metaRetailPrice = Number(
                (relRow as any).price ?? parsedFormats?.meta?.retailPrice ?? parsedFormats?.vinyl?.price
              );
              const validRelBase =
                Number.isFinite(metaRetailPrice) && metaRetailPrice >= 0
                  ? metaRetailPrice
                  : null;
              const finalRelPrice = resolveServerFormatPrice(validRelBase, parsedFormats, parsedRelVariants);
              cleanItems.push({
                ...rawItem,
                id: String(relRow.id),
                name: relRow.title || rawItem.name,
                price: finalRelPrice,
                bandId: relRow.band_id || rawItem.bandId || rawItem.band_id,
                image: relRow.cover_url || relRow.cover_image || rawItem.image || rawItem.thumbnail,
              });
              continue;
            }
          } catch {
            // fallback cleanly to request item if table lookup is mocked/unavailable
          }
        }

        cleanItems.push(rawItem);
      }

      const firstItemCurrency = cleanItems.find((i: any) => i?.currency)?.currency;
      const cartCurrency = await resolveDynamicCurrency(supabase, {
        requestedCurrency: requestedCartCurrency || req.body?.metadata?.currency,
        itemCurrency: firstItemCurrency,
        bandId: cleanItems[0]?.bandId || cleanItems[0]?.band_id || req.body?.bandId,
        sellerId: cleanItems[0]?.sellerId || cleanItems[0]?.seller_id || req.body?.sellerId,
        showId: req.body?.showId || cleanItems[0]?.showId || req.body?.metadata?.showId,
      });
      const cartMinMinor = getStripeMinimumMinorUnits(cartCurrency);

      const resolveCleanItemPrice = (item: any) => {
        const parsed = Number(item?.price);
        if (!Number.isFinite(parsed) || parsed < 0) return 0;
        return Math.min(50000000, parsed);
      };

      const rawGoodsMinorBeforePromo = cleanItems.reduce((sum: number, item: any) => {
        const unitMinor = toStripeMinorUnits(resolveCleanItemPrice(item), cartCurrency);
        const qty = Math.min(100, Math.max(1, Number(item.quantity) || 1));
        return sum + unitMinor * qty;
      }, 0);
      const requestedDiscountMinor = Math.max(0, toStripeMinorUnits(Number(discountAmount) || 0, cartCurrency));
      const appliedDiscountMinor = Math.min(rawGoodsMinorBeforePromo, requestedDiscountMinor);
      const discountRatio =
        rawGoodsMinorBeforePromo > 0 && appliedDiscountMinor > 0
          ? Math.max(0, (rawGoodsMinorBeforePromo - appliedDiscountMinor) / rawGoodsMinorBeforePromo)
          : 1;

      const lineItems: Stripe.Checkout.SessionCreateParams.LineItem[] = cleanItems.map((item: any) => {
        const itemPrice = resolveCleanItemPrice(item);
        const rawUnitMinor = toStripeMinorUnits(itemPrice, cartCurrency);
        const unitAmountCents =
          rawUnitMinor === 0
            ? 0
            : Math.round(rawUnitMinor * discountRatio);
        const qty = Math.min(100, Math.max(1, Number(item.quantity) || 1));
        const itemTitle = String(item.title || item.name || 'Nexus Core Item').slice(0, 120);
        const itemSubtitle = [
          item.sourceTable === 'user_marketplace_items'
            ? item.sellerName || 'Scene Exchange Closet'
            : item.bandName || item.band,
          item.selectedSize || item.size ? `Size: ${item.selectedSize || item.size}` : null,
          item.type === 'ticket'
            ? 'Digital Event Pass'
            : item.sourceTable === 'user_marketplace_items'
            ? 'Scene Exchange (Protected Payout)'
            : 'Official Merch',
        ]
          .filter(Boolean)
          .join(' • ');

        const validImages =
          item.image && typeof item.image === 'string' && item.image.startsWith('https://')
            ? [item.image]
            : undefined;

        return {
          price_data: {
            currency: cartCurrency,
            product_data: {
              name: itemTitle,
              description: itemSubtitle || 'Nexus Core Official Order',
              images: validImages,
            },
            unit_amount: unitAmountCents,
          },
          quantity: qty,
        };
      });

      const requestedShipping = Number(shippingCost);
      const effectiveShipping =
        Number.isFinite(requestedShipping) && requestedShipping > 0
          ? requestedShipping
          : inferredClosetShipping;
      const cleanShipping = Math.min(500000, Math.max(0, effectiveShipping || 0));
      const cleanShippingMinor = toStripeMinorUnits(cleanShipping, cartCurrency);
      if (cleanShipping > 0) {
        lineItems.push({
          price_data: {
            currency: cartCurrency,
            product_data: {
              name: 'Standard Shipping & Handling',
              description: 'Tracked Merchandise Fulfillment',
            },
            unit_amount: cleanShippingMinor,
          },
          quantity: 1,
        });
      }

      const cleanTax = Math.min(5000000, Math.max(0, Number(taxAmount) || 0));
      const cleanTaxMinor = toStripeMinorUnits(cleanTax, cartCurrency);
      if (cleanTax > 0) {
        lineItems.push({
          price_data: {
            currency: cartCurrency,
            product_data: {
              name: 'Estimated Taxes & Service Fees',
              description: 'Platform Processing & Local Tax',
            },
            unit_amount: cleanTaxMinor,
          },
          quantity: 1,
        });
      }

      // Group goods by recipient (band / seller / label) for Separate Charges & Transfers
      type SellerSplitGroup = {
        groupKey: string;
        bandId?: string;
        sellerId?: string;
        labelId?: string;
        recipientName: string;
        grossCents: number;
        shippingCreditCents: number;
        isClosetP2P: boolean;
        explicitStripeId?: string;
        itemSummaries: Array<{ id?: string; name: string; quantity: number; price: number; sourceTable?: string }>;
      };
      const sellerGroups = new Map<string, SellerSplitGroup>();

      for (const item of cleanItems) {
        const itemPrice = resolveCleanItemPrice(item);
        const rawUnitMinor = toStripeMinorUnits(itemPrice, cartCurrency);
        const unitAmountCents =
          rawUnitMinor === 0
            ? 0
            : Math.round(rawUnitMinor * discountRatio);
        const qty = Math.min(100, Math.max(1, Number(item.quantity) || 1));
        const lineCents = unitAmountCents * qty;
        const isClosetItem = item.sourceTable === 'user_marketplace_items';
        const itemShippingCents = Math.max(0, toStripeMinorUnits(Number(item.shippingPrice ?? item.shipping_price) || 0, cartCurrency));

        const bandId = isClosetItem ? undefined : item.bandId || item.band_id || req.body?.bandId || req.body?.payoutRoute?.entityId;
        const sellerId = item.sellerId || item.seller_id || req.body?.sellerId;
        const labelId = isClosetItem ? undefined : item.labelId || item.label_id || req.body?.labelId;
        const recipientName = String(
          (isClosetItem ? item.sellerName : null) ||
            item.bandName ||
            item.band ||
            item.sellerName ||
            req.body?.bandName ||
            req.body?.sellerName ||
            req.body?.payoutRoute?.entityName ||
            'Independent Artist'
        );
        const groupKey = bandId
          ? `band:${stripEntityPrefix(bandId)}`
          : sellerId
          ? `profile:${stripEntityPrefix(sellerId)}`
          : `name:${recipientName.toLowerCase().trim()}`;

        const summaryEntry = {
          id: item.marketplaceItemId || item.id || item.productId,
          name: String(item.title || item.name || 'Item').slice(0, 120),
          quantity: qty,
          price: itemPrice,
          ...(isClosetItem ? { sourceTable: 'user_marketplace_items' } : {}),
        };

        const existing = sellerGroups.get(groupKey);
        if (existing) {
          existing.grossCents += lineCents;
          existing.shippingCreditCents += itemShippingCents;
          existing.isClosetP2P = existing.isClosetP2P || isClosetItem;
          existing.itemSummaries.push(summaryEntry);
        } else {
          sellerGroups.set(groupKey, {
            groupKey,
            bandId: bandId ? stripEntityPrefix(bandId) : undefined,
            sellerId: sellerId ? stripEntityPrefix(sellerId) : undefined,
            labelId: labelId ? stripEntityPrefix(labelId) : undefined,
            recipientName,
            grossCents: lineCents,
            shippingCreditCents: itemShippingCents,
            isClosetP2P: isClosetItem,
            explicitStripeId:
              item.stripeAccountId ||
              (sellerGroups.size === 0 ? req.body?.stripeAccountId || req.body?.payoutRoute?.stripeAccountId : undefined),
            itemSummaries: [summaryEntry],
          });
        }
      }

      const ledgerEntriesToInsert: Array<Record<string, any>> = [];
      let totalGoodsCents = 0;
      let totalFeeCents = 0;

      for (const grp of sellerGroups.values()) {
        totalGoodsCents += grp.grossCents;
        const groupFeeCents = computePlatformFeeCents(grp.grossCents);
        const groupNetCents = Math.max(0, grp.grossCents - groupFeeCents);
        totalFeeCents += groupFeeCents;

        const resolvedRecipient = await resolveEntityStripeAccount(supabase, {
          bandId: grp.bandId,
          sellerId: grp.sellerId,
          labelId: grp.labelId,
          explicitStripeId: grp.explicitStripeId,
        });

        // Check label revenue splits when labelId or bandId has a split record
        let splitApplied = false;
        if (supabase && (grp.labelId || grp.bandId)) {
          try {
            const splitQuery = grp.labelId
              ? supabase.from('asset_revenue_splits').select('*').eq('label_id', grp.labelId).limit(1)
              : supabase.from('asset_revenue_splits').select('*').eq('band_id', grp.bandId!).limit(1);
            const { data: splitRows } = await splitQuery;
            const splitRow = Array.isArray(splitRows) ? splitRows[0] : null;
            if (splitRow && Number(splitRow.split_percentage) > 0 && Number(splitRow.split_percentage) < 100) {
              const primaryPct = Number(splitRow.split_percentage) / 100;
              const primaryNetCents = Math.round(groupNetCents * primaryPct);
              const secondaryNetCents = Math.max(0, groupNetCents - primaryNetCents);

              if (primaryNetCents > 0) {
                ledgerEntriesToInsert.push({
                  order_id: orderId,
                  transfer_group: transferGroup,
                  recipient_entity_type: resolvedRecipient.entityType,
                  recipient_entity_id: resolvedRecipient.entityId || grp.bandId || grp.sellerId || userId || 'guest',
                  recipient_name: resolvedRecipient.recipientName || grp.recipientName,
                  payer_user_id: userId || 'guest',
                  label_id: grp.labelId || splitRow.label_id || null,
                  stripe_account_id: resolvedRecipient.stripeAccountId || null,
                  source_module: orderType === 'ticket' ? 'ticketing' : 'distro_shop',
                  direction: 'incoming',
                  payout_status: 'pending_confirmation',
                  gross_cents: Math.round(grp.grossCents * primaryPct),
                  platform_fee_cents: Math.round(groupFeeCents * primaryPct),
                  net_cents: primaryNetCents,
                  currency: cartCurrency,
                  unlocks_at: addSevenDaysIso(),
                });
              }

              if (secondaryNetCents > 0) {
                const secondaryAccount =
                  splitRow.recipient_stripe_account_id ||
                  (grp.labelId
                    ? (await resolveEntityStripeAccount(supabase, { entityType: 'label', labelId: grp.labelId })).stripeAccountId
                    : undefined);
                ledgerEntriesToInsert.push({
                  order_id: orderId,
                  transfer_group: transferGroup,
                  recipient_entity_type: 'label',
                  recipient_entity_id: splitRow.label_id || grp.labelId || splitRow.recipient_email || 'label_split',
                  recipient_name: splitRow.recipient_email || 'Label Split Partner',
                  payer_user_id: userId || 'guest',
                  label_id: splitRow.label_id || grp.labelId || null,
                  stripe_account_id: secondaryAccount || null,
                  source_module: 'label_splits',
                  direction: 'incoming',
                  payout_status: 'pending_confirmation',
                  gross_cents: grp.grossCents - Math.round(grp.grossCents * primaryPct),
                  platform_fee_cents: groupFeeCents - Math.round(groupFeeCents * primaryPct),
                  net_cents: secondaryNetCents,
                  currency: cartCurrency,
                  unlocks_at: addSevenDaysIso(),
                });
              }
              splitApplied = true;
            }
          } catch {
            // Fallback to single recipient ledger entry
          }
        }

        if (!splitApplied) {
          ledgerEntriesToInsert.push({
            order_id: orderId,
            transfer_group: transferGroup,
            recipient_entity_type: grp.isClosetP2P ? 'profile' : resolvedRecipient.entityType,
            recipient_entity_id: resolvedRecipient.entityId || grp.sellerId || grp.bandId || userId || 'guest',
            recipient_name: resolvedRecipient.recipientName || grp.recipientName,
            payer_user_id: userId || 'guest',
            label_id: grp.labelId || null,
            stripe_account_id: resolvedRecipient.stripeAccountId || null,
            source_module:
              orderType === 'ticket' ? 'ticketing' : grp.isClosetP2P ? 'CLOSET_P2P' : 'distro_shop',
            direction: 'incoming',
            payout_status: 'pending_confirmation',
            gross_cents: grp.grossCents,
            platform_fee_cents: groupFeeCents,
            shipping_credit_cents: grp.shippingCreditCents || (sellerGroups.size === 1 ? cleanShippingMinor : 0),
            net_cents: groupNetCents,
            currency: cartCurrency,
            items: grp.itemSummaries,
            unlocks_at: addSevenDaysIso(),
          });
        }
      }

      const sellerNetCents = Math.max(0, totalGoodsCents - totalFeeCents);
      const hasPhysicalMerch = cleanItems.some((item: any) => item.type !== 'ticket');

      const primaryTicketItem = cleanItems.find((item: any) => item.type === 'ticket') || cleanItems[0];
      const resolvedShowId = String(
        req.body.showId || primaryTicketItem?.showId || req.body.metadata?.showId || ''
      ).trim();
      const resolvedAffiliateRef = String(
        req.body.affiliateRef || req.body.metadata?.affiliateRef || ''
      )
        .trim()
        .replace(/^@/, '')
        .replace(/[^a-zA-Z0-9._-]/g, '');
      const ticketQtyTotal = cleanItems
        .filter((item: any) => item.type === 'ticket' || orderType === 'ticket')
        .reduce((sum: number, item: any) => sum + Math.min(20, Math.max(1, Number(item.quantity) || 1)), 0);
      const faceValueCents = primaryTicketItem
        ? Math.max(cartMinMinor, toStripeMinorUnits(resolveCleanItemPrice(primaryTicketItem) || 25, cartCurrency))
        : toStripeMinorUnits(25, cartCurrency);
      const serializedClosetIds = marketplaceItemIds.join(',').slice(0, 480);

      const finalTotalCents = totalGoodsCents + cleanShippingMinor + cleanTaxMinor;
      const verifiedEmail = req.authUser?.email || cleanCustomerEmail || undefined;

      // Support $0 promo / complimentary checkout cleanly without invoking Stripe for zero-amount charge
      if (finalTotalCents === 0) {
        if (supabase) {
          try {
            await supabase.from('orders').upsert(
              [
                {
                  id: orderId,
                  user_id: userId,
                  buyer_id: userId,
                  buyer_email: verifiedEmail || null,
                  order_type: String(orderType),
                  status: 'paid',
                  credited_amount: 0,
                  amount_cents: 0,
                  total_cents: 0,
                  platform_fee_cents: 0,
                  seller_net_cents: 0,
                  currency: cartCurrency,
                  transfer_group: transferGroup,
                  ...(cleanShippingAddress ? { shipping_address: cleanShippingAddress } : {}),
                  metadata: {
                    itemCount: cleanItems.length,
                    promoCode: promoCode || null,
                    guestCheckout: !userId,
                    bandId: req.body.bandId || primaryTicketItem?.bandId || null,
                  },
                },
              ],
              { onConflict: 'id' }
            );
          } catch (dbErr) {
            console.warn('[CART FREE ORDER DB PERSIST WARN]:', dbErr);
          }
        }
        return res.json({ freeOrder: true, orderId, transferGroup });
      }

      const sessionParams: Stripe.Checkout.SessionCreateParams = {
        line_items: lineItems,
        mode: 'payment',
        client_reference_id: userId || undefined,
        payment_intent_data: {
          transfer_group: transferGroup,
          metadata: {
            orderId,
            userId: userId || 'guest',
            orderType: String(orderType),
            transferGroup,
            currency: cartCurrency,
            ...(promoCode ? { promoCode: String(promoCode).slice(0, 40) } : {}),
            ...(serializedClosetIds ? { marketplaceItemIds: serializedClosetIds } : {}),
            ...(resolvedShowId ? { showId: resolvedShowId } : {}),
            ...(resolvedAffiliateRef ? { affiliateRef: resolvedAffiliateRef } : {}),
          },
        },
        metadata: {
          ...(req.body.metadata && typeof req.body.metadata === 'object' ? req.body.metadata : {}),
          orderId,
          userId: userId || '',
          orderType: String(orderType),
          transferGroup,
          currency: cartCurrency,
          itemCount: String(cleanItems.length),
          splitCount: String(ledgerEntriesToInsert.length),
          sellerNetCents: String(sellerNetCents),
          platformFeeCents: String(totalFeeCents),
          shippingCents: String(cleanShippingMinor),
          ...(promoCode ? { promoCode: String(promoCode).slice(0, 40) } : {}),
          ...(serializedClosetIds ? { marketplaceItemIds: serializedClosetIds } : {}),
          ...(resolvedShowId ? { showId: resolvedShowId } : {}),
          ...(resolvedAffiliateRef ? { affiliateRef: resolvedAffiliateRef } : {}),
          ...(ticketQtyTotal > 0 ? { ticketQty: String(ticketQtyTotal), faceValueCents: String(faceValueCents) } : {}),
          ...(req.body.bandId ? { bandId: String(req.body.bandId) } : {}),
          ...(req.body.promoterId ? { promoterId: String(req.body.promoterId) } : {}),
          app: 'Nexus-Core',
        },
        success_url: resolveSafeRedirectUrl(
          successUrl,
          safeOrigin,
          `/?checkout_success=1&order_id=${encodeURIComponent(orderId)}&order_type=${encodeURIComponent(String(orderType))}&session_id={CHECKOUT_SESSION_ID}`
        ),
        cancel_url: resolveSafeRedirectUrl(cancelUrl, safeOrigin, `/?checkout_canceled=1`),
      };

      if (hasPhysicalMerch) {
        sessionParams.shipping_address_collection = {
          allowed_countries: STRIPE_SHIPPING_ALLOWED_COUNTRIES,
        };
      }

      if (stripeCustomerId && typeof stripeCustomerId === 'string' && stripeCustomerId.startsWith('cus_')) {
        sessionParams.customer = stripeCustomerId;
      } else if (verifiedEmail) {
        sessionParams.customer_email = verifiedEmail;
      }

      const session = await stripe.checkout.sessions.create(sessionParams);

      if (supabase) {
        try {
          await supabase.from('orders').upsert(
            [
              {
                id: orderId,
                user_id: userId,
                buyer_id: userId,
                buyer_email: verifiedEmail || null,
                order_type: String(orderType),
                status: 'pending',
                credited_amount: 0,
                amount_cents: finalTotalCents,
                total_cents: finalTotalCents,
                platform_fee_cents: totalFeeCents,
                seller_net_cents: sellerNetCents,
                currency: cartCurrency,
                stripe_session_id: session.id,
                transfer_group: transferGroup,
                ...(cleanShippingAddress ? { shipping_address: cleanShippingAddress } : {}),
                metadata: {
                  itemCount: cleanItems.length,
                  splitCount: ledgerEntriesToInsert.length,
                  shippingCents: cleanShippingMinor,
                  currency: cartCurrency,
                  ...(marketplaceItemIds.length > 0 ? { marketplaceItemIds } : {}),
                  ...(resolvedShowId ? { showId: resolvedShowId } : {}),
                  ...(resolvedAffiliateRef ? { affiliateRef: resolvedAffiliateRef } : {}),
                  ...(ticketQtyTotal > 0 ? { ticketQty: ticketQtyTotal, faceValueCents } : {}),
                  showTitle: req.body.metadata?.showTitle || primaryTicketItem?.name || null,
                  showDate: req.body.metadata?.showDate || null,
                  venueName: req.body.metadata?.venueName || req.body.metadata?.venue || null,
                  city: req.body.metadata?.city || null,
                  bandId: req.body.bandId || primaryTicketItem?.bandId || null,
                  promoterId: req.body.promoterId || null,
                },
              },
            ],
            { onConflict: 'id' }
          );
          if (ledgerEntriesToInsert.length > 0) {
            await supabase.from('payout_ledger_entries').insert(ledgerEntriesToInsert);
          }
        } catch (dbErr) {
          console.warn('[CART CHECKOUT DB PERSIST WARN]:', dbErr);
        }
      }

      res.json({
        url: session.url,
        sessionId: session.id,
        orderId,
        transferGroup,
        splits: ledgerEntriesToInsert.map((entry) => ({
          recipientName: entry.recipient_name,
          grossCents: entry.gross_cents,
          platformFeeCents: entry.platform_fee_cents,
          netCents: entry.net_cents,
          stripeAccountId: entry.stripe_account_id,
        })),
        payoutRouting: {
          sellerNetCents,
          platformFeeCents: totalFeeCents,
          transferGroup,
        },
      });
    } catch (e: any) {
      console.error('[STRIPE CART CHECKOUT ERROR]:', e);
      res.status(500).json({ error: e.message || 'Failed to create cart checkout session.' });
    }
  }
);

// ============================================================
// SUBSCRIPTION & PASS BILLING CHECKOUT (AUTHORITATIVE SERVER CATALOG)
// ============================================================
paymentsRouter.post(
  '/api/payments/create-billing-checkout',
  requireAuth,
  paymentLimiter,
  async (req, res) => {
    try {
      const {
        tierId,
        tier,
        billingCycle,
        interval,
        role = 'band',
        customerEmail,
        stripeCustomerId,
        metadata = {},
        successUrl,
        cancelUrl,
      } = req.body;

      const requestedKey = String(tierId || tier || '').trim().toLowerCase();
      const catalogEntry = BILLING_PLAN_CATALOG[requestedKey];

      if (!catalogEntry) {
        return res.status(400).json({
          error: `Invalid or unrecognized subscription tier: "${requestedKey || 'missing'}".`,
        });
      }

      const userId = req.authUser!.id;
      const stripe = await getStripeAsync();
      const safeOrigin = resolveSafeAppOrigin(req);

      if (!stripe) {
        return res.status(503).json({
          error: 'Stripe billing is not configured on the server. Set STRIPE_SECRET_KEY to checkout.',
        });
      }

      const rawCycle = String(billingCycle || interval || 'monthly').toLowerCase();
      const isAnnual = rawCycle === 'yearly' || rawCycle === 'annual' || rawCycle === 'year';
      const isSubscription = catalogEntry.mode === 'subscription';

      const configuredPriceId = isSubscription
        ? isAnnual
          ? catalogEntry.envPriceAnnual && process.env[catalogEntry.envPriceAnnual]
          : catalogEntry.envPriceMonthly && process.env[catalogEntry.envPriceMonthly]
        : catalogEntry.envPriceOneTime && process.env[catalogEntry.envPriceOneTime];

      let lineItem: Stripe.Checkout.SessionCreateParams.LineItem;

      if (configuredPriceId && configuredPriceId.startsWith('price_')) {
        lineItem = {
          price: configuredPriceId,
          quantity: 1,
        };
      } else {
        const billingCurrency = normalizeStripeCurrency(req.body?.currency || metadata?.currency, 'usd');
        const baseAmountUsd =
          (isSubscription && isAnnual && catalogEntry.annualTotalCents
            ? catalogEntry.annualTotalCents
            : catalogEntry.monthlyCents) / 100;
        const unitAmountCents = isZeroDecimalCurrency(billingCurrency)
          ? Math.max(getStripeMinimumMinorUnits(billingCurrency), Math.round(baseAmountUsd * 150))
          : isSubscription && isAnnual && catalogEntry.annualTotalCents
            ? catalogEntry.annualTotalCents
            : catalogEntry.monthlyCents;

        lineItem = {
          price_data: {
            currency: billingCurrency,
            product_data: {
              name: catalogEntry.tierName,
              description: isSubscription
                ? `Nexus Core // ${catalogEntry.tierName} (${isAnnual ? 'Annual' : 'Monthly'} Subscription)`
                : `Nexus Core // ${catalogEntry.tierName}`,
            },
            unit_amount: unitAmountCents,
            ...(isSubscription
              ? {
                  recurring: {
                    interval: isAnnual ? 'year' : 'month',
                  },
                }
              : {}),
          },
          quantity: 1,
        };
      }

      const sessionParams: Stripe.Checkout.SessionCreateParams = {
        payment_method_types: ['card'],
        line_items: [lineItem],
        mode: isSubscription ? 'subscription' : 'payment',
        client_reference_id: userId,
        metadata: {
          ...(metadata && typeof metadata === 'object' ? metadata : {}),
          userId,
          role: String(role || 'band'),
          tier: catalogEntry.canonicalTier,
          canonicalTier: catalogEntry.canonicalTier,
          tierName: catalogEntry.tierName,
          billingCycle: isAnnual ? 'yearly' : 'monthly',
          ...(catalogEntry.isFoundingRate ? { foundingRate: 'true' } : {}),
          app: 'Nexus-Core',
        },
        success_url: resolveSafeRedirectUrl(
          successUrl,
          safeOrigin,
          `/?billing_success=1&tier=${encodeURIComponent(catalogEntry.canonicalTier)}&session_id={CHECKOUT_SESSION_ID}`
        ),
        cancel_url: resolveSafeRedirectUrl(
          cancelUrl,
          safeOrigin,
          `/?billing_canceled=1&tier=${encodeURIComponent(catalogEntry.canonicalTier)}`
        ),
      };

      const verifiedEmail = req.authUser!.email || customerEmail;
      if (stripeCustomerId && typeof stripeCustomerId === 'string' && stripeCustomerId.startsWith('cus_')) {
        sessionParams.customer = stripeCustomerId;
      } else if (verifiedEmail) {
        sessionParams.customer_email = verifiedEmail;
      }

      const session = await stripe.checkout.sessions.create(sessionParams);
      res.json({
        url: session.url,
        sessionId: session.id,
        tier: catalogEntry.canonicalTier,
        billingCycle: isAnnual ? 'yearly' : 'monthly',
      });
    } catch (e: any) {
      console.error('[STRIPE BILLING CHECKOUT ERROR]:', e);
      res.status(500).json({ error: e.message || 'Failed to create billing checkout session.' });
    }
  }
);

// 2b. Stripe Billing Customer Portal Session (Manage payment method, invoices, upgrades & cancellation)
paymentsRouter.post(
  '/api/stripe/customer-portal',
  requireAuth,
  paymentLimiter,
  async (req, res) => {
    try {
      const userId = req.authUser!.id;
      const userEmail = req.authUser!.email;
      const stripe = await getStripeAsync();
      const supabase = getSupabaseService();
      const safeOrigin = resolveSafeAppOrigin(req);

      if (!stripe) {
        return res.status(503).json({
          code: 'stripe_unconfigured',
          error: 'Stripe billing portal is not configured on the server.',
        });
      }

      let customerId: string | null = null;
      if (supabase) {
        const { data: profileRow } = await supabase
          .from('profiles')
          .select('id, email, stripe_customer_id, creative_metadata, promoter_metadata')
          .eq('id', userId)
          .maybeSingle();

        const rawDbCustomer =
          profileRow?.stripe_customer_id ||
          profileRow?.creative_metadata?.stripe_customer_id ||
          profileRow?.promoter_metadata?.stripe_customer_id ||
          null;
        if (typeof rawDbCustomer === 'string' && rawDbCustomer.startsWith('cus_')) {
          customerId = rawDbCustomer;
        }
      }

      // Fallback: look up Stripe customer by verified auth email only (never trust arbitrary client customer IDs)
      if (!customerId && userEmail && stripe.customers?.list) {
        try {
          const existing = await stripe.customers.list({ email: userEmail, limit: 1 });
          const matched = existing?.data?.[0];
          if (matched?.id && matched.id.startsWith('cus_')) {
            customerId = matched.id;
            if (supabase) {
              await syncProfileBillingColumns(supabase, 'id', userId, {
                stripeCustomerId: customerId,
              });
            }
          }
        } catch (lookupErr) {
          console.warn('[STRIPE PORTAL CUSTOMER LOOKUP WARN]:', lookupErr);
        }
      }

      if (!customerId) {
        return res.status(404).json({
          code: 'no_stripe_customer',
          error: 'No Stripe billing customer is linked to this account yet.',
        });
      }

      const returnUrl = resolveSafeRedirectUrl(
        req.body?.returnUrl,
        safeOrigin,
        `${safeOrigin}/`
      );

      const portalSession = await stripe.billingPortal.sessions.create({
        customer: customerId,
        return_url: returnUrl,
      });

      return res.json({
        url: portalSession.url,
        customerId,
      });
    } catch (e: any) {
      console.error('[STRIPE CUSTOMER PORTAL ERROR]:', e);
      return res.status(500).json({
        error: e.message || 'Failed to open Stripe billing portal.',
      });
    }
  }
);

// 2c. Direct Authenticated Subscription Cancellation (used when Billing Portal is unavailable or unlinked)
paymentsRouter.post(
  '/api/stripe/cancel-subscription',
  requireAuth,
  paymentLimiter,
  async (req, res) => {
    try {
      const userId = req.authUser!.id;
      const stripe = await getStripeAsync();
      const supabase = getSupabaseService();

      let stripeSubscriptionId: string | null = null;
      if (supabase) {
        const { data: profileRow } = await supabase
          .from('profiles')
          .select('id, stripe_subscription_id, stripe_customer_id')
          .eq('id', userId)
          .maybeSingle();

        if (
          typeof profileRow?.stripe_subscription_id === 'string' &&
          profileRow.stripe_subscription_id.startsWith('sub_')
        ) {
          stripeSubscriptionId = profileRow.stripe_subscription_id;
        }
      }

      let stripeCanceled = false;
      if (stripe && stripeSubscriptionId) {
        try {
          await stripe.subscriptions.cancel(stripeSubscriptionId);
          stripeCanceled = true;
        } catch (cancelErr: any) {
          // If already canceled in Stripe, proceed to sync local DB state cleanly
          const msg = String(cancelErr?.message || '').toLowerCase();
          if (!msg.includes('no such subscription') && !msg.includes('already canceled')) {
            throw cancelErr;
          }
        }
      }

      if (supabase) {
        await syncProfileBillingColumns(supabase, 'id', userId, {
          subscriptionTier: 'free',
          subTier: 'free_for_life',
          subscriptionStatus: 'canceled',
          stripeSubscriptionId: null,
        });
      }

      return res.json({
        canceled: true,
        stripeCanceled,
        sub_tier: 'free_for_life',
        subscription_tier: 'free',
        subscription_status: 'canceled',
      });
    } catch (e: any) {
      console.error('[STRIPE CANCEL SUBSCRIPTION ERROR]:', e);
      return res.status(500).json({
        error: e.message || 'Failed to cancel subscription.',
      });
    }
  }
);

// 2d. Verify & Sync Completed Billing Checkout Session on Return (prevents URL spoofing & unlocks immediately)
paymentsRouter.post(
  '/api/stripe/sync-billing-session',
  requireAuth,
  paymentLimiter,
  async (req, res) => {
    try {
      const userId = req.authUser!.id;
      const sessionId = typeof req.body?.sessionId === 'string' ? req.body.sessionId.trim() : '';
      if (!sessionId || !sessionId.startsWith('cs_')) {
        return res.status(400).json({ error: 'Valid Stripe checkout sessionId is required.' });
      }

      const stripe = await getStripeAsync();
      const supabase = getSupabaseService();
      if (!stripe) {
        return res.status(503).json({ error: 'Stripe billing is not configured on the server.' });
      }

      const session = await stripe.checkout.sessions.retrieve(sessionId);
      const sessionOwner = session.client_reference_id || session.metadata?.userId;
      if (sessionOwner && String(sessionOwner) !== String(userId)) {
        return res.status(403).json({ error: 'Checkout session does not belong to the authenticated user.' });
      }

      const isPaidOrComplete =
        session.payment_status === 'paid' ||
        session.payment_status === 'no_payment_required' ||
        session.status === 'complete';
      if (!isPaidOrComplete) {
        return res.status(409).json({ error: 'Checkout session is not completed yet.' });
      }

      const rawTier =
        session.metadata?.canonicalTier ||
        session.metadata?.tier ||
        (typeof req.body?.tier === 'string' ? req.body.tier : '');
      const canonicalSubTier = normalizeAppSubTier(rawTier);
      const customerId = typeof session.customer === 'string' ? session.customer : undefined;
      const subscriptionId = typeof session.subscription === 'string' ? session.subscription : undefined;

      if (supabase && canonicalSubTier) {
        await syncProfileBillingColumns(supabase, 'id', userId, {
          subscriptionTier: canonicalSubTier,
          subTier: canonicalSubTier,
          ...(customerId ? { stripeCustomerId: customerId } : {}),
          ...(subscriptionId ? { stripeSubscriptionId: subscriptionId } : {}),
          subscriptionStatus: 'active',
        });
      }

      return res.json({
        synced: true,
        sub_tier: canonicalSubTier || null,
        subscription_tier: canonicalSubTier || null,
        subscription_status: 'active',
        stripe_customer_id: customerId || null,
        stripe_subscription_id: subscriptionId || null,
      });
    } catch (e: any) {
      console.error('[STRIPE SYNC BILLING SESSION ERROR]:', e);
      return res.status(500).json({
        error: e.message || 'Failed to verify billing checkout session.',
      });
    }
  }
);

// 2e. Gift Membership Promo Codes — Admin Create / List / Revoke & Authenticated User Redemption
paymentsRouter.get('/api/billing/promo-codes', requireAdmin, (_req, res) => {
  try {
    const codes = readPromoCodesFromStore();
    return res.json({ codes });
  } catch (e: any) {
    console.error('[PROMO CODES LIST ERROR]:', e);
    return res.status(500).json({ error: 'Failed to load promo codes.' });
  }
});

paymentsRouter.post(
  '/api/billing/promo-codes',
  requireAdmin,
  apiMutationLimiter,
  (req, res) => {
    try {
      const { tier, durationPreset, maxUses, customCode, note } = req.body || {};
      const createdBy = req.authUser?.email || req.authUser?.id || 'admin';
      const { record, error } = createPromoCodeRecord({
        tier,
        durationPreset,
        maxUses,
        customCode,
        note,
        createdBy,
      });
      if (error || !record) {
        return res.status(400).json({ error: error || 'Unable to create promo code.' });
      }
      return res.status(201).json({ promoCode: record });
    } catch (e: any) {
      console.error('[PROMO CODE CREATE ERROR]:', e);
      return res.status(500).json({ error: 'Failed to create promo code.' });
    }
  }
);

paymentsRouter.delete(
  '/api/billing/promo-codes/:code',
  requireAdmin,
  apiMutationLimiter,
  (req, res) => {
    try {
      const { revoked, record, error } = revokePromoCodeRecord(String(req.params.code || ''));
      if (!revoked) {
        return res.status(404).json({ error: error || 'Promo code not found.' });
      }
      return res.json({ revoked: true, promoCode: record });
    } catch (e: any) {
      console.error('[PROMO CODE REVOKE ERROR]:', e);
      return res.status(500).json({ error: 'Failed to revoke promo code.' });
    }
  }
);

paymentsRouter.post(
  '/api/billing/promo-codes/redeem',
  requireAuth,
  paymentLimiter,
  async (req, res) => {
    try {
      const userId = req.authUser!.id;
      const userEmail = req.authUser!.email || null;
      const rawCode = typeof req.body?.code === 'string' ? req.body.code : '';
      const supabase = getSupabaseService();

      let existingBandMeta: Record<string, any> = {};
      if (supabase) {
        try {
          const { data: profileRow } = await supabase
            .from('profiles')
            .select('id, band_metadata')
            .eq('id', userId)
            .maybeSingle();
          if (profileRow?.band_metadata && typeof profileRow.band_metadata === 'object') {
            existingBandMeta = profileRow.band_metadata;
          }
        } catch {
          // Non-fatal: continue with empty band_metadata
        }
      }

      const result = redeemPromoCodeForUser({
        code: rawCode,
        userId,
        userEmail,
        existingPromoGrant: existingBandMeta?.promo_grant || null,
      });

      if (result.error || !result.grant) {
        return res.status(result.statusCode || 400).json({
          error: result.error || 'Unable to redeem promo code.',
        });
      }

      const { grant, durationLabel } = result;
      const mergedBandMetadata = {
        ...existingBandMeta,
        promo_grant: grant,
      };

      if (supabase) {
        await syncProfileBillingColumns(supabase, 'id', userId, {
          subscriptionTier: grant.tier,
          subTier: grant.tier,
          subscriptionStatus: 'active',
        });

        try {
          await supabase
            .from('profiles')
            .update({
              band_metadata: mergedBandMetadata,
              updated_at: new Date().toISOString(),
            })
            .eq('id', userId);
        } catch (metaErr) {
          console.warn('[PROMO CODE METADATA SYNC WARN]:', metaErr);
        }
      }

      return res.json({
        redeemed: true,
        sub_tier: grant.tier,
        subscription_tier: grant.tier,
        subscription_status: 'active',
        promo_grant: grant,
        band_metadata: mergedBandMetadata,
        durationLabel,
      });
    } catch (e: any) {
      console.error('[PROMO CODE REDEEM ERROR]:', e);
      return res.status(500).json({
        error: e.message || 'Failed to redeem promo code.',
      });
    }
  }
);

paymentsRouter.post('/api/checkout/create-intent', requireAuth, paymentLimiter, async (req, res) => {
  try {
    const {
      amount,
      currency = 'usd',
      bandName,
      bandId,
      sellerId,
      itemId,
      productId,
      itemsCount,
      shippingDetails,
      quantity = 1,
    } = req.body;

    const stripe = await getStripeAsync();
    if (!stripe) {
      return res.status(503).json({ error: 'Stripe is not configured on the server.' });
    }

    const supabase = getSupabaseService();
    const lookupItemId = String(itemId || productId || '').trim();
    const safeQty = Math.min(50, Math.max(1, Math.round(Number(quantity || itemsCount) || 1)));

    let amountInCents = 0;
    let resolvedBandId = bandId;
    let resolvedSellerId = sellerId;
    let resolvedCurrency = await resolveDynamicCurrency(supabase, {
      requestedCurrency: currency,
      bandId: resolvedBandId ? String(resolvedBandId) : undefined,
      sellerId: resolvedSellerId ? String(resolvedSellerId) : undefined,
    });

    if (lookupItemId && supabase) {
      const catalogItem = await resolveAuthoritativeCatalogItem(supabase, {
        itemId: lookupItemId,
        fallbackCurrency: resolvedCurrency,
      });
      if (!catalogItem.found) {
        return res.status(404).json({ error: 'Catalog item not found.' });
      }
      if (catalogItem.sold) {
        return res.status(409).json({ error: 'This item has already been sold.' });
      }
      if (catalogItem.currency) {
        resolvedCurrency = catalogItem.currency;
      }
      const minMinor = getStripeMinimumMinorUnits(resolvedCurrency);
      amountInCents = (catalogItem.priceCents || minMinor) * safeQty + (catalogItem.shippingCents || 0);
      if (catalogItem.bandId) resolvedBandId = catalogItem.bandId;
      if (catalogItem.sellerId) resolvedSellerId = catalogItem.sellerId;
    } else {
      const numericAmount = Number(amount);
      if (!Number.isFinite(numericAmount) || numericAmount <= 0 || numericAmount > 50000000) {
        return res.status(400).json({ error: 'Invalid payment amount.' });
      }
      const minMinor = getStripeMinimumMinorUnits(resolvedCurrency);
      amountInCents = Math.max(minMinor, toStripeMinorUnits(numericAmount, resolvedCurrency));
    }

    // Resolve Connect account strictly from Postgres (never trust client-submitted stripeAccountId)
    const resolved = await resolveEntityStripeAccount(supabase, {
      bandId: resolvedBandId,
      sellerId: resolvedSellerId,
    });

    const platformFeeInCents = computePlatformFeeCents(amountInCents);
    const transferGroup = `merch_${Date.now()}`;

    const intentConfig: Stripe.PaymentIntentCreateParams = {
      amount: amountInCents,
      currency: resolvedCurrency,
      automatic_payment_methods: {
        enabled: true,
      },
      transfer_group: transferGroup,
      description: `Nexus Core Merch Store // ${String(resolved.recipientName || bandName || 'Artist').slice(0, 80)} (${Number(itemsCount) || safeQty} items)`,
      metadata: {
        userId: req.authUser!.id,
        bandName: String(resolved.recipientName || bandName || 'Unknown').slice(0, 80),
        customerEmail: req.authUser!.email || shippingDetails?.email || 'N/A',
        platform: 'Nexus Core Music OS',
        currency: resolvedCurrency,
        platformFeeCents: String(platformFeeInCents),
      },
    };

    if (isLiveConnectDestination(resolved.stripeAccountId)) {
      intentConfig.application_fee_amount = platformFeeInCents;
      intentConfig.transfer_data = {
        destination: resolved.stripeAccountId!,
      };
    }

    const paymentIntent = await stripe.paymentIntents.create(intentConfig);

    res.json({
      clientSecret: paymentIntent.client_secret,
      paymentIntentId: paymentIntent.id,
      platformFeeCents: platformFeeInCents,
    });
  } catch (e: any) {
    console.error('[MERCH CHECKOUT ERROR]:', e);
    res.status(500).json({ error: e.message || 'Failed to initialize payment intent.' });
  }
});

// ============================================================
// LIVE MERCH TABLE POS: PRICING, STRIPE CHECKOUT & LEDGER ROUTES
// ============================================================
const INVENTORY_EXPLICIT_COLUMNS =
  'id, name, item_type, price, table_stock, van_stock, low_threshold, status, band_id, owner_id, image_url, variants, sku, updated_at, created_at';

paymentsRouter.post('/api/pos/resolve-pricing', paymentLimiter, async (req, res) => {
  try {
    const { bandId, items } = req.body || {};
    if (!bandId || typeof bandId !== 'string' || !bandId.trim() || bandId === 'unlinked') {
      return res.status(400).json({ error: 'Valid bandId is required.' });
    }
    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ error: 'Items array is required.' });
    }
    const cleanBandId = bandId.trim().slice(0, 80);
    const safeItems = items.slice(0, 50);
    const supabase = getSupabaseService();
    const dbById = new Map<string, any>();
    const dbBySku = new Map<string, any>();

    if (supabase) {
      const ids = safeItems
        .map((i: any) => i.itemId || i.item_id || i.id)
        .filter((v: any) => typeof v === 'string' && v.trim().length > 0);
      const skus = safeItems
        .map((i: any) => i.sku)
        .filter((v: any) => typeof v === 'string' && v.trim().length > 0);

      if (ids.length > 0) {
        const { data } = await supabase
          .from('inventory')
          .select('id, name, price, sku, currency, table_stock')
          .eq('band_id', cleanBandId)
          .in('id', ids)
          .limit(50);
        (data || []).forEach((row: any) => {
          dbById.set(String(row.id), row);
          if (row.sku) dbBySku.set(String(row.sku), row);
        });
      }
      if (skus.length > 0) {
        const { data } = await supabase
          .from('inventory')
          .select('id, name, price, sku, currency, table_stock')
          .eq('band_id', cleanBandId)
          .in('sku', skus)
          .limit(50);
        (data || []).forEach((row: any) => {
          dbById.set(String(row.id), row);
          if (row.sku) dbBySku.set(String(row.sku), row);
        });
      }
    }

    let resolvedFromDb = 0;
    const resolvedItems = safeItems.map((raw: any) => {
      const idKey = String(raw.itemId || raw.item_id || raw.id || '');
      const skuKey = String(raw.sku || '');
      const matched = (idKey && dbById.get(idKey)) || (skuKey && dbBySku.get(skuKey)) || null;
      if (matched) resolvedFromDb += 1;
      const qty = Math.min(100, Math.max(1, Math.round(Number(raw.quantity) || 1)));
      const unitPrice = matched
        ? Math.max(0, Math.round(Number(matched.price) * 100) / 100)
        : Math.max(0, Math.round((Number(raw.price) || 0) * 100) / 100);
      return {
        itemId: matched?.id || idKey || undefined,
        sku: matched?.sku || skuKey || undefined,
        name: String(matched?.name || raw.name || 'Merch Item').slice(0, 140),
        variantName: String(raw.variantName || raw.size || 'Standard').slice(0, 60),
        quantity: qty,
        price: unitPrice,
        authoritative: Boolean(matched),
      };
    });

    const subtotal =
      Math.round(
        resolvedItems.reduce((sum, item) => sum + item.price * item.quantity, 0) * 100
      ) / 100;

    return res.json({
      success: true,
      items: resolvedItems,
      subtotal,
      resolvedFromDb,
    });
  } catch (e: any) {
    console.error('[POS RESOLVE PRICING ERROR]:', e);
    return res.status(500).json({ error: e.message || 'Failed to resolve POS item pricing.' });
  }
});

paymentsRouter.post(
  '/api/pos/create-checkout',
  requireAuth,
  paymentLimiter,
  async (req, res) => {
    try {
      const {
        items,
        bandId,
        bandName,
        showId,
        taxAmount = 0,
        tipAmount = 0,
        discountAmount = 0,
        orderId: requestedOrderId,
        customerEmail,
      } = req.body || {};

      if (!Array.isArray(items) || items.length === 0) {
        return res.status(400).json({ error: 'At least one POS item is required.' });
      }

      const stripe = await getStripeAsync();
      if (!stripe) {
        return res.status(503).json({ error: 'Stripe is not configured on the server.' });
      }

      const supabase = getSupabaseService();
      const user = req.authUser!;

      if (bandId && bandId !== 'unlinked') {
        const ownsBand = await assertBandOrEntityOwner(supabase, user, String(bandId));
        if (!ownsBand) {
          return res.status(403).json({
            error: 'Forbidden: You cannot create POS checkouts for a band you do not own.',
          });
        }
      }

      const safeItems = items.slice(0, 50);

      // Resolve authoritative unit prices from public.inventory whenever itemId matches
      const dbPriceMap = new Map<string, { name: string; price: number }>();
      if (supabase) {
        const lookupIds = safeItems
          .map((i: any) => i.itemId || i.item_id || i.id)
          .filter((v: any) => typeof v === 'string' && v.trim().length > 0);
        if (lookupIds.length > 0) {
          let q = supabase
            .from('inventory')
            .select('id, name, price, band_id, owner_id')
            .in('id', lookupIds)
            .limit(50);
          if (bandId && bandId !== 'unlinked') {
            q = q.eq('band_id', String(bandId));
          }
          const { data } = await q;
          (data || []).forEach((row: any) => {
            dbPriceMap.set(String(row.id), {
              name: String(row.name || 'Merch Item'),
              price: Number(row.price) || 0,
            });
          });
        }
      }

      const posCurrency = await resolveDynamicCurrency(supabase, {
        requestedCurrency: req.body?.currency,
        bandId: bandId && bandId !== 'unlinked' ? String(bandId) : undefined,
        sellerId: !bandId || bandId === 'unlinked' ? user.id : undefined,
        showId: showId && showId !== 'unlinked' ? String(showId) : undefined,
      });
      const posMinMinor = getStripeMinimumMinorUnits(posCurrency);

      let subtotalCents = 0;
      const normalizedItems = safeItems.map((raw: any) => {
        const idKey = String(raw.itemId || raw.item_id || raw.id || '');
        const dbRow = idKey ? dbPriceMap.get(idKey) : undefined;
        const unitPrice = dbRow ? dbRow.price : Math.min(50000000, Math.max(0, Number(raw.price) || 0));
        const qty = Math.min(100, Math.max(1, Math.round(Number(raw.quantity) || 1)));
        const unitCents = Math.max(0, toStripeMinorUnits(unitPrice, posCurrency));
        subtotalCents += unitCents * qty;
        return {
          itemId: idKey || undefined,
          name: String(dbRow?.name || raw.name || 'POS Merch Item').slice(0, 120),
          variantName: String(raw.variantName || 'Standard').slice(0, 60),
          quantity: qty,
          unitCents,
        };
      });

      const cleanTaxCents = Math.min(5000000, Math.max(0, toStripeMinorUnits(Number(taxAmount) || 0, posCurrency)));
      const cleanTipCents = Math.min(5000000, Math.max(0, toStripeMinorUnits(Number(tipAmount) || 0, posCurrency)));
      const cleanDiscountCents = Math.min(
        subtotalCents,
        Math.max(0, toStripeMinorUnits(Number(discountAmount) || 0, posCurrency))
      );

      const totalCents = Math.max(posMinMinor, subtotalCents - cleanDiscountCents + cleanTaxCents + cleanTipCents);
      const platformFeeCents = computePlatformFeeCents(totalCents);
      const netPayoutCents = Math.max(0, totalCents - platformFeeCents);

      // Resolve Stripe Connect account strictly from Postgres (never trust client-submitted stripeAccountId)
      const resolved = await resolveEntityStripeAccount(supabase, {
        bandId: bandId && bandId !== 'unlinked' ? String(bandId) : undefined,
        sellerId: !bandId || bandId === 'unlinked' ? user.id : undefined,
      });

      const orderId =
        typeof requestedOrderId === 'string' && requestedOrderId.trim().length > 0
          ? requestedOrderId.trim().slice(0, 64)
          : `POS-${Date.now()}-${Math.random().toString(36).slice(2, 7).toUpperCase()}`;
      const transferGroup = `pos_${orderId}`;

      const itemSummary =
        normalizedItems.length === 1
          ? `${normalizedItems[0].name} (${normalizedItems[0].variantName})`
          : `${normalizedItems[0].name} + ${normalizedItems.reduce((s, i) => s + i.quantity, 0) - normalizedItems[0].quantity} more`;

      const safeOrigin = resolveSafeAppOrigin(req);

      const sessionParams: Stripe.Checkout.SessionCreateParams = {
        mode: 'payment',
        payment_method_types: ['card'],
        customer_email:
          typeof customerEmail === 'string' && customerEmail.includes('@')
            ? customerEmail.trim().slice(0, 160)
            : undefined,
        line_items: [
          {
            price_data: {
              currency: posCurrency,
              product_data: {
                name: `${String(bandName || 'Merch Table').slice(0, 60)} — ${itemSummary.slice(0, 100)}`,
                description: `Live Merch Table POS Order (${orderId})`,
              },
              unit_amount: totalCents,
            },
            quantity: 1,
          },
        ],
        payment_intent_data: {
          transfer_group: transferGroup,
          metadata: {
            order_type: 'pos',
            orderId,
            bandId: String(bandId || ''),
            bandName: String(bandName || 'Artist').slice(0, 80),
            showId: String(showId || ''),
            userId: req.authUser!.id,
            currency: posCurrency,
            platformFeeCents: String(platformFeeCents),
            netPayoutCents: String(netPayoutCents),
          },
          ...(isLiveConnectDestination(resolved.stripeAccountId)
            ? {
                application_fee_amount: platformFeeCents,
                transfer_data: {
                  destination: resolved.stripeAccountId!,
                },
              }
            : {}),
        },
        metadata: {
          order_type: 'pos',
          orderId,
          bandId: String(bandId || ''),
          showId: String(showId || ''),
          userId: req.authUser!.id,
          currency: posCurrency,
          platformFeeCents: String(platformFeeCents),
          netPayoutCents: String(netPayoutCents),
        },
        success_url: `${safeOrigin}/?pos_checkout=success&order_id=${encodeURIComponent(orderId)}`,
        cancel_url: `${safeOrigin}/?pos_checkout=canceled&order_id=${encodeURIComponent(orderId)}`,
      };

      let session: Stripe.Checkout.Session;
      try {
        session = await stripe.checkout.sessions.create(sessionParams);
      } catch (connectErr: any) {
        if (sessionParams.payment_intent_data?.transfer_data) {
          console.warn('[POS CHECKOUT CONNECT FALLBACK]:', connectErr?.message);
          delete sessionParams.payment_intent_data.transfer_data;
          delete sessionParams.payment_intent_data.application_fee_amount;
          session = await stripe.checkout.sessions.create(sessionParams);
        } else {
          throw connectErr;
        }
      }

      if (supabase) {
        try {
          await supabase.from('payout_ledger_entries').insert([
            {
              order_id: orderId,
              transfer_group: transferGroup,
              stripe_checkout_session_id: session.id,
              recipient_entity_type: bandId && bandId !== 'unlinked' ? 'band' : 'profile',
              recipient_entity_id: String(bandId && bandId !== 'unlinked' ? bandId : req.authUser!.id),
              recipient_name: String(bandName || resolved.recipientName || 'Merch Seller').slice(0, 120),
              payer_user_id: req.authUser!.id,
              stripe_account_id: isLiveConnectDestination(resolved.stripeAccountId)
                ? resolved.stripeAccountId
                : null,
              source_module: 'POS',
              direction: 'incoming',
              payout_status: 'pending_payment',
              gross_cents: totalCents,
              platform_fee_cents: platformFeeCents,
              net_cents: netPayoutCents,
              currency: posCurrency,
              unlocks_at: addSevenDaysIso(),
            },
          ]);
        } catch (ledgerErr) {
          console.warn('[POS CHECKOUT LEDGER INSERT WARNING]:', ledgerErr);
        }
      }

      return res.json({
        success: true,
        url: session.url,
        sessionId: session.id,
        orderId,
        currency: posCurrency,
        amountCents: totalCents,
        platformFeeCents,
        netPayoutCents,
        stripeAccountId: resolved.stripeAccountId || null,
      });
    } catch (e: any) {
      console.error('[POS CREATE CHECKOUT ERROR]:', e);
      return res.status(500).json({ error: e.message || 'Failed to create POS Stripe checkout.' });
    }
  }
);

paymentsRouter.post(
  '/api/pos/record-sale',
  requireAuth,
  apiMutationLimiter,
  async (req, res) => {
    try {
      const {
        orderId,
        bandId,
        bandName,
        showId,
        itemName,
        itemType,
        quantity = 1,
        amount,
        currency: requestedSaleCurrency,
        paymentMethod = 'CASH',
        cartItems,
        teamMemberId,
        customerEmail,
        customerName,
        stripeSessionId,
        stripePaymentIntentId,
        loyaltyMemberId,
        loyaltyDiscountType,
      } = req.body || {};

      const numericAmount = Number(amount);
      if (!Number.isFinite(numericAmount) || numericAmount < 0 || numericAmount > 50000000) {
        return res.status(400).json({ error: 'Invalid POS sale amount.' });
      }

      const supabase = getSupabaseService();
      const user = req.authUser!;

      if (bandId && bandId !== 'unlinked') {
        const ownsBand = await assertBandOrEntityOwner(supabase, user, String(bandId));
        if (!ownsBand) {
          return res.status(403).json({
            error: 'Forbidden: You cannot record POS sales for a band you do not own.',
          });
        }
      } else if (req.body?.ownerId && stripEntityPrefix(String(req.body.ownerId)) !== user.id && !user.isAdmin) {
        return res.status(403).json({
          error: 'Forbidden: You cannot record POS sales for another user.',
        });
      }

      const saleCurrency = await resolveDynamicCurrency(supabase, {
        requestedCurrency: requestedSaleCurrency,
        bandId: bandId && bandId !== 'unlinked' ? String(bandId) : undefined,
        sellerId: !bandId || bandId === 'unlinked' ? user.id : undefined,
        showId: showId && showId !== 'unlinked' ? String(showId) : undefined,
      });
      const grossCents = Math.max(0, toStripeMinorUnits(numericAmount, saleCurrency));
      const cleanMethod = String(paymentMethod || 'CASH').toUpperCase().slice(0, 32);
      // Unified 7.77% platform fee / 92.23% net on non-cash electronic tenders (cash stays 0% fee at booth)
      const isCashTender = cleanMethod === 'CASH';
      const platformFeeCents = isCashTender ? 0 : computePlatformFeeCents(grossCents);
      const netCents = Math.max(0, grossCents - platformFeeCents);

      const saleId =
        typeof orderId === 'string' && orderId.trim().length > 0
          ? orderId.trim().slice(0, 64)
          : `POS-${Date.now()}-${Math.random().toString(36).slice(2, 7).toUpperCase()}`;

      let resolvedStripeAccountId: string | null = null;
      if (supabase) {
        const resolved = await resolveEntityStripeAccount(supabase, {
          bandId: bandId && bandId !== 'unlinked' ? String(bandId) : undefined,
          sellerId: !bandId || bandId === 'unlinked' ? user.id : undefined,
        });
        if (isLiveConnectDestination(resolved.stripeAccountId)) {
          resolvedStripeAccountId = resolved.stripeAccountId!;
        }

        const safeSaleRow: Record<string, any> = {
          id: saleId,
          created_at: new Date().toISOString(),
          item_name: String(itemName || 'POS Merch Sale').slice(0, 180),
          quantity: Math.max(1, Math.round(Number(quantity) || 1)),
          item_type: String(itemType || 'MERCH').slice(0, 64),
          amount: isZeroDecimalCurrency(saleCurrency) ? Math.round(numericAmount) : Math.round(numericAmount * 100) / 100,
          currency: saleCurrency.toUpperCase(),
          payment_method: cleanMethod,
          show_id: showId && showId !== 'unlinked' ? String(showId) : null,
          band_id: bandId && bandId !== 'unlinked' ? String(bandId) : null,
          cart_items: Array.isArray(cartItems) ? cartItems.slice(0, 50) : null,
          team_member_id: teamMemberId || null,
          customer_email: customerEmail || null,
          customer_name: customerName || null,
          loyalty_member_id: typeof loyaltyMemberId === 'string' && loyaltyMemberId.trim() ? loyaltyMemberId.trim().slice(0, 80) : null,
          loyalty_discount_type: typeof loyaltyDiscountType === 'string' && loyaltyDiscountType.trim() ? loyaltyDiscountType.trim().slice(0, 32) : null,
        };

        try {
          const { error: saleUpsertErr } = await supabase.from('sales').upsert([safeSaleRow], { onConflict: 'id' });
          if (saleUpsertErr && /currency|loyalty_member_id|loyalty_discount_type|column/i.test(String(saleUpsertErr.message || ''))) {
            const {
              currency: _dropCurr,
              loyalty_member_id: _dropLoyaltyId,
              loyalty_discount_type: _dropLoyaltyType,
              ...fallbackRow
            } = safeSaleRow;
            await supabase.from('sales').upsert([fallbackRow], { onConflict: 'id' });
          }
        } catch (saleErr) {
          console.warn('[POS RECORD SALE DB WARNING]:', saleErr);
        }

        if (grossCents > 0) {
          try {
            // Idempotency guard: avoid duplicating payout ledger rows for the same order_id
            const { data: existingLedger } = await supabase
              .from('payout_ledger_entries')
              .select('id')
              .eq('order_id', saleId)
              .limit(1);

            if (!existingLedger || existingLedger.length === 0) {
              // Never mark client-reported non-cash sales as disbursed/ready; Stripe webhook owns settlement status
              const ledgerStatus = isCashTender ? 'settled_cash' : 'pending_payment';
              await supabase.from('payout_ledger_entries').insert([
                {
                  order_id: saleId,
                  transfer_group: `pos_${saleId}`,
                  stripe_checkout_session_id: stripeSessionId || null,
                  stripe_payment_intent_id: stripePaymentIntentId || null,
                  recipient_entity_type: bandId && bandId !== 'unlinked' ? 'band' : 'profile',
                  recipient_entity_id: String(bandId && bandId !== 'unlinked' ? bandId : user.id),
                  recipient_name: String(bandName || 'Merch Table').slice(0, 120),
                  payer_user_id: user.id,
                  stripe_account_id: resolvedStripeAccountId,
                  source_module: 'POS',
                  direction: 'incoming',
                  payout_status: ledgerStatus,
                  gross_cents: grossCents,
                  platform_fee_cents: platformFeeCents,
                  net_cents: netCents,
                  currency: saleCurrency,
                  unlocks_at: addSevenDaysIso(),
                },
              ]);
            }
          } catch (ledgerErr) {
            console.warn('[POS RECORD LEDGER WARNING]:', ledgerErr);
          }
        }
      }

      return res.json({
        success: true,
        saleId,
        currency: saleCurrency.toUpperCase(),
        grossCents,
        platformFeeCents,
        netCents,
        paymentMethod: cleanMethod,
      });
    } catch (e: any) {
      console.error('[POS RECORD SALE ERROR]:', e);
      return res.status(500).json({ error: e.message || 'Failed to record POS sale.' });
    }
  }
);

// Public merch self-pay completion endpoint (for customer QR scans on /pay?checkout_mode=merch)
paymentsRouter.post('/api/pos/public-merch-checkout', paymentLimiter, async (req, res) => {
  try {
    const {
      orderId,
      bandId,
      bandName,
      showId,
      currency: requestedCurrency,
      items,
      itemName,
      itemType,
      quantity = 1,
      amount,
      customerEmail,
      customerName,
      deliveryMethod = 'VENUE_PICKUP',
      shippingDetails = null,
      paypalCaptureId,
    } = req.body || {};

    if (!bandId || typeof bandId !== 'string' || !bandId.trim() || bandId === 'unlinked') {
      return res.status(400).json({ error: 'Valid bandId is required for merch checkout.' });
    }

    const cleanBandId = bandId.trim().slice(0, 80);
    const saleId =
      typeof orderId === 'string' && orderId.trim().length > 0
        ? orderId.trim().slice(0, 64)
        : `POS-MERCH-${Date.now()}-${Math.random().toString(36).slice(2, 7).toUpperCase()}`;

    const supabase = getSupabaseService();
    const safeItems = Array.isArray(items) ? items.slice(0, 50) : [];

    // Resolve authoritative unit prices from public.inventory scoped to bandId
    let resolvedSubtotal = 0;
    let resolvedCount = 0;
    const verifiedItems: any[] = [];
    if (supabase && safeItems.length > 0) {
      const lookupIds = safeItems
        .map((i: any) => i.itemId || i.item_id || i.id)
        .filter((v: any) => typeof v === 'string' && v.trim().length > 0);
      const dbMap = new Map<string, any>();
      if (lookupIds.length > 0) {
        const { data } = await supabase
          .from('inventory')
          .select('id, name, price, currency')
          .eq('band_id', cleanBandId)
          .in('id', lookupIds)
          .limit(50);
        (data || []).forEach((row: any) => dbMap.set(String(row.id), row));
      }
      safeItems.forEach((raw: any) => {
        const idKey = String(raw.itemId || raw.item_id || raw.id || '');
        const matched = idKey ? dbMap.get(idKey) : null;
        const qty = Math.min(100, Math.max(1, Math.round(Number(raw.quantity) || 1)));
        const price = matched ? Math.max(0, Number(matched.price) || 0) : Math.max(0, Number(raw.price) || 0);
        resolvedSubtotal += price * qty;
        resolvedCount += qty;
        verifiedItems.push({
          itemId: matched?.id || idKey || undefined,
          name: String(matched?.name || raw.name || 'Merch Item').slice(0, 140),
          variantName: String(raw.variantName || raw.size || 'Standard').slice(0, 60),
          quantity: qty,
          price,
        });
      });
    }

    const saleCurrency = await resolveDynamicCurrency(supabase, {
      requestedCurrency,
      bandId: cleanBandId,
      showId: showId && showId !== 'unlinked' ? String(showId) : undefined,
    });
    const finalAmount =
      resolvedSubtotal > 0
        ? resolvedSubtotal
        : Math.min(50000000, Math.max(0, Number(amount) || 0));
    const finalQty = resolvedCount > 0 ? resolvedCount : Math.max(1, Math.round(Number(quantity) || 1));
    const roundedAmount = isZeroDecimalCurrency(saleCurrency)
      ? Math.round(finalAmount)
      : Math.round(finalAmount * 100) / 100;
    const grossCents = Math.max(0, toStripeMinorUnits(roundedAmount, saleCurrency));
    const platformFeeCents = computePlatformFeeCents(grossCents);
    const netCents = Math.max(0, grossCents - platformFeeCents);

    if (supabase) {
      const safeSaleRow: Record<string, any> = {
        id: saleId,
        created_at: new Date().toISOString(),
        item_name: String(itemName || verifiedItems[0]?.name || 'Merch Table Order').slice(0, 180),
        quantity: finalQty,
        item_type: String(itemType || 'MERCH').slice(0, 64),
        amount: roundedAmount,
        currency: saleCurrency.toUpperCase(),
        payment_method: 'PAYPAL',
        show_id: showId && showId !== 'unlinked' ? String(showId) : null,
        band_id: cleanBandId,
        cart_items: verifiedItems.length > 0 ? verifiedItems : null,
        customer_email: typeof customerEmail === 'string' ? customerEmail.trim().slice(0, 160) : null,
        customer_name: typeof customerName === 'string' ? customerName.trim().slice(0, 120) : null,
        delivery_method: deliveryMethod === 'MAIL_DELIVERY' ? 'MAIL_DELIVERY' : 'VENUE_PICKUP',
        shipping_details: deliveryMethod === 'MAIL_DELIVERY' ? shippingDetails : null,
      };

      try {
        const { error: upsertErr } = await supabase.from('sales').upsert([safeSaleRow], { onConflict: 'id' });
        if (upsertErr && /column/i.test(String(upsertErr.message || ''))) {
          const { delivery_method: _dm, shipping_details: _sd, currency: _c, ...minimalRow } = safeSaleRow;
          await supabase.from('sales').upsert([minimalRow], { onConflict: 'id' });
        }
      } catch (e) {
        console.warn('[PUBLIC MERCH CHECKOUT SALE WARNING]:', e);
      }

      if (grossCents > 0) {
        try {
          const { data: existingLedger } = await supabase
            .from('payout_ledger_entries')
            .select('id')
            .eq('order_id', saleId)
            .limit(1);

          if (!existingLedger || existingLedger.length === 0) {
            await supabase.from('payout_ledger_entries').insert([
              {
                order_id: saleId,
                transfer_group: `pos_${saleId}`,
                recipient_entity_type: 'band',
                recipient_entity_id: cleanBandId,
                recipient_name: String(bandName || 'Merch Table').slice(0, 120),
                source_module: 'POS',
                direction: 'incoming',
                payout_status: paypalCaptureId ? 'released' : 'pending_payment',
                gross_cents: grossCents,
                platform_fee_cents: platformFeeCents,
                net_cents: netCents,
                currency: saleCurrency,
                unlocks_at: addSevenDaysIso(),
              },
            ]);
          }
        } catch (ledgerErr) {
          console.warn('[PUBLIC MERCH CHECKOUT LEDGER WARNING]:', ledgerErr);
        }
      }
    }

    return res.json({
      success: true,
      saleId,
      amount: roundedAmount,
      currency: saleCurrency.toUpperCase(),
      quantity: finalQty,
    });
  } catch (e: any) {
    console.error('[PUBLIC MERCH CHECKOUT ERROR]:', e);
    return res.status(500).json({ error: e.message || 'Failed to finalize merch checkout.' });
  }
});

// Public band-scoped VIP Club signup endpoint (never calls browser auth.signUp or hijacks admin sessions)
paymentsRouter.post('/api/vip/public-signup', apiMutationLimiter, async (req, res) => {
  try {
    const {
      bandId,
      name,
      email,
      phone,
      city = '',
      state = '',
      country = '',
      pin,
      optInPromotions = true,
      welcomeDiscountPct = 20,
    } = req.body || {};

    const cleanBandId = typeof bandId === 'string' ? bandId.trim().slice(0, 80) : '';
    const cleanName = typeof name === 'string' ? name.trim().slice(0, 120) : '';
    const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase().slice(0, 160) : '';
    const cleanPhone = typeof phone === 'string' ? phone.replace(/\D/g, '').slice(0, 15) : '';
    const cleanPin = typeof pin === 'string' ? pin.replace(/\D/g, '').slice(0, 4) : '';

    if (!cleanBandId) {
      return res.status(400).json({ error: 'Band ID is required to join a band VIP Club.' });
    }
    if (!cleanName || !cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return res.status(400).json({ error: 'Valid name and email address are required.' });
    }
    if (cleanPhone.length < 7) {
      return res.status(400).json({ error: 'Please provide a valid phone number (at least 7 digits).' });
    }
    if (cleanPin.length !== 4) {
      return res.status(400).json({ error: 'Security PIN must be exactly 4 digits.' });
    }

    const numericWelcomePct = Number(welcomeDiscountPct);
    const cleanWelcomePct = Number.isFinite(numericWelcomePct)
      ? Math.min(50, Math.max(5, Math.round(numericWelcomePct)))
      : 20;
    const firstName = cleanName.split(' ')[0].replace(/[^a-zA-Z]/g, '').toUpperCase() || 'MEMBER';
    const voucherCode = `VIP${cleanWelcomePct}-${firstName}-${cleanPin}`;
    const nowIso = new Date().toISOString();
    const memberRecord: Record<string, any> = {
      id: generateServerUuid(),
      band_id: cleanBandId,
      created_at: nowIso,
      name: cleanName,
      city: String(city || '').trim().slice(0, 80),
      state: String(state || '').trim().slice(0, 80),
      country: String(country || '').trim().slice(0, 80),
      email: cleanEmail,
      phone: cleanPhone,
      pin: cleanPin,
      opt_in_promotions: Boolean(optInPromotions),
      lifetime_discount_uses: 0,
      scans_count: 1,
      points: 100,
      scanned_shows: [],
    };

    const supabase = getSupabaseService();
    if (supabase) {
      try {
        const { data: existing } = await supabase
          .from('loyalty_members')
          .select('*')
          .eq('band_id', cleanBandId)
          .eq('phone', cleanPhone)
          .maybeSingle();

        if (existing) {
          const updated = {
            ...existing,
            name: cleanName,
            email: cleanEmail,
            city: memberRecord.city || existing.city,
            state: memberRecord.state || existing.state,
            country: memberRecord.country || existing.country,
            pin: cleanPin,
            opt_in_promotions: Boolean(optInPromotions),
          };
          await supabase
            .from('loyalty_members')
            .update({
              name: updated.name,
              email: updated.email,
              city: updated.city,
              state: updated.state,
              country: updated.country,
              pin: updated.pin,
              opt_in_promotions: updated.opt_in_promotions,
            })
            .eq('id', existing.id);

          return res.json({
            success: true,
            member: updated,
            voucherCode,
            existed: true,
          });
        }

        const { error: insertErr } = await supabase.from('loyalty_members').insert([memberRecord]);
        if (insertErr) {
          console.warn('[VIP PUBLIC SIGNUP DB WARNING]:', insertErr.message);
        }
      } catch (dbErr) {
        console.warn('[VIP PUBLIC SIGNUP DB EXCEPTION]:', dbErr);
      }
    }

    return res.json({
      success: true,
      member: memberRecord,
      voucherCode,
      existed: false,
    });
  } catch (e: any) {
    console.error('[VIP PUBLIC SIGNUP ERROR]:', e);
    return res.status(500).json({ error: e.message || 'Failed to register VIP membership.' });
  }
});

// ============================================================
// INVENTORY & MERCH PERSISTENCE & CROSS-DEVICE SYNC APIS
// ============================================================
const inventoryCacheFile = path.join(dataDir, 'inventory_cache.json');

function generateServerUuid(): string {
  const chars = '0123456789abcdef';
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return chars[v];
  });
}

async function loadCachedInventory(): Promise<any[]> {
  try {
    if (fs.existsSync(inventoryCacheFile)) {
      const content = await fs.promises.readFile(inventoryCacheFile, 'utf8');
      if (content && content.trim()) {
        const parsed = JSON.parse(content);
        if (Array.isArray(parsed)) return parsed;
      }
    }
  } catch (e) {
    console.warn('[SERVER INVENTORY] Cache read warning:', e);
  }
  return [];
}

async function saveCachedInventory(itemsList: any[]): Promise<void> {
  try {
    const existing = await loadCachedInventory();
    const map = new Map<string, any>();
    existing.forEach((item: any) => {
      if (item && item.id) map.set(item.id, item);
    });
    itemsList.forEach((item: any) => {
      if (item && item.id) {
        map.set(item.id, { ...(map.get(item.id) || {}), ...item, updated_at: new Date().toISOString() });
      }
    });
    await fs.promises.writeFile(
      inventoryCacheFile,
      JSON.stringify(Array.from(map.values()), null, 2),
      'utf8'
    );
  } catch (e) {
    console.warn('[SERVER INVENTORY] Cache write warning:', e);
  }
}

paymentsRouter.get('/api/inventory', async (req: express.Request, res: express.Response) => {
  try {
    const bandId = typeof req.query.band_id === 'string' ? req.query.band_id.trim() : '';
    const supabase = getSupabaseService();
    if (supabase) {
      let q = supabase
        .from('inventory')
        .select(INVENTORY_EXPLICIT_COLUMNS)
        .order('updated_at', { ascending: false })
        .limit(200);
      if (bandId) q = q.eq('band_id', bandId);
      const { data, error } = await q;
      if (!error && Array.isArray(data)) {
        return res.json({ success: true, items: data });
      }
    }

    const cached = await loadCachedInventory();
    const list = (bandId
      ? cached.filter((i) => !i.band_id || i.band_id === bandId)
      : cached
    ).slice(0, 200);
    res.json({ success: true, items: list });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to load inventory' });
  }
});

paymentsRouter.post(
  '/api/inventory',
  requireAuth,
  apiMutationLimiter,
  express.json({ limit: '25mb' }),
  async (req: express.Request, res: express.Response) => {
    try {
      const payload = req.body?.item || req.body?.items || req.body;
      const itemsToSave = Array.isArray(payload) ? payload : [payload];
      if (itemsToSave.length === 0) {
        return res.status(400).json({ error: 'Valid inventory item is required' });
      }

      const user = req.authUser!;
      const supabase = getSupabaseService();
      const ownedIds = await getUserOwnedEntityIds(supabase, user);
      const existingCache = await loadCachedInventory();
      const existingMap = new Map(existingCache.map((i: any) => [i.id, i]));

      const processedItems: any[] = [];

      for (const rawItem of itemsToSave) {
        if (!rawItem) continue;
        let item = { ...rawItem };
        if (!item.id || item.id.startsWith('temp_')) {
          item.id = generateServerUuid();
        }

        const existingItem = existingMap.get(item.id);
        if (existingItem) {
          const isOwner = hasAnyOwnershipMatch(user, ownedIds, [
            existingItem.owner_id,
            existingItem.band_id,
          ]);
          if (!isOwner) {
            return res.status(403).json({ error: 'Forbidden: You do not own this inventory item.' });
          }
        } else if (supabase && !user.isAdmin) {
          // Always verify ownership against Postgres when item is not in local cache
          const { data: existingDbItem } = await supabase
            .from('inventory')
            .select('id, band_id, owner_id')
            .eq('id', item.id)
            .maybeSingle();
          if (existingDbItem) {
            const isDbOwner = hasAnyOwnershipMatch(user, ownedIds, [
              existingDbItem.owner_id,
              existingDbItem.band_id,
            ]);
            if (!isDbOwner) {
              return res.status(403).json({
                error: 'Forbidden: You do not own this inventory item.',
              });
            }
          }
        }
        if (item.band_id) {
          const ownsBand = await assertBandOrEntityOwner(supabase, user, String(item.band_id));
          if (!ownsBand) {
            return res.status(403).json({
              error: 'Forbidden: You cannot modify inventory for an entity you do not own.',
            });
          }
        } else if (!user.isAdmin && existingItem?.band_id) {
          return res.status(403).json({
            error: 'Forbidden: Cannot detach band ownership from an existing inventory item.',
          });
        }
        item.owner_id = existingItem?.owner_id || user.id;

        if (item.image_url && typeof item.image_url === 'string' && item.image_url.startsWith('data:')) {
          const decoded = decodeValidatedBase64Image(item.image_url);
          if (decoded.ok === false) {
            return res.status(400).json({ error: (decoded as { ok: false; error: string }).error });
          }
          const { buffer, ext: fileExt, mimeType: contentType } = decoded as { ok: true; buffer: Buffer; ext: string; mimeType: string };
          const cleanId = String(item.id).replace(/[^a-zA-Z0-9_-]/g, '_');
          const storagePath = `items/${cleanId}_${Date.now()}.${fileExt}`;

          let uploadedPublicUrl = null;

          if (supabase) {
            try {
              const { data: buckets } = await supabase.storage.listBuckets();
              if (buckets && !buckets.some((b: any) => b.name === 'inventory-items')) {
                await supabase.storage.createBucket('inventory-items', { public: true });
              }
              const { error: upErr } = await supabase.storage
                .from('inventory-items')
                .upload(storagePath, buffer, {
                  contentType,
                  cacheControl: '31536000',
                  upsert: true,
                });
              if (!upErr) {
                const { data: pubData } = supabase.storage
                  .from('inventory-items')
                  .getPublicUrl(storagePath);
                if (pubData?.publicUrl) uploadedPublicUrl = pubData.publicUrl;
              }
            } catch (stErr) {
              console.warn('[SERVER INVENTORY STORAGE EXCEPTION]', stErr);
            }
          }

          if (!uploadedPublicUrl) {
            const fileName = `${cleanId}_${Date.now()}.${fileExt}`;
            const localPath = path.join(uploadsDir, fileName);
            await fs.promises.writeFile(localPath, buffer);
            uploadedPublicUrl = `/uploads/${fileName}`;
          }

          item.image_url = uploadedPublicUrl;
          item.image_path = storagePath;
        } else if (item.image_url && typeof item.image_url === 'string' && item.image_url.startsWith('blob:')) {
          item.image_url = null;
        }

        if (supabase) {
          try {
            const cleanDbItem = {
              id: item.id,
              name: item.name || 'Merchandise Item',
              table_stock: item.table_stock || 0,
              van_stock: item.van_stock || 0,
              low_threshold: item.low_threshold || 10,
              initial_batch_size: item.initial_batch_size || 100,
              status: item.status || 'Healthy',
              item_type: item.item_type || 'APPAREL',
              price: item.price || 0,
              image_url: item.image_url || null,
              image_path: item.image_path || null,
              border_color: item.border_color || '#00ffcc',
              band_id: item.band_id || null,
              cost: item.cost || 0,
              sku: item.sku || null,
              barcode: item.barcode || null,
              variants: item.variants || null,
            };
            const { data: savedDbData, error: dbErr } = await supabase
              .from('inventory')
              .upsert([cleanDbItem], { onConflict: 'id' })
              .select()
              .single();
            if (!dbErr && savedDbData) {
              item = { ...item, ...savedDbData };
            }
          } catch (dbErr) {
            console.warn('[SERVER INVENTORY DB UPSERT EXCEPTION]', dbErr);
          }
        }

        processedItems.push(item);
      }

      await saveCachedInventory(processedItems);
      res.json({ success: true, count: processedItems.length, items: processedItems });
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'Failed to save inventory item' });
    }
  }
);

paymentsRouter.delete(
  '/api/inventory/:id',
  requireAuth,
  apiMutationLimiter,
  async (req: express.Request, res: express.Response) => {
    try {
      const itemId = req.params.id;
      const existing = await loadCachedInventory();
      const target = existing.find((i: any) => i.id === itemId);

      const user = req.authUser!;
      const supabase = getSupabaseService();
      const ownedIds = await getUserOwnedEntityIds(supabase, user);

      if (target) {
        const isOwner = hasAnyOwnershipMatch(user, ownedIds, [target.owner_id, target.band_id]);
        if (!isOwner) {
          return res.status(403).json({ error: 'Forbidden: You do not own this inventory item.' });
        }
      } else if (supabase && !user.isAdmin) {
        const { data: dbItem } = await supabase
          .from('inventory')
          .select('id, band_id, owner_id')
          .eq('id', itemId)
          .maybeSingle();
        if (dbItem) {
          const isDbOwner = hasAnyOwnershipMatch(user, ownedIds, [dbItem.owner_id, dbItem.band_id]);
          if (!isDbOwner) {
            return res.status(403).json({ error: 'Forbidden: You do not own this inventory item.' });
          }
        }
      }

      const filtered = existing.filter((i: any) => i.id !== itemId);
      await fs.promises.writeFile(inventoryCacheFile, JSON.stringify(filtered, null, 2), 'utf8');

      if (supabase) {
        try {
          await supabase.from('inventory').delete().eq('id', itemId);
        } catch (_) {}
      }

      res.json({ success: true, itemId });
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'Failed to delete inventory item' });
    }
  }
);

// ============================================================
// PAYOUT SETTLEMENTS BACKED BY POSTGRES LEDGER
// ============================================================
paymentsRouter.get(
  '/api/payments/payout-settlements',
  requireAuth,
  async (req: express.Request, res: express.Response) => {
    try {
      const user = req.authUser!;
      const recipient = String(req.query.recipient || '').trim().toLowerCase();
      const supabase = getSupabaseService();
      if (!supabase) {
        return res.json({ settlements: [] });
      }

      const ownedIds = await getUserOwnedEntityIds(supabase, user);
      const { data: rows, error } = await supabase
        .from('payout_ledger_entries')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(200);

      if (error) {
        return res.status(500).json({ error: error.message });
      }

      const visible = (rows || []).filter((r: any) => {
        if (!user.isAdmin) {
          const ok = r.payer_user_id === user.id || hasAnyOwnershipMatch(user, ownedIds, [r.recipient_entity_id, r.label_id]);
          if (!ok) return false;
        }
        if (recipient) {
          return (
            String(r?.recipient_name || '').toLowerCase() === recipient ||
            String(r?.recipient_entity_id || '').toLowerCase() === recipient
          );
        }
        return true;
      });

      const settlements = visible.map((r: any) => ({
        id: r.id,
        orderId: r.order_id,
        transactionId: r.stripe_transfer_id || r.stripe_payment_intent_id || r.order_id,
        recipientName: r.recipient_name,
        recipientId: r.recipient_entity_id,
        recipientType: r.recipient_entity_type,
        payoutMethod: 'stripe',
        destinationLabel: r.stripe_account_id ? `Stripe Connect (${r.stripe_account_id})` : r.recipient_name,
        stripeAccountId: r.stripe_account_id,
        grossAmount: (Number(r.gross_cents) || 0) / 100,
        platformFee: (Number(r.platform_fee_cents) || 0) / 100,
        shippingCredit: 0,
        netPayout: (Number(r.net_cents) || 0) / 100,
        status: r.payout_status,
        sourceModule: r.source_module,
        unlocksAt: r.unlocks_at,
        paidAt: r.paid_at,
        createdAt: r.created_at,
      }));

      res.json({ settlements });
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'Failed to load payout settlements' });
    }
  }
);

paymentsRouter.post(
  '/api/payments/payout-settlements',
  requireAuth,
  apiMutationLimiter,
  async (req: express.Request, res: express.Response) => {
    try {
      const user = req.authUser!;
      if (!user.isAdmin) {
        return res.status(403).json({
          error:
            'Forbidden: Direct payout settlement ledger writes are restricted to verified server checkout flows or administrators.',
        });
      }
      const supabase = getSupabaseService();
      const incoming = Array.isArray(req.body?.settlements)
        ? req.body.settlements
        : req.body?.settlement
        ? [req.body.settlement]
        : [];
      if (incoming.length === 0) {
        return res.status(400).json({ error: 'No payout settlements provided.' });
      }
      if (!supabase) {
        return res.status(503).json({ error: 'Database unavailable.' });
      }

      const rowsToInsert = incoming.map((s: any) => {
        const sCurrency = normalizeStripeCurrency(s.currency, 'usd');
        const grossCents = Math.max(0, toStripeMinorUnits(Number(s.grossAmount) || 0, sCurrency));
        const feeCents = computePlatformFeeCents(grossCents);
        const netCents = Math.max(0, grossCents - feeCents);
        return {
          order_id: String(s.orderId || `ORD-${Date.now()}`),
          transfer_group: `order_${String(s.orderId || Date.now())}`,
          recipient_entity_type: normalizeEntityType(s.recipientType),
          recipient_entity_id: String(s.recipientId || user.id),
          recipient_name: String(s.recipientName || 'Independent Artist').slice(0, 120),
          payer_user_id: user.id,
          stripe_account_id: isLiveConnectDestination(s.stripeAccountId) ? s.stripeAccountId : null,
          source_module: String(s.sourceModule || 'live_pos'),
          direction: 'incoming',
          payout_status: s.status === 'paid' ? 'paid' : 'pending_confirmation',
          gross_cents: grossCents,
          platform_fee_cents: feeCents,
          net_cents: netCents,
          currency: sCurrency,
          unlocks_at: addSevenDaysIso(),
        };
      });

      const { data: inserted, error } = await supabase
        .from('payout_ledger_entries')
        .insert(rowsToInsert)
        .select();

      if (error) {
        return res.status(500).json({ error: error.message });
      }

      res.json({ success: true, count: inserted?.length || rowsToInsert.length, settlements: inserted || rowsToInsert });
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'Failed to record payout settlements' });
    }
  }
);

// ============================================================
// ANTI-SCALP QR TICKET RESALE CHECKOUT (7.77% FEE + 3% ARTIST / 2% PROMOTER MARKUP SPLIT)
// ============================================================
paymentsRouter.post(
  '/api/payments/create-resale-checkout',
  requireAuth,
  paymentLimiter,
  async (req: express.Request, res: express.Response) => {
    try {
      const buyerId = req.authUser!.id;
      const ticketId = String(req.body?.ticketId || '').trim();
      if (!ticketId) {
        return res.status(400).json({ error: 'ticketId is required.' });
      }

      const supabase = getSupabaseService();
      if (!supabase) {
        return res.status(503).json({ error: 'Database unavailable.' });
      }

      const stripe = await getStripeAsync();
      if (!stripe) {
        return res.status(503).json({ error: 'Stripe is not configured on the server.' });
      }

      const { data: ticket, error: fetchErr } = await supabase
        .from('show_tickets')
        .select('*')
        .eq('id', ticketId)
        .maybeSingle();

      if (fetchErr || !ticket) {
        return res.status(404).json({ error: 'Resale ticket not found.' });
      }
      if (ticket.status !== 'listed_for_resale' || !ticket.resale_price_cents) {
        return res.status(409).json({ error: 'This ticket is no longer listed for resale.' });
      }
      if (String(ticket.owner_user_id) === buyerId) {
        return res.status(400).json({ error: 'You cannot purchase your own resale listing.' });
      }

      const resaleCurrency = await resolveDynamicCurrency(supabase, {
        requestedCurrency: req.body?.currency,
        itemCurrency: ticket.currency,
        bandId: ticket.band_id ? String(ticket.band_id) : undefined,
        sellerId: ticket.owner_user_id ? String(ticket.owner_user_id) : undefined,
        showId: ticket.show_id ? String(ticket.show_id) : undefined,
      });

      const breakdown = computeResaleSettlementBreakdown(
        Number(ticket.face_value_cents) || 0,
        Number(ticket.resale_price_cents)
      );

      const orderId = `RSL-${Date.now()}-${Math.random().toString(36).substring(2, 6).toUpperCase()}`;
      const transferGroup = `order_${orderId}`;
      const safeOrigin = resolveSafeAppOrigin(req);

      const session = await stripe.checkout.sessions.create({
        mode: 'payment',
        client_reference_id: buyerId,
        ...(req.authUser!.email ? { customer_email: req.authUser!.email } : {}),
        line_items: [
          {
            price_data: {
              currency: resaleCurrency,
              product_data: {
                name: `${ticket.show_title || 'Verified Show Pass'} (Resale)`,
                description: `${ticket.venue_name || 'Venue'} • ${ticket.tier_name || 'General Admission'} • Fresh Anti-Scalp QR Issued on Checkout`,
              },
              unit_amount: breakdown.resalePriceCents,
            },
            quantity: 1,
          },
        ],
        payment_intent_data: {
          transfer_group: transferGroup,
          metadata: {
            orderId,
            userId: buyerId,
            orderType: 'ticket_resale',
            ticketId,
            transferGroup,
            currency: resaleCurrency,
          },
        },
        metadata: {
          orderId,
          userId: buyerId,
          orderType: 'ticket_resale',
          ticketId,
          showId: String(ticket.show_id || ''),
          sellerUserId: String(ticket.owner_user_id),
          transferGroup,
          currency: resaleCurrency,
          faceValueCents: String(breakdown.faceValueCents),
          resalePriceCents: String(breakdown.resalePriceCents),
          platformFeeCents: String(breakdown.platformFeeCents),
          artistCutCents: String(breakdown.artistCutCents),
          promoterCutCents: String(breakdown.promoterCutCents),
          sellerNetCents: String(breakdown.sellerNetCents),
          app: 'Nexus-Core',
        },
        success_url: resolveSafeRedirectUrl(
          req.body?.successUrl,
          safeOrigin,
          `/?checkout_success=1&order_id=${encodeURIComponent(orderId)}&order_type=ticket_resale&session_id={CHECKOUT_SESSION_ID}`
        ),
        cancel_url: resolveSafeRedirectUrl(req.body?.cancelUrl, safeOrigin, `/?checkout_canceled=1`),
      });

      await supabase.from('orders').upsert(
        [
          {
            id: orderId,
            user_id: buyerId,
            buyer_id: buyerId,
            order_type: 'ticket_resale',
            status: 'pending',
            credited_amount: 0,
            amount_cents: breakdown.resalePriceCents,
            total_cents: breakdown.resalePriceCents,
            platform_fee_cents: breakdown.platformFeeCents,
            seller_net_cents: breakdown.sellerNetCents,
            currency: resaleCurrency,
            stripe_session_id: session.id,
            transfer_group: transferGroup,
            metadata: {
              ticketId,
              showId: ticket.show_id,
              sellerUserId: ticket.owner_user_id,
              currency: resaleCurrency,
              breakdown,
            },
          },
        ],
        { onConflict: 'id' }
      );

      return res.json({
        url: session.url,
        sessionId: session.id,
        orderId,
        transferGroup,
        breakdown,
      });
    } catch (err: any) {
      console.error('[CREATE RESALE CHECKOUT ERROR]', err);
      return res.status(500).json({ error: err.message || 'Failed to initialize resale checkout.' });
    }
  }
);

// ============================================================
// STREET TEAM FLYER RUNS (3-CHECKPOINT PHOTO PROOF + 48H AUTO-RELEASE)
// ============================================================

export const STREET_TEAM_CHECKPOINTS = ['pickup', 'hourly_progress', 'completion'] as const;
export type StreetTeamCheckpointKey = (typeof STREET_TEAM_CHECKPOINTS)[number];

export const CREATIVE_PACKAGE_CATEGORIES = [
  'Logo Design',
  'Album Covers',
  'Merch Design',
  'Flyer Layout',
  'Lyric Videos',
  'Music Videos',
  'Mix / Master / Stems',
  'Social Promo',
] as const;

export type CreativePackageCategory = (typeof CREATIVE_PACKAGE_CATEGORIES)[number];

function addHoursIso(hours: number, fromDate = new Date()): string {
  return new Date(fromDate.getTime() + hours * 60 * 60 * 1000).toISOString();
}

function isSafeProofMediaUrl(raw: unknown): boolean {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 7_500_000) return false;
  if (trimmed.startsWith('https://')) return true;
  if (trimmed.startsWith('/uploads/')) return true;
  if (/^data:image\/(webp|jpeg|jpg|png);base64,[A-Za-z0-9+/=]+$/.test(trimmed)) return true;
  return false;
}

async function releaseStreetTeamPayout(
  supabase: any,
  stripe: Stripe | null,
  gig: any
): Promise<{ released: boolean; transferResult?: any }> {
  const nowIso = new Date().toISOString();
  const { data: updatedGig } = await supabase
    .from('street_team_gigs')
    .update({
      status: 'approved',
      approved_at: nowIso,
      updated_at: nowIso,
    })
    .eq('id', gig.id)
    .eq('status', 'submitted')
    .select('*')
    .maybeSingle();

  if (!updatedGig) {
    return { released: false };
  }

  let runnerStripeId: string | null = null;
  if (gig.runner_user_id) {
    const resolved = await resolveEntityStripeAccount(supabase, {
      entityType: 'profile',
      sellerId: String(gig.runner_user_id),
    });
    runnerStripeId = resolved.stripeAccountId || null;
  }

  if (gig.order_id) {
    await supabase
      .from('payout_ledger_entries')
      .update({
        payout_status: 'ready_for_payout',
        unlocks_at: nowIso,
        ...(gig.runner_user_id ? { recipient_entity_type: 'profile', recipient_entity_id: String(gig.runner_user_id) } : {}),
        ...(gig.runner_name ? { recipient_name: gig.runner_name } : {}),
        ...(runnerStripeId ? { stripe_account_id: runnerStripeId } : {}),
        updated_at: nowIso,
      })
      .eq('order_id', gig.order_id)
      .eq('source_module', 'STREET_TEAM');

    const transferResult = await executeTransfersForOrder(supabase, stripe, gig.order_id, {
      onlyReady: true,
    });
    return { released: true, transferResult };
  }

  return { released: true };
}

export async function sweepExpiredStreetTeamGigs(
  supabase: any,
  stripe: Stripe | null,
  now = new Date()
): Promise<number> {
  if (!supabase) return 0;
  const { data: submittedGigs } = await supabase
    .from('street_team_gigs')
    .select('*')
    .eq('status', 'submitted')
    .limit(100);

  let releasedCount = 0;
  const nowMs = now.getTime();
  for (const gig of submittedGigs || []) {
    if (gig.disputed_at || !gig.auto_approve_at) continue;
    const dueMs = Date.parse(String(gig.auto_approve_at));
    if (Number.isFinite(dueMs) && dueMs <= nowMs) {
      const res = await releaseStreetTeamPayout(supabase, stripe, gig);
      if (res.released) releasedCount += 1;
    }
  }
  return releasedCount;
}

// 1) List Street Team Gigs (with automatic 48h auto-release sweep)
paymentsRouter.get('/api/street-team/gigs', requireAuth, async (req, res) => {
  try {
    const supabase = getSupabaseService();
    if (!supabase) {
      return res.status(503).json({ error: 'Database unavailable.' });
    }

    const userId = req.authUser!.id;
    const cityFilter = String(req.query.city || '').trim().toLowerCase();
    const showAllCities = String(req.query.showAllCities || 'true').toLowerCase() === 'true';
    const scope = String(req.query.scope || 'all').trim().toLowerCase();

    const stripe = await getStripeAsync().catch(() => null);
    const autoReleasedCount = await sweepExpiredStreetTeamGigs(supabase, stripe);

    const { data, error } = await supabase
      .from('street_team_gigs')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(150);

    if (error) {
      return res.status(500).json({ error: error.message });
    }

    const allRows = (data || []).filter((g: any) => g.status !== 'awaiting_funding' || String(g.poster_user_id) === userId);
    const cities = Array.from(
      new Set(
        allRows
          .filter((g: any) => g.status === 'open' && g.city)
          .map((g: any) => String(g.city).trim())
      )
    ).sort();

    const filtered = allRows.filter((g: any) => {
      if (scope === 'open') {
        if (g.status !== 'open') return false;
      } else if (scope === 'my_runs') {
        if (String(g.runner_user_id || '') !== userId) return false;
      } else if (scope === 'posted') {
        if (String(g.poster_user_id || '') !== userId) return false;
      } else {
        const isParticipant = String(g.poster_user_id || '') === userId || String(g.runner_user_id || '') === userId;
        if (g.status !== 'open' && !isParticipant) return false;
      }

      if (!showAllCities && cityFilter) {
        const gigCity = String(g.city || '').trim().toLowerCase();
        if (!gigCity.includes(cityFilter)) return false;
      }
      return true;
    });

    return res.json({
      gigs: filtered,
      cities,
      autoReleasedCount,
    });
  } catch (err: any) {
    console.error('[STREET TEAM LIST ERROR]', err);
    return res.status(500).json({ error: err.message || 'Failed to load street team gigs.' });
  }
});

// 2) Post & Fund a Street Team Flyer Gig (Stripe Checkout -> orders.order_type = 'creative_gig')
paymentsRouter.post(
  '/api/street-team/gigs',
  requireAuth,
  paymentLimiter,
  async (req, res) => {
    try {
      const userId = req.authUser!.id;
      const supabase = getSupabaseService();
      if (!supabase) {
        return res.status(503).json({ error: 'Database unavailable.' });
      }
      const stripe = await getStripeAsync();
      if (!stripe) {
        return res.status(503).json({ error: 'Stripe is not configured on the server.' });
      }

      const title = String(req.body?.title || '').trim().slice(0, 140);
      const city = String(req.body?.city || '').trim().slice(0, 80);
      const stateProvince = String(req.body?.stateProvince || req.body?.state_province || '').trim().slice(0, 40);
      const rawCountry = String(req.body?.country || '').trim().toUpperCase().slice(0, 8);
      const country = /^[A-Z]{2,3}$/.test(rawCountry) ? rawCountry : '';
      const targetZone = String(req.body?.targetZone || req.body?.target_zone || '').trim().slice(0, 220);
      const pickupAddress = String(req.body?.pickupAddress || req.body?.pickup_address || '').trim().slice(0, 220);
      const flyerCount = Math.round(Number(req.body?.flyerCount ?? req.body?.flyer_count));
      const payoutDollars = Number(req.body?.payoutAmount ?? req.body?.payout_amount);
      const perksDescription = String(req.body?.perksDescription || req.body?.perks_description || '').trim().slice(0, 240);
      const showId = req.body?.showId || req.body?.show_id ? String(req.body.showId || req.body.show_id).trim() : null;
      const posterEntityType = ['promoter', 'band', 'profile'].includes(String(req.body?.posterEntityType || ''))
        ? String(req.body.posterEntityType)
        : 'promoter';
      const posterEntityId = req.body?.posterEntityId ? String(req.body.posterEntityId).trim() : userId;
      const posterName = String(req.body?.posterName || req.authUser!.email || 'Promoter').trim().slice(0, 100);

      if (posterEntityId && stripEntityPrefix(posterEntityId) !== userId && !req.authUser!.isAdmin) {
        const ownsPosterEntity = await assertBandOrEntityOwner(supabase, req.authUser!, posterEntityId);
        if (!ownsPosterEntity) {
          return res.status(403).json({
            error: 'Forbidden: You are not authorized to post street team gigs for this entity.',
          });
        }
      }

      if (!title || !city || !targetZone || !pickupAddress) {
        return res.status(400).json({ error: 'Title, city, target zone, and pickup address are required.' });
      }
      if (!Number.isFinite(flyerCount) || flyerCount < 10 || flyerCount > 50000) {
        return res.status(400).json({ error: 'Flyer count must be between 10 and 50,000.' });
      }

      const gigCurrency = await resolveDynamicCurrency(supabase, {
        requestedCurrency: req.body?.currency,
        bandId: posterEntityType === 'band' ? posterEntityId : undefined,
        sellerId: userId,
        showId: showId ? String(showId) : undefined,
      });
      const gigCurrencyUpper = gigCurrency.toUpperCase();
      const zeroDecGig = isZeroDecimalCurrency(gigCurrency);
      const minGigMajor = zeroDecGig
        ? Math.max(getStripeMinimumMinorUnits(gigCurrency), 500)
        : Math.max(fromStripeMinorUnits(getStripeMinimumMinorUnits(gigCurrency), gigCurrency), 5);
      const maxGigMajor = zeroDecGig ? 1500000 : 10000;
      if (!Number.isFinite(payoutDollars) || payoutDollars < minGigMajor || payoutDollars > maxGigMajor) {
        return res.status(400).json({
          error: `Payout amount must be between ${minGigMajor.toLocaleString()} and ${maxGigMajor.toLocaleString()} ${gigCurrencyUpper}.`,
        });
      }

      const payoutAmountCents = Math.max(
        getStripeMinimumMinorUnits(gigCurrency),
        toStripeMinorUnits(payoutDollars, gigCurrency)
      );
      const platformFeeCents = computePlatformFeeCents(payoutAmountCents);
      const runnerNetCents = Math.max(0, payoutAmountCents - platformFeeCents);

      const orderId = `STG-${Date.now()}-${Math.random().toString(36).substring(2, 6).toUpperCase()}`;
      const transferGroup = `order_${orderId}`;
      const safeOrigin = resolveSafeAppOrigin(req);

      const baseGigRow = {
        poster_user_id: userId,
        poster_entity_type: posterEntityType,
        poster_entity_id: posterEntityId,
        poster_name: posterName,
        show_id: showId,
        title,
        city,
        state_province: stateProvince || null,
        target_zone: targetZone,
        pickup_address: pickupAddress,
        flyer_count: flyerCount,
        payout_amount_cents: payoutAmountCents,
        perks_description: perksDescription || null,
        status: 'awaiting_funding',
        order_id: orderId,
        transfer_group: transferGroup,
        checkpoints: {},
      };

      let { data: createdGig, error: gigErr } = await supabase
        .from('street_team_gigs')
        .insert({
          ...baseGigRow,
          currency: gigCurrencyUpper,
          country: country || null,
        })
        .select('*')
        .single();

      if (gigErr && /column|schema cache/i.test(gigErr.message || '')) {
        const retryRes = await supabase
          .from('street_team_gigs')
          .insert(baseGigRow)
          .select('*')
          .single();
        createdGig = retryRes.data;
        gigErr = retryRes.error;
      }

      if (gigErr || !createdGig) {
        return res.status(500).json({ error: gigErr?.message || 'Failed to create flyer gig.' });
      }

      const session = await stripe.checkout.sessions.create({
        mode: 'payment',
        client_reference_id: userId,
        ...(req.authUser!.email ? { customer_email: req.authUser!.email } : {}),
        line_items: [
          {
            price_data: {
              currency: gigCurrency,
              product_data: {
                name: `Street Team Flyer Run: ${title}`,
                description: `${flyerCount} flyers • ${city}${stateProvince ? `, ${stateProvince}` : ''}${country ? `, ${country}` : ''} • ${targetZone}`,
              },
              unit_amount: payoutAmountCents,
            },
            quantity: 1,
          },
        ],
        payment_intent_data: {
          transfer_group: transferGroup,
          metadata: {
            orderId,
            userId,
            orderType: 'creative_gig',
            subType: 'street_team_gig',
            gigId: String(createdGig.id),
            transferGroup,
            currency: gigCurrency,
          },
        },
        metadata: {
          orderId,
          userId,
          orderType: 'creative_gig',
          subType: 'street_team_gig',
          gigId: String(createdGig.id),
          transferGroup,
          currency: gigCurrency,
          app: 'Nexus-Core',
        },
        success_url: resolveSafeRedirectUrl(
          req.body?.successUrl,
          safeOrigin,
          `/?checkout_success=1&order_id=${encodeURIComponent(orderId)}&order_type=creative_gig&sub_type=street_team_gig&session_id={CHECKOUT_SESSION_ID}`
        ),
        cancel_url: resolveSafeRedirectUrl(req.body?.cancelUrl, safeOrigin, `/?checkout_canceled=1`),
      });

      await supabase
        .from('street_team_gigs')
        .update({ stripe_session_id: session.id })
        .eq('id', createdGig.id);

      await supabase.from('orders').upsert(
        [
          {
            id: orderId,
            user_id: userId,
            buyer_id: userId,
            order_type: 'creative_gig',
            status: 'pending',
            credited_amount: 0,
            amount_cents: payoutAmountCents,
            total_cents: payoutAmountCents,
            platform_fee_cents: platformFeeCents,
            seller_net_cents: runnerNetCents,
            currency: gigCurrency,
            stripe_session_id: session.id,
            transfer_group: transferGroup,
            metadata: {
              subType: 'street_team_gig',
              gigId: createdGig.id,
              city,
              flyerCount,
              showId,
              currency: gigCurrency,
            },
          },
        ],
        { onConflict: 'id' }
      );

      await supabase.from('payout_ledger_entries').insert({
        order_id: orderId,
        transfer_group: transferGroup,
        recipient_entity_type: 'profile',
        recipient_entity_id: 'unclaimed_runner',
        recipient_name: `Street Team Runner (${title})`,
        payer_user_id: userId,
        stripe_account_id: null,
        source_module: 'STREET_TEAM',
        direction: 'incoming',
        payout_status: 'pending_confirmation',
        gross_cents: payoutAmountCents,
        platform_fee_cents: platformFeeCents,
        net_cents: runnerNetCents,
        currency: gigCurrency,
        unlocks_at: addHoursIso(48),
      });

      return res.json({
        url: session.url,
        sessionId: session.id,
        orderId,
        gig: { ...createdGig, currency: createdGig.currency || gigCurrencyUpper, stripe_session_id: session.id },
        payoutSummary: {
          grossCents: payoutAmountCents,
          platformFeeCents,
          runnerNetCents,
          currency: gigCurrencyUpper,
        },
      });
    } catch (err: any) {
      console.error('[CREATE STREET TEAM GIG ERROR]', err);
      return res.status(500).json({ error: err.message || 'Failed to fund street team gig.' });
    }
  }
);

// 3) Claim an Open Street Team Gig
paymentsRouter.post(
  '/api/street-team/gigs/:gigId/claim',
  requireAuth,
  apiMutationLimiter,
  async (req, res) => {
    try {
      const userId = req.authUser!.id;
      const gigId = String(req.params.gigId || '').trim();
      const supabase = getSupabaseService();
      if (!supabase) {
        return res.status(503).json({ error: 'Database unavailable.' });
      }

      const { data: gig } = await supabase
        .from('street_team_gigs')
        .select('*')
        .eq('id', gigId)
        .maybeSingle();

      if (!gig) {
        return res.status(404).json({ error: 'Flyer gig not found.' });
      }
      if (gig.status !== 'open') {
        return res.status(409).json({ error: 'This flyer run is no longer open to claim.' });
      }
      if (String(gig.poster_user_id) === userId) {
        return res.status(400).json({ error: 'You cannot claim your own posted flyer run.' });
      }

      const { data: runnerProfile } = await supabase
        .from('profiles')
        .select('id, display_name, full_name, console_handle, stripe_account_id')
        .eq('id', userId)
        .maybeSingle();

      const runnerName =
        runnerProfile?.display_name ||
        runnerProfile?.full_name ||
        (runnerProfile?.console_handle ? `@${runnerProfile.console_handle}` : req.authUser!.email?.split('@')[0] || 'Street Team Runner');
      const nowIso = new Date().toISOString();

      const { data: claimed, error: claimErr } = await supabase
        .from('street_team_gigs')
        .update({
          status: 'claimed',
          runner_user_id: userId,
          runner_name: runnerName,
          claimed_at: nowIso,
          updated_at: nowIso,
        })
        .eq('id', gigId)
        .eq('status', 'open')
        .select('*')
        .maybeSingle();

      if (claimErr || !claimed) {
        return res.status(409).json({ error: 'Flyer run was already claimed by another runner.' });
      }

      if (claimed.order_id) {
        await supabase
          .from('payout_ledger_entries')
          .update({
            recipient_entity_type: 'profile',
            recipient_entity_id: userId,
            recipient_name: runnerName,
            stripe_account_id: isLiveConnectDestination(runnerProfile?.stripe_account_id)
              ? runnerProfile.stripe_account_id
              : null,
            updated_at: nowIso,
          })
          .eq('order_id', claimed.order_id)
          .eq('source_module', 'STREET_TEAM');
      }

      return res.json({ success: true, gig: claimed });
    } catch (err: any) {
      console.error('[STREET TEAM CLAIM ERROR]', err);
      return res.status(500).json({ error: err.message || 'Failed to claim flyer run.' });
    }
  }
);

// 4) Upload 3-Checkpoint Timestamped & Geotagged Proof Photo (pickup, hourly_progress, completion)
paymentsRouter.post(
  '/api/street-team/gigs/:gigId/checkpoints',
  requireAuth,
  apiMutationLimiter,
  async (req, res) => {
    try {
      const userId = req.authUser!.id;
      const gigId = String(req.params.gigId || '').trim();
      const checkpoint = String(req.body?.checkpoint || '').trim() as StreetTeamCheckpointKey;
      const photoUrl = req.body?.photoUrl;
      const lat = Number(req.body?.lat);
      const lng = Number(req.body?.lng);
      const accuracyM = req.body?.accuracyM !== undefined ? Number(req.body.accuracyM) : null;
      const notes = typeof req.body?.notes === 'string' ? req.body.notes.trim().slice(0, 240) : '';
      const capturedAt =
        typeof req.body?.capturedAt === 'string' && Number.isFinite(Date.parse(req.body.capturedAt))
          ? new Date(req.body.capturedAt).toISOString()
          : new Date().toISOString();

      if (!STREET_TEAM_CHECKPOINTS.includes(checkpoint)) {
        return res.status(400).json({ error: 'Invalid checkpoint. Must be pickup, hourly_progress, or completion.' });
      }
      if (!isSafeProofMediaUrl(photoUrl)) {
        return res.status(400).json({ error: 'A valid compressed proof photo URL or image payload is required.' });
      }
      if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lng) || lng < -180 || lng > 180) {
        return res.status(400).json({ error: 'Valid photo-capture GPS coordinates (lat/lng) are required.' });
      }

      const supabase = getSupabaseService();
      if (!supabase) {
        return res.status(503).json({ error: 'Database unavailable.' });
      }

      const { data: gig } = await supabase
        .from('street_team_gigs')
        .select('*')
        .eq('id', gigId)
        .maybeSingle();

      if (!gig) {
        return res.status(404).json({ error: 'Flyer gig not found.' });
      }
      if (String(gig.runner_user_id || '') !== userId) {
        return res.status(403).json({ error: 'Only the assigned runner can submit proof photos.' });
      }
      if (gig.status !== 'claimed') {
        return res.status(409).json({ error: `Checkpoints cannot be updated while gig status is "${gig.status}".` });
      }

      const existingCheckpoints =
        gig.checkpoints && typeof gig.checkpoints === 'object' ? { ...gig.checkpoints } : {};

      if (checkpoint === 'completion' && (!existingCheckpoints.pickup || !existingCheckpoints.hourly_progress)) {
        return res.status(400).json({
          error: 'Upload both Pickup and Hourly Progress proof photos before submitting Completion.',
        });
      }

      existingCheckpoints[checkpoint] = {
        photo_url: String(photoUrl).trim(),
        lat,
        lng,
        accuracy_m: Number.isFinite(accuracyM) ? Math.round(accuracyM!) : null,
        captured_at: capturedAt,
        notes: notes || null,
      };

      const nowIso = new Date().toISOString();
      const isCompletionSubmit = checkpoint === 'completion';
      const autoApproveAt = isCompletionSubmit ? addHoursIso(48) : null;

      const updatePayload: Record<string, any> = {
        checkpoints: existingCheckpoints,
        updated_at: nowIso,
      };
      if (isCompletionSubmit) {
        updatePayload.status = 'submitted';
        updatePayload.submitted_at = nowIso;
        updatePayload.auto_approve_at = autoApproveAt;
      }

      const { data: updated, error: updErr } = await supabase
        .from('street_team_gigs')
        .update(updatePayload)
        .eq('id', gigId)
        .eq('runner_user_id', userId)
        .select('*')
        .single();

      if (updErr || !updated) {
        return res.status(500).json({ error: updErr?.message || 'Failed to save checkpoint proof.' });
      }

      return res.json({
        success: true,
        submitted: isCompletionSubmit,
        autoApproveAt,
        gig: updated,
      });
    } catch (err: any) {
      console.error('[STREET TEAM CHECKPOINT ERROR]', err);
      return res.status(500).json({ error: err.message || 'Failed to upload checkpoint.' });
    }
  }
);

// 5) Promoter Approval or Post-48h Auto-Release Payout
paymentsRouter.post(
  '/api/street-team/gigs/:gigId/approve',
  requireAuth,
  apiMutationLimiter,
  async (req, res) => {
    try {
      const userId = req.authUser!.id;
      const gigId = String(req.params.gigId || '').trim();
      const supabase = getSupabaseService();
      if (!supabase) {
        return res.status(503).json({ error: 'Database unavailable.' });
      }

      const { data: gig } = await supabase
        .from('street_team_gigs')
        .select('*')
        .eq('id', gigId)
        .maybeSingle();

      if (!gig) {
        return res.status(404).json({ error: 'Flyer gig not found.' });
      }
      if (gig.status !== 'submitted') {
        return res.status(409).json({ error: `Gig cannot be approved from status "${gig.status}".` });
      }

      const isPoster = String(gig.poster_user_id) === userId;
      const isRunner = String(gig.runner_user_id || '') === userId;
      const autoApproveDue =
        Boolean(gig.auto_approve_at) &&
        !gig.disputed_at &&
        Date.parse(String(gig.auto_approve_at)) <= Date.now();

      if (!isPoster && !(isRunner && autoApproveDue)) {
        return res.status(403).json({
          error: 'Only the posting promoter/band can approve early, or the runner after the 48-hour auto-release window.',
        });
      }

      const stripe = await getStripeAsync().catch(() => null);
      const releaseRes = await releaseStreetTeamPayout(supabase, stripe, gig);
      if (!releaseRes.released) {
        return res.status(409).json({ error: 'Gig was already approved.' });
      }

      const { data: refreshed } = await supabase
        .from('street_team_gigs')
        .select('*')
        .eq('id', gigId)
        .maybeSingle();

      return res.json({
        success: true,
        payoutReleased: true,
        gig: refreshed || gig,
        transferResult: releaseRes.transferResult,
      });
    } catch (err: any) {
      console.error('[STREET TEAM APPROVE ERROR]', err);
      return res.status(500).json({ error: err.message || 'Failed to approve gig payout.' });
    }
  }
);

// 6) Promoter Dispute (halts 48h auto-approval)
paymentsRouter.post(
  '/api/street-team/gigs/:gigId/dispute',
  requireAuth,
  apiMutationLimiter,
  async (req, res) => {
    try {
      const userId = req.authUser!.id;
      const gigId = String(req.params.gigId || '').trim();
      const reason = String(req.body?.reason || '').trim().slice(0, 400);
      if (!reason) {
        return res.status(400).json({ error: 'Provide a clear reason to dispute this flyer run.' });
      }

      const supabase = getSupabaseService();
      if (!supabase) {
        return res.status(503).json({ error: 'Database unavailable.' });
      }

      const { data: gig } = await supabase
        .from('street_team_gigs')
        .select('*')
        .eq('id', gigId)
        .maybeSingle();

      if (!gig) return res.status(404).json({ error: 'Flyer gig not found.' });
      if (String(gig.poster_user_id) !== userId) {
        return res.status(403).json({ error: 'Only the posting promoter or band can dispute a submission.' });
      }
      if (gig.status !== 'submitted') {
        return res.status(409).json({ error: 'Only submitted gigs can be disputed.' });
      }

      const nowIso = new Date().toISOString();
      const { data: updated } = await supabase
        .from('street_team_gigs')
        .update({
          status: 'disputed',
          disputed_at: nowIso,
          dispute_reason: reason,
          updated_at: nowIso,
        })
        .eq('id', gigId)
        .eq('status', 'submitted')
        .select('*')
        .maybeSingle();

      if (gig.order_id) {
        await supabase
          .from('payout_ledger_entries')
          .update({ payout_status: 'disputed', updated_at: nowIso })
          .eq('order_id', gig.order_id)
          .eq('source_module', 'STREET_TEAM');
      }

      return res.json({ success: true, gig: updated });
    } catch (err: any) {
      return res.status(500).json({ error: err.message || 'Failed to file dispute.' });
    }
  }
);

// ============================================================
// PRODUCTIZED CREATIVE SERVICE PACKAGES (FIXED-SCOPE 1-CLICK GIGS)
// ============================================================

// 1) Browse or List Own Creative Service Packages
paymentsRouter.get(
  '/api/creative-packages',
  (req, res, next) => {
    if (String(req.query.mine || 'false').toLowerCase() === 'true') {
      return requireAuth(req, res, next);
    }
    return next();
  },
  async (req, res) => {
    try {
      const supabase = getSupabaseService();
      if (!supabase) {
        return res.status(503).json({ error: 'Database unavailable.' });
      }

      const category = String(req.query.category || 'Everything').trim();
      const mineOnly = String(req.query.mine || 'false').toLowerCase() === 'true';
      const creativeIdFilter = String(req.query.creativeId || '').trim();

      let query = supabase
        .from('creative_service_packages')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(100);

      if (mineOnly) {
        if (!req.authUser?.id) {
          return res.status(401).json({ error: 'Authentication required to view your packages.' });
        }
        query = query.eq('owner_user_id', req.authUser.id);
      } else {
        query = query.eq('is_active', true);
      }

    if (category && category !== 'Everything' && category.toLowerCase() !== 'all') {
      query = query.eq('category', category);
    }
    if (creativeIdFilter) {
      query = query.eq('creative_id', creativeIdFilter);
    }

    const { data, error } = await query;
    if (error) {
      return res.status(500).json({ error: error.message });
    }

    return res.json({ packages: data || [] });
  } catch (err: any) {
    console.error('[CREATIVE PACKAGES GET ERROR]', err);
    return res.status(500).json({ error: err.message || 'Failed to load service packages.' });
  }
});

// 2) Publish a Fixed-Scope Service Package (Verified Creatives Only)
paymentsRouter.post(
  '/api/creative-packages',
  requireAuth,
  apiMutationLimiter,
  async (req, res) => {
    try {
      const userId = req.authUser!.id;
      const supabase = getSupabaseService();
      if (!supabase) {
        return res.status(503).json({ error: 'Database unavailable.' });
      }

      // Verify caller has a creative entity record or creative account type
      const { data: creativeRow } = await supabase
        .from('creatives')
        .select('id, name, display_name, user_id')
        .eq('user_id', userId)
        .maybeSingle();

      const { data: profileRow } = await supabase
        .from('profiles')
        .select('id, account_type, display_name, full_name')
        .eq('id', userId)
        .maybeSingle();

      const isVerifiedCreative =
        Boolean(creativeRow) ||
        String(profileRow?.account_type || '').toLowerCase() === 'creative';

      if (!isVerifiedCreative) {
        return res.status(403).json({
          error: 'Only verified creatives can publish fixed-scope service packages.',
        });
      }

      const title = String(req.body?.title || '').trim().slice(0, 140);
      const category = String(req.body?.category || '').trim() as CreativePackageCategory;
      const description = String(req.body?.description || '').trim().slice(0, 600);
      const priceDollars = Number(req.body?.price);
      const turnaroundDays = Math.round(Number(req.body?.turnaroundDays ?? req.body?.turnaround_days ?? 5));
      const revisionsIncluded = Math.round(Number(req.body?.revisionsIncluded ?? req.body?.revisions_included ?? 2));
      const coverImageUrl = req.body?.coverImageUrl || req.body?.cover_image_url || null;
      const rawMaxActive = req.body?.maxActiveOrders ?? req.body?.max_active_orders;
      const maxActiveOrders =
        rawMaxActive !== undefined && rawMaxActive !== null && String(rawMaxActive).trim() !== ''
          ? Math.round(Number(rawMaxActive))
          : null;
      const rawSamples = Array.isArray(req.body?.sampleItems ?? req.body?.sample_items)
        ? (req.body?.sampleItems ?? req.body?.sample_items)
        : [];
      const sanitizedSamples = rawSamples
        .slice(0, 6)
        .map((item: any, idx: number) => ({
          id: String(item?.id || `sample-${idx}`).slice(0, 80),
          title: String(item?.title || 'Portfolio Sample').trim().slice(0, 100),
          imageUrl: String(item?.imageUrl || item?.image_url || '').trim(),
        }))
        .filter((item: { imageUrl: string }) => item.imageUrl && isSafeProofMediaUrl(item.imageUrl));

      const pkgCreateCurrency = normalizeStripeCurrency(req.body?.currency, 'usd');
      const pkgCurrencyUpper = pkgCreateCurrency.toUpperCase();
      const zeroDecPkg = isZeroDecimalCurrency(pkgCreateCurrency);
      const minPkgMajor = zeroDecPkg
        ? Math.max(getStripeMinimumMinorUnits(pkgCreateCurrency), 500)
        : Math.max(fromStripeMinorUnits(getStripeMinimumMinorUnits(pkgCreateCurrency), pkgCreateCurrency), 5);
      const maxPkgMajor = zeroDecPkg ? 5000000 : 25000;

      if (!title) {
        return res.status(400).json({ error: 'Package title is required.' });
      }
      if (!CREATIVE_PACKAGE_CATEGORIES.includes(category)) {
        return res.status(400).json({ error: 'Invalid service package category.' });
      }
      if (!Number.isFinite(priceDollars) || priceDollars < minPkgMajor || priceDollars > maxPkgMajor) {
        return res.status(400).json({
          error: `Package price must be between ${minPkgMajor.toLocaleString()} and ${maxPkgMajor.toLocaleString()} ${pkgCurrencyUpper}.`,
        });
      }
      if (!Number.isFinite(turnaroundDays) || turnaroundDays < 1 || turnaroundDays > 90) {
        return res.status(400).json({ error: 'Turnaround days must be between 1 and 90.' });
      }
      if (!Number.isFinite(revisionsIncluded) || revisionsIncluded < 0 || revisionsIncluded > 20) {
        return res.status(400).json({ error: 'Revisions included must be between 0 and 20.' });
      }
      if (maxActiveOrders !== null && (!Number.isFinite(maxActiveOrders) || maxActiveOrders < 1 || maxActiveOrders > 50)) {
        return res.status(400).json({ error: 'Max active orders cap must be between 1 and 50.' });
      }
      if (coverImageUrl && !isSafeProofMediaUrl(coverImageUrl)) {
        return res.status(400).json({ error: 'Invalid cover image URL.' });
      }

      const creativeId = String(creativeRow?.id || `creative_${userId}`);
      const creativeName = String(
        creativeRow?.display_name ||
          creativeRow?.name ||
          profileRow?.display_name ||
          profileRow?.full_name ||
          'Verified Creative'
      ).slice(0, 120);

      const basePkgRow = {
        creative_id: creativeId,
        owner_user_id: userId,
        creative_name: creativeName,
        title,
        category,
        description: description || null,
        price_cents: toStripeMinorUnits(priceDollars, pkgCreateCurrency),
        turnaround_days: turnaroundDays,
        revisions_included: revisionsIncluded,
        cover_image_url: coverImageUrl ? String(coverImageUrl).trim() : null,
        is_active: true,
      };

      const extendedInsertPayload: Record<string, any> = {
        ...basePkgRow,
        currency: pkgCurrencyUpper,
        ...(maxActiveOrders !== null ? { max_active_orders: maxActiveOrders } : {}),
        ...(sanitizedSamples.length > 0 ? { sample_items: sanitizedSamples } : {}),
      };

      let { data: created, error } = await supabase
        .from('creative_service_packages')
        .insert(extendedInsertPayload)
        .select('*')
        .single();

      if (error && /column|schema cache/i.test(error.message || '')) {
        const retryCurrencyOnly = await supabase
          .from('creative_service_packages')
          .insert({ ...basePkgRow, currency: pkgCurrencyUpper })
          .select('*')
          .single();
        created = retryCurrencyOnly.data;
        error = retryCurrencyOnly.error;

        if (error && /column|schema cache/i.test(error.message || '')) {
          const retryBase = await supabase
            .from('creative_service_packages')
            .insert(basePkgRow)
            .select('*')
            .single();
          created = retryBase.data;
          error = retryBase.error;
        }
      }

      if (error || !created) {
        return res.status(500).json({ error: error?.message || 'Failed to publish service package.' });
      }

      return res.json({
        success: true,
        package: {
          ...created,
          currency: created.currency || pkgCurrencyUpper,
          max_active_orders: created.max_active_orders ?? maxActiveOrders,
          sample_items: Array.isArray(created.sample_items) ? created.sample_items : sanitizedSamples,
        },
      });
    } catch (err: any) {
      console.error('[CREATIVE PACKAGE CREATE ERROR]', err);
      return res.status(500).json({ error: err.message || 'Failed to create service package.' });
    }
  }
);

// 3) Update / Toggle or Delete Own Service Package
paymentsRouter.patch(
  '/api/creative-packages/:packageId',
  requireAuth,
  apiMutationLimiter,
  async (req, res) => {
    try {
      const userId = req.authUser!.id;
      const packageId = String(req.params.packageId || '').trim();
      const supabase = getSupabaseService();
      if (!supabase) return res.status(503).json({ error: 'Database unavailable.' });

      const { data: existing } = await supabase
        .from('creative_service_packages')
        .select('*')
        .eq('id', packageId)
        .maybeSingle();

      if (!existing) return res.status(404).json({ error: 'Service package not found.' });
      if (String(existing.owner_user_id) !== userId) {
        return res.status(403).json({ error: 'You can only modify your own service packages.' });
      }

      const patch: Record<string, any> = { updated_at: new Date().toISOString() };
      if (typeof req.body?.title === 'string' && req.body.title.trim()) {
        patch.title = req.body.title.trim().slice(0, 140);
      }
      if (typeof req.body?.category === 'string' && CREATIVE_PACKAGE_CATEGORIES.includes(req.body.category as any)) {
        patch.category = req.body.category;
      }
      if (typeof req.body?.description === 'string') {
        patch.description = req.body.description.trim().slice(0, 600);
      }
      if (typeof req.body?.currency === 'string' && req.body.currency.trim()) {
        patch.currency = normalizeStripeCurrency(req.body.currency, existing.currency || 'usd').toUpperCase();
      }
      if (req.body?.price !== undefined) {
        const p = Number(req.body.price);
        const patchCurrency = normalizeStripeCurrency(req.body?.currency || existing.currency, 'usd');
        const zeroDecPatch = isZeroDecimalCurrency(patchCurrency);
        const minPrice = zeroDecPatch
          ? Math.max(getStripeMinimumMinorUnits(patchCurrency), 500)
          : Math.max(fromStripeMinorUnits(getStripeMinimumMinorUnits(patchCurrency), patchCurrency), 5);
        const maxPrice = zeroDecPatch ? 5000000 : 25000;
        if (!Number.isFinite(p) || p < minPrice || p > maxPrice) {
          return res.status(400).json({
            error: `Price must be between ${minPrice.toLocaleString()} and ${maxPrice.toLocaleString()} ${patchCurrency.toUpperCase()}.`,
          });
        }
        patch.price_cents = toStripeMinorUnits(p, patchCurrency);
        patch.currency = patchCurrency.toUpperCase();
      }
      if (req.body?.turnaroundDays !== undefined) {
        patch.turnaround_days = Math.min(90, Math.max(1, Math.round(Number(req.body.turnaroundDays))));
      }
      if (req.body?.revisionsIncluded !== undefined) {
        patch.revisions_included = Math.min(20, Math.max(0, Math.round(Number(req.body.revisionsIncluded))));
      }
      if (typeof req.body?.isActive === 'boolean') {
        patch.is_active = req.body.isActive;
      }
      if (req.body?.maxActiveOrders !== undefined || req.body?.max_active_orders !== undefined) {
        const rawCap = req.body?.maxActiveOrders ?? req.body?.max_active_orders;
        if (rawCap === null || String(rawCap).trim() === '') {
          patch.max_active_orders = null;
        } else {
          const parsedCap = Math.round(Number(rawCap));
          if (!Number.isFinite(parsedCap) || parsedCap < 1 || parsedCap > 50) {
            return res.status(400).json({ error: 'Max active orders cap must be between 1 and 50.' });
          }
          patch.max_active_orders = parsedCap;
        }
      }
      if (Array.isArray(req.body?.sampleItems ?? req.body?.sample_items)) {
        const rawSamples = req.body?.sampleItems ?? req.body?.sample_items;
        patch.sample_items = rawSamples
          .slice(0, 6)
          .map((item: any, idx: number) => ({
            id: String(item?.id || `sample-${idx}`).slice(0, 80),
            title: String(item?.title || 'Portfolio Sample').trim().slice(0, 100),
            imageUrl: String(item?.imageUrl || item?.image_url || '').trim(),
          }))
          .filter((item: { imageUrl: string }) => item.imageUrl && isSafeProofMediaUrl(item.imageUrl));
      }

      let { data: updated, error } = await supabase
        .from('creative_service_packages')
        .update(patch)
        .eq('id', packageId)
        .eq('owner_user_id', userId)
        .select('*')
        .single();

      if (error && /column|schema cache/i.test(error.message || '')) {
        const {
          currency: _dropCurr,
          max_active_orders: _dropCap,
          sample_items: _dropSamples,
          ...fallbackPatch
        } = patch;
        const retry = await supabase
          .from('creative_service_packages')
          .update(fallbackPatch)
          .eq('id', packageId)
          .eq('owner_user_id', userId)
          .select('*')
          .single();
        updated = retry.data;
        error = retry.error;
      }

      if (error) return res.status(500).json({ error: error.message });
      return res.json({ success: true, package: updated });
    } catch (err: any) {
      return res.status(500).json({ error: err.message || 'Failed to update package.' });
    }
  }
);

paymentsRouter.delete(
  '/api/creative-packages/:packageId',
  requireAuth,
  apiMutationLimiter,
  async (req, res) => {
    try {
      const userId = req.authUser!.id;
      const packageId = String(req.params.packageId || '').trim();
      const supabase = getSupabaseService();
      if (!supabase) return res.status(503).json({ error: 'Database unavailable.' });

      const { data: existing } = await supabase
        .from('creative_service_packages')
        .select('id, owner_user_id')
        .eq('id', packageId)
        .maybeSingle();

      if (!existing) return res.status(404).json({ error: 'Service package not found.' });
      if (String(existing.owner_user_id) !== userId) {
        return res.status(403).json({ error: 'You can only delete your own service packages.' });
      }

      await supabase
        .from('creative_service_packages')
        .delete()
        .eq('id', packageId)
        .eq('owner_user_id', userId);

      return res.json({ success: true });
    } catch (err: any) {
      return res.status(500).json({ error: err.message || 'Failed to delete package.' });
    }
  }
);

// 4) 1-Click Order Creative Service Package via Stripe Checkout (7.77% Fee / 92.23% Creative Net)
paymentsRouter.post(
  '/api/creative-packages/:packageId/order',
  requireAuth,
  paymentLimiter,
  async (req, res) => {
    try {
      const buyerId = req.authUser!.id;
      const packageId = String(req.params.packageId || '').trim();
      const projectBrief = String(req.body?.projectBrief || '').trim().slice(0, 1000);
      const buyerName = String(req.body?.buyerName || req.authUser!.email?.split('@')[0] || 'Band / Promoter').slice(0, 100);

      const supabase = getSupabaseService();
      if (!supabase) return res.status(503).json({ error: 'Database unavailable.' });
      const stripe = await getStripeAsync();
      if (!stripe) return res.status(503).json({ error: 'Stripe is not configured on the server.' });

      const { data: pkg, error: fetchErr } = await supabase
        .from('creative_service_packages')
        .select('*')
        .eq('id', packageId)
        .maybeSingle();

      if (fetchErr || !pkg || !pkg.is_active) {
        return res.status(404).json({ error: 'Active service package not found.' });
      }
      if (String(pkg.owner_user_id) === buyerId) {
        return res.status(400).json({ error: 'You cannot order your own service package.' });
      }

      const maxActiveOrdersCap = Number(pkg.max_active_orders || 0);
      if (Number.isFinite(maxActiveOrdersCap) && maxActiveOrdersCap > 0) {
        const { data: activeOrders } = await supabase
          .from('creative_package_orders')
          .select('id, status')
          .eq('package_id', pkg.id)
          .in('status', ['funded', 'delivered']);
        if (Array.isArray(activeOrders) && activeOrders.length >= maxActiveOrdersCap) {
          return res.status(409).json({
            error: `This package has reached its max active order cap (${maxActiveOrdersCap}). Check back soon or request a custom quote.`,
          });
        }
      }

      // Always trust the package's stored currency so callers cannot tamper with checkout currency
      const pkgCurrency = pkg.currency
        ? normalizeStripeCurrency(pkg.currency, 'usd')
        : await resolveDynamicCurrency(supabase, {
            itemCurrency: pkg.currency,
            sellerId: String(pkg.owner_user_id),
          });
      const pkgCurrencyUpper = pkgCurrency.toUpperCase();
      const priceCents = Number(pkg.price_cents);
      const platformFeeCents = computePlatformFeeCents(priceCents);
      const creativeNetCents = Math.max(0, priceCents - platformFeeCents);
      const orderId = `CPK-${Date.now()}-${Math.random().toString(36).substring(2, 6).toUpperCase()}`;
      const transferGroup = `order_${orderId}`;
      const safeOrigin = resolveSafeAppOrigin(req);

      const creativeAccount = await resolveEntityStripeAccount(supabase, {
        entityType: 'creative',
        sellerId: String(pkg.owner_user_id),
      });

      const basePkgOrderRow = {
        package_id: pkg.id,
        creative_id: pkg.creative_id,
        creative_user_id: pkg.owner_user_id,
        buyer_user_id: buyerId,
        buyer_name: buyerName,
        package_title: pkg.title,
        category: pkg.category,
        price_cents: priceCents,
        order_id: orderId,
        transfer_group: transferGroup,
        project_brief: projectBrief || null,
        status: 'awaiting_payment',
      };

      let { data: pkgOrder, error: orderRowErr } = await supabase
        .from('creative_package_orders')
        .insert({ ...basePkgOrderRow, currency: pkgCurrencyUpper })
        .select('*')
        .single();

      if (orderRowErr && /column|schema cache/i.test(orderRowErr.message || '')) {
        const retry = await supabase
          .from('creative_package_orders')
          .insert(basePkgOrderRow)
          .select('*')
          .single();
        pkgOrder = retry.data;
        orderRowErr = retry.error;
      }

      if (orderRowErr || !pkgOrder) {
        return res.status(500).json({ error: orderRowErr?.message || 'Failed to initialize package order.' });
      }

      const session = await stripe.checkout.sessions.create({
        mode: 'payment',
        client_reference_id: buyerId,
        ...(req.authUser!.email ? { customer_email: req.authUser!.email } : {}),
        line_items: [
          {
            price_data: {
              currency: pkgCurrency,
              product_data: {
                name: `${pkg.title} — ${pkg.creative_name}`,
                description: `${pkg.category} • ${pkg.turnaround_days}-Day Turnaround • ${pkg.revisions_included} Revisions`,
                ...(pkg.cover_image_url && String(pkg.cover_image_url).startsWith('https://')
                  ? { images: [String(pkg.cover_image_url)] }
                  : {}),
              },
              unit_amount: priceCents,
            },
            quantity: 1,
          },
        ],
        payment_intent_data: {
          transfer_group: transferGroup,
          metadata: {
            orderId,
            userId: buyerId,
            orderType: 'creative_gig',
            subType: 'creative_package_order',
            packageId: String(pkg.id),
            packageOrderId: String(pkgOrder.id),
            transferGroup,
            currency: pkgCurrency,
          },
        },
        metadata: {
          orderId,
          userId: buyerId,
          orderType: 'creative_gig',
          subType: 'creative_package_order',
          packageId: String(pkg.id),
          packageOrderId: String(pkgOrder.id),
          transferGroup,
          currency: pkgCurrency,
          app: 'Nexus-Core',
        },
        success_url: resolveSafeRedirectUrl(
          req.body?.successUrl,
          safeOrigin,
          `/?checkout_success=1&order_id=${encodeURIComponent(orderId)}&order_type=creative_gig&sub_type=creative_package_order&session_id={CHECKOUT_SESSION_ID}`
        ),
        cancel_url: resolveSafeRedirectUrl(req.body?.cancelUrl, safeOrigin, `/?checkout_canceled=1`),
      });

      await supabase
        .from('creative_package_orders')
        .update({ stripe_session_id: session.id })
        .eq('id', pkgOrder.id);

      await supabase.from('orders').upsert(
        [
          {
            id: orderId,
            user_id: buyerId,
            buyer_id: buyerId,
            order_type: 'creative_gig',
            status: 'pending',
            credited_amount: 0,
            amount_cents: priceCents,
            total_cents: priceCents,
            platform_fee_cents: platformFeeCents,
            seller_net_cents: creativeNetCents,
            currency: pkgCurrency,
            stripe_session_id: session.id,
            transfer_group: transferGroup,
            metadata: {
              subType: 'creative_package_order',
              packageId: pkg.id,
              packageOrderId: pkgOrder.id,
              creativeId: pkg.creative_id,
              currency: pkgCurrency,
            },
          },
        ],
        { onConflict: 'id' }
      );

      await supabase.from('payout_ledger_entries').insert({
        order_id: orderId,
        transfer_group: transferGroup,
        recipient_entity_type: 'creative',
        recipient_entity_id: String(pkg.creative_id),
        recipient_name: pkg.creative_name,
        payer_user_id: buyerId,
        stripe_account_id: creativeAccount.stripeAccountId || null,
        source_module: 'CREATIVE_GIG',
        direction: 'incoming',
        payout_status: 'pending_confirmation',
        gross_cents: priceCents,
        platform_fee_cents: platformFeeCents,
        net_cents: creativeNetCents,
        currency: pkgCurrency,
        unlocks_at: addSevenDaysIso(),
      });

      return res.json({
        url: session.url,
        sessionId: session.id,
        orderId,
        packageOrder: { ...pkgOrder, currency: pkgOrder.currency || pkgCurrencyUpper, stripe_session_id: session.id },
        payoutSummary: {
          grossCents: priceCents,
          platformFeeCents,
          creativeNetCents,
          currency: pkgCurrencyUpper,
        },
      });
    } catch (err: any) {
      console.error('[CREATIVE PACKAGE ORDER ERROR]', err);
      return res.status(500).json({ error: err.message || 'Failed to order service package.' });
    }
  }
);

// 5) List My Creative Package Orders (Buyer or Creative)
paymentsRouter.get('/api/creative-package-orders', requireAuth, async (req, res) => {
  try {
    const userId = req.authUser!.id;
    const supabase = getSupabaseService();
    if (!supabase) return res.status(503).json({ error: 'Database unavailable.' });

    const { data, error } = await supabase
      .from('creative_package_orders')
      .select('*')
      .or(`buyer_user_id.eq.${userId},creative_user_id.eq.${userId}`)
      .order('created_at', { ascending: false })
      .limit(100);

    if (error) return res.status(500).json({ error: error.message });
    return res.json({ orders: data || [] });
  } catch (err: any) {
    return res.status(500).json({ error: err.message || 'Failed to load package orders.' });
  }
});

// 6) Dual-Side File Delivery Confirmation -> Releases 92.23% Net Payout to Creative's Stripe Account
paymentsRouter.post(
  '/api/creative-package-orders/:packageOrderId/confirm-delivery',
  requireAuth,
  apiMutationLimiter,
  async (req, res) => {
    try {
      const userId = req.authUser!.id;
      const packageOrderId = String(req.params.packageOrderId || '').trim();
      const deliveryUrl = typeof req.body?.deliveryUrl === 'string' ? req.body.deliveryUrl.trim().slice(0, 500) : '';

      if (deliveryUrl && !deliveryUrl.startsWith('https://')) {
        return res.status(400).json({ error: 'Delivery file link must be a valid https:// URL.' });
      }

      const supabase = getSupabaseService();
      if (!supabase) return res.status(503).json({ error: 'Database unavailable.' });

      const { data: pkgOrder } = await supabase
        .from('creative_package_orders')
        .select('*')
        .eq('id', packageOrderId)
        .maybeSingle();

      if (!pkgOrder) {
        return res.status(404).json({ error: 'Service package order not found.' });
      }
      const isCreative = String(pkgOrder.creative_user_id) === userId;
      const isBuyer = String(pkgOrder.buyer_user_id) === userId;
      if (!isCreative && !isBuyer) {
        return res.status(403).json({ error: 'Only the ordering band/promoter or creative can confirm delivery.' });
      }
      if (pkgOrder.status === 'awaiting_payment' || pkgOrder.status === 'cancelled') {
        return res.status(409).json({ error: 'Order must be funded before confirming delivery.' });
      }
      if (pkgOrder.status === 'completed') {
        return res.json({ success: true, released: true, packageOrder: pkgOrder });
      }

      const nowIso = new Date().toISOString();
      const nextCreativeConfirmed = isCreative
        ? pkgOrder.creative_confirmed_delivery_at || nowIso
        : pkgOrder.creative_confirmed_delivery_at;
      const nextBuyerConfirmed = isBuyer
        ? pkgOrder.buyer_confirmed_delivery_at || nowIso
        : pkgOrder.buyer_confirmed_delivery_at;
      const bothConfirmed = Boolean(nextCreativeConfirmed && nextBuyerConfirmed);

      const updatePayload: Record<string, any> = {
        creative_confirmed_delivery_at: nextCreativeConfirmed || null,
        buyer_confirmed_delivery_at: nextBuyerConfirmed || null,
        status: bothConfirmed ? 'completed' : 'delivered',
        ...(deliveryUrl ? { delivery_url: deliveryUrl } : {}),
        ...(bothConfirmed ? { released_at: nowIso } : {}),
        updated_at: nowIso,
      };

      const { data: updatedOrder, error: updErr } = await supabase
        .from('creative_package_orders')
        .update(updatePayload)
        .eq('id', packageOrderId)
        .select('*')
        .single();

      if (updErr || !updatedOrder) {
        return res.status(500).json({ error: updErr?.message || 'Failed to update delivery confirmation.' });
      }

      let transferResult: any = null;
      if (bothConfirmed && pkgOrder.order_id) {
        const creativeAccount = await resolveEntityStripeAccount(supabase, {
          entityType: 'creative',
          sellerId: String(pkgOrder.creative_user_id),
        });
        await supabase
          .from('payout_ledger_entries')
          .update({
            payout_status: 'ready_for_payout',
            unlocks_at: nowIso,
            ...(creativeAccount.stripeAccountId ? { stripe_account_id: creativeAccount.stripeAccountId } : {}),
            updated_at: nowIso,
          })
          .eq('order_id', pkgOrder.order_id)
          .eq('source_module', 'CREATIVE_GIG');

        const stripe = await getStripeAsync().catch(() => null);
        transferResult = await executeTransfersForOrder(supabase, stripe, pkgOrder.order_id, {
          onlyReady: true,
        });
      }

      return res.json({
        success: true,
        bothConfirmed,
        released: bothConfirmed,
        packageOrder: updatedOrder,
        transferResult,
      });
    } catch (err: any) {
      console.error('[CREATIVE PACKAGE CONFIRM DELIVERY ERROR]', err);
      return res.status(500).json({ error: err.message || 'Failed to confirm delivery.' });
    }
  }
);

// ============================================================
// SHOP & SCENE EXCHANGE CLOSET — TWO-SIDED DELIVERY / PICKUP CONFIRMATION
// ============================================================

export async function sweepExpiredShopOrders(
  supabase: any,
  stripe: Stripe | null,
  now: Date = new Date()
): Promise<number> {
  if (!supabase) return 0;
  const { data: rows } = await supabase
    .from('payout_ledger_entries')
    .select('*')
    .in('source_module', ['distro_shop', 'CLOSET_P2P'])
    .eq('payout_status', 'pending_confirmation')
    .limit(100);

  let advancedCount = 0;
  const nowMs = now.getTime();
  const nowIso = now.toISOString();

  for (const entry of rows || []) {
    if (entry.disputed_at || !entry.unlocks_at) continue;
    const dueMs = Date.parse(String(entry.unlocks_at));
    if (!Number.isFinite(dueMs) || dueMs > nowMs) continue;

    // 7-day auto-advance: promote to ready_for_payout and attempt transfer if seller connected
    await supabase
      .from('payout_ledger_entries')
      .update({
        payout_status: 'ready_for_payout',
        confirmed_at: entry.confirmed_at || nowIso,
        updated_at: nowIso,
      })
      .eq('id', entry.id)
      .eq('payout_status', 'pending_confirmation');

    if (entry.order_id && stripe) {
      await executeTransfersForOrder(supabase, stripe, entry.order_id, { onlyReady: true });
    }
    advancedCount += 1;
  }

  return advancedCount;
}

// 1) List Buyer & Seller Shop / Closet Orders (with 7-day auto-advance sweep)
paymentsRouter.get('/api/shop/orders', requireAuth, async (req, res) => {
  try {
    const user = req.authUser!;
    const supabase = getSupabaseService();
    if (!supabase) return res.status(503).json({ error: 'Database unavailable.' });

    const stripe = await getStripeAsync().catch(() => null);
    const autoAdvancedCount = await sweepExpiredShopOrders(supabase, stripe);
    const ownedIds = await getUserOwnedEntityIds(supabase, user);

    const { data: ledgerRows, error } = await supabase
      .from('payout_ledger_entries')
      .select('*')
      .in('source_module', ['distro_shop', 'CLOSET_P2P'])
      .order('created_at', { ascending: false })
      .limit(150);

    if (error) return res.status(500).json({ error: error.message });

    const visible = (ledgerRows || []).filter((row: any) => {
      if (user.isAdmin) return true;
      const isBuyer = String(row.payer_user_id || '') === user.id;
      const isSeller = hasAnyOwnershipMatch(user, ownedIds, [row.recipient_entity_id, row.label_id]);
      return isBuyer || isSeller;
    });

    const mapped = visible.map((row: any) => {
      const isBuyer = String(row.payer_user_id || '') === user.id;
      const isSeller = hasAnyOwnershipMatch(user, ownedIds, [row.recipient_entity_id, row.label_id]);
      return {
        ...row,
        caller_role: isBuyer && isSeller ? 'both' : isSeller ? 'seller' : 'buyer',
      };
    });

    return res.json({ orders: mapped, autoAdvancedCount });
  } catch (err: any) {
    console.error('[SHOP ORDERS LIST ERROR]', err);
    return res.status(500).json({ error: err.message || 'Failed to load shop orders.' });
  }
});

// 2) Two-Sided Buyer + Seller Delivery / Local Pickup Confirmation (Releases 92.23% Net Payout)
paymentsRouter.post(
  '/api/shop/orders/:ledgerId/confirm-delivery',
  requireAuth,
  apiMutationLimiter,
  async (req, res) => {
    try {
      const user = req.authUser!;
      const ledgerId = String(req.params.ledgerId || '').trim();
      const supabase = getSupabaseService();
      if (!supabase) return res.status(503).json({ error: 'Database unavailable.' });

      let { data: entry } = await supabase
        .from('payout_ledger_entries')
        .select('*')
        .eq('id', ledgerId)
        .maybeSingle();

      if (!entry) {
        const fallback = await supabase
          .from('payout_ledger_entries')
          .select('*')
          .eq('order_id', ledgerId)
          .in('source_module', ['distro_shop', 'CLOSET_P2P'])
          .maybeSingle();
        entry = fallback.data;
      }

      if (!entry) {
        return res.status(404).json({ error: 'Shop or Closet payout order not found.' });
      }
      if (!['distro_shop', 'CLOSET_P2P'].includes(String(entry.source_module || ''))) {
        return res.status(400).json({ error: 'This endpoint only confirms Official Shop or Closet orders.' });
      }

      const ownedIds = await getUserOwnedEntityIds(supabase, user);
      const isBuyer = String(entry.payer_user_id || '') === user.id;
      const isSeller = hasAnyOwnershipMatch(user, ownedIds, [entry.recipient_entity_id, entry.label_id]);

      if (!user.isAdmin && !isBuyer && !isSeller) {
        return res.status(403).json({
          error: 'Only the Buyer or Seller can confirm delivery or local pickup for this order.',
        });
      }

      if (entry.payout_status === 'paid') {
        return res.json({ success: true, bothConfirmed: true, released: true, entry });
      }
      if (entry.payout_status === 'disputed' || entry.payout_status === 'refunded') {
        return res.status(409).json({
          error: `Order cannot be confirmed while status is "${entry.payout_status}".`,
        });
      }

      const nowIso = new Date().toISOString();
      const nextBuyerConfirmed = isBuyer ? entry.buyer_confirmed_at || nowIso : entry.buyer_confirmed_at;
      const nextSellerConfirmed = isSeller ? entry.recipient_confirmed_at || nowIso : entry.recipient_confirmed_at;
      const bothConfirmed = Boolean(nextBuyerConfirmed && nextSellerConfirmed);

      let resolvedStripeAccountId = entry.stripe_account_id;
      if (bothConfirmed && !isLiveConnectDestination(resolvedStripeAccountId)) {
        const resolved = await resolveEntityStripeAccount(supabase, {
          entityType: normalizeEntityType(entry.recipient_entity_type),
          entityId: entry.recipient_entity_id,
          sellerId: entry.recipient_entity_id,
        });
        resolvedStripeAccountId = resolved.stripeAccountId || resolvedStripeAccountId;
      }

      const updatePayload: Record<string, any> = {
        buyer_confirmed_at: nextBuyerConfirmed || null,
        recipient_confirmed_at: nextSellerConfirmed || null,
        payout_status: bothConfirmed ? 'ready_for_payout' : 'pending_confirmation',
        ...(bothConfirmed ? { confirmed_at: nowIso, unlocks_at: nowIso } : {}),
        ...(resolvedStripeAccountId ? { stripe_account_id: resolvedStripeAccountId } : {}),
        updated_at: nowIso,
      };

      const { data: updatedEntry, error: updErr } = await supabase
        .from('payout_ledger_entries')
        .update(updatePayload)
        .eq('id', entry.id)
        .select('*')
        .single();

      if (updErr || !updatedEntry) {
        return res.status(500).json({ error: updErr?.message || 'Failed to record confirmation.' });
      }

      let transferResult: any = null;
      if (bothConfirmed && entry.order_id) {
        const stripe = await getStripeAsync().catch(() => null);
        transferResult = await executeTransfersForOrder(supabase, stripe, entry.order_id, {
          onlyReady: true,
        });
      }

      return res.json({
        success: true,
        bothConfirmed,
        released: bothConfirmed,
        entry: updatedEntry,
        transferResult,
      });
    } catch (err: any) {
      console.error('[SHOP CONFIRM DELIVERY ERROR]', err);
      return res.status(500).json({ error: err.message || 'Failed to confirm order delivery.' });
    }
  }
);



