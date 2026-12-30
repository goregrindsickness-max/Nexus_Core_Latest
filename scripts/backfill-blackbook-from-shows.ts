#!/usr/bin/env npx tsx
/**
 * Gated Black Book Snapshot, Unclaimed Wipe & Community-Show Backfill Runner
 *
 * NEVER auto-runs on app load. Run explicitly from the CLI:
 *
 *   1. Dry-run preview + backup snapshot (safe default, zero writes to DB):
 *        npx tsx scripts/backfill-blackbook-from-shows.ts --dry-run
 *
 *   2. Apply live reset & backfill (requires BOTH --apply AND --confirm-wipe + SUPABASE_SERVICE_ROLE_KEY):
 *        SUPABASE_SERVICE_ROLE_KEY=... npx tsx scripts/backfill-blackbook-from-shows.ts --apply --confirm-wipe
 *
 * Optional flags:
 *   --snapshot-only       Only export the backup snapshot JSON & SQL restore script without running backfill
 *   --sync-local-cache    When applying, also update data/venues_cache.json with the generated stubs
 */

import fs from 'node:fs';
import path from 'node:path';
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import {
  buildBlackBookBackfillPlan,
  GeneratedVenueStub,
} from '../src/services/blackBookBackfillService';

const FALLBACK_SUPABASE_URL = 'https://cyjnpuneruonskfzpmqo.supabase.co';
const FALLBACK_SUPABASE_ANON_KEY =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImN5am5wdW5lcnVvbnNrZnpwbXFvIiwicm9sZSI6ImFub24iLCJpYXQiOjE3Nzk4NTA1NjIsImV4cCI6MjA5NTQyNjU2Mn0.94h4Ao-cpLXwU8xxJsKln0iud2wOw746yZlAdFP2gDM';

const PAGE_SIZE = 1000;
const BATCH_SIZE = 100;

async function fetchAllRows(
  supabase: SupabaseClient,
  table: string,
  selectColumns: string
): Promise<{ rows: any[]; error?: string }> {
  const rows: any[] = [];
  let offset = 0;
  while (true) {
    const { data, error } = await supabase
      .from(table)
      .select(selectColumns)
      .range(offset, offset + PAGE_SIZE - 1);

    if (error) {
      return { rows, error: `${error.code || ''} ${error.message}`.trim() };
    }
    if (!Array.isArray(data) || data.length === 0) break;
    rows.push(...data);
    if (data.length < PAGE_SIZE) break;
    offset += PAGE_SIZE;
  }
  return { rows };
}

function escapeSqlLiteral(val: any): string {
  if (val === null || val === undefined) return 'NULL';
  if (typeof val === 'boolean') return val ? 'TRUE' : 'FALSE';
  if (typeof val === 'number') return Number.isFinite(val) ? String(val) : 'NULL';
  if (typeof val === 'object') {
    return `'${JSON.stringify(val).replace(/'/g, "''")}'::jsonb`;
  }
  return `'${String(val).replace(/'/g, "''")}'`;
}

