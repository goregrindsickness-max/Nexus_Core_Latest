/**
 * Gated, --dry-run-first backfill & deduplication script for Band Audio Vault masters
 * and duplicate `public.releases` rows.
 *
 * Usage:
 *   npx tsx scripts/backfill-release-audio-urls.ts --dry-run
 *   SUPABASE_SERVICE_ROLE_KEY=... npx tsx scripts/backfill-release-audio-urls.ts --apply
 *
 * NEVER auto-runs on app load. Defaults to --dry-run unless --apply is explicitly passed.
 */

import fs from 'node:fs';
import path from 'node:path';
import { createClient } from '@supabase/supabase-js';
import {
  isAudioAssetFilename,
  matchVaultFileToTrack,
  normalizeCatalogTitleKey,
  parseVaultFilenameMetadata,
} from '../src/utils/audioVaultCatalog';

const SUPABASE_URL =
  process.env.VITE_SUPABASE_URL ||
  process.env.SUPABASE_URL ||
  'https://cyjnpuneruonskfzpmqo.supabase.co';

const ANON_KEY_FALLBACK = (() => {
  try {
    const src = fs.readFileSync(path.resolve('src/lib/supabaseClient.ts'), 'utf8');
    const match = src.match(/eyJ[A-Za-z0-9._-]+/);
    return match ? match[0] : '';
  } catch {
    return '';
  }
})();

const APPLY_MODE = process.argv.includes('--apply');
const DRY_RUN = !APPLY_MODE || process.argv.includes('--dry-run');

const SUPABASE_KEY = APPLY_MODE
  ? process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.VITE_SUPABASE_ANON_KEY || ANON_KEY_FALLBACK
  : process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.VITE_SUPABASE_ANON_KEY || ANON_KEY_FALLBACK;

if (!SUPABASE_KEY) {
  console.error('Missing Supabase API key. Set SUPABASE_SERVICE_ROLE_KEY or VITE_SUPABASE_ANON_KEY.');
  process.exit(1);
}

const supabase = createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

interface StorageAudioFile {
  bucket: string;
  objectPath: string;
  folderName: string;
  fileName: string;
  publicUrl: string;
  sizeBytes?: number;
  mimeType?: string;
}

const DUPLICATE_TARGET_TITLES = [
  'heinousinterstellarmalformations',
  'druginducedpsychosis',
  'actsofsadisticcruelty',
];

function stripReleaseSuffix(title: string): string {
  return String(title || '')
    .toLowerCase()
    .replace(/\s*[-–—]\s*(ep|lp|single|demo|split)\s*$/i, '')
    .replace(/\s*\((ep|lp|single|demo|split)\)\s*$/i, '')
    .replace(/[^a-z0-9]/g, '');
}

function scoreReleaseRow(rel: any): number {
  let score = 0;
  const tracks = Array.isArray(rel.tracks) ? rel.tracks : [];
  const digital = Array.isArray(rel.digital) ? rel.digital : [];
  score += tracks.length * 4;
  score += digital.length * 5;
  const linkedTracks = tracks.filter((t: any) =>
    /^https?:\/\//i.test(String(t?.audioUrl || t?.url || ''))
  ).length;
  score += linkedTracks * 20;
  if (rel.audio_vault_path) score += 10;
  const fmt = rel.formats || {};
  if (fmt?.meta?.retailPrice || fmt?.digital?.price || fmt?.cd?.warehouse_qty > 0 || fmt?.vinyl?.warehouse_qty > 0) {
    score += 30;
  }
  const cover = String(rel.cover_url || rel.cover_image || '');
  if (/audio-vault|supabase\.co\/storage/i.test(cover)) score += 12;
  else if (cover) score += 4;
  if (rel.band) score += 3;
  if (rel.band_id) score += 3;
  return score;
}

