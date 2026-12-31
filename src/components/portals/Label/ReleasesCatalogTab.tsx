import React, { useState, useEffect, useRef } from 'react';
import { ArrowLeft, Edit, Trash2, Plus, Play, Pause, Square, Volume2, Radio, Database, ShoppingBag, Truck, Tag, SkipForward, SkipBack, Disc, UploadCloud, CheckCircle2, Music, Layers, FileAudio, Disc3, RefreshCw } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { universalAudioPlayer, getAudioFileDuration } from '../../../utils/audioEngine';
import { uploadAudioVault, uploadArtworkToVault } from '../../../lib/storage';
import { transcodeAudioFileInBrowser } from '../../../utils/audioTranscoder';
import { labelCatalogStore } from '../../../utils/indexedDB';
import {
  fetchReleasesFromDatabase,
  upsertReleaseToDatabase,
  deleteReleaseFromDatabase,
  deduplicateCatalogReleases,
  cleanupDuplicateReleasesInDatabase,
  normalizeReleaseTitleKey,
} from '../../../services/releasesService';
import { ensureUUID } from '../../../services/schemaResilienceService';
import {
  getScopedLabelCatalogKey,
  formatCatalogNumber,
  fetchBandCommunityDiscography,
  importCommunityReleasesToLabelCatalog,
} from '../../../services/labelService';
import type { UserProfile, ReleaseVariant } from '../../../types';
import {
  getNormalizedReleaseVariants,
  getItemPriceRange,
} from '../../../services/shopCommerceService';
import { DiscographyReleaseForm, IngestedWavTrack, TrackItem } from './DiscographyReleaseForm';
import { VinylCrateCarousel, CarouselReleaseEntry } from './VinylCrateCarousel';
import { useLocalePreferences, formatCurrency } from '../../../utils/localePreferences';
import {
  RELEASE_TYPES,
  ReleaseSplitShare,
  extractCollaboratorBandIds,
  getCoArtistNames,
  getReleaseSplitShares,
  normalizeSplitShares,
  releaseIncludesBand,
} from '../../../utils/splitReleaseUtils';

const getRunningTime = (trackOrId: any): string => {
  if (!trackOrId) return '3:30';
  if (typeof trackOrId === 'object') {
    if (trackOrId.duration) return String(trackOrId.duration);
    if (trackOrId.trackDuration) return String(trackOrId.trackDuration);
    if (trackOrId.runningTime) return String(trackOrId.runningTime);
    if (trackOrId.id) return getRunningTime(trackOrId.id);
  }
  if (typeof trackOrId === 'string') {
    if (trackOrId.includes(':') && !trackOrId.startsWith('d_') && !trackOrId.startsWith('track_')) {
      return trackOrId;
    }
    const hash = trackOrId.split('').reduce((acc, char) => acc + char.charCodeAt(0), 0);
    const minutes = 3 + (hash % 4);
    const seconds = ((hash * 7) % 50 + 10).toString().padStart(2, '0');
    return `${minutes}:${seconds}`;
  }
  return '3:45';
};

interface ReleasesCatalogTabProps {
  labelRosterData: any[];
  setLabelRosterData: React.Dispatch<React.SetStateAction<any[]>>;
  catalogReleases: Record<string, any[]>;
  setCatalogReleases: React.Dispatch<React.SetStateAction<Record<string, any[]>>>;
  catalogApparel: Record<string, any[]>;
  setCatalogApparel: React.Dispatch<React.SetStateAction<Record<string, any[]>>>;
  vanApparelStocks: Record<string, any>;
  setVanApparelStocks: React.Dispatch<React.SetStateAction<Record<string, any>>>;
  handleDispatchToVanIndexedDB: (bandId: string, title: string, format: 'vinyl' | 'cd' | 'cassette', qty: number) => void;
  showLocalToast: (msg: string) => void;
  editingReleaseId?: string | null;
  setEditingReleaseId?: (id: string | null) => void;
  editingApparelId?: string | null;
  setEditingApparelId?: (id: string | null) => void;
  highlightItemId?: string | null;
  setHighlightItemId?: (id: string | null) => void;
  forcedBandId?: string;
  isCompactWorkspaceMode?: boolean;
  labelId?: string;
  labelName?: string;
  viewMode?: 'simple' | 'full';
  storefrontSyncRecord?: Record<string, boolean>;
  setStorefrontSyncRecord?: React.Dispatch<React.SetStateAction<Record<string, boolean>>>;
  transactions?: Array<any>;
  userProfile?: UserProfile;
  subImprints?: string[];
  onOpenSyncDiscography?: (bandId?: string | null) => void;
}

