#!/usr/bin/env npx tsx
/**
 * Gated Supabase Duplicate Shows & Tour Metadata Cleanup Script
 *
 * NEVER auto-runs on app load. Run explicitly from the CLI:
 *
 *   1. Dry-run preview + JSON/SQL backup snapshot (safe default, zero writes to DB):
 *        npx tsx scripts/cleanup-duplicate-shows.ts --dry-run
 *
 *   2. Apply live updates & deletions (requires BOTH --apply AND --confirm-cleanup + SUPABASE_SERVICE_ROLE_KEY):
 *        SUPABASE_SERVICE_ROLE_KEY=<key> npx tsx scripts/cleanup-duplicate-shows.ts --apply --confirm-cleanup
 */

import fs from 'node:fs';
import path from 'node:path';
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import {
  isValidCustomFlyerUrl,
  mergeCanonicalShowRecords,
  normalizeIsoDate,
} from '../src/utils/canonicalTourStopUtils';

const FALLBACK_SUPABASE_URL = 'https://cyjnpuneruonskfzpmqo.supabase.co';
const FALLBACK_SUPABASE_ANON_KEY =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImN5am5wdW5lcnVvbnNrZnpwbXFvIiwicm9sZSI6ImFub24iLCJpYXQiOjE3Nzk4NTA1NjIsImV4cCI6MjA5NTQyNjU2Mn0.94h4Ao-cpLXwU8xxJsKln0iud2wOw746yZlAdFP2gDM';

const PAGE_SIZE = 1000;

// --- Explicit Cleanup Target Constants ---
const NILE_ANCHOR_ID = '0064664c-2e3b-4a06-a414-0018cc6c3184';
const NILE_DONOR_DELETE_ID = '06955f46-b129-49b1-abf1-50418ce0bdbb';

const EXT_DISM_ANCHOR_ID = 'c62d6928-3793-477a-80cd-b2129e849ad6';
const EXT_DISM_DONOR_DELETE_ID = 'f82f1d1e-943a-4a12-8351-bb1588fe01ff';

const DYING_FETUS_WINTER_2027_SLUG = 'winter-2027-north-american-tour';
const DYING_FETUS_WINTER_2027_FLYER_URL =
  'https://cyjnpuneruonskfzpmqo.supabase.co/storage/v1/object/public/archives/5403162d-1947-43aa-b5f6-38a1bd2a1b80/flyer_1794957537710.webp';

const DYING_FETUS_FEB_2027_DUPE_PREFIXES = [
  'eb8be76e',
  '3c26e39a',
  'd1530b9e',
  'ae8f4393',
  '3be381c7',
];

const DYING_FETUS_MISTYPED_2026_03_PREFIXES = [
  'b034fb8d',
  'e16dbeea',
  '72aca941',
  '5d6ef3e6',
  'aeee9e8e',
  '4d4112b1',
  '68cd76c5',
  '4fd3c9c8',
];

// Keep d1f2af64-0a5d-4a9e-90ef-b50725f5ac0a (Boise 2026-10-03) so 1 copy remains after removing df000000-0000-4000-a000-000000000004
const DYING_FETUS_2026_EXACT_DUPE_IDS = [
  '07218e7e-ecbb-4088-b7b9-8d340ce13107', // Dallas (twin e14decbb-1107-4a12-a56d-c6b69a73eb14 remains)
];
const DYING_FETUS_LEGACY_SEED_PREFIX = 'df000000-';

const MESHUGGAH_SOURCE_SLUG = 'the-forty-year-anomaly';
const MESHUGGAH_TARGET_SLUG = 'the-forty-year-anomaly-tour-2027';
const MESHUGGAH_TARGET_TOUR_NAME = 'The Forty-Year Anomaly Tour 2027';

// Columns allowed to be merged onto an existing public.shows row (filtered to columns actually on the row)
const MERGEABLE_SHOW_COLUMNS = [
  'flyer_url',
  'venue_address',
  'capacity',
  'price',
  'day_of_show_price',
  'presale_price',
  'ticket_price',
  'ticket_url',
  'external_ticket_url',
  'ticket_tiers',
  'venue_id',
  'support_lineup',
  'support_bands',
  'tour_group_slug',
  'tour_id',
  'festival_name',
  'end_date',
  'additional_notes',
] as const;

interface PlannedUpdate {
  category: string;
  id: string;
  summary: string;
  before: Record<string, any>;
  patch: Record<string, any>;
}

