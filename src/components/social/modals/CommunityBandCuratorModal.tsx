import React, { useState, useEffect, useLayoutEffect, useRef, useMemo } from 'react';
import {
  X,
  Plus,
  Edit2,
  Trash2,
  Disc,
  Music,
  MapPin,
  Globe,
  ExternalLink,
  ShieldCheck,
  Users,
  Sparkles,
  Save,
  Check,
  Search,
  Upload,
  Info,
  Image as ImageIcon,
  Loader2,
  Youtube,
  Play,
  UserPlus,
  Clock,
  Tag,
  ListMusic,
  ChevronDown,
  ChevronUp,
  ArrowLeft,
  ShieldAlert,
  AlertCircle,
  Database,
  RefreshCw,
  Camera,
  ClipboardPaste,
  Wand2,
  Filter,
  ArrowUpDown,
  Eye,
  Mail,
  Link2,
  CheckCircle2,
  XCircle
} from 'lucide-react';
import { useSessionStore } from '../../../store/useSessionStore';
import { useCommunityBandsStore } from '../../../store/useCommunityBandsStore';
import { useModalStore } from '../../../store/useModalStore';
import {
  communityBandManager,
  CommunityBandRecord,
  LineupMember,
  DiscographyRelease,
  DiscographyTrack,
  saveBandDiscographyToCache,
  loadBandDiscographyFromCache,
  clearBandDiscographyFromCache,
  isDiscographyWiped,
  deduplicateDiscography,
  deduplicateLineup,
  markReleaseDeletedInStorage,
  resolveAuthenticReleaseYear,
  findMasterReleaseCover,
  isValidCoverUrl,
  isValidBandImageUrl,
  pickBestBandImage,
  resolveCanonicalBandLogo,
  resolveCanonicalBandCover,
  isGorgasmBand,
  isStaleGorgasmLineup,
  parseBandLineup,
  GORGASM_OFFICIAL_LOGO,
  GORGASM_OFFICIAL_LINEUP
} from '../../../lib/communityBands';
import { deleteReleaseFromDatabase } from '../../../services/releasesService';
import { parseDiscographyFromImageOrText } from '../../../services/metalArchivesScraper';
import { uploadBase64ToStorage, generateUUID, ensureUUID } from '../../../supabase';
import { BAND_DETAIL_COLUMNS, RELEASE_LIST_COLUMNS } from '../../../lib/supabaseQueryCache';
import { MASTER_GENRES } from '../../../constants/genres';
import { MetalArchivesImportModal } from './MetalArchivesImportModal';
import { authFetch, isClientAdmin } from '../../../utils/apiConfig';
import { isBandClaimPending } from '../../../utils/bandClaimUtils';
import { applyVerifiedBandClaimTrial } from '../../../utils/trialUtils';
import { resolveObsidianWorkspaceTheme } from '../../../utils/obsidianWorkspaceTheme';
import {
  type CommunityBandDraft,
  buildOfflineUrlPrefill,
  clearCommunityBandDraft,
  findSimilarCommunityBands,
  getPendingSyncBandTokens,
  isBandPendingOfflineSync,
  loadCommunityBandDraft,
  saveCommunityBandDraft,
} from '../../../utils/bandProfileUtils';
import {
  CommunityLabelRecord,
  fetchLabelsFromDatabase,
} from '../../../services/labelService';
import { CommunityLabelsTab } from './CommunityLabelsTab';

const getReleaseCoverUrl = (r: any, bandName?: string): string => {
  if (!r) return '';
  const candidateKeys = [
    'cover_url', 'cover_image', 'coverUrl', 'coverImage',
    'image_url', 'imageUrl', 'artwork_url', 'artworkUrl',
    'artwork', 'cover', 'image'
  ];
  for (const k of candidateKeys) {
    const val = r[k];
    if (typeof val === 'string' && val.trim().length > 0 && !val.includes('undefined') && !val.includes('null')) {
      if (isValidCoverUrl(val)) {
        return val.trim();
      }
    }
  }
  if (r.title) {
    const fallback = findMasterReleaseCover(r.title, bandName || r.artist || r.band_name);
    if (fallback) return fallback;
  }
  return '';
};
import { resolvePublicBandData, enrichBandMetadataAsync } from '../../../services/bandEnrichmentService';
import { getSupabase } from '../../../services/clientService';
import { BandActivityStatus, resolveBandStatus, getBandStatusLabel, getBandStatusBadgeClass } from '../../../utils/bandProfileUtils';

const INSTRUMENT_ROLE_PRESETS = [
  'Vocals',
  'Guitars',
  'Lead Guitar',
  'Rhythm Guitar',
  'Bass',
  'Drums',
  'Guitars, Vocals',
  'Bass, Vocals',
];

const ACTIVITY_STATUS_OPTIONS: { value: BandActivityStatus; label: string; activeClass: string }[] = [
  { value: 'active', label: 'Active', activeClass: 'bg-emerald-500 text-black border-emerald-400 shadow-sm' },
  { value: 'on-hold', label: 'On Hold', activeClass: 'bg-amber-500 text-black border-amber-400 shadow-sm' },
  { value: 'split-up', label: 'Split-Up', activeClass: 'bg-rose-500 text-white border-rose-400 shadow-sm' },
  { value: 'unknown', label: 'Unknown', activeClass: 'bg-zinc-300 text-black border-zinc-200 shadow-sm' },
];

const RELEASE_TYPE_OPTIONS: { value: 'album' | 'ep' | 'single' | 'demo'; label: string }[] = [
  { value: 'album', label: 'Full Album' },
  { value: 'ep', label: 'EP' },
  { value: 'single', label: 'Single' },
  { value: 'demo', label: 'Demo' },
];

function parseBulkLineupText(rawText: string): LineupMember[] {
  if (!rawText || !rawText.trim()) return [];
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.replace(/^[*•\-–—]+\s*/, '').trim())
    .filter((l) => l.length >= 2);

  const parsed: LineupMember[] = [];
  for (const line of lines) {
    let working = line;
    let years = 'Present';
    let status: 'active' | 'past' | 'touring' = 'active';

    // Extract parenthesized years e.g. (1991-present) or (2001-2007)
    const yearsMatch = working.match(/\(([^)]*\d{4}[^)]*)\)/);
    if (yearsMatch) {
      years = yearsMatch[1].trim();
      working = working.replace(yearsMatch[0], '').trim();
      const lowerY = years.toLowerCase();
      if (!lowerY.includes('present') && !lowerY.includes('now') && /\d{4}\s*[-–—]\s*\d{4}/.test(lowerY)) {
        status = 'past';
      }
    }

    if (/\b(past|former|ex-)\b/i.test(working)) {
      status = 'past';
      working = working.replace(/\b(past|former)\b/gi, '').trim();
    } else if (/\b(live|touring|session)\b/i.test(working)) {
      status = 'touring';
    }

    let memberName = '';
    let role = 'Musician';

    if (working.includes('\t')) {
      const parts = working.split('\t').map((s) => s.trim()).filter(Boolean);
      memberName = parts[0] || '';
      role = parts.slice(1).join(', ') || 'Musician';
    } else if (/\s+[-–—:]\s+/.test(working)) {
      const parts = working.split(/\s+[-–—:]\s+/).map((s) => s.trim()).filter(Boolean);
      memberName = parts[0] || '';
      role = parts.slice(1).join(' - ') || 'Musician';
    } else if (working.includes(',')) {
      const parts = working.split(',').map((s) => s.trim()).filter(Boolean);
      memberName = parts[0] || '';
      role = parts.slice(1).join(', ') || 'Musician';
    } else {
      memberName = working.trim();
    }

    if (!memberName) continue;
    parsed.push({
      id: `mem-${Date.now()}-${Math.random().toString(36).substring(2, 6)}-${parsed.length}`,
      name: memberName,
      role: role.replace(/^[-–—,\s]+|[-–—,\s]+$/g, '') || 'Musician',
      status,
      years,
    });
  }
  return parsed;
}

function parseBulkTracklistText(rawText: string): DiscographyTrack[] {
  if (!rawText || !rawText.trim()) return [];
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  const tracks: DiscographyTrack[] = [];
  for (const rawLine of lines) {
    // Skip pure "Total length" or "Side A / Side B" header lines
    if (/^(total\s+length|total\s+playing\s+time|side\s+[a-d1-4]|disc\s+\d+)$/i.test(rawLine)) {
      continue;
    }
    if (/^\d{1,3}:\d{2}$/.test(rawLine) && tracks.length > 0) {
      // Standalone duration line right after a track title (common in Metal-Archives copy-paste)
      tracks[tracks.length - 1].duration = rawLine;
      continue;
    }

    let line = rawLine.replace(/^\d{1,3}\s*[.):\-–—]\s*/, '').trim();
    if (!line) continue;

    let duration = '3:30';
    // Match trailing duration like "04:15", "(4:15)", "[04:15]", "- 4:15"
    const durMatch = line.match(/(?:[\s\-–—([|]+)?(\d{1,2}:\d{2})(?:[\])\s]*)?$/);
    if (durMatch) {
      duration = durMatch[1];
      line = line.slice(0, durMatch.index).replace(/[\s\-–—([|]+$/, '').trim();
    }

    if (!line || /^(show\s+lyrics|instrumental)$/i.test(line)) continue;
    line = line.replace(/\s*\(show\s+lyrics\)\s*/gi, '').trim();

    tracks.push({
      number: tracks.length + 1,
      title: line,
      duration,
    });
  }
  return tracks;
}

function formatTotalTrackRuntime(tracks: DiscographyTrack[]): string {
  if (!Array.isArray(tracks) || tracks.length === 0) return '0:00';
  let totalSec = 0;
  for (const t of tracks) {
    const parts = String(t.duration || '').trim().split(':').map(Number);
    if (parts.length === 2 && !isNaN(parts[0]) && !isNaN(parts[1])) {
      totalSec += parts[0] * 60 + parts[1];
    }
  }
  const mins = Math.floor(totalSec / 60);
  const secs = String(totalSec % 60).padStart(2, '0');
  return `${mins}:${secs}`;
}

interface CommunityBandCuratorModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialBand?: CommunityBandRecord | null;
  initialPage?: 'list' | 'editor' | 'claims';
  initialHubTab?: 'bands' | 'labels';
  userProfile?: any;
  portalRole?: string;
  onSaved?: (band: CommunityBandRecord) => void;
  triggerNotification?: (msg: string) => void;
}

const ENSURED_COMMUNITY_BAND_STUBS: ReadonlyArray<{
  name: string;
  slug: string;
  genre: string;
}> = [
  { name: 'Exhumed', slug: 'exhumed', genre: 'Death Metal' },
  { name: 'Testament', slug: 'testament', genre: 'Thrash Metal' },
  { name: 'Abominable Putridity', slug: 'abominable-putridity', genre: 'Slamming Brutal Death Metal' },
  { name: 'Disgorge', slug: 'disgorge', genre: 'Brutal Death Metal' },
  { name: 'Epicardiectomy', slug: 'epicardiectomy', genre: 'Slamming Brutal Death Metal' },
  { name: 'Morbid Angel', slug: 'morbid-angel', genre: 'Death Metal' },
];

function mergeEnsuredCommunityBands(list: CommunityBandRecord[]): CommunityBandRecord[] {
  const existingKeys = new Set<string>();
  for (const band of list) {
    const rawName = String(band?.name || (band as any)?.band_name || '').toLowerCase().trim();
    const rawSlug = String(band?.custom_slug || band?.slug || '').toLowerCase().trim();
    if (rawName) {
      existingKeys.add(rawName);
      existingKeys.add(rawName.replace(/[^a-z0-9]/g, ''));
    }
    if (rawSlug) {
      existingKeys.add(rawSlug);
      existingKeys.add(rawSlug.replace(/[^a-z0-9]/g, ''));
    }
  }

  const additions: CommunityBandRecord[] = [];
  for (const stub of ENSURED_COMMUNITY_BAND_STUBS) {
    const normName = stub.name.toLowerCase().trim();
    const alphaName = normName.replace(/[^a-z0-9]/g, '');
    if (
      existingKeys.has(normName) ||
      existingKeys.has(stub.slug) ||
      existingKeys.has(alphaName)
    ) {
      continue;
    }
    additions.push({
      id: ensureUUID(stub.slug),
      name: stub.name,
      band_name: stub.name,
      custom_slug: stub.slug,
      slug: stub.slug,
      genre: stub.genre,
      micro_genres: [stub.genre],
      verification_status: 'community_archive',
      is_community_archive: true,
      created_at: new Date().toISOString(),
    });
  }

  return additions.length > 0 ? [...list, ...additions] : list;
}

// Persisted across modal close/reopen so backing out of a band's public profile
// or editor returns the user to their previous place in the Community Bands list.
let persistedBandsListScrollTop = 0;

