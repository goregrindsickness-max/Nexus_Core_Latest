import { ensureUUID } from '../supabase';
import { Band, Offer } from '../types';
import { formatCurrency } from './localePreferences';

export interface BandRoutingBeacon {
  id: string;
  band_id?: string;
  band_name: string;
  target_region: string;
  start_date: string;
  end_date: string;
  availability_start?: string;
  availability_end?: string;
  radius_miles?: number;
  booking_email?: string;
  contact_local?: string;
  created_at: string;
  genre_tags?: string[];
  is_active?: boolean;
}

export interface OfferNetBreakdown {
  guarantee: number;
  doorSplitLabel: string;
  bandSplitPct: number | null;
  venueCutPct: number | null;
  merchCutPct: number;
  merchCutLabel: string;
  taxRatePct: number;
  feesAmount: number;
  taxFeesLabel: string;
  depositAmount: number;
  estimatedNet: number;
}

export interface RoutingTelemetry {
  activeBeaconsCount: number;
  pausedBeaconsCount: number;
  totalBeaconsCount: number;
  pendingOffersCount: number;
  counteredOffersCount: number;
  confirmedOffersCount: number;
  confirmedGuaranteesTotal: number;
}

export function resolveBandDirectContactEmail(
  activeBand?: Partial<Band> | Record<string, any> | null,
  userProfile?: Record<string, any> | null
): string {
  const candidates = [
    (activeBand as any)?.booking_email,
    (activeBand as any)?.executive_contact_email,
    (activeBand as any)?.contact_email,
    (activeBand as any)?.email,
    userProfile?.email,
  ];
  for (const candidate of candidates) {
    if (typeof candidate === 'string' && candidate.trim().length > 0) {
      return candidate.trim();
    }
  }
  return '';
}

export function doesIdMatchBand(
  candidateBandId: string | undefined | null,
  activeBandId: string | undefined | null
): boolean {
  const cleanActive = String(activeBandId || '').trim();
  const cleanCandidate = String(candidateBandId || '').trim();
  if (!cleanActive || !cleanCandidate) return false;
  if (cleanCandidate === cleanActive) return true;
  return ensureUUID(cleanCandidate) === ensureUUID(cleanActive);
}

export function filterOffersForBand(
  offers: Offer[] | undefined | null,
  activeBandId: string | undefined | null,
  blockedPromoters: string[] = []
): Offer[] {
  if (!Array.isArray(offers)) return [];
  const cleanBandId = String(activeBandId || '').trim();
  if (!cleanBandId) return [];
  const blockedSet = new Set((blockedPromoters || []).map((id) => String(id || '').trim()).filter(Boolean));
  return offers.filter((offer) => {
    if (!offer) return false;
    if (offer.promoter_id && blockedSet.has(String(offer.promoter_id).trim())) return false;
    return doesIdMatchBand(offer.band_id, cleanBandId);
  });
}

export function filterBeaconsForBand<T extends BandRoutingBeacon>(
  beacons: T[] | undefined | null,
  activeBandId: string | undefined | null,
  activeBandName?: string | null
): T[] {
  if (!Array.isArray(beacons)) return [];
  const cleanBandId = String(activeBandId || '').trim();
  const cleanBandName = String(activeBandName || '').trim().toLowerCase();
  if (!cleanBandId && !cleanBandName) return [];
  return beacons.filter((beacon) => {
    if (!beacon) return false;
    if (beacon.band_id && cleanBandId) {
      return doesIdMatchBand(beacon.band_id, cleanBandId);
    }
    if (!beacon.band_id && cleanBandName) {
      return String(beacon.band_name || '').trim().toLowerCase() === cleanBandName;
    }
    return false;
  });
}

export function isBeaconExpired(endDate?: string, referenceDate: Date = new Date()): boolean {
  if (!endDate) return false;
  const parsed = new Date(`${String(endDate).split('T')[0]}T23:59:59`);
  if (Number.isNaN(parsed.getTime())) return false;
  return parsed.getTime() < referenceDate.getTime();
}

