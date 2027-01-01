import { supabase as singletonSupabase } from '../lib/supabaseClient';
import { getSupabase } from './clientService';
import { fetchReleasesFromDatabase } from './releasesService';
import { ensureUUID } from './schemaResilienceService';
import { communityBandManager } from '../lib/communityBands';
import {
  isAudioAssetFilename,
  isImageAssetUrl,
  matchVaultFileToTrack,
  normalizeCatalogTitleKey,
  parseVaultFilenameMetadata,
} from '../utils/audioVaultCatalog';
import { RELEASE_LIST_CORE_COLUMNS } from '../lib/supabaseQueryCache';
import {
  formatSplitArtistCredit,
  getReleaseCollaboratorBandIds,
  getReleaseSplitShares,
} from '../utils/splitReleaseUtils';
import type {
  NexusRadioPurchasableFormat,
  NexusRadioTrack,
} from '../components/social/player/nexusRadioTypes';
import {
  inferSceneCategoryFromGenres,
  normalizeSceneCategory,
  resolveEntitySceneCategory,
} from '../utils/sceneCategories';

const VAULT_SCAN_CACHE_KEY = 'nexus_radio_vault_scan_v2';
const VAULT_SCAN_TTL_MS = 10 * 60 * 1000;

export interface BandCommerceMeta {
  id: string;
  name: string;
  genre?: string;
  sceneCategory?: string | null;
  genreTags?: string[];
  avatarUrl?: string;
  coverUrl?: string;
  bandcampUrl?: string;
  stripeEnabled: boolean;
  isVerified: boolean;
}

export interface NexusRadioCatalogResult {
  tracks: NexusRadioTrack[];
  verifiedBandCount: number;
  bandMap: Map<string, BandCommerceMeta>;
}

const ITUNES_PREVIEW_HOST_RE = /audio-ssl\.itunes\.apple\.com|mzstatic\.com.*preview|itunes\.apple\.com/i;

/**
 * Returns true if the URL is a valid full band-uploaded master audio stream
 * and explicitly excludes 30s iTunes/Apple previews, blob: URLs, and images.
 */
export function isFullBandMasterAudioUrl(
  rawUrl?: string | null,
  explicitPreviewOnly: boolean = false
): boolean {
  if (explicitPreviewOnly) return false;
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('blob:') || trimmed.startsWith('data:image') || isImageAssetUrl(trimmed)) {
    return false;
  }
  if (ITUNES_PREVIEW_HOST_RE.test(trimmed)) return false;
  if (/\.m4p(\?|$)/i.test(trimmed)) return false;
  return /^https?:\/\//i.test(trimmed);
}

export function parseDurationToSeconds(duration?: string | number | null, fallback = 210): number {
  if (typeof duration === 'number' && Number.isFinite(duration) && duration > 0) {
    return Math.round(duration);
  }
  const str = String(duration || '').trim();
  if (!str) return fallback;
  const parts = str.split(':').map((p) => Number(p));
  if (parts.length === 2 && parts.every((n) => Number.isFinite(n))) {
    return Math.max(1, parts[0] * 60 + parts[1]);
  }
  if (parts.length === 3 && parts.every((n) => Number.isFinite(n))) {
    return Math.max(1, parts[0] * 3600 + parts[1] * 60 + parts[2]);
  }
  const numeric = Number(str);
  return Number.isFinite(numeric) && numeric > 0 ? Math.round(numeric) : fallback;
}

export function formatSecondsToDuration(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return '3:30';
  const mins = Math.floor(sec / 60);
  const rem = Math.floor(sec % 60);
  return `${mins}:${rem < 10 ? '0' : ''}${rem}`;
}

export function resolveAudioVaultPublicUrl(
  raw?: string | null,
  supabaseClient?: any
): string {
  if (!raw || typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed || trimmed.startsWith('blob:') || trimmed.startsWith('data:image') || isImageAssetUrl(trimmed)) {
    return '';
  }
  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed;
  }
  const client = supabaseClient || getSupabase() || singletonSupabase;
  if (client?.storage) {
    const cleaned = trimmed.replace(/^\/+/, '').replace(/^audio-vault\//i, '');
    if (cleaned) {
      const { data } = client.storage.from('audio-vault').getPublicUrl(cleaned);
      if (data?.publicUrl) return data.publicUrl;
    }
  }
  return '';
}

export function isAudioVaultMasterPath(url?: string | null): boolean {
  const raw = String(url || '').trim();
  if (!raw) return false;
  return /audio-vault(?:\/|%2f)masters(?:\/|%2f)/i.test(raw) || /^masters\//i.test(raw);
}

