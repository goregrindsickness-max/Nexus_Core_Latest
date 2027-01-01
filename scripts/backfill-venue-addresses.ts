#!/usr/bin/env npx tsx
/**
 * Dry-Run-By-Default Bidirectional Venue Street Address Backfill Runner
 *
 * Cross-fills missing `street_address` / `address` values between `public.shows`
 * and `public.venues` with ZERO external API calls.
 *
 * Usage:
 *   1. Dry-run preview (SAFE DEFAULT — zero database writes):
 *        npx tsx scripts/backfill-venue-addresses.ts
 *
 *   2. Apply live backfill (requires BOTH --apply AND --confirm-backfill + SUPABASE_SERVICE_ROLE_KEY):
 *        SUPABASE_SERVICE_ROLE_KEY=... npx tsx scripts/backfill-venue-addresses.ts --apply --confirm-backfill
 *
 * Optional flags:
 *   --sample-limit=N   Number of remaining venues missing addresses to print (default: 20)
 */

import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import {
  cleanAddressPart,
  extractStreetAddress,
  normalizeVenueAddressKey,
  normalizeVenueCityOnlyKey,
} from '../src/utils/venueAddressUtils';

const FALLBACK_SUPABASE_URL = 'https://cyjnpuneruonskfzpmqo.supabase.co';
const FALLBACK_SUPABASE_ANON_KEY =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImN5am5wdW5lcnVvbnNrZnpwbXFvIiwicm9sZSI6ImFub24iLCJpYXQiOjE3Nzk4NTA1NjIsImV4cCI6MjA5NTQyNjU2Mn0.94h4Ao-cpLXwU8xxJsKln0iud2wOw746yZlAdFP2gDM';

const PAGE_SIZE = 1000;

interface VenueRow {
  id: string;
  name?: string | null;
  city?: string | null;
  state_province?: string | null;
  country?: string | null;
  address?: string | null;
  deleted_at?: string | null;
}

interface ShowRow {
  id: string;
  venue_id?: string | null;
  venue_name?: string | null;
  venue?: string | null;
  venue_address?: string | null;
  city?: string | null;
  state_province?: string | null;
  country?: string | null;
}

interface PlannedUpdate {
  id: string;
  label: string;
  address: string;
  source: string;
}

function isMissingColumnError(err: { code?: string; message?: string } | null): boolean {
  if (!err) return false;
  const code = String(err.code || '');
  const msg = String(err.message || '').toLowerCase();
  return code === '42703' || code === 'PGRST204' || msg.includes('does not exist');
}

async function fetchAllRows<T>(
  supabase: SupabaseClient,
  table: string,
  selectColumns: string,
  fallbackColumns?: string
): Promise<{ rows: T[]; error?: string }> {
  const rows: T[] = [];
  let cols = selectColumns;
  let offset = 0;

  while (true) {
    const { data, error } = await supabase
      .from(table)
      .select(cols)
      .range(offset, offset + PAGE_SIZE - 1);

    if (error) {
      if (offset === 0 && fallbackColumns && cols !== fallbackColumns && isMissingColumnError(error)) {
        cols = fallbackColumns;
        continue;
      }
      return { rows, error: `${error.code || ''} ${error.message}`.trim() };
    }

    if (!Array.isArray(data) || data.length === 0) break;
    rows.push(...(data as T[]));
    if (data.length < PAGE_SIZE) break;
    offset += PAGE_SIZE;
  }

  return { rows };
}

function buildVenueLookupMaps(venues: VenueRow[]) {
  const byId = new Map<string, VenueRow>();
  const byExactKey = new Map<string, VenueRow>();
  const byCityKey = new Map<string, VenueRow[]>();

  for (const v of venues) {
    if (!v || v.deleted_at) continue;
    if (v.id) byId.set(String(v.id).toLowerCase(), v);

    const exact = normalizeVenueAddressKey({
      name: v.name,
      city: v.city,
      state_province: v.state_province,
    });
    if (exact && !byExactKey.has(exact)) {
      byExactKey.set(exact, v);
    }

    const cityKey = normalizeVenueCityOnlyKey({
      name: v.name,
      city: v.city,
    });
    if (cityKey) {
      const list = byCityKey.get(cityKey) || [];
      list.push(v);
      byCityKey.set(cityKey, list);
    }
  }

  return { byId, byExactKey, byCityKey };
}

