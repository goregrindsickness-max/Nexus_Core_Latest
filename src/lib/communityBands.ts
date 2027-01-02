// Nexus Band Community & Verification Management
// Manages community archives, name collision checks, verification status, and artist handover forks

import { getSupabase } from '../services/clientService';
import { uploadBase64ToStorage, uploadCommunityBandMedia } from '../services/storageService';
import { executeWithSchemaResilience, ensureUUID, generateUUID } from '../services/schemaResilienceService';
import { sanitizeBandPayload, sanitizeMicroGenres, upsertBandToDatabase } from '../services/bandService';
import { upsertReleasesBatchToDatabase, fetchReleasesFromDatabase } from '../services/releasesService';
import { processOfflineQueue } from '../services/offlineSyncService';
import { syncBandDiscographyToPhysicalAndDigital } from '../services/discographySyncService';
import {
  BAND_DETAIL_COLUMNS,
  RELEASE_LIST_COLUMNS,
  cachedSupabaseQuery,
  invalidateSupabaseQueryCache,
} from './supabaseQueryCache';

import { applyClaimedUserToLineup } from '../utils/bandClaimUtils';
import {
  getReleaseCollaboratorBandIds,
  getReleaseSplitShares,
  releaseIncludesBand,
} from '../utils/splitReleaseUtils';
import { useCommunityBandsStore } from '../store/useCommunityBandsStore';

export type BandVerificationStatus =
  | 'unclaimed'
  | 'pending_verification'
  | 'verified'
  | 'rejected'
  | 'community_archive'
  | 'claim_pending'
  | 'verified_official';

export interface LineupMember {
  id?: string;
  name: string;
  role: string;
  status?: 'active' | 'past' | 'touring';
  years?: string;
  avatar_url?: string;
  user_id?: string | null;
  claimed_by_user_id?: string | null;
  stage_name?: string | null;
  alias?: string | null;
  claimed_at?: string | null;
}

export interface DiscographyTrack {
  number?: number;
  title: string;
  duration?: string;
  stream_url?: string;
  previewUrl?: string;
  lyrics?: string;
}

export interface DiscographyRelease {
  id?: string;
  title: string;
  year: string;
  release_date?: string;
  releaseDate?: string;
  release_year?: string;
  type: 'album' | 'ep' | 'single' | 'demo' | string;
  image_url?: string;
  cover_url?: string;
  cover_image?: string;
  coverUrl?: string;
  coverImage?: string;
  image?: string;
  cover?: string;
  artwork?: string;
  imageUrl?: string;
  release_info?: string;
  catalog_id?: string;
  label?: string;
  tracks?: DiscographyTrack[];
}

export interface CommunityBandRecord {
  id: string;
  name: string;
  band_name?: string;
  genre: string;
  subgenres?: string[];
  micro_genres?: string[];
  founded_year?: string;
  city?: string;
  country?: string;
  state?: string;
  state_province?: string;
  record_label?: string;
  label_id?: string | null;
  label?: string;
  label_name?: string;
  bio?: string;
  description?: string;
  avatar_url?: string;
  logo_url?: string;
  image_url?: string;
  logo?: string;
  cover_url?: string;
  banner_url?: string;
  avatar?: string;
  image?: string;
  profile?: {
    avatar_url?: string;
    banner_url?: string;
    cover_url?: string;
  };
  spotify?: string;
  spotify_url?: string;
  bandcamp?: string;
  bandcamp_url?: string;
  metal_archives?: string;
  metal_archives_url?: string;
  youtube_url?: string;
  featured_youtube_url?: string;
  tech_rider_url?: string;
  tech_rider_json?: any;
  tour_vehicle?: string;
  lineup?: LineupMember[];
  discography?: DiscographyRelease[];
  creator_id?: string;
  owner_id?: string | null;
  curated_by?: string; // Fan curator handle or user ID
  curator_name?: string;
  created_at: string;
  updated_at?: string;
  verification_status: BandVerificationStatus;
  is_verified?: boolean;
  is_seeded?: boolean;
  is_community_archive?: boolean;
  claimed_by_user_id?: string | null;
  claimed_at?: string;
  claim_token?: string | null;
  claim_submitted_at?: string | null;
  claim_metadata?: Record<string, any> | null;
  pending_lineup_claims?: Array<Record<string, any>>;
  followers_count?: number;
  custom_slug?: string;
  slug?: string;
  status?: string;
  is_split_up?: boolean;
  isSplitUp?: boolean;
}

/**
 * Empty client-side fallback so the server-only seed catalog (`server/seeds/seedBandsData.ts`)
 * is never pulled into the frontend JS bundle. Live community bands load from Supabase / backend APIs.
 */
export const INITIAL_COMMUNITY_BANDS: CommunityBandRecord[] = [];
export function isCommunityBandRecord(_idOrName?: string): boolean {
  return false;
}

export const UNOFFICIAL_MOCK_BAND_IDS = new Set<string>([
  'tyler-hansard',
  'tyler hansard',
  'tyler-slamson',
  'tyler slamson',
  'artist',
  'nexus-artist',
  'nexus artist',
  'unnamed-band',
  'unnamed band',
  'underground-label',
  'underground label',
  'band-1',
  '9a9ffdd0-ac8c-4003-8735-7b7d5c354dda',
  'b1',
  'ae93750c-4571-4878-9c35-abba0a83f12e',
  'band_admin',
  'f6e21c88-c08d-402d-b9f6-4bba1d5a9676'
]);

export const UNOFFICIAL_MOCK_BAND_NAMES = new Set<string>([
  'tyler hansard',
  'tyler-hansard',
  'tyler slamson',
  'tyler-slamson',
  'artist',
  'nexus artist',
  'nexus-artist',
  'unnamed band',
  'unnamed-band',
  'underground label',
  'underground-label',
  'band-1',
  'b1',
  'band_admin'
]);

export function isDeletedOrZombieBand(idOrName?: string): boolean {
  if (!idOrName || typeof idOrName !== 'string') return false;
  const clean = idOrName.toLowerCase().trim();
  const cleanAlpha = clean.replace(/[^a-z0-9]/g, '');

  if (UNOFFICIAL_MOCK_BAND_IDS.has(clean)) return true;
  if (UNOFFICIAL_MOCK_BAND_NAMES.has(clean)) return true;
  for (const name of UNOFFICIAL_MOCK_BAND_NAMES) {
    if (cleanAlpha === name.replace(/[^a-z0-9]/g, '')) return true;
  }

  const deletedIds = getDeletedBandIds();
  if (deletedIds.has(clean)) return true;
  return false;
}

const DELETED_RELEASES_STORAGE_KEY = 'nexus_deleted_releases';

export function getDeletedReleaseKeys(): Set<string> {
  try {
    const raw = safeLocalStorage.getItem(DELETED_RELEASES_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return new Set(parsed);
    }
  } catch {}
  return new Set();
}

export function markReleaseDeletedInStorage(releaseId?: string, releaseTitle?: string, bandIdOrName?: string): void {
  try {
    const current = getDeletedReleaseKeys();
    if (releaseId && releaseId.trim()) current.add(releaseId.trim());
    if (releaseTitle && releaseTitle.trim()) {
      const cleanT = releaseTitle.toLowerCase().trim();
      if (bandIdOrName && bandIdOrName.trim()) {
        const cleanB = bandIdOrName.toLowerCase().trim();
        // Scope title-based deletion strictly to this band so other bands sharing a title (e.g. splits) are never hidden.
        current.add(`${cleanB}:::${cleanT}`);
      } else if (!releaseId || !releaseId.trim()) {
        current.add(cleanT);
      }
    }
    safeLocalStorage.setItem(DELETED_RELEASES_STORAGE_KEY, JSON.stringify(Array.from(current)));
  } catch {}
}

export function isDeletedRelease(releaseId?: string, releaseTitle?: string, bandIdOrName?: string): boolean {
  const deletedKeys = getDeletedReleaseKeys();
  if (releaseId && deletedKeys.has(releaseId.trim())) return true;
  if (releaseTitle) {
    const cleanT = releaseTitle.toLowerCase().trim();
    if (bandIdOrName && bandIdOrName.trim()) {
      const cleanB = bandIdOrName.toLowerCase().trim();
      if (deletedKeys.has(`${cleanB}:::${cleanT}`)) return true;
    } else if (deletedKeys.has(cleanT)) {
      return true;
    }
  }
  return false;
}

export const KNOWN_ALBUM_RELEASE_YEARS: Record<string, string> = {
  // Hate Eternal
  'conqueringthethrone': '1999',
  'kingofallkings': '2002',
  'imonarch': '2005',
  'furyflames': '2008',
  'furyandflames': '2008',
  'phoenixamongsttheashes': '2011',
  'infernus': '2015',
  'upondesolatesands': '2018',

  // Deeds of Flesh
  'graduallymelted': '1995',
  'graduallymeltedep': '1995',
  'tradingpieces': '1996',
  'inbreedingtheanthropophagi': '1998',
  'pathoftheweakening': '1999',
  'pathofthetotem': '1999',
  'markofthelegion': '2001',
  'reducedtoashes': '2003',
  'reducedtobegging': '2003',
  'crownofsouls': '2005',
  'ofwhatstocome': '2008',
  'portalstocanaan': '2013',
  'nucleus': '2020',

  // Cannibal Corpse
  'eatenbacktolife': '1990',
  'butcheredatbirth': '1991',
  'tombofthemutilated': '1992',
  'thebleeding': '1994',
  'vile': '1996',
  'galleryofsuicide': '1998',
  'bloodthirst': '1999',
  'goreobsessed': '2002',
  'thewretchedspawn': '2004',
  'kill': '2006',
  'eviscerationplague': '2009',
  'torture': '2012',
  'askeletaldomain': '2014',
  'redbeforeblack': '2017',
  'violenceunimagined': '2021',
  'chaosporrific': '2023',

  // Aeon
  'darkwork': '2001',
  'bleedingthefalse': '2005',
  'risetodominate': '2007',
  'pathoffire': '2010',
  'aeonsblack': '2012',
  'godendshere': '2021',

  // Benediction
  'subconsciousterror': '1990',
  'thegrandleveller': '1991',
  'darkistheseason': '1992',
  'transcendtherubicon': '1993',
  'thegrotesqueasymmetry': '1994',
  'thedreamsyoudread': '1995',
  'grindbastard': '1998',
  'organisedchaos': '2001',
  'killingmusic': '2008',
  'scriptures': '2020',

  // Hypocrisy
  'penetralia': '1992',
  'pleasureofmolestation': '1993',
  'osculumobscenum': '1993',
  'inferiordevoties': '1994',
  'thefourthdimension': '1994',
  'abducted': '1996',
  'maximumabduction': '1997',
  'thefinalchapter': '1997',
  'hypocrisydestroyswacken': '1999',
  'hypocrisy': '1999',
  'intotheabyss': '2000',
  'catch22': '2002',
  'thearrival': '2004',
  'virus': '2005',
  'catch22v2008': '2008',
  'atasteofextremedivinity': '2009',
  'worship': '2021',

  // Birdflesh
  'borntodecide': '2002',
  'aliveautopsy': '2004',
  'nightoftheultimatemosh': '2008',
  'satansgoats': '2018',
  'extremesicknessfirstclass': '2023',

  // Scour
  'grey': '2016',
  'greyep': '2016',
  'red': '2017',
  'redep': '2017',
  'black': '2020',
  'blackep': '2020',
  'gold': '2024',

  // Squash Bowels
  'somethingcanbechanged': '1997',
  'tenebris': '1999',
  'themassdead': '2002',
  'nomercy': '2004',
  'lovesongs': '2005',
  'grindvirus': '2009',
  'grindcoholics': '2013',

  // Lust of Decay
  'infestingtheexhumed': '2002',
  'kingdomofcorpses': '2004',
  'entombedinsewage': '2008',
  'puritythroughdismemberment': '2014',

  // Abnormality
  'contaminatingthemicrocosm': '2010',
  'mechanismsofomniscience': '2016',
  'sociopathicconstructs': '2019',

  // Extermination Dismemberment
  'butcherbasement': '2010',
  'serialurbicide': '2013',
  'protonemesis': '2021',
  'protonemesissingle': '2021',
  'dehumanizationprotocol': '2023',
  'enslaverofthecontinents': '2024',
  'enslaverofcontinents': '2024',

  // Visceral Disgorge
  'ingestingputridity': '2011',
  'slotheringtheidiots': '2019',

  // Suffocation
  'humanwaste': '1991',
  'effigyoftheforgotten': '1991',
  'breedingthespawn': '1993',
  'piercedfromwithin': '1995',
  'despisethesun': '1998',
  'soulstodeny': '2004',
  'suffocation': '2006',
  'bloodoath': '2009',
  'pinnacleofbedlam': '2013',
  'ofthedarklight': '2017',
  'hymnsfromtheapocrypha': '2023',

  // Dying Fetus
  'purificationthroughviolence': '1996',
  'killingonadrenaline': '1998',
  'destroytheopposition': '2000',
  'stopatnothing': '2003',
  'warofattrition': '2007',
  'reignsupreme': '2012',
  'wrongonetofuckwith': '2017',
  'makethembegfordeath': '2023',

  // Devourment
  'molestingthedecapitated': '1999',
  '138': '2000',
  'butchertheweak': '2005',
  'unleashthecarnivore': '2009',
  'conceivedinsewage': '2013',
  'obscenemajesty': '2019',

  // Carcass
  'reekofputrefaction': '1988',
  'symphoniesofsickness': '1989',
  'necroticismdescantingtheinsalubrious': '1991',
  'heartwork': '1993',
  'swansong': '1996',
  'surgicalsteel': '2013',
  'tornarteries': '2021',

  // Exhumed
  'goremetal': '1998',
  'anatomyisdestiny': '2003',
  'garbagedayregurgitated': '2005',
  'allgutsnoglory': '2011',
  'necrocracy': '2013',
  'deathrevenge': '2017',
  'tothedead': '2022',

  // Gorgasm
  'bleedingprofusely': '2001',
  'masticatetodominate': '2003',
  'destinedtoviolate': '2014',

  // Brodequin
  'instrumentsoftorture': '2000',
  'festivalofdeath': '2001',
  'methodsofexecution': '2004',
  'harbingerofwoe': '2024',

  // Defeated Sanity
  'preludetotheapocalypse': '2004',
  'psalmofthemorbid': '2007',
  'chapterofaccidents': '2010',
  'passagesintodeformity': '2013',
  'disposalofthedead': '2016',
  'thesanguinaryimpetus': '2020',
  'chroniclesoflunacy': '2024'
};

