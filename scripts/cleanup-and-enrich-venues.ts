#!/usr/bin/env npx tsx
/**
 * Dry-Run-By-Default Venue Cleanup & Address Enrichment Script
 *
 * Performs:
 *   1. Country tag fixes for international venues mistakenly tagged "United States"
 *      (Canadian province codes/names, unambiguous cities like Glasgow/Leeuwarden,
 *       and unanimous linked public.shows.country signals).
 *   2. City typo fixes in public.venues and public.shows
 *      (e.g., "Colorodo Springs" -> "Colorado Springs", "Ausbury Park" -> "Asbury Park").
 *   3. Trailing-comma / punctuation trimming on already-populated street addresses
 *      (e.g., "1950 Market Center Blvd," -> "1950 Market Center Blvd").
 *   4. Near-duplicate venue stub detection & soft-archive merge planning
 *      (reassigns shows.venue_id + venue_crew_roster.venue_id on apply; never hard-deletes).
 *   5. Optional Mapbox geocoding pass strictly gated behind --geocode
 *      (uses MAPBOX_ACCESS_TOKEN / VITE_MAPBOX_ACCESS_TOKEN / VITE_MAPBOX_TOKEN).
 *
 * Usage (Windows cmd.exe):
 *   Dry-run preview (SAFE DEFAULT — zero writes, zero external API calls):
 *     npx tsx scripts/cleanup-and-enrich-venues.ts
 *
 *   Dry-run WITH optional Mapbox geocoding preview:
 *     set MAPBOX_ACCESS_TOKEN=pk.your_token && npx tsx scripts/cleanup-and-enrich-venues.ts --geocode
 *
 *   Apply live writes (requires BOTH --apply AND --confirm-venue-cleanup + SUPABASE_SERVICE_ROLE_KEY):
 *     set SUPABASE_SERVICE_ROLE_KEY=your_service_key && npx tsx scripts/cleanup-and-enrich-venues.ts --apply --confirm-venue-cleanup
 *
 * Optional flags:
 *   --geocode            Enable opt-in Mapbox geocoding for remaining missing-address venues
 *   --geocode-limit=N    Max venues to geocode per run (default: 50)
 *   --sample-limit=N     Max items to print per section (default: 50)
 */

import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import {
  cleanAddressPart,
  extractStreetAddress,
  findMatchingVenueByAddressKey,
} from '../src/utils/venueAddressUtils';
import {
  detectDuplicateVenueMerges,
  inferVenueCountry,
  normalizeCityTypo,
  selectHighConfidenceMapboxFeature,
  shouldSkipGeocodingVenue,
  trimAddressPunctuation,
  type CleanupVenueRecord,
  type MapboxFeatureLike,
} from '../src/utils/venueCleanupUtils';

const FALLBACK_SUPABASE_URL = 'https://cyjnpuneruonskfzpmqo.supabase.co';
const FALLBACK_SUPABASE_ANON_KEY =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImN5am5wdW5lcnVvbnNrZnpwbXFvIiwicm9sZSI6ImFub24iLCJpYXQiOjE3Nzk4NTA1NjIsImV4cCI6MjA5NTQyNjU2Mn0.94h4Ao-cpLXwU8xxJsKln0iud2wOw746yZlAdFP2gDM';

const PAGE_SIZE = 1000;
const GEOCODE_DELAY_MS = 250;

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

interface FieldChange {
  id: string;
  label: string;
  patch: Record<string, any>;
  details: string[];
}

interface GeocodeProposal {
  id: string;
  name: string;
  location: string;
  address: string;
  lat: number;
  lng: number;
  relevance: number;
  placeType: string;
}

function isMissingColumnError(err: { code?: string; message?: string } | null): boolean {
  if (!err) return false;
  const code = String(err.code || '');
  const msg = String(err.message || '').toLowerCase();
  return code === '42703' || code === 'PGRST204' || msg.includes('does not exist');
}

function isMissingTableError(err: { code?: string; message?: string } | null): boolean {
  if (!err) return false;
  const code = String(err.code || '');
  const msg = String(err.message || '').toLowerCase();
  return code === '42P01' || code === 'PGRST205' || msg.includes('could not find the table');
}

