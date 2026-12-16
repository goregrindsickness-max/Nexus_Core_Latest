import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { dataDir } from '../lib/clients';

export type PromoDurationPreset = '1_month' | '6_months' | '1_year' | 'lifetime';
export type PromoGrantTier = 'touring_pro' | 'touring_pro_plus';

export interface PromoRedemptionEntry {
  userId: string;
  userEmail?: string | null;
  redeemedAt: string;
  expiresAt: string | null;
}

export interface BillingPromoCodeRecord {
  code: string;
  tier: PromoGrantTier;
  durationPreset: PromoDurationPreset;
  durationDays: number | null; // null when lifetime
  isLifetime: boolean;
  maxUses: number;
  usesCount: number;
  isActive: boolean;
  note: string;
  createdBy: string;
  createdAt: string;
  redemptions: PromoRedemptionEntry[];
}

export interface ProfilePromoGrant {
  code: string;
  tier: PromoGrantTier;
  durationPreset: PromoDurationPreset;
  grantedAt: string;
  expiresAt: string | null;
  isLifetime: boolean;
}

export const PROMO_DURATION_DAYS: Record<PromoDurationPreset, number | null> = {
  '1_month': 30,
  '6_months': 180,
  '1_year': 365,
  lifetime: null,
};

export const PROMO_DURATION_LABELS: Record<PromoDurationPreset, string> = {
  '1_month': '1 Free Month',
  '6_months': '6 Free Months',
  '1_year': '1 Free Year',
  lifetime: 'Free for Life',
};

const DURATION_PREFIX: Record<PromoDurationPreset, string> = {
  '1_month': '1M',
  '6_months': '6M',
  '1_year': '1Y',
  lifetime: 'LIFE',
};

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const CUSTOM_CODE_REGEX = /^[A-Z0-9-]{4,32}$/;

const defaultStoreFile = () => path.join(dataDir, 'billing_promo_codes.json');

export function normalizePromoCodeInput(raw: unknown): string {
  return String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '-');
}

export function normalizePromoTier(raw: unknown): PromoGrantTier {
  const cleaned = String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/-/g, '_');
  if (cleaned === 'touring_pro_plus' || cleaned === 'band_pro_plus') {
    return 'touring_pro_plus';
  }
  return 'touring_pro';
}

export function normalizePromoDuration(raw: unknown): PromoDurationPreset | null {
  const cleaned = String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
  if (cleaned === '1_month' || cleaned === '1m' || cleaned === 'month' || cleaned === '30d') {
    return '1_month';
  }
  if (cleaned === '6_months' || cleaned === '6m' || cleaned === 'half_year' || cleaned === '180d') {
    return '6_months';
  }
  if (cleaned === '1_year' || cleaned === '1y' || cleaned === 'year' || cleaned === '12_months' || cleaned === '365d') {
    return '1_year';
  }
  if (cleaned === 'lifetime' || cleaned === 'life' || cleaned === 'forever') {
    return 'lifetime';
  }
  return null;
}

export function generateSecurePromoCode(durationPreset: PromoDurationPreset): string {
  const bytes = crypto.randomBytes(8);
  let suffix = '';
  for (let i = 0; i < 8; i++) {
    suffix += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  }
  return `NEXUS-${DURATION_PREFIX[durationPreset]}-${suffix}`;
}