interface PlannedDelete {
  category: string;
  id: string;
  headliner: string;
  show_date: string;
  city: string;
  venue_name: string;
  festival_name: string;
  tour_group_slug: string;
  reason: string;
}

function safeParseNotes(raw: unknown): Record<string, any> {
  if (!raw) return {};
  if (typeof raw === 'object' && !Array.isArray(raw)) return { ...(raw as Record<string, any>) };
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed.startsWith('{')) return {};
    try {
      const parsed = JSON.parse(trimmed);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed;
      }
    } catch {
      return {};
    }
  }
  return {};
}

function valuesEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a == null && b == null) return true;
  try {
    return JSON.stringify(a) === JSON.stringify(b);
  } catch {
    return false;
  }
}

function buildColumnPatchFromMerged(
  anchorRow: Record<string, any>,
  mergedRow: Record<string, any>
): Record<string, any> {
  const patch: Record<string, any> = {};
  const allowedCols = new Set(Object.keys(anchorRow));

  for (const col of MERGEABLE_SHOW_COLUMNS) {
    if (!allowedCols.has(col)) continue;
    const nextVal = mergedRow[col];
    if (nextVal === undefined) continue;
    if (!valuesEqual(anchorRow[col], nextVal)) {
      patch[col] = nextVal;
    }
  }
  return patch;
}