export function calculateOfferNetBreakdown(
  offer: Partial<Offer> & Record<string, any>,
  currency?: string
): OfferNetBreakdown {
  const activeCurrency = currency || offer?.currency || 'USD';
  const guarantee = Math.max(0, Number(offer?.guarantee_amount ?? 0) || 0);

  const rawVenueCut =
    typeof offer?.venue_cut_percentage === 'number' && !Number.isNaN(offer.venue_cut_percentage)
      ? Math.max(0, Math.min(100, offer.venue_cut_percentage))
      : null;

  const rawBandSplit =
    typeof offer?.door_split_percentage === 'number' && !Number.isNaN(offer.door_split_percentage)
      ? Math.max(0, Math.min(100, offer.door_split_percentage))
      : rawVenueCut !== null
        ? Math.max(0, 100 - rawVenueCut)
        : null;

  const venueCutPct = rawVenueCut !== null ? rawVenueCut : rawBandSplit !== null ? 100 - rawBandSplit : null;
  const bandSplitPct = rawBandSplit;

  let doorSplitLabel = 'Flat Guarantee';
  if (bandSplitPct !== null && venueCutPct !== null) {
    doorSplitLabel = `${bandSplitPct}/${venueCutPct}`;
  } else if (offer?.deal_type === 'door_split') {
    doorSplitLabel = 'Door Split';
  } else if (offer?.deal_type === 'guarantee_vs_split') {
    doorSplitLabel = 'Guarantee vs Split';
  }

  const merchCutPct =
    typeof offer?.merch_cut_percentage === 'number' && !Number.isNaN(offer.merch_cut_percentage)
      ? Math.max(0, Math.min(100, offer.merch_cut_percentage))
      : 0;
  const merchCutLabel = merchCutPct > 0 ? `${merchCutPct}% House` : '100% Band';

  const taxRatePct =
    typeof offer?.tax_rate === 'number' && !Number.isNaN(offer.tax_rate)
      ? Math.max(0, Math.min(100, offer.tax_rate))
      : 0;
  const feesAmount =
    typeof offer?.fees_amount === 'number' && !Number.isNaN(offer.fees_amount)
      ? Math.max(0, offer.fees_amount)
      : 0;

  const taxFeesParts: string[] = [];
  if (taxRatePct > 0) taxFeesParts.push(`${taxRatePct}% Tax`);
  if (feesAmount > 0) {
    taxFeesParts.push(`${formatCurrency(feesAmount, activeCurrency, { maximumFractionDigits: 0 })} Fees`);
  }
  const taxFeesLabel =
    taxFeesParts.length > 0
      ? taxFeesParts.join(' · ')
      : `${formatCurrency(0, activeCurrency, { maximumFractionDigits: 0 })} Fees`;

  const depositAmount =
    typeof offer?.deposit_amount === 'number' && !Number.isNaN(offer.deposit_amount)
      ? Math.max(0, offer.deposit_amount)
      : 0;

  const estimatedNet = Math.max(
    0,
    Math.round((guarantee * (1 - taxRatePct / 100) - feesAmount) * 100) / 100
  );

  return {
    guarantee,
    doorSplitLabel,
    bandSplitPct,
    venueCutPct,
    merchCutPct,
    merchCutLabel,
    taxRatePct,
    feesAmount,
    taxFeesLabel,
    depositAmount,
    estimatedNet,
  };
}

export function computeRoutingTelemetry(
  beacons: BandRoutingBeacon[] | undefined | null,
  offers: Offer[] | undefined | null,
  referenceDate: Date = new Date()
): RoutingTelemetry {
  const safeBeacons = Array.isArray(beacons) ? beacons : [];
  const safeOffers = Array.isArray(offers) ? offers : [];

  let activeBeaconsCount = 0;
  let pausedBeaconsCount = 0;
  for (const b of safeBeacons) {
    if (b.is_active === false) {
      pausedBeaconsCount += 1;
    } else if (!isBeaconExpired(b.end_date, referenceDate)) {
      activeBeaconsCount += 1;
    }
  }

  let pendingOffersCount = 0;
  let counteredOffersCount = 0;
  let confirmedOffersCount = 0;
  let confirmedGuaranteesTotal = 0;

  for (const offer of safeOffers) {
    if (offer.status === 'pending' || offer.status === 'interested') {
      pendingOffersCount += 1;
    } else if (offer.status === 'renegotiating') {
      counteredOffersCount += 1;
    } else if (offer.status === 'accepted') {
      confirmedOffersCount += 1;
      confirmedGuaranteesTotal += Math.max(0, Number(offer.guarantee_amount ?? 0) || 0);
    }
  }

  return {
    activeBeaconsCount,
    pausedBeaconsCount,
    totalBeaconsCount: safeBeacons.length,
    pendingOffersCount,
    counteredOffersCount,
    confirmedOffersCount,
    confirmedGuaranteesTotal,
  };
}

export function buildCounterOfferUpdate(
  offer: Offer,
  input: {
    guaranteeAmount: number;
    doorSplitBandPct?: number | null;
    notes: string;
    currency?: string;
  }
): Offer {
  const activeCurrency = input.currency || (offer as any)?.currency || 'USD';
  const cleanGuarantee = Math.max(0, Number(input.guaranteeAmount) || 0);
  const formattedGuarantee = formatCurrency(cleanGuarantee, activeCurrency, { maximumFractionDigits: 0 });
  const cleanNotes = (input.notes || '').trim();
  const hasSplitOverride =
    typeof input.doorSplitBandPct === 'number' &&
    !Number.isNaN(input.doorSplitBandPct) &&
    input.doorSplitBandPct >= 0 &&
    input.doorSplitBandPct <= 100;

  const bandSplitPct = hasSplitOverride ? Math.round(input.doorSplitBandPct!) : offer.door_split_percentage;
  const venueCutPct = hasSplitOverride ? Math.max(0, 100 - Math.round(input.doorSplitBandPct!)) : offer.venue_cut_percentage;

  const existingHistory = Array.isArray(offer.counter_history) ? [...offer.counter_history] : [];
  if (existingHistory.length === 0) {
    existingHistory.push({
      id: `hist-init-${offer.id}`,
      actor: offer.last_action_by || 'promoter',
      guarantee_amount: offer.guarantee_amount,
      notes: offer.notes || 'Initial promoter offer',
      created_at: offer.created_at || new Date().toISOString(),
    });
  }

  const splitSummary =
    hasSplitOverride && bandSplitPct !== undefined && venueCutPct !== undefined
      ? ` (${bandSplitPct}/${venueCutPct} split)`
      : '';

  existingHistory.push({
    id: `hist-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    actor: 'band',
    guarantee_amount: cleanGuarantee,
    notes: cleanNotes
      ? `${cleanNotes}${splitSummary}`
      : `Counter proposal at ${formattedGuarantee}${splitSummary}`,
    created_at: new Date().toISOString(),
  });

  return {
    ...offer,
    status: 'renegotiating',
    guarantee_amount: cleanGuarantee,
    door_split_percentage: bandSplitPct,
    venue_cut_percentage: venueCutPct,
    renegotiation_notes: cleanNotes || `Counter proposal at ${formattedGuarantee}${splitSummary}`,
    last_action_by: 'band',
    counter_history: existingHistory,
  };
}
