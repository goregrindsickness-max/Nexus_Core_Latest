import type { Band, Sale, Show } from '../types';
import { formatCurrency } from './localePreferences';

export type VenueCutBasis = 'net' | 'gross';

export interface MerchSettlementInput {
  merchGross: number;
  cardMixPct: number;
  venueSplitPct: number;
  localTaxRate: number;
  cardProcessingPct: number;
  venueCutBasis: VenueCutBasis;
}

export interface MerchSettlementResult {
  merchGross: number;
  cardMixPct: number;
  cashMixPct: number;
  cardVolume: number;
  cashVolume: number;
  taxAmount: number;
  grossLessTax: number;
  creditCardDeduction: number;
  adjustedPool: number;
  venueShare: number;
  artistPayoutShare: number;
  retentionPct: number;
}

export interface TacticalEmergencyContact {
  id: string;
  name: string;
  phone: string;
  type: string;
  isAutoBandContact?: boolean;
}

export interface PosSyncResult {
  totalGross: number;
  salesCount: number;
  cardMixPct: number;
  cardVolume: number;
  cashVolume: number;
  dateKey: string;
}

export const EMERGENCY_PRESET_CHIPS: Array<{
  label: string;
  defaultName: string;
  type: string;
}> = [
  { label: 'Roadside / Tow', defaultName: 'Roadside Assistance / Tow', type: 'RIG TOWING' },
  { label: 'Van Insurance', defaultName: 'Tour Vehicle Insurance', type: 'INSURANCE' },
  { label: 'Tour Manager', defaultName: 'Tour Manager Direct', type: 'TOUR MANAGER' },
  { label: 'Venue Advance', defaultName: 'Tonight Venue Advance', type: 'VENUE ADVANCE' },
];

export function resolveTacticalBandKey(activeBandId?: string | null): string {
  const clean = String(activeBandId || '').trim();
  return clean || 'unscoped';
}

export function getEmergencyContactsStorageKey(activeBandId?: string | null): string {
  return `nexus_tactical_emergency_contacts_${resolveTacticalBandKey(activeBandId)}`;
}

/**
 * Compute venue merch settlement with separate Card vs. Cash volume
 * (CC processing fees only apply to card volume) and selectable Venue Cut Basis.
 */
export function calculateMerchSettlement(input: MerchSettlementInput): MerchSettlementResult {
  const merchGross = Math.max(0, Number(input.merchGross) || 0);
  const cardMixPct = Math.max(0, Math.min(100, Number(input.cardMixPct) || 0));
  const cashMixPct = Math.max(0, 100 - cardMixPct);
  const venueSplitPct = Math.max(0, Math.min(100, Number(input.venueSplitPct) || 0));
  const localTaxRate = Math.max(0, Number(input.localTaxRate) || 0);
  const cardProcessingPct = Math.max(0, Number(input.cardProcessingPct) || 0);
  const venueCutBasis: VenueCutBasis = input.venueCutBasis === 'gross' ? 'gross' : 'net';

  const cardVolume = merchGross * (cardMixPct / 100);
  const cashVolume = Math.max(0, merchGross - cardVolume);

  // Tax-inclusive retail tax extraction
  const taxFactor = 1 + localTaxRate / 100;
  const taxAmount = localTaxRate > 0 ? merchGross - merchGross / taxFactor : 0;
  const grossLessTax = Math.max(0, merchGross - taxAmount);

  // CC processing fee applies strictly to card volume, never cash sales
  const creditCardDeduction = cardVolume * (cardProcessingPct / 100);

  // Net pool after sales tax and card processing fees
  const adjustedPool = Math.max(0, merchGross - taxAmount - creditCardDeduction);

  const venueBase = venueCutBasis === 'gross' ? merchGross : adjustedPool;
  const venueShare = Math.min(adjustedPool, venueBase * (venueSplitPct / 100));
  const artistPayoutShare = Math.max(0, adjustedPool - venueShare);
  const retentionPct = merchGross > 0 ? Math.round((artistPayoutShare / merchGross) * 100) : 0;

  return {
    merchGross,
    cardMixPct,
    cashMixPct,
    cardVolume,
    cashVolume,
    taxAmount,
    grossLessTax,
    creditCardDeduction,
    adjustedPool,
    venueShare,
    artistPayoutShare,
    retentionPct,
  };
}