export function resolveAuthenticReleaseYear(r: any): string {
  if (!r) return '';
  const title = (r.title || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const knownYear = KNOWN_ALBUM_RELEASE_YEARS[title];
  if (knownYear) return knownYear;
  
  const rawCandidate = r.year || r.release_date || r.releaseDate || r.release_year || r.date || '';
  const rawStr = String(rawCandidate).trim();
  const yearMatch = rawStr.match(/\b(19\d\d|20[0-2]\d)\b/);
  const extractedYear = yearMatch ? yearMatch[1] : (rawStr.length === 4 ? rawStr : '');

  if (extractedYear && extractedYear !== '2025' && extractedYear !== '2026') return extractedYear;
  return '';
}

export function isValidCoverUrl(url?: string | null): boolean {
  if (!url || typeof url !== 'string') return false;
  const u = url.trim();
  if (!u) return false;
  if (u.includes('m.media-amazon.com') || u.includes('amazon.com/images')) return false;
  if (u.includes('placeholder') || u.includes('unsplash.com')) return false;
  return u.startsWith('http://') || u.startsWith('https://') || u.startsWith('data:image/');
}

export const GORGASM_BAND_ID = 'e50f2943-6d87-41cb-b50f-29436d87a1cb';
export const GORGASM_OFFICIAL_LOGO = 'https://cyjnpuneruonskfzpmqo.supabase.co/storage/v1/object/public/community-bands/5403162d-1947-43aa-b5f6-38a1bd2a1b80/community-avatar_1788396221828_1788396221852.jpg?t=1788396221852';
export const GORGASM_OFFICIAL_LINEUP: LineupMember[] = [
  { id: 'gorg-1', name: 'Damian Leski', role: 'Guitar, Vocals', status: 'active', years: '1994–present' },
  { id: 'gorg-2', name: 'Sasha Chrosciewicz', role: 'Guitar, Vocals', status: 'active', years: '2018–present' },
  { id: 'gorg-3', name: 'John Hull', role: 'Bass, Vocals', status: 'active', years: '2022–present' },
  { id: 'gorg-4', name: 'Tomasz Pilasiewicz', role: 'Drums', status: 'active', years: '2005–2008, 2024–present' }
];

const BROKEN_BAND_IMAGE_FRAGMENTS = [
  'community-avatar_1787807876560',
  'community-avatar_1788041930287',
  'community-avatar_1787891338290',
  'community-avatar_1787857390098',
  'community-avatar_1787625126838',
  'community-avatar_1787803623565',
  'community-avatar_1787864115165',
  'community-avatar_1787866579294',
  'community-avatar_1787869057607'
];

export function isValidBandImageUrl(url?: string | null, allowDataUri = true): boolean {
  if (!url || typeof url !== 'string') return false;
  const u = url.trim();
  if (!u) return false;
  const lower = u.toLowerCase();
  if (lower === 'null' || lower === 'undefined') return false;
  if ((lower.includes('unsplash') || lower.includes('placeholder')) && !lower.includes('public-assets')) return false;
  if (BROKEN_BAND_IMAGE_FRAGMENTS.some(frag => lower.includes(frag))) return false;
  if (u.startsWith('data:image/')) return allowDataUri;
  return u.startsWith('http://') || u.startsWith('https://') || u.startsWith('/assets/');
}

export function pickBestBandImage(...urls: (string | undefined | null)[]): string {
  for (const u of urls) {
    if (isValidBandImageUrl(u)) return (u as string).trim();
  }
  return '';
}

export function resolveCanonicalBandLogo(band: any): string {
  if (!band || typeof band !== 'object') return '';
  return pickBestBandImage(
    band.avatar_url,
    band.logo_url,
    band.image_url,
    band.logo,
    band.profile?.avatar_url,
    band.avatar,
    band.image
  );
}

export function resolveCanonicalBandCover(band: any): string {
  if (!band || typeof band !== 'object') return '';
  return pickBestBandImage(
    band.cover_url,
    band.banner_url,
    band.cover,
    band.banner,
    band.profile?.banner_url,
    band.profile?.cover_url
  );
}

export function isGorgasmBand(bandIdOrName?: string | null, customSlug?: string | null): boolean {
  const idOrName = String(bandIdOrName || '').toLowerCase().trim();
  const slug = String(customSlug || '').toLowerCase().trim();
  return idOrName === 'gorgasm' || idOrName === GORGASM_BAND_ID || slug === 'gorgasm';
}

export function isStaleGorgasmLineup(members?: any[] | null): boolean {
  if (!Array.isArray(members) || members.length === 0) return true;
  return members.some(m => {
    const n = String(m?.name || '').toLowerCase().trim();
    return n === 'anthony voight' || n === 'ryan saylor' || n === 'kyle moeller';
  });
}

export function generateMetalAlbumSvg(title: string, year?: string, bandName?: string): string {
  const cleanTitle = (title || 'Catalog Release').trim();
  const cleanYear = (year || '').trim();
  const cleanBand = (bandName || 'Artist').trim();

  let hash = 0;
  for (let i = 0; i < cleanTitle.length; i++) {
    hash = (hash << 5) - hash + cleanTitle.charCodeAt(i);
    hash |= 0;
  }
  const hues = ['#990000', '#7a001e', '#4a0e4e', '#1a365d', '#744210', '#1a202c'];
  const primaryColor = hues[Math.abs(hash) % hues.length];

  const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='600' height='600' viewBox='0 0 600 600'>
    <defs>
      <linearGradient id='bg' x1='0%' y1='0%' x2='100%' y2='100%'>
        <stop offset='0%' stop-color='${primaryColor}'/>
        <stop offset='60%' stop-color='#09090b'/>
        <stop offset='100%' stop-color='#000000'/>
      </linearGradient>
      <radialGradient id='glow' cx='50%' cy='40%' r='60%'>
        <stop offset='0%' stop-color='${primaryColor}' stop-opacity='0.6'/>
        <stop offset='100%' stop-color='#000000' stop-opacity='0'/>
      </radialGradient>
    </defs>
    <rect width='600' height='600' fill='url(#bg)'/>
    <rect width='600' height='600' fill='url(#glow)'/>
    <circle cx='300' cy='250' r='180' fill='none' stroke='${primaryColor}' stroke-width='2' opacity='0.4'/>
    <circle cx='300' cy='250' r='140' fill='none' stroke='#ffffff' stroke-width='1.5' opacity='0.2'/>
    <path d='M300 80 L340 210 L470 250 L340 290 L300 420 L260 290 L130 250 L260 210 Z' fill='none' stroke='${primaryColor}' stroke-width='2' opacity='0.7'/>
    <text x='300' y='470' text-anchor='middle' fill='#ffffff' font-family='sans-serif' font-weight='900' font-size='32' letter-spacing='2'>${cleanTitle.toUpperCase()}</text>
    <text x='300' y='515' text-anchor='middle' fill='#d4d4d8' font-family='monospace' font-weight='700' font-size='18' letter-spacing='4'>${cleanBand.toUpperCase()}${cleanYear ? ' • ' + cleanYear : ''}</text>
  </svg>`;
  return 'data:image/svg+xml;utf8,' + encodeURIComponent(svg);
}

export function findMasterReleaseCover(title: string, bandIdOrName?: string): string {
  if (!title || typeof title !== 'string') return '';
  const cleanTitle = title.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!cleanTitle) return '';

  let resolvedName = '';
  if (bandIdOrName) {
    const raw = bandIdOrName.trim();
    const matchedBand = INITIAL_COMMUNITY_BANDS.find(s => s.id === raw || (s as any).uuid === raw || (s.name || '').toLowerCase() === raw.toLowerCase() || (s.custom_slug || '') === raw.toLowerCase());
    if (matchedBand) {
      resolvedName = matchedBand.name || (matchedBand as any).band_name || '';
    } else {
      resolvedName = raw;
    }
  }

  const cleanBand = resolvedName ? resolvedName.toLowerCase().replace(/[^a-z0-9]/g, '') : '';
  const isUUID = cleanBand.length > 20 || /^[0-9a-f-]{30,}/i.test(cleanBand);

  for (const seed of INITIAL_COMMUNITY_BANDS) {
    if (!seed || !Array.isArray(seed.discography)) continue;
    const seedBandClean = (seed.name || seed.band_name || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    const seedSlugClean = (seed.custom_slug || '').toLowerCase().replace(/[^a-z0-9]/g, '');

    if (cleanBand && !isUUID && seedBandClean && !seedBandClean.includes(cleanBand) && !cleanBand.includes(seedBandClean) && !seedSlugClean.includes(cleanBand)) {
      continue;
    }

    for (const rel of seed.discography) {
      if (!rel || !rel.title) continue;
      const relTitleClean = rel.title.toLowerCase().replace(/[^a-z0-9]/g, '');
      if (relTitleClean === cleanTitle || (relTitleClean.length > 3 && cleanTitle.length > 3 && (relTitleClean.includes(cleanTitle) || cleanTitle.includes(relTitleClean)))) {
        const cover = rel.cover_url || rel.cover_image || (rel as any).coverUrl || (rel as any).coverImage || (rel as any).image_url;
        if (cover && isValidCoverUrl(cover)) return cover;
      }
    }
  }

  return '';
}

export function extractReleaseCover(r: any, bandIdOrName?: string): string {
  if (!r || typeof r !== 'object') return '';
  const candidateKeys = [
    'cover_url', 'cover_image', 'coverUrl', 'coverImage',
    'image_url', 'image', 'cover', 'artwork', 'imageUrl'
  ];
  for (const k of candidateKeys) {
    if (isValidCoverUrl(r[k])) {
      return String(r[k]).trim();
    }
  }
  if (r.title) {
    const fallback = findMasterReleaseCover(r.title, bandIdOrName);
    if (fallback) return fallback;
    return generateMetalAlbumSvg(r.title, r.year || r.release_date, bandIdOrName);
  }
  return '';
}

export function deduplicateDiscography(releases: DiscographyRelease[], bandIdOrName?: string): DiscographyRelease[] {
  if (!Array.isArray(releases)) return [];
  
  const sorted = [...releases].sort((a, b) => {
    const tracksA = Array.isArray(a.tracks) ? a.tracks.length : 0;
    const tracksB = Array.isArray(b.tracks) ? b.tracks.length : 0;
    if (tracksB !== tracksA) return tracksB - tracksA;
    const coverA = extractReleaseCover(a, bandIdOrName) ? 1 : 0;
    const coverB = extractReleaseCover(b, bandIdOrName) ? 1 : 0;
    return coverB - coverA;
  });

  const seen = new Map<string, DiscographyRelease>();
  
  function getNormKey(title: string, year?: string): string {
    const clean = title.toLowerCase().trim();
    if (clean === 'split' || clean === 'split-ep' || clean === 'split ep' || clean.includes('viral load')) {
      return `split_${year || '2003'}`;
    }
    return clean.replace(/[^a-z0-9]/g, '');
  }

  for (const r of sorted) {
    if (!r || !r.title || String(r.title).trim() === '') continue;
    if (isDeletedRelease(r.id, r.title, bandIdOrName)) continue;
    
    const finalYear = resolveAuthenticReleaseYear(r);
    const normKey = getNormKey(r.title, finalYear || r.year);
    if (!normKey) continue;

    const rTracksCount = Array.isArray(r.tracks) ? r.tracks.length : 0;
    const rCover = extractReleaseCover(r, bandIdOrName);

    if (!seen.has(normKey)) {
      const bestCover = rCover || findMasterReleaseCover(r.title, bandIdOrName) || generateMetalAlbumSvg(r.title, finalYear || r.year, bandIdOrName);
      seen.set(normKey, {
        ...r,
        year: finalYear || r.year,
        release_date: finalYear || (r as any).release_date || (r as any).releaseDate,
        releaseDate: finalYear || (r as any).releaseDate || (r as any).release_date,
        release_year: finalYear || (r as any).release_year || r.year,
        cover_url: bestCover,
        cover_image: bestCover,
        coverUrl: bestCover,
        coverImage: bestCover,
        image_url: bestCover,
        image: bestCover,
        cover: bestCover,
        artwork: bestCover,
        imageUrl: bestCover
      });
    } else {
      const existing = seen.get(normKey)!;
      const existingTracksCount = Array.isArray(existing.tracks) ? existing.tracks.length : 0;
      const existingCover = extractReleaseCover(existing, bandIdOrName);
      const finalCover = rCover || existingCover || findMasterReleaseCover(r.title, bandIdOrName) || findMasterReleaseCover(existing.title, bandIdOrName) || (existing.cover_url && isValidCoverUrl(existing.cover_url) ? existing.cover_url : generateMetalAlbumSvg(r.title, finalYear || r.year, bandIdOrName));
      const isExistingGenericTitle = ['split', 'split-ep', 'split ep'].includes(existing.title.toLowerCase().trim());
      const isNewDescriptiveTitle = !['split', 'split-ep', 'split ep'].includes(r.title.toLowerCase().trim());

      const bestYear = finalYear || resolveAuthenticReleaseYear(existing) || existing.year || r.year;
      const mergedTracks = (rTracksCount > 0 && rTracksCount >= existingTracksCount) ? r.tracks : (existingTracksCount > 0 ? existing.tracks : (r.tracks || []));
      const bestId = (existingTracksCount > 0 && rTracksCount === 0) ? existing.id : (r.id || existing.id);

      seen.set(normKey, {
        ...existing,
        ...r,
        id: bestId,
        year: bestYear,
        release_date: bestYear,
        releaseDate: bestYear,
        release_year: bestYear,
        title: isNewDescriptiveTitle ? r.title : existing.title,
        cover_url: finalCover,
        cover_image: finalCover,
        coverUrl: finalCover,
        coverImage: finalCover,
        image_url: finalCover,
        image: finalCover,
        cover: finalCover,
        artwork: finalCover,
        imageUrl: finalCover,
        tracks: mergedTracks
      });
    }
  }
  return Array.from(seen.values());
}

const WIPED_DISCOGRAPHY_BANDS_KEY = 'nexus_wiped_discography_bands_v1';

export function markDiscographyWiped(bandId?: string, bandName?: string, wiped = true): void {
  try {
    const raw = safeLocalStorage.getItem(WIPED_DISCOGRAPHY_BANDS_KEY);
    const set = new Set<string>(raw ? JSON.parse(raw) : []);
    const cleanId = String(bandId || '').trim().toLowerCase();
    const cleanUUID = cleanId ? ensureUUID(cleanId).toLowerCase() : '';
    const cleanName = String(bandName || '').trim().toLowerCase();
    const keys = [cleanId, cleanUUID, cleanName, cleanName.replace(/[^a-z0-9]/g, '-')].filter(Boolean);
    for (const k of keys) {
      if (wiped) set.add(k);
      else set.delete(k);
    }
    safeLocalStorage.setItem(WIPED_DISCOGRAPHY_BANDS_KEY, JSON.stringify(Array.from(set)));
  } catch {}
}

export function isDiscographyWiped(bandId?: string, bandUUID?: string, bandName?: string): boolean {
  try {
    const raw = safeLocalStorage.getItem(WIPED_DISCOGRAPHY_BANDS_KEY);
    if (!raw) return false;
    const set = new Set<string>(JSON.parse(raw));
    const cleanId = String(bandId || '').trim().toLowerCase();
    const cleanUUID = String(bandUUID || (cleanId ? ensureUUID(cleanId) : '')).trim().toLowerCase();
    const cleanName = String(bandName || '').trim().toLowerCase();
    return Boolean(
      (cleanId && set.has(cleanId)) ||
      (cleanUUID && set.has(cleanUUID)) ||
      (cleanName && (set.has(cleanName) || set.has(cleanName.replace(/[^a-z0-9]/g, '-'))))
    );
  } catch {
    return false;
  }
}

/**
 * Persists a band's discography to dedicated localStorage keys by id, UUID, and normalized name
 * to guarantee that releases are never wiped or lost even during database sync failovers.
 */
export function saveBandDiscographyToCache(bandId: string, bandName: string | undefined, discography: DiscographyRelease[]): void {
  if (!Array.isArray(discography)) return;
  try {
    if (discography.length > 0) {
      markDiscographyWiped(bandId, bandName, false);
    }
    const serialized = JSON.stringify(deduplicateDiscography(discography, bandName || bandId));
    const cleanId = String(bandId || '').trim();
    if (cleanId) {
      safeLocalStorage.setItem(`nexus_core_band_discography_${cleanId}`, serialized);
      safeLocalStorage.setItem(`nexus_core_band_discography_${ensureUUID(cleanId)}`, serialized);
    }
    if (bandName && typeof bandName === 'string') {
      const cleanName = bandName.trim().toLowerCase();
      if (cleanName) {
        safeLocalStorage.setItem(`nexus_core_band_discography_${cleanName}`, serialized);
        safeLocalStorage.setItem(`nexus_core_band_discography_${cleanName.replace(/[^a-z0-9]/g, '-')}`, serialized);
      }
    }
  } catch (e) {
    console.warn('[communityBands] Failed to cache band discography:', e);
  }
}

/**
 * Loads a band's discography from dedicated localStorage cache keys.
 */
export function loadBandDiscographyFromCache(bandId: string, bandName?: string): DiscographyRelease[] {
  try {
    const cleanId = String(bandId || '').trim();
    const cleanName = bandName ? bandName.trim().toLowerCase() : '';
    const keys = [
      cleanId ? `nexus_core_band_discography_${cleanId}` : null,
      cleanId ? `nexus_core_band_discography_${ensureUUID(cleanId)}` : null,
      cleanName ? `nexus_core_band_discography_${cleanName}` : null,
      cleanName ? `nexus_core_band_discography_${cleanName.replace(/[^a-z0-9]/g, '-')}` : null,
    ].filter(Boolean) as string[];

    for (const k of keys) {
      const raw = safeLocalStorage.getItem(k);
      if (raw !== null) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
      }
    }
  } catch {}
  return [];
}

/**
 * Clears a band's cached discography from all dedicated localStorage keys.
 */
export function clearBandDiscographyFromCache(bandId: string, bandName?: string): void {
  try {
    const cleanId = String(bandId || '').trim();
    const cleanName = bandName ? bandName.trim().toLowerCase() : '';
    const keys = [
      cleanId ? `nexus_core_band_discography_${cleanId}` : null,
      cleanId ? `nexus_core_band_discography_${ensureUUID(cleanId)}` : null,
      cleanName ? `nexus_core_band_discography_${cleanName}` : null,
      cleanName ? `nexus_core_band_discography_${cleanName.replace(/[^a-z0-9]/g, '-')}` : null,
    ].filter(Boolean) as string[];

    for (const k of keys) {
      safeLocalStorage.removeItem(k);
    }
  } catch (e) {
    console.warn('[communityBands] Failed to clear band discography from cache:', e);
  }
}

export function parseBandLineup(raw: any): LineupMember[] {
  if (!raw) return [];
  let members: any[] = [];
  if (Array.isArray(raw)) {
    members = raw;
  } else if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed || trimmed === '[]') return [];
    if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
      try {
        const parsed = JSON.parse(trimmed);
        if (Array.isArray(parsed)) {
          members = parsed;
        } else if (parsed && typeof parsed === 'object' && parsed.name) {
          members = [parsed];
        }
      } catch {
        // Fallback to comma-delimited parsing below
      }
    }
    if (members.length === 0 && !trimmed.startsWith('[')) {
      const parts = trimmed.split(/,(?![^()]*\))/).map((s) => s.trim()).filter(Boolean);
      members = parts.map((part, idx) => {
        const match = part.match(/^(.*?)\s*\((.*)\)$/);
        if (match) {
          return {
            id: `mem-${idx}-${match[1].trim().toLowerCase().replace(/[^a-z0-9]/g, '-')}`,
            name: match[1].trim(),
            role: match[2].trim() || 'Musician',
            status: 'active' as const,
            years: 'Present'
          };
        }
        return {
          id: `mem-${idx}-${part.toLowerCase().replace(/[^a-z0-9]/g, '-')}`,
          name: part,
          role: 'Musician',
          status: 'active' as const,
          years: 'Present'
        };
      });
    }
  }

  // Heal previously comma-corrupted entries where a member's role was split across elements e.g.
  // [{ name: "John Gallagher (Lead Guitars", role: "Musician" }, { name: "Vocals)", role: "Musician" }]
  const healedMembers: any[] = [];
  for (let i = 0; i < members.length; i++) {
    const cur = members[i];
    if (!cur) continue;
    if (typeof cur === 'object' && typeof cur.name === 'string') {
      const rawName = cur.name.trim();
      if (rawName.endsWith(')') && !rawName.includes('(')) {
        // Role fragment from a split parenthesis; append to previous member's role if possible
        const extraRole = rawName.replace(/\)+$/, '').trim();
        if (healedMembers.length > 0 && extraRole) {
          const prev = healedMembers[healedMembers.length - 1];
          if (prev && typeof prev.role === 'string') {
            prev.role = prev.role === 'Musician' ? extraRole : `${prev.role}, ${extraRole}`;
          }
        }
        continue;
      }
      if (rawName.includes('(') && !rawName.includes(')')) {
        const [cleanName, openRole] = rawName.split('(');
        let combinedRole = (openRole || '').trim();
        // Check if next item is the closing paren fragment
        const next = members[i + 1];
        if (next && typeof next === 'object' && typeof next.name === 'string' && next.name.trim().endsWith(')') && !next.name.includes('(')) {
          const nextRole = next.name.trim().replace(/\)+$/, '').trim();
          if (nextRole) combinedRole = combinedRole ? `${combinedRole}, ${nextRole}` : nextRole;
          i++; // skip fragment
        } else if (cur.role && cur.role !== 'Musician' && !combinedRole.toLowerCase().includes(String(cur.role).toLowerCase())) {
          combinedRole = combinedRole ? `${combinedRole}, ${cur.role}` : String(cur.role);
        }
        healedMembers.push({
          ...cur,
          name: cleanName.trim(),
          role: combinedRole || cur.role || 'Musician'
        });
        continue;
      }
    }
    healedMembers.push(cur);
  }

  const normalized = healedMembers
    .filter(Boolean)
    .map((m, idx) => {
      if (typeof m === 'string') {
        const trimmedStr = m.trim();
        if (!trimmedStr) return null;
        const match = trimmedStr.match(/^(.*?)\s*\((.*)\)$/);
        if (match) {
          return {
            id: `mem-${idx}-${match[1].trim().toLowerCase().replace(/[^a-z0-9]/g, '-')}`,
            name: match[1].trim(),
            role: match[2].trim() || 'Musician',
            status: 'active',
            years: 'Present'
          } as LineupMember;
        }
        return { id: `mem-${idx}`, name: trimmedStr, role: 'Musician', status: 'active', years: 'Present' } as LineupMember;
      }
      if (typeof m === 'object' && typeof m.name === 'string' && m.name.trim()) {
        let cleanName = m.name.trim();
        let cleanRole = (typeof m.role === 'string' && m.role.trim()) ? m.role.trim() : 'Musician';
        const inlineMatch = cleanName.match(/^(.*?)\s*\((.*)\)$/);
        if (inlineMatch && (cleanRole === 'Musician' || !cleanRole)) {
          cleanName = inlineMatch[1].trim();
          cleanRole = inlineMatch[2].trim() || 'Musician';
        }
        return {
          ...m,
          name: cleanName,
          role: cleanRole,
          status: m.status || 'active',
          years: (typeof m.years === 'string' && m.years.trim()) ? m.years.trim() : 'Present'
        } as LineupMember;
      }
      return null;
    })
    .filter((m): m is LineupMember => m !== null);

  return deduplicateLineup(normalized);
}

export function deduplicateLineup(members: LineupMember[]): LineupMember[] {
  if (!Array.isArray(members)) return [];
  const seen = new Map<string, LineupMember>();
  for (const m of members) {
    if (!m || !m.name) continue;
    const trimmedName = m.name.trim();
    if (trimmedName.endsWith(')') && !trimmedName.includes('(')) continue;
    const normName = trimmedName.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (!normName) continue;

    // Blacklist generic role-only placeholders or legacy mock members
    if (
      normName === 'smogen' ||
      normName === 'smgen' ||
      normName === 'barra' ||
      (normName === 'elis' && !trimmedName.toLowerCase().includes('edin')) ||
      normName === 'lead' ||
      normName === 'member' ||
      normName === 'vocals' ||
      normName === 'guitars' ||
      normName === 'drums' ||
      normName === 'bass'
    ) {
      continue;
    }

    if (!seen.has(normName)) {
      seen.set(normName, m);
    } else {
      const existing = seen.get(normName)!;
      if (existing.status === 'past' && m.status === 'active') {
        seen.set(normName, m);
      } else if (existing.role === 'Musician' && m.role && m.role !== 'Musician') {
        seen.set(normName, m);
      }
    }
  }
  return Array.from(seen.values());
}

function isLineupIntentionallyCleared(bandId?: string, bandUUID?: string, cleanBandName?: string): boolean {
  return Boolean(
    (bandId && safeLocalStorage.getItem(`nexus_core_band_lineup_cleared_${bandId}`) === 'true') ||
    (bandUUID && safeLocalStorage.getItem(`nexus_core_band_lineup_cleared_${bandUUID}`) === 'true') ||
    (cleanBandName && safeLocalStorage.getItem(`nexus_core_band_lineup_cleared_${cleanBandName}`) === 'true')
  );
}

const safeLocalStorage = {
  getItem: (key: string): string | null => {
    try {
      if (typeof window !== 'undefined' && window?.localStorage) {
        return window.localStorage.getItem(key);
      }
      if (typeof localStorage !== 'undefined') {
        return localStorage.getItem(key);
      }
    } catch {}
    return null;
  },
  setItem: (key: string, val: string): void => {
    try {
      if (typeof window !== 'undefined' && window?.localStorage) {
        window.localStorage.setItem(key, val);
        return;
      }
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(key, val);
      }
    } catch {}
  },
  removeItem: (key: string): void => {
    try {
      if (typeof window !== 'undefined' && window?.localStorage) {
        window.localStorage.removeItem(key);
        return;
      }
      if (typeof localStorage !== 'undefined') {
        localStorage.removeItem(key);
      }
    } catch {}
  }
};

export function purgeDeletedAndZombieBands(): void {
  try {
    markBandDeletedInStorage('tyler-hansard', 'tyler hansard');
    markBandDeletedInStorage('tyler-slamson', 'tyler slamson');
    markBandDeletedInStorage('9a9ffdd0-ac8c-4003-8735-7b7d5c354dda', 'artist');
    markBandDeletedInStorage('band-1', 'artist');
    markBandDeletedInStorage('artist', 'artist');
    markBandDeletedInStorage('nexus-artist', 'nexus artist');

    // Strictly client-side filtering — never silently delete rows from Supabase on boot or discovery fetch.
    // Explicitly mark false placeholder releases as deleted
    markReleaseDeletedInStorage('rel-ed-fake-1', 'Butcher Triple Act', 'extermination dismemberment');
    markReleaseDeletedInStorage('rel-ed-fake-2', 'Serial Violence', 'extermination dismemberment');
    markReleaseDeletedInStorage('rel-ed-fake-3', 'Agony Selection', 'extermination dismemberment');
    markReleaseDeletedInStorage('rel-ed-fake-4', 'Omnivore', 'extermination dismemberment');
    markReleaseDeletedInStorage('rel-ve-1', 'Degradation of Humanity', 'virulent excision');
    markReleaseDeletedInStorage('rel-ve-2', 'The Excision of Reality', 'virulent excision');
    markReleaseDeletedInStorage('rel-ve-split-2022', 'Acts of Sadistic Cruelty: 4 Way Split', 'virulent excision');
    markReleaseDeletedInStorage('rel-ve-ep-2020', 'Drug-Induced Psychosis', 'virulent excision');
    markReleaseDeletedInStorage('rel-cord-2', 'The Abyss EP', 'cordyceps');
    markReleaseDeletedInStorage('rel-stab-fake', 'Extirpated Mortal Remains', 'stabbing');
    markReleaseDeletedInStorage('rel-cran-1', 'Pure Unadulterated Gore', 'cranial impalement');
    markReleaseDeletedInStorage('rel-desp-1', 'Godless', 'despondency');
    markReleaseDeletedInStorage('rel-desp-2', 'Excruciating Veneration of Morbid Disciple', 'despondency');
    markReleaseDeletedInStorage('rel-btk-1', 'Omnipotent Extermination', 'between the killings');
    markReleaseDeletedInStorage('rel-ha-1', 'The Human Experiment', 'human artifacts');
    markReleaseDeletedInStorage('rel-inc-1', 'Anatomy of Usurpation', 'incinerate');
    markReleaseDeletedInStorage('rel-inc-2', 'Sacrilegious Devivification', 'incinerate');
    markReleaseDeletedInStorage('rel-liv-2', 'Fetish for the Flippant', 'lividity');
    markReleaseDeletedInStorage('rel-liv-3', "'Til Only the Bones Are Left", 'lividity');
    markReleaseDeletedInStorage('rel-mt-1', 'Resuscitating the Swarm', 'mortal decay');
    markReleaseDeletedInStorage('rel-mt-2', 'Cleaver Retribution', 'mortal decay');
    markReleaseDeletedInStorage('rel-mt-3', 'Eradication Serpent', 'mortal decay');
    markReleaseDeletedInStorage('rel-ngb-2', 'Human Fleshmonger', 'necroticgorebeast');
    markReleaseDeletedInStorage('rel-pf-1', 'Slamaholics Vol. 1', 'peelingflesh');
    markReleaseDeletedInStorage('rel-pp-3', 'Revel in Suffering', 'putrid pile');
    markReleaseDeletedInStorage('2b6d0a99-67bc-4d96-9c86-b27204130a48', 'Gradually Melted (Re-Issue) - EP', 'deeds of flesh');

    // Ensure legitimate releases for featured community bands are never blacklisted locally
    try {
      const deletedReleases = getDeletedReleaseKeys();
      let releaseBlacklistChanged = false;
      for (const key of Array.from(deletedReleases)) {
        const k = key.toLowerCase();
        // Skip duplicate re-issues from whitelist
        if (k.includes('re-issue') || k.includes('reissue') || k === '2b6d0a99-67bc-4d96-9c86-b27204130a48') {
          continue;
        }
        // Self-heal any legacy unscoped 'acts of sadistic cruelty' entries written before band-scoping
        if (!k.includes(':::') && k.includes('acts of sadistic cruelty')) {
          deletedReleases.delete(key);
          releaseBlacklistChanged = true;
          continue;
        }
        if (
          k.includes('birdflesh') ||
          k.includes('cannibal') ||
          k.includes('hate eternal') ||
          k.includes('scour') ||
          k.includes('squash') ||
          k.includes('borntodecide') ||
          k.includes('satansgoats') ||
          k.includes('grindvirus') ||
          k.includes('grey') ||
          k.includes('red') ||
          k.includes('black') ||
          k.includes('gold') ||
          k.includes('protonemesis') ||
          k.includes('enslaver') ||
          k.includes('serial urbicide') ||
          k.includes('butcher basement') ||
          k.includes('dehumanization protocol') ||
          k.includes('deeds of flesh') ||
          k.includes('trading pieces') ||
          k.includes('inbreeding the anthropophagi') ||
          k.includes('path of the weakening') ||
          k.includes('mark of the legion') ||
          k.includes('reduced to ashes') ||
          k.includes('crown of souls') ||
          k.includes('of what\'s to come') ||
          k.includes('portals to canaan') ||
          k.includes('nucleus') ||
          k.includes('kill everything') ||
          k === 'a44f57e0-1a10-4039-b440-d727b47d9522' ||
          (k.includes('gradually melted') && !k.includes('re-issue'))
        ) {
          deletedReleases.delete(key);
          releaseBlacklistChanged = true;
        }
      }
      if (releaseBlacklistChanged) {
        safeLocalStorage.setItem(DELETED_RELEASES_STORAGE_KEY, JSON.stringify(Array.from(deletedReleases)));
      }
    } catch (_) {}

    // Ensure protected community bands are never blacklisted locally in DELETED_STORAGE_KEY
    try {
      const deletedBands = getDeletedBandIds();
      let bandBlacklistChanged = false;
      for (const id of Array.from(deletedBands)) {
        const clean = id.toLowerCase().trim();
        if (PROTECTED_COMMUNITY_BANDS.has(clean) || INITIAL_COMMUNITY_BANDS.some(b => b.id === id || ensureUUID(b.id) === id || (b.name || '').toLowerCase().trim() === clean || (b.custom_slug || '').toLowerCase().trim() === clean)) {
          deletedBands.delete(id);
          bandBlacklistChanged = true;
        }
      }
      if (bandBlacklistChanged) {
        safeLocalStorage.setItem(DELETED_STORAGE_KEY, JSON.stringify(Array.from(deletedBands)));
      }
    } catch (_) {}

    const discKeys = [
      'nexus_core_band_discography_cbddb810-259b-4230-9968-3d402dfdb872',
      'nexus_core_band_discography_virulent-excision',
      'nexus_core_band_discography_virulent excision',
      'nexus_core_band_discography_stabbing',
      'nexus_core_band_discography_necroticgorebeast',
      'nexus_core_band_discography_peelingflesh',
      'nexus_core_band_discography_putrid-pile',
      'nexus_core_band_discography_putrid pile',
      'nexus_core_band_discography_extermination-dismemberment',
      'nexus_core_band_discography_extermination dismemberment',
      'nexus_core_band_discography_extermination-dismemberment-official-uuid',
      'nexus_core_band_discography_deeds of flesh',
      'nexus_core_band_discography_deeds-of-flesh',
      'nexus_core_band_discography_831ed6bc-e039-45d3-84cd-0a508fa18f57',
      'nexus_core_band_discography_dof-deeds-of-flesh-official-uuid',
      'nexus_core_releases_cache'
    ];

    for (const dk of discKeys) {
      const raw = safeLocalStorage.getItem(dk);
      if (!raw) continue;
      try {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          const filtered = parsed.filter((r: any) => {
            if (!r) return false;
            const title = (r.title || '').toLowerCase().trim();
            const isPutridKey = dk.includes('putrid');
            const isVirulentKey = dk.includes('virulent') || dk.includes('cbddb810-259b-4230-9968-3d402dfdb872');
            const rBand = String(r.band_name || r.band || r.artist || '').toLowerCase().trim();
            const rBandId = String(r.band_id || '').toLowerCase().trim();
            const isVirulentRelease =
              isVirulentKey ||
              rBand.includes('virulent excision') ||
              rBandId === 'cbddb810-259b-4230-9968-3d402dfdb872' ||
              String(r.id || '').startsWith('rel-ve-');
            if (isPutridKey && (title.includes('the g code') || title.includes('slamaholics'))) {
              return false;
            }
            if (
              title.includes('butcher triple act') ||
              title.includes('serial violence') ||
              title.includes('agony selection') ||
              (title.includes('omnivore') && (!r.tracks || r.tracks.length === 0)) ||
              title.includes('gradually melted (re-issue)') ||
              title.includes('gradually melted re-issue') ||
              r.id === '2b6d0a99-67bc-4d96-9c86-b27204130a48' ||
              title.includes('degradation of humanity') || 
              title.includes('excision of reality') || 
              (isVirulentRelease && title.includes('acts of sadistic cruelty')) ||
              r.id === 'rel-ve-split-2022' ||
              title.includes('drug-induced psychosis') ||
              title.includes('the abyss ep') ||
              title.includes('extirpated mortal remains') ||
              title.includes('pure unadulterated gore') ||
              title.includes('excruciating veneration') ||
              (title.includes('godless') && !title.includes('deceiver')) ||
              title.includes('omnipotent extermination') ||
              title.includes('the human experiment') ||
              title.includes('anatomy of usurpation') ||
              title.includes('sacrilegious devivification') ||
              title.includes('fetish for the flippant') ||
              title.includes('only the bones are left') ||
              title.includes('resuscitating the swarm') ||
              title.includes('cleaver retribution') ||
              title.includes('eradication serpent') ||
              title.includes('human fleshmonger') ||
              title.includes('slamaholics vol. 1') ||
              title.includes('revel in suffering') ||
              r.id === 'rel-ve-1' || 
              r.id === 'rel-ve-2' ||
              r.id === 'rel-stab-2'
            ) {
              return false;
            }
            return true;
          });
          safeLocalStorage.setItem(dk, JSON.stringify(filtered));
        }
      } catch {}
    }

    const storageKeys = [
      'nexus_community_band_archives',
      'nexus_community_bands_v2',
      'nexus_registered_bands',
      'nexus_social_feed_cache',
      'nexus_social_feed_v2',
      'discover_profiles_cache'
    ];

    for (const key of storageKeys) {
      const raw = safeLocalStorage.getItem(key);
      if (!raw) continue;
      try {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          const filtered = parsed.filter((item: any) => {
            if (!item) return false;
            const itemId = String(item.id || item.band_id || item.raw_id || '').trim();
            const itemName = String(item.name || item.band_name || item.title || '').trim();
            if (isDeletedOrZombieBand(itemId) || isDeletedOrZombieBand(itemName)) {
              return false;
            }
            // Ensure Necroticgorebeast lineup has full 4-piece roster with Alexandre Brochu
            if (itemName.toLowerCase() === 'necroticgorebeast' || itemId === 'f1fea79f-c86a-4c26-8f4f-d29b1788d8f3') {
              item.lineup = [
                { id: "ngb-1", name: "John Mayer", role: "Vocals", status: "active", years: "2017–present" },
                { id: "ngb-2", name: "Michael Chamberland", role: "Guitars", status: "active", years: "2017–present" },
                { id: "ngb-3", name: "Alexandre Brochu", role: "Bass", status: "active", years: "2017–present" },
                { id: "ngb-4", name: "Jean-Philippe Bouchard", role: "Drums", status: "active", years: "2017–present" }
              ];
            }
            return true;
          });
          safeLocalStorage.setItem(key, JSON.stringify(filtered));
        }
      } catch {}
    }

    // Also check active band
    const activeBandRaw = safeLocalStorage.getItem('nexus_active_band');
    if (activeBandRaw) {
      try {
        const activeBand = JSON.parse(activeBandRaw);
        const activeName = String(activeBand.name || activeBand.band_name || '').trim();
        const activeId = String(activeBand.id || '').trim();
        if (isDeletedOrZombieBand(activeName) || isDeletedOrZombieBand(activeId)) {
          safeLocalStorage.removeItem('nexus_active_band');
        }
      } catch {}
    }
  } catch (e) {
    console.warn('Error purging zombie bands:', e);
  }
}

const STORAGE_KEY = 'nexus_community_band_archives';
const DELETED_STORAGE_KEY = 'nexus_deleted_community_bands';

export const PROTECTED_COMMUNITY_BANDS = new Set<string>([
  'cannibal corpse', 'cannibal-corpse', 'cc-cannibal-corpse-official-uuid', 'def01697-734a-43fa-8b88-66166b28f743',
  'hate eternal', 'hate-eternal', 'he-hate-eternal-official-uuid',
  'birdflesh', 'bf-birdflesh-official-uuid',
  'scour', 'sc-scour-official-uuid',
  'squash bowels', 'squash-bowels', 'sb-squash-bowels-official-uuid',
  'deeds of flesh', 'deeds-of-flesh', 'dof-deeds-of-flesh-official-uuid',
  'virulent excision', 'virulent-excision', 'cbddb810-259b-4230-9968-3d402dfdb872',
  'cordyceps',
  'cranial impalement', 'cranial-impalement',
  'mortician',
  'sanguisugabogg',
  'necrophagist',
  'dying fetus', 'dying-fetus',
  'devourment',
  'origin',
  'peelingflesh',
  'putrid pile', 'putrid-pile',
  'lividity',
  'suffocation',
  'stabbing',
  'exhumed',
  'incinerate',
  'kill everything', 'kill-everything',
  'molested divinity', 'molested-divinity',
  'mortal torment', 'mortal-torment',
  'jungle rot', 'jungle-rot',
  'testament',
  'abominable putridity', 'abominable-putridity',
  'disgorge',
  'epicardiectomy',
  'morbid angel', 'morbid-angel'
]);

export function isProtectedCommunityBand(
  ...identifiers: Array<string | null | undefined>
): boolean {
  for (const raw of identifiers) {
    const clean = String(raw || '').trim().toLowerCase();
    if (!clean) continue;
    if (PROTECTED_COMMUNITY_BANDS.has(clean)) return true;
    const slug = clean.replace(/[^a-z0-9_-]+/g, '-');
    if (slug && PROTECTED_COMMUNITY_BANDS.has(slug)) return true;
  }
  return false;
}

function getDeletedBandIds(): Set<string> {
  try {
    const raw = safeLocalStorage.getItem(DELETED_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return new Set(parsed.map(String).filter(id => {
          const clean = id.toLowerCase().trim();
          return !PROTECTED_COMMUNITY_BANDS.has(clean);
        }));
      }
    }
  } catch {}
  return new Set();
}

function markBandDeletedInStorage(id: string, name?: string): void {
  try {
    const cleanId = String(id || '').trim().toLowerCase();
    const cleanName = name ? String(name).trim().toLowerCase() : '';
    if (PROTECTED_COMMUNITY_BANDS.has(cleanId) || PROTECTED_COMMUNITY_BANDS.has(cleanName)) {
      return; // Do not allow blacklisting protected community bands
    }
    const current = getDeletedBandIds();
    if (cleanId) {
      current.add(cleanId);
      current.add(ensureUUID(cleanId));
    }
    if (cleanName) {
      current.add(cleanName);
    }
    safeLocalStorage.setItem(DELETED_STORAGE_KEY, JSON.stringify(Array.from(current)));
  } catch {}
}

export class CommunityBandManager {
  private static instance: CommunityBandManager;
  private isListeningToRealtime = false;
  private realtimeChannel: any = null;
  private lastRealtimeFetchAt = 0;
  private syncLocks = new Map<string, Promise<{ success: boolean; error?: string }>>();
  private realtimeFetchTimer: ReturnType<typeof setTimeout> | null = null;
  private memoryBands: CommunityBandRecord[] = [];
  private hasAuthoritativeCloudSync = false;

  public resetAuthoritativeSync(): void {
    this.hasAuthoritativeCloudSync = false;
    invalidateSupabaseQueryCache('communityBands:');
    invalidateSupabaseQueryCache('bands:');
  }

  private constructor() {
    this.initStorage();
    this.setupRealtimeListener();
  }

  public static getInstance(): CommunityBandManager {
    if (!CommunityBandManager.instance) {
      CommunityBandManager.instance = new CommunityBandManager();
    }
    return CommunityBandManager.instance;
  }

  public teardownRealtimeListener(): void {
    if (this.realtimeFetchTimer) {
      clearTimeout(this.realtimeFetchTimer);
      this.realtimeFetchTimer = null;
    }
    if (this.realtimeChannel) {
      try {
        const client = getSupabase();
        if (client) {
          client.removeChannel(this.realtimeChannel).catch?.(() => {});
        }
      } catch (_) {}
      this.realtimeChannel = null;
    }
    this.isListeningToRealtime = false;
  }

  public setupRealtimeListener(): void {
    if (this.isListeningToRealtime) return;
    try {
      const client = getSupabase();
      if (!client) return;

      this.isListeningToRealtime = true;
      const REALTIME_COOLDOWN_MS = 10_000;

      const scheduleRealtimeRefresh = (eventType: string, sourceTable: 'bands' | 'releases', payload: any) => {
        if (this.realtimeFetchTimer) {
          clearTimeout(this.realtimeFetchTimer);
        }
        const elapsed = Date.now() - this.lastRealtimeFetchAt;
        const delayMs = Math.max(REALTIME_COOLDOWN_MS - elapsed, REALTIME_COOLDOWN_MS);
        this.realtimeFetchTimer = setTimeout(async () => {
          this.realtimeFetchTimer = null;
          if (typeof document !== 'undefined' && document.hidden) return;
          this.lastRealtimeFetchAt = Date.now();
          console.log(`[communityBands] Live ${sourceTable} update received:`, eventType);
          const updated = await this.fetchFromSupabase();
          if (typeof window !== 'undefined') {
            useCommunityBandsStore.getState().notifyUpdated({ payload, bands: updated });
            if (sourceTable === 'releases') {
              window.dispatchEvent(new CustomEvent('nexus_community_releases_updated', { detail: { payload, bands: updated } }));
            }
          }
        }, delayMs);
      };

      // Subscribe to live postgres_changes on both 'bands' and 'releases' tables so all band profiles and discographies update live
      this.realtimeChannel = client
        .channel('public:bands_community_sync')
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'bands' },
          (payload) => {
            scheduleRealtimeRefresh(payload.eventType, 'bands', payload);
          }
        )
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'releases' },
          (payload) => {
            scheduleRealtimeRefresh(payload.eventType, 'releases', payload);
          }
        )
        .subscribe();

      // Immediately run initial sync from Supabase
      this.lastRealtimeFetchAt = Date.now();
      this.fetchFromSupabase().catch(() => {});
    } catch (e) {
      console.warn('[communityBands] Error setting up Realtime listener:', e);
    }
  }

  private initStorage(): void {
    try {
      // Clean slate migration for Cannibal Corpse discography to wipe ghost/corrupt releases
      try {
        const CC_WIPED_KEY = 'nexus_cc_discography_wiped_v4';
        if (!safeLocalStorage.getItem(CC_WIPED_KEY)) {
          clearBandDiscographyFromCache('def01697-734a-43fa-8b88-66166b28f743', 'cannibal corpse');
          clearBandDiscographyFromCache('cc-cannibal-corpse-official-uuid', 'cannibal corpse');
          safeLocalStorage.removeItem('nexus_core_band_discography_cannibal corpse');
          safeLocalStorage.removeItem('nexus_core_band_discography_cannibal-corpse');
          safeLocalStorage.removeItem('nexus_core_band_discography_def01697-734a-43fa-8b88-66166b28f743');
          safeLocalStorage.removeItem('nexus_core_band_discography_7808e9e0-73d2-4286-af0b-a21487090b73');
          
          const rawArchives = safeLocalStorage.getItem(STORAGE_KEY);
          if (rawArchives) {
            const parsedArchives = JSON.parse(rawArchives);
            if (Array.isArray(parsedArchives)) {
              const cleaned = parsedArchives.map((b: any) => {
                const bName = (b.name || b.band_name || '').toLowerCase().trim();
                const bId = String(b.id || '').toLowerCase().trim();
                if (bName.includes('cannibal corpse') || bId === 'def01697-734a-43fa-8b88-66166b28f743' || bId === 'cc-cannibal-corpse-official-uuid' || bId === '7808e9e0-73d2-4286-af0b-a21487090b73') {
                  return { ...b, id: 'def01697-734a-43fa-8b88-66166b28f743', discography: [] };
                }
                return b;
              });
              safeLocalStorage.setItem(STORAGE_KEY, JSON.stringify(cleaned));
            }
          }
          safeLocalStorage.setItem(CC_WIPED_KEY, 'true');
        }
      } catch (_) {}

      // Clean slate migration for bands affected by 0-track / empty-cover placeholder discographies
      try {
        const PLACEHOLDER_WIPED_KEY = 'nexus_placeholder_discographies_wiped_v3';
        if (!safeLocalStorage.getItem(PLACEHOLDER_WIPED_KEY)) {
          const targetBands = [
            { id: 'dof-deeds-of-flesh-official-uuid', name: 'deeds of flesh' },
            { id: 'he-hate-eternal-official-uuid', name: 'hate eternal' },
            { id: 'bf-birdflesh-official-uuid', name: 'birdflesh' },
            { id: 'sc-scour-official-uuid', name: 'scour' },
            { id: 'sb-squash-bowels-official-uuid', name: 'squash bowels' },
            { id: 'lod-lust-of-decay-official-uuid', name: 'lust of decay' },
            { id: '48ef20cc-0954-4a94-868e-0783699ec6ff', name: 'lust of decay' },
            { id: '7ab93a9c-2446-4e8d-9d68-b4a596726630', name: 'scour' },
            { id: 'f2f4b355-6c3b-4850-8603-191567f7a9db', name: 'hate eternal' },
            { id: '92b270b9-828b-4da1-a3b9-078753fb7dc2', name: 'birdflesh' }
          ];
          
          for (const tb of targetBands) {
            clearBandDiscographyFromCache(tb.id, tb.name);
            clearBandDiscographyFromCache(ensureUUID(tb.id), tb.name);
            safeLocalStorage.removeItem(`nexus_core_band_discography_${tb.name}`);
            safeLocalStorage.removeItem(`nexus_core_band_discography_${tb.name.replace(/[^a-z0-9]/g, '-')}`);
            safeLocalStorage.removeItem(`nexus_core_band_discography_${tb.id}`);
            safeLocalStorage.removeItem(`nexus_core_band_discography_${ensureUUID(tb.id)}`);
          }

          const rawArchives = safeLocalStorage.getItem(STORAGE_KEY);
          if (rawArchives) {
            const parsedArchives = JSON.parse(rawArchives);
            if (Array.isArray(parsedArchives)) {
              const cleaned = parsedArchives.map((b: any) => {
                const bName = (b.name || b.band_name || '').toLowerCase().trim();
                const bId = String(b.id || '').toLowerCase().trim();
                const match = targetBands.find(tb => 
                  bName === tb.name || bId === tb.id || bId === ensureUUID(tb.id)
                );
                if (match && Array.isArray(b.discography)) {
                  const hasBadReleases = b.discography.some((d: any) => 
                    (!d.cover_url && !d.cover_image) || (!d.tracks || d.tracks.length === 0)
                  );
                  if (hasBadReleases) {
                    return { ...b, discography: [] };
                  }
                }
                return b;
              });
              safeLocalStorage.setItem(STORAGE_KEY, JSON.stringify(cleaned));
            }
          }
          safeLocalStorage.setItem(PLACEHOLDER_WIPED_KEY, 'true');
        }
      } catch (_) {}

      // Migration to fix Aeon (5), Benediction (10), Cannibal Corpse (18), Hypocrisy (17), & Extermination Dismemberment (5) discography count
      // and restore Extermination Dismemberment's complete 5 official releases (Butcher Basement, Serial Urbicide, Protonemesis, Dehumanization Protocol, Enslaver of the Continents)
      try {
        const ALL_BANDS_DISCOGRAPHY_FIX_KEY = 'nexus_extermination_dismemberment_restore_5_releases_v12';
        if (!safeLocalStorage.getItem(ALL_BANDS_DISCOGRAPHY_FIX_KEY)) {
          // Clear cached discography for Aeon, Benediction, Cannibal Corpse, Hypocrisy, and Extermination Dismemberment to force full re-fetch of all releases from Supabase & seed master
          clearBandDiscographyFromCache('0f365267-3742-4ddb-a853-ad458a233c62', 'aeon');
          clearBandDiscographyFromCache('benediction-official-uuid', 'benediction');
          clearBandDiscographyFromCache('def01697-734a-43fa-8b88-66166b28f743', 'cannibal corpse');
          clearBandDiscographyFromCache('hypocrisy-official-uuid', 'hypocrisy');
          clearBandDiscographyFromCache('2e4753ed-3af6-454d-912a-0512c544fb12', 'extermination dismemberment');
          clearBandDiscographyFromCache('extermination-dismemberment-official-uuid', 'extermination dismemberment');
          safeLocalStorage.removeItem('nexus_core_band_discography_aeon');
          safeLocalStorage.removeItem('nexus_core_band_discography_0f365267-3742-4ddb-a853-ad458a233c62');
          safeLocalStorage.removeItem('nexus_core_band_discography_benediction');
          safeLocalStorage.removeItem('nexus_core_band_discography_benediction-official-uuid');
          safeLocalStorage.removeItem('nexus_core_band_discography_cannibal corpse');
          safeLocalStorage.removeItem('nexus_core_band_discography_cannibal-corpse');
          safeLocalStorage.removeItem('nexus_core_band_discography_def01697-734a-43fa-8b88-66166b28f743');
          safeLocalStorage.removeItem('nexus_core_band_discography_hypocrisy');
          safeLocalStorage.removeItem('nexus_core_band_discography_hypocrisy-official-uuid');
          safeLocalStorage.removeItem('nexus_core_band_discography_extermination dismemberment');
          safeLocalStorage.removeItem('nexus_core_band_discography_extermination-dismemberment');
          safeLocalStorage.removeItem('nexus_core_band_discography_2e4753ed-3af6-454d-912a-0512c544fb12');
          safeLocalStorage.removeItem('nexus_core_band_discography_extermination-dismemberment-official-uuid');

          // Set Cannibal Corpse authentic image URLs
          const CC_REAL_AVATAR = 'https://cyjnpuneruonskfzpmqo.supabase.co/storage/v1/object/public/avatars/5403162d-1947-43aa-b5f6-38a1bd2a1b80/community-avatar_1793953372064_1793953372104.jpg';
          const CC_REAL_BANNER = 'https://cyjnpuneruonskfzpmqo.supabase.co/storage/v1/object/public/bannersv2/5403162d-1947-43aa-b5f6-38a1bd2a1b80/community-banner_1793953524744_1793953524750.jpg';
          
          safeLocalStorage.setItem('nexus_core_band_logo_def01697-734a-43fa-8b88-66166b28f743', CC_REAL_AVATAR);
          safeLocalStorage.setItem('nexus_core_band_cover_def01697-734a-43fa-8b88-66166b28f743', CC_REAL_BANNER);

          const rawArchives = safeLocalStorage.getItem(STORAGE_KEY);
          if (rawArchives) {
            const parsedArchives = JSON.parse(rawArchives);
            if (Array.isArray(parsedArchives)) {
              const cleaned = parsedArchives.map((b: any) => {
                const bName = (b.name || b.band_name || '').toLowerCase().trim();
                const bId = String(b.id || '').toLowerCase().trim();
                if (bName.includes('cannibal corpse') || bId === 'def01697-734a-43fa-8b88-66166b28f743') {
                  delete b.discography;
                  return {
                    ...b,
                    avatar: CC_REAL_AVATAR,
                    avatar_url: CC_REAL_AVATAR,
                    logo_url: CC_REAL_AVATAR,
                    image: CC_REAL_AVATAR,
                    cover_url: CC_REAL_BANNER,
                    banner_url: CC_REAL_BANNER
                  };
                }
                if (bName === 'benediction' || bId === 'benediction-official-uuid' || bName === 'hypocrisy' || bId === 'hypocrisy-official-uuid' || bName.includes('extermination dismemberment') || bId === 'extermination-dismemberment-official-uuid' || bId === '2e4753ed-3af6-454d-912a-0512c544fb12') {
                  delete b.discography;
                }
                return b;
              });
              safeLocalStorage.setItem(STORAGE_KEY, JSON.stringify(cleaned));
            }
          }
          safeLocalStorage.setItem(ALL_BANDS_DISCOGRAPHY_FIX_KEY, 'true');
        }
      } catch (_) {}

      // Clean slate migration for Deeds of Flesh discography to purge duplicate Gradually Melted (Re-Issue) and load exact 10 releases
      try {
        const DOF_FIX_KEY = 'nexus_deeds_of_flesh_10_releases_fix_v13';
        if (!safeLocalStorage.getItem(DOF_FIX_KEY)) {
          clearBandDiscographyFromCache('831ed6bc-e039-45d3-84cd-0a508fa18f57', 'deeds of flesh');
          clearBandDiscographyFromCache('dof-deeds-of-flesh-official-uuid', 'deeds of flesh');
          safeLocalStorage.removeItem('nexus_core_band_discography_deeds of flesh');
          safeLocalStorage.removeItem('nexus_core_band_discography_deeds-of-flesh');
          safeLocalStorage.removeItem('nexus_core_band_discography_831ed6bc-e039-45d3-84cd-0a508fa18f57');
          safeLocalStorage.removeItem('nexus_core_band_discography_dof-deeds-of-flesh-official-uuid');

          markReleaseDeletedInStorage('2b6d0a99-67bc-4d96-9c86-b27204130a48', 'Gradually Melted (Re-Issue) - EP', 'deeds of flesh');

          const rawArchives = safeLocalStorage.getItem(STORAGE_KEY);
          if (rawArchives) {
            const parsedArchives = JSON.parse(rawArchives);
            if (Array.isArray(parsedArchives)) {
              const cleaned = parsedArchives.map((b: any) => {
                const bName = (b.name || b.band_name || '').toLowerCase().trim();
                const bId = String(b.id || '').toLowerCase().trim();
                if (bName.includes('deeds of flesh') || bId === '831ed6bc-e039-45d3-84cd-0a508fa18f57' || bId === 'dof-deeds-of-flesh-official-uuid') {
                  delete b.discography;
                  return {
                    ...b,
                    id: '831ed6bc-e039-45d3-84cd-0a508fa18f57'
                  };
                }
                return b;
              });
              safeLocalStorage.setItem(STORAGE_KEY, JSON.stringify(cleaned));
            }
          }
          safeLocalStorage.setItem(DOF_FIX_KEY, 'true');
        }
      } catch (_) {}

      const deletedIds = getDeletedBandIds();

      // Absorb any legacy localStorage catalog into memory, then strip bulky catalog keys from localStorage
      const stored = safeLocalStorage.getItem(STORAGE_KEY);
      if (stored) {
        try {
          const parsed = JSON.parse(stored);
          if (Array.isArray(parsed)) {
            this.memoryBands = parsed.filter(b => {
              const bId = String(b?.id || '').trim();
              const bName = (b?.name || (b as any)?.band_name || '').toLowerCase().trim();
              if (!bId && !bName) return false;
              if (deletedIds.has(bId) || deletedIds.has(ensureUUID(bId)) || deletedIds.has(bName)) return false;
              if (UNOFFICIAL_MOCK_BAND_IDS.has(bId)) return false;
              if (UNOFFICIAL_MOCK_BAND_NAMES.has(bName) && !bId.startsWith('db-')) return false;
              return true;
            });
          }
        } catch {}
        safeLocalStorage.removeItem(STORAGE_KEY);
      }
      safeLocalStorage.removeItem('nexus_community_band_archives');
    } catch (e) {
      console.warn('Error initializing community band archives:', e);
    }
  }

  public getAll(): CommunityBandRecord[] {
    try {
      const raw = safeLocalStorage.getItem(STORAGE_KEY);
      const deletedIds = getDeletedBandIds();
      let list: CommunityBandRecord[] = [...this.memoryBands];
      if (raw) {
        try {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) {
            list = [...parsed, ...list];
          }
        } catch {}
        safeLocalStorage.removeItem(STORAGE_KEY);
      }
      
      const initialMap = new Map(INITIAL_COMMUNITY_BANDS.map(b => [b.id, b]));
      const initialByUUID = new Map(INITIAL_COMMUNITY_BANDS.map(b => [ensureUUID(b.id), b]));
      const initialByName = new Map(INITIAL_COMMUNITY_BANDS.map(b => [(b.name || b.band_name || '').toLowerCase().trim(), b]));
      const initialBySlug = new Map(INITIAL_COMMUNITY_BANDS.map(b => [(b.custom_slug || (b.name || '').toLowerCase().replace(/[^a-z0-9_-]+/g, '-')).trim(), b]));

      // 1. Group records by canonical identity to filter out inferior duplicate entries
      const byIdentity = new Map<string, CommunityBandRecord[]>();
      let needsPruning = false;

      for (const item of list) {
        if (!item || !item.id) continue;
        if (deletedIds.has(item.id) || deletedIds.has(ensureUUID(item.id))) {
          needsPruning = true;
          continue;
        }

        let rawName = (item.name || (item as any).band_name || '').trim();
        const rawSlug = ((item as any).custom_slug || (item as any).slug || '').trim().toLowerCase();
        const itemUUID = ensureUUID(item.id);
        const normName = rawName.toLowerCase().trim();

        if (deletedIds.has(item.id) || deletedIds.has(itemUUID) || (normName && deletedIds.has(normName)) || (rawSlug && deletedIds.has(rawSlug))) {
          needsPruning = true;
          continue;
        }

        // Auto-heal corrupted "Nexus Artist" or "Underground Label" or empty names from seed / slug / id
        const fresh = initialMap.get(item.id) || initialByUUID.get(itemUUID) || (rawSlug ? initialBySlug.get(rawSlug) : undefined) || initialByName.get(rawName.toLowerCase());
        if (fresh && (!rawName || rawName.toLowerCase() === 'nexus artist' || rawName.toLowerCase() === 'underground label')) {
          rawName = fresh.name;
          item.name = fresh.name;
          (item as any).band_name = fresh.name;
          if (!item.custom_slug) (item as any).custom_slug = fresh.custom_slug || fresh.name.toLowerCase().replace(/[^a-z0-9_-]+/g, '-');
        } else if (!rawName || rawName.toLowerCase() === 'nexus artist' || rawName.toLowerCase() === 'underground label') {
          if (rawSlug) {
            rawName = rawSlug.split('-').filter(Boolean).map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
            item.name = rawName;
            (item as any).band_name = rawName;
          }
        }

        const cleanNorm = rawName.toLowerCase().trim();
        if (!cleanNorm) continue;
        if (deletedIds.has(cleanNorm) || isDeletedOrZombieBand(cleanNorm) || isDeletedOrZombieBand(item.id) || isDeletedOrZombieBand(itemUUID) || isDeletedOrZombieBand(rawSlug)) {
          needsPruning = true;
          continue;
        }

        // Purge empty/corrupted placeholder entries
        if (cleanNorm === 'artist' || cleanNorm === 'nexus artist' || cleanNorm === 'underground label' || cleanNorm === 'unnamed band') {
          needsPruning = true;
          continue;
        }

        // Resiliently restore lineup from dedicated localStorage keys only if item.lineup is not explicitly defined
        const cachedLineupRaw = safeLocalStorage.getItem(`nexus_core_band_lineup_${item.id}`) ||
                                safeLocalStorage.getItem(`nexus_core_band_lineup_${itemUUID}`) ||
                                (cleanNorm ? safeLocalStorage.getItem(`nexus_core_band_lineup_${cleanNorm}`) : null);
        let restoredLineupFromCache: LineupMember[] | null = null;
        if (cachedLineupRaw !== null && cachedLineupRaw !== undefined && String(cachedLineupRaw).trim() !== '') {
          try {
            const p = JSON.parse(cachedLineupRaw);
            if (Array.isArray(p)) restoredLineupFromCache = p;
          } catch {}
        }

        let processedItem = item;
        const cachedDisco = loadBandDiscographyFromCache(processedItem.id, cleanNorm);
        const itemDisco = Array.isArray(processedItem.discography) ? processedItem.discography : [];
        const freshDisco = fresh && Array.isArray(fresh.discography) ? fresh.discography : [];

        const parsedItemLineup = parseBandLineup(item.lineup);
        const isCleared = isLineupIntentionallyCleared(item.id, itemUUID, cleanNorm);
        // If it's a pre-seeded band, fill in missing baseline fields from fresh ONLY when DB/user field is null/undefined
        if (fresh) {
          const safeLineup = parsedItemLineup.length > 0
            ? parsedItemLineup
            : isCleared
            ? []
            : (restoredLineupFromCache && restoredLineupFromCache.length > 0 ? restoredLineupFromCache : (fresh.lineup || []));
          const safeAvatar = resolveCanonicalBandLogo(item) || resolveCanonicalBandLogo(fresh);
          const safeCover = resolveCanonicalBandCover(item) || resolveCanonicalBandCover(fresh);
          processedItem = {
            ...fresh,
            ...item,
            name: rawName,
            band_name: rawName,
            avatar_url: safeAvatar,
            logo_url: safeAvatar,
            image_url: safeAvatar,
            logo: safeAvatar,
            avatar: safeAvatar,
            image: safeAvatar,
            cover_url: safeCover,
            banner_url: safeCover,
            bio: (item.bio !== undefined && item.bio !== null) ? item.bio : (fresh.bio || ''),
            city: (item.city !== undefined && item.city !== null) ? item.city : (fresh.city || ''),
            state: (item.state !== undefined && item.state !== null) ? item.state : (fresh.state || ''),
            record_label: (item.record_label !== undefined && item.record_label !== null) ? item.record_label : (item.label || fresh.record_label || fresh.label || ''),
            discography: deduplicateDiscography([
              ...itemDisco,
              ...(cachedDisco || []),
              ...(item.discography !== undefined ? [] : freshDisco)
            ], rawName),
            lineup: safeLineup
          };
        } else {
          const safeAvatar = resolveCanonicalBandLogo(item);
          const safeCover = resolveCanonicalBandCover(item);
          processedItem = {
            ...processedItem,
            name: rawName,
            band_name: rawName,
            avatar_url: safeAvatar,
            logo_url: safeAvatar,
            image_url: safeAvatar,
            logo: safeAvatar,
            avatar: safeAvatar,
            image: safeAvatar,
            cover_url: safeCover,
            banner_url: safeCover,
            discography: deduplicateDiscography([
              ...itemDisco,
              ...(cachedDisco || [])
            ], rawName),
            lineup: parsedItemLineup.length > 0
              ? parsedItemLineup
              : isCleared
              ? []
              : (restoredLineupFromCache && restoredLineupFromCache.length > 0 ? restoredLineupFromCache : [])
          };
        }

        // Group key: if name is non-placeholder, group by normName; if placeholder, group strictly by UUID
        const groupKey = (normName && normName !== 'nexus artist' && normName !== 'underground label') ? normName : `id-${itemUUID}`;
        const group = byIdentity.get(groupKey) || [];
        group.push(processedItem);
        byIdentity.set(groupKey, group);
      }

      // 2. Select the single best/canonical record for each band identity
      const result: CommunityBandRecord[] = [];
      const seenIds = new Set<string>();
      const seenNames = new Set<string>();

      for (const [groupKey, group] of byIdentity.entries()) {
        if (group.length > 1) {
          needsPruning = true;
          // Score each candidate to pick the true/complete version (e.g. 12 releases over 6 releases)
          group.sort((a, b) => {
            const scoreA = (a.discography?.length || 0) * 10 +
              (a.lineup?.length || 0) * 2 +
              (a.verification_status === 'verified_official' ? 30 : 0) +
              (a.creator_id ? 20 : 0) +
              (a.id.includes('-') && a.id.length >= 30 ? 15 : 0);

            const scoreB = (b.discography?.length || 0) * 10 +
              (b.lineup?.length || 0) * 2 +
              (b.verification_status === 'verified_official' ? 30 : 0) +
              (b.creator_id ? 20 : 0) +
              (b.id.includes('-') && b.id.length >= 30 ? 15 : 0);

            return scoreB - scoreA;
          });
        }

        const winner = group[0];
        const winnerNormName = (winner?.name || (winner as any)?.band_name || '').toLowerCase().trim();
        if (winner && !seenIds.has(winner.id) && !seenIds.has(ensureUUID(winner.id))) {
          seenIds.add(winner.id);
          seenIds.add(ensureUUID(winner.id));
          if (winnerNormName && winnerNormName !== 'nexus artist') {
            seenNames.add(winnerNormName);
          }
          result.push(winner);
        }
      }

      // 3. Append any initial pre-seeded band that is missing from user's storage and not deleted (skipped after an authoritative cloud sync)
      if (!this.hasAuthoritativeCloudSync) {
        for (const initBand of INITIAL_COMMUNITY_BANDS) {
          const initNormName = initBand.name.toLowerCase().trim();
          if (deletedIds.has(initBand.id) || deletedIds.has(ensureUUID(initBand.id))) continue;
          if (!seenIds.has(initBand.id) && !seenNames.has(initNormName)) {
            seenIds.add(initBand.id);
            seenNames.add(initNormName);
            result.push(initBand);
          }
        }
      }

      this.memoryBands = result;

      const finalResult = result.slice().sort((a, b) => {
        const nameA = (a.name || (a as any).band_name || '').trim();
        const nameB = (b.name || (b as any).band_name || '').trim();
        return nameA.localeCompare(nameB, undefined, { sensitivity: 'base', numeric: true });
      });

      return finalResult;
    } catch {
      return [];
    }
  }

  public findByName(name: string): CommunityBandRecord | null {
    if (!name || !name.trim()) return null;
    const clean = name.trim().toLowerCase();
    const cleanNorm = clean.replace(/[^a-z0-9]/g, '');
    const all = this.getAll();
    return all.find((b) => {
      const bName = (b.name || (b as any).band_name || '').toLowerCase();
      return bName === clean || bName.replace(/[^a-z0-9]/g, '') === cleanNorm;
    }) || null;
  }

  public findByMember(memberName: string): CommunityBandRecord | null {
    if (!memberName || !memberName.trim()) return null;
    const clean = memberName.trim().toLowerCase();
    const cleanNorm = clean.replace(/[^a-z0-9]/g, '');
    const cleanParts = clean.split(/\s+/).filter(Boolean);

    // Fast explicit aliases for verified community musicians
    const isAndreGonzalez = cleanParts.some(p => p === 'andre' || p === 'andré') && (clean.includes('gonzal') || cleanParts.some(p => p.startsWith('gonz')));
    if (clean.includes('exposedentrails') || isAndreGonzalez) {
      const cord = this.findByName('Cordyceps');
      if (cord) return cord;
    }
    if (clean.includes('wirstrom') || (clean.includes('christopher') && clean.includes('wirstr')) || (clean.includes('chris') && clean.includes('wirstr'))) {
      const cranial = this.findByName('Cranial Impalement');
      if (cranial) return cranial;
    }

    // Safeguard: Emmanuel Flores is NOT in Origin (Mike Flores is in Origin)
    const isEmmanuelFlores = (clean.includes('emmanuel') || cleanParts.includes('emmanuel')) && (clean.includes('flores') || cleanParts.includes('flores'));

    const all = this.getAll();
    return all.find((b) => {
      // Never match Origin for Emmanuel Flores
      if (isEmmanuelFlores && (b.name?.toLowerCase() === 'origin' || (b as any).band_name?.toLowerCase() === 'origin' || b.custom_slug === 'origin')) {
        return false;
      }

      const parsedMembers = parseBandLineup(b.lineup);
      if (parsedMembers.length > 0) {
        return parsedMembers.some((m) => {
          const mName = (m?.name || '').toLowerCase().trim();
          if (!mName) return false;

          // Never match Mike Flores for Emmanuel Flores
          if (isEmmanuelFlores && mName.includes('flores') && (mName.includes('mike') || mName.includes('michael'))) {
            return false;
          }

          if (mName === clean) return true;
          const mNorm = mName.replace(/[^a-z0-9]/g, '');
          if (mNorm === cleanNorm) return true;

          const mParts = mName.split(/\s+/).filter(Boolean);
          if (cleanParts.length >= 2 && mParts.length >= 2) {
            const cleanFirst = cleanParts[0].replace(/[^a-z]/g, '');
            const mFirst = mParts[0].replace(/[^a-z]/g, '');

            const firstMatch = cleanFirst === mFirst ||
              (cleanFirst === 'chris' && mFirst === 'christopher') ||
              (cleanFirst === 'christopher' && mFirst === 'chris') ||
              (cleanFirst === 'mike' && mFirst === 'michael') ||
              (cleanFirst === 'michael' && mFirst === 'mike') ||
              (cleanFirst === 'dan' && mFirst === 'daniel') ||
              (cleanFirst === 'daniel' && mFirst === 'dan') ||
              (cleanFirst === 'matt' && mFirst === 'matthew') ||
              (cleanFirst === 'matthew' && mFirst === 'matt') ||
              (cleanFirst === 'rob' && mFirst === 'robert') ||
              (cleanFirst === 'robert' && mFirst === 'rob') ||
              (cleanFirst === 'alex' && mFirst === 'alexander') ||
              (cleanFirst === 'alexander' && mFirst === 'alex') ||
              (cleanFirst === 'alex' && mFirst === 'alexandre') ||
              (cleanFirst === 'alexandre' && mFirst === 'alex');

            if (!firstMatch) return false;

            const cleanLast = cleanParts[cleanParts.length - 1].replace(/[^a-z]/g, '');
            const mLast = mParts[mParts.length - 1].replace(/[^a-z]/g, '');

            const lastMatch = cleanLast === mLast ||
              cleanLast.replace(/[sz]$/, '') === mLast.replace(/[sz]$/, '');

            return Boolean(firstMatch && lastMatch);
          }
          return false;
        });
      }
      return false;
    }) || null;
  }

  public findMatch(name: string): CommunityBandRecord | null {
    return this.findByName(name);
  }

  public getById(id: string): CommunityBandRecord | null {
    if (!id) return null;
    const cleanId = String(id).trim();
    const cleanUUID = ensureUUID(cleanId);
    const all = this.getAll();
    return all.find((b) => b.id === cleanId || ensureUUID(b.id) === cleanUUID) || null;
  }

  private saveToStorage(list: CommunityBandRecord[]): void {
    this.memoryBands = Array.isArray(list) ? [...list] : [];
    try {
      safeLocalStorage.removeItem(STORAGE_KEY);
      safeLocalStorage.removeItem('nexus_community_band_archives');
    } catch {}
  }

  public upsertBand(
    band: Partial<CommunityBandRecord> & { name?: string; id?: string },
    options?: { isNew?: boolean; skipRemoteSync?: boolean; allowEmptyLineup?: boolean }
  ): CommunityBandRecord {
    return this.upsertCommunityBand(band, options);
  }

  // Create or quick-edit a fan/community band page without official registration forms
  public upsertCommunityBand(
    band: Partial<CommunityBandRecord> & { name?: string; id?: string },
    options?: { isNew?: boolean; skipRemoteSync?: boolean; allowEmptyLineup?: boolean }
  ): CommunityBandRecord {
    const candidateName = (band.name || (band as any).band_name || '').trim();
    if (isDeletedOrZombieBand(candidateName) || isDeletedOrZombieBand(band.id)) {
      console.warn('[communityBands] Blocked upserting deleted or zombie band:', candidateName || band.id);
      return {
        id: band.id || generateUUID(),
        name: candidateName,
        band_name: candidateName,
        genre: 'Extreme Metal',
        created_at: new Date().toISOString(),
        verification_status: 'community_archive'
      } as CommunityBandRecord;
    }
    const all = this.getAll();
    const isExplicitNew = Boolean(options?.isNew);
    
    // 1. Exact ID lookup (only if not explicitly creating a brand-new band)
    let existingIndex = -1;
    if (!isExplicitNew && band.id) {
      existingIndex = all.findIndex((b) => b.id === band.id);
      if (existingIndex < 0) {
        const targetUUID = ensureUUID(band.id);
        existingIndex = all.findIndex((b) => ensureUUID(b.id) === targetUUID);
      }
    }

    // 2. Canonical Name lookup if not found by ID (only when NOT explicitly creating a new band, or when UUID/slug collides with existing local archive)
    if (existingIndex < 0 && candidateName && candidateName.toLowerCase() !== 'nexus artist') {
      const cleanCandidate = candidateName.toLowerCase().trim();
      const nameMatchIdx = all.findIndex((b) => {
        const bName = (b.name || (b as any).band_name || '').toLowerCase().trim();
        return bName === cleanCandidate;
      });
      if (!isExplicitNew && nameMatchIdx >= 0) {
        existingIndex = nameMatchIdx;
      }
    }

    const now = new Date().toISOString();
    let result: CommunityBandRecord;

    const resolvedAvatar = pickBestBandImage(band.avatar_url, band.logo_url, (band as any).avatar, (band as any).image);
    const resolvedCover = pickBestBandImage(band.cover_url, band.banner_url, (band as any).banner, (band as any).cover);
    const incomingLineup = band.lineup !== undefined ? parseBandLineup(band.lineup) : null;

    if (existingIndex >= 0 && !isExplicitNew) {
      const existing = all[existingIndex];
      const validName = (candidateName || existing.name || 'Nexus Artist').trim();
      const updatedMicroGenres = band.micro_genres || band.subgenres || existing.micro_genres || existing.subgenres || [];
      
      // Preserve discography: if incoming discography is explicitly passed as an array, respect it (even if empty when cleared)
      let discographyToSave: DiscographyRelease[];
      if (Array.isArray(band.discography)) {
        discographyToSave = band.discography;
      } else if (existing.discography && Array.isArray(existing.discography)) {
        discographyToSave = existing.discography;
      } else {
        const cached = loadBandDiscographyFromCache(existing.id, validName);
        discographyToSave = Array.isArray(cached) ? cached : (band.discography || []);
      }

      // Preserve lineup: if caller explicitly provided band.lineup (including an empty array []), honor it directly
      const existingLineup = parseBandLineup(existing.lineup);
      let lineupToSave: LineupMember[];
      if (incomingLineup !== null) {
        lineupToSave = incomingLineup;
      } else if (existing.lineup !== undefined && existing.lineup !== null) {
        lineupToSave = existingLineup;
      } else {
        const storedLineup = (existing.id ? safeLocalStorage.getItem(`nexus_core_band_lineup_${existing.id}`) : null) ||
                             (validName ? safeLocalStorage.getItem(`nexus_core_band_lineup_${validName.toLowerCase().trim()}`) : null) ||
                             (validName ? safeLocalStorage.getItem(`nexus_core_band_lineup_${validName.toLowerCase().trim().replace(/[^a-z0-9_-]+/g, '-')}`) : null);
        lineupToSave = storedLineup ? parseBandLineup(storedLineup) : [];
      }

      const existingBestAvatar = pickBestBandImage(existing.logo_url, existing.avatar_url, (existing as any).avatar, (existing as any).image);
      const existingBestCover = pickBestBandImage(existing.cover_url, existing.banner_url, (existing as any).banner, (existing as any).cover);
      const finalBestAvatar = resolvedAvatar || existingBestAvatar || existing.logo_url || existing.avatar_url;
      const finalBestCover = resolvedCover || existingBestCover || existing.cover_url || existing.banner_url;

      const updated: CommunityBandRecord = {
        ...existing,
        ...band,
        id: existing.id,
        name: validName,
        band_name: validName,
        genre: band.genre || existing.genre || 'Extreme Metal',
        micro_genres: updatedMicroGenres,
        subgenres: updatedMicroGenres,
        avatar_url: finalBestAvatar,
        logo_url: finalBestAvatar,
        avatar: finalBestAvatar,
        image: finalBestAvatar,
        cover_url: finalBestCover,
        banner_url: finalBestCover,
        founded_year: band.founded_year !== undefined ? band.founded_year : existing.founded_year,
        city: band.city !== undefined ? band.city : existing.city,
        state: band.state !== undefined ? band.state : existing.state,
        state_province: band.state_province !== undefined ? band.state_province : (band.state || existing.state_province || existing.state),
        country: band.country !== undefined ? band.country : existing.country,
        record_label: band.record_label !== undefined ? band.record_label : (band.label !== undefined ? band.label : (existing.record_label || existing.label)),
        label: band.label !== undefined ? band.label : (band.record_label !== undefined ? band.record_label : (existing.label || existing.record_label)),
        label_name: band.label_name !== undefined ? band.label_name : (existing.label_name || existing.record_label),
        bio: band.bio !== undefined ? band.bio : (existing.bio || (existing as any).description || ''),
        spotify: band.spotify || band.spotify_url || existing.spotify || existing.spotify_url || '',
        spotify_url: band.spotify_url || band.spotify || existing.spotify_url || existing.spotify || '',
        bandcamp: band.bandcamp || band.bandcamp_url || existing.bandcamp || existing.bandcamp_url || '',
        bandcamp_url: band.bandcamp_url || band.bandcamp || existing.bandcamp_url || existing.bandcamp || '',
        metal_archives_url: band.metal_archives_url || existing.metal_archives_url || '',
        youtube_url: band.youtube_url || band.featured_youtube_url || existing.youtube_url || existing.featured_youtube_url || '',
        featured_youtube_url: band.featured_youtube_url || band.youtube_url || existing.featured_youtube_url || existing.youtube_url || '',
        lineup: lineupToSave,
        discography: discographyToSave,
        creator_id: band.creator_id || existing.creator_id,
        verification_status: band.verification_status || existing.verification_status || 'community_archive'
      };
      all[existingIndex] = updated;
      this.saveToStorage(all);
      if (Array.isArray(discographyToSave)) {
        saveBandDiscographyToCache(updated.id, validName, discographyToSave);
        saveBandDiscographyToCache(existing.id, validName, discographyToSave);
      }
      if (lineupToSave.length > 0 || incomingLineup !== null) {
        const serializedLineup = JSON.stringify(lineupToSave);
        safeLocalStorage.setItem(`nexus_core_band_lineup_${updated.id}`, serializedLineup);
        safeLocalStorage.setItem(`nexus_core_band_lineup_${ensureUUID(updated.id)}`, serializedLineup);
        safeLocalStorage.setItem(`nexus_core_band_lineup_${existing.id}`, serializedLineup);
        if (validName) safeLocalStorage.setItem(`nexus_core_band_lineup_${validName.toLowerCase().trim()}`, serializedLineup);
      }
      if (updated.logo_url && !updated.logo_url.startsWith('data:')) {
        safeLocalStorage.setItem(`nexus_core_band_logo_${updated.id}`, updated.logo_url);
        safeLocalStorage.setItem(`nexus_core_band_logo_${existing.id}`, updated.logo_url);
      }
      if (updated.cover_url && !updated.cover_url.startsWith('data:')) {
        safeLocalStorage.setItem(`nexus_core_band_cover_${updated.id}`, updated.cover_url);
        safeLocalStorage.setItem(`nexus_core_band_cover_${existing.id}`, updated.cover_url);
      }
      if (typeof window !== 'undefined') {
        useCommunityBandsStore.getState().notifyUpdated(updated);
      }
      result = updated;
    } else {
      // BRAND NEW ENTRY - Guaranteed unique fresh UUID, never matching fallback strings or overwriting existing items
      const newId = (band.id && !all.some(b => b.id === band.id || ensureUUID(b.id) === ensureUUID(band.id)))
        ? ensureUUID(band.id)
        : generateUUID();

      const validName = (candidateName || 'Nexus Artist').trim();
      const initialMicroGenres = band.micro_genres || band.subgenres || (band.genre ? [band.genre] : ['Extreme Metal']);
      const initialLineup = incomingLineup || [];
      const newBand: CommunityBandRecord = {
        id: newId,
        name: validName,
        band_name: validName,
        genre: band.genre || 'Extreme Metal',
        micro_genres: initialMicroGenres,
        subgenres: initialMicroGenres,
        founded_year: band.founded_year || '',
        city: band.city || '',
        state: band.state || '',
        state_province: band.state_province || band.state || '',
        country: band.country || 'USA',
        record_label: band.record_label || band.label || band.label_name || '',
        label: band.label || band.record_label || band.label_name || '',
        label_name: band.label_name || band.record_label || band.label || '',
        bio: band.bio || 'Not written yet.',
        avatar_url: resolvedAvatar || '',
        logo_url: resolvedAvatar || '',
        avatar: resolvedAvatar || '',
        image: resolvedAvatar || '',
        cover_url: resolvedCover || '',
        banner_url: resolvedCover || '',
        spotify_url: band.spotify_url || band.spotify || '',
        bandcamp_url: band.bandcamp_url || band.bandcamp || '',
        metal_archives_url: band.metal_archives_url || '',
        youtube_url: band.youtube_url || band.featured_youtube_url || '',
        featured_youtube_url: band.featured_youtube_url || band.youtube_url || '',
        lineup: initialLineup,
        discography: band.discography || [],
        creator_id: band.creator_id,
        curated_by: band.curated_by || '@fan_archivist',
        curator_name: band.curator_name || 'Community Archivist',
        created_at: now,
        verification_status: 'community_archive',
        followers_count: band.followers_count || 120
      };
      all.unshift(newBand);
      this.saveToStorage(all);
      if (Array.isArray(newBand.discography) && newBand.discography.length > 0) {
        saveBandDiscographyToCache(newBand.id, validName, newBand.discography);
        saveBandDiscographyToCache(newId, validName, newBand.discography);
      }
      if (newBand.lineup && newBand.lineup.length > 0) {
        safeLocalStorage.setItem(`nexus_core_band_lineup_${newBand.id}`, JSON.stringify(newBand.lineup));
        safeLocalStorage.setItem(`nexus_core_band_lineup_${newId}`, JSON.stringify(newBand.lineup));
        if (validName) safeLocalStorage.setItem(`nexus_core_band_lineup_${validName.toLowerCase().trim()}`, JSON.stringify(newBand.lineup));
      } else if (options?.allowEmptyLineup && incomingLineup !== null) {
        safeLocalStorage.removeItem(`nexus_core_band_lineup_${newBand.id}`);
        safeLocalStorage.removeItem(`nexus_core_band_lineup_${newId}`);
        if (validName) safeLocalStorage.removeItem(`nexus_core_band_lineup_${validName.toLowerCase().trim()}`);
      }
      if (newBand.logo_url && !newBand.logo_url.startsWith('data:')) {
        safeLocalStorage.setItem(`nexus_core_band_logo_${newBand.id}`, newBand.logo_url);
        safeLocalStorage.setItem(`nexus_core_band_logo_${newId}`, newBand.logo_url);
      }
      if (newBand.cover_url && !newBand.cover_url.startsWith('data:')) {
        safeLocalStorage.setItem(`nexus_core_band_cover_${newBand.id}`, newBand.cover_url);
        safeLocalStorage.setItem(`nexus_core_band_cover_${newId}`, newBand.cover_url);
      }
      if (typeof window !== 'undefined') {
        useCommunityBandsStore.getState().notifyUpdated(newBand);
      }
      result = newBand;
    }

    // Proactively sync band row to Supabase 'bands' table & 'releases' table unless caller manages remote sync explicitly
    if (!options?.skipRemoteSync) {
      this.syncToSupabaseTables(result, options).catch((e) => {
        console.warn('[communityBands] Supabase remote sync notice:', e);
      });
    }

    return result;
  }

  // Safe delete method that purges from local and Supabase storage (strictly blocks PROTECTED_COMMUNITY_BANDS)
  public async deleteCommunityBand(bandId: string, force?: boolean): Promise<{ success: boolean; error?: string }> {
    const all = this.getAll();
    const targetUUID = ensureUUID(bandId);
    let idx = all.findIndex(b => b.id === bandId || ensureUUID(b.id) === targetUUID);
    if (idx < 0 && bandId) {
      idx = all.findIndex(b => (b.name || '').toLowerCase().trim() === bandId.toLowerCase().trim() || ((b as any).band_name || '').toLowerCase().trim() === bandId.toLowerCase().trim());
    }
    const matchedBand = idx >= 0 ? all[idx] : null;
    const candidateSlug = bandId ? bandId.toLowerCase().replace(/[^a-z0-9_-]+/g, '-') : '';
    const matchedName = matchedBand ? (matchedBand.name || (matchedBand as any).band_name || '').trim() : '';
    const matchedSlug = matchedBand ? ((matchedBand as any).custom_slug || (matchedBand as any).slug || '') : '';

    if (
      isProtectedCommunityBand(
        bandId,
        targetUUID,
        candidateSlug,
        matchedBand?.id,
        matchedName,
        matchedSlug
      )
    ) {
      const displayLabel = matchedName || bandId;
      const errMsg = `Protected community band "${displayLabel}" cannot be deleted.`;
      console.warn(`[communityBands] Blocked deleteCommunityBand: ${errMsg}`);
      return { success: false, error: errMsg };
    }

    // Record in deleted tracking set immediately to prevent resurrection from cached payloads
    markBandDeletedInStorage(bandId, bandId);
    markBandDeletedInStorage(targetUUID, bandId);
    if (candidateSlug) markBandDeletedInStorage(candidateSlug);

    if (idx < 0) {
      // Even if not in local array, execute remote delete on Supabase
      try {
        const client = getSupabase();
        if (client && bandId) {
          const cleanName = bandId.trim();
          await Promise.allSettled([
            client.from('bands').delete().ilike('band_name', cleanName),
            client.from('bands').delete().ilike('custom_slug', candidateSlug),
            client.from('bands').delete().eq('id', targetUUID)
          ]);
        }
      } catch {}
      purgeDeletedAndZombieBands();
      if (typeof window !== 'undefined') {
        useCommunityBandsStore.getState().notifyUpdated({ deletedId: bandId });
      }
      return { success: true };
    }

    const band = all[idx];
    const bName = (band.name || (band as any).band_name || '').trim();
    const bSlug = (band as any).custom_slug || (band as any).slug || (bName ? bName.toLowerCase().replace(/[^a-z0-9_-]+/g, '-') : '');

    // Clean up cached local storage items across all keys
    try {
      safeLocalStorage.removeItem(`nexus_core_band_lineup_${band.id}`);
      safeLocalStorage.removeItem(`nexus_core_band_lineup_${targetUUID}`);
      safeLocalStorage.removeItem(`nexus_core_band_lineup_${bandId}`);
      if (bName) safeLocalStorage.removeItem(`nexus_core_band_lineup_${bName.toLowerCase().trim()}`);
      safeLocalStorage.removeItem(`nexus_core_band_logo_${band.id}`);
      safeLocalStorage.removeItem(`nexus_core_band_logo_${targetUUID}`);
      safeLocalStorage.removeItem(`nexus_core_band_logo_${bandId}`);
      safeLocalStorage.removeItem(`nexus_core_band_cover_${band.id}`);
      safeLocalStorage.removeItem(`nexus_core_band_cover_${targetUUID}`);
      safeLocalStorage.removeItem(`nexus_core_band_cover_${bandId}`);
    } catch {}

    // Record in deleted tracking set to prevent resurrection from cached payloads
    markBandDeletedInStorage(band.id, bName);
    markBandDeletedInStorage(targetUUID, bName);
    if (bandId !== band.id) markBandDeletedInStorage(bandId, bName);
    if (bSlug) markBandDeletedInStorage(bSlug);

    const remaining = all.filter(b => 
      b.id !== band.id && 
      ensureUUID(b.id) !== targetUUID && 
      b.id !== bandId && 
      (b.name || '').toLowerCase().trim() !== bName.toLowerCase().trim()
    );
    this.saveToStorage(remaining);

    // Also purge from secondary local caches
    try {
      const commV2Raw = safeLocalStorage.getItem('nexus_community_bands_v2');
      if (commV2Raw) {
        const commV2 = JSON.parse(commV2Raw);
        if (Array.isArray(commV2)) {
          const filteredV2 = commV2.filter((b: any) => b && b.id !== band.id && ensureUUID(b.id) !== targetUUID && (b.name || b.band_name || '').toLowerCase().trim() !== bName.toLowerCase().trim());
          safeLocalStorage.setItem('nexus_community_bands_v2', JSON.stringify(filteredV2));
        }
      }
      const regRaw = safeLocalStorage.getItem('nexus_registered_bands');
      if (regRaw) {
        const reg = JSON.parse(regRaw);
        if (Array.isArray(reg)) {
          const filteredReg = reg.filter((b: any) => b && b.id !== band.id && ensureUUID(b.id) !== targetUUID && (b.name || b.band_name || '').toLowerCase().trim() !== bName.toLowerCase().trim());
          safeLocalStorage.setItem('nexus_registered_bands', JSON.stringify(filteredReg));
        }
      }
    } catch {}

    // Delete remote Supabase records and await completion
    try {
      const client = getSupabase();
      if (client) {
        const bandFilter = `id.eq.${band.id},id.eq.${targetUUID}`;
        const releaseFilter = `band_id.eq.${band.id},band_id.eq.${targetUUID}`;
        await Promise.allSettled([
          client.from('releases').delete().or(releaseFilter),
          client.from('bands').delete().or(bandFilter)
        ]);
        if (bSlug) {
          try {
            await client.from('bands').delete().eq('custom_slug', bSlug);
          } catch {}
        }
      }
    } catch (dbErr) {
      console.warn('Notice deleting remote band record:', dbErr);
    }

    if (typeof window !== 'undefined') {
      useCommunityBandsStore.getState().notifyUpdated({ id: band.id, deleted: true });
    }
    return { success: true };
  }

  // Background & explicit sync to live Supabase 'bands' & 'releases' tables and buckets
  // Serialized per band identity key so concurrent calls never race INSERT vs UPDATE
  public async syncToSupabaseTables(
    band: CommunityBandRecord | (Partial<CommunityBandRecord> & { id: string }),
    options?: { isNew?: boolean; allowEmptyLineup?: boolean }
  ): Promise<{ success: boolean; error?: string }> {
    const rawName = (band.name || (band as any).band_name || '').trim().toLowerCase();
    const rawSlug = ((band as any).custom_slug || (band as any).slug || rawName).trim().toLowerCase().replace(/[^a-z0-9_-]+/g, '-');
    const lockKey = rawSlug || (band.id ? ensureUUID(band.id) : 'default');

    const prevLock = this.syncLocks.get(lockKey) || Promise.resolve({ success: true });
    const runTask = prevLock.then(
      () => this.executeSyncToSupabaseTables(band, options),
      () => this.executeSyncToSupabaseTables(band, options)
    );
    this.syncLocks.set(lockKey, runTask);
    try {
      return await runTask;
    } finally {
      if (this.syncLocks.get(lockKey) === runTask) {
        this.syncLocks.delete(lockKey);
      }
    }
  }

  private async executeSyncToSupabaseTables(
    band: CommunityBandRecord | (Partial<CommunityBandRecord> & { id: string }),
    options?: { isNew?: boolean; allowEmptyLineup?: boolean }
  ): Promise<{ success: boolean; error?: string }> {
    const dispatchSyncLog = (message: string) => {
      console.log(`[Supabase Band Sync] ${message}`);
      try {
        window.dispatchEvent(new CustomEvent('nexus_band_sync_log', {
          detail: { message, timestamp: Date.now() }
        }));
      } catch {}
    };

    try {
      dispatchSyncLog('Initializing Supabase connection & resolving band name...');
      const client = getSupabase();
      if (!client) {
        dispatchSyncLog('Notice: Supabase client unavailable (offline / mock mode).');
        return { success: true };
      }

      const isExplicitNew = Boolean(options?.isNew);

      const existing = !isExplicitNew ? (this.getById(band.id || '') || (band.name ? this.findByName(band.name) : null)) : null;
      let resolvedBandName = (band.name || (band as any).band_name || existing?.name || existing?.band_name || '').trim();
      const rawTargetSlug = ((band as any).custom_slug || (band as any).slug || '').trim().toLowerCase();

      const KNOWN_SEEDED_NAMES: Record<string, string> = {
        'cordyceps': 'Cordyceps',
        'cranial-impalement': 'Cranial Impalement',
        'mortician': 'Mortician',
        'sanguisugabogg': 'Sanguisugabogg',
        'necrophagist': 'Necrophagist',
        'dying-fetus': 'Dying Fetus',
        'devourment': 'Devourment',
        'origin': 'Origin',
        'peelingflesh': 'PeelingFlesh',
        'putrid-pile': 'Putrid Pile',
        'lividity': 'Lividity',
        'aeon': 'Aeon',
        'hypocrisy': 'Hypocrisy',
        'cannibal-corpse': 'Cannibal Corpse',
        'cannibal corpse': 'Cannibal Corpse',
        'birdflesh': 'Birdflesh',
        'hate-eternal': 'Hate Eternal',
        'hate eternal': 'Hate Eternal',
        'scour': 'Scour',
        'squash-bowels': 'Squash Bowels',
        'squash bowels': 'Squash Bowels',
        'gorgasm': 'Gorgasm'
      };

      if (!resolvedBandName || resolvedBandName.toLowerCase() === 'nexus artist' || resolvedBandName.toLowerCase() === 'underground label') {
        if (rawTargetSlug && KNOWN_SEEDED_NAMES[rawTargetSlug]) {
          resolvedBandName = KNOWN_SEEDED_NAMES[rawTargetSlug];
        }
      }

      if ((!resolvedBandName || resolvedBandName.toLowerCase() === 'nexus artist' || resolvedBandName.toLowerCase() === 'underground label') && !isExplicitNew) {
        try {
          const archives = JSON.parse(safeLocalStorage.getItem(STORAGE_KEY) || '[]');
          const bId = band.id ? String(band.id) : '';
          const bUUID = band.id ? ensureUUID(band.id) : '';
          const found = archives.find((b: any) => b && (b.id === bId || ensureUUID(b.id) === bUUID || (rawTargetSlug && (b.custom_slug === rawTargetSlug || b.slug === rawTargetSlug))));
          if (found?.name || found?.band_name) {
            const n = (found.name || found.band_name).trim();
            if (n && n.toLowerCase() !== 'nexus artist' && n.toLowerCase() !== 'underground label') resolvedBandName = n;
          }
        } catch {}
      }

      if ((!resolvedBandName || resolvedBandName.toLowerCase() === 'nexus artist' || resolvedBandName.toLowerCase() === 'underground label') && !isExplicitNew) {
        try {
          const activeBandRaw = safeLocalStorage.getItem('nexus_active_band');
          if (activeBandRaw) {
            const parsed = JSON.parse(activeBandRaw);
            if (parsed?.name || parsed?.band_name) {
              const n = (parsed.name || parsed.band_name).trim();
              if (n && n.toLowerCase() !== 'nexus artist' && n.toLowerCase() !== 'underground label') resolvedBandName = n;
            }
          }
        } catch {}
      }

      if ((!resolvedBandName || resolvedBandName.toLowerCase() === 'nexus artist' || resolvedBandName.toLowerCase() === 'underground label') && rawTargetSlug) {
        resolvedBandName = KNOWN_SEEDED_NAMES[rawTargetSlug] || rawTargetSlug
          .split('-')
          .filter(Boolean)
          .map(w => w.charAt(0).toUpperCase() + w.slice(1))
          .join(' ');
      }

      if (
        !resolvedBandName ||
        ['artist', 'nexus artist', 'unnamed band', 'underground label', 'band-1', 'b1'].includes(
          resolvedBandName.toLowerCase().trim()
        )
      ) {
        dispatchSyncLog(`Aborted sync: refusing to insert blank placeholder band "${resolvedBandName || 'Artist'}".`);
        return { success: false, error: 'Valid band name is required before syncing to database.' };
      }

      const targetSlug = (rawTargetSlug || resolvedBandName).toLowerCase().trim().replace(/[^a-z0-9_-]+/g, '-');

      // Ensure stable deterministic UUID for bands table
      let bandUUID = (isExplicitNew || !band.id || band.id.startsWith('comm-band-'))
        ? (band.id ? ensureUUID(band.id) : generateUUID())
        : ensureUUID(band.id);

      // Always check if a row with this custom_slug already exists in Supabase to preserve its canonical UUID
      if (targetSlug && client) {
        try {
          const { data: slugRow } = await client.from('bands').select('id').eq('custom_slug', targetSlug).maybeSingle();
          if (slugRow?.id) {
            bandUUID = slugRow.id;
          }
        } catch {}
      }

      dispatchSyncLog(`Resolved target band "${resolvedBandName}" (UUID: ${bandUUID}, Mode: ${isExplicitNew ? 'INSERT/UPSERT' : 'UPDATE/UPSERT'}). Checking storage assets...`);

      // Auto-upload base64 images to community-bands bucket — never persist data: URIs to Postgres
      let finalAvatarUrl = pickBestBandImage(band.avatar_url, (band as any).logo_url, (band as any).avatar, (band as any).image, existing?.avatar_url, existing?.logo_url) || undefined;
      if (finalAvatarUrl && finalAvatarUrl.startsWith('data:')) {
        try {
          dispatchSyncLog('Uploading avatar/logo image to Supabase storage bucket...');
          const uploaded = await uploadCommunityBandMedia(finalAvatarUrl, bandUUID, 'logo');
          if (uploaded && !uploaded.startsWith('data:')) {
            finalAvatarUrl = uploaded;
            dispatchSyncLog('Avatar/logo successfully uploaded to storage.');
          } else {
            finalAvatarUrl = existing?.logo_url && !existing.logo_url.startsWith('data:') ? existing.logo_url : undefined;
            dispatchSyncLog('⚠️ Avatar storage upload failed; skipped inline base64 persistence.');
          }
        } catch (err) {
          console.warn('[communityBands] Avatar storage upload failed:', err);
          finalAvatarUrl = existing?.logo_url && !existing.logo_url.startsWith('data:') ? existing.logo_url : undefined;
          dispatchSyncLog('⚠️ Avatar storage upload failed; skipped inline base64 persistence.');
        }
      }

      let finalCoverUrl = pickBestBandImage(band.cover_url, (band as any).banner_url, (band as any).banner, (band as any).cover, existing?.cover_url, existing?.banner_url) || undefined;
      if (finalCoverUrl && finalCoverUrl.startsWith('data:')) {
        try {
          dispatchSyncLog('Uploading cover banner image to Supabase storage bucket...');
          const uploaded = await uploadCommunityBandMedia(finalCoverUrl, bandUUID, 'cover');
          if (uploaded && !uploaded.startsWith('data:')) {
            finalCoverUrl = uploaded;
            dispatchSyncLog('Cover banner successfully uploaded to storage.');
          } else {
            finalCoverUrl = existing?.cover_url && !existing.cover_url.startsWith('data:') ? existing.cover_url : undefined;
            dispatchSyncLog('⚠️ Cover banner storage upload failed; skipped inline base64 persistence.');
          }
        } catch (err) {
          console.warn('[communityBands] Cover banner storage upload failed:', err);
          finalCoverUrl = existing?.cover_url && !existing.cover_url.startsWith('data:') ? existing.cover_url : undefined;
          dispatchSyncLog('⚠️ Cover banner storage upload failed; skipped inline base64 persistence.');
        }
      }

      // Update local storage record with the uploaded storage URLs and all incoming band properties (bio, lineup, etc.)
      const all = this.getAll();
      const idx = all.findIndex(b => b.id === band.id || ensureUUID(b.id) === bandUUID || (resolvedBandName && (b.name || (b as any).band_name || '').toLowerCase().trim() === resolvedBandName.toLowerCase()));

      const incomingParsedLineup = band.lineup !== undefined ? parseBandLineup(band.lineup) : null;
      const resolvedLineup: LineupMember[] = (() => {
        if (incomingParsedLineup !== null && (incomingParsedLineup.length > 0 || options?.allowEmptyLineup)) {
          return incomingParsedLineup;
        }
        if (idx >= 0 && all[idx].lineup !== undefined && all[idx].lineup !== null) {
          const fromAll = parseBandLineup(all[idx].lineup);
          if (fromAll.length > 0) return fromAll;
        }
        if (existing?.lineup !== undefined && existing?.lineup !== null) {
          const fromExisting = parseBandLineup(existing.lineup);
          if (fromExisting.length > 0) return fromExisting;
        }
        const stored = (band.id ? safeLocalStorage.getItem(`nexus_core_band_lineup_${band.id}`) : null) ||
                       safeLocalStorage.getItem(`nexus_core_band_lineup_${bandUUID}`) ||
                       (resolvedBandName ? safeLocalStorage.getItem(`nexus_core_band_lineup_${resolvedBandName.toLowerCase().trim()}`) : null);
        return stored ? parseBandLineup(stored) : [];
      })();

      const safeMergedAvatar = pickBestBandImage(
        finalAvatarUrl,
        band.logo_url,
        band.avatar_url,
        idx >= 0 ? all[idx].logo_url : undefined,
        idx >= 0 ? all[idx].avatar_url : undefined
      ) || undefined;
      const safeMergedCover = pickBestBandImage(
        finalCoverUrl,
        band.cover_url,
        band.banner_url,
        idx >= 0 ? all[idx].cover_url : undefined,
        idx >= 0 ? all[idx].banner_url : undefined
      ) || undefined;

      const mergedRecord: CommunityBandRecord = {
        ...(idx >= 0 ? all[idx] : {}),
        ...band,
        id: bandUUID,
        name: resolvedBandName,
        band_name: resolvedBandName,
        lineup: resolvedLineup,
        genre: band.genre || (idx >= 0 ? all[idx].genre : undefined) || 'Extreme Metal',
        created_at: (idx >= 0 ? all[idx].created_at : undefined) || new Date().toISOString(),
        verification_status: band.verification_status || (idx >= 0 ? all[idx].verification_status : undefined) || 'community_archive',
        avatar_url: safeMergedAvatar,
        logo_url: safeMergedAvatar,
        avatar: safeMergedAvatar,
        image: safeMergedAvatar,
        cover_url: safeMergedCover,
        banner_url: safeMergedCover,
        bio: band.bio !== undefined ? band.bio : (idx >= 0 ? all[idx].bio : '')
      };

      if (idx >= 0) {
        all[idx] = mergedRecord;
      } else {
        all.push(mergedRecord);
      }
      this.saveToStorage(all);

      if (resolvedLineup.length > 0 || incomingParsedLineup !== null) {
        const serializedLineup = JSON.stringify(resolvedLineup);
        safeLocalStorage.setItem(`nexus_core_band_lineup_${bandUUID}`, serializedLineup);
        if (band.id) safeLocalStorage.setItem(`nexus_core_band_lineup_${band.id}`, serializedLineup);
        if (resolvedBandName) safeLocalStorage.setItem(`nexus_core_band_lineup_${resolvedBandName.toLowerCase().trim()}`, serializedLineup);
      }

      if (finalAvatarUrl && !finalAvatarUrl.startsWith('data:')) {
        safeLocalStorage.setItem(`nexus_core_band_logo_${bandUUID}`, finalAvatarUrl);
        if (band.id) safeLocalStorage.setItem(`nexus_core_band_logo_${band.id}`, finalAvatarUrl);
      }
      if (finalCoverUrl && !finalCoverUrl.startsWith('data:')) {
        safeLocalStorage.setItem(`nexus_core_band_cover_${bandUUID}`, finalCoverUrl);
        if (band.id) safeLocalStorage.setItem(`nexus_core_band_cover_${band.id}`, finalCoverUrl);
      }

      // 1. Sync to 'bands' table using schema resilience & sanitization with guaranteed non-null band_name
      const parsedYear = (band.founded_year !== undefined && band.founded_year !== null && String(band.founded_year).trim() !== '')
        ? parseInt(String(band.founded_year), 10)
        : ((existing?.founded_year !== undefined && existing?.founded_year !== null && String(existing?.founded_year).trim() !== '')
            ? parseInt(String(existing.founded_year), 10)
            : null);
      const validFoundedYear = (parsedYear && !isNaN(parsedYear) && parsedYear > 0) ? parsedYear : null;

      const rawBandGenres = band.micro_genres || band.subgenres || existing?.micro_genres || existing?.subgenres || (band.genre ? [band.genre] : ['Extreme Metal']);
      const sanitizedBandGenres = sanitizeMicroGenres(rawBandGenres);

      const rawRecordLabel = (band.record_label || band.label || band.label_name || existing?.record_label || existing?.label || existing?.label_name || '').trim() || null;

      const resolvedCreatorId = band.creator_id || band.claimed_by_user_id || existing?.creator_id || undefined;
      const rawBandPayload: Record<string, any> = {
        id: bandUUID,
        band_name: resolvedBandName,
        name: resolvedBandName,
        micro_genres: sanitizedBandGenres,
        founded_year: validFoundedYear,
        city: band.city !== undefined ? (band.city ? String(band.city).trim() : null) : (existing?.city || null),
        state_province: band.state_province || band.state || existing?.state_province || existing?.state || null,
        country: band.country !== undefined ? (band.country ? String(band.country).trim() : null) : (existing?.country || null),
        record_label: rawRecordLabel,
        ...(resolvedCreatorId ? { creator_id: resolvedCreatorId } : {}),
        bio: band.bio !== undefined ? (band.bio ? String(band.bio).trim() : '') : (existing?.bio || null),
        logo_url: finalAvatarUrl && !finalAvatarUrl.startsWith('data:') ? finalAvatarUrl : null,
        cover_url: finalCoverUrl && !finalCoverUrl.startsWith('data:') ? finalCoverUrl : null,
        spotify: band.spotify || band.spotify_url || existing?.spotify || existing?.spotify_url || null,
        bandcamp: band.bandcamp || band.bandcamp_url || existing?.bandcamp || existing?.bandcamp_url || null,
        metal_archives_url: band.metal_archives_url || existing?.metal_archives_url || null,
        featured_youtube_url: band.featured_youtube_url || band.youtube_url || existing?.featured_youtube_url || existing?.youtube_url || null,
        lineup: resolvedLineup,
        is_verified: (band as any).is_verified !== undefined ? Boolean((band as any).is_verified) : (((band as any).verification_status === 'verified_official') || (existing as any)?.is_verified || false),
        custom_slug: (targetSlug || resolvedBandName).toLowerCase().trim().replace(/[^a-z0-9_-]+/g, '-'),
        status: band.status || (band.is_split_up ? 'split-up' : (existing?.status || 'active')),
        is_split_up: Boolean(band.status === 'split-up' || band.is_split_up || existing?.status === 'split-up' || (existing as any)?.is_split_up),
        updated_at: new Date().toISOString()
      };

      dispatchSyncLog(`Executing upsertBandToDatabase (isNew: ${isExplicitNew}, members: ${resolvedLineup.length})...`);
      const bandResult = await upsertBandToDatabase(rawBandPayload, {
        isNew: isExplicitNew,
        allowEmptyLineup: options?.allowEmptyLineup
      });

      if (bandResult?.error) {
        console.error('[communityBands] Band upsert error:', bandResult.error);
        dispatchSyncLog(`❌ Band sync error: ${bandResult.error}`);
      } else {
        dispatchSyncLog(`✅ Band "${resolvedBandName}" (${resolvedLineup.length} members) synchronized to database successfully.`);
      }

      try {
        dispatchSyncLog('Flushing offline sync queue via processOfflineQueue()...');
        await processOfflineQueue();
        dispatchSyncLog('Offline sync queue flushed successfully.');
      } catch (err: any) {
        console.warn('[communityBands] Offline queue flush notice:', err);
        dispatchSyncLog(`Offline queue flush warning: ${err?.message || err}`);
      }

      if (bandResult?.error) {
        console.error('[communityBands] Band database sync error:', bandResult.error);
        dispatchSyncLog(`❌ Band database sync error: ${bandResult.error}`);
        return { success: false, error: bandResult.error };
      }

      useCommunityBandsStore.getState().notifyUpdated(mergedRecord);

      // 2. Sync discography albums to 'releases' table with strict batch upsert & duplicate filtering
      if (Array.isArray(band.discography)) {
        const releasePayloads: any[] = [];
        const seenReleaseIds = new Set<string>();

        if (band.discography.length > 0) {
          dispatchSyncLog(`Syncing discography (${band.discography.length} albums/releases) to Supabase "releases" table...`);

          for (const [idx, album] of band.discography.entries()) {
            const releaseId = ensureUUID(album.id || `rel-${bandUUID}-${idx}-${Date.now()}`);
            if (seenReleaseIds.has(releaseId)) {
              continue;
            }
            seenReleaseIds.add(releaseId);

            let albumCoverUrl = extractReleaseCover(album, resolvedBandName) || findMasterReleaseCover(album.title, resolvedBandName) || album.cover_url || album.cover_image || album.coverUrl || album.coverImage || album.image_url || null;
            if (albumCoverUrl && albumCoverUrl.startsWith('data:image')) {
              try {
                const uploaded = await uploadBase64ToStorage(albumCoverUrl, 'community-bands', `${bandUUID}-${idx}`, 'cover');
                albumCoverUrl = uploaded && !uploaded.startsWith('data:') ? uploaded : null;
              } catch (err) {
                console.warn('[communityBands] Release artwork storage upload failed:', err);
                albumCoverUrl = null;
              }
            }
            if (albumCoverUrl && albumCoverUrl.startsWith('data:')) {
              albumCoverUrl = null;
            }

            releasePayloads.push({
              id: releaseId,
              band_id: bandUUID,
              band: resolvedBandName,
              title: album.title || `Release ${idx + 1}`,
              type: album.type || 'album',
              release_date: album.year || String(new Date().getFullYear()),
              cover_image: albumCoverUrl || null,
              cover_url: albumCoverUrl || null,
              tracks: album.tracks || [],
              label: album.label || album.release_info || null,
              catalog_id: album.catalog_id || null,
              genre: band.genre,
              status: 'active',
              updated_at: new Date().toISOString()
            });
          }

          const batchResult = await upsertReleasesBatchToDatabase(releasePayloads, bandUUID);
          if (!batchResult.success) {
            console.warn('[communityBands] Batch discography releases notice:', batchResult.error);
            dispatchSyncLog(`Discography saved with local persistence: ${batchResult.error || 'Secured'}`);
          } else {
            dispatchSyncLog(`Success! Synchronized ${releasePayloads.length} release(s) for "${resolvedBandName}".`);
          }
        }

        if (band.discography.length === 0) {
          // Explicit wipe / clean slate: delete all releases in Supabase for this band
          try {
            dispatchSyncLog(`Wiping all remote releases for "${resolvedBandName}" from Supabase...`);
            if (bandUUID) {
              await client.from('releases').delete().eq('band_id', bandUUID);
            }
            if (band.id && band.id !== bandUUID) {
              await client.from('releases').delete().eq('band_id', band.id);
            }
            dispatchSyncLog(`All remote releases for "${resolvedBandName}" wiped from Supabase.`);
          } catch (wipeErr) {
            console.warn('[communityBands] Release wipe notice:', wipeErr);
          }
        } else if (releasePayloads.length > 0) {
          try {
            const isUuidStr = (val?: string | null) =>
              Boolean(val && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val.trim()));
            const targetBandIds = Array.from(
              new Set(
                [bandUUID, band.id]
                  .filter((v): v is string => isUuidStr(v ? String(v) : null))
                  .map((v) => String(v).trim())
              )
            );
            const { data: allRemoteReleases } = targetBandIds.length > 0
              ? await client
                  .from('releases')
                  .select('id, title, band_id')
                  .in('band_id', targetBandIds)
              : { data: [] as any[] };
            
            if (allRemoteReleases && Array.isArray(allRemoteReleases)) {
              const activeIds = new Set(releasePayloads.map(r => r.id));
              const activeTitles = new Set(releasePayloads.map(r => (r.title || '').toLowerCase().replace(/[^a-z0-9]/g, '')));

              const toDelete = allRemoteReleases.filter(r => {
                if (!r) return false;
                const rBandId = String(r.band_id || '').toLowerCase().trim();
                const matchesBand = (
                  rBandId === bandUUID.toLowerCase() ||
                  rBandId === String(band.id || '').toLowerCase()
                );
                if (!matchesBand) return false;
                const rNormTitle = (r.title || '').toLowerCase().replace(/[^a-z0-9]/g, '');
                return !activeIds.has(r.id) && !activeTitles.has(rNormTitle);
              });
              
              if (toDelete.length > 0) {
                const delIds = toDelete.map(r => r.id);
                dispatchSyncLog(`Pruning ${delIds.length} obsolete release(s) from Supabase...`);
                await client.from('releases').delete().in('id', delIds);
              }
            }
          } catch (pruneErr) {
            console.warn('[communityBands] Release pruning notice:', pruneErr);
          }
        }
      }

      dispatchSyncLog(`Success! Band "${resolvedBandName}" fully synced to Supabase.`);
      return { success: true };
    } catch (err: any) {
      console.warn('[communityBands] Error syncing to Supabase:', err);
      dispatchSyncLog(`Sync failed: ${err?.message || 'Database sync error'}`);
      return { success: false, error: err?.message || 'Database sync error' };
    }
  }

  // Fetch live Supabase 'bands' and 'releases' rows with schema-resilient selection and full alphabetical batch pagination
  public async fetchFromSupabase(options?: {
    page?: number;
    pageSize?: number;
    searchQuery?: string;
    authoritative?: boolean;
  }): Promise<CommunityBandRecord[]> {
    try {
      const client = getSupabase();
      if (!client) return this.getAll();

      const hasExplicitPagination =
        typeof options?.page === 'number' || typeof options?.pageSize === 'number';
      const cleanSearch = options?.searchQuery?.trim() || '';

      let bandsData: any[] = [];
      let bandsErr: any = null;

      if (hasExplicitPagination) {
        const page = options?.page ?? 0;
        const pageSize = Math.min(200, options?.pageSize ?? 50);
        const from = page * pageSize;
        const to = from + pageSize - 1;

        let bandsQuery = client
          .from('bands')
          .select(BAND_DETAIL_COLUMNS)
          .order('band_name', { ascending: true })
          .range(from, to);

        if (cleanSearch.length > 0) {
          const safeQ = cleanSearch.replace(/[,%()]/g, ' ').trim();
          if (safeQ) {
            bandsQuery = bandsQuery.or(`band_name.ilike.%${safeQ}%,city.ilike.%${safeQ}%,state_province.ilike.%${safeQ}%`);
          }
        }

        const res = await bandsQuery;
        bandsErr = res.error;
        if (Array.isArray(res.data)) bandsData = res.data;
      } else {
        const cacheKey = `communityBands:bands:${cleanSearch.toLowerCase()}`;
        if (options?.authoritative) {
          invalidateSupabaseQueryCache('communityBands:');
        }
        const cachedRows = await cachedSupabaseQuery(
          cacheKey,
          async () => {
            const PAGE_SIZE = 500;
            const MAX_PAGES = 25;
            const allRows: any[] = [];
            for (let page = 0; page < MAX_PAGES; page++) {
              const from = page * PAGE_SIZE;
              const to = from + PAGE_SIZE - 1;
              let bandsQuery = client
                .from('bands')
                .select(BAND_DETAIL_COLUMNS)
                .order('band_name', { ascending: true })
                .range(from, to);

              if (cleanSearch.length > 0) {
                const safeQ = cleanSearch.replace(/[,%()]/g, ' ').trim();
                if (safeQ) {
                  bandsQuery = bandsQuery.or(`band_name.ilike.%${safeQ}%,city.ilike.%${safeQ}%,state_province.ilike.%${safeQ}%`);
                }
              }

              const { data: batchData, error: batchErr } = await bandsQuery;
              if (batchErr || !Array.isArray(batchData)) {
                return { rows: allRows.length > 0 ? allRows : [], error: allRows.length > 0 ? null : batchErr };
              }
              allRows.push(...batchData);
              if (batchData.length < PAGE_SIZE) {
                break;
              }
            }
            return { rows: allRows, error: null };
          },
          60_000,
          (res) => !res.error && res.rows.length > 0
        );

        bandsErr = cachedRows.error;
        bandsData = cachedRows.rows;
      }

      if (bandsErr || !Array.isArray(bandsData)) {
        return this.getAll();
      }

      let releasesData: any[] = [];
      try {
        const fallbackReleases = await fetchReleasesFromDatabase();
        if (Array.isArray(fallbackReleases) && fallbackReleases.length > 0) {
          releasesData = fallbackReleases.map(r => ({
            id: r.id,
            band_id: r.band_id,
            band_name: r.band || r.band_name || r.artist || (r as any).artist_name || '',
            artist: r.artist || r.band || r.band_name || (r as any).artist_name || '',
            title: r.title,
            release_date: r.releaseDate || r.release_date,
            type: r.type,
            cover_image: r.coverImage || r.cover_image || r.coverUrl || r.cover_url,
            cover_url: r.coverUrl || r.cover_url || r.coverImage || r.cover_image,
            label: r.label,
            catalog_id: r.catalogId || r.catalog_id,
            tracks: r.tracks
          }));
        } else {
          releasesData = await cachedSupabaseQuery(
            'communityBands:releases:all',
            async () => {
              const PAGE_SIZE = 500;
              const MAX_PAGES = 25;
              const allRows: any[] = [];
              for (let page = 0; page < MAX_PAGES; page++) {
                const from = page * PAGE_SIZE;
                const to = from + PAGE_SIZE - 1;
                const { data: relData, error: relErr } = await client
                  .from('releases')
                  .select(RELEASE_LIST_COLUMNS)
                  .order('created_at', { ascending: false })
                  .range(from, to);
                if (relErr || !Array.isArray(relData)) break;
                allRows.push(...relData);
                if (relData.length < PAGE_SIZE) break;
              }
              return allRows;
            },
            60_000
          );
        }
      } catch (_) {
        const fallbackReleases = await fetchReleasesFromDatabase();
        if (Array.isArray(fallbackReleases)) releasesData = fallbackReleases;
      }

      const isAuthoritativeSync = Boolean(options?.authoritative && !cleanSearch && bandsData.length > 0);
      if (isAuthoritativeSync) {
        this.hasAuthoritativeCloudSync = true;
      }

      const updatedList: CommunityBandRecord[] = isAuthoritativeSync ? [] : [...this.getAll()];
      const cloudSyncedIds = new Set<string>();
      const deletedIds = getDeletedBandIds();

      for (const b of bandsData as any[]) {
        let bandName = (b.band_name || b.name || '').trim();
        const bSlug = (b.custom_slug || b.slug || '').trim().toLowerCase();
        if (!bandName && !bSlug) continue;

        let cleanBandName = bandName.toLowerCase().trim();
        const bId = String(b.id || '').trim();
        const bUUID = bId ? ensureUUID(bId) : '';

        // Immediate check: do not process or resurrect deleted or blank placeholder bands ('Artist', 'Nexus Artist', 'band-1')
        if (
          deletedIds.has(bId) ||
          deletedIds.has(bUUID) ||
          (cleanBandName && deletedIds.has(cleanBandName)) ||
          (bSlug && deletedIds.has(bSlug)) ||
          isDeletedOrZombieBand(bId) ||
          isDeletedOrZombieBand(bUUID) ||
          isDeletedOrZombieBand(cleanBandName) ||
          isDeletedOrZombieBand(bSlug) ||
          cleanBandName === 'artist' ||
          cleanBandName === 'nexus artist' ||
          cleanBandName === 'unnamed band' ||
          cleanBandName === 'underground label'
        ) {
          // Client-side filter only — never silently delete rows from Supabase during fetchFromSupabase.
          continue;
        }

        // Find associated releases by ID, UUID, canonical band name, slug, or Split collaborator participation
        const matchingReleases = Array.isArray(releasesData)
          ? releasesData.filter((r: any) => releaseIncludesBand(r, bId, bandName, bSlug))
          : [];

        const remoteDiscography: DiscographyRelease[] = matchingReleases.map((r: any) => {
          const splitShares = getReleaseSplitShares(r);
          const collabIds = getReleaseCollaboratorBandIds(r);
          return {
            id: r.id,
            title: r.title || 'Untitled Release',
            year: r.release_date || '',
            type: (r.type?.toLowerCase() || 'album') as any,
            cover_url: r.cover_url || r.cover_image || r.coverUrl || r.coverImage || r.image_url || '',
            cover_image: r.cover_image || r.cover_url || r.coverImage || r.coverUrl || r.image_url || '',
            coverUrl: r.cover_url || r.cover_image || r.coverUrl || r.coverImage || r.image_url || '',
            coverImage: r.cover_image || r.cover_url || r.coverImage || r.coverUrl || r.image_url || '',
            image_url: r.cover_image || r.cover_url || r.coverImage || r.coverUrl || r.image_url || '',
            release_info: r.label || '',
            catalog_id: r.catalog_id || '',
            label: r.label || '',
            tracks: Array.isArray(r.tracks) ? r.tracks : [],
            ...(splitShares.length > 0 ? { split_shares: splitShares, collaborator_band_ids: collabIds } : {}),
          } as DiscographyRelease;
        });

        const KNOWN_SEEDED_NAMES: Record<string, string> = {
          'aeon': 'Aeon',
          'hypocrisy': 'Hypocrisy',
          'cordyceps': 'Cordyceps',
          'cranial-impalement': 'Cranial Impalement',
          'mortician': 'Mortician',
          'sanguisugabogg': 'Sanguisugabogg',
          'necrophagist': 'Necrophagist',
          'dying-fetus': 'Dying Fetus',
          'devourment': 'Devourment',
          'origin': 'Origin',
          'peelingflesh': 'PeelingFlesh',
          'putrid-pile': 'Putrid Pile',
          'lividity': 'Lividity',
          'suffocation': 'Suffocation',
          'stabbing': 'Stabbing',
          'cannibal-corpse': 'Cannibal Corpse',
          'cannibal corpse': 'Cannibal Corpse',
          'extermination-dismemberment': 'Extermination Dismemberment',
          'extermination dismemberment': 'Extermination Dismemberment',
          'birdflesh': 'Birdflesh',
          'gorgasm': 'Gorgasm'
        };

        // Match existing band by ID (exact or UUID) or custom_slug or exact canonical name
        const existingIdx = updatedList.findIndex((x) => {
          if (x.id === b.id || (b.id && ensureUUID(x.id) === b.id) || (b.id && x.id === ensureUUID(b.id))) return true;
          const xSlug = ((x as any).custom_slug || (x as any).slug || '').trim().toLowerCase();
          if (bSlug && xSlug && bSlug === xSlug) return true;
          const xName = (x.name || (x as any).band_name || '').toLowerCase().trim();
          if (xName && cleanBandName && xName === cleanBandName && xName !== 'nexus artist' && xName !== 'underground label') return true;
          return false;
        });

        const existingItem = existingIdx >= 0 ? updatedList[existingIdx] : null;
        const seedMatch = INITIAL_COMMUNITY_BANDS.find((seed) => {
          if (b.id && (seed.id === b.id || ensureUUID(seed.id) === b.id)) return true;
          const sSlug = (seed.custom_slug || (seed.name || '').toLowerCase().replace(/[^a-z0-9_-]+/g, '-')).trim().toLowerCase();
          if (bSlug && sSlug === bSlug) return true;
          const sName = (seed.name || seed.band_name || '').toLowerCase().trim();
          if (cleanBandName && sName === cleanBandName && cleanBandName !== 'nexus artist' && cleanBandName !== 'underground label') return true;
          return false;
        });

        // Protect against accidental label / placeholder corruption (e.g. 'Underground Label', 'Nexus Artist')
        if (cleanBandName === 'underground label' || cleanBandName === 'nexus artist' || !cleanBandName) {
          if (existingItem?.name && existingItem.name.toLowerCase() !== 'underground label' && existingItem.name.toLowerCase() !== 'nexus artist') {
            bandName = existingItem.name;
          } else if (seedMatch?.name) {
            bandName = seedMatch.name;
          } else if (bSlug && KNOWN_SEEDED_NAMES[bSlug]) {
            bandName = KNOWN_SEEDED_NAMES[bSlug];
          } else if (bSlug) {
            bandName = bSlug.split('-').filter(Boolean).map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
          } else if (b.bio && b.bio.includes('archive and discography for ')) {
            const bioMatch = b.bio.match(/archive and discography for\s+([^.]+)/i);
            if (bioMatch && bioMatch[1]) bandName = bioMatch[1].trim();
          }
          cleanBandName = bandName.toLowerCase().trim();
        }

        const hasDbLineup = b.lineup !== null && b.lineup !== undefined && String(b.lineup).trim() !== '';
        const parsedLineup: LineupMember[] = parseBandLineup(b.lineup);

        const microGenres = Array.isArray(b.micro_genres)
          ? b.micro_genres
          : typeof b.micro_genres === 'string'
          ? b.micro_genres.split(',').map((s: string) => s.trim())
          : [];

        // Unified Supabase image resolution: check all canonical columns in priority order without Unsplash fallbacks
        const dbLogo = resolveCanonicalBandLogo(b);
        const hasDbLogo = dbLogo.length > 0;
        const resolvedAvatar = hasDbLogo
          ? dbLogo
          : resolveCanonicalBandLogo(seedMatch);

        const dbCover = resolveCanonicalBandCover(b);
        const hasDbCover = dbCover.length > 0;
        const resolvedCover = hasDbCover
          ? dbCover
          : resolveCanonicalBandCover(seedMatch);

        // Authoritative discography: merge Supabase releases with any richer local/cached imports so 20+ imported albums aren't overwritten by 4 seed rows
        const discoWiped = isDiscographyWiped(bId, bUUID, cleanBandName);
        const validRemote = discoWiped
          ? []
          : (remoteDiscography || []).filter(r => !isDeletedRelease(r.id, r.title, cleanBandName));
        const cachedLocalDisco = discoWiped
          ? []
          : loadBandDiscographyFromCache(bId || bUUID, cleanBandName).filter(
              r => !isDeletedRelease(r.id, r.title, cleanBandName)
            );
        const existingLocalDisco = discoWiped
          ? []
          : (existingItem?.discography || []).filter(
              r => !isDeletedRelease(r.id, r.title, cleanBandName)
            );
        const combinedCandidates = [
          ...validRemote,
          ...cachedLocalDisco,
          ...existingLocalDisco,
        ];
        const mergedDiscography: DiscographyRelease[] = discoWiped
          ? []
          : deduplicateDiscography(
              combinedCandidates.length > 0 ? combinedCandidates : (seedMatch?.discography || []),
              cleanBandName
            );

        if (mergedDiscography.length > 0) {
          saveBandDiscographyToCache(bId, cleanBandName, mergedDiscography);
          if (bUUID) saveBandDiscographyToCache(bUUID, cleanBandName, mergedDiscography);
        }

        // Authoritative lineup from Supabase: use non-empty DB lineup directly; if DB lineup is empty ('[]' or null),
        // only keep it empty if the user explicitly cleared it (tracked via isLineupIntentionallyCleared), otherwise heal from seedMatch!
        const isCleared = isLineupIntentionallyCleared(bId, bUUID, cleanBandName);
        const mergedLineup: LineupMember[] = parsedLineup.length > 0
          ? deduplicateLineup(parsedLineup)
          : isCleared
          ? []
          : deduplicateLineup(seedMatch?.lineup || []);

        const isOfficialVE = (b.id === 'cbddb810-259b-4230-9968-3d402dfdb872' || cleanBandName === 'virulent excision');
        const rawVerif = String(b.verification_status || existingItem?.verification_status || '').toLowerCase().trim();
        const resolvedVerification: BandVerificationStatus = isOfficialVE
          ? 'verified_official'
          : (b.is_verified === true || rawVerif === 'verified' || rawVerif === 'verified_official')
            ? (rawVerif === 'verified' ? 'verified' : 'verified_official')
            : (rawVerif === 'pending_verification' || rawVerif === 'claim_pending')
              ? (rawVerif as BandVerificationStatus)
              : (rawVerif === 'unclaimed' ? 'unclaimed' : 'community_archive');

        // Prioritize Supabase cloud data with absolute precedence
        const record: CommunityBandRecord = {
          id: b.id || existingItem?.id || bSlug || generateUUID(),
          name: b.band_name || b.name || existingItem?.name || bandName,
          band_name: b.band_name || b.name || existingItem?.name || bandName,
          custom_slug: b.custom_slug || existingItem?.custom_slug || seedMatch?.custom_slug,
          genre: b.genre || microGenres[0] || existingItem?.genre || seedMatch?.genre || 'Extreme Metal',
          subgenres: (microGenres.length > 0 ? microGenres : (existingItem?.subgenres && existingItem.subgenres.length > 0 ? existingItem.subgenres : (seedMatch?.subgenres || []))),
          micro_genres: (microGenres.length > 0 ? microGenres : (existingItem?.micro_genres && existingItem.micro_genres.length > 0 ? existingItem.micro_genres : (seedMatch?.micro_genres || []))),
          founded_year: b.founded_year ?? seedMatch?.founded_year ?? '',
          city: b.city ?? seedMatch?.city ?? '',
          state: b.state_province ?? b.state ?? seedMatch?.state ?? '',
          state_province: b.state_province ?? b.state ?? seedMatch?.state_province ?? seedMatch?.state ?? '',
          country: b.country ?? seedMatch?.country ?? 'USA',
          record_label: b.record_label ?? b.label_name ?? b.label ?? seedMatch?.record_label ?? seedMatch?.label ?? '',
          label: b.label ?? b.record_label ?? b.label_name ?? seedMatch?.label ?? seedMatch?.record_label ?? '',
          creator_id: b.creator_id || existingItem?.creator_id,
          owner_id: (b as any).owner_id ?? (existingItem as any)?.owner_id ?? null,
          is_verified: isOfficialVE || b.is_verified === true || resolvedVerification === 'verified' || resolvedVerification === 'verified_official',
          is_seeded: Boolean((b as any).is_seeded || (existingItem as any)?.is_seeded || seedMatch),
          claimed_by_user_id: (b as any).claimed_by_user_id ?? (existingItem as any)?.claimed_by_user_id ?? null,
          claim_token: (b as any).claim_token ?? (existingItem as any)?.claim_token ?? null,
          claim_submitted_at: (b as any).claim_submitted_at ?? (existingItem as any)?.claim_submitted_at ?? null,
          claim_metadata: (b as any).claim_metadata ?? (existingItem as any)?.claim_metadata ?? null,
          bio: (b.bio !== null && b.bio !== undefined && String(b.bio).trim() !== '') ? String(b.bio).trim() : (seedMatch?.bio || 'Not written yet.'),
          avatar_url: resolvedAvatar,
          logo_url: resolvedAvatar,
          image_url: resolvedAvatar,
          logo: resolvedAvatar,
          avatar: resolvedAvatar,
          image: resolvedAvatar,
          cover_url: resolvedCover,
          banner_url: resolvedCover,
          spotify_url: b.spotify ?? b.spotify_url ?? seedMatch?.spotify_url ?? '',
          bandcamp_url: b.bandcamp ?? b.bandcamp_url ?? seedMatch?.bandcamp_url ?? '',
          metal_archives_url: b.metal_archives_url ?? seedMatch?.metal_archives_url ?? '',
          youtube_url: b.featured_youtube_url ?? b.youtube_url ?? seedMatch?.youtube_url ?? '',
          featured_youtube_url: b.featured_youtube_url ?? b.youtube_url ?? seedMatch?.featured_youtube_url ?? '',
          lineup: mergedLineup,
          discography: mergedDiscography,
          curated_by: existingItem?.curated_by || seedMatch?.curated_by || '@fan_archivist',
          curator_name: existingItem?.curator_name || seedMatch?.curator_name || 'Community Archivist',
          created_at: b.created_at || existingItem?.created_at || seedMatch?.created_at || new Date().toISOString(),
          updated_at: b.updated_at || existingItem?.updated_at || new Date().toISOString(),
          status: b.status || ((b as any).is_split_up ? 'split-up' : (existingItem?.status || 'active')),
          is_split_up: Boolean(b.status === 'split-up' || (b as any).is_split_up || existingItem?.status === 'split-up' || (existingItem as any)?.is_split_up),
          verification_status: resolvedVerification,
          followers_count: b.followers_count ?? existingItem?.followers_count ?? seedMatch?.followers_count ?? 120
        };

        cloudSyncedIds.add(record.id);
        cloudSyncedIds.add(ensureUUID(record.id));

        // Update localStorage strictly as a read-through cache of Supabase (and purge stale logo/cover entries when missing in Supabase)
        try {
          if (hasDbLineup || mergedLineup.length > 0) {
            const serializedLineup = JSON.stringify(mergedLineup);
            if (record.id) safeLocalStorage.setItem(`nexus_core_band_lineup_${record.id}`, serializedLineup);
            if (bId) safeLocalStorage.setItem(`nexus_core_band_lineup_${bId}`, serializedLineup);
            if (bUUID) safeLocalStorage.setItem(`nexus_core_band_lineup_${bUUID}`, serializedLineup);
            if (cleanBandName) safeLocalStorage.setItem(`nexus_core_band_lineup_${cleanBandName}`, serializedLineup);
          }
          if (resolvedAvatar) {
            if (record.id) safeLocalStorage.setItem(`nexus_core_band_logo_${record.id}`, resolvedAvatar);
            if (bId) safeLocalStorage.setItem(`nexus_core_band_logo_${bId}`, resolvedAvatar);
            if (bUUID) safeLocalStorage.setItem(`nexus_core_band_logo_${bUUID}`, resolvedAvatar);
          } else {
            if (record.id) safeLocalStorage.removeItem(`nexus_core_band_logo_${record.id}`);
            if (bId) safeLocalStorage.removeItem(`nexus_core_band_logo_${bId}`);
            if (bUUID) safeLocalStorage.removeItem(`nexus_core_band_logo_${bUUID}`);
          }
          if (resolvedCover) {
            if (record.id) safeLocalStorage.setItem(`nexus_core_band_cover_${record.id}`, resolvedCover);
            if (bId) safeLocalStorage.setItem(`nexus_core_band_cover_${bId}`, resolvedCover);
            if (bUUID) safeLocalStorage.setItem(`nexus_core_band_cover_${bUUID}`, resolvedCover);
          } else {
            if (record.id) safeLocalStorage.removeItem(`nexus_core_band_cover_${record.id}`);
            if (bId) safeLocalStorage.removeItem(`nexus_core_band_cover_${bId}`);
            if (bUUID) safeLocalStorage.removeItem(`nexus_core_band_cover_${bUUID}`);
          }
        } catch {}

        if (existingIdx >= 0) {
          updatedList[existingIdx] = record;
        } else {
          updatedList.push(record);
        }
      }

      const byIdentity = new Map<string, CommunityBandRecord[]>();

      for (const item of updatedList) {
        if (!item || !item.id) continue;
        const normName = (item.name || (item as any).band_name || '').toLowerCase().trim();
        const itemUUID = ensureUUID(item.id);
        if (deletedIds.has(item.id) || deletedIds.has(itemUUID) || (normName && deletedIds.has(normName))) continue;
        const groupKey = (normName && normName !== 'nexus artist' && normName !== 'underground label') ? normName : `id-${itemUUID}`;

        const group = byIdentity.get(groupKey) || [];
        group.push(item);
        byIdentity.set(groupKey, group);
      }

      const dedupedList: CommunityBandRecord[] = [];
      const seenIds = new Set<string>();

      for (const group of byIdentity.values()) {
        if (group.length > 1) {
          group.sort((a, b) => {
            const isCloudA = cloudSyncedIds.has(a.id) || cloudSyncedIds.has(ensureUUID(a.id));
            const isCloudB = cloudSyncedIds.has(b.id) || cloudSyncedIds.has(ensureUUID(b.id));
            if (isCloudA !== isCloudB) return isCloudA ? -1 : 1;

            const isOfficialA = (a.id === 'cbddb810-259b-4230-9968-3d402dfdb872' || (a.name || '').toLowerCase() === 'virulent excision');
            const isOfficialB = (b.id === 'cbddb810-259b-4230-9968-3d402dfdb872' || (b.name || '').toLowerCase() === 'virulent excision');
            if (isOfficialA && !isOfficialB) return -1;
            if (!isOfficialA && isOfficialB) return 1;

            // Prioritize most recently updated record (cloud updates always supersede older local caches)
            const timeA = a.updated_at ? new Date(a.updated_at).getTime() : 0;
            const timeB = b.updated_at ? new Date(b.updated_at).getTime() : 0;
            if (timeB !== timeA) return timeB - timeA;

            const scoreA = (a.discography?.length || 0) * 10 +
              (a.lineup?.length || 0) * 2 +
              (a.creator_id ? 20 : 0) +
              (a.id.includes('-') && a.id.length >= 30 ? 15 : 0);

            const scoreB = (b.discography?.length || 0) * 10 +
              (b.lineup?.length || 0) * 2 +
              (b.creator_id ? 20 : 0) +
              (b.id.includes('-') && b.id.length >= 30 ? 15 : 0);

            return scoreB - scoreA;
          });
        }

        const winner = group[0];
        if (winner && !seenIds.has(winner.id) && !seenIds.has(ensureUUID(winner.id))) {
          seenIds.add(winner.id);
          seenIds.add(ensureUUID(winner.id));
          dedupedList.push(winner);
        }
      }

      const sortedDedupedList = dedupedList.slice().sort((a, b) => {
        const nameA = (a.name || (a as any).band_name || '').trim();
        const nameB = (b.name || (b as any).band_name || '').trim();
        return nameA.localeCompare(nameB, undefined, { sensitivity: 'base', numeric: true });
      });

      this.saveToStorage(sortedDedupedList);

      // Overwrite secondary local caches with authoritative Supabase data so stale local entries never persist
      try {
        const regRaw = safeLocalStorage.getItem('nexus_registered_bands');
        if (regRaw) {
          const regParsed = JSON.parse(regRaw);
          if (Array.isArray(regParsed)) {
            const byKey = new Map<string, CommunityBandRecord>();
            for (const rec of sortedDedupedList) {
              byKey.set(rec.id, rec);
              byKey.set(ensureUUID(rec.id), rec);
              if (rec.name) byKey.set(rec.name.toLowerCase().trim(), rec);
            }
            const refreshedReg = regParsed.map((old: any) => {
              const match = (old?.id && (byKey.get(old.id) || byKey.get(ensureUUID(old.id)))) ||
                            (old?.name && byKey.get(String(old.name).toLowerCase().trim())) ||
                            (old?.band_name && byKey.get(String(old.band_name).toLowerCase().trim()));
              return match ? { ...old, ...match } : old;
            });
            safeLocalStorage.setItem('nexus_registered_bands', JSON.stringify(refreshedReg));
          }
        }
      } catch {}

      if (typeof window !== 'undefined') {
        useCommunityBandsStore.getState().notifyUpdated(sortedDedupedList);
      }
      return sortedDedupedList;
    } catch (err) {
      console.warn('[communityBands] fetchFromSupabase exception:', err);
      return this.getAll();
    }
  }

  // Claim handover lifecycle: Handover archive to official band member with 100% data preservation
  public claimBandHandover(
    bandIdOrName: string,
    claimingUserId: string,
    mode?: string
  ): { success: boolean; bandRecord: CommunityBandRecord } {
    const all = this.getAll();
    const cleanSearch = bandIdOrName.toLowerCase().trim();
    const index = all.findIndex((b) => b.id === bandIdOrName || b.name.toLowerCase().trim() === cleanSearch);

    if (index === -1) {
      throw new Error(`Band ${bandIdOrName} not found in community archives.`);
    }

    const current = all[index];

    // Preserve 100% of existing community profile data (discography, lineup, bio, artwork, links, followers)
    const updated: CommunityBandRecord = {
      ...current,
      verification_status: 'verified_official',
      is_verified: true,
      owner_id: claimingUserId,
      creator_id: claimingUserId,
      claimed_by_user_id: claimingUserId,
      claimed_at: new Date().toISOString()
    };

    all[index] = updated;
    this.saveToStorage(all);
    useCommunityBandsStore.getState().notifyUpdated(updated);

    // Proactively sync handover state to Supabase
    this.syncToSupabaseTables(updated).catch(console.warn);

    // Automatically populate digital music player and physical release inventory with discography
    syncBandDiscographyToPhysicalAndDigital(updated).catch(console.warn);

    return { success: true, bandRecord: updated };
  }

  // Pending claim submission: records claim metadata & token WITHOUT granting owner_id or edit permissions
  // Supports both unclaimed band ownership claims AND alias-safe lineup member slot claims on verified bands
  public submitBandClaim(
    bandIdOrName: string,
    claimingUserId: string,
    payload: {
      claim_id?: string;
      claim_type?: 'band_ownership' | 'lineup_member';
      claim_token: string;
      claim_submitted_at?: string;
      band_role?: string;
      lineup_slot_id?: string | null;
      lineup_slot_index?: number | null;
      lineup_slot_name?: string | null;
      stage_name?: string | null;
      keep_existing_lineup_name?: boolean;
      contact_email?: string;
      bandcamp_url?: string;
      instagram_url?: string;
      facebook_url?: string;
      metal_archives_url?: string;
      proof_notes?: string;
      claimant_name?: string;
    }
  ): CommunityBandRecord {
    const all = this.getAll();
    const cleanSearch = bandIdOrName.toLowerCase().trim();
    const index = all.findIndex(
      (b) =>
        b.id === bandIdOrName ||
        ensureUUID(b.id) === ensureUUID(bandIdOrName) ||
        b.name.toLowerCase().trim() === cleanSearch
    );

    if (index === -1) {
      throw new Error(`Band ${bandIdOrName} not found in community archives.`);
    }

    const current = all[index];
    const currentStatus = String(current.verification_status || '').toLowerCase();
    const isAlreadyVerified = Boolean(
      current.is_verified || currentStatus === 'verified' || currentStatus === 'verified_official'
    );
    const isLineupMemberClaim = payload.claim_type === 'lineup_member';
    const submittedAt = payload.claim_submitted_at || new Date().toISOString();

    // Allow bandmates to submit an alias-safe lineup slot claim on an already-verified band
    // without disturbing the band's verified ownership or locking the page
    if (isAlreadyVerified) {
      if (!isLineupMemberClaim) {
        throw new Error('This band page is already verified. Select a lineup slot to claim your bandmate role.');
      }
      const existingLineupClaims = Array.isArray(current.pending_lineup_claims)
        ? current.pending_lineup_claims
        : [];
      const claimId = payload.claim_id || `lc-${claimingUserId.slice(0, 8)}-${Date.now()}`;
      const newLineupClaim = {
        claim_id: claimId,
        claim_type: 'lineup_member' as const,
        band_id: current.id,
        band_name: current.name || current.band_name || 'Band',
        claimed_by_user_id: claimingUserId,
        claimant_name: payload.claimant_name || '',
        band_role: payload.band_role || 'Member',
        lineup_slot_id: payload.lineup_slot_id ?? null,
        lineup_slot_index: payload.lineup_slot_index ?? null,
        lineup_slot_name: payload.lineup_slot_name ?? null,
        stage_name: payload.stage_name ?? null,
        keep_existing_lineup_name: payload.keep_existing_lineup_name !== false,
        contact_email: payload.contact_email || '',
        bandcamp_url: payload.bandcamp_url || '',
        instagram_url: payload.instagram_url || '',
        facebook_url: payload.facebook_url || '',
        metal_archives_url: payload.metal_archives_url || '',
        proof_notes: payload.proof_notes || '',
        claim_token: payload.claim_token,
        claim_submitted_at: submittedAt,
        verification_status: 'pending_verification',
      };
      const filtered = existingLineupClaims.filter(
        (c: any) =>
          String(c?.claimed_by_user_id || '') !== String(claimingUserId) ||
          String(c?.lineup_slot_name || '').toLowerCase() !== String(payload.lineup_slot_name || '').toLowerCase()
      );
      const updated: CommunityBandRecord = {
        ...current,
        pending_lineup_claims: [newLineupClaim, ...filtered],
      };
      all[index] = updated;
      this.saveToStorage(all);
      if (typeof window !== 'undefined') {
        useCommunityBandsStore.getState().notifyUpdated(updated);
        window.dispatchEvent(new CustomEvent('nexus_band_claims_updated', { detail: updated }));
      }
      return updated;
    }

    if (currentStatus === 'pending_verification' || currentStatus === 'claim_pending') {
      throw new Error('Verification is already pending for this band page.');
    }

    const updated: CommunityBandRecord = {
      ...current,
      verification_status: 'pending_verification',
      is_verified: false,
      claimed_by_user_id: claimingUserId,
      claim_token: payload.claim_token,
      claim_submitted_at: submittedAt,
      claim_metadata: {
        claim_id: payload.claim_id || `claim-${current.id}-${Date.now()}`,
        claim_type: payload.claim_type || 'band_ownership',
        band_role: payload.band_role || '',
        lineup_slot_id: payload.lineup_slot_id ?? null,
        lineup_slot_index: payload.lineup_slot_index ?? null,
        lineup_slot_name: payload.lineup_slot_name ?? null,
        stage_name: payload.stage_name ?? null,
        keep_existing_lineup_name: payload.keep_existing_lineup_name !== false,
        contact_email: payload.contact_email || '',
        bandcamp_url: payload.bandcamp_url || '',
        instagram_url: payload.instagram_url || '',
        facebook_url: payload.facebook_url || '',
        metal_archives_url: payload.metal_archives_url || '',
        proof_notes: payload.proof_notes || '',
        claimant_name: payload.claimant_name || '',
      },
    };

    all[index] = updated;
    this.saveToStorage(all);
    if (typeof window !== 'undefined') {
      useCommunityBandsStore.getState().notifyUpdated(updated);
      window.dispatchEvent(new CustomEvent('nexus_band_claims_updated', { detail: updated }));
    }
    return updated;
  }

  public approveBandClaim(
    bandIdOrName: string,
    claimingUserId?: string,
    options?: {
      claimId?: string;
      claimType?: 'band_ownership' | 'lineup_member';
      keepExistingLineupName?: boolean;
      lineupSlotId?: string | null;
      lineupSlotIndex?: number | null;
      lineupSlotName?: string | null;
      stageName?: string | null;
      accountName?: string | null;
      bandRole?: string | null;
      avatarUrl?: string | null;
    }
  ): CommunityBandRecord | null {
    const all = this.getAll();
    const cleanSearch = bandIdOrName.toLowerCase().trim();
    const index = all.findIndex(
      (b) =>
        b.id === bandIdOrName ||
        ensureUUID(b.id) === ensureUUID(bandIdOrName) ||
        b.name.toLowerCase().trim() === cleanSearch
    );
    if (index === -1) return null;

    const current = all[index];
    const isLineupOnly = options?.claimType === 'lineup_member' && Boolean(current.is_verified || current.owner_id);
    const meta = current.claim_metadata || {};
    const pendingLineupList = Array.isArray(current.pending_lineup_claims) ? current.pending_lineup_claims : [];
    const matchedPendingLineup = isLineupOnly
      ? pendingLineupList.find(
          (c: any) =>
            (options?.claimId && String(c?.claim_id || '') === String(options.claimId)) ||
            (claimingUserId && String(c?.claimed_by_user_id || '') === String(claimingUserId))
        )
      : null;

    const resolvedClaimantId =
      claimingUserId ||
      matchedPendingLineup?.claimed_by_user_id ||
      current.claimed_by_user_id ||
      current.creator_id ||
      '';

    const slotId = options?.lineupSlotId ?? matchedPendingLineup?.lineup_slot_id ?? meta.lineup_slot_id ?? null;
    const slotIndex = options?.lineupSlotIndex ?? matchedPendingLineup?.lineup_slot_index ?? meta.lineup_slot_index ?? null;
    const slotName = options?.lineupSlotName ?? matchedPendingLineup?.lineup_slot_name ?? meta.lineup_slot_name ?? null;
    const stageName = options?.stageName ?? matchedPendingLineup?.stage_name ?? meta.stage_name ?? null;
    const accountName = options?.accountName ?? matchedPendingLineup?.claimant_name ?? meta.claimant_name ?? null;
    const bandRole = options?.bandRole ?? matchedPendingLineup?.band_role ?? meta.band_role ?? 'Member';
    const keepExistingLineupName =
      options?.keepExistingLineupName ??
      matchedPendingLineup?.keep_existing_lineup_name ??
      meta.keep_existing_lineup_name ??
      true;

    const shouldBindLineup = Boolean(
      resolvedClaimantId && (slotId !== null || slotIndex !== null || slotName || stageName || isLineupOnly)
    );
    const updatedLineup = shouldBindLineup
      ? applyClaimedUserToLineup(current.lineup, {
          userId: resolvedClaimantId,
          accountName,
          stageName,
          bandRole,
          lineupSlotId: slotId,
          lineupSlotIndex: slotIndex,
          lineupSlotName: slotName,
          keepExistingLineupName,
          avatarUrl: options?.avatarUrl || null,
        })
      : current.lineup;

    const remainingPendingLineup = isLineupOnly
      ? pendingLineupList.filter(
          (c: any) =>
            !(
              (options?.claimId && String(c?.claim_id || '') === String(options.claimId)) ||
              (resolvedClaimantId && String(c?.claimed_by_user_id || '') === String(resolvedClaimantId))
            )
        )
      : pendingLineupList;

    const updated: CommunityBandRecord = isLineupOnly
      ? {
          ...current,
          lineup: updatedLineup,
          pending_lineup_claims: remainingPendingLineup,
          updated_at: new Date().toISOString(),
        }
      : {
          ...current,
          lineup: updatedLineup,
          owner_id: resolvedClaimantId || null,
          creator_id: resolvedClaimantId || current.creator_id,
          claimed_by_user_id: resolvedClaimantId || current.claimed_by_user_id,
          verification_status: 'verified',
          is_verified: true,
          claimed_at: new Date().toISOString(),
        };

    all[index] = updated;
    this.saveToStorage(all);
    if (typeof window !== 'undefined') {
      useCommunityBandsStore.getState().notifyUpdated(updated);
      window.dispatchEvent(new CustomEvent('nexus_band_claims_updated', { detail: updated }));
    }
    this.syncToSupabaseTables(updated).catch(console.warn);
    if (!isLineupOnly) {
      syncBandDiscographyToPhysicalAndDigital(updated).catch(console.warn);
    }
    return updated;
  }

  public rejectBandClaim(bandIdOrName: string, claimId?: string): CommunityBandRecord | null {
    const all = this.getAll();
    const cleanSearch = bandIdOrName.toLowerCase().trim();
    const index = all.findIndex(
      (b) =>
        b.id === bandIdOrName ||
        ensureUUID(b.id) === ensureUUID(bandIdOrName) ||
        b.name.toLowerCase().trim() === cleanSearch
    );
    if (index === -1) return null;

    const current = all[index];
    if (claimId && Array.isArray(current.pending_lineup_claims) && current.pending_lineup_claims.some((c: any) => String(c?.claim_id || '') === String(claimId))) {
      const updated: CommunityBandRecord = {
        ...current,
        pending_lineup_claims: current.pending_lineup_claims.filter((c: any) => String(c?.claim_id || '') !== String(claimId)),
      };
      all[index] = updated;
      this.saveToStorage(all);
      if (typeof window !== 'undefined') {
        useCommunityBandsStore.getState().notifyUpdated(updated);
        window.dispatchEvent(new CustomEvent('nexus_band_claims_updated', { detail: updated }));
      }
      return updated;
    }

    const updated: CommunityBandRecord = {
      ...current,
      verification_status: 'unclaimed',
      is_verified: false,
      owner_id: null,
      claimed_by_user_id: null,
      claim_token: null,
      claim_submitted_at: null,
      claim_metadata: null,
    };

    all[index] = updated;
    this.saveToStorage(all);
    if (typeof window !== 'undefined') {
      useCommunityBandsStore.getState().notifyUpdated(updated);
      window.dispatchEvent(new CustomEvent('nexus_band_claims_updated', { detail: updated }));
    }
    return updated;
  }

  // Update specific fields of a band profile (e.g. cover art, bio, links) with guaranteed band_name
  public async updateBand(bandId: string, updates: Partial<CommunityBandRecord>): Promise<CommunityBandRecord> {
    const existing = this.getById(bandId) || (updates.name ? this.findByName(updates.name) : null);
    const resolvedName = (updates.name || (updates as any).band_name || existing?.name || existing?.band_name || 'Nexus Artist').trim();
    
    const updatedRecord = this.upsertCommunityBand({
      ...updates,
      id: bandId,
      name: resolvedName,
      band_name: resolvedName
    });

    await this.syncToSupabaseTables(updatedRecord);
    return updatedRecord;
  }

  // Quick helper to update cover banner artwork
  public async updateCoverArt(bandId: string, coverUrl: string): Promise<CommunityBandRecord> {
    return this.updateBand(bandId, { cover_url: coverUrl });
  }

  // Quick helper to update avatar/logo artwork
  public async updateAvatar(bandId: string, avatarUrl: string): Promise<CommunityBandRecord> {
    return this.updateBand(bandId, { avatar_url: avatarUrl });
  }

  // Wipes all albums for a band from localStorage, in-memory records, and Supabase releases table for a fresh start
  public async wipeBandDiscography(bandId: string, bandName?: string): Promise<boolean> {
    const cleanId = String(bandId || '').trim();
    const bandUUID = ensureUUID(cleanId);
    const resolvedName = bandName || cleanId;
    const cleanNameLower = resolvedName.toLowerCase().trim();

    // Mark intentionally wiped so hardcoded seed albums do not auto-resurrect before re-import
    markDiscographyWiped(cleanId, resolvedName, true);
    if (bandUUID !== cleanId) markDiscographyWiped(bandUUID, resolvedName, true);

    // 1. Clear all localStorage discography cache keys
    clearBandDiscographyFromCache(cleanId, resolvedName);
    if (bandUUID !== cleanId) clearBandDiscographyFromCache(bandUUID, resolvedName);

    // Also purge this band's releases from nexus_core_releases_cache
    try {
      const rawCache = safeLocalStorage.getItem('nexus_core_releases_cache');
      if (rawCache) {
        const parsedCache = JSON.parse(rawCache);
        if (Array.isArray(parsedCache)) {
          const filteredCache = parsedCache.filter((r: any) => {
            if (!r) return false;
            const rBandId = String(r.band_id || '').trim();
            const rBandName = String(r.band || r.band_name || r.artist || '').toLowerCase().trim();
            if (rBandId === cleanId || rBandId === bandUUID) return false;
            if (cleanNameLower && rBandName === cleanNameLower) return false;
            return true;
          });
          safeLocalStorage.setItem('nexus_core_releases_cache', JSON.stringify(filteredCache));
        }
      }
    } catch {}

    // 2. Clear discography in memoryBands and community band archives
    this.memoryBands = this.memoryBands.map((b) => {
      const matches =
        b.id === cleanId ||
        ensureUUID(b.id) === bandUUID ||
        (cleanNameLower && (b.name || '').toLowerCase().trim() === cleanNameLower);
      return matches ? { ...b, discography: [] } : b;
    });

    const stored = safeLocalStorage.getItem(STORAGE_KEY);
    if (stored) {
      try {
        const bands = JSON.parse(stored);
        if (Array.isArray(bands)) {
          const updated = bands.map((b: CommunityBandRecord) => {
            const matches = b.id === cleanId || ensureUUID(b.id) === bandUUID || (resolvedName && (b.name || '').toLowerCase() === resolvedName.toLowerCase());
            if (matches) {
              return { ...b, discography: [] };
            }
            return b;
          });
          safeLocalStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
        }
      } catch {}
    }

    // 3. Clear from Supabase releases table
    try {
      const client = getSupabase();
      if (client) {
        if (bandUUID) {
          await client.from('releases').delete().eq('band_id', bandUUID);
        }
        if (cleanId && cleanId !== bandUUID) {
          await client.from('releases').delete().eq('band_id', cleanId);
        }
      }
    } catch (e) {
      console.warn('[communityBands] Wipe Supabase releases warning:', e);
    }

    // 4. Dispatch update events
    if (typeof window !== 'undefined') {
      useCommunityBandsStore.getState().notifyUpdated({ id: cleanId, name: resolvedName, discography: [] });
      window.dispatchEvent(new CustomEvent('nexus_community_releases_updated', {
        detail: { band_id: cleanId, releases: [] }
      }));
    }

    return true;
  }

  // Push all local community bands and discographies to Supabase tables with unique UUIDs
  public async syncAllToSupabase(progressCallback?: (curr: number, total: number, bandName: string) => void): Promise<{ success: boolean; syncedCount: number; errors: string[] }> {
    const client = getSupabase();
    if (client && typeof client.auth?.getSession === 'function') {
      try {
        const { data: sessionData } = await client.auth.getSession();
        if (!sessionData?.session?.user?.id) {
          return {
            success: false,
            syncedCount: 0,
            errors: ['Sign in required to sync bands to Supabase.'],
          };
        }
      } catch (_) {}
    }

    const all = this.getAll();
    let syncedCount = 0;
    const errors: string[] = [];

    for (let i = 0; i < all.length; i++) {
      const b = all[i];
      try {
        progressCallback?.(i + 1, all.length, b.name);
        const res = await this.syncToSupabaseTables(b);
        if (res.success) {
          syncedCount++;
        } else if (res.error) {
          errors.push(`${b.name}: ${res.error}`);
          if (/row-level security|sign in required/i.test(res.error)) {
            const remaining = all.length - (i + 1);
            if (remaining > 0) {
              errors.push(`Stopped after RLS/auth rejection (${remaining} remaining bands skipped).`);
            }
            break;
          }
        }
      } catch (err: any) {
        errors.push(`${b.name}: ${err?.message || err}`);
      }
    }

    return { success: errors.length === 0, syncedCount, errors };
  }
}

export const communityBandManager = CommunityBandManager.getInstance();
