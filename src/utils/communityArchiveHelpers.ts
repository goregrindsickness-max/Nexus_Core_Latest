import type { CommunityBandRecord, DiscographyRelease, LineupMember } from '../lib/communityBands';
import { getOfflineQueue, getQuarantinedOfflineQueue } from '../services/offlineSyncService';
import { resolvePublicBandData } from '../services/bandEnrichmentService';

export const COMMUNITY_BAND_DRAFT_KEY = 'nexus_community_band_new_draft_v1';

export type BandActivityStatus = 'active' | 'split-up' | 'on-hold' | 'unknown';

export interface CommunityBandDraft {
  name: string;
  genre: string;
  microGenres: string[];
  foundedYear: string;
  bandStatus: BandActivityStatus;
  city: string;
  stateProvince: string;
  country: string;
  recordLabel: string;
  bio: string;
  avatarUrl: string;
  coverUrl: string;
  spotifyUrl: string;
  bandcampUrl: string;
  metalArchivesUrl: string;
  youtubeUrl: string;
  lineup: LineupMember[];
  albums: DiscographyRelease[];
  savedAt: string;
}

export interface DuplicateBandMatch {
  band: CommunityBandRecord;
  score: number;
  reason: 'Exact match' | 'Same name & country' | 'Similar name';
}

export interface ParsedBandSourceUrl {
  source: 'metal-archives' | 'bandcamp';
  normalizedUrl: string;
  extractedName: string;
  metalArchivesUrl?: string;
  bandcampUrl?: string;
}

export interface UrlPrefillMetadata {
  source: 'metal-archives' | 'bandcamp';
  name?: string;
  genre?: string;
  microGenres?: string[];
  foundedYear?: string;
  bandStatus?: BandActivityStatus;
  city?: string;
  stateProvince?: string;
  country?: string;
  recordLabel?: string;
  bio?: string;
  metalArchivesUrl?: string;
  bandcampUrl?: string;
  spotifyUrl?: string;
  youtubeUrl?: string;
}