/**
 * Format a clean line-item merch settlement sheet for clipboard sign-off.
 */
export function formatMerchSettlementSummary(params: {
  bandName?: string;
  dateLabel?: string;
  currency?: string;
  input: MerchSettlementInput;
  result: MerchSettlementResult;
}): string {
  const { bandName, dateLabel, currency = 'USD', input, result } = params;
  const headerBand = (bandName || 'Artist').trim();
  const dateStr = dateLabel || new Date().toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
  const basisLabel = input.venueCutBasis === 'gross' ? 'Gross Sales' : 'Net of Tax & CC Fees';
  const fmt = (val: number) => formatCurrency(val, currency);

  return [
    `MERCH SETTLEMENT — ${headerBand} (${dateStr}) [${currency}]`,
    `----------------------------------------`,
    `Gross Merch Sales: ${fmt(result.merchGross)}`,
    `Payment Mix: ${result.cardMixPct}% Card (${fmt(result.cardVolume)}) / ${result.cashMixPct}% Cash (${fmt(result.cashVolume)})`,
    `Tax / VAT (${input.localTaxRate}% incl.): -${fmt(result.taxAmount)}`,
    `CC Processing (${input.cardProcessingPct}% on Card Vol): -${fmt(result.creditCardDeduction)}`,
    `Adjusted Net Pool: ${fmt(result.adjustedPool)}`,
    `Venue Cut (${input.venueSplitPct}% of ${basisLabel}): -${fmt(result.venueShare)}`,
    `----------------------------------------`,
    `Artist Take-Home Payout: ${fmt(result.artistPayoutShare)} (${result.retentionPct}% retention)`,
  ].join('\n');
}