function writeBackupSnapshot(
  backupDir: string,
  timestampTag: string,
  payload: {
    source: string;
    supabaseVenues: any[];
    localCacheVenues: any[];
  }
): { jsonPath: string; sqlPath: string } {
  fs.mkdirSync(backupDir, { recursive: true });
  const jsonPath = path.join(backupDir, `blackbook-venues-snapshot-${timestampTag}.json`);
  const sqlPath = path.join(backupDir, `blackbook-venues-restore-${timestampTag}.sql`);

  fs.writeFileSync(
    jsonPath,
    JSON.stringify(
      {
        captured_at: new Date().toISOString(),
        source: payload.source,
        supabase_venues_count: payload.supabaseVenues.length,
        local_cache_venues_count: payload.localCacheVenues.length,
        supabase_venues: payload.supabaseVenues,
        local_cache_venues: payload.localCacheVenues,
      },
      null,
      2
    ),
    'utf8'
  );

  const rowsForSql =
    payload.supabaseVenues.length > 0 ? payload.supabaseVenues : payload.localCacheVenues;
  const sqlLines: string[] = [
    `-- Black Book Venues Backup Restore Script`,
    `-- Captured at: ${new Date().toISOString()}`,
    `-- Source: ${payload.source} (${rowsForSql.length} rows)`,
    `BEGIN;`,
  ];

  for (const row of rowsForSql) {
    if (!row || !row.id || !row.name) continue;
    const cols = ['id', 'name', 'city', 'state_province', 'country', 'address', 'capacity', 'email', 'buyers', 'source', 'place_type', 'status'];
    const vals = [
      row.id,
      row.name,
      row.city || '',
      row.state_province ?? row.state ?? null,
      row.country ?? null,
      row.address ?? null,
      typeof row.capacity === 'number' ? row.capacity : null,
      row.email ?? row.contact ?? null,
      row.buyers ?? null,
      row.source ?? 'backup_snapshot',
      row.place_type ?? 'venue',
      row.status ?? 'unclaimed',
    ];
    sqlLines.push(
      `INSERT INTO public.venues (${cols.join(', ')}) VALUES (${vals.map(escapeSqlLiteral).join(', ')}) ON CONFLICT (id) DO NOTHING;`
    );
  }
  sqlLines.push('COMMIT;');
  fs.writeFileSync(sqlPath, sqlLines.join('\n') + '\n', 'utf8');

  return { jsonPath, sqlPath };
}

function buildInsertableDbRow(stub: GeneratedVenueStub, includeExtendedColumns: boolean): Record<string, any> {
  const base: Record<string, any> = {
    id: stub.id,
    name: stub.name,
    city: stub.city,
    state_province: stub.state_province || null,
    country: stub.country || null,
    address: stub.address || null,
    full_address: stub.full_address || null,
    capacity: stub.capacity ?? null,
    place_type: stub.place_type,
    source: stub.source,
    status: stub.status,
    updated_at: new Date().toISOString(),
  };
  if (includeExtendedColumns) {
    base.metal_friendly = true;
    base.needs_enrichment = true;
    base.claim_status = 'unclaimed';
    base.is_locked = false;
    base.locked_by = null;
    base.claimed_by = null;
  }
  return base;
}

async function upsertStubBatchWithFallback(
  supabase: SupabaseClient,
  stubs: GeneratedVenueStub[]
): Promise<{ inserted: number; usedExtendedColumns: boolean }> {
  let inserted = 0;
  let useExtended = true;

  for (let i = 0; i < stubs.length; i += BATCH_SIZE) {
    const chunk = stubs.slice(i, i + BATCH_SIZE);
    let rows = chunk.map((s) => buildInsertableDbRow(s, useExtended));
    let { error } = await supabase.from('venues').upsert(rows, { onConflict: 'id' });

    if (error && useExtended && /column|schema cache|42703|PGRST204/i.test(`${error.code || ''} ${error.message}`)) {
      console.warn(
        `[Backfill] Extended columns not yet migrated on public.venues (${error.message}); retrying with core schema columns.`
      );
      useExtended = false;
      rows = chunk.map((s) => buildInsertableDbRow(s, false));
      const retry = await supabase.from('venues').upsert(rows, { onConflict: 'id' });
      error = retry.error;
    }

    if (error) {
      throw new Error(`Failed upserting venue stub batch [${i}..${i + chunk.length}]: ${error.message}`);
    }
    inserted += chunk.length;
  }

  return { inserted, usedExtendedColumns: useExtended };
}