function mergeDuplicateReleaseRows(canonical: any, duplicates: any[]): any {
  const merged = { ...canonical };
  for (const dup of duplicates) {
    if (!merged.band && dup.band) merged.band = dup.band;
    if (!merged.band_id && dup.band_id) merged.band_id = dup.band_id;
    if (!merged.label && dup.label) merged.label = dup.label;
    if (!merged.genre && dup.genre) merged.genre = dup.genre;
    if (!merged.release_date && dup.release_date) merged.release_date = dup.release_date;
    if (!merged.catalog_id && dup.catalog_id) merged.catalog_id = dup.catalog_id;
    if (!merged.audio_vault_path && dup.audio_vault_path) merged.audio_vault_path = dup.audio_vault_path;

    const curCover = String(merged.cover_url || merged.cover_image || '');
    const dupCover = String(dup.cover_url || dup.cover_image || '');
    if (
      (!curCover && dupCover) ||
      (!/supabase\.co\/storage/i.test(curCover) && /supabase\.co\/storage/i.test(dupCover))
    ) {
      merged.cover_url = dupCover;
      merged.cover_image = dupCover;
    }

    const curTracks = Array.isArray(merged.tracks) ? merged.tracks : [];
    const dupTracks = Array.isArray(dup.tracks) ? dup.tracks : [];
    if (dupTracks.length > curTracks.length) {
      merged.tracks = dupTracks;
    }

    const curDigital = Array.isArray(merged.digital) ? merged.digital : [];
    const dupDigital = Array.isArray(dup.digital) ? dup.digital : [];
    if (dupDigital.length > curDigital.length) {
      merged.digital = dupDigital;
    }

    if (!merged.formats || Object.keys(merged.formats).length === 0) {
      if (dup.formats && Object.keys(dup.formats).length > 0) {
        merged.formats = dup.formats;
      }
    }
  }
  return merged;
}

async function listBucketAudioRecursive(bucket: string, prefix: string): Promise<StorageAudioFile[]> {
  const results: StorageAudioFile[] = [];
  const { data: entries, error } = await supabase.storage.from(bucket).list(prefix, { limit: 100 });
  if (error || !Array.isArray(entries)) return results;

  for (const entry of entries) {
    const name = String(entry?.name || '').trim();
    if (!name || name === '.emptyFolderPlaceholder') continue;
    const fullPath = prefix ? `${prefix}/${name}` : name;

    if (isAudioAssetFilename(name)) {
      const { data } = supabase.storage.from(bucket).getPublicUrl(fullPath);
      const parts = fullPath.split('/');
      const folderName = parts.length >= 3 ? parts[parts.length - 2] : '';
      results.push({
        bucket,
        objectPath: fullPath,
        folderName,
        fileName: name,
        publicUrl: data.publicUrl,
        sizeBytes: entry?.metadata?.size,
        mimeType: entry?.metadata?.mimetype,
      });
    } else if (!entry?.id || !name.includes('.')) {
      const nested = await listBucketAudioRecursive(bucket, fullPath);
      results.push(...nested);
    }
  }
  return results;
}