async function fetchAllShows(supabase: SupabaseClient): Promise<{ rows: any[]; error?: string }> {
  const rows: any[] = [];
  let offset = 0;
  while (true) {
    const { data, error } = await supabase
      .from('shows')
      .select('*')
      .order('id', { ascending: true })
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

function writeSnapshotAndRestoreSql(
  backupDir: string,
  timestampTag: string,
  payload: {
    mode: string;
    totalShowsScanned: number;
    affectedRowsBefore: Record<string, any>[];
    plannedUpdates: PlannedUpdate[];
    plannedDeletes: PlannedDelete[];
    warnings: string[];
  }
): { jsonPath: string; sqlPath: string } {
  fs.mkdirSync(backupDir, { recursive: true });
  const jsonPath = path.join(backupDir, `duplicate-shows-cleanup-snapshot-${timestampTag}.json`);
  const sqlPath = path.join(backupDir, `duplicate-shows-cleanup-restore-${timestampTag}.sql`);

  fs.writeFileSync(
    jsonPath,
    JSON.stringify(
      {
        captured_at: new Date().toISOString(),
        mode: payload.mode,
        total_shows_scanned: payload.totalShowsScanned,
        affected_rows_count: payload.affectedRowsBefore.length,
        planned_updates_count: payload.plannedUpdates.length,
        planned_deletes_count: payload.plannedDeletes.length,
        warnings: payload.warnings,
        planned_updates: payload.plannedUpdates.map((u) => ({
          category: u.category,
          id: u.id,
          summary: u.summary,
          patch: u.patch,
        })),
        planned_deletes: payload.plannedDeletes,
        affected_rows_before: payload.affectedRowsBefore,
      },
      null,
      2
    ) + '\n',
    'utf8'
  );

  const sqlLines: string[] = [
    `-- Duplicate Shows Cleanup Backup Restore Script`,
    `-- Captured at: ${new Date().toISOString()}`,
    `-- Affected rows captured before cleanup: ${payload.affectedRowsBefore.length}`,
    `BEGIN;`,
  ];

  for (const row of payload.affectedRowsBefore) {
    if (!row || !row.id) continue;
    const cols = Object.keys(row);
    const colList = cols.map((c) => `"${c}"`).join(', ');
    const valList = cols.map((c) => escapeSqlLiteral(row[c])).join(', ');
    const updateClause = cols
      .filter((c) => c !== 'id')
      .map((c) => `"${c}" = EXCLUDED."${c}"`)
      .join(', ');
    sqlLines.push(
      `INSERT INTO public.shows (${colList}) VALUES (${valList}) ON CONFLICT (id) DO UPDATE SET ${updateClause};`
    );
  }
  sqlLines.push('COMMIT;');
  fs.writeFileSync(sqlPath, sqlLines.join('\n') + '\n', 'utf8');

  return { jsonPath, sqlPath };
}

function toPlannedDelete(row: any, category: string, reason: string): PlannedDelete {
  return {
    category,
    id: String(row.id || ''),
    headliner: String(row.headliner || ''),
    show_date: String(row.show_date || normalizeIsoDate(row) || ''),
    city: String(row.city || ''),
    venue_name: String(row.venue_name || ''),
    festival_name: String(row.festival_name || ''),
    tour_group_slug: String(row.tour_group_slug || ''),
    reason,
  };
}

async function main() {
  const args = new Set(process.argv.slice(2));
  const isApply = args.has('--apply');
  const isConfirmed = args.has('--confirm-cleanup');
  const isDryRun = !isApply || args.has('--dry-run');

  if (isApply && !isConfirmed) {
    console.error(
      'ERROR: Refusing to apply live cleanup without explicit --confirm-cleanup flag.\n' +
        'Run --dry-run first, review the snapshot & summary, then run:\n' +
        '  SUPABASE_SERVICE_ROLE_KEY=<key> npx tsx scripts/cleanup-duplicate-shows.ts --apply --confirm-cleanup'
    );
    process.exit(1);
  }

  const supabaseUrl =
    process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || FALLBACK_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  const anonKey =
    process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY || FALLBACK_SUPABASE_ANON_KEY;

  if (!isDryRun && !serviceRoleKey) {
    console.error(
      'ERROR: Live --apply requires SUPABASE_SERVICE_ROLE_KEY so RLS-protected updates/deletes succeed cleanly.'
    );
    process.exit(1);
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey || anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { rows: allShows, error } = await fetchAllShows(supabase);
  if (error) {
    console.error(`ERROR: Failed to fetch public.shows from Supabase: ${error}`);
    process.exit(1);
  }

  const byId = new Map<string, any>();
  for (const row of allShows) {
    if (row && row.id) {
      byId.set(String(row.id).toLowerCase(), row);
    }
  }

  const plannedUpdates: PlannedUpdate[] = [];
  const plannedDeletes: PlannedDelete[] = [];
  const deleteIdSet = new Set<string>();
  const warnings: string[] = [];

  const queueDelete = (row: any, category: string, reason: string) => {
    const idLower = String(row.id || '').toLowerCase();
    if (!idLower || deleteIdSet.has(idLower)) return;
    deleteIdSet.add(idLower);
    plannedDeletes.push(toPlannedDelete(row, category, reason));
  };

  // =========================================================================
  // 1. NILE: Merge richer fields from single show onto tour anchor, delete single
  // =========================================================================
  const nileAnchor = byId.get(NILE_ANCHOR_ID);
  const nileDonor = byId.get(NILE_DONOR_DELETE_ID);
  if (nileAnchor && nileDonor) {
    const merged = mergeCanonicalShowRecords(nileAnchor, nileDonor);
    const patch = buildColumnPatchFromMerged(nileAnchor, merged);
    if (Object.keys(patch).length > 0) {
      plannedUpdates.push({
        category: '1. Nile (Rich-Field Merge)',
        id: nileAnchor.id,
        summary: `Merge richer fields (${Object.keys(patch).join(', ')}) from ${nileDonor.id} into ${nileAnchor.id}`,
        before: nileAnchor,
        patch,
      });
    } else {
      warnings.push(`Nile anchor ${NILE_ANCHOR_ID} already has all richer fields from ${NILE_DONOR_DELETE_ID}.`);
    }
    queueDelete(nileDonor, '1. Nile (Delete Duplicate)', `Merged into canonical tour stop ${nileAnchor.id}`);
  } else {
    warnings.push(
      `Nile pair incomplete in live DB (anchor=${Boolean(nileAnchor)}, donor=${Boolean(nileDonor)}).`
    );
  }

  // =========================================================================
  // 2. EXTERMINATION DISMEMBERMENT: Merge richer fields onto anchor, delete donor
  // =========================================================================
  const extAnchor = byId.get(EXT_DISM_ANCHOR_ID);
  const extDonor = byId.get(EXT_DISM_DONOR_DELETE_ID);
  if (extAnchor && extDonor) {
    const merged = mergeCanonicalShowRecords(extAnchor, extDonor);
    const patch = buildColumnPatchFromMerged(extAnchor, merged);
    if (Object.keys(patch).length > 0) {
      plannedUpdates.push({
        category: '2. Extermination Dismemberment (Rich-Field Merge)',
        id: extAnchor.id,
        summary: `Merge richer fields (${Object.keys(patch).join(', ')}) from ${extDonor.id} into ${extAnchor.id}`,
        before: extAnchor,
        patch,
      });
    } else {
      warnings.push(
        `Extermination Dismemberment anchor ${EXT_DISM_ANCHOR_ID} already has all richer fields from ${EXT_DISM_DONOR_DELETE_ID}.`
      );
    }
    queueDelete(
      extDonor,
      '2. Extermination Dismemberment (Delete Duplicate)',
      `Merged into canonical tour stop ${extAnchor.id}`
    );
  } else {
    warnings.push(
      `Extermination Dismemberment pair incomplete in live DB (anchor=${Boolean(extAnchor)}, donor=${Boolean(extDonor)}).`
    );
  }

  // =========================================================================
  // 3. DYING FETUS WINTER 2027: Backfill flyer_url + delete 5 Feb typo/suburb
  //    dupes and 8 mistyped 2026-03 dupes
  // =========================================================================
  const winter2027Rows = allShows.filter(
    (r) => String(r.tour_group_slug || '').trim().toLowerCase() === DYING_FETUS_WINTER_2027_SLUG
  );
  for (const row of winter2027Rows) {
    const hasTopFlyer = isValidCustomFlyerUrl(row.flyer_url);
    const notes = safeParseNotes(row.additional_notes);
    const hasNotesFlyer = isValidCustomFlyerUrl(notes.flyer_url);

    if (!hasTopFlyer || !hasNotesFlyer) {
      const nextNotes = { ...notes, flyer_url: DYING_FETUS_WINTER_2027_FLYER_URL };
      const patch: Record<string, any> = {};
      if (!hasTopFlyer && Object.prototype.hasOwnProperty.call(row, 'flyer_url')) {
        patch.flyer_url = DYING_FETUS_WINTER_2027_FLYER_URL;
      }
      if (!hasNotesFlyer && Object.prototype.hasOwnProperty.call(row, 'additional_notes')) {
        patch.additional_notes = JSON.stringify(nextNotes);
      }
      if (Object.keys(patch).length > 0) {
        plannedUpdates.push({
          category: '3a. Dying Fetus Winter 2027 (Flyer Backfill)',
          id: row.id,
          summary: `Backfill tour flyer_url onto ${row.show_date || ''} ${row.city || ''} (${row.venue_name || ''})`,
          before: row,
          patch,
        });
      }
    }
  }

  for (const prefix of DYING_FETUS_FEB_2027_DUPE_PREFIXES) {
    const matches = allShows.filter((r) => String(r.id || '').toLowerCase().startsWith(prefix));
    if (matches.length !== 1) {
      warnings.push(
        `Dying Fetus Feb 2027 prefix "${prefix}" matched ${matches.length} row(s) instead of 1.`
      );
    }
    for (const row of matches) {
      if (String(row.tour_group_slug || '').toLowerCase() === DYING_FETUS_WINTER_2027_SLUG) {
        warnings.push(`SAFETY SKIP: Prefix "${prefix}" matched a canonical winter-2027 row (${row.id}).`);
        continue;
      }
      queueDelete(
        row,
        '3b. Dying Fetus Winter 2027 (Feb 2027 Typo/Suburb Dupe)',
        `Duplicate of canonical winter-2027-north-american-tour stop (${row.festival_name || 'no tour'})`
      );
    }
  }

  for (const prefix of DYING_FETUS_MISTYPED_2026_03_PREFIXES) {
    const matches = allShows.filter((r) => String(r.id || '').toLowerCase().startsWith(prefix));
    if (matches.length !== 1) {
      warnings.push(
        `Dying Fetus mistyped 2026-03 prefix "${prefix}" matched ${matches.length} row(s) instead of 1.`
      );
    }
    for (const row of matches) {
      if (String(row.tour_group_slug || '').toLowerCase() === DYING_FETUS_WINTER_2027_SLUG) {
        warnings.push(`SAFETY SKIP: Prefix "${prefix}" matched a canonical winter-2027 row (${row.id}).`);
        continue;
      }
      queueDelete(
        row,
        '3c. Dying Fetus Winter 2027 (Mistyped 2026-03 Dupe)',
        `Mistyped 2026-03 duplicate of March 2027 stop (${row.festival_name || 'no tour'})`
      );
    }
  }

  // =========================================================================
  // 4. DYING FETUS US & CANADA 2026: Delete 1 exact Dallas duplicate + 20 legacy df000000 rows
  //    (keeping d1f2af64-0a5d-4a9e-90ef-b50725f5ac0a as the sole 2026-10-03 Boise copy)
  // =========================================================================
  for (const exactId of DYING_FETUS_2026_EXACT_DUPE_IDS) {
    const row = byId.get(exactId.toLowerCase());
    if (!row) {
      warnings.push(`Dying Fetus 2026 exact duplicate ${exactId} not found in live DB.`);
      continue;
    }
    queueDelete(
      row,
      '4a. Dying Fetus US & Canada 2026 (Exact Dupe)',
      `Duplicate US & Canada 2026 stop (${row.show_date || ''} ${row.city || ''})`
    );
  }

  const legacyDfRows = allShows.filter((r) =>
    String(r.id || '').toLowerCase().startsWith(DYING_FETUS_LEGACY_SEED_PREFIX)
  );
  for (const row of legacyDfRows) {
    queueDelete(
      row,
      '4b. Dying Fetus US & Canada 2026 (Legacy df000000 Seed)',
      `Legacy seeded Dying Fetus 2026 row (${row.show_date || ''} ${row.city || ''})`
    );
  }

  // Safety visibility check: see if any 2026-10 Boise stop remains after deleting BOTH df000000-* and d1f2af64
  const remainingBoise2026 = allShows.filter((r) => {
    const idLower = String(r.id || '').toLowerCase();
    if (deleteIdSet.has(idLower)) return false;
    const hl = String(r.headliner || '').toLowerCase();
    const city = String(r.city || '').toLowerCase();
    const dt = String(r.show_date || '');
    return hl.includes('dying fetus') && city.includes('boise') && dt.startsWith('2026-10');
  });
  if (remainingBoise2026.length === 0) {
    warnings.push(
      `NOTE (Boise 2026-10-03): Deleting BOTH d1f2af64-0a5d-4a9e-90ef-b50725f5ac0a AND df000000-0000-4000-a000-000000000004 removes all Dying Fetus Boise 2026-10-03 rows (0 remaining). Confirm if Boise 2026-10-03 should be removed or if one copy should be kept.`
    );
  }

  // =========================================================================
  // 5. MESHUGGAH: Consolidate 3 'the-forty-year-anomaly' stops into
  //    'the-forty-year-anomaly-tour-2027' / 'The Forty-Year Anomaly Tour 2027'
  // =========================================================================
  const meshuggahSourceRows = allShows.filter(
    (r) => String(r.tour_group_slug || '').trim().toLowerCase() === MESHUGGAH_SOURCE_SLUG
  );
  if (meshuggahSourceRows.length === 0) {
    warnings.push(`Meshuggah source slug "${MESHUGGAH_SOURCE_SLUG}" matched 0 rows in live DB.`);
  }
  for (const row of meshuggahSourceRows) {
    const notes = safeParseNotes(row.additional_notes);
    const nextNotes = {
      ...notes,
      tour_group_slug: MESHUGGAH_TARGET_SLUG,
      tour_name: MESHUGGAH_TARGET_TOUR_NAME,
      tour_title: MESHUGGAH_TARGET_TOUR_NAME,
    };
    const patch: Record<string, any> = {};
    if (Object.prototype.hasOwnProperty.call(row, 'tour_group_slug')) {
      patch.tour_group_slug = MESHUGGAH_TARGET_SLUG;
    }
    if (Object.prototype.hasOwnProperty.call(row, 'festival_name')) {
      patch.festival_name = MESHUGGAH_TARGET_TOUR_NAME;
    }
    if (Object.prototype.hasOwnProperty.call(row, 'additional_notes')) {
      patch.additional_notes = JSON.stringify(nextNotes);
    }
    plannedUpdates.push({
      category: '5. Meshuggah (Slug Consolidation)',
      id: row.id,
      summary: `Consolidate ${row.show_date || ''} ${row.city || ''} from "${MESHUGGAH_SOURCE_SLUG}" -> "${MESHUGGAH_TARGET_SLUG}"`,
      before: row,
      patch,
    });
  }

  // =========================================================================
  // Snapshot all affected rows before doing anything
  // =========================================================================
  const affectedIdSet = new Set<string>();
  for (const u of plannedUpdates) affectedIdSet.add(u.id.toLowerCase());
  for (const d of plannedDeletes) affectedIdSet.add(d.id.toLowerCase());
  const affectedRowsBefore = allShows.filter((r) =>
    affectedIdSet.has(String(r.id || '').toLowerCase())
  );

  const projectRoot = process.cwd();
  const timestampTag = new Date().toISOString().replace(/[:.]/g, '-');
  const backupDir = path.join(projectRoot, 'scripts', 'backups');
  const snapshotFiles = writeSnapshotAndRestoreSql(backupDir, timestampTag, {
    mode: isDryRun ? 'dry-run' : 'apply',
    totalShowsScanned: allShows.length,
    affectedRowsBefore,
    plannedUpdates,
    plannedDeletes,
    warnings,
  });

  // =========================================================================
  // Print Structured Summary Report
  // =========================================================================
  console.log('\n======================================================================');
  console.log(
    isDryRun
      ? ' DUPLICATE SHOWS CLEANUP — DRY-RUN PREVIEW (ZERO DB WRITES)'
      : ' DUPLICATE SHOWS CLEANUP — LIVE APPLY EXECUTION'
  );
  console.log('======================================================================');
  console.log(`Total public.shows scanned  : ${allShows.length}`);
  console.log(`Total affected rows         : ${affectedRowsBefore.length}`);
  console.log(`Planned row UPDATES         : ${plannedUpdates.length}`);
  console.log(`Planned row DELETIONS       : ${plannedDeletes.length}`);
  console.log(`Projected rows remaining    : ${allShows.length - plannedDeletes.length}`);
  console.log(`Backup JSON snapshot        : ${path.relative(projectRoot, snapshotFiles.jsonPath)}`);
  console.log(`Backup SQL restore script   : ${path.relative(projectRoot, snapshotFiles.sqlPath)}`);
  console.log('----------------------------------------------------------------------');

  const updatesByCat = new Map<string, PlannedUpdate[]>();
  for (const u of plannedUpdates) {
    const arr = updatesByCat.get(u.category) || [];
    arr.push(u);
    updatesByCat.set(u.category, arr);
  }
  console.log('\nPLANNED UPDATES BY CATEGORY:');
  for (const [cat, items] of updatesByCat.entries()) {
    console.log(`  ${cat}: ${items.length}`);
    for (const item of items) {
      console.log(`    - [${item.id}] ${item.summary}`);
    }
  }

  const deletesByCat = new Map<string, PlannedDelete[]>();
  for (const d of plannedDeletes) {
    const arr = deletesByCat.get(d.category) || [];
    arr.push(d);
    deletesByCat.set(d.category, arr);
  }
  console.log('\nPLANNED DELETIONS BY CATEGORY:');
  for (const [cat, items] of deletesByCat.entries()) {
    console.log(`  ${cat}: ${items.length}`);
    for (const item of items) {
      console.log(
        `    - [${item.id}] ${item.show_date} | ${item.city} | ${item.venue_name} | ${item.headliner} (${item.festival_name || item.tour_group_slug || 'single'})`
      );
    }
  }

  if (warnings.length > 0) {
    console.log('\nWARNINGS / REVIEW NOTES:');
    for (const w of warnings) {
      console.log(`  ! ${w}`);
    }
  }

  console.log('======================================================================\n');

  if (isDryRun) {
    console.log('Dry-run complete. Zero database rows were modified.');
    console.log(
      'After reviewing the counts, warnings, and JSON/SQL snapshot, run:\n' +
        '  SUPABASE_SERVICE_ROLE_KEY=<key> npx tsx scripts/cleanup-duplicate-shows.ts --apply --confirm-cleanup\n'
    );
    return;
  }

  // =========================================================================
  // Live Execution: Apply updates first, then deletes
  // =========================================================================
  console.log(`[Apply] Applying ${plannedUpdates.length} row update(s)...`);
  for (const u of plannedUpdates) {
    const { error: updErr } = await supabase.from('shows').update(u.patch).eq('id', u.id);
    if (updErr) {
      throw new Error(`Failed updating show ${u.id} (${u.category}): ${updErr.message}`);
    }
  }

  const deleteIds = plannedDeletes.map((d) => d.id);
  console.log(`[Apply] Deleting ${deleteIds.length} duplicate/legacy show row(s)...`);
  const BATCH_SIZE = 25;
  for (let i = 0; i < deleteIds.length; i += BATCH_SIZE) {
    const chunk = deleteIds.slice(i, i + BATCH_SIZE);
    const { error: delErr } = await supabase.from('shows').delete().in('id', chunk);
    if (delErr) {
      throw new Error(`Failed deleting shows batch [${i}]: ${delErr.message}`);
    }
  }

  console.log(
    `[Apply] Complete! Applied ${plannedUpdates.length} updates and deleted ${deleteIds.length} rows.`
  );
}

main().catch((err) => {
  console.error('[Cleanup] Fatal error:', err);
  process.exit(1);
});