async function main() {
  const args = new Set(process.argv.slice(2));
  const isApply = args.has('--apply');
  const isConfirmWipe = args.has('--confirm-wipe');
  const isSnapshotOnly = args.has('--snapshot-only');
  const isSyncLocalCache = args.has('--sync-local-cache');
  const isDryRun = !isApply || args.has('--dry-run');

  if (isApply && !isConfirmWipe) {
    console.error(
      'ERROR: Refusing to wipe unclaimed Black Book venues without explicit --confirm-wipe flag.\n' +
        'Run with --dry-run first to inspect counts, then pass BOTH --apply --confirm-wipe.'
    );
    process.exit(1);
  }

  const supabaseUrl =
    process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || FALLBACK_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  const anonKey =
    process.env.SUPABASE_ANON_KEY ||
    process.env.VITE_SUPABASE_ANON_KEY ||
    FALLBACK_SUPABASE_ANON_KEY;

  if (isApply && !serviceRoleKey) {
    console.error(
      'ERROR: SUPABASE_SERVICE_ROLE_KEY is required for --apply --confirm-wipe so RLS-protected public.venues rows can be snapshotted, verified for claim locks, cleared, and backfilled.'
    );
    process.exit(1);
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey || anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const projectRoot = process.cwd();
  const localCachePath = path.join(projectRoot, 'data', 'venues_cache.json');
  let localCacheVenues: any[] = [];
  if (fs.existsSync(localCachePath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(localCachePath, 'utf8'));
      if (Array.isArray(parsed)) localCacheVenues = parsed;
    } catch (err) {
      console.warn('[Backfill] Could not parse data/venues_cache.json:', err);
    }
  }

  // 1. Read existing Black Book venues from Supabase (requires service role key if RLS blocks anon)
  const venuesRes = await fetchAllRows(supabase, 'venues', '*');
  const supabaseVenues = venuesRes.error ? [] : venuesRes.rows;
  if (venuesRes.error) {
    console.warn(
      `[Backfill] Note: Could not read public.venues directly (${venuesRes.error}). ` +
        `Set SUPABASE_SERVICE_ROLE_KEY to snapshot & inspect live public.venues rows.`
    );
  }

  // 2. Always export a backup snapshot before any destructive action
  const timestampTag = new Date().toISOString().replace(/[:.]/g, '-');
  const backupDir = path.join(projectRoot, 'scripts', 'backups');
  const snapshotFiles = writeBackupSnapshot(backupDir, timestampTag, {
    source: supabaseVenues.length > 0 ? 'supabase:public.venues + data/venues_cache.json' : 'data/venues_cache.json',
    supabaseVenues,
    localCacheVenues,
  });

  console.log(`\n[Snapshot] Exported backup files:`);
  console.log(`  JSON: ${path.relative(projectRoot, snapshotFiles.jsonPath)}`);
  console.log(`  SQL : ${path.relative(projectRoot, snapshotFiles.sqlPath)}`);

  if (isSnapshotOnly) {
    console.log('\n[Snapshot] --snapshot-only requested. Exiting cleanly without modifying any data.');
    return;
  }

  // 3. Read all saved community shows and tour packages from Supabase
  const showsRes = await fetchAllRows(supabase, 'shows', '*');
  if (showsRes.error) {
    console.error(`ERROR: Failed to read public.shows from Supabase: ${showsRes.error}`);
    process.exit(1);
  }

  const toursRes = await fetchAllRows(supabase, 'tour_packages', '*');
  const tourPackages = toursRes.error ? [] : toursRes.rows;
  if (toursRes.error) {
    console.warn(`[Backfill] Note: Could not read public.tour_packages (${toursRes.error}); proceeding with public.shows.`);
  }

  const existingVenues = supabaseVenues.length > 0 ? supabaseVenues : localCacheVenues;
  const plan = buildBlackBookBackfillPlan({
    shows: showsRes.rows,
    tourPackages,
    existingVenues,
  });

  console.log('\n============================================================');
  console.log(isDryRun ? ' BLACK BOOK BACKFILL DRY-RUN PREVIEW (NO DB WRITES)' : ' BLACK BOOK BACKFILL LIVE EXECUTION');
  console.log('============================================================');
  console.log(`Existing Black Book venues inspected : ${plan.existingVenuesTotal} (${supabaseVenues.length > 0 ? 'Supabase public.venues' : 'local venues_cache.json fallback'})`);
  console.log(`  Claimed / locked venues preserved  : ${plan.existingClaimedOrLockedCount}`);
  console.log(`  Unclaimed seed entries to clear    : ${plan.existingUnclaimedToDeleteCount}`);
  console.log(`------------------------------------------------------------`);
  console.log(`Community shows scanned              : ${plan.totalShowsScanned}`);
  console.log(`Tour package stops scanned           : ${plan.totalTourStopsScanned}`);
  console.log(`Total show/stop records scanned      : ${plan.totalRecordsScanned}`);
  console.log(`Valid venue stops                    : ${plan.validStopsScanned}`);
  console.log(`Skipped (missing/placeholder venue)  : ${plan.skippedInvalidOrPlaceholder}`);
  console.log(`Duplicates collapsed                 : ${plan.duplicatesCollapsed}`);
  console.log(`Unique venue stubs generated         : ${plan.uniqueVenuesGenerated}`);
  console.log('============================================================\n');

  if (plan.stubsToInsert.length > 0) {
    console.log('Sample generated stubs (first 15):');
    for (const stub of plan.stubsToInsert.slice(0, 15)) {
      const loc = [stub.city, stub.state_province, stub.country].filter(Boolean).join(', ');
      console.log(`  - ${stub.name} (${loc}) [shows=${stub.show_count}]`);
    }
    if (plan.stubsToInsert.length > 15) {
      console.log(`  ... and ${plan.stubsToInsert.length - 15} more unique venues.\n`);
    }
  }

  if (isDryRun) {
    console.log('Dry-run complete. Zero database rows were modified.');
    console.log(
      'To apply live after reviewing the counts and backup snapshot:\n' +
        '  SUPABASE_SERVICE_ROLE_KEY=<key> npx tsx scripts/backfill-blackbook-from-shows.ts --apply --confirm-wipe\n'
    );
    return;
  }

  // 4. Live execution: clear ONLY unclaimed/unlocked rows (never touch claimed/locked rows)
  console.log(`[Apply] Clearing ${plan.unclaimedVenueIdsToDelete.length} unclaimed seed venues from public.venues...`);
  for (let i = 0; i < plan.unclaimedVenueIdsToDelete.length; i += BATCH_SIZE) {
    const idChunk = plan.unclaimedVenueIdsToDelete.slice(i, i + BATCH_SIZE);
    const { error: delErr } = await supabase.from('venues').delete().in('id', idChunk);
    if (delErr) {
      throw new Error(`Failed clearing unclaimed venues batch [${i}]: ${delErr.message}`);
    }
  }

  // 5. Upsert generated minimal stubs
  console.log(`[Apply] Upserting ${plan.stubsToInsert.length} verified venue stubs into public.venues...`);
  const { inserted, usedExtendedColumns } = await upsertStubBatchWithFallback(supabase, plan.stubsToInsert);
  console.log(
    `[Apply] Done! Upserted ${inserted} unique venue stubs (extended columns=${usedExtendedColumns}), preserved ${plan.existingClaimedOrLockedCount} claimed/locked venues.`
  );

  if (isSyncLocalCache) {
    const preservedRows = existingVenues.filter((v) => plan.preservedClaimedVenueIds.includes(String(v.id)));
    const nextCache = [...preservedRows, ...plan.stubsToInsert];
    fs.writeFileSync(localCachePath, JSON.stringify(nextCache, null, 2) + '\n', 'utf8');
    console.log(`[Apply] Synced data/venues_cache.json with ${nextCache.length} venues.`);
  }
}

main().catch((err) => {
  console.error('[Backfill] Fatal error:', err);
  process.exit(1);
});
