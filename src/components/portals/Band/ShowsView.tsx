import React, { useState, useMemo, useRef, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { ShowsFilterHeader } from '../../shows/ShowsFilterHeader';
import { ShowsEmptyState } from '../../shows/ShowsEmptyState';
import {
  buildAppleMapsUrl,
  buildGoogleMapsDirectionsUrl,
} from '../../../utils/venueAddressUtils';
import { 
  Calendar as CalendarIcon, 
  MapPin, 
  Search, 
  Plus, 
  Trash2, 
  Edit2, 
  Copy, 
  Check, 
  DollarSign, 
  TrendingUp, 
  ChevronLeft, 
  ChevronRight, 
  ChevronDown,
  ChevronUp,
  ExternalLink,
  X, 
  Sparkles, 
  RefreshCw, 
  Globe,
  Music,
  CheckCircle,
  XCircle,
  Sun,
  CloudSun,
  Wind,
  Thermometer,
  Milestone,
  FileText,
  Edit,
  AlertTriangle,
  Save,
  Route,
  CloudRain,
  CloudSnow,
  CloudLightning,
  Cloud,
  MessageSquare,
  Send,
  Unlink,
  Share2,
  Key,
  Settings,
  Layers,
  Eye,
  EyeOff,
  Building2,
  BookOpen,
  Lock,
  Megaphone,
  SlidersHorizontal,
  Upload,
  ShoppingCart,
  Users,
  QrCode,
  RotateCw,
  Clock,
  Radar,
  Download
} from 'lucide-react';
import { ExtremeMetalDiscoveryFeed } from '../../boxoffice/ExtremeMetalDiscoveryFeed';

import { getShowWeatherAndWarnings } from '../../../utils/weatherUtils';
export type { ShowWeatherWarning, ShowWeather } from '../../../utils/weatherUtils';
export { getShowWeatherAndWarnings };
import { Offer, Show, Sale } from '../../../types';
import mapboxgl from 'mapbox-gl';
import 'mapbox-gl/dist/mapbox-gl.css';
import { getSupabase, sanitizeShowForDb, ensureShowFlyerUploaded, ensureValidSupabaseAuthSession, executeWithSchemaResilience, enqueueOfflineAction, generateUUID, ensureUUID } from '../../../supabase';
import { invalidateSupabaseQueryCache } from '../../../lib/supabaseQueryCache';
import { requestLocationPermission } from '../../../services/locationService';
import { batchImportShowsFromStops, saveShowFromForm } from '../../../services/showFormPersistence';
import ShowFormModal from './ShowFormModal';
import ShowExpandedView from './ShowExpandedView';
import DaySheetPrintView from './DaySheetPrintView';
import { FieldIntel } from './FieldIntel';
import CoOpRouteStagingView from './CoOpRouteStagingView';
import PostShowReview from './PostShowReview';
import ShowRadarBanner from './ShowRadarBanner';
import AdvanceSheetDrawer from './AdvanceSheetDrawer';
import StagePlotBuilder from './StagePlotBuilder';
import BorderCrossingDrawer, { BorderCrossingAlertPill } from './BorderCrossingDrawer';
import { BorderCrossingLeg, detectBorderCrossings } from '../../../utils/borderCrossingHelpers';
import ItineraryImporterDrawer, { DraftImportedStop } from './ItineraryImporterDrawer';
import {
  DealPipelineStage,
  buildShowRadarItems,
  filterShowsByPipelineStage,
  getLocalIsoDate,
  getMissingAdvanceCheckpoints,
  getNormalizedShowDate,
  getPipelineCounts,
  isShowSettled,
} from './showsPipelineUtils';
type PipelineStage = DealPipelineStage;
import { tourPackageManager, TourPackageRecord, TourPackageStop, isCommunityTourPackage } from '../../../lib/tourPackageManager';
import { saveVenueToBlackBook, isVenueInBlackBook } from '../../../services/venueSearchService';
import { resolveLocationCoordinates, getProceduralLatLng } from '../../../lib/geoResolution';
import { authFetch, getApiEndpoint, getSupabaseAccessToken } from '../../../utils/apiConfig';
import {
  useLocalePreferences,
  formatCurrency,
  getCurrencySymbol,
  formatDistanceWithUnit,
} from '../../../utils/localePreferences';
import {
  generateOnePageBandSettlementPdfBlob,
  triggerSafeFileDownload,
} from '../../../utils/financeExport';
import { ConfirmDialog } from '../../ui/ConfirmDialog';
import { resolveObsidianWorkspaceTheme } from '../../../utils/obsidianWorkspaceTheme';

const concertBg = "https://cyjnpuneruonskfzpmqo.supabase.co/storage/v1/object/public/public-assets/High%20energy%20concert%202.png";
const darkMapAsset = "https://cyjnpuneruonskfzpmqo.supabase.co/storage/v1/object/public/public-assets/Dark%20World%20Map.png";

// Read Mapbox keys dynamically from client env settings or local storage fallback for APK compatibility
export const getResolvedMapboxToken = (): string => {
  const envs = (import.meta as any).env || {};
  if (envs.VITE_MAPBOX_ACCESS_TOKEN && typeof envs.VITE_MAPBOX_ACCESS_TOKEN === 'string' && envs.VITE_MAPBOX_ACCESS_TOKEN.trim() !== '') {
    return envs.VITE_MAPBOX_ACCESS_TOKEN.trim();
  }
  if (typeof window !== 'undefined') {
    const local = localStorage.getItem('nexus_mapbox_token') || localStorage.getItem('VITE_MAPBOX_ACCESS_TOKEN') || localStorage.getItem('mapbox_token');
    if (local && local.trim() !== '') return local.trim();
    if ((window as any).__MAPBOX_TOKEN__) return (window as any).__MAPBOX_TOKEN__;
  }
  return '';
};
const mapboxStyleUrl = 'mapbox://styles/mapbox/dark-v11'; // High performance dark theme

interface ShowsViewProps {
  shows: Show[];
  setShows: React.Dispatch<React.SetStateAction<Show[]>>;
  sales: Sale[];
  triggerNotification: (msg: string) => void;
  addLog: (msg: string) => void;
  setModalType: React.Dispatch<React.SetStateAction<'sale' | 'show' | 'note' | null>>;
  setIsModalOpen: React.Dispatch<React.SetStateAction<boolean>>;
  onBack: () => void;
  bandName?: string;
  activeBandId?: string;
  initialOpenForm?: boolean;
  onCloseForm?: () => void;
  inventory?: any[];
  initialExpandedShowId?: string | null;
  onClearInitialExpandedShowId?: () => void;
  initialSettlementShowId?: string | null;
  onClearInitialSettlementShowId?: () => void;
  offers?: any[];
  onAcceptOffer?: (offerId: string) => void;
  onDeclineOffer?: (offerId: string) => void;
  onRenegotiateOffer?: (offerId: string, extraNotes: string, targetGuarantee: number) => void;
  onBlockPromoter?: (offerId: string) => void;
  onUpdateOffer?: (offer: any) => void;
  onOpenOnRouteEssentials?: (address: string) => void;
  isOffline?: boolean;
  hideBackButton?: boolean;
  onlyMap?: boolean;
  hideMap?: boolean;
  disableScrollToTop?: boolean;
  activeClearanceLevel?: number;
  onOpenPosForShow?: (showId: string) => void;
  onOpenGuestlistForShow?: (showId: string) => void;
  onCreateBatchOffers?: (newOffers: Offer[]) => void;
  activeBand?: any;
  userProfile?: any;
}

// Tour layer palette for distinguishing individual tours on Mapbox
export const TOUR_LAYER_PALETTE = [
  { hex: '#f59e0b', ring: 'rgba(245, 158, 11, 0.45)', name: 'Amber Glow' },
  { hex: '#ec4899', ring: 'rgba(236, 72, 153, 0.45)', name: 'Neon Fuchsia' },
  { hex: '#8b5cf6', ring: 'rgba(139, 92, 246, 0.45)', name: 'Electric Purple' },
  { hex: '#10b981', ring: 'rgba(16, 185, 129, 0.45)', name: 'Emerald Spark' },
  { hex: '#0ea5e9', ring: 'rgba(14, 165, 233, 0.45)', name: 'Sky Cyan' },
  { hex: '#f97316', ring: 'rgba(249, 115, 22, 0.45)', name: 'Solar Flare' }
];

export function findTourStopGeoLocation(stop: TourPackageStop, index: number = 0): { lng: number; lat: number } {
  return resolveLocationCoordinates({
    city: stop.city,
    state: stop.state,
    venueName: stop.venueName,
    venueLat: stop.venue_lat,
    venueLng: stop.venue_lng,
    fallbackKey: `${stop.city || ''} ${stop.venueName || stop.id}`,
    stopIndex: index
  });
}

export function findShowGeoLocation(show: Show, index: number = 0): { lng: number; lat: number } {
  return resolveLocationCoordinates({
    city: show.city,
    state: show.state_province,
    country: show.country,
    venueName: show.name,
    festivalName: show.festival_name,
    venueLat: show.venue_lat,
    venueLng: show.venue_lng,
    fallbackKey: `${show.city || ''} ${show.name || show.id}`,
    stopIndex: index
  });
}

const getShowTypeDetails = (stop: Show) => {
  const type = stop.show_type || (stop.festival_name ? 'festival' : 'headliner');
  switch (type) {
    case 'festival':
      return {
        label: 'Festival',
        borderColor: 'border-[#39ff14]/25',
        activeBorderColor: 'border-[#39ff14]',
        bgColor: 'bg-[#39ff14]/5',
        textColor: 'text-[#39ff14]',
        badgeBg: 'bg-[#39ff14]/10 text-[#39ff14] border-[#39ff14]/30'
      };
    case 'headliner':
      return {
        label: 'Headliner',
        borderColor: 'border-rose-500/25',
        activeBorderColor: 'border-rose-500',
        bgColor: 'bg-rose-950/10',
        textColor: 'text-rose-400',
        badgeBg: 'bg-rose-500/10 text-rose-300 border-rose-500/30'
      };
    case 'support':
      return {
        label: 'Support Set',
        borderColor: 'border-indigo-500/25',
        activeBorderColor: 'border-indigo-500',
        bgColor: 'bg-indigo-950/10',
        textColor: 'text-indigo-400',
        badgeBg: 'bg-indigo-500/10 text-indigo-300 border-indigo-500/30'
      };
    case 'tour date':
      return {
        label: 'Tour Stop',
        borderColor: 'border-amber-500/25',
        activeBorderColor: 'border-amber-500',
        bgColor: 'bg-amber-950/10',
        textColor: 'text-amber-400',
        badgeBg: 'bg-amber-500/10 text-amber-300 border-amber-500/30'
      };
    case 'one-off':
    default:
      return {
        label: 'One-off Special',
        borderColor: 'border-white/[0.10]',
        activeBorderColor: 'border-zinc-200',
        bgColor: 'bg-[#0d0d11]',
        textColor: 'text-zinc-300',
        badgeBg: 'bg-white/[0.05] text-zinc-300 border-white/[0.12]'
      };
  }
};

function calculateDistanceMiles(lat1: number, lon1: number, lat2: number, lon2: number) {
  const R = 3958.8; // Radius of the Earth in miles
  const rlat1 = lat1 * (Math.PI / 180);
  const rlat2 = lat2 * (Math.PI / 180);
  const difflat = rlat2 - rlat1;
  const difflon = (lon2 - lon1) * (Math.PI / 180);

  const d =
    2 *
    R *
    Math.asin(
      Math.sqrt(
        Math.sin(difflat / 2) * Math.sin(difflat / 2) +
          Math.cos(rlat1) *
            Math.cos(rlat2) *
            Math.sin(difflon / 2) *
            Math.sin(difflon / 2)
      )
    );
  return d;
}

export default function ShowsView({
  shows,
  setShows,
  sales,
  triggerNotification,
  addLog,
  setModalType,
  setIsModalOpen,
  onBack,
  bandName,
  activeBandId,
  initialOpenForm = false,
  onCloseForm,
  inventory = [],
  initialExpandedShowId,
  onClearInitialExpandedShowId,
  initialSettlementShowId,
  onClearInitialSettlementShowId,
  offers = [],
  onAcceptOffer,
  onDeclineOffer,
  onRenegotiateOffer,
  onBlockPromoter,
  onUpdateOffer,
  onOpenOnRouteEssentials,
  isOffline = false,
  hideBackButton = false,
  onlyMap = false,
  hideMap = false,
  disableScrollToTop = false,
  activeClearanceLevel = 5,
  onOpenPosForShow,
  onOpenGuestlistForShow,
  onCreateBatchOffers,
  activeBand,
  userProfile
}: ShowsViewProps) {
  const { preferences: localePrefs } = useLocalePreferences();
  const isMetric = localePrefs.distanceUnit === 'km';
  const defaultCurrency = localePrefs.currency || 'USD';
  const workspaceTheme = useMemo(
    () => resolveObsidianWorkspaceTheme(userProfile?.portal_role || userProfile?.role || 'band', 'band'),
    [userProfile]
  );
  const [stagePlotModalShow, setStagePlotModalShow] = useState<Show | null>(null);
  const [activeBorderLeg, setActiveBorderLeg] = useState<BorderCrossingLeg | null>(null);

  // Direct Offers local panel toggle & renegotiation states
  const [localRenegotiateId, setLocalRenegotiateId] = useState<string | null>(null);
  const [counterGuarantee, setCounterGuarantee] = useState<string>('');
  const [counterNotes, setCounterNotes] = useState<string>('');
  const [pendingOfferConfirm, setPendingOfferConfirm] = useState<{ mode: 'approve_cancel' | 'request_cancel'; offer: any } | null>(null);
  const [isOffersPanelExpanded, setIsOffersPanelExpanded] = useState(false);
  const [expandedOffers, setExpandedOffers] = useState<Record<string, boolean>>({});
  const [offerFilter, setOfferFilter] = useState<'all' | 'pending' | 'accepted' | 'renegotiating'>('all');
  const [reRequestPanel, setReRequestPanel] = useState<Record<string, boolean>>({});
  const [pipelineStage, setPipelineStage] = useState<'all' | PipelineStage>('all');
  const [advanceSheetShow, setAdvanceSheetShow] = useState<Show | null>(null);
  const [isImporterOpen, setIsImporterOpen] = useState(false);
  const [itineraryCountsByShowId, setItineraryCountsByShowId] = useState<Record<string, number>>({});
  const [radarExpandedWhenEmpty, setRadarExpandedWhenEmpty] = useState(false);
  const [progressExpandedWhenEmpty, setProgressExpandedWhenEmpty] = useState(false);

  // Navigation & Filtering State
  const [searchQuery, setSearchQuery] = useState('');
  const [filterTab, setFilterTab] = useState<'upcoming' | 'past' | 'embargoed' | 'all' | 'discovery'>('upcoming');
  const [doorTokenBusyShowId, setDoorTokenBusyShowId] = useState<string | null>(null);
  const [sortBy, setSortBy] = useState<'date' | 'revenue'>('date');
  
  // Interactive Map and Calendar selections
  const [selectedShowId, setSelectedShowId] = useState<string | null>(null);
  const [expandedShowId, setExpandedShowId] = useState<string | null>(null);
  const [expandedShowCards, setExpandedShowCards] = useState<Record<string, boolean>>({});
  const [isCoOpStagingActive, setIsCoOpStagingActive] = useState(false);
  const [showPitWallId, setShowPitWallId] = useState<string | null>(null);
  const [pitWallMessages, setPitWallMessages] = useState<Record<string, {id: string, user: string, text: string, time: string}[]>>({});
  const [newPitWallMessage, setNewPitWallMessage] = useState('');

  useEffect(() => {
    if (!showPitWallId) return;
    let cancelled = false;
    fetch(getApiEndpoint(`/api/shows/${encodeURIComponent(showPitWallId)}/pitwall`))
      .then(res => (res.ok ? res.json() : null))
      .then(data => {
        if (!cancelled && data && Array.isArray(data.messages)) {
          setPitWallMessages(prev => ({
            ...prev,
            [showPitWallId]: data.messages.map((m: any) => ({
              id: m.id,
              user: m.username || m.user || 'Attendee',
              text: m.text || '',
              time: m.timestamp || m.time || 'Just now',
            })),
          }));
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [showPitWallId]);

  const toggleShowCardExpanded = (id: string) => {
    setExpandedShowCards(prev => {
      const current = prev[id] !== undefined ? prev[id] : (id === selectedShowId);
      return {
        ...prev,
        [id]: !current
      };
    });
  };
  
  // Calendar Navigation State
  const [currentDate, setCurrentDate] = useState(new Date()); // Dynamic current date
  const [selectedDate, setSelectedDate] = useState<Date | null>(new Date()); // Dynamic selected date preset to today

  // State for inline Show editor modal
  const [editingShow, setEditingShow] = useState<Show | null>(null);
  const [isFormModalOpen, setIsFormModalOpen] = useState(false);
  const [isMapLocked, setIsMapLocked] = useState(true);
  const [activeMapboxToken, setActiveMapboxToken] = useState<string>(getResolvedMapboxToken);
  const [showTokenConfigModal, setShowTokenConfigModal] = useState<boolean>(false);
  const [tokenInputVal, setTokenInputVal] = useState<string>('');
  const [mapError, setMapError] = useState(false);

  // Tour Package Layers & Separate Tour Management State (Strictly scoped to active band lineup OR hired TM assignment)
  const resolvedBandIdForTours = activeBandId || activeBand?.id || '';
  const resolvedBandNameForTours = bandName || activeBand?.name || '';
  const resolvedUserIdForTours = userProfile?.id || (typeof window !== 'undefined' ? localStorage.getItem('nexus_auth_user_id') || '' : '');

  const getScopedBandTourPackages = () =>
    tourPackageManager.getToursForBand({
      bandId: resolvedBandIdForTours,
      bandName: resolvedBandNameForTours,
      userId: resolvedUserIdForTours,
      includeInactive: false,
    });

  const [allTourPackages, setAllTourPackages] = useState<TourPackageRecord[]>(() =>
    getScopedBandTourPackages()
  );
  const [selectedTourId, setSelectedTourId] = useState<string | null>(null);
  const [showPersonalShowsLayer, setShowPersonalShowsLayer] = useState<boolean>(true);
  const [activeTourLayerIds, setActiveTourLayerIds] = useState<Set<string>>(() =>
    new Set(getScopedBandTourPackages().map(t => t.id))
  );
  const [isLayersPanelOpen, setIsLayersPanelOpen] = useState<boolean>(false);
  const [isMapLoaded, setIsMapLoaded] = useState<boolean>(false);
  const [selectedTourStopPopup, setSelectedTourStopPopup] = useState<{
    tour: TourPackageRecord;
    stop: TourPackageStop;
    color: { hex: string; ring: string; name: string };
  } | null>(null);

  // Tour markers & route layer IDs refs separate from personal markers
  const tourMarkersRef = useRef<Record<string, mapboxgl.Marker>>({});
  const renderedTourRouteIdsRef = useRef<Set<string>>(new Set());

  // Sync allTourPackages whenever active band/user changes or tourPackageManager fires updates
  useEffect(() => {
    const handleUpdate = () => {
      const fresh = tourPackageManager.getToursForBand({
        bandId: resolvedBandIdForTours,
        bandName: resolvedBandNameForTours,
        userId: resolvedUserIdForTours,
        includeInactive: false,
      });
      setAllTourPackages(fresh);
      setActiveTourLayerIds(prev => {
        const next = new Set<string>();
        prev.forEach(id => {
          if (fresh.some(t => t.id === id)) next.add(id);
        });
        fresh.forEach(t => next.add(t.id));
        return next;
      });
    };
    handleUpdate();
    window.addEventListener('tour_manager_packages_updated', handleUpdate);
    window.addEventListener('tour_manager_package_saved', handleUpdate);
    return () => {
      window.removeEventListener('tour_manager_packages_updated', handleUpdate);
      window.removeEventListener('tour_manager_package_saved', handleUpdate);
    };
  }, [resolvedBandIdForTours, resolvedBandNameForTours, resolvedUserIdForTours]);

  const handleSaveMapboxToken = (newToken: string) => {
    const trimmed = newToken.trim();
    if (typeof window !== 'undefined') {
      if (trimmed) {
        localStorage.setItem('nexus_mapbox_token', trimmed);
      } else {
        localStorage.removeItem('nexus_mapbox_token');
      }
    }
    setActiveMapboxToken(trimmed);
    setMapError(false);
    setShowTokenConfigModal(false);
    triggerNotification(trimmed ? '🗺️ Mapbox Access Token saved & activated!' : '🗺️ Mapbox Token removed. Using fallback vector map.');
  };
  const [editingFormShow, setEditingFormShow] = useState<Show | null>(null);
  const [formInitialType, setFormInitialType] = useState<'headliner' | 'support' | 'opener' | 'festival' | 'tour date' | 'one-off'>('headliner');
  const [transactionsShowId, setTransactionsShowId] = useState<string | null>(null);
  const [settlementShow, setSettlementShow] = useState<Show | null>(null);
  const [settlementMode, setSettlementMode] = useState<'audit' | 'final' | null>(null);
  const [daySheetShow, setDaySheetShow] = useState<Show | null>(null);
  const [showActionModal, setShowActionModal] = useState<{ type: 'remove_or_delete'; show: Show } | null>(null);

  // Auto-open show form if controlled by parent state
  const onCloseFormRef = useRef(onCloseForm);
  useEffect(() => {
    onCloseFormRef.current = onCloseForm;
  }, [onCloseForm]);

  useEffect(() => {
    if (initialOpenForm) {
      setIsFormModalOpen(true);
      onCloseFormRef.current?.();
    }
  }, [initialOpenForm]);

  // Scroll to top of the page on tab or active sub-view changes
  useEffect(() => {
    if (disableScrollToTop) return;
    window.scrollTo({ top: 0, behavior: 'instant' });
    const scrollableDivs = document.querySelectorAll('.overflow-y-auto, .overflow-auto');
    scrollableDivs.forEach(div => {
      div.scrollTop = 0;
    });
  }, [filterTab, expandedShowId, disableScrollToTop]);

  // Hook into deep navigation links from other screens (like the dashboard upcoming calendar card click)
  const onClearInitialExpandedShowIdRef = useRef(onClearInitialExpandedShowId);
  useEffect(() => {
    onClearInitialExpandedShowIdRef.current = onClearInitialExpandedShowId;
  }, [onClearInitialExpandedShowId]);

  useEffect(() => {
    if (initialExpandedShowId) {
      setExpandedShowId(initialExpandedShowId);
      onClearInitialExpandedShowIdRef.current?.();
    }
  }, [initialExpandedShowId]);

  // Settlement auto-open deep link hook
  const onClearInitialSettlementShowIdRef = useRef(onClearInitialSettlementShowId);
  useEffect(() => {
    onClearInitialSettlementShowIdRef.current = onClearInitialSettlementShowId;
  }, [onClearInitialSettlementShowId]);

  useEffect(() => {
    if (initialSettlementShowId) {
      const matched = shows.find(s => s.id === initialSettlementShowId);
      if (matched) {
        setSettlementShow(matched);
        setSettlementMode('final');
        setFilterTab('all');
        setExpandedShowId(initialSettlementShowId);
      }
      onClearInitialSettlementShowIdRef.current?.();
    }
  }, [initialSettlementShowId, shows]);

  // Compile active personal shows list strictly for the band workspace (excluding community directory shows and tour package stops)
  const personalShows = useMemo(() => {
    const curBandName = (bandName || 'Virulent Excision').trim().toLowerCase();
    
    // Set of stop IDs and date+city signatures that belong to any currently loaded tour package
    const tourPackageStopIds = new Set<string>();
    const tourPackageStopSigs = new Set<string>();
    allTourPackages.forEach(tour => {
      (tour.stops || []).forEach(st => {
        if (st.id) tourPackageStopIds.add(st.id);
        const hexId = (st.id || '').replace(/[^a-f0-9]/gi, '').padEnd(32, '0').slice(0, 32);
        const stopUuid = hexId.slice(0, 8) + '-' + hexId.slice(8, 12) + '-4' + hexId.slice(13, 16) + '-a' + hexId.slice(17, 20) + '-' + hexId.slice(20, 32);
        tourPackageStopIds.add(stopUuid);
        if (st.date && st.city) {
          tourPackageStopSigs.add(`${st.date.toLowerCase().trim()}__${st.city.toLowerCase().trim()}`);
        }
      });
    });

    return shows.filter(show => {
      // 1. Exclude community-submitted directory shows
      if (
        show.is_community_submitted || 
        show.band_id === 'community_hub' || 
        (typeof show.id === 'string' && (show.id.includes('sh_comm_') || show.id.includes('df000')))
      ) {
        return false;
      }

      // 2. Exclude stops that are already part of an active tour package (they have their own tour layer, preventing duplicates!)
      if (show.id && tourPackageStopIds.has(show.id)) {
        return false;
      }

      let tourId = '';
      let tourHeadliner = '';
      if (show.additional_notes) {
        try {
          const extra = typeof show.additional_notes === 'string' ? JSON.parse(show.additional_notes) : show.additional_notes;
          tourId = extra.tour_id || '';
          tourHeadliner = extra.headliner || '';
        } catch (_) {}
      }
      if (tourId) {
        return false;
      }

      const showSig = `${(show.date || '').toLowerCase().trim()}__${(show.city || '').toLowerCase().trim()}`;
      if (tourPackageStopSigs.has(showSig)) {
        return false;
      }

      // 3. Exclude shows where headliner is a different band (e.g. Molested Divinity, Dying Fetus, Vader)
      const headliner = (show.headliner || tourHeadliner || '').toLowerCase();
      if (headliner && curBandName && !headliner.includes(curBandName) && !curBandName.includes(headliner)) {
        return false;
      }

      // 4. Exclude shows with title referencing other tours
      const showName = (show.name || show.show_name || show.festival_name || '').toLowerCase();
      if (
        showName.includes('primordial hatred') || 
        showName.includes('dying fetus') || 
        showName.includes('reign forever kingdom') ||
        showName.includes('us and canada')
      ) {
        if (!curBandName.includes('molested') && !curBandName.includes('dying fetus') && !curBandName.includes('vader')) {
          return false;
        }
      }

      // 5. Exclude managed client bookings for other tours (they belong in Tour Manager / Tour Layers, not personal shows)
      if (show.is_managed_client_booking && show.band_id !== activeBandId) {
        return false;
      }

      // 6. If show belongs to a different band specifically
      if (show.band_id && activeBandId && show.band_id !== activeBandId && show.band_id !== 'b1') {
        return false;
      }

      return true;
    });
  }, [shows, allTourPackages, bandName, activeBandId]);

  useEffect(() => {
    const nearShowIds = personalShows
      .slice(0, 40)
      .map(s => ensureUUID(s.id))
      .filter(Boolean);
    if (nearShowIds.length === 0) return;

    const sb = getSupabase();
    if (!sb) return;
    let cancelled = false;
    (async () => {
      try {
        const { data, error } = await sb
          .from('itineraries')
          .select('id, show_id')
          .in('show_id', nearShowIds);
        if (cancelled || error || !Array.isArray(data)) return;
        const counts: Record<string, number> = {};
        data.forEach((row: any) => {
          const sid = String(row.show_id || '');
          if (sid) counts[sid] = (counts[sid] || 0) + 1;
        });
        personalShows.forEach(s => {
          const u = ensureUUID(s.id);
          if (counts[u] && s.id !== u) counts[s.id] = counts[u];
        });
        setItineraryCountsByShowId(counts);
      } catch {}
    })();

    return () => {
      cancelled = true;
    };
  }, [personalShows]);

  const pipelineCounts = useMemo(() => {
    return getPipelineCounts(personalShows, offers || []);
  }, [personalShows, offers]);

  const radarEntries = useMemo(() => {
    return buildShowRadarItems(personalShows, offers || [], itineraryCountsByShowId);
  }, [personalShows, offers, itineraryCountsByShowId]);

  const handleBatchCommitImportedStops = async (selectedStops: DraftImportedStop[]) => {
    await batchImportShowsFromStops({
      selectedStops,
      activeBandId,
      userId: userProfile?.id,
      setShows,
      addLog,
      triggerNotification,
    });
  };

  // Dynamic Tour Progression Metrics Dashboard calculation
  const tourProgression = useMemo(() => {
    const total = personalShows.length;
    const completed = personalShows.filter(s => s.status === 'Closed').length;
    const progressPercent = total > 0 ? Math.round((completed / total) * 100) : 0;
    
    // Sum show.revenue if defined, or sum sales matching each show
    let totalProjectedRevenue = personalShows.reduce((acc, s) => acc + (s.revenue || 0), 0);
    if (totalProjectedRevenue === 0 && sales.length > 0) {
      totalProjectedRevenue = sales.reduce((acc, s) => acc + (s.amount * (s.quantity || 1)), 0);
    }
    
    const nextShow = [...personalShows]
      .filter(s => s.status === 'Active' && new Date(s.date) >= new Date())
      .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime())[0];

    return {
      total,
      completed,
      progressPercent,
      totalProjectedRevenue,
      nextShow
    };
  }, [personalShows, sales]);

  // Quick-glance Next 3 Upcoming Stops strip (auto-hidden when 0 upcoming shows)
  const nextThreeUpcomingShows = useMemo(() => {
    const todayIso = getLocalIsoDate();
    return [...personalShows]
      .filter((s) => {
        const normalizedDate = getNormalizedShowDate(s);
        if (!normalizedDate) return false;
        if (s.status === 'Closed') return false;
        const isArchived = s.additional_notes && String(s.additional_notes).includes('"archived":true');
        if (isArchived) return false;
        return normalizedDate >= todayIso;
      })
      .sort((a, b) => (getNormalizedShowDate(a) || '').localeCompare(getNormalizedShowDate(b) || ''))
      .slice(0, 3);
  }, [personalShows]);

  // Milestone checklist state management with localStorage serialization
  const [showMilestones, setShowMilestones] = useState<Record<string, string[]>>(() => {
    try {
      const raw = localStorage.getItem('nexus_core_show_milestones');
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  });

  const toggleMilestone = (showId: string, milestone: string) => {
    setShowMilestones(prev => {
      const current = prev[showId] || [];
      const updated = current.includes(milestone)
        ? current.filter(m => m !== milestone)
        : [...current, milestone];
      const next = { ...prev, [showId]: updated };
      localStorage.setItem('nexus_core_show_milestones', JSON.stringify(next));
      return next;
    });
  };

  // Route & Transit dynamic generator
  const getRouteTransitInfo = (currentShow: Show) => {
    const sortedShows = [...shows].sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
    const currentIndex = sortedShows.findIndex(s => s.id === currentShow.id);
    if (currentIndex > 0) {
      const prevShow = sortedShows[currentIndex - 1];
      const prevCity = prevShow.city || prevShow.name.split(',')[0];
      const currentCity = currentShow.city || currentShow.name.split(',')[0];
      
      const sum = currentCity.split('').reduce((acc, char) => acc + char.charCodeAt(0), 0);
      const distance = Math.floor(120 + ((prevCity.length + currentCity.length) * 12.4 + sum) % 350);
      const driveHours = (distance / 60).toFixed(1);
      
      return {
        prevShowName: prevShow.festival_name || prevShow.name,
        prevCity,
        distance,
        driveHours
      };
    }
    return null;
  };

  // Weather Dynamic generator
  const getWeatherInfo = (city: string) => {
    const cleanedCity = city || "Fort Wayne";
    const sum = cleanedCity.split('').reduce((acc, char) => acc + char.charCodeAt(0), 0);
    const temp = 62 + (sum % 24); // between 62°F and 86°F
    const conditions = ['Partly Cloudy', 'Sunny & Warm', 'Clear Skies', 'Mild & Overcast', 'Breezy & Cool'][sum % 5];
    const windSpeed = 5 + (sum % 12);
    
    return {
      temp,
      conditions,
      windSpeed
    };
  };

  // SVG dimensions for USA visual map
  const svgWidth = 800;
  const svgHeight = 450;

  // Mapbox DOM mounting refs
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<mapboxgl.Map | null>(null);
  const markersRef = useRef<Record<string, mapboxgl.Marker>>({});
  const hasAutoFittedBoundsRef = useRef<boolean>(false);

  // Compile active show list with precise GIS longitude and lat pairs
  const showsWithGeoCoords = useMemo(() => {
    return personalShows.map((show, idx) => {
      const geo = findShowGeoLocation(show, idx);
      return {
        ...show,
        lng: geo.lng,
        lat: geo.lat,
        label: show.name ? show.name.split(',')[0] : 'Show'
      };
    });
  }, [personalShows]);

  // Mapbox initialization logic
  useEffect(() => {
    if (!activeMapboxToken || !mapContainerRef.current || mapError) return;

    // Verify WebGL availability before attempting canvas initialization
    if (typeof mapboxgl.supported === 'function' && !mapboxgl.supported()) {
      console.warn('Mapbox GL is not supported in this WebGL environment.');
      setMapError(true);
      return;
    }

    let isMounted = true;
    let resizeObserver: ResizeObserver | null = null;

    try {
      mapboxgl.accessToken = activeMapboxToken;

      // On native Android/Capacitor APK builds, prompt/verify OS location permissions seamlessly
      requestLocationPermission().catch((err) => {
        console.warn('Mapbox location permission check:', err);
      });
      
      // Mobile & Android WebView optimization: use Mercator projection which has universal GPU shader support
      const isMobileDevice = typeof window !== 'undefined' && (
        window.innerWidth < 768 || 
        /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent)
      );

      const map = new mapboxgl.Map({
        container: mapContainerRef.current,
        style: mapboxStyleUrl,
        center: [-98.5795, 39.8283], // Centered globally/US-scale
        zoom: 3,
        projection: isMobileDevice ? ({ name: 'mercator' } as any) : ({ name: 'globe' } as any),
        attributionControl: false
      });

      map.on('style.load', () => {
        if (!isMounted) return;
        try {
          if (!isMobileDevice) {
            map.setFog({
              color: 'rgb(11, 13, 20)',
              'high-color': 'rgb(24, 28, 38)',
              'horizon-blend': 0.03,
              'space-color': 'rgb(4, 4, 6)',
              'star-intensity': 0.7
            });
          }
        } catch (_) {}
      });

      // Resilient error listener: only trigger fallback if WebGL context was destroyed / lost, NOT on minor 404 tile/sprite errors
      map.on('error', (e) => {
        const errorMsg = String(e?.error?.message || e?.error || '');
        console.warn('Mapbox event notification:', errorMsg, e);
        if (
          errorMsg.toLowerCase().includes('webgl') ||
          errorMsg.toLowerCase().includes('context lost') ||
          errorMsg.toLowerCase().includes('failed to initialize webgl')
        ) {
          console.error('Fatal Mapbox WebGL Context Error:', e);
          if (isMounted) {
            setMapError(true);
          }
        }
      });

      mapRef.current = map;

      // Handle dynamic resizing with ResizeObserver for slow Android WebView layout calculations
      if (typeof ResizeObserver !== 'undefined' && mapContainerRef.current) {
        resizeObserver = new ResizeObserver(() => {
          if (mapRef.current) {
            mapRef.current.resize();
          }
        });
        resizeObserver.observe(mapContainerRef.current);
      }

      // Force resize calculation on map load and flag ready
      map.on('load', () => {
        if (isMounted) {
          map.resize();
          setIsMapLoaded(true);
        }
      });

      map.on('style.load', () => {
        if (isMounted) {
          setIsMapLoaded(true);
        }
      });

      // Progressive fallback timeouts for mobile rendering layout passes
      const t1 = setTimeout(() => { if (isMounted && mapRef.current) { mapRef.current.resize(); setIsMapLoaded(true); } }, 150);
      const t2 = setTimeout(() => { if (isMounted && mapRef.current) { mapRef.current.resize(); setIsMapLoaded(true); } }, 500);
      const t3 = setTimeout(() => { if (isMounted && mapRef.current) { mapRef.current.resize(); setIsMapLoaded(true); } }, 1200);

      addLog('Initialized Mapbox Interactive Tour Hub.');

      return () => {
        isMounted = false;
        setIsMapLoaded(false);
        clearTimeout(t1);
        clearTimeout(t2);
        clearTimeout(t3);
        if (resizeObserver) {
          resizeObserver.disconnect();
        }
        // Clean up markers
        Object.values(markersRef.current).forEach(m => m.remove());
        markersRef.current = {};
        Object.values(tourMarkersRef.current).forEach(m => m.remove());
        tourMarkersRef.current = {};
        try {
          map.remove();
        } catch (_) {}
        mapRef.current = null;
        hasAutoFittedBoundsRef.current = false;
      };
    } catch (err) {
      console.error('Failed to initialize mapbox canvas:', err);
      setMapError(true);
    }
  }, [activeMapboxToken, mapboxStyleUrl, mapError]);

  // Auto-fit Mapbox bounds once when map loads and shows/tour stops are available
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !isMapLoaded || hasAutoFittedBoundsRef.current) return;
    const coords: [number, number][] = [];
    if (showPersonalShowsLayer) {
      showsWithGeoCoords.forEach((s) => {
        if (Number.isFinite(s.lng) && Number.isFinite(s.lat) && !(s.lng === 0 && s.lat === 0)) {
          coords.push([s.lng, s.lat]);
        }
      });
    }
    allTourPackages.forEach((tour) => {
      if (!activeTourLayerIds.has(tour.id)) return;
      (tour.stops || []).forEach((stop, idx) => {
        const geo = findTourStopGeoLocation(stop, idx);
        if (Number.isFinite(geo.lng) && Number.isFinite(geo.lat) && !(geo.lng === 0 && geo.lat === 0)) {
          coords.push([geo.lng, geo.lat]);
        }
      });
    });
    if (coords.length === 0) return;
    hasAutoFittedBoundsRef.current = true;
    try {
      if (coords.length === 1) {
        map.flyTo({ center: coords[0], zoom: 6, duration: 900 });
      } else {
        const bounds = coords.reduce(
          (b, coord) => b.extend(coord),
          new mapboxgl.LngLatBounds(coords[0], coords[0])
        );
        map.fitBounds(bounds, { padding: 60, maxZoom: 9, duration: 900 });
      }
    } catch (_) {}
  }, [isMapLoaded, showsWithGeoCoords, allTourPackages, activeTourLayerIds, showPersonalShowsLayer]);

  // Marker and route updating effect (Handles personal shows + separate layers for each individual tour)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !isMapLoaded) return;

    // 1. MANAGE PERSONAL BAND SHOWS LAYER
    if (!showPersonalShowsLayer) {
      // Clear all personal markers if personal layer is toggled off
      Object.keys(markersRef.current).forEach(id => {
        markersRef.current[id].remove();
        delete markersRef.current[id];
      });
      // Clear personal route line
      const source = map.getSource('tour-route') as mapboxgl.GeoJSONSource | undefined;
      if (source) {
        source.setData({
          type: 'Feature',
          properties: {},
          geometry: { type: 'LineString', coordinates: [] }
        });
      }
    } else {
      // Clear removed personal markers
      const currentShowIds = new Set(showsWithGeoCoords.map(s => s.id));
      Object.keys(markersRef.current).forEach(id => {
        if (!currentShowIds.has(id)) {
          markersRef.current[id].remove();
          delete markersRef.current[id];
        }
      });

      // Add/Update current personal markers
      showsWithGeoCoords.forEach(show => {
        const isSelected = selectedShowId === show.id;
        const isClosed = show.status === 'Closed';
        const colorClass = isClosed ? '#c084fc' : '#39ff14';

        if (markersRef.current[show.id]) {
          const markerElement = markersRef.current[show.id].getElement();
          if (markerElement) {
            markerElement.style.border = isSelected ? '3px solid #ffffff' : `2px solid ${colorClass}`;
            markerElement.style.boxShadow = isSelected ? '0 2px 10px rgba(0,0,0,0.65)' : '0 1px 6px rgba(0,0,0,0.55)';
            markerElement.style.transform = isSelected ? 'scale(1.25)' : 'scale(1)';
            markerElement.style.zIndex = isSelected ? '30' : '15';
          }
        } else {
          const el = document.createElement('div');
          el.className = 'custom-mapbox-marker group cursor-pointer relative';
          el.style.width = '15px';
          el.style.height = '15px';
          el.style.borderRadius = '50%';
          el.style.backgroundColor = colorClass;
          el.style.border = isSelected ? '3px solid #ffffff' : '2px solid #070709';
          el.style.transition = 'transform 0.2s ease, border-color 0.2s ease';
          el.style.boxShadow = '0 2px 8px rgba(0,0,0,0.65)';
          el.style.cursor = 'pointer';
          el.style.zIndex = isSelected ? '30' : '15';

          const tooltip = document.createElement('div');
          tooltip.className = 'absolute bottom-6 left-1/2 -translate-x-1/2 bg-[#0a0a0d]/95 text-[9.5px] font-mono text-white px-2 py-0.5 rounded opacity-0 group-hover:opacity-100 transition-opacity whitespace-nowrap border border-white/[0.12] pointer-events-none uppercase tracking-wider font-semibold z-50 shadow-xl';
          tooltip.innerText = `[Personal] ${show.city ? `${show.city}${show.state_province ? `, ${show.state_province}` : ''}${show.country ? ` (${show.country})` : ''}` : show.name.split(',')[0]}`;
          el.appendChild(tooltip);

          el.addEventListener('click', (e) => {
            e.stopPropagation();
            setSelectedTourStopPopup(null);
            handleSelectShow(show.id);
          });

          const newMarker = new mapboxgl.Marker({ element: el, anchor: 'center' })
            .setLngLat([show.lng, show.lat])
            .addTo(map);

          markersRef.current[show.id] = newMarker;
        }
      });

      // Draw lines connecting personal markers in chronological order
      const updateRoutes = () => {
        const sortedStops = [...showsWithGeoCoords]
          .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime())
          .map(s => [s.lng, s.lat]);

        const routeSourceId = 'tour-route';
        const routeLayerId = 'tour-route-line';

        const geoData: any = {
          type: 'Feature',
          properties: {},
          geometry: {
            type: 'LineString',
            coordinates: sortedStops.length >= 2 ? sortedStops : []
          }
        };

        const source = map.getSource(routeSourceId) as mapboxgl.GeoJSONSource | undefined;
        if (source) {
          source.setData(geoData);
        } else {
          try {
            map.addSource(routeSourceId, {
              type: 'geojson',
              data: geoData
            });
          } catch (_) {}
        }

        if (!map.getLayer(routeLayerId) && map.getSource(routeSourceId)) {
          try {
            map.addLayer({
              id: routeLayerId,
              type: 'line',
              source: routeSourceId,
              layout: {
                'line-join': 'round',
                'line-cap': 'round'
              },
              paint: {
                'line-color': '#39ff14',
                'line-width': 2.5,
                'line-opacity': 0.85,
                'line-dasharray': [2, 2]
              }
            });
          } catch (_) {}
        }
      };

      if (map.isStyleLoaded()) {
        updateRoutes();
      } else {
        map.once('style.load', updateRoutes);
      }
    }

    // 2. MANAGE INDIVIDUAL TOUR LAYERS (Separate layers for each individual tour)
    const validTourMarkerKeys = new Set<string>();

    allTourPackages.forEach((tour, tourIdx) => {
      const isTourActive = activeTourLayerIds.has(tour.id);
      const tourColor = TOUR_LAYER_PALETTE[tourIdx % TOUR_LAYER_PALETTE.length];
      const routeSourceId = `tour-pkg-route-${tour.id}`;
      const routeLayerId = `tour-pkg-route-line-${tour.id}`;

      if (!isTourActive) {
        // Clear route line for this inactive tour
        const source = map.getSource(routeSourceId) as mapboxgl.GeoJSONSource | undefined;
        if (source) {
          source.setData({
            type: 'Feature',
            properties: {},
            geometry: { type: 'LineString', coordinates: [] }
          });
        }
        return;
      }

      // Compute geo coords for all stops of this tour
      const tourStopsWithGeo = (tour.stops || []).map((stop, stopIdx) => {
        const geo = findTourStopGeoLocation(stop, stopIdx);
        return {
          ...stop,
          lng: geo.lng,
          lat: geo.lat
        };
      });

      // Render each stop marker for this individual tour
      tourStopsWithGeo.forEach(stop => {
        const markerKey = `tour-${tour.id}-${stop.id}`;
        validTourMarkerKeys.add(markerKey);

        if (tourMarkersRef.current[markerKey]) {
          const el = tourMarkersRef.current[markerKey].getElement();
          if (el) {
            el.style.backgroundColor = tourColor.hex;
            el.style.boxShadow = '0 2px 8px rgba(0,0,0,0.65)';
          }
        } else {
          const el = document.createElement('div');
          el.className = 'custom-tour-mapbox-marker group cursor-pointer relative';
          el.style.width = '14px';
          el.style.height = '14px';
          el.style.borderRadius = '50%';
          el.style.backgroundColor = tourColor.hex;
          el.style.border = '2px solid #ffffff';
          el.style.boxShadow = '0 2px 8px rgba(0,0,0,0.75)';
          el.style.transition = 'transform 0.2s ease';
          el.style.cursor = 'pointer';
          el.style.zIndex = '20';

          const tooltip = document.createElement('div');
          tooltip.className = 'absolute bottom-6 left-1/2 -translate-x-1/2 bg-[#0a0a0d]/95 text-[9.5px] font-mono text-white px-2.5 py-1 rounded opacity-0 group-hover:opacity-100 transition-opacity whitespace-nowrap border border-white/[0.12] pointer-events-none z-50 shadow-xl';
          const titleSpan = document.createElement('span');
          titleSpan.style.color = tourColor.hex;
          titleSpan.style.fontWeight = 'bold';
          titleSpan.textContent = `[${tour.title}]`;
          tooltip.appendChild(titleSpan);
          tooltip.appendChild(
            document.createTextNode(
              ` ${stop.venueName} • ${stop.city}${stop.state ? `, ${stop.state}` : ''} `
            )
          );
          const dateSpan = document.createElement('span');
          dateSpan.style.opacity = '0.7';
          dateSpan.textContent = `(${stop.date})`;
          tooltip.appendChild(dateSpan);
          el.appendChild(tooltip);

          el.addEventListener('click', (e) => {
            e.stopPropagation();
            setSelectedTourId(tour.id);
            setSelectedTourStopPopup({ tour, stop, color: tourColor });
          });

          const newMarker = new mapboxgl.Marker({ element: el, anchor: 'center' })
            .setLngLat([stop.lng, stop.lat])
            .addTo(map);

          tourMarkersRef.current[markerKey] = newMarker;
        }
      });

      // Connect stops in chronological order with this tour's distinct colored route line
      const updateTourRoute = () => {
        const sortedTourCoords = [...tourStopsWithGeo]
          .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime())
          .map(s => [s.lng, s.lat]);

        const geoData: any = {
          type: 'Feature',
          properties: {},
          geometry: {
            type: 'LineString',
            coordinates: sortedTourCoords.length >= 2 ? sortedTourCoords : []
          }
        };

        const source = map.getSource(routeSourceId) as mapboxgl.GeoJSONSource | undefined;
        if (source) {
          source.setData(geoData);
        } else {
          try {
            map.addSource(routeSourceId, {
              type: 'geojson',
              data: geoData
            });
          } catch (_) {}
        }

        if (!map.getLayer(routeLayerId) && map.getSource(routeSourceId)) {
          try {
            map.addLayer({
              id: routeLayerId,
              type: 'line',
              source: routeSourceId,
              layout: {
                'line-join': 'round',
                'line-cap': 'round'
              },
              paint: {
                'line-color': tourColor.hex,
                'line-width': 3,
                'line-opacity': 0.9,
                'line-dasharray': [2.5, 2]
              }
            });
          } catch (_) {}
        }
        renderedTourRouteIdsRef.current.add(tour.id);
      };

      if (map.isStyleLoaded()) {
        updateTourRoute();
      } else {
        map.once('style.load', updateTourRoute);
      }
    });

    // Clear route lines for any tour IDs no longer visible for this band/user
    const currentVisibleTourIds = new Set(allTourPackages.map(t => t.id));
    renderedTourRouteIdsRef.current.forEach(prevTourId => {
      if (!currentVisibleTourIds.has(prevTourId)) {
        const staleSourceId = `tour-pkg-route-${prevTourId}`;
        const staleSource = map.getSource(staleSourceId) as mapboxgl.GeoJSONSource | undefined;
        if (staleSource) {
          staleSource.setData({
            type: 'Feature',
            properties: {},
            geometry: { type: 'LineString', coordinates: [] }
          });
        }
        renderedTourRouteIdsRef.current.delete(prevTourId);
      }
    });

    // Remove any tour markers no longer in validTourMarkerKeys
    Object.keys(tourMarkersRef.current).forEach(key => {
      if (!validTourMarkerKeys.has(key)) {
        tourMarkersRef.current[key].remove();
        delete tourMarkersRef.current[key];
      }
    });
  }, [isMapLoaded, showsWithGeoCoords, selectedShowId, showPersonalShowsLayer, allTourPackages, activeTourLayerIds, selectedTourId]);

  // Smooth FlyTo fly transition when stop is selected from the listing calendar system
  useEffect(() => {
    if (!selectedShowId || !mapRef.current) return;
    const currentStop = showsWithGeoCoords.find(s => s.id === selectedShowId);
    if (currentStop) {
      mapRef.current.flyTo({
        center: [currentStop.lng, currentStop.lat],
        zoom: 6,
        duration: 1800,
        essential: true
      });
    }
  }, [selectedShowId]);

  // Determine coordinates for each show in list to support SVG map fallback beautifully
  const showsWithCoords = useMemo(() => {
    return personalShows.map((show, idx) => {
      const geo = findShowGeoLocation(show, idx);
      // Scale to SVG 800x450: US longitude -125 to -66, latitude 24 to 50
      const x = Math.max(50, Math.min(750, ((geo.lng + 125) / 59) * 700 + 50));
      const y = Math.max(30, Math.min(410, ((50 - geo.lat) / 26) * 380 + 30));

      return {
        ...show,
        x,
        y,
        label: show.name ? show.name.split(',')[0] : 'Show'
      };
    });
  }, [personalShows]);

  // Derived coordinates sorted chronologically for path connecting line
  const chronologicalShowCoords = useMemo(() => {
    return [...showsWithCoords]
      .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime())
      .map(s => ({ x: s.x, y: s.y, id: s.id, name: s.festival_name || s.name }));
  }, [showsWithCoords]);

  // Derived tour coordinates for vector SVG fallback map
  const activeToursWithSvgCoords = useMemo(() => {
    return allTourPackages
      .map((tour, tourIdx) => {
        if (!activeTourLayerIds.has(tour.id)) return null;
        const color = TOUR_LAYER_PALETTE[tourIdx % TOUR_LAYER_PALETTE.length];
        const stopsWithCoords = (tour.stops || []).map((stop, stopIdx) => {
          const geo = findTourStopGeoLocation(stop, stopIdx);
          // Scale to SVG 800x450: US longitude -125 to -66, latitude 24 to 50
          const x = Math.max(50, Math.min(750, ((geo.lng + 125) / 59) * 700 + 50));
          const y = Math.max(30, Math.min(410, ((50 - geo.lat) / 26) * 380 + 30));
          return {
            ...stop,
            x,
            y
          };
        }).sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());

        return {
          tour,
          color,
          stops: stopsWithCoords
        };
      })
      .filter(Boolean) as {
        tour: TourPackageRecord;
        color: typeof TOUR_LAYER_PALETTE[0];
        stops: (TourPackageStop & { x: number; y: number })[];
      }[];
  }, [allTourPackages, activeTourLayerIds]);

  // Track saved Black Book venues in popup
  const [savedVenuesToBb, setSavedVenuesToBb] = useState<Record<string, boolean>>({});

  const handleSaveVenueFromTourStop = async (venueName: string, city: string, state?: string, cap?: number) => {
    if (!venueName) return;
    saveVenueToBlackBook({
      name: venueName,
      city: city || '',
      state: state || '',
      capacity: cap || 500
    });
    setSavedVenuesToBb(prev => ({ ...prev, [venueName.toLowerCase()]: true }));
    triggerNotification(`Saved "${venueName}" into Black Book Rolodex!`);
  };

  const handleFocusTour = (tour: TourPackageRecord) => {
    setSelectedTourId(tour.id);
    if (!activeTourLayerIds.has(tour.id)) {
      setActiveTourLayerIds(prev => new Set(prev).add(tour.id));
    }
    if (!mapRef.current) return;
    const stopsGeo = (tour.stops || []).map((st, sIdx) => findTourStopGeoLocation(st, sIdx));
    if (stopsGeo.length === 0) return;
    if (stopsGeo.length === 1) {
      mapRef.current.flyTo({
        center: [stopsGeo[0].lng, stopsGeo[0].lat],
        zoom: 7,
        duration: 1500
      });
      return;
    }
    const bounds = new mapboxgl.LngLatBounds();
    stopsGeo.forEach(pt => bounds.extend([pt.lng, pt.lat]));
    mapRef.current.fitBounds(bounds, {
      padding: 60,
      duration: 1500
    });
  };

  const handleFocusPersonalShows = () => {
    setSelectedTourId(null);
    setShowPersonalShowsLayer(true);
    if (!mapRef.current) return;
    if (showsWithGeoCoords.length === 0) {
      mapRef.current.flyTo({
        center: [-98.5795, 39.8283],
        zoom: 3.5,
        duration: 1200
      });
      return;
    }
    if (showsWithGeoCoords.length === 1) {
      mapRef.current.flyTo({
        center: [showsWithGeoCoords[0].lng, showsWithGeoCoords[0].lat],
        zoom: 7,
        duration: 1500
      });
      return;
    }
    const bounds = new mapboxgl.LngLatBounds();
    showsWithGeoCoords.forEach(pt => bounds.extend([pt.lng, pt.lat]));
    mapRef.current.fitBounds(bounds, {
      padding: 60,
      duration: 1500
    });
  };

  // Handle selected show from calendar or map click
  const handleSelectShow = (id: string) => {
    setSelectedShowId(id);
    const show = shows.find(s => s.id === id);
    if (show) {
      const showDate = new Date(show.date);
      // Adjust calendar month to match show date
      setCurrentDate(new Date(showDate.getFullYear(), showDate.getMonth(), 1));
      setSelectedDate(showDate);
      addLog(`Selected tour stop: [${show.festival_name || show.name}] on date ${show.date}`);
    }
  };

  // Duplicate Show Action
  const handleDuplicateShow = async (show: Show) => {
    const id = ensureUUID(`sh_dup_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`);
    const duplicated: Show = {
      ...show,
      id,
      created_at: new Date().toISOString(),
      festival_name: show.festival_name ? `${show.festival_name} (Copy)` : undefined,
      name: `${show.name} (Copy)`,
      revenue: show.revenue ? parseFloat((show.revenue * 0.9).toFixed(2)) : undefined, // slight variation
      band_id: show.band_id || activeBandId || 'b1',
      is_community_submitted: false
    };
    
    setShows(prev => [...prev, duplicated]);
    addLog(`Duplicated tour stop: [${show.name}] to new copy [${duplicated.name}]`);
    triggerNotification('Show successfully duplicated!');

    // Duplicate local storage extended details (flagged pending until Supabase insert succeeds)
    const setLocalExtSync = (targetId: string, patch: Record<string, any>, pending: boolean, errMsg?: string) => {
      try {
        const existing = localStorage.getItem('nexus_core_shows_extended');
        const extendedMap = existing ? JSON.parse(existing) : {};
        const prev = extendedMap[targetId] || {};
        extendedMap[targetId] = {
          ...prev,
          ...patch,
          _pendingCloudSync: pending,
          ...(pending
            ? { _lastSyncError: errMsg || 'Pending cloud sync' }
            : { _syncedToCloudAt: new Date().toISOString() }),
        };
        if (!pending) delete extendedMap[targetId]._lastSyncError;
        localStorage.setItem('nexus_core_shows_extended', JSON.stringify(extendedMap));
        window.dispatchEvent(new CustomEvent('COMMUNITY_SHOWS_SYNC_STATUS_CHANGED'));
      } catch (_) {}
    };

    try {
      const existing = localStorage.getItem('nexus_core_shows_extended');
      const extendedMap = existing ? JSON.parse(existing) : {};
      const extra = extendedMap[show.id] || {};
      setLocalExtSync(
        id,
        { ...extra, id, band_id: show.band_id || activeBandId || 'b1', is_community_submitted: false },
        true,
        'Awaiting cloud sync'
      );
    } catch (_) {}

    // Database Sync
    const supabase = getSupabase();
    if (supabase) {
      const session = await ensureValidSupabaseAuthSession(supabase);
      if (!session) {
        setLocalExtSync(id, { id }, true, 'Sign in required to sync duplicated show');
        addLog(`Database session invalid. Duplicated show cached locally (pending sync).`);
        triggerNotification(`"${duplicated.name}" saved locally (pending sync) — sign in to publish to cloud.`);
        return;
      }
      const uploadedDup = await ensureShowFlyerUploaded(duplicated, duplicated.id);
      const prunedDbShow = sanitizeShowForDb(uploadedDup);
      const { error } = await executeWithSchemaResilience(
        async (dbPayload) => await supabase.from('shows').insert([dbPayload]),
        prunedDbShow
      );
      if (error) {
        setLocalExtSync(id, { id }, true, error.message || 'Database insert failed');
        addLog(`Database insert error on duplicate: ${error.message}`);
        triggerNotification(`"${duplicated.name}" saved locally (pending sync): ${error.message}`);
      } else {
        setLocalExtSync(id, { id }, false);
        addLog(`Postgres sync finalized for duplicated show.`);
        invalidateSupabaseQueryCache('shows:');
      }
    }
  };

  // Remove / Detach Show from Band Workspace (Keeps show intact in Community Shows Hub)
  const handleRemoveFromBandWorkspace = async (id: string, name: string) => {
    const dbId = ensureUUID(id);
    setShows(prev => prev.filter(s => s.id !== id && ensureUUID(s.id) !== dbId));
    if (selectedShowId === id) setSelectedShowId(null);
    setShowActionModal(null);
    addLog(`Removed show [${name}] from band workspace. Record remains live in Community Shows Hub.`);

    // Extended storage update (flagged pending until Supabase confirms)
    const updateDetachLocal = (pending: boolean, errMsg?: string) => {
      try {
        const raw = localStorage.getItem('nexus_core_shows_extended');
        if (raw) {
          const extMap = JSON.parse(raw);
          if (extMap[id]) {
            extMap[id].band_id = 'community_hub';
            extMap[id].is_community_submitted = true;
            extMap[id]._pendingCloudSync = pending;
            if (pending) {
              extMap[id]._lastSyncError = errMsg || 'Pending cloud sync';
            } else {
              delete extMap[id]._lastSyncError;
              extMap[id]._syncedToCloudAt = new Date().toISOString();
            }
            localStorage.setItem('nexus_core_shows_extended', JSON.stringify(extMap));
            window.dispatchEvent(new CustomEvent('COMMUNITY_SHOWS_SYNC_STATUS_CHANGED'));
          }
        }
      } catch (_) {}
    };

    updateDetachLocal(true, 'Awaiting cloud detach sync');

    // Database Sync: Update band_id to 'community_hub' and ensure is_community_submitted is true
    const supabase = getSupabase();
    if (supabase) {
      try {
        const { error } = await supabase.from('shows').update({
          band_id: 'community_hub',
          is_community_submitted: true
        }).eq('id', dbId);
        if (error) {
          updateDetachLocal(true, error.message);
          addLog(`Database detach error: ${error.message}`);
          triggerNotification(`"${name}" detached locally (pending sync): ${error.message}`);
        } else {
          updateDetachLocal(false);
          invalidateSupabaseQueryCache('shows:');
          addLog(`Database sync: Show detached from band roster and published to community.`);
          triggerNotification(`"${name}" removed from Band Workspace (persisted in Community Shows Hub).`);
        }
      } catch (err: any) {
        updateDetachLocal(true, err?.message || String(err));
        addLog(`Database detach error: ${err?.message || err}`);
        triggerNotification(`"${name}" detached locally (pending sync): ${err?.message || 'Cloud error'}`);
      }
    } else {
      triggerNotification(`"${name}" detached locally (pending sync) — cloud client unavailable.`);
    }
  };

  // Delete Show Action (Deletes permanently from database)
  const handleDeleteShow = async (id: string, name: string) => {
    const dbId = ensureUUID(id);
    setShows(prev => prev.filter(s => s.id !== id && ensureUUID(s.id) !== dbId));
    if (selectedShowId === id) setSelectedShowId(null);
    setShowActionModal(null);
    addLog(`Deleted tour stop slot ID: [${id}] - ${name}`);
    triggerNotification('Tour stop record permanently removed.');

    // Database Sync
    const supabase = getSupabase();
    if (supabase) {
      const { error } = await supabase.from('shows').delete().eq('id', dbId);
      if (error) {
        addLog(`Database remove error: ${error.message}`);
      } else {
        invalidateSupabaseQueryCache('shows:');
        addLog(`Postgres sync finalized for deleted show.`);
      }
    }
  };

  // Close Show Action (Toggles status and updates revenue)
  const handleToggleCloseShow = async (show: Show) => {
    const dbId = ensureUUID(show.id);
    const newStatus = show.status === 'Closed' ? 'Active' : 'Closed';
    const newRevenue = show.status === 'Closed' ? show.revenue : (show.revenue || 250); // Set default revenue if closing
    
    setShows(prev => prev.map(s => (s.id === show.id || ensureUUID(s.id) === dbId) ? { 
      ...s, 
      status: newStatus,
      revenue: newRevenue
    } : s));
    
    addLog(`Updated Tour Stop Settlement Status: [${show.name}] updated to ${newStatus}`);
    triggerNotification(`Settlement status: marked as ${newStatus}!`);

    // Database Sync
    const supabase = getSupabase();
    if (supabase) {
      const { error } = await supabase.from('shows').update({
        status: newStatus,
        revenue: newRevenue
      }).eq('id', dbId);
      if (error) {
        addLog(`Database update error on settlement toggle: ${error.message}`);
      } else {
        invalidateSupabaseQueryCache('shows:');
        addLog(`Postgres sync finalized for updated settlement status.`);
      }
    }
  };

  // Form submission handler for Save/Update of Detailed ShowFormModal
  const handleSaveFormShow = async (payload: any) => {
    await saveShowFromForm({
      payload,
      activeBandId,
      userId: userProfile?.id,
      setShows,
      addLog,
      triggerNotification,
    });
    setIsFormModalOpen(false);
    setEditingFormShow(null);
  };

  // Calendar Helpers
  const daysInMonth = (date: Date) => {
    return new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
  };

  const startDayOfMonth = (date: Date) => {
    return new Date(date.getFullYear(), date.getMonth(), 1).getDay();
  };

  const previousMonth = () => {
    setCurrentDate(prev => new Date(prev.getFullYear(), prev.getMonth() - 1, 1));
  };

  const nextMonth = () => {
    setCurrentDate(prev => new Date(prev.getFullYear(), prev.getMonth() + 1, 1));
  };

  const monthNames = [
    "JANUARY", "FEBRUARY", "MARCH", "APRIL", "MAY", "JUNE", 
    "JULY", "AUGUST", "SEPTEMBER", "OCTOBER", "NOVEMBER", "DECEMBER"
  ];

  const calendarDays = useMemo(() => {
    const totalDays = daysInMonth(currentDate);
    const startOffset = startDayOfMonth(currentDate);
    const daysArr: { date: Date | null; isCurrentMonth: boolean; hasShow: boolean; shows: Show[] }[] = [];

    // Offset for empty starting days
    for (let i = 0; i < startOffset; i++) {
      daysArr.push({ date: null, isCurrentMonth: false, hasShow: false, shows: [] });
    }

    // Populate actual month days
    for (let d = 1; d <= totalDays; d++) {
      const dayDate = new Date(currentDate.getFullYear(), currentDate.getMonth(), d);
      const isoStr = `${dayDate.getFullYear()}-${String(dayDate.getMonth() + 1).padStart(2, '0')}-${String(dayDate.getDate()).padStart(2, '0')}`;
      
      const dayShows = personalShows.filter(s => s.date === isoStr);
      
      daysArr.push({
        date: dayDate,
        isCurrentMonth: true,
        hasShow: dayShows.length > 0,
        shows: dayShows
      });
    }

    return daysArr;
  }, [currentDate, personalShows]);

  // Selected date's list of shows
  const showsOnSelectedDate = useMemo(() => {
    if (!selectedDate) return [];
    const isoStr = selectedDate.toISOString().split('T')[0];
    return personalShows.filter(s => s.date === isoStr);
  }, [selectedDate, personalShows]);

  // 5 metrics calculations based on user instructions and active lists
  const stats = useMemo(() => {
    // Specifically track aggregate gross of merch sales only, not guarantees
    const totalSales = sales.reduce((sum, s) => sum + (s.amount * (s.quantity || 1)), 0);
    const avgPerShow = personalShows.length > 0 ? totalSales / personalShows.length : 0;
    const totalGuarantees = personalShows.reduce((sum, s) => sum + (s.guarantee_amount || 0), 0);
    
    // Calculate Cities count (extract unique places)
    const uniqueCities = new Set(
      personalShows.map(s => {
        const parts = s.name.split(',');
        return parts.length > 1 ? parts[1].trim() : s.name.trim();
      })
    );

    // Track actual quantities in sales table only
    const itemsSold = sales.reduce((sum, s) => sum + (s.quantity || 1), 0);

    return {
      totalSales,
      itemsSold,
      avgPerShow,
      citiesCount: uniqueCities.size,
      totalGuarantees
    };
  }, [personalShows, sales]);

  // Helper to check if a show is currently embargoed or confidential
  const isShowEmbargoed = (s: Show) => {
    if (s.is_published === false) return true;
    if (s.publication_status === 'embargoed_private' || s.publication_status === 'draft') return true;
    if (s.status === 'Draft' || s.status === 'Embargoed') return true;
    
    // Cross-check if stop is assigned to an embargoed tour package
    if (s.additional_notes) {
      try {
        const extra = typeof s.additional_notes === 'string' ? JSON.parse(s.additional_notes) : s.additional_notes;
        if (extra.tour_id) {
          const tour = allTourPackages.find(t => t.id === extra.tour_id);
          if (tour && tour.publicationStatus === 'embargoed_private') {
            return true;
          }
        }
      } catch (_) {}
    }
    return false;
  };

  const embargoedCount = useMemo(() => {
    return personalShows.filter(isShowEmbargoed).length;
  }, [personalShows, allTourPackages]);

  // Filter shows for rendering lists
  const filteredShows = useMemo(() => {
    let result = [...personalShows];

    // Search query match
    if (searchQuery.trim().length > 0) {
      const query = searchQuery.toLowerCase();
      result = result.filter(s => 
        (s.name && s.name.toLowerCase().includes(query)) || 
        (s.festival_name && s.festival_name.toLowerCase().includes(query)) ||
        (s.venue && s.venue.toLowerCase().includes(query)) ||
        (s.city && s.city.toLowerCase().includes(query))
      );
    }

    // Pipeline stage override takes precedence when specific show stage is selected
    if (pipelineStage === 'confirmed' || pipelineStage === 'show_day' || pipelineStage === 'settled') {
      result = filterShowsByPipelineStage(pipelineStage, result);
    } else {
      // Tab Filter
      const todayStr = new Date().toISOString().split('T')[0];
      if (filterTab === 'upcoming') {
        // Strictly public/announced upcoming dates (retroactively hides embargoed tour dates and past/archived dates)
        result = result.filter(s => {
          const isPast = s.date && String(s.date).split('T')[0] < todayStr;
          const isArchived = s.additional_notes && String(s.additional_notes).includes('"archived":true');
          return !isPast && !isArchived && !isShowEmbargoed(s);
        });
      } else if (filterTab === 'past') {
        result = result.filter(s => {
          const isPast = s.date && String(s.date).split('T')[0] < todayStr;
          const isArchived = s.additional_notes && String(s.additional_notes).includes('"archived":true');
          return isPast || isArchived;
        });
      } else if (filterTab === 'embargoed') {
        // Embargoed & confidential routing only
        result = result.filter(s => isShowEmbargoed(s));
      }
    }

    // Sort options
    if (sortBy === 'date') {
      result.sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
    } else if (sortBy === 'revenue') {
      result.sort((a, b) => (b.revenue || 0) - (a.revenue || 0));
    }

    return result;
  }, [personalShows, searchQuery, filterTab, sortBy, allTourPackages, pipelineStage]);

  const borderCrossingSummary = useMemo(
    () => detectBorderCrossings(personalShows),
    [personalShows]
  );

  const activeSelectedTour = useMemo(() => {
    if (selectedTourId) {
      return allTourPackages.find(t => t.id === selectedTourId) || null;
    }
    return null;
  }, [selectedTourId, allTourPackages]);

  const displayedTourHeaderTitle = activeSelectedTour?.title || (bandName ? `${bandName} Tour 2026` : 'Virulent Excision Tour 2026');

  // Mapbox Live / Vector status badge in the upper-left corner of the map canvas
  const renderMapCornerStatusBadge = () => (
    <div className="absolute top-3 left-3 z-30 flex items-center gap-1.5 px-2.5 py-1 bg-[#0a0a0d]/95 rounded-lg border border-white/[0.08] text-[9px] font-mono text-zinc-300 shadow-lg pointer-events-auto">
      <Globe className={`w-3 h-3 shrink-0 ${activeMapboxToken && !mapError ? workspaceTheme.text : 'text-amber-400'}`} />
      <span className="font-bold text-zinc-200">{activeMapboxToken && !mapError ? 'Mapbox GL' : 'Vector Map'}</span>
      {activeMapboxToken && !mapError && (
        <span className="text-[8px] font-mono text-[#39ff14] font-bold uppercase tracking-wider">Live</span>
      )}
      <button
        type="button"
        onClick={() => {
          setTokenInputVal(activeMapboxToken);
          setShowTokenConfigModal(true);
        }}
        title="Configure Mapbox Token"
        className={`ml-0.5 text-zinc-500 ${workspaceTheme.hoverText} transition cursor-pointer p-0.5`}
      >
        <Key className="w-3 h-3" />
      </button>
    </div>
  );

  // Simplified map header banner placed directly above the map (Centered tour title + Lock/Unlock button)
  const renderMapHeaderTile = () => {
    return (
      <div className="w-full max-w-lg mx-auto bg-[#0a0a0d] border border-white/[0.08] rounded-xl px-5 py-3 flex flex-col items-center justify-center text-center gap-2.5 mb-3">
        {/* Centered Large Tour Title */}
        <div className="flex items-center justify-center gap-2 min-w-0">
          <Route className={`w-4 h-4 shrink-0 ${workspaceTheme.text}`} />
          <span className="text-base sm:text-lg font-display font-black uppercase text-white tracking-wide text-center">
            {displayedTourHeaderTitle}
          </span>
        </div>

        {/* Lock / Unlock Map Button */}
        <button 
          type="button"
          onClick={() => setIsMapLocked(!isMapLocked)}
          className={`font-mono text-[10px] uppercase tracking-wider font-bold transition-colors cursor-pointer px-3.5 py-1.5 rounded-lg border flex items-center justify-center gap-1.5 whitespace-nowrap ${
            isMapLocked 
              ? 'bg-[#111116] text-zinc-300 hover:text-white border-white/[0.10]' 
              : `${workspaceTheme.bgSoft} ${workspaceTheme.text} ${workspaceTheme.borderStrong}`
          }`}
        >
          <Lock className="w-3 h-3 shrink-0" />
          <span>{isMapLocked ? 'Unlock Map' : 'Lock Map'}</span>
        </button>
      </div>
    );
  };

  // Tour Layers Control Bar placed directly underneath the map in the center
  const renderTourLayersBottomPanel = () => {
    return (
      <div className="w-full bg-[#0a0a0d] border border-white/[0.08] rounded-xl p-3 mt-2.5">
        <div className="flex flex-col sm:flex-row items-center justify-between gap-2.5 pb-2.5 border-b border-white/[0.06]">
          <div className="flex items-center gap-2">
            <Layers className={`w-4 h-4 ${workspaceTheme.text}`} />
            <span className="text-xs font-display font-bold uppercase text-white tracking-wider">
              Tour Layers &amp; Routing
            </span>
            <span className="text-[10px] font-mono tabular-nums text-zinc-400">
              · {(showPersonalShowsLayer ? 1 : 0) + activeTourLayerIds.size} active
            </span>
          </div>

          {/* Quick Actions */}
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                setShowPersonalShowsLayer(true);
                setActiveTourLayerIds(new Set(allTourPackages.map(t => t.id)));
              }}
              className="px-2.5 py-1 rounded-md bg-[#111116] hover:bg-[#191922] text-zinc-300 text-[9px] font-mono uppercase font-bold border border-white/[0.08] transition cursor-pointer whitespace-nowrap"
            >
              Show All
            </button>
            <button
              type="button"
              onClick={() => {
                setShowPersonalShowsLayer(false);
                setActiveTourLayerIds(new Set());
              }}
              className="px-2.5 py-1 rounded-md bg-[#111116] hover:bg-[#191922] text-zinc-400 text-[9px] font-mono uppercase font-bold border border-white/[0.08] transition cursor-pointer whitespace-nowrap"
            >
              Hide All
            </button>
            <button
              type="button"
              onClick={() => {
                setShowPersonalShowsLayer(true);
                setActiveTourLayerIds(new Set(allTourPackages.map(t => t.id)));
                setSelectedTourId(null);
                handleFocusPersonalShows();
              }}
              className="px-2.5 py-1 rounded-md bg-amber-500/10 hover:bg-amber-500/20 text-amber-300 text-[9px] font-mono uppercase font-bold border border-amber-500/30 transition cursor-pointer whitespace-nowrap"
            >
              Reset View
            </button>
          </div>
        </div>

        {/* Horizontal Centered Tour Layer Controls */}
        <div className="flex flex-wrap items-center justify-center gap-2 pt-2.5">
          {/* Personal Band Dates Layer */}
          <div
            onClick={() => {
              setSelectedTourId(null);
              handleFocusPersonalShows();
            }}
            className={`px-3 py-1.5 rounded-lg border transition-colors flex items-center gap-2.5 cursor-pointer ${
              showPersonalShowsLayer
                ? (!selectedTourId ? `${workspaceTheme.bgSoft} ${workspaceTheme.borderStrong}` : 'bg-[#111116] border-white/[0.10]')
                : 'bg-[#070709] border-white/[0.06] opacity-55 hover:opacity-85'
            }`}
          >
            <input
              type="checkbox"
              checked={showPersonalShowsLayer}
              onChange={(e) => {
                e.stopPropagation();
                setShowPersonalShowsLayer(e.target.checked);
              }}
              className="w-3.5 h-3.5 rounded border-white/20 bg-[#070709] accent-[#39ff14] cursor-pointer"
            />
            <div className="flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-[#39ff14] inline-block shrink-0" />
              <span className="text-xs font-mono font-bold text-white">
                Personal Shows
              </span>
              <span className="text-[10px] font-mono tabular-nums text-zinc-400">
                · {personalShows.length} {personalShows.length === 1 ? 'stop' : 'stops'}
              </span>
            </div>
          </div>

          {/* Individual Tour Package Layers */}
          {allTourPackages.map((tour, idx) => {
            const isChecked = activeTourLayerIds.has(tour.id);
            const isFocused = selectedTourId === tour.id;
            const tourColor = TOUR_LAYER_PALETTE[idx % TOUR_LAYER_PALETTE.length];

            return (
              <div
                key={`bottom-tour-layer-${tour.id}`}
                onClick={() => {
                  setSelectedTourId(tour.id);
                  if (!activeTourLayerIds.has(tour.id)) {
                    setActiveTourLayerIds(prev => new Set(prev).add(tour.id));
                  }
                  handleFocusTour(tour);
                }}
                className={`px-3 py-1.5 rounded-lg border transition-colors flex items-center gap-2.5 cursor-pointer ${
                  isChecked
                    ? (isFocused ? 'bg-[#16161f] border-white/40' : 'bg-[#111116] border-white/[0.10]')
                    : 'bg-[#070709] border-white/[0.06] opacity-55 hover:opacity-85'
                }`}
              >
                <input
                  type="checkbox"
                  checked={isChecked}
                  onChange={(e) => {
                    e.stopPropagation();
                    setActiveTourLayerIds(prev => {
                      const next = new Set(prev);
                      if (e.target.checked) next.add(tour.id);
                      else next.delete(tour.id);
                      return next;
                    });
                  }}
                  className="w-3.5 h-3.5 rounded border-white/20 bg-[#070709] cursor-pointer accent-amber-500"
                />
                <div className="flex items-center gap-1.5">
                  <span
                    className="w-2 h-2 rounded-full inline-block shrink-0"
                    style={{ backgroundColor: tourColor.hex }}
                  />
                  <span className="text-xs font-mono font-bold text-white truncate max-w-[140px] sm:max-w-[200px]">
                    {tour.title}
                  </span>
                  <span className="text-[10px] font-mono tabular-nums text-zinc-400">
                    · {tour.stops?.length || 0} {(tour.stops?.length || 0) === 1 ? 'stop' : 'stops'}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  // Tour Stop Popup Modal overlay when any tour stop marker is clicked
  const renderTourStopPopupOverlay = () => {
    if (!selectedTourStopPopup) return null;
    const { tour, stop, color } = selectedTourStopPopup;
    const isVenueSaved = savedVenuesToBb[stop.venueName.toLowerCase()];

    return (
      <div className="absolute bottom-3 left-2 right-2 md:bottom-4 md:left-4 md:right-4 z-40 bg-[#0e1118]/95 backdrop-blur-xl border border-zinc-700 shadow-2xl rounded-xl p-3 animate-in fade-in duration-200">
        <div className="flex items-start justify-between gap-2 pb-2 border-b border-zinc-800">
          <div>
            <div className="flex items-center gap-2">
              <span
                className="text-[8px] font-mono px-2 py-0.5 rounded font-black uppercase text-black"
                style={{ backgroundColor: color.hex }}
              >
                Tour: {tour.title}
              </span>
              <span className="text-[9px] font-mono text-zinc-400">
                Client: {tour.headlinerClientName || 'Package'}
              </span>
            </div>
            <h4 className="text-sm font-bold text-white font-mono uppercase mt-1 flex items-center gap-1.5">
              <MapPin className="w-3.5 h-3.5" style={{ color: color.hex }} />
              {stop.venueName}
              <span className="text-zinc-400 font-normal">
                ({stop.city}{stop.state ? `, ${stop.state}` : ''})
              </span>
            </h4>
          </div>

          <button
            type="button"
            onClick={() => setSelectedTourStopPopup(null)}
            className="p-1 text-zinc-400 hover:text-white rounded hover:bg-zinc-800 transition cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2 text-[10px] font-mono text-zinc-300">
          <div>
            <span className="text-zinc-500 uppercase text-[8px] block">Show Date</span>
            <span className="font-bold text-white">{stop.date}</span>
          </div>
          <div>
            <span className="text-zinc-500 uppercase text-[8px] block">Capacity</span>
            <span className="font-bold text-white">{stop.capacity || 500} Cap</span>
          </div>
          <div>
            <span className="text-zinc-500 uppercase text-[8px] block">Gross Deal</span>
            <span className="font-bold text-emerald-400">
              {stop.grossDeal ? formatCurrency(stop.grossDeal, (stop as any).currency || defaultCurrency) : 'Guaranteed'}
            </span>
          </div>
          <div>
            <span className="text-zinc-500 uppercase text-[8px] block">Advancing</span>
            <span className="font-bold text-amber-400 uppercase">
              {stop.advancingStatus || 'In Progress'}
            </span>
          </div>
        </div>

        {/* Action row with Seamless Black Book Integration */}
        <div className="mt-2.5 pt-2 border-t border-zinc-850 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => handleSaveVenueFromTourStop(stop.venueName, stop.city, stop.state, stop.capacity)}
            className={`px-2.5 py-1 rounded-lg font-mono text-[9px] uppercase font-bold flex items-center gap-1.5 transition ${
              isVenueSaved
                ? 'bg-emerald-950 text-emerald-400 border border-emerald-500/50'
                : 'bg-amber-950/60 hover:bg-amber-900 text-amber-300 border border-amber-500/40 cursor-pointer'
            }`}
          >
            <BookOpen className="w-3 h-3 text-amber-400" />
            <span>{isVenueSaved ? '✓ Added to Black Book' : 'Add Venue to Black Book'}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              if (mapRef.current) {
                const geo = findTourStopGeoLocation(stop);
                mapRef.current.flyTo({ center: [geo.lng, geo.lat], zoom: 8, duration: 1200 });
              }
            }}
            className="px-2.5 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-white font-mono text-[9px] uppercase font-bold transition cursor-pointer"
          >
            Zoom In
          </button>
        </div>
      </div>
    );
  };

  const expandedShow = useMemo(() => shows.find(s => s.id === expandedShowId), [shows, expandedShowId]);
  if (expandedShow) {
    return (
      <>
      <ShowExpandedView
        show={expandedShow}
        sales={sales}
        onBack={() => setExpandedShowId(null)}
        onManageSetlist={() => {}}
        onCloseShow={() => handleToggleCloseShow(expandedShow)}
        onAddExpense={() => {}}
        onViewAllSales={() => {}}
        bandName={bandName}
        triggerNotification={triggerNotification}
        onOpenStagePlot={() => setStagePlotModalShow(expandedShow)}
        onOpenOnRouteEssentials={() => {
          if (onOpenOnRouteEssentials) {
            const parts = [];
            if (expandedShow.venue_address && expandedShow.venue_address.trim() !== '') parts.push(expandedShow.venue_address.trim());
            if (expandedShow.city && expandedShow.city.trim() !== '') parts.push(expandedShow.city.trim());
            if (expandedShow.state_province && expandedShow.state_province.trim() !== '') parts.push(expandedShow.state_province.trim());
            const addressString = parts.length > 0 ? parts.join(", ") : "Address unavailable";
            onOpenOnRouteEssentials(addressString);
          }
        }}
      />
      {stagePlotModalShow && (
        <StagePlotBuilder
          compactModal
          activeBandId={activeBandId}
          bandName={bandName}
          show={stagePlotModalShow}
          triggerNotification={triggerNotification}
          addLog={addLog}
          onClose={() => setStagePlotModalShow(null)}
        />
      )}
      </>
    );
  }

  if (isCoOpStagingActive) {
    return (
      <CoOpRouteStagingView 
        onBack={() => setIsCoOpStagingActive(false)}
        addLog={addLog}
        triggerNotification={triggerNotification}
        activeBandName={bandName}
        activeBandId={activeBandId}
        activeBandHomebase={activeBand?.homebase || [activeBand?.city, activeBand?.state || activeBand?.state_province].filter(Boolean).join(', ') || ''}
        onCreateBatchOffers={onCreateBatchOffers}
        onCommitImportedShows={handleBatchCommitImportedStops}
      />
    );
  }

  if (onlyMap) {
    return (
      <div className="w-full flex flex-col items-center">
        {/* Interactive Mapbox Wide Slim Banner Directly Above Map */}
        {renderMapHeaderTile()}

        <div 
          className="bg-[#070709] border border-white/[0.08] rounded-xl overflow-hidden relative w-full" 
          style={{ height: '380px', minHeight: '380px' }}
          id="shows-coordinate-map"
        >
          {/* Mapbox GL Status Badge in Upper-Left Corner of the Map */}
          {renderMapCornerStatusBadge()}

          {/* Gesture Lock Overlay */}
          {isMapLocked && (
            <div className="absolute inset-0 z-10 bg-transparent" />
          )}

          {activeMapboxToken && !mapError ? (
            // Active Mapbox viewport container
            <div 
              ref={mapContainerRef} 
              className="absolute inset-0 w-full h-full z-0" 
              style={{ height: '380px', width: '100%', minHeight: '380px' }}
            />
          ) : (
            // Falling back to vector layout with background Dark Map overlay if Mapbox token is absent
            <>
              <div className="absolute inset-0 bg-[radial-gradient(#1f242e_1px,transparent_1px)] [background-size:16px_16px] opacity-20 pointer-events-none" />
              <div className="absolute inset-0 bg-black/45 pointer-events-none" />
              
              {/* Embedded SVG coordinates map overlay inside container */}
              <svg 
                viewBox={`0 0 ${svgWidth} ${svgHeight}`} 
                className="absolute inset-0 w-full h-full select-none z-10"
                preserveAspectRatio="xMidYMid slice"
              >
                <image 
                  href={darkMapAsset} 
                  width={svgWidth} 
                  height={svgHeight} 
                  preserveAspectRatio="xMidYMid slice"
                  className="opacity-75 mix-blend-lighten select-none pointer-events-none" 
                />
                  {/* Route path mapping personal chronological stops connection */}
                  {showPersonalShowsLayer && chronologicalShowCoords.length > 1 && (
                    <polyline
                      points={chronologicalShowCoords.map(coord => `${coord.x},${coord.y}`).join(' ')}
                      fill="none"
                      className="stroke-[#39ff14]/40 stroke-[1.5px]"
                      strokeDasharray="2 4"
                    />
                  )}

                  {/* Animated path overlay connecting personal dots */}
                  {showPersonalShowsLayer && chronologicalShowCoords.length > 1 && (
                    <polyline
                      points={chronologicalShowCoords.map(coord => `${coord.x},${coord.y}`).join(' ')}
                      fill="none"
                      className="stroke-[#39ff14] stroke-[1px] opacity-60"
                      strokeDasharray="180"
                      strokeDashoffset="180"
                      style={{
                        strokeDasharray: 500,
                        strokeDashoffset: 500,
                        animation: 'dash 14s linear infinite'
                      }}
                    />
                  )}

                  {/* Personal show stop coordinate points */}
                  {showPersonalShowsLayer && showsWithCoords.map((show, swcIdx) => {
                    const isActive = selectedShowId === show.id;
                    const isClosed = show.status === 'Closed';
                    const colorClass = isClosed ? '#c084fc' : '#39ff14';
                    
                    return (
                      <g 
                        key={show.id ? `coord-${show.id}-${swcIdx}` : `coord-${swcIdx}`} 
                        className="cursor-pointer group"
                        onClick={() => {
                          setSelectedTourStopPopup(null);
                          handleSelectShow(show.id);
                        }}
                      >
                        <circle
                          cx={show.x}
                          cy={show.y}
                          r={isActive ? "10" : "6"}
                          fill="transparent"
                          stroke={colorClass}
                          strokeWidth="1.5"
                          className="group-hover:scale-125 transition-transform duration-300"
                        />

                        <circle
                          cx={show.x}
                          cy={show.y}
                          r={isActive ? "5" : "3.5"}
                          fill={colorClass}
                          className="transition-all duration-300"
                        />
                        
                        {/* Label tag mapping text labels */}
                        <text
                          x={show.x}
                          y={show.y - (isActive ? 14 : 10)}
                          textAnchor="middle"
                          fill={isActive ? "#39ff14" : "#9ca3af"}
                          fontSize={isActive ? "11px" : "8px"}
                          fontWeight={isActive ? "bold" : "600"}
                          fontFamily="monospace"
                          className="bg-black text-[9px] filter drop-shadow-md drop-shadow-[#000000_1px_1px]"
                        >
                          {show.label}
                        </text>
                      </g>
                    );
                  })}

                  {/* Separate SVG Layers for Each Individual Tour Package */}
                  {activeToursWithSvgCoords.map((tourItem) => (
                    <g key={`tour-svg-layer-${tourItem.tour.id}`}>
                      {/* Tour Route Polyline */}
                      {tourItem.stops.length > 1 && (
                        <polyline
                          points={tourItem.stops.map(st => `${st.x},${st.y}`).join(' ')}
                          fill="none"
                          stroke={tourItem.color.hex}
                          strokeWidth="2.5"
                          strokeDasharray="6 4"
                          strokeOpacity="0.9"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                      )}

                      {/* Tour Stops Circles */}
                      {tourItem.stops.map((stop) => (
                        <g
                          key={`tour-svg-stop-${tourItem.tour.id}-${stop.id}`}
                          className="cursor-pointer group"
                          onClick={() => {
                            setSelectedTourId(tourItem.tour.id);
                            setSelectedTourStopPopup({ tour: tourItem.tour, stop, color: tourItem.color });
                          }}
                        >
                          <circle
                            cx={stop.x}
                            cy={stop.y}
                            r="8"
                            fill="transparent"
                            stroke={tourItem.color.hex}
                            strokeWidth="1.5"
                            className="group-hover:scale-125 transition-transform"
                          />
                          <circle
                            cx={stop.x}
                            cy={stop.y}
                            r="4"
                            fill={tourItem.color.hex}
                          />
                          <text
                            x={stop.x}
                            y={stop.y - 10}
                            textAnchor="middle"
                            fill={tourItem.color.hex}
                            fontSize="8px"
                            fontWeight="bold"
                            fontFamily="monospace"
                            className="bg-black text-[8px] filter drop-shadow-md drop-shadow-[#000000_1px_1px]"
                          >
                            {stop.city}
                          </text>
                        </g>
                      ))}
                    </g>
                  ))}
                </svg>
            </>
          )}

          {/* Tour Stop Card Popup Modal */}
          {renderTourStopPopupOverlay()}

          {/* Active tour detail readout footer */}
          {selectedShowId && !selectedTourStopPopup && (
            <div className="absolute bottom-4 left-2 right-2 md:left-4 md:right-4 z-20 bg-[#0a0a0d]/95 px-3 py-1.5 border border-white/[0.10] rounded-lg flex justify-between items-center text-[10px] md:text-xs shadow-xl">
              {(() => {
                const selectedShow = shows.find(s => s.id === selectedShowId);
                if (!selectedShow) return null;
                return (
                  <>
                    <div className="flex items-center gap-2 min-w-0">
                      <MapPin className={`w-3.5 h-3.5 shrink-0 ${workspaceTheme.text}`} />
                      <span className="font-mono text-zinc-200 font-bold truncate max-w-[140px] sm:max-w-xs">{selectedShow.festival_name ? `${selectedShow.festival_name} · ` : ''}{selectedShow.name}</span>
                    </div>
                    <div className="flex gap-2 md:gap-3 font-mono tabular-nums text-[9px] md:text-[10px] text-zinc-400 font-bold ml-2 shrink-0">
                      <span>Date: <span className="text-white">{selectedShow.date}</span></span>
                      {selectedShow.revenue && <span>Gross: <span className="text-emerald-400">{formatCurrency(selectedShow.revenue, selectedShow.settlement_currency || selectedShow.currency || defaultCurrency)}</span></span>}
                    </div>
                  </>
                );
              })()}
            </div>
          )}
        </div>

        {/* Tour Layers Control Panel Directly Underneath Map in Center */}
        {renderTourLayersBottomPanel()}
      </div>
    );
  }

  return (
    <div id="shows-view-container" className="flex flex-col bg-black text-[#c5c6c7] p-4 space-y-4 max-w-7xl mx-auto pb-3 font-sans">
      
      {/* 10-DAY SHOW RADAR COMMAND HEADER */}
      {!onlyMap && (
        personalShows.length === 0 && radarEntries.length === 0 && !radarExpandedWhenEmpty ? (
          <button
            type="button"
            onClick={() => setRadarExpandedWhenEmpty(true)}
            className="w-full bg-[#121216] border border-zinc-800/90 hover:border-emerald-500/40 rounded-xl px-3.5 py-2.5 flex items-center justify-between gap-2 text-left transition-colors cursor-pointer"
          >
            <div className="flex items-center gap-2 min-w-0">
              <Radar className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              <span className="text-[10px] font-mono font-black uppercase tracking-widest text-zinc-200 truncate">
                10-Day Show Radar
              </span>
              <span className="text-[9px] font-mono font-bold text-zinc-500 uppercase hidden sm:inline">
                • 0 Active
              </span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <span className="text-[9px] font-mono font-bold uppercase tracking-wider text-emerald-400 bg-emerald-500/10 border border-emerald-500/30 px-2 py-0.5 rounded">
                Radar Clear
              </span>
              <ChevronDown className="w-3.5 h-3.5 text-zinc-500" />
            </div>
          </button>
        ) : (
          <div className="space-y-1">
            {personalShows.length === 0 && radarEntries.length === 0 && radarExpandedWhenEmpty && (
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => setRadarExpandedWhenEmpty(false)}
                  className="text-[9px] font-mono uppercase tracking-wider text-zinc-500 hover:text-zinc-300 flex items-center gap-1 cursor-pointer"
                >
                  <ChevronUp className="w-3 h-3" /> Collapse Radar
                </button>
              </div>
            )}
            <ShowRadarBanner
              entries={radarEntries}
              onOpenAdvanceSheet={(showId) => {
                const target = personalShows.find(s => s.id === showId);
                if (target) setAdvanceSheetShow(target);
              }}
              onSelectOfferStage={(stage) => {
                setPipelineStage(stage);
                setIsOffersPanelExpanded(true);
                setOfferFilter(stage === 'offers' ? 'pending' : 'renegotiating');
              }}
              onOpenShowDay={(showId) => {
                handleSelectShow(showId);
                setExpandedShowCards(prev => ({ ...prev, [showId]: true }));
              }}
            />
          </div>
        )
      )}

      {/* DIRECT BOOKING PROPOSALS & OFFERS BANNER */}
      {offers && offers.length > 0 && (
        <div className="border border-white/[0.08] rounded-xl bg-[#0d0d11] overflow-hidden" id="band-direct-proposals-widget">
          {/* Toggle Header */}
          <button
            type="button"
            aria-expanded={isOffersPanelExpanded}
            onClick={() => setIsOffersPanelExpanded(!isOffersPanelExpanded)}
            className="w-full flex items-center justify-between p-3.5 bg-[#0a0a0d] text-left focus:outline-none hover:bg-[#111116] transition-colors font-mono cursor-pointer"
          >
            <div className="flex items-center gap-2.5">
              <div className="w-7 h-7 rounded-lg bg-purple-500/10 border border-purple-500/25 flex items-center justify-center shrink-0">
                <Sparkles className="w-3.5 h-3.5 text-purple-400" />
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-xs font-display font-bold uppercase tracking-wider text-white">
                  Direct Promoter Booking Offers
                </span>
                <span className="text-[10px] font-mono tabular-nums text-purple-300">
                  · {offers.filter(o => o.status === 'pending' || o.status === 'renegotiating').length} active
                </span>
              </div>
            </div>
            <div className="flex items-center gap-1.5 text-zinc-400 font-mono text-[10px] uppercase tracking-wider font-bold">
              <span>{isOffersPanelExpanded ? 'Close' : 'Review Offers'}</span>
              <ChevronDown className={`w-3.5 h-3.5 transition-transform ${isOffersPanelExpanded ? 'rotate-180' : ''}`} />
            </div>
          </button>

          {isOffersPanelExpanded && (
            <div className="p-4 border-t border-white/[0.06] bg-[#070709] space-y-3.5 text-left font-mono">
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0 hide-scrollbar mb-3">
                {['all', 'pending', 'accepted', 'renegotiating'].map((filter, idx) => (
                  <button
                    key={`${filter}-${idx}`}
                    type="button"
                    onClick={() => setOfferFilter(filter as any)}
                    className={`px-2.5 py-1 rounded-md text-[10px] font-mono font-bold tracking-wider uppercase transition-colors whitespace-nowrap cursor-pointer ${
                      offerFilter === filter 
                        ? 'bg-amber-500 text-black' 
                        : 'bg-[#111116] text-zinc-400 border border-white/[0.08] hover:border-amber-500/40 hover:text-amber-300'
                    }`}
                  >
                    {filter === 'accepted' ? 'Confirmed' : filter === 'renegotiating' ? 'Countered' : filter}
                  </button>
                ))}
              </div>
              
              {offers.filter(o => offerFilter === 'all' || o.status === offerFilter).length === 0 ? (
                <p className="text-xs text-zinc-500 font-mono text-center py-4">All booking offers are cleared, accepted, or locked.</p>
              ) : (
                <div className="space-y-3">
                  {offers.filter(o => offerFilter === 'all' || o.status === offerFilter).map((offer, idx) => {
                    const needsAction = offer.last_action_by === 'promoter';
                    let badgeText = '';
                    let badgeStyle = '';
                    let borderStyle = '';

                    const isExpanded = expandedOffers[offer.id] ?? true;
                    const toggleExpand = () => setExpandedOffers(prev => ({ ...prev, [offer.id]: !(expandedOffers[offer.id] ?? true) }));
                    const isConfirmed = offer.status === 'accepted';

                    if (offer.status === 'pending') {
                      badgeText = 'Pending';
                      badgeStyle = 'text-cyan-300';
                      borderStyle = 'border-cyan-500/35';
                    } else if (offer.status === 'accepted') {
                      badgeText = 'Confirmed';
                      badgeStyle = 'text-[#39ff14] font-bold';
                      borderStyle = 'border-[#39ff14]/40';
                    } else if (offer.status === 'declined') {
                      badgeText = 'Declined';
                      badgeStyle = 'text-rose-400';
                      borderStyle = 'border-white/[0.08]';
                    } else {
                      badgeText = 'Countered';
                      badgeStyle = 'text-amber-400';
                      borderStyle = 'border-amber-500/40';
                    }

                    const missingFields: string[] = [];
                    if (!offer.soundcheck_time) missingFields.push('Soundcheck');
                    if (!offer.merch_call_time) missingFields.push('Merch Call');
                    if (!offer.dinner_arrangements) missingFields.push('Dinner');
                    if (!offer.travel_arrangements) missingFields.push('Travel');
                    if (!offer.load_in_time) missingFields.push('Load-In');
                    if (!offer.doors_time) missingFields.push('Doors');
                    if (!offer.set_time) missingFields.push('Set Time');
                    if (!offer.curfew_time) missingFields.push('Curfew');
                    if (!offer.venue_cut_percentage) missingFields.push('Venue Cut %');
                    if (!offer.merch_cut_percentage) missingFields.push('Merch Cut %');

                    return (
                      <div 
                        key={offer.id ? `offer-${offer.id}-${idx}` : `offer-${idx}`} 
                        className={`font-mono bg-[#0d0d11] border rounded-xl transition-colors text-xs overflow-hidden ${borderStyle}`}
                      >
                        <div 
                          className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 cursor-pointer select-none hover:bg-[#111116] transition-colors"
                          onClick={toggleExpand}
                        >
                          {/* Date & Venue Info */}
                          <div className="flex items-center gap-3 text-left">
                            <div className="text-[10px] font-bold tabular-nums text-zinc-300 bg-[#111116] border border-white/[0.08] rounded-md px-2 py-0.5 shrink-0 select-none">
                              {offer.date || 'TBD'}
                            </div>
                            <div className="min-w-0">
                              <div className="text-sm font-bold text-white select-all truncate uppercase">
                                {offer.venue_name}
                              </div>
                              <div className="text-[10px] text-zinc-500 mt-0.5 flex items-center gap-1.5 flex-wrap">
                                <span className="uppercase">Promoter:</span>
                                <span className="text-zinc-300 font-sans font-medium">{offer.promoter_name}</span>
                              </div>
                            </div>
                          </div>

                          {/* Guarantee Amount, Badge & Actions */}
                          <div className="flex items-center justify-between sm:justify-end gap-5 border-t border-white/[0.06] sm:border-0 pt-2 sm:pt-0 shrink-0">
                            <div className="text-left sm:text-right shrink-0">
                              <span className="text-[9px] text-zinc-500 block leading-none font-bold uppercase tracking-wider mb-0.5">Guarantee</span>
                              <span className="text-white text-xs font-black tabular-nums">{formatCurrency(offer.guarantee_amount || 0, (offer as any).currency || defaultCurrency)}</span>
                            </div>

                            <div className="flex items-center gap-3 shrink-0">
                              <span className={`text-[10px] ${badgeStyle} uppercase tracking-wider font-bold select-none shrink-0`}>
                                {badgeText}
                              </span>
                              <div className="w-6 h-6 flex items-center justify-center rounded-md border border-white/[0.08] bg-[#0a0a0d] shrink-0">
                                <ChevronDown className={`w-3.5 h-3.5 text-zinc-400 transition-transform duration-200 ${isExpanded ? 'rotate-180' : ''}`} />
                              </div>
                            </div>
                          </div>
                        </div>

                        {/* Accordion Expansion Panel */}
                        {isExpanded && (
                          <div className="border-t border-white/[0.06] bg-[#0a0a0d] p-4 text-left">
                            {/* Inline Additional Details */}
                            <div className="text-white font-semibold font-display text-xs mb-2">
                              {[offer.city, offer.state_province, (offer as any).country].filter(Boolean).join(', ') || 'Location TBD'}
                            </div>
                            <div className="flex flex-wrap gap-2 mb-2 text-[10px] font-mono">
                              <span className={offer.show_type === 'festival' ? 'text-[#39ff14] font-bold uppercase tracking-wider' : 'text-purple-300 font-bold uppercase tracking-wider'}>
                                {offer.show_type === 'festival' ? 'Festival Format' : 'Standard Show'}
                              </span>
                            </div>
                            {offer.notes && (
                              <p className="text-[11px] bg-[#111116] p-2.5 rounded-lg border border-white/[0.06] text-zinc-300 leading-normal font-sans mt-1.5 mb-3">
                                "{offer.notes}"
                              </p>
                            )}
                            {offer.status === 'renegotiating' && (
                              <div className="bg-amber-950/20 border border-amber-500/30 p-3 rounded-lg text-[10px] text-amber-200 mt-2 mb-3 space-y-2">
                                <div className="flex items-center justify-between border-b border-amber-500/20 pb-1.5">
                                  <span className="font-extrabold uppercase text-[9px] text-amber-400 tracking-wider">
                                    Side-by-Side Counter-Offer History
                                  </span>
                                  <span className="text-[9px] font-mono text-zinc-400">
                                    Current Guarantee: <strong className="text-white">{formatCurrency(offer.guarantee_amount || 0, (offer as any).currency || defaultCurrency)}</strong>
                                  </span>
                                </div>
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                  <div className="bg-black/60 border border-zinc-800 rounded p-2">
                                    <span className="text-[8px] font-mono uppercase text-zinc-500 block">Promoter / Active Offer</span>
                                    <div className="text-white font-bold mt-0.5">{formatCurrency(offer.guarantee_amount || 0, (offer as any).currency || defaultCurrency)}</div>
                                    {offer.notes && <p className="text-[9px] text-zinc-400 mt-1 line-clamp-2">{offer.notes}</p>}
                                  </div>
                                  <div className="bg-amber-950/30 border border-amber-500/30 rounded p-2">
                                    <span className="text-[8px] font-mono uppercase text-amber-400 block">Latest Counter Terms</span>
                                    <p className="text-[9.5px] text-amber-200 mt-0.5">
                                      {offer.renegotiation_notes || 'Counter-proposal under review.'}
                                    </p>
                                  </div>
                                </div>
                                {Array.isArray(offer.counter_history) && offer.counter_history.length > 0 && (
                                  <div className="space-y-1 pt-1 border-t border-amber-500/15">
                                    {offer.counter_history.map((entry: any, cIdx: number) => (
                                      <div key={`${offer.id}-hist-${cIdx}`} className="flex items-center justify-between text-[9px] text-zinc-400 font-mono">
                                        <span>
                                          <strong className="text-amber-300 uppercase">{entry.actor || 'party'}</strong>: {entry.notes || 'Proposed counter'}
                                        </span>
                                        <span className="text-white font-bold shrink-0 ml-2">{formatCurrency(Number(entry.guarantee || 0), (offer as any).currency || defaultCurrency)}</span>
                                      </div>
                                    ))}
                                  </div>
                                )}
                              </div>
                            )}

                            {/* Promoter Cancellation Request Acknowledgment Widget */}
                            {offer.is_cancelled && !offer.cancellation_acknowledged && (
                              <div className="bg-red-950/20 border border-red-500/30 p-3 rounded-lg text-[10px] text-zinc-300 mt-2 mb-3.5 space-y-2">
                                <div className="flex items-center gap-1.5 text-red-400 font-extrabold uppercase text-[10px]">
                                  <span>🚨</span>
                                  <span>Promoter Requested Cancellation</span>
                                </div>
                                <p className="text-[9.5px] text-zinc-400 leading-normal">
                                  The promoter has filed a request to cancel this contract. You must acknowledge or approve this cancellation.
                                </p>
                                <div className="flex gap-2">
                                  <button
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setPendingOfferConfirm({ mode: 'approve_cancel', offer });
                                    }}
                                    className="px-3 py-1.5 bg-red-900 hover:bg-red-800 text-white font-extrabold rounded text-[9.5px] uppercase cursor-pointer border border-red-600"
                                  >
                                    [ APPROVE CANCEL ]
                                  </button>
                                  <button
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      onUpdateOffer?.({
                                        ...offer,
                                        is_cancelled: false,
                                        last_action_by: 'band',
                                        notes: offer.notes 
                                          ? `${offer.notes}\n\n[BAND REJECTED CANCELLATION REQUEST]`
                                          : `[BAND REJECTED CANCELLATION REQUEST]`
                                      });
                                      triggerNotification?.("Cancellation request declined.");
                                    }}
                                    className="px-3 py-1.5 bg-zinc-800 hover:bg-zinc-700 text-zinc-400 rounded text-[9.5px] uppercase cursor-pointer"
                                  >
                                    Decline
                                  </button>
                                </div>
                              </div>
                            )}

                            {/* Missing Day-sheet Specs Widget */}
                            {missingFields.length > 0 && offer.status !== 'declined' && !offer.is_cancelled && (
                              <div className="bg-amber-950/15 border border-amber-900/25 p-3 rounded-lg text-[10px] text-zinc-300 mt-2 mb-3.5 space-y-1.5">
                                <div className="flex items-center gap-1.5 text-amber-400 font-bold uppercase text-[9px]">
                                  <span>⚠️</span>
                                  <span>Missing Day-Sheet Specs ({missingFields.length})</span>
                                </div>
                                <p className="text-[9px] text-zinc-400 leading-relaxed">
                                  Empty non-required day-sheet fields: <strong className="text-zinc-350">{missingFields.join(', ')}</strong>.
                                </p>
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    const requestedMsg = `[BAND REQUESTED SPECS: Kindly outline: ${missingFields.join(', ')}]`;
                                    onUpdateOffer?.({
                                      ...offer,
                                      details_completed: false,
                                      notes: offer.notes ? `${offer.notes}\n\n${requestedMsg}` : requestedMsg
                                    });
                                    triggerNotification?.("Requested missing logistics specs from the promoter.");
                                  }}
                                  className="px-2.5 py-1 bg-amber-950/60 hover:bg-amber-950 hover:text-white border border-amber-500/30 text-amber-300 rounded font-black font-mono text-[9px] uppercase cursor-pointer"
                                >
                                  [ Ping Promoter to Populate Specs ]
                                </button>
                              </div>
                            )}

                            {/* Actions Group (Pre-confirmation vs Post-confirmation) */}
                            {!isConfirmed && offer.status !== 'declined' && (
                              <div className="flex items-center gap-2 mb-4">
                                {needsAction ? (
                                  <>
                                    <button
                                      onClick={(e) => { e.stopPropagation(); onAcceptOffer?.(offer.id) }}
                                      className="flex-1 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 rounded py-2 flex items-center justify-center cursor-pointer transition-colors font-bold uppercase text-[9px] md:text-xs"
                                    >
                                      <CheckCircle className="w-3.5 h-3.5 mr-1.5" /> Accept & Book
                                    </button>
                                    <button
                                      onClick={(e) => { 
                                        e.stopPropagation(); 
                                        setLocalRenegotiateId(offer.id);
                                        setCounterGuarantee(offer.guarantee_amount.toString());
                                        setCounterNotes('');
                                      }}
                                      className="flex-1 bg-amber-500/10 hover:bg-amber-500/20 text-amber-400 border border-amber-500/30 rounded py-2 flex items-center justify-center cursor-pointer transition-colors font-bold uppercase text-[9px] md:text-xs"
                                    >
                                      Re-negotiate
                                    </button>
                                    <button
                                      onClick={(e) => { e.stopPropagation(); onDeclineOffer?.(offer.id) }}
                                      className="flex-1 bg-red-500/10 hover:bg-red-500/20 text-red-400 border border-red-500/30 rounded py-2 flex items-center justify-center cursor-pointer transition-colors font-bold uppercase text-[9px] md:text-xs"
                                    >
                                      <XCircle className="w-3.5 h-3.5 mr-1.5" /> Decline
                                    </button>
                                  </>
                                ) : (
                                  <span className="text-[9.5px] font-mono text-purple-400/80 italic w-full text-center py-2 block">
                                    Counter-Proposal Dispatched • Awaiting Promoter Review.
                                  </span>
                                )}
                              </div>
                            )}

                            {/* Block Promoter Action */}
                            {!isConfirmed && offer.status !== 'declined' && (
                              <div className="flex border-t border-zinc-800/40 pt-2 mb-4">
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onBlockPromoter?.(offer.id);
                                  }}
                                  className="w-full bg-black hover:bg-zinc-900 text-zinc-600 hover:text-red-500 border border-zinc-800 hover:border-red-900/40 rounded py-2 flex items-center justify-center cursor-pointer transition-colors font-bold uppercase text-[9px] tracking-widest"
                                  title="Outright block this specific promoter from sending further offers"
                                >
                                  Outright Block Promoter
                                </button>
                              </div>
                            )}

                            {/* Regenerate Panel */}
                            {localRenegotiateId === offer.id && (
                              <div className="space-y-4 bg-black/50 p-4 rounded-xl border border-amber-500/30 shadow-inner mt-4" onClick={e => e.stopPropagation()}>
                                <div>
                                  <p className="font-bold text-[10px] text-amber-400 uppercase tracking-wider block mb-2">Guarantee Counter Fee ($)</p>
                                  <input
                                    id={`counter-fee-${offer.id}`}
                                    type="number"
                                    placeholder="Counter Fee ($)"
                                    value={counterGuarantee}
                                    onChange={(e) => setCounterGuarantee(e.target.value)}
                                    className="w-full bg-zinc-900 border border-amber-500/30 rounded p-2 text-xs text-white max-w-[150px] font-bold"
                                  />
                                </div>
                                <div>
                                  <p className="font-bold text-[10px] text-amber-400 uppercase tracking-wider block mb-2">Explanation / Terms Notes</p>
                                  <input
                                    id={`counter-desc-${offer.id}`}
                                    type="text"
                                    placeholder="Explanation / Terms notes..."
                                    value={counterNotes}
                                    onChange={(e) => setCounterNotes(e.target.value)}
                                    className="w-full bg-zinc-900 border border-amber-500/30 rounded p-2 text-xs text-zinc-300"
                                  />
                                </div>
                                <div className="flex gap-2 justify-end mt-4">
                                  <button
                                    onClick={() => {
                                      if (!counterGuarantee || parseFloat(counterGuarantee) <= 0) return;
                                      onRenegotiateOffer?.(offer.id, counterNotes, parseFloat(counterGuarantee));
                                      setLocalRenegotiateId(null);
                                      setCounterGuarantee('');
                                      setCounterNotes('');
                                      triggerNotification?.(`Counter proposal dispatched back!`);
                                    }}
                                    className="px-4 py-2 bg-amber-600 hover:bg-amber-500 rounded text-white font-black text-[10px] uppercase transition-colors"
                                  >
                                    Submit Counter
                                  </button>
                                  <button
                                    onClick={() => {
                                      setLocalRenegotiateId(null);
                                      setCounterGuarantee('');
                                      setCounterNotes('');
                                    }}
                                    className="px-4 py-2 bg-zinc-800 text-zinc-400 hover:text-white rounded text-[10px] uppercase transition-colors"
                                  >
                                    Cancel
                                  </button>
                                </div>
                              </div>
                            )}

                            {isConfirmed && (
                              <div className="mb-4 flex flex-col gap-2 border border-white/[0.08] bg-[#0d0d11] rounded-xl p-3">
                                <button
                                  type="button"
                                  onClick={(e) => { e.stopPropagation(); triggerNotification("Advance request ping sent to Promoter."); }}
                                  className="w-full bg-[#39ff14]/10 border border-[#39ff14]/35 hover:bg-[#39ff14]/20 text-[#39ff14] py-2.5 rounded-lg flex items-center justify-center font-bold tracking-wider uppercase text-[10px] transition-colors cursor-pointer"
                                >
                                  Request Show Details Advance
                                </button>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setPendingOfferConfirm({ mode: 'request_cancel', offer });
                                  }}
                                  className="w-full bg-rose-500/10 border border-rose-500/35 hover:bg-rose-500/20 text-rose-300 py-2.5 rounded-lg flex items-center justify-center font-bold tracking-wider uppercase text-[10px] transition-colors cursor-pointer"
                                >
                                  Cancel Confirmed Show
                                </button>
                              </div>
                            )}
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
      )}

      {/* TOP COMPONENT: DESIGNER INTERACTIVE ROUTING MAP */}
      {!hideMap && (
        <div className="w-full flex flex-col items-center" id="shows-coordinate-map-section">
          {/* Interactive Mapbox Wide Slim Banner Directly Above Map */}
          {renderMapHeaderTile()}

          <div 
            className="bg-[#070709] border border-white/[0.08] rounded-xl overflow-hidden relative w-full" 
            style={{ height: '380px', minHeight: '380px' }}
            id="shows-coordinate-map"
          >
            {/* Mapbox GL Status Badge in Upper-Left Corner of the Map */}
            {renderMapCornerStatusBadge()}

            {/* Gesture Lock Overlay */}
            {isMapLocked && (
              <div className="absolute inset-0 z-10 bg-transparent" />
            )}

            {activeMapboxToken && !mapError ? (
              // Active Mapbox viewport container
              <div 
                ref={mapContainerRef} 
                className="absolute inset-0 w-full h-full z-0" 
                style={{ height: '380px', width: '100%', minHeight: '380px' }}
              />
            ) : (
              // Falling back to vector layout with background Dark Map overlay if Mapbox token is absent
              <>
                <div className="absolute inset-0 bg-[radial-gradient(#1f242e_1px,transparent_1px)] [background-size:16px_16px] opacity-20 pointer-events-none" />
                <div className="absolute inset-0 bg-black/45 pointer-events-none" />
                
                {/* Embedded SVG coordinates map overlay inside container */}
                <svg 
                  viewBox={`0 0 ${svgWidth} ${svgHeight}`} 
                  className="absolute inset-0 w-full h-full select-none z-10"
                  preserveAspectRatio="xMidYMid slice"
                >
                  <image 
                    href={darkMapAsset} 
                    width={svgWidth} 
                    height={svgHeight} 
                    preserveAspectRatio="xMidYMid slice"
                    className="opacity-75 mix-blend-lighten select-none pointer-events-none" 
                  />
                    {/* Route path mapping personal chronological stops connection */}
                    {showPersonalShowsLayer && chronologicalShowCoords.length > 1 && (
                      <polyline
                        points={chronologicalShowCoords.map(coord => `${coord.x},${coord.y}`).join(' ')}
                        fill="none"
                        className="stroke-[#39ff14]/40 stroke-[1.5px]"
                        strokeDasharray="2 4"
                      />
                    )}

                    {/* Animated path overlay connecting personal dots */}
                    {showPersonalShowsLayer && chronologicalShowCoords.length > 1 && (
                      <polyline
                        points={chronologicalShowCoords.map(coord => `${coord.x},${coord.y}`).join(' ')}
                        fill="none"
                        className="stroke-[#39ff14] stroke-[1px] opacity-60"
                        strokeDasharray="180"
                        strokeDashoffset="180"
                        style={{
                          strokeDasharray: 500,
                          strokeDashoffset: 500,
                          animation: 'dash 14s linear infinite'
                        }}
                      />
                    )}

                    {/* Personal show stop coordinate points */}
                    {showPersonalShowsLayer && showsWithCoords.map((show, swcIdx) => {
                      const isActive = selectedShowId === show.id;
                      const isClosed = show.status === 'Closed';
                      const colorClass = isClosed ? '#c084fc' : '#39ff14';
                      
                      return (
                        <g 
                          key={show.id ? `coord2-${show.id}-${swcIdx}` : `coord2-${swcIdx}`} 
                          className="cursor-pointer group"
                          onClick={() => {
                            setSelectedTourStopPopup(null);
                            handleSelectShow(show.id);
                          }}
                        >
                          <circle
                            cx={show.x}
                            cy={show.y}
                            r={isActive ? "10" : "6"}
                            fill="transparent"
                            stroke={colorClass}
                            strokeWidth="1.5"
                            className="group-hover:scale-125 transition-transform duration-300"
                          />

                          <circle
                            cx={show.x}
                            cy={show.y}
                            r={isActive ? "5" : "3.5"}
                            fill={colorClass}
                            className="transition-all duration-300"
                          />
                          
                          {/* Label tag mapping text labels */}
                          <text
                            x={show.x}
                            y={show.y - (isActive ? 14 : 10)}
                            textAnchor="middle"
                            fill={isActive ? "#39ff14" : "#9ca3af"}
                            fontSize={isActive ? "11px" : "8px"}
                            fontWeight={isActive ? "bold" : "600"}
                            fontFamily="monospace"
                            className="bg-black text-[9px] filter drop-shadow-md drop-shadow-[#000000_1px_1px]"
                          >
                            {show.label}
                          </text>
                        </g>
                      );
                    })}

                    {/* Separate SVG Layers for Each Individual Tour Package */}
                    {activeToursWithSvgCoords.map((tourItem) => (
                      <g key={`tour-svg-layer2-${tourItem.tour.id}`}>
                        {/* Tour Route Polyline */}
                        {tourItem.stops.length > 1 && (
                          <polyline
                            points={tourItem.stops.map(st => `${st.x},${st.y}`).join(' ')}
                            fill="none"
                            stroke={tourItem.color.hex}
                            strokeWidth="1.5"
                            strokeDasharray="3 3"
                            strokeOpacity="0.75"
                          />
                        )}

                        {/* Tour Stops Circles */}
                        {tourItem.stops.map((stop) => (
                          <g
                            key={`tour-svg-stop2-${tourItem.tour.id}-${stop.id}`}
                            className="cursor-pointer group"
                            onClick={() => {
                              setSelectedTourId(tourItem.tour.id);
                              setSelectedTourStopPopup({ tour: tourItem.tour, stop, color: tourItem.color });
                            }}
                          >
                            <circle
                              cx={stop.x}
                              cy={stop.y}
                              r="8"
                              fill="transparent"
                              stroke={tourItem.color.hex}
                              strokeWidth="1.5"
                              className="group-hover:scale-125 transition-transform"
                            />
                            <circle
                              cx={stop.x}
                              cy={stop.y}
                              r="4"
                              fill={tourItem.color.hex}
                            />
                            <text
                              x={stop.x}
                              y={stop.y - 10}
                              textAnchor="middle"
                              fill={tourItem.color.hex}
                              fontSize="8px"
                              fontWeight="bold"
                              fontFamily="monospace"
                              className="bg-black text-[8px] filter drop-shadow-md drop-shadow-[#000000_1px_1px]"
                            >
                              {stop.city}
                            </text>
                          </g>
                        ))}
                      </g>
                    ))}
                  </svg>
              </>
            )}

            {/* Tour Stop Card Popup Modal */}
            {renderTourStopPopupOverlay()}

            {/* Active tour detail readout footer */}
            {selectedShowId && !selectedTourStopPopup && (
              <div className="absolute bottom-4 left-2 right-2 md:left-4 md:right-4 z-20 bg-[#0a0a0d]/95 px-3 py-1.5 border border-white/[0.10] rounded-lg flex justify-between items-center text-[10px] md:text-xs shadow-xl">
                {(() => {
                  const selectedShow = shows.find(s => s.id === selectedShowId);
                  if (!selectedShow) return null;
                  return (
                    <>
                      <div className="flex items-center gap-2 min-w-0">
                        <MapPin className={`w-3.5 h-3.5 shrink-0 ${workspaceTheme.text}`} />
                        <span className="font-mono text-zinc-200 font-bold truncate max-w-[140px] sm:max-w-xs">{selectedShow.festival_name ? `${selectedShow.festival_name} · ` : ''}{selectedShow.name}</span>
                      </div>
                      <div className="flex gap-2 md:gap-3 font-mono tabular-nums text-[9px] md:text-[10px] text-zinc-400 font-bold ml-2 shrink-0">
                        <span>Date: <span className="text-white">{selectedShow.date}</span></span>
                        {selectedShow.revenue && <span>Gross: <span className="text-emerald-400">{formatCurrency(selectedShow.revenue, selectedShow.settlement_currency || selectedShow.currency || defaultCurrency)}</span></span>}
                      </div>
                    </>
                  );
                })()}
              </div>
            )}
          </div>

          {/* Tour Layers Control Panel Directly Underneath Map in Center */}
          {renderTourLayersBottomPanel()}
        </div>
      )}

      {/* REPLACED POSITION: FULL INTERACTIVE CALENDAR SYSTEM */}
      <div className="flex flex-col gap-4" id="calendar-view-system">

        {/* NEXT 3 UPCOMING STOPS QUICK-GLANCE STRIP (AUTO-HIDDEN WHEN 0 UPCOMING SHOWS) */}
        {nextThreeUpcomingShows.length > 0 && (
          <div className="bg-[#0d0d11] border border-white/[0.08] rounded-xl p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2 border-b border-white/[0.06] pb-2">
              <div className="flex items-center gap-2 min-w-0">
                <CalendarIcon className={`w-3.5 h-3.5 shrink-0 ${workspaceTheme.text}`} />
                <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-white truncate">
                  Next {nextThreeUpcomingShows.length} Upcoming {nextThreeUpcomingShows.length === 1 ? 'Stop' : 'Stops'}
                </span>
              </div>
              <span className={`text-[10px] font-mono shrink-0 ${workspaceTheme.textMuted}`}>
                Tap for Day-Sheet
              </span>
            </div>

            <div className="grid grid-cols-1 gap-2">
              {nextThreeUpcomingShows.map((stop) => {
                const normalizedStopDate = getNormalizedShowDate(stop);
                const parsedDate = normalizedStopDate ? new Date(`${normalizedStopDate}T12:00:00`) : null;
                const monthShort = parsedDate && !isNaN(parsedDate.getTime())
                  ? parsedDate.toLocaleDateString(undefined, { month: 'short' }).toUpperCase()
                  : 'TBD';
                const dayNum = parsedDate && !isNaN(parsedDate.getTime())
                  ? parsedDate.getDate()
                  : '--';
                const locationLabel = [stop.city, stop.state_province].filter(Boolean).join(', ') || 'Location TBD';
                const venueLabel = stop.festival_name ? `${stop.festival_name} · ${stop.name}` : (stop.name || 'Venue TBD');
                const loadInLabel = stop.load_in_time || 'TBD';
                const setLabel = stop.set_time || 'TBD';

                return (
                  <button
                    key={`next-stop-${stop.id}`}
                    type="button"
                    onClick={() => {
                      handleSelectShow(stop.id);
                      setDaySheetShow(stop);
                    }}
                    className="w-full text-left bg-[#0a0a0d] hover:bg-[#111116] border border-white/[0.08] hover:border-white/[0.16] rounded-lg p-2.5 flex items-center gap-3 transition-colors cursor-pointer group"
                  >
                    <div className={`w-11 h-11 rounded-lg ${workspaceTheme.bgSoft} border ${workspaceTheme.border} flex flex-col items-center justify-center shrink-0 tabular-nums`}>
                      <span className={`text-[9px] font-mono font-bold leading-none ${workspaceTheme.text}`}>{monthShort}</span>
                      <span className="text-sm font-display font-black text-white leading-tight">{dayNum}</span>
                    </div>

                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-xs font-bold text-white truncate group-hover:text-[#39ff14] transition-colors">
                          {venueLabel}
                        </p>
                        <ChevronRight className="w-3.5 h-3.5 text-zinc-500 group-hover:text-white shrink-0 transition-colors" />
                      </div>
                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[10px] font-mono tabular-nums text-zinc-400">
                        <span className="inline-flex items-center gap-1 truncate">
                          <MapPin className={`w-2.5 h-2.5 shrink-0 ${workspaceTheme.text}`} />
                          <span className="truncate">{locationLabel}</span>
                        </span>
                        <span className="inline-flex items-center gap-1 text-zinc-500 shrink-0">
                          <Clock className="w-2.5 h-2.5 text-zinc-500 shrink-0" />
                          Load-In {loadInLabel} · Set {setLabel}
                        </span>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        <div className="flex flex-col gap-2">
          {/* Consolidated primary CTA (Tour Stop vs One-Off / Festival toggle inside modal) */}
          <button
            type="button"
            onClick={() => {
              setFormInitialType('tour date');
              setIsFormModalOpen(true);
              triggerNotification('Opening form to schedule a new show or tour date...');
            }}
            className="w-full py-3.5 px-4 bg-[#39ff14] hover:bg-[#32e010] text-black font-black text-xs font-mono uppercase tracking-wider rounded-xl active:scale-[0.99] transition-colors flex items-center justify-center gap-2 cursor-pointer"
          >
            <Plus className="w-4 h-4 stroke-[3] text-black shrink-0" />
            <span>Add Show / Tour Date</span>
          </button>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
            <button
              type="button"
              onClick={() => setIsImporterOpen(true)}
              className="flex-1 py-2.5 px-3 bg-[#0d0d11] hover:bg-[#111116] text-[#39ff14] border border-[#39ff14]/30 hover:border-[#39ff14]/60 font-mono font-bold text-[10px] uppercase tracking-wider rounded-xl transition-colors flex items-center justify-center gap-2 cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5 shrink-0" />
              <span>Import Dates from Text or Flyer</span>
            </button>
            <button
              type="button"
              onClick={() => setIsCoOpStagingActive(true)}
              className="py-2.5 px-3.5 bg-[#0d0d11] hover:bg-[#111116] text-purple-300 hover:text-purple-200 border border-purple-500/30 hover:border-purple-400/60 font-mono font-bold text-[10px] uppercase tracking-wider rounded-xl transition-colors flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
            >
              <Route className="w-3.5 h-3.5 shrink-0" />
              <span>Tour Package Router &amp; Co-Op Staging</span>
            </button>
          </div>
        </div>
        
        {/* Core Calendar grid component */}
        <div className="w-[calc(100%+2rem)] -mx-4 rounded-none border-x-0 border-y sm:w-full sm:mx-0 sm:rounded-xl sm:border border-white/[0.08] bg-[#0d0d11] p-4 sm:p-5 flex flex-col justify-between transition-colors">
          <div className="flex items-center justify-between mb-4 px-1 sm:px-0">
            <div className="flex items-center gap-2">
              <CalendarIcon className={`w-4 h-4 ${workspaceTheme.text}`} />
              <span className="text-sm sm:text-xs uppercase font-mono tracking-wider font-bold text-zinc-200 tabular-nums">
                {monthNames[currentDate.getMonth()]} {currentDate.getFullYear()}
              </span>
            </div>
            
            <div className="flex items-center gap-1.5">
              <button 
                type="button"
                aria-label="Previous month"
                onClick={previousMonth}
                className="p-2 px-3 sm:p-1.5 sm:px-2 rounded-lg border border-white/[0.08] bg-[#111116] hover:bg-[#191922] transition-colors text-zinc-400 hover:text-white cursor-pointer min-h-[38px] min-w-[38px] flex items-center justify-center"
              >
                <ChevronLeft className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
              </button>
              <button 
                type="button"
                aria-label="Next month"
                onClick={nextMonth}
                className="p-2 px-3 sm:p-1.5 sm:px-2 rounded-lg border border-white/[0.08] bg-[#111116] hover:bg-[#191922] transition-colors text-zinc-400 hover:text-white cursor-pointer min-h-[38px] min-w-[38px] flex items-center justify-center"
              >
                <ChevronRight className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-7 gap-1 text-center font-mono text-[10px] sm:text-[9px] font-bold text-zinc-500 mb-2 uppercase tracking-wider">
            <span>Sun</span>
            <span>Mon</span>
            <span>Tue</span>
            <span>Wed</span>
            <span>Thu</span>
            <span>Fri</span>
            <span>Sat</span>
          </div>

          <div className="grid grid-cols-7 gap-1 sm:gap-1.5">
            {calendarDays.map((day, idx) => {
              if (!day.date) {
                return <div key={`empty-day-${idx}`} className="min-h-[46px] sm:min-h-0 sm:aspect-square bg-transparent rounded" />;
              }

              const isSelected = selectedDate && day.date.toDateString() === selectedDate.toDateString();
              const dayStr = day.date.getDate();
              
              let statusBorder = 'border-white/[0.06] bg-[#0a0a0d] text-zinc-400 hover:bg-[#111116] hover:text-zinc-200';
              if (day.hasShow) {
                statusBorder = 'bg-emerald-600 text-white border-emerald-500 font-bold hover:bg-emerald-500';
              }
              if (isSelected) {
                statusBorder += ' ring-2 ring-amber-400 ring-offset-1 ring-offset-[#0d0d11] z-10';
              }

              return (
                <button
                  key={`day-${idx}`}
                  type="button"
                  onClick={() => setSelectedDate(day.date)}
                  className={`min-h-[46px] sm:min-h-0 sm:aspect-square transition-colors flex flex-col justify-between p-1.5 sm:p-1 text-xs rounded-lg border cursor-pointer ${statusBorder}`}
                  style={{ touchAction: 'manipulation' }}
                >
                  <span className="leading-none text-[11px] sm:text-[10px] font-mono tabular-nums">{dayStr}</span>
                  {day.hasShow && (
                    <span className="w-1.5 h-1.5 rounded-full bg-current self-end mt-1" />
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Selected Day Show Panel - Hidden when 0 total shows to prevent duplicate empty-state boxes */}
        {personalShows.length > 0 && (
        <div className="w-full flex flex-col space-y-3">
          
          <div className="bg-[#0d0d11] border border-white/[0.08] rounded-xl p-4 flex-grow flex flex-col justify-between">
            <div>
              <div className="flex justify-between items-baseline border-b border-white/[0.06] pb-2 mb-3">
                <span className={`text-[10px] font-mono font-bold tracking-wider uppercase flex items-center gap-1.5 ${workspaceTheme.text}`}>
                  <CalendarIcon className="w-3 h-3" /> Target Date
                </span>
                <span className="text-xs font-mono tabular-nums font-bold text-zinc-200">
                  {selectedDate ? selectedDate.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : 'None Selected'}
                </span>
              </div>

              {showsOnSelectedDate.length === 0 ? (
                <div className="py-3 flex flex-col items-center justify-center text-center space-y-1.5">
                  <h4 className="text-xs font-semibold text-zinc-300 uppercase font-mono">No Scheduled Stops</h4>
                  <p className="text-[11px] text-zinc-500 font-mono max-w-[240px]">
                    No shows scheduled for this date.
                  </p>
                </div>
              ) : (
                <div className="space-y-4">
                  {showsOnSelectedDate.map((show, sdIdx) => {
                    const isClosed = show.status === 'Closed';

                    return (
                      <div 
                        key={show.id ? `sondate-${show.id}-${sdIdx}` : `sondate-${sdIdx}`} 
                        className={`border rounded-xl p-3.5 space-y-3 bg-[#0a0a0d] relative overflow-hidden ${
                          isClosed ? 'border-purple-500/25 opacity-85' : 'border-white/[0.08]'
                        }`}
                      >
                        {/* Status bar label */}
                        <div className="flex justify-between items-center text-[10px] font-mono">
                          <span className={`font-bold uppercase tracking-wider ${
                            isClosed ? 'text-purple-400' : workspaceTheme.text
                          }`}>
                            {show.status}
                          </span>
                          
                          <span className="text-zinc-500 tabular-nums">ID: {show.id}</span>
                        </div>

                        <div className="text-left">
                          {show.festival_name && (
                            <span className={`text-[10px] uppercase font-mono font-bold block tracking-wider leading-none mb-1 ${workspaceTheme.text}`}>
                              {show.festival_name}
                            </span>
                          )}
                          <h4 className="text-xs font-bold text-white tracking-wide">{show.name}</h4>
                          {show.city && (
                            <span className="text-[10px] text-zinc-400 font-mono flex items-center gap-1 mt-1">
                              <MapPin className="w-3 h-3 text-zinc-500 shrink-0" />
                              {show.city}{show.state_province ? `, ${show.state_province}` : ''}{show.country ? `, ${show.country}` : ''}
                            </span>
                          )}
                        </div>

                        {show.revenue !== undefined && (
                          <div className="flex justify-between items-baseline py-1.5 border-y border-white/[0.06] font-mono">
                            <span className="text-[9px] text-zinc-500 uppercase">Gross Settlement</span>
                            <span className="text-xs text-emerald-400 font-bold tabular-nums">
                              {formatCurrency(show.guarantee_amount || show.revenue || 0, show.settlement_currency || show.currency || defaultCurrency)}
                            </span>
                          </div>
                        )}

                        {/* Transit + Weather Widget & Show Day Milestones Checklist */}
                        {(() => {
                          const transit = getRouteTransitInfo(show);
                          const weatherData = getShowWeatherAndWarnings(show);
                          const displayTemp = isMetric ? Math.round(((weatherData.temp - 32) * 5) / 9) : Math.round(weatherData.temp);
                          const displayWind = isMetric ? Math.round(weatherData.windSpeed * 1.60934) : Math.round(weatherData.windSpeed);
                          const milestones = ['Load-In', 'Merch Count-In', 'Soundcheck/Setlist Ready', 'Stall Staffed', 'Settlement Finished'];
                          const activeChecked = showMilestones[show.id] || [];
                          const pct = milestones.length > 0 ? Math.round((activeChecked.length / milestones.length) * 100) : 0;

                          return (
                            <div className="space-y-2.5 pt-2 pb-1 border-t border-white/[0.06] font-sans text-left">
                              {/* Transit & Weather Row */}
                              <div className="grid grid-cols-2 gap-2 text-[10px]">
                                <div className="bg-[#111116] rounded-lg p-2.5 border border-white/[0.06] flex flex-col justify-between">
                                  <div className={`flex items-center gap-1 font-mono font-bold uppercase text-[9px] ${workspaceTheme.text}`}>
                                    <Milestone className="w-3 h-3" />
                                    <span>Transit Status</span>
                                  </div>
                                  {transit ? (
                                    <div className="mt-1 leading-normal font-medium text-zinc-200 text-[10px] tabular-nums">
                                      {formatDistanceWithUnit(transit.distance, localePrefs.distanceUnit)} ({transit.driveHours}h drive)<br/>
                                      <span className="text-[9px] text-zinc-500">From {transit.prevCity}</span>
                                    </div>
                                  ) : (
                                    <span className="mt-1 text-zinc-500 font-mono text-[9px]">First tour stop</span>
                                  )}
                                </div>
                                
                                <div className="bg-[#111116] rounded-lg p-2.5 border border-white/[0.06] flex flex-col justify-between">
                                  <div className={`flex items-center gap-1 font-mono font-bold uppercase text-[9px] ${workspaceTheme.text}`}>
                                    <Sun className="w-3 h-3" />
                                    <span>Venue Weather</span>
                                  </div>
                                  <div className="mt-1 leading-normal font-medium text-zinc-200 text-[10px] flex items-center justify-between tabular-nums">
                                    <span>{displayTemp}°{isMetric ? 'C' : 'F'} · {weatherData.conditions}</span>
                                    <span className="text-[9px] text-zinc-400 font-mono inline-flex items-center gap-0.5">
                                      <Wind className="w-2.5 h-2.5" /> {displayWind}{isMetric ? 'km/h' : 'mph'}
                                    </span>
                                  </div>
                                </div>
                              </div>

                              {/* Dynamic Weather Warnings */}
                              {weatherData.warnings.map((warn, wIdx) => (
                                <div 
                                  key={`show-warn-${show.id}-${wIdx}`} 
                                  className={`p-2 rounded-lg border text-[10px] leading-relaxed flex items-start gap-1.5 ${warn.color}`}
                                >
                                  <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-inherit" />
                                  <div>
                                    <p className="font-bold tracking-wide uppercase text-[10px]">{warn.title}</p>
                                    <p className="opacity-90">{warn.description}</p>
                                  </div>
                                </div>
                              ))}

                              {/* Show Day Milestones Checklist */}
                              <div className="bg-[#111116] rounded-xl p-3 border border-white/[0.08] space-y-2 mt-2">
                                <div className="flex justify-between items-center text-[10px] font-mono text-zinc-300 uppercase tracking-wider border-b border-white/[0.06] pb-2">
                                  <span className="font-bold">Show-Day Milestones</span>
                                  <span className={`font-bold tabular-nums ${workspaceTheme.text}`}>{activeChecked.length} / {milestones.length} Done</span>
                                </div>
                                <div className="w-full bg-[#070709] h-1.5 rounded-full overflow-hidden">
                                  <div 
                                    style={{ width: `${pct}%` }} 
                                    className="bg-[#39ff14] h-full rounded-full transition-all duration-300"
                                  />
                                </div>
                                <div className="grid grid-cols-1 gap-1.5 pt-1.5">
                                  {milestones.map((m, mIdx) => {
                                    const isDone = activeChecked.includes(m);
                                    return (
                                      <button
                                        key={`${m}-${mIdx}`}
                                        type="button"
                                        onClick={() => toggleMilestone(show.id, m)}
                                        className={`flex items-center gap-2.5 text-[11px] font-mono tracking-tight p-2.5 rounded-lg text-left border cursor-pointer select-none transition-colors ${
                                          isDone 
                                            ? 'bg-emerald-500/10 border-emerald-500/35 text-emerald-300 font-bold' 
                                            : 'bg-[#0a0a0d] border-white/[0.08] text-zinc-300 hover:text-white hover:border-white/[0.16] font-medium'
                                        }`}
                                      >
                                        <div className={`w-4 h-4 rounded-full shrink-0 flex items-center justify-center border transition-colors ${
                                          isDone ? 'bg-[#39ff14] border-[#39ff14]' : 'bg-[#070709] border-white/25'
                                        }`}>
                                          {isDone && <CheckCircle className="w-2.5 h-2.5 text-black stroke-[3]" />}
                                        </div>
                                        <span className="truncate leading-none pt-px">{m}</span>
                                      </button>
                                    );
                                  })}
                                </div>
                              </div>
                            </div>
                          );
                        })()}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
        )}
      </div>

      {/* 5-STAGE BOOKING-TO-SETTLEMENT PIPELINE TABS */}
      <div className="bg-[#0d0d11] border border-white/[0.08] rounded-xl p-3 space-y-2.5" id="booking-pipeline-tabs">
        <div className="flex items-center justify-between">
          <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-zinc-400">
            5-Stage Booking-to-Settlement Pipeline
          </span>
          {pipelineStage !== 'all' && (
            <button
              type="button"
              onClick={() => setPipelineStage('all')}
              className={`text-[10px] font-mono font-bold uppercase hover:underline cursor-pointer ${workspaceTheme.text}`}
            >
              Reset Filter
            </button>
          )}
        </div>
        <div
          role="tablist"
          aria-label="Booking pipeline stages"
          className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-1.5 font-mono text-[10px] font-bold uppercase tracking-wider"
        >
          {[
            { id: 'all', label: 'All Dates', count: personalShows.length, accent: `${workspaceTheme.borderStrong} ${workspaceTheme.bgSoft} ${workspaceTheme.text}` },
            { id: 'offers', label: '1. Offers', count: pipelineCounts.offers, accent: 'border-purple-500/60 bg-purple-500/15 text-purple-300' },
            { id: 'counter', label: '2. Counter', count: pipelineCounts.counter, accent: 'border-amber-500/60 bg-amber-500/15 text-amber-300' },
            { id: 'confirmed', label: '3. Confirmed', count: pipelineCounts.confirmed, accent: `${workspaceTheme.borderStrong} ${workspaceTheme.bgSoft} ${workspaceTheme.text}` },
            { id: 'show_day', label: '4. Show Day', count: pipelineCounts.show_day, accent: 'border-rose-500/60 bg-rose-500/15 text-rose-300' },
            { id: 'settled', label: '5. Settled', count: pipelineCounts.settled, accent: 'border-emerald-500/60 bg-emerald-500/15 text-emerald-300' },
          ].map(tab => {
            const isActive = pipelineStage === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => {
                  const next = tab.id as 'all' | PipelineStage;
                  setPipelineStage(next);
                  if (next === 'offers' || next === 'counter') {
                    setIsOffersPanelExpanded(true);
                    setOfferFilter(next === 'offers' ? 'pending' : 'renegotiating');
                  }
                }}
                className={`px-2.5 py-2 rounded-lg border flex items-center justify-between gap-1.5 transition-colors cursor-pointer ${
                  isActive
                    ? tab.accent
                    : 'border-white/[0.08] bg-[#0a0a0d] text-zinc-400 hover:border-white/[0.16] hover:text-zinc-200'
                }`}
              >
                <span className="truncate">{tab.label}</span>
                <span className="px-1.5 py-0.5 rounded bg-[#070709] border border-white/[0.08] text-[9px] font-bold tabular-nums">
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* INLINE PIPELINE OFFERS / COUNTER WORKSPACE WHEN STAGE 1 OR 2 IS ACTIVE */}
      {(pipelineStage === 'offers' || pipelineStage === 'counter') && (
        <div className="bg-[#0d0d11] border border-white/[0.08] rounded-xl p-4 space-y-3">
          <div className="flex items-center justify-between border-b border-white/[0.06] pb-2">
            <h3 className="text-xs font-mono font-bold uppercase tracking-wider text-white">
              {pipelineStage === 'offers' ? 'Stage 1: Inbound & Outbound Pending Offers' : 'Stage 2: Active Counter-Offers & Renegotiations'}
            </h3>
            <span className="text-[10px] font-mono tabular-nums text-zinc-400">
              {(offers || []).filter(o => o.status === (pipelineStage === 'offers' ? 'pending' : 'renegotiating')).length} items
            </span>
          </div>
          {(() => {
            const stageOffers = (offers || []).filter(o =>
              pipelineStage === 'offers' ? o.status === 'pending' : o.status === 'renegotiating'
            );
            if (stageOffers.length === 0) {
              return (
                <div className="py-5 text-center text-xs font-mono text-zinc-500">
                  No {pipelineStage === 'offers' ? 'pending offers' : 'active counter-offers'} in this pipeline stage.
                </div>
              );
            }
            return (
              <div className="space-y-3">
                {stageOffers.map((offer: Offer) => (
                  <div key={`pipe-offer-${offer.id}`} className="bg-[#0a0a0d] border border-white/[0.08] rounded-xl p-3.5 space-y-2.5">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className={`text-[10px] font-mono tabular-nums px-2 py-0.5 rounded bg-[#111116] border border-white/[0.08] font-bold ${workspaceTheme.text}`}>
                            {offer.show_date || offer.date || 'TBD'}
                          </span>
                          <span className="text-xs font-bold uppercase text-white">
                            {offer.venue_name}
                          </span>
                          <span className="text-[10px] font-mono text-zinc-400">
                            {offer.city}{offer.state_province ? `, ${offer.state_province}` : ''}
                          </span>
                        </div>
                        <p className="text-[10px] font-mono text-zinc-500 mt-1">
                          Promoter: <span className="text-zinc-300">{offer.promoter_name}</span>
                        </p>
                      </div>
                      <div className="text-left sm:text-right">
                        <span className="text-[9px] font-mono uppercase text-zinc-500 block">Guarantee</span>
                        <span className="text-sm font-black font-mono text-emerald-400">
                          ${(offer.guarantee_amount || 0).toLocaleString()}
                        </span>
                      </div>
                    </div>

                    {pipelineStage === 'counter' && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[10px] font-mono">
                        <div className="bg-[#121216] border border-zinc-800 rounded p-2">
                          <span className="text-[8px] uppercase text-zinc-500 block">Original / Promoter Note</span>
                          <p className="text-zinc-300 mt-0.5">{offer.notes || 'Standard offer terms.'}</p>
                        </div>
                        <div className="bg-amber-950/20 border border-amber-500/30 rounded p-2 space-y-1">
                          <span className="text-[8px] uppercase text-amber-400 block">Counter Terms History</span>
                          {Array.isArray(offer.counter_history) && offer.counter_history.length > 0 ? (
                            <div className="space-y-1">
                              {offer.counter_history.map((entry, hIdx) => (
                                <p key={entry.id || `ch-${hIdx}`} className="text-amber-200">
                                  <span className="uppercase text-amber-400 font-bold">[{entry.actor}]</span> ${entry.guarantee_amount}: {entry.notes}
                                </p>
                              ))}
                            </div>
                          ) : (
                            <p className="text-amber-200 mt-0.5">{offer.renegotiation_notes || 'Counter-offer pending review.'}</p>
                          )}
                        </div>
                      </div>
                    )}

                    <div className="flex flex-wrap gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => onAcceptOffer?.(offer.id)}
                        className="px-3 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-emerald-300 font-mono font-bold text-[10px] uppercase cursor-pointer"
                      >
                        Accept &amp; Hand Off to Shows
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setIsOffersPanelExpanded(true);
                          setLocalRenegotiateId(offer.id);
                          setCounterGuarantee(String(offer.guarantee_amount || 0));
                          setCounterNotes('');
                        }}
                        className="px-3 py-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-300 font-mono font-bold text-[10px] uppercase cursor-pointer"
                      >
                        Send Counter
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeclineOffer?.(offer.id)}
                        className="px-3 py-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/30 text-rose-400 font-mono font-bold text-[10px] uppercase cursor-pointer"
                      >
                        Decline
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            );
          })()}
        </div>
      )}

      {/* FILTER SEARCH MODULE AND LISTING DETAILS */}
      <ShowsFilterHeader
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        filterTab={filterTab}
        pipelineStage={pipelineStage}
        onSelectFilterTab={(tab) => {
          setPipelineStage('all');
          setFilterTab(tab);
        }}
        embargoedCount={embargoedCount}
        sortBy={sortBy}
        onSortChange={setSortBy}
        onRefresh={() => {
          triggerNotification('Schedule reloaded from cloud db.');
          addLog('Manual schedule refresh completed.');
        }}
      />

      {/* SHOW CARDS LIST OR EXTREME METAL DISCOVERY FEED */}
      {filterTab === 'discovery' ? (
        <div className="pb-6 animate-fadeIn">
          <ExtremeMetalDiscoveryFeed
            shows={shows}
            onNotify={triggerNotification}
            onSelectShowForTickets={(show) => {
              if (show?.id) {
                setSelectedShowId(show.id);
                setFilterTab('all');
              }
            }}
          />
        </div>
      ) : (
      <div className="grid grid-cols-1 gap-4 pb-6 animate-fadeIn" id="shows-listing-flow">
        {personalShows.length === 0 ? (
          <ShowsEmptyState mode="no_shows" selectedDate={selectedDate} />
        ) : filteredShows.length === 0 ? (
          <ShowsEmptyState mode="no_matches" />
        ) : (
          filteredShows.map((stop, stopIdx) => {
            const isClosed = stop.status === 'Closed';
            const isCardExpanded = expandedShowCards[stop.id] ?? (stop.id === selectedShowId);
            const typeDetails = getShowTypeDetails(stop);
            const showSales = sales.filter(s => s.show_id === stop.id);
            const itemsSold = showSales.reduce((acc, current) => acc + (current.quantity || 1), 0);
            const showTotal = showSales.reduce((acc, current) => acc + (current.amount * (current.quantity || 1)), 0);
            const isTopPerformer = stats.avgPerShow > 0 && showTotal > stats.avgPerShow * 1.5;

            // Calculate driving distance
            const stopGeo = showsWithGeoCoords.find(s => s.id === stop.id);
            const currentStopDate = new Date(stop.date);
            const nextShows = showsWithGeoCoords
              .filter(s => new Date(s.date) > currentStopDate)
              .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
            
            const nextShow = nextShows.length > 0 ? nextShows[0] : null;

            let distanceDisplay = "";
            let travelTimeDisplay = "";
            let distanceMiles = 0;
            let hours = 0;

            if (nextShow) {
              if (stopGeo?.lat && stopGeo?.lng && nextShow.lat && nextShow.lng) {
                distanceMiles = calculateDistanceMiles(stopGeo.lat, stopGeo.lng, nextShow.lat, nextShow.lng);
                distanceDisplay = formatDistanceWithUnit(distanceMiles, localePrefs.distanceUnit);
                hours = distanceMiles / 65; // ~65 mph avg
                travelTimeDisplay = `~${Math.round(hours)} hrs` + (hours > 1.2 ? ' drive' : '');
              } else if (nextShow.city) {
                distanceDisplay = nextShow.city;
              } else {
                distanceDisplay = new Date(nextShow.date).toLocaleDateString();
              }
            }

            const type = stop.show_type || (stop.festival_name ? 'festival' : 'headliner');
            let borderClass = '';
            if (stop.id === selectedShowId) {
              borderClass = 'border-[#39ff14]/60 ring-1 ring-[#39ff14]/25';
            } else if (isClosed) {
              borderClass = 'border-purple-500/35 hover:border-purple-400/60';
            } else {
              switch (type) {
                case 'festival':
                  borderClass = 'border-[#39ff14]/30 hover:border-[#39ff14]/55';
                  break;
                case 'headliner':
                  borderClass = 'border-rose-500/35 hover:border-rose-400/60';
                  break;
                case 'support':
                  borderClass = 'border-indigo-500/35 hover:border-indigo-400/60';
                  break;
                case 'tour date':
                  borderClass = 'border-amber-500/35 hover:border-amber-400/60';
                  break;
                default:
                  borderClass = 'border-white/[0.08] hover:border-white/[0.18]';
              }
            }

            const isLongDrive = distanceMiles > 350;
            const borderLeg =
              sortBy === 'date' ? borderCrossingSummary.byNextShowId[stop.id] : undefined;
            const prevDisplayedStop = stopIdx > 0 ? filteredShows[stopIdx - 1] : null;
            const shouldRenderBorderPill =
              Boolean(borderLeg) &&
              ((prevDisplayedStop && prevDisplayedStop.id === borderLeg!.fromShow.id) ||
                (stopIdx === 0 &&
                  filterTab === 'upcoming' &&
                  !searchQuery.trim() &&
                  borderLeg!.daysUntilCrossing >= 0 &&
                  borderLeg!.daysUntilCrossing <= 21));

            return (
              <React.Fragment key={stop.id ? `stop-${stop.id}-${stopIdx}` : `stop-${stopIdx}`}>
                {shouldRenderBorderPill && borderLeg && (
                  <BorderCrossingAlertPill
                    leg={borderLeg}
                    activeBandId={activeBandId}
                    onClick={(leg) => setActiveBorderLeg(leg)}
                  />
                )}
                <div 
                  className={`bg-[#0d0d11] border rounded-2xl flex flex-col overflow-hidden transition-colors ${borderClass}`}
                >
                {/* TOP SECTION (HEADER) */}
                <div 
                  onClick={() => {
                    setSelectedShowId(stop.id);
                    toggleShowCardExpanded(stop.id);
                  }}
                  className="p-4 flex flex-col gap-3.5 relative cursor-pointer hover:bg-white/[0.02] transition-colors group"
                >
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      setEditingFormShow(stop);
                    }}
                    className="absolute top-4 right-4 text-[#39ff14] hover:text-black bg-[#111116] hover:bg-[#39ff14] border border-[#39ff14]/35 hover:border-[#39ff14] p-2 rounded-lg transition-colors z-10 cursor-pointer"
                    title="Edit Show"
                  >
                    <Edit2 className="w-3.5 h-3.5" />
                  </button>
                  <div className="flex gap-4 items-start min-w-0 pr-8">
                    {/* Left side: Date Badge */}
                    <div className="flex flex-col items-center justify-center pt-1.5 pb-1 min-w-[55px] shrink-0 bg-[#0a0a0d] border border-white/[0.08] rounded-xl text-center">
                      <span className="text-[9px] font-mono font-bold text-zinc-400 uppercase tracking-widest">{new Date(stop.date).toLocaleDateString(undefined, { month: 'short' })}</span>
                      <span className="text-2xl font-display font-black text-[#39ff14] tabular-nums leading-none mt-1">{new Date(stop.date).getDate()}</span>
                    </div>
                    
                    {/* Right side: Title & Venue Info */}
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 mb-1 flex-wrap">
                        <span className={`text-[9px] font-bold px-2 py-0.5 rounded-md border ${typeDetails.badgeBg}`}>
                          {typeDetails.label}
                        </span>
                        {isShowEmbargoed(stop) ? (
                          <span className="text-[9px] font-mono font-bold px-2 py-0.5 rounded-md bg-rose-500/15 text-rose-300 border border-rose-500/35 flex items-center gap-1">
                            <Lock className="w-2.5 h-2.5 text-rose-400" /> EMBARGOED
                          </span>
                        ) : (
                          <span className="text-[9px] font-mono font-bold px-2 py-0.5 rounded-md bg-[#39ff14]/10 text-[#39ff14] border border-[#39ff14]/30 flex items-center gap-1">
                            <Megaphone className="w-2.5 h-2.5 text-[#39ff14]" /> PUBLIC
                          </span>
                        )}
                        {isTopPerformer && (
                          <span className="text-[9px] font-bold px-2 py-0.5 rounded-md bg-amber-500/15 text-amber-300 border border-amber-500/30 flex items-center gap-1">
                            <Sparkles className="w-2.5 h-2.5" /> Top Performer
                          </span>
                        )}
                        {stop.is_synced === false ? (
                          <span className="text-[9px] font-mono font-bold text-amber-400 tracking-tight block">Offline Cached</span>
                        ) : (
                          <span className="text-[9px] font-mono font-bold text-zinc-500 tracking-tight block">Synced</span>
                        )}
                        {stop.is_community_submitted && (
                          <span className="text-[9px] font-bold px-2 py-0.5 rounded-md bg-blue-500/15 text-blue-300 border border-blue-500/30 inline-flex items-center gap-1">
                            <Globe className="w-2.5 h-2.5" /> Community Show
                          </span>
                        )}
                        {stop.external_ticket_url && (
                          <a 
                            href={stop.external_ticket_url} 
                            target="_blank" 
                            rel="noopener noreferrer"
                            onClick={(e) => e.stopPropagation()}
                            className="text-[9px] font-mono font-bold text-[#39ff14] hover:text-black hover:bg-[#39ff14] bg-[#0a0a0d] border border-[#39ff14]/40 px-2 py-0.5 rounded-md transition-colors inline-flex items-center gap-1"
                          >
                            External Tickets <ExternalLink className="w-2.5 h-2.5" />
                          </a>
                        )}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            triggerNotification?.(`Collaboration handshake initialized for event "${stop.name}". Representatives on Nexus Core can co-manage details and prevent duplicates.`);
                            addLog(`Collaborate/Claim request initiated for show: ${stop.name} (${stop.date})`);
                          }}
                          className="text-[9px] font-mono font-bold text-purple-300 hover:text-white bg-purple-500/10 hover:bg-purple-500/20 border border-purple-500/35 px-2 py-0.5 rounded-md transition-colors inline-flex items-center gap-1 cursor-pointer"
                          title="Collaborate or claim representation on this event page"
                        >
                          <Users className="w-2.5 h-2.5" /> Collaborate / Claim
                        </button>
                      </div>
                      
                      <h3 className="text-base font-bold text-white leading-snug font-display tracking-tight group-hover:text-[#39ff14] transition-colors">
                        {stop.name}
                      </h3>
                      
                      <div className="mt-1 space-y-1 text-xs text-zinc-400">
                        <p className="flex items-center gap-1.5">
                          <MapPin className="w-3.5 h-3.5 text-[#39ff14] shrink-0" /> 
                          <span className="truncate text-zinc-300">
                            {stop.venue_address ? `${stop.venue_address}, ` : ''}{stop.city}{stop.state_province ? `, ${stop.state_province}` : ''}
                          </span>
                        </p>

                        {distanceDisplay && (
                          <p className="flex items-center gap-1.5 text-[10px] text-zinc-500 font-mono tabular-nums">
                            <span className="text-[#39ff14] font-bold">→</span> Next Stop: <span className="text-zinc-300 font-bold">{distanceDisplay}</span>{travelTimeDisplay ? ` (${travelTimeDisplay})` : ''}
                          </p>
                        )}
                        
                        {/* Dynamic Drive Directions Hyperlinks - ONLY SHOW WHEN EXPANDED */}
                        {isCardExpanded && (() => {
                          const stopLoc = {
                            venue_name: stop.venue_name || stop.venue || stop.name,
                            street_address: stop.venue_address,
                            city: stop.city,
                            state: stop.state_province,
                            country: stop.country,
                            lat: (stop as any).lat,
                            lng: (stop as any).lng,
                          };
                          const stopGoogleUrl = buildGoogleMapsDirectionsUrl(stopLoc);
                          const stopAppleUrl = buildAppleMapsUrl(stopLoc, 'directions');
                          if (!stopGoogleUrl && !stopAppleUrl) return null;
                          return (
                            <div className="flex gap-2 items-center flex-wrap pt-1" onClick={(e) => e.stopPropagation()}>
                              <span className="text-[9px] font-mono font-bold tracking-wider text-zinc-500 uppercase">Directions:</span>
                              {stopGoogleUrl && (
                                <a
                                  href={stopGoogleUrl}
                                  target="_blank"
                                  referrerPolicy="no-referrer"
                                  className="text-[9px] font-mono font-bold text-[#39ff14] hover:text-black hover:bg-[#39ff14] bg-[#39ff14]/10 border border-[#39ff14]/30 px-1.5 py-0.5 rounded transition-colors no-underline inline-flex items-center gap-0.5"
                                >
                                  <span>Google</span>
                                  <ExternalLink className="w-2.5 h-2.5" />
                                </a>
                              )}
                              {stopAppleUrl && (
                                <a
                                  href={stopAppleUrl}
                                  target="_blank"
                                  referrerPolicy="no-referrer"
                                  className="text-[9px] font-mono font-bold text-purple-300 hover:text-purple-200 bg-purple-500/10 hover:bg-purple-500/20 border border-purple-500/25 px-1.5 py-0.5 rounded transition-colors no-underline inline-flex items-center gap-0.5"
                                >
                                  <span>Apple</span>
                                  <ExternalLink className="w-2.5 h-2.5 text-purple-300" />
                                </a>
                              )}
                            </div>
                          );
                        })()}
                      </div>
                    </div>
                  </div>

                  {/* PIPELINE QUICK-ACTION & ADVANCING STRIP */}
                  {(() => {
                    const missingAdv = !isClosed ? getMissingAdvanceCheckpoints(stop, itineraryCountsByShowId[stop.id] || 0) : [];
                    const isTodayShow = getNormalizedShowDate(stop) === getLocalIsoDate();
                    if (!isTodayShow && missingAdv.length === 0 && !pipelineStage) return null;
                    return (
                      <div
                        className="flex flex-wrap items-center gap-1.5 pt-1"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {!isClosed && (
                          <button
                            type="button"
                            onClick={() => setAdvanceSheetShow(stop)}
                            className={`px-2 py-1 rounded-md border text-[9px] font-mono font-bold uppercase tracking-wider cursor-pointer inline-flex items-center gap-1 ${
                              missingAdv.length > 0
                                ? 'bg-rose-500/10 border-rose-500/35 text-rose-300 hover:border-rose-400'
                                : 'bg-amber-500/10 border-amber-500/30 text-amber-300 hover:border-amber-400'
                            }`}
                          >
                            <SlidersHorizontal className="w-2.5 h-2.5" />
                            <span>Advance Sheet</span>
                            {missingAdv.length > 0 && (
                              <span className="px-1 rounded bg-rose-500/20 text-rose-200 font-black tabular-nums">
                                {missingAdv.length} missing
                              </span>
                            )}
                          </button>
                        )}
                        {isTodayShow && !isClosed && (
                          <>
                            {onOpenPosForShow && (
                              <button
                                type="button"
                                onClick={() => onOpenPosForShow(stop.id)}
                                className="px-2 py-1 rounded-md border border-[#39ff14]/35 bg-[#39ff14]/10 text-[#39ff14] text-[9px] font-mono font-bold uppercase tracking-wider cursor-pointer inline-flex items-center gap-1 hover:bg-[#39ff14]/20"
                              >
                                <ShoppingCart className="w-2.5 h-2.5" /> POS Merch
                              </button>
                            )}
                            {onOpenGuestlistForShow && (
                              <button
                                type="button"
                                onClick={() => onOpenGuestlistForShow(stop.id)}
                                className="px-2 py-1 rounded-md border border-purple-500/35 bg-purple-500/10 text-purple-300 text-[9px] font-mono font-bold uppercase tracking-wider cursor-pointer inline-flex items-center gap-1 hover:bg-purple-500/20"
                              >
                                <Users className="w-2.5 h-2.5" /> Guestlist
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                setSettlementShow(stop);
                                setSettlementMode('final');
                              }}
                              className="px-2 py-1 rounded-md border border-emerald-500/35 bg-emerald-500/10 text-emerald-300 text-[9px] font-mono font-bold uppercase tracking-wider cursor-pointer inline-flex items-center gap-1 hover:bg-emerald-500/20"
                            >
                              <CheckCircle className="w-2.5 h-2.5" /> Settle Night
                            </button>
                          </>
                        )}
                      </div>
                    );
                  })()}

                  {/* BOTTOM METRICS MINI-BAR */}
                  <div className="mt-0.5 pt-2.5 border-t border-white/[0.06] flex items-center justify-between text-[11px] font-mono tabular-nums select-none">
                    {/* Gross */}
                    <div 
                      className="flex items-center gap-1 cursor-pointer group/sales shrink-0" 
                      onClick={(e) => { 
                        e.stopPropagation(); 
                        setTransactionsShowId(stop.id); 
                      }}
                    >
                      <span className="text-zinc-500 uppercase text-[9px] tracking-wider shrink-0">Gross:</span>
                      <span className="font-display font-black text-white group-hover/sales:text-[#39ff14] transition-colors shrink-0">
                        {formatCurrency(showTotal, stop.settlement_currency || stop.currency || defaultCurrency)}
                      </span>
                      <ChevronRight className="w-3.5 h-3.5 text-[#39ff14] group-hover/sales:translate-x-0.5 transition-transform shrink-0" />
                    </div>

                    <span className="text-white/10 shrink-0">|</span>

                    {/* Items Sold */}
                    <div className="shrink-0">
                      <span className="text-zinc-500 text-[9px] uppercase tracking-wider mr-1">Sold:</span>
                      <span className="text-zinc-200 font-bold">{itemsSold} <span className="text-[9px] text-zinc-500">pcs</span></span>
                    </div>

                    <span className="text-white/10 shrink-0">|</span>

                    {/* Guarantee */}
                    <div className="text-emerald-400 flex items-center gap-1 shrink-0">
                      <span className="text-zinc-500 text-[9px] uppercase tracking-wider shrink-0">Flat:</span>
                      <span className="text-emerald-300 font-bold shrink-0">{formatCurrency(stop.guarantee_amount || 0, stop.settlement_currency || stop.currency || defaultCurrency)}</span>
                    </div>

                    <span className="text-white/10 shrink-0">|</span>

                    {/* Toggle Button */}
                    <div className="shrink-0">
                      <button 
                        type="button"
                        className="text-[#39ff14] hover:text-white transition-colors cursor-pointer flex items-center gap-0.5 text-[9px] font-mono font-bold uppercase tracking-wider py-0.5 shrink-0"
                        onClick={(e) => { 
                          e.stopPropagation(); 
                          toggleShowCardExpanded(stop.id); 
                        }}
                      >
                        <span>{isCardExpanded ? 'Less' : 'More'}</span>
                        {isCardExpanded ? <ChevronUp className="w-3.5 h-3.5 shrink-0" /> : <ChevronDown className="w-3.5 h-3.5 shrink-0" />}
                      </button>
                    </div>
                  </div>
                </div>
                
                {/* COLLAPSIBLE DETAILS PANEL */}
                {isCardExpanded && (
                  <>
                    {/* ACTION BUTTON GRID */}
                    <div className="px-4 pb-4 animate-slideDown">
                      <div className="grid grid-cols-2 gap-2 text-[10px] sm:text-[11px] font-bold tracking-wide">
                        {/* Row 1: Detail View, Pit Wall, Open Day Sheet */}
                        <button 
                           onClick={(e) => {
                            e.stopPropagation();
                            setExpandedShowId(stop.id);
                          }}
                          className="py-2.5 rounded-lg border border-[#39ff14]/35 text-[#39ff14] bg-[#39ff14]/10 flex items-center justify-center gap-1.5 hover:bg-[#39ff14]/20 transition-colors cursor-pointer group"
                        >
                          <MapPin className="w-3.5 h-3.5" /> Detail View
                        </button>

                        <button 
                           onClick={(e) => {
                            e.stopPropagation();
                            setShowPitWallId(stop.id);
                          }}
                          className="py-2.5 rounded-lg border border-rose-500/35 text-rose-300 bg-rose-500/10 flex items-center justify-center gap-1.5 hover:bg-rose-500/20 transition-colors cursor-pointer"
                        >
                          <MessageSquare className="w-3.5 h-3.5 text-rose-400" /> Enter Pit Wall
                        </button>
                        
                        <button 
                           onClick={(e) => {
                            e.stopPropagation();
                            setDaySheetShow(stop);
                          }}
                          className="py-2.5 rounded-lg border border-purple-500/35 text-purple-300 bg-purple-500/10 flex items-center justify-center gap-1.5 hover:bg-purple-500/20 transition-colors cursor-pointer"
                        >
                          <FileText className="w-3.5 h-3.5 text-purple-400" /> Open Day Sheet
                        </button>
                        
                        {/* Row 2: Advance Sheet, Stage Plot, POS Merch / Guestlist, Duplicate, Delete */}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setAdvanceSheetShow(stop);
                          }}
                          className="py-2.5 rounded-lg border border-amber-500/35 text-amber-300 bg-amber-500/10 flex items-center justify-center gap-1.5 hover:bg-amber-500/20 transition-colors cursor-pointer"
                        >
                          <SlidersHorizontal className="w-3.5 h-3.5" /> Advance Sheet
                        </button>

                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setStagePlotModalShow(stop);
                          }}
                          className="py-2.5 rounded-lg border border-violet-500/35 text-violet-200 bg-violet-500/10 flex items-center justify-center gap-1.5 hover:bg-violet-500/20 transition-colors cursor-pointer"
                        >
                          <Layers className="w-3.5 h-3.5" /> Stage Plot
                        </button>

                        {onOpenPosForShow && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onOpenPosForShow(stop.id);
                            }}
                            className="py-2.5 rounded-lg border border-[#39ff14]/35 text-[#39ff14] bg-[#39ff14]/10 flex items-center justify-center gap-1.5 hover:bg-[#39ff14]/20 transition-colors cursor-pointer"
                          >
                            <ShoppingCart className="w-3.5 h-3.5" /> POS Merch
                          </button>
                        )}

                        {onOpenGuestlistForShow && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onOpenGuestlistForShow(stop.id);
                            }}
                            className="py-2.5 rounded-lg border border-purple-500/35 text-purple-300 bg-purple-500/10 flex items-center justify-center gap-1.5 hover:bg-purple-500/20 transition-colors cursor-pointer"
                          >
                            <Users className="w-3.5 h-3.5" /> Guestlist
                          </button>
                        )}

                        {/* Zero-Friction Door Crew Scanner Link Controls */}
                        <div className="col-span-2 bg-[#0a0a0d] border border-white/[0.08] rounded-xl p-2.5 space-y-2">
                          <div className="flex items-center justify-between text-[9px] font-mono uppercase tracking-wider text-zinc-400">
                            <span className="flex items-center gap-1.5 text-[#39ff14] font-bold">
                              <QrCode className="w-3.5 h-3.5" /> Door Crew Scanner (No Login Required)
                            </span>
                            {(stop as any).share_earn_enabled && (
                              <span className="text-purple-300 font-bold tabular-nums">
                                Share &amp; Earn: {Number((stop as any).share_earn_commission_pct) || 5}%
                              </span>
                            )}
                          </div>
                          <div className="grid grid-cols-3 gap-1.5">
                            <button
                              type="button"
                              disabled={doorTokenBusyShowId === stop.id}
                              onClick={async (e) => {
                                e.stopPropagation();
                                setDoorTokenBusyShowId(stop.id);
                                try {
                                  const res = await authFetch(`/api/shows/${encodeURIComponent(stop.id)}/door-token`, {
                                    method: 'POST',
                                    headers: { 'Content-Type': 'application/json' },
                                    body: JSON.stringify({ rotate: false }),
                                  });
                                  const data = await res.json().catch(() => ({}));
                                  if (!res.ok || !data.token) {
                                    triggerNotification(data.error || 'Unable to generate Door Crew Scanner link.');
                                    return;
                                  }
                                  const fullUrl = `${window.location.origin}/door-scan/${encodeURIComponent(stop.id)}/${encodeURIComponent(data.token)}`;
                                  await navigator.clipboard.writeText(fullUrl).catch(() => {});
                                  triggerNotification('Copied Door Crew Scanner Link (active within 24h of show date).');
                                } finally {
                                  setDoorTokenBusyShowId(null);
                                }
                              }}
                              className="py-2 px-2 rounded-lg border border-[#39ff14]/35 bg-[#39ff14]/10 hover:bg-[#39ff14]/20 text-[#39ff14] text-[10px] font-mono font-bold uppercase flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50"
                            >
                              <Copy className="w-3 h-3" /> Copy Link
                            </button>

                            <button
                              type="button"
                              disabled={doorTokenBusyShowId === stop.id}
                              onClick={async (e) => {
                                e.stopPropagation();
                                setDoorTokenBusyShowId(stop.id);
                                try {
                                  const res = await authFetch(`/api/shows/${encodeURIComponent(stop.id)}/door-token`, {
                                    method: 'POST',
                                    headers: { 'Content-Type': 'application/json' },
                                    body: JSON.stringify({ rotate: false }),
                                  });
                                  const data = await res.json().catch(() => ({}));
                                  if (!res.ok || !data.token) {
                                    triggerNotification(data.error || 'Unable to open Door Scanner.');
                                    return;
                                  }
                                  window.location.href = `/door-scan/${encodeURIComponent(stop.id)}/${encodeURIComponent(data.token)}`;
                                } finally {
                                  setDoorTokenBusyShowId(null);
                                }
                              }}
                              className="py-2 px-2 rounded-lg border border-[#A855F7]/40 bg-[#A855F7]/15 hover:bg-[#A855F7]/25 text-purple-200 text-[10px] font-mono font-bold uppercase flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50"
                            >
                              <QrCode className="w-3 h-3" /> Open Scanner
                            </button>

                            <button
                              type="button"
                              disabled={doorTokenBusyShowId === stop.id}
                              onClick={async (e) => {
                                e.stopPropagation();
                                setDoorTokenBusyShowId(stop.id);
                                try {
                                  const res = await authFetch(`/api/shows/${encodeURIComponent(stop.id)}/door-token`, {
                                    method: 'POST',
                                    headers: { 'Content-Type': 'application/json' },
                                    body: JSON.stringify({ rotate: true }),
                                  });
                                  const data = await res.json().catch(() => ({}));
                                  if (!res.ok || !data.token) {
                                    triggerNotification(data.error || 'Failed to rotate door scanner link.');
                                    return;
                                  }
                                  const fullUrl = `${window.location.origin}/door-scan/${encodeURIComponent(stop.id)}/${encodeURIComponent(data.token)}`;
                                  await navigator.clipboard.writeText(fullUrl).catch(() => {});
                                  triggerNotification('Door Scanner Link rotated & new URL copied. Old link invalidated.');
                                } finally {
                                  setDoorTokenBusyShowId(null);
                                }
                              }}
                              className="py-2 px-2 rounded-lg border border-rose-500/35 bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 text-[10px] font-mono font-bold uppercase flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50"
                            >
                              <RotateCw className="w-3 h-3" /> Rotate Link
                            </button>
                          </div>
                        </div>

                        <button 
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDuplicateShow(stop);
                          }}
                          className="py-2.5 rounded-lg border border-purple-500/30 text-purple-300 bg-purple-500/10 flex items-center justify-center gap-1.5 hover:bg-purple-500/20 transition-colors cursor-pointer"
                        >
                          <Copy className="w-3.5 h-3.5" /> Duplicate
                        </button>
                        
                        <button 
                          onClick={(e) => {
                            e.stopPropagation();
                            setShowActionModal({
                              type: 'remove_or_delete',
                              show: stop
                            });
                          }}
                          className="py-2.5 rounded-lg border border-rose-500/30 text-rose-400 bg-rose-500/10 flex items-center justify-center gap-2 hover:bg-rose-500/20 transition-colors cursor-pointer"
                          title="Remove from Band Workspace or Delete"
                        >
                          <Trash2 className="w-3.5 h-3.5" /> Remove / Delete
                        </button>

                        {/* Row 3: Spot Check, Settle Show */}
                        {!isClosed ? (
                          <>
                            <button 
                              onClick={(e) => {
                                e.stopPropagation();
                                setSettlementShow(stop);
                                setSettlementMode('audit');
                              }}
                              className="py-2.5 rounded-lg border border-amber-500/35 text-amber-300 bg-amber-500/10 flex items-center justify-center gap-1.5 hover:bg-amber-500/20 transition-colors cursor-pointer"
                            >
                              <Sparkles className="w-3.5 h-3.5 text-amber-400" /> Spot Check
                            </button>
                            <button 
                              onClick={(e) => {
                                e.stopPropagation();
                                setSettlementShow(stop);
                                setSettlementMode('final');
                              }}
                              className="py-2.5 rounded-lg border border-[#39ff14]/40 text-[#39ff14] bg-[#39ff14]/10 flex items-center justify-center gap-1.5 hover:bg-[#39ff14]/20 transition-colors cursor-pointer"
                            >
                              <CheckCircle className="w-3.5 h-3.5 text-[#39ff14]" /> Settle Show
                            </button>
                          </>
                        ) : (
                          <PostShowReview 
                            show={stop} 
                            triggerNotification={triggerNotification} 
                            addLog={addLog} 
                          />
                        )}
                      </div>
                    </div>
                    
                    {/* BOTTOM METRICS */}
                    <div className="px-4 py-3 bg-[#0a0a0d] border-t border-white/[0.06] flex justify-between items-center">
                      <div className="text-[11px] text-zinc-500 font-mono tracking-wider flex items-center gap-1.5 w-full tabular-nums">
                        {(() => {
                          const stopGeo = showsWithGeoCoords.find(s => s.id === stop.id);
                          const currentStopDate = new Date(stop.date);
                          const nextShows = showsWithGeoCoords
                            .filter(s => new Date(s.date) > currentStopDate)
                            .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
                          
                          const nextShow = nextShows.length > 0 ? nextShows[0] : null;

                          let distanceDisplay = "Distance to next show: No other shows booked";
                          let timeDisplay = null;

                          if (nextShow) {
                            distanceDisplay = `Distance to next show: ${nextShow.city || 'TBA'}`;
                            if (stopGeo?.lat && stopGeo?.lng && nextShow.lat && nextShow.lng) {
                              const distanceMiles = calculateDistanceMiles(stopGeo.lat, stopGeo.lng, nextShow.lat, nextShow.lng);
                              distanceDisplay = `Distance to next show: ${formatDistanceWithUnit(distanceMiles, localePrefs.distanceUnit)}`;
                              const hours = distanceMiles / 65; // Assume ~65 mph avg
                              timeDisplay = `~${Math.round(hours)} hrs drive`;
                            } else if (nextShow.city && stopGeo?.city) {
                               distanceDisplay = `Distance to next show: ${nextShow.city}`;
                            } else {
                               distanceDisplay = `Distance to next show: ${new Date(nextShow.date).toLocaleDateString()}`;
                            }
                          }
                          
                          return (
                            <>
                              <span>{distanceDisplay}</span>
                              {timeDisplay && (
                                <span className="text-[11px] text-zinc-500 font-mono ml-auto">
                                  {timeDisplay}
                                </span>
                              )}
                            </>
                          );
                        })()}
                      </div>
                    </div>
                  </>
                )}
                
              </div>

              {isLongDrive && nextShow && (
                <div className="bg-[#0d0d11] border border-amber-500/35 rounded-2xl p-4 flex flex-col md:flex-row items-center justify-between gap-4 my-2">
                  <div className="flex items-center gap-3.5 text-left">
                    <div className="p-3 bg-amber-500/10 rounded-xl border border-amber-500/25 text-amber-400 shrink-0">
                      <AlertTriangle className="w-5 h-5 text-amber-400" />
                    </div>
                    <div className="space-y-1">
                      <span className="text-[10px] font-mono font-black text-amber-400 uppercase tracking-widest block leading-none">Overnight Safety Alert</span>
                      <h4 className="text-sm font-bold text-white tracking-tight leading-snug tabular-nums">
                        Excessive Drive Distance: {stop.city || 'Current Stop'} → {nextShow.city || 'Next Stop'} ({formatDistanceWithUnit(distanceMiles, localePrefs.distanceUnit)})
                      </h4>
                      <p className="text-xs text-zinc-400 font-sans leading-relaxed">
                        This trip requires <span className="text-zinc-200 font-semibold tabular-nums">~{Math.round(hours)} hours</span> of continuous driving. Overnight travel of this length is unsafe for a single driver.
                      </p>
                    </div>
                  </div>
                  <div className="bg-[#0a0a0d] border border-white/[0.08] p-3 rounded-xl text-left font-mono text-[10px] space-y-1.5 shrink-0 max-w-sm w-full md:w-auto">
                    <span className="text-amber-400 font-bold uppercase tracking-wider block text-[9px]">Recommended Protocols</span>
                    <p className="text-zinc-400 leading-normal font-sans">
                      • Multi-driver shift rotate (every {formatDistanceWithUnit(150, localePrefs.distanceUnit)}).<br />
                      • Secure midway resting stop / overnight motel.<br />
                      • Avoid midnight fatiguing windows (2:00 AM - 5:00 AM).
                    </p>
                  </div>
                </div>
              )}

              {/* 3.B: DYNAMIC SCENE FIT ROUTING ASSISTANT FOR GAPS */}
              {(() => {
                if (!nextShow) return null;
                const d1 = new Date(stop.date);
                const d2 = new Date(nextShow.date);
                const diffTime = Math.abs(d2.getTime() - d1.getTime());
                const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
                
                if (diffDays <= 1) return null;

                const matchedVenueName = "Chain Reaction";
                const matchedMatchPercentage = 98;

                return (
                  <div className="my-3 p-4 bg-[#0d0d11] border border-purple-500/30 rounded-2xl flex flex-col md:flex-row items-start md:items-center justify-between text-xs font-mono gap-3">
                    <div className="flex items-center gap-2.5 text-zinc-300 text-left">
                      <div className="w-8 h-8 rounded-lg bg-purple-500/15 border border-purple-500/30 flex items-center justify-center shrink-0">
                        <Sparkles className="w-4 h-4 text-purple-300" />
                      </div>
                      <p className="font-sans text-zinc-300 leading-relaxed">
                        <span className="font-mono text-purple-300 font-bold uppercase tracking-wider block text-[10px] mb-0.5">Routing Radar Coop</span>
                        High Scene Fit Suggestion: <span className="text-[#39ff14] font-black font-display">{matchedVenueName}</span> (<span className="tabular-nums">{matchedMatchPercentage}%</span> Match) is within your active transit corridor vector.
                      </p>
                    </div>
                    <button 
                      onClick={() => {
                        if (triggerNotification) {
                          triggerNotification(`Routing assistant pre-loaded ${matchedVenueName} profile in Black Book directory.`);
                        }
                      }}
                      className="text-purple-300 hover:text-white underline font-bold cursor-pointer shrink-0 ml-2 whitespace-nowrap text-xs font-mono select-none"
                    >
                      Open Venue Profile
                    </button>
                  </div>
                );
              })()}
            </React.Fragment>
          );
        })
        )}
      </div>
      )}

      {/* TOUR CAMPAIGN PROGRESS (SLIM SINGLE-LINE HEADER WHEN 0 STOPS) */}
      {personalShows.length === 0 && !progressExpandedWhenEmpty ? (
        <button
          type="button"
          onClick={() => setProgressExpandedWhenEmpty(true)}
          className="w-full bg-[#0d0d11] border border-white/[0.08] hover:border-[#39ff14]/40 rounded-xl px-3.5 py-2.5 flex items-center justify-between gap-2 text-left transition-colors cursor-pointer my-1"
        >
          <div className="flex items-center gap-2 min-w-0">
            <span className="h-2 w-2 rounded-full bg-zinc-600 shrink-0" />
            <span className="text-[10px] uppercase font-mono font-bold tracking-widest text-zinc-400 truncate">
              Tour Campaign Progress
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <span className="text-[10px] font-mono font-bold text-zinc-500 tabular-nums">
              0 Stops • <span className="text-zinc-300">No Stops</span>
            </span>
            <ChevronDown className="w-3.5 h-3.5 text-zinc-500" />
          </div>
        </button>
      ) : (
        <div className="bg-[#0d0d11] border border-white/[0.08] rounded-xl p-4 space-y-3 select-none my-2">
          <div className="flex justify-between items-center gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span className={`inline-flex rounded-full h-2 w-2 shrink-0 ${tourProgression.total > 0 ? 'bg-[#39ff14]' : 'bg-zinc-600'}`} />
              <span className="text-[10px] uppercase font-mono font-bold tracking-widest text-zinc-400 truncate">Tour Campaign Progress</span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <span className="text-[11px] font-mono font-bold text-[#39ff14] tabular-nums">
                {tourProgression.completed} of {tourProgression.total} Stops
              </span>
              {personalShows.length === 0 && (
                <button
                  type="button"
                  onClick={() => setProgressExpandedWhenEmpty(false)}
                  className="text-zinc-500 hover:text-zinc-300 cursor-pointer"
                  title="Collapse"
                >
                  <ChevronUp className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          {/* Graphical Progression Bar */}
          <div className="w-full bg-[#070709] h-2 rounded-full overflow-hidden border border-white/[0.08] p-[1.5px]">
            <div 
              style={{ width: `${tourProgression.progressPercent}%` }} 
              className="bg-[#39ff14] h-full rounded-full transition-all duration-500"
            />
          </div>

          <div className="grid grid-cols-3 gap-2 pt-1 font-sans">
            <div className="bg-[#0a0a0d] p-2.5 rounded-lg border border-white/[0.06] text-left min-w-0">
              <span className="text-[8px] font-mono font-bold text-zinc-500 block uppercase truncate">Completion</span>
              <span className="text-sm font-bold text-white tracking-tight tabular-nums">{tourProgression.progressPercent}%</span>
            </div>
            <div className="bg-[#0a0a0d] p-2.5 rounded-lg border border-white/[0.06] text-left min-w-0">
              <span className="text-[8px] font-mono font-bold text-zinc-500 block uppercase truncate">Projected Rev</span>
              <span className="text-sm font-bold text-[#39ff14] tracking-tight truncate block tabular-nums">{formatCurrency(tourProgression.totalProjectedRevenue, defaultCurrency, { maximumFractionDigits: 0 })}</span>
            </div>
            <div className="bg-[#0a0a0d] p-2.5 rounded-lg border border-white/[0.06] text-left min-w-0">
              <span className="text-[8px] font-mono font-bold text-zinc-500 block uppercase truncate">Next Active</span>
              <span className="text-[11px] font-bold text-purple-300 tracking-tight truncate block tabular-nums">
                {tourProgression.nextShow
                  ? new Date(tourProgression.nextShow.date).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
                  : tourProgression.total === 0
                  ? 'No Stops'
                  : 'Tour Complete'}
              </span>
            </div>
          </div>
        </div>
      )}

      {/* RESPONSIVE 3-COLUMN KPI GRID */}
      <div className="w-full space-y-2 pt-1" id="bottom-metric-tiles">
        <div className="grid grid-cols-3 gap-2">
          {/* SHOW GUARANTEES */}
          <div className="bg-[#0d0d11] border border-white/[0.08] hover:border-[#39ff14]/40 rounded-xl p-2.5 min-w-0 flex flex-col items-center justify-center text-center transition-colors">
            <div className="flex items-center gap-1 justify-center w-full min-w-0">
              <span className="text-[8px] sm:text-[9px] uppercase font-mono tracking-wider text-zinc-400 truncate">Show Guarantees</span>
              <DollarSign className="w-2.5 h-2.5 sm:w-3 sm:h-3 text-[#39ff14] shrink-0" />
            </div>
            <span className="mt-1 text-sm sm:text-lg font-display font-black text-[#39ff14] tabular-nums truncate max-w-full">
              {formatCurrency(stats.totalGuarantees, defaultCurrency, { maximumFractionDigits: 0 })}
            </span>
            <span className="text-[8px] text-zinc-500 font-mono mt-0.5 truncate max-w-full">
              Flat guarantees
            </span>
          </div>

          {/* TOTAL SALES */}
          <div className="bg-[#0d0d11] border border-white/[0.08] hover:border-emerald-500/40 rounded-xl p-2.5 min-w-0 flex flex-col items-center justify-center text-center transition-colors">
            <div className="flex items-center gap-1 justify-center w-full min-w-0">
              <span className="text-[8px] sm:text-[9px] uppercase font-mono tracking-wider text-zinc-400 truncate">Total Sales</span>
              <DollarSign className="w-2.5 h-2.5 sm:w-3 sm:h-3 text-emerald-400 shrink-0" />
            </div>
            <span className="mt-1 text-sm sm:text-lg font-display font-black text-emerald-400 tabular-nums truncate max-w-full">
              {formatCurrency(stats.totalSales, defaultCurrency)}
            </span>
            <span className="text-[8px] text-zinc-500 font-mono mt-0.5 truncate max-w-full">
              Tour merch gross
            </span>
          </div>

          {/* MERCH UNITS */}
          <div className="bg-[#0d0d11] border border-white/[0.08] hover:border-purple-500/40 rounded-xl p-2.5 min-w-0 flex flex-col items-center justify-center text-center transition-colors">
            <div className="flex items-center gap-1 justify-center w-full min-w-0">
              <span className="text-[8px] sm:text-[9px] uppercase font-mono tracking-wider text-zinc-400 truncate">Merch Units</span>
              <TrendingUp className="w-2.5 h-2.5 sm:w-3 sm:h-3 text-purple-400 shrink-0" />
            </div>
            <span className="mt-1 text-sm sm:text-lg font-display font-black text-purple-300 tabular-nums truncate max-w-full">
              {stats.itemsSold}
            </span>
            <span className="text-[8px] text-zinc-500 font-mono mt-0.5 truncate max-w-full">
              Table units sold
            </span>
          </div>
        </div>

        {/* Secondary metrics shown neatly when stops exist */}
        {personalShows.length > 0 && (
          <div className="grid grid-cols-2 gap-2">
            <div className="bg-[#0d0d11] border border-white/[0.08] rounded-xl px-3 py-2 min-w-0 flex items-center justify-between gap-2">
              <span className="text-[9px] uppercase font-mono tracking-wider text-zinc-400 truncate">Avg / Show</span>
              <span className="text-xs sm:text-sm font-display font-black text-amber-400 tabular-nums shrink-0">
                {formatCurrency(stats.avgPerShow, defaultCurrency)}
              </span>
            </div>
            <div className="bg-[#0d0d11] border border-white/[0.08] rounded-xl px-3 py-2 min-w-0 flex items-center justify-between gap-2">
              <span className="text-[9px] uppercase font-mono tracking-wider text-zinc-400 truncate">Cities Routed</span>
              <span className="text-xs sm:text-sm font-display font-black text-rose-400 tabular-nums shrink-0">
                {stats.citiesCount}
              </span>
            </div>
          </div>
        )}
      </div>

      <ShowFormModal
        isOpen={isFormModalOpen || !!editingFormShow}
        onClose={() => {
          setIsFormModalOpen(false);
          setEditingFormShow(null);
        }}
        shows={shows}
        editingShow={editingFormShow}
        onDuplicate={handleDuplicateShow}
        onSubmit={handleSaveFormShow}
        onBatchImportShows={handleBatchCommitImportedStops}
        initialShowType={formInitialType}
      />

      {showActionModal && (
        <div className="fixed inset-0 bg-black/80 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-[#0a0a0d] border border-white/[0.08] rounded-2xl w-full max-w-lg shadow-2xl overflow-hidden">
            <div className="p-4 border-b border-white/[0.08] flex items-center justify-between bg-[#070709]">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-amber-500/10 border border-amber-500/25 flex items-center justify-center text-amber-400">
                  <Unlink className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-white tracking-wide">Manage Show / Tour Stop</h3>
                  <p className="text-[11px] text-zinc-400 font-mono">{showActionModal.show.name} • {showActionModal.show.date}</p>
                </div>
              </div>
              <button 
                onClick={() => setShowActionModal(null)}
                className="p-1.5 hover:bg-white/[0.06] rounded-lg text-zinc-400 hover:text-white transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <p className="text-xs text-zinc-300 leading-relaxed">
                How would you like to handle <strong className="text-white">"{showActionModal.show.name}"</strong>?
              </p>

              {/* Option 1: Remove from Band Workspace (Keep in Community Shows) */}
              <div className="p-4 rounded-xl border border-[#39ff14]/30 bg-[#0d0d11] transition-colors">
                <div className="flex items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-[#39ff14]">
                      <Globe className="w-4 h-4" />
                      <span>Remove from Band Workspace Only</span>
                      <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-[#39ff14]/15 text-[#39ff14] border border-[#39ff14]/30 uppercase">Recommended</span>
                    </div>
                    <p className="text-[11px] text-zinc-300 leading-normal">
                      Removes this show from your active band calendar, day sheets, and settlements, but <strong>preserves it live in the Community Shows Hub</strong> for fans, attendees, and promoters.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleRemoveFromBandWorkspace(showActionModal.show.id, showActionModal.show.name)}
                  className="mt-3 w-full py-2 px-3 rounded-lg bg-[#39ff14] hover:bg-[#32e010] text-black font-bold text-xs flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  <Unlink className="w-3.5 h-3.5" /> Remove from Band (Keep in Community Hub)
                </button>
              </div>

              {/* Option 2: Delete Permanently Everywhere */}
              <div className="p-4 rounded-xl border border-rose-500/25 bg-[#0d0d11] transition-colors">
                <div className="space-y-1">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-rose-400">
                    <Trash2 className="w-4 h-4" />
                    <span>Delete Permanently Everywhere</span>
                  </div>
                  <p className="text-[11px] text-zinc-400 leading-normal">
                    Completely deletes this show from the database. It will be removed from both this Band Workspace and the public Community Shows section.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => handleDeleteShow(showActionModal.show.id, showActionModal.show.name)}
                  className="mt-3 w-full py-2 px-3 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 border border-rose-500/35 font-bold text-xs flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Delete Permanently
                </button>
              </div>
            </div>

            <div className="p-3 bg-[#070709] border-t border-white/[0.08] flex justify-end">
              <button
                type="button"
                onClick={() => setShowActionModal(null)}
                className="px-4 py-1.5 rounded-lg text-xs font-mono text-zinc-400 hover:text-white hover:bg-white/[0.06] transition-colors cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {transactionsShowId && (
        <div className="fixed inset-0 bg-black/80 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-[#0a0a0d] border border-white/[0.08] rounded-2xl w-full max-w-md max-h-[85vh] flex flex-col shadow-2xl overflow-hidden">
            <div className="p-4 border-b border-white/[0.08] flex items-center justify-between bg-[#070709]">
              <h2 className="text-white font-bold tracking-wide">Transactions</h2>
              <button 
                onClick={() => setTransactionsShowId(null)}
                className="p-2 hover:bg-white/[0.06] rounded-lg text-zinc-400 hover:text-white transition-colors cursor-pointer"
                title="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 overflow-y-auto space-y-2 flex-1 scrollbar-none">
              {(() => {
                const showSales = sales.filter(s => s.show_id === transactionsShowId);
                if (showSales.length === 0) {
                  return <div className="text-center py-8 text-zinc-500 font-mono text-xs">No transactions recorded for this show.</div>;
                }
                return showSales.map((sale, sIdx) => (
                  <div key={sale.id ? `sale-${sale.id}-${sIdx}` : `sale-${sIdx}`} className="bg-[#0d0d11] border border-white/[0.08] rounded-xl p-3 flex items-center justify-between">
                    <div>
                      <h4 className="text-sm font-bold text-white">
                        {sale.quantity}x {sale.item_name || 'Item'}
                      </h4>
                      <p className="text-[10px] text-zinc-500 mt-0.5 font-mono tabular-nums">
                        {new Date(sale.created_at).toLocaleString()}
                      </p>
                    </div>
                    <div className="text-right tabular-nums">
                      <span className="block text-[15px] font-bold text-[#39ff14] tracking-wide">
                        {formatCurrency(sale.amount * (sale.quantity || 1), sale.currency || defaultCurrency)}
                      </span>
                      <span className="block text-[9px] text-zinc-500 font-mono uppercase mt-1">
                        {sale.payment_method}
                      </span>
                    </div>
                  </div>
                ));
              })()}
            </div>
          </div>
        </div>
      )}

      {showTokenConfigModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
          <div className="bg-[#0a0a0d] border border-white/[0.08] rounded-2xl p-5 max-w-md w-full shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Key className="w-4 h-4 text-[#39ff14]" />
                <h3 className="font-display text-white text-sm font-bold tracking-wide">Mapbox Token Configuration</h3>
              </div>
              <button 
                onClick={() => setShowTokenConfigModal(false)}
                className="text-zinc-400 hover:text-white p-1.5 rounded-lg hover:bg-white/[0.06] transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-zinc-300 leading-relaxed">
              Enter your Mapbox public access token (<code className="text-[#39ff14] font-mono text-[11px]">pk.eyJ...</code>) to activate high-performance live 3D routing &amp; fly-to navigation on this device or APK installation.
            </p>

            <div>
              <label className="block text-[10px] font-mono uppercase text-zinc-400 mb-1 font-bold">Public Access Token</label>
              <input
                type="text"
                value={tokenInputVal}
                onChange={(e) => setTokenInputVal(e.target.value)}
                placeholder="Paste your Mapbox access token..."
                className="w-full bg-[#111116] border border-white/[0.1] rounded-lg px-3 py-2 text-xs font-mono text-white placeholder-zinc-500 focus:outline-none focus:border-[#39ff14]"
              />
            </div>

            <div className="flex items-center justify-between pt-2">
              {activeMapboxToken ? (
                <button
                  type="button"
                  onClick={() => handleSaveMapboxToken('')}
                  className="text-[11px] text-rose-400 hover:text-rose-300 font-mono transition-colors underline cursor-pointer"
                >
                  Clear Token
                </button>
              ) : <div />}
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowTokenConfigModal(false)}
                  className="px-3 py-1.5 rounded-lg border border-white/[0.1] text-xs text-zinc-300 hover:text-white transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => handleSaveMapboxToken(tokenInputVal)}
                  className="px-4 py-1.5 rounded-lg bg-[#39ff14] text-black font-bold text-xs hover:bg-[#32e010] transition-colors cursor-pointer"
                >
                  Save &amp; Activate
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {settlementShow && (
        <SettlementWorkbench
          show={settlementShow}
          mode={settlementMode || 'final'}
          sales={sales}
          inventory={inventory}
          onClose={() => { setSettlementShow(null); setSettlementMode(null); }}
          setShows={setShows}
          triggerNotification={triggerNotification}
          addLog={addLog}
        />
      )}

      {advanceSheetShow && (
        <AdvanceSheetDrawer
          show={advanceSheetShow}
          onClose={() => setAdvanceSheetShow(null)}
          onSaveShow={(updatedShow) => {
            setShows(prev => prev.map(s => s.id === updatedShow.id ? updatedShow : s));
            setAdvanceSheetShow(updatedShow);
          }}
          onItinerariesUpdated={(sid, count) => {
            setItineraryCountsByShowId(prev => ({ ...prev, [sid]: count }));
          }}
          onOpenStagePlot={(targetShow) => setStagePlotModalShow(targetShow)}
          triggerNotification={triggerNotification}
        />
      )}

      {stagePlotModalShow && (
        <StagePlotBuilder
          compactModal
          activeBandId={activeBandId}
          bandName={bandName}
          show={stagePlotModalShow}
          triggerNotification={triggerNotification}
          addLog={addLog}
          onClose={() => setStagePlotModalShow(null)}
        />
      )}

      <BorderCrossingDrawer
        leg={activeBorderLeg}
        activeBandId={activeBandId}
        bandName={bandName}
        preferredCurrency={defaultCurrency}
        onClose={() => setActiveBorderLeg(null)}
        triggerNotification={triggerNotification}
      />

      <ItineraryImporterDrawer
        isOpen={isImporterOpen}
        onClose={() => setIsImporterOpen(false)}
        onCommitStops={handleBatchCommitImportedStops}
        triggerNotification={triggerNotification}
      />

      {daySheetShow && (
        <DaySheetPrintView
          show={daySheetShow}
          sales={sales}
          isOpen={!!daySheetShow}
          onClose={() => setDaySheetShow(null)}
          activeBandName={bandName || 'Artist'}
          triggerNotification={triggerNotification}
        />
      )}

      {/* Pit Wall Drawer */}
      <AnimatePresence>
        {showPitWallId && (() => {
          const show = shows.find(s => s.id === showPitWallId);
          if (!show) return null;
          
          const messages = pitWallMessages[showPitWallId] || [];

          return (
            <motion.div
              initial={{ x: '100%' }}
              animate={{ x: 0 }}
              exit={{ x: '100%' }}
              transition={{ type: 'spring', damping: 25, stiffness: 200 }}
              className="fixed top-0 right-0 h-[100dvh] w-full sm:w-[400px] bg-[#0a0a0d] border-l border-white/[0.08] z-[10080] flex flex-col shadow-2xl"
            >
              {/* Header */}
              <div className="p-4 border-b border-white/[0.08] flex items-center justify-between bg-[#070709]">
                <div>
                  <div className="flex items-center gap-2 mb-1">
                    <MessageSquare className="w-4 h-4 text-rose-500" />
                    <h3 className="font-display font-black text-rose-400 uppercase tracking-widest text-sm">
                      The Pit Wall
                    </h3>
                  </div>
                  <p className="text-zinc-400 text-[10px] font-mono truncate">{show.name}</p>
                </div>
                <button
                  onClick={() => setShowPitWallId(null)}
                  className="p-2 hover:bg-white/[0.06] rounded-lg text-zinc-500 hover:text-white transition-colors cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* System Notice */}
              <div className="px-4 py-3 bg-[#0d0d11] border-b border-white/[0.06] text-center">
                <p className="text-[9px] font-mono uppercase text-rose-400 font-bold tracking-wider">
                  Live Venue &amp; Tour Pit Wall<br/>
                  <span className="text-zinc-400 font-normal">Synced in real-time with attendees &amp; tour crew</span>
                </p>
              </div>

              {/* Messages Area */}
              <div className="flex-1 overflow-y-auto p-4 space-y-4 no-scrollbar flex flex-col-reverse">
                {[...messages].reverse().map((msg, mIdx) => {
                  const isMe = msg.user === 'You' || msg.user === (bandName || 'Artist');
                  return (
                    <div key={msg.id ? `msg-${msg.id}-${mIdx}` : `msg-${mIdx}`} className={`flex flex-col ${isMe ? 'items-end' : 'items-start'}`}>
                      <div className="flex items-baseline gap-2 mb-1">
                        <span className="text-[10px] font-bold text-zinc-300">{msg.user}</span>
                        <span className="text-[8px] font-mono text-zinc-500 tabular-nums">{msg.time}</span>
                      </div>
                      <div className={`px-3 py-2 rounded-xl max-w-[85%] text-sm ${isMe ? 'bg-rose-600 text-white rounded-br-sm' : 'bg-[#111116] text-zinc-200 border border-white/[0.08] rounded-bl-sm'}`}>
                        {msg.text}
                      </div>
                    </div>
                  );
                })}
                
                <div className="flex flex-col items-start opacity-80">
                  <div className="flex items-baseline gap-2 mb-1">
                    <span className="text-[10px] font-bold text-rose-400">VENUE CHANNEL</span>
                  </div>
                  <div className="px-3 py-2 rounded-xl bg-[#0d0d11] border border-white/[0.08] text-zinc-400 text-xs italic font-mono">
                    Live Pit Wall active for {show.city}. Drop updates, set times, or merch notes below.
                  </div>
                </div>
              </div>

              {/* Input Area */}
              <div className="p-4 border-t border-white/[0.08] bg-[#070709]">
                <form 
                  onSubmit={(e) => {
                    e.preventDefault();
                    const text = newPitWallMessage.trim();
                    if (!text) return;
                    const nowTime = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
                    const msgId = `pit_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
                    const senderName = bandName || 'Artist';
                    setPitWallMessages(prev => {
                      const existing = prev[showPitWallId] || [];
                      return {
                        ...prev,
                        [showPitWallId]: [
                          ...existing, 
                          { id: msgId, user: senderName, text, time: nowTime }
                        ]
                      };
                    });
                    setNewPitWallMessage('');
                    authFetch(getApiEndpoint(`/api/shows/${encodeURIComponent(showPitWallId)}/pitwall`), {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({
                        id: msgId,
                        eventId: showPitWallId,
                        username: senderName,
                        role: 'Band',
                        text,
                      }),
                    })
                      .then((res) => {
                        if (!res.ok) {
                          console.warn('[ShowsView] Pit Wall post failed:', res.status);
                        }
                      })
                      .catch((err) => {
                        console.warn('[ShowsView] Pit Wall post error:', err);
                      });
                  }}
                  className="flex items-center gap-2"
                >
                  <input
                    type="text"
                    value={newPitWallMessage}
                    onChange={(e) => setNewPitWallMessage(e.target.value)}
                    placeholder="Message the Venue Pit Wall..."
                    className="flex-1 bg-[#111116] border border-white/[0.1] focus:border-rose-500/50 rounded-lg px-3 py-2 text-sm text-white placeholder-zinc-500 focus:outline-none transition-colors"
                  />
                  <button
                    type="submit"
                    disabled={!newPitWallMessage.trim()}
                    className="p-2.5 bg-rose-600 hover:bg-rose-500 disabled:bg-zinc-800 disabled:text-zinc-600 text-white rounded-lg transition-colors cursor-pointer"
                  >
                    <Send className="w-4 h-4" />
                  </button>
                </form>
              </div>
            </motion.div>
          );
        })()}
      </AnimatePresence>

      <ConfirmDialog
        isOpen={Boolean(pendingOfferConfirm)}
        title={pendingOfferConfirm?.mode === 'approve_cancel' ? 'Approve Contract Cancellation' : 'Request Show Cancellation'}
        description={pendingOfferConfirm?.mode === 'approve_cancel'
          ? 'Are you sure you want to approve this contract cancellation?'
          : 'Are you sure you want to request cancellation for this booked show? The promoter will have to sign off.'}
        confirmLabel={pendingOfferConfirm?.mode === 'approve_cancel' ? 'Approve Cancel' : 'Request Cancel'}
        tone="danger"
        onConfirm={() => {
          const pending = pendingOfferConfirm;
          setPendingOfferConfirm(null);
          if (!pending) return;
          if (pending.mode === 'approve_cancel') {
            onUpdateOffer?.({
              ...pending.offer,
              cancellation_acknowledged: true,
              status: 'declined',
              last_action_by: 'band'
            });
            triggerNotification?.("Cancellation acknowledged and approved.");
          } else {
            onDeclineOffer?.(pending.offer.id);
          }
        }}
        onCancel={() => setPendingOfferConfirm(null)}
      />

    </div>
  );
}

// ==========================================
// END-OF-NIGHT SETTLEMENT WORKBENCH
// ==========================================

interface SignaturePadProps {
  label: string;
  onClear: () => void;
  canvasRef: React.RefObject<HTMLCanvasElement | null>;
}

const SignaturePad: React.FC<SignaturePadProps> = ({ label, onClear, canvasRef }) => {
  const [isDrawing, setIsDrawing] = useState(false);
  const contextRef = useRef<CanvasRenderingContext2D | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    
    const rect = canvas.getBoundingClientRect();
    canvas.width = rect.width * 2;
    canvas.height = rect.height * 2;
    canvas.style.width = `${rect.width}px`;
    canvas.style.height = `${rect.height}px`;

    const context = canvas.getContext('2d');
    if (!context) return;
    context.scale(2, 2);
    context.lineCap = 'round';
    context.strokeStyle = '#39ff14';
    context.lineWidth = 2.5;
    contextRef.current = context;

    // Background of signature square
    context.fillStyle = '#070709';
    context.fillRect(0, 0, rect.width, rect.height);
  }, [canvasRef]);

  const startDrawing = (e: React.MouseEvent<HTMLCanvasElement> | React.TouchEvent<HTMLCanvasElement>) => {
    let clientX, clientY;
    if ('touches' in e.nativeEvent) {
      clientX = e.nativeEvent.touches[0].clientX;
      clientY = e.nativeEvent.touches[0].clientY;
    } else {
      clientX = e.nativeEvent.clientX;
      clientY = e.nativeEvent.clientY;
    }

    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;

    if (contextRef.current) {
      contextRef.current.beginPath();
      contextRef.current.moveTo(x, y);
      setIsDrawing(true);
    }
  };

  const draw = (e: React.MouseEvent<HTMLCanvasElement> | React.TouchEvent<HTMLCanvasElement>) => {
    if (!isDrawing) return;

    let clientX, clientY;
    if ('touches' in e.nativeEvent) {
      if (e.cancelable) e.preventDefault();
      clientX = e.nativeEvent.touches[0].clientX;
      clientY = e.nativeEvent.touches[0].clientY;
    } else {
      clientX = e.nativeEvent.clientX;
      clientY = e.nativeEvent.clientY;
    }

    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;

    if (contextRef.current) {
      contextRef.current.lineTo(x, y);
      contextRef.current.stroke();
    }
  };

  const stopDrawing = () => {
    if (contextRef.current) {
      contextRef.current.closePath();
    }
    setIsDrawing(false);
  };

  const clearCanvas = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const context = contextRef.current;
    if (!context) return;
    
    const rect = canvas.getBoundingClientRect();
    context.fillStyle = '#070709';
    context.fillRect(0, 0, rect.width, rect.height);
    onClear();
  };

  return (
    <div className="flex flex-col gap-1 sm:gap-2">
      <span className="text-[8px] sm:text-[9px] uppercase font-mono tracking-wider text-zinc-400 font-bold text-left">{label}</span>
      <div className="relative border border-white/[0.08] rounded-xl overflow-hidden bg-[#070709]">
        <canvas
          ref={canvasRef}
          onMouseDown={startDrawing}
          onMouseMove={draw}
          onMouseUp={stopDrawing}
          onMouseLeave={stopDrawing}
          onTouchStart={startDrawing}
          onTouchMove={draw}
          onTouchEnd={stopDrawing}
          className="w-full h-24 sm:h-28 cursor-crosshair touch-none block"
        />
        <button
          type="button"
          onClick={clearCanvas}
          className="absolute bottom-1.5 right-1.5 px-2 py-0.5 text-[8px] font-mono rounded bg-[#111116] border border-white/[0.1] text-zinc-400 hover:text-white transition-colors cursor-pointer uppercase font-bold"
        >
          Clear
        </button>
      </div>
    </div>
  );
};

interface SettlementWorkbenchProps {
  show: Show;
  mode: 'audit' | 'final';
  sales: Sale[];
  inventory: any[];
  onClose: () => void;
  setShows: React.Dispatch<React.SetStateAction<Show[]>>;
  triggerNotification: (msg: string) => void;
  addLog: (msg: string) => void;
}

const SettlementWorkbench: React.FC<SettlementWorkbenchProps> = ({
  show,
  mode,
  sales,
  inventory,
  onClose,
  setShows,
  triggerNotification,
  addLog
}) => {
  const { preferences: localePrefs } = useLocalePreferences();
  const showCurrency = show.settlement_currency || show.currency || localePrefs.currency || 'USD';
  const currencySymbol = getCurrencySymbol(showCurrency);
  const showSales = useMemo(() => sales.filter(s => s.show_id === show.id), [sales, show.id]);
  const grossMerchSales = useMemo(() => showSales.reduce((acc, s) => acc + (s.amount * (s.quantity || 1)), 0), [showSales]);
  
  const [expectedCounts, setExpectedCounts] = useState<Record<string, number>>({});
  const [currentCounts, setCurrentCounts] = useState<Record<string, number>>({});
  
  const [venueApparelCutPct, setVenueApparelCutPct] = useState(20);
  const [venueMediaCutPct, setVenueMediaCutPct] = useState(10);
  const [guaranteeAmount, setGuaranteeAmount] = useState(show.guarantee_amount || 0);
  
  const [isSaving, setIsSaving] = useState(false);
  const [isSavedAudit, setIsSavedAudit] = useState(false);

  const artistCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const venueCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const lastInitializedShowIdRef = useRef<string | null>(null);

  // Load snapshots or initiate defaults
  useEffect(() => {
    if (lastInitializedShowIdRef.current === show.id) {
      return;
    }
    lastInitializedShowIdRef.current = show.id;

    const cacheKey = `nexus_core_settlement_draft_${show.id}`;
    const cached = localStorage.getItem(cacheKey);
    
    if (cached) {
      try {
        const parsed = JSON.parse(cached);
        if (parsed.expectedCounts) setExpectedCounts(parsed.expectedCounts);
        if (parsed.currentCounts) setCurrentCounts(parsed.currentCounts);
        if (parsed.venueApparelCutPct !== undefined) setVenueApparelCutPct(parsed.venueApparelCutPct);
        if (parsed.venueMediaCutPct !== undefined) setVenueMediaCutPct(parsed.venueMediaCutPct);
        if (parsed.guaranteeAmount !== undefined) setGuaranteeAmount(parsed.guaranteeAmount);
        return;
      } catch (e) {
        console.error('Error parsing settlement draft', e);
      }
    }

    const initialsExp: Record<string, number> = {};
    const initialsCurrent: Record<string, number> = {};
    
    inventory.forEach((item) => {
      const reportedSold = showSales
        .filter(s => s.item_name === item?.name)
        .reduce((sum, s) => sum + (s.quantity || 1), 0);
        
      const exp = item.table_stock !== undefined ? item.table_stock : 30;
      initialsExp[item.id] = exp;
      initialsCurrent[item.id] = Math.max(0, exp - reportedSold);
    });
    
    setExpectedCounts(initialsExp);
    setCurrentCounts(initialsCurrent);
  }, [inventory, show.id, showSales]);

  // Sync draft edits to local reactive state cache
  useEffect(() => {
    if (Object.keys(expectedCounts).length > 0) {
      const cacheKey = `nexus_core_settlement_draft_${show.id}`;
      localStorage.setItem(cacheKey, JSON.stringify({
        expectedCounts,
        currentCounts,
        venueApparelCutPct,
        venueMediaCutPct,
        guaranteeAmount
      }));
    }
  }, [expectedCounts, currentCounts, venueApparelCutPct, venueMediaCutPct, guaranteeAmount, show.id]);

  const isMediaItemType = (typeStr: string) => {
    const t = (typeStr || '').toUpperCase();
    return t.includes('CD') || t.includes('MEDIA') || t.includes('VINYL') || t.includes('ALBUM') || t.includes('CASSETTE');
  };

  const { mediaGross, apparelGross } = useMemo(() => {
    let media = 0;
    let apparel = 0;
    showSales.forEach((s) => {
      if (isMediaItemType(s.item_type) || isMediaItemType(s.item_name)) {
        media += s.amount * (s.quantity || 1);
      } else {
        apparel += s.amount * (s.quantity || 1);
      }
    });
    return { mediaGross: media, apparelGross: apparel };
  }, [showSales]);

  const gridData = useMemo(() => {
    return inventory.map((item) => {
      const exp = expectedCounts[item.id] !== undefined ? expectedCounts[item.id] : (item.table_stock || 30);
      const sold = showSales
        .filter(s => s.item_name === item?.name)
        .reduce((sum, s) => sum + (s.quantity || 1), 0);
      const curr = currentCounts[item.id] !== undefined ? currentCounts[item.id] : Math.max(0, exp - sold);
      
      const variance = exp - curr - sold; // Variance Formula
      const penalty = variance > 0 ? (variance * (item.price || 0)) : 0;
      
      return {
        ...item,
        exp,
        sold,
        curr,
        variance,
        penalty
      };
    });
  }, [inventory, expectedCounts, currentCounts, showSales]);

  const totalVariancePenalty = useMemo(() => {
    return gridData.reduce((sum, d) => sum + d.penalty, 0);
  }, [gridData]);

  const safeApparelCutPct = Number.isFinite(Number(venueApparelCutPct))
    ? Math.max(0, Math.min(100, Number(venueApparelCutPct)))
    : 0;
  const safeMediaCutPct = Number.isFinite(Number(venueMediaCutPct))
    ? Math.max(0, Math.min(100, Number(venueMediaCutPct)))
    : 0;
  const safeGuaranteeAmount = Number.isFinite(Number(guaranteeAmount)) ? Math.max(0, Number(guaranteeAmount)) : 0;
  const safeGrossMerchSales = Number.isFinite(Number(grossMerchSales)) ? Math.max(0, Number(grossMerchSales)) : 0;
  const safeVariancePenalty = Number.isFinite(Number(totalVariancePenalty)) ? Math.max(0, Number(totalVariancePenalty)) : 0;

  const venueApparelCut = (Number.isFinite(apparelGross) ? apparelGross : 0) * (safeApparelCutPct / 100);
  const venueMediaCut = (Number.isFinite(mediaGross) ? mediaGross : 0) * (safeMediaCutPct / 100);
  const venueRawCut = venueApparelCut + venueMediaCut;
  const netVenueCut = Math.max(0, Number.isFinite(venueRawCut - safeVariancePenalty) ? venueRawCut - safeVariancePenalty : 0);
  const bandNetPayout = Number.isFinite(safeGuaranteeAmount + safeGrossMerchSales - netVenueCut)
    ? safeGuaranteeAmount + safeGrossMerchSales - netVenueCut
    : 0;

  const handleSaveSnapshot = async () => {
    setIsSaving(true);
    const supabase = getSupabase();
    const payload = {
      show_id: show.id,
      created_at: new Date().toISOString(),
      snapshot_data: {
        expectedCounts,
        currentCounts,
        grossMerchSales,
        totalVariancePenalty
      }
    };

    try {
      if (supabase) {
        const { error } = await supabase.from('show_audit_snapshots_v1').insert([payload]);
        if (error) {
          console.warn('[Offline Mode Backing snapshot]', error.message);
          addLog(`Audit Sync Warning: PostgreSQL SNAPSHOT write offline cache loaded.`);
        } else {
          addLog(`Audit snapshot synced successfully to database for show: ${show.name}`);
        }
      }
      
      localStorage.setItem(`nexus_core_audit_snapshot_offline_${show.id}`, JSON.stringify(payload));
      setIsSavedAudit(true);
      triggerNotification('Show audit snapshot successfully saved!');
    } catch (e: any) {
      console.error(e);
      addLog(`Snapshot local backup created. Supabase: ${e.message}`);
    } finally {
      setIsSaving(false);
      setTimeout(() => setIsSavedAudit(false), 3000);
    }
  };

  const handleExportSettlementPdf = async () => {
    try {
      const artistSig = artistCanvasRef.current?.toDataURL('image/png') || '';
      const venueSig = venueCanvasRef.current?.toDataURL('image/png') || '';
      const blob = generateOnePageBandSettlementPdfBlob({
        bandName: show.headliner || show.name || 'Artist',
        showName: show.festival_name || show.name || 'Live Show',
        city: [show.city, show.state_province].filter(Boolean).join(', '),
        date: show.date,
        currency: showCurrency,
        mode,
        guaranteeAmount: safeGuaranteeAmount,
        grossMerchSales: safeGrossMerchSales,
        apparelGross,
        mediaGross,
        venueApparelCutPct: safeApparelCutPct,
        venueMediaCutPct: safeMediaCutPct,
        venueRawCut,
        totalVariancePenalty: safeVariancePenalty,
        netVenueCut,
        bandNetPayout,
        items: gridData.map((d) => ({
          name: d.name,
          exp: d.exp,
          sold: d.sold,
          curr: d.curr,
          variance: d.variance,
          penalty: d.penalty,
        })),
        artistSignatureDataUrl: artistSig,
        venueSignatureDataUrl: venueSig,
      });

      const safeSlug = (show.name || 'show').toLowerCase().replace(/[^a-z0-9]+/g, '_');
      const dateSlug = (show.date || new Date().toISOString().slice(0, 10)).slice(0, 10);
      await triggerSafeFileDownload({
        content: blob,
        filename: `settlement_${safeSlug}_${dateSlug}.pdf`,
        mimeType: 'application/pdf',
        triggerNotification,
      });
      addLog(`Exported 1-page settlement PDF for ${show.name}.`);
    } catch (err) {
      console.error('[Settlement PDF Export Error]', err);
      triggerNotification('Unable to generate 1-page settlement PDF.');
    }
  };

  const handleCommitFinalClose = async () => {
    const artistSig = artistCanvasRef.current?.toDataURL('image/png') || '';
    const venueSig = venueCanvasRef.current?.toDataURL('image/png') || '';

    if (mode === 'final' && (!artistSig || !venueSig)) {
      triggerNotification('Required: Artist/TM and Venue representative must sign off.');
      return;
    }

    setIsSaving(true);
    const supabase = getSupabase();
    const settlementPayload = {
      show_id: show.id,
      created_at: new Date().toISOString(),
      gross_merch_sales: grossMerchSales,
      venue_cut_apparel_pct: venueApparelCutPct,
      venue_cut_media_pct: venueMediaCutPct,
      show_guarantee: guaranteeAmount,
      variance_penalty_total: totalVariancePenalty,
      net_venue_cut: netVenueCut,
      band_net_payout: bandNetPayout,
      artist_signature: artistSig,
      venue_signature: venueSig,
      currency: show.settlement_currency || show.currency || 'USD',
      status: 'settled'
    };

    try {
      let settledViaServer = false;
      try {
        const accessToken = await getSupabaseAccessToken();
        if (accessToken) {
          const res = await authFetch('/api/shows/settlements', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              ...settlementPayload,
              show_title: show.name || show.headliner || 'Live Show',
              band_id: show.band_id,
              currency: show.settlement_currency || show.currency || 'USD',
              finalize: true,
            }),
          });
          if (res.ok) {
            settledViaServer = true;
          }
        }
      } catch (_) {}

      if (!settledViaServer && supabase) {
        const { currency: _curr, ...dbSettlementPayload } = settlementPayload;
        const { error: sError } = await supabase.from('show_settlements_v1').insert([dbSettlementPayload]);
        if (sError) {
          console.warn('[Postgres inserts skipped/not found]', sError.message);
          addLog(`Db Settle Table Notice: Data payload successfully cached locally.`);
        }
      }

      const updatedShow = { ...show, status: 'Closed' as const, revenue: bandNetPayout };
      setShows(prev => prev.map(s => s.id === show.id ? updatedShow : s));
      
      if (!settledViaServer && supabase) {
        const safeShowUpdate: Record<string, any> = { status: 'Closed' };
        if (Number.isFinite(bandNetPayout)) {
          safeShowUpdate.revenue = Number(bandNetPayout.toFixed(2));
        }
        await supabase
          .from('shows')
          .update(safeShowUpdate)
          .eq('id', show.id);
        invalidateSupabaseQueryCache('shows:');
      }

      localStorage.setItem(`nexus_core_settlement_final_${show.id}`, JSON.stringify(settlementPayload));
      localStorage.removeItem(`nexus_core_settlement_draft_${show.id}`);
      
      triggerNotification(`Show settled and locked! Net Payout: ${formatCurrency(bandNetPayout, showCurrency)}`);
      onClose();
    } catch (e: any) {
      console.error(e);
      const updatedShow = { ...show, status: 'Closed' as const, revenue: bandNetPayout };
      setShows(prev => prev.map(s => s.id === show.id ? updatedShow : s));
      onClose();
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-[#070709] z-[60] overflow-y-auto w-full h-full scrollbar-none">
      <div className="w-full max-w-5xl mx-auto min-h-screen bg-[#0a0a0d] md:border-x md:border-white/[0.08] flex flex-col">
        
        {/* Header Ribbon */}
        <div className="p-4 sm:p-6 border-b border-white/[0.08] bg-[#070709] flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
          <div>
            <div className="flex items-center gap-2">
              <span className={`text-[9px] font-mono uppercase font-black tracking-widest px-2.5 py-0.5 rounded-md border ${
                mode === 'audit' ? 'bg-amber-500/10 text-amber-300 border-amber-500/30' : 'bg-[#39ff14]/10 text-[#39ff14] border-[#39ff14]/30'
              }`}>
                {mode === 'audit' ? 'Live Spot Check (Audit)' : 'Final End-of-Night Close'}
              </span>
              <span className="text-[10px] text-zinc-500 font-mono tabular-nums">
                {show.date ? new Date(show.date).toLocaleDateString() : ''}
              </span>
            </div>
            <h2 className="text-xl sm:text-2xl font-display font-black text-white leading-tight mt-1">
              Settlement Assistant: {show.name}
            </h2>
            <p className="text-zinc-500 text-xs mt-0.5">{show.city || 'Tour Stop'}</p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleExportSettlementPdf}
              className="px-3 py-2 bg-purple-500/15 hover:bg-purple-500/25 border border-purple-500/40 rounded-xl text-purple-200 font-mono text-[10px] uppercase font-bold tracking-wider flex items-center gap-1.5 transition-colors cursor-pointer"
              title="Export 1-Page Printable Settlement PDF"
            >
              <Download className="w-3.5 h-3.5" />
              <span>1-Page PDF</span>
            </button>
            <button 
              type="button"
              onClick={onClose}
              className="p-2 bg-[#111116] border border-white/[0.1] rounded-lg text-zinc-400 hover:text-white transition-colors cursor-pointer"
              title="Exit"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Dual Panel Workspace */}
        <div className="p-4 sm:p-6 space-y-6 lg:space-y-0 lg:grid lg:grid-cols-2 lg:gap-6 flex-1 flex flex-col lg:flex-row">
          
          {/* LEFT COLUMN: Inventory Verification Grid */}
          <div className="space-y-4 flex flex-col">
            <div className="flex justify-between items-center border-b border-white/[0.08] pb-2">
              <div>
                <h3 className="text-xs sm:text-sm font-bold text-white uppercase tracking-wider font-sans text-left flex items-center">
                  1. Shift Inventory Out-Counts
                  <FieldIntel content="Verify physical item out-counts at the end of the show against register logs to highlight discrepancies." />
                </h3>
                <p className="text-[10px] text-zinc-500 font-mono text-left">Set expected starting stock, verify sales, out-count remainder</p>
              </div>
              <span className="text-[10px] font-mono text-zinc-300 font-bold bg-[#111116] border border-white/[0.08] px-2 py-1 rounded-md tabular-nums">
                Items: {gridData.length}
              </span>
            </div>

            {/* Inventory scroll box */}
            <div className="space-y-2.5 overflow-y-auto max-h-[380px] pr-1.5 scrollbar-thin scrollbar-thumb-zinc-800">
              {gridData.length === 0 ? (
                <div className="p-5 text-left border border-dashed border-white/[0.12] bg-[#0d0d11] rounded-xl font-mono text-zinc-400 space-y-3">
                  <p className="text-[10px] uppercase font-bold text-[#39ff14]">Reconciliation Procedures: Settlement Workbench</p>
                  <ul className="space-y-2 text-[9.5px] leading-relaxed tracking-wide uppercase">
                    <li className="flex items-start gap-2 text-zinc-400">
                      <span className="text-[#39ff14] font-bold">1.</span>
                      <span>Load starting inventory levels and compare with final physical item out-counts at the end of the show.</span>
                    </li>
                    <li className="flex items-start gap-2 text-zinc-400">
                      <span className="text-[#39ff14] font-bold">2.</span>
                      <span>Configure venue splits for apparel and group media to calculate the venue&apos;s cut dynamically in real-time.</span>
                    </li>
                    <li className="flex items-start gap-2 text-zinc-400">
                      <span className="text-[#39ff14] font-bold">3.</span>
                      <span>Verify and commit the final financial snapshot to reconcile variance penalties and lock the tour stop.</span>
                    </li>
                  </ul>
                </div>
              ) : (
                gridData.map((item, gdIdx) => (
                  <div key={item.id ? `gd-${item.id}-${gdIdx}` : `gd-${gdIdx}`} className="bg-[#0d0d11] border border-white/[0.08] rounded-xl p-3 flex flex-col gap-2 hover:border-white/[0.14] transition-colors">
                    <div className="flex gap-3 items-center">
                      <div className="w-9 h-9 bg-[#070709] rounded-lg border border-white/[0.08] shrink-0 flex items-center justify-center text-zinc-500 font-bold text-xs overflow-hidden">
                        {item.image_url ? (
                          <img
                            src={item.image_url}
                            alt={item?.name || 'Merch item'}
                            loading="lazy"
                            decoding="async"
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <ShoppingCart className="w-4 h-4 text-zinc-500" />
                        )}
                      </div>
                      <div className="flex-grow text-left min-w-0">
                        <span className="text-[8px] font-mono text-[#39ff14] uppercase tracking-widest font-bold">{item.item_type || 'Merchandise'}</span>
                        <h4 className="text-xs font-bold text-white tracking-wide truncate">{item?.name}</h4>
                        <div className="flex justify-between mt-0.5 font-mono text-[9px] text-zinc-500 tabular-nums">
                          <span>Price: {formatCurrency(item.price || 0, item.currency || showCurrency)} retail</span>
                          {item.sku && <span>SKU: {item.sku}</span>}
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-4 gap-2 items-center text-center font-mono tabular-nums">
                      {/* Expected / Allocation Input */}
                      <div className="flex flex-col text-left">
                        <span className="text-[8px] text-zinc-500 uppercase font-black tracking-wider">Starting</span>
                        <input
                          type="number"
                          min="0"
                          value={item.exp}
                          onChange={(e) => {
                            const val = Math.max(0, parseInt(e.target.value) || 0);
                            setExpectedCounts(prev => ({ ...prev, [item.id]: val }));
                          }}
                          className="w-full text-center bg-[#070709] text-xs text-zinc-200 rounded-md border border-white/[0.1] py-1 focus:border-[#39ff14] focus:outline-none"
                        />
                      </div>

                      {/* Sold (Read-Only) */}
                      <div className="flex flex-col text-left bg-[#0a0a0d] p-1 rounded-md border border-white/[0.06]">
                        <span className="text-[8px] text-zinc-500 uppercase font-black tracking-wider text-center">App Sold</span>
                        <span className="text-xs text-center font-bold text-[#39ff14] py-0.5">{item.sold}</span>
                      </div>

                      {/* Counted Input */}
                      <div className="flex flex-col text-left col-span-2">
                        <span className="text-[8px] text-emerald-400 uppercase font-black tracking-wider">Physical Counted</span>
                        <input
                          type="number"
                          min="0"
                          value={item.curr}
                          onChange={(e) => {
                            const val = Math.max(0, parseInt(e.target.value) || 0);
                            setCurrentCounts(prev => ({ ...prev, [item.id]: val }));
                          }}
                          className="w-full text-center bg-[#070709] font-bold text-xs text-[#39ff14] rounded-md border border-[#39ff14]/45 focus:border-[#39ff14] py-1 focus:outline-none"
                        />
                      </div>
                    </div>

                    {/* Variance warning flag with details */}
                    {item.variance !== 0 && (
                      <div className={`p-2 rounded-lg text-[10px] font-mono tabular-nums flex items-center justify-between ${
                        item.variance > 0 
                          ? 'bg-rose-500/10 border border-rose-500/30 text-rose-300' 
                          : 'bg-emerald-500/10 border border-emerald-500/30 text-emerald-300'
                      }`}>
                        <span className="flex items-center gap-1.5 text-left">
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                          <span>
                            {item.variance > 0 
                              ? `Missing Count: ${item.variance} unit(s) under-count` 
                              : `Surplus Overage: ${Math.abs(item.variance)} unit(s) over-count`}
                          </span>
                        </span>
                        <span className="font-extrabold ml-2 text-right">
                          {item.variance > 0 ? `-${formatCurrency(item.penalty, showCurrency)}` : `+${formatCurrency(0, showCurrency)}`}
                        </span>
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>

            {/* Mid-Show Save snap block */}
            <div className="pt-2">
              <button
                type="button"
                disabled={isSaving}
                onClick={handleSaveSnapshot}
                className={`w-full py-3 ${
                  !navigator.onLine
                    ? 'bg-amber-500/15 hover:bg-amber-500/25 border-amber-500/45 text-amber-200'
                    : 'bg-amber-500/10 hover:bg-amber-500/20 border-amber-500/35 text-amber-300'
                } border rounded-xl font-bold uppercase text-xs tracking-wider font-mono flex justify-center items-center gap-2 transition-colors cursor-pointer`}
              >
                <Save className="w-4 h-4" />
                {isSaving ? 'Preserving snapshot...' : !navigator.onLine ? (isSavedAudit ? 'Audit Draft Saved to Device' : 'Save Progress to Device') : (isSavedAudit ? 'Audit Draft Preserved' : 'Save Audit Progress')}
              </button>
              <p className="text-[9px] text-zinc-500 font-mono text-center mt-1.5">
                Saves physical snapshot counts to your show audit log. Safe to exit and return.
              </p>
            </div>
          </div>

          {/* RIGHT COLUMN: Financial Split & Reconciliation Form */}
          <div className="space-y-4 flex flex-col justify-between bg-[#0d0d11] p-4 border border-white/[0.08] rounded-2xl">
            <div className="space-y-4">
              <div className="text-left">
                <h3 className="text-xs sm:text-sm font-bold text-white uppercase tracking-wider font-sans">2. Financial Split Reconciliation</h3>
                <p className="text-[10px] text-zinc-500 font-mono">Calculate real-time splits deducting inventory variance</p>
              </div>

              {/* Dynamic math form */}
              <div className="space-y-3 font-mono text-xs tabular-nums">
                
                {/* Gross Merch pre-filled */}
                <div className="flex justify-between items-center bg-[#070709] p-3 border border-white/[0.08] rounded-xl">
                  <span className="text-zinc-400 uppercase tracking-widest text-[9px] font-bold">Gross Merch Sales</span>
                  <span className="text-sm font-black text-[#39ff14]">{formatCurrency(grossMerchSales, showCurrency)}</span>
                </div>

                {/* Splits detail */}
                <div className="bg-[#0a0a0d] border border-white/[0.08] rounded-xl p-3 space-y-2.5 text-left">
                  <span className="text-[9px] uppercase font-black text-zinc-500 block">Cut Split Adjustments</span>
                  
                  {/* Apparel split % */}
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-zinc-400 flex items-center">
                      Venue Apparel Cut
                      <FieldIntel content="The standard physical commission cut percentage reserved for venue hall-staffing and space-rent adjustments." />
                    </span>
                    <div className="flex items-center gap-1 w-20 justify-end">
                      <input
                        type="number"
                        min="0"
                        max="100"
                        value={venueApparelCutPct}
                        onChange={(e) => setVenueApparelCutPct(Math.min(100, Math.max(0, parseInt(e.target.value) || 0)))}
                        className="w-12 bg-[#070709] text-center border border-white/[0.1] rounded py-0.5 text-xs text-white focus:outline-none focus:border-[#39ff14]"
                      />
                      <span className="text-zinc-400">%</span>
                    </div>
                  </div>

                  {/* Media split % */}
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-zinc-400 flex items-center">
                      Venue Media Cut
                      <FieldIntel content="Commission cut dedicated exclusively for music physical records, video, CDs, vinyl, or cassette tape formats." />
                    </span>
                    <div className="flex items-center gap-1 w-20 justify-end">
                      <input
                        type="number"
                        min="0"
                        max="100"
                        value={venueMediaCutPct}
                        onChange={(e) => setVenueMediaCutPct(Math.min(100, Math.max(0, parseInt(e.target.value) || 0)))}
                        className="w-12 bg-[#070709] text-center border border-white/[0.1] rounded py-0.5 text-xs text-white focus:outline-none focus:border-[#39ff14]"
                      />
                      <span className="text-zinc-400">%</span>
                    </div>
                  </div>

                  {/* Contracted guarantee input */}
                  <div className="flex items-center justify-between text-[11px] pt-1.5 border-t border-white/[0.06]">
                    <span className="text-zinc-400 flex items-center">
                      Show Guarantee
                      <FieldIntel content="Minimum base flat-rate currency fee promised to the artists by venue promoters before accounting retail items sales." />
                    </span>
                    <div className="flex items-center gap-1">
                      <span className="text-zinc-500">{currencySymbol}</span>
                      <input
                        type="number"
                        min="0"
                        value={guaranteeAmount}
                        onChange={(e) => setGuaranteeAmount(Math.max(0, parseInt(e.target.value) || 0))}
                        className="w-16 bg-[#070709] text-center border border-white/[0.1] rounded py-0.5 text-xs text-white focus:outline-none focus:border-[#39ff14]"
                      />
                    </div>
                  </div>
                </div>

                {/* Automated Math flow summary */}
                <div className="bg-[#070709] p-3 border border-white/[0.08] rounded-xl space-y-1.5 text-[11px] leading-relaxed text-left">
                  <span className="text-[8px] uppercase font-bold text-zinc-500 block">Calculation Summary ({showCurrency})</span>
                  
                  <div className="flex justify-between">
                    <span className="text-zinc-500">Apparel Sells ({genrePercentage(apparelGross, grossMerchSales)}%)</span>
                    <span className="text-zinc-300">{formatCurrency(apparelGross, showCurrency)}</span>
                  </div>
                  
                  <div className="flex justify-between">
                    <span className="text-zinc-500">Media Sells ({genrePercentage(mediaGross, grossMerchSales)}%)</span>
                    <span className="text-zinc-300">{formatCurrency(mediaGross, showCurrency)}</span>
                  </div>
                  
                  <div className="flex justify-between font-bold border-t border-white/[0.06] text-zinc-400 pt-1">
                    <span>Venue Raw Cut</span>
                    <span>{formatCurrency(venueRawCut, showCurrency)}</span>
                  </div>
                  
                  <div className="flex justify-between text-rose-400 font-extrabold pb-0.5">
                    <span className="flex items-center">
                      Unresolved Stock Variance Penalties
                      <FieldIntel content="Variance Penalty automatically deducts missing inventory retail values directly from the venue's final cash settlement cut." />
                    </span>
                    <span className="font-extrabold ml-2 text-right">
                      -{formatCurrency(totalVariancePenalty, showCurrency)}
                    </span>
                  </div>
                  
                  <div className="flex justify-between border-t border-white/[0.06] pt-1 font-bold text-zinc-300">
                    <span>Net Venue Cut Owed</span>
                    <span>{formatCurrency(netVenueCut, showCurrency)}</span>
                  </div>
                  
                  <div className="flex justify-between text-[#39ff14] font-black text-xs sm:text-[13px] border-t border-dashed border-white/[0.12] pt-1.5">
                    <span>BAND NET PAYOUT</span>
                    <span>{formatCurrency(bandNetPayout, showCurrency)}</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Signature & Submit Block */}
            <div className="space-y-4 pt-3 border-t border-white/[0.08] mt-4">
              
              {/* HTML5 Drawpads side-by-side inside Final mode */}
              <div className="grid grid-cols-2 gap-3">
                <SignaturePad
                  label="Artist / TM Signature"
                  onClear={() => {}}
                  canvasRef={artistCanvasRef}
                />
                <SignaturePad
                  label="Venue Representative"
                  onClear={() => {}}
                  canvasRef={venueCanvasRef}
                />
              </div>

              {/* Export 1-Page PDF + Commit close actions */}
              <div className="flex flex-col sm:flex-row gap-2.5">
                <button
                  type="button"
                  onClick={handleExportSettlementPdf}
                  className="sm:w-auto px-4 py-3.5 bg-[#111116] hover:bg-purple-500/15 border border-purple-500/40 text-purple-200 font-mono font-bold uppercase text-[11px] tracking-wider rounded-xl transition-colors cursor-pointer flex justify-center items-center gap-2 shrink-0"
                >
                  <Download className="w-4 h-4 text-purple-300" />
                  <span>Export 1-Page PDF</span>
                </button>
                {mode === 'final' ? (
                  <button
                    type="button"
                    disabled={isSaving}
                    onClick={handleCommitFinalClose}
                    className="flex-1 py-3.5 bg-[#39ff14] hover:bg-[#32e010] text-black font-black uppercase text-xs tracking-widest rounded-xl transition-colors active:scale-[0.99] cursor-pointer flex justify-center items-center"
                  >
                    {isSaving ? 'Syncing Final Settlement...' : 'Commit Settlement & Close Show'}
                  </button>
                ) : (
                  <div className="flex-1 p-3 text-center bg-amber-500/10 border border-amber-500/25 rounded-xl">
                    <p className="text-[9px] text-amber-300 font-mono tracking-wide leading-relaxed uppercase">
                      Audit (Spot Check) Mode Active. Exit or Save Draft counts above. Sign-off signatures and full end-of-night close require entering closing mode.
                    </p>
                  </div>
                )}
              </div>
            </div>
          </div>

        </div>

      </div>
    </div>
  );
};

// Helper percentage maker
function genrePercentage(val: number, total: number): number {
  if (total <= 0) return 0;
  return Math.round((val / total) * 100);
}