function toLocalDateKey(dateLike: string | Date): string {
  const d = dateLike instanceof Date ? dateLike : new Date(dateLike);
  if (Number.isNaN(d.getTime())) return '';
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

/**
 * Aggregate activeBand's current-day Merch POS sales and card/cash ratio.
 */
export function summarizeTodaysPosSales(
  sales: Sale[] | undefined | null,
  activeBandId?: string | null,
  referenceDate: Date = new Date()
): PosSyncResult {
  const dateKey = toLocalDateKey(referenceDate);
  if (!Array.isArray(sales) || sales.length === 0) {
    return {
      totalGross: 0,
      salesCount: 0,
      cardMixPct: 65,
      cardVolume: 0,
      cashVolume: 0,
      dateKey,
    };
  }

  const targetBand = String(activeBandId || '').trim();
  const todaysBandSales = sales.filter((sale) => {
    if (!sale) return false;
    const saleBandId = String(sale.band_id || (sale as any).bandId || '').trim();
    if (targetBand && saleBandId && saleBandId !== targetBand) {
      return false;
    }
    const saleDateKey = sale.created_at ? toLocalDateKey(sale.created_at) : '';
    return saleDateKey === dateKey;
  });

  if (todaysBandSales.length === 0) {
    return {
      totalGross: 0,
      salesCount: 0,
      cardMixPct: 65,
      cardVolume: 0,
      cashVolume: 0,
      dateKey,
    };
  }

  let totalGross = 0;
  let cashVolume = 0;
  let cardVolume = 0;

  for (const sale of todaysBandSales) {
    const amt = Math.max(0, Number(sale.amount) || 0);
    totalGross += amt;
    if (String(sale.payment_method || '').toUpperCase() === 'CASH') {
      cashVolume += amt;
    } else {
      cardVolume += amt;
    }
  }

  const cardMixPct = totalGross > 0 ? Math.round((cardVolume / totalGross) * 100) : 65;

  return {
    totalGross: Math.round(totalGross * 100) / 100,
    salesCount: todaysBandSales.length,
    cardMixPct,
    cardVolume: Math.round(cardVolume * 100) / 100,
    cashVolume: Math.round(cashVolume * 100) / 100,
    dateKey,
  };
}

/**
 * Extract real Tour Manager / Booking phone contacts from the active band profile or shows.
 * Never returns fake 555 or placeholder phone numbers.
 */
export function extractRealBandEmergencyContacts(
  activeBand?: Partial<Band> | null,
  shows?: Show[]
): TacticalEmergencyContact[] {
  const results: TacticalEmergencyContact[] = [];
  const seenPhones = new Set<string>();

  const pushIfValid = (id: string, name: string, phoneRaw: string | undefined | null, type: string) => {
    const phone = String(phoneRaw || '').trim();
    if (!phone) return;
    // Reject obvious placeholder 555 numbers
    const digits = phone.replace(/\D/g, '');
    if (digits.length < 7 || digits.includes('55501') || /^1?800555/.test(digits)) return;
    if (seenPhones.has(digits)) return;
    seenPhones.add(digits);
    results.push({
      id,
      name: name.trim(),
      phone,
      type,
      isAutoBandContact: true,
    });
  };

  if (activeBand) {
    pushIfValid(
      'band-tm-contact',
      activeBand.executive_contact_name
        ? `${activeBand.executive_contact_name} (Tour Mgr)`
        : `${activeBand.name || 'Band'} Tour Manager`,
      activeBand.executive_contact_phone,
      'TOUR MANAGER'
    );

    pushIfValid(
      'band-booking-contact',
      `${activeBand.name || 'Band'} Booking Direct`,
      activeBand.booking_phone,
      'BOOKING DIRECT'
    );
  }

  if (Array.isArray(shows) && shows.length > 0) {
    for (const show of shows) {
      if (!show) continue;
      if (show.tour_manager_phone) {
        pushIfValid(
          `show-tm-${show.id}`,
          show.tour_manager_name ? `${show.tour_manager_name} (Show TM)` : 'Show Tour Manager',
          show.tour_manager_phone,
          'TOUR MANAGER'
        );
      }
    }
  }

  return results;
}

export function loadBandEmergencyContacts(
  activeBandId?: string | null,
  activeBand?: Partial<Band> | null,
  shows?: Show[]
): TacticalEmergencyContact[] {
  const storageKey = getEmergencyContactsStorageKey(activeBandId);
  let saved: TacticalEmergencyContact[] = [];

  try {
    const raw = localStorage.getItem(storageKey);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        saved = parsed.filter(
          (item) => item && typeof item.name === 'string' && typeof item.phone === 'string'
        );
      }
    }
  } catch {
    saved = [];
  }

  const autoContacts = extractRealBandEmergencyContacts(activeBand, shows);
  if (autoContacts.length === 0) return saved;

  const existingDigits = new Set(
    saved.map((c) => String(c.phone || '').replace(/\D/g, '')).filter(Boolean)
  );
  const merged = [...saved];
  for (const autoContact of autoContacts) {
    const digits = autoContact.phone.replace(/\D/g, '');
    if (!existingDigits.has(digits)) {
      merged.unshift(autoContact);
      existingDigits.add(digits);
    }
  }
  return merged;
}

export function saveBandEmergencyContacts(
  activeBandId: string | undefined | null,
  contacts: TacticalEmergencyContact[]
): void {
  const storageKey = getEmergencyContactsStorageKey(activeBandId);
  try {
    localStorage.setItem(storageKey, JSON.stringify(contacts));
  } catch {
    // Ignore storage quota errors
  }
}

export function formatGpsClipboardPayload(lat: number, lng: number): string {
  const latStr = lat.toFixed(6);
  const lngStr = lng.toFixed(6);
  return `GPS: ${latStr}, ${lngStr}\nMaps: https://maps.google.com/?q=${latStr},${lngStr}`;
}
