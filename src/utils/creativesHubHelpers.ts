import type { Show } from '../types';

export interface BandScopedRouteStop {
  id: string;
  band_id: string;
  band_name: string;
  target_region: string;
  start_date: string;
  venue_name?: string;
}

export interface CreativeTalentLike {
  id: string;
  name: string;
  category: 'visual' | 'audio' | 'media';
  categoryLabel: string;
  title_block: string;
  skills: string[];
  location: string;
  rate_range: string;
  bio: string;
  avatar_url?: string;
  genre_tags?: string[];
  availability_status?: string;
  quick_broadcast?: string;
  gear?: string[];
  audio_url?: string;
  stripe_account_id?: string;
}

/**
 * Normalize an activeBandId into a safe, non-empty cache namespace suffix.
 */
export function resolveBandScopeKey(activeBandId?: string | null): string {
  const clean = String(activeBandId || '').trim();
  return clean || 'unscoped';
}

export function getCreativesContractsKey(activeBandId?: string | null): string {
  return `nexus_core_creative_contracts_v1_${resolveBandScopeKey(activeBandId)}`;
}

export function getCreativesRfpsKey(activeBandId?: string | null): string {
  return `nexus_core_creative_rfps_v1_${resolveBandScopeKey(activeBandId)}`;
}

export function getCreativesFavoritesKey(activeBandId?: string | null): string {
  return `nexus_creatives_favorites_${resolveBandScopeKey(activeBandId)}`;
}

export function getCreativesFollowedKey(activeBandId?: string | null): string {
  return `nexus_followed_creatives_${resolveBandScopeKey(activeBandId)}`;
}

export function getCreativesChatKey(activeBandId?: string | null): string {
  return `nexus_coordinator_chat_messages_${resolveBandScopeKey(activeBandId)}`;
}

/**
 * Deduplicate talent records by normalized ID and normalized business/display name
 * so fallback/seeded records never duplicate database creatives.
 */
export function deduplicateCreativeTalents<T extends { id?: string; name?: string }>(
  items: T[]
): T[] {
  const seenIds = new Set<string>();
  const seenNames = new Set<string>();
  const result: T[] = [];

  for (const item of items) {
    if (!item) continue;
    const normId = String(item.id || '').trim().toLowerCase();
    const normName = String(item.name || '').trim().toLowerCase().replace(/\s+/g, ' ');

    if (normId && seenIds.has(normId)) continue;
    if (normName && seenNames.has(normName)) continue;

    if (normId) seenIds.add(normId);
    if (normName) seenNames.add(normName);
    result.push(item);
  }

  return result;
}

/**
 * Build Tour Routing Intersect stops strictly from the active band's actual scheduled shows.
 * Returns an empty array when the band has no upcoming/scheduled stops (zero hardcoded city leaks).
 */
export function buildBandRoutingStopsFromShows(
  shows: Array<Partial<Show>> | undefined | null,
  activeBandId?: string | null,
  activeBandName?: string
): BandScopedRouteStop[] {
  if (!Array.isArray(shows) || shows.length === 0) return [];
  const bandIdClean = String(activeBandId || '').trim();

  const seenRegions = new Set<string>();
  const stops: BandScopedRouteStop[] = [];

  for (const show of shows) {
    if (!show) continue;
    // If bandId is known and show explicitly belongs to another band, skip it
    const showBandId = String((show as any).bandId || (show as any).band_id || '').trim();
    if (bandIdClean && showBandId && showBandId !== bandIdClean) {
      continue;
    }

    const rawCity = String(show.city || '').trim();
    const rawState = String((show as any).state || (show as any).state_province || '').trim();
    const region = rawCity
      ? rawState && !rawCity.toLowerCase().includes(rawState.toLowerCase())
        ? `${rawCity}, ${rawState}`
        : rawCity
      : '';

    if (!region) continue;
    const regionKey = `${region.toLowerCase()}__${String(show.date || '')}`;
    if (seenRegions.has(regionKey)) continue;
    seenRegions.add(regionKey);

    stops.push({
      id: `route-stop-${show.id || stops.length + 1}`,
      band_id: bandIdClean || showBandId || '',
      band_name: activeBandName || 'Band',
      target_region: region,
      start_date: String(show.date || 'TBD'),
      venue_name: String(show.venue || ''),
    });
  }

  return stops.sort((a, b) => a.start_date.localeCompare(b.start_date));
}