export function normalizeBandNameForMatch(raw: string): string {
  return String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/^the\s+/i, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function diceCoefficient(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 1;
  if (a.length < 2 || b.length < 2) return 0;

  const bigrams = new Map<string, number>();
  for (let i = 0; i < a.length - 1; i++) {
    const gram = a.slice(i, i + 2);
    bigrams.set(gram, (bigrams.get(gram) || 0) + 1);
  }

  let intersection = 0;
  for (let i = 0; i < b.length - 1; i++) {
    const gram = b.slice(i, i + 2);
    const count = bigrams.get(gram) || 0;
    if (count > 0) {
      bigrams.set(gram, count - 1);
      intersection++;
    }
  }

  return (2 * intersection) / (a.length - 1 + (b.length - 1));
}

export function findSimilarCommunityBands(
  inputName: string,
  inputCountry: string,
  bands: CommunityBandRecord[],
  excludeBandId?: string | null
): DuplicateBandMatch[] {
  const normInput = normalizeBandNameForMatch(inputName);
  if (normInput.length < 2) return [];

  const normCountry = String(inputCountry || '').trim().toLowerCase();
  const matches: DuplicateBandMatch[] = [];

  for (const band of bands) {
    if (excludeBandId && band.id && String(band.id) === String(excludeBandId)) {
      continue;
    }

    const candidateName = band.name || (band as any).band_name || '';
    const normCandidate = normalizeBandNameForMatch(candidateName);
    if (!normCandidate) continue;

    const candidateCountry = String(band.country || '').trim().toLowerCase();
    const sameCountry = Boolean(normCountry && candidateCountry && normCountry === candidateCountry);

    if (normCandidate === normInput) {
      matches.push({
        band,
        score: sameCountry ? 1.05 : 1.0,
        reason: sameCountry ? 'Same name & country' : 'Exact match',
      });
      continue;
    }

    const isSubstring =
      normInput.length >= 4 &&
      normCandidate.length >= 4 &&
      (normCandidate.includes(normInput) || normInput.includes(normCandidate));

    const similarity = diceCoefficient(normInput, normCandidate);
    if (isSubstring || similarity >= 0.74) {
      const score = Math.max(similarity, isSubstring ? 0.8 : 0) + (sameCountry ? 0.08 : 0);
      matches.push({
        band,
        score,
        reason: 'Similar name',
      });
    }
  }

  return matches.sort((a, b) => b.score - a.score).slice(0, 3);
}

export function hasMeaningfulDraftContent(draft: Partial<CommunityBandDraft> | null | undefined): boolean {
  if (!draft) return false;
  const cleanBio = String(draft.bio || '').trim();
  const hasRealBio = Boolean(
    cleanBio &&
      cleanBio !== 'Not written yet.' &&
      !cleanBio.startsWith('Community-curated archive')
  );
  return Boolean(
    String(draft.name || '').trim() ||
      hasRealBio ||
      String(draft.city || '').trim() ||
      String(draft.recordLabel || '').trim() ||
      String(draft.metalArchivesUrl || '').trim() ||
      String(draft.bandcampUrl || '').trim() ||
      String(draft.spotifyUrl || '').trim() ||
      String(draft.youtubeUrl || '').trim() ||
      (Array.isArray(draft.lineup) && draft.lineup.length > 0) ||
      (Array.isArray(draft.albums) && draft.albums.length > 0)
  );
}

export function loadCommunityBandDraft(): CommunityBandDraft | null {
  try {
    const raw = localStorage.getItem(COMMUNITY_BAND_DRAFT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CommunityBandDraft;
    if (!hasMeaningfulDraftContent(parsed)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function saveCommunityBandDraft(draft: CommunityBandDraft): boolean {
  if (!hasMeaningfulDraftContent(draft)) {
    clearCommunityBandDraft();
    return false;
  }
  try {
    const safeDraft: CommunityBandDraft = {
      ...draft,
      // Avoid blowing localStorage quota with giant inline base64 uploads
      avatarUrl: draft.avatarUrl.startsWith('data:') && draft.avatarUrl.length > 150_000 ? '' : draft.avatarUrl,
      coverUrl: draft.coverUrl.startsWith('data:') && draft.coverUrl.length > 150_000 ? '' : draft.coverUrl,
      savedAt: draft.savedAt || new Date().toISOString(),
    };
    localStorage.setItem(COMMUNITY_BAND_DRAFT_KEY, JSON.stringify(safeDraft));
    return true;
  } catch {
    return false;
  }
}

export function clearCommunityBandDraft(): void {
  try {
    localStorage.removeItem(COMMUNITY_BAND_DRAFT_KEY);
  } catch {
    // ignore storage errors
  }
}

export function getPendingSyncBandTokens(): Set<string> {
  const tokens = new Set<string>();
  const combined = [...getOfflineQueue(), ...getQuarantinedOfflineQueue()];

  for (const item of combined) {
    const table = String(item.table || '').toLowerCase();
    if (table !== 'bands' && table !== 'releases') continue;

    const payload = item.payload || {};
    const candidates = [
      table === 'bands' ? payload.id : payload.band_id,
      payload.band_id,
      table === 'bands' ? payload.name : undefined,
      table === 'bands' ? payload.band_name : undefined,
      ...(Array.isArray(item.eqFilters)
        ? item.eqFilters
            .filter((f) => f.column === 'id' || f.column === 'band_id')
            .map((f) => f.value)
        : []),
    ];

    for (const val of candidates) {
      if (typeof val === 'string' && val.trim()) {
        tokens.add(val.trim().toLowerCase());
      }
    }
  }

  return tokens;
}

export function isBandPendingOfflineSync(
  band: Pick<CommunityBandRecord, 'id' | 'name'> & { band_name?: string },
  pendingTokens: Set<string>
): boolean {
  if (pendingTokens.size === 0) return false;
  const idKey = String(band.id || '').trim().toLowerCase();
  const nameKey = String(band.name || band.band_name || '').trim().toLowerCase();
  return Boolean((idKey && pendingTokens.has(idKey)) || (nameKey && pendingTokens.has(nameKey)));
}

function titleCaseSlug(slug: string): string {
  const cleaned = decodeURIComponent(slug)
    .replace(/[_+-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return '';
  return cleaned
    .split(' ')
    .map((word) => (word.length > 0 ? word[0].toUpperCase() + word.slice(1) : ''))
    .join(' ');
}

export function parseBandSourceUrl(rawUrl: string): ParsedBandSourceUrl | null {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return null;

  const withProtocol = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let parsed: URL;
  try {
    parsed = new URL(withProtocol);
  } catch {
    return null;
  }

  const host = parsed.hostname.toLowerCase();

  // Metal-Archives: https://www.metal-archives.com/bands/Dying_Fetus/75
  if (host.includes('metal-archives.com')) {
    const match = parsed.pathname.match(/\/bands\/([^/]+)/i);
    const extractedName = match?.[1] ? titleCaseSlug(match[1]) : '';
    if (!extractedName) return null;
    return {
      source: 'metal-archives',
      normalizedUrl: parsed.toString(),
      extractedName,
      metalArchivesUrl: parsed.toString(),
    };
  }

  // Bandcamp: https://gorguts.bandcamp.com or https://dyingfetus.bandcamp.com/album/...
  if (host.endsWith('.bandcamp.com')) {
    const sub = host.replace(/\.bandcamp\.com$/, '').split('.').pop() || '';
    if (!sub || sub === 'www' || sub === 'daily' || sub === 'bandcamp') return null;
    const extractedName = titleCaseSlug(sub);
    if (!extractedName) return null;
    const baseUrl = `https://${sub}.bandcamp.com`;
    return {
      source: 'bandcamp',
      normalizedUrl: baseUrl,
      extractedName,
      bandcampUrl: baseUrl,
    };
  }

  return null;
}

export function buildOfflineUrlPrefill(rawUrl: string): UrlPrefillMetadata | null {
  const parsed = parseBandSourceUrl(rawUrl);
  if (!parsed) return null;

  const known = resolvePublicBandData(parsed.extractedName);
  const rawStatus = String((known as any)?.status || '').toLowerCase();
  const normalizedStatus: BandActivityStatus | undefined =
    rawStatus.includes('split')
      ? 'split-up'
      : rawStatus.includes('hold') || rawStatus.includes('hiatus')
      ? 'on-hold'
      : rawStatus.includes('active')
      ? 'active'
      : undefined;

  return {
    source: parsed.source,
    name: parsed.extractedName,
    genre: known?.genre || undefined,
    microGenres: Array.isArray(known?.micro_genres) && known.micro_genres.length > 0 ? known.micro_genres : undefined,
    foundedYear: known?.founded_year ? String(known.founded_year) : undefined,
    bandStatus: normalizedStatus,
    city: known?.city || undefined,
    stateProvince: known?.state_province || undefined,
    country: known?.country || undefined,
    recordLabel: known?.record_label || known?.label || undefined,
    bio: known?.bio || undefined,
    metalArchivesUrl: parsed.metalArchivesUrl || known?.metal_archives_url || undefined,
    bandcampUrl: parsed.bandcampUrl || undefined,
    spotifyUrl: known?.spotify_url || undefined,
    youtubeUrl: known?.youtube_url || undefined,
  };
}