export function readPromoCodesFromStore(storePath: string = defaultStoreFile()): BillingPromoCodeRecord[] {
  try {
    if (!fs.existsSync(storePath)) return [];
    const raw = fs.readFileSync(storePath, 'utf8');
    if (!raw.trim()) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function writePromoCodesToStore(
  records: BillingPromoCodeRecord[],
  storePath: string = defaultStoreFile()
): void {
  const dir = path.dirname(storePath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  const tmpPath = `${storePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(records, null, 2), 'utf8');
  fs.renameSync(tmpPath, storePath);
}

export function createPromoCodeRecord(
  params: {
    tier?: unknown;
    durationPreset?: unknown;
    maxUses?: unknown;
    customCode?: unknown;
    note?: unknown;
    createdBy: string;
  },
  storePath: string = defaultStoreFile()
): { record?: BillingPromoCodeRecord; error?: string } {
  const durationPreset = normalizePromoDuration(params.durationPreset ?? '1_month');
  if (!durationPreset) {
    return { error: 'Invalid duration preset. Choose 1_month, 6_months, 1_year, or lifetime.' };
  }

  const tier = normalizePromoTier(params.tier ?? 'touring_pro');
  const rawMaxUses = Number(params.maxUses ?? 1);
  const maxUses =
    Number.isFinite(rawMaxUses) && rawMaxUses >= 1
      ? Math.min(500, Math.floor(rawMaxUses))
      : 1;

  const note = String(params.note || '').trim().slice(0, 140);
  const existing = readPromoCodesFromStore(storePath);

  let code = '';
  if (params.customCode && String(params.customCode).trim()) {
    code = normalizePromoCodeInput(params.customCode);
    if (!CUSTOM_CODE_REGEX.test(code)) {
      return {
        error: 'Custom promo code must be 4–32 characters using letters, numbers, and hyphens only.',
      };
    }
    if (existing.some((entry) => entry.code === code)) {
      return { error: `Promo code "${code}" already exists.` };
    }
  } else {
    for (let attempt = 0; attempt < 10; attempt++) {
      const candidate = generateSecurePromoCode(durationPreset);
      if (!existing.some((entry) => entry.code === candidate)) {
        code = candidate;
        break;
      }
    }
    if (!code) {
      return { error: 'Failed to generate a unique promo code. Please retry.' };
    }
  }

  const durationDays = PROMO_DURATION_DAYS[durationPreset];
  const record: BillingPromoCodeRecord = {
    code,
    tier,
    durationPreset,
    durationDays,
    isLifetime: durationPreset === 'lifetime',
    maxUses,
    usesCount: 0,
    isActive: true,
    note,
    createdBy: params.createdBy,
    createdAt: new Date().toISOString(),
    redemptions: [],
  };

  writePromoCodesToStore([record, ...existing], storePath);
  return { record };
}

export function revokePromoCodeRecord(
  rawCode: string,
  storePath: string = defaultStoreFile()
): { revoked: boolean; record?: BillingPromoCodeRecord; error?: string } {
  const code = normalizePromoCodeInput(rawCode);
  if (!code) {
    return { revoked: false, error: 'Promo code is required.' };
  }
  const records = readPromoCodesFromStore(storePath);
  const idx = records.findIndex((r) => r.code === code);
  if (idx === -1) {
    return { revoked: false, error: 'Promo code not found.' };
  }
  const updated: BillingPromoCodeRecord = {
    ...records[idx],
    isActive: false,
  };
  records[idx] = updated;
  writePromoCodesToStore(records, storePath);
  return { revoked: true, record: updated };
}

export function redeemPromoCodeForUser(
  params: {
    code: unknown;
    userId: string;
    userEmail?: string | null;
    existingPromoGrant?: ProfilePromoGrant | null;
    nowMs?: number;
  },
  storePath: string = defaultStoreFile()
): {
  grant?: ProfilePromoGrant;
  record?: BillingPromoCodeRecord;
  durationLabel?: string;
  error?: string;
  statusCode?: number;
} {
  const normalizedCode = normalizePromoCodeInput(params.code);
  if (!normalizedCode || normalizedCode.length < 4 || normalizedCode.length > 48) {
    return { error: 'Please enter a valid promo code.', statusCode: 400 };
  }

  const records = readPromoCodesFromStore(storePath);
  const idx = records.findIndex((r) => r.code === normalizedCode);
  if (idx === -1) {
    return { error: 'Promo code not found or invalid.', statusCode: 404 };
  }

  const record = records[idx];
  if (!record.isActive) {
    return { error: 'This promo code is no longer active.', statusCode: 409 };
  }

  const alreadyRedeemed = (record.redemptions || []).some(
    (entry) => String(entry.userId) === String(params.userId)
  );
  if (alreadyRedeemed) {
    return { error: 'You have already redeemed this promo code.', statusCode: 409 };
  }

  if (record.usesCount >= record.maxUses) {
    return { error: 'This promo code has already reached its redemption limit.', statusCode: 409 };
  }

  const nowMs = params.nowMs ?? Date.now();
  const grantedAt = new Date(nowMs).toISOString();

  // If the user already has an active non-expired gift grant, extend from its expiration date
  let baseMs = nowMs;
  const existingExp = params.existingPromoGrant?.expiresAt
    ? Date.parse(params.existingPromoGrant.expiresAt)
    : NaN;
  if (Number.isFinite(existingExp) && existingExp > nowMs) {
    baseMs = existingExp;
  }

  const isLifetime = record.isLifetime || record.durationPreset === 'lifetime' || record.durationDays === null;
  const expiresAt = isLifetime
    ? null
    : new Date(baseMs + record.durationDays * 24 * 60 * 60 * 1000).toISOString();

  const grant: ProfilePromoGrant = {
    code: record.code,
    tier: record.tier,
    durationPreset: record.durationPreset,
    grantedAt,
    expiresAt,
    isLifetime,
  };

  const nextRedemptions: PromoRedemptionEntry[] = [
    ...(record.redemptions || []),
    {
      userId: params.userId,
      userEmail: params.userEmail || null,
      redeemedAt: grantedAt,
      expiresAt,
    },
  ];

  const updatedRecord: BillingPromoCodeRecord = {
    ...record,
    usesCount: record.usesCount + 1,
    isActive: record.usesCount + 1 < record.maxUses ? record.isActive : false,
    redemptions: nextRedemptions,
  };

  records[idx] = updatedRecord;
  writePromoCodesToStore(records, storePath);

  return {
    grant,
    record: updatedRecord,
    durationLabel: PROMO_DURATION_LABELS[record.durationPreset],
  };
}
