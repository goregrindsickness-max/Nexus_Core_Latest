#!/usr/bin/env npx tsx
/**
 * Dry-Run-By-Default Missing Community Bands & Releases Restore Script
 *
 * Re-inserts missing `public.bands` rows using their original UUIDs with
 * `ON CONFLICT (id) DO NOTHING`, and re-seeds their cached `public.releases`
 * from `data/releases_cache.json` with `ON CONFLICT (id) DO NOTHING` —
 * EXPLICITLY EXCLUDING Virulent Excision's releases (re-uploaded fresh).
 *
 * Usage (Windows cmd.exe):
 *   1. Dry-run preview (SAFE DEFAULT — zero DB writes):
 *        npx tsx scripts/restore-missing-bands.ts
 *
 *   2. Optional override for the unnamed cached release band fb7dbdff-5373-44e2-b4ec-d823fe3d972d:
 *        npx tsx scripts/restore-missing-bands.ts --unknown-band-name="Actual Band Name"
 *
 *   3. Apply live restore (requires BOTH --apply AND --confirm-restore + SUPABASE_SERVICE_ROLE_KEY):
 *        set SUPABASE_SERVICE_ROLE_KEY=your_service_key && npx tsx scripts/restore-missing-bands.ts --apply --confirm-restore
 */

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createClient } from '@supabase/supabase-js';
import { ensureUUID } from '../src/services/schemaResilienceService';

const FALLBACK_SUPABASE_URL = 'https://cyjnpuneruonskfzpmqo.supabase.co';
const FALLBACK_SUPABASE_ANON_KEY =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImN5am5wdW5lcnVvbnNrZnpwbXFvIiwicm9sZSI6ImFub24iLCJpYXQiOjE3Nzk4NTA1NjIsImV4cCI6MjA5NTQyNjU2Mn0.94h4Ao-cpLXwU8xxJsKln0iud2wOw746yZlAdFP2gDM';

const VIRULENT_EXCISION_ID = 'cbddb810-259b-4230-9968-3d402dfdb872';
const OWNER_CREATOR_ID = '5403162d-1947-43aa-b5f6-38a1bd2a1b80';
const UNKNOWN_PARAPHILIA_BAND_ID = 'fb7dbdff-5373-44e2-b4ec-d823fe3d972d';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface RestoreBandSeed {
  id: string;
  band_name: string;
  custom_slug: string;
  creator_id: string | null;
  micro_genres: string[];
  founded_year?: number | null;
  city?: string | null;
  state_province?: string | null;
  country?: string | null;
  record_label?: string | null;
  bio?: string | null;
  status: string;
  is_verified?: boolean;
  needsNameConfirmation?: boolean;
}

interface CachedReleaseRow {
  id: string;
  band_id?: string | null;
  band?: string | null;
  band_name?: string | null;
  label_id?: string | null;
  title: string;
  catalog_id?: string | null;
  type?: string | null;
  release_date?: string | null;
  label?: string | null;
  genre?: string | null;
  cover_image?: string | null;
  cover_url?: string | null;
  cover_color?: string | null;
  tracks?: any[];
  formats?: Record<string, any>;
  digital?: any[];
  audio_vault_path?: string | null;
  status?: string | null;
  created_by?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
}

