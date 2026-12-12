import { Band, CashTransaction, InventoryItem, LoyaltyMember, Sale } from '../types';
import {
  formatCurrency,
  formatMultiCurrencyTotals,
  groupAmountsByCurrency,
  normalizeCurrencyCode,
} from './localePreferences';

export interface PosCartItem {
  itemId: string;
  name: string;
  variantName: string;
  quantity: number;
  price: number;
  image_url?: string;
  isBundle?: boolean;
}

export interface PosBundlePreset {
  id: string;
  name: string;
  price: number;
  currency: string;
  items: Array<{
    itemId: string;
    name: string;
    variantName: string;
    quantity: number;
    image_url?: string;
  }>;
}

export interface PosSalesRep {
  id: string;
  name: string;
  label: string;
}

const roundCents = (val: number) => Math.round(val * 100) / 100;

export function buildBandScopedStorageKey(prefix: string, bandId?: string | null): string {
  const safeBand = (bandId || 'default').trim().replace(/[^a-zA-Z0-9_-]/g, '_');
  return `${prefix}_${safeBand || 'default'}`;
}

export interface BandVipOfferConfig {
  welcomeDiscountPct: number;
  lifetimeDiscountPct: number;
  quizDiscountPct: number;
}

export const DEFAULT_BAND_VIP_CONFIG: BandVipOfferConfig = {
  welcomeDiscountPct: 20,
  lifetimeDiscountPct: 10,
  quizDiscountPct: 25,
};

export const VIP_WELCOME_OPTIONS = [10, 15, 20, 25] as const;
export const VIP_LIFETIME_OPTIONS = [5, 10, 15] as const;
export const VIP_OFFER_CONFIG_EVENT = 'nexus_vip_offer_config_updated';

const clampPct = (value: unknown, fallback: number, min = 5, max = 50): number => {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, Math.round(num)));
};

export function normalizeVipOfferConfig(
  raw?: Partial<BandVipOfferConfig> | Partial<Band> | null
): BandVipOfferConfig {
  const asRecord = (raw || {}) as any;
  return {
    welcomeDiscountPct: clampPct(
      asRecord.welcomeDiscountPct ?? asRecord.vip_welcome_discount_pct,
      DEFAULT_BAND_VIP_CONFIG.welcomeDiscountPct
    ),
    lifetimeDiscountPct: clampPct(
      asRecord.lifetimeDiscountPct ?? asRecord.vip_lifetime_discount_pct,
      DEFAULT_BAND_VIP_CONFIG.lifetimeDiscountPct
    ),
    quizDiscountPct: clampPct(
      asRecord.quizDiscountPct,
      DEFAULT_BAND_VIP_CONFIG.quizDiscountPct
    ),
  };
}

export function readBandVipOfferConfig(
  bandId?: string | null,
  activeBand?: Partial<Band> | null
): BandVipOfferConfig {
  const bandDefaults = normalizeVipOfferConfig(activeBand);
  if (typeof window === 'undefined' || !window.localStorage) {
    return bandDefaults;
  }
  try {
    const key = buildBandScopedStorageKey('nexus_vip_offer_config', bandId);
    const saved = window.localStorage.getItem(key);
    if (!saved) return bandDefaults;
    const parsed = JSON.parse(saved);
    return normalizeVipOfferConfig({
      welcomeDiscountPct: parsed?.welcomeDiscountPct ?? bandDefaults.welcomeDiscountPct,
      lifetimeDiscountPct: parsed?.lifetimeDiscountPct ?? bandDefaults.lifetimeDiscountPct,
      quizDiscountPct: parsed?.quizDiscountPct ?? bandDefaults.quizDiscountPct,
    });
  } catch {
    return bandDefaults;
  }
}

export function writeBandVipOfferConfig(
  bandId: string | null | undefined,
  config: Partial<BandVipOfferConfig>
): BandVipOfferConfig {
  const normalized = normalizeVipOfferConfig(config);
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      const key = buildBandScopedStorageKey('nexus_vip_offer_config', bandId);
      window.localStorage.setItem(key, JSON.stringify(normalized));
      window.dispatchEvent(
        new CustomEvent(VIP_OFFER_CONFIG_EVENT, {
          detail: { bandId: bandId || 'default', config: normalized },
        })
      );
    } catch {
      // Ignore storage quota errors
    }
  }
  return normalized;
}

