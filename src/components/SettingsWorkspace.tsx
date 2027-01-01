import React, { useRef, useState, useEffect, useCallback, useMemo } from 'react';
import {
  Upload,
  Camera,
  Users,
  Star,
  CheckSquare,
  Settings,
  X,
  Plus,
  ChevronDown,
  ChevronUp,
  ShieldCheck,
  ShieldAlert,
  CheckCircle2,
  BadgeCheck,
  Disc,
  Trash2,
  Edit2,
  FileText,
  Sparkles,
  Download,
  Sliders,
  LifeBuoy,
  AlertTriangle,
  RotateCcw,
  Save,
  UserPlus,
  CreditCard,
  Globe,
  Bell,
  Smartphone,
  Shield,
  Key,
} from 'lucide-react';
import SettingsView from './SettingsView';
import {
  SettingsShell,
  SharedSupportLegalPanel,
  SharedLocalePreferencesPanel,
  SharedPayoutsBillingPanel,
  HardwarePosSettingsCard,
} from './settings';
import { useLocalePreferences } from '../utils/localePreferences';
import { useSessionStore } from '../store/useSessionStore';
import { useShowsStore } from '../store/useShowsStore';
import { useNotificationStore } from '../store/useNotificationStore';
import { useBandState } from '../hooks/useBandState';
import {
  fetchReleasesFromDatabase,
  upsertReleaseToDatabase,
  deleteReleaseFromDatabase,
} from '../services/releasesService';
import { RELEASE_LIST_COLUMNS, cachedSupabaseQuery } from '../lib/supabaseQueryCache';
import {
  getSupabase,
  uploadCommunityBandMedia,
  sanitizeMicroGenres,
  parseLocationFields,
  upsertBandToDatabase,
  executeWithSchemaResilience,
  ensureUUID,
} from '../supabase';
import { PrimarySceneSelector } from './shared/PrimarySceneSelector';
import {
  getSceneCategoryLabel,
  loadSceneCategoryOffline,
  normalizeSceneCategory,
  saveSceneCategoryOffline,
  type SceneCategoryId,
} from '../utils/sceneCategories';
import { TechRiderSpecs } from '../types';
import { TechRiderEditor, normalizeTechRiderSpecs } from './portals/Band/TechRiderEditor';
import { generateBandEpkPdf } from '../utils/epkPdfGenerator';
import {
  SettingsSectionGroup,
  SettingsModuleCard,
  BandEpkReadinessMeter,
  ReadinessStep,
} from './portals/Band/BandSettingsPrimitives';
import { resolveObsidianWorkspaceTheme } from '../utils/obsidianWorkspaceTheme';
import {
  classifyBandIdentityChanges,
  fetchPendingBandIdentityChanges,
  findConflictingPendingFields,
  formatPendingFieldLabels,
  submitPendingBandIdentityChange,
  type PendingBandIdentityChange,
} from '../services/bandIdentityApprovalService';

export function getPendingBannerSummary(changes: PendingBandIdentityChange[]): {
  visible: boolean;
  count: number;
  fieldsText: string;
  headline: string;
} {
  const pending = (changes || []).filter((c) => c.status === 'pending');
  if (pending.length === 0) {
    return { visible: false, count: 0, fieldsText: '', headline: '' };
  }
  const fieldKeys = pending.flatMap((c) => Object.keys(c.proposed_changes || {}));
  const fieldsText = formatPendingFieldLabels(fieldKeys).join(', ');
  return {
    visible: true,
    count: pending.length,
    fieldsText,
    headline:
      pending.length === 1
        ? `Pending Approval: ${fieldsText || 'Identity update'}`
        : `Pending Approval (${pending.length}): ${fieldsText || 'Identity updates'}`,
  };
}

const GENRE_CLUSTERS = [
  {
    name: 'EXTREME METAL',
    genres: [
      'DEATH METAL',
      'SLAMMING BDM',
      'BRUTAL DEATH METAL',
      'BRUTAL DEATHCORE',
      'TECHNICAL BDM',
      "DEATH N' ROLL",
      'TECH DEATH',
      'BLASTING BDM',
      'GRINDCORE',
      'DEATHGRIND',
      'GOREGRIND/PORNOGRIND',
      'THRASH METAL',
      'DEATH THRASH',
      'MELODIC DEATH',
      'OSDM',
      'DOOM',
      'BLACK METAL',
      'BLACKENED DEATH',
      'SYMPHONIC BLACK',
      'DEATHCORE',
      'PROGRESSIVE DEATH',
    ],
  },
  {
    name: 'ROCK/HEAVY METAL',
    genres: [
      'TRADITIONAL HEAVY METAL',
      'DOOM METAL',
      'STONER METAL',
      'SLUDGE METAL',
      'STONER ROCK',
      'PROG METAL',
      'POWER METAL',
      'ALTERNATIVE ROCK',
      'GOTHIC ROCK',
      'HARD ROCK',
      'NEW WAVE',
      'FOLK METAL',
      'AVANT-GARDE',
      'DJENT',
      'MATHCORE',
      'MATH ROCK',
      'SHOE GAZE',
      'NOISE ROCK',
      'INDIE ROCK',
      'NU METAL',
    ],
  },
  {
    name: 'HARDCORE',
    genres: [
      'TRADITIONAL HARDCORE',
      'METALCORE',
      'BEATDOWN',
      'YOUTH CREW',
      'FASTCORE',
      'POST HARDCORE',
      'MELODIC HARDCORE',
      'SKRAMZ/SCREAMO',
      'POWER VIOLENCE',
      'MINCECORE',
    ],
  },
  {
    name: 'PUNK/ALTERNATIVE',
    genres: [
      'PUNK ROCK',
      'POP PUNK',
      'MATH ROCK',
      'MIDWEST EMO',
      'SKATE PUNK',
      'MELODIC PUNK',
      'INDIE PUNK',
      'POST PUNK',
      'GRUNGE',
    ],
  },
  {
    name: 'INDUSTRIAL/EDM',
    genres: [
      'EBM',
      'SYNTHWAVE',
      'DARKWAVE/COLD WAVE',
      'AGGROTECH/TERROR EBM',
      'TECHNO',
      'INDUSTRIAL METAL',
      'DUBSTEP',
      'DRUM & BASS',
      'GABBER/HARDSTYLE',
      'BREAKCORE',
      'HARSH NOISE WALL',
      'WITCH HOUSE',
    ],
  },
  {
    name: 'HIP HOP/RAP',
    genres: [
      'UNDERGROUND RAP',
      'TRAP',
      'BOOM BAP',
      'PHONK',
      'DRILL',
      'CLOUD RAP',
      'EXPERIMENTAL',
      'GRIME',
    ],
  },
];

const CREW_ROLE_PRESETS = [
  'Tour Manager',
  'FOH Engineer',
  'Merch',
  'Driver',
  'Monitor Tech',
  'Photographer',
];

const BAND_OBSIDIAN_THEME = resolveObsidianWorkspaceTheme('band');

const INPUT_CLASS =
  `w-full bg-[#111116] border border-white/[0.08] hover:border-white/[0.16] ${BAND_OBSIDIAN_THEME.focusBorder} focus:ring-1 focus:ring-[#39ff14]/20 rounded-xl px-3 py-2 text-xs text-white placeholder:text-zinc-600 focus:outline-none transition-colors`;

const LABEL_CLASS =
  'text-[10px] font-mono text-zinc-400 uppercase tracking-widest font-bold block';