function matchVenueForShow(show: ShowRow, maps: ReturnType<typeof buildVenueLookupMaps>): VenueRow | null {
  if (show.venue_id) {
    const idHit = maps.byId.get(String(show.venue_id).trim().toLowerCase());
    if (idHit) return idHit;
  }

  const exact = normalizeVenueAddressKey({
    venue_name: show.venue_name,
    venue: show.venue,
    city: show.city,
    state_province: show.state_province,
  });
  if (exact) {
    const exactHit = maps.byExactKey.get(exact);
    if (exactHit) return exactHit;
  }

  const cityKey = normalizeVenueCityOnlyKey({
    venue_name: show.venue_name,
    venue: show.venue,
    city: show.city,
  });
  if (cityKey) {
    const candidates = maps.byCityKey.get(cityKey) || [];
    const showState = cleanAddressPart(show.state_province).toLowerCase();
    const compatible = candidates.filter((v) => {
      const vState = cleanAddressPart(v.state_province).toLowerCase();
      if (showState && vState && showState !== vState) return false;
      return true;
    });
    if (compatible.length === 1) return compatible[0];
  }

  return null;
}

function parseSampleLimit(args: string[]): number {
  const flag = args.find((a) => a.startsWith('--sample-limit='));
  if (!flag) return 20;
  const num = parseInt(flag.split('=')[1] || '', 10);
  return Number.isFinite(num) && num >= 0 ? num : 20;
}