function parseIntFlag(args: string[], prefix: string, defaultVal: number): number {
  const flag = args.find((a) => a.startsWith(`${prefix}=`));
  if (!flag) return defaultVal;
  const parsed = parseInt(flag.split('=')[1] || '', 10);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : defaultVal;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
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

async function geocodeVenueWithMapbox(
  venue: CleanupVenueRecord,
  token: string,
  effectiveCity: string,
  effectiveCountry: string
): Promise<GeocodeProposal | null> {
  const queryParts = [
    cleanAddressPart(venue.name),
    effectiveCity,
    cleanAddressPart(venue.state_province),
    effectiveCountry,
  ].filter(Boolean);

  if (queryParts.length < 2) return null;
  const query = queryParts.join(', ');
  const url =
    `https://api.mapbox.com/geocoding/v5/mapbox.places/${encodeURIComponent(query)}.json` +
    `?access_token=${encodeURIComponent(token)}&types=poi,address&limit=3`;

  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Mapbox HTTP ${response.status}`);
  }
  const payload = (await response.json()) as { features?: MapboxFeatureLike[] };
  const match = selectHighConfidenceMapboxFeature(payload.features || [], {
    name: venue.name,
    city: effectiveCity,
    state_province: venue.state_province,
    country: effectiveCountry,
  });
  if (!match) return null;

  return {
    id: venue.id,
    name: cleanAddressPart(venue.name) || venue.id,
    location: [effectiveCity, venue.state_province, effectiveCountry].filter(Boolean).join(', '),
    address: match.address,
    lat: match.lat,
    lng: match.lng,
    relevance: match.relevance,
    placeType: match.placeType,
  };
}

function getMapboxTokenFromEnv(): string {
  return (
    process.env.MAPBOX_ACCESS_TOKEN ||
    process.env.VITE_MAPBOX_ACCESS_TOKEN ||
    process.env.VITE_MAPBOX_TOKEN ||
    ''
  ).trim();
}

async function main() {
  const args = process.argv.slice(2);
  const wantsApply = args.includes('--apply');
  const confirmed = args.includes('--confirm-venue-cleanup');
  const wantsGeocode = args.includes('--geocode');
  const isApplyMode = wantsApply && confirmed;
  const sampleLimit = parseIntFlag(args, '--sample-limit', 50);
  const geocodeLimit = parseIntFlag(args, '--geocode-limit', 50);

  if (wantsApply && !confirmed) {
    console.error(
      'Refusing to apply writes: BOTH --apply AND --confirm-venue-cleanup are required.\n' +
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
    console.error(
      'SUPABASE_SERVICE_ROLE_KEY is required when running with --apply --confirm-venue-cleanup.'
    );
    process.exit(1);
  }

  const mapboxToken = wantsGeocode ? getMapboxTokenFromEnv() : '';
  if (wantsGeocode && !mapboxToken) {
    console.error(
      '--geocode requested, but no Mapbox token found in MAPBOX_ACCESS_TOKEN, VITE_MAPBOX_ACCESS_TOKEN, or VITE_MAPBOX_TOKEN.'
    );
    process.exit(1);
  }

  const clientKey = isApplyMode ? serviceKey : serviceKey || anonKey;
  const supabase = createClient(supabaseUrl, clientKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  console.log(
    `[venue-cleanup] Mode: ${isApplyMode ? 'APPLY (LIVE WRITES)' : 'DRY-RUN (read-only)'}`
  );
  console.log(`[venue-cleanup] Target: ${supabaseUrl}`);
  console.log(`[venue-cleanup] External geocoding (--geocode): ${wantsGeocode ? `ENABLED (limit=${geocodeLimit})` : 'DISABLED (0 external calls)'}`);

  const venuesRes = await fetchAllRows<CleanupVenueRecord>(
    supabase,
    'venues',
    'id,name,city,state_province,country,address,full_address,lat,lng,status,deleted_at,is_locked,claimed_by,claim_status,created_at,website,phone,booking_email,capacity',
    'id,name,city,state_province,country,address,status,deleted_at'
  );
  if (venuesRes.error) {
    console.error(`[venue-cleanup] Failed loading public.venues: ${venuesRes.error}`);
    process.exit(1);
  }

  const showsRes = await fetchAllRows<ShowRow>(
    supabase,
    'shows',
    'id,venue_id,venue_name,venue,venue_address,city,state_province,country',
    'id,venue_name,venue,venue_address,city,state_province'
  );
  if (showsRes.error) {
    console.error(`[venue-cleanup] Failed loading public.shows: ${showsRes.error}`);
    process.exit(1);
  }

  const activeVenues = venuesRes.rows.filter((v) => v && v.id && !v.deleted_at);
  const shows = showsRes.rows.filter((s) => s && s.id);

  // Map shows to venues (preferring explicit venue_id, falling back to normalized key)
  const showCountriesByVenueId = new Map<string, string[]>();
  const showIdsByVenueId = new Map<string, string[]>();
  const explicitShowIdsByVenueId = new Map<string, string[]>();

  for (const show of shows) {
    if (show.venue_id) {
      const explicitList = explicitShowIdsByVenueId.get(show.venue_id) || [];
      explicitList.push(show.id);
      explicitShowIdsByVenueId.set(show.venue_id, explicitList);
    }

    const matched = findMatchingVenueByAddressKey(activeVenues, show);
    if (!matched) continue;

    const list = showIdsByVenueId.get(matched.id) || [];
    list.push(show.id);
    showIdsByVenueId.set(matched.id, list);

    const showCountry = cleanAddressPart(show.country);
    if (showCountry) {
      const countries = showCountriesByVenueId.get(matched.id) || [];
      countries.push(showCountry);
      showCountriesByVenueId.set(matched.id, countries);
    }
  }

  // 1) Plan venue updates: city typos, country fixes, and trailing-comma trimming
  const venueChanges: FieldChange[] = [];
  const effectiveCityByVenueId = new Map<string, string>();
  const effectiveCountryByVenueId = new Map<string, string>();
  let countryFixCount = 0;
  let venueCityTypoCount = 0;
  let venueAddrTrimCount = 0;

  for (const v of activeVenues) {
    const patch: Record<string, any> = {};
    const details: string[] = [];

    const fixedCity = normalizeCityTypo(v.city);
    const effectiveCity = fixedCity || cleanAddressPart(v.city);
    effectiveCityByVenueId.set(v.id, effectiveCity);
    if (fixedCity) {
      patch.city = fixedCity;
      details.push(`city: "${v.city}" -> "${fixedCity}"`);
      venueCityTypoCount += 1;
    }

    const countryFix = inferVenueCountry(
      { city: effectiveCity, state_province: v.state_province, country: v.country },
      showCountriesByVenueId.get(v.id) || []
    );
    const effectiveCountry = countryFix ? countryFix.nextCountry : cleanAddressPart(v.country);
    effectiveCountryByVenueId.set(v.id, effectiveCountry);
    if (countryFix) {
      patch.country = countryFix.nextCountry;
      details.push(
        `country: "${cleanAddressPart(v.country) || '(empty)'}" -> "${countryFix.nextCountry}" (${countryFix.reason})`
      );
      countryFixCount += 1;
    }

    if (typeof v.address === 'string' && v.address.trim()) {
      const trimmed = trimAddressPunctuation(v.address);
      if (trimmed && trimmed !== v.address) {
        patch.address = trimmed;
        details.push(`address: "${v.address}" -> "${trimmed}"`);
        venueAddrTrimCount += 1;
      }
    }

    if (typeof v.full_address === 'string' && v.full_address.trim()) {
      const trimmedFull = trimAddressPunctuation(v.full_address);
      if (trimmedFull && trimmedFull !== v.full_address) {
        patch.full_address = trimmedFull;
        details.push(`full_address: "${v.full_address}" -> "${trimmedFull}"`);
      }
    }

    if (Object.keys(patch).length > 0) {
      venueChanges.push({
        id: v.id,
        label: [v.name || 'Unnamed', v.city, v.state_province].filter(Boolean).join(', '),
        patch,
        details,
      });
    }
  }

  // 2) Plan show updates: city typos and trailing-comma address trimming
  const showChanges: FieldChange[] = [];
  let showCityTypoCount = 0;
  let showAddrTrimCount = 0;

  for (const s of shows) {
    const patch: Record<string, any> = {};
    const details: string[] = [];

    const fixedCity = normalizeCityTypo(s.city);
    if (fixedCity) {
      patch.city = fixedCity;
      details.push(`city: "${s.city}" -> "${fixedCity}"`);
      showCityTypoCount += 1;
    }

    if (typeof s.venue_address === 'string' && s.venue_address.trim()) {
      const trimmed = trimAddressPunctuation(s.venue_address);
      if (trimmed && trimmed !== s.venue_address) {
        patch.venue_address = trimmed;
        details.push(`venue_address: "${s.venue_address}" -> "${trimmed}"`);
        showAddrTrimCount += 1;
      }
    }

    if (Object.keys(patch).length > 0) {
      showChanges.push({
        id: s.id,
        label: [s.venue_name || s.venue || 'Unnamed Show Venue', s.city, s.state_province]
          .filter(Boolean)
          .join(', '),
        patch,
        details,
      });
    }
  }

  // 3) Near-duplicate stub detection using typo-normalized cities
  const normalizedVenuesForDupes: CleanupVenueRecord[] = activeVenues.map((v) => ({
    ...v,
    city: effectiveCityByVenueId.get(v.id) || v.city,
    country: effectiveCountryByVenueId.get(v.id) || v.country,
  }));
  const { merges, conflicts } = detectDuplicateVenueMerges(
    normalizedVenuesForDupes,
    explicitShowIdsByVenueId
  );

  const duplicateIds = new Set(merges.map((m) => m.duplicateId));

  // 4) Optional opt-in Mapbox geocoding for remaining missing-address active venues
  const geocodeCandidates = activeVenues.filter((v) => {
    if (duplicateIds.has(v.id)) return false;
    return !shouldSkipGeocodingVenue(v).skip;
  });
  const skippedForGeocode = activeVenues.filter((v) => {
    if (duplicateIds.has(v.id)) return false;
    return shouldSkipGeocodingVenue(v).skip && !extractStreetAddress(v);
  });

  const geocodeProposals: GeocodeProposal[] = [];
  let geocodeAttempted = 0;
  let geocodeNoMatch = 0;
  let geocodeErrors = 0;

  if (wantsGeocode && mapboxToken) {
    const batch = geocodeCandidates.slice(0, geocodeLimit);
    console.log(`\n[venue-cleanup] Geocoding ${batch.length} of ${geocodeCandidates.length} eligible missing-address venues...`);
    for (const v of batch) {
      geocodeAttempted += 1;
      try {
        const hit = await geocodeVenueWithMapbox(
          v,
          mapboxToken,
          effectiveCityByVenueId.get(v.id) || cleanAddressPart(v.city),
          effectiveCountryByVenueId.get(v.id) || cleanAddressPart(v.country)
        );
        if (hit) {
          geocodeProposals.push(hit);
        } else {
          geocodeNoMatch += 1;
        }
      } catch (err: any) {
        geocodeErrors += 1;
        console.warn(`  [geocode warn] ${v.name} (${v.id}): ${err?.message || err}`);
      }
      if (geocodeAttempted < batch.length) {
        await sleep(GEOCODE_DELAY_MS);
      }
    }
  }

  // --- Print Summary ---
  console.log('\n--- Venue Cleanup Summary ---');
  console.log(`Active venues scanned:                  ${activeVenues.length}`);
  console.log(`Shows scanned:                          ${shows.length}`);
  console.log(`Venue country fixes proposed:           ${countryFixCount}`);
  console.log(`Venue city typo fixes proposed:         ${venueCityTypoCount}`);
  console.log(`Venue trailing-comma trims proposed:    ${venueAddrTrimCount}`);
  console.log(`Show city typo fixes proposed:          ${showCityTypoCount}`);
  console.log(`Show trailing-comma trims proposed:     ${showAddrTrimCount}`);
  console.log(`Near-duplicate merge plans:             ${merges.length}`);
  console.log(`Skipped locked/claimed dupe conflicts:  ${conflicts.length}`);
  console.log(`Eligible missing-address for --geocode: ${geocodeCandidates.length}`);
  console.log(`Skipped missing-address (no city/vague):${skippedForGeocode.length}`);
  if (wantsGeocode) {
    console.log(`Geocoding attempted:                    ${geocodeAttempted}`);
    console.log(`High-confidence geocode hits:           ${geocodeProposals.length}`);
    console.log(`No high-confidence match:               ${geocodeNoMatch}`);
    console.log(`Geocode request errors:                 ${geocodeErrors}`);
  }

  if (venueChanges.length > 0 && sampleLimit > 0) {
    console.log(`\nProposed public.venues updates (${Math.min(sampleLimit, venueChanges.length)} of ${venueChanges.length}):`);
    for (const c of venueChanges.slice(0, sampleLimit)) {
      console.log(`  [venue ${c.id}] ${c.label}`);
      for (const d of c.details) console.log(`    - ${d}`);
    }
  }

  if (showChanges.length > 0 && sampleLimit > 0) {
    console.log(`\nProposed public.shows updates (${Math.min(sampleLimit, showChanges.length)} of ${showChanges.length}):`);
    for (const c of showChanges.slice(0, sampleLimit)) {
      console.log(`  [show ${c.id}] ${c.label}`);
      for (const d of c.details) console.log(`    - ${d}`);
    }
  }

  if (merges.length > 0 && sampleLimit > 0) {
    console.log(`\nProposed near-duplicate merges (${Math.min(sampleLimit, merges.length)} of ${merges.length}):`);
    for (const m of merges.slice(0, sampleLimit)) {
      console.log(`  - KEEP canonical [${m.canonicalId}] "${m.canonicalName}" (${m.canonicalLocation}) addr="${m.canonicalAddress || '(missing)'}"`);
      console.log(`    ARCHIVE dupe   [${m.duplicateId}] "${m.duplicateName}" (${m.duplicateLocation}) addr="${m.duplicateAddress || '(missing)'}"`);
      console.log(`    Reason: ${m.reason} | Shows referencing dupe: ${m.showsReferencingDuplicate.length}`);
      if (m.showsReferencingDuplicate.length > 0) {
        console.log(`    Show IDs: ${m.showsReferencingDuplicate.join(', ')}`);
      }
      if (m.fillCanonicalAddress) {
        console.log(`    Will copy address to canonical: "${m.fillCanonicalAddress}"`);
      }
      if (m.fillCanonicalCoords) {
        console.log(`    Will copy coords to canonical: (${m.fillCanonicalCoords.lat}, ${m.fillCanonicalCoords.lng})`);
      }
    }
  }

  if (conflicts.length > 0 && sampleLimit > 0) {
    console.log(`\nSkipped protected duplicate conflicts (${Math.min(sampleLimit, conflicts.length)} of ${conflicts.length}):`);
    for (const conf of conflicts.slice(0, sampleLimit)) {
      console.log(`  - [${conf.firstId}] "${conf.firstName}" vs [${conf.secondId}] "${conf.secondName}": ${conf.reason}`);
    }
  }

  if (geocodeProposals.length > 0 && sampleLimit > 0) {
    console.log(`\nHigh-confidence Mapbox geocode proposals (${Math.min(sampleLimit, geocodeProposals.length)} of ${geocodeProposals.length}):`);
    for (const g of geocodeProposals.slice(0, sampleLimit)) {
      console.log(
        `  [venue ${g.id}] ${g.name} (${g.location}) <= "${g.address}" ` +
          `[${g.placeType}, rel=${g.relevance.toFixed(2)}, ${g.lat.toFixed(5)}, ${g.lng.toFixed(5)}]`
      );
    }
  }

  if (!isApplyMode) {
    console.log(
      '\nDry-run complete — ZERO database writes performed.\n' +
        'Windows cmd.exe commands:\n' +
        '  Dry-run:  npx tsx scripts/cleanup-and-enrich-venues.ts\n' +
        '  Apply:    set SUPABASE_SERVICE_ROLE_KEY=<key> && npx tsx scripts/cleanup-and-enrich-venues.ts --apply --confirm-venue-cleanup'
    );
    return;
  }

  // --- Apply Mode ---
  let appliedVenueChanges = 0;
  let failedVenueChanges = 0;
  for (const c of venueChanges) {
    const { error } = await supabase.from('venues').update(c.patch).eq('id', c.id);
    if (error) {
      failedVenueChanges += 1;
      console.warn(`  [warn] venue ${c.id} update failed: ${error.message}`);
    } else {
      appliedVenueChanges += 1;
    }
  }

  let appliedShowChanges = 0;
  let failedShowChanges = 0;
  for (const c of showChanges) {
    const { error } = await supabase.from('shows').update(c.patch).eq('id', c.id);
    if (error) {
      failedShowChanges += 1;
      console.warn(`  [warn] show ${c.id} update failed: ${error.message}`);
    } else {
      appliedShowChanges += 1;
    }
  }

  let appliedMerges = 0;
  let failedMerges = 0;
  let reassignedShows = 0;
  const nowIso = new Date().toISOString();

  for (const m of merges) {
    try {
      // 1) Copy missing address/coords from duplicate to canonical (never overwrite populated fields)
      const canonicalPatch: Record<string, any> = {};
      if (m.fillCanonicalAddress) canonicalPatch.address = m.fillCanonicalAddress;
      if (m.fillCanonicalCoords) {
        canonicalPatch.lat = m.fillCanonicalCoords.lat;
        canonicalPatch.lng = m.fillCanonicalCoords.lng;
      }
      if (Object.keys(canonicalPatch).length > 0) {
        const { error: canonErr } = await supabase
          .from('venues')
          .update(canonicalPatch)
          .eq('id', m.canonicalId);
        if (canonErr) {
          throw new Error(`canonical update failed: ${canonErr.message}`);
        }
      }

      // 2) Reassign public.shows.venue_id references from duplicate to canonical
      if (m.showsReferencingDuplicate.length > 0) {
        const { error: showReassignErr } = await supabase
          .from('shows')
          .update({ venue_id: m.canonicalId })
          .eq('venue_id', m.duplicateId);
        if (showReassignErr) {
          throw new Error(`shows reassignment failed: ${showReassignErr.message}`);
        }
        reassignedShows += m.showsReferencingDuplicate.length;
      }

      // 3) Reassign venue_crew_roster.venue_id if table exists
      const { error: crewErr } = await supabase
        .from('venue_crew_roster')
        .update({ venue_id: m.canonicalId })
        .eq('venue_id', m.duplicateId);
      if (crewErr && !isMissingTableError(crewErr) && !isMissingColumnError(crewErr)) {
        console.warn(`  [warn] venue_crew_roster reassign for ${m.duplicateId}: ${crewErr.message}`);
      }

      // 4) Soft-archive duplicate (never hard-delete)
      const archivePatch: Record<string, any> = {
        deleted_at: nowIso,
        status: 'merged',
        needs_enrichment: false,
      };
      let { error: archiveErr } = await supabase
        .from('venues')
        .update(archivePatch)
        .eq('id', m.duplicateId);
      if (archiveErr && isMissingColumnError(archiveErr)) {
        const fallback = await supabase
          .from('venues')
          .update({ deleted_at: nowIso })
          .eq('id', m.duplicateId);
        archiveErr = fallback.error;
      }
      if (archiveErr) {
        throw new Error(`duplicate archive failed: ${archiveErr.message}`);
      }

      appliedMerges += 1;
    } catch (err: any) {
      failedMerges += 1;
      console.warn(`  [warn] merge ${m.duplicateId} -> ${m.canonicalId} failed: ${err?.message || err}`);
    }
  }

  let appliedGeocodes = 0;
  let failedGeocodes = 0;
  for (const g of geocodeProposals) {
    // Non-destructive guard: only update if address is still null or empty
    const { error } = await supabase
      .from('venues')
      .update({
        address: g.address,
        lat: g.lat,
        lng: g.lng,
        needs_enrichment: false,
      })
      .eq('id', g.id)
      .or('address.is.null,address.eq.');
    if (error) {
      failedGeocodes += 1;
      console.warn(`  [warn] geocode write ${g.id} failed: ${error.message}`);
    } else {
      appliedGeocodes += 1;
    }
  }

  console.log('\n--- Apply Results ---');
  console.log(`Venue field updates: ${appliedVenueChanges} (failed: ${failedVenueChanges})`);
  console.log(`Show field updates:  ${appliedShowChanges} (failed: ${failedShowChanges})`);
  console.log(`Duplicate merges:    ${appliedMerges} (failed: ${failedMerges}, shows reassigned: ${reassignedShows})`);
  if (wantsGeocode) {
    console.log(`Geocode fills:       ${appliedGeocodes} (failed: ${failedGeocodes})`);
  }
}

main().catch((err) => {
  console.error('[venue-cleanup] Unexpected failure:', err);
  process.exit(1);
});