export default function SettingsWorkspace(props: any) {
  const {
    bandCoverUrl,
    activeBand,
    setEditingBand,
    setIsBandModalOpen,
    bandLogoUrl,
    setLogoUploaderDragActive,
    handleBandInfoLogoUpload,
    logoUploaderDragActive,
    bandInfoLogoFileInputRef,
    setCoverUploaderDragActive,
    handleBandInfoCoverUpload,
    coverUploaderDragActive,
    bandInfoCoverFileInputRef,
    bandInfoName,
    setBandInfoName,
    selectedMicroGenres,
    bandInfoHomebase,
    setBandInfoHomebase,
    bandInfoFoundedYear,
    setBandInfoFoundedYear,
    bandInfoBio,
    setBandInfoBio,
    bandInfoCustomSlug,
    setBandInfoCustomSlug,
    bandInfoBookingEmail,
    setBandInfoBookingEmail,
    bandInfoBookingPhone,
    setBandInfoBookingPhone,
    bandInfoYoutubeVideo,
    setBandInfoYoutubeVideo,
    bandInfoStreamingUrl,
    bandInfoTechRider,
    setBandInfoTechRider,
    bandInfoTourVehicle,
    setBandInfoTourVehicle,
    bandInfoMetalArchivesUrl,
    setBandInfoMetalArchivesUrl,
    bandLineup,
    setBandLineup,
    crewMembers,
    setCrewMembers,
    triggerNotification: propTriggerNotification,
    userReviews,
    setReviewLeft,
    setReviewText,
    reviewScore,
    setReviewScore,
    reviewText,
    reviewerName,
    setReviewerName,
    reviewerGroup,
    setReviewerGroup,
    userProfile: propUserProfile,
    setUserProfile: _propSetUserProfile,
    shows: propShows,
    setShows: propSetShows,
    inventory,
    setInventory,
    sales,
    setSales,
    venues,
    setVenues,
    addLog,
    logs,
    handleDataSubmit,
    handleRestock,
    dbStatus,
    supabaseUrl,
    supabaseKey,
  } = props;

  const storeUserProfile = useSessionStore((s) => s.userProfile);
  const storeShows = useShowsStore((s) => s.workspaceShows);
  const userProfile = storeUserProfile || propUserProfile;
  const shows = propShows && propShows.length > 0 ? propShows : storeShows;

  const [bandSceneCategory, setBandSceneCategory] = useState<SceneCategoryId | null>(() =>
    normalizeSceneCategory(activeBand?.scene_category) ||
    loadSceneCategoryOffline(activeBand?.id ? `band:${activeBand.id}` : null)
  );
  const [isSavingBandScene, setIsSavingBandScene] = useState(false);

  useEffect(() => {
    setBandSceneCategory(
      normalizeSceneCategory(activeBand?.scene_category) ||
        loadSceneCategoryOffline(activeBand?.id ? `band:${activeBand.id}` : null)
    );
  }, [activeBand?.id, activeBand?.scene_category]);

  const handleSaveBandSceneCategory = async (nextScene: SceneCategoryId | null) => {
    setBandSceneCategory(nextScene);
    const bandId = activeBand?.id;
    if (!bandId) return;
    setIsSavingBandScene(true);
    try {
      saveSceneCategoryOffline(`band:${bandId}`, nextScene);
      if (typeof props.setBands === 'function') {
        props.setBands((prev: any[]) =>
          Array.isArray(prev)
            ? prev.map((b: any) => (b?.id === bandId ? { ...b, scene_category: nextScene } : b))
            : prev
        );
      }
      const supabase = getSupabase();
      if (supabase) {
        await executeWithSchemaResilience(
          async (payload) => supabase.from('bands').update(payload).eq('id', bandId),
          { scene_category: nextScene }
        );
      }
      const label = getSceneCategoryLabel(nextScene);
      propTriggerNotification?.(
        label ? `Band primary scene set to ${label}.` : 'Band primary scene cleared.'
      );
    } catch (err: any) {
      addLog?.(`Band primary scene saved locally: ${err?.message || 'offline'}`);
      propTriggerNotification?.('Band primary scene saved locally.');
    } finally {
      setIsSavingBandScene(false);
    }
  };
  const setUserProfile = (updater: any) => {
    useSessionStore.getState().patchUserProfile(updater);
  };
  const setShows = (updater: any) => {
    useShowsStore.getState().setWorkspaceShows(updater);
    if (propSetShows) propSetShows(updater);
  };
  const triggerNotification = (msg: string, type: 'info' | 'error' = 'info') => {
    useNotificationStore.getState().showToast(msg, type);
    if (propTriggerNotification && propTriggerNotification !== useNotificationStore.getState().showToast) {
      // useNotificationStore.showToast deduplicates identical messages within 4s
    }
  };

  const hasUserEditedGenresRef = useRef(false);
  const rawMicroGenres = hasUserEditedGenresRef.current
    ? selectedMicroGenres ?? []
    : Array.isArray(selectedMicroGenres) && selectedMicroGenres.length > 0
    ? selectedMicroGenres
    : props.activeBand?.micro_genres ?? props.activeBand?.genres ?? props.activeBand?.genre_tags ?? selectedMicroGenres;
  const safeSelectedMicroGenres: string[] = Array.isArray(rawMicroGenres)
    ? rawMicroGenres
    : typeof rawMicroGenres === 'string' && rawMicroGenres
    ? (rawMicroGenres as string)
        .split(/[\/,]/)
        .map((s: string) => s.trim())
        .filter(Boolean)
    : [];

  const { preferences: bandLocalePrefs } = useLocalePreferences(props.activeBand, userProfile);

  // Module accordion state (flat 4-section layout)
  const [openModules, setOpenModules] = useState<Record<string, boolean>>({
    // Group 1: Brand & Catalog
    identity: false,
    discography: false,
    // Group 2: Team & Access
    joinRequests: true,
    crew: false,
    // Group 3: Business & Alerts
    payouts: false,
    locale: false,
    notifications: false,
    hardware: false,
    // Group 4: Account & Danger Zone
    privacy: false,
    security: false,
    reviews: false,
    help: false,
    terms: false,
  });

  const toggleModule = useCallback((key: string) => {
    setOpenModules((prev) => ({ ...prev, [key]: !prev[key] }));
  }, []);

  const openAndScrollToModule = useCallback((key: string, domId: string) => {
    setOpenModules((prev) => ({ ...prev, [key]: true }));
    setTimeout(() => {
      const el = document.getElementById(domId);
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 60);
  }, []);

  const [activeClusterIdx, setActiveClusterIdx] = useState(0);
  const [isLineupCollapsed, setIsLineupCollapsed] = useState(true);
  const [isVerifiedState, setIsVerifiedState] = useState<boolean>(
    () => props.activeBand?.is_verified ?? false
  );
  const [verificationPlatformInput, setVerificationPlatformInput] = useState<string>(
    () => props.activeBand?.verification_platform || 'Spotify Official Artist'
  );
  const [verificationUrlInput, setVerificationUrlInput] = useState<string>('');
  const [bandSpotifyInput, setBandSpotifyInput] = useState<string>(
    () => props.activeBand?.spotify || props.activeBand?.spotify_url || ''
  );
  const [bandBandcampInput, setBandBandcampInput] = useState<string>(
    () => props.activeBand?.bandcamp || props.activeBand?.bandcamp_url || ''
  );
  const [techRiderSpecs, setTechRiderSpecs] = useState<TechRiderSpecs>(() =>
    normalizeTechRiderSpecs(props.activeBand?.tech_rider_json)
  );
  const [isExportingEpk, setIsExportingEpk] = useState(false);
  const [isSavingBand, setIsSavingBand] = useState(false);
  const [pendingIdentityChanges, setPendingIdentityChanges] = useState<
    PendingBandIdentityChange[]
  >([]);

  const loadPendingIdentityChanges = useCallback(async () => {
    const bandId = props.activeBand?.id;
    if (!bandId) {
      setPendingIdentityChanges([]);
      return;
    }
    const sb = getSupabase?.();
    if (!sb) return;
    const rows = await fetchPendingBandIdentityChanges(sb, String(bandId));
    setPendingIdentityChanges(rows);
  }, [props.activeBand?.id]);

  useEffect(() => {
    loadPendingIdentityChanges();
  }, [loadPendingIdentityChanges]);

  useEffect(() => {
    const openIdentity = () => {
      openAndScrollToModule('identity', 'band-settings-identity');
    };
    try {
      if (sessionStorage.getItem('nexus_open_band_identity_once') === '1') {
        sessionStorage.removeItem('nexus_open_band_identity_once');
        openIdentity();
      }
    } catch {}
    window.addEventListener('nexus_open_band_identity_editor', openIdentity);
    return () => {
      window.removeEventListener('nexus_open_band_identity_editor', openIdentity);
    };
  }, [openAndScrollToModule]);

  const pendingBannerSummary = useMemo(
    () => getPendingBannerSummary(pendingIdentityChanges),
    [pendingIdentityChanges]
  );

  // Release catalog state
  const [releasesList, setReleasesList] = useState<any[]>([]);
  const [isReleasesLoading, setIsReleasesLoading] = useState(false);
  const [editingRelease, setEditingRelease] = useState<any | null>(null);
  const [releaseCoverDragActive, setReleaseCoverDragActive] = useState(false);
  const [confirmDeleteReleaseId, setConfirmDeleteReleaseId] = useState<string | null>(null);

  // Native in-app Add Crew form & inline delete confirmation
  const [showAddCrewForm, setShowAddCrewForm] = useState(false);
  const [newCrewName, setNewCrewName] = useState('');
  const [newCrewRole, setNewCrewRole] = useState('Tour Manager');
  const [newCrewContact, setNewCrewContact] = useState('');
  const [newCrewClearance, setNewCrewClearance] = useState<number>(1);
  const [confirmDeleteCrewId, setConfirmDeleteCrewId] = useState<string | null>(null);

  // Native in-app Danger Zone type-to-confirm state
  const [showWipeConfirm, setShowWipeConfirm] = useState(false);
  const [wipeConfirmText, setWipeConfirmText] = useState('');
  const [isWiping, setIsWiping] = useState(false);

  // Unsaved changes snapshot tracking
  const [baselineSig, setBaselineSig] = useState<string | null>(null);
  const baselineValuesRef = useRef<any>(null);
  const lastBandIdRef = useRef<string | null>(null);

  useEffect(() => {
    setBandSpotifyInput(props.activeBand?.spotify || props.activeBand?.spotify_url || '');
    setBandBandcampInput(props.activeBand?.bandcamp || props.activeBand?.bandcamp_url || '');
  }, [
    props.activeBand?.id,
    props.activeBand?.spotify,
    props.activeBand?.spotify_url,
    props.activeBand?.bandcamp,
    props.activeBand?.bandcamp_url,
  ]);

  useEffect(() => {
    setTechRiderSpecs(normalizeTechRiderSpecs(props.activeBand?.tech_rider_json));
  }, [props.activeBand?.id, props.activeBand?.tech_rider_json]);

  useEffect(() => {
    if (props.activeBand) {
      setIsVerifiedState(props.activeBand.is_verified ?? false);
      setVerificationPlatformInput(
        props.activeBand.verification_platform || 'Spotify Official Artist'
      );
    }
  }, [props.activeBand]);

  const currentBandPayloadForDirty = useMemo(
    () => ({
      name: bandInfoName ?? '',
      homebase: bandInfoHomebase ?? '',
      foundedYear: bandInfoFoundedYear ?? '',
      customSlug: bandInfoCustomSlug ?? '',
      bio: bandInfoBio ?? '',
      bookingEmail: bandInfoBookingEmail ?? '',
      bookingPhone: bandInfoBookingPhone ?? '',
      youtubeVideo: bandInfoYoutubeVideo ?? '',
      streamingUrl: bandInfoStreamingUrl ?? '',
      techRider: bandInfoTechRider ?? '',
      tourVehicle: bandInfoTourVehicle ?? '',
      metalArchivesUrl: bandInfoMetalArchivesUrl ?? '',
      spotify: bandSpotifyInput ?? '',
      bandcamp: bandBandcampInput ?? '',
      microGenres: safeSelectedMicroGenres,
      lineup: Array.isArray(bandLineup) ? bandLineup : [],
      techRiderSpecs,
      isVerifiedState,
      verificationPlatformInput,
      logoUrl: bandLogoUrl || activeBand?.logo_url || '',
      coverUrl: bandCoverUrl || activeBand?.cover_url || '',
    }),
    [
      bandInfoName,
      bandInfoHomebase,
      bandInfoFoundedYear,
      bandInfoCustomSlug,
      bandInfoBio,
      bandInfoBookingEmail,
      bandInfoBookingPhone,
      bandInfoYoutubeVideo,
      bandInfoStreamingUrl,
      bandInfoTechRider,
      bandInfoTourVehicle,
      bandInfoMetalArchivesUrl,
      bandSpotifyInput,
      bandBandcampInput,
      safeSelectedMicroGenres,
      bandLineup,
      techRiderSpecs,
      isVerifiedState,
      verificationPlatformInput,
      bandLogoUrl,
      activeBand?.logo_url,
      bandCoverUrl,
      activeBand?.cover_url,
    ]
  );

  const currentSig = useMemo(
    () => JSON.stringify(currentBandPayloadForDirty),
    [currentBandPayloadForDirty]
  );

  const hasUserEditedRef = useRef(false);
  const baselineSigRef = useRef<string | null>(null);

  // Establish / refresh baseline when switching activeBand or receiving background syncs before user edits
  useEffect(() => {
    const bandId = activeBand?.id ? String(activeBand.id) : null;
    if (bandId !== lastBandIdRef.current) {
      lastBandIdRef.current = bandId;
      hasUserEditedRef.current = false;
      hasUserEditedGenresRef.current = false;
      baselineValuesRef.current = currentBandPayloadForDirty;
      baselineSigRef.current = currentSig;
      setBaselineSig((prev) => (prev === currentSig ? prev : currentSig));
    } else if (!hasUserEditedRef.current || baselineSigRef.current === null) {
      baselineValuesRef.current = currentBandPayloadForDirty;
      baselineSigRef.current = currentSig;
      setBaselineSig((prev) => (prev === currentSig ? prev : currentSig));
    }
  }, [activeBand?.id, currentSig]);

  const hasUnsavedChanges =
    hasUserEditedRef.current && baselineSig !== null && currentSig !== baselineSig;

  const handleDiscardBandChanges = () => {
    const snap = baselineValuesRef.current;
    if (!snap) return;
    hasUserEditedRef.current = false;
    setBandInfoName?.(snap.name);
    setBandInfoHomebase?.(snap.homebase);
    setBandInfoFoundedYear?.(snap.foundedYear);
    setBandInfoCustomSlug?.(snap.customSlug);
    setBandInfoBio?.(snap.bio);
    setBandInfoBookingEmail?.(snap.bookingEmail);
    setBandInfoBookingPhone?.(snap.bookingPhone);
    setBandInfoYoutubeVideo?.(snap.youtubeVideo);
    setBandInfoTechRider?.(snap.techRider);
    setBandInfoTourVehicle?.(snap.tourVehicle);
    setBandInfoMetalArchivesUrl?.(snap.metalArchivesUrl);
    setBandSpotifyInput(snap.spotify);
    setBandBandcampInput(snap.bandcamp);
    props.setSelectedMicroGenres?.(snap.microGenres);
    setBandLineup?.(snap.lineup);
    setTechRiderSpecs(snap.techRiderSpecs);
    setIsVerifiedState(snap.isVerifiedState);
    setVerificationPlatformInput(snap.verificationPlatformInput);
    setBaselineSig(JSON.stringify(snap));
    triggerNotification?.('Reverted unsaved band profile edits.');
  };

  const loadReleasesData = useCallback(async () => {
    const supabase = getSupabase();
    if (!supabase || !props.activeBand?.id) return;
    setIsReleasesLoading(true);
    try {
      const rawBandId = String(props.activeBand.id).trim();
      const bandUUID = ensureUUID(rawBandId);
      let dataList: any[] = [];
      const { data, error } = await cachedSupabaseQuery(
        `releases:band:${bandUUID || rawBandId}`,
        async () =>
          await supabase
            .from('releases')
            .select(RELEASE_LIST_COLUMNS)
            .or(`band_id.eq.${rawBandId},band_id.eq.${bandUUID}`)
            .limit(100),
        60_000,
        (res: any) => !res?.error
      );
      if (data && !error && data.length > 0) {
        dataList = data;
      } else {
        const fallback = await fetchReleasesFromDatabase();
        dataList = fallback.filter(
          (row: any) => !row.band_id || row.band_id === rawBandId || row.band_id === bandUUID
        );
      }
      setReleasesList(
        dataList.map((row: any) => ({
          id: row.id,
          catalogId: row.catalog_id || row.catalogId || '',
          title: row.title || '',
          coverColor: row.cover_color || '',
          type: row.type || 'Album',
          year:
            row.release_date || row.releaseDate
              ? new Date(row.release_date || row.releaseDate).getFullYear().toString()
              : row.release_year || '2026',
          releaseDate: row.release_date || row.releaseDate || '',
          label: row.label || '',
          genre: row.genre || '',
          coverImage:
            row.cover_image || row.cover_url || row.coverImage || row.coverUrl || '',
          coverUrl:
            row.cover_url || row.cover_image || row.coverUrl || row.coverImage || '',
          image_url:
            row.cover_url || row.cover_image || row.coverUrl || row.coverImage || '',
          tracks: Array.isArray(row.tracks)
            ? row.tracks
            : typeof row.tracks === 'string'
            ? JSON.parse(row.tracks)
            : [],
          formats:
            typeof row.formats === 'object' && row.formats
              ? row.formats
              : typeof row.formats === 'string'
              ? JSON.parse(row.formats)
              : {},
          digital: Array.isArray(row.digital)
            ? row.digital
            : typeof row.digital === 'string'
            ? JSON.parse(row.digital)
            : [],
          status: row.status || 'active',
        }))
      );
    } catch (e) {
      console.warn('[loadReleasesData error]:', e);
    } finally {
      setIsReleasesLoading(false);
    }
  }, [props.activeBand?.id]);

  useEffect(() => {
    loadReleasesData();
  }, [loadReleasesData]);

  const handleMicroGenreSelect = (genre: string) => {
    hasUserEditedGenresRef.current = true;
    hasUserEditedRef.current = true;
    if (props.setSelectedMicroGenres) {
      props.setSelectedMicroGenres((prev: any) => {
        const safePrev: string[] = Array.isArray(prev)
          ? prev
          : typeof prev === 'string' && prev
          ? prev
              .split(/[\/,]/)
              .map((s: string) => s.trim())
              .filter(Boolean)
          : [];
        if (safePrev.includes(genre)) {
          return safePrev.filter((g) => g !== genre);
        }
        if (safePrev.length >= 3) {
          if (props.triggerNotification)
            props.triggerNotification('⚠️ Maximum 3 micro-genres allowed per band.');
          return safePrev;
        }
        return [...safePrev, genre];
      });
    }
  };

  const handleBandInfoSubmit = async () => {
    if (!props.activeBand || isSavingBand) return;
    setIsSavingBand(true);
    try {
      const bandNameVal =
        props.bandInfoName || props.activeBand.name || props.activeBand.band_name || 'Artist';

      const storeLoadedBandId = useBandState.getState().currentLoadedBandId;
      const isStoreSyncedToActiveBand =
        !storeLoadedBandId || String(storeLoadedBandId) === String(props.activeBand.id);
      let logoUrl =
        (isStoreSyncedToActiveBand ? props.bandLogoUrl : '') ||
        props.activeBand.logo_url ||
        props.bandLogoUrl ||
        '';
      let coverUrl =
        (isStoreSyncedToActiveBand ? props.bandCoverUrl : '') ||
        props.activeBand.cover_url ||
        props.bandCoverUrl ||
        '';

      if (logoUrl.startsWith('data:')) {
        try {
          const userOrBandId = props.activeBand.id || props.activeBand.creator_id || 'band';
          const publicUrl = await uploadCommunityBandMedia(logoUrl, userOrBandId, 'logo');
          if (publicUrl && !publicUrl.startsWith('data:')) {
            logoUrl = publicUrl;
          }
        } catch (e) {
          console.warn('Failed to upload base64 logo:', e);
        }
      }

      if (coverUrl.startsWith('data:')) {
        try {
          const userOrBandId = props.activeBand.id || props.activeBand.creator_id || 'band';
          const publicUrl = await uploadCommunityBandMedia(coverUrl, userOrBandId, 'cover');
          if (publicUrl && !publicUrl.startsWith('data:')) {
            coverUrl = publicUrl;
          }
        } catch (e) {
          console.warn('Failed to upload base64 cover:', e);
        }
      }

      const rawLocInput = props.bandInfoHomebase ?? props.activeBand.homebase ?? '';
      const parsedLoc = parseLocationFields(rawLocInput);
      const cleanMicros = sanitizeMicroGenres(
        safeSelectedMicroGenres.length > 0
          ? safeSelectedMicroGenres
          : props.activeBand.micro_genres || []
      );

      const rawProposedPatch: Record<string, any> = {
        name: bandNameVal,
        band_name: bandNameVal,
        city: parsedLoc.city || props.activeBand.city || '',
        state_province: parsedLoc.state_province || props.activeBand.state_province || '',
        country: parsedLoc.country || props.activeBand.country || '',
        homebase: [
          parsedLoc.city || props.activeBand.city,
          parsedLoc.state_province || props.activeBand.state_province,
          parsedLoc.country || props.activeBand.country,
        ]
          .filter(Boolean)
          .join(', '),
        founded_year: props.bandInfoFoundedYear ?? props.activeBand.founded_year ?? '',
        bio: props.bandInfoBio ?? props.activeBand.bio ?? '',
        custom_slug: props.bandInfoCustomSlug ?? props.activeBand.custom_slug ?? '',
        booking_email: props.bandInfoBookingEmail ?? props.activeBand.booking_email ?? '',
        booking_phone: props.bandInfoBookingPhone ?? props.activeBand.booking_phone ?? '',
        featured_youtube_url:
          props.bandInfoYoutubeVideo ?? props.activeBand.featured_youtube_url ?? '',
        streaming_url: props.bandInfoStreamingUrl ?? props.activeBand.streaming_url ?? '',
        tech_rider_url: props.bandInfoTechRider ?? props.activeBand.tech_rider_url ?? '',
        tech_rider_json: techRiderSpecs,
        tour_vehicle: props.bandInfoTourVehicle ?? props.activeBand.tour_vehicle ?? '',
        metal_archives_url:
          props.bandInfoMetalArchivesUrl ?? props.activeBand.metal_archives_url ?? '',
        spotify: bandSpotifyInput.trim(),
        spotify_url: bandSpotifyInput.trim(),
        bandcamp: bandBandcampInput.trim(),
        bandcamp_url: bandBandcampInput.trim(),
        micro_genres: cleanMicros,
        scene_category: bandSceneCategory ?? props.activeBand.scene_category ?? null,
        cover_url: coverUrl,
        logo_url: logoUrl,
        is_verified: isVerifiedState,
        verification_platform:
          verificationPlatformInput || (isVerifiedState ? 'Spotify Official Artist' : null),
        lineup:
          Array.isArray(props.bandLineup) && props.bandLineup.length > 0
            ? props.bandLineup
            : Array.isArray(props.activeBand?.lineup)
            ? props.activeBand.lineup
            : [],
      };

      // Two-tier approval split: keep live name/slug untouched while queuing admin review
      const { instantLivePatch, gatedPatch, hasGatedChanges } = classifyBandIdentityChanges(
        props.activeBand,
        rawProposedPatch
      );

      if (hasGatedChanges) {
        const conflicts = findConflictingPendingFields(pendingIdentityChanges, gatedPatch);
        if (conflicts.length > 0) {
          props.triggerNotification?.(
            `A review request is already pending for: ${formatPendingFieldLabels(conflicts).join(', ')}. Wait for admin review before resubmitting.`
          );
        } else {
          const sb = getSupabase?.();
          const submitterId = userProfile?.id || props.activeBand.creator_id || '';
          if (sb && submitterId) {
            const res = await submitPendingBandIdentityChange(sb, {
              bandId: String(props.activeBand.id),
              submittedBy: String(submitterId),
              proposedChanges: gatedPatch,
              reason: 'Submitted from Band Identity & EPK settings',
              existingPending: pendingIdentityChanges,
            });
            if (res.ok && res.record) {
              setPendingIdentityChanges((prev) => [res.record!, ...prev]);
            } else if (res.error) {
              props.triggerNotification?.(res.error);
            }
          }
        }
      }

      const updated = {
        ...props.activeBand,
        ...instantLivePatch,
      };

      if (props.setBands) {
        props.setBands((prev: any[]) =>
          prev.map((b) => (b.id === props.activeBand.id ? updated : b))
        );
      }

      useBandState.getState().setBandLogoUrl(logoUrl, props.activeBand.id);
      useBandState.getState().setBandCoverUrl(coverUrl, props.activeBand.id);
      useBandState.getState().setSelectedMicroGenres(cleanMicros);

      try {
        const nextBio = typeof updated.bio === 'string' ? updated.bio.trim() : '';
        if (nextBio) {
          localStorage.setItem(`nexus_band_bio_${props.activeBand.id}`, nextBio);
        } else {
          localStorage.removeItem(`nexus_band_bio_${props.activeBand.id}`);
        }
      } catch {}

      try {
        const saveRes = await upsertBandToDatabase(updated, {
          triggerNotification: props.triggerNotification,
          allowEmptyLineup: false,
        });
        const syncedBand = saveRes?.success && saveRes?.data ? { ...updated, ...saveRes.data } : updated;
        if (props.setBands && saveRes?.success && saveRes?.data) {
          props.setBands((prev: any[]) =>
            prev.map((b) => (b.id === props.activeBand.id ? syncedBand : b))
          );
        }
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('nexus_band_updated', { detail: syncedBand }));
        }
      } catch (err) {
        console.warn('Error syncing band info to Supabase:', err);
      }

      hasUserEditedRef.current = false;
      hasUserEditedGenresRef.current = false;
      baselineValuesRef.current = currentBandPayloadForDirty;
      setBaselineSig(currentSig);

      if (props.triggerNotification) {
        props.triggerNotification(
          hasGatedChanges
            ? 'Live profile fields saved. Name/slug edits submitted for admin approval.'
            : 'Band profile saved.'
        );
      }
    } finally {
      setIsSavingBand(false);
    }
  };

  const handleDownloadEpkPdf = async () => {
    if (!props.activeBand || isExportingEpk) return;
    setIsExportingEpk(true);
    try {
      const bandNameVal =
        props.bandInfoName || props.activeBand.name || props.activeBand.band_name || 'Artist';
      const rawLocInput = props.bandInfoHomebase ?? props.activeBand.homebase ?? '';
      const parsedLoc = parseLocationFields(rawLocInput);
      const { filename } = await generateBandEpkPdf({
        band: {
          ...props.activeBand,
          name: bandNameVal,
          band_name: bandNameVal,
          city: parsedLoc.city || props.activeBand.city || '',
          state_province: parsedLoc.state_province || props.activeBand.state_province || '',
          country: parsedLoc.country || props.activeBand.country || '',
          homebase: rawLocInput || props.activeBand.homebase || '',
          founded_year: props.bandInfoFoundedYear ?? props.activeBand.founded_year ?? '',
          bio: props.bandInfoBio ?? props.activeBand.bio ?? '',
          custom_slug: props.bandInfoCustomSlug ?? props.activeBand.custom_slug ?? '',
          booking_email: props.bandInfoBookingEmail ?? props.activeBand.booking_email ?? '',
          booking_phone: props.bandInfoBookingPhone ?? props.activeBand.booking_phone ?? '',
          featured_youtube_url:
            props.bandInfoYoutubeVideo ?? props.activeBand.featured_youtube_url ?? '',
          streaming_url: props.bandInfoStreamingUrl ?? props.activeBand.streaming_url ?? '',
          tech_rider_url: props.bandInfoTechRider ?? props.activeBand.tech_rider_url ?? '',
          tech_rider_json: techRiderSpecs,
          tour_vehicle: props.bandInfoTourVehicle ?? props.activeBand.tour_vehicle ?? '',
          metal_archives_url:
            props.bandInfoMetalArchivesUrl ?? props.activeBand.metal_archives_url ?? '',
          spotify: bandSpotifyInput.trim(),
          bandcamp: bandBandcampInput.trim(),
          micro_genres:
            safeSelectedMicroGenres.length > 0
              ? safeSelectedMicroGenres
              : props.activeBand.micro_genres,
          logo_url: props.bandLogoUrl || props.activeBand.logo_url || '',
          is_verified: isVerifiedState,
          lineup:
            Array.isArray(props.bandLineup) && props.bandLineup.length > 0
              ? props.bandLineup
              : props.activeBand?.lineup,
        },
        releases: releasesList,
        shows: Array.isArray(shows) ? shows : [],
      });
      if (props.triggerNotification) {
        props.triggerNotification(`EPK PDF exported (${filename})`);
      }
    } catch (err: any) {
      console.error('[EPK PDF export error]:', err);
      if (props.triggerNotification) {
        props.triggerNotification(
          `Failed to export EPK PDF: ${err?.message || 'Unknown error'}`
        );
      }
    } finally {
      setIsExportingEpk(false);
    }
  };

  const handleReviewSubmit = () => {
    const finalComment =
      props.reviewText.trim() ||
      'Full-featured tour manager. Love the offline sync and live operations tracking!';
    const newReviewObj = {
      id: Date.now().toString(),
      text: finalComment,
      rating: props.reviewScore,
      name: props.reviewerName || 'Verified Crew',
      group: props.reviewerGroup || props.activeBand?.name || 'Independent Artist',
      created_at: new Date().toISOString(),
      is_synced: false,
    };
    const updatedReviews = [newReviewObj, ...(props.userReviews || [])];
    if (props.setUserReviews) props.setUserReviews(updatedReviews);
    localStorage.setItem('nexus_core_user_reviews', JSON.stringify(updatedReviews));
    if (props.setReviewLeft) props.setReviewLeft(true);
    useNotificationStore.getState().showToast('Review cached securely. Awaiting sync.', 'info');
  };

  const handleAddCrewSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = newCrewName.trim();
    if (!trimmedName) {
      triggerNotification?.('⚠️ Enter a crew member name.');
      return;
    }
    const roleVal = newCrewRole.trim() || 'Crew';
    const nextCrew = [
      ...(Array.isArray(crewMembers) ? crewMembers : []),
      {
        id: Date.now().toString(),
        name: trimmedName,
        role: roleVal,
        contact: newCrewContact.trim(),
        clearanceLevel: newCrewClearance,
      },
    ];
    setCrewMembers(nextCrew);
    triggerNotification?.(`Crew member ${trimmedName} added (${roleVal}).`);
    setNewCrewName('');
    setNewCrewRole('Tour Manager');
    setNewCrewContact('');
    setNewCrewClearance(1);
    setShowAddCrewForm(false);
  };

  // Derived hero & readiness metrics (prefer activeBand URLs directly if hydrated state hasn't switched yet)
  const displayBandName =
    bandInfoName?.trim() || activeBand?.name || activeBand?.band_name || 'Your Band';
  const displayLogo = activeBand?.logo_url || bandLogoUrl || '';
  const displayCover = activeBand?.cover_url || bandCoverUrl || '';
  const bandInitials = displayBandName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w: string) => w[0])
    .join('')
    .toUpperCase();

  const heroGenres =
    safeSelectedMicroGenres.length > 0
      ? safeSelectedMicroGenres.slice(0, 3).join(' / ')
      : Array.isArray(activeBand?.genre_tags) && activeBand.genre_tags.length > 0
      ? activeBand.genre_tags.slice(0, 3).join(' / ')
      : activeBand?.genre && activeBand.genre !== 'Metal / Hardcore'
      ? activeBand.genre
      : '';
  const heroHomebase = bandInfoHomebase?.trim() || activeBand?.homebase || '';
  const heroFounded = bandInfoFoundedYear || activeBand?.founded_year || '';
  const lineupCount = Array.isArray(bandLineup) ? bandLineup.length : 0;
  const crewCount = Array.isArray(crewMembers) ? crewMembers.length : 0;
  const pendingJoinRequests = (props.bandJoinRequests || []).filter(
    (r: any) => r.status === 'pending'
  );

  const hasTechRiderConfigured = Boolean(
    (bandInfoTechRider && bandInfoTechRider.trim()) ||
      (techRiderSpecs?.inputList && techRiderSpecs.inputList.length > 0) ||
      (techRiderSpecs?.backlineRequirements && techRiderSpecs.backlineRequirements.trim()) ||
      (techRiderSpecs?.stagePlotNotes && techRiderSpecs.stagePlotNotes.trim())
  );

  const readinessSteps: ReadinessStep[] = [
    {
      key: 'media',
      label: 'Logo & Cover',
      done: Boolean(displayLogo && displayCover),
      actionLabel: 'Upload Logo & Cover',
      onAction: () => openAndScrollToModule('identity', 'band-settings-identity'),
    },
    {
      key: 'bio',
      label: 'Artist Bio',
      done: Boolean((bandInfoBio || activeBand?.bio || '').trim().length >= 20),
      actionLabel: 'Write Artist Bio',
      onAction: () => openAndScrollToModule('identity', 'band-settings-identity'),
    },
    {
      key: 'booking',
      label: 'Booking Contact',
      done: Boolean(
        (bandInfoBookingEmail || activeBand?.booking_email || '').trim() ||
          (bandInfoBookingPhone || activeBand?.booking_phone || '').trim()
      ),
      actionLabel: 'Add Booking Contact',
      onAction: () => openAndScrollToModule('identity', 'band-settings-identity'),
    },
    {
      key: 'genres',
      label: 'Micro-Genres',
      done: safeSelectedMicroGenres.length > 0,
      actionLabel: 'Pick Micro-Genres',
      onAction: () => openAndScrollToModule('identity', 'band-settings-identity'),
    },
    {
      key: 'releases',
      label: 'Discography',
      done: releasesList.length > 0,
      actionLabel: 'Add First Release',
      onAction: () => openAndScrollToModule('discography', 'band-settings-discography'),
    },
    {
      key: 'rider',
      label: 'Tech Rider',
      done: hasTechRiderConfigured,
      actionLabel: 'Set Tech Rider',
      onAction: () => openAndScrollToModule('identity', 'band-settings-identity'),
    },
  ];

  return (
    <SettingsShell
      workspace="band"
      maxWidthClass="max-w-4xl"
      className="flex flex-col text-left pt-5 sm:pt-7 pb-10 px-1 sm:px-0"
    >
      {/* HERO BAND CONSOLE CARD — KEEPING NEON GREEN CHASE BORDER */}
      <div className="neon-green-chase-border shadow-2xl shadow-black/70 w-full rounded-[1.25rem]">
        <div className="neon-green-chase-content relative overflow-hidden flex flex-col bg-[#0a0a0d]">
          {/* Extended Cover Banner with Smooth Dissolve into #0a0a0d */}
          <div className="relative h-40 sm:h-48 w-full overflow-hidden bg-[#0d0d11]">
            {displayCover ? (
              <img
                src={displayCover}
                alt={`${displayBandName} cover`}
                className="absolute inset-0 w-full h-full object-cover"
                referrerPolicy="no-referrer"
              />
            ) : (
              <div className="absolute inset-0 bg-[#0d0d11]" />
            )}
            {/* Smooth legibility dissolve into #0a0a0d */}
            <div className="absolute inset-0 bg-gradient-to-b from-black/25 via-transparent via-35% to-[#0a0a0d] pointer-events-none" />
            <div className="absolute inset-x-0 bottom-0 h-28 bg-gradient-to-t from-[#0a0a0d] via-[#0a0a0d]/85 via-40% to-transparent pointer-events-none" />

            {/* Top-right verification status pill */}
            <div className="absolute top-3.5 right-3.5 z-20 flex items-center gap-2">
              {isVerifiedState ? (
                <span className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#0a0a0d]/85 backdrop-blur-md border ${BAND_OBSIDIAN_THEME.border} ${BAND_OBSIDIAN_THEME.text} text-[10px] font-mono font-bold uppercase tracking-wider`}>
                  <BadgeCheck className="w-3.5 h-3.5" />
                  Verified Artist
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => openAndScrollToModule('identity', 'band-settings-identity')}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#0a0a0d]/85 hover:bg-[#111116] backdrop-blur-md border border-amber-500/35 text-amber-300 text-[10px] font-mono font-bold uppercase tracking-wider transition-colors cursor-pointer"
                >
                  <ShieldAlert className="w-3.5 h-3.5 text-amber-400" />
                  Unverified
                </button>
              )}
            </div>
          </div>

          {/* Hero Identity Body */}
          <div className="relative z-10 px-4 sm:px-6 pb-5 pt-1 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
              <div className="flex items-end gap-4 min-w-0">
                {/* Clean Framed Band Logo overlapping extended cover */}
                <button
                  type="button"
                  title="Edit band profile & switcher details"
                  onClick={() => {
                    setEditingBand(activeBand);
                    setIsBandModalOpen(true);
                  }}
                  className={`relative group/logo -mt-16 sm:-mt-20 shrink-0 rounded-full p-[2px] bg-[#111116] border-2 ${BAND_OBSIDIAN_THEME.borderStrong} shadow-xl shadow-black/80 transition-transform duration-200 hover:scale-[1.03] cursor-pointer focus:outline-none`}
                >
                  <div className="w-20 h-20 sm:w-24 sm:h-24 rounded-full bg-[#0a0a0d] border-2 border-[#0a0a0d] overflow-hidden flex items-center justify-center relative">
                    {displayLogo ? (
                      <img
                        src={displayLogo}
                        alt={displayBandName}
                        className="w-full h-full object-cover"
                        referrerPolicy="no-referrer"
                      />
                    ) : (
                      <span className={`font-mono font-black text-xl ${BAND_OBSIDIAN_THEME.text}`}>
                        {bandInitials || 'BN'}
                      </span>
                    )}
                    <div className="absolute inset-0 bg-black/55 flex items-center justify-center opacity-0 group-hover/logo:opacity-100 transition-opacity">
                      <Camera className="w-5 h-5 text-emerald-300" />
                    </div>
                  </div>
                </button>

                <div className="min-w-0 pb-0.5">
                  <h2 className="text-xl sm:text-2xl font-black text-white tracking-tight leading-tight truncate">
                    {displayBandName}
                  </h2>
                  <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 mt-1 text-[11px] font-mono text-zinc-400">
                    {heroGenres && (
                      <span className="text-emerald-300/90 font-semibold truncate max-w-[260px]">
                        {heroGenres}
                      </span>
                    )}
                    {heroGenres && heroHomebase && (
                      <span aria-hidden="true" className="text-zinc-600">
                        ·
                      </span>
                    )}
                    {heroHomebase && <span>{heroHomebase}</span>}
                    {(heroGenres || heroHomebase) && heroFounded && (
                      <span aria-hidden="true" className="text-zinc-600">
                        ·
                      </span>
                    )}
                    {heroFounded && <span className="tabular-nums">Est. {heroFounded}</span>}
                  </div>
                </div>
              </div>

              {/* Hero Quick Actions */}
              <div className="flex items-center gap-2 flex-wrap shrink-0">
                <button
                  type="button"
                  onClick={() => openAndScrollToModule('identity', 'band-settings-identity')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-zinc-950 font-mono font-black text-[11px] uppercase tracking-wider transition-colors active:scale-[0.98] cursor-pointer"
                >
                  <Edit2 className="w-3.5 h-3.5" />
                  Edit Brand
                </button>
                <button
                  type="button"
                  onClick={handleDownloadEpkPdf}
                  disabled={isExportingEpk}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/[0.04] hover:bg-emerald-950/40 border border-white/[0.1] hover:border-emerald-500/40 text-zinc-200 hover:text-emerald-200 font-mono font-bold text-[11px] uppercase tracking-wider transition-all active:scale-[0.98] cursor-pointer disabled:opacity-50"
                >
                  <Download className="w-3.5 h-3.5 text-emerald-400" />
                  {isExportingEpk ? 'Exporting...' : 'EPK PDF'}
                </button>
              </div>
            </div>

            {/* Compact Recessed Roster & Catalog Strip */}
            <div className="grid grid-cols-3 divide-x divide-white/[0.07] rounded-xl bg-white/[0.025] border border-white/[0.07] overflow-hidden">
              <button
                type="button"
                onClick={() => {
                  setIsLineupCollapsed(false);
                  openAndScrollToModule('identity', 'band-settings-identity');
                }}
                className="px-3 py-2 text-left hover:bg-emerald-950/20 transition-colors cursor-pointer"
              >
                <div className="text-sm font-mono font-black tabular-nums text-white">
                  {lineupCount}
                </div>
                <div className="text-[9.5px] font-mono uppercase tracking-wider text-zinc-500">
                  Lineup
                </div>
              </button>
              <button
                type="button"
                onClick={() => openAndScrollToModule('discography', 'band-settings-discography')}
                className="px-3 py-2 text-left hover:bg-emerald-950/20 transition-colors cursor-pointer"
              >
                <div className="text-sm font-mono font-black tabular-nums text-white">
                  {releasesList.length}
                </div>
                <div className="text-[9.5px] font-mono uppercase tracking-wider text-zinc-500">
                  Releases
                </div>
              </button>
              <button
                type="button"
                onClick={() => openAndScrollToModule('crew', 'band-settings-crew')}
                className="px-3 py-2 text-left hover:bg-emerald-950/20 transition-colors cursor-pointer"
              >
                <div className="text-sm font-mono font-black tabular-nums text-white">
                  {crewCount}
                </div>
                <div className="text-[9.5px] font-mono uppercase tracking-wider text-zinc-500">
                  Tour Crew
                </div>
              </button>
            </div>

            {/* EPK Readiness Progress Bar */}
            <BandEpkReadinessMeter steps={readinessSteps} />
          </div>
        </div>
      </div>

      {/* GROUP 1: BRAND & CATALOG */}
      <SettingsSectionGroup
        label="Brand & Catalog"
        description="Public profile identity, EPK, and official discography"
      >
        <SettingsModuleCard
          id="band-settings-identity"
          title="Band Identity & EPK"
          subtitle="Logo, cover art, bio, links, genres, tech rider & artist verification"
          icon={<Sliders className="w-4 h-4" />}
          isExpanded={openModules.identity}
          onToggle={() => toggleModule('identity')}
          badge={
            <div className="flex items-center gap-1.5">
              {hasUnsavedChanges && (
                <span className="px-2 py-0.5 rounded-md bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 text-[9px] font-mono font-bold uppercase tracking-wider">
                  Unsaved
                </span>
              )}
              {isVerifiedState ? (
                <span className="hidden sm:inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-500/10 border border-emerald-500/25 text-emerald-400 text-[9px] font-mono font-bold uppercase tracking-wider">
                  <CheckCircle2 className="w-3 h-3" /> Verified
                </span>
              ) : (
                <span className="hidden sm:inline-flex items-center px-2 py-0.5 rounded-md bg-amber-500/10 border border-amber-500/25 text-amber-400 text-[9px] font-mono font-bold uppercase tracking-wider">
                  Unverified
                </span>
              )}
            </div>
          }
        >
          <div
            className="p-4 sm:p-5 space-y-6"
            onChangeCapture={() => {
              hasUserEditedRef.current = true;
            }}
            onDropCapture={() => {
              hasUserEditedRef.current = true;
            }}
            onClickCapture={(e) => {
              const target = e.target as HTMLElement | null;
              if (target && target.closest('button')) {
                hasUserEditedRef.current = true;
              }
            }}
          >
            {pendingBannerSummary.visible && (
              <div
                data-testid="band-identity-pending-banner"
                className="flex items-start gap-2.5 p-3 rounded-xl bg-[#0d0d11] border border-amber-500/35 text-amber-300"
              >
                <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <div className="text-[11px] font-mono font-bold uppercase tracking-wider text-amber-300">
                    {pendingBannerSummary.headline}
                  </div>
                  <p className="text-[10.5px] text-zinc-400 mt-0.5 leading-snug">
                    Band name, handle/slug, and ownership changes require admin review before going live. All other profile fields publish immediately.
                  </p>
                </div>
              </div>
            )}

            {/* LIVE VISUAL MEDIA STUDIO (Cover + Logo Interactive Preview) */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <label className={LABEL_CLASS}>Live Cover & Logo Studio</label>
                <span className="text-[10px] font-mono text-zinc-500">
                  Click or drop directly onto banner or logo
                </span>
              </div>

              <div className="rounded-2xl border border-white/[0.09] bg-[#0a0a0d] overflow-hidden shadow-lg">
                {/* Interactive Cover Dropzone */}
                <div
                  onDragEnter={(e) => {
                    e.preventDefault();
                    setCoverUploaderDragActive(true);
                  }}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setCoverUploaderDragActive(true);
                  }}
                  onDragLeave={(e) => {
                    e.preventDefault();
                    setCoverUploaderDragActive(false);
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    setCoverUploaderDragActive(false);
                    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
                      handleBandInfoCoverUpload(e.dataTransfer.files[0]);
                    }
                  }}
                  onClick={() => bandInfoCoverFileInputRef.current?.click()}
                  className={`relative h-36 sm:h-44 w-full cursor-pointer overflow-hidden group/cover transition-all ${
                    coverUploaderDragActive
                      ? 'ring-2 ring-inset ring-emerald-400 bg-emerald-950/30'
                      : 'bg-[#0d0d11]'
                  }`}
                >
                  {displayCover ? (
                    <img
                      src={displayCover}
                      alt="Cover Preview"
                      className="absolute inset-0 w-full h-full object-cover group-hover/cover:scale-[1.02] transition-transform duration-300"
                      referrerPolicy="no-referrer"
                    />
                  ) : (
                    <div className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 text-zinc-500">
                      <Upload className="w-5 h-5 text-emerald-400/70" />
                      <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-zinc-400">
                        Drop or click to upload cover banner
                      </span>
                    </div>
                  )}

                  <div className="absolute inset-0 bg-gradient-to-b from-black/25 via-transparent via-35% to-[#0a0a0d] pointer-events-none" />
                  <div className="absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-[#0a0a0d] via-[#0a0a0d]/75 to-transparent pointer-events-none" />

                  <div className="absolute top-3 right-3 z-10 inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#0a0a0d]/80 group-hover/cover:bg-emerald-500 group-hover/cover:text-zinc-950 border border-white/[0.14] text-zinc-200 text-[10px] font-mono font-bold uppercase tracking-wider backdrop-blur-md transition-colors">
                    <Upload className="w-3 h-3" />
                    {coverUploaderDragActive ? 'Drop Cover' : 'Change Cover'}
                  </div>

                  <input
                    type="file"
                    accept="image/*"
                    ref={bandInfoCoverFileInputRef}
                    onChange={(e) => {
                      if (e.target.files && e.target.files[0]) {
                        handleBandInfoCoverUpload(e.target.files[0]);
                      }
                    }}
                    className="hidden"
                  />
                </div>

                {/* Overlapping Interactive Logo Dropzone + Live Identity Preview */}
                <div className="px-4 pb-4 pt-1 flex items-end gap-3.5 relative">
                  <div
                    onDragEnter={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setLogoUploaderDragActive(true);
                    }}
                    onDragOver={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setLogoUploaderDragActive(true);
                    }}
                    onDragLeave={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setLogoUploaderDragActive(false);
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setLogoUploaderDragActive(false);
                      if (e.dataTransfer.files && e.dataTransfer.files[0]) {
                        handleBandInfoLogoUpload(e.dataTransfer.files[0]);
                      }
                    }}
                    onClick={(e) => {
                      e.stopPropagation();
                      bandInfoLogoFileInputRef.current?.click();
                    }}
                    className={`relative -mt-12 shrink-0 w-20 h-20 rounded-full p-[2px] bg-[#111116] border-2 ${BAND_OBSIDIAN_THEME.borderStrong} cursor-pointer group/logodrop transition-transform hover:scale-[1.03] ${
                      logoUploaderDragActive
                        ? 'ring-2 ring-emerald-400 scale-105'
                        : ''
                    }`}
                    title="Click or drop image to update Band Logo"
                  >
                    <div className="w-full h-full rounded-full bg-[#0a0a0d] border-2 border-[#0a0a0d] overflow-hidden flex items-center justify-center relative">
                      {displayLogo ? (
                        <img
                          src={displayLogo}
                          alt="Logo Preview"
                          className="w-full h-full object-cover"
                          referrerPolicy="no-referrer"
                        />
                      ) : (
                        <span className="font-mono font-black text-base text-emerald-400">
                          {bandInitials || 'BN'}
                        </span>
                      )}
                      <div className="absolute inset-0 bg-black/55 opacity-0 group-hover/logodrop:opacity-100 transition-opacity flex items-center justify-center">
                        <Camera className="w-4 h-4 text-emerald-300" />
                      </div>
                    </div>
                    <span className="absolute -bottom-0.5 -right-0.5 w-6 h-6 rounded-full bg-emerald-400 text-zinc-950 border-2 border-[#0a0a0d] flex items-center justify-center shadow-md">
                      <Camera className="w-3 h-3" />
                    </span>
                    <input
                      type="file"
                      accept="image/*"
                      ref={bandInfoLogoFileInputRef}
                      onChange={(e) => {
                        if (e.target.files && e.target.files[0]) {
                          handleBandInfoLogoUpload(e.target.files[0]);
                        }
                      }}
                      className="hidden"
                    />
                  </div>

                  <div className="min-w-0 flex-1 pb-0.5">
                    <div className="text-sm font-black text-white truncate">
                      {displayBandName}
                    </div>
                    <div className="text-[10px] font-mono text-zinc-500 truncate">
                      Live public card preview · Tap logo or banner to replace
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Core Identity Fields */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
              <div className="space-y-1.5">
                <label className={`${LABEL_CLASS} flex items-center justify-between gap-1`}>
                  <span>Band / Artist Name</span>
                  <span className="text-[9px] font-mono text-amber-400/90 uppercase tracking-wide">
                    Review
                  </span>
                </label>
                <input
                  type="text"
                  value={bandInfoName}
                  onChange={(e) => setBandInfoName(e.target.value)}
                  placeholder="e.g. Virulent Excision"
                  className={INPUT_CLASS}
                />
              </div>

              <div className="space-y-1.5">
                <label className={LABEL_CLASS}>Homebase / Location</label>
                <input
                  type="text"
                  value={bandInfoHomebase}
                  onChange={(e) => setBandInfoHomebase(e.target.value)}
                  placeholder="e.g. Austin, TX"
                  className={INPUT_CLASS}
                />
              </div>

              <div className="space-y-1.5">
                <label className={LABEL_CLASS}>Founded Year</label>
                <input
                  type="text"
                  value={bandInfoFoundedYear}
                  onChange={(e) => setBandInfoFoundedYear(e.target.value)}
                  placeholder="e.g. 2018"
                  className={INPUT_CLASS}
                />
              </div>

              <div className="space-y-1.5">
                <label className={`${LABEL_CLASS} flex items-center justify-between gap-1`}>
                  <span>Custom URL Slug</span>
                  <span className="text-[9px] font-mono text-amber-400/90 uppercase tracking-wide">
                    Review
                  </span>
                </label>
                <input
                  type="text"
                  value={bandInfoCustomSlug}
                  onChange={(e) =>
                    setBandInfoCustomSlug && setBandInfoCustomSlug(e.target.value)
                  }
                  placeholder="e.g. virulent-excision"
                  className={INPUT_CLASS}
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label className={LABEL_CLASS}>Artist Bio / Description</label>
              <textarea
                value={bandInfoBio}
                onChange={(e) => setBandInfoBio && setBandInfoBio(e.target.value)}
                placeholder="Write a tight press bio for promoters, labels, and fans..."
                className={`${INPUT_CLASS} min-h-[84px] resize-y`}
              />
            </div>

            {/* Booking & Press Contact */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 pt-2 border-t border-white/[0.06]">
              <div className="space-y-1.5">
                <label className={LABEL_CLASS}>Booking Representative Email</label>
                <input
                  type="email"
                  value={bandInfoBookingEmail}
                  onChange={(e) =>
                    setBandInfoBookingEmail && setBandInfoBookingEmail(e.target.value)
                  }
                  placeholder="booking@artist.com"
                  className={INPUT_CLASS}
                />
              </div>

              <div className="space-y-1.5">
                <label className={LABEL_CLASS}>Booking Representative Phone</label>
                <input
                  type="tel"
                  value={bandInfoBookingPhone}
                  onChange={(e) =>
                    setBandInfoBookingPhone && setBandInfoBookingPhone(e.target.value)
                  }
                  placeholder="+1 (555) 019-2831"
                  className={INPUT_CLASS}
                />
              </div>
            </div>

            {/* Official Links & Touring Rig */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5 pt-2 border-t border-white/[0.06]">
              <div className="space-y-1.5">
                <label className={LABEL_CLASS}>Spotify Artist URL</label>
                <input
                  type="url"
                  value={bandSpotifyInput}
                  onChange={(e) => setBandSpotifyInput(e.target.value)}
                  placeholder="https://open.spotify.com/artist/..."
                  className={`${INPUT_CLASS} font-mono`}
                />
              </div>

              <div className="space-y-1.5">
                <label className={LABEL_CLASS}>Bandcamp Official URL</label>
                <input
                  type="url"
                  value={bandBandcampInput}
                  onChange={(e) => setBandBandcampInput(e.target.value)}
                  placeholder="https://band.bandcamp.com"
                  className={`${INPUT_CLASS} font-mono`}
                />
              </div>

              <div className="space-y-1.5">
                <label className={LABEL_CLASS}>Metal-Archives URL</label>
                <input
                  type="url"
                  value={bandInfoMetalArchivesUrl}
                  onChange={(e) =>
                    setBandInfoMetalArchivesUrl &&
                    setBandInfoMetalArchivesUrl(e.target.value)
                  }
                  placeholder="https://www.metal-archives.com/bands/..."
                  className={`${INPUT_CLASS} font-mono`}
                />
              </div>

              <div className="space-y-1.5">
                <label className={LABEL_CLASS}>Featured YouTube Link</label>
                <input
                  type="url"
                  value={bandInfoYoutubeVideo}
                  onChange={(e) =>
                    setBandInfoYoutubeVideo && setBandInfoYoutubeVideo(e.target.value)
                  }
                  placeholder="https://youtube.com/watch?v=..."
                  className={INPUT_CLASS}
                />
              </div>

              <div className="space-y-1.5">
                <label className={LABEL_CLASS}>External Tech Rider Link</label>
                <input
                  type="text"
                  value={bandInfoTechRider}
                  onChange={(e) =>
                    setBandInfoTechRider && setBandInfoTechRider(e.target.value)
                  }
                  placeholder="https://drive.google.com/..."
                  className={INPUT_CLASS}
                />
              </div>

              <div className="space-y-1.5">
                <label className={LABEL_CLASS}>Touring Rig / Vehicle</label>
                <input
                  type="text"
                  value={bandInfoTourVehicle}
                  onChange={(e) =>
                    setBandInfoTourVehicle && setBandInfoTourVehicle(e.target.value)
                  }
                  placeholder="e.g. 15-Passenger Van + Trailer"
                  className={INPUT_CLASS}
                />
              </div>
            </div>

            {/* Structured Tech & Hospitality Rider Sheet */}
            <div className="pt-2 border-t border-white/[0.06]">
              <TechRiderEditor value={techRiderSpecs} onChange={setTechRiderSpecs} />
            </div>

            {/* Optional Band Primary Scene Selector */}
            <div className="pt-2 border-t border-white/[0.06]">
              <PrimarySceneSelector
                value={bandSceneCategory}
                onChange={handleSaveBandSceneCategory}
                portalRole="band"
                activeWorkspace="band"
                title="What's your band's primary scene?"
                subtitle="Optional — helps fans in matching scenes discover your posts and Nexus Radio tracks. Micro-genres below remain untouched."
                saving={isSavingBandScene}
                savedLabel={bandSceneCategory ? getSceneCategoryLabel(bandSceneCategory) : null}
              />
            </div>

            {/* Micro-Genre Matrix (Strict Emerald Discipline) */}
            <div className="space-y-2.5 pt-2 border-t border-white/[0.06]">
              <div className="flex items-center justify-between gap-2">
                <label className={LABEL_CLASS}>Primary Micro-Genres (Max 3)</label>
                <span className="text-[10px] font-mono font-bold text-zinc-500 tabular-nums">
                  {safeSelectedMicroGenres.length}/3 Selected
                </span>
              </div>

              <div className="bg-[#0a0a0d] border border-white/[0.08] rounded-2xl p-3.5 space-y-3">
                <div className="flex gap-1.5 overflow-x-auto pb-1 scrollbar-thin scrollbar-thumb-zinc-800">
                  {GENRE_CLUSTERS.map((cluster, idx) => (
                    <button
                      key={`${cluster.name}-${idx}`}
                      type="button"
                      onClick={() => setActiveClusterIdx(idx)}
                      className={`px-3 py-1.5 text-[9.5px] font-mono font-bold uppercase rounded-lg border shrink-0 transition-all cursor-pointer ${
                        activeClusterIdx === idx
                          ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40'
                          : 'bg-white/[0.02] border-white/[0.07] text-zinc-400 hover:text-zinc-200 hover:border-white/[0.15]'
                      }`}
                    >
                      {cluster.name}
                    </button>
                  ))}
                </div>

                <div className="flex flex-wrap gap-1.5 p-3 bg-[#111116] rounded-xl border border-white/[0.06] min-h-[100px]">
                  {GENRE_CLUSTERS[activeClusterIdx].genres.map((genre, gIdx) => {
                    const isSelected = safeSelectedMicroGenres.includes(genre);
                    return (
                      <button
                        key={`settings-genre-cluster-${activeClusterIdx}-${gIdx}-${genre}`}
                        type="button"
                        onClick={() => handleMicroGenreSelect(genre)}
                        className={`px-2.5 py-1 rounded-lg text-[9.5px] font-mono font-bold border transition-all cursor-pointer ${
                          isSelected
                            ? 'bg-emerald-400/15 text-emerald-300 border-emerald-400/45'
                            : 'bg-white/[0.02] text-zinc-400 border-white/[0.07] hover:bg-white/[0.05] hover:text-zinc-200'
                        }`}
                      >
                        {genre}
                      </button>
                    );
                  })}
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[10px] font-mono px-1">
                  <div className="text-zinc-400 truncate flex-1">
                    <span className="text-zinc-500 uppercase tracking-wider mr-1.5">
                      Selected:
                    </span>
                    {safeSelectedMicroGenres.length > 0 ? (
                      <span className="text-emerald-400 font-bold">
                        {safeSelectedMicroGenres.join(' · ')}
                      </span>
                    ) : (
                      <span className="text-zinc-600 italic">None selected</span>
                    )}
                  </div>
                  {safeSelectedMicroGenres.length > 0 && (
                    <button
                      type="button"
                      onClick={() => props.setSelectedMicroGenres?.([])}
                      className="px-2.5 py-1 bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 border border-rose-500/25 rounded-lg font-bold uppercase text-[9px] tracking-wider transition-colors cursor-pointer self-start sm:self-auto"
                    >
                      Clear All
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* Touring Lineup / Members */}
            <div className="space-y-3 pt-2 border-t border-white/[0.06]">
              <button
                type="button"
                className="w-full flex items-center justify-between p-3 rounded-xl bg-[#0a0a0d] border border-white/[0.08] hover:border-emerald-500/30 transition-all cursor-pointer select-none"
                onClick={() => setIsLineupCollapsed(!isLineupCollapsed)}
              >
                <div className="flex items-center gap-2">
                  <span className="text-[11px] font-mono text-zinc-200 uppercase tracking-widest font-bold">
                    Touring Lineup & Members
                  </span>
                  <span className="text-[10px] text-emerald-300 font-mono font-bold bg-emerald-500/15 px-2 py-0.5 rounded-md border border-emerald-500/25 tabular-nums">
                    {lineupCount}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-[9.5px] font-mono text-zinc-500 uppercase tracking-wider hidden sm:inline">
                    {isLineupCollapsed ? 'Expand Roster' : 'Collapse'}
                  </span>
                  {isLineupCollapsed ? (
                    <ChevronDown className="w-4 h-4 text-zinc-400" />
                  ) : (
                    <ChevronUp className="w-4 h-4 text-emerald-400" />
                  )}
                </div>
              </button>

              {!isLineupCollapsed && (
                <div className="space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {(Array.isArray(bandLineup) ? bandLineup : []).map(
                      (member: any, index: number) => {
                        const standardRoles = [
                          'Vocals',
                          'Guitars',
                          'Bass',
                          'Drums',
                          'Keyboards',
                        ];
                        const isCustom =
                          member.role && !standardRoles.includes(member.role);

                        return (
                          <div
                            key={
                              member.id
                                ? `lineup-mem-${member.id}-${index}`
                                : `lineup-mem-${index}`
                            }
                            className="bg-[#0a0a0d] border border-white/[0.08] hover:border-emerald-500/25 rounded-xl p-3.5 space-y-3 relative transition-colors"
                          >
                            <button
                              type="button"
                              onClick={() => {
                                const updatedLineup = bandLineup.filter(
                                  (_: any, i: number) => i !== index
                                );
                                setBandLineup(updatedLineup);
                              }}
                              className="absolute top-2.5 right-2.5 text-zinc-500 hover:text-rose-400 p-1.5 rounded-lg hover:bg-rose-500/10 transition-colors cursor-pointer"
                              title="Remove member"
                              aria-label="Remove lineup member"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>

                            <div className="space-y-2.5">
                              <div>
                                <span className="text-[9px] font-mono uppercase text-zinc-500 block mb-1 tracking-wider font-bold">
                                  Member Name
                                </span>
                                <input
                                  type="text"
                                  value={member?.name || ''}
                                  onChange={(e) => {
                                    const updatedLineup = bandLineup.map(
                                      (m: any, i: number) =>
                                        i === index ? { ...m, name: e.target.value } : m
                                    );
                                    setBandLineup(updatedLineup);
                                  }}
                                  placeholder="e.g. Alex"
                                  className={INPUT_CLASS}
                                />
                              </div>

                              <div>
                                <span className="text-[9px] font-mono uppercase text-zinc-500 block mb-1 tracking-wider font-bold">
                                  Role
                                </span>
                                <div className="flex flex-col gap-2">
                                  <select
                                    value={isCustom ? 'Custom' : member.role || 'Vocals'}
                                    onChange={(e) => {
                                      const selectedVal = e.target.value;
                                      const updatedLineup = bandLineup.map(
                                        (m: any, i: number) => {
                                          if (i === index) {
                                            return {
                                              ...m,
                                              role:
                                                selectedVal === 'Custom'
                                                  ? ''
                                                  : selectedVal,
                                            };
                                          }
                                          return m;
                                        }
                                      );
                                      setBandLineup(updatedLineup);
                                    }}
                                    className={`${INPUT_CLASS} font-mono cursor-pointer`}
                                  >
                                    <option value="Vocals">Vocals</option>
                                    <option value="Guitars">Guitars</option>
                                    <option value="Bass">Bass</option>
                                    <option value="Drums">Drums</option>
                                    <option value="Keyboards">Keyboards</option>
                                    <option value="Custom">Custom...</option>
                                  </select>

                                  {(isCustom ||
                                    !member.role ||
                                    !standardRoles.includes(member.role)) && (
                                    <input
                                      type="text"
                                      value={member.role || ''}
                                      onChange={(e) => {
                                        const updatedLineup = bandLineup.map(
                                          (m: any, i: number) =>
                                            i === index
                                              ? { ...m, role: e.target.value }
                                              : m
                                        );
                                        setBandLineup(updatedLineup);
                                      }}
                                      placeholder="e.g. Synth, Violin, Management"
                                      className={INPUT_CLASS}
                                    />
                                  )}
                                </div>
                              </div>

                              <div>
                                <span className="text-[9px] font-mono uppercase text-zinc-500 block mb-1 tracking-wider font-bold">
                                  Security Clearance
                                </span>
                                <select
                                  value={member.clearanceLevel || 5}
                                  onChange={(e) => {
                                    const updatedLineup = bandLineup.map(
                                      (m: any, i: number) =>
                                        i === index
                                          ? {
                                              ...m,
                                              clearanceLevel: Number(e.target.value),
                                            }
                                          : m
                                    );
                                    setBandLineup(updatedLineup);
                                  }}
                                  className={`${INPUT_CLASS} font-mono cursor-pointer`}
                                >
                                  <option value="1">
                                    Lvl 1 - Temp (Read Events/Social)
                                  </option>
                                  <option value="2">
                                    Lvl 2 - Staff (+ POS checkout sales)
                                  </option>
                                  <option value="3">
                                    Lvl 3 - Rep (+ Write Inventory/Social)
                                  </option>
                                  <option value="4">
                                    Lvl 4 - Partner (+ Finance access)
                                  </option>
                                  <option value="5">
                                    Lvl 5 - Owner (Unrestricted access)
                                  </option>
                                </select>
                              </div>
                            </div>
                          </div>
                        );
                      }
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      const newMember = {
                        id:
                          'l_' +
                          Date.now() +
                          '_' +
                          Math.random().toString(36).substr(2, 4),
                        name: '',
                        role: 'Vocals',
                        clearanceLevel: 5,
                        inviteStatus: 'accepted',
                      };
                      setBandLineup([
                        ...(Array.isArray(bandLineup) ? bandLineup : []),
                        newMember,
                      ]);
                    }}
                    className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 bg-white/[0.03] hover:bg-emerald-500/15 border border-white/[0.1] hover:border-emerald-500/35 text-emerald-300 rounded-xl text-[10px] font-mono font-bold uppercase tracking-widest transition-all cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add Lineup Member</span>
                  </button>
                </div>
              )}
            </div>

            {/* Official Artist Verification & Claim */}
            <div className="bg-[#0a0a0d] border border-white/[0.08] rounded-2xl p-4 space-y-3.5">
              <div className="flex items-center justify-between gap-3 border-b border-white/[0.06] pb-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div
                    className={`p-2 rounded-xl border shrink-0 ${
                      isVerifiedState
                        ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'
                        : 'bg-amber-500/10 text-amber-400 border-amber-500/30'
                    }`}
                  >
                    {isVerifiedState ? (
                      <ShieldCheck className="w-4 h-4" />
                    ) : (
                      <ShieldAlert className="w-4 h-4" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <h4 className="text-xs font-mono font-bold uppercase tracking-wider text-white truncate">
                      Official Artist Verification
                    </h4>
                    <p className="text-[10px] font-mono text-zinc-400 truncate">
                      {isVerifiedState
                        ? 'Verified Official Artist Profile'
                        : 'Currently Listed as Unverified / Fan Managed'}
                    </p>
                  </div>
                </div>

                {isVerifiedState ? (
                  <span className="bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 text-[9px] font-mono font-bold px-2.5 py-1 rounded-lg uppercase tracking-widest flex items-center gap-1 shrink-0">
                    <CheckCircle2 className="w-3 h-3" /> Verified
                  </span>
                ) : (
                  <span className="bg-amber-500/10 border border-amber-500/30 text-amber-400 text-[9px] font-mono font-bold px-2.5 py-1 rounded-lg uppercase tracking-widest shrink-0">
                    Fan Managed
                  </span>
                )}
              </div>

              {!isVerifiedState ? (
                <div className="space-y-3">
                  <p className="text-xs text-zinc-400 leading-relaxed">
                    Unverified profiles carry a{' '}
                    <span className="text-amber-400 font-mono font-bold">
                      FAN MANAGED
                    </span>{' '}
                    badge. Connect your Spotify Artist URI, Apple Music, or Bandcamp
                    account below to verify official ownership.
                  </p>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[9.5px] font-mono text-zinc-400 uppercase tracking-wider mb-1 font-bold">
                        Verification Source
                      </label>
                      <select
                        value={verificationPlatformInput}
                        onChange={(e) => setVerificationPlatformInput(e.target.value)}
                        className={`${INPUT_CLASS} font-mono cursor-pointer`}
                      >
                        <option value="Spotify Official Artist">
                          Spotify Official Artist URI
                        </option>
                        <option value="Apple Music Artist Link">
                          Apple Music Artist URL
                        </option>
                        <option value="Bandcamp Account">
                          Bandcamp Official Account
                        </option>
                        <option value="Record Label Accreditation">
                          Record Label Accreditation
                        </option>
                        <option value="Official Band Website">
                          Official Band Website / Domain
                        </option>
                        <option value="Direct Management Claim">
                          Direct Official Owner Claim
                        </option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-[9.5px] font-mono text-zinc-400 uppercase tracking-wider mb-1 font-bold">
                        Verification Link / URI
                      </label>
                      <input
                        type="text"
                        value={verificationUrlInput}
                        onChange={(e) => setVerificationUrlInput(e.target.value)}
                        placeholder="e.g. spotify:artist:1x9... or URL"
                        className={`${INPUT_CLASS} font-mono`}
                      />
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setIsVerifiedState(true);
                      if (props.triggerNotification) {
                        props.triggerNotification(
                          `🛡️ Band profile officially verified via ${verificationPlatformInput}!`
                        );
                      }
                    }}
                    className="w-full py-2.5 bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/40 rounded-xl text-[10.5px] font-mono font-bold uppercase tracking-widest transition-all cursor-pointer flex items-center justify-center gap-1.5"
                  >
                    <BadgeCheck className="w-4 h-4" />
                    <span>Verify & Claim Official Profile</span>
                  </button>
                </div>
              ) : (
                <div className="flex items-center justify-between gap-2 pt-0.5 flex-wrap">
                  <div className="text-[10.5px] font-mono text-zinc-400">
                    <span className="text-zinc-500 uppercase tracking-wider">
                      Verified via:{' '}
                    </span>
                    <span className="text-emerald-400 font-bold">
                      {verificationPlatformInput}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setIsVerifiedState(false);
                      if (props.triggerNotification) {
                        props.triggerNotification(
                          '⚠️ Verification status reset to Fan Managed.'
                        );
                      }
                    }}
                    className="text-[10px] font-mono text-zinc-500 hover:text-rose-400 underline cursor-pointer"
                  >
                    Reset Verification
                  </button>
                </div>
              )}
            </div>

            {/* Primary Save & Export Footer */}
            <div className="pt-2 flex flex-col sm:flex-row gap-2.5">
              <button
                type="button"
                onClick={handleBandInfoSubmit}
                disabled={isSavingBand}
                className="flex-1 py-3 bg-emerald-400 hover:bg-emerald-300 text-zinc-950 font-black font-mono text-xs uppercase tracking-widest rounded-xl transition-all shadow-[0_8px_24px_-6px_rgba(16,185,129,0.45)] active:scale-[0.99] cursor-pointer flex items-center justify-center gap-2 disabled:opacity-60"
              >
                <Save className="w-4 h-4" />
                <span>{isSavingBand ? 'Saving Changes...' : 'Save Band Profile'}</span>
              </button>
              <button
                type="button"
                onClick={handleDownloadEpkPdf}
                disabled={isExportingEpk}
                className="sm:w-56 py-3 px-4 bg-white/[0.03] hover:bg-emerald-950/35 border border-white/[0.1] hover:border-emerald-500/40 text-zinc-200 hover:text-emerald-200 font-bold font-mono text-xs uppercase tracking-widest rounded-xl transition-all active:scale-[0.99] cursor-pointer flex items-center justify-center gap-2 disabled:opacity-50"
              >
                <Download className="w-4 h-4 text-emerald-400" />
                <span>{isExportingEpk ? 'Generating EPK...' : 'Download EPK PDF'}</span>
              </button>
            </div>
          </div>
        </SettingsModuleCard>

        {/* DISCOGRAPHY & RELEASES */}
        <SettingsModuleCard
          id="band-settings-discography"
          title="Discography & Releases"
          subtitle="Manage albums, EPs, tracklists, lyrics & storefront links"
          icon={<Disc className="w-4 h-4" />}
          isExpanded={openModules.discography}
          onToggle={() => toggleModule('discography')}
          badge={
            <span className="px-2 py-0.5 rounded-md bg-white/[0.04] border border-white/[0.09] text-zinc-300 text-[9.5px] font-mono font-bold tabular-nums">
              {releasesList.length} {releasesList.length === 1 ? 'Release' : 'Releases'}
            </span>
          }
        >
          <div className="p-4 sm:p-5 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-xs font-mono font-bold text-emerald-400 uppercase tracking-wider">
                  Official Release Catalog
                </h3>
                <p className="text-[11px] text-zinc-400 mt-0.5">
                  Releases publish directly to your public profile card and EPK export.
                </p>
              </div>
              {!editingRelease && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingRelease({
                      id: `rel-${Date.now()}`,
                      title: '',
                      type: 'Album',
                      releaseDate: new Date().toISOString().split('T')[0],
                      label: props.activeBand?.label || '',
                      coverUrl: '',
                      coverImage: '',
                      catalogId: '',
                      tracks: [],
                    });
                  }}
                  className="px-3.5 py-2 bg-emerald-400 hover:bg-emerald-300 text-zinc-950 font-mono font-black text-[10.5px] uppercase tracking-wider rounded-xl transition-all flex items-center justify-center gap-1.5 shadow-[0_8px_20px_-6px_rgba(16,185,129,0.4)] active:scale-95 cursor-pointer shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" /> Add Release
                </button>
              )}
            </div>

            {!editingRelease ? (
              isReleasesLoading ? (
                <div className="py-8 text-center space-y-2">
                  <div className="w-6 h-6 border-2 border-emerald-400 border-t-transparent rounded-full animate-spin mx-auto" />
                  <p className="text-[10.5px] text-zinc-500 font-mono">
                    Loading release catalog...
                  </p>
                </div>
              ) : releasesList.length === 0 ? (
                <div className="border border-white/[0.07] rounded-2xl p-8 text-center space-y-2.5 bg-[#0a0a0d]">
                  <Disc className="w-9 h-9 text-zinc-600 mx-auto" />
                  <p className="text-xs text-zinc-300 font-mono font-bold">
                    No releases in catalog yet
                  </p>
                  <p className="text-[11px] text-zinc-500 max-w-xs mx-auto">
                    Add your albums, EPs, splits, or singles to showcase cover art and
                    tracklists on your public profile.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {releasesList.map((rel: any, idx: number) => {
                    const linkedProduct = props.inventory?.find(
                      (inv: any) => inv.id === rel.catalogId || inv.id === rel.catalog_id
                    );
                    const isConfirmingDelete = confirmDeleteReleaseId === rel.id;

                    return (
                      <div
                        key={rel.id ? `rel-${rel.id}-${idx}` : `rel-${idx}`}
                        className="p-3 bg-[#0a0a0d] border border-white/[0.08] hover:border-emerald-500/30 rounded-2xl flex flex-col gap-3 transition-all group/rel"
                      >
                        <div className="flex items-center gap-3.5 min-w-0">
                          <div className="w-16 h-16 rounded-xl bg-[#111116] border border-white/[0.08] overflow-hidden shrink-0 flex items-center justify-center shadow-inner">
                            {rel.coverUrl ? (
                              <img
                                src={rel.coverUrl}
                                alt={rel.title}
                                referrerPolicy="no-referrer"
                                className="w-full h-full object-cover group-hover/rel:scale-105 transition-transform duration-300"
                              />
                            ) : (
                              <Disc className="w-6 h-6 text-zinc-600" />
                            )}
                          </div>

                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5 text-[9.5px] font-mono">
                              <span className="px-1.5 py-0.5 rounded bg-emerald-500/10 text-emerald-300 border border-emerald-500/25 font-bold uppercase">
                                {rel.type}
                              </span>
                              <span className="text-zinc-500 tabular-nums">{rel.year}</span>
                            </div>
                            <h4 className="text-[13px] font-bold text-white tracking-tight truncate mt-1">
                              {rel.title}
                            </h4>
                            <p className="text-[10px] font-mono text-zinc-400 truncate mt-0.5">
                              {rel.label || 'Independent'} ·{' '}
                              {rel.tracks?.length
                                ? `${rel.tracks.length} ${
                                    rel.tracks.length === 1 ? 'Track' : 'Tracks'
                                  }`
                                : 'No Tracks'}
                            </p>
                            {linkedProduct ? (
                              <div className="inline-flex items-center gap-1 mt-1.5 px-2 py-0.5 rounded-md bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 text-[9px] font-mono font-bold max-w-full truncate">
                                <CheckCircle2 className="w-2.5 h-2.5 shrink-0" />
                                <span className="truncate">{linkedProduct.name}</span>
                              </div>
                            ) : (
                              <div className="inline-flex items-center mt-1.5 text-[9px] font-mono text-zinc-500">
                                Standalone catalog entry
                              </div>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center justify-end gap-2 pt-2 border-t border-white/[0.06]">
                          {isConfirmingDelete ? (
                            <div className="flex items-center gap-2 w-full justify-between">
                              <span className="text-[10px] font-mono text-rose-400 font-bold">
                                Delete release?
                              </span>
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteReleaseId(null)}
                                  className="px-2.5 py-1 rounded-lg bg-white/[0.04] hover:bg-white/[0.08] text-zinc-300 text-[10px] font-mono font-bold cursor-pointer"
                                >
                                  Cancel
                                </button>
                                <button
                                  type="button"
                                  onClick={async () => {
                                    const ok = await deleteReleaseFromDatabase(rel.id);
                                    setConfirmDeleteReleaseId(null);
                                    if (ok) {
                                      props.triggerNotification?.(
                                        `🗑️ Deleted release "${rel.title}".`
                                      );
                                      loadReleasesData();
                                    } else {
                                      props.triggerNotification?.(
                                        `❌ Failed to delete release from database.`
                                      );
                                    }
                                  }}
                                  className="px-2.5 py-1 rounded-lg bg-rose-500 hover:bg-rose-400 text-white text-[10px] font-mono font-bold cursor-pointer"
                                >
                                  Confirm
                                </button>
                              </div>
                            </div>
                          ) : (
                            <>
                              <button
                                type="button"
                                onClick={() =>
                                  setEditingRelease(JSON.parse(JSON.stringify(rel)))
                                }
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white/[0.03] hover:bg-emerald-500/15 text-zinc-300 hover:text-emerald-200 rounded-lg border border-white/[0.08] hover:border-emerald-500/35 text-[10px] font-mono font-bold transition-colors cursor-pointer"
                              >
                                <Edit2 className="w-3 h-3" /> Edit
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteReleaseId(rel.id)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-white/[0.02] hover:bg-rose-500/15 text-zinc-400 hover:text-rose-400 rounded-lg border border-white/[0.08] hover:border-rose-500/30 text-[10px] font-mono font-bold transition-colors cursor-pointer"
                                title="Delete Release"
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )
            ) : (
              /* Release Editor View */
              <div className="space-y-5 bg-[#0a0a0d] p-4 sm:p-5 border border-white/[0.09] rounded-2xl">
                <div className="flex items-center justify-between border-b border-white/[0.07] pb-3">
                  <h4 className="text-xs font-mono font-bold text-emerald-400 uppercase tracking-widest flex items-center gap-2">
                    <Disc className="w-4 h-4 text-emerald-400" />
                    {editingRelease.id.startsWith('rel-')
                      ? 'New Release Draft'
                      : 'Edit Release Record'}
                  </h4>
                  <button
                    type="button"
                    onClick={() => setEditingRelease(null)}
                    className="p-1.5 bg-white/[0.04] hover:bg-white/[0.1] text-zinc-400 hover:text-white rounded-lg transition-colors cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
                  {/* Cover Art Uploader */}
                  <div className="space-y-3">
                    <label className={LABEL_CLASS}>Release Cover Art</label>
                    <div className="aspect-square w-full rounded-2xl border border-white/[0.09] bg-[#111116] overflow-hidden relative group shadow-md flex flex-col items-center justify-center">
                      {editingRelease.coverUrl || editingRelease.coverImage ? (
                        <>
                          <img
                            src={editingRelease.coverUrl || editingRelease.coverImage}
                            alt="Cover Preview"
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              setEditingRelease((prev: any) => ({
                                ...prev,
                                coverUrl: '',
                                coverImage: '',
                              }))
                            }
                            className="absolute top-2 right-2 p-1.5 bg-black/80 hover:bg-rose-500 text-rose-400 hover:text-white rounded-lg transition-colors shadow-md cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </>
                      ) : (
                        <div
                          onDragEnter={(e) => {
                            e.preventDefault();
                            setReleaseCoverDragActive(true);
                          }}
                          onDragOver={(e) => {
                            e.preventDefault();
                            setReleaseCoverDragActive(true);
                          }}
                          onDragLeave={(e) => {
                            e.preventDefault();
                            setReleaseCoverDragActive(false);
                          }}
                          onDrop={(e) => {
                            e.preventDefault();
                            setReleaseCoverDragActive(false);
                            if (e.dataTransfer.files && e.dataTransfer.files[0]) {
                              const file = e.dataTransfer.files[0];
                              const reader = new FileReader();
                              reader.onloadend = () => {
                                if (reader.result) {
                                  setEditingRelease((prev: any) => ({
                                    ...prev,
                                    coverUrl: reader.result as string,
                                    coverImage: reader.result as string,
                                  }));
                                }
                              };
                              reader.readAsDataURL(file);
                            }
                          }}
                          onClick={() => {
                            const input = document.createElement('input');
                            input.type = 'file';
                            input.accept = 'image/*';
                            input.onchange = (e: any) => {
                              if (e.target.files && e.target.files[0]) {
                                const file = e.target.files[0];
                                const reader = new FileReader();
                                reader.onloadend = () => {
                                  if (reader.result) {
                                    setEditingRelease((prev: any) => ({
                                      ...prev,
                                      coverUrl: reader.result as string,
                                      coverImage: reader.result as string,
                                    }));
                                  }
                                };
                                reader.readAsDataURL(file);
                              }
                            };
                            input.click();
                          }}
                          className={`w-full h-full flex flex-col items-center justify-center p-4 text-center cursor-pointer border-2 border-dashed rounded-2xl transition-all ${
                            releaseCoverDragActive
                              ? 'border-emerald-400 bg-emerald-500/10'
                              : 'border-white/[0.1] hover:border-emerald-500/40 bg-[#111116]'
                          }`}
                        >
                          <Upload className="w-6 h-6 text-zinc-500 mb-2 group-hover:text-emerald-400 transition-colors" />
                          <p className="text-[10px] font-mono text-zinc-300 font-bold">
                            DRAG & DROP COVER ART
                          </p>
                          <p className="text-[9px] font-mono text-zinc-500 mt-1">
                            PNG or JPG (1:1 Square)
                          </p>
                        </div>
                      )}
                    </div>
                    <div className="space-y-1">
                      <span className="text-[9px] font-mono text-zinc-500 uppercase font-bold">
                        Or cover image URL
                      </span>
                      <input
                        type="text"
                        value={editingRelease.coverUrl || ''}
                        onChange={(e) =>
                          setEditingRelease((prev: any) => ({
                            ...prev,
                            coverUrl: e.target.value,
                            coverImage: e.target.value,
                          }))
                        }
                        placeholder="https://example.com/cover.jpg"
                        className={`${INPUT_CLASS} font-mono text-[11px]`}
                      />
                    </div>
                  </div>

                  {/* Metadata & Store Sync */}
                  <div className="md:col-span-2 space-y-4">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                      <div className="space-y-1">
                        <label className={LABEL_CLASS}>Release Title</label>
                        <input
                          type="text"
                          value={editingRelease.title}
                          onChange={(e) =>
                            setEditingRelease((prev: any) => ({
                              ...prev,
                              title: e.target.value,
                            }))
                          }
                          placeholder="e.g. Onset of Putrefaction"
                          className={INPUT_CLASS}
                        />
                      </div>

                      <div className="space-y-1">
                        <label className={LABEL_CLASS}>Format Type</label>
                        <select
                          value={editingRelease.type}
                          onChange={(e) =>
                            setEditingRelease((prev: any) => ({
                              ...prev,
                              type: e.target.value,
                            }))
                          }
                          className={`${INPUT_CLASS} font-mono cursor-pointer`}
                        >
                          <option value="Album">Album</option>
                          <option value="EP">EP</option>
                          <option value="Demo">Demo</option>
                          <option value="Split">Split</option>
                          <option value="Single">Single</option>
                        </select>
                      </div>

                      <div className="space-y-1">
                        <label className={LABEL_CLASS}>Release Date</label>
                        <input
                          type="date"
                          value={editingRelease.releaseDate}
                          onChange={(e) =>
                            setEditingRelease((prev: any) => ({
                              ...prev,
                              releaseDate: e.target.value,
                            }))
                          }
                          className={`${INPUT_CLASS} font-mono`}
                        />
                      </div>

                      <div className="space-y-1">
                        <label className={LABEL_CLASS}>Record Label</label>
                        <input
                          type="text"
                          value={editingRelease.label}
                          onChange={(e) =>
                            setEditingRelease((prev: any) => ({
                              ...prev,
                              label: e.target.value,
                            }))
                          }
                          placeholder="e.g. Independent"
                          className={INPUT_CLASS}
                        />
                      </div>
                    </div>

                    {/* Store Sync */}
                    <div className="bg-[#111116] border border-white/[0.08] p-3.5 rounded-xl space-y-2.5">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <span className="text-[10px] font-mono font-bold text-emerald-400 uppercase tracking-wider flex items-center gap-1.5">
                          <Sparkles className="w-3.5 h-3.5 text-emerald-400" />
                          Storefront Product Sync
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            if (!editingRelease.title) {
                              props.triggerNotification?.(
                                '⚠️ Enter a release title first to auto-sync.'
                              );
                              return;
                            }
                            const matched = props.inventory?.find(
                              (inv: any) =>
                                inv.name
                                  ?.toLowerCase()
                                  .includes(editingRelease.title.toLowerCase()) ||
                                editingRelease.title
                                  .toLowerCase()
                                  .includes(inv.name?.toLowerCase())
                            );
                            if (matched) {
                              setEditingRelease((prev: any) => ({
                                ...prev,
                                catalogId: matched.id,
                              }));
                              props.triggerNotification?.(
                                `⚡ Smart Sync Matched: "${matched.name}"`
                              );
                            } else {
                              props.triggerNotification?.(
                                '⚠️ No matching product found in inventory.'
                              );
                            }
                          }}
                          className="px-2.5 py-1 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-300 border border-emerald-500/25 rounded-lg text-[9.5px] font-mono font-bold transition-colors cursor-pointer"
                        >
                          Smart Auto-Sync
                        </button>
                      </div>

                      <select
                        value={editingRelease.catalogId || ''}
                        onChange={(e) =>
                          setEditingRelease((prev: any) => ({
                            ...prev,
                            catalogId: e.target.value,
                          }))
                        }
                        className={`${INPUT_CLASS} font-mono cursor-pointer`}
                      >
                        <option value="">
                          -- No Sync (Standalone Discography Entry) --
                        </option>
                        {props.inventory?.map((inv: any, idx: number) => (
                          <option
                            key={inv.id ? `inv-${inv.id}-${idx}` : `inv-${idx}`}
                            value={inv.id}
                          >
                            {inv.name} ({inv.item_type || 'Merch'} · $
                            {inv.price ? inv.price.toFixed(2) : '0.00'} · Qty:{' '}
                            {inv.quantity ?? 0})
                          </option>
                        ))}
                      </select>
                      <p className="text-[9.5px] text-zinc-500 font-mono">
                        Linking a store product lets fans buy or download directly from
                        your public profile card.
                      </p>
                    </div>
                  </div>
                </div>

                {/* Tracklist Builder */}
                <div className="border border-white/[0.08] rounded-xl p-3.5 bg-[#111116]/60 space-y-3">
                  <div className="flex items-center justify-between border-b border-white/[0.06] pb-2.5">
                    <span className="text-[10px] font-mono font-bold text-emerald-400 uppercase tracking-widest">
                      Tracklist Builder ({editingRelease.tracks?.length || 0})
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        const trks = editingRelease.tracks
                          ? [...editingRelease.tracks]
                          : [];
                        trks.push({
                          id: `trk-${Date.now()}`,
                          title: '',
                          duration: '',
                          lyrics: '',
                        });
                        setEditingRelease((prev: any) => ({ ...prev, tracks: trks }));
                      }}
                      className="px-2.5 py-1 bg-white/[0.04] hover:bg-emerald-500/15 text-emerald-300 border border-white/[0.1] hover:border-emerald-500/35 rounded-lg text-[9.5px] font-mono font-bold flex items-center gap-1 transition-all cursor-pointer"
                    >
                      <Plus className="w-3 h-3" /> Add Track
                    </button>
                  </div>

                  <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
                    {!editingRelease.tracks || editingRelease.tracks.length === 0 ? (
                      <p className="text-[10.5px] text-zinc-500 font-mono text-center py-4">
                        No tracks added yet. Click &ldquo;Add Track&rdquo; to build the
                        tracklist.
                      </p>
                    ) : (
                      editingRelease.tracks.map((trk: any, tIdx: number) => (
                        <div
                          key={
                            trk.id
                              ? `release-trk-${trk.id}-${tIdx}`
                              : `release-trk-${tIdx}`
                          }
                          className="p-2.5 bg-[#0a0a0d] border border-white/[0.07] rounded-xl space-y-2"
                        >
                          <div className="flex items-center gap-2">
                            <span className="text-[10px] font-mono text-zinc-500 font-black tabular-nums shrink-0 w-5">
                              {tIdx + 1}.
                            </span>
                            <input
                              type="text"
                              value={trk.title}
                              onChange={(e) => {
                                const trks = [...editingRelease.tracks];
                                trks[tIdx].title = e.target.value;
                                setEditingRelease((prev: any) => ({
                                  ...prev,
                                  tracks: trks,
                                }));
                              }}
                              placeholder="Track Title"
                              className="flex-1 bg-[#111116] border border-white/[0.08] focus:border-emerald-500/50 rounded-lg px-2.5 py-1.5 text-[11px] font-mono text-zinc-100 placeholder-zinc-600 focus:outline-none"
                            />
                            <input
                              type="text"
                              value={trk.duration || ''}
                              onChange={(e) => {
                                const trks = [...editingRelease.tracks];
                                trks[tIdx].duration = e.target.value;
                                setEditingRelease((prev: any) => ({
                                  ...prev,
                                  tracks: trks,
                                }));
                              }}
                              placeholder="4:12"
                              className="w-20 bg-[#111116] border border-white/[0.08] focus:border-emerald-500/50 rounded-lg px-2 py-1.5 text-[11px] font-mono text-zinc-100 placeholder-zinc-600 focus:outline-none"
                            />
                            <button
                              type="button"
                              onClick={() => {
                                const trks = editingRelease.tracks.filter(
                                  (_: any, i: number) => i !== tIdx
                                );
                                setEditingRelease((prev: any) => ({
                                  ...prev,
                                  tracks: trks,
                                }));
                              }}
                              className="p-1.5 bg-white/[0.03] hover:bg-rose-500/15 text-zinc-500 hover:text-rose-400 rounded-lg transition-colors cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>

                          <div className="pl-6">
                            <details className="group">
                              <summary className="text-[9px] font-mono text-zinc-500 hover:text-emerald-300 cursor-pointer list-none flex items-center gap-1 select-none">
                                <FileText className="w-3 h-3" />
                                <span className="group-open:hidden">
                                  Add / Edit Lyrics
                                </span>
                                <span className="hidden group-open:inline">
                                  Hide Lyrics
                                </span>
                              </summary>
                              <div className="mt-1.5 pt-1.5 border-t border-white/[0.05]">
                                <textarea
                                  value={trk.lyrics || ''}
                                  onChange={(e) => {
                                    const trks = [...editingRelease.tracks];
                                    trks[tIdx].lyrics = e.target.value;
                                    setEditingRelease((prev: any) => ({
                                      ...prev,
                                      tracks: trks,
                                    }));
                                  }}
                                  rows={3}
                                  placeholder="Paste track lyrics here..."
                                  className="w-full bg-[#111116] border border-white/[0.08] rounded-lg p-2 text-[10px] font-mono text-zinc-100 placeholder-zinc-600 focus:outline-none focus:border-emerald-500/40"
                                />
                              </div>
                            </details>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>

                <div className="flex items-center justify-end gap-2 pt-2 border-t border-white/[0.07]">
                  <button
                    type="button"
                    onClick={() => setEditingRelease(null)}
                    className="px-4 py-2 bg-white/[0.04] hover:bg-white/[0.08] text-zinc-300 rounded-xl text-[10.5px] font-mono font-bold transition-colors cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      if (!editingRelease.title) {
                        props.triggerNotification?.('⚠️ Release title is required.');
                        return;
                      }
                      if (!props.activeBand?.id) return;

                      const ok = await upsertReleaseToDatabase(
                        editingRelease,
                        props.activeBand.id
                      );
                      if (ok.success) {
                        props.triggerNotification?.(
                          `⚡ Saved release "${editingRelease.title}".`
                        );
                        setEditingRelease(null);
                        loadReleasesData();
                      } else {
                        props.triggerNotification?.(
                          `❌ Failed to save release: ${ok.error || 'Unknown error'}`
                        );
                      }
                    }}
                    className="px-4 py-2 bg-emerald-400 hover:bg-emerald-300 text-zinc-950 rounded-xl text-[10.5px] font-mono font-black uppercase tracking-wider transition-all shadow-[0_8px_20px_-6px_rgba(16,185,129,0.4)] cursor-pointer"
                  >
                    Save Release
                  </button>
                </div>
              </div>
            )}
          </div>
        </SettingsModuleCard>
      </SettingsSectionGroup>

      {/* GROUP 2: TEAM & ACCESS */}
      <SettingsSectionGroup
        label="Team & Access"
        description="Touring crew, clearance levels, and incoming requests"
      >
        {props.bandJoinRequests?.length > 0 && (
          <SettingsModuleCard
            id="band-settings-requests"
            title="Pending Join Requests"
            subtitle="Review musicians and crew requesting workspace access"
            icon={<ShieldAlert className="w-4 h-4" />}
            accent={pendingJoinRequests.length > 0 ? 'amber' : 'emerald'}
            isExpanded={openModules.joinRequests}
            onToggle={() => toggleModule('joinRequests')}
            badge={
              <span
                className={`px-2 py-0.5 rounded-md border text-[9.5px] font-mono font-bold tabular-nums ${
                  pendingJoinRequests.length > 0
                    ? 'bg-amber-500/15 border-amber-500/35 text-amber-300'
                    : 'bg-white/[0.04] border-white/[0.09] text-zinc-400'
                }`}
              >
                {pendingJoinRequests.length} Pending
              </span>
            }
          >
            <div className="p-4 sm:p-5 space-y-3">
              {pendingJoinRequests.length === 0 ? (
                <div className="text-center py-6 text-zinc-500 text-xs font-mono">
                  No pending requests
                </div>
              ) : (
                pendingJoinRequests.map((request: any, idx: number) => (
                  <div
                    key={request.id ? `join-req-${request.id}-${idx}` : `join-req-${idx}`}
                    className="bg-[#0a0a0d] border border-emerald-500/25 p-4 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="space-y-1 min-w-0">
                      <p className="text-sm font-bold text-white truncate">
                        {request.user_name}
                      </p>
                      <p className="text-xs text-zinc-400 font-mono truncate">
                        {request.user_email}
                      </p>
                      <div className="text-[10px] text-emerald-400 font-mono font-bold tracking-widest uppercase">
                        Role Requested: {request.role_requested}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          const updatedRequests = props.bandJoinRequests.map((r: any) =>
                            r.id === request.id ? { ...r, status: 'approved' } : r
                          );
                          props.setBandJoinRequests(updatedRequests);
                          const newMember = {
                            id: `crew_${Date.now()}`,
                            name: request.user_name,
                            role: request.role_requested,
                            clearanceLevel: 2,
                            contact: request.user_email,
                          };
                          setCrewMembers([
                            ...(Array.isArray(crewMembers) ? crewMembers : []),
                            newMember,
                          ]);
                          triggerNotification?.(
                            `✅ ${request.user_name} approved and added to crew.`
                          );
                        }}
                        className="px-3.5 py-2 bg-emerald-400 hover:bg-emerald-300 text-zinc-950 font-black font-mono text-[10px] uppercase tracking-wider rounded-xl transition-colors cursor-pointer"
                      >
                        Approve
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const updatedRequests = props.bandJoinRequests.map((r: any) =>
                            r.id === request.id ? { ...r, status: 'rejected' } : r
                          );
                          props.setBandJoinRequests(updatedRequests);
                          triggerNotification?.(
                            `❌ Request from ${request.user_name} declined.`
                          );
                        }}
                        className="px-3.5 py-2 bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 font-bold font-mono text-[10px] uppercase tracking-wider rounded-xl transition-colors border border-rose-500/25 cursor-pointer"
                      >
                        Decline
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </SettingsModuleCard>
        )}

        {/* CREW MEMBERS & TOUR STAFF (NATIVE IN-APP FORM — ZERO PROMPT/CONFIRM) */}
        <SettingsModuleCard
          id="band-settings-crew"
          title="Crew Members & Tour Staff"
          subtitle="Assign touring personnel, day-sheet contacts & POS clearance"
          icon={<Users className="w-4 h-4" />}
          isExpanded={openModules.crew}
          onToggle={() => toggleModule('crew')}
          badge={
            <span className="px-2 py-0.5 rounded-md bg-white/[0.04] border border-white/[0.09] text-zinc-300 text-[9.5px] font-mono font-bold tabular-nums">
              {crewCount} Crew
            </span>
          }
        >
          <div className="p-4 sm:p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <p className="text-[11px] text-zinc-400 leading-relaxed max-w-xl">
                Manage touring staff for day sheets, venue advances, and merch table
                checkouts.
              </p>
              <button
                type="button"
                onClick={() => setShowAddCrewForm((v) => !v)}
                className={`inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl font-mono text-[10.5px] font-black uppercase tracking-wider transition-all cursor-pointer shrink-0 ${
                  showAddCrewForm
                    ? 'bg-white/[0.06] text-zinc-300 border border-white/[0.1]'
                    : 'bg-emerald-400 hover:bg-emerald-300 text-zinc-950 shadow-[0_8px_20px_-6px_rgba(16,185,129,0.4)]'
                }`}
              >
                {showAddCrewForm ? (
                  <>
                    <X className="w-3.5 h-3.5" /> Close Form
                  </>
                ) : (
                  <>
                    <UserPlus className="w-3.5 h-3.5" /> Add Crew Member
                  </>
                )}
              </button>
            </div>

            {/* Inline Native Add Crew Form */}
            {showAddCrewForm && (
              <form
                onSubmit={handleAddCrewSubmit}
                className="bg-[#0a0a0d] border border-emerald-500/30 rounded-2xl p-4 space-y-3.5"
              >
                <div className="flex items-center justify-between border-b border-white/[0.06] pb-2">
                  <span className="text-[10.5px] font-mono font-bold uppercase tracking-widest text-emerald-400">
                    New Crew Profile
                  </span>
                </div>

                {/* Role Preset Chips */}
                <div className="space-y-1.5">
                  <span className="text-[9.5px] font-mono uppercase text-zinc-500 font-bold tracking-wider block">
                    Quick Role Presets
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {CREW_ROLE_PRESETS.map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setNewCrewRole(preset)}
                        className={`px-2.5 py-1 rounded-lg text-[10px] font-mono font-bold border transition-colors cursor-pointer ${
                          newCrewRole === preset
                            ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                            : 'bg-white/[0.02] border-white/[0.08] text-zinc-400 hover:text-zinc-200'
                        }`}
                      >
                        {preset}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className={LABEL_CLASS}>Full Name *</label>
                    <input
                      type="text"
                      value={newCrewName}
                      onChange={(e) => setNewCrewName(e.target.value)}
                      placeholder="e.g. Jordan Reyes"
                      className={INPUT_CLASS}
                      autoFocus
                    />
                  </div>

                  <div className="space-y-1">
                    <label className={LABEL_CLASS}>Role Title</label>
                    <input
                      type="text"
                      value={newCrewRole}
                      onChange={(e) => setNewCrewRole(e.target.value)}
                      placeholder="e.g. FOH Engineer, TM, Merch"
                      className={INPUT_CLASS}
                    />
                  </div>

                  <div className="space-y-1">
                    <label className={LABEL_CLASS}>Contact (Phone / Email)</label>
                    <input
                      type="text"
                      value={newCrewContact}
                      onChange={(e) => setNewCrewContact(e.target.value)}
                      placeholder="Optional day-sheet contact"
                      className={INPUT_CLASS}
                    />
                  </div>

                  <div className="space-y-1">
                    <label className={LABEL_CLASS}>Clearance Tier</label>
                    <select
                      value={newCrewClearance}
                      onChange={(e) => setNewCrewClearance(Number(e.target.value))}
                      className={`${INPUT_CLASS} font-mono cursor-pointer`}
                    >
                      <option value={1}>Lvl 1 - Temp (Read Events/Social)</option>
                      <option value={2}>Lvl 2 - Staff (+ POS checkout sales)</option>
                    </select>
                  </div>
                </div>

                <div className="flex items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setShowAddCrewForm(false)}
                    className="px-3.5 py-2 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] text-zinc-300 text-[10.5px] font-mono font-bold cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="px-4 py-2 rounded-xl bg-emerald-400 hover:bg-emerald-300 text-zinc-950 text-[10.5px] font-mono font-black uppercase tracking-wider cursor-pointer"
                  >
                    Save Crew Member
                  </button>
                </div>
              </form>
            )}

            {/* Crew Roster Cards */}
            {Array.isArray(crewMembers) && crewMembers.length > 0 ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {crewMembers.map((crew: any, idx: number) => {
                  const isConfirming = confirmDeleteCrewId === crew.id;
                  return (
                    <div
                      key={crew.id ? `crew-${crew.id}-${idx}` : `crew-${idx}`}
                      className="bg-[#0a0a0d] border border-white/[0.08] hover:border-emerald-500/30 p-3.5 rounded-2xl flex flex-col justify-between gap-3 transition-colors"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-[13px] font-bold text-white truncate">
                            {crew.name}
                          </div>
                          <div className="text-[10px] font-mono font-bold uppercase tracking-wider text-emerald-400 mt-0.5 truncate">
                            {crew.role}
                          </div>
                          {crew.contact && (
                            <div className="text-[10px] font-mono text-zinc-500 mt-1 truncate">
                              {crew.contact}
                            </div>
                          )}
                        </div>

                        {!isConfirming && (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteCrewId(crew.id)}
                            className="p-1.5 bg-white/[0.03] hover:bg-rose-500/15 text-zinc-500 hover:text-rose-400 rounded-lg border border-white/[0.07] hover:border-rose-500/30 transition-colors shrink-0 cursor-pointer"
                            title={`Remove ${crew.name}`}
                            aria-label={`Remove ${crew.name}`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>

                      {isConfirming ? (
                        <div className="pt-2 border-t border-white/[0.06] flex items-center justify-between gap-2">
                          <span className="text-[10px] font-mono text-rose-400 font-bold">
                            Remove crew?
                          </span>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteCrewId(null)}
                              className="px-2 py-1 rounded-lg bg-white/[0.05] text-zinc-300 text-[9.5px] font-mono font-bold cursor-pointer"
                            >
                              No
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setCrewMembers(
                                  crewMembers.filter((c: any) => c.id !== crew.id)
                                );
                                setConfirmDeleteCrewId(null);
                                triggerNotification?.(
                                  `Crew member ${crew.name} removed.`
                                );
                              }}
                              className="px-2 py-1 rounded-lg bg-rose-500 hover:bg-rose-400 text-white text-[9.5px] font-mono font-bold cursor-pointer"
                            >
                              Remove
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="pt-2 border-t border-white/[0.06]">
                          <span className="text-[8.5px] font-mono uppercase text-zinc-500 block mb-1 tracking-wider font-bold">
                            Clearance Level
                          </span>
                          <select
                            value={crew.clearanceLevel || 1}
                            onChange={(e) => {
                              const val = Number(e.target.value);
                              const updatedCrew = crewMembers.map((c: any) =>
                                c.id === crew.id ? { ...c, clearanceLevel: val } : c
                              );
                              setCrewMembers(updatedCrew);
                              triggerNotification?.(
                                `Updated ${crew.name}'s clearance to Level ${val}`
                              );
                            }}
                            className="w-full bg-[#111116] border border-white/[0.08] focus:border-emerald-500/50 rounded-lg px-2 py-1.5 text-[10px] text-zinc-200 font-mono focus:outline-none cursor-pointer"
                          >
                            <option value="1">Lvl 1 - Temp (Read Events/Social)</option>
                            <option value="2">
                              Lvl 2 - Staff (+ POS checkout sales)
                            </option>
                          </select>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            ) : (
              !showAddCrewForm && (
                <div className="rounded-2xl border border-white/[0.06] bg-[#0a0a0d] py-6 px-4 text-center text-xs font-mono text-zinc-500">
                  No touring crew added yet. Tap &ldquo;Add Crew Member&rdquo; to register
                  TM, FOH, merch, or drivers.
                </div>
              )
            )}
          </div>
        </SettingsModuleCard>
      </SettingsSectionGroup>

      {/* GROUP 3: BUSINESS & ALERTS */}
      <SettingsSectionGroup
        label="Business & Alerts"
        description="Payouts, locale preferences, push notifications, and POS hardware"
      >
        <SettingsModuleCard
          id="band-settings-payouts"
          title="Stripe Connect & Payouts"
          subtitle="Merchant payout channels and direct settlement deposits"
          icon={<CreditCard className="w-4 h-4" />}
          accent="neutral"
          isExpanded={openModules.payouts}
          onToggle={() => toggleModule('payouts')}
        >
          <div className="p-4 sm:p-5">
            <SharedPayoutsBillingPanel
              workspace="band"
              role="band"
              userProfile={userProfile}
              clearanceLevel={userProfile?.clearance_level || 5}
            />
          </div>
        </SettingsModuleCard>

        <SettingsModuleCard
          id="band-settings-locale"
          title="Locale & Tour Preferences"
          subtitle="Currency, distance units, clock format, and IANA timezone"
          icon={<Globe className="w-4 h-4" />}
          accent="neutral"
          isExpanded={openModules.locale}
          onToggle={() => toggleModule('locale')}
        >
          <SharedLocalePreferencesPanel
            workspace="band"
            userProfile={userProfile}
            activeBand={props.activeBand}
            setBands={props.setBands}
          />
        </SettingsModuleCard>

        <SettingsModuleCard
          id="band-settings-notifications"
          title="Notifications & Push"
          subtitle="Tour alert preferences and device push registration"
          icon={<Bell className="w-4 h-4" />}
          accent="neutral"
          isExpanded={openModules.notifications}
          onToggle={() => toggleModule('notifications')}
        >
          <SettingsView
            onlyShowSection="notifications"
            portalType="band"
            userProfile={userProfile}
            setUserProfile={setUserProfile}
            shows={shows}
            setShows={setShows}
            inventory={inventory}
            setInventory={setInventory}
            sales={sales}
            setSales={setSales}
            venues={venues}
            setVenues={setVenues}
            onBack={() => {}}
            triggerNotification={triggerNotification}
            addLog={addLog}
            activeBandName={activeBand?.name || 'Artist'}
            logs={logs}
            onSubmitSale={handleDataSubmit}
            handleRestock={handleRestock}
            dbStatus={dbStatus === 'unconfigured' ? 'idle' : dbStatus}
            supabaseUrl={supabaseUrl || ''}
            supabaseKey={supabaseKey || ''}
            bands={props.bands || []}
            setBands={props.setBands || (() => {})}
            activeBand={props.activeBand}
            setActiveBandId={props.setActiveBandId || (() => {})}
            setIsBandModalOpen={props.setIsBandModalOpen || (() => {})}
          />
        </SettingsModuleCard>

        <SettingsModuleCard
          id="band-settings-hardware"
          title="Hardware & Point of Sale"
          subtitle="Bluetooth card readers, NFC Tap-to-Pay, and ESC/POS thermal printers"
          icon={<Smartphone className="w-4 h-4" />}
          accent="neutral"
          isExpanded={openModules.hardware}
          onToggle={() => toggleModule('hardware')}
        >
          <div className="p-4 sm:p-5">
            <HardwarePosSettingsCard
              currency={bandLocalePrefs.currency}
              triggerNotification={triggerNotification}
              addLog={addLog}
              accentHex="#10b981"
            />
          </div>
        </SettingsModuleCard>
      </SettingsSectionGroup>

      {/* GROUP 4: ACCOUNT & DANGER ZONE */}
      <SettingsSectionGroup
        label="Account & Danger Zone"
        description="Display privacy, password security, feedback, legal, and destructive actions"
      >
        <SettingsModuleCard
          id="band-settings-privacy"
          title="Display Name & Privacy"
          subtitle="Control your public stage name / alias and keep your Legal Name private"
          icon={<Shield className="w-4 h-4" />}
          accent="neutral"
          isExpanded={openModules.privacy}
          onToggle={() => toggleModule('privacy')}
        >
          <SettingsView
            onlyShowSection="privacy"
            portalType="band"
            userProfile={userProfile}
            setUserProfile={setUserProfile}
            shows={shows}
            setShows={setShows}
            inventory={inventory}
            setInventory={setInventory}
            sales={sales}
            setSales={setSales}
            venues={venues}
            setVenues={setVenues}
            onBack={() => {}}
            triggerNotification={triggerNotification}
            addLog={addLog}
            activeBandName={activeBand?.name || 'Artist'}
            logs={logs}
            onSubmitSale={handleDataSubmit}
            handleRestock={handleRestock}
            dbStatus={dbStatus === 'unconfigured' ? 'idle' : dbStatus}
            supabaseUrl={supabaseUrl || ''}
            supabaseKey={supabaseKey || ''}
            bands={props.bands || []}
            setBands={props.setBands || (() => {})}
            activeBand={props.activeBand}
            setActiveBandId={props.setActiveBandId || (() => {})}
            setIsBandModalOpen={props.setIsBandModalOpen || (() => {})}
          />
        </SettingsModuleCard>

        <SettingsModuleCard
          id="band-settings-security"
          title="Account Security"
          subtitle="Update password or send an encrypted reset email"
          icon={<Key className="w-4 h-4" />}
          accent="neutral"
          isExpanded={openModules.security}
          onToggle={() => toggleModule('security')}
        >
          <SettingsView
            onlyShowSection="security"
            portalType="band"
            userProfile={userProfile}
            setUserProfile={setUserProfile}
            shows={shows}
            setShows={setShows}
            inventory={inventory}
            setInventory={setInventory}
            sales={sales}
            setSales={setSales}
            venues={venues}
            setVenues={setVenues}
            onBack={() => {}}
            triggerNotification={triggerNotification}
            addLog={addLog}
            activeBandName={activeBand?.name || 'Artist'}
            logs={logs}
            onSubmitSale={handleDataSubmit}
            handleRestock={handleRestock}
            dbStatus={dbStatus === 'unconfigured' ? 'idle' : dbStatus}
            supabaseUrl={supabaseUrl || ''}
            supabaseKey={supabaseKey || ''}
            bands={props.bands || []}
            setBands={props.setBands || (() => {})}
            activeBand={props.activeBand}
            setActiveBandId={props.setActiveBandId || (() => {})}
            setIsBandModalOpen={props.setIsBandModalOpen || (() => {})}
          />
        </SettingsModuleCard>

        <SettingsModuleCard
          id="band-settings-reviews"
          title="Share Your Experience"
          subtitle="Rate Nexus Core and publish touring crew feedback"
          icon={<Star className="w-4 h-4" />}
          accent="neutral"
          isExpanded={openModules.reviews}
          onToggle={() => toggleModule('reviews')}
          badge={
            userReviews && userReviews.length > 0 ? (
              <span className="px-2 py-0.5 rounded-md bg-emerald-500/10 border border-emerald-500/25 text-emerald-300 text-[9.5px] font-mono font-bold tabular-nums">
                {userReviews.length} {userReviews.length === 1 ? 'Review' : 'Reviews'}
              </span>
            ) : undefined
          }
        >
          <div className="p-4 sm:p-5 space-y-5">
            {userReviews && userReviews.length > 0 && !props.reviewLeft ? (
              <div className="space-y-4">
                <div className="bg-emerald-500/10 border border-emerald-500/25 rounded-xl p-3 flex items-start gap-3">
                  <div className="p-1.5 bg-emerald-500/20 rounded-full text-emerald-400 shrink-0">
                    <CheckSquare className="w-4 h-4" />
                  </div>
                  <p className="text-[11px] text-emerald-200 leading-relaxed pt-0.5">
                    Thank you for your review of Nexus Core. Your review is featured on
                    the Plans showcase.
                  </p>
                </div>

                <div className="space-y-2 max-h-[220px] overflow-y-auto pr-1">
                  <span className="text-[9px] font-mono font-bold text-zinc-500 uppercase tracking-widest">
                    My Recent Reviews ({userReviews.length})
                  </span>
                  {userReviews.map((rev: any, idx: number) => (
                    <div
                      key={rev.id ? `user-rev-${rev.id}-${idx}` : `user-rev-${idx}`}
                      className="bg-[#0a0a0d] border border-white/[0.08] p-3 rounded-xl space-y-1.5 text-xs"
                    >
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-0.5">
                          {Array.from({ length: 5 }).map((_, i) => (
                            <Star
                              key={`rev-star-${rev.id || idx}-${i}`}
                              className={`w-3.5 h-3.5 ${
                                rev.rating > i
                                  ? 'text-amber-400 fill-amber-400'
                                  : 'text-zinc-700'
                              }`}
                            />
                          ))}
                        </div>
                        <span className="text-[9px] font-mono text-zinc-500">
                          {new Date(rev.created_at).toLocaleDateString()}
                        </span>
                      </div>
                      <p className="text-zinc-300 italic">&ldquo;{rev.text}&rdquo;</p>
                      <div className="text-[10px] font-mono text-emerald-400 flex items-center justify-between pt-1 border-t border-white/[0.06]">
                        <div className="flex items-center gap-1.5">
                          <span className="font-bold text-white">{rev.name}</span>
                          <span className="text-zinc-600">·</span>
                          <span>{rev.group}</span>
                        </div>
                        <span
                          className={`text-[9px] font-mono font-bold ${
                            rev.is_synced === false
                              ? 'text-amber-400'
                              : 'text-emerald-400/80'
                          }`}
                        >
                          {rev.is_synced === false ? 'Offline Cached' : 'Synced'}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setReviewLeft(false);
                    setReviewText('');
                  }}
                  className="w-full py-2 text-[10px] font-mono font-bold bg-white/[0.04] hover:bg-white/[0.08] text-zinc-200 rounded-xl uppercase tracking-wider border border-white/[0.08] transition-colors cursor-pointer"
                >
                  + Write Another Review
                </button>
              </div>
            ) : (
              <div className="space-y-4">
                <p className="text-[11px] text-zinc-400 leading-relaxed">
                  Help independent touring crews streamline shows, merch, and press kits.
                </p>

                <div className="space-y-1.5 bg-[#0a0a0d] p-3 rounded-xl border border-white/[0.08]">
                  <label className="text-[9px] font-mono text-zinc-400 uppercase tracking-widest block font-bold">
                    Tap Star Rating
                  </label>
                  <div className="flex items-center gap-2.5">
                    <div className="flex items-center gap-1">
                      {[1, 2, 3, 4, 5].map((star, stIdx) => (
                        <button
                          key={`${star}-${stIdx}`}
                          type="button"
                          onClick={() => setReviewScore(star)}
                          className="p-1 transition-transform active:scale-90 hover:scale-110 cursor-pointer"
                        >
                          <Star
                            className={`w-5 h-5 ${
                              reviewScore >= star
                                ? 'fill-amber-400 text-amber-400'
                                : 'text-zinc-700'
                            }`}
                          />
                        </button>
                      ))}
                    </div>
                    <span className="text-[11px] text-emerald-400 font-mono font-bold tabular-nums">
                      {reviewScore}/5
                    </span>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className={LABEL_CLASS}>Review Comment</label>
                  <textarea
                    value={reviewText}
                    onChange={(e) => setReviewText(e.target.value)}
                    placeholder="e.g. Saved our merch counting on tour, seamless EPK exports..."
                    className={`${INPUT_CLASS} h-20 resize-none`}
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className={LABEL_CLASS}>Your Name</label>
                    <input
                      type="text"
                      value={reviewerName}
                      onChange={(e) => setReviewerName(e.target.value)}
                      placeholder="e.g. Alex Rivera"
                      className={INPUT_CLASS}
                    />
                  </div>
                  <div className="space-y-1">
                    <label className={LABEL_CLASS}>Your Band</label>
                    <input
                      type="text"
                      value={reviewerGroup}
                      onChange={(e) => setReviewerGroup(e.target.value)}
                      placeholder="e.g. Virulent Excision"
                      className={INPUT_CLASS}
                    />
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleReviewSubmit}
                  className="w-full py-2.5 bg-emerald-400 hover:bg-emerald-300 text-zinc-950 font-black font-mono text-[10.5px] uppercase tracking-widest rounded-xl transition-all shadow-[0_8px_20px_-6px_rgba(16,185,129,0.4)] flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Star className="w-3.5 h-3.5 fill-zinc-950" />
                  Post Review & Publish
                </button>
              </div>
            )}
          </div>
        </SettingsModuleCard>

        <SharedSupportLegalPanel
          workspace="band"
          portalType="band"
          mode="cards"
          helpCardId="band-settings-help"
          termsCardId="band-settings-terms"
          helpExpanded={openModules.help}
          onToggleHelp={() => toggleModule('help')}
          termsExpanded={openModules.terms}
          onToggleTerms={() => toggleModule('terms')}
          termsSubtitle="Platform policies & artist content rights"
        />
      </SettingsSectionGroup>

      {/* UNIFIED DANGER ZONE (LOCAL CACHE RESET + WORKSPACE DEACTIVATE / DELETE) */}
      <div className="mt-2 rounded-2xl bg-[#0a0a0d] border border-rose-500/20 p-4 sm:p-5 space-y-4">
        <div className="flex items-start gap-3 min-w-0 pb-3 border-b border-rose-500/15">
          <div className="w-9 h-9 rounded-xl bg-rose-500/10 border border-rose-500/25 text-rose-400 flex items-center justify-center shrink-0">
            <AlertTriangle className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h4 className="text-xs font-mono font-black uppercase tracking-wider text-rose-300">
              Danger Zone
            </h4>
            <p className="text-[11px] text-zinc-500 mt-0.5 leading-relaxed">
              Manage local device cache resets, workspace deactivation, or permanent deletion.
            </p>
          </div>
        </div>

        <SettingsView
          onlyShowSection="dangerZone"
          portalType="band"
          userProfile={userProfile}
          setUserProfile={setUserProfile}
          shows={shows}
          setShows={setShows}
          inventory={inventory}
          setInventory={setInventory}
          sales={sales}
          setSales={setSales}
          venues={venues}
          setVenues={setVenues}
          onBack={() => {}}
          triggerNotification={triggerNotification}
          addLog={addLog}
          activeBandName={activeBand?.name || 'Artist'}
          logs={logs}
          onSubmitSale={handleDataSubmit}
          handleRestock={handleRestock}
          dbStatus={dbStatus === 'unconfigured' ? 'idle' : dbStatus}
          supabaseUrl={supabaseUrl || ''}
          supabaseKey={supabaseKey || ''}
          bands={props.bands || []}
          setBands={props.setBands || (() => {})}
          activeBand={props.activeBand}
          setActiveBandId={props.setActiveBandId || (() => {})}
          setIsBandModalOpen={props.setIsBandModalOpen || (() => {})}
          onRequestResetCache={() => {
            setWipeConfirmText('');
            setShowWipeConfirm((prev) => !prev);
          }}
        />

        {showWipeConfirm && (
          <div className="pt-3 border-t border-rose-500/15 flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
            <input
              type="text"
              value={wipeConfirmText}
              onChange={(e) => setWipeConfirmText(e.target.value)}
              placeholder='Type "WIPE" to confirm device cache reset'
              className="flex-1 bg-[#111116] border border-rose-500/35 focus:border-rose-400 rounded-xl px-3 py-2 text-xs font-mono text-white placeholder:text-zinc-600 focus:outline-none"
            />
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setShowWipeConfirm(false);
                  setWipeConfirmText('');
                }}
                className="px-3.5 py-2 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] text-zinc-300 text-[10px] font-mono font-bold uppercase tracking-wider cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={wipeConfirmText.trim().toUpperCase() !== 'WIPE' || isWiping}
                onClick={async () => {
                  setIsWiping(true);
                  try {
                    if (typeof (window as any).WIPE_NEXUS_DATA === 'function') {
                      await (window as any).WIPE_NEXUS_DATA();
                    }
                  } finally {
                    setIsWiping(false);
                  }
                }}
                className="px-4 py-2 rounded-xl bg-rose-500 hover:bg-rose-400 disabled:opacity-40 disabled:cursor-not-allowed text-white text-[10px] font-mono font-black uppercase tracking-wider transition-colors cursor-pointer"
              >
                {isWiping ? 'Wiping...' : 'Confirm Wipe'}
              </button>
            </div>
          </div>
        )}
      </div>

      {/* FLOATING STICKY UNSAVED CHANGES BAR */}
      {hasUnsavedChanges && (
        <div className="sticky bottom-3 z-30 mt-2">
          <div className="rounded-2xl bg-[#111116]/95 backdrop-blur-xl border border-emerald-500/40 shadow-2xl shadow-black/80 px-4 py-3 flex items-center justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className={`w-2 h-2 rounded-full ${BAND_OBSIDIAN_THEME.dot} shrink-0`} />
              <span className="text-xs font-mono font-bold text-zinc-100 truncate">
                Unsaved band profile changes
              </span>
            </div>

            <div className="flex items-center gap-2 shrink-0 ml-auto">
              <button
                type="button"
                onClick={handleDiscardBandChanges}
                disabled={isSavingBand}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/[0.04] hover:bg-white/[0.09] border border-white/[0.1] text-zinc-300 text-[10.5px] font-mono font-bold uppercase tracking-wider transition-colors cursor-pointer disabled:opacity-50"
              >
                <RotateCcw className="w-3 h-3" />
                Discard
              </button>
              <button
                type="button"
                onClick={handleBandInfoSubmit}
                disabled={isSavingBand}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-zinc-950 text-[10.5px] font-mono font-black uppercase tracking-wider transition-colors cursor-pointer disabled:opacity-60"
              >
                <Save className="w-3.5 h-3.5" />
                {isSavingBand ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </div>
        </div>
      )}
    </SettingsShell>
  );
}