function getArgValue(args: string[], prefix: string): string | null {
  const match = args.find((a) => a.startsWith(`${prefix}=`));
  if (!match) return null;
  return match.slice(prefix.length + 1).replace(/^["']|["']$/g, '').trim() || null;
}

function slugify(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function isVirulentExcisionRelease(r: CachedReleaseRow): boolean {
  const bId = String(r.band_id || '').trim().toLowerCase();
  const bName = String(r.band || r.band_name || '').trim().toLowerCase();
  return bId === VIRULENT_EXCISION_ID || bName === 'virulent excision';
}

function sanitizeReleaseForInsert(r: CachedReleaseRow): Record<string, any> {
  return {
    id: r.id,
    band_id: r.band_id,
    label_id: r.label_id ?? null,
    title: r.title,
    catalog_id: r.catalog_id ?? null,
    type: r.type || 'album',
    release_date: r.release_date ?? null,
    label: r.label ?? null,
    genre: r.genre ?? null,
    cover_image: r.cover_image ?? r.cover_url ?? null,
    cover_url: r.cover_url ?? r.cover_image ?? null,
    cover_color: r.cover_color ?? null,
    tracks: Array.isArray(r.tracks) ? r.tracks : [],
    formats: r.formats && typeof r.formats === 'object' ? r.formats : {},
    digital: Array.isArray(r.digital) ? r.digital : [],
    audio_vault_path: r.audio_vault_path ?? null,
    status: r.status || 'active',
    created_by: r.created_by ?? null,
  };
}

function buildCanonicalRestoreSeeds(unknownBandNameOverride: string | null): RestoreBandSeed[] {
  const unknownName = unknownBandNameOverride || 'Unknown Artist (COY-142)';
  return [
    {
      id: VIRULENT_EXCISION_ID,
      band_name: 'Virulent Excision',
      custom_slug: 'virulent-excision',
      creator_id: OWNER_CREATOR_ID,
      micro_genres: ['Brutal Death Metal', 'Slam'],
      status: 'active',
      is_verified: true,
    },
    {
      id: '3a49d4fd-deab-4f39-b7fd-75875ab50687',
      band_name: 'Jungle Rot',
      custom_slug: 'jungle-rot',
      creator_id: OWNER_CREATOR_ID,
      micro_genres: ['Death Metal', 'Groove'],
      record_label: 'Unique Leader Records',
      status: 'active',
    },
    {
      id: 'f09d6c41-5608-4f4b-843e-3776483547ba',
      band_name: 'Exhumed',
      custom_slug: 'exhumed',
      creator_id: OWNER_CREATOR_ID,
      micro_genres: ['Goregrind', 'Death Metal', 'Grindcore'],
      founded_year: 1990,
      city: 'San Jose',
      state_province: 'CA',
      country: 'USA',
      record_label: 'Relapse Records',
      status: 'active',
    },
    {
      id: 'e11fe2ce-6c9d-49b2-b490-916665299007',
      band_name: 'Disgorge',
      custom_slug: 'disgorge',
      creator_id: OWNER_CREATOR_ID,
      micro_genres: ['Brutal Death Metal'],
      record_label: 'Unique Leader Records',
      status: 'active',
    },
    {
      id: 'e77d014f-f006-418d-a9d1-250cc12edde9',
      band_name: 'Morbid Angel',
      custom_slug: 'morbid-angel',
      creator_id: OWNER_CREATOR_ID,
      micro_genres: ['Death Metal'],
      record_label: 'Earache Records',
      status: 'active',
    },
    {
      id: ensureUUID('abominable-putridity'),
      band_name: 'Abominable Putridity',
      custom_slug: 'abominable-putridity',
      creator_id: OWNER_CREATOR_ID,
      micro_genres: ['Slamming Brutal Death Metal'],
      status: 'active',
    },
    {
      id: ensureUUID('testament'),
      band_name: 'Testament',
      custom_slug: 'testament',
      creator_id: OWNER_CREATOR_ID,
      micro_genres: ['Thrash Metal'],
      status: 'active',
    },
    {
      id: UNKNOWN_PARAPHILIA_BAND_ID,
      band_name: unknownName,
      custom_slug: slugify(unknownName) || 'unknown-artist-coy-142',
      creator_id: OWNER_CREATOR_ID,
      micro_genres: ['Guttural Slam Death Metal'],
      record_label: 'Coyote Records',
      status: 'active',
      needsNameConfirmation: !unknownBandNameOverride,
    },
  ];
}

async function main() {
  const args = process.argv.slice(2);
  const wantsApply = args.includes('--apply');
  const confirmed = args.includes('--confirm-restore');
  const isApplyMode = wantsApply && confirmed;
  const unknownBandNameOverride = getArgValue(args, '--unknown-band-name');

  if (wantsApply && !confirmed) {
    console.error(
      'Refusing to apply writes: BOTH --apply AND --confirm-restore are required.\n' +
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
    console.error('SUPABASE_SERVICE_ROLE_KEY is required when running with --apply --confirm-restore.');
    process.exit(1);
  }

  const clientKey = isApplyMode ? serviceKey : serviceKey || anonKey;
  const supabase = createClient(supabaseUrl, clientKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  console.log(
    `[restore-missing-bands] Mode: ${isApplyMode ? 'APPLY (LIVE WRITES, ON CONFLICT DO NOTHING)' : 'DRY-RUN (read-only)'}`
  );
  console.log(`[restore-missing-bands] Target: ${supabaseUrl}`);

  const { data: liveBands, error: bandsErr } = await supabase
    .from('bands')
    .select('id, band_name, custom_slug');
  if (bandsErr) {
    console.error(`[restore-missing-bands] Failed loading public.bands: ${bandsErr.message}`);
    process.exit(1);
  }

  const { data: liveReleases, error: relsErr } = await supabase
    .from('releases')
    .select('id, band_id, title')
    .range(0, 2000);
  if (relsErr) {
    console.error(`[restore-missing-bands] Failed loading public.releases: ${relsErr.message}`);
    process.exit(1);
  }

  const liveBandIds = new Set((liveBands || []).map((b: any) => String(b.id).toLowerCase()));
  const liveBandNames = new Set((liveBands || []).map((b: any) => String(b.band_name || '').toLowerCase().trim()));
  const liveReleaseIds = new Set((liveReleases || []).map((r: any) => String(r.id).toLowerCase()));

  const cachePath = resolve(process.cwd(), 'data/releases_cache.json');
  const rawCache = JSON.parse(readFileSync(cachePath, 'utf8'));
  const cachedReleases: CachedReleaseRow[] = Array.isArray(rawCache)
    ? rawCache
    : Object.values(rawCache).flat() as CachedReleaseRow[];

  const seeds = buildCanonicalRestoreSeeds(unknownBandNameOverride);
  const bandsToInsert = seeds.filter((s) => {
    const idExists = liveBandIds.has(s.id.toLowerCase());
    const nameExists = liveBandNames.has(s.band_name.toLowerCase().trim());
    return !idExists && !nameExists;
  });

  const bandIdsPlannedOrLive = new Set<string>([
    ...liveBandIds,
    ...bandsToInsert.map((b) => b.id.toLowerCase()),
  ]);

  // Also report any other UUID band_ids from releases_cache.json missing from live public.bands
  const otherMissingCacheBandIds = new Map<string, string[]>();
  for (const r of cachedReleases) {
    const bId = String(r.band_id || '').trim();
    if (!UUID_RE.test(bId)) continue;
    if (bandIdsPlannedOrLive.has(bId.toLowerCase())) continue;
    const list = otherMissingCacheBandIds.get(bId) || [];
    list.push(`${r.title} (${r.band || r.band_name || 'unnamed'})`);
    otherMissingCacheBandIds.set(bId, list);
  }

  const targetRestoreBandIds = new Set(seeds.map((s) => s.id.toLowerCase()));
  const excludedVirulentReleases: CachedReleaseRow[] = [];
  const releasesToInsert: CachedReleaseRow[] = [];
  const alreadyPresentReleases: CachedReleaseRow[] = [];

  for (const r of cachedReleases) {
    const bId = String(r.band_id || '').trim().toLowerCase();
    if (!targetRestoreBandIds.has(bId)) continue;
    if (isVirulentExcisionRelease(r)) {
      excludedVirulentReleases.push(r);
      continue;
    }
    if (liveReleaseIds.has(String(r.id).toLowerCase())) {
      alreadyPresentReleases.push(r);
      continue;
    }
    releasesToInsert.push(r);
  }

  console.log('\n--- Dry-Run / Restore Summary ---');
  console.log(`Live public.bands currently:              ${(liveBands || []).length}`);
  console.log(`Live public.releases currently:           ${(liveReleases || []).length}`);
  console.log(`Missing bands to restore (ON CONFLICT DO NOTHING): ${bandsToInsert.length}`);
  for (const b of bandsToInsert) {
    const flag = b.needsNameConfirmation ? '  [CONFIRM NAME via --unknown-band-name="..."]' : '';
    console.log(
      `  + [${b.id}] ${b.band_name} (slug=${b.custom_slug}, genres=${b.micro_genres.join(', ')})${flag}`
    );
  }

  const skippedExistingSeeds = seeds.filter((s) => !bandsToInsert.includes(s));
  if (skippedExistingSeeds.length > 0) {
    console.log(`Already present (will NOT touch):         ${skippedExistingSeeds.length}`);
    for (const b of skippedExistingSeeds) {
      console.log(`  = [${b.id}] ${b.band_name}`);
    }
  }

  console.log(`\nCached releases to re-seed (ON CONFLICT DO NOTHING): ${releasesToInsert.length}`);
  for (const r of releasesToInsert) {
    console.log(
      `  + [${r.id}] "${r.title}" -> band_id=${r.band_id} (${r.band || r.band_name || 'unnamed'}, ${r.release_date || 'n/a'}, ${r.label || 'n/a'})`
    );
  }

  console.log(`\nExcluded Virulent Excision releases (re-uploading fresh): ${excludedVirulentReleases.length}`);
  for (const r of excludedVirulentReleases) {
    console.log(`  x [${r.id}] "${r.title}" (${r.release_date || 'n/a'})`);
  }

  if (alreadyPresentReleases.length > 0) {
    console.log(`\nReleases already live (skipped): ${alreadyPresentReleases.length}`);
  }

  if (otherMissingCacheBandIds.size > 0) {
    console.log('\nOther UUID band_ids in data/releases_cache.json not in live public.bands (informational only):');
    for (const [bId, titles] of otherMissingCacheBandIds.entries()) {
      console.log(`  ? ${bId}: ${titles.join('; ')}`);
    }
  }

  if (!isApplyMode) {
    console.log(
      '\nDry-run complete — ZERO database writes performed.\n' +
        'Windows cmd.exe apply command (after review):\n' +
        '  set SUPABASE_SERVICE_ROLE_KEY=<key> && npx tsx scripts/restore-missing-bands.ts --apply --confirm-restore'
    );
    return;
  }

  // --- Apply Mode (ON CONFLICT (id) DO NOTHING via ignoreDuplicates: true) ---
  let insertedBands = 0;
  let failedBands = 0;
  for (const seed of bandsToInsert) {
    const payload: Record<string, any> = {
      id: seed.id,
      band_name: seed.band_name,
      custom_slug: seed.custom_slug,
      creator_id: seed.creator_id,
      micro_genres: seed.micro_genres,
      status: seed.status,
      ...(seed.founded_year ? { founded_year: seed.founded_year } : {}),
      ...(seed.city ? { city: seed.city } : {}),
      ...(seed.state_province ? { state_province: seed.state_province } : {}),
      ...(seed.country ? { country: seed.country } : {}),
      ...(seed.record_label ? { record_label: seed.record_label } : {}),
      ...(seed.bio ? { bio: seed.bio } : {}),
      ...(seed.is_verified !== undefined ? { is_verified: seed.is_verified } : {}),
    };
    const { error } = await supabase
      .from('bands')
      .upsert([payload], { onConflict: 'id', ignoreDuplicates: true });
    if (error) {
      failedBands += 1;
      console.warn(`  [warn] band insert failed for ${seed.band_name} (${seed.id}): ${error.message}`);
    } else {
      insertedBands += 1;
    }
  }

  let insertedReleases = 0;
  let failedReleases = 0;
  for (const rel of releasesToInsert) {
    const payload = sanitizeReleaseForInsert(rel);
    const { error } = await supabase
      .from('releases')
      .upsert([payload], { onConflict: 'id', ignoreDuplicates: true });
    if (error) {
      failedReleases += 1;
      console.warn(`  [warn] release insert failed for "${rel.title}" (${rel.id}): ${error.message}`);
    } else {
      insertedReleases += 1;
    }
  }

  console.log('\n--- Apply Results ---');
  console.log(`Bands inserted (ignoreDuplicates):    ${insertedBands} (failed: ${failedBands})`);
  console.log(`Releases inserted (ignoreDuplicates): ${insertedReleases} (failed: ${failedReleases})`);
  console.log(`Virulent Excision releases excluded:  ${excludedVirulentReleases.length}`);
}

main().catch((err) => {
  console.error('[restore-missing-bands] Unexpected failure:', err);
  process.exit(1);
});