export function extractReleaseCommerceMetadata(
  rel: any,
  bandMeta?: BandCommerceMeta,
  options?: { hasVaultMasters?: boolean }
): {
  price?: number;
  isForSale: boolean;
  purchasableFormats: NexusRadioPurchasableFormat[];
  bandcampUrl?: string;
  stripeEnabled: boolean;
  storefrontItemId?: string;
} {
  const formats = rel?.formats && typeof rel.formats === 'object' ? rel.formats : {};
  const metaVariants = Array.isArray(formats?.meta?.variants)
    ? formats.meta.variants
    : Array.isArray(rel?.variants)
      ? rel.variants
      : [];

  const purchasableFormats: NexusRadioPurchasableFormat[] = [];

  const metaRetailPrice = Number(formats?.meta?.retailPrice ?? rel?.price);
  const hasMetaPrice = Number.isFinite(metaRetailPrice) && metaRetailPrice > 0;
  const digitalCfg =
    formats?.digital && typeof formats.digital === 'object' ? formats.digital : null;
  const digitalMetaVariants = metaVariants.filter(
    (v: any) => String(v?.format || '').trim().toLowerCase() === 'digital'
  );
  const hasEnabledDigitalMetaVariant = digitalMetaVariants.some(
    (v: any) => v?.enabled !== false
  );
  const digitalExplicitlyDisabled =
    digitalCfg?.enabled === false ||
    (digitalMetaVariants.length > 0 && !hasEnabledDigitalMetaVariant);

  if (metaVariants.length > 0) {
    metaVariants.forEach((v: any, idx: number) => {
      const price = Number(v?.price ?? (hasMetaPrice ? metaRetailPrice : NaN));
      if (v?.enabled === false) return;
      if (!Number.isFinite(price) || price <= 0) return;
      const fmtName = String(v.format || 'Digital');
      purchasableFormats.push({
        id: v.id || `${rel?.id || 'rel'}_var_${idx}`,
        format: fmtName,
        label: v.label ? String(v.label) : undefined,
        price,
        stock: v.stock === null || v.stock === undefined ? null : Number(v.stock),
        shipping_class: v.shipping_class || (fmtName.toLowerCase() === 'digital' ? 'digital' : fmtName.toLowerCase() === 'vinyl' ? 'heavy' : 'standard'),
        enabled: true,
        scope: 'release',
      });
    });
  } else {
    const formatEntries: Array<[string, any]> = [
      ['Digital', formats?.digital],
      ['CD', formats?.cd],
      ['Vinyl', formats?.vinyl],
      ['Cassette', formats?.cassette],
    ];
    for (const [fmtName, cfg] of formatEntries) {
      if (!cfg || typeof cfg !== 'object') continue;
      if (cfg.enabled === false) continue;
      const explicitFmtPrice = Number(cfg.price);
      const effectivePrice =
        Number.isFinite(explicitFmtPrice) && explicitFmtPrice > 0
          ? explicitFmtPrice
          : hasMetaPrice
            ? metaRetailPrice
            : NaN;
      if (!Number.isFinite(effectivePrice) || effectivePrice <= 0) continue;

      const variantsArr = Array.isArray(cfg.variants) ? cfg.variants : [];
      const variantQty = variantsArr.reduce(
        (sum: number, v: any) => sum + Math.max(0, Number(v?.qty ?? v?.stock ?? 0) || 0),
        0
      );
      const rawQty = Number(cfg.warehouse_qty ?? cfg.stock ?? 0);
      const totalQty = variantsArr.length > 0 ? Math.max(rawQty, variantQty) : rawQty;
      const firstVariantLabel =
        variantsArr.length > 0 && variantsArr[0]?.name
          ? String(variantsArr[0].name)
          : cfg.label
            ? String(cfg.label)
            : undefined;

      purchasableFormats.push({
        id: `${rel?.id || 'rel'}_${fmtName.toLowerCase()}`,
        format: fmtName,
        label: firstVariantLabel,
        price: effectivePrice,
        stock: fmtName === 'Digital' ? null : totalQty,
        shipping_class: fmtName === 'Digital' ? 'digital' : fmtName === 'Vinyl' ? 'heavy' : 'standard',
        enabled: true,
        scope: 'release',
      });
    }
  }

  // Ensure Digital appears alongside physical formats whenever formats.digital is
  // enabled or the release has downloadable masters in audio-vault/masters/
  // (unless the creator explicitly disabled Digital). Never invent a fake price.
  const hasDigitalFormat = purchasableFormats.some((f) => {
    const fmtLower = String(f.format || '').trim().toLowerCase();
    return fmtLower === 'digital' || fmtLower === 'digital album' || fmtLower === 'digital release';
  });
  const explicitDigitalPrice = Number(
    digitalCfg?.price ?? digitalMetaVariants.find((v: any) => v?.enabled !== false)?.price
  );
  const hasExplicitDigitalPrice =
    Number.isFinite(explicitDigitalPrice) && explicitDigitalPrice > 0;
  const digitalEnabledInFormats =
    !digitalExplicitlyDisabled &&
    Boolean(digitalCfg && (digitalCfg.enabled === true || hasExplicitDigitalPrice));
  const shouldIncludeDigital =
    !hasDigitalFormat &&
    !digitalExplicitlyDisabled &&
    (digitalEnabledInFormats || Boolean(options?.hasVaultMasters));

  if (shouldIncludeDigital) {
    const physicalMinPrice =
      purchasableFormats.length > 0
        ? Math.min(...purchasableFormats.map((f) => f.price))
        : NaN;
    const resolvedDigitalPrice = hasExplicitDigitalPrice
      ? explicitDigitalPrice
      : hasMetaPrice
        ? metaRetailPrice
        : Number.isFinite(physicalMinPrice) && physicalMinPrice > 0
          ? physicalMinPrice
          : NaN;

    if (Number.isFinite(resolvedDigitalPrice) && resolvedDigitalPrice > 0) {
      purchasableFormats.unshift({
        id: `${rel?.id || 'rel'}_digital`,
        format: 'Digital',
        label: digitalCfg?.label ? String(digitalCfg.label) : 'Lossless Digital',
        price: resolvedDigitalPrice,
        stock: null,
        shipping_class: 'digital',
        enabled: true,
        scope: 'release',
      });
    }
  }

  // Fall back to a generic Digital release format when no other formats exist and meta price is set
  if (purchasableFormats.length === 0 && hasMetaPrice && !digitalExplicitlyDisabled) {
    purchasableFormats.push({
      id: `${rel?.id || 'rel'}_digital`,
      format: 'Digital',
      label: digitalCfg?.label ? String(digitalCfg.label) : 'Lossless Digital',
      price: metaRetailPrice,
      stock: null,
      shipping_class: 'digital',
      enabled: true,
      scope: 'release',
    });
  }

  const inStockFormats = purchasableFormats.filter(
    (f) => f.stock === null || f.stock === undefined || f.format === 'Digital' || Number(f.stock) > 0
  );
  const pricePool = inStockFormats.length > 0 ? inStockFormats : purchasableFormats;
  const minFormatPrice = pricePool.length > 0
    ? Math.min(...pricePool.map((f) => f.price))
    : undefined;
  const releasePrice = minFormatPrice ?? (hasMetaPrice ? metaRetailPrice : undefined);

  const digitalFirst = Array.isArray(rel?.digital) ? rel.digital[0] : null;
  const candidateBandcamp = String(
    rel?.bandcamp_url ||
      rel?.bandcampUrl ||
      (typeof digitalFirst?.platforms?.bandcamp === 'string' ? digitalFirst.platforms.bandcamp : '') ||
      bandMeta?.bandcampUrl ||
      ''
  ).trim();
  const bandcampUrl = /^https?:\/\//i.test(candidateBandcamp) ? candidateBandcamp : undefined;
  const stripeEnabled = Boolean(bandMeta?.stripeEnabled);
  const isForSale = Boolean((releasePrice && releasePrice > 0) || purchasableFormats.length > 0);
  const storefrontItemId = isForSale && rel?.id ? `release_${rel.id}` : undefined;

  return {
    price: releasePrice,
    isForSale,
    purchasableFormats,
    bandcampUrl,
    stripeEnabled,
    storefrontItemId,
  };
}