export const CommunityBandCuratorModal: React.FC<CommunityBandCuratorModalProps> = ({
  isOpen,
  onClose,
  initialBand,
  initialPage,
  initialHubTab,
  userProfile,
  portalRole,
  onSaved,
  triggerNotification
}) => {
  const isAdmin = isClientAdmin(userProfile);
  const workspaceTheme = resolveObsidianWorkspaceTheme(
    portalRole || userProfile?.active_workspace || userProfile?.role || userProfile?.account_type,
    userProfile?.active_workspace
  );
  const [hubTab, setHubTab] = useState<'bands' | 'labels'>(initialHubTab || 'bands');
  const [labelsList, setLabelsList] = useState<CommunityLabelRecord[]>([]);
  const [isLoadingLabels, setIsLoadingLabels] = useState(false);
  const [isEditingLabel, setIsEditingLabel] = useState(false);
  const [activePage, setActivePage] = useState<'list' | 'editor' | 'claims'>('list');
  const [pendingClaims, setPendingClaims] = useState<any[]>([]);
  const [claimsLoading, setClaimsLoading] = useState(false);
  const [claimActionBusyId, setClaimActionBusyId] = useState<string | null>(null);
  const [claimVerifyInputs, setClaimVerifyInputs] = useState<Record<string, string>>({});
  const [claimKeepNameMap, setClaimKeepNameMap] = useState<Record<string, boolean>>({});
  const [claimsError, setClaimsError] = useState<string | null>(null);
  const [bandsList, setBandsList] = useState<CommunityBandRecord[]>([]);
  const [selectedBand, setSelectedBand] = useState<CommunityBandRecord | null>(null);
  const [isCreatingNew, setIsCreatingNew] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [savedFeedback, setSavedFeedback] = useState(false);
  const [activeTab, setActiveTab] = useState<'overview' | 'lineup' | 'discography'>('overview');
  const [showImageUrlInputs, setShowImageUrlInputs] = useState(false);

  // Supabase Debug Log & Connection Status State
  const [syncLogs, setSyncLogs] = useState<{ message: string; timestamp: number }[]>([]);
  const [showUpsertBox, setShowUpsertBox] = useState<boolean>(false);
  const [showDebugPanel, setShowDebugPanel] = useState<boolean>(true);
  const [connectionStatus, setConnectionStatus] = useState<'idle' | 'syncing' | 'success' | 'error'>('idle');

  useEffect(() => {
    const handleLog = (e: any) => {
      if (e.detail) {
        setSyncLogs(prev => [...prev.slice(-40), e.detail]);
        const msg = (e.detail.message || '').toLowerCase();
        if (msg.includes('success') || msg.includes('fully synced')) {
          setConnectionStatus('success');
        } else if (msg.includes('error') || msg.includes('fail') || msg.includes('rejected')) {
          setConnectionStatus('error');
        } else {
          setConnectionStatus('syncing');
        }
      }
    };
    window.addEventListener('nexus_band_sync_log', handleLog);
    return () => window.removeEventListener('nexus_band_sync_log', handleLog);
  }, []);

  // Basic Info Form State
  const [name, setName] = useState('');
  const [genre, setGenre] = useState('Extreme Metal');
  const [microGenres, setMicroGenres] = useState<string[]>([]);
  const [foundedYear, setFoundedYear] = useState('');
  const [bandStatus, setBandStatus] = useState<BandActivityStatus>('active');
  const [city, setCity] = useState('');
  const [stateProvince, setStateProvince] = useState('');
  const [country, setCountry] = useState('USA');
  const [recordLabel, setRecordLabel] = useState('');
  const [bio, setBio] = useState('');
  const [avatarUrl, setAvatarUrl] = useState('');
  const [coverUrl, setCoverUrl] = useState('');
  const [spotifyUrl, setSpotifyUrl] = useState('');
  const [bandcampUrl, setBandcampUrl] = useState('');
  const [metalArchivesUrl, setMetalArchivesUrl] = useState('');
  const [youtubeUrl, setYoutubeUrl] = useState('');
  const [curatorHandle, setCuratorHandle] = useState('@community_archivist');

  // Lineup Editor State
  const [lineup, setLineup] = useState<LineupMember[]>([]);
  const [newMemberName, setNewMemberName] = useState('');
  const [newMemberRole, setNewMemberRole] = useState('');
  const [newMemberStatus, setNewMemberStatus] = useState<'active' | 'past' | 'touring'>('active');
  const [newMemberYears, setNewMemberYears] = useState('');
  const [editingMemberIdx, setEditingMemberIdx] = useState<number | null>(null);

  // Delete Dialog Confirmation State
  const [confirmDeleteBand, setConfirmDeleteBand] = useState<CommunityBandRecord | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  // Discography Editor State
  const [albums, setAlbums] = useState<DiscographyRelease[]>([]);
  const [editingAlbumIdx, setEditingAlbumIdx] = useState<number | null>(null);
  const [showImporterModal, setShowImporterModal] = useState(false);

  // Current working release (for creating or editing)
  const [releaseTitle, setReleaseTitle] = useState('');
  const [releaseYear, setReleaseYear] = useState('');
  const [releaseType, setReleaseType] = useState<'album' | 'ep' | 'single' | 'demo'>('album');
  const [releaseLabel, setReleaseLabel] = useState('');
  const [releaseCatalogId, setReleaseCatalogId] = useState('');
  const [releaseImageUrl, setReleaseImageUrl] = useState('');
  const [releaseTracks, setReleaseTracks] = useState<DiscographyTrack[]>([]);

  // Working Track inputs
  const [newTrackTitle, setNewTrackTitle] = useState('');
  const [newTrackDuration, setNewTrackDuration] = useState('');
  const [newTrackLyrics, setNewTrackLyrics] = useState('');
  const [showNewTrackLyricsInput, setShowNewTrackLyricsInput] = useState(false);

  // Directory Filter & Sort State
  const [directoryFilter, setDirectoryFilter] = useState<
    | 'all'
    | 'needs-info'
    | 'needs-logo'
    | 'needs-bio'
    | 'needs-releases'
    | 'needs-lineup'
    | 'pending-sync'
    | 'active'
    | 'split-up'
    | 'has-streaming'
  >('all');
  const [directorySort, setDirectorySort] = useState<'az' | 'most-releases' | 'completeness'>('az');

  // Local Draft Auto-Save, URL Auto-Fill & Pending Offline Sync Indicators
  const [savedDraft, setSavedDraft] = useState<CommunityBandDraft | null>(() => loadCommunityBandDraft());
  const [draftSavedAt, setDraftSavedAt] = useState<string | null>(null);
  const [autofillUrlInput, setAutofillUrlInput] = useState('');
  const [isAutofillingUrl, setIsAutofillingUrl] = useState(false);
  const [pendingSyncVersion, setPendingSyncVersion] = useState(0);

  // Editor Quick-Paste & Custom Tag State
  const [customMicroGenreInput, setCustomMicroGenreInput] = useState('');
  const [showQuickPasteLineup, setShowQuickPasteLineup] = useState(false);
  const [quickPasteLineupText, setQuickPasteLineupText] = useState('');
  const [showQuickPasteTracklist, setShowQuickPasteTracklist] = useState(false);
  const [quickPasteTracklistText, setQuickPasteTracklistText] = useState('');
  const [confirmWipeDisco, setConfirmWipeDisco] = useState(false);

  // Upload States
  const [isUploadingAvatar, setIsUploadingAvatar] = useState(false);
  const [isUploadingCover, setIsUploadingCover] = useState(false);
  const [isUploadingAlbumImg, setIsUploadingAlbumImg] = useState(false);
  const [isScanningTracklistImg, setIsScanningTracklistImg] = useState(false);
  const [isSyncingAll, setIsSyncingAll] = useState(false);
  const [isSyncingCloud, setIsSyncingCloud] = useState(false);
  const [failedLogoKeys, setFailedLogoKeys] = useState<Record<string, boolean>>({});
  const [syncStatusText, setSyncStatusText] = useState('');

  const handleScanReleaseScreenshot = async (files: FileList | File[]) => {
    const fileArr = Array.from(files).filter((f) => f.type.startsWith('image/'));
    if (fileArr.length === 0) return;

    setIsScanningTracklistImg(true);
    try {
      const dataUrls: string[] = [];
      for (const f of fileArr.slice(0, 4)) {
        const url = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result || ''));
          reader.onerror = reject;
          reader.readAsDataURL(f);
        });
        if (url) dataUrls.push(url);
      }

      const parsed = await parseDiscographyFromImageOrText({
        images: dataUrls,
        bandName: name.trim() || selectedBand?.name || 'Artist',
        defaultAlbumTitle: releaseTitle.trim() || undefined,
        defaultYear: releaseYear.trim() || undefined,
        defaultType: releaseType,
        defaultLabel: releaseLabel.trim() || undefined,
      });

      const firstRel = parsed.releases?.[0];
      if (firstRel) {
        if (!releaseTitle.trim() && firstRel.title && firstRel.title !== 'Untitled Release') {
          setReleaseTitle(firstRel.title);
        }
        const extractedYr = firstRel.releaseDate || (firstRel as any).release_date || (firstRel as any).year;
        if (!releaseYear.trim() && extractedYr) {
          setReleaseYear(String(extractedYr).slice(0, 4));
        }
        if (!releaseLabel.trim() && firstRel.label && firstRel.label !== 'Metal Archives Verified') {
          setReleaseLabel(firstRel.label);
        }
        if (!releaseCatalogId.trim() && firstRel.catalogId && !firstRel.catalogId.startsWith('CAT-')) {
          setReleaseCatalogId(firstRel.catalogId);
        }
        const cUrl = firstRel.coverUrl || firstRel.coverImage || (firstRel as any).cover_url;
        if (!releaseImageUrl.trim() && cUrl) {
          setReleaseImageUrl(cUrl);
        }
        if (firstRel.tracks && firstRel.tracks.length > 0) {
          const mappedTracks: DiscographyTrack[] = firstRel.tracks.map((t, idx) => ({
            number: idx + 1,
            title: t.title || `Track ${idx + 1}`,
            duration: t.duration || '3:30',
          }));
          setReleaseTracks(mappedTracks);
          triggerNotification?.(`📸 Extracted ${mappedTracks.length} tracks from screenshot!`);
        } else {
          triggerNotification?.('📸 Extracted album details from screenshot!');
        }
      } else {
        triggerNotification?.('⚠️ Could not detect a tracklist in that screenshot.');
      }
    } catch (err: any) {
      triggerNotification?.(`❌ Screenshot scan failed: ${err?.message || 'Unknown error'}`);
    } finally {
      setIsScanningTracklistImg(false);
    }
  };

  const handleSyncAllToSupabase = async () => {
    if (isSyncingAll) return;
    try {
      setIsSyncingAll(true);
      setSyncStatusText('Connecting to Supabase...');
      const res = await communityBandManager.syncAllToSupabase((curr, total, name) => {
        setSyncStatusText(`Syncing (${curr}/${total}): ${name}...`);
      });
      loadBands();
      if (res.success || res.syncedCount > 0) {
        triggerNotification?.(`⚡ Successfully pushed ${res.syncedCount} band archives and full discographies to Supabase!`);
      } else {
        triggerNotification?.(`❌ Database sync notice: ${res.errors.join('; ')}`);
      }
    } catch (err: any) {
      console.error('Sync all error:', err);
      triggerNotification?.(`❌ Sync error: ${err?.message || 'Unknown failure'}`);
    } finally {
      setIsSyncingAll(false);
      setSyncStatusText('');
    }
  };

  const handleDeviceFileUpload = async (
    file: File,
    bucket: string,
    prefix: string,
    onSuccess: (url: string) => void,
    setLoadingState: (loading: boolean) => void
  ) => {
    try {
      setLoadingState(true);
      const reader = new FileReader();
      reader.onload = async (evt) => {
        const base64 = evt.target?.result as string;
        if (!base64) {
          setLoadingState(false);
          return;
        }
        try {
          // Dedicated storage asset path separation: never used as database primary key
          const storageFolderId = (selectedBand?.id && ensureUUID(selectedBand.id))
            ? ensureUUID(selectedBand.id)
            : (userProfile?.id ? ensureUUID(userProfile.id) : 'community-uploads');
          const fileToken = `${prefix}_${Date.now()}`;

          const publicUrl = await uploadBase64ToStorage(
            base64,
            bucket,
            storageFolderId,
            fileToken
          );
          if (publicUrl) {
            onSuccess(publicUrl);
          } else {
            onSuccess(base64);
          }
        } catch (err) {
          console.warn('Storage upload error, fallback to base64:', err);
          onSuccess(base64);
        } finally {
          setLoadingState(false);
        }
      };
      reader.readAsDataURL(file);
    } catch (e) {
      console.error('File reading failed:', e);
      setLoadingState(false);
    }
  };

  const loadBands = () => {
    const list = mergeEnsuredCommunityBands(communityBandManager.getAll());
    setBandsList(list);
    communityBandManager.fetchFromSupabase({ authoritative: true }).then((remoteList) => {
      if (remoteList && remoteList.length > 0) {
        setFailedLogoKeys({});
        setBandsList(mergeEnsuredCommunityBands(remoteList));
      }
    }).catch(() => {});
  };

  const prevIsOpenRef = useRef(false);
  const prevBandKeyRef = useRef<string | null>(null);
  const populateReqIdRef = useRef(0);
  const isOpenRef = useRef(isOpen);
  const isSavingRef = useRef(false);
  const activePageRef = useRef(activePage);
  const selectedBandRef = useRef<CommunityBandRecord | null>(selectedBand);
  const lineupDirtyRef = useRef(false);
  const listScrollContainerRef = useRef<HTMLDivElement | null>(null);
  const savedListScrollTopRef = useRef<number>(persistedBandsListScrollTop);
  const pendingScrollRestoreRef = useRef<boolean>(false);
  const prevListVisibleRef = useRef<boolean>(false);

  const captureListScrollTop = () => {
    const el = listScrollContainerRef.current;
    if (el) {
      savedListScrollTopRef.current = el.scrollTop;
      persistedBandsListScrollTop = el.scrollTop;
    }
  };

  const resetListScrollTop = () => {
    savedListScrollTopRef.current = 0;
    persistedBandsListScrollTop = 0;
    pendingScrollRestoreRef.current = false;
    if (listScrollContainerRef.current) {
      listScrollContainerRef.current.scrollTop = 0;
    }
  };

  isOpenRef.current = isOpen;
  activePageRef.current = activePage;
  selectedBandRef.current = selectedBand;

  const isListVisible = Boolean(isOpen && hubTab === 'bands' && activePage === 'list');
  useLayoutEffect(() => {
    const wasVisible = prevListVisibleRef.current;
    prevListVisibleRef.current = isListVisible;

    if (!isListVisible) return;

    if (!wasVisible) {
      savedListScrollTopRef.current = persistedBandsListScrollTop;
      pendingScrollRestoreRef.current = persistedBandsListScrollTop > 0;
    }

    if (!pendingScrollRestoreRef.current) return;
    const targetTop = savedListScrollTopRef.current;
    const el = listScrollContainerRef.current;
    if (!el) return;

    if (targetTop <= 0) {
      pendingScrollRestoreRef.current = false;
      return;
    }

    const applyRestore = () => {
      const node = listScrollContainerRef.current;
      if (!node || !pendingScrollRestoreRef.current) return;
      if (node.scrollHeight <= node.clientHeight && bandsList.length === 0) {
        return;
      }
      node.scrollTop = targetTop;
      if (node.scrollHeight - node.clientHeight >= targetTop || bandsList.length > 0) {
        pendingScrollRestoreRef.current = false;
      }
    };

    applyRestore();
    const rafId = typeof window !== 'undefined' && window.requestAnimationFrame
      ? window.requestAnimationFrame(applyRestore)
      : 0;
    return () => {
      if (rafId && typeof window !== 'undefined' && window.cancelAnimationFrame) {
        window.cancelAnimationFrame(rafId);
      }
    };
  }, [isListVisible, bandsList.length]);

  useEffect(() => {
    if (isOpen) {
      // Ensure real-time listener is actively connected to Supabase
      communityBandManager.setupRealtimeListener();

      const isOpening = !prevIsOpenRef.current;
      const currentBandKey = initialBand ? `${initialBand.id || ''}:${initialBand.name || ''}` : null;
      const isDifferentBand = currentBandKey !== prevBandKeyRef.current;

      if (isOpening) {
        if (initialHubTab) setHubTab(initialHubTab);
        loadBands();
        setIsLoadingLabels(true);
        fetchLabelsFromDatabase()
          .then((list) => setLabelsList(list))
          .catch(() => {})
          .finally(() => setIsLoadingLabels(false));
        if (isAdmin) {
          loadPendingClaims();
        }
      }

      if (isOpening || isDifferentBand) {
        const currentSelected = selectedBandRef.current;
        const curSelName = (currentSelected?.name || (currentSelected as any)?.band_name || '').toLowerCase().trim();
        const initBandName = (initialBand?.name || (initialBand as any)?.band_name || '').toLowerCase().trim();
        const isSameActiveBand = !isOpening && activePageRef.current === 'editor' && Boolean(
          initialBand && currentSelected && (
            (initialBand.id && currentSelected.id && ensureUUID(initialBand.id) === ensureUUID(currentSelected.id)) ||
            (initBandName && curSelName && initBandName === curSelName)
          )
        );

        prevBandKeyRef.current = currentBandKey;
        if (initialPage === 'claims' && isAdmin) {
          setActivePage('claims');
        } else if (!isSameActiveBand) {
          if (initialBand) {
            populateForm(initialBand);
            setActivePage('editor');
          } else {
            resetForm();
            setActivePage('list');
          }
        }
      }
    } else {
      prevBandKeyRef.current = null;
      populateReqIdRef.current++;
    }
    if (isOpen) {
      setSavedDraft(loadCommunityBandDraft());
      setPendingSyncVersion((v) => v + 1);
    }
    prevIsOpenRef.current = isOpen;
  }, [isOpen, initialBand?.id, initialBand?.name, initialPage, isAdmin]);

  // Debounced local draft auto-save for in-progress New Archives
  useEffect(() => {
    if (!isOpen || activePage !== 'editor' || !isCreatingNew) return;
    const timer = window.setTimeout(() => {
      const nowIso = new Date().toISOString();
      const draftPayload: CommunityBandDraft = {
        name,
        genre,
        microGenres,
        foundedYear,
        bandStatus,
        city,
        stateProvince,
        country,
        recordLabel,
        bio,
        avatarUrl,
        coverUrl,
        spotifyUrl,
        bandcampUrl,
        metalArchivesUrl,
        youtubeUrl,
        lineup,
        albums,
        savedAt: nowIso,
      };
      const persisted = saveCommunityBandDraft(draftPayload);
      if (persisted) {
        setSavedDraft(draftPayload);
        setDraftSavedAt(nowIso);
      } else {
        setSavedDraft(null);
        setDraftSavedAt(null);
      }
    }, 350);
    return () => window.clearTimeout(timer);
  }, [
    isOpen,
    activePage,
    isCreatingNew,
    name,
    genre,
    microGenres,
    foundedYear,
    bandStatus,
    city,
    stateProvince,
    country,
    recordLabel,
    bio,
    avatarUrl,
    coverUrl,
    spotifyUrl,
    bandcampUrl,
    metalArchivesUrl,
    youtubeUrl,
    lineup,
    albums,
  ]);

  useEffect(() => {
    const handleUpdate = () => {
      const freshList = communityBandManager.getAll();
      if (freshList && freshList.length > 0) {
        setBandsList(freshList);
      }

      // Update selectedBand reference without clobbering active unsaved editor inputs
      const curSelected = selectedBandRef.current;
      if (curSelected && !isSavingRef.current) {
        const curId = curSelected.id;
        const curName = (curSelected.name || (curSelected as any).band_name || '').toLowerCase().trim();
        const matched = freshList.find(b => b.id === curId || (b.name || (b as any).band_name || '').toLowerCase().trim() === curName);
        if (matched) {
          setSelectedBand(matched);
          selectedBandRef.current = matched;
          if (activePageRef.current !== 'editor') {
            const matchedLineup = parseBandLineup(matched.lineup);
            if (matchedLineup.length > 0) setLineup(matchedLineup);
            if (matched.discography && Array.isArray(matched.discography) && matched.discography.length > 0) {
              setAlbums([...matched.discography].sort((a, b) => parseInt(b.year || '0') - parseInt(a.year || '0')));
            }
          }
        }
      }
    };

    const handleDiscoImported = (e: any) => {
      const { releases } = e.detail || {};
      if (releases && Array.isArray(releases) && releases.length > 0) {
        setAlbums((prev) => {
          const merged = [...prev];
          for (const r of releases) {
            const existingIdx = merged.findIndex(
              (m) => m.id === r.id || (m.title && r.title && m.title.toLowerCase().trim() === r.title.toLowerCase().trim())
            );
            const cover = getReleaseCoverUrl(r);
            const newAlb: DiscographyRelease = {
              id: r.id || `rel-${Date.now()}-${Math.random().toString(36).substring(2, 5)}`,
              title: r.title || 'Untitled',
              year: resolveAuthenticReleaseYear(r) || String(new Date().getFullYear()),
              type: (['album', 'ep', 'single', 'demo'].includes((r.type || '').toLowerCase()) ? (r.type.toLowerCase() as any) : 'album'),
              image_url: cover,
              cover_url: cover,
              cover_image: cover,
              coverUrl: cover,
              coverImage: cover,
              image: cover,
              label: r.label || '',
              release_info: r.label || '',
              catalog_id: r.catalogId || r.catalog_id || '',
              tracks: (r.tracks || []).map((t: any, idx: number) => ({
                number: t.num || t.number || idx + 1,
                title: t.title || `Track ${idx + 1}`,
                duration: t.duration || '3:30',
                lyrics: t.lyrics || undefined
              }))
            };
            if (existingIdx >= 0) {
              const existingCover = getReleaseCoverUrl(merged[existingIdx]);
              const finalCover = cover || existingCover;
              merged[existingIdx] = {
                ...merged[existingIdx],
                ...newAlb,
                image_url: finalCover,
                cover_url: finalCover,
                cover_image: finalCover,
                coverUrl: finalCover,
                coverImage: finalCover,
                image: finalCover
              };
            } else {
              merged.push(newAlb);
            }
          }
          return merged.sort((a, b) => parseInt(b.year || '0') - parseInt(a.year || '0'));
        });
      }
    };

    const unsubCommunityBands = useCommunityBandsStore.subscribe((state, prev) => {
      if (state.version !== prev.version) {
        handleUpdate();
      }
    });
    window.addEventListener('nexus_band_claims_updated', handleUpdate);
    window.addEventListener('nexus_avatar_updated', handleUpdate);
    window.addEventListener('nexus_discography_imported', handleDiscoImported as EventListener);
    return () => {
      unsubCommunityBands();
      window.removeEventListener('nexus_band_claims_updated', handleUpdate);
      window.removeEventListener('nexus_avatar_updated', handleUpdate);
      window.removeEventListener('nexus_discography_imported', handleDiscoImported as EventListener);
    };
  }, []);

  const getPendingClaimKey = (c: any): string =>
    String(
      c?.claim_id ||
        `${c?.band_id || ''}:${c?.claim_type || 'band_ownership'}:${c?.claimed_by_user_id || ''}:${c?.lineup_slot_name || ''}`
    );

  const loadPendingClaims = async () => {
    if (!isAdmin) return;
    setClaimsLoading(true);
    setClaimsError(null);
    try {
      const mergedMap = new Map<string, any>();
      const res = await authFetch('/api/bands/claims/pending');
      if (res.ok) {
        const data = await res.json().catch(() => ({}));
        if (Array.isArray(data?.claims)) {
          for (const c of data.claims) {
            if (c?.band_id) mergedMap.set(getPendingClaimKey(c), c);
          }
        }
      }
      const allLocalBands = communityBandManager.getAll();
      for (const b of allLocalBands) {
        if (isBandClaimPending(b)) {
          const localOwnershipClaim = {
            claim_id: b.claim_metadata?.claim_id || undefined,
            claim_type: b.claim_metadata?.claim_type || 'band_ownership',
            band_id: b.id,
            band_name: b.name || (b as any).band_name || 'Unknown Band',
            claimed_by_user_id: b.claimed_by_user_id || '',
            claimant_name: b.claim_metadata?.claimant_name || '',
            band_role: b.claim_metadata?.band_role || '',
            lineup_slot_id: b.claim_metadata?.lineup_slot_id ?? null,
            lineup_slot_index: b.claim_metadata?.lineup_slot_index ?? null,
            lineup_slot_name: b.claim_metadata?.lineup_slot_name ?? null,
            stage_name: b.claim_metadata?.stage_name ?? null,
            keep_existing_lineup_name: b.claim_metadata?.keep_existing_lineup_name !== false,
            contact_email: b.claim_metadata?.contact_email || '',
            bandcamp_url: b.claim_metadata?.bandcamp_url || b.bandcamp_url || '',
            instagram_url: b.claim_metadata?.instagram_url || '',
            facebook_url: b.claim_metadata?.facebook_url || '',
            metal_archives_url: b.claim_metadata?.metal_archives_url || b.metal_archives_url || '',
            proof_notes: b.claim_metadata?.proof_notes || '',
            claim_token: b.claim_token || '',
            claim_submitted_at: b.claim_submitted_at || '',
            verification_status: 'pending_verification',
          };
          const key = getPendingClaimKey(localOwnershipClaim);
          if (!mergedMap.has(key)) {
            mergedMap.set(key, localOwnershipClaim);
          }
        }
        if (Array.isArray(b.pending_lineup_claims)) {
          for (const lc of b.pending_lineup_claims) {
            if (!lc || (lc.verification_status && lc.verification_status !== 'pending_verification')) continue;
            const normalizedLc = {
              ...lc,
              band_id: lc.band_id || b.id,
              band_name: lc.band_name || b.name || (b as any).band_name || 'Unknown Band',
              claim_type: 'lineup_member',
              keep_existing_lineup_name: lc.keep_existing_lineup_name !== false,
            };
            const key = getPendingClaimKey(normalizedLc);
            if (!mergedMap.has(key)) {
              mergedMap.set(key, normalizedLc);
            }
          }
        }
      }
      const nextClaims = Array.from(mergedMap.values());
      setPendingClaims(nextClaims);
      setClaimKeepNameMap((prev) => {
        const next = { ...prev };
        for (const c of nextClaims) {
          const k = getPendingClaimKey(c);
          if (next[k] === undefined) {
            next[k] = c.keep_existing_lineup_name !== false;
          }
        }
        return next;
      });
    } catch (err: any) {
      setClaimsError(err?.message || 'Unable to load pending claims.');
    } finally {
      setClaimsLoading(false);
    }
  };

  const handleApproveClaim = async (claim: any) => {
    if (!isAdmin || !claim?.band_id) return;
    const claimKey = getPendingClaimKey(claim);
    const keepExistingLineupName =
      claimKeepNameMap[claimKey] ?? claim.keep_existing_lineup_name !== false;
    const isLineupClaim = claim.claim_type === 'lineup_member';
    setClaimActionBusyId(claimKey);
    setClaimsError(null);
    try {
      const codeInput = (claimVerifyInputs[claimKey] || '').trim();
      const res = await authFetch(`/api/bands/${encodeURIComponent(claim.band_id)}/claim/approve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          claim_id: claim.claim_id || undefined,
          verification_code: codeInput || undefined,
          keep_existing_lineup_name: keepExistingLineupName,
          lineup_slot_id: claim.lineup_slot_id ?? null,
          lineup_slot_index: claim.lineup_slot_index ?? null,
          lineup_slot_name: claim.lineup_slot_name ?? null,
          stage_name: claim.stage_name ?? null,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.error || 'Failed to approve claim.');
      }

      const approvedLocal = communityBandManager.approveBandClaim(
        claim.band_id,
        claim.claimed_by_user_id,
        {
          claimId: claim.claim_id,
          claimType: isLineupClaim ? 'lineup_member' : 'band_ownership',
          keepExistingLineupName,
          lineupSlotId: claim.lineup_slot_id ?? null,
          lineupSlotIndex: claim.lineup_slot_index ?? null,
          lineupSlotName: claim.lineup_slot_name ?? null,
          stageName: claim.stage_name ?? null,
          accountName: claim.claimant_name || null,
          bandRole: claim.band_role || null,
        }
      );

      if (
        !isLineupClaim &&
        claim.claimed_by_user_id &&
        userProfile?.id &&
        String(claim.claimed_by_user_id) === String(userProfile.id)
      ) {
        const localTrial = applyVerifiedBandClaimTrial(userProfile, claim.band_id);
        if (localTrial.trialApplied) {
          useSessionStore.getState().applyProfileUpdate(localTrial.updatedProfile);
        }
      }

      window.dispatchEvent(
        new CustomEvent('nexus_band_claim_approved', {
          detail: {
            bandId: claim.band_id,
            band: approvedLocal || data?.band,
            ownerId: claim.claimed_by_user_id,
            claimType: isLineupClaim ? 'lineup_member' : 'band_ownership',
            trialApplied: Boolean(data?.trialApplied),
            trialStartedAt: data?.trialStartedAt || data?.trial_started_at || null,
            trialEndsAt: data?.trialEndsAt || data?.trial_ends_at || null,
          },
        })
      );

      setPendingClaims((prev) => prev.filter((c) => getPendingClaimKey(c) !== claimKey));
      setBandsList(communityBandManager.getAll());
      triggerNotification?.(
        isLineupClaim
          ? `Approved lineup slot "${claim.lineup_slot_name || claim.stage_name || claim.claimant_name || 'Member'}" for "${claim.band_name}".`
          : `Approved claim for "${claim.band_name}". Ownership transferred${data?.trialApplied ? ' & 14-day Touring Pro Trial activated' : ''}.`
      );
    } catch (err: any) {
      setClaimsError(err?.message || 'Failed to approve verification claim.');
    } finally {
      setClaimActionBusyId(null);
    }
  };

  const handleRejectClaim = async (claim: any) => {
    if (!isAdmin || !claim?.band_id) return;
    const claimKey = getPendingClaimKey(claim);
    const isLineupClaim = claim.claim_type === 'lineup_member';
    setClaimActionBusyId(claimKey);
    setClaimsError(null);
    try {
      const res = await authFetch(`/api/bands/${encodeURIComponent(claim.band_id)}/claim/reject`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          claim_id: claim.claim_id || undefined,
          reason: 'Rejected by moderator',
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.error || 'Failed to reject claim.');
      }

      communityBandManager.rejectBandClaim(claim.band_id, isLineupClaim ? claim.claim_id : undefined);
      setPendingClaims((prev) => prev.filter((c) => getPendingClaimKey(c) !== claimKey));
      setBandsList(communityBandManager.getAll());
      triggerNotification?.(
        isLineupClaim
          ? `Rejected lineup slot claim for "${claim.band_name}".`
          : `Rejected claim for "${claim.band_name}". Band page returned to unclaimed status.`
      );
    } catch (err: any) {
      setClaimsError(err?.message || 'Failed to reject verification claim.');
    } finally {
      setClaimActionBusyId(null);
    }
  };

  const populateForm = (
    band: CommunityBandRecord,
    options?: { tab?: 'overview' | 'lineup' | 'discography'; focusField?: 'logo' | 'bio' }
  ) => {
    const reqId = ++populateReqIdRef.current;
    lineupDirtyRef.current = false;
    const publicDetails = resolvePublicBandData(band.name || (band as any).band_name, band);
    setSelectedBand(band);
    selectedBandRef.current = band;
    setIsCreatingNew(false);
    setActiveTab(options?.tab || 'overview');
    setShowImageUrlInputs(options?.focusField === 'logo');
    setAutofillUrlInput('');
    setName(band.name || (band as any).band_name || '');
    const bandMicro = band.micro_genres || band.subgenres || publicDetails.micro_genres || [];
    setMicroGenres(bandMicro);
    const targetGenreName = band.genre || publicDetails.genre || '';
    const matchedCluster = MASTER_GENRES.find(c => c.name.toLowerCase() === targetGenreName.toLowerCase() || c.tags.some(t => bandMicro.includes(t.label)))?.name || MASTER_GENRES[0]?.name || 'Extreme Metal';
    setGenre(matchedCluster);
    setFoundedYear(band.founded_year || publicDetails.founded_year || '');
    setBandStatus(resolveBandStatus(band));
    setCity(band.city || publicDetails.city || '');
    setStateProvince(band.state_province || band.state || publicDetails.state_province || '');
    setCountry(band.country || publicDetails.country || 'USA');
    setRecordLabel(band.record_label || band.label || publicDetails.record_label || publicDetails.label || '');

    const userBio = userProfile?.bio || userProfile?.profileBlurb;
    const rawBio = band.bio || (band as any).description || publicDetails.bio || '';
    const isUserBio = Boolean(userBio && (rawBio === userBio || rawBio === (userProfile as any)?.profileBlurb));
    const validBio = (rawBio && !isUserBio && !rawBio.startsWith('Community-curated archive')) ? rawBio : 'Not written yet.';
    setBio(validBio);
    const bandNameOrId = band.id || band.name || (band as any).band_name || '';
    const resolvedAvatar =
      resolveCanonicalBandLogo(band) ||
      (isGorgasmBand(bandNameOrId, (band as any).custom_slug) ? GORGASM_OFFICIAL_LOGO : '');
    setAvatarUrl(resolvedAvatar);
    const resolvedCover = resolveCanonicalBandCover(band);
    setCoverUrl(resolvedCover);
    setSpotifyUrl(band.spotify_url || band.spotify || publicDetails.spotify_url || '');
    setBandcampUrl(band.bandcamp_url || band.bandcamp || '');
    setMetalArchivesUrl(band.metal_archives_url || publicDetails.metal_archives_url || '');
    setYoutubeUrl(band.youtube_url || band.featured_youtube_url || publicDetails.youtube_url || '');
    setCuratorHandle(band.curated_by || (userProfile?.console_handle || userProfile?.handle || '@community_archivist'));

    // Asynchronous background prefill for any remaining empty fields
    if (!band.founded_year || !band.record_label || !band.city) {
      enrichBandMetadataAsync(band.name || (band as any).band_name).then(asyncDetails => {
        if (!isOpenRef.current || populateReqIdRef.current !== reqId || isSavingRef.current) return;
        if (asyncDetails) {
          if (asyncDetails.founded_year) setFoundedYear(prev => prev || asyncDetails.founded_year || '');
          if (asyncDetails.record_label) setRecordLabel(prev => prev || asyncDetails.record_label || '');
          if (asyncDetails.city) setCity(prev => prev || asyncDetails.city || '');
          if (asyncDetails.state_province) setStateProvince(prev => prev || asyncDetails.state_province || '');
          if (asyncDetails.country) setCountry(prev => prev || asyncDetails.country || 'USA');
          if (asyncDetails.genre) setGenre(prev => prev || asyncDetails.genre || 'Extreme Metal');
          if (asyncDetails.bio) setBio(prev => (prev === 'Not written yet.' || !prev) ? (asyncDetails.bio || 'Not written yet.') : prev);
        }
      }).catch(() => {});
    }

    // Resilient lineup resolution
    let loadedLineup: LineupMember[] = parseBandLineup(band.lineup);
    if (loadedLineup.length === 0) {
      const bId = band.id || '';
      const bUUID = bId ? ensureUUID(bId) : '';
      const bName = (band.name || (band as any).band_name || '').toLowerCase().trim();
      const stored = (bId ? localStorage.getItem(`nexus_core_band_lineup_${bId}`) : null) ||
                     (bUUID ? localStorage.getItem(`nexus_core_band_lineup_${bUUID}`) : null) ||
                     (bName ? localStorage.getItem(`nexus_core_band_lineup_${bName}`) : null);
      if (stored) {
        try {
          const parsed = JSON.parse(stored);
          if (Array.isArray(parsed) && parsed.length > 0) loadedLineup = parsed;
        } catch {}
      }
      if (loadedLineup.length === 0) {
        const enriched = resolvePublicBandData(band.name || (band as any).band_name || '');
        if (Array.isArray(enriched.lineup) && enriched.lineup.length > 0) {
          loadedLineup = enriched.lineup;
        }
      }
    }
    // Sanitize lineup with deduplicateLineup to strip any legacy mock/fake names
    const cleanLineup = deduplicateLineup(loadedLineup);
    const bandNameLower = (band.name || (band as any).band_name || '').toLowerCase().trim();
    const isBirdflesh = bandNameLower.includes('birdflesh');
    const isGorgasm = isGorgasmBand(band.id || bandNameLower, (band as any).custom_slug);
    if (isBirdflesh && (cleanLineup.length === 0 || cleanLineup.some(m => m.name === 'Smögen' || m.name === 'Smogen' || m.name === 'Barra'))) {
      setLineup([
        { id: 'bf-1', name: 'Adde Mitroulis', role: 'Drums, Vocals', status: 'active', years: '1997–present' },
        { id: 'bf-2', name: 'Joakim Svensson', role: 'Bass, Vocals', status: 'active', years: '2007–present' },
        { id: 'bf-3', name: 'Elis Edin Markskog', role: 'Guitars, Vocals', status: 'active', years: '2011–present' }
      ]);
    } else if (isGorgasm && isStaleGorgasmLineup(cleanLineup)) {
      setLineup(GORGASM_OFFICIAL_LINEUP);
    } else {
      setLineup(cleanLineup);
    }

    const bandWiped = isDiscographyWiped(band.id, undefined, band.name || (band as any).band_name);
    let initialAlbums = (!bandWiped && band.discography && band.discography.length > 0) ? band.discography : [];
    const cached = bandWiped ? [] : loadBandDiscographyFromCache(band.id, band.name);
    const enriched = bandWiped ? { discography: [] } : resolvePublicBandData(band.name || (band as any).band_name || '');
    const combined = bandWiped
      ? []
      : deduplicateDiscography(
          [...initialAlbums, ...(cached || []), ...(initialAlbums.length === 0 && (!cached || cached.length === 0) ? (enriched.discography || []) : [])],
          band.name
        );
    if (combined.length > 0) {
      initialAlbums = combined;
    }

    const loadedAlbums = initialAlbums.map((alb: any) => {
      const cover = getReleaseCoverUrl(alb);
      return {
        ...alb,
        image_url: cover,
        cover_url: cover,
        cover_image: cover,
        coverUrl: cover,
        coverImage: cover,
        image: cover
      };
    });

    setAlbums([...loadedAlbums].sort((a, b) => parseInt(b.year || '0') - parseInt(a.year || '0')));
    setEditingAlbumIdx(null);
    setEditingMemberIdx(null);
    resetReleaseInputs();
    captureListScrollTop();
    setActivePage('editor');

    if (options?.focusField === 'bio') {
      window.setTimeout(() => {
        const el = document.getElementById('curator-band-bio');
        if (el) {
          el.scrollIntoView({ behavior: 'smooth', block: 'center' });
          (el as HTMLTextAreaElement).focus();
        }
      }, 120);
    }

    // Live Supabase Direct Sync: fetch live bands & releases rows to guarantee 100% cloud parity
    try {
      const client = getSupabase();
      const bandName = (band.name || (band as any).band_name || '').trim();
      const validUUID = band.id ? ensureUUID(band.id) : null;
      
      if (client && (validUUID || bandName)) {
        let bQuery = client.from('bands').select(BAND_DETAIL_COLUMNS);
        if (validUUID) {
          bQuery = bQuery.eq('id', validUUID);
        } else if (bandName) {
          bQuery = bQuery.ilike('band_name', `%${bandName}%`).limit(1);
        }

        const bIdForRel = validUUID || band.id;
        let rQuery = client.from('releases').select(RELEASE_LIST_COLUMNS).limit(100);
        if (validUUID && band.id && validUUID !== band.id) {
          rQuery = rQuery.or(`band_id.eq.${validUUID},band_id.eq.${band.id}`);
        } else if (bIdForRel) {
          rQuery = rQuery.eq('band_id', bIdForRel);
        }

        Promise.all([
          Promise.resolve(bQuery.maybeSingle()).catch(() => ({ data: null })),
          Promise.resolve(rQuery).catch(() => ({ data: [] }))
        ]).then(([{ data: liveBand }, { data: liveReleases }]: any) => {
          if (!isOpenRef.current || populateReqIdRef.current !== reqId || isSavingRef.current) return;

          let parsedLiveLineup: LineupMember[] = [];
          if (liveBand) {
            if (liveBand.founded_year) setFoundedYear(String(liveBand.founded_year));
            if (liveBand.record_label) setRecordLabel(liveBand.record_label);
            if (liveBand.city) setCity(liveBand.city);
            if (liveBand.state_province) setStateProvince(liveBand.state_province);
            if (liveBand.country) setCountry(liveBand.country);
            if (liveBand.bio && liveBand.bio !== 'Not written yet.') setBio(liveBand.bio);
            if (liveBand.status) setBandStatus(resolveBandStatus(liveBand));
            if (liveBand.micro_genres && Array.isArray(liveBand.micro_genres) && liveBand.micro_genres.length > 0) {
              setMicroGenres(liveBand.micro_genres);
            }
            const liveLogo = resolveCanonicalBandLogo(liveBand);
            if (liveLogo) setAvatarUrl(liveLogo);
            const liveCover = resolveCanonicalBandCover(liveBand);
            if (liveCover) setCoverUrl(liveCover);
            if (liveBand.spotify || liveBand.spotify_url) setSpotifyUrl(liveBand.spotify || liveBand.spotify_url);
            if (liveBand.bandcamp || liveBand.bandcamp_url) setBandcampUrl(liveBand.bandcamp || liveBand.bandcamp_url);
            if (liveBand.metal_archives_url) setMetalArchivesUrl(liveBand.metal_archives_url);
            if (liveBand.featured_youtube_url) setYoutubeUrl(liveBand.featured_youtube_url);

            parsedLiveLineup = parseBandLineup(liveBand.lineup);
            if (!lineupDirtyRef.current) {
              if (isGorgasm && isStaleGorgasmLineup(parsedLiveLineup)) {
                setLineup(GORGASM_OFFICIAL_LINEUP);
              } else if (parsedLiveLineup.length > 0) {
                setLineup(parsedLiveLineup);
              } else if (isBirdflesh) {
                setLineup([
                  { id: 'bf-1', name: 'Adde Mitroulis', role: 'Drums, Vocals', status: 'active', years: '1997–present' },
                  { id: 'bf-2', name: 'Joakim Svensson', role: 'Bass, Vocals', status: 'active', years: '2007–present' },
                  { id: 'bf-3', name: 'Elis Edin Markskog', role: 'Guitars, Vocals', status: 'active', years: '2011–present' }
                ]);
              }
            }
          }

          const currentlyWiped = isDiscographyWiped(band.id, validUUID || undefined, bandName);
          if (!currentlyWiped && liveReleases && Array.isArray(liveReleases) && liveReleases.length > 0) {
            const mappedReleases: DiscographyRelease[] = liveReleases.map((r: any) => {
              const cover = getReleaseCoverUrl(r);
              return {
                id: r.id,
                title: r.title,
                year: resolveAuthenticReleaseYear(r) || r.year || '',
                type: r.type || 'album',
                image_url: cover,
                cover_url: cover,
                cover_image: cover,
                coverUrl: cover,
                coverImage: cover,
                image: cover,
                release_info: r.label || '',
                catalog_id: r.catalog_id || '',
                label: r.label || '',
                tracks: Array.isArray(r.tracks) ? r.tracks : []
              };
            });
            const latestCached = loadBandDiscographyFromCache(band.id, band.name);
            const mergedReleases = deduplicateDiscography([...initialAlbums, ...(latestCached || []), ...mappedReleases], bandName);
            setAlbums(mergedReleases.sort((a: any, b: any) => parseInt(b.year || '0') - parseInt(a.year || '0')));
            if (band.id) saveBandDiscographyToCache(band.id, band.name, mergedReleases);
            if (liveBand?.id) saveBandDiscographyToCache(liveBand.id, liveBand.band_name, mergedReleases);
          }

          if (liveBand) {
            const effectiveLineup = parsedLiveLineup.length > 0 ? parsedLiveLineup : cleanLineup;
            const liveLogo = resolveCanonicalBandLogo(liveBand) || resolveCanonicalBandLogo(band);
            const liveCover = resolveCanonicalBandCover(liveBand) || resolveCanonicalBandCover(band);
            const refreshedBand: CommunityBandRecord = {
              ...band,
              ...liveBand,
              name: liveBand.band_name || liveBand.name || band.name,
              band_name: liveBand.band_name || liveBand.name || band.name,
              avatar_url: liveLogo,
              logo_url: liveLogo,
              cover_url: liveCover,
              banner_url: liveCover,
              status: liveBand.status || ((liveBand as any).is_split_up ? 'split-up' : band.status),
              lineup: (isGorgasm && isStaleGorgasmLineup(effectiveLineup)) ? GORGASM_OFFICIAL_LINEUP : effectiveLineup,
              discography: (liveReleases && liveReleases.length > 0) ? deduplicateDiscography([...initialAlbums, ...liveReleases], bandName) : band.discography
            };
            communityBandManager.upsertBand(refreshedBand, { isNew: false, skipRemoteSync: true });
            setSelectedBand(refreshedBand);
            selectedBandRef.current = refreshedBand;
          }
        }).catch(() => {});
      }
    } catch (_) {}
  };

  // Delete Community Band Archive with clean in-app confirmation
  const handleDeleteBand = (band: CommunityBandRecord) => {
    setConfirmDeleteBand(band);
  };

  const executeDeleteBand = async (band: CommunityBandRecord) => {
    setIsDeleting(true);
    try {
      const bandTitle = band.name || 'this band';
      const res = await communityBandManager.deleteCommunityBand(band.id, true);
      if (res.success) {
        try {
          localStorage.removeItem(`nexus_core_band_lineup_${band.id}`);
          localStorage.removeItem(`nexus_core_band_lineup_${ensureUUID(band.id)}`);
          if (band.name) localStorage.removeItem(`nexus_core_band_lineup_${band.name.toLowerCase().trim()}`);
          localStorage.removeItem(`nexus_core_band_logo_${band.id}`);
          localStorage.removeItem(`nexus_core_band_cover_${band.id}`);
        } catch {}
        setBandsList(prev => prev.filter(b => b.id !== band.id && ensureUUID(b.id) !== ensureUUID(band.id) && (b.name || '').toLowerCase().trim() !== (band.name || '').toLowerCase().trim()));
        triggerNotification?.(`🗑️ Deleted community archive for "${bandTitle}".`);
        loadBands();
        if (selectedBand?.id === band.id) {
          resetForm();
          setActivePage('list');
        }
      } else {
        triggerNotification?.(`❌ Failed to delete archive: ${res.error || 'Unknown error'}`);
      }
    } finally {
      setIsDeleting(false);
      setConfirmDeleteBand(null);
    }
  };

  const resetForm = () => {
    populateReqIdRef.current++;
    lineupDirtyRef.current = false;
    setSelectedBand(null);
    selectedBandRef.current = null;
    setIsCreatingNew(true);
    setName('');
    setGenre('Extreme Metal');
    setMicroGenres(['Death Metal']);
    setFoundedYear('');
    setBandStatus('active');
    setCity('');
    setStateProvince('');
    setCountry('USA');
    setRecordLabel('');
    setBio('Not written yet.');
    setAvatarUrl('');
    setCoverUrl('');
    setSpotifyUrl('');
    setBandcampUrl('');
    setMetalArchivesUrl('');
    setYoutubeUrl('');
    setCuratorHandle(userProfile?.console_handle || userProfile?.handle || '@community_archivist');
    setLineup([]);
    setAlbums([]);
    setEditingAlbumIdx(null);
    setEditingMemberIdx(null);
    setActiveTab('overview');
    setShowImageUrlInputs(false);
    setAutofillUrlInput('');
    setDraftSavedAt(null);
    resetReleaseInputs();
    captureListScrollTop();
    setActivePage('editor');
  };

  const resumeSavedDraft = () => {
    const draft = savedDraft || loadCommunityBandDraft();
    if (!draft) return;
    populateReqIdRef.current++;
    lineupDirtyRef.current = false;
    setSelectedBand(null);
    selectedBandRef.current = null;
    setIsCreatingNew(true);
    setName(draft.name || '');
    setGenre(draft.genre || 'Extreme Metal');
    setMicroGenres(Array.isArray(draft.microGenres) ? draft.microGenres : []);
    setFoundedYear(draft.foundedYear || '');
    setBandStatus(draft.bandStatus || 'active');
    setCity(draft.city || '');
    setStateProvince(draft.stateProvince || '');
    setCountry(draft.country || 'USA');
    setRecordLabel(draft.recordLabel || '');
    setBio(draft.bio || 'Not written yet.');
    setAvatarUrl(draft.avatarUrl || '');
    setCoverUrl(draft.coverUrl || '');
    setSpotifyUrl(draft.spotifyUrl || '');
    setBandcampUrl(draft.bandcampUrl || '');
    setMetalArchivesUrl(draft.metalArchivesUrl || '');
    setYoutubeUrl(draft.youtubeUrl || '');
    setLineup(Array.isArray(draft.lineup) ? draft.lineup : []);
    setAlbums(Array.isArray(draft.albums) ? draft.albums : []);
    setEditingAlbumIdx(null);
    setEditingMemberIdx(null);
    setActiveTab('overview');
    setShowImageUrlInputs(false);
    setDraftSavedAt(draft.savedAt || new Date().toISOString());
    resetReleaseInputs();
    captureListScrollTop();
    setActivePage('editor');
  };

  const handleDiscardDraft = () => {
    clearCommunityBandDraft();
    setSavedDraft(null);
    setDraftSavedAt(null);
    triggerNotification?.('Cleared saved local archive draft.');
  };

  const handleAutofillFromUrl = async () => {
    const trimmed = autofillUrlInput.trim();
    if (!trimmed) return;

    const prefill = buildOfflineUrlPrefill(trimmed);
    if (!prefill) {
      triggerNotification?.('Paste a Metal-Archives or Bandcamp band URL to auto-fill.');
      return;
    }

    setIsAutofillingUrl(true);
    try {
      if (prefill.name && !name.trim()) setName(prefill.name);
      if (prefill.genre) {
        const matchedCluster = MASTER_GENRES.find(
          (c) => c.name.toLowerCase() === prefill.genre!.toLowerCase()
        )?.name;
        if (matchedCluster) setGenre(matchedCluster);
      }
      if (prefill.microGenres && prefill.microGenres.length > 0 && microGenres.length <= 1) {
        setMicroGenres(prefill.microGenres);
      }
      if (prefill.foundedYear && !foundedYear.trim()) setFoundedYear(prefill.foundedYear);
      if (prefill.bandStatus) setBandStatus(prefill.bandStatus);
      if (prefill.city && !city.trim()) setCity(prefill.city);
      if (prefill.stateProvince && !stateProvince.trim()) setStateProvince(prefill.stateProvince);
      if (prefill.country && (!country.trim() || country === 'USA')) setCountry(prefill.country);
      if (prefill.recordLabel && !recordLabel.trim()) setRecordLabel(prefill.recordLabel);
      if (prefill.bio && (!bio.trim() || bio === 'Not written yet.')) setBio(prefill.bio);
      if (prefill.metalArchivesUrl) setMetalArchivesUrl(prefill.metalArchivesUrl);
      if (prefill.bandcampUrl) setBandcampUrl(prefill.bandcampUrl);
      if (prefill.spotifyUrl && !spotifyUrl.trim()) setSpotifyUrl(prefill.spotifyUrl);
      if (prefill.youtubeUrl && !youtubeUrl.trim()) setYoutubeUrl(prefill.youtubeUrl);

      // Best-effort online enrichment when connected (gracefully skipped offline)
      if (typeof navigator === 'undefined' || navigator.onLine) {
        try {
          const online = await enrichBandMetadataAsync(prefill.name || name);
          if (online) {
            if (online.founded_year) setFoundedYear((prev) => prev || String(online.founded_year));
            if (online.record_label) setRecordLabel((prev) => prev || online.record_label || '');
            if (online.city) setCity((prev) => prev || online.city || '');
            if (online.state_province) setStateProvince((prev) => prev || online.state_province || '');
            if (online.country) setCountry((prev) => (prev && prev !== 'USA' ? prev : online.country || prev));
            if (online.bio) setBio((prev) => (!prev || prev === 'Not written yet.' ? online.bio || prev : prev));
          }
        } catch {
          // Offline-safe: local prefill already applied
        }
      }

      triggerNotification?.(
        `Auto-filled "${prefill.name}" from ${prefill.source === 'metal-archives' ? 'Metal-Archives' : 'Bandcamp'} URL.`
      );
      setAutofillUrlInput('');
    } finally {
      setIsAutofillingUrl(false);
    }
  };

  const resetReleaseInputs = () => {
    setReleaseTitle('');
    setReleaseYear(new Date().getFullYear().toString());
    setReleaseType('album');
    setReleaseLabel('');
    setReleaseCatalogId('');
    setReleaseImageUrl('');
    setReleaseTracks([]);
    setNewTrackTitle('');
    setNewTrackDuration('');
    setNewTrackLyrics('');
    setShowNewTrackLyricsInput(false);
    setEditingAlbumIdx(null);
  };

  // Lineup Handlers
  const handleAddOrUpdateMember = () => {
    if (!newMemberName.trim()) return;
    lineupDirtyRef.current = true;

    if (editingMemberIdx !== null) {
      const updated = [...lineup];
      updated[editingMemberIdx] = {
        ...updated[editingMemberIdx],
        name: newMemberName.trim(),
        role: newMemberRole.trim() || 'Musician',
        status: newMemberStatus,
        years: newMemberYears.trim() || 'Present'
      };
      setLineup(updated);
      setEditingMemberIdx(null);
    } else {
      const newMem: LineupMember = {
        id: `mem-${Date.now()}-${Math.random().toString(36).substring(2, 5)}`,
        name: newMemberName.trim(),
        role: newMemberRole.trim() || 'Musician',
        status: newMemberStatus,
        years: newMemberYears.trim() || 'Present'
      };
      setLineup([...lineup, newMem]);
    }

    setNewMemberName('');
    setNewMemberRole('');
    setNewMemberYears('');
    setNewMemberStatus('active');
  };

  const handleEditMember = (idx: number) => {
    const mem = lineup[idx];
    setEditingMemberIdx(idx);
    setNewMemberName(mem.name);
    setNewMemberRole(mem.role);
    setNewMemberStatus(mem.status || 'active');
    setNewMemberYears(mem.years || '');
  };

  const handleRemoveMember = (idx: number) => {
    lineupDirtyRef.current = true;
    setLineup(lineup.filter((_, i) => i !== idx));
    if (editingMemberIdx === idx) {
      setEditingMemberIdx(null);
      setNewMemberName('');
      setNewMemberRole('');
      setNewMemberYears('');
    }
  };

  // Discography & Tracklist Handlers
  const handleLoadReleaseForEdit = (idx: number) => {
    const alb = albums[idx];
    setEditingAlbumIdx(idx);
    setReleaseTitle(alb.title);
    setReleaseYear(alb.year);
    setReleaseType((['album', 'ep', 'single', 'demo'].includes((alb.type || '').toLowerCase()) ? (alb.type.toLowerCase() as any) : 'album'));
    setReleaseLabel(alb.label || alb.release_info || '');
    setReleaseCatalogId(alb.catalog_id || '');
    setReleaseImageUrl(getReleaseCoverUrl(alb));
    setReleaseTracks(alb.tracks || []);
    setNewTrackTitle('');
    setNewTrackDuration('');
  };

  const handleSaveRelease = () => {
    if (!releaseTitle.trim()) return;

    const releaseId = editingAlbumIdx !== null 
      ? (albums[editingAlbumIdx]?.id ? ensureUUID(albums[editingAlbumIdx].id) : generateUUID())
      : generateUUID();

    const coverVal = releaseImageUrl.trim() || undefined;
    const releaseData: DiscographyRelease = {
      id: releaseId,
      title: releaseTitle.trim(),
      year: releaseYear.trim() || new Date().getFullYear().toString(),
      type: releaseType,
      image_url: coverVal,
      cover_url: coverVal,
      cover_image: coverVal,
      coverUrl: coverVal,
      coverImage: coverVal,
      image: coverVal,
      label: releaseLabel.trim() || undefined,
      release_info: releaseLabel.trim() || undefined,
      catalog_id: releaseCatalogId.trim() || undefined,
      tracks: releaseTracks
    };

    let updated = [...albums];
    if (editingAlbumIdx !== null) {
      updated[editingAlbumIdx] = releaseData;
    } else {
      updated.push(releaseData);
    }
    updated.sort((a, b) => parseInt(b.year || '0') - parseInt(a.year || '0'));
    setAlbums(updated);

    resetReleaseInputs();
  };

  const handleRemoveAlbum = (idx: number) => {
    const targetAlbum = albums[idx];
    if (targetAlbum) {
      markReleaseDeletedInStorage(targetAlbum.id, targetAlbum.title, selectedBand?.id || selectedBand?.name);
      if (targetAlbum.id) {
        deleteReleaseFromDatabase(targetAlbum.id, undefined, selectedBand?.id || selectedBand?.name, targetAlbum.title);
      }
    }
    setAlbums(albums.filter((_, i) => i !== idx));
    if (editingAlbumIdx === idx) {
      resetReleaseInputs();
    }
  };

  const handleAddTrackToRelease = () => {
    if (!newTrackTitle.trim()) return;
    const trackNum = releaseTracks.length + 1;
    const newTrack: DiscographyTrack = {
      number: trackNum,
      title: newTrackTitle.trim(),
      duration: newTrackDuration.trim() || '3:30',
      lyrics: newTrackLyrics.trim() || undefined
    };
    setReleaseTracks([...releaseTracks, newTrack]);
    setNewTrackTitle('');
    setNewTrackDuration('');
    setNewTrackLyrics('');
    setShowNewTrackLyricsInput(false);
  };

  const handleRemoveTrack = (tIdx: number) => {
    const filtered = releaseTracks.filter((_, i) => i !== tIdx).map((t, idx) => ({
      ...t,
      number: idx + 1
    }));
    setReleaseTracks(filtered);
  };

  const handleMoveTrack = (tIdx: number, direction: -1 | 1) => {
    const targetIdx = tIdx + direction;
    if (targetIdx < 0 || targetIdx >= releaseTracks.length) return;
    const copy = [...releaseTracks];
    const [moved] = copy.splice(tIdx, 1);
    copy.splice(targetIdx, 0, moved);
    setReleaseTracks(copy.map((t, idx) => ({ ...t, number: idx + 1 })));
  };

  const handleMoveLineupMember = (mIdx: number, direction: -1 | 1) => {
    const targetIdx = mIdx + direction;
    if (targetIdx < 0 || targetIdx >= lineup.length) return;
    lineupDirtyRef.current = true;
    const copy = [...lineup];
    const [moved] = copy.splice(mIdx, 1);
    copy.splice(targetIdx, 0, moved);
    setLineup(copy);
  };

  const handleBulkParseLineup = () => {
    const parsed = parseBulkLineupText(quickPasteLineupText);
    if (parsed.length === 0) {
      triggerNotification?.('⚠️ Could not detect members. Format each line like: "John Gallagher - Guitars, Vocals (1991-present)"');
      return;
    }
    lineupDirtyRef.current = true;
    setLineup((prev) => deduplicateLineup([...prev, ...parsed]));
    setQuickPasteLineupText('');
    setShowQuickPasteLineup(false);
    triggerNotification?.(`✅ Added ${parsed.length} members to lineup!`);
  };

  const handleBulkParseTracklist = () => {
    const parsed = parseBulkTracklistText(quickPasteTracklistText);
    if (parsed.length === 0) {
      triggerNotification?.('⚠️ Could not parse tracks. Paste one song per line (e.g. "1. Grotesque Impalement 05:10").');
      return;
    }
    setReleaseTracks(parsed);
    setQuickPasteTracklistText('');
    setShowQuickPasteTracklist(false);
    triggerNotification?.(`✅ Parsed ${parsed.length} tracks (${formatTotalTrackRuntime(parsed)} total)!`);
  };

  const handleAddCustomMicroGenre = () => {
    const trimmed = customMicroGenreInput.trim();
    if (!trimmed) return;
    if (!microGenres.some((g) => g.toLowerCase() === trimmed.toLowerCase())) {
      setMicroGenres((prev) => [...prev, trimmed]);
    }
    setCustomMicroGenreInput('');
  };

  // Full Save to Supabase and Local Storage
  const handleSave = async () => {
    if (isSaving || isSavingRef.current || !name.trim()) return;

    isSavingRef.current = true;
    setIsSaving(true);
    populateReqIdRef.current++;

    try {
      // Auto-commit any currently typed lineup member in the input fields
      let finalLineup = [...lineup];
      if (newMemberName.trim()) {
        const pendingMember: LineupMember = {
          id: editingMemberIdx !== null && lineup[editingMemberIdx]?.id
            ? lineup[editingMemberIdx].id
            : `mem-${Date.now()}-${Math.random().toString(36).substring(2, 5)}`,
          name: newMemberName.trim(),
          role: newMemberRole.trim() || 'Musician',
          status: newMemberStatus,
          years: newMemberYears.trim() || 'Present'
        };
        if (editingMemberIdx !== null && editingMemberIdx < finalLineup.length) {
          finalLineup[editingMemberIdx] = pendingMember;
        } else {
          finalLineup.push(pendingMember);
        }
        setLineup(finalLineup);
        setNewMemberName('');
        setNewMemberRole('');
        setNewMemberYears('');
        setEditingMemberIdx(null);
      }

      // Auto-commit any currently typed release in the input fields
      let finalAlbums = [...albums];
      if (releaseTitle.trim()) {
        const releaseId = editingAlbumIdx !== null && albums[editingAlbumIdx]?.id
          ? ensureUUID(albums[editingAlbumIdx].id)
          : generateUUID();
        const coverVal = releaseImageUrl.trim() || undefined;
        const pendingRelease: DiscographyRelease = {
          id: releaseId,
          title: releaseTitle.trim(),
          year: releaseYear.trim() || new Date().getFullYear().toString(),
          type: releaseType,
          image_url: coverVal,
          cover_url: coverVal,
          cover_image: coverVal,
          coverUrl: coverVal,
          coverImage: coverVal,
          image: coverVal,
          label: releaseLabel.trim() || undefined,
          release_info: releaseLabel.trim() || undefined,
          catalog_id: releaseCatalogId.trim() || undefined,
          tracks: releaseTracks
        };
        if (editingAlbumIdx !== null && editingAlbumIdx < finalAlbums.length) {
          finalAlbums[editingAlbumIdx] = pendingRelease;
        } else {
          finalAlbums.push(pendingRelease);
        }
        finalAlbums.sort((a, b) => parseInt(b.year || '0') - parseInt(a.year || '0'));
        setAlbums(finalAlbums);
        resetReleaseInputs();
      }

      const resolvedCreatorId = selectedBand?.creator_id || userProfile?.id || (userProfile?.console_handle ? userProfile.console_handle : undefined);

      const parsedFoundedYear = foundedYear.trim() ? parseInt(foundedYear.trim(), 10) : undefined;
      const validFoundedYear = (parsedFoundedYear && !isNaN(parsedFoundedYear) && parsedFoundedYear > 0) ? parsedFoundedYear : undefined;

      // Assign valid UUID: new generation for new band, preserved UUID for existing band
      const bandId = isCreatingNew
        ? generateUUID()
        : (selectedBand?.id ? ensureUUID(selectedBand.id) : generateUUID());

      const rawLineupToSave = (finalLineup.length === 0 && !lineupDirtyRef.current && selectedBand?.lineup)
        ? parseBandLineup(selectedBand.lineup)
        : finalLineup;
      const finalLineupToSave = deduplicateLineup(rawLineupToSave);
      const isExplicitLineupClear = Boolean(lineupDirtyRef.current && finalLineupToSave.length === 0);
      const finalAlbumsToSave = finalAlbums;

      const bandPayload: Partial<CommunityBandRecord> & { band_name: string } = {
        id: bandId,
        band_name: name.trim(),
        name: name.trim(),
        genre: genre || (microGenres.length > 0 ? microGenres[0] : 'Extreme Metal'),
        micro_genres: microGenres.length > 0 ? microGenres : (genre ? [genre] : ['Extreme Metal']),
        subgenres: microGenres.length > 0 ? microGenres : (genre ? [genre] : ['Extreme Metal']),
        founded_year: validFoundedYear !== undefined ? String(validFoundedYear) : undefined,
        status: bandStatus,
        is_split_up: bandStatus === 'split-up',
        city: city.trim(),
        state_province: stateProvince.trim(),
        country: country.trim(),
        record_label: recordLabel.trim() || undefined,
        label: recordLabel.trim() || undefined,
        bio: bio.trim(),
        avatar_url: avatarUrl.trim(),
        logo_url: avatarUrl.trim(),
        cover_url: coverUrl.trim(),
        banner_url: coverUrl.trim(),
        spotify_url: spotifyUrl.trim() || undefined,
        spotify: spotifyUrl.trim() || undefined,
        bandcamp_url: bandcampUrl.trim() || undefined,
        bandcamp: bandcampUrl.trim() || undefined,
        metal_archives_url: metalArchivesUrl.trim() || undefined,
        youtube_url: youtubeUrl.trim() || undefined,
        featured_youtube_url: youtubeUrl.trim() || undefined,
        lineup: finalLineupToSave,
        discography: finalAlbumsToSave,
        creator_id: resolvedCreatorId,
        curated_by: curatorHandle || userProfile?.console_handle || userProfile?.handle || '@fan_archivist',
        curator_name: userProfile?.full_name || userProfile?.name || 'Community Archivist',
        verification_status: selectedBand?.verification_status || 'community_archive'
      };

      // Update local state/cache immediately without triggering a competing background Supabase sync
      const savedRecord = communityBandManager.upsertCommunityBand(bandPayload, {
        isNew: isCreatingNew,
        skipRemoteSync: true,
        allowEmptyLineup: isExplicitLineupClear
      });

      // Cache or clear lineup in localStorage for immediate cross-portal availability
      try {
        const nameKey = name.trim().toLowerCase();
        const lineupKeys = Array.from(new Set([
          `nexus_core_band_lineup_${bandId}`,
          `nexus_core_band_lineup_${ensureUUID(bandId)}`,
          savedRecord?.id ? `nexus_core_band_lineup_${savedRecord.id}` : null,
          savedRecord?.id ? `nexus_core_band_lineup_${ensureUUID(savedRecord.id)}` : null,
          nameKey ? `nexus_core_band_lineup_${nameKey}` : null,
          nameKey ? `nexus_core_band_lineup_${nameKey.replace(/[^a-z0-9]/g, '_')}` : null,
          nameKey ? `nexus_core_band_lineup_${nameKey.replace(/[^a-z0-9]/g, '-')}` : null
        ].filter(Boolean) as string[]));

        if (finalLineupToSave.length > 0) {
          const serializedLineup = JSON.stringify(finalLineupToSave);
          lineupKeys.forEach(k => localStorage.setItem(k, serializedLineup));
        } else if (isExplicitLineupClear) {
          lineupKeys.forEach(k => localStorage.setItem(k, '[]'));
        }
        window.dispatchEvent(new CustomEvent('nexus_band_lineup_updated', {
          detail: { bandId: savedRecord?.id || bandId, lineup: finalLineupToSave }
        }));
      } catch {}

      // Cache discography to localStorage and memory for permanent resilience
      try {
        saveBandDiscographyToCache(bandId, name, finalAlbumsToSave);
        if (savedRecord?.id) {
          saveBandDiscographyToCache(savedRecord.id, name, finalAlbumsToSave);
        }
        window.dispatchEvent(new CustomEvent('nexus_band_discography_updated', {
          detail: { bandId: savedRecord?.id || bandId, discography: finalAlbumsToSave }
        }));
      } catch {}

      // Single serialized Supabase sync (awaits completion with explicit lineup intent)
      try {
        const syncPayload: CommunityBandRecord = {
          ...savedRecord,
          lineup: finalLineupToSave,
          discography: finalAlbumsToSave
        };
        const syncRes = await communityBandManager.syncToSupabaseTables(syncPayload, {
          isNew: isCreatingNew,
          allowEmptyLineup: isExplicitLineupClear
        });
        if (!syncRes.success && syncRes.error) {
          console.error('[CommunityBandCuratorModal] Remote Supabase sync error:', syncRes.error);
          triggerNotification?.(`⚠️ Saved locally, cloud sync notice: ${syncRes.error}`);
        } else {
          triggerNotification?.(`⚡ Saved & synchronized "${savedRecord.name}" (${finalLineupToSave.length} members, ${finalAlbumsToSave.length} releases) to cloud archive!`);
        }
      } catch (syncErr: any) {
        console.warn('[CommunityBandCuratorModal] Remote Supabase sync deferred (offline / offline queue active):', syncErr);
        triggerNotification?.(`⚡ Saved locally (${savedRecord.name}). Remote sync queued.`);
      }

      setSavedFeedback(true);
      setTimeout(() => setSavedFeedback(false), 3000);

      // Re-fetch authoritative record ID/fields after sync without re-running populateForm's racy async re-clobber
      const canonicalSaved = communityBandManager.findByName(savedRecord.name || name.trim()) || savedRecord;
      const normalizedSaved: CommunityBandRecord = {
        ...canonicalSaved,
        lineup: finalLineupToSave,
        discography: finalAlbumsToSave
      };
      if (isCreatingNew) {
        clearCommunityBandDraft();
        setSavedDraft(null);
        setDraftSavedAt(null);
      }
      setPendingSyncVersion((v) => v + 1);
      setIsCreatingNew(false);
      setSelectedBand(normalizedSaved);
      selectedBandRef.current = normalizedSaved;
      lineupDirtyRef.current = false;
      prevBandKeyRef.current = `${normalizedSaved.id || ''}:${normalizedSaved.name || ''}`;
      setLineup(finalLineupToSave);
      setAlbums(finalAlbumsToSave);
      loadBands();
      onSaved?.(normalizedSaved);
    } catch (error) {
      console.error('Failed to save archive:', error);
      triggerNotification?.(`❌ Failed to save band archive: ${error instanceof Error ? error.message : 'Unknown error'}`);
    } finally {
      isSavingRef.current = false;
      setIsSaving(false);
    }
  };

  const pendingSyncTokens = useMemo(
    () => getPendingSyncBandTokens(),
    [pendingSyncVersion, bandsList.length, activePage]
  );

  const pendingSyncCount = useMemo(
    () => bandsList.filter((b) => isBandPendingOfflineSync(b, pendingSyncTokens)).length,
    [bandsList, pendingSyncTokens]
  );

  const duplicateMatches = useMemo(() => {
    if (!isCreatingNew) return [];
    return findSimilarCommunityBands(name, country, bandsList, selectedBand?.id);
  }, [isCreatingNew, name, country, bandsList, selectedBand?.id]);

  if (!isOpen) return null;

  const getBandStats = (band: CommunityBandRecord) => {
    const cached = loadBandDiscographyFromCache(band.id, band.name) || [];
    const direct = band.discography || [];
    const releases = deduplicateDiscography([...direct, ...cached], band.name);
    const members = parseBandLineup(band.lineup);
    const isGorg = isGorgasmBand(band.id || band.name || (band as any).band_name, (band as any).custom_slug);
    const logo = resolveCanonicalBandLogo(band) || (isGorg ? GORGASM_OFFICIAL_LOGO : '');
    const cover = resolveCanonicalBandCover(band);
    const hasBio = Boolean(band.bio && band.bio !== 'Not written yet.' && !band.bio.startsWith('Community-curated archive'));
    const hasSpotify = Boolean(band.spotify_url || band.spotify);
    const hasBandcamp = Boolean(band.bandcamp_url || band.bandcamp);
    const hasMA = Boolean(band.metal_archives_url);
    const hasYT = Boolean(band.youtube_url || band.featured_youtube_url);

    let score = 0;
    if (logo) score += 25;
    if (hasBio) score += 25;
    if (members.length > 0) score += 25;
    if (releases.length > 0) score += 25;

    return {
      releasesCount: releases.length,
      membersCount: members.length,
      logo,
      cover,
      hasBio,
      hasSpotify,
      hasBandcamp,
      hasMA,
      hasYT,
      completeness: score,
      status: resolveBandStatus(band),
    };
  };

  const filteredBands = bandsList
    .filter((b) => {
      const q = searchQuery.toLowerCase().trim();
      const matchesQuery =
        !q ||
        (b.name || '').toLowerCase().includes(q) ||
        (b.genre || '').toLowerCase().includes(q) ||
        (b.city || '').toLowerCase().includes(q) ||
        (b.country || '').toLowerCase().includes(q) ||
        (b.record_label || '').toLowerCase().includes(q) ||
        (Array.isArray(b.micro_genres) && b.micro_genres.some((g) => g.toLowerCase().includes(q)));

      if (!matchesQuery) return false;

      const stats = getBandStats(b);
      if (directoryFilter === 'needs-info') return stats.completeness < 100;
      if (directoryFilter === 'needs-logo') return !stats.logo;
      if (directoryFilter === 'needs-bio') return !stats.hasBio;
      if (directoryFilter === 'needs-releases') return stats.releasesCount === 0;
      if (directoryFilter === 'needs-lineup') return stats.membersCount === 0;
      if (directoryFilter === 'pending-sync') return isBandPendingOfflineSync(b, pendingSyncTokens);
      if (directoryFilter === 'active') return stats.status === 'active';
      if (directoryFilter === 'split-up') return stats.status === 'split-up';
      if (directoryFilter === 'has-streaming') return stats.hasSpotify || stats.hasBandcamp;
      return true;
    })
    .sort((a, b) => {
      if (directorySort === 'most-releases') {
        const diff = getBandStats(b).releasesCount - getBandStats(a).releasesCount;
        if (diff !== 0) return diff;
      } else if (directorySort === 'completeness') {
        const diff = getBandStats(b).completeness - getBandStats(a).completeness;
        if (diff !== 0) return diff;
      }
      return (a.name || '').localeCompare(b.name || '', undefined, { sensitivity: 'base', numeric: true });
    });

  const editorReadiness = (() => {
    let score = 0;
    if (name.trim()) score += 25;
    if (avatarUrl.trim() || coverUrl.trim()) score += 15;
    if (bio.trim().length >= 15) score += 20;
    if (lineup.length > 0) score += 20;
    if (albums.length > 0) score += 20;
    return Math.min(100, score);
  })();

  const handleViewPublicProfile = (band: CommunityBandRecord | null | undefined) => {
    if (!band) return;
    const bandName = String(band.name || (band as any).band_name || '').trim();
    if (!bandName && !band.id) return;
    const rawSlug = String(
      band.custom_slug || (band as any).slug || bandName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
    ).trim();
    const isGorg = isGorgasmBand(band.id || bandName, rawSlug);
    const bestLogo = pickBestBandImage(
      band.logo_url,
      (band as any).avatar_url,
      (band as any).avatar,
      isGorg ? GORGASM_OFFICIAL_LOGO : ''
    );
    const bestBanner = pickBestBandImage(
      band.banner_url,
      band.cover_url,
      (band as any).cover,
      (band as any).banner
    );
    const genreLabel =
      (Array.isArray(band.micro_genres) && band.micro_genres[0]) ||
      band.genre ||
      'Extreme Metal';
    const locationLabel = [band.city, band.state_province, band.country]
      .filter(Boolean)
      .join(', ') || (band as any).homebase || (band as any).location || '';
    const isVerified = Boolean(
      (band as any).is_verified === true ||
        band.verification_status === 'verified_official' ||
        band.verification_status === 'verified'
    );

    const detailPayload = {
      ...band,
      id: band.id,
      band_id: band.id,
      name: bandName,
      band_name: bandName,
      handle: rawSlug ? `@${rawSlug}` : undefined,
      console_handle: rawSlug || undefined,
      custom_slug: rawSlug || undefined,
      avatar: bestLogo || undefined,
      avatar_url: bestLogo || undefined,
      logo_url: bestLogo || undefined,
      banner: bestBanner || undefined,
      banner_url: bestBanner || undefined,
      cover_url: bestBanner || undefined,
      genre: genreLabel,
      micro_genres: Array.isArray(band.micro_genres) ? band.micro_genres : [],
      location: locationLabel,
      homebase: locationLabel,
      bio: band.bio || '',
      role: 'Band / Artist',
      account_type: 'band',
      type: 'band',
      isBandProfile: true,
      isPersonal: false,
      isCommunityArchive: !isVerified,
      is_verified: isVerified,
    };

    captureListScrollTop();
    useModalStore.getState().openPublicProfile({ profile: detailPayload });
    onClose();
    triggerNotification?.(`Opening ${bandName || 'band'} public profile`);
  };

  return (
    <div className="fixed inset-0 z-[1000005] bg-black/85 backdrop-blur-md flex items-center justify-center p-0 sm:p-4 md:p-6 pb-0 sm:pb-6 overflow-y-auto animate-in fade-in duration-200">
      <div className="w-full max-w-4xl bg-[#070709] border border-zinc-800/80 rounded-none sm:rounded-2xl shadow-2xl overflow-hidden flex flex-col h-full max-h-[100dvh] sm:max-h-[88vh] sm:h-[88vh]">
        {/* Global Modal Header - Obsidian 2.0 */}
        <div className="px-4 sm:px-6 py-3.5 border-b border-zinc-800/80 bg-[#0a0a0d] flex items-center justify-between shrink-0 gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div
              className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 ${workspaceTheme.bgSoft} ${workspaceTheme.border} ${workspaceTheme.text}`}
            >
              <Users className="w-4 h-4 sm:w-5 sm:h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 min-w-0">
                <h3 className="text-sm sm:text-base font-semibold text-zinc-100 tracking-tight truncate">
                  {hubTab === 'labels'
                    ? (isEditingLabel ? 'Label Editor' : 'Community Label Hub')
                    : activePage === 'editor'
                    ? (name.trim() ? name : (isCreatingNew ? 'New Archive' : 'Edit Archive'))
                    : activePage === 'claims'
                    ? 'Pending Band Claims'
                    : 'Community Band Hub'}
                </h3>
                {hubTab === 'bands' && activePage === 'editor' && (
                  <span
                    className={`hidden sm:inline-flex items-center px-2 py-0.5 rounded-md border text-[11px] font-medium shrink-0 ${workspaceTheme.badge}`}
                  >
                    {isCreatingNew ? 'Draft' : 'Archive'}
                  </span>
                )}
              </div>
              <p className="text-xs text-zinc-400 truncate hidden sm:block mt-0.5">
                {hubTab === 'labels'
                  ? 'Seed unclaimed label pages, edit links, and connect band rosters.'
                  : activePage === 'list'
                  ? 'Select an existing archive or create a new community band profile.'
                  : activePage === 'claims'
                  ? 'Verify artist proof of ownership to transfer page control and start 14-day trials.'
                  : (isCreatingNew
                    ? 'Saves locally right away and syncs to the catalog when online.'
                    : `Editing ${selectedBand?.name || 'community band archive'}`)}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {isAdmin && hubTab === 'bands' && activePage !== 'editor' && (
              <button
                type="button"
                onClick={() => {
                  if (activePage === 'claims') {
                    setActivePage('list');
                  } else {
                    captureListScrollTop();
                    setActivePage('claims');
                    loadPendingClaims();
                  }
                }}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 border transition-colors cursor-pointer ${
                  activePage === 'claims'
                    ? `${workspaceTheme.bgSoft} ${workspaceTheme.border} ${workspaceTheme.text}`
                    : 'bg-[#0d0d11] hover:bg-zinc-900 border-zinc-800/80 text-zinc-300'
                }`}
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>{activePage === 'claims' ? 'Archives' : 'Claims'}</span>
                {pendingClaims.length > 0 && (
                  <span className="px-1.5 py-0.2 rounded bg-zinc-800 border border-zinc-700 text-[10px] text-zinc-200 tabular-nums">
                    {pendingClaims.length}
                  </span>
                )}
              </button>
            )}

            {hubTab === 'bands' && activePage === 'editor' && (
              <>
                <button
                  type="button"
                  onClick={() => setActivePage('list')}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#0d0d11] hover:bg-zinc-900 text-zinc-300 hover:text-zinc-100 border border-zinc-800/80 text-xs font-medium transition-colors cursor-pointer"
                  title="Return to existing archives list"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span className="hidden xs:inline">Archives</span>
                </button>

                <button
                  type="button"
                  onClick={resetForm}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#0d0d11] hover:bg-zinc-900 text-zinc-300 hover:text-zinc-100 border border-zinc-800/80 text-xs font-medium transition-colors cursor-pointer"
                  title="Start a blank band profile from scratch"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Blank</span>
                </button>

                {selectedBand && !isCreatingNew && (
                  <button
                    type="button"
                    onClick={() => handleViewPublicProfile(selectedBand)}
                    data-curator-view-profile="editor"
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#0d0d11] hover:bg-zinc-900 text-zinc-200 hover:text-white border border-zinc-800/80 text-xs font-medium transition-colors cursor-pointer"
                    title={`View ${selectedBand.name || 'band'} public profile`}
                    aria-label={`View ${selectedBand.name || 'band'} public profile`}
                  >
                    <Eye className={`w-3.5 h-3.5 ${workspaceTheme.text}`} />
                    <span className="hidden sm:inline">View Profile</span>
                  </button>
                )}

                {selectedBand && !isCreatingNew && (
                  <button
                    type="button"
                    onClick={() => handleDeleteBand(selectedBand)}
                    className="p-1.5 sm:px-2.5 sm:py-1.5 rounded-lg bg-[#0d0d11] hover:bg-rose-950/40 text-zinc-400 hover:text-rose-300 border border-zinc-800/80 hover:border-rose-800/50 text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                    title="Permanently delete this community band archive"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Delete</span>
                  </button>
                )}
              </>
            )}

            <button
              type="button"
              onClick={onClose}
              className="p-1.5 sm:px-2.5 sm:py-1.5 rounded-lg bg-[#0d0d11] hover:bg-zinc-900 text-zinc-400 hover:text-zinc-100 transition-colors cursor-pointer border border-zinc-800/80 inline-flex items-center gap-1 text-xs font-medium"
              title="Close modal"
              aria-label="Close modal"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Obsidian 2.0 Bands | Labels Tab Switcher */}
        {!(hubTab === 'bands' && activePage === 'editor') && !isEditingLabel && (
          <div className="px-4 sm:px-6 py-2.5 border-b border-zinc-800/70 bg-[#08080b] shrink-0">
            <div
              role="tablist"
              aria-label="Community Hub Sections"
              className="inline-flex items-center gap-1 p-1 rounded-xl bg-[#0d0d11] border border-zinc-800/90"
            >
              <button
                type="button"
                role="tab"
                aria-selected={hubTab === 'bands'}
                onClick={() => setHubTab('bands')}
                className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                  hubTab === 'bands'
                    ? workspaceTheme.ctaSolid
                    : 'text-zinc-400 hover:text-zinc-100'
                }`}
              >
                <Users className="w-3.5 h-3.5" />
                <span>Bands</span>
                <span className="font-mono tabular-nums text-[10px] opacity-80">
                  ({bandsList.length})
                </span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={hubTab === 'labels'}
                onClick={() => {
                  captureListScrollTop();
                  setHubTab('labels');
                }}
                className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                  hubTab === 'labels'
                    ? workspaceTheme.ctaSolid
                    : 'text-zinc-400 hover:text-zinc-100'
                }`}
              >
                <Disc className="w-3.5 h-3.5" />
                <span>Labels</span>
                <span className="font-mono tabular-nums text-[10px] opacity-80">
                  ({labelsList.length})
                </span>
              </button>
            </div>
          </div>
        )}

        {/* LABELS HUB TAB */}
        {hubTab === 'labels' && (
          <CommunityLabelsTab
            labelsList={labelsList}
            setLabelsList={setLabelsList}
            bandsList={bandsList}
            onBandsLinkedChange={(labelId, linkedIds, unlinkedIds, labelName) => {
              const linkedSet = new Set(linkedIds.map((id) => String(id)));
              const unlinkedSet = new Set(unlinkedIds.map((id) => String(id)));
              setBandsList((prev) =>
                prev.map((b) => {
                  const bid = String(b.id);
                  if (linkedSet.has(bid)) {
                    return {
                      ...b,
                      label_id: labelId,
                      ...(labelName && !b.record_label ? { record_label: labelName } : {}),
                    } as CommunityBandRecord;
                  }
                  if (unlinkedSet.has(bid)) {
                    return { ...b, label_id: null } as CommunityBandRecord;
                  }
                  return b;
                })
              );
            }}
            onRefreshLabels={async () => {
              setIsLoadingLabels(true);
              try {
                const remote = await fetchLabelsFromDatabase({ authoritative: true });
                setLabelsList(remote);
                triggerNotification?.(`Synced ${remote.length} label archives.`);
              } finally {
                setIsLoadingLabels(false);
              }
            }}
            isRefreshing={isLoadingLabels}
            workspaceTheme={workspaceTheme}
            onCloseModal={onClose}
            triggerNotification={triggerNotification}
            onEditorModeChange={setIsEditingLabel}
          />
        )}

        {/* PAGE 1: EXISTING ARCHIVES LIST (Obsidian 2.0 Explorer) */}
        {hubTab === 'bands' && activePage === 'list' && (
          <div
            ref={listScrollContainerRef}
            onScroll={(e) => {
              const top = e.currentTarget.scrollTop;
              if (pendingScrollRestoreRef.current && top === 0) return;
              savedListScrollTopRef.current = top;
              persistedBandsListScrollTop = top;
              if (pendingScrollRestoreRef.current && top > 0) {
                pendingScrollRestoreRef.current = false;
              }
            }}
            className="flex-1 overflow-y-auto p-4 sm:p-6 pb-8 sm:pb-6 space-y-4 bg-[#070709]"
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="min-w-0">
                <h4 className="text-sm sm:text-base font-semibold text-zinc-100 tracking-tight">
                  Band Archives <span className="font-mono tabular-nums text-zinc-500">({bandsList.length})</span>
                </h4>
                <p className="text-xs text-zinc-400 mt-0.5">
                  Select an archive to edit or add a new community band. Offline changes queue automatically.
                </p>
              </div>

              <div className="flex items-center flex-wrap gap-2">
                <button
                  type="button"
                  onClick={handleSyncAllToSupabase}
                  disabled={isSyncingAll}
                  className="px-3 py-2 rounded-lg bg-[#0d0d11] hover:bg-zinc-900 text-zinc-300 hover:text-zinc-100 border border-zinc-800/90 text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors disabled:opacity-50"
                  title="Push all community archives, members, and discography tracklists directly to cloud tables"
                >
                  {isSyncingAll ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-zinc-300" />
                      <span className="truncate max-w-[140px] sm:max-w-[180px]">{syncStatusText || 'Syncing...'}</span>
                    </>
                  ) : (
                    <>
                      <Database className="w-3.5 h-3.5 text-zinc-400" />
                      <span>Push All</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  disabled={isSyncingCloud}
                  onClick={async () => {
                    if (isSyncingCloud) return;
                    setIsSyncingCloud(true);
                    setFailedLogoKeys({});
                    triggerNotification?.('Syncing community bands from cloud...');
                    try {
                      const remote = await communityBandManager.fetchFromSupabase({ authoritative: true });
                      const nextList = mergeEnsuredCommunityBands(
                        remote && remote.length > 0 ? remote : communityBandManager.getAll()
                      );
                      setBandsList(nextList);
                      setPendingSyncVersion((v) => v + 1);
                      if (remote && remote.length > 0) {
                        triggerNotification?.(`Synced ${remote.length} community bands from cloud.`);
                      } else {
                        triggerNotification?.(`Loaded ${nextList.length} community bands from local archives.`);
                      }
                    } catch {
                      const fallbackList = mergeEnsuredCommunityBands(communityBandManager.getAll());
                      setBandsList(fallbackList);
                      triggerNotification?.(`Loaded ${fallbackList.length} community bands.`);
                    } finally {
                      setIsSyncingCloud(false);
                    }
                  }}
                  className="px-3 py-2 rounded-lg bg-[#0d0d11] hover:bg-zinc-900 text-zinc-300 hover:text-zinc-100 border border-zinc-800/90 text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors disabled:opacity-50"
                  title="Fetch latest updates from cloud"
                >
                  <RefreshCw className={`w-3.5 h-3.5 text-zinc-400 ${isSyncingCloud ? 'animate-spin' : ''}`} />
                  <span>{isSyncingCloud ? 'Syncing...' : 'Refresh'}</span>
                </button>

                <button
                  type="button"
                  onClick={resetForm}
                  className={`px-3.5 py-2 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${workspaceTheme.ctaSolid}`}
                  title="Start a new community band archive"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>New Archive</span>
                </button>
              </div>
            </div>

            {/* Auto-Saved Local Draft Resume Banner */}
            {savedDraft && (
              <div className="p-3.5 rounded-xl bg-[#0d0d11] border border-zinc-800/90 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-zinc-100 truncate">
                    Unsaved draft: {savedDraft.name.trim() || 'Untitled Band Archive'}
                  </div>
                  <div className="text-[11px] text-zinc-400 mt-0.5 tabular-nums">
                    {savedDraft.lineup.length} {savedDraft.lineup.length === 1 ? 'member' : 'members'} · {savedDraft.albums.length} {savedDraft.albums.length === 1 ? 'release' : 'releases'} · Saved locally
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={handleDiscardDraft}
                    className="px-2.5 py-1.5 rounded-lg bg-[#111116] hover:bg-zinc-900 border border-zinc-800 text-xs font-medium text-zinc-400 hover:text-zinc-200 cursor-pointer transition-colors"
                  >
                    Discard
                  </button>
                  <button
                    type="button"
                    onClick={resumeSavedDraft}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${workspaceTheme.ctaSolid}`}
                  >
                    Resume Draft
                  </button>
                </div>
              </div>
            )}

            {/* Search, Sort & Curation Filters */}
            <div className="space-y-2.5">
              <div className="flex flex-col sm:flex-row gap-2">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    placeholder="Search band, subgenre, city, country, label..."
                    value={searchQuery}
                    onChange={(e) => {
                      resetListScrollTop();
                      setSearchQuery(e.target.value);
                    }}
                    className={`w-full bg-[#111116] border border-zinc-800/90 rounded-lg pl-9 pr-8 py-2 text-sm text-zinc-100 placeholder-zinc-500 outline-none transition-colors ${workspaceTheme.focusBorder}`}
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => {
                        resetListScrollTop();
                        setSearchQuery('');
                      }}
                      aria-label="Clear search"
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-200 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                {/* Sort Selector */}
                <div className="flex items-center gap-1 bg-[#0d0d11] border border-zinc-800/90 rounded-lg p-1 shrink-0">
                  <ArrowUpDown className="w-3.5 h-3.5 text-zinc-500 ml-1.5 mr-1 shrink-0" />
                  {(
                    [
                      { id: 'az', label: 'A–Z' },
                      { id: 'most-releases', label: 'Releases' },
                      { id: 'completeness', label: 'Complete' },
                    ] as const
                  ).map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => {
                        resetListScrollTop();
                        setDirectorySort(s.id);
                      }}
                      className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                        directorySort === s.id
                          ? workspaceTheme.ctaSolid
                          : 'text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      {s.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Curation Filter Bar */}
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
                <Filter className="w-3.5 h-3.5 text-zinc-500 shrink-0 mr-0.5" />
                {(
                  [
                    { id: 'all' as const, label: `All (${bandsList.length})` },
                    { id: 'needs-info' as const, label: 'Needs Info' },
                    { id: 'needs-logo' as const, label: 'Needs Logo' },
                    { id: 'needs-bio' as const, label: 'Needs Bio' },
                    { id: 'needs-lineup' as const, label: 'Needs Lineup' },
                    { id: 'needs-releases' as const, label: 'Needs Releases' },
                    ...(pendingSyncCount > 0
                      ? [{ id: 'pending-sync' as const, label: `Pending Sync (${pendingSyncCount})` }]
                      : []),
                    { id: 'active' as const, label: 'Active' },
                    { id: 'split-up' as const, label: 'Split-Up' },
                    { id: 'has-streaming' as const, label: 'Streaming' },
                  ]
                ).map((f) => {
                  const active = directoryFilter === f.id;
                  return (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => {
                        resetListScrollTop();
                        setDirectoryFilter(f.id);
                      }}
                      className={`px-2.5 py-1 rounded-lg text-xs font-medium shrink-0 whitespace-nowrap border transition-colors cursor-pointer ${
                        active
                          ? workspaceTheme.badge
                          : 'bg-[#0d0d11] border-zinc-800/90 text-zinc-400 hover:text-zinc-200 hover:border-zinc-700'
                      }`}
                    >
                      {f.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Obsidian 2.0 Archive Cards Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pb-6">
              {filteredBands.map((band, bIdx) => {
                const cardKey = String(band.id || band.name || bIdx);
                const stats = getBandStats(band);
                const isPendingSync = isBandPendingOfflineSync(band, pendingSyncTokens);
                const isGorg = isGorgasmBand(band.id || band.name || (band as any).band_name, (band as any).custom_slug);
                const bestAvatar = stats.logo;
                const showMonogram = !bestAvatar || Boolean(failedLogoKeys[cardKey]);
                const initials =
                  (band.name || (band as any).band_name || 'BD')
                    .trim()
                    .split(/\s+/)
                    .slice(0, 2)
                    .map((w: string) => w[0] || '')
                    .join('')
                    .toUpperCase() || 'BD';
                const statusLabel = getBandStatusLabel(stats.status);
                const locationText =
                  [band.city, band.state_province || band.country].filter(Boolean).join(', ') || 'Global';
                const connectedLinks = [
                  stats.hasSpotify ? 'Spotify' : null,
                  stats.hasBandcamp ? 'Bandcamp' : null,
                  stats.hasMA ? 'MA' : null,
                ].filter(Boolean) as string[];

                const missingActions: {
                  key: string;
                  label: string;
                  opts: { tab?: 'overview' | 'lineup' | 'discography'; focusField?: 'logo' | 'bio' };
                }[] = [];
                if (!stats.logo) missingActions.push({ key: 'logo', label: '+ Logo', opts: { tab: 'overview', focusField: 'logo' } });
                if (!stats.hasBio) missingActions.push({ key: 'bio', label: '+ Bio', opts: { tab: 'overview', focusField: 'bio' } });
                if (stats.membersCount === 0) missingActions.push({ key: 'lineup', label: '+ Lineup', opts: { tab: 'lineup' } });
                if (stats.releasesCount === 0) missingActions.push({ key: 'releases', label: '+ Releases', opts: { tab: 'discography' } });

                return (
                  <div
                    key={band.id ? `band-${band.id}-${bIdx}` : `band-${bIdx}`}
                    onClick={() => populateForm(band)}
                    className="rounded-xl border border-zinc-800/80 bg-[#0d0d11] hover:border-zinc-700 transition-colors cursor-pointer overflow-hidden group flex flex-col justify-between p-4 gap-3"
                  >
                    <div className="flex items-start gap-3">
                      {showMonogram ? (
                        <div
                          aria-label={`${band.name} monogram placeholder`}
                          className="w-12 h-12 rounded-lg bg-[#111116] border border-zinc-800 shrink-0 flex items-center justify-center"
                        >
                          <span className="font-mono font-semibold text-xs tracking-wider text-zinc-400">
                            {initials}
                          </span>
                        </div>
                      ) : (
                        <img
                          src={bestAvatar}
                          alt={band.name}
                          className="w-12 h-12 rounded-lg object-cover border border-zinc-800 shrink-0 bg-black"
                          onError={(e) => {
                            const imgEl = e.currentTarget as HTMLImageElement;
                            if (isGorg && imgEl.src !== GORGASM_OFFICIAL_LOGO) {
                              imgEl.src = GORGASM_OFFICIAL_LOGO;
                            } else {
                              setFailedLogoKeys((prev) =>
                                prev[cardKey] ? prev : { ...prev, [cardKey]: true }
                              );
                            }
                          }}
                        />
                      )}

                      <div className="min-w-0 flex-1">
                        <div className="flex items-baseline justify-between gap-2">
                          <h5 className="text-sm font-semibold text-zinc-100 truncate group-hover:text-white">
                            {band.name}
                          </h5>
                          <span
                            className={`text-[11px] font-medium shrink-0 ${
                              isPendingSync
                                ? 'text-amber-400'
                                : band.verification_status === 'verified_official'
                                ? 'text-emerald-400'
                                : 'text-zinc-500'
                            }`}
                          >
                            {isPendingSync
                              ? 'Pending sync'
                              : band.verification_status === 'verified_official'
                              ? 'Verified'
                              : 'Community'}
                          </span>
                        </div>

                        <p className="text-xs text-zinc-400 truncate mt-0.5">
                          <span className="text-zinc-300">{band.micro_genres?.[0] || band.genre || 'Extreme Metal'}</span>
                          {' · '}
                          {locationText}
                          {' · '}
                          <span className={stats.status === 'active' ? 'text-emerald-400/90' : 'text-zinc-400'}>
                            {statusLabel}
                          </span>
                        </p>

                        <p className="text-[11px] text-zinc-500 font-mono tabular-nums mt-1.5 truncate">
                          {stats.releasesCount} {stats.releasesCount === 1 ? 'release' : 'releases'}
                          {' · '}
                          {stats.membersCount} {stats.membersCount === 1 ? 'member' : 'members'}
                          {connectedLinks.length > 0 ? ` · ${connectedLinks.join(', ')}` : ''}
                        </p>
                      </div>
                    </div>

                    {/* One-Tap Focus Actions for Missing Archive Info */}
                    {missingActions.length > 0 && (
                      <div className="flex items-center flex-wrap gap-1.5">
                        {missingActions.map((act) => (
                          <button
                            key={act.key}
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              populateForm(band, act.opts);
                            }}
                            className="px-2 py-1 rounded-md bg-[#111116] hover:bg-zinc-900 border border-zinc-800/90 hover:border-zinc-700 text-[11px] font-medium text-zinc-300 hover:text-zinc-100 cursor-pointer transition-colors"
                          >
                            {act.label}
                          </button>
                        ))}
                      </div>
                    )}

                    {/* Completeness & Actions Footer */}
                    <div className="pt-2.5 border-t border-zinc-800/70 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2 flex-1 min-w-0">
                        <div className="w-16 h-1.5 rounded-full bg-zinc-900 overflow-hidden border border-zinc-800/80 shrink-0">
                          <div
                            className={`h-full transition-all ${
                              stats.completeness === 100
                                ? 'bg-emerald-400'
                                : stats.completeness >= 50
                                ? workspaceTheme.dot
                                : 'bg-zinc-500'
                            }`}
                            style={{ width: `${stats.completeness}%` }}
                          />
                        </div>
                        <span className="text-[11px] font-mono tabular-nums text-zinc-500 truncate">
                          {stats.completeness}%
                        </span>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleViewPublicProfile(band);
                          }}
                          data-curator-view-profile="card"
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-[#111116] hover:bg-zinc-900 border border-zinc-800/90 hover:border-zinc-700 text-[11px] font-medium text-zinc-300 hover:text-white transition-colors cursor-pointer"
                          title={`View ${band.name} public profile`}
                          aria-label={`View ${band.name} public profile`}
                        >
                          <Eye className={`w-3 h-3 ${workspaceTheme.text}`} />
                          <span>View</span>
                        </button>
                        <span className={`text-xs font-medium group-hover:underline ${workspaceTheme.text}`}>
                          Edit
                        </span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDeleteBand(band);
                          }}
                          className="p-1 rounded-md text-zinc-500 hover:text-rose-400 hover:bg-rose-950/30 transition-colors cursor-pointer"
                          title={`Delete "${band.name}" archive`}
                          aria-label={`Delete ${band.name}`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}

              {filteredBands.length === 0 && (
                <div className="col-span-full py-12 text-center text-zinc-400 text-xs border border-dashed border-zinc-800 rounded-xl bg-[#0d0d11]">
                  No band archives match this filter. Click &ldquo;New Archive&rdquo; above to create one.
                </div>
              )}
            </div>
          </div>
        )}

        {/* PAGE 1B: ADMIN PENDING CLAIMS QUEUE (Obsidian 2.0) */}
        {hubTab === 'bands' && activePage === 'claims' && isAdmin && (
          <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-4 bg-[#070709]">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-zinc-800/80">
              <div>
                <h4 className="text-sm sm:text-base font-semibold text-zinc-100 tracking-tight flex items-center gap-2">
                  <ShieldCheck className={`w-4 h-4 ${workspaceTheme.text}`} />
                  <span>
                    Pending Band Claims <span className="font-mono tabular-nums text-zinc-500">({pendingClaims.length})</span>
                  </span>
                </h4>
                <p className="text-xs text-zinc-400 mt-0.5">
                  Verify the claimant&apos;s NX-CLAIM code and official links before approving handover.
                </p>
              </div>
              <button
                type="button"
                onClick={loadPendingClaims}
                disabled={claimsLoading}
                className="px-3 py-2 rounded-lg bg-[#0d0d11] hover:bg-zinc-900 border border-zinc-800/90 text-xs font-medium text-zinc-200 inline-flex items-center gap-1.5 cursor-pointer shrink-0 transition-colors"
              >
                <RefreshCw className={`w-3.5 h-3.5 text-zinc-400 ${claimsLoading ? 'animate-spin' : ''}`} />
                <span>Refresh Queue</span>
              </button>
            </div>

            {claimsError && (
              <div className="p-3 rounded-xl border border-rose-500/40 bg-rose-950/25 text-xs text-rose-200 flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
                <span>{claimsError}</span>
              </div>
            )}

            {claimsLoading && pendingClaims.length === 0 ? (
              <div className="py-12 text-center text-xs text-zinc-400">
                Loading pending verification claims...
              </div>
            ) : pendingClaims.length === 0 ? (
              <div className="py-14 text-center rounded-xl border border-dashed border-zinc-800 bg-[#0d0d11] space-y-2">
                <ShieldCheck className="w-6 h-6 text-zinc-500 mx-auto" />
                <p className="text-sm font-semibold text-zinc-200">No Pending Band Claims</p>
                <p className="text-xs text-zinc-500">All band ownership requests have been reviewed.</p>
              </div>
            ) : (
              <div className="space-y-3 pb-4">
                {pendingClaims.map((claim) => {
                  const claimKey = getPendingClaimKey(claim);
                  const busy = claimActionBusyId === claimKey;
                  const isLineupClaim = claim.claim_type === 'lineup_member';
                  const keepName =
                    claimKeepNameMap[claimKey] ?? claim.keep_existing_lineup_name !== false;
                  const hasTargetSlot = Boolean(
                    claim.lineup_slot_name ||
                      claim.lineup_slot_id ||
                      typeof claim.lineup_slot_index === 'number'
                  );
                  const targetSlotLabel = claim.lineup_slot_name || 'Selected Roster Slot';
                  const accountLabel =
                    claim.claimant_name || claim.stage_name || 'Claimant Account';
                  const links = [
                    { label: 'Bandcamp', url: claim.bandcamp_url },
                    { label: 'Instagram', url: claim.instagram_url },
                    { label: 'Facebook', url: claim.facebook_url },
                    { label: 'Metal Archives', url: claim.metal_archives_url },
                  ].filter((l) => Boolean(l.url && String(l.url).trim()));

                  const metaParts = [
                    claim.claimant_name ? `Account: ${claim.claimant_name}` : null,
                    claim.band_role ? `Role: ${claim.band_role}` : null,
                    claim.lineup_slot_name ? `Slot: ${claim.lineup_slot_name}` : null,
                    claim.stage_name ? `Alias: ${claim.stage_name}` : null,
                    claim.contact_email || null,
                    claim.claim_submitted_at
                      ? `Submitted ${new Date(claim.claim_submitted_at).toLocaleDateString()}`
                      : null,
                  ].filter(Boolean) as string[];

                  return (
                    <div
                      key={claimKey}
                      className="p-4 rounded-xl border border-zinc-800/80 bg-[#0d0d11] space-y-3"
                    >
                      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                        <div className="space-y-1 min-w-0">
                          <div className="flex items-baseline gap-2 flex-wrap">
                            <h5 className="text-sm sm:text-base font-semibold text-zinc-100 truncate">
                              {claim.band_name}
                            </h5>
                            <span className={`text-xs font-medium ${isLineupClaim ? 'text-emerald-400' : workspaceTheme.text}`}>
                              {isLineupClaim ? 'Lineup Member Claim' : 'Ownership Claim'}
                            </span>
                          </div>
                          <p className="text-xs text-zinc-400 leading-relaxed">
                            {metaParts.join(' · ')}
                          </p>
                        </div>

                        <div className="px-3 py-1.5 rounded-lg bg-[#111116] border border-zinc-800/90 shrink-0">
                          <span className="text-[10px] text-zinc-500 block">Claim token</span>
                          <span className="text-xs font-mono font-semibold text-emerald-400 tracking-wider tabular-nums">
                            {claim.claim_token}
                          </span>
                        </div>
                      </div>

                      {links.length > 0 && (
                        <div className="flex flex-wrap items-center gap-2">
                          {links.map((lnk) => {
                            const href = /^https?:\/\//i.test(lnk.url) ? lnk.url : `https://${lnk.url}`;
                            return (
                              <a
                                key={lnk.label}
                                href={href}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="px-2.5 py-1 rounded-lg bg-[#111116] hover:bg-zinc-900 border border-zinc-800/90 text-xs text-zinc-200 inline-flex items-center gap-1.5 transition-colors"
                              >
                                <Link2 className="w-3 h-3 text-zinc-400" />
                                <span>{lnk.label}</span>
                                <ExternalLink className="w-2.5 h-2.5 text-zinc-500" />
                              </a>
                            );
                          })}
                        </div>
                      )}

                      {claim.proof_notes && (
                        <p className="text-xs text-zinc-300 bg-[#111116] border border-zinc-800/80 rounded-lg p-3 leading-relaxed">
                          {claim.proof_notes}
                        </p>
                      )}

                      {hasTargetSlot && (
                        <div className="p-3 rounded-lg bg-[#111116] border border-zinc-800/80 space-y-2">
                          <span className="text-xs font-medium text-zinc-300 block">
                            Lineup slot binding
                          </span>
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={() =>
                                setClaimKeepNameMap((prev) => ({ ...prev, [claimKey]: true }))
                              }
                              className={`px-2.5 py-1.5 rounded-lg text-xs border cursor-pointer transition-colors ${
                                keepName
                                  ? workspaceTheme.badge
                                  : 'bg-[#0d0d11] border-zinc-800 text-zinc-400 hover:text-zinc-200'
                              }`}
                            >
                              Keep &ldquo;{targetSlotLabel}&rdquo;
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setClaimKeepNameMap((prev) => ({ ...prev, [claimKey]: false }))
                              }
                              className={`px-2.5 py-1.5 rounded-lg text-xs border cursor-pointer transition-colors ${
                                !keepName
                                  ? workspaceTheme.badge
                                  : 'bg-[#0d0d11] border-zinc-800 text-zinc-400 hover:text-zinc-200'
                              }`}
                            >
                              Update to &ldquo;{accountLabel}&rdquo;
                            </button>
                          </div>
                        </div>
                      )}

                      <div className="pt-2.5 border-t border-zinc-800/80 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                        <input
                          type="text"
                          value={claimVerifyInputs[claimKey] || ''}
                          onChange={(e) =>
                            setClaimVerifyInputs((prev) => ({
                              ...prev,
                              [claimKey]: e.target.value,
                            }))
                          }
                          placeholder={`Confirm code (optional, e.g. ${claim.claim_token})`}
                          className={`flex-1 bg-[#111116] border border-zinc-800/90 rounded-lg px-3 py-2 text-xs font-mono text-zinc-100 placeholder-zinc-500 outline-none transition-colors ${workspaceTheme.focusBorder}`}
                        />

                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleRejectClaim(claim)}
                            className="px-3.5 py-2 rounded-lg bg-[#111116] hover:bg-rose-950/40 border border-rose-500/35 text-rose-300 text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 transition-colors"
                          >
                            <XCircle className="w-3.5 h-3.5" />
                            <span>Reject</span>
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleApproveClaim(claim)}
                            className={`px-4 py-2 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 transition-colors ${workspaceTheme.ctaSolid}`}
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>{busy ? 'Processing...' : 'Approve'}</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* PAGE 2: EDITOR & CREATOR PAGE (Obsidian 2.0) */}
        {hubTab === 'bands' && activePage === 'editor' && (
          <div className="flex-1 flex flex-col overflow-hidden bg-[#070709]">
            {/* Top Sub-navigation Tabs */}
            <div className="flex items-center justify-between gap-2 px-4 sm:px-6 border-b border-zinc-800/80 bg-[#0a0a0d] shrink-0 overflow-x-auto no-scrollbar">
              <div className="flex items-center gap-1 sm:gap-2 shrink-0" role="tablist" aria-label="Archive editor sections">
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'overview'}
                  onClick={() => setActiveTab('overview')}
                  className={`relative px-3 py-3 text-xs sm:text-sm font-medium transition-colors flex items-center gap-1.5 cursor-pointer border-b-2 whitespace-nowrap ${
                    activeTab === 'overview'
                      ? `${workspaceTheme.text} border-current`
                      : 'text-zinc-400 hover:text-zinc-100 border-transparent'
                  }`}
                >
                  <Info className="w-3.5 h-3.5 shrink-0" />
                  <span>Overview</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'lineup'}
                  onClick={() => setActiveTab('lineup')}
                  className={`relative px-3 py-3 text-xs sm:text-sm font-medium transition-colors flex items-center gap-1.5 cursor-pointer border-b-2 whitespace-nowrap ${
                    activeTab === 'lineup'
                      ? `${workspaceTheme.text} border-current`
                      : 'text-zinc-400 hover:text-zinc-100 border-transparent'
                  }`}
                >
                  <Users className="w-3.5 h-3.5 shrink-0" />
                  <span>Lineup</span>
                  <span className="text-[11px] font-mono tabular-nums text-zinc-500">
                    ({lineup.length})
                  </span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'discography'}
                  onClick={() => setActiveTab('discography')}
                  className={`relative px-3 py-3 text-xs sm:text-sm font-medium transition-colors flex items-center gap-1.5 cursor-pointer border-b-2 whitespace-nowrap ${
                    activeTab === 'discography'
                      ? `${workspaceTheme.text} border-current`
                      : 'text-zinc-400 hover:text-zinc-100 border-transparent'
                  }`}
                >
                  <Disc className="w-3.5 h-3.5 shrink-0" />
                  <span>Releases</span>
                  <span className="text-[11px] font-mono tabular-nums text-zinc-500">
                    ({albums.length})
                  </span>
                </button>
              </div>

              <div className="flex items-center gap-3 shrink-0 py-2">
                <div
                  className="hidden md:flex items-center gap-2 text-xs text-zinc-400"
                  title="Archive profile completeness across name, artwork, bio, lineup, and releases"
                >
                  <div className="w-16 h-1.5 rounded-full bg-zinc-800/90 overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${workspaceTheme.dot}`}
                      style={{ width: `${editorReadiness}%` }}
                    />
                  </div>
                  <span className="font-mono tabular-nums">{editorReadiness}%</span>
                </div>

                {savedFeedback && (
                  <span className="text-xs font-medium text-emerald-400 flex items-center gap-1 animate-in fade-in">
                    <Check className="w-3.5 h-3.5" />
                    <span>Saved</span>
                  </span>
                )}
              </div>
            </div>

            {/* Scrollable Editor Content */}
            <div className="flex-1 overflow-y-auto p-4 sm:p-6 pb-8 space-y-4">
              {/* TAB 1: OVERVIEW & MEDIA */}
              {activeTab === 'overview' && (
                <div className="space-y-4 animate-in fade-in duration-150">
                  {/* Offline-Safe Metal-Archives / Bandcamp URL Auto-Fill */}
                  <div className="p-3.5 rounded-xl bg-[#0d0d11] border border-zinc-800/80 flex flex-col sm:flex-row sm:items-center gap-2.5">
                    <div className="flex items-center gap-2 text-xs font-medium text-zinc-300 shrink-0">
                      <Wand2 className={`w-3.5 h-3.5 ${workspaceTheme.text}`} />
                      <span>Auto-Fill from URL</span>
                    </div>
                    <div className="flex-1 flex items-center gap-2 min-w-0">
                      <input
                        type="url"
                        value={autofillUrlInput}
                        onChange={(e) => setAutofillUrlInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleAutofillFromUrl();
                          }
                        }}
                        placeholder="Paste Metal-Archives or Bandcamp URL..."
                        className={`flex-1 min-w-0 bg-[#111116] border border-zinc-800/90 rounded-lg px-3 py-1.5 text-xs text-zinc-100 placeholder-zinc-500 outline-none transition-colors ${workspaceTheme.focusBorder}`}
                      />
                      <button
                        type="button"
                        onClick={handleAutofillFromUrl}
                        disabled={isAutofillingUrl || !autofillUrlInput.trim()}
                        className="px-3 py-1.5 rounded-lg bg-[#111116] hover:bg-zinc-900 border border-zinc-700/80 text-xs font-medium text-zinc-200 hover:text-white disabled:opacity-45 cursor-pointer shrink-0 transition-colors inline-flex items-center gap-1.5"
                      >
                        {isAutofillingUrl ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <span>Fill</span>
                        )}
                      </button>
                    </div>
                  </div>

                  {/* Live Profile Preview Card */}
                  <div className="rounded-xl border border-zinc-800/80 bg-[#0d0d11] overflow-hidden">
                    {/* Banner Area */}
                    <div className="relative h-28 sm:h-36 bg-[#0a0a0d] overflow-hidden">
                      {(coverUrl || avatarUrl) && (
                        <img
                          src={coverUrl || avatarUrl}
                          alt="Band Banner Preview"
                          className={`w-full h-full object-cover object-center ${
                            coverUrl ? 'opacity-70' : 'opacity-25 blur-sm scale-105'
                          }`}
                        />
                      )}
                      <div className="absolute inset-0 bg-gradient-to-t from-[#0d0d11] via-[#0d0d11]/45 to-black/30" />

                      {/* Preview Label */}
                      <div className="absolute top-3 left-3 flex items-center gap-1.5">
                        <span className="px-2 py-0.5 rounded-md bg-black/75 backdrop-blur-md border border-zinc-700/80 text-[11px] font-medium text-zinc-200 inline-flex items-center gap-1">
                          <Eye className="w-3 h-3 text-zinc-400" />
                          Preview
                        </span>
                        {foundedYear.trim() && (
                          <span className="px-2 py-0.5 rounded-md bg-black/75 backdrop-blur-md border border-zinc-800 text-[11px] font-mono tabular-nums text-zinc-300">
                            Est. {foundedYear.trim()}
                          </span>
                        )}
                      </div>

                      {/* Banner Upload Controls */}
                      <div className="absolute top-3 right-3 flex items-center gap-1.5">
                        <label className="relative inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-black/75 hover:bg-black/90 backdrop-blur-md border border-zinc-700/80 text-zinc-100 text-xs font-medium cursor-pointer transition-colors">
                          {isUploadingCover ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Upload className="w-3.5 h-3.5" />
                          )}
                          <span>{coverUrl ? 'Change Banner' : 'Upload Banner'}</span>
                          <input
                            type="file"
                            accept="image/*"
                            className="sr-only"
                            onChange={(e) => {
                              const file = e.target.files?.[0];
                              if (file) {
                                handleDeviceFileUpload(
                                  file,
                                  'community-bands',
                                  'community-banner',
                                  (url) => setCoverUrl(url),
                                  setIsUploadingCover
                                );
                              }
                              if (e.target) e.target.value = '';
                            }}
                          />
                        </label>
                        {coverUrl && (
                          <button
                            type="button"
                            onClick={() => setCoverUrl('')}
                            className="p-1.5 rounded-lg bg-black/75 hover:bg-rose-950/90 text-zinc-300 hover:text-rose-200 border border-zinc-700/80 cursor-pointer transition-colors"
                            title="Remove Banner"
                            aria-label="Remove Banner"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Overlapping Avatar + Identity Summary */}
                    <div className="relative px-4 pb-4 -mt-10 flex flex-col sm:flex-row sm:items-end justify-between gap-3">
                      <div className="flex items-end gap-3.5 min-w-0">
                        <div className="relative w-20 h-20 rounded-xl bg-[#070709] border border-zinc-700/80 shadow-xl overflow-hidden shrink-0 group">
                          {avatarUrl ? (
                            <img
                              src={avatarUrl}
                              alt="Band Logo"
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <div className="w-full h-full flex flex-col items-center justify-center text-zinc-500 text-[10px] font-medium text-center p-1">
                              <ImageIcon className="w-5 h-5 text-zinc-500 mb-0.5" />
                              <span>Logo</span>
                            </div>
                          )}
                          <label className="absolute inset-0 bg-black/75 opacity-0 group-hover:opacity-100 flex flex-col items-center justify-center text-zinc-100 text-[10px] font-medium cursor-pointer transition-opacity">
                            {isUploadingAvatar ? (
                              <Loader2 className="w-4 h-4 animate-spin" />
                            ) : (
                              <>
                                <Upload className="w-3.5 h-3.5 mb-0.5" />
                                <span>{avatarUrl ? 'Replace' : 'Upload'}</span>
                              </>
                            )}
                            <input
                              type="file"
                              accept="image/*"
                              className="sr-only"
                              onChange={(e) => {
                                const file = e.target.files?.[0];
                                if (file) {
                                  handleDeviceFileUpload(
                                    file,
                                    'community-bands',
                                    'community-avatar',
                                    (url) => setAvatarUrl(url),
                                    setIsUploadingAvatar
                                  );
                                }
                                if (e.target) e.target.value = '';
                              }}
                            />
                          </label>
                        </div>

                        <div className="min-w-0 pb-0.5">
                          <div className="flex items-center gap-2 flex-wrap">
                            <h4 className="text-base sm:text-lg font-semibold text-zinc-100 tracking-tight truncate">
                              {name.trim() || 'Untitled Band Archive'}
                            </h4>
                            <span
                              className={`text-[10px] font-medium px-2 py-0.5 rounded-md border ${getBandStatusBadgeClass(
                                bandStatus
                              )}`}
                            >
                              {getBandStatusLabel(bandStatus)}
                            </span>
                          </div>
                          <div className="text-xs text-zinc-400 flex items-center gap-1.5 flex-wrap mt-0.5">
                            <span className={`font-medium ${workspaceTheme.text}`}>
                              {microGenres.length > 0 ? microGenres.slice(0, 3).join(' · ') : genre}
                            </span>
                            <span className="text-zinc-600">·</span>
                            <span>
                              {[city.trim(), stateProvince.trim(), country.trim()]
                                .filter(Boolean)
                                .join(', ') || 'Location TBD'}
                            </span>
                            {recordLabel.trim() && (
                              <>
                                <span className="text-zinc-600">·</span>
                                <span>{recordLabel.trim()}</span>
                              </>
                            )}
                          </div>
                        </div>
                      </div>

                      {/* Mobile-friendly Logo Upload + Direct Image URL Toggle */}
                      <div className="flex items-center gap-2 flex-wrap">
                        <label
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium cursor-pointer transition-colors ${workspaceTheme.badge}`}
                        >
                          <Upload className="w-3.5 h-3.5" />
                          <span>{avatarUrl ? 'Replace Logo' : 'Upload Logo'}</span>
                          <input
                            type="file"
                            accept="image/*"
                            className="sr-only"
                            onChange={(e) => {
                              const file = e.target.files?.[0];
                              if (file) {
                                handleDeviceFileUpload(
                                  file,
                                  'community-bands',
                                  'community-avatar',
                                  (url) => setAvatarUrl(url),
                                  setIsUploadingAvatar
                                );
                              }
                              if (e.target) e.target.value = '';
                            }}
                          />
                        </label>

                        <button
                          type="button"
                          onClick={() => setShowImageUrlInputs((prev) => !prev)}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#111116] hover:bg-zinc-900 border border-zinc-800/80 text-xs font-medium text-zinc-300 cursor-pointer transition-colors"
                          title="Paste HTTPS logo or banner URLs directly (syncs cleanly offline)"
                        >
                          <Link2 className="w-3.5 h-3.5" />
                          <span>{showImageUrlInputs ? 'Hide URLs' : 'Image URLs'}</span>
                        </button>

                        {avatarUrl && (
                          <button
                            type="button"
                            onClick={() => setAvatarUrl('')}
                            className="text-xs text-zinc-500 hover:text-rose-400 cursor-pointer transition-colors px-1"
                          >
                            Clear
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Blackout-resilient Direct HTTPS Logo & Banner URLs */}
                    {showImageUrlInputs && (
                      <div className="px-4 pb-4 pt-3 border-t border-zinc-800/70 grid grid-cols-1 sm:grid-cols-2 gap-3 bg-[#0a0a0d]/60">
                        <div className="space-y-1">
                          <label className="text-xs font-medium text-zinc-400">
                            Logo Image URL (HTTPS)
                          </label>
                          <input
                            type="url"
                            placeholder="https://..."
                            value={avatarUrl}
                            onChange={(e) => setAvatarUrl(e.target.value)}
                            className={`w-full bg-[#111116] border border-zinc-800/90 rounded-lg px-3 py-2 text-xs text-zinc-100 placeholder-zinc-500 outline-none ${workspaceTheme.focusBorder}`}
                          />
                        </div>
                        <div className="space-y-1">
                          <label className="text-xs font-medium text-zinc-400">
                            Banner Image URL (HTTPS)
                          </label>
                          <input
                            type="url"
                            placeholder="https://..."
                            value={coverUrl}
                            onChange={(e) => setCoverUrl(e.target.value)}
                            className={`w-full bg-[#111116] border border-zinc-800/90 rounded-lg px-3 py-2 text-xs text-zinc-100 placeholder-zinc-500 outline-none ${workspaceTheme.focusBorder}`}
                          />
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Band Identity, Founded Year & Activity Status */}
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-3.5 p-4 rounded-xl bg-[#0d0d11] border border-zinc-800/80">
                    <div className="sm:col-span-5 space-y-1.5">
                      <label className="text-xs font-medium text-zinc-300">
                        Band / Artist Name <span className={workspaceTheme.text}>*</span>
                      </label>
                      <input
                        type="text"
                        placeholder="e.g. Gorguts, Dying Fetus..."
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        className={`w-full bg-[#111116] border border-zinc-800/90 rounded-lg px-3 py-2 text-sm text-zinc-100 placeholder-zinc-500 outline-none transition-colors ${workspaceTheme.focusBorder}`}
                      />
                    </div>

                    <div className="sm:col-span-2 space-y-1.5">
                      <label className="text-xs font-medium text-zinc-300">
                        Founded
                      </label>
                      <input
                        type="text"
                        placeholder="1991"
                        value={foundedYear}
                        onChange={(e) => setFoundedYear(e.target.value)}
                        className={`w-full bg-[#111116] border border-zinc-800/90 rounded-lg px-3 py-2 text-sm font-mono tabular-nums text-zinc-100 placeholder-zinc-500 outline-none transition-colors ${workspaceTheme.focusBorder}`}
                      />
                    </div>

                    <div className="sm:col-span-5 space-y-1.5">
                      <label className="text-xs font-medium text-zinc-300">
                        Activity Status
                      </label>
                      <div className="grid grid-cols-4 gap-1 bg-[#111116] p-1 rounded-lg border border-zinc-800/90">
                        {ACTIVITY_STATUS_OPTIONS.map((opt) => {
                          const active = bandStatus === opt.value;
                          return (
                            <button
                              key={opt.value}
                              type="button"
                              onClick={() => setBandStatus(opt.value)}
                              className={`py-1.5 rounded-md text-[11px] font-medium transition-colors cursor-pointer border ${
                                active
                                  ? opt.activeClass
                                  : 'border-transparent text-zinc-400 hover:text-zinc-200'
                              }`}
                            >
                              {opt.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>

                  {/* Duplicate / Similar Band Guard on Create */}
                  {isCreatingNew && duplicateMatches.length > 0 && (
                    <div className="p-3.5 rounded-xl bg-[#0d0d11] border border-amber-500/40 space-y-2.5 text-xs">
                      <div className="flex items-center gap-2 text-amber-300 font-semibold">
                        <AlertCircle className="w-4 h-4 text-amber-400 shrink-0" />
                        <span>Possible duplicate archive found</span>
                      </div>
                      <p className="text-zinc-400">
                        Open an existing band archive instead of splitting discographies and lineups:
                      </p>
                      <div className="space-y-1.5">
                        {duplicateMatches.map((match) => (
                          <div
                            key={match.band.id || match.band.name}
                            className="flex items-center justify-between gap-3 px-3 py-2 rounded-lg bg-[#111116] border border-zinc-800/90"
                          >
                            <div className="min-w-0">
                              <span className="font-semibold text-zinc-100 truncate block">
                                {match.band.name}
                              </span>
                              <span className="text-[11px] text-zinc-400">
                                {match.reason}
                                {match.band.country ? ` · ${match.band.country}` : ''}
                                {match.band.genre ? ` · ${match.band.genre}` : ''}
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={() => populateForm(match.band)}
                              className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold shrink-0 cursor-pointer transition-colors ${workspaceTheme.ctaSolid}`}
                            >
                              Open Existing
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Smart Divergence Detection: If user edited an existing archive's name */}
                  {selectedBand && !isCreatingNew && name.trim() && name.trim().toLowerCase() !== selectedBand.name.trim().toLowerCase() && (
                    <div className="p-4 bg-[#0d0d11] border border-amber-500/40 rounded-xl space-y-2.5 text-xs">
                      <div className="flex items-center gap-2 text-amber-300 font-semibold">
                        <AlertCircle className="w-4 h-4 text-amber-400 shrink-0" />
                        <span>Creating a new band or renaming &quot;{selectedBand.name}&quot;?</span>
                      </div>
                      <p className="text-zinc-300 leading-relaxed">
                        You changed the name while editing <strong className="text-zinc-100">{selectedBand.name}</strong> ({albums.length} releases, {lineup.length} members). Choose whether to start a fresh archive or rename the existing one:
                      </p>
                      <div className="flex flex-wrap items-center gap-2 pt-0.5">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedBand(null);
                            setIsCreatingNew(true);
                            setAlbums([]);
                            setLineup([]);
                            setBio('');
                            setRecordLabel('');
                            setSpotifyUrl('');
                            setBandcampUrl('');
                            setMetalArchivesUrl('');
                            setYoutubeUrl('');
                            triggerNotification?.(`Started fresh archive for "${name}". Old releases and lineup cleared.`);
                          }}
                          className={`px-3 py-1.5 rounded-lg font-medium text-xs cursor-pointer inline-flex items-center gap-1.5 transition-colors ${workspaceTheme.ctaSolid}`}
                        >
                          <Sparkles className="w-3.5 h-3.5" />
                          <span>Start Fresh for {name}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedBand({ ...selectedBand, name: name.trim() });
                            triggerNotification?.(`Will rename "${selectedBand.name}" to "${name.trim()}".`);
                          }}
                          className="px-3 py-1.5 rounded-lg bg-[#111116] hover:bg-zinc-900 text-zinc-300 border border-zinc-800/80 text-xs font-medium cursor-pointer"
                        >
                          Keep Releases &amp; Rename
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Sonic Classification & Subgenres */}
                  <div className="p-4 bg-[#0d0d11] border border-zinc-800/80 rounded-xl space-y-3.5">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="space-y-1.5">
                        <label className="text-xs font-medium text-zinc-300">
                          Primary Classification
                        </label>
                        <select
                          value={genre}
                          onChange={(e) => {
                            setGenre(e.target.value);
                            const cluster = MASTER_GENRES.find((c) => c.name === e.target.value);
                            if (cluster && cluster.tags.length > 0 && microGenres.length === 0) {
                              setMicroGenres([cluster.tags[0].label]);
                            }
                          }}
                          className={`w-full bg-[#111116] border border-zinc-800/90 rounded-lg px-3 py-2 text-xs text-zinc-100 outline-none ${workspaceTheme.focusBorder}`}
                        >
                          <option value="">Select classification...</option>
                          {MASTER_GENRES.map((g, gIdx) => (
                            <option key={`${g.name}-${gIdx}`} value={g.name}>
                              {g.name}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="space-y-1.5">
                        <label className="text-xs font-medium text-zinc-300">
                          Record Label
                        </label>
                        <input
                          type="text"
                          placeholder="e.g. Relapse Records, Season of Mist..."
                          value={recordLabel}
                          onChange={(e) => setRecordLabel(e.target.value)}
                          className={`w-full bg-[#111116] border border-zinc-800/90 rounded-lg px-3 py-2 text-xs text-zinc-100 placeholder-zinc-500 outline-none ${workspaceTheme.focusBorder}`}
                        />
                      </div>
                    </div>

                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <label className="text-xs font-medium text-zinc-300">
                          Subgenres &amp; Micro-Genres
                        </label>
                        <span className="text-[11px] font-mono tabular-nums text-zinc-400">
                          {microGenres.length}/6 selected
                        </span>
                      </div>

                      {microGenres.length > 0 && (
                        <div className="flex flex-wrap gap-1.5">
                          {microGenres.map((tag, idx) => (
                            <span
                              key={`active-mg-${tag}-${idx}`}
                              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-xs font-medium ${workspaceTheme.badge}`}
                            >
                              <span>{tag}</span>
                              <button
                                type="button"
                                onClick={() =>
                                  setMicroGenres(microGenres.filter((t) => t !== tag))
                                }
                                className="opacity-70 hover:opacity-100 cursor-pointer"
                                aria-label={`Remove ${tag}`}
                              >
                                <X className="w-3 h-3" />
                              </button>
                            </span>
                          ))}
                        </div>
                      )}

                      {genre && (
                        <div className="flex flex-wrap gap-1.5 p-2.5 bg-[#0a0a0d] border border-zinc-800/80 rounded-lg max-h-28 overflow-y-auto">
                          {MASTER_GENRES.find((c) => c.name === genre)?.tags.map((tagObj, idx) => {
                            const tag = tagObj.label;
                            const isSelected = microGenres.includes(tag);
                            return (
                              <button
                                key={`${tagObj.id}-${idx}`}
                                type="button"
                                onClick={() => {
                                  if (isSelected) {
                                    setMicroGenres(microGenres.filter((t) => t !== tag));
                                  } else if (microGenres.length < 6) {
                                    setMicroGenres([...microGenres, tag]);
                                  }
                                }}
                                className={`text-[11px] px-2 py-1 rounded-md border transition-colors cursor-pointer ${
                                  isSelected
                                    ? `${workspaceTheme.badge} font-medium`
                                    : 'bg-[#111116] border-zinc-800/80 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200'
                                }`}
                              >
                                {tag}
                              </button>
                            );
                          })}
                        </div>
                      )}

                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={customMicroGenreInput}
                          onChange={(e) => setCustomMicroGenreInput(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              handleAddCustomMicroGenre();
                            }
                          }}
                          placeholder="Add custom tag (e.g. Technical Brutal Death Metal)..."
                          className={`flex-1 bg-[#111116] border border-zinc-800/90 rounded-lg px-3 py-1.5 text-xs text-zinc-100 placeholder-zinc-500 outline-none ${workspaceTheme.focusBorder}`}
                        />
                        <button
                          type="button"
                          onClick={handleAddCustomMicroGenre}
                          className="px-3 py-1.5 rounded-lg bg-[#111116] hover:bg-zinc-900 text-zinc-200 border border-zinc-800/90 text-xs font-medium cursor-pointer transition-colors shrink-0"
                        >
                          Add Tag
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Location & Bio */}
                  <div className="p-4 bg-[#0d0d11] border border-zinc-800/80 rounded-xl space-y-3.5">
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div className="space-y-1.5">
                        <label className="text-xs font-medium text-zinc-300">City</label>
                        <input
                          type="text"
                          placeholder="e.g. Montreal, Baltimore..."
                          value={city}
                          onChange={(e) => setCity(e.target.value)}
                          className={`w-full bg-[#111116] border border-zinc-800/90 rounded-lg px-3 py-2 text-xs text-zinc-100 placeholder-zinc-500 outline-none ${workspaceTheme.focusBorder}`}
                        />
                      </div>

                      <div className="space-y-1.5">
                        <label className="text-xs font-medium text-zinc-300">
                          State / Province
                        </label>
                        <input
                          type="text"
                          placeholder="e.g. Quebec, MD..."
                          value={stateProvince}
                          onChange={(e) => setStateProvince(e.target.value)}
                          className={`w-full bg-[#111116] border border-zinc-800/90 rounded-lg px-3 py-2 text-xs text-zinc-100 placeholder-zinc-500 outline-none ${workspaceTheme.focusBorder}`}
                        />
                      </div>

                      <div className="space-y-1.5">
                        <label className="text-xs font-medium text-zinc-300">Country</label>
                        <input
                          type="text"
                          placeholder="USA, Canada, Germany..."
                          value={country}
                          onChange={(e) => setCountry(e.target.value)}
                          className={`w-full bg-[#111116] border border-zinc-800/90 rounded-lg px-3 py-2 text-xs text-zinc-100 placeholder-zinc-500 outline-none ${workspaceTheme.focusBorder}`}
                        />
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <label
                        htmlFor="curator-band-bio"
                        className="text-xs font-medium text-zinc-300 flex items-center justify-between"
                      >
                        <span>Bio &amp; History</span>
                        <span className="text-[11px] text-zinc-500">
                          Origins, sound &amp; themes
                        </span>
                      </label>
                      <textarea
                        id="curator-band-bio"
                        rows={3}
                        placeholder="Origins, classic lineup, signature sound, lyrical themes..."
                        value={bio}
                        onChange={(e) => setBio(e.target.value)}
                        className={`w-full bg-[#111116] border border-zinc-800/90 rounded-lg px-3 py-2.5 text-sm text-zinc-100 placeholder-zinc-500 outline-none resize-y leading-relaxed ${workspaceTheme.focusBorder}`}
                      />
                    </div>
                  </div>

                  {/* External Artist & Archive Links */}
                  <div className="p-4 bg-[#0d0d11] border border-zinc-800/80 rounded-xl space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-zinc-200">
                        External Links
                      </span>
                      <span className="text-[11px] text-zinc-500">
                        Shown on the public band page
                      </span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <label className="text-xs font-medium text-zinc-400">Spotify</label>
                        <input
                          type="text"
                          placeholder="https://open.spotify.com/artist/..."
                          value={spotifyUrl}
                          onChange={(e) => setSpotifyUrl(e.target.value)}
                          className={`w-full bg-[#111116] border border-zinc-800/90 rounded-lg px-3 py-2 text-xs text-zinc-100 placeholder-zinc-500 outline-none ${workspaceTheme.focusBorder}`}
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-xs font-medium text-zinc-400">Bandcamp</label>
                        <input
                          type="text"
                          placeholder="https://band.bandcamp.com"
                          value={bandcampUrl}
                          onChange={(e) => setBandcampUrl(e.target.value)}
                          className={`w-full bg-[#111116] border border-zinc-800/90 rounded-lg px-3 py-2 text-xs text-zinc-100 placeholder-zinc-500 outline-none ${workspaceTheme.focusBorder}`}
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-xs font-medium text-zinc-400">
                          Metal Archives
                        </label>
                        <input
                          type="text"
                          placeholder="https://metal-archives.com/..."
                          value={metalArchivesUrl}
                          onChange={(e) => setMetalArchivesUrl(e.target.value)}
                          className={`w-full bg-[#111116] border border-zinc-800/90 rounded-lg px-3 py-2 text-xs text-zinc-100 placeholder-zinc-500 outline-none ${workspaceTheme.focusBorder}`}
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-xs font-medium text-zinc-400 flex items-center gap-1.5">
                          <Youtube className="w-3.5 h-3.5 text-zinc-400" />
                          <span>Featured YouTube</span>
                        </label>
                        <input
                          type="text"
                          placeholder="https://www.youtube.com/watch?v=..."
                          value={youtubeUrl}
                          onChange={(e) => setYoutubeUrl(e.target.value)}
                          className={`w-full bg-[#111116] border border-zinc-800/90 rounded-lg px-3 py-2 text-xs text-zinc-100 placeholder-zinc-500 outline-none ${workspaceTheme.focusBorder}`}
                        />
                      </div>
                    </div>
                  </div>

                  {/* Danger Zone: Delete Community Archive */}
                  {selectedBand && !isCreatingNew && (
                    <div className="p-4 rounded-xl border border-rose-900/40 bg-rose-950/15 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div>
                        <div className="text-xs font-semibold text-rose-300 flex items-center gap-1.5">
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Delete Community Archive</span>
                        </div>
                        <p className="text-xs text-zinc-400 mt-0.5">
                          Permanently remove &quot;{selectedBand.name}&quot; ({albums.length} releases, {lineup.length} members).
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleDeleteBand(selectedBand)}
                        className="px-3.5 py-2 rounded-lg bg-rose-600/20 hover:bg-rose-600/30 text-rose-300 border border-rose-500/40 text-xs font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Delete Archive</span>
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* TAB 2: LINEUP */}
              {activeTab === 'lineup' && (
                <div className="space-y-4 animate-in fade-in duration-150">
                  <div className="p-4 bg-[#0d0d11] border border-zinc-800/80 rounded-xl space-y-3.5">
                    <div className="flex items-center justify-between flex-wrap gap-2">
                      <span className="text-sm font-semibold text-zinc-100 flex items-center gap-2">
                        <UserPlus className={`w-4 h-4 ${workspaceTheme.text}`} />
                        <span>
                          {editingMemberIdx !== null
                            ? `Edit Member #${editingMemberIdx + 1}`
                            : 'Add Band Member'}
                        </span>
                      </span>
                      <div className="flex items-center gap-2">
                        {editingMemberIdx !== null && (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingMemberIdx(null);
                              setNewMemberName('');
                              setNewMemberRole('');
                              setNewMemberYears('');
                              setNewMemberStatus('active');
                            }}
                            className="text-xs text-zinc-400 hover:text-zinc-100 cursor-pointer transition-colors"
                          >
                            Cancel Edit
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setShowQuickPasteLineup((prev) => !prev)}
                          className={`px-2.5 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 border transition-colors cursor-pointer ${
                            showQuickPasteLineup
                              ? workspaceTheme.badge
                              : 'bg-[#111116] hover:bg-zinc-900 text-zinc-300 border-zinc-800/80'
                          }`}
                        >
                          <ClipboardPaste className="w-3.5 h-3.5" />
                          <span>Quick-Paste Lineup</span>
                        </button>
                      </div>
                    </div>

                    {showQuickPasteLineup && (
                      <div className="p-3.5 rounded-xl bg-[#0a0a0d] border border-zinc-800/90 space-y-2.5 animate-in fade-in duration-150">
                        <div className="flex items-center justify-between gap-2">
                          <span className={`text-xs font-medium flex items-center gap-1.5 ${workspaceTheme.text}`}>
                            <Wand2 className="w-3.5 h-3.5" />
                            <span>Bulk Lineup Parser</span>
                          </span>
                          <span className="text-[11px] text-zinc-500">
                            One musician per line
                          </span>
                        </div>
                        <p className="text-xs text-zinc-400 leading-relaxed">
                          Paste lines from Metal-Archives or Wikipedia (e.g.{' '}
                          <code className="text-zinc-200 font-mono text-[11px]">
                            John Gallagher - Guitars, Vocals (1991-present)
                          </code>
                          ).
                        </p>
                        <textarea
                          rows={4}
                          value={quickPasteLineupText}
                          onChange={(e) => setQuickPasteLineupText(e.target.value)}
                          placeholder={`John Gallagher - Guitars, Vocals (1991-present)\nSean Beasley - Bass, Vocals (2001-present)\nTrey Williams - Drums (2007-present)`}
                          className={`w-full bg-[#111116] border border-zinc-800/90 rounded-lg p-2.5 text-xs font-mono text-zinc-100 placeholder-zinc-500 outline-none ${workspaceTheme.focusBorder}`}
                        />
                        <div className="flex justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setShowQuickPasteLineup(false)}
                            className="px-3 py-1.5 rounded-lg bg-[#111116] hover:bg-zinc-900 text-zinc-400 hover:text-zinc-200 border border-zinc-800/80 text-xs font-medium cursor-pointer"
                          >
                            Close
                          </button>
                          <button
                            type="button"
                            onClick={handleBulkParseLineup}
                            className={`px-3.5 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors ${workspaceTheme.ctaSolid}`}
                          >
                            <Wand2 className="w-3.5 h-3.5" />
                            <span>Parse &amp; Add Members</span>
                          </button>
                        </div>
                      </div>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                      <div className="sm:col-span-2 space-y-1.5">
                        <label className="text-xs font-medium text-zinc-300">
                          Musician Name <span className={workspaceTheme.text}>*</span>
                        </label>
                        <input
                          type="text"
                          placeholder="e.g. Trey Williams, Chuck Schuldiner"
                          value={newMemberName}
                          onChange={(e) => setNewMemberName(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              handleAddOrUpdateMember();
                            }
                          }}
                          className={`w-full bg-[#111116] border border-zinc-800/90 rounded-lg px-3 py-2 text-xs text-zinc-100 placeholder-zinc-500 outline-none ${workspaceTheme.focusBorder}`}
                        />
                      </div>

                      <div className="space-y-1.5">
                        <label className="text-xs font-medium text-zinc-300">
                          Role / Instrument
                        </label>
                        <input
                          type="text"
                          placeholder="e.g. Drums, Vocals"
                          value={newMemberRole}
                          onChange={(e) => setNewMemberRole(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              handleAddOrUpdateMember();
                            }
                          }}
                          className={`w-full bg-[#111116] border border-zinc-800/90 rounded-lg px-3 py-2 text-xs text-zinc-100 placeholder-zinc-500 outline-none ${workspaceTheme.focusBorder}`}
                        />
                      </div>

                      <div className="space-y-1.5">
                        <label className="text-xs font-medium text-zinc-300">
                          Years Active
                        </label>
                        <input
                          type="text"
                          placeholder="e.g. 1993–present"
                          value={newMemberYears}
                          onChange={(e) => setNewMemberYears(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              handleAddOrUpdateMember();
                            }
                          }}
                          className={`w-full bg-[#111116] border border-zinc-800/90 rounded-lg px-3 py-2 text-xs font-mono text-zinc-100 placeholder-zinc-500 outline-none ${workspaceTheme.focusBorder}`}
                        />
                      </div>
                    </div>

                    {/* One-Tap Instrument Preset Chips */}
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-[11px] font-medium text-zinc-500 mr-1">
                        Quick role:
                      </span>
                      {INSTRUMENT_ROLE_PRESETS.map((preset) => {
                        const isSelected =
                          newMemberRole.trim().toLowerCase() === preset.toLowerCase();
                        return (
                          <button
                            key={preset}
                            type="button"
                            onClick={() => setNewMemberRole(preset)}
                            className={`px-2 py-1 rounded-md text-[11px] border transition-colors cursor-pointer ${
                              isSelected
                                ? `${workspaceTheme.badge} font-medium`
                                : 'bg-[#111116] border-zinc-800/80 text-zinc-400 hover:text-zinc-200 hover:border-zinc-700'
                            }`}
                          >
                            {preset}
                          </button>
                        );
                      })}
                    </div>

                    <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 pt-3 border-t border-zinc-800/70">
                      <div className="flex items-center gap-2">
                        <span className="text-xs text-zinc-400">Status:</span>
                        <div className="inline-flex items-center gap-1 bg-[#111116] p-1 rounded-lg border border-zinc-800/90">
                          {(['active', 'past', 'touring'] as const).map((st, idx) => (
                            <button
                              key={`status-${st}-${idx}`}
                              type="button"
                              onClick={() => setNewMemberStatus(st)}
                              className={`px-2.5 py-1 rounded-md text-xs font-medium capitalize transition-colors cursor-pointer ${
                                newMemberStatus === st
                                  ? `${workspaceTheme.badge} border`
                                  : 'text-zinc-400 hover:text-zinc-200 border border-transparent'
                              }`}
                            >
                              {st}
                            </button>
                          ))}
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={handleAddOrUpdateMember}
                        disabled={!newMemberName.trim()}
                        className={`px-4 py-2 rounded-lg disabled:opacity-45 text-xs font-semibold cursor-pointer inline-flex items-center justify-center gap-1.5 transition-colors ${workspaceTheme.ctaSolid}`}
                      >
                        <Plus className="w-4 h-4" />
                        <span>{editingMemberIdx !== null ? 'Update Member' : 'Add to Lineup'}</span>
                      </button>
                    </div>
                  </div>

                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-zinc-300">
                        Lineup Roster ({lineup.length})
                      </span>
                      {lineup.length > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            lineupDirtyRef.current = true;
                            setLineup([]);
                            setEditingMemberIdx(null);
                            triggerNotification?.('Cleared lineup members from form.');
                          }}
                          className="text-xs text-zinc-400 hover:text-rose-400 inline-flex items-center gap-1 cursor-pointer transition-colors px-2 py-1 rounded-md hover:bg-rose-950/20"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Clear Lineup</span>
                        </button>
                      )}
                    </div>
                    {lineup.length === 0 ? (
                      <div className="p-6 text-center rounded-xl border border-dashed border-zinc-800 text-zinc-500 text-xs">
                        No lineup members added yet. Add a member above or use Quick-Paste Lineup.
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {lineup.map((mem, mIdx) => (
                          <div
                            key={`mem-${mem.id || 'new'}-${mIdx}`}
                            className="p-3 bg-[#0d0d11] border border-zinc-800/80 rounded-xl flex items-center justify-between gap-3"
                          >
                            <div className="min-w-0">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="text-sm font-medium text-zinc-100">
                                  {mem.name}
                                </span>
                                <span
                                  className={`text-[10px] font-medium px-1.5 py-0.5 rounded-md capitalize border ${
                                    mem.status === 'active'
                                      ? 'bg-emerald-950/60 text-emerald-300 border-emerald-800/60'
                                      : mem.status === 'touring'
                                      ? 'bg-sky-950/60 text-sky-300 border-sky-800/60'
                                      : 'bg-zinc-900 text-zinc-400 border-zinc-800'
                                  }`}
                                >
                                  {mem.status || 'active'}
                                </span>
                              </div>
                              <div className="text-xs text-zinc-400 mt-0.5">
                                {mem.role || 'Member'} · <span className="font-mono text-[11px]">{mem.years || 'Present'}</span>
                              </div>
                            </div>

                            <div className="flex items-center gap-1 shrink-0">
                              {lineup.length > 1 && (
                                <div className="flex items-center gap-0.5 mr-1">
                                  <button
                                    type="button"
                                    disabled={mIdx === 0}
                                    onClick={() => handleMoveLineupMember(mIdx, -1)}
                                    className="p-1.5 rounded-md bg-[#111116] text-zinc-400 hover:text-zinc-100 disabled:opacity-25 cursor-pointer"
                                    title="Move up"
                                    aria-label="Move member up"
                                  >
                                    <ChevronUp className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    disabled={mIdx === lineup.length - 1}
                                    onClick={() => handleMoveLineupMember(mIdx, 1)}
                                    className="p-1.5 rounded-md bg-[#111116] text-zinc-400 hover:text-zinc-100 disabled:opacity-25 cursor-pointer"
                                    title="Move down"
                                    aria-label="Move member down"
                                  >
                                    <ChevronDown className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              )}
                              <button
                                type="button"
                                onClick={() => handleEditMember(mIdx)}
                                className="px-2.5 py-1.5 rounded-lg bg-[#111116] hover:bg-zinc-900 text-zinc-300 border border-zinc-800/80 text-xs font-medium cursor-pointer"
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                onClick={() => handleRemoveMember(mIdx)}
                                className="p-1.5 rounded-lg text-zinc-500 hover:text-rose-400 hover:bg-[#111116] cursor-pointer"
                                aria-label="Remove member"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* TAB 3: DISCOGRAPHY / RELEASES */}
              {activeTab === 'discography' && (
                <div className="space-y-4 animate-in fade-in duration-150">
                  <div className="p-4 bg-[#0d0d11] border border-zinc-800/80 rounded-xl space-y-3.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-zinc-100 flex items-center gap-2">
                        <Disc className={`w-4 h-4 ${workspaceTheme.text}`} />
                        <span>
                          {editingAlbumIdx !== null
                            ? `Edit Release: ${releaseTitle}`
                            : 'Add Release'}
                        </span>
                      </span>
                      {editingAlbumIdx !== null && (
                        <button
                          type="button"
                          onClick={resetReleaseInputs}
                          className="text-xs text-zinc-400 hover:text-zinc-100 cursor-pointer"
                        >
                          Cancel Edit
                        </button>
                      )}
                    </div>

                    {/* Release Title, Year & Release Type */}
                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                      <div className="sm:col-span-5 space-y-1.5">
                        <label className="text-xs font-medium text-zinc-300">
                          Release Title <span className={workspaceTheme.text}>*</span>
                        </label>
                        <input
                          type="text"
                          placeholder="e.g. Destroy the Opposition"
                          value={releaseTitle}
                          onChange={(e) => setReleaseTitle(e.target.value)}
                          className={`w-full bg-[#111116] border border-zinc-800/90 rounded-lg px-3 py-2 text-xs text-zinc-100 placeholder-zinc-500 outline-none ${workspaceTheme.focusBorder}`}
                        />
                      </div>

                      <div className="sm:col-span-2 space-y-1.5">
                        <label className="text-xs font-medium text-zinc-300">Year</label>
                        <input
                          type="text"
                          placeholder="2000"
                          value={releaseYear}
                          onChange={(e) => setReleaseYear(e.target.value)}
                          className={`w-full bg-[#111116] border border-zinc-800/90 rounded-lg px-3 py-2 text-xs font-mono tabular-nums text-zinc-100 placeholder-zinc-500 outline-none ${workspaceTheme.focusBorder}`}
                        />
                      </div>

                      <div className="sm:col-span-5 space-y-1.5">
                        <label className="text-xs font-medium text-zinc-300">
                          Release Type
                        </label>
                        <div className="grid grid-cols-4 gap-1 bg-[#111116] p-1 rounded-lg border border-zinc-800/90">
                          {RELEASE_TYPE_OPTIONS.map((rt) => {
                            const active = releaseType === rt.value;
                            return (
                              <button
                                key={rt.value}
                                type="button"
                                onClick={() => setReleaseType(rt.value)}
                                className={`py-1.5 rounded-md text-[11px] font-medium transition-colors cursor-pointer ${
                                  active
                                    ? `${workspaceTheme.badge} border`
                                    : 'text-zinc-400 hover:text-zinc-200 border border-transparent'
                                }`}
                              >
                                {rt.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </div>

                    {/* Label & Catalog ID */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="space-y-1.5">
                        <label className="text-xs font-medium text-zinc-300">
                          Record Label
                        </label>
                        <input
                          type="text"
                          placeholder="Relapse Records"
                          value={releaseLabel}
                          onChange={(e) => setReleaseLabel(e.target.value)}
                          className={`w-full bg-[#111116] border border-zinc-800/90 rounded-lg px-3 py-2 text-xs text-zinc-100 placeholder-zinc-500 outline-none ${workspaceTheme.focusBorder}`}
                        />
                      </div>

                      <div className="space-y-1.5">
                        <label className="text-xs font-medium text-zinc-300">
                          Catalog ID (Cat #)
                        </label>
                        <input
                          type="text"
                          placeholder="RR-6456"
                          value={releaseCatalogId}
                          onChange={(e) => setReleaseCatalogId(e.target.value)}
                          className={`w-full bg-[#111116] border border-zinc-800/90 rounded-lg px-3 py-2 text-xs font-mono text-zinc-100 placeholder-zinc-500 outline-none ${workspaceTheme.focusBorder}`}
                        />
                      </div>
                    </div>

                    {/* Album Artwork & Uploader */}
                    <div className="space-y-2 bg-[#0a0a0d] border border-zinc-800/80 p-3 rounded-xl">
                      <div className="flex items-center justify-between">
                        <label className="text-xs font-medium text-zinc-300 flex items-center gap-1.5">
                          <ImageIcon className="w-3.5 h-3.5 text-zinc-400" />
                          <span>Cover Artwork</span>
                        </label>
                        {isUploadingAlbumImg && (
                          <span className="text-xs text-zinc-400 flex items-center gap-1">
                            <Loader2 className="w-3 h-3 animate-spin" /> Uploading...
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-2.5">
                        <div className="w-11 h-11 rounded-lg overflow-hidden bg-[#070709] border border-zinc-800 flex items-center justify-center shrink-0">
                          {releaseImageUrl ? (
                            <img
                              src={releaseImageUrl}
                              alt="Cover"
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <Disc className="w-5 h-5 text-zinc-600" />
                          )}
                        </div>

                        <div className="flex-1 flex flex-col sm:flex-row gap-2">
                          <input
                            type="text"
                            placeholder="Paste HTTPS cover artwork URL..."
                            value={releaseImageUrl}
                            onChange={(e) => setReleaseImageUrl(e.target.value)}
                            className={`flex-1 bg-[#111116] border border-zinc-800/90 rounded-lg px-3 py-1.5 text-xs text-zinc-100 placeholder-zinc-500 outline-none ${workspaceTheme.focusBorder}`}
                          />

                          <label className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#111116] hover:bg-zinc-900 border border-zinc-800/90 text-zinc-200 text-xs font-medium cursor-pointer transition-colors shrink-0">
                            <Upload className="w-3.5 h-3.5" />
                            <span>Upload Cover</span>
                            <input
                              type="file"
                              accept="image/*"
                              className="sr-only"
                              onChange={(e) => {
                                const file = e.target.files?.[0];
                                if (file) {
                                  handleDeviceFileUpload(
                                    file,
                                    'community-bands',
                                    'release-art',
                                    (url) => setReleaseImageUrl(url),
                                    setIsUploadingAlbumImg
                                  );
                                }
                              }}
                            />
                          </label>
                        </div>
                      </div>
                    </div>

                    {/* Tracklist Builder */}
                    <div
                      onPaste={(e) => {
                        const items = e.clipboardData?.items;
                        if (!items) return;
                        const files: File[] = [];
                        for (let i = 0; i < items.length; i++) {
                          if (items[i].type.startsWith('image/')) {
                            const f = items[i].getAsFile();
                            if (f) files.push(f);
                          }
                        }
                        if (files.length > 0) {
                          e.preventDefault();
                          handleScanReleaseScreenshot(files);
                        }
                      }}
                      className="pt-3 border-t border-zinc-800/70 space-y-2.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="text-xs font-semibold text-zinc-200 flex items-center gap-2">
                          <span>Tracklist ({releaseTracks.length})</span>
                          {releaseTracks.length > 0 && (
                            <span className="px-2 py-0.5 rounded-md bg-[#111116] border border-zinc-800 text-[11px] font-mono tabular-nums text-zinc-400">
                              {formatTotalTrackRuntime(releaseTracks)}
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-1.5 flex-wrap">
                          <button
                            type="button"
                            onClick={() => setShowQuickPasteTracklist((prev) => !prev)}
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium cursor-pointer transition-colors ${
                              showQuickPasteTracklist
                                ? workspaceTheme.badge
                                : 'bg-[#111116] hover:bg-zinc-900 border-zinc-800/80 text-zinc-300'
                            }`}
                          >
                            <ClipboardPaste className="w-3.5 h-3.5" />
                            <span>Quick-Paste</span>
                          </button>

                          <label
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium cursor-pointer transition-colors ${
                              isScanningTracklistImg
                                ? workspaceTheme.badge
                                : 'bg-[#111116] hover:bg-zinc-900 border-zinc-800/80 text-zinc-300'
                            }`}
                            title="Upload or paste (Ctrl+V) a tracklist screenshot to auto-fill songs"
                          >
                            {isScanningTracklistImg ? (
                              <>
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                <span>Scanning...</span>
                              </>
                            ) : (
                              <>
                                <Camera className="w-3.5 h-3.5" />
                                <span>Scan Screenshot</span>
                              </>
                            )}
                            <input
                              type="file"
                              accept="image/*"
                              multiple
                              disabled={isScanningTracklistImg}
                              className="sr-only"
                              onChange={(e) => {
                                if (e.target.files?.length) {
                                  handleScanReleaseScreenshot(e.target.files);
                                  e.target.value = '';
                                }
                              }}
                            />
                          </label>
                        </div>
                      </div>

                      {showQuickPasteTracklist && (
                        <div className="p-3.5 rounded-xl bg-[#0a0a0d] border border-zinc-800/90 space-y-2.5 animate-in fade-in duration-150">
                          <div className="flex items-center justify-between gap-2">
                            <span className={`text-xs font-medium flex items-center gap-1.5 ${workspaceTheme.text}`}>
                              <Wand2 className="w-3.5 h-3.5" />
                              <span>Bulk Tracklist Parser</span>
                            </span>
                            <span className="text-[11px] text-zinc-500">
                              Extracts numbers, titles &amp; runtimes
                            </span>
                          </div>
                          <textarea
                            rows={5}
                            value={quickPasteTracklistText}
                            onChange={(e) => setQuickPasteTracklistText(e.target.value)}
                            placeholder={`1. Praise the Lord (Opium of the Masses) 05:31\n2. Destroy the Opposition 05:11\n3. Born in Sodom 04:46`}
                            className={`w-full bg-[#111116] border border-zinc-800/90 rounded-lg p-2.5 text-xs font-mono text-zinc-100 placeholder-zinc-500 outline-none ${workspaceTheme.focusBorder}`}
                          />
                          <div className="flex justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => setShowQuickPasteTracklist(false)}
                              className="px-3 py-1.5 rounded-lg bg-[#111116] hover:bg-zinc-900 text-zinc-400 border border-zinc-800/80 text-xs font-medium cursor-pointer"
                            >
                              Close
                            </button>
                            <button
                              type="button"
                              onClick={handleBulkParseTracklist}
                              className={`px-3.5 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors ${workspaceTheme.ctaSolid}`}
                            >
                              <Wand2 className="w-3.5 h-3.5" />
                              <span>Parse Tracks</span>
                            </button>
                          </div>
                        </div>
                      )}

                      {/* Single Track Adder */}
                      <div className="space-y-2 bg-[#0a0a0d] p-3 rounded-xl border border-zinc-800/80">
                        <input
                          type="text"
                          placeholder="Track title (press Enter to add)..."
                          value={newTrackTitle}
                          onChange={(e) => setNewTrackTitle(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              handleAddTrackToRelease();
                            }
                          }}
                          className={`w-full bg-[#111116] border border-zinc-800/90 rounded-lg px-3 py-2 text-xs text-zinc-100 placeholder-zinc-500 outline-none ${workspaceTheme.focusBorder}`}
                        />

                        <div className="flex items-center gap-2">
                          <input
                            type="text"
                            placeholder="3:45"
                            value={newTrackDuration}
                            onChange={(e) => setNewTrackDuration(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                handleAddTrackToRelease();
                              }
                            }}
                            className={`w-24 bg-[#111116] border border-zinc-800/90 rounded-lg px-2.5 py-1.5 text-xs font-mono tabular-nums text-zinc-100 placeholder-zinc-500 outline-none ${workspaceTheme.focusBorder}`}
                          />

                          <button
                            type="button"
                            onClick={() => setShowNewTrackLyricsInput(!showNewTrackLyricsInput)}
                            className={`px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors cursor-pointer ${
                              showNewTrackLyricsInput || newTrackLyrics.trim()
                                ? workspaceTheme.badge
                                : 'bg-[#111116] border-zinc-800/90 text-zinc-400 hover:text-zinc-200'
                            }`}
                          >
                            {newTrackLyrics.trim() ? 'Lyrics Added' : '+ Lyrics'}
                          </button>

                          <button
                            type="button"
                            onClick={handleAddTrackToRelease}
                            disabled={!newTrackTitle.trim()}
                            className={`flex-1 py-1.5 rounded-lg disabled:opacity-45 text-xs font-semibold cursor-pointer transition-colors ${workspaceTheme.ctaSolid}`}
                          >
                            Add Track
                          </button>
                        </div>

                        {showNewTrackLyricsInput && (
                          <textarea
                            placeholder="Paste track lyrics..."
                            value={newTrackLyrics}
                            onChange={(e) => setNewTrackLyrics(e.target.value)}
                            rows={3}
                            className={`w-full bg-[#111116] border border-zinc-800/90 rounded-lg p-2.5 text-xs text-zinc-200 placeholder-zinc-500 outline-none ${workspaceTheme.focusBorder}`}
                          />
                        )}
                      </div>

                      {releaseTracks.length > 0 && (
                        <div className="space-y-1.5 pt-1 max-h-48 overflow-y-auto">
                          {releaseTracks.map((tr, tIdx) => (
                            <div
                              key={`track-${tIdx}`}
                              className="bg-[#0a0a0d] border border-zinc-800/80 px-3 py-2 rounded-lg text-xs space-y-1"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-zinc-200 font-medium truncate">
                                  <span className="font-mono text-zinc-500 mr-1.5">{tr.number}.</span>
                                  {tr.title}{' '}
                                  <span className="text-zinc-500 font-mono tabular-nums text-[11px]">
                                    ({tr.duration})
                                  </span>
                                </span>
                                <div className="flex items-center gap-1 shrink-0">
                                  {tr.lyrics && (
                                    <span className="text-[10px] text-zinc-400 bg-[#111116] px-1.5 py-0.5 rounded border border-zinc-800">
                                      Lyrics
                                    </span>
                                  )}
                                  {releaseTracks.length > 1 && (
                                    <>
                                      <button
                                        type="button"
                                        disabled={tIdx === 0}
                                        onClick={() => handleMoveTrack(tIdx, -1)}
                                        className="p-1 text-zinc-500 hover:text-zinc-200 disabled:opacity-25 cursor-pointer"
                                        title="Move track up"
                                      >
                                        <ChevronUp className="w-3.5 h-3.5" />
                                      </button>
                                      <button
                                        type="button"
                                        disabled={tIdx === releaseTracks.length - 1}
                                        onClick={() => handleMoveTrack(tIdx, 1)}
                                        className="p-1 text-zinc-500 hover:text-zinc-200 disabled:opacity-25 cursor-pointer"
                                        title="Move track down"
                                      >
                                        <ChevronDown className="w-3.5 h-3.5" />
                                      </button>
                                    </>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => handleRemoveTrack(tIdx)}
                                    className="p-1 text-zinc-500 hover:text-rose-400 cursor-pointer"
                                    aria-label="Remove track"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </div>
                              {tr.lyrics && (
                                <p className="text-[11px] text-zinc-500 italic line-clamp-1 pl-3 border-l border-zinc-800">
                                  {tr.lyrics}
                                </p>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="flex justify-end pt-1">
                      <button
                        type="button"
                        onClick={handleSaveRelease}
                        disabled={!releaseTitle.trim()}
                        className={`w-full sm:w-auto px-5 py-2.5 rounded-lg disabled:opacity-45 text-xs font-semibold cursor-pointer inline-flex items-center justify-center gap-1.5 transition-colors ${workspaceTheme.ctaSolid}`}
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>{editingAlbumIdx !== null ? 'Update Release' : 'Add Release to Catalog'}</span>
                      </button>
                    </div>
                  </div>

                  {/* Discography List */}
                  <div className="space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-zinc-300">
                        Catalog Releases ({albums.length})
                      </span>
                      <div className="flex items-center gap-2 flex-wrap">
                        {albums.length > 0 && !confirmWipeDisco && (
                          <button
                            type="button"
                            onClick={() => setConfirmWipeDisco(true)}
                            className="px-2.5 py-1.5 rounded-lg bg-[#0d0d11] hover:bg-rose-950/40 text-zinc-400 hover:text-rose-300 border border-zinc-800/80 hover:border-rose-800/50 text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                            title="Wipe all albums from local storage and database for a clean start"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Wipe All</span>
                          </button>
                        )}
                        {confirmWipeDisco && (
                          <div className="flex items-center gap-1.5 bg-rose-950/40 border border-rose-500/40 px-2.5 py-1 rounded-lg">
                            <span className="text-xs text-rose-200">
                              Wipe {albums.length} releases?
                            </span>
                            <button
                              type="button"
                              onClick={async () => {
                                setConfirmWipeDisco(false);
                                setAlbums([]);
                                resetReleaseInputs();
                                const targetId = selectedBand?.id;
                                if (targetId) {
                                  await communityBandManager.wipeBandDiscography(targetId, name);
                                }
                                triggerNotification?.(
                                  `Wiped all releases for ${name || 'band'}.`
                                );
                              }}
                              className="px-2 py-0.5 rounded bg-rose-600 hover:bg-rose-500 text-white text-xs font-medium cursor-pointer"
                            >
                              Confirm
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmWipeDisco(false)}
                              className="px-2 py-0.5 rounded bg-zinc-800 text-zinc-300 text-xs cursor-pointer"
                            >
                              Cancel
                            </button>
                          </div>
                        )}
                        <button
                          type="button"
                          id="btn-import-discography-hub"
                          onClick={() => {
                            setShowImporterModal(true);
                          }}
                          className={`px-3 py-1.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors ${workspaceTheme.badge}`}
                        >
                          <Disc className="w-3.5 h-3.5" />
                          <span>Import Discography</span>
                        </button>
                      </div>
                    </div>

                    {albums.length === 0 ? (
                      <div className="p-6 text-center rounded-xl border border-dashed border-zinc-800 text-zinc-500 text-xs">
                        No releases added yet. Add a release above or use Import Discography.
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {albums.map((alb, i) => (
                          <div
                            key={alb.id ? `alb-${alb.id}-${i}` : `alb-${i}`}
                            className="p-3 bg-[#0d0d11] border border-zinc-800/80 rounded-xl flex items-center justify-between gap-3"
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <div className="w-11 h-11 rounded-lg bg-[#070709] border border-zinc-800 overflow-hidden flex items-center justify-center shrink-0">
                                {(() => {
                                  const coverSrc = getReleaseCoverUrl(
                                    alb,
                                    name || selectedBand?.name
                                  );
                                  return coverSrc ? (
                                    <img
                                      src={coverSrc}
                                      alt={alb.title}
                                      className="w-full h-full object-cover"
                                      onError={(e) => {
                                        const target = e.currentTarget;
                                        const fallback = findMasterReleaseCover(
                                          alb.title,
                                          name || selectedBand?.name
                                        );
                                        if (fallback && target.src !== fallback) {
                                          target.src = fallback;
                                          target.style.display = 'block';
                                        } else {
                                          target.style.display = 'none';
                                        }
                                      }}
                                    />
                                  ) : (
                                    <Disc className="w-5 h-5 text-zinc-600" />
                                  );
                                })()}
                              </div>
                              <div className="min-w-0 flex-1 space-y-0.5">
                                <div className="text-sm font-medium text-zinc-100 leading-snug break-words line-clamp-2">
                                  {alb.title}
                                </div>
                                <div className="flex flex-wrap items-center gap-1.5 text-xs text-zinc-400">
                                  <span className="capitalize text-[10px] font-medium px-1.5 py-0.5 rounded bg-[#111116] text-zinc-300 border border-zinc-800 shrink-0">
                                    {alb.type || 'album'}
                                  </span>
                                  <span className="font-mono tabular-nums">{alb.year}</span>
                                  <span className="text-zinc-600">·</span>
                                  <span className="truncate max-w-[160px] sm:max-w-[240px]">
                                    {alb.label || 'Independent'}
                                  </span>
                                  <span className="text-zinc-600">·</span>
                                  <span className="whitespace-nowrap font-mono text-[11px]">
                                    {alb.tracks?.length || 0} tracks
                                    {alb.tracks && alb.tracks.length > 0
                                      ? ` (${formatTotalTrackRuntime(alb.tracks)})`
                                      : ''}
                                  </span>
                                </div>
                              </div>
                            </div>

                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                onClick={() => handleLoadReleaseForEdit(i)}
                                className="px-2.5 py-1.5 rounded-lg bg-[#111116] hover:bg-zinc-900 text-zinc-300 border border-zinc-800/80 text-xs font-medium cursor-pointer"
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                onClick={() => handleRemoveAlbum(i)}
                                className="p-1.5 rounded-lg text-zinc-500 hover:text-rose-400 hover:bg-[#111116] cursor-pointer"
                                aria-label="Remove release"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Sticky Bottom Action Bar (Obsidian 2.0) */}
            <div className="shrink-0 border-t border-zinc-800/80 bg-[#0a0a0d] px-4 sm:px-6 py-3 space-y-2.5">
              {showUpsertBox && (
                <div className="rounded-xl border border-zinc-800/80 bg-[#0d0d11] p-3 space-y-2 animate-in fade-in duration-150">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs">
                      <span
                        className={`w-2 h-2 rounded-full ${
                          connectionStatus === 'success'
                            ? 'bg-emerald-400'
                            : connectionStatus === 'error'
                            ? 'bg-amber-400'
                            : connectionStatus === 'syncing'
                            ? workspaceTheme.dot
                            : 'bg-zinc-500'
                        }`}
                      />
                      <span className="font-medium text-zinc-200">Sync Status:</span>
                      <span className="text-zinc-400">
                        {connectionStatus === 'success'
                          ? 'Synced'
                          : connectionStatus === 'error'
                          ? 'Queued locally for retry'
                          : connectionStatus === 'syncing'
                          ? 'Syncing...'
                          : 'Ready'}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setSyncLogs([])}
                        className="text-[11px] text-zinc-500 hover:text-zinc-300 px-2 py-1 rounded-md bg-[#111116] border border-zinc-800/80 cursor-pointer"
                      >
                        Clear
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowDebugPanel(!showDebugPanel)}
                        className="text-[11px] text-zinc-300 hover:text-zinc-100 px-2 py-1 rounded-md bg-[#111116] border border-zinc-800/80 cursor-pointer"
                      >
                        {showDebugPanel ? 'Hide' : `Logs (${syncLogs.length})`}
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowUpsertBox(false)}
                        className="p-1 text-zinc-400 hover:text-zinc-200 rounded-md hover:bg-zinc-900 cursor-pointer"
                        title="Hide sync details"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {showDebugPanel && (
                    <div className="bg-[#070709] rounded-lg border border-zinc-800/80 p-2.5 max-h-28 overflow-y-auto font-mono text-[11px] space-y-1 select-text">
                      {syncLogs.length === 0 ? (
                        <div className="text-zinc-500 py-1 text-center">
                          No sync events yet. Archives save locally right away and queue for sync when offline.
                        </div>
                      ) : (
                        syncLogs.map((log, lIdx) => (
                          <div
                            key={`sync-log-${lIdx}-${log.timestamp}`}
                            className="flex items-start gap-2 text-zinc-300 border-b border-zinc-900/70 pb-1 last:border-0"
                          >
                            <span className="text-zinc-500 shrink-0 tabular-nums">
                              {new Date(log.timestamp).toLocaleTimeString([], {
                                hour: '2-digit',
                                minute: '2-digit',
                                second: '2-digit',
                              })}
                            </span>
                            <span
                              className={
                                log.message.includes('Success') || log.message.includes('fully synced')
                                  ? 'text-emerald-400'
                                  : log.message.includes('error') ||
                                    log.message.includes('fail') ||
                                    log.message.includes('notice')
                                  ? 'text-amber-300'
                                  : 'text-zinc-300'
                              }
                            >
                              {log.message}
                            </span>
                          </div>
                        ))
                      )}
                    </div>
                  )}
                </div>
              )}

              <div className="flex items-center justify-between gap-2.5">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setActivePage('list')}
                    className="px-3 py-2 rounded-lg bg-[#0d0d11] hover:bg-zinc-900 text-zinc-300 hover:text-zinc-100 text-xs font-medium border border-zinc-800/80 cursor-pointer inline-flex items-center gap-1.5 transition-colors"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    <span className="hidden xs:inline">Back to List</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setShowUpsertBox(!showUpsertBox)}
                    className={`px-2.5 py-2 rounded-lg text-xs font-medium border inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                      showUpsertBox
                        ? workspaceTheme.badge
                        : 'bg-[#0d0d11] hover:bg-zinc-900 border-zinc-800/80 text-zinc-400 hover:text-zinc-200'
                    }`}
                    title="Toggle sync status and transfer details"
                  >
                    <Database className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Sync Status</span>
                    {showUpsertBox ? (
                      <ChevronDown className="w-3.5 h-3.5" />
                    ) : (
                      <ChevronUp className="w-3.5 h-3.5" />
                    )}
                  </button>

                  {isCreatingNew && draftSavedAt && (
                    <span className="hidden md:inline-flex items-center gap-1 text-[11px] text-zinc-500">
                      <Check className="w-3 h-3 text-emerald-400/80" />
                      <span>Draft saved</span>
                    </span>
                  )}
                </div>

                <button
                  type="button"
                  onClick={handleSave}
                  disabled={isSaving || !name.trim()}
                  className={`flex-1 sm:flex-initial px-5 py-2.5 rounded-lg disabled:opacity-45 text-xs sm:text-sm font-semibold cursor-pointer inline-flex items-center justify-center gap-2 transition-colors ${workspaceTheme.ctaSolid}`}
                >
                  {isSaving ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Saving...</span>
                    </>
                  ) : (
                    <>
                      <Save className="w-4 h-4" />
                      <span>{isCreatingNew ? 'Create Archive' : 'Save Archive'}</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* In-App Delete Confirmation Modal (Obsidian 2.0) */}
        {confirmDeleteBand && (
          <div className="fixed inset-0 z-[1000020] bg-black/85 backdrop-blur-md flex items-center justify-center p-4">
            <div className="w-full max-w-md bg-[#0a0a0d] border border-zinc-800/90 rounded-2xl shadow-2xl p-6 space-y-4 animate-in fade-in zoom-in-95 duration-150">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-rose-950/50 border border-rose-500/40 flex items-center justify-center text-rose-400 shrink-0">
                  <Trash2 className="w-5 h-5" />
                </div>
                <div>
                  <h4 className="text-base font-semibold text-zinc-100">
                    Delete Community Archive
                  </h4>
                  <p className="text-xs text-zinc-400">
                    This action cannot be undone.
                  </p>
                </div>
              </div>

              <p className="text-xs text-zinc-300 leading-relaxed bg-[#0d0d11] border border-zinc-800/80 rounded-xl p-3.5">
                Permanently delete <strong className="text-zinc-100 font-semibold">&quot;{confirmDeleteBand.name}&quot;</strong> ({confirmDeleteBand.discography?.length || 0} releases, {parseBandLineup(confirmDeleteBand.lineup).length} members)? This removes the archive from all community listings.
              </p>

              <div className="flex items-center justify-end gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => setConfirmDeleteBand(null)}
                  className="px-4 py-2 rounded-lg bg-[#111116] hover:bg-zinc-900 text-zinc-300 text-xs font-medium border border-zinc-800/80 transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={isDeleting}
                  onClick={() => executeDeleteBand(confirmDeleteBand)}
                  className="px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold transition-colors flex items-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  {isDeleting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
                  <span>{isDeleting ? 'Deleting...' : 'Confirm Delete'}</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Integrated Direct Discography Importer Modal */}
        <MetalArchivesImportModal
          isOpen={showImporterModal}
          onClose={() => setShowImporterModal(false)}
          bandId={selectedBand?.id ? ensureUUID(selectedBand.id) : (name.trim() ? ensureUUID(name.trim().toLowerCase()) : '')}
          bandName={name}
          deferDatabaseSync={isCreatingNew || !selectedBand?.id}
          onImportSuccess={(count, importedReleases, resolvedBandName) => {
            setShowImporterModal(false);
            if (!name.trim() && resolvedBandName && resolvedBandName.trim()) {
              setName(resolvedBandName.trim());
            }
            if (importedReleases && importedReleases.length > 0) {
              setAlbums((prev) => {
                const merged = [...prev];
                for (const nr of importedReleases) {
                  const normTitle = (nr.title || '').toLowerCase().trim();
                  const existingIdx = merged.findIndex(
                    (d) => (d.title || '').toLowerCase().trim() === normTitle || (d.id && d.id === nr.id)
                  );
                  if (existingIdx >= 0) {
                    merged[existingIdx] = {
                      ...merged[existingIdx],
                      ...nr,
                      tracks:
                        nr.tracks && nr.tracks.length > 0 && nr.tracks.length >= (merged[existingIdx].tracks?.length || 0)
                          ? nr.tracks
                          : merged[existingIdx].tracks
                    };
                  } else {
                    merged.push(nr);
                  }
                }
                return deduplicateDiscography(merged, name || resolvedBandName || selectedBand?.id).sort(
                  (a, b) => parseInt(b.year || '0', 10) - parseInt(a.year || '0', 10)
                );
              });
            }
            triggerNotification?.(`⚡ Successfully imported ${count} releases into catalog!`);
          }}
        />

      </div>
    </div>
  );
};

export default CommunityBandCuratorModal;