export function buildVipKioskUrl(
  origin: string,
  opts: {
    bandId?: string | null;
    bandName?: string | null;
    welcomeDiscountPct?: number;
    lifetimeDiscountPct?: number;
  }
): string {
  const baseOrigin = (origin || 'https://nexuscore.app').replace(/\/+$/, '');
  const params = new URLSearchParams();
  params.set('signup', 'vip');
  if (opts.bandId) params.set('band_id', opts.bandId);
  if (opts.bandName) params.set('band_name', opts.bandName);
  const welcome = clampPct(opts.welcomeDiscountPct, DEFAULT_BAND_VIP_CONFIG.welcomeDiscountPct);
  const lifetime = clampPct(opts.lifetimeDiscountPct, DEFAULT_BAND_VIP_CONFIG.lifetimeDiscountPct);
  params.set('vip_welcome', String(welcome));
  params.set('vip_lifetime', String(lifetime));
  return `${baseOrigin}/?${params.toString()}`;
}

export function getDeterministicMemberPassNumber(memberId?: string | null): string {
  const raw = String(memberId || 'vip-member');
  let hash = 2166136261;
  for (let i = 0; i < raw.length; i += 1) {
    hash ^= raw.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const num = 100 + (Math.abs(hash) % 900);
  return String(num);
}

export interface PosTotalsInput {
  cartSubtotal: number;
  discountType: 'fixed' | '%';
  discountValue: string | number;
  loyaltyDiscountType: 'none' | 'lifetime' | 'signup' | 'quiz';
  welcomeDiscountPct?: number;
  lifetimeDiscountPct?: number;
  quizDiscountPct?: number;
  addSalesTax: boolean;
  taxRatePct: number;
  taxInclusiveMode: boolean;
  enableTipping: boolean;
  tipType: 'none' | '10%' | '15%' | '20%' | 'custom';
  customTipValue: string | number;
  isGiveaway: boolean;
}

export interface PosTotalsResult {
  manualDiscountAmount: number;
  loyaltyDiscountAmount: number;
  discountAmount: number;
  taxableSubtotal: number;
  taxAmount: number;
  tipAmount: number;
  totalDue: number;
}

/**
 * Computes POS order totals with tax calculated on the POST-DISCOUNT taxable subtotal,
 * clean VAT-inclusive extraction, and $0 comp giveaway handling.
 */
export function calculatePosTotals(input: PosTotalsInput): PosTotalsResult {
  const subtotal = Math.max(0, roundCents(Number(input.cartSubtotal) || 0));

  const parsedDiscount =
    input.discountValue !== '' && !Number.isNaN(Number(input.discountValue))
      ? Math.max(0, Number(input.discountValue))
      : 0;

  const manualDiscountAmount =
    input.discountType === 'fixed'
      ? roundCents(Math.min(parsedDiscount, subtotal))
      : roundCents(Math.min(subtotal, subtotal * (Math.min(100, parsedDiscount) / 100)));

  const welcomeRate = clampPct(input.welcomeDiscountPct, DEFAULT_BAND_VIP_CONFIG.welcomeDiscountPct) / 100;
  const lifetimeRate = clampPct(input.lifetimeDiscountPct, DEFAULT_BAND_VIP_CONFIG.lifetimeDiscountPct) / 100;
  const quizRate = clampPct(input.quizDiscountPct, DEFAULT_BAND_VIP_CONFIG.quizDiscountPct) / 100;

  let loyaltyPct = 0;
  if (input.loyaltyDiscountType === 'quiz') loyaltyPct = quizRate;
  else if (input.loyaltyDiscountType === 'signup') loyaltyPct = welcomeRate;
  else if (input.loyaltyDiscountType === 'lifetime') loyaltyPct = lifetimeRate;

  const loyaltyDiscountAmount = roundCents(subtotal * loyaltyPct);
  const discountAmount = roundCents(Math.min(subtotal, manualDiscountAmount + loyaltyDiscountAmount));
  const taxableSubtotal = roundCents(Math.max(0, subtotal - discountAmount));

  const taxRateDecimal =
    Number.isFinite(input.taxRatePct) && input.taxRatePct > 0 ? input.taxRatePct / 100 : 0;

  let taxAmount = 0;
  if (!input.isGiveaway && input.addSalesTax && taxRateDecimal > 0 && taxableSubtotal > 0) {
    taxAmount = input.taxInclusiveMode
      ? roundCents(taxableSubtotal - taxableSubtotal / (1 + taxRateDecimal))
      : roundCents(taxableSubtotal * taxRateDecimal);
  }

  let tipAmount = 0;
  if (!input.isGiveaway && input.enableTipping && input.tipType !== 'none') {
    if (input.tipType === '10%') tipAmount = roundCents(taxableSubtotal * 0.1);
    else if (input.tipType === '15%') tipAmount = roundCents(taxableSubtotal * 0.15);
    else if (input.tipType === '20%') tipAmount = roundCents(taxableSubtotal * 0.2);
    else if (input.tipType === 'custom' && !Number.isNaN(Number(input.customTipValue))) {
      tipAmount = roundCents(Math.max(0, Number(input.customTipValue)));
    }
  }

  const totalDue = input.isGiveaway
    ? 0
    : roundCents(Math.max(0, taxableSubtotal + (input.taxInclusiveMode ? 0 : taxAmount) + tipAmount));

  return {
    manualDiscountAmount,
    loyaltyDiscountAmount,
    discountAmount,
    taxableSubtotal,
    taxAmount,
    tipAmount,
    totalDue,
  };
}

/**
 * Deducts inventory accurately across ALL cart rows (summing duplicate itemId+variantName entries
 * such as standalone + bundle lines) and recalculates low-stock status.
 */
export function deductInventoryForCart(
  inventory: InventoryItem[],
  cart: PosCartItem[]
): InventoryItem[] {
  if (!cart || cart.length === 0) return [];

  const cartItemIds = new Set(cart.map((c) => c.itemId));

  return inventory
    .filter((invItem) => cartItemIds.has(invItem.id))
    .map((invItem) => {
      const soldForItem = cart.filter((c) => c.itemId === invItem.id);
      const totalSold = soldForItem.reduce((sum, c) => sum + Math.max(0, Number(c.quantity) || 0), 0);
      const nextTableStock = Math.max(0, (Number(invItem.table_stock) || 0) - totalSold);
      const lowThreshold = Math.max(1, Number(invItem.low_threshold ?? 10));
      const nextStatus: 'Critical' | 'Warning' | 'Healthy' =
        nextTableStock <= lowThreshold
          ? 'Critical'
          : nextTableStock <= lowThreshold * 2
            ? 'Warning'
            : 'Healthy';

      const qtyByVariant = new Map<string, number>();
      soldForItem.forEach((c) => {
        const key = (c.variantName || 'Base').trim();
        qtyByVariant.set(key, (qtyByVariant.get(key) || 0) + Math.max(0, Number(c.quantity) || 0));
      });

      const nextVariants = invItem.variants?.map((v) => {
        const key = (v.size || 'Base').trim();
        const soldVariantQty = qtyByVariant.get(key) || 0;
        if (soldVariantQty > 0) {
          const curStock = Math.max(0, parseInt(String(v.stock || '0'), 10) || 0);
          return { ...v, stock: String(Math.max(0, curStock - soldVariantQty)) };
        }
        return v;
      });

      return {
        ...invItem,
        table_stock: nextTableStock,
        status: nextStatus,
        variants: nextVariants || invItem.variants,
      };
    });
}

export function buildVipVoucherCode(
  name: string,
  pin: string,
  welcomeDiscountPct = DEFAULT_BAND_VIP_CONFIG.welcomeDiscountPct
): string {
  const firstName = (name || '')
    .trim()
    .split(/\s+/)[0]
    ?.replace(/[^a-zA-Z]/g, '')
    .toUpperCase() || 'MEMBER';
  const cleanPin = (pin || '').replace(/\D/g, '').slice(0, 4).padStart(4, '0');
  const cleanPct = clampPct(welcomeDiscountPct, DEFAULT_BAND_VIP_CONFIG.welcomeDiscountPct);
  return `VIP${cleanPct}-${firstName}-${cleanPin}`;
}

export interface VerifyVipVoucherResult {
  matched: boolean;
  member?: LoyaltyMember;
  discountType?: 'signup' | 'quiz' | 'lifetime';
  discountPct?: number;
  error?: string;
}

/**
 * Verifies VIP voucher codes strictly (VIP<pct>-NAME-4DIGITPIN or QUIZ50-PREFIX-4DIGITPIN)
 * without allowing first-name-only PIN bypasses.
 */
export function verifyVipVoucherCode(
  rawCode: string,
  members: LoyaltyMember[],
  activeBandId?: string
): VerifyVipVoucherResult {
  const code = (rawCode || '').trim().toUpperCase();
  if (!code) {
    return { matched: false, error: 'Enter a VIP or QUIZ50 voucher code.' };
  }

  const scopedMembers = activeBandId
    ? members.filter((m) => !m.band_id || m.band_id === activeBandId)
    : members;

  const parts = code.split('-').filter(Boolean);

  const vipPrefixMatch = parts[0]?.match(/^VIP(\d{1,2})$/);
  if (vipPrefixMatch) {
    if (parts.length !== 3 || !/^\d{4}$/.test(parts[2])) {
      return { matched: false, error: 'Invalid format. Expected VIP20-FIRSTNAME-4DIGITPIN.' };
    }
    const parsedPct = clampPct(vipPrefixMatch[1], DEFAULT_BAND_VIP_CONFIG.welcomeDiscountPct);
    const [, checkName, checkPin] = parts;
    const matched = scopedMembers.find((m) => {
      const first = (m.name || '').trim().split(/\s+/)[0]?.replace(/[^a-zA-Z]/g, '').toUpperCase() || '';
      return first === checkName && String(m.pin || '').trim() === checkPin;
    });
    if (!matched) {
      return { matched: false, error: 'Voucher code and 4-digit PIN did not match any VIP member.' };
    }
    return { matched: true, member: matched, discountType: 'signup', discountPct: parsedPct };
  }

  if (code.startsWith('QUIZ50-')) {
    if (parts.length !== 3 || !/^\d{4}$/.test(parts[2])) {
      return { matched: false, error: 'Invalid format. Expected QUIZ50-NAME-4DIGITPIN.' };
    }
    const [, checkPrefix, checkPin] = parts;
    const matched = scopedMembers.find(
      (m) =>
        (m.name || '').replace(/[^a-zA-Z]/g, '').toUpperCase().startsWith(checkPrefix) &&
        String(m.pin || '').trim() === checkPin
    );
    if (!matched) {
      return { matched: false, error: 'Quiz reward voucher and 4-digit PIN did not match any VIP member.' };
    }
    return {
      matched: true,
      member: matched,
      discountType: 'quiz',
      discountPct: DEFAULT_BAND_VIP_CONFIG.quizDiscountPct,
    };
  }

  return { matched: false, error: 'Code must start with VIP<pct>- (e.g. VIP20-) or QUIZ50-.' };
}

/**
 * Resolves real sales reps from the active band's roster & logged-in user profile.
 */
export function resolveBandSalesReps(
  activeBand?: Partial<Band> | any | null,
  userProfile?: { id?: string; name?: string; full_name?: string; role?: string } | null
): PosSalesRep[] {
  const reps: PosSalesRep[] = [];
  const seen = new Set<string>();

  const pushRep = (id: string, name: string, label: string) => {
    const cleanName = (name || '').trim();
    if (!cleanName) return;
    const key = cleanName.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    reps.push({ id, name: cleanName, label: label || 'Crew' });
  };

  const userName = userProfile?.name || userProfile?.full_name;
  if (userName) {
    pushRep(userProfile?.id || 'self', userName.split(' ')[0], 'You');
  }

  const rawMembers = Array.isArray(activeBand?.members)
    ? activeBand.members
    : Array.isArray(activeBand?.roster)
      ? activeBand.roster
      : [];

  rawMembers.forEach((m: any, idx: number) => {
    if (typeof m === 'string') {
      pushRep(`member-${idx}`, m.split(' ')[0], 'Band');
    } else if (m && typeof m === 'object') {
      const mName = m.name || m.full_name || m.display_name || '';
      const mRole = m.role || m.instrument || 'Band';
      pushRep(String(m.id || m.user_id || `member-${idx}`), mName.split(' ')[0], String(mRole).slice(0, 10));
    }
  });

  if (reps.length === 0) {
    pushRep('booth-main', 'Merch Lead', 'Booth');
  }
  pushRep('booth-split', 'Band Split', 'Shared');

  return reps.slice(0, 4);
}

export interface BoothHudMetrics {
  grossTonightLabel: string;
  unitsSoldTonight: number;
  cashDrawerLabel: string;
  tableStockTotal: number;
  lowStockSkuCount: number;
}

export function computeBoothHudMetrics(params: {
  sales: Sale[];
  cashTransactions: CashTransaction[];
  inventory: InventoryItem[];
  activeCurrency: string;
  referenceDate?: Date;
}): BoothHudMetrics {
  const { sales = [], cashTransactions = [], inventory = [], activeCurrency, referenceDate = new Date() } = params;
  const fallbackCurrency = normalizeCurrencyCode(activeCurrency);
  const todayKey = `${referenceDate.getFullYear()}-${String(referenceDate.getMonth() + 1).padStart(2, '0')}-${String(referenceDate.getDate()).padStart(2, '0')}`;

  const todaySales = sales.filter((s) => {
    if (!s || s.refunded) return false;
    const rawDate = s.created_at || (s as any).date;
    if (!rawDate) return false;
    const d = new Date(rawDate);
    if (Number.isNaN(d.getTime())) return String(rawDate).startsWith(todayKey);
    const k = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    return k === todayKey;
  });

  const grossByCurrency = groupAmountsByCurrency(
    todaySales,
    (s) => Math.max(0, Number(s.amount) || 0),
    (s) => s.currency || fallbackCurrency
  );
  const grossTonightLabel =
    grossByCurrency.length > 1
      ? formatMultiCurrencyTotals(grossByCurrency, fallbackCurrency)
      : formatCurrency(grossByCurrency[0]?.total ?? 0, grossByCurrency[0]?.currency || fallbackCurrency);

  const unitsSoldTonight = todaySales.reduce((acc, s) => acc + Math.max(1, Number(s.quantity) || 1), 0);

  const netCashByCurrency = groupAmountsByCurrency(
    cashTransactions,
    (t) => (t.type === 'starting_bank' || t.type === 'cash_sale' ? Number(t.amount) || 0 : -(Number(t.amount) || 0)),
    (t) => t.currency || fallbackCurrency
  );
  const cashDrawerLabel =
    netCashByCurrency.length > 1
      ? formatMultiCurrencyTotals(netCashByCurrency, fallbackCurrency)
      : formatCurrency(netCashByCurrency[0]?.total ?? 0, netCashByCurrency[0]?.currency || fallbackCurrency);

  const tableStockTotal = inventory.reduce((acc, item) => acc + Math.max(0, Number(item.table_stock) || 0), 0);
  const lowStockSkuCount = inventory.filter((item) => {
    const threshold = Math.max(1, Number(item.low_threshold ?? 5));
    return Math.max(0, Number(item.table_stock) || 0) <= threshold;
  }).length;

  return {
    grossTonightLabel,
    unitsSoldTonight,
    cashDrawerLabel,
    tableStockTotal,
    lowStockSkuCount,
  };
}

export type SalesFeedFilter = 'all' | 'cash' | 'card_qr' | 'comps';

export function isCompSale(sale: Partial<Sale> | null | undefined): boolean {
  if (!sale) return false;
  const method = String(sale.payment_method || '').toUpperCase().trim();
  if (method === 'COMP' || method === 'FREE' || method === 'GIVEAWAY') return true;
  return Number(sale.amount ?? 0) <= 0;
}

export function filterSalesFeed(
  sales: Sale[],
  filter: SalesFeedFilter,
  activeBandId?: string
): Sale[] {
  const scoped = activeBandId
    ? (sales || []).filter((s) => !s.band_id || s.band_id === activeBandId)
    : sales || [];

  if (filter === 'comps') {
    return scoped.filter((s) => isCompSale(s));
  }
  if (filter === 'cash') {
    return scoped.filter(
      (s) => !isCompSale(s) && String(s.payment_method || '').toUpperCase().trim() === 'CASH'
    );
  }
  if (filter === 'card_qr') {
    return scoped.filter(
      (s) => !isCompSale(s) && String(s.payment_method || '').toUpperCase().trim() !== 'CASH'
    );
  }
  return scoped;
}