interface VaultFolderScanEntry {
  folderName: string;
  files: Array<{ name: string; publicUrl: string }>;
}

async function scanAudioVaultMasters(
  client: any
): Promise<{
  folderMap: Map<string, VaultFolderScanEntry>;
  rootFiles: Array<{ name: string; publicUrl: string }>;
}> {
  const folderMap = new Map<string, VaultFolderScanEntry>();
  const rootFiles: Array<{ name: string; publicUrl: string }> = [];

  if (typeof sessionStorage !== 'undefined') {
    try {
      const raw = sessionStorage.getItem(VAULT_SCAN_CACHE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed?.ts && Date.now() - parsed.ts < VAULT_SCAN_TTL_MS) {
          if (Array.isArray(parsed.folders)) {
            parsed.folders.forEach(([k, v]: [string, VaultFolderScanEntry]) => folderMap.set(k, v));
          }
          if (Array.isArray(parsed.rootFiles)) {
            rootFiles.push(...parsed.rootFiles);
          }
          return { folderMap, rootFiles };
        }
      }
    } catch {
      // ignore sessionStorage errors
    }
  }

  if (!client?.storage) return { folderMap, rootFiles };

  try {
    const { data: mastersList, error } = await client.storage
      .from('audio-vault')
      .list('masters', { limit: 40 });
    if (error || !Array.isArray(mastersList)) {
      return { folderMap, rootFiles };
    }

    const subFolders: string[] = [];
    for (const entry of mastersList) {
      const name = String(entry?.name || '').trim();
      if (!name || name === '.emptyFolderPlaceholder') continue;
      if (isAudioAssetFilename(name)) {
        const { data } = client.storage.from('audio-vault').getPublicUrl(`masters/${name}`);
        if (data?.publicUrl) {
          rootFiles.push({ name, publicUrl: data.publicUrl });
        }
      } else if (!entry?.id || !name.includes('.')) {
        subFolders.push(name);
      }
    }

    if (subFolders.length > 0) {
      const listings = await Promise.all(
        subFolders.slice(0, 15).map(async (folderName) => {
          try {
            const { data: files } = await client.storage
              .from('audio-vault')
              .list(`masters/${folderName}`, { limit: 40 });
            return { folderName, files: Array.isArray(files) ? files : [] };
          } catch {
            return { folderName, files: [] };
          }
        })
      );

      for (const { folderName, files } of listings) {
        const audioItems: Array<{ name: string; publicUrl: string }> = [];
        for (const f of files) {
          const fname = String(f?.name || '').trim();
          if (!fname || !isAudioAssetFilename(fname)) continue;
          const { data } = client.storage
            .from('audio-vault')
            .getPublicUrl(`masters/${folderName}/${fname}`);
          if (data?.publicUrl) {
            audioItems.push({ name: fname, publicUrl: data.publicUrl });
          }
        }
        if (audioItems.length > 0) {
          folderMap.set(normalizeCatalogTitleKey(folderName), {
            folderName,
            files: audioItems,
          });
        }
      }
    }

    if (typeof sessionStorage !== 'undefined') {
      try {
        sessionStorage.setItem(
          VAULT_SCAN_CACHE_KEY,
          JSON.stringify({
            ts: Date.now(),
            folders: Array.from(folderMap.entries()),
            rootFiles,
          })
        );
      } catch {
        // ignore quota errors
      }
    }
  } catch {
    // ignore storage listing failures
  }

  return { folderMap, rootFiles };
}