export default function ReleasesCatalogTab({
  labelRosterData,
  setLabelRosterData,
  catalogReleases,
  setCatalogReleases,
  catalogApparel,
  setCatalogApparel,
  vanApparelStocks,
  setVanApparelStocks,
  handleDispatchToVanIndexedDB,
  showLocalToast,
  forcedBandId,
  isCompactWorkspaceMode,
  labelId,
  labelName = '',
  viewMode = 'simple',
  storefrontSyncRecord = {},
  setStorefrontSyncRecord,
  transactions = [],
  userProfile,
  subImprints = [],
  onOpenSyncDiscography,
...props
}: ReleasesCatalogTabProps) {
  const localePrefs = useLocalePreferences();
  const catalogCurrency = (userProfile as any)?.currency || localePrefs.currency;
  const storageScopeId = labelId || forcedBandId || undefined;
  const catalogReleasesStorageKey = getScopedLabelCatalogKey(storageScopeId, 'releases');
  const catalogApparelStorageKey = getScopedLabelCatalogKey(storageScopeId, 'apparel');
  const autoSyncedBandsRef = useRef<Set<string>>(new Set());

  const getBandIdKey = (id: string | null | undefined) => {
    if (!id) return null;
    const direct = labelRosterData.find(b => b.id === id);
    if (direct) return direct.id;
    const byName = labelRosterData.find(
      b => (b.name || '').toLowerCase() === id.toLowerCase()
    );
    if (byName) return byName.id;
    return id;
  };

  const [selectedCatalogBandId, setSelectedCatalogBandId] = useState<string | null>(getBandIdKey(forcedBandId) || null);
  const [selectedCarouselReleaseId, setSelectedCarouselReleaseId] = useState<string | null>(null);

  useEffect(() => {
    if (forcedBandId) {
      setSelectedCatalogBandId(getBandIdKey(forcedBandId));
    }
  }, [forcedBandId, labelRosterData]);

  useEffect(() => {
    if (props.highlightItemId) {
      setSelectedCarouselReleaseId(props.highlightItemId);
      // Find the band for this item in releases
      Object.entries(catalogReleases).forEach(([bandId, releases]) => {
        if ((releases || []).some(r => r.id === props.highlightItemId)) {
          setSelectedCatalogBandId(bandId);
        }
      });
      // Find the band for this item in apparel
      Object.entries(catalogApparel).forEach(([bandId, apparel]) => {
        if ((apparel || []).some(a => a.id === props.highlightItemId)) {
          setSelectedCatalogBandId(bandId);
        }
      });
      
      // Smooth scroll into view
      setTimeout(() => {
        const element = document.getElementById(`release-${props.highlightItemId}`);
        if (element) {
          element.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      }, 150);
    }
  }, [props.highlightItemId, catalogReleases, catalogApparel]);

  useEffect(() => {
    if (props.editingReleaseId) {
      setEditingReleaseId(props.editingReleaseId);
      // Try to find the band for this release and open it
      Object.entries(catalogReleases).forEach(([bandId, releases]) => {
        if ((releases || []).some(r => r.id === props.editingReleaseId)) {
          setSelectedCatalogBandId(bandId);
        }
      });
      if (props.setEditingReleaseId) props.setEditingReleaseId(null);
    }
  }, [props.editingReleaseId, catalogReleases]);

  useEffect(() => {
    if (props.editingApparelId) {
      setEditingApparelId(props.editingApparelId);
      Object.entries(catalogApparel).forEach(([bandId, apparel]) => {
        if ((apparel || []).some(a => a.id === props.editingApparelId)) {
          setSelectedCatalogBandId(bandId);
        }
      });
      if (props.setEditingApparelId) props.setEditingApparelId(null);
    }
  }, [props.editingApparelId, catalogApparel]);


  // Audio Playback states inside the tab
  const [activePlaybackTrackId, setActivePlaybackTrackId] = useState<string | null>(null);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [playbackProgress, setPlaybackProgress] = useState<number>(0);
  const [audioVolume, setAudioVolume] = useState<number>(1);
  const [selectedPlayerReleaseId, setSelectedPlayerReleaseId] = useState<string>('');

  // Sync releases with Supabase Database on mount, strictly scoped to this band/label roster
  useEffect(() => {
    const rosterIds = new Set(
      [forcedBandId, ...labelRosterData.map(b => b.id)].filter(Boolean)
    );
    if (rosterIds.size === 0 && !labelId) return;
    fetchReleasesFromDatabase(
      isCompactWorkspaceMode ? 'band' : undefined,
      forcedBandId || undefined
    ).then((dbReleases) => {
      if (dbReleases && dbReleases.length > 0) {
        const scopedReleases = dbReleases.filter((r: any) => {
          const matchesRoster = Array.from(rosterIds).some((rid) => {
            const rosterBand = labelRosterData.find((b) => b.id === rid);
            return releaseIncludesBand(r, String(rid), rosterBand?.name);
          });
          const matchesLabel = labelId && (r.label_id === labelId || r.band_id === `label_${labelId}`);
          return Boolean(matchesRoster || matchesLabel);
        });
        if (scopedReleases.length === 0) return;
        const collectedDuplicateIds: Array<{ bandId: string; ids: string[] }> = [];
        setCatalogReleases(prev => {
          const next: Record<string, any[]> = { ...prev };
          scopedReleases.forEach((r: any) => {
            const targetBucketIds = new Set<string>();
            if (r.band_id && rosterIds.has(r.band_id)) targetBucketIds.add(r.band_id);
            Array.from(rosterIds).forEach((rid) => {
              const rosterBand = labelRosterData.find((b) => b.id === rid);
              if (rid && releaseIncludesBand(r, String(rid), rosterBand?.name)) {
                targetBucketIds.add(String(rid));
              }
            });
            if (targetBucketIds.size === 0) {
              targetBucketIds.add(r.band_id || forcedBandId || (labelId ? `label_${labelId}` : 'label_general'));
            }
            targetBucketIds.forEach((bId) => {
              if (!next[bId]) next[bId] = [];
              next[bId].push(r);
            });
          });
          Object.keys(next).forEach((bId) => {
            const rosterBand = labelRosterData.find((b) => b.id === bId);
            const { deduped, duplicateIds } = deduplicateCatalogReleases(next[bId] || [], {
              bandName: rosterBand?.name,
            });
            next[bId] = deduped;
            if (duplicateIds.length > 0) {
              collectedDuplicateIds.push({ bandId: bId, ids: duplicateIds });
            }
          });
          labelCatalogStore.setItem(catalogReleasesStorageKey, JSON.stringify(next));
          return next;
        });
        collectedDuplicateIds.forEach(({ bandId, ids }) => {
          cleanupDuplicateReleasesInDatabase(
            ids,
            isCompactWorkspaceMode ? 'band' : undefined,
            bandId
          ).catch(() => {});
        });
      }
    });
  }, [labelId, forcedBandId, isCompactWorkspaceMode, labelRosterData.length, catalogReleasesStorageKey]);

  // Automatically collapse any historical duplicate release entries persisted in catalogReleases state
  useEffect(() => {
    let hasDuplicates = false;
    const cleanedMap: Record<string, any[]> = {};
    const cleanupTargets: Array<{ bandId: string; ids: string[] }> = [];

    for (const [bId, list] of Object.entries(catalogReleases || {})) {
      const arr = Array.isArray(list) ? list : [];
      const rosterBand = labelRosterData.find((b) => b.id === bId);
      const { deduped, duplicateIds } = deduplicateCatalogReleases(arr, {
        bandName: rosterBand?.name,
      });
      if (deduped.length < arr.length) {
        hasDuplicates = true;
        cleanedMap[bId] = deduped;
        if (duplicateIds.length > 0) {
          cleanupTargets.push({ bandId: bId, ids: duplicateIds });
        }
      } else {
        cleanedMap[bId] = arr;
      }
    }

    if (hasDuplicates) {
      setCatalogReleases(cleanedMap);
      labelCatalogStore.setItem(catalogReleasesStorageKey, JSON.stringify(cleanedMap)).catch(() => {});
      cleanupTargets.forEach(({ bandId, ids }) => {
        cleanupDuplicateReleasesInDatabase(
          ids,
          isCompactWorkspaceMode ? 'band' : undefined,
          bandId
        ).catch(() => {});
      });
    }
  }, [catalogReleases, labelRosterData, catalogReleasesStorageKey, isCompactWorkspaceMode]);

  // Silent per-band imprint auto-sync when switching to a specific roster band in CATALOG
  useEffect(() => {
    const generalId = labelId ? `label_${labelId}` : 'label_general';
    if (!selectedCatalogBandId || selectedCatalogBandId === generalId || !userProfile) return;
    const band = labelRosterData.find((b) => b.id === selectedCatalogBandId);
    if (!band || autoSyncedBandsRef.current.has(band.id)) return;

    autoSyncedBandsRef.current.add(band.id);
    let cancelled = false;

    (async () => {
      try {
        const candidates = await fetchBandCommunityDiscography({
          bandId: band.band_id || band.id,
          bandName: band.name,
          parentLabelName: labelName || userProfile.label_company_name || 'Record Label',
          subImprints,
        });
        if (cancelled) return;
        const imprintMatches = candidates.filter((c) => c.isImprintMatch);
        if (imprintMatches.length === 0) return;

        const existing = catalogReleases[band.id] || [];
        const { importedReleases } = await importCommunityReleasesToLabelCatalog({
          userProfile,
          labelId,
          parentLabelName: labelName || userProfile.label_company_name || 'Record Label',
          bandId: band.id,
          bandName: band.name,
          bandImprint: band.imprint,
          existingReleases: existing,
          candidates: imprintMatches,
        });

        if (!cancelled && importedReleases.length > 0) {
          setCatalogReleases((prev) => {
            const next = {
              ...prev,
              [band.id]: [...importedReleases, ...(prev[band.id] || [])],
            };
            labelCatalogStore.setItem(catalogReleasesStorageKey, JSON.stringify(next));
            return next;
          });
          setStorefrontSyncRecord?.((prev) => {
            const next = { ...prev };
            importedReleases.forEach((rel: any) => {
              next[rel.id] = true;
            });
            return next;
          });
          showLocalToast(
            `Auto-synced ${importedReleases.length} imprint-matched release${
              importedReleases.length === 1 ? '' : 's'
            } for ${band.name}`
          );
        }
      } catch {
        // silent non-fatal background sync
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [selectedCatalogBandId, labelRosterData, labelName, labelId, subImprints, userProfile, catalogReleasesStorageKey]);

  // Multi-Track WAV Master Ingest state
  const [ingestedWavTracks, setIngestedWavTracks] = useState<IngestedWavTrack[]>([]);
  const [isWavBatchUploading, setIsWavBatchUploading] = useState<boolean>(false);
  const [wavBatchProgress, setWavBatchProgress] = useState<number>(0);
  const [currentIngestingFileName, setCurrentIngestingFileName] = useState<string>('');
  const [isWavDragging, setIsWavDragging] = useState(false);
  const [wavUploadLogs, setWavUploadLogs] = useState<string[]>([]);
  const [isSavingRelease, setIsSavingRelease] = useState<boolean>(false);

  // Full Discography Release Form & Editing States
  const [isReleaseFormExpanded, setIsReleaseFormExpanded] = useState<boolean>(false);
  const [editingFullReleaseId, setEditingFullReleaseId] = useState<string | null>(null);
  const [isPhysicalInventoryExpanded, setIsPhysicalInventoryExpanded] = useState<boolean>(false);

  // Form states for adding/editing Releases
  const [isAddingRelease, setIsAddingRelease] = useState(false);
  const [newReleaseTitle, setNewReleaseTitle] = useState('');
  const [newReleaseCatalogId, setNewReleaseCatalogId] = useState('');
  const [newReleaseFormatType, setNewReleaseFormatType] = useState<'Album' | 'EP' | 'Demo' | 'Split' | 'Single'>('Album');
  const [newReleaseVinylQty, setNewReleaseVinylQty] = useState(0);
  const [newReleaseCdQty, setNewReleaseCdQty] = useState(0);
  const [newReleaseCassetteQty, setNewReleaseCassetteQty] = useState(0);
  const [newReleaseVariants, setNewReleaseVariants] = useState<ReleaseVariant[]>([
    { id: 'rel_var_digital_1', format: 'Digital', label: 'Lossless Digital', price: 10, stock: null, shipping_class: 'digital', enabled: true },
    { id: 'rel_var_cd_1', format: 'CD', label: 'CD Digipak', price: 15, stock: 0, shipping_class: 'standard', enabled: true },
    { id: 'rel_var_cassette_1', format: 'Cassette', label: 'Pro-Tape', price: 12, stock: 0, shipping_class: 'standard', enabled: true },
    { id: 'rel_var_vinyl_1', format: 'Vinyl', label: 'Standard Black', price: 25, stock: 0, shipping_class: 'heavy', enabled: true },
  ]);
  const [newReleaseColor, setNewReleaseColor] = useState('from-zinc-900 to-zinc-950 border-zinc-800');
  const [newReleaseDate, setNewReleaseDate] = useState('');
  const [newReleaseLabel, setNewReleaseLabel] = useState("");
  const [newReleaseGenre, setNewReleaseGenre] = useState("");
  const [newReleaseUpc, setNewReleaseUpc] = useState("");
  const [newReleaseSpotifyUrl, setNewReleaseSpotifyUrl] = useState("");
  const [newReleaseAppleMusicUrl, setNewReleaseAppleMusicUrl] = useState("");
  const [newReleaseBandcampUrl, setNewReleaseBandcampUrl] = useState("");
  const [newReleaseCoverImage, setNewReleaseCoverImage] = useState<string | null>(null);
  const [newReleaseTracks, setNewReleaseTracks] = useState<TrackItem[]>([]);
  const [newReleaseSplitShares, setNewReleaseSplitShares] = useState<ReleaseSplitShare[]>([]);
  const [releaseTypeFilter, setReleaseTypeFilter] = useState<string>('All');

  // Editing inline release item state
  const [editingReleaseId, setEditingReleaseId] = useState<string | null>(null);
  const [editReleaseTitle, setEditReleaseTitle] = useState('');
  const [editReleaseCatalogId, setEditReleaseCatalogId] = useState('');
  const [editReleaseFormatType, setEditReleaseFormatType] = useState<'Album' | 'EP' | 'Demo' | 'Split' | 'Single'>('Album');
  const [editReleaseVinylQty, setEditReleaseVinylQty] = useState(0);
  const [editReleaseCdQty, setEditReleaseCdQty] = useState(0);
  const [editReleaseCassetteQty, setEditReleaseCassetteQty] = useState(0);
  const [editReleaseDate, setEditReleaseDate] = useState('');

  /**
   * Load any existing release into the Discography Release Form for comprehensive updating
   */
  const handleLoadReleaseIntoForm = (release: any) => {
    setEditingFullReleaseId(release.id);
    setNewReleaseTitle(release.title || '');
    setNewReleaseCatalogId(release.catalogId || release.catalog_id || '');
    setNewReleaseFormatType((release.type as any) || 'Album');
    setNewReleaseDate(release.releaseDate || release.release_date || '');
    setNewReleaseLabel(release.label || '');
    setNewReleaseGenre(release.genre || '');
    setNewReleaseUpc(release.upc || '');
    setNewReleaseSpotifyUrl(release.spotify_url || release.spotifyUrl || '');
    setNewReleaseAppleMusicUrl(release.apple_music_url || release.appleMusicUrl || '');
    setNewReleaseBandcampUrl(release.bandcamp_url || release.bandcampUrl || '');
    setNewReleaseCoverImage(release.coverImage || release.cover_image || release.cover_url || release.coverUrl || null);
    setNewReleaseColor(release.coverColor || release.cover_color || 'from-zinc-900 to-zinc-950 border-zinc-800');
    const normalizedLoadedVariants = getNormalizedReleaseVariants(release, { includeDisabled: true });
    setNewReleaseVariants(
      normalizedLoadedVariants.length > 0
        ? normalizedLoadedVariants
        : [
            { id: 'rel_var_digital_1', format: 'Digital', label: 'Lossless Digital', price: 10, stock: null, shipping_class: 'digital', enabled: true },
            { id: 'rel_var_cd_1', format: 'CD', label: 'CD Digipak', price: 15, stock: release.formats?.cd?.warehouse_qty ?? release.formats?.cd?.stock ?? 0, shipping_class: 'standard', enabled: true },
            { id: 'rel_var_cassette_1', format: 'Cassette', label: 'Pro-Tape', price: 12, stock: release.formats?.cassette?.warehouse_qty ?? release.formats?.cassette?.stock ?? 0, shipping_class: 'standard', enabled: true },
            { id: 'rel_var_vinyl_1', format: 'Vinyl', label: 'Standard Black', price: 25, stock: release.formats?.vinyl?.warehouse_qty ?? release.formats?.vinyl?.stock ?? 0, shipping_class: 'heavy', enabled: true },
          ]
    );
    setNewReleaseVinylQty(release.formats?.vinyl?.warehouse_qty ?? release.formats?.vinyl?.stock ?? 0);
    setNewReleaseCdQty(release.formats?.cd?.warehouse_qty ?? release.formats?.cd?.stock ?? 0);
    setNewReleaseCassetteQty(release.formats?.cassette?.warehouse_qty ?? release.formats?.cassette?.stock ?? 0);
    setNewReleaseSplitShares(getReleaseSplitShares(release));
    
    // Populate tracklist with individual audio uploader states
    if (release.tracks && release.tracks.length > 0) {
      setNewReleaseTracks(
        release.tracks.map((t: any, idx: number) => {
          const matchingDigital = release.digital?.find((d: any) => d.id === t.id || d.title?.toLowerCase() === t.title?.toLowerCase()) || release.digital?.[idx];
          const audioUrl = t.audioUrl || t.url || matchingDigital?.audioUrl || matchingDigital?.url;
          const isVaultUrl = Boolean(audioUrl && (audioUrl.startsWith('http') || audioUrl.includes('supabase') || audioUrl.includes('audio-vault')));
          return {
            id: t.id || `track_${Date.now()}_${idx + 1}`,
            num: t.num || (idx + 1).toString(),
            title: t.title || matchingDigital?.title || '',
            duration: t.duration || matchingDigital?.duration || '',
            isrc: t.isrc || matchingDigital?.isrc || '',
            lyrics: t.lyrics || matchingDigital?.lyrics || '',
            audioUrl: audioUrl || undefined,
            url: audioUrl || undefined,
            fileName: t.fileName || matchingDigital?.fileName || (audioUrl ? `${t.title || 'Track'}.wav` : undefined),
            fileSize: t.fileSize || matchingDigital?.metrics?.fileSize || undefined,
            status: isVaultUrl ? ('verified' as const) : (audioUrl ? ('warning' as const) : ('empty' as const)),
            vaultUploaded: isVaultUrl,
            metrics: t.metrics || matchingDigital?.metrics || {
              sampleRate: "48.0 kHz",
              bitDepth: "24-bit PCM",
              channels: "Stereo (L/R)",
              bitrate: "2304 kbps (Studio Master)",
              peakLufs: "-14.0 LUFS"
            }
          };
        })
      );
    } else if (release.digital && release.digital.length > 0) {
      setNewReleaseTracks(
        release.digital.map((d: any, idx: number) => {
          const audioUrl = d.audioUrl || d.url;
          const isVaultUrl = Boolean(audioUrl && (audioUrl.startsWith('http') || audioUrl.includes('supabase') || audioUrl.includes('audio-vault')));
          return {
            id: d.id || `track_${Date.now()}_${idx + 1}`,
            num: (idx + 1).toString(),
            title: d.title || '',
            duration: d.duration || '',
            lyrics: d.lyrics || '',
            audioUrl: audioUrl || undefined,
            url: audioUrl || undefined,
            fileName: d.fileName || `${d.title || 'Track'}.wav`,
            fileSize: d.metrics?.fileSize || undefined,
            status: isVaultUrl ? ('verified' as const) : (audioUrl ? ('warning' as const) : ('empty' as const)),
            vaultUploaded: isVaultUrl,
            metrics: d.metrics
          };
        })
      );
    } else {
      setNewReleaseTracks([]);
    }

    // Populate digital WAV masters
    if (release.digital && release.digital.length > 0) {
      setIngestedWavTracks(
        release.digital.map((d: any, idx: number) => ({
          id: d.id || `wav_${Date.now()}_${idx}`,
          fileName: d.fileName || `${d.title || 'Track'}.wav`,
          fileSize: d.metrics?.fileSize || '38.4 MB',
          title: d.title || `Track ${idx + 1}`,
          trackNum: (idx + 1).toString(),
          duration: d.duration || '3:30',
          audioUrl: d.audioUrl || d.url,
          url: d.audioUrl || d.url,
          status: 'verified' as const,
          vaultUploaded: true,
          metrics: d.metrics || {
            sampleRate: "48.0 kHz",
            bitDepth: "24-bit PCM",
            channels: "Stereo (L/R)",
            bitrate: "2304 kbps (Studio Master)",
            peakLufs: "-14.0 LUFS"
          }
        }))
      );
    } else {
      setIngestedWavTracks([]);
    }

    setIsReleaseFormExpanded(true);
    showLocalToast(`LOADED "${release.title}" INTO DISCOGRAPHY RELEASE EDITOR`);

    setTimeout(() => {
      const el = document.getElementById('discography-release-form-section');
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }, 100);
  };

  /**
   * Reset form and exit editing mode back to new release mode
   */
  const handleCancelReleaseEdit = () => {
    setEditingFullReleaseId(null);
    setNewReleaseTitle('');
    setNewReleaseCatalogId('');
    setNewReleaseFormatType('Album');
    setNewReleaseDate('');
    setNewReleaseLabel('');
    setNewReleaseGenre('');
    setNewReleaseUpc('');
    setNewReleaseSpotifyUrl('');
    setNewReleaseAppleMusicUrl('');
    setNewReleaseBandcampUrl('');
    setNewReleaseCoverImage(null);
    setNewReleaseTracks([]);
    setNewReleaseVinylQty(0);
    setNewReleaseCdQty(0);
    setNewReleaseCassetteQty(0);
    setNewReleaseVariants([
      { id: 'rel_var_digital_1', format: 'Digital', label: 'Lossless Digital', price: 10, stock: null, shipping_class: 'digital', enabled: true },
      { id: 'rel_var_cd_1', format: 'CD', label: 'CD Digipak', price: 15, stock: 0, shipping_class: 'standard', enabled: true },
      { id: 'rel_var_cassette_1', format: 'Cassette', label: 'Pro-Tape', price: 12, stock: 0, shipping_class: 'standard', enabled: true },
      { id: 'rel_var_vinyl_1', format: 'Vinyl', label: 'Standard Black', price: 25, stock: 0, shipping_class: 'heavy', enabled: true },
    ]);
    setIngestedWavTracks([]);
    setWavUploadLogs([]);
    setNewReleaseSplitShares([]);
    showLocalToast('SWITCHED TO NEW RELEASE CREATION MODE');
  };

  const cleanTrackTitle = (fileName: string) => {
    const nameWithoutExt = fileName.replace(/\.(wav|mp3|flac|ogg|m4a|aac|aiff)$/i, '');
    const match = nameWithoutExt.match(/^(\d{1,2})[\s._-]+(.+)$/);
    if (match) {
      return {
        trackNum: parseInt(match[1], 10).toString(),
        title: match[2].trim()
      };
    }
    return {
      trackNum: '',
      title: nameWithoutExt.trim()
    };
  };

  const handleWavFilesChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    handleMultiAudioUpload(Array.from(files));
    e.target.value = '';
  };

  /**
   * Real concurrent audio upload engine with Supabase 'audio-vault' storage integration
   */
  const handleMultiAudioUpload = async (files: File[]) => {
    const audioFiles = files.filter(f => 
      /\.(wav|mp3|flac|ogg|m4a|aac|aiff)$/i.test(f.name) || f.type.startsWith('audio/')
    );
    if (audioFiles.length === 0) {
      showLocalToast("INVALID FILE(S): Only lossless WAV, MP3, FLAC, or master audio files are accepted.");
      return;
    }

    setIsWavBatchUploading(true);
    setWavBatchProgress(0);
    setWavUploadLogs([`[QUEUE INGEST] Staging ${audioFiles.length} master audio file(s) for decoding & vault archival.`]);

    const initialTracks: IngestedWavTrack[] = [];
    const totalFiles = audioFiles.length;

    // 1. Initial rapid parsing (decode audio durations and construct staging track objects)
    for (let i = 0; i < totalFiles; i++) {
      const file = audioFiles[i];
      const sizeInMB = (file.size / (1024 * 1024)).toFixed(1) + " MB";
      const { trackNum, title } = cleanTrackTitle(file.name);
      const assignedTrackNum = trackNum || (ingestedWavTracks.length + i + 1).toString();

      let calculatedDuration = '3:30';
      let detectedSampleRate = '48.0 kHz';
      let detectedChannels = 'Stereo (L/R)';

      try {
        const durResult = await getAudioFileDuration(file);
        calculatedDuration = durResult.duration;
        if (durResult.sampleRate) {
          detectedSampleRate = `${(durResult.sampleRate / 1000).toFixed(1)} kHz`;
        }
        if (durResult.channels) {
          detectedChannels = durResult.channels === 1 ? 'Mono' : 'Stereo (L/R)';
        }
      } catch (durErr) {
        console.warn('[Ingest] Duration decoding notice:', durErr);
      }

      const tempBlobUrl = URL.createObjectURL(file);
      initialTracks.push({
        id: `wav_${Date.now()}_${i}_${Math.random().toString(36).substring(2, 7)}`,
        fileName: file.name,
        fileSize: sizeInMB,
        title: title || `Track ${assignedTrackNum}`,
        trackNum: assignedTrackNum,
        duration: calculatedDuration,
        audioUrl: tempBlobUrl,
        url: tempBlobUrl,
        rawFile: file,
        status: 'uploading',
        vaultUploaded: false,
        metrics: {
          sampleRate: detectedSampleRate,
          bitDepth: "24-bit PCM",
          channels: detectedChannels,
          bitrate: "2304 kbps (Studio Master)",
          peakLufs: "-14.0 LUFS"
        }
      });
    }

    // Stage initial tracks in state immediately
    setIngestedWavTracks(prev => [...prev, ...initialTracks]);

    // Automatically sync Section 2 (Tracklist) if tracklist was empty
    setNewReleaseTracks(prev => {
      if (prev.length === 0) {
        return initialTracks.map((t, idx) => ({
          id: `track_${Date.now()}_${idx + 1}`,
          num: t.trackNum || (idx + 1).toString(),
          title: t.title,
          duration: t.duration,
          lyrics: ''
        }));
      }
      return prev;
    });

    // 2. Real concurrent upload pipeline (concurrency = 2)
    let completedCount = 0;
    let successfulVaultCount = 0;

    const uploadSingleTrack = async (track: IngestedWavTrack) => {
      if (!track.rawFile) return;
      setCurrentIngestingFileName(track.fileName);
      setWavUploadLogs(prev => [
        ...prev.slice(-12),
        `[UPLOADING ${completedCount + 1}/${totalFiles}] "${track.fileName}" (${track.fileSize}) to 'audio-vault'...`
      ]);

      try {
        const prepared = await transcodeAudioFileInBrowser(track.rawFile, 'COMPRESSED_STUDIO');
        if (prepared.error) {
          track.status = 'error';
          track.vaultUploaded = false;
          setWavUploadLogs(prev => [
            ...prev.slice(-12),
            `[COMPRESSION FAILED] "${track.fileName}": ${prepared.error}`
          ]);
          return;
        }
        const uploadRes = await uploadAudioVault(prepared.file, prepared.file.name, undefined, {
          folder: 'masters',
          releaseFolder: newReleaseTitle.trim() || undefined,
        });
        if (uploadRes.url) {
          successfulVaultCount++;
          track.audioUrl = uploadRes.url;
          track.url = uploadRes.url;
          track.fileName = prepared.file.name;
          track.fileSize = `${prepared.transcodedSizeMB} MB`;
          track.status = 'verified';
          track.vaultUploaded = true;
          setWavUploadLogs(prev => [
            ...prev.slice(-12),
            `[ARCHIVED IN VAULT] Track #${track.trackNum} "${track.title}" verified in 'audio-vault' bucket.`
          ]);
        } else {
          track.status = 'error';
          track.vaultUploaded = false;
          setWavUploadLogs(prev => [
            ...prev.slice(-12),
            `[UPLOAD FAILED] Track #${track.trackNum} "${track.fileName}": ${uploadRes.error || 'Vault upload rejected — click Retry'}`
          ]);
        }
      } catch (err: any) {
        console.error('[Ingest Worker Error]:', err);
        track.status = 'error';
        track.vaultUploaded = false;
        setWavUploadLogs(prev => [
          ...prev.slice(-12),
          `[UPLOAD ERROR] "${track.fileName}": ${err?.message || 'Network failure — click Retry'}`
        ]);
      } finally {
        completedCount++;
        const pct = Math.round((completedCount / totalFiles) * 100);
        setWavBatchProgress(pct);

        // Update state for this specific track
        setIngestedWavTracks(prev =>
          prev.map(t => (t.id === track.id ? { ...track } : t))
        );
      }
    };

    // Process upload queue with worker pool
    const queue = [...initialTracks];
    const concurrency = 2;
    const workers = Array.from({ length: Math.min(concurrency, queue.length) }, async () => {
      while (queue.length > 0) {
        const nextTrack = queue.shift();
        if (nextTrack) {
          await uploadSingleTrack(nextTrack);
        }
      }
    });

    await Promise.all(workers);

    setIsWavBatchUploading(false);
    showLocalToast(
      successfulVaultCount < totalFiles
        ? `⚠️ INGEST PARTIAL: ${successfulVaultCount}/${totalFiles} saved to audio-vault. Retry failed tracks before publishing.`
        : `✓ INGEST COMPLETE: ${successfulVaultCount}/${totalFiles} stored in Supabase 'audio-vault'.`
    );
  };

  /**
   * Retry single track upload to audio-vault
   */
  const retryTrackUpload = async (trackId: string) => {
    const track = ingestedWavTracks.find(t => t.id === trackId);
    if (!track || !track.rawFile) return;

    setIngestedWavTracks(prev =>
      prev.map(t => (t.id === trackId ? { ...t, status: 'uploading' } : t))
    );
    showLocalToast(`RETRIEVING & UPLOADING "${track.fileName}" TO AUDIO-VAULT...`);

    const prepared = await transcodeAudioFileInBrowser(track.rawFile, 'COMPRESSED_STUDIO');
    if (prepared.error) {
      setIngestedWavTracks(prev =>
        prev.map(t => (t.id === trackId ? { ...t, status: 'error', vaultUploaded: false } : t))
      );
      showLocalToast(`COMPRESSION FAILED FOR "${track.title}": ${prepared.error}`);
      return;
    }

    const uploadRes = await uploadAudioVault(prepared.file, prepared.file.name, undefined, {
      folder: 'masters',
      releaseFolder: newReleaseTitle.trim() || undefined,
    });
    if (uploadRes.url) {
      setIngestedWavTracks(prev =>
        prev.map(t =>
          t.id === trackId
            ? {
                ...t,
                audioUrl: uploadRes.url!,
                url: uploadRes.url!,
                fileName: prepared.file.name,
                fileSize: `${prepared.transcodedSizeMB} MB`,
                status: 'verified',
                vaultUploaded: true,
              }
            : t
        )
      );
      showLocalToast(`✓ "${track.title}" SUCCESSFULLY STORED IN AUDIO-VAULT`);
    } else {
      setIngestedWavTracks(prev =>
        prev.map(t => (t.id === trackId ? { ...t, status: 'error', vaultUploaded: false } : t))
      );
      showLocalToast(`UPLOAD FAILED FOR "${track.title}": ${uploadRes.error || 'Check connection or permissions.'}`);
    }
  };

  const handleWavDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setIsWavDragging(true);
  };

  const handleWavDragLeave = () => {
    setIsWavDragging(false);
  };

  const handleWavDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsWavDragging(false);
    const droppedFiles = Array.from(e.dataTransfer.files || []);
    if (droppedFiles.length > 0) {
      handleMultiAudioUpload(droppedFiles);
    }
  };

  const syncWavsToTracklist = () => {
    if (ingestedWavTracks.length === 0) return;
    setNewReleaseTracks(ingestedWavTracks.map((t, idx) => ({
      id: `track_${Date.now()}_${idx + 1}`,
      num: t.trackNum || (idx + 1).toString(),
      title: t.title,
      duration: t.duration,
      lyrics: ''
    })));
    showLocalToast(`SYNCHRONIZED ${ingestedWavTracks.length} INGESTED AUDIO TRACKS TO TRACKLIST`);
  };

  // Audio Engine Hook & Playback Synchronization
  useEffect(() => {
    if (isPlaying) {
      const targetBandId = forcedBandId || selectedCatalogBandId || (labelRosterData.length > 0 ? labelRosterData[0].id : '');
      const activeBand = labelRosterData.find(b => b.id === targetBandId) || labelRosterData[0];
      const releases = catalogReleases[targetBandId || ''] || [];
      const activeRelease =
        releases.find(r => r.id === selectedPlayerReleaseId) ||
        releases.find(r => {
          const rTracks = (r.digital && r.digital.length > 0) ? r.digital : (r.tracks || []);
          return rTracks.some((t: any) => t.id === activePlaybackTrackId);
        }) ||
        releases[0];
      const allDigitalTracks = activeRelease
        ? ((activeRelease.digital && activeRelease.digital.length > 0) ? activeRelease.digital : (activeRelease.tracks || [])).map((t: any) => ({
            ...t,
            releaseTitle: activeRelease.title,
            coverColor: activeRelease.coverColor,
            coverImage: activeRelease.coverImage || activeRelease.cover_image || activeRelease.cover_url || activeRelease.coverUrl
          }))
        : [];

      const activeTrack = allDigitalTracks.find(t => t.id === activePlaybackTrackId) || allDigitalTracks[0];

      if (activeTrack) {
        if (!activePlaybackTrackId || activePlaybackTrackId !== activeTrack.id) {
          setActivePlaybackTrackId(activeTrack.id);
        }
        universalAudioPlayer.play(
          {
            id: activeTrack.id,
            title: activeTrack.title || 'Studio Master Recording',
            artist: activeBand?.name || 'Artist',
            album: activeTrack.releaseTitle || activeBand?.name,
            audioUrl: activeTrack.audioUrl || activeTrack.url,
            duration: activeTrack.duration || '3:30'
          },
          {
            onProgress: (pct) => setPlaybackProgress(pct),
            onEnded: () => {
              const ids = allDigitalTracks.map(t => t.id);
              const curIdx = ids.indexOf(activeTrack.id);
              if (curIdx >= 0 && curIdx < ids.length - 1) {
                setActivePlaybackTrackId(ids[curIdx + 1]);
              } else {
                setIsPlaying(false);
                setPlaybackProgress(0);
              }
            },
            onStateChange: (playing) => setIsPlaying(playing)
          }
        );
      } else {
        // Fallback procedural stream if no releases yet
        universalAudioPlayer.play(
          {
            id: 'fallback_live_deck',
            title: 'Live Catalog Broadcast Channel',
            artist: activeBand?.name || 'Artist',
            album: 'Studio Vault Master Feed',
            duration: '3:30'
          },
          {
            onProgress: (pct) => setPlaybackProgress(pct),
            onEnded: () => {
              setIsPlaying(false);
              setPlaybackProgress(0);
            },
            onStateChange: (playing) => setIsPlaying(playing)
          }
        );
      }
    } else {
      universalAudioPlayer.pause();
    }
  }, [isPlaying, activePlaybackTrackId, selectedCatalogBandId, forcedBandId, selectedPlayerReleaseId]);

  useEffect(() => {
    universalAudioPlayer.setVolume(audioVolume);
  }, [audioVolume]);

  // Form states for apparel
  const [isAddingApparel, setIsAddingApparel] = useState(false);
  const [newApparelTitle, setNewApparelTitle] = useState('');
  const [newApparelType, setNewApparelType] = useState<'T-Shirt' | 'Hoodie' | 'Cap' | 'Sticker' | 'Accessory'>('T-Shirt');
  const [newApparelPrice, setNewApparelPrice] = useState(30);
  const [newApparelS, setNewApparelS] = useState(50);
  const [newApparelM, setNewApparelM] = useState(50);
  const [newApparelL, setNewApparelL] = useState(50);
  const [newApparelXl, setNewApparelXl] = useState(50);
  const [newApparel2Xl, setNewApparel2Xl] = useState(25);

  // Editing apparel item state
  const [editingApparelId, setEditingApparelId] = useState<string | null>(null);
  const [editApparelTitle, setEditApparelTitle] = useState('');
  const [editApparelType, setEditApparelType] = useState<'T-Shirt' | 'Hoodie' | 'Cap' | 'Sticker' | 'Accessory'>('T-Shirt');
  const [editApparelPrice, setEditApparelPrice] = useState(30);
  const [editApparelS, setEditApparelS] = useState(0);
  const [editApparelM, setEditApparelM] = useState(0);
  const [editApparelL, setEditApparelL] = useState(0);
  const [editApparelXl, setEditApparelXl] = useState(0);
  const [editApparel2Xl, setEditApparel2Xl] = useState(0);

  // Handler for apparel shipping
  const handleShipApparelToTour = (bandId: string, apparelId: string, size: 'S'|'M'|'L'|'XL'|'2XL', qty: number) => {
    if (qty < 1) return;
    const bandApparelList = catalogApparel[bandId] || [];
    const targetProduct = bandApparelList.find(a => a.id === apparelId);
    if (!targetProduct) return;

    if (targetProduct.sizes[size] < qty) {
      showLocalToast(`ERROR: EXCEEDS WAREHOUSE STOCK PARITY (${targetProduct.sizes[size]} SIZES LEFT)`);
      return;
    }

    setCatalogApparel(prev => {
      const list = prev[bandId] || [];
      const updated = list.map(a => {
        if (a.id === apparelId) {
          return {
            ...a,
            warehouse_qty: Math.max(0, a.warehouse_qty - qty),
            sizes: { ...a.sizes, [size]: Math.max(0, a.sizes[size] - qty) }
          };
        }
        return a;
      });
      return { ...prev, [bandId]: updated };
    });

    setVanApparelStocks(prev => {
      const data = prev[bandId];
      if (!data) return prev;
      return {
        ...prev,
        [bandId]: {
          ...data,
          sizes: { ...data.sizes, [size]: (data.sizes[size] || 0) + qty }
        }
      };
    });

    setLabelRosterData(prev => prev.map(m => m.id === bandId ? { ...m, inventory_level: Math.min(100, m.inventory_level + Math.floor(qty / 3)) } : m));
    showLocalToast(`SHIPPED ${qty}x ${size} OF "${targetProduct.title}" TO TOUR STORAGE`);
  };

  const handleAddFullReleaseSubmit = async (e: React.FormEvent, bandId: string) => {
    e.preventDefault();
    if (!newReleaseTitle.trim()) {
      showLocalToast('⚠️ Please enter an album or release title.');
      return;
    }
    const finalCatalogId = newReleaseCatalogId.trim() || `NX-${Math.floor(1000 + Math.random() * 9000)}`;
    if (!newReleaseCatalogId.trim()) {
      setNewReleaseCatalogId(finalCatalogId);
    }
    if (isSavingRelease) return;

    const isEditMode = Boolean(editingFullReleaseId);
    const targetReleaseId = editingFullReleaseId || ensureUUID(`release_${bandId}_${Date.now()}`);

    setIsSavingRelease(true);
    showLocalToast(
      isEditMode
        ? `UPDATING RELEASE DETAILS & SYNCING AUDIO-VAULT FOR "${newReleaseTitle}"...`
        : `INITIALIZING RELEASE ARCHIVE & SUPABASE SYNC FOR "${newReleaseTitle}"...`
    );

    // 1. Ensure any tracks with raw files or pending vault uploads get compressed & pushed to Supabase audio-vault
    let updatedTracks = [...newReleaseTracks];
    const failedTrackNames: string[] = [];

    for (let i = 0; i < updatedTracks.length; i++) {
      const tr = updatedTracks[i];
      const currentUrl = String(tr.audioUrl || tr.url || '').trim();
      const needsUpload = Boolean(
        tr.rawFile && (!currentUrl || currentUrl.startsWith('blob:') || !currentUrl.startsWith('http') || !tr.vaultUploaded)
      );
      if (needsUpload && tr.rawFile) {
        try {
          const prepared = await transcodeAudioFileInBrowser(tr.rawFile, 'COMPRESSED_STUDIO');
          if (prepared.error) {
            updatedTracks[i] = { ...tr, vaultUploaded: false, status: 'warning' };
            failedTrackNames.push(`${tr.title || tr.fileName || `Track ${i + 1}`} (${prepared.error})`);
            continue;
          }
          const uploadRes = await uploadAudioVault(
            prepared.file,
            prepared.file.name,
            undefined,
            {
              bandId,
              folder: 'masters',
              releaseFolder: newReleaseTitle.trim() || undefined,
            }
          );
          if (uploadRes.url) {
            updatedTracks[i] = {
              ...tr,
              audioUrl: uploadRes.url,
              url: uploadRes.url,
              fileName: prepared.file.name,
              fileSize: `${prepared.transcodedSizeMB} MB`,
              vaultUploaded: true,
              status: 'verified'
            };
          } else {
            updatedTracks[i] = { ...tr, vaultUploaded: false, status: 'warning' };
            failedTrackNames.push(`${tr.title || tr.fileName || `Track ${i + 1}`} (${uploadRes.error || 'upload rejected'})`);
          }
        } catch (uploadErr: any) {
          console.warn('[Release Submit] Audio vault auto-upload error:', uploadErr);
          updatedTracks[i] = { ...tr, vaultUploaded: false, status: 'warning' };
          failedTrackNames.push(`${tr.title || tr.fileName || `Track ${i + 1}`} (${uploadErr?.message || 'upload error'})`);
        }
      } else if (currentUrl.startsWith('blob:')) {
        failedTrackNames.push(`${tr.title || tr.fileName || `Track ${i + 1}`} (local blob not uploaded)`);
      }
    }
    setNewReleaseTracks(updatedTracks);

    // Block saving releases with un-uploaded / ephemeral blob: tracks so partial saves are never masked as success
    if (failedTrackNames.length > 0) {
      setIsSavingRelease(false);
      showLocalToast(
        `❌ Cannot publish "${newReleaseTitle}": ${failedTrackNames.length} track(s) failed audio-vault upload (${failedTrackNames.slice(0, 2).join('; ')}). Retry flagged tracks and submit again.`
      );
      return;
    }

    // 2. Construct both digital master arrays and tracklist using real optional ISRCs and DSP links only
    const resolvedPlatforms = {
      ...(newReleaseSpotifyUrl.trim() ? { spotify: newReleaseSpotifyUrl.trim() } : {}),
      ...(newReleaseAppleMusicUrl.trim() ? { apple: newReleaseAppleMusicUrl.trim() } : {}),
      ...(newReleaseBandcampUrl.trim() ? { bandcamp: newReleaseBandcampUrl.trim() } : {}),
    };

    const digitalTracks = updatedTracks.length > 0
      ? updatedTracks.map((tr, idx) => ({
          id: tr.id.startsWith('d_') ? tr.id : `d_${Date.now()}_${idx + 1}`,
          title: tr.title || `Track ${idx + 1}`,
          ...(tr.isrc?.trim() ? { isrc: tr.isrc.trim() } : {}),
          duration: tr.duration?.trim() || '3:30',
          fileName: tr.fileName || `${tr.title || 'Track'}.wav`,
          audioUrl: tr.audioUrl || tr.url,
          url: tr.audioUrl || tr.url,
          metrics: tr.metrics || {
            sampleRate: "48.0 kHz",
            bitDepth: "24-bit PCM",
            channels: "Stereo (L/R)",
            bitrate: "2304 kbps (Studio Master)",
            peakLufs: "-14.0 LUFS"
          },
          createdAt: new Date().toISOString().split('T')[0],
          ...(Object.keys(resolvedPlatforms).length > 0 ? { platforms: resolvedPlatforms } : {}),
        }))
      : [];

    // Final tracklist synchronization preserving user entered lengths, ISRCs, and attachments
    const finalTracks = updatedTracks.map((t, idx) => ({
      id: t.id || `track_${Date.now()}_${idx + 1}`,
      num: t.num || (idx + 1).toString(),
      title: t.title || `Track ${idx + 1}`,
      duration: t.duration?.trim() || '3:30',
      ...(t.isrc?.trim() ? { isrc: t.isrc.trim() } : {}),
      audioUrl: t.audioUrl || t.url,
      url: t.audioUrl || t.url,
      fileName: t.fileName,
      fileSize: t.fileSize,
      lyrics: t.lyrics || '',
      metrics: t.metrics
    }));

    const existingRelease = (catalogReleases[bandId] || []).find(
      (r) => r.id === targetReleaseId
    );
    const preservedVariants = existingRelease?.formats?.vinyl?.variants;
    const updatedVinylVariants = Array.isArray(preservedVariants) && preservedVariants.length > 0
      ? (() => {
          const nextVars = [...preservedVariants];
          const prevSum = nextVars.reduce((sum: number, v: any) => sum + Number(v.qty || 0), 0);
          const diff = (Number(newReleaseVinylQty) || 0) - prevSum;
          nextVars[0] = {
            ...nextVars[0],
            qty: Math.max(0, Number(nextVars[0].qty || 0) + diff),
          };
          return nextVars;
        })()
      : undefined;

    const cleanVariants: ReleaseVariant[] = newReleaseVariants.map((v, idx) => {
      const shipping_class =
        v.shipping_class ||
        (String(v.format).toLowerCase() === 'digital'
          ? 'digital'
          : String(v.format).toLowerCase() === 'vinyl'
            ? 'heavy'
            : 'standard');
      const isDigitalFmt =
        String(v.format).toLowerCase() === 'digital' || shipping_class === 'digital';
      return {
        id: v.id || `rel_var_${idx}_${Date.now()}`,
        format: v.format,
        ...(v.label?.trim() ? { label: v.label.trim() } : {}),
        price: Math.max(0, Number(v.price) || 0),
        stock: isDigitalFmt ? null : Math.max(0, Number(v.stock || 0)),
        shipping_class,
        enabled: v.enabled !== false,
      };
    });
    const enabledVariants = cleanVariants.filter((v) => v.enabled !== false);
    const sumFmtQty = (fmt: string) =>
      enabledVariants
        .filter((v) => String(v.format).toLowerCase() === fmt)
        .reduce((acc, v) => acc + Math.max(0, Number(v.stock || 0)), 0);
    const vinylFromVariants = enabledVariants.some((v) => String(v.format).toLowerCase() === 'vinyl')
      ? sumFmtQty('vinyl')
      : Number(newReleaseVinylQty) || 0;
    const cdFromVariants = enabledVariants.some((v) => String(v.format).toLowerCase() === 'cd')
      ? sumFmtQty('cd')
      : Number(newReleaseCdQty) || 0;
    const cassetteFromVariants = enabledVariants.some((v) => String(v.format).toLowerCase() === 'cassette')
      ? sumFmtQty('cassette')
      : Number(newReleaseCassetteQty) || 0;
    const firstVariantPriceFor = (fmt: string, fallbackPrice?: number) => {
      const match = enabledVariants.find((v) => String(v.format).toLowerCase() === fmt);
      return match ? match.price : fallbackPrice;
    };
    const enabledPrices = enabledVariants
      .map((v) => Number(v.price))
      .filter((p) => Number.isFinite(p) && p >= 0);
    const resolvedBasePrice =
      enabledPrices.length > 0
        ? Math.min(...enabledPrices)
        : Number(existingRelease?.price) || 0;

    const primaryBandName =
      labelRosterData.find(b => b.id === bandId)?.name ||
      (existingRelease as any)?.band ||
      (existingRelease as any)?.band_name ||
      '';
    const isSplitType = String(newReleaseFormatType || '').toLowerCase() === 'split';
    const resolvedSplitShares = isSplitType
      ? normalizeSplitShares(newReleaseSplitShares, {
          band_id: bandId,
          band_name: primaryBandName,
        })
      : [];
    const resolvedCollaboratorIds = isSplitType
      ? extractCollaboratorBandIds(resolvedSplitShares)
      : [];

    const newReleaseObj = {
      ...existingRelease,
      id: targetReleaseId,
      band_id: bandId,
      band: primaryBandName || existingRelease?.band || undefined,
      label_id: labelId || existingRelease?.label_id || undefined,
      catalogId: finalCatalogId,
      title: newReleaseTitle,
      coverColor: newReleaseColor,
      type: newReleaseFormatType,
      releaseDate: newReleaseDate,
      label: newReleaseLabel,
      genre: newReleaseGenre,
      upc: newReleaseUpc.trim() || undefined,
      spotify_url: newReleaseSpotifyUrl.trim() || undefined,
      apple_music_url: newReleaseAppleMusicUrl.trim() || undefined,
      bandcamp_url: newReleaseBandcampUrl.trim() || undefined,
      coverImage: newReleaseCoverImage,
      coverUrl: newReleaseCoverImage,
      price: resolvedBasePrice,
      variants: cleanVariants,
      tracks: finalTracks,
      split_shares: isSplitType ? resolvedSplitShares : [],
      collaborator_band_ids: isSplitType ? resolvedCollaboratorIds : [],
      formats: {
        ...(existingRelease?.formats || {}),
        ...(isSplitType
          ? {
              split_shares: resolvedSplitShares,
              collaborator_band_ids: resolvedCollaboratorIds,
            }
          : {
              split_shares: [],
              collaborator_band_ids: [],
            }),
        meta: {
          ...((existingRelease?.formats as any)?.meta || {}),
          retailPrice: resolvedBasePrice,
          variants: cleanVariants,
        },
        vinyl: {
          ...(existingRelease?.formats?.vinyl || {}),
          warehouse_qty: vinylFromVariants,
          price: firstVariantPriceFor('vinyl', existingRelease?.formats?.vinyl?.price),
          ...(updatedVinylVariants ? { variants: updatedVinylVariants } : {}),
        },
        cd: {
          ...(existingRelease?.formats?.cd || {}),
          warehouse_qty: cdFromVariants,
          price: firstVariantPriceFor('cd', existingRelease?.formats?.cd?.price),
        },
        cassette: {
          ...(existingRelease?.formats?.cassette || {}),
          warehouse_qty: cassetteFromVariants,
          price: firstVariantPriceFor('cassette', existingRelease?.formats?.cassette?.price),
        },
        digital: (() => {
          const digitalVariant = cleanVariants.find(
            (v) => String(v.format).toLowerCase() === 'digital'
          );
          const digitalEnabledVariant = enabledVariants.find(
            (v) => String(v.format).toLowerCase() === 'digital'
          );
          const existingDigital =
            existingRelease?.formats?.digital &&
            typeof existingRelease.formats.digital === 'object'
              ? (existingRelease.formats.digital as any)
              : {};
          return {
            ...existingDigital,
            enabled: Boolean(digitalEnabledVariant),
            label:
              digitalEnabledVariant?.label ||
              digitalVariant?.label ||
              existingDigital.label ||
              'Lossless Digital',
            price: firstVariantPriceFor(
              'digital',
              digitalVariant?.price ?? existingDigital.price
            ),
            stock: null,
            shipping_class: 'digital',
          };
        })(),
      },
      digital: digitalTracks,
    };

    // 1. Persist to Supabase 'releases' table FIRST before clearing local inputs or mutating state
    const dbResult = await upsertReleaseToDatabase(newReleaseObj as any, bandId);

    setIsSavingRelease(false);

    if (!dbResult.success) {
      showLocalToast(`❌ Failed to save release to Supabase: ${dbResult.error || 'Server rejected batch'}. Local changes preserved.`);
      return;
    }

    if (dbResult.preservedLocally) {
      showLocalToast(
        `⚠️ Release "${newReleaseTitle}" was saved locally only — Supabase cloud sync rejected (${dbResult.error || 'permission/network issue'}). Sign in with band owner credentials and retry.`
      );
      return;
    }

    // 2. Only update local state and IndexedDB store after explicit Supabase confirmation
    setCatalogReleases(prev => {
      const currentList = prev[bandId] || [];
      const existingIdx = currentList.findIndex(r => r.id === targetReleaseId);
      let updatedList;
      if (existingIdx >= 0) {
        updatedList = [...currentList];
        updatedList[existingIdx] = { ...updatedList[existingIdx], ...newReleaseObj };
      } else {
        updatedList = [newReleaseObj, ...currentList];
      }
      const bandName = labelRosterData.find(b => b.id === bandId)?.name;
      const next = {
        ...prev,
        [bandId]: deduplicateCatalogReleases(updatedList, { bandName }).deduped
      };
      labelCatalogStore.setItem(catalogReleasesStorageKey, JSON.stringify(next));
      return next;
    });

    window.dispatchEvent(new CustomEvent('nexus_band_discography_updated', { detail: { bandId, releaseId: targetReleaseId } }));

    setIsAddingRelease(false);
    setIsReleaseFormExpanded(false);
    setEditingFullReleaseId(null);
    setNewReleaseTitle('');
    setNewReleaseCatalogId('');
    setNewReleaseDate('');
    setNewReleaseLabel('');
    setNewReleaseGenre('');
    setNewReleaseUpc('');
    setNewReleaseSpotifyUrl('');
    setNewReleaseAppleMusicUrl('');
    setNewReleaseBandcampUrl('');
    setNewReleaseCoverImage(null);
    setNewReleaseTracks([]);
    setNewReleaseVinylQty(0);
    setNewReleaseCdQty(0);
    setNewReleaseCassetteQty(0);
    setNewReleaseVariants([
      { id: 'rel_var_digital_1', format: 'Digital', label: 'Lossless Digital', price: 10, stock: null, shipping_class: 'digital', enabled: true },
      { id: 'rel_var_cd_1', format: 'CD', label: 'CD Digipak', price: 15, stock: 0, shipping_class: 'standard', enabled: true },
      { id: 'rel_var_cassette_1', format: 'Cassette', label: 'Pro-Tape', price: 12, stock: 0, shipping_class: 'standard', enabled: true },
      { id: 'rel_var_vinyl_1', format: 'Vinyl', label: 'Standard Black', price: 25, stock: 0, shipping_class: 'heavy', enabled: true },
    ]);
    setIngestedWavTracks([]);
    setWavUploadLogs([]);

    showLocalToast(
      isEditMode
        ? `✓ UPDATED ${newReleaseFormatType.toUpperCase()} "${newReleaseTitle}" — ALL CHANGES SYNCED WITH AUDIO-VAULT & SUPABASE DATABASE.`
        : `✓ REGISTERED ${newReleaseFormatType.toUpperCase()} "${newReleaseTitle}" — ALL TRACKS SAVED TO AUDIO-VAULT & SUPABASE DATABASE.`
    );
  };

  const handleDeleteRelease = (bandId: string, releaseId: string, title: string) => {
    const bandName = labelRosterData.find(b => b.id === bandId)?.name;
    const targetNorm = normalizeReleaseTitleKey(title, bandName);
    const extraDupIds: string[] = [];
    setCatalogReleases(prev => {
      const remaining = (prev[bandId] || []).filter(r => {
        if (!r) return false;
        if (r.id === releaseId) return false;
        if (targetNorm && normalizeReleaseTitleKey(r.title, bandName) === targetNorm) {
          if (r.id) extraDupIds.push(r.id);
          return false;
        }
        return true;
      });
      const next = {
        ...prev,
        [bandId]: remaining
      };
      labelCatalogStore.setItem(catalogReleasesStorageKey, JSON.stringify(next));
      return next;
    });
    deleteReleaseFromDatabase(
      releaseId,
      isCompactWorkspaceMode ? 'band' : undefined,
      bandId,
      title
    );
    if (extraDupIds.length > 0) {
      cleanupDuplicateReleasesInDatabase(
        extraDupIds,
        isCompactWorkspaceMode ? 'band' : undefined,
        bandId
      ).catch(() => {});
    }
    showLocalToast(`REMOVED ${title} FROM CENTRAL CATALOG & DATABASE`);
  };

  const handleAddApparelSubmit = (e: React.FormEvent, bandId: string) => {
    e.preventDefault();
    if (!newApparelTitle.trim()) return;

    const newId = `apparel_${bandId}_${Date.now()}`;
    const sumSlices = Number(newApparelS) + Number(newApparelM) + Number(newApparelL) + Number(newApparelXl) + Number(newApparel2Xl);
    const newMerch = {
      id: newId,
      title: newApparelTitle,
      type: newApparelType,
      warehouse_qty: sumSlices,
      price: newApparelPrice,
      sizes: { S: newApparelS, M: newApparelM, L: newApparelL, XL: newApparelXl, '2XL': newApparel2Xl }
    };

    setCatalogApparel(prev => {
      const next = {
        ...prev,
        [bandId]: [...(prev[bandId] || []), newMerch]
      };
      labelCatalogStore.setItem(catalogApparelStorageKey, JSON.stringify(next)).catch(() => {});
      return next;
    });

    setIsAddingApparel(false);
    setNewApparelTitle('');
    showLocalToast(`UPLOADED NEW ${newApparelType.toUpperCase()} MERCH STYLE`);
  };

  const handleDeleteApparel = (bandId: string, apparelId: string, title: string) => {
    setCatalogApparel(prev => {
      const next = {
        ...prev,
        [bandId]: (prev[bandId] || []).filter(a => a.id !== apparelId)
      };
      labelCatalogStore.setItem(catalogApparelStorageKey, JSON.stringify(next)).catch(() => {});
      return next;
    });
    showLocalToast(`PURGED MERCH "${title}"`);
  };

  const defaultGeneralBandId = labelId ? `label_${labelId}` : 'label_general';
  const effectiveBandId = selectedCatalogBandId || (labelRosterData.length > 0 ? labelRosterData[0].id : null);

  const totalReleaseCount = Object.values(catalogReleases).reduce(
    (sum, rels) => sum + (rels?.length || 0),
    0
  );
  const totalApparelCount = Object.values(catalogApparel).reduce(
    (sum, aps) => sum + (aps?.length || 0),
    0
  );
  const totalCatalogItems = totalReleaseCount + totalApparelCount;

  const handleCarouselUpdateRelease = async (
    bandId: string,
    updatedRelease: any,
    toastMsg: string
  ) => {
    const scopedRelease = {
      ...updatedRelease,
      label_id: labelId || updatedRelease.label_id || undefined,
    };
    setCatalogReleases((prev) => {
      const list = prev[bandId] || [];
      const next = {
        ...prev,
        [bandId]: list.map((r) => (r.id === scopedRelease.id ? scopedRelease : r)),
      };
      labelCatalogStore.setItem(catalogReleasesStorageKey, JSON.stringify(next));
      return next;
    });
    const dbResult = await upsertReleaseToDatabase(scopedRelease as any, bandId);
    if (!dbResult.success) {
      showLocalToast(`Saved locally — Supabase sync notice: ${dbResult.error || 'check connection'}`);
      return;
    }
    showLocalToast(toastMsg);
  };

  const handleToggleStorefrontVisibility = async (
    bandId: string,
    release: any,
    nextVisible: boolean
  ) => {
    setStorefrontSyncRecord?.((prev) => ({ ...prev, [release.id]: nextVisible }));
    const updatedRelease = {
      ...release,
      status: nextVisible ? 'active' : 'archived',
    };
    await handleCarouselUpdateRelease(
      bandId,
      updatedRelease,
      nextVisible
        ? `"${release.title}" is now LIVE ON STOREFRONT`
        : `"${release.title}" moved to VAULT / ARCHIVED`
    );
  };

  const handleOpenFullEditorFromCarousel = (bandId: string, release: any) => {
    setSelectedCatalogBandId(bandId);
    handleLoadReleaseIntoForm(release);
  };

  return (
    <div className={`w-full animate-fade-in text-zinc-300 max-w-4xl mx-auto relative ${isCompactWorkspaceMode ? 'space-y-4 py-1' : 'space-y-6 py-2'}`}>
      {/* 1. STICKY MASTER BAND DROPDOWN SELECTOR (STACKED TO PREVENT MOBILE OVERFLOW) */}
      {!isCompactWorkspaceMode && (
        <div className="sticky top-0 z-40 bg-[#000000] border border-[#1A1A1A] rounded-xl p-4 flex flex-col gap-3 shadow-xl shadow-black/50">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Database className="w-4 h-4 text-[#FF9900] shrink-0" />
              <span className="text-[10px] font-mono text-zinc-400 uppercase font-bold tracking-widest truncate">
                SELECT ROSTER BAND / ARTIST
              </span>
            </div>
            {selectedCatalogBandId !== null && (
              <button
                type="button"
                onClick={() => setSelectedCatalogBandId(null)}
                className="text-[10px] font-mono font-bold text-zinc-400 hover:text-[#FF9900] uppercase whitespace-nowrap shrink-0 cursor-pointer"
              >
                View All Assets
              </button>
            )}
          </div>

          <select
            className="w-full min-w-0 truncate bg-[#000000] border border-[#1A1A1A] text-[#FF9900] text-xs font-mono font-bold uppercase rounded-lg px-3 py-2.5 focus:outline-none focus:border-[#FF9900] cursor-pointer"
            value={selectedCatalogBandId || ''}
            onChange={(e) =>
              setSelectedCatalogBandId(e.target.value === '' ? null : e.target.value)
            }
          >
            <option value="">ALL ACTIVE CATALOG ASSETS</option>
            <option value={defaultGeneralBandId}>LABEL CATALOG (GENERAL)</option>
            {[...labelRosterData]
              .sort((a, b) => a.name.localeCompare(b.name))
              .map((band, bIdx) => (
                <option key={band.id ? `b-${band.id}-${bIdx}` : `b-${bIdx}`} value={band.id}>
                  {band.name}
                </option>
              ))}
          </select>

          {(totalCatalogItems > 0 ||
            (onOpenSyncDiscography &&
              labelRosterData.length > 0 &&
              selectedCatalogBandId !== null &&
              selectedCatalogBandId !== defaultGeneralBandId)) && (
            <div className="flex flex-wrap items-center justify-end gap-2">
              {onOpenSyncDiscography && labelRosterData.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    const targetId =
                      selectedCatalogBandId && selectedCatalogBandId !== defaultGeneralBandId
                        ? selectedCatalogBandId
                        : labelRosterData[0]?.id || null;
                    onOpenSyncDiscography(targetId);
                  }}
                  className="w-full sm:w-auto px-3.5 py-2 bg-zinc-950 hover:bg-zinc-900 border border-[#FF9900]/40 hover:border-[#FF9900] text-[#FF9900] font-mono font-bold text-[10px] uppercase tracking-wider rounded-lg inline-flex items-center justify-center gap-1.5 shrink-0 cursor-pointer transition-colors whitespace-nowrap"
                >
                  <RefreshCw className="w-3.5 h-3.5" /> Sync from Band Discography
                </button>
              )}
              {totalCatalogItems > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    const targetId =
                      selectedCatalogBandId || (labelRosterData[0]?.id ?? defaultGeneralBandId);
                    setSelectedCatalogBandId(targetId);
                    setIsReleaseFormExpanded(true);
                  }}
                  className="w-full sm:w-auto px-4 py-2 bg-[#FF9900] hover:bg-orange-400 text-black font-mono font-black text-[10px] uppercase tracking-wider rounded-lg inline-flex items-center justify-center gap-1.5 shrink-0 cursor-pointer transition-colors whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" /> Add Release
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {((selectedCatalogBandId === null || !effectiveBandId) && !isCompactWorkspaceMode) ? (
        // 1. All Active Catalog Assets View: Swipeable Vinyl Crate Carousel + 4-Metric Global Summary
        (() => {
          const allCarouselEntries: CarouselReleaseEntry[] = Object.entries(catalogReleases).flatMap(
            ([bandId, rels]) => {
              const band = labelRosterData.find((b) => b.id === bandId);
              const bandName =
                band?.name ||
                (bandId === defaultGeneralBandId ? labelName || 'LABEL CATALOG' : 'ROSTER ARTIST');
              const bandImprint = band?.imprint?.trim();
              const cleanRels = deduplicateCatalogReleases(rels || [], { bandName }).deduped;
              return cleanRels.map((rel: any, idx: number) => ({
                release: rel,
                bandId,
                bandName,
                imprint: rel.imprint || bandImprint,
                catalogNumber: formatCatalogNumber(
                  rel.catalogId || rel.catalog_id,
                  rel.imprint || bandImprint,
                  labelName,
                  idx + 1
                ),
                cover:
                  rel.coverImage ||
                  rel.cover_image ||
                  rel.cover_url ||
                  rel.coverUrl ||
                  band?.avatar_url ||
                  band?.avatar ||
                  '',
              }));
            }
          );

          const allApparelCards = Object.entries(catalogApparel).flatMap(([bandId, items]) => {
            const band = labelRosterData.find((b) => b.id === bandId);
            const bandName =
              band?.name ||
              (bandId === defaultGeneralBandId ? labelName || 'LABEL CATALOG' : 'ROSTER ARTIST');
            const bandImprint = band?.imprint?.trim();
            return (items || []).map((item: any, idx: number) => {
              const stock = Number(item?.warehouse_qty || 0);
              const catNum = formatCatalogNumber(
                item.sku || item.catalogId,
                bandImprint,
                labelName,
                allCarouselEntries.length + idx + 1
              );
              return {
                kind: 'apparel' as const,
                id: item.id,
                bandId,
                bandName,
                imprint: bandImprint,
                title: item.title || 'Apparel SKU',
                catalogNumber: catNum,
                cover: item.image || item.coverImage || band?.avatar_url || band?.avatar || '',
                stock,
                price: Number(item?.price || 0),
                releaseType: item.type || 'Merch',
              };
            });
          });

          const totalPhysicalUnits =
            allCarouselEntries.reduce((sum, entry) => {
              const rel = entry.release;
              const v = Number(rel?.formats?.vinyl?.warehouse_qty || 0);
              const c = Number(rel?.formats?.cd?.warehouse_qty || 0);
              const t = Number(rel?.formats?.cassette?.warehouse_qty || 0);
              return sum + v + c + t;
            }, 0) + allApparelCards.reduce((sum, item) => sum + item.stock, 0);

          return (
            <div className="space-y-5">
              {/* SWIPEABLE VINYL RECORD CAROUSEL + SELECTED RELEASE TELEMETRY */}
              {allCarouselEntries.length > 0 && (
                <VinylCrateCarousel
                  entries={allCarouselEntries}
                  labelName={labelName}
                  labelLogoUrl={userProfile?.label_avatar || ''}
                  viewMode={viewMode}
                  catalogApparel={catalogApparel}
                  storefrontSyncRecord={storefrontSyncRecord}
                  transactions={transactions}
                  onUpdateRelease={handleCarouselUpdateRelease}
                  onToggleStorefrontVisibility={handleToggleStorefrontVisibility}
                  onOpenFullEditor={handleOpenFullEditorFromCarousel}
                  selectedReleaseId={selectedCarouselReleaseId}
                  onSelectReleaseId={setSelectedCarouselReleaseId}
                />
              )}

              {/* GLOBAL CATALOG SUMMARY (4-METRIC GRID + SINGLE EMPTY-STATE CTA WHEN 0 ITEMS) */}
              <div className="bg-[#000000] border border-[#1A1A1A] w-full rounded-xl p-5 sm:p-6 flex flex-col items-center justify-center gap-4 text-center">
                {totalCatalogItems === 0 ? (
                  <>
                    <div className="w-11 h-11 rounded-full bg-[#1A1A1A]/30 border border-[#1A1A1A] flex items-center justify-center">
                      <Database className="w-5 h-5 text-[#FF9900]" />
                    </div>
                    <div>
                      <h2 className="text-base sm:text-lg font-black tracking-widest text-[#FF9900] uppercase font-mono">
                        GLOBAL CATALOG SUMMARY
                      </h2>
                      <p className="text-[11px] font-mono text-zinc-500 max-w-md mt-1">
                        Select a roster artist above or add your first release or merch SKU to initialize the vinyl crate.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        const targetId = labelRosterData[0]?.id ?? defaultGeneralBandId;
                        setSelectedCatalogBandId(targetId);
                        setIsReleaseFormExpanded(true);
                      }}
                      className="px-5 py-2.5 bg-[#FF9900] hover:bg-orange-400 text-black font-mono font-black text-[11px] uppercase tracking-wider rounded-xl inline-flex items-center gap-2 cursor-pointer transition-colors whitespace-nowrap"
                    >
                      <Plus className="w-4 h-4" /> Add Release / Merch SKU
                    </button>
                  </>
                ) : (
                  <div className="w-full flex items-center justify-between gap-2 border-b border-zinc-900 pb-3 text-left">
                    <h2 className="text-xs sm:text-sm font-black tracking-widest text-[#FF9900] uppercase font-mono">
                      GLOBAL CATALOG SUMMARY
                    </h2>
                    <span className="text-[10px] font-mono text-zinc-500 uppercase tabular-nums whitespace-nowrap">
                      {totalCatalogItems} active {totalCatalogItems === 1 ? 'SKU' : 'SKUs'}
                    </span>
                  </div>
                )}

                {/* Aggregated stats */}
                <div className="grid grid-cols-2 md:grid-cols-4 gap-3 w-full">
                  <div className="bg-[#000000] border border-[#1A1A1A] rounded-xl p-3.5 flex flex-col items-center">
                    <span className="text-[9.5px] font-mono text-zinc-500 uppercase mb-1 whitespace-nowrap">
                      TOTAL RELEASES
                    </span>
                    <span className="text-2xl font-black text-white font-mono tabular-nums">
                      {totalReleaseCount}
                    </span>
                  </div>
                  <div className="bg-[#000000] border border-[#1A1A1A] rounded-xl p-3.5 flex flex-col items-center">
                    <span className="text-[9.5px] font-mono text-zinc-500 uppercase mb-1 whitespace-nowrap">
                      APPAREL SKUs
                    </span>
                    <span className="text-2xl font-black text-white font-mono tabular-nums">
                      {totalApparelCount}
                    </span>
                  </div>
                  <div className="bg-[#000000] border border-[#1A1A1A] rounded-xl p-3.5 flex flex-col items-center">
                    <span className="text-[9.5px] font-mono text-zinc-500 uppercase mb-1 whitespace-nowrap">
                      ROSTER BANDS
                    </span>
                    <span className="text-2xl font-black text-white font-mono tabular-nums">
                      {labelRosterData.length}
                    </span>
                  </div>
                  <div className="bg-[#000000] border border-[#1A1A1A] rounded-xl p-3.5 flex flex-col items-center">
                    <span className="text-[9.5px] font-mono text-zinc-500 uppercase mb-1 whitespace-nowrap">
                      TOTAL UNITS
                    </span>
                    <span className="text-2xl font-black text-[#00FFCC] font-mono tabular-nums">
                      {totalPhysicalUnits.toLocaleString()}
                    </span>
                  </div>
                </div>
              </div>

              {/* APPAREL MERCH SKUS (IF ANY EXIST) */}
              {allApparelCards.length > 0 && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between px-1">
                    <h3 className="text-[11px] font-mono font-black uppercase tracking-widest text-zinc-400">
                      Merch &amp; Apparel SKUs ({allApparelCards.length})
                    </h3>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {allApparelCards.map((card, cIdx) => (
                      <button
                        key={`apparel-card-${card.id || cIdx}`}
                        type="button"
                        onClick={() => {
                          setSelectedCatalogBandId(card.bandId);
                          setIsPhysicalInventoryExpanded(true);
                        }}
                        className="w-full bg-[#000000] border border-zinc-800 hover:border-[#FF9900]/70 rounded-xl p-3.5 flex items-center gap-3.5 text-left transition-colors cursor-pointer"
                      >
                        <div className="w-14 h-14 rounded-lg bg-zinc-950 border border-zinc-800 overflow-hidden shrink-0 flex items-center justify-center">
                          {card.cover ? (
                            <img
                              src={card.cover}
                              alt={card.title}
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <ShoppingBag className="w-5 h-5 text-[#FF9900]/70" />
                          )}
                        </div>
                        <div className="min-w-0 flex-1 font-mono">
                          <div className="text-xs font-black text-white uppercase truncate">
                            {card.title}
                          </div>
                          <div className="text-[10px] text-zinc-500 truncate mt-0.5">
                            {card.bandName} · {card.releaseType} · {formatCurrency(card.price, catalogCurrency)}
                          </div>
                        </div>
                        <span className="text-[10px] font-mono font-black text-[#FF9900] tabular-nums whitespace-nowrap shrink-0">
                          {card.stock.toLocaleString()} units
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          );
        })()
      ) : (
        // 2. High-Density Deep-Dive Full-Width Interface
        (() => {
          const activeBand =
            labelRosterData.find(b => b.id === effectiveBandId) ||
            (effectiveBandId === defaultGeneralBandId
              ? { id: defaultGeneralBandId, name: 'LABEL CATALOG (GENERAL)', avatar: '' }
              : null);
          const rawReleases = catalogReleases[effectiveBandId || ''] || [];
          const releases = deduplicateCatalogReleases(rawReleases, {
            bandName: activeBand?.name,
          }).deduped;
          const apparel = catalogApparel[effectiveBandId || ''] || [];
          if (!activeBand) return <div className="text-zinc-500 font-mono text-center p-8">No Catalog Data Available</div>;

          const selectedPlayerRelease =
            releases.find(r => r.id === selectedPlayerReleaseId) ||
            releases.find(r => {
              const rTracks = (r.digital && r.digital.length > 0) ? r.digital : (r.tracks || []);
              return rTracks.some((t: any) => t.id === activePlaybackTrackId);
            }) ||
            releases[0] ||
            null;
          const allDigitalTracks = selectedPlayerRelease
            ? ((selectedPlayerRelease.digital && selectedPlayerRelease.digital.length > 0)
                ? selectedPlayerRelease.digital
                : (selectedPlayerRelease.tracks || [])
              ).map((t: any, tIdx: number) => ({
                ...t,
                id: t.id || `rel_${selectedPlayerRelease.id}_trk_${tIdx}`,
                releaseTitle: selectedPlayerRelease.title,
                releaseId: selectedPlayerRelease.id,
                coverColor: selectedPlayerRelease.coverColor,
                coverImage:
                  selectedPlayerRelease.coverImage ||
                  selectedPlayerRelease.cover_image ||
                  selectedPlayerRelease.cover_url ||
                  selectedPlayerRelease.coverUrl
              }))
            : [];
          const activeTrackObj = allDigitalTracks.find(t => t && t.id === activePlaybackTrackId) || allDigitalTracks.filter(Boolean)[0];

          return (
            <div className={`w-full animate-fade-in ${isCompactWorkspaceMode ? 'space-y-4 pb-0' : 'space-y-6 pb-12'}`}>
              {/* Deep-Dive Header */}
              {!isCompactWorkspaceMode && (
                <div className="flex flex-col sm:flex-row sm:items-center justify-between border-b border-[#1A1A1A] pb-4 gap-4">
                  <div className="flex items-center gap-3">
                    <div>
                      <h2 className="text-base font-black font-mono text-[#FF9900] uppercase tracking-wider">{activeBand.name}</h2>
                      <p className="text-[9px] font-mono text-zinc-500 uppercase">Interactive Master Multi-Format Command Platform</p>
                    </div>
                  </div>
                  {activeBand.id !== defaultGeneralBandId && onOpenSyncDiscography && (
                    <button
                      type="button"
                      onClick={() => onOpenSyncDiscography(activeBand.id)}
                      className="px-3 py-1.5 bg-zinc-950 hover:bg-zinc-900 border border-[#FF9900]/40 hover:border-[#FF9900] text-[#FF9900] font-mono font-bold text-[10px] uppercase tracking-wider rounded-lg inline-flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap shrink-0"
                    >
                      <RefreshCw className="w-3.5 h-3.5" /> Sync from Band Discography
                    </button>
                  )}
                </div>
              )}

              {/* SECTION 1: ADD / EDIT DISCOGRAPHY RELEASE (ABOVE DIGITAL MUSIC PLAYER) */}
              <DiscographyReleaseForm
                isReleaseFormExpanded={isReleaseFormExpanded}
                setIsReleaseFormExpanded={setIsReleaseFormExpanded}
                editingFullReleaseId={editingFullReleaseId}
                handleCancelReleaseEdit={handleCancelReleaseEdit}
                newReleaseTitle={newReleaseTitle}
                setNewReleaseTitle={setNewReleaseTitle}
                newReleaseTracks={newReleaseTracks}
                setNewReleaseTracks={setNewReleaseTracks}
                ingestedWavTracks={ingestedWavTracks}
                setIngestedWavTracks={setIngestedWavTracks}
                wavUploadLogs={wavUploadLogs}
                setWavUploadLogs={setWavUploadLogs}
                syncWavsToTracklist={syncWavsToTracklist}
                handleWavDragOver={handleWavDragOver}
                handleWavDragLeave={handleWavDragLeave}
                handleWavDrop={handleWavDrop}
                handleWavFilesChange={handleWavFilesChange}
                isWavBatchUploading={isWavBatchUploading}
                wavBatchProgress={wavBatchProgress}
                currentIngestingFileName={currentIngestingFileName}
                isWavDragging={isWavDragging}
                retryTrackUpload={retryTrackUpload}
                newReleaseCoverImage={newReleaseCoverImage}
                setNewReleaseCoverImage={setNewReleaseCoverImage}
                uploadArtworkToVault={uploadArtworkToVault}
                showLocalToast={showLocalToast}
                newReleaseDate={newReleaseDate}
                setNewReleaseDate={setNewReleaseDate}
                newReleaseFormatType={newReleaseFormatType}
                setNewReleaseFormatType={setNewReleaseFormatType}
                newReleaseGenre={newReleaseGenre}
                setNewReleaseGenre={setNewReleaseGenre}
                newReleaseCatalogId={newReleaseCatalogId}
                setNewReleaseCatalogId={setNewReleaseCatalogId}
                newReleaseLabel={newReleaseLabel}
                setNewReleaseLabel={setNewReleaseLabel}
                newReleaseVinylQty={newReleaseVinylQty}
                setNewReleaseVinylQty={setNewReleaseVinylQty}
                newReleaseCdQty={newReleaseCdQty}
                setNewReleaseCdQty={setNewReleaseCdQty}
                newReleaseCassetteQty={newReleaseCassetteQty}
                setNewReleaseCassetteQty={setNewReleaseCassetteQty}
                newReleaseColor={newReleaseColor}
                setNewReleaseColor={setNewReleaseColor}
                newReleaseUpc={newReleaseUpc}
                setNewReleaseUpc={setNewReleaseUpc}
                newReleaseSpotifyUrl={newReleaseSpotifyUrl}
                setNewReleaseSpotifyUrl={setNewReleaseSpotifyUrl}
                newReleaseAppleMusicUrl={newReleaseAppleMusicUrl}
                setNewReleaseAppleMusicUrl={setNewReleaseAppleMusicUrl}
                newReleaseBandcampUrl={newReleaseBandcampUrl}
                setNewReleaseBandcampUrl={setNewReleaseBandcampUrl}
                isSavingRelease={isSavingRelease}
                handleAddFullReleaseSubmit={handleAddFullReleaseSubmit}
                selectedCatalogBandId={selectedCatalogBandId || effectiveBandId || ''}
                newReleaseVariants={newReleaseVariants}
                setNewReleaseVariants={setNewReleaseVariants}
                activeCurrency={catalogCurrency}
                primaryBandName={
                  labelRosterData.find(b => b.id === (selectedCatalogBandId || effectiveBandId))?.name ||
                  activeBand?.name ||
                  ''
                }
                newReleaseSplitShares={newReleaseSplitShares}
                setNewReleaseSplitShares={setNewReleaseSplitShares}
              />

              {/* BAND-FILTERED SWIPEABLE VINYL CRATE CAROUSEL */}
              {releases.length > 0 && (
                <VinylCrateCarousel
                  entries={releases.map((rel: any, idx: number) => ({
                    release: rel,
                    bandId: activeBand.id,
                    bandName: activeBand.name,
                    imprint: rel.imprint || (activeBand as any)?.imprint,
                    catalogNumber: formatCatalogNumber(
                      rel.catalogId || rel.catalog_id,
                      rel.imprint || (activeBand as any)?.imprint,
                      labelName,
                      idx + 1
                    ),
                    cover:
                      rel.coverImage ||
                      rel.cover_image ||
                      rel.cover_url ||
                      rel.coverUrl ||
                      (activeBand as any)?.avatar_url ||
                      activeBand.avatar ||
                      '',
                  }))}
                  labelName={labelName}
                  labelLogoUrl={userProfile?.label_avatar || ''}
                  viewMode={viewMode}
                  catalogApparel={catalogApparel}
                  storefrontSyncRecord={storefrontSyncRecord}
                  transactions={transactions}
                  onUpdateRelease={handleCarouselUpdateRelease}
                  onToggleStorefrontVisibility={handleToggleStorefrontVisibility}
                  onOpenFullEditor={handleOpenFullEditorFromCarousel}
                  selectedReleaseId={selectedCarouselReleaseId}
                  onSelectReleaseId={setSelectedCarouselReleaseId}
                />
              )}

              {/* SECTION 2: DIGITAL MUSIC PLAYER & UPLOAD HUB */}
              <div className="space-y-6 w-full">
                {/* 2A. DIGITAL MUSIC PLAYER DECK */}
                <div className="bg-zinc-950 border border-[#8b1a1a] shadow-[0_0_20px_rgba(139,26,26,0.1)] rounded-2xl p-4 space-y-4">
                  <div className="flex items-center justify-between border-b border-zinc-900 pb-2">
                    <div className="flex items-center gap-2">
                      <Radio className="w-4 h-4 text-[#FF9900] animate-pulse" />
                      <h3 className="text-xs font-mono font-black text-zinc-100 uppercase tracking-widest">Digital Music Player</h3>
                    </div>
                    {/* Album Switcher & Edit Release Button */}
                    <div className="flex items-center gap-2">
                      {releases.length > 0 && (
                        <div className="flex items-center gap-1.5">
                          <span className="text-[8px] font-mono text-zinc-500 uppercase tracking-widest font-black">ALBUM:</span>
                          <select
                            className="bg-black border border-zinc-800 text-[#FF9900] text-[9px] font-mono font-bold uppercase rounded-lg px-2 py-1 focus:outline-none cursor-pointer max-w-[160px] truncate"
                            onChange={(e) => {
                              const relId = e.target.value;
                              setSelectedPlayerReleaseId(relId);
                              const rel = releases.find(r => r.id === relId);
                              const relTracks = rel ? (rel.digital && rel.digital.length > 0 ? rel.digital : (rel.tracks || [])) : [];
                              if (rel && relTracks.length > 0) {
                                setActivePlaybackTrackId(relTracks[0].id || `rel_${rel.id}_trk_0`);
                                setIsPlaying(true);
                                showLocalToast(`SWITCHED TO: ${rel.title}`);
                              } else if (rel) {
                                setActivePlaybackTrackId(null);
                                setIsPlaying(false);
                                setPlaybackProgress(0);
                                showLocalToast(`SELECTED: ${rel.title}`);
                              }
                            }}
                            value={selectedPlayerRelease?.id || ""}
                          >
                            {releases.map((r, rIdx) => (
                              <option key={r.id ? `r-${r.id}-${rIdx}` : `r-${rIdx}`} value={r.id}>{r.title.toUpperCase()}</option>
                            ))}
                          </select>
                        </div>
                      )}
                      
                      {/* Quick Edit Current Release Button */}
                      {selectedPlayerRelease && (
                        <button
                          type="button"
                          onClick={() => handleLoadReleaseIntoForm(selectedPlayerRelease)}
                          className="text-[8.5px] font-mono font-bold text-amber-400 bg-amber-950/40 hover:bg-amber-900/60 border border-amber-800/50 hover:border-amber-500 px-2.5 py-1 rounded-lg uppercase flex items-center gap-1 transition-all cursor-pointer shadow-sm"
                          title="Open this release in the Editor Form above"
                        >
                          <Edit className="w-2.5 h-2.5" />
                          <span>Edit Details</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {/* SKEUOMORPHIC FULL-WIDTH PLAYER GRID */}
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
                    {/* OFFICIAL ALBUM COVER ART SHOWCASE - EXTRA LARGE */}
                    <div className="lg:col-span-5 flex justify-center py-2">
                      <div className="relative w-64 h-64 sm:w-80 sm:h-80 md:w-96 md:h-96 lg:w-full max-w-[420px] aspect-square rounded-2xl overflow-hidden bg-zinc-950 border border-zinc-800 shadow-2xl flex items-center justify-center group transition-all">
                        {/* Glow Behind */}
                        <div 
                          className="absolute inset-0 bg-[#FF9900]/15 rounded-2xl blur-2xl transition-opacity duration-500" 
                          style={{ opacity: isPlaying ? 0.85 : 0.2 }} 
                        />
                        
                        {activeTrackObj?.coverImage || activeTrackObj?.coverUrl || activeBand.avatar ? (
                          <img 
                            src={activeTrackObj?.coverImage || activeTrackObj?.coverUrl || activeBand.avatar} 
                            alt={activeTrackObj?.releaseTitle || activeBand.name} 
                            className="w-full h-full object-cover transition-transform duration-700 group-hover:scale-105"
                            referrerPolicy="no-referrer"
                          />
                        ) : (
                          <div className="flex flex-col items-center justify-center p-4 text-center">
                            <Disc className="w-16 h-16 text-[#FF9900] mb-2 opacity-80 animate-spin-slow" />
                            <span className="text-xs font-mono font-bold text-zinc-300 uppercase">OFFICIAL COVER ART</span>
                          </div>
                        )}

                        {/* Subtle Edge Vignette */}
                        <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-transparent opacity-40 pointer-events-none" />
                      </div>
                    </div>

                    {/* METADATA, VISUALIZER & CONTROLS */}
                    <div className="lg:col-span-7 flex flex-col items-center text-center space-y-3">
                      {/* Meta info */}
                      <div className="space-y-1.5 w-full flex flex-col items-center">
                        <div className="flex items-center gap-2 justify-center w-full">
                          <span className={`px-2.5 py-0.5 rounded-full text-[8px] font-mono uppercase font-black tracking-widest flex items-center gap-1.5 ${isPlaying ? 'bg-[#FF9900]/10 text-[#FF9900] border border-[#FF9900]/20 animate-pulse' : 'bg-zinc-900 text-zinc-500 border border-zinc-850'}`}>
                            <span className={`w-1.5 h-1.5 rounded-full ${isPlaying ? 'bg-[#FF9900] animate-ping' : 'bg-zinc-600'}`} />
                            {isPlaying ? 'NOW STREAMING' : 'PLAYER IDLE'}
                          </span>
                        </div>

                        {/* Song Title Container */}
                        <div className="w-full h-8 flex items-center justify-center bg-black/40 px-3 rounded-lg border border-zinc-900 max-w-md mx-auto">
                          <span className="font-mono font-black text-xs uppercase tracking-wider text-[#FF9900] text-center truncate">
                            {activeTrackObj ? activeTrackObj.title : "EMPTY DECK STREAM"}
                          </span>
                        </div>

                        <div className="flex items-center justify-center gap-2 text-[9px] font-mono text-zinc-555 w-full text-center flex-wrap">
                          <span>ALBUM: <span className="text-zinc-400 font-bold uppercase">{activeTrackObj?.releaseTitle || selectedPlayerRelease?.title || 'N/A'}</span></span>
                          <span>•</span>
                          <span>ISRC: <span className="text-zinc-400 font-bold uppercase">{activeTrackObj?.isrc || 'N/A'}</span></span>
                        </div>
                      </div>

                      {/* Equalizer bars */}
                      <div className="h-4 flex items-end justify-center gap-0.5 overflow-hidden border-b border-zinc-900/40 pb-0.5 w-full max-w-sm mx-auto">
                        {Array.from({ length: 32 }).map((_, idx) => (
                          <div
                            key={`equalizer-bar-${idx}`}
                            className={`flex-1 rounded-t-sm transition-all duration-300 ${isPlaying ? 'bg-[#FF9900]' : 'bg-zinc-800/40'}`}
                            style={{ height: `${isPlaying ? Math.floor(15 + Math.random() * 85) : 10}%` }}
                          />
                        ))}
                      </div>

                      {/* Track length progress bar */}
                      <div className="space-y-1 w-full max-w-md mx-auto">
                        <div className="flex items-center justify-between text-[9px] font-mono text-zinc-500 font-bold">
                          {(() => {
                            const durStr = activeTrackObj?.duration || getRunningTime(activeTrackObj);
                            const parts = durStr.split(':');
                            const totalSec = parts.length === 2 ? parseInt(parts[0], 10) * 60 + parseInt(parts[1], 10) : 210;
                            const curSec = Math.floor((playbackProgress / 100) * totalSec);
                            const curMins = Math.floor(curSec / 60);
                            const curSecs = (curSec % 60).toString().padStart(2, '0');
                            return <span>{curMins}:{curSecs}</span>;
                          })()}

                          <span>{activeTrackObj?.duration || getRunningTime(activeTrackObj)}</span>
                        </div>
                        <div 
                          className="h-1 bg-black rounded-full overflow-hidden cursor-pointer border border-zinc-900/60 relative"
                          onClick={(e) => {
                            const rect = e.currentTarget.getBoundingClientRect();
                            const clickX = e.clientX - rect.left;
                            const percent = Math.round((clickX / rect.width) * 100);
                            const clamped = Math.min(100, Math.max(0, percent));
                            setPlaybackProgress(clamped);
                            universalAudioPlayer.seek(clamped);
                          }}
                        >
                          <div 
                            className="h-full bg-gradient-to-r from-[#FF9900] to-amber-500 rounded-full transition-all duration-300" 
                            style={{ width: `${playbackProgress}%` }} 
                          />
                        </div>
                      </div>

                      {/* Centered Controls & Volume */}
                      <div className="flex flex-col items-center justify-center gap-2 pt-1 w-full">
                        {/* Enlarged audio control buttons */}
                        <div className="flex items-center justify-center gap-3">
                          <button 
                            type="button"
                            onClick={() => {
                              const trackIds = allDigitalTracks.map(t => t.id);
                              if (trackIds.length > 0) {
                                const currIdx = trackIds.indexOf(activePlaybackTrackId || '');
                                const prevIdx = currIdx > 0 ? currIdx - 1 : trackIds.length - 1;
                                setActivePlaybackTrackId(trackIds[prevIdx]);
                                setIsPlaying(true);
                              }
                            }}
                            className="p-2.5 bg-zinc-900 hover:bg-zinc-800 border border-zinc-850 hover:border-zinc-700 text-zinc-400 hover:text-white rounded-lg transition-all active:scale-90 cursor-pointer"
                            title="Previous Track"
                          >
                            <SkipBack className="w-5 h-5" />
                          </button>

                          <button 
                            type="button"
                            onClick={() => {
                              if (isPlaying) {
                                setIsPlaying(false);
                                universalAudioPlayer.pause();
                              } else {
                                const targetTrack = activeTrackObj || allDigitalTracks[0];
                                if (targetTrack) {
                                  setActivePlaybackTrackId(targetTrack.id);
                                }
                                setIsPlaying(true);
                              }
                            }} 
                            className="p-3.5 bg-[#FF9900]/10 hover:bg-[#FF9900] border border-[#FF9900]/45 hover:border-[#FF9900] text-[#FF9900] hover:text-black rounded-full transition-all active:scale-95 flex items-center justify-center shadow-md cursor-pointer"
                            title={isPlaying ? "Pause Stream" : "Play Stream"}
                          >
                            {isPlaying ? <Pause className="w-5 h-5" /> : <Play className="w-5 h-5 ml-0.5" />}
                          </button>

                          <button 
                            type="button"
                            onClick={() => { 
                              setIsPlaying(false); 
                              setPlaybackProgress(0); 
                              universalAudioPlayer.stop();
                            }} 
                            className="p-2.5 bg-zinc-900 hover:bg-zinc-800 border border-zinc-850 hover:border-zinc-700 text-zinc-400 hover:text-white rounded-lg transition-all active:scale-90 cursor-pointer"
                            title="Stop Stream"
                          >
                            <Square className="w-5 h-5" />
                          </button>

                          <button 
                            type="button"
                            onClick={() => {
                              const trackIds = allDigitalTracks.map(t => t.id);
                              if (trackIds.length > 0) {
                                const currIdx = trackIds.indexOf(activePlaybackTrackId || '');
                                const nextIdx = (currIdx + 1) % trackIds.length;
                                setActivePlaybackTrackId(trackIds[nextIdx]);
                                setIsPlaying(true);
                              }
                            }}
                            className="p-2.5 bg-zinc-900 hover:bg-zinc-800 border border-zinc-850 hover:border-zinc-700 text-zinc-400 hover:text-white rounded-lg transition-all active:scale-90 cursor-pointer"
                            title="Next Track"
                          >
                            <SkipForward className="w-5 h-5" />
                          </button>
                        </div>

                        {/* Volume controls */}
                        <div className="flex items-center justify-center gap-2 px-3 py-1 bg-black border border-zinc-900 rounded-lg w-40">
                          <Volume2 className="w-3.5 h-3.5 text-zinc-555" />
                          <input 
                            type="range" 
                            min="0" 
                            max="1" 
                            step="0.05" 
                            value={audioVolume} 
                            onChange={(e) => {
                              const val = Number(e.target.value);
                              setAudioVolume(val);
                              universalAudioPlayer.setVolume(val);
                            }} 
                            className="w-20 accent-[#FF9900] h-1 bg-zinc-850 rounded-lg appearance-none cursor-pointer" 
                          />
                          <span className="text-[9px] text-zinc-400 font-mono w-6 text-right">{Math.round(audioVolume * 100)}%</span>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* FULLY DETAILED TRACK LIST STRICTLY FOR SELECTED ALBUM */}
                  <div className="border-t border-zinc-900 pt-3">
                    <div className="space-y-1.5 max-h-60 overflow-y-auto pr-1">
                      {allDigitalTracks.length === 0 ? (
                        <div className="text-center py-4 text-[10px] font-mono text-zinc-500 uppercase">
                          No tracks uploaded for {selectedPlayerRelease?.title || 'this release'} yet.
                        </div>
                      ) : (
                        allDigitalTracks.map((track: any, idx: number) => {
                          const isCurrent = track.id === activePlaybackTrackId;
                          const trackDuration = track.duration || getRunningTime(track);
                          return (
                            <div 
                              key={`rel-${selectedPlayerRelease?.id || 'album'}-track-${track.id || idx}-${idx}`} 
                              onClick={() => {
                                setActivePlaybackTrackId(track.id);
                                setIsPlaying(true);
                              }}
                              className={`flex items-center justify-between p-2 rounded-lg border transition-all cursor-pointer ${isCurrent ? 'bg-[#FF9900]/10 border-red-600 text-white shadow-[0_0_15px_rgba(220,38,38,0.15)]' : 'bg-black/40 border-zinc-900 hover:border-zinc-800 text-zinc-400 hover:text-zinc-200 hover:bg-zinc-950/40'}`}
                            >
                              <div className="flex items-center gap-3 min-w-0">
                                <span className={`w-5 h-5 rounded-full flex items-center justify-center font-mono text-[9px] font-bold shrink-0 ${isCurrent ? 'bg-[#FF9900] text-black' : 'bg-zinc-900 border border-zinc-800 text-zinc-500'}`}>
                                  {isCurrent && isPlaying ? <Pause className="w-2.5 h-2.5" /> : <Play className="w-2.5 h-2.5" />}
                                </span>
                                <div className="min-w-0 flex flex-col sm:flex-row sm:items-center gap-0.5 sm:gap-3">
                                  <span className={`text-[11px] font-mono font-bold uppercase tracking-wider truncate ${isCurrent ? 'text-white' : 'text-zinc-300'}`}>{track.title}</span>
                                  <span className="text-[9px] text-zinc-500 font-mono uppercase truncate">{track.releaseTitle || selectedPlayerRelease?.title}</span>
                                </div>
                              </div>
                              <span className="text-[10px] font-mono font-medium text-zinc-400 shrink-0 ml-2">{trackDuration}</span>
                            </div>
                          );
                        })
                      )}
                    </div>
                  </div>
                </div>
              </div>

              {/* SECTION 3: PHYSICAL RELEASE INVENTORY (UNDER DIGITAL MUSIC PLAYER, COLLAPSED BY DEFAULT) */}
              <div className={`space-y-4 w-full ${isCompactWorkspaceMode ? 'mt-4' : 'mt-6'} bg-zinc-950/60 p-5 rounded-2xl border border-[#FF9900]/20 shadow-[0_0_15px_rgba(255,153,0,0.05)] transition-all`}>
                <div 
                  onClick={() => setIsPhysicalInventoryExpanded(!isPhysicalInventoryExpanded)}
                  className="flex items-center justify-between cursor-pointer group select-none"
                >
                  <div className="flex items-center gap-2.5 flex-1 justify-center text-center">
                    <Database className="w-4.5 h-4.5 text-[#FF9900] group-hover:scale-110 transition-transform" />
                    <div>
                      <h3 className="text-xs sm:text-sm font-mono font-black text-zinc-100 uppercase tracking-widest flex items-center gap-2">
                        <span>Physical Release Inventory</span>
                        <span className="text-[9px] font-mono text-zinc-400 font-bold bg-zinc-900 px-2 py-0.5 rounded border border-zinc-800">
                          {releases.length} {releases.length === 1 ? 'RECORD' : 'RECORDS'}
                        </span>
                      </h3>
                    </div>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    <span className="hidden sm:inline-block text-[9px] font-mono text-zinc-500 uppercase tracking-wider">CD / VINYL / CASSETTES ARCHIVE</span>
                    <span className="text-[9px] font-mono text-[#FF9900] uppercase font-black tracking-wider bg-zinc-900/90 px-2.5 py-1 rounded-lg border border-[#FF9900]/30 group-hover:border-[#FF9900] transition-colors flex items-center gap-1">
                      {isPhysicalInventoryExpanded ? 'Collapse [-]' : 'Expand [+]'}
                    </span>
                  </div>
                </div>

                {isPhysicalInventoryExpanded && (
                  <div className="pt-3 border-t border-zinc-900 animate-fade-in space-y-4">
                    {releases.length === 0 ? (
                  <div className="bg-zinc-950 border border-zinc-900 rounded-2xl p-10 text-center text-zinc-600 font-mono text-sm">
                    NO COVERSHEET ITEMS IN PHYSICAL RECORD
                  </div>
                ) : (
                  <div className="space-y-6 w-full">
                    <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                      {['All', ...RELEASE_TYPES].map((typeOpt) => {
                        const isActive = releaseTypeFilter === typeOpt;
                        const count =
                          typeOpt === 'All'
                            ? releases.length
                            : releases.filter(
                                (r) => String(r.type || 'Album').toLowerCase() === typeOpt.toLowerCase()
                              ).length;
                        if (typeOpt !== 'All' && count === 0 && !isActive) return null;
                        return (
                          <button
                            key={typeOpt}
                            type="button"
                            onClick={() => setReleaseTypeFilter(typeOpt)}
                            className={`px-2.5 py-1 rounded-md text-[9.5px] font-mono font-bold uppercase tracking-wider border whitespace-nowrap transition-colors cursor-pointer ${
                              isActive
                                ? typeOpt === 'Split'
                                  ? 'bg-purple-950/70 text-purple-200 border-purple-500/50'
                                  : 'bg-[#FF9900]/15 text-[#FF9900] border-[#FF9900]/45'
                                : 'bg-zinc-950 text-zinc-400 border-zinc-800 hover:border-zinc-700 hover:text-zinc-200'
                            }`}
                          >
                            {typeOpt} ({count})
                          </button>
                        );
                      })}
                    </div>
                    {releases
                      .filter(
                        (r) =>
                          releaseTypeFilter === 'All' ||
                          String(r.type || 'Album').toLowerCase() === releaseTypeFilter.toLowerCase()
                      )
                      .map((release, idx) => {
                      const isEditingThis = editingReleaseId === release.id;
                      const vinylVariants = release.formats?.vinyl?.variants || [{ id: 'v1', name: 'Standard Black Wax', qty: release.formats?.vinyl?.warehouse_qty ?? release.formats?.vinyl?.stock ?? 0 }];
                      const vinylStock = vinylVariants.reduce((sum, v) => sum + Number(v.qty ?? 0), 0);
                      const cdStock = release.formats?.cd?.warehouse_qty ?? release.formats?.cd?.stock ?? 0;
                      const cassetteStock = release.formats?.cassette?.warehouse_qty ?? release.formats?.cassette?.stock ?? 0;
                      const physicalShelfId = release.formats?.vinyl?.shelf_id || `A${release.id.replace(/\D/g, '').substring(0,2) || '24'}`;
                      return (
                        <div 
                          key={`rel-card-${release.id || 'r'}-${idx}`} 
                          id={`release-${release.id}`}
                          className={`p-4 shadow-xl w-full transition-all space-y-3 rounded-xl border ${
                            props.highlightItemId === release.id 
                              ? 'border-amber-400 bg-amber-950/20 shadow-[0_0_25px_rgba(255,153,0,0.5)] border-2 animate-pulse scale-[1.01]' 
                              : 'bg-zinc-950 border-zinc-900 hover:border-[#FF9900]/40'
                          }`}
                        >
                          {isEditingThis ? (
                            <div className="space-y-4">
                              <div className="flex items-center justify-between border-b border-zinc-900 pb-2">
                                <span className="text-xs font-mono font-bold text-zinc-400">EDIT HARD COPY LABELS</span>
                                <span className="text-[10px] font-mono text-zinc-650">CATALOG NO: {release.catalogId}</span>
                              </div>
                              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                <div className="space-y-1">
                                  <label className="text-[10px] font-mono text-zinc-500 uppercase font-black">Release Title</label>
                                  <input 
                                    type="text" 
                                    value={editReleaseTitle} 
                                    onChange={e => setEditReleaseTitle(e.target.value)} 
                                    className="bg-black border border-zinc-800 text-sm font-mono text-white px-3 py-2.5 rounded-lg w-full focus:outline-none focus:border-[#FF9900]" 
                                    placeholder="Title" 
                                  />
                                </div>
                                  <div className="space-y-1">
                                    <label className="text-[10px] font-mono text-zinc-500 uppercase font-black">Catalog ID</label>
                                    <input 
                                      type="text" 
                                      value={editReleaseCatalogId} 
                                      onChange={e => setEditReleaseCatalogId(e.target.value)} 
                                      className="bg-black border border-zinc-800 text-sm font-mono text-white px-3 py-2.5 rounded-lg w-full focus:outline-none focus:border-[#FF9900]" 
                                      placeholder="Catalog ID" 
                                    />
                                  </div>
                                  <div className="space-y-1 md:col-span-2">
                                    <label className="text-[10px] font-mono text-zinc-500 uppercase font-black">Release Format Type</label>
                                    <select
                                      value={editReleaseFormatType}
                                      onChange={e => setEditReleaseFormatType(e.target.value as any)}
                                      className="bg-black border border-zinc-800 text-sm font-mono text-white px-3 py-2.5 rounded-lg w-full focus:outline-none focus:border-[#FF9900]"
                                    >
                                      {RELEASE_TYPES.map((rt) => (
                                        <option key={rt} value={rt}>{rt.toUpperCase()}</option>
                                      ))}
                                    </select>
                                  </div>
                                </div>
                              <div className="grid grid-cols-3 gap-4">
                                <div className="space-y-1">
                                  <label className="text-[10px] font-mono text-zinc-500 uppercase font-black text-center block">Vinyl Qty</label>
                                  <div className="flex items-center bg-black border border-zinc-800 p-2.5 rounded-lg font-mono text-sm">
                                    <span className="text-zinc-500 mr-2">V:</span>
                                    <input type="number" value={editReleaseVinylQty} onChange={e => setEditReleaseVinylQty(Number(e.target.value))} className="bg-transparent w-full focus:outline-none text-white text-center" />
                                  </div>
                                </div>
                                <div className="space-y-1">
                                  <label className="text-[10px] font-mono text-zinc-500 uppercase font-black text-center block">CD Qty</label>
                                  <div className="flex items-center bg-black border border-zinc-800 p-2.5 rounded-lg font-mono text-sm">
                                    <span className="text-zinc-500 mr-2">CD:</span>
                                    <input type="number" value={editReleaseCdQty} onChange={e => setEditReleaseCdQty(Number(e.target.value))} className="bg-transparent w-full focus:outline-none text-white text-center" />
                                  </div>
                                </div>
                                <div className="space-y-1">
                                  <label className="text-[10px] font-mono text-zinc-500 uppercase font-black text-center block">Cassette Qty</label>
                                  <div className="flex items-center bg-black border border-zinc-800 p-2.5 rounded-lg font-mono text-sm">
                                    <span className="text-zinc-500 mr-2">C:</span>
                                    <input type="number" value={editReleaseCassetteQty} onChange={e => setEditReleaseCassetteQty(Number(e.target.value))} className="bg-transparent w-full focus:outline-none text-white text-center" />
                                  </div>
                                </div>
                              </div>
                              <div className="flex gap-3 pt-2">
                                <button
                                  type="button"
                                  onClick={() => {
                                    const bandKey = selectedCatalogBandId || effectiveBandId || defaultGeneralBandId;
                                    const existingFormats = release.formats || {};
                                    const existingVinylVariants = existingFormats.vinyl?.variants;
                                    const updatedRelease = {
                                      ...release,
                                      title: editReleaseTitle,
                                      catalogId: editReleaseCatalogId,
                                      type: editReleaseFormatType,
                                      formats: {
                                        ...existingFormats,
                                        vinyl: {
                                          ...(existingFormats.vinyl || {}),
                                          warehouse_qty: editReleaseVinylQty,
                                          ...(Array.isArray(existingVinylVariants) ? { variants: existingVinylVariants } : {}),
                                        },
                                        cd: {
                                          ...(existingFormats.cd || {}),
                                          warehouse_qty: editReleaseCdQty,
                                        },
                                        cassette: {
                                          ...(existingFormats.cassette || {}),
                                          warehouse_qty: editReleaseCassetteQty,
                                        },
                                      },
                                    };
                                    setCatalogReleases(prev => {
                                      const next = {
                                        ...prev,
                                        [bandKey]: (prev[bandKey] || []).map(r => r.id === release.id ? updatedRelease : r)
                                      };
                                      labelCatalogStore.setItem(catalogReleasesStorageKey, JSON.stringify(next));
                                      return next;
                                    });
                                    upsertReleaseToDatabase(updatedRelease as any, bandKey);
                                    setEditingReleaseId(null);
                                    showLocalToast(`UPDATED HARD COPY LABELS FOR: ${editReleaseTitle}`);
                                  }}
                                  className="flex-1 py-3 bg-[#FF9900] hover:bg-white text-black font-mono font-black text-xs rounded-xl uppercase tracking-wider active:scale-95 transition-all shadow"
                                >
                                  SAVE CHANGES
                                </button>
                                <button 
                                  type="button"
                                  onClick={() => setEditingReleaseId(null)} 
                                  className="px-6 py-3 bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-xs font-mono uppercase rounded-xl text-zinc-400 hover:text-white transition-all"
                                >
                                  CANCEL
                                </button>
                              </div>
                            </div>
                          ) : (
                            <div className="space-y-4">
                              {/* Release Header Bar */}
                              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 border-b border-zinc-900 pb-2.5">
                                <div className="flex items-center justify-center text-center gap-2 flex-wrap flex-1">
                                  <span className="text-base font-black text-zinc-100 font-mono uppercase tracking-wide">{release.title}</span>
                                  <span
                                    className={`px-2 py-0.5 rounded border text-[9px] font-mono uppercase font-black tracking-widest leading-none whitespace-nowrap ${
                                      String(release.type || '').toLowerCase() === 'split'
                                        ? 'bg-purple-950/70 text-purple-200 border-purple-500/45'
                                        : 'bg-black text-[#FF9900] border-zinc-800'
                                    }`}
                                  >
                                    {release.type || "Album"}
                                  </span>
                                  {(() => {
                                    const splitSharesList = getReleaseSplitShares(release);
                                    const coArtists = getCoArtistNames(
                                      release,
                                      selectedCatalogBandId || activeBand?.id,
                                      activeBand?.name
                                    );
                                    if (coArtists.length === 0) return null;
                                    const shareSummary = splitSharesList
                                      .map((s) => `${s.share_percent}%`)
                                      .join('/');
                                    return (
                                      <span
                                        className="bg-purple-950/35 text-purple-200 border border-purple-500/30 px-2 py-0.5 rounded text-[8.5px] font-mono font-bold whitespace-nowrap"
                                        title={`Split shares: ${splitSharesList.map((s) => `${s.band_name} (${s.share_percent}%)`).join(', ')}`}
                                      >
                                        w/ {coArtists.join(' / ')} ({shareSummary})
                                      </span>
                                    );
                                  })()}
                                  <span className="bg-zinc-900 text-zinc-200 border border-zinc-800 px-2 py-0.5 rounded text-[9px] font-mono uppercase tracking-wider font-black tabular-nums whitespace-nowrap">
                                    {formatCatalogNumber(release.catalogId || release.catalog_id, (activeBand as any)?.imprint, labelName)}
                                  </span>
                                  {(activeBand as any)?.imprint && labelName && (activeBand as any).imprint.toLowerCase() !== labelName.toLowerCase() && (
                                    <span className="bg-amber-950/40 text-amber-300 border border-amber-500/30 px-2 py-0.5 rounded text-[8.5px] font-mono uppercase tracking-wider font-bold whitespace-nowrap">
                                      {(activeBand as any).imprint}
                                    </span>
                                  )}
                                  <span className="bg-[#FF9900]/10 text-[#FF9900] border border-[#FF9900]/20 px-2 py-0.5 rounded text-[8.5px] font-mono uppercase tracking-wider font-black whitespace-nowrap">
                                    BIN: {physicalShelfId}
                                  </span>
                                  {(() => {
                                    const pr = getItemPriceRange(release);
                                    if (pr.enabledVariants.length > 0 && (pr.hasRange || pr.minPrice > 0)) {
                                      return (
                                        <span className="bg-emerald-950/50 text-emerald-300 border border-emerald-500/35 px-2 py-0.5 rounded text-[8.5px] font-mono font-bold tabular-nums whitespace-nowrap">
                                          {pr.hasRange
                                            ? `${formatCurrency(pr.minPrice, catalogCurrency)} – ${formatCurrency(pr.maxPrice, catalogCurrency)}`
                                            : formatCurrency(pr.minPrice, catalogCurrency)}
                                        </span>
                                      );
                                    }
                                    return null;
                                  })()}
                                </div>

                                {/* Quick Action Controls */}
                                <div className="flex items-center gap-1.5 self-end sm:self-auto shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => handleLoadReleaseIntoForm(release)}
                                    className="text-[8.5px] font-mono font-bold text-amber-400 bg-amber-950/40 hover:bg-amber-900/60 border border-amber-800/50 hover:border-amber-500 px-2 py-1 rounded uppercase flex items-center gap-1 transition-all cursor-pointer shadow-sm"
                                    title="Edit this release in the main Discography Form"
                                  >
                                    <Edit className="w-2.5 h-2.5" />
                                    <span>Edit In Form</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingReleaseId(release.id);
                                      setEditReleaseTitle(release.title);
                                      setEditReleaseCatalogId(release.catalogId);
                                      setEditReleaseFormatType(release.type || "Album");
                                      setEditReleaseVinylQty(vinylStock);
                                      setEditReleaseCdQty(cdStock);
                                      setEditReleaseCassetteQty(cassetteStock);
                                    }}
                                    className="p-1.5 hover:bg-zinc-900 rounded text-zinc-500 hover:text-[#FF9900] transition-colors"
                                    title="Quick Edit Quantities"
                                  >
                                    <Edit className="w-3.5 h-3.5" />
                                  </button>
                                  <button 
                                    type="button"
                                    onClick={() => handleDeleteRelease(selectedCatalogBandId || activeBand.id, release.id, release.title)} 
                                    className="p-1.5 hover:bg-zinc-900 rounded text-zinc-500 hover:text-rose-500 transition-colors"
                                    title="Delete Release"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </div>

                              {release.releaseDate && new Date(release.releaseDate) > new Date() && (
                                <div className="text-[9.5px] font-mono font-bold text-[#FF9900] uppercase tracking-widest bg-zinc-900 border border-zinc-800 px-2.5 py-1 rounded w-fit mx-auto text-center">
                                  DISTRIBUTION STATUS RUNTIME: {Math.ceil((new Date(release.releaseDate).getTime() - new Date().getTime()) / (1000 * 3600 * 24))} DAYS REMAINING UNTIL STREET DATE
                                </div>
                              )}

                              {/* Main Card Body: 3 Physical Covers Showcase + Logistics Grid */}
                              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-center">
                                {/* 3 PHYSICAL FORMAT COVERS SIDE-BY-SIDE WITHOUT INNER CONTAINER */}
                                <div className="lg:col-span-6 flex items-end justify-center gap-3 sm:gap-4 py-1">
                                  {/* 1. VINYL 120px by 120px */}
                                  <div className="flex flex-col items-center gap-1.5 shrink-0">
                                    <div className="w-[120px] h-[120px] min-w-[120px] min-h-[120px] relative rounded-md overflow-hidden bg-zinc-950 border border-zinc-700 shadow-xl group transition-all">
                                      {release.coverImage || release.cover_image || release.cover_url || release.coverUrl || activeBand.avatar ? (
                                        <img 
                                          src={release.coverImage || release.cover_image || release.cover_url || release.coverUrl || activeBand.avatar} 
                                          alt={`${release.title} Vinyl`} 
                                          className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105" 
                                          referrerPolicy="no-referrer" 
                                        />
                                      ) : (
                                        <div className={`w-full h-full bg-gradient-to-br ${release.coverColor || 'from-zinc-900 to-zinc-950'} flex flex-col items-center justify-center p-2 text-center`}>
                                          <Disc className="w-8 h-8 text-[#FF9900] opacity-80" />
                                          <span className="text-[7.5px] font-mono font-bold text-zinc-400 mt-1 uppercase truncate w-full">{release.title}</span>
                                        </div>
                                      )}
                                      {/* Vinyl jacket sheen & groove overlay */}
                                      <div className="absolute inset-0 bg-gradient-to-tr from-black/40 via-transparent to-white/15 pointer-events-none" />
                                      <div className="absolute top-1 left-1 bg-black/85 backdrop-blur-[1px] border border-zinc-800 px-1 py-0.5 rounded text-[7px] font-mono font-black text-orange-400">
                                        12" VINYL
                                      </div>
                                    </div>
                                    <div className="w-full text-center">
                                      <span className="text-[10px] font-mono font-black text-orange-400 bg-orange-950/40 px-2 py-0.5 rounded border border-orange-900/50 block tracking-wider">
                                        VINYL: <b className="text-white">{vinylStock}</b>
                                      </span>
                                    </div>
                                  </div>

                                  {/* 2. CD JEWEL CASE 75px by 70px */}
                                  <div className="flex flex-col items-center gap-1.5 shrink-0">
                                    <div className="w-[75px] h-[70px] min-w-[75px] min-h-[70px] relative rounded-sm overflow-hidden bg-zinc-900 border border-zinc-650 shadow-lg flex items-center justify-center group">
                                      {/* CD Jewel Case Frosted Spine Hinge */}
                                      <div className="absolute left-0 top-0 bottom-0 w-2.5 bg-gradient-to-r from-zinc-700 via-zinc-800 to-zinc-900 border-r border-zinc-950/70 z-10 flex flex-col justify-around py-1">
                                        <div className="w-full h-0.5 bg-zinc-500/50" />
                                        <div className="w-full h-0.5 bg-zinc-500/50" />
                                      </div>
                                      {release.coverImage || release.cover_image || release.cover_url || release.coverUrl || activeBand.avatar ? (
                                        <img 
                                          src={release.coverImage || release.cover_image || release.cover_url || release.coverUrl || activeBand.avatar} 
                                          alt={`${release.title} CD Case`} 
                                          className="w-full h-full object-cover pl-2 transition-transform duration-500 group-hover:scale-105" 
                                          referrerPolicy="no-referrer" 
                                        />
                                      ) : (
                                        <div className={`w-full h-full bg-gradient-to-br ${release.coverColor || 'from-zinc-900 to-zinc-950'} flex items-center justify-center pl-2`}>
                                          <Disc3 className="w-5 h-5 text-[#FF9900] opacity-80" />
                                        </div>
                                      )}
                                      {/* Plastic Jewel Case Sheen */}
                                      <div className="absolute inset-0 bg-gradient-to-tr from-transparent via-white/20 to-transparent pointer-events-none" />
                                      <div className="absolute top-0.5 right-0.5 bg-black/85 px-1 py-0.2 rounded text-[6.5px] font-mono font-black text-amber-400">
                                        CD
                                      </div>
                                    </div>
                                    <div className="w-full text-center">
                                      <span className="text-[9.5px] font-mono font-black text-[#FF9900] bg-amber-950/40 px-1.5 py-0.5 rounded border border-amber-900/50 block tracking-wider">
                                        CD: <b className="text-white">{cdStock}</b>
                                      </span>
                                    </div>
                                  </div>

                                  {/* 3. CASSETTE CASE 45px by 60px */}
                                  <div className="flex flex-col items-center gap-1.5 shrink-0">
                                    <div className="w-[45px] h-[60px] min-w-[45px] min-h-[60px] relative rounded-sm overflow-hidden bg-zinc-900 border border-zinc-650 shadow-md flex items-center justify-center group">
                                      {release.coverImage || release.cover_image || release.cover_url || release.coverUrl || activeBand.avatar ? (
                                        <img 
                                          src={release.coverImage || release.cover_image || release.cover_url || release.coverUrl || activeBand.avatar} 
                                          alt={`${release.title} Cassette Case`} 
                                          className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105" 
                                          referrerPolicy="no-referrer" 
                                        />
                                      ) : (
                                        <div className={`w-full h-full bg-gradient-to-br ${release.coverColor || 'from-zinc-900 to-zinc-950'} flex items-center justify-center`}>
                                          <Layers className="w-4 h-4 text-cyan-400 opacity-80" />
                                        </div>
                                      )}
                                      {/* Norelco J-Card acrylic border & spine */}
                                      <div className="absolute inset-0 border border-white/20 pointer-events-none" />
                                      <div className="absolute bottom-0 left-0 right-0 h-3.5 bg-black/85 backdrop-blur-[1px] border-t border-zinc-800 flex items-center justify-center">
                                        <span className="text-[6.5px] font-mono font-black text-cyan-400">TAPE</span>
                                      </div>
                                    </div>
                                    <div className="w-full text-center">
                                      <span className="text-[9px] font-mono font-black text-cyan-400 bg-cyan-950/40 px-1.5 py-0.5 rounded border border-cyan-900/50 block tracking-wider">
                                        TAPE: <b className="text-white">{cassetteStock}</b>
                                      </span>
                                    </div>
                                  </div>
                                </div>

                                {/* Logistics & Dispatch Controls */}
                                <div className="lg:col-span-6 space-y-3">
                                  {/* Wax Matrix */}
                                  <div className="bg-black/50 rounded-xl p-3 border border-zinc-900 space-y-2">
                                    <div className="flex items-center justify-between text-[9px] font-mono">
                                      <span className="text-[#FF9900] font-bold uppercase tracking-wider flex items-center gap-1">
                                        <Disc className="w-3 h-3 text-[#FF9900]" /> WAX MATRIX VARIANTS:
                                      </span>
                                      <span className="text-zinc-500">TOTAL: {vinylStock}</span>
                                    </div>
                                    <div className="flex flex-wrap gap-1.5">
                                      {vinylVariants.map((v, vIdx) => (
                                        <span key={`variant-${release.id}-${v.id || 'v'}-${vIdx}`} className="bg-zinc-900 px-2 py-0.5 rounded border border-zinc-800 text-[8.5px] font-mono text-zinc-300 uppercase">
                                          {v.name}: <b className="text-[#FF9900] font-black">{v.qty}</b>
                                        </span>
                                      ))}
                                    </div>
                                  </div>

                                  {/* Dispatch to Van Unit */}
                                  <div className="bg-black/50 p-3 rounded-xl border border-zinc-900 space-y-2">
                                    <span className="text-[9px] font-mono font-bold text-zinc-400 uppercase tracking-widest block">DISPATCH TO MERCH VAN:</span>
                                    <div className="flex items-center gap-2">
                                      <input 
                                        type="number" 
                                        id={`ship-qty-${release.id}`} 
                                        defaultValue={10} 
                                        className="w-14 bg-black border border-zinc-800 text-white rounded-lg text-center text-xs py-1.5 focus:outline-none focus:border-[#FF9900] font-mono font-bold" 
                                        min={1} 
                                      />
                                      <select 
                                        id={`ship-fmt-${release.id}`} 
                                        className="flex-1 bg-black border border-zinc-800 text-zinc-300 rounded-lg text-xs py-1.5 px-2 outline-none focus:border-[#FF9900] font-mono"
                                      >
                                        <option value="vinyl">12" VINYL</option>
                                        <option value="cd">CD COMPACT DISC</option>
                                        <option value="cassette">CASSETTE TAPE</option>
                                      </select>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          const qty = parseInt((document.getElementById(`ship-qty-${release.id}`) as HTMLInputElement)?.value) || 1;
                                          const fmt = (document.getElementById(`ship-fmt-${release.id}`) as HTMLSelectElement)?.value as any;
                                          handleDispatchToVanIndexedDB(activeBand.id, release.title, fmt, qty);
                                        }}
                                        className="py-1.5 px-4 bg-[#FF9900] hover:bg-white text-black font-black text-[10px] font-mono rounded-lg transition-all active:scale-95 shadow cursor-pointer uppercase"
                                      >
                                        SHIP
                                      </button>
                                    </div>
                                  </div>

                                  {viewMode === 'full' && (
                                    <div className="bg-black/60 p-3 rounded-xl border border-amber-500/20 space-y-2">
                                      <div className="flex items-center justify-between">
                                        <span className="text-[9px] font-mono font-bold text-[#FF9900] uppercase tracking-widest">
                                          FULL COMMAND • PRESSING RUN, UPC/ISRC &amp; DISTRO SYNC
                                        </span>
                                        <span className="text-[8.5px] font-mono text-zinc-400 uppercase">
                                          {release.syncStatus || 'READY'}
                                        </span>
                                      </div>
                                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                                        <input
                                          type="text"
                                          defaultValue={release.upc || ''}
                                          id={`upc-${release.id}`}
                                          placeholder="UPC Barcode"
                                          className="bg-black border border-zinc-800 rounded px-2 py-1 text-[10px] font-mono text-white placeholder-zinc-600 focus:outline-none focus:border-[#FF9900]"
                                        />
                                        <input
                                          type="text"
                                          defaultValue={release.isrcBatch || ''}
                                          id={`isrc-${release.id}`}
                                          placeholder="ISRC Prefix"
                                          className="bg-black border border-zinc-800 rounded px-2 py-1 text-[10px] font-mono text-white placeholder-zinc-600 focus:outline-none focus:border-[#FF9900]"
                                        />
                                        <input
                                          type="text"
                                          defaultValue={release.pressingPlant || ''}
                                          id={`plant-${release.id}`}
                                          placeholder="Pressing Plant"
                                          className="bg-black border border-zinc-800 rounded px-2 py-1 text-[10px] font-mono text-white placeholder-zinc-600 focus:outline-none focus:border-[#FF9900]"
                                        />
                                        <select
                                          defaultValue={release.distributor || 'Direct / Bandcamp'}
                                          id={`distro-${release.id}`}
                                          className="bg-black border border-zinc-800 rounded px-2 py-1 text-[10px] font-mono text-zinc-300 focus:outline-none focus:border-[#FF9900]"
                                        >
                                          <option value="Direct / Bandcamp">Direct / Bandcamp</option>
                                          <option value="DistroKid">DistroKid</option>
                                          <option value="The Orchard">The Orchard</option>
                                          <option value="CD Baby / Alliance">CD Baby / Alliance</option>
                                          <option value="Independent Distro">Independent Distro</option>
                                        </select>
                                      </div>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          const bandKey = selectedCatalogBandId || effectiveBandId || defaultGeneralBandId;
                                          const upc = (document.getElementById(`upc-${release.id}`) as HTMLInputElement)?.value?.trim() || '';
                                          const isrcBatch = (document.getElementById(`isrc-${release.id}`) as HTMLInputElement)?.value?.trim() || '';
                                          const pressingPlant = (document.getElementById(`plant-${release.id}`) as HTMLInputElement)?.value?.trim() || '';
                                          const distributor = (document.getElementById(`distro-${release.id}`) as HTMLSelectElement)?.value || 'Direct / Bandcamp';
                                          const updatedRelease = {
                                            ...release,
                                            upc,
                                            isrcBatch,
                                            pressingPlant,
                                            distributor,
                                            syncStatus: upc ? 'SYNCED' : 'QUEUED',
                                          };
                                          setCatalogReleases(prev => {
                                            const next = {
                                              ...prev,
                                              [bandKey]: (prev[bandKey] || []).map(r => r.id === release.id ? updatedRelease : r)
                                            };
                                            labelCatalogStore.setItem(catalogReleasesStorageKey, JSON.stringify(next));
                                            return next;
                                          });
                                          upsertReleaseToDatabase(updatedRelease as any, bandKey);
                                          showLocalToast(`Saved pressing & UPC/ISRC metadata for ${release.title}`);
                                        }}
                                        className="w-full py-1.5 bg-zinc-900 hover:bg-[#FF9900] text-[#FF9900] hover:text-black border border-amber-500/30 rounded text-[9px] font-mono font-black uppercase tracking-widest transition-colors cursor-pointer"
                                      >
                                        Save Pressing &amp; Distributor Metadata
                                      </button>
                                    </div>
                                  )}
                                </div>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
                    </div>
                  )}
              </div>
            </div>
          );
        })()
      )}
    </div>
  );
}