async function main() {
  const args = process.argv.slice(2);
  const wantsApply = args.includes('--apply');
  const confirmed = args.includes('--confirm-backfill');
  const isApplyMode = wantsApply && confirmed;
  const sampleLimit = parseSampleLimit(args);

  if (wantsApply && !confirmed) {
    console.error(
      'Refusing to apply writes: BOTH --apply AND --confirm-backfill are required.\n' +
        'Run without flags for a safe dry-run preview.'
    );
    process.exit(1);
  }

  const supabaseUrl =
    process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || FALLBACK_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  const anonKey =
    process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY || FALLBACK_SUPABASE_ANON_KEY;

  if (isApplyMode && !serviceKey) {
    console.error('SUPABASE_SERVICE_ROLE_KEY is required when running with --apply --confirm-backfill.');
    process.exit(1);
  }

  const clientKey = isApplyMode ? serviceKey : serviceKey || anonKey;
  const supabase = createClient(supabaseUrl, clientKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  console.log(
    `[venue-address-backfill] Mode: ${isApplyMode ? 'APPLY (LIVE WRITES)' : 'DRY-RUN (read-only)'}`
  );
  console.log(`[venue-address-backfill] Target: ${supabaseUrl}`);
  console.log('[venue-address-backfill] External API calls: 0');

  const venuesRes = await fetchAllRows<VenueRow>(
    supabase,
    'venues',
    'id,name,city,state_province,country,address,deleted_at',
    'id,name,city,state_province,country,address'
  );
  if (venuesRes.error) {
    console.error(`[venue-address-backfill] Failed loading public.venues: ${venuesRes.error}`);
    process.exit(1);
  }

  const showsRes = await fetchAllRows<ShowRow>(
    supabase,
    'shows',
    'id,venue_id,venue_name,venue,venue_address,city,state_province,country',
    'id,venue_name,venue,venue_address,city,state_province'
  );
  if (showsRes.error) {
    console.error(`[venue-address-backfill] Failed loading public.shows: ${showsRes.error}`);
    process.exit(1);
  }

  const activeVenues = venuesRes.rows.filter((v) => v && !v.deleted_at);
  const shows = showsRes.rows.filter(Boolean);
  const maps = buildVenueLookupMaps(activeVenues);

  // Build candidate addresses from shows grouped by matched venue id
  const showAddressByVenueId = new Map<string, Set<string>>();
  const venueUpdates: PlannedUpdate[] = [];
  const showUpdates: PlannedUpdate[] = [];
  let conflictsSkipped = 0;

  for (const show of shows) {
    const matchedVenue = matchVenueForShow(show, maps);
    if (!matchedVenue) continue;
    const vid = String(matchedVenue.id);
    const showAddr = cleanAddressPart(show.venue_address);
    const venueAddr = extractStreetAddress(matchedVenue);

    if (showAddr && !venueAddr) {
      const set = showAddressByVenueId.get(vid) || new Set<string>();
      set.add(showAddr);
      showAddressByVenueId.set(vid, set);
    } else if (!showAddr && venueAddr) {
      showUpdates.push({
        id: show.id,
        label: [show.venue_name || show.venue || matchedVenue.name, show.city, show.state_province]
          .filter(Boolean)
          .join(', '),
        address: venueAddr,
        source: `venue:${vid}`,
      });
    }
  }

  // Decide venue updates (skip ambiguous conflicts where different shows disagree on street address)
  const plannedVenueAddressMap = new Map<string, string>();
  for (const [vid, addrSet] of showAddressByVenueId.entries()) {
    const venue = maps.byId.get(vid.toLowerCase());
    if (!venue) continue;
    const distinctNormalized = new Map<string, string>();
    for (const candidate of addrSet) {
      const norm = candidate.toLowerCase().replace(/\s+/g, ' ').trim();
      if (!distinctNormalized.has(norm)) {
        distinctNormalized.set(norm, candidate);
      }
    }
    if (distinctNormalized.size > 1) {
      conflictsSkipped += 1;
      continue;
    }
    const chosen = Array.from(distinctNormalized.values())[0];
    if (chosen) {
      plannedVenueAddressMap.set(vid, chosen);
      venueUpdates.push({
        id: vid,
        label: [venue.name, venue.city, venue.state_province].filter(Boolean).join(', '),
        address: chosen,
        source: 'shows',
      });
    }
  }

  // Compute remaining venues still missing addresses after cross-fill
  const remainingMissing = activeVenues.filter((v) => {
    const existing = extractStreetAddress(v);
    if (existing) return false;
    if (plannedVenueAddressMap.has(String(v.id))) return false;
    return true;
  });

  console.log('\n--- Summary ---');
  console.log(`Active venues scanned:            ${activeVenues.length}`);
  console.log(`Shows scanned:                    ${shows.length}`);
  console.log(`Venues to fill from shows:        ${venueUpdates.length}`);
  console.log(`Shows to fill from venues:        ${showUpdates.length}`);
  console.log(`Ambiguous venue conflicts skipped:${conflictsSkipped}`);
  console.log(`Remaining venues missing address: ${remainingMissing.length}`);

  if (venueUpdates.length > 0) {
    console.log('\nSample venue updates:');
    for (const u of venueUpdates.slice(0, 10)) {
      console.log(`  [venue ${u.id}] ${u.label}  <=  "${u.address}"`);
    }
  }

  if (showUpdates.length > 0) {
    console.log('\nSample show updates:');
    for (const u of showUpdates.slice(0, 10)) {
      console.log(`  [show ${u.id}] ${u.label}  <=  "${u.address}"`);
    }
  }

  if (remainingMissing.length > 0 && sampleLimit > 0) {
    console.log(`\nRemaining venues still missing street_address (first ${Math.min(sampleLimit, remainingMissing.length)} of ${remainingMissing.length}):`);
    for (const v of remainingMissing.slice(0, sampleLimit)) {
      const loc = [v.city, v.state_province, v.country].filter(Boolean).join(', ') || 'Location TBD';
      console.log(`  - ${v.name || 'Unnamed'} (${loc}) [id=${v.id}]`);
    }
  }

  if (!isApplyMode) {
    console.log(
      '\nDry-run complete — no database writes performed.\n' +
        'To apply these cross-fills, run:\n' +
        '  SUPABASE_SERVICE_ROLE_KEY=... npx tsx scripts/backfill-venue-addresses.ts --apply --confirm-backfill'
    );
    return;
  }

  let appliedVenues = 0;
  let failedVenues = 0;
  for (const u of venueUpdates) {
    const { error } = await supabase.from('venues').update({ address: u.address }).eq('id', u.id);
    if (error) {
      failedVenues += 1;
      console.warn(`  [warn] venue ${u.id} update failed: ${error.message}`);
    } else {
      appliedVenues += 1;
    }
  }

  let appliedShows = 0;
  let failedShows = 0;
  for (const u of showUpdates) {
    const { error } = await supabase.from('shows').update({ venue_address: u.address }).eq('id', u.id);
    if (error) {
      failedShows += 1;
      console.warn(`  [warn] show ${u.id} update failed: ${error.message}`);
    } else {
      appliedShows += 1;
    }
  }

  console.log('\n--- Apply Results ---');
  console.log(`Venues updated: ${appliedVenues} (failed: ${failedVenues})`);
  console.log(`Shows updated:  ${appliedShows} (failed: ${failedShows})`);
}

main().catch((err) => {
  console.error('[venue-address-backfill] Unexpected failure:', err);
  process.exit(1);
});