export function clearNexusRadioCatalogCache(): void {
  if (typeof sessionStorage !== 'undefined') {
    try {
      sessionStorage.removeItem(VAULT_SCAN_CACHE_KEY);
    } catch {
      // ignore
    }
  }
}

export interface BuildNexusRadioTracksInput {
  releases: any[];
  musicTracks: any[];
  bands: any[];
  vaultFolderMap?: Map<string, VaultFolderScanEntry>;
  vaultRootFiles?: Array<{ name: string; publicUrl: string }>;
  supabaseClient?: any;
}

/**
 * Pure, testable builder that joins releases + music_tracks + audio-vault masters
 * with band commerce metadata and release pricing. Strictly excludes 30s iTunes previews.
 */
export function buildNexusRadioCatalog({
  releases,
  musicTracks,
  bands,
  vaultFolderMap = new Map(),
  vaultRootFiles = [],
  supabaseClient,
}: BuildNexusRadioTracksInput): NexusRadioCatalogResult {
  const bandMap = new Map<string, BandCommerceMeta>();
  const bandByNormName = new Map<string, BandCommerceMeta>();

  const registerBand = (b: any) => {
    if (!b) return;
    const name = String(b.band_name || b.name || '').trim();
    const id = String(b.id || '').trim();
    if (!id && !name) return;
    const rawGenre =
      String(b.genre || '').trim() ||
      (Array.isArray(b.micro_genres) && b.micro_genres.length > 0
        ? String(b.micro_genres[0] || '').trim()
        : '');
    const bandGenreTags = Array.from(
      new Set(
        [
          ...(Array.isArray(b.micro_genres) ? b.micro_genres : []),
          ...(Array.isArray(b.genre_tags) ? b.genre_tags : []),
          ...(rawGenre ? [rawGenre] : []),
        ]
          .map((g: any) => String(g || '').trim())
          .filter(Boolean)
      )
    );
    const meta: BandCommerceMeta = {
      id: id || ensureUUID(name),
      name: name || 'Independent Band',
      genre: rawGenre || undefined,
      sceneCategory: resolveEntitySceneCategory(b),
      genreTags: bandGenreTags.length > 0 ? bandGenreTags : undefined,
      avatarUrl: String(b.logo_url || b.avatar_url || b.image || '').trim() || undefined,
      coverUrl: String(b.cover_url || b.banner_url || '').trim() || undefined,
      bandcampUrl: String(b.bandcamp || b.bandcamp_url || '').trim() || undefined,
      stripeEnabled: Boolean(b.stripe_charges_enabled),
      isVerified: Boolean(b.is_verified || b.verified),
    };
    if (id) {
      bandMap.set(id, meta);
      bandMap.set(ensureUUID(id), meta);
    }
    if (name) {
      const key = normalizeCatalogTitleKey(name);
      if (key && !bandByNormName.has(key)) {
        bandByNormName.set(key, meta);
      }
    }
  };

  (Array.isArray(bands) ? bands : []).forEach(registerBand);
  try {
    communityBandManager.getAll().forEach(registerBand);
  } catch {
    // ignore in non-browser/test environments
  }

  // Prefer authentic uploaded cover art across duplicate release rows sharing the same title
  const bestCoverByTitleKey = new Map<string, string>();
  const safeReleases = Array.isArray(releases) ? releases : [];
  safeReleases.forEach((rel) => {
    if (!rel?.title) return;
    const titleKey = normalizeCatalogTitleKey(rel.title);
    const cover = String(rel.coverUrl || rel.coverImage || rel.cover_url || rel.cover_image || '').trim();
    if (!titleKey || !cover) return;
    const existing = bestCoverByTitleKey.get(titleKey) || '';
    const incomingVault = /audio-vault|supabase\.co\/storage/i.test(cover);
    const existingVault = /audio-vault|supabase\.co\/storage/i.test(existing);
    if (!existing || (incomingVault && !existingVault)) {
      bestCoverByTitleKey.set(titleKey, cover);
    }
  });

  const consumedVaultFolderKeys = new Set<string>();
  const candidateTracks: NexusRadioTrack[] = [];
  const releaseById = new Map<string, any>();

  safeReleases.forEach((rel) => {
    if (rel?.id) releaseById.set(String(rel.id), rel);
  });

  // 1. Index full band-uploaded masters from public.releases (+ matched audio-vault folders)
  for (const rel of safeReleases) {
    if (!rel) continue;
    const relBandId = String(rel.band_id || rel.bandId || '').trim();
    const rawBandName = String(rel.band || rel.band_name || rel.artist || '').trim();
    const bandMeta =
      (relBandId ? bandMap.get(relBandId) || bandMap.get(ensureUUID(relBandId)) : undefined) ||
      (rawBandName ? bandByNormName.get(normalizeCatalogTitleKey(rawBandName)) : undefined);

    const bandName = rawBandName || bandMeta?.name || String(rel.label || '').trim() || 'Independent Band';
    const bandId = relBandId || bandMeta?.id || ensureUUID(bandName);
    const albumTitle = String(rel.title || '').trim() || 'Untitled Release';
    const titleKey = normalizeCatalogTitleKey(albumTitle);
    const rawCover = String(rel.coverUrl || rel.coverImage || rel.cover_url || rel.cover_image || '').trim();
    const bestCover = bestCoverByTitleKey.get(titleKey) || '';
    const artworkUrl = /audio-vault|supabase\.co\/storage/i.test(bestCover)
      ? bestCover
      : rawCover || bestCover || bandMeta?.avatarUrl || '';

    const genreKey = String(rel.genre || bandMeta?.genre || 'Underground Metal').trim();
    const releaseGenreTags = Array.from(
      new Set(
        [
          ...(Array.isArray(bandMeta?.genreTags) ? bandMeta!.genreTags : []),
          ...(Array.isArray(rel.genre_tags) ? rel.genre_tags : []),
          ...(Array.isArray(rel.micro_genres) ? rel.micro_genres : []),
          ...(genreKey ? [genreKey] : []),
        ]
          .map((g: any) => String(g || '').trim())
          .filter(Boolean)
      )
    );
    const releaseSceneCategory =
      normalizeSceneCategory(rel.scene_category) ||
      normalizeSceneCategory(bandMeta?.sceneCategory) ||
      inferSceneCategoryFromGenres(releaseGenreTags, genreKey);
    const releaseYear = String(rel.releaseDate || rel.release_date || rel.year || '').trim().slice(0, 4) || undefined;
    const labelName = String(rel.label || '').trim() || undefined;
    const rawTracks = Array.isArray(rel.tracks) ? rel.tracks : [];
    const digitalTracks = Array.isArray(rel.digital) ? rel.digital : [];
    const vaultFolderMatch = titleKey ? vaultFolderMap.get(titleKey) : undefined;
    if (vaultFolderMatch) {
      consumedVaultFolderKeys.add(titleKey);
    }

    const matchedVaultUrlByTrackIdx = new Map<number, string>();
    const unmatchedVaultFiles: Array<{ name: string; publicUrl: string }> = [];
    if (vaultFolderMatch && vaultFolderMatch.files.length > 0) {
      for (const vf of vaultFolderMatch.files) {
        const matchedIdx = matchVaultFileToTrack(vf.name, rawTracks);
        if (matchedIdx >= 0 && !matchedVaultUrlByTrackIdx.has(matchedIdx)) {
          matchedVaultUrlByTrackIdx.set(matchedIdx, vf.publicUrl);
        } else if (matchedIdx < 0) {
          unmatchedVaultFiles.push(vf);
        }
      }
    }

    const releaseAudioFallback = resolveAudioVaultPublicUrl(rel.audio_vault_path, supabaseClient);
    const releaseHasVaultMasters = Boolean(
      (vaultFolderMatch && vaultFolderMatch.files.length > 0) ||
        isAudioVaultMasterPath(rel.audio_vault_path) ||
        isAudioVaultMasterPath(releaseAudioFallback) ||
        rawTracks.some((t: any) =>
          [
            t?.audioUrl,
            t?.url,
            t?.streamUrl,
            t?.audio_url,
            t?.fileUrl,
            t?.file_url,
            t?.vaultUrl,
            t?.vault_url,
            t?.audio_vault_path,
          ].some(isAudioVaultMasterPath)
        ) ||
        digitalTracks.some((d: any) =>
          [d?.audioUrl, d?.url, d?.streamUrl, d?.audio_url, d?.fileUrl, d?.file_url].some(
            isAudioVaultMasterPath
          )
        )
    );
    const commerce = extractReleaseCommerceMetadata(rel, bandMeta, {
      hasVaultMasters: releaseHasVaultMasters,
    });

    rawTracks.forEach((t: any, idx: number) => {
      if (!t) return;
      // Strict match only (by id, normalized title, or explicit track number) —
      // NEVER positional digitalTracks[idx], which steals Track #2's audio onto Track #1
      // when only a subset of tracks have uploaded masters!
      const rawTrackNum = String(t.num ?? t.number ?? t.trackNumber ?? '').trim();
      const normTrackTitle = normalizeCatalogTitleKey(t.title || '');
      const matchingDigital = digitalTracks.find((d: any) => {
        if (!d) return false;
        if (t.id && d.id && String(d.id) === String(t.id)) return true;
        const normDigTitle = normalizeCatalogTitleKey(d.title || '');
        if (normTrackTitle && normDigTitle && normTrackTitle === normDigTitle) return true;
        const digNum = String(d.num ?? d.number ?? d.trackNumber ?? '').trim();
        if (rawTrackNum && digNum && rawTrackNum === digNum) return true;
        return false;
      });

      const explicitUrl =
        matchedVaultUrlByTrackIdx.get(idx) ||
        t.audioUrl ||
        t.url ||
        t.streamUrl ||
        t.audio_url ||
        t.fileUrl ||
        t.file_url ||
        t.vaultUrl ||
        t.vault_url ||
        t.audio_vault_path ||
        matchingDigital?.audioUrl ||
        matchingDigital?.url ||
        matchingDigital?.audio_url ||
        (rawTracks.length === 1 ? releaseAudioFallback : '') ||
        '';

      const audioUrl = resolveAudioVaultPublicUrl(explicitUrl, supabaseClient);
      if (!isFullBandMasterAudioUrl(audioUrl, false)) return;

      const rawIndividualPrice = Number(t.track_price ?? t.trackPrice ?? t.price ?? matchingDigital?.track_price ?? matchingDigital?.price);
      const trackPrice =
        Number.isFinite(rawIndividualPrice) && rawIndividualPrice > 0
          ? rawIndividualPrice
          : undefined;
      const splitShares = getReleaseSplitShares(rel);
      const collaboratorBandIds = getReleaseCollaboratorBandIds(rel);
      const displayArtist = formatSplitArtistCredit(bandName, splitShares);
      const trackTitle = String(t.title || `${albumTitle} — Track ${idx + 1}`).trim();
      candidateTracks.push({
        id: t.id ? `${rel.id || albumTitle}::${t.id}` : `${rel.id || albumTitle}::track-${idx}`,
        title: trackTitle,
        bandId,
        bandName,
        displayArtist,
        releaseType: String(rel.type || 'Album'),
        splitShares: splitShares.length > 0 ? splitShares : undefined,
        collaboratorBandIds: collaboratorBandIds.length > 0 ? collaboratorBandIds : undefined,
        releaseTitle: albumTitle,
        releaseId: String(rel.id || ''),
        genreKey,
        sceneCategory: releaseSceneCategory,
        genreTags: releaseGenreTags,
        artworkUrl: String(t.coverArt || t.cover_art || artworkUrl || '').trim(),
        audioUrl,
        durationSec: parseDurationToSeconds(t.duration || matchingDigital?.duration, 210),
        verified: Boolean(bandMeta?.isVerified || /audio-vault/i.test(audioUrl)),
        releaseYear,
        labelName,
        ...commerce,
        trackPrice,
        releasePrice: commerce.price,
        price: trackPrice ?? commerce.price,
        isForSale: Boolean(commerce.isForSale || trackPrice),
      });
    });

    // Standalone digital[] tracks with full master audio URLs
    digitalTracks.forEach((d: any, idx: number) => {
      if (!d) return;
      const explicitUrl = d.audioUrl || d.url || d.streamUrl || d.audio_url || d.fileUrl || d.file_url || '';
      const audioUrl = resolveAudioVaultPublicUrl(explicitUrl, supabaseClient);
      if (!isFullBandMasterAudioUrl(audioUrl, false)) return;
      const rawIndividualPrice = Number(d.track_price ?? d.trackPrice ?? d.price);
      const trackPrice =
        Number.isFinite(rawIndividualPrice) && rawIndividualPrice > 0
          ? rawIndividualPrice
          : undefined;
      const trackTitle = String(d.title || `${albumTitle} — Track ${idx + 1}`).trim();
      candidateTracks.push({
        id: d.id ? `${rel.id || albumTitle}::digital-${d.id}` : `${rel.id || albumTitle}::digital-${idx}`,
        title: trackTitle,
        bandId,
        bandName,
        releaseTitle: albumTitle,
        releaseId: String(rel.id || ''),
        genreKey,
        sceneCategory: releaseSceneCategory,
        genreTags: releaseGenreTags,
        artworkUrl: String(d.coverArt || artworkUrl || '').trim(),
        audioUrl,
        durationSec: parseDurationToSeconds(d.duration, 210),
        verified: Boolean(bandMeta?.isVerified || /audio-vault/i.test(audioUrl)),
        releaseYear,
        labelName,
        ...commerce,
        trackPrice,
        releasePrice: commerce.price,
        price: trackPrice ?? commerce.price,
        isForSale: Boolean(commerce.isForSale || trackPrice),
      });
    });

    // Unmatched audio files inside the matched release folder
    unmatchedVaultFiles.forEach((vf, vIdx) => {
      if (!isFullBandMasterAudioUrl(vf.publicUrl, false)) return;
      const parsed = parseVaultFilenameMetadata(vf.name, bandName);
      candidateTracks.push({
        id: `${rel.id || albumTitle}::vault-${vIdx}-${vf.name}`,
        title: parsed.title,
        bandId,
        bandName: parsed.band || bandName,
        releaseTitle: albumTitle,
        releaseId: String(rel.id || ''),
        genreKey,
        sceneCategory: releaseSceneCategory,
        genreTags: releaseGenreTags,
        artworkUrl,
        audioUrl: vf.publicUrl,
        durationSec: 210,
        verified: true,
        releaseYear,
        labelName,
        ...commerce,
        releasePrice: commerce.price,
      });
    });
  }

  // 2. Index public.music_tracks rows (uploaded via MasterAudioUploaderModal / Studio)
  for (const mt of Array.isArray(musicTracks) ? musicTracks : []) {
    if (!mt || mt.track_visibility === false) continue;
    const rawUrl = mt.url || mt.audio_url || mt.audioUrl || '';
    const audioUrl = resolveAudioVaultPublicUrl(rawUrl, supabaseClient);
    if (!isFullBandMasterAudioUrl(audioUrl, false)) continue;

    const mtBandId = String(mt.band_id || '').trim();
    const linkedRelease = mt.release_id ? releaseById.get(String(mt.release_id)) : undefined;
    const bandMeta =
      (mtBandId ? bandMap.get(mtBandId) || bandMap.get(ensureUUID(mtBandId)) : undefined) ||
      (mt.band_name ? bandByNormName.get(normalizeCatalogTitleKey(mt.band_name)) : undefined);
    const bandName = String(mt.band_name || bandMeta?.name || linkedRelease?.band || 'Independent Band').trim();
    const bandId = mtBandId || bandMeta?.id || ensureUUID(bandName);
    const releaseTitle = String(mt.album || linkedRelease?.title || `${bandName} Audio Vault`).trim();
    const releaseId = String(mt.release_id || linkedRelease?.id || '');
    const artworkUrl = String(
      mt.cover_url ||
        linkedRelease?.cover_url ||
        linkedRelease?.cover_image ||
        bandMeta?.avatarUrl ||
        ''
    ).trim();

    const releaseCommerce = linkedRelease
      ? extractReleaseCommerceMetadata(linkedRelease, bandMeta, {
          hasVaultMasters:
            isAudioVaultMasterPath(audioUrl) ||
            isAudioVaultMasterPath(rawUrl) ||
            isAudioVaultMasterPath(linkedRelease.audio_vault_path),
        })
      : null;
    const rawTrackPrice = Number(mt.track_price ?? mt.price);
    const trackPrice = Number.isFinite(rawTrackPrice) && rawTrackPrice > 0 ? rawTrackPrice : undefined;
    const releasePrice = releaseCommerce?.price;
    const price = trackPrice ?? releasePrice;
    const purchasableFormats: NexusRadioPurchasableFormat[] =
      releaseCommerce?.purchasableFormats?.length
        ? releaseCommerce.purchasableFormats
        : [];

    const mtGenreKey = String(mt.genre || linkedRelease?.genre || bandMeta?.genre || 'Underground Metal').trim();
    const mtGenreTags = Array.from(
      new Set(
        [
          ...(Array.isArray(bandMeta?.genreTags) ? bandMeta!.genreTags : []),
          ...(Array.isArray(mt.genre_tags) ? mt.genre_tags : []),
          ...(mtGenreKey ? [mtGenreKey] : []),
        ]
          .map((g: any) => String(g || '').trim())
          .filter(Boolean)
      )
    );
    const mtSceneCategory =
      normalizeSceneCategory(mt.scene_category) ||
      normalizeSceneCategory(linkedRelease?.scene_category) ||
      normalizeSceneCategory(bandMeta?.sceneCategory) ||
      inferSceneCategoryFromGenres(mtGenreTags, mtGenreKey);

    candidateTracks.push({
      id: `music_track::${mt.id}`,
      title: String(mt.title || 'Untitled Master').trim(),
      bandId,
      bandName,
      releaseTitle,
      releaseId,
      genreKey: mtGenreKey,
      sceneCategory: mtSceneCategory,
      genreTags: mtGenreTags,
      artworkUrl,
      audioUrl,
      durationSec: parseDurationToSeconds(mt.duration, 210),
      verified: Boolean(bandMeta?.isVerified || /audio-vault/i.test(audioUrl)),
      price,
      trackPrice,
      releasePrice,
      isForSale: Boolean((trackPrice && trackPrice > 0) || (releasePrice && releasePrice > 0) || purchasableFormats.length > 0),
      purchasableFormats,
      bandcampUrl: releaseCommerce?.bandcampUrl || (bandMeta?.bandcampUrl && /^https?:\/\//i.test(bandMeta.bandcampUrl) ? bandMeta.bandcampUrl : undefined),
      stripeEnabled: Boolean(bandMeta?.stripeEnabled),
      storefrontItemId: releaseCommerce?.storefrontItemId || (trackPrice && trackPrice > 0 ? `track_${mt.id}` : undefined),
    });
  }

  // 3. Surface unmatched audio-vault/masters folders and root master MP3s
  vaultFolderMap.forEach(({ folderName, files }, titleKey) => {
    if (consumedVaultFolderKeys.has(titleKey)) return;
    const coverArt = bestCoverByTitleKey.get(titleKey) || '';
    files.forEach((f, idx) => {
      if (!isFullBandMasterAudioUrl(f.publicUrl, false)) return;
      const parsed = parseVaultFilenameMetadata(f.name);
      const bandMeta = bandByNormName.get(normalizeCatalogTitleKey(parsed.band));
      candidateTracks.push({
        id: `vault-folder::${titleKey}::${idx}`,
        title: parsed.title,
        bandId: bandMeta?.id || ensureUUID(parsed.band),
        bandName: bandMeta?.name || parsed.band,
        releaseTitle: folderName,
        releaseId: '',
        genreKey: bandMeta?.genre || 'Underground Metal',
        artworkUrl: coverArt || bandMeta?.avatarUrl || '',
        audioUrl: f.publicUrl,
        durationSec: 210,
        verified: true,
        bandcampUrl: bandMeta?.bandcampUrl && /^https?:\/\//i.test(bandMeta.bandcampUrl) ? bandMeta.bandcampUrl : undefined,
        stripeEnabled: Boolean(bandMeta?.stripeEnabled),
      });
    });
  });

  vaultRootFiles.forEach((f, idx) => {
    if (!isFullBandMasterAudioUrl(f.publicUrl, false)) return;
    const parsed = parseVaultFilenameMetadata(f.name);
    const bandMeta = bandByNormName.get(normalizeCatalogTitleKey(parsed.band));
    candidateTracks.push({
      id: `vault-root::${idx}::${f.name}`,
      title: parsed.title,
      bandId: bandMeta?.id || ensureUUID(parsed.band),
      bandName: bandMeta?.name || parsed.band,
      releaseTitle: `${bandMeta?.name || parsed.band} Master Single`,
      releaseId: '',
      genreKey: bandMeta?.genre || 'Brutal Death Metal',
      artworkUrl: bandMeta?.avatarUrl || '',
      audioUrl: f.publicUrl,
      durationSec: 210,
      verified: true,
      bandcampUrl: bandMeta?.bandcampUrl && /^https?:\/\//i.test(bandMeta.bandcampUrl) ? bandMeta.bandcampUrl : undefined,
      stripeEnabled: Boolean(bandMeta?.stripeEnabled),
    });
  });

  // 4. Deduplicate by audioUrl AND by normalized (title + band + release), preferring richer commerce/release metadata
  const dedupByKey = new Map<string, NexusRadioTrack>();
  const seenAudioUrls = new Set<string>();

  for (const track of candidateTracks) {
    if (!track.title || !isFullBandMasterAudioUrl(track.audioUrl, false)) continue;
    const urlKey = track.audioUrl.trim().toLowerCase();
    const semanticKey = `${normalizeCatalogTitleKey(track.title)}::${normalizeCatalogTitleKey(track.bandName)}::${normalizeCatalogTitleKey(track.releaseTitle)}`;

    const existing = dedupByKey.get(semanticKey);
    if (!existing) {
      if (seenAudioUrls.has(urlKey)) continue;
      seenAudioUrls.add(urlKey);
      dedupByKey.set(semanticKey, track);
      continue;
    }

    // Score richness so release-linked / priced / cover-equipped entries win over bare vault stubs
    const score = (t: NexusRadioTrack) =>
      (t.releaseId ? 4 : 0) +
      (t.price && t.price > 0 ? 3 : 0) +
      (t.bandcampUrl ? 2 : 0) +
      (t.artworkUrl ? 2 : 0) +
      (t.verified ? 1 : 0);

    if (score(track) > score(existing)) {
      dedupByKey.set(semanticKey, {
        ...track,
        artworkUrl: track.artworkUrl || existing.artworkUrl,
        bandcampUrl: track.bandcampUrl || existing.bandcampUrl,
        price: track.price ?? existing.price,
        purchasableFormats: track.purchasableFormats?.length ? track.purchasableFormats : existing.purchasableFormats,
      });
    }
  }

  const tracks = Array.from(dedupByKey.values());
  const verifiedBandIds = new Set<string>();
  bandMap.forEach((b) => {
    if (b.isVerified) verifiedBandIds.add(b.id);
  });
  tracks.forEach((t) => {
    if (t.verified && t.bandId) verifiedBandIds.add(t.bandId);
  });

  return {
    tracks,
    verifiedBandCount: verifiedBandIds.size,
    bandMap,
  };
}

/**
 * Fetches live full band-uploaded masters from Supabase (`releases`, `music_tracks`,
 * `bands`, and `audio-vault/masters` storage) for Nexus Radio & Social Feed reuse.
 */
export async function fetchLiveNexusRadioCatalog(options?: {
  forceRefresh?: boolean;
}): Promise<NexusRadioCatalogResult> {
  if (options?.forceRefresh) {
    clearNexusRadioCatalogCache();
  }

  const client = getSupabase() || singletonSupabase;

  const [releasesResp, bandsResp, musicTracksResp, vaultScan] = await Promise.all([
    client
      ? Promise.resolve(
          client
            .from('releases')
            .select(RELEASE_LIST_CORE_COLUMNS)
            .order('created_at', { ascending: false })
            .limit(500)
        )
          .then(async (res: any) => {
            if (!res?.error && Array.isArray(res?.data) && res.data.length > 0) {
              return res.data;
            }
            return await fetchReleasesFromDatabase().catch(() => []);
          })
          .catch(() => fetchReleasesFromDatabase().catch(() => []))
      : fetchReleasesFromDatabase().catch(() => []),
    client
      ? Promise.resolve(
          client
            .from('bands')
            .select('id, band_name, micro_genres, logo_url, cover_url, bandcamp, stripe_charges_enabled, is_verified')
            .limit(300)
        )
          .then((res: any) => (res?.error ? [] : res?.data || []))
          .catch(() => [])
      : Promise.resolve([]),
    client
      ? Promise.resolve(
          client
            .from('music_tracks')
            .select('*')
            .eq('track_visibility', true)
            .order('created_at', { ascending: false })
            .limit(200)
        )
          .then((res: any) => (res?.error ? [] : res?.data || []))
          .catch(() => [])
      : Promise.resolve([]),
    scanAudioVaultMasters(client),
  ]);

  return buildNexusRadioCatalog({
    releases: releasesResp,
    musicTracks: musicTracksResp,
    bands: bandsResp,
    vaultFolderMap: vaultScan.folderMap,
    vaultRootFiles: vaultScan.rootFiles,
    supabaseClient: client,
  });
}