/**
 * Detect Supabase PostgREST schema-cache / missing table / offline relation errors
 * so UI surfaces a clean obsidian notice instead of raw Postgres internals.
 */
export function isSchemaCacheOrMissingTableError(errMsg?: string | null): boolean {
  const msg = String(errMsg || '').toLowerCase();
  if (!msg) return false;
  return (
    msg.includes('schema cache') ||
    msg.includes('could not find the table') ||
    msg.includes('pgrst205') ||
    msg.includes('pgrst204') ||
    msg.includes('42p01') ||
    msg.includes('relation') && msg.includes('does not exist')
  );
}

/**
 * Map a UI contract object to snake_case columns in public.creative_contracts_v1
 * with band_id, client_id, payer_id, and created_by attached for RLS + release-payout authorization.
 */
export function toCreativeContractDbPayload(
  contract: Record<string, any>,
  opts: {
    activeBandId?: string | null;
    userId?: string | null;
  }
): Record<string, any> {
  const bandId = String(opts.activeBandId || contract.band_id || '').trim() || null;
  const userId = String(opts.userId || contract.client_id || contract.created_by || '').trim() || null;

  return {
    id: contract.id,
    created_at: contract.created_at || new Date().toISOString(),
    updated_at: new Date().toISOString(),
    project_title: contract.project_title,
    creative_id: contract.creative_id,
    creative_name: contract.creative_name,
    creative_category: contract.creative_category,
    band_name: contract.band_name,
    band_id: bandId,
    client_id: userId,
    payer_id: userId,
    created_by: userId,
    fee: Number(contract.fee) || 0,
    timeline_days: Number(contract.timeline_days) || 1,
    enforced_protocols: contract.enforced_protocols || {},
    verified_protocols: contract.verified_protocols || {},
    status: contract.status || 'production',
    payment_intent_id: contract.payment_intent_id || null,
    payout_funded_amount:
      contract.payout_funded_amount !== undefined
        ? Number(contract.payout_funded_amount)
        : contract.payment_intent_id
          ? Number(contract.fee) || 0
          : 0,
    use_milestones: Boolean(contract.useMilestones ?? contract.use_milestones),
    milestones: Array.isArray(contract.milestones) ? contract.milestones : null,
    service_tier: contract.service_tier || null,
    is_rental: Boolean(contract.isRental ?? contract.is_rental),
    rental_details: contract.rental_details || null,
  };
}

/**
 * Normalize a row returned from public.creative_contracts_v1 into the UI CreativeContract shape.
 */
export function fromCreativeContractDbRow(row: Record<string, any>): Record<string, any> {
  const rawEnforced = row?.enforced_protocols;
  const enforcedProtocols =
    rawEnforced && typeof rawEnforced === 'object' && !Array.isArray(rawEnforced)
      ? rawEnforced
      : {};
  const rawVerified = row?.verified_protocols;
  const verifiedProtocols =
    rawVerified && typeof rawVerified === 'object' && !Array.isArray(rawVerified)
      ? rawVerified
      : {};

  return {
    ...row,
    fee: Number(row?.fee) || 0,
    timeline_days: Number(row?.timeline_days) || 1,
    enforced_protocols: enforcedProtocols,
    verified_protocols: verifiedProtocols,
    useMilestones: Boolean(row?.use_milestones ?? row?.useMilestones ?? (Array.isArray(row?.milestones) && row.milestones.length > 0)),
    isRental: Boolean(row?.is_rental ?? row?.isRental),
  };
}