async function main() {
  console.log(`\n=== Nexus Radio Audio Vault Backfill (${DRY_RUN ? 'DRY-RUN — ZERO WRITES' : 'APPLY MODE'}) ===\n`);

  const [audioVaultFiles, feedMediaMasterFiles, releasesResp] = await Promise.all([
    listBucketAudioRecursive('audio-vault', 'masters'),
    listBucketAudioRecursive('feed_media', 'masters'),
    supabase
      .from('releases')
      .select('id, title, band, band_id, label, genre, release_date, catalog_id, cover_url, cover_image, tracks, digital, formats, audio_vault_path, updated_at')
      .limit(1000),
  ]);

  if (releasesResp.error) {
    console.error('Failed to query public.releases:', releasesResp.error.message);
    process.exit(1);
  }

  const allReleases = releasesResp.data || [];
  console.log(`Scanned public.releases: ${allReleases.length} rows`);
  console.log(`Scanned audio-vault/masters: ${audioVaultFiles.length} audio files`);
  console.log(`Scanned feed_media/masters: ${feedMediaMasterFiles.length} audio files\n`);

  // 1. Identify duplicate release clusters (specifically targeting Heinous Interstellar Malformations,
  //    Drug-Induced Psychosis, Acts of Sadistic Cruelty, and any same-band normalized title duplicates)
  const clusters = new Map<string, any[]>();
  for (const rel of allReleases) {
    const baseKey = stripReleaseSuffix(rel.title || '');
    if (!baseKey) continue;
    const isTargetTitle = DUPLICATE_TARGET_TITLES.includes(baseKey);
    const clusterKey = isTargetTitle
      ? `target::${baseKey}`
      : `${String(rel.band_id || rel.band || 'unknown').toLowerCase()}::${baseKey}`;
    const list = clusters.get(clusterKey) || [];
    list.push(rel);
    clusters.set(clusterKey, list);
  }

  const duplicateMerges: Array<{
    title: string;
    canonical: any;
    duplicates: any[];
    mergedRow: any;
  }> = [];
  const retiredIds = new Set<string>();
  const workingReleaseById = new Map<string, any>();
  allReleases.forEach((r) => workingReleaseById.set(r.id, { ...r }));

  for (const [clusterKey, rows] of clusters.entries()) {
    if (rows.length <= 1) continue;
    // Focus duplicate collapses on the explicitly audited targets or exact band_id duplicates
    const isExplicitTarget = clusterKey.startsWith('target::');
    const allShareBandId = Boolean(rows[0].band_id) && rows.every((r) => r.band_id === rows[0].band_id);
    if (!isExplicitTarget && !allShareBandId) continue;

    const sorted = [...rows].sort((a, b) => scoreReleaseRow(b) - scoreReleaseRow(a));
    const canonical = sorted[0];
    const duplicates = sorted.slice(1);
    const mergedRow = mergeDuplicateReleaseRows(canonical, duplicates);

    duplicateMerges.push({
      title: canonical.title,
      canonical,
      duplicates,
      mergedRow,
    });

    workingReleaseById.set(canonical.id, mergedRow);
    duplicates.forEach((d) => {
      retiredIds.add(d.id);
      workingReleaseById.delete(d.id);
    });
  }

  // 2. Plan WAV/MP3 migration for feed_media/masters -> audio-vault/masters/Drug-Induced Psychosis/
  const feedMigrations: Array<{
    source: StorageAudioFile;
    targetBucket: string;
    targetPath: string;
    targetPublicUrl: string;
    targetReleaseTitleHint: string;
  }> = [];

  for (const f of feedMediaMasterFiles) {
    // Drug-Induced Psychosis WAVs landed in feed_media/masters/<band_uuid>/...
    // Preserve original extension & MIME type on direct copy — never label raw WAV bytes as .mp3 / audio/mpeg.
    const targetFolder = 'Drug-Induced Psychosis';
    const targetFileName = f.fileName;
    const targetPath = `masters/${targetFolder}/${targetFileName}`;
    const { data } = supabase.storage.from('audio-vault').getPublicUrl(targetPath);
    feedMigrations.push({
      source: f,
      targetBucket: 'audio-vault',
      targetPath,
      targetPublicUrl: data.publicUrl,
      targetReleaseTitleHint: targetFolder,
    });
  }

  // 3. Build audio file pools per normalized release title + standalone root masters
  const allPlannedAudio: Array<{
    fileName: string;
    folderHint: string;
    publicUrl: string;
    sourceLabel: string;
    storagePath: string;
  }> = [
    ...audioVaultFiles.map((f) => ({
      fileName: f.fileName,
      folderHint: f.folderName,
      publicUrl: f.publicUrl,
      sourceLabel: `audio-vault/${f.objectPath}`,
      storagePath: f.objectPath,
    })),
    ...feedMigrations.map((m) => ({
      fileName: m.source.fileName,
      folderHint: m.targetReleaseTitleHint,
      publicUrl: APPLY_MODE ? m.targetPublicUrl : m.targetPublicUrl,
      sourceLabel: `feed_media/${m.source.objectPath} -> audio-vault/${m.targetPath}`,
      storagePath: m.targetPath,
    })),
  ];

  // 4. Match audio files onto canonical releases
  const releaseUpdates: Array<{
    releaseId: string;
    title: string;
    band: string;
    audioVaultPath: string;
    matchedTracks: Array<{ trackIndex: number; trackTitle: string; fileName: string; audioUrl: string; sourceLabel: string }>;
    updatedTracks: any[];
    updatedDigital: any[];
  }> = [];

  const unmatchedFiles: typeof allPlannedAudio = [];
  const usedFileUrls = new Set<string>();

  for (const rel of workingReleaseById.values()) {
    const relKey = stripReleaseSuffix(rel.title || '');
    const matchingFiles = allPlannedAudio.filter((af) => {
      if (!af.folderHint) return false;
      const folderKey = stripReleaseSuffix(af.folderHint);
      return folderKey && (folderKey === relKey || relKey.includes(folderKey) || folderKey.includes(relKey));
    });

    if (matchingFiles.length === 0) continue;

    const rawTracks = Array.isArray(rel.tracks) ? rel.tracks.map((t: any) => ({ ...t })) : [];
    const rawDigital = Array.isArray(rel.digital) ? rel.digital.map((d: any) => ({ ...d })) : [];
    const matchedTracks: Array<{ trackIndex: number; trackTitle: string; fileName: string; audioUrl: string; sourceLabel: string }> = [];

    for (const af of matchingFiles) {
      const idx = matchVaultFileToTrack(af.fileName, rawTracks);
      if (idx >= 0) {
        usedFileUrls.add(af.publicUrl);
        rawTracks[idx] = {
          ...rawTracks[idx],
          audioUrl: af.publicUrl,
          url: af.publicUrl,
        };
        if (rawDigital[idx]) {
          rawDigital[idx] = {
            ...rawDigital[idx],
            audioUrl: af.publicUrl,
            url: af.publicUrl,
          };
        } else {
          rawDigital.push({
            id: `d_${rel.id.slice(0, 8)}_${idx + 1}`,
            title: rawTracks[idx].title || `Track ${idx + 1}`,
            duration: rawTracks[idx].duration || '3:30',
            audioUrl: af.publicUrl,
            url: af.publicUrl,
          });
        }
        matchedTracks.push({
          trackIndex: idx,
          trackTitle: rawTracks[idx].title || `Track ${idx + 1}`,
          fileName: af.fileName,
          audioUrl: af.publicUrl,
          sourceLabel: af.sourceLabel,
        });
      }
    }

    if (matchedTracks.length > 0) {
      const folderSegment = matchingFiles[0].folderHint;
      releaseUpdates.push({
        releaseId: rel.id,
        title: rel.title,
        band: rel.band || '',
        audioVaultPath: `masters/${folderSegment}`,
        matchedTracks,
        updatedTracks: rawTracks,
        updatedDigital: rawDigital,
      });
    }
  }

  for (const af of allPlannedAudio) {
    if (!usedFileUrls.has(af.publicUrl)) {
      unmatchedFiles.push(af);
    }
  }

  // 5. Print comprehensive Dry-Run / Apply report
  console.log('--- 1. Duplicate Release Merges ---');
  if (duplicateMerges.length === 0) {
    console.log('  (none)');
  } else {
    for (const m of duplicateMerges) {
      console.log(`  • "${m.title}" -> KEEP canonical ${m.canonical.id} (score=${scoreReleaseRow(m.canonical)})`);
      for (const dup of m.duplicates) {
        console.log(`      REMOVE duplicate ${dup.id} ("${dup.title}", score=${scoreReleaseRow(dup)})`);
      }
    }
  }

  console.log('\n--- 2. feed_media -> audio-vault Migrations ---');
  if (feedMigrations.length === 0) {
    console.log('  (none)');
  } else {
    for (const fm of feedMigrations) {
      const sizeMb = fm.source.sizeBytes ? `${(fm.source.sizeBytes / (1024 * 1024)).toFixed(1)} MB` : 'unknown size';
      console.log(`  • ${fm.source.bucket}/${fm.source.objectPath} (${sizeMb})`);
      console.log(`      -> ${fm.targetBucket}/${fm.targetPath}`);
    }
  }

  console.log('\n--- 3. Release Track Audio URL Links ---');
  if (releaseUpdates.length === 0) {
    console.log('  (none)');
  } else {
    for (const ru of releaseUpdates) {
      console.log(`  • Release "${ru.title}" (${ru.releaseId}) [audio_vault_path: ${ru.audioVaultPath}]`);
      for (const mt of ru.matchedTracks) {
        console.log(`      [${mt.trackIndex + 1}] ${mt.trackTitle} <= ${mt.sourceLabel}`);
      }
    }
  }

  console.log('\n--- 4. Standalone / Unmatched Audio-Vault Files (indexed directly by nexusRadioCatalogService) ---');
  if (unmatchedFiles.length === 0) {
    console.log('  (none)');
  } else {
    for (const uf of unmatchedFiles) {
      const parsed = parseVaultFilenameMetadata(uf.fileName);
      console.log(`  • ${uf.sourceLabel} -> parsed: "${parsed.title}" by ${parsed.band}`);
    }
  }

  if (DRY_RUN) {
    console.log(
      `\n[DRY-RUN COMPLETE] Planned: ${releaseUpdates.length} release update(s), ${releaseUpdates.reduce((s, r) => s + r.matchedTracks.length, 0)} track URL link(s), ${feedMigrations.length} storage migration(s), ${duplicateMerges.reduce((s, m) => s + m.duplicates.length, 0)} duplicate release deletion(s). Zero DB/Storage writes performed.\n`
    );
    return;
  }

  // APPLY MODE: Snapshot backup first
  const backupDir = path.resolve('scripts/backups');
  fs.mkdirSync(backupDir, { recursive: true });
  const backupFile = path.join(backupDir, `releases-audio-backfill-${Date.now()}.json`);
  fs.writeFileSync(
    backupFile,
    JSON.stringify(
      {
        createdAt: new Date().toISOString(),
        duplicateMerges: duplicateMerges.map((m) => ({
          canonicalId: m.canonical.id,
          duplicateRows: m.duplicates,
        })),
        releaseUpdates: releaseUpdates.map((r) => ({
          releaseId: r.releaseId,
          title: r.title,
          matchedCount: r.matchedTracks.length,
        })),
      },
      null,
      2
    )
  );
  console.log(`\nBackup snapshot written to: ${backupFile}`);

  // Step A: Copy feed_media masters into audio-vault
  for (const fm of feedMigrations) {
    const { data: blob, error: dlErr } = await supabase.storage
      .from(fm.source.bucket)
      .download(fm.source.objectPath);
    if (dlErr || !blob) {
      console.error(`  [ERROR] Failed to download ${fm.source.objectPath}:`, dlErr?.message);
      continue;
    }
    const buf = Buffer.from(await blob.arrayBuffer());
    const { error: upErr } = await supabase.storage
      .from(fm.targetBucket)
      .upload(fm.targetPath, buf, {
        upsert: true,
        cacheControl: '31536000',
        contentType: fm.targetPath.toLowerCase().endsWith('.wav')
          ? 'audio/wav'
          : fm.targetPath.toLowerCase().endsWith('.mp3')
            ? 'audio/mpeg'
            : fm.source.mimeType || 'audio/mpeg',
      });
    if (upErr) {
      console.error(`  [ERROR] Failed to upload ${fm.targetPath}:`, upErr.message);
    } else {
      console.log(`  [OK] Copied ${fm.source.objectPath} -> ${fm.targetBucket}/${fm.targetPath}`);
    }
  }

  // Step B: Persist merged canonical rows & delete duplicate release rows
  for (const m of duplicateMerges) {
    const { id, ...fields } = m.mergedRow;
    const { error: upErr } = await supabase.from('releases').update(fields).eq('id', id);
    if (upErr) {
      console.error(`  [ERROR] Failed updating canonical release ${id}:`, upErr.message);
      continue;
    }
    const dupIds = m.duplicates.map((d) => d.id);
    const { error: delErr } = await supabase.from('releases').delete().in('id', dupIds);
    if (delErr) {
      console.error(`  [ERROR] Failed deleting duplicates [${dupIds.join(', ')}]:`, delErr.message);
    } else {
      console.log(`  [OK] Merged "${m.title}" into ${id} and removed ${dupIds.length} duplicate(s).`);
    }
  }

  // Step C: Update matched release rows with linked track URLs + audio_vault_path
  for (const ru of releaseUpdates) {
    const { error: upErr } = await supabase
      .from('releases')
      .update({
        tracks: ru.updatedTracks,
        digital: ru.updatedDigital,
        audio_vault_path: ru.audioVaultPath,
      })
      .eq('id', ru.releaseId);
    if (upErr) {
      console.error(`  [ERROR] Failed updating release audio URLs for ${ru.releaseId}:`, upErr.message);
    } else {
      console.log(`  [OK] Linked ${ru.matchedTracks.length} track(s) onto "${ru.title}" (${ru.releaseId}).`);
    }
  }

  console.log('\n[APPLY COMPLETE]\n');
}

main().catch((err) => {
  console.error('Backfill script failed:', err);
  process.exit(1);
});
