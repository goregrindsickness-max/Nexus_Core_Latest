import React, { useState, useMemo, useEffect, useCallback } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { useShowsStore } from '../../../store/useShowsStore';
import {
  X,
  ArrowLeft,
  MapPin,
  Calendar,
  Ticket,
  Music,
  Navigation,
  Search,
  SlidersHorizontal,
  ExternalLink,
  ShieldCheck,
  Building,
  Clock,
  Sparkles,
  Map as MapIcon,
  List,
  Flame,
  Radio,
  Share2,
  DollarSign,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  Filter,
  Database,
  DownloadCloud,
  RefreshCw,
  CheckCircle2,
  History,
  Archive,
  Tag,
  Info,
  Layers,
  Award,
  Edit3,
  Trash2,
  MessageSquare,
  AlertTriangle
} from 'lucide-react';
import { getSupabase } from '../../../supabase';
import {
  RETIRED_CLEANUP_SHOW_ID_SET,
  COMMUNITY_SHOWS_SYNC_STATUS_EVENT,
  countPendingExtendedShows,
  flushLocalShowsToCloud,
  listPendingLocalShows,
  pruneSyncedLocalShowFlags,
} from '../../../services/communityShowSyncService';
import {
  deduplicateCommunityShowsCanonical,
  enrichRemoteShowsWithLocalMetadata,
  getShowsCapWarning,
  isPendingLocalShow,
} from '../../../utils/communityShowSourceUtils';
import { fetchCachedShowsList, getLastShowsLoadError, invalidateSupabaseQueryCache } from '../../../lib/supabaseQueryCache';
import {
  getEgressCircuitBreakerSnapshot,
  isCircuitBreakerOrQuotaError,
  isEgressCircuitBreakerActive,
  isSupabaseQuotaRestrictedError,
} from '../../../lib/egressCircuitBreaker';
import { isTransientUpstreamError } from '../../../services/offlineSyncService';
import { showsStore } from '../../../utils/indexedDB';
import { ExtremeMetalDiscoveryFeed } from '../../boxoffice/ExtremeMetalDiscoveryFeed';
import { NativeTicketsWallet } from '../../boxoffice/NativeTicketsWallet';
import { ShareEarnDashboard } from '../../boxoffice/ShareEarnDashboard';
import { StreetTeamHub } from '../../streetTeam/StreetTeamHub';
import { resolveLocationCoordinates } from '../../../lib/geoResolution';
import {
  isPastShowDate,
  formatShowDate,
  getExternalTicketUrl,
  getExternalTicketProviderName,
  getShowTicketTiers
} from '../../../utils/socialFeedUtils';
import {
  isShowEmbargoedOrDraft,
  getEffectiveShowEndDate,
  isShowPastOrEnded,
  formatShowDateRange,
  getSupportActsList,
  formatShowCityLabel,
  resolveCityCoords,
  calculateShowDistanceMiles,
} from '../../../utils/showDisplayUtils';
import {
  getCleanHeadlinerForShow,
  getCommunityShowDisplayTitle,
  getEffectiveFestivalName,
  isMultiDayFestivalShow,
} from '../../../utils/festivalDisplayHelpers';
import {
  areSameCanonicalStop,
  buildCanonicalDeletionKeys,
  deduplicateCanonicalShows,
  extractParentheticalFestivalName,
  isFestivalStopCandidate,
  isFestivalTitleLabel,
  isGenericTourLabel,
  isShowInCanonicalDeletedSet,
  isStandaloneSingleCityFestivalGroup,
  mergeCanonicalShowRecords,
  normalizeTourNameForGrouping,
  resolveCanonicalTourGroupMeta,
  sanitizeHeadlinerFormatting,
  selectPrimaryTourHeadliner,
} from '../../../utils/canonicalTourStopUtils';
import { tourPackageManager } from '../../../lib/tourPackageManager';
import { authFetch } from '../../../utils/apiConfig';
import {
  formatClockTime,
  formatCurrency,
  normalizeCurrencyCode,
  readStoredLocalePreferences,
} from '../../../utils/localePreferences';
import { resolveObsidianWorkspaceTheme } from '../../../utils/obsidianWorkspaceTheme';
import { compareShowsChronologically } from '../../../utils/showChronologicalSort';

export interface EventsDirectoryModalProps {
  isOpen: boolean;
  onClose: () => void;
  selectedMapEvent: any;
  setSelectedMapEvent: (evt: any) => void;
  selectedCityFilter: string;
  setSelectedCityFilter: (city: string) => void;
  mapFilterGenre: string;
  setMapFilterGenre: (genre: string) => void;
  userProfile: any;
  promoterProfile?: any;
  portalRole?: string;
  initialViewMode?: 'single' | 'festivals' | 'tours' | 'community_archives' | 'list' | 'map';
  triggerNotification?: (msg: string) => void;
  liveEvents?: any[];
  setLiveEvents?: React.Dispatch<React.SetStateAction<any[]>>;
  shows?: any[];
  setShows?: React.Dispatch<React.SetStateAction<any[]>>;
  onImportShowsFromTable?: () => Promise<void> | void;
  onOpenShowCreator?: () => void;
  onEditShow?: (showToEdit: any) => void;
  onDeleteShow?: (showOrId: any) => Promise<void> | void;
  onSelectEvent?: (evt: any) => void;
  onOpenEventPage?: (evt: any) => void;
}

/**
 * Determines whether a show was personally booked by the active promoter/user
 * vs being a community submitted show or DIY scene gig.
 */
export const checkIsPersonallyBooked = (show: any, userProfile?: any, promoterProfile?: any): boolean => {
  if (!show) return false;
  // If explicitly flagged as a community show, it was NOT personally booked
  if (show.is_community_submitted === true || show.is_community === true || show.source === 'community') {
    return false;
  }
  const uId = userProfile?.id;
  const pId = promoterProfile?.id;
  if (uId && (show.creator_id === uId || show.promoter_id === uId || show.user_id === uId)) {
    return true;
  }
  if (pId && (show.creator_id === pId || show.promoter_id === pId)) {
    return true;
  }
  if (show.is_promoter_show === true || show.booked_personally === true) {
    return true;
  }
  if (show.festival_name && String(show.festival_name).toLowerCase().includes('domination')) {
    return true;
  }
  return false;
};

/**
 * Checks whether a show is embargoed, private draft, or currently in confirmation
 * (e.g., Molested Divinity shows which are embargoed and unannounced).
 */
export const isEmbargoedShow = (show: any): boolean => {
  if (!show) return false;
  return isShowEmbargoedOrDraft(show, tourPackageManager.getAllTours());
};

// Obsidian 2.0 matte hairline card accent themes (preserves export contract without neon glow borders)
export const SHOW_BORDER_THEMES = [
  {
    name: 'cyan',
    border: 'border-white/[0.08] hover:border-white/[0.18]',
    selectedBorder: 'border-cyan-500/60 bg-[#111116]',
    glow: '',
    tagBg: 'text-cyan-300/90',
  },
  {
    name: 'fuchsia',
    border: 'border-white/[0.08] hover:border-white/[0.18]',
    selectedBorder: 'border-pink-500/60 bg-[#111116]',
    glow: '',
    tagBg: 'text-pink-300/90',
  },
  {
    name: 'lime',
    border: 'border-white/[0.08] hover:border-white/[0.18]',
    selectedBorder: 'border-emerald-500/60 bg-[#111116]',
    glow: '',
    tagBg: 'text-emerald-300/90',
  },
  {
    name: 'amber',
    border: 'border-white/[0.08] hover:border-white/[0.18]',
    selectedBorder: 'border-amber-500/60 bg-[#111116]',
    glow: '',
    tagBg: 'text-amber-300/90',
  },
  {
    name: 'rose',
    border: 'border-white/[0.08] hover:border-white/[0.18]',
    selectedBorder: 'border-rose-500/60 bg-[#111116]',
    glow: '',
    tagBg: 'text-rose-300/90',
  },
  {
    name: 'violet',
    border: 'border-white/[0.08] hover:border-white/[0.18]',
    selectedBorder: 'border-purple-500/60 bg-[#111116]',
    glow: '',
    tagBg: 'text-purple-300/90',
  },
  {
    name: 'emerald',
    border: 'border-white/[0.08] hover:border-white/[0.18]',
    selectedBorder: 'border-emerald-500/60 bg-[#111116]',
    glow: '',
    tagBg: 'text-emerald-300/90',
  },
  {
    name: 'orange',
    border: 'border-white/[0.08] hover:border-white/[0.18]',
    selectedBorder: 'border-orange-500/60 bg-[#111116]',
    glow: '',
    tagBg: 'text-orange-300/90',
  },
  {
    name: 'teal',
    border: 'border-white/[0.08] hover:border-white/[0.18]',
    selectedBorder: 'border-teal-500/60 bg-[#111116]',
    glow: '',
    tagBg: 'text-teal-300/90',
  },
  {
    name: 'indigo',
    border: 'border-white/[0.08] hover:border-white/[0.18]',
    selectedBorder: 'border-purple-500/60 bg-[#111116]',
    glow: '',
    tagBg: 'text-purple-300/90',
  },
];

export const getShowBorderTheme = (idOrIndex: string | number) => {
  let num = 0;
  if (typeof idOrIndex === 'number') {
    num = idOrIndex;
  } else if (typeof idOrIndex === 'string') {
    for (let i = 0; i < idOrIndex.length; i++) {
      num = (num * 31 + idOrIndex.charCodeAt(i)) % 10000;
    }
  }
  return SHOW_BORDER_THEMES[Math.abs(num) % SHOW_BORDER_THEMES.length];
};

/**
 * Normalizes any show table row into a standardized Event Directory gig object
 */
export const normalizeShowToEventDirectoryItem = (show: any, idx: number = 0, userProfile?: any, promoterProfile?: any) => {
  let extraNotes: any = {};
  if (show.additional_notes) {
    try {
      extraNotes = typeof show.additional_notes === 'string' ? JSON.parse(show.additional_notes) : show.additional_notes;
    } catch (_) {}
  }

  const isGeneric = (val?: any) => {
    if (!val || typeof val !== 'string') return true;
    const lower = val.trim().toLowerCase();
    return (
      !lower ||
      lower === 'tour show' ||
      lower === 'live show' ||
      lower === 'show' ||
      lower === 'gig' ||
      lower === 'live act' ||
      lower === 'underground show'
    );
  };

  const rawDate = show.rawDate || show.date || show.show_date;
  const resolvedEndDate = getEffectiveShowEndDate({ ...show, additional_notes: extraNotes });
  const resolvedFestivalCandidate = getEffectiveFestivalName({
    ...show,
    end_date: resolvedEndDate,
    additional_notes: extraNotes,
  });
  const isMultiDayFestival = isMultiDayFestivalShow({
    ...show,
    end_date: resolvedEndDate,
    festival_name: resolvedFestivalCandidate || show.festival_name,
    additional_notes: extraNotes,
  });

  const rawHeadliner =
    getCleanHeadlinerForShow({
      ...show,
      end_date: resolvedEndDate,
      festival_name: resolvedFestivalCandidate || show.festival_name,
      additional_notes: extraNotes,
    }) ||
    show.headliner ||
    extraNotes.headliner ||
    show.band_name ||
    extraNotes.band_name;
  const tourName =
    resolvedFestivalCandidate ||
    show.tour_name ||
    extraNotes.tour_name ||
    show.festival_name ||
    extraNotes.festival_name;

  const venue = (show.venue || show.venue_name || (show.name && !show.name.includes('Live') ? show.name : 'Underground Venue')).trim();

  let headliner = 'Live Act';
  if (!isGeneric(rawHeadliner)) {
    headliner = sanitizeHeadlinerFormatting(rawHeadliner, venue) || rawHeadliner.trim();
  } else if (!isGeneric(tourName)) {
    headliner = sanitizeHeadlinerFormatting(tourName, venue) || tourName.trim();
  } else if (!isGeneric(show.artist || show.artist_name)) {
    headliner = sanitizeHeadlinerFormatting(show.artist || show.artist_name, venue) || (show.artist || show.artist_name).trim();
  } else if (!isGeneric(show.name) && !show.name.toLowerCase().includes('at live venue')) {
    headliner = sanitizeHeadlinerFormatting(show.name, venue) || show.name.trim();
  } else if (!isGeneric(show.show_name)) {
    headliner = sanitizeHeadlinerFormatting(show.show_name, venue) || show.show_name.trim();
  } else {
    headliner = 'Live Act';
  }

  const resolvedTourName = !isGeneric(tourName) && tourName.trim().toLowerCase() !== headliner.toLowerCase() ? tourName.trim() : undefined;
  const festivalStopLabel = extractParentheticalFestivalName({ ...show, headliner, additional_notes: extraNotes });
  const isFestival = isMultiDayFestival || isFestivalStopCandidate({ ...show, headliner, venue, festival_name: resolvedFestivalCandidate || show.festival_name, additional_notes: extraNotes });
  const rawCity = show.city || 'Tour Stop';
  const rawState = show.state_province || '';
  const city = rawState ? `${rawCity}, ${rawState}` : rawCity;
  
  const isPersonallyBooked = checkIsPersonallyBooked(show, userProfile, promoterProfile);
  const isCommunityShow = !isPersonallyBooked || Boolean(show.is_community_submitted || show.is_community || show.source === 'community');

  // Format date display and calculate isPast accurately (respecting multi-day end_date)
  let dateDisplay = rawDate ? formatShowDateRange(String(rawDate), resolvedEndDate) || String(rawDate) : 'Upcoming';
  const isPast = isShowPastOrEnded({ ...show, rawDate, end_date: resolvedEndDate, additional_notes: extraNotes });

  const isArchived = isPast || Boolean(extraNotes?.archived);

  const doorsVal = show.doors_time;
  const timeDisplay = doorsVal
    ? (String(doorsVal).toLowerCase().includes('door') ? formatClockTime(String(doorsVal)) : `Doors ${formatClockTime(String(doorsVal))}`)
    : (show.set_time ? `Set ${formatClockTime(String(show.set_time))}` : (show.time ? formatClockTime(String(show.time)) : `Doors ${formatClockTime('19:30')}`));

  const normalizedTiers = getShowTicketTiers({ ...show, additional_notes: extraNotes });
  const showCurrency = normalizeCurrencyCode(show.currency || extraNotes?.currency || readStoredLocalePreferences().currency);

  let priceDisplay = show.price;
  if (!priceDisplay) {
    if (show.day_of_show_price && show.presale_price) {
      priceDisplay = `${formatCurrency(Number(show.presale_price) || 0, showCurrency)} / ${formatCurrency(Number(show.day_of_show_price) || 0, showCurrency)}`;
    } else if (show.presale_price) {
      const numPre = Number(show.presale_price);
      priceDisplay = Number.isFinite(numPre) ? formatCurrency(numPre, showCurrency) : String(show.presale_price);
    } else if (show.ticket_price) {
      priceDisplay = formatCurrency(Number(show.ticket_price) || 0, showCurrency);
    } else if (show.day_of_show_price) {
      const numDos = Number(show.day_of_show_price);
      priceDisplay = Number.isFinite(numDos) ? formatCurrency(numDos, showCurrency) : String(show.day_of_show_price);
    } else if (normalizedTiers.length > 0) {
      const minTier = Math.min(...normalizedTiers.map((t) => t.price));
      priceDisplay = normalizedTiers.length > 1 ? `From ${formatCurrency(minTier, showCurrency)}` : formatCurrency(minTier, showCurrency);
    } else if (show.external_ticket_url || show.ticket_url) {
      priceDisplay = 'External Tickets';
    } else if (show.guarantee_amount && show.guarantee_amount > 0) {
      priceDisplay = formatCurrency(Math.min(45, Math.max(15, Math.round(show.guarantee_amount / 100))), showCurrency);
    } else {
      priceDisplay = 'Door Admission';
    }
  }

  let supportList: string[] = getSupportActsList({ ...show, additional_notes: extraNotes });
  if (supportList.length === 0 && Array.isArray(show.guest_list) && show.guest_list.length > 0) {
    supportList = show.guest_list.slice(0, 3).map((g: any) => g.name || g.contact_name).filter(Boolean);
  }

  const ticketUrl = show.ticketUrl || show.ticket_url || show.external_ticket_url || '';
  const rawFlyerCandidate =
    show.flyerUrl ||
    show.flyer_url ||
    extraNotes.flyer_url ||
    extraNotes.flyerUrl ||
    show.image_url ||
    show.cover_url ||
    show.poster_url ||
    show.image ||
    show.thumbnail ||
    '';
  const isGenericStockFlyer = (url?: string) => {
    if (!url || typeof url !== 'string') return true;
    const trimmed = url.trim();
    if (!trimmed) return true;
    return (
      trimmed.includes('photo-1514525253161-7a46d19cd819') ||
      trimmed.includes('photo-1470225620780-dba8ba36b745') ||
      trimmed.includes('photo-1516450360452-9312f5e86fc7')
    );
  };
  const flyerUrl = isGenericStockFlyer(rawFlyerCandidate) ? '' : String(rawFlyerCandidate).trim();
  const genre = show.genre || (show.micro_genres && show.micro_genres.length > 0 ? show.micro_genres.join(' / ') : 'Extreme Metal / Touring Route');

  // Derive coordinates accurately
  let lat = show.venue_lat || show.lat;
  let lng = show.venue_lng || show.lng;
  if (!lat || !lng) {
    const geo = resolveLocationCoordinates({
      city: rawCity || show.city,
      state: show.state_province || show.state,
      venueName: venue,
      festivalName: show.festival_name,
      venueLat: show.venue_lat || show.lat,
      venueLng: show.venue_lng || show.lng,
      fallbackKey: `${rawCity || ''} ${venue || ''} ${show.id || idx}`,
      stopIndex: idx
    });
    lat = geo.lat;
    lng = geo.lng;
  }

  return {
    ...show,
    id: show.id || `show-table-${idx}`,
    title:
      isMultiDayFestival && resolvedFestivalCandidate
        ? resolvedFestivalCandidate
        : show.festival_name
        ? `${show.festival_name} (${venue})`
        : show.name?.includes('Live')
        ? show.name
        : `${headliner} at ${venue}`,
    headliner,
    venue,
    venue_name: venue,
    venue_address: show.venue_address,
    city,
    state_province: show.state_province,
    country: show.country,
    date: dateDisplay,
    rawDate: rawDate || show.date,
    ...(resolvedEndDate ? { end_date: resolvedEndDate, endDate: resolvedEndDate } : {}),
    isPast,
    isArchived,
    isPersonallyBooked,
    isCommunityShow,
    is_community_submitted: Boolean(show.is_community_submitted || isCommunityShow),
    tour_name: show.tour_name || resolvedFestivalCandidate || show.festival_name || resolvedTourName || extraNotes.tour_name || extraNotes.tour_title,
    festival_name: resolvedFestivalCandidate || show.festival_name || resolvedTourName || show.tour_name,
    isFestival,
    ...(festivalStopLabel ? { festivalStopLabel } : {}),
    time: timeDisplay,
    price: priceDisplay,
    presale_price: show.presale_price,
    day_of_show_price: show.day_of_show_price,
    ticket_tiers: normalizedTiers,
    genre,
    support: supportList,
    ticketUrl,
    external_ticket_url: show.external_ticket_url || extraNotes.external_ticket_url || ticketUrl,
    flyerUrl,
    verified: true,
    isFromShowsTable: true,
    source: 'shows_table',
    lat,
    lng,
    description: show.notes || show.description || `Official booked tour date at ${venue}. All advance sales, tour merchandise, and door entries active.`,
    ticketsAvailable: true,
    ticketStatus: 'active'
  };
};

const DEFAULT_CURATED_EVENTS: any[] = [];

export const EventsDirectoryModal: React.FC<EventsDirectoryModalProps> = ({
  isOpen,
  onClose,
  selectedMapEvent,
  setSelectedMapEvent,
  selectedCityFilter,
  setSelectedCityFilter,
  mapFilterGenre,
  setMapFilterGenre,
  userProfile,
  promoterProfile,
  portalRole,
  initialViewMode,
  triggerNotification,
  liveEvents,
  setLiveEvents,
  shows,
  setShows,
  onImportShowsFromTable,
  onOpenShowCreator,
  onEditShow,
  onDeleteShow,
  onSelectEvent,
  onOpenEventPage
}) => {
  const workspaceTheme = useMemo(
    () =>
      resolveObsidianWorkspaceTheme(
        portalRole || (promoterProfile ? 'promoter' : userProfile?.account_type),
        userProfile?.active_workspace
      ),
    [portalRole, promoterProfile, userProfile?.account_type, userProfile?.active_workspace]
  );

  // View mode toggle: Single Shows vs Festivals vs Upcoming Tours vs Extreme Metal Box Office vs My Tickets/Resale vs Share & Earn vs Archives
  const [viewMode, setViewMode] = useState<'single' | 'festivals' | 'tours' | 'community_archives' | 'extreme_discovery' | 'tickets_resale' | 'share_earn' | 'street_team'>(() => {
    if (initialViewMode === 'festivals') return 'festivals';
    if (initialViewMode === 'tours' || initialViewMode === 'map') return 'tours';
    if (initialViewMode === 'single' || initialViewMode === 'list') return 'single';
    if (initialViewMode === 'community_archives') return 'community_archives';
    return 'extreme_discovery';
  });
  // Community Archives 2-tab split: Single Shows vs Concluded Tours
  const [archiveSubTab, setArchiveSubTab] = useState<'single' | 'tours'>('single');
  const [mobileDetailOpen, setMobileDetailOpen] = useState(false);
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  const [expandedTourIds, setExpandedTourIds] = useState<Set<string>>(new Set());

  const toggleTourExpand = useCallback((tourId: string) => {
    setExpandedTourIds(prev => {
      const next = new Set(prev);
      if (next.has(tourId)) next.delete(tourId);
      else next.add(tourId);
      return next;
    });
  }, []);

  // Search & Filter States (Collapsed by default for maximum show list viewability)
  const [isFiltersExpanded, setIsFiltersExpanded] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [archiveSearchQuery, setArchiveSearchQuery] = useState('');
  const [archiveYearFilter, setArchiveYearFilter] = useState('all');
  const [dateFilter, setDateFilter] = useState<'all' | 'tonight' | 'tomorrow' | 'weekend' | 'upcoming' | 'archives'>('all');
  const [verifiedOnly, setVerifiedOnly] = useState(false);
  const [ticketOnly, setTicketOnly] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [showsLoadError, setShowsLoadError] = useState<string | null>(null);
  const [showsCapWarning, setShowsCapWarning] = useState<string | null>(null);
  const [pendingLocalCount, setPendingLocalCount] = useState<number>(() => countPendingExtendedShows());
  const [isSyncingPending, setIsSyncingPending] = useState(false);
  const [syncProgressText, setSyncProgressText] = useState<string | null>(null);
  const [localImportedShows, setLocalImportedShows] = useState<any[]>([]);

  // Calculate active filter count (excluding search query)
  const activeFilterCount = useMemo(() => {
    let count = 0;
    if (selectedCityFilter && selectedCityFilter.toLowerCase() !== 'all') count++;
    if (mapFilterGenre && mapFilterGenre.toLowerCase() !== 'all') count++;
    if (dateFilter && dateFilter !== 'all' && dateFilter !== 'archives') count++;
    if (verifiedOnly) count++;
    if (ticketOnly) count++;
    return count;
  }, [selectedCityFilter, mapFilterGenre, dateFilter, verifiedOnly, ticketOnly]);

  // RSVP Pit List State
  const [rsvpedShowIds, setRsvpedShowIds] = useState<Set<string>>(() => {
    try {
      const stored = localStorage.getItem('nexus_show_rsvps');
      return stored ? new Set(JSON.parse(stored)) : new Set();
    } catch {
      return new Set();
    }
  });

  const toggleShowRsvp = (showId: string, headliner?: string) => {
    setRsvpedShowIds(prev => {
      const next = new Set(prev);
      const isRsvped = next.has(showId);
      if (isRsvped) {
        next.delete(showId);
        triggerNotification?.(`Removed RSVP for ${headliner || 'show'}`);
      } else {
        next.add(showId);
        triggerNotification?.(`🔥 In Pit List! RSVP confirmed for ${headliner || 'show'}!`);
      }
      try {
        localStorage.setItem('nexus_show_rsvps', JSON.stringify(Array.from(next)));
      } catch (_) {}
      return next;
    });
  };

  // Google Calendar URL Generator
  const getGoogleCalendarUrl = (evt: any) => {
    if (!evt) return '#';
    const title = encodeURIComponent(evt.title || `${evt.headliner || 'Show'} Live`);
    const location = encodeURIComponent(`${evt.venue || ''}${evt.city ? `, ${evt.city}` : ''}`);
    const details = encodeURIComponent(evt.description || `Live show featuring ${evt.headliner}. ${evt.ticketUrl ? `Tickets: ${evt.ticketUrl}` : ''}`);
    
    let datePart = '';
    const rawDate = evt.rawDate || evt.show_date || evt.date;
    if (rawDate && /\d{4}-\d{2}-\d{2}/.test(String(rawDate))) {
      datePart = String(rawDate).split('T')[0].replace(/-/g, '');
    } else {
      const today = new Date().toISOString().split('T')[0].replace(/-/g, '');
      datePart = today;
    }
    const dates = `${datePart}T200000Z/${datePart}T230000Z`;
    return `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${title}&dates=${dates}&location=${location}&details=${details}`;
  };

  // AI Flyer Parser Modal State
  const [isAiFlyerModalOpen, setIsAiFlyerModalOpen] = useState(false);
  const [aiFlyerText, setAiFlyerText] = useState('');
  const [aiFlyerImage, setAiFlyerImage] = useState<string | null>(null);
  const [isAiParsing, setIsAiParsing] = useState(false);

  const handleParseFlyerWithAi = async () => {
    if (!aiFlyerText.trim() && !aiFlyerImage) {
      triggerNotification?.('⚠️ Please upload a flyer photo or paste show announcement text first.');
      return;
    }
    setIsAiParsing(true);
    try {
      const res = await authFetch('/api/parse-show-flyer', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64: aiFlyerImage,
          rawText: aiFlyerText
        })
      });
      const data = await res.json();
      if (data.success && data.data) {
        const parsed = data.data;
        triggerNotification?.(`✨ AI Flyer parsed! Extracted "${parsed.headliner || 'Show'}" at ${parsed.venue_name || 'Venue'}.`);
        setIsAiFlyerModalOpen(false);
        setAiFlyerText('');
        setAiFlyerImage(null);
        if (onOpenShowCreator) {
          onClose();
          onOpenShowCreator();
          window.dispatchEvent(new CustomEvent('nexus_prefill_show_creator', { detail: parsed }));
        }
      } else {
        triggerNotification?.(`⚠️ AI Parsing notice: ${data.error || 'Check input text'}`);
      }
    } catch (err: any) {
      triggerNotification?.(`❌ Error parsing flyer: ${err.message || err}`);
    } finally {
      setIsAiParsing(false);
    }
  };

  // Open Full Event Companion Page handler
  const handleOpenFullEventPage = (event: any, initialTab: 'info' | 'setlist' | 'chat' = 'info') => {
    if (!event) return;
    const enrichedEvent = { ...event, initialTab, openPitWall: initialTab === 'chat' };
    if (onOpenEventPage) {
      onOpenEventPage(enrichedEvent);
    }
    // Also dispatch custom window event for universal deep-linking across the app
    window.dispatchEvent(new CustomEvent('open-event-companion', { detail: enrichedEvent }));
    triggerNotification?.(
      initialTab === 'chat'
        ? `Opening live Venue Pit Wall: ${event.title || event.headliner || 'Show'}`
        : `Opening event page: ${event.title || event.headliner || 'Show'}`
    );
  };

  // Handler to permanently delete a show from Community Archives
  const handleDeleteArchiveShow = useCallback(async (evt: any, force: boolean = false) => {
    if (!evt) return;
    const showId = String(evt.id || '').trim();

    if (!force && deleteConfirmId !== showId) {
      setDeleteConfirmId(showId);
      triggerNotification?.(`Click "Confirm Delete" to permanently remove "${evt.headliner || evt.title || 'show'}"`);
      return;
    }

    setDeleteConfirmId(null);
    const showTitle = evt.headliner || evt.title || evt.name || 'this archived show';
    const deletionKeys = buildCanonicalDeletionKeys(evt);

    // 1. Delete from IndexedDB store
    try {
      if (showId) await showsStore.removeItem(showId);
    } catch (_) {}

    // 2. Persistent localStorage blacklists (strictly by ID and canonical date|city|venue stop key)
    try {
      const rawDel = localStorage.getItem('nexus_deleted_community_shows');
      const delList: string[] = rawDel ? JSON.parse(rawDel) : [];
      for (const k of deletionKeys) {
        if (!delList.includes(k)) delList.push(k);
      }
      localStorage.setItem('nexus_deleted_community_shows', JSON.stringify(delList));

      const rawPromDel = localStorage.getItem('nexus_promoter_deleted_shows');
      const promDelList: string[] = rawPromDel ? JSON.parse(rawPromDel) : [];
      for (const k of deletionKeys) {
        if (!promDelList.includes(k)) promDelList.push(k);
      }
      localStorage.setItem('nexus_promoter_deleted_shows', JSON.stringify(promDelList));
    } catch (_) {}

    // 3. Delete strictly this show ID from Supabase shows table (never wipe entire headliner)
    try {
      const sb = getSupabase();
      if (sb && showId) {
        await sb.from('shows').delete().eq('id', showId);
      }
    } catch (_) {}

    // 4. Remove only this exact stop from internal React state
    const isTargetStop = (s: any) =>
      (showId && String(s?.id || '') === String(showId)) ||
      areSameCanonicalStop(s, evt, { allowVenueHeadlinerFallback: false });

    setLocalImportedShows(prev => prev.filter(s => !isTargetStop(s)));

    if (setLiveEvents) {
      setLiveEvents((prev: any[]) => prev.filter((s: any) => !isTargetStop(s)));
    }
    if (setShows) {
      setShows((prev: any[]) => prev.filter((s: any) => !isTargetStop(s)));
    }

    // 5. Trigger prop handlers if passed
    if (onDeleteShow) {
      await onDeleteShow(evt);
    }

    if (selectedMapEvent?.id === showId) {
      setSelectedMapEvent(null);
      setMobileDetailOpen(false);
    }

    triggerNotification?.(`🗑️ Deleted "${showTitle}" from Community Archives.`);
  }, [deleteConfirmId, onDeleteShow, setLiveEvents, setShows, selectedMapEvent, setSelectedMapEvent, triggerNotification]);

  // Handler to edit a show in Community Archives
  const handleEditArchiveShow = useCallback((evt: any) => {
    if (!evt) return;
    if (onEditShow) {
      onEditShow(evt);
    } else if (onOpenShowCreator) {
      onOpenShowCreator();
    }
    triggerNotification?.(`Opening editor for "${evt.headliner || evt.title || 'Archive Show'}"`);
  }, [onEditShow, onOpenShowCreator, triggerNotification]);

  // Function to aggregate all shows directly from the database, indexedDB and props into the directory
  const handleImportShowsFromTable = useCallback(async (forceRefresh = false, notifyParent = false) => {
    setIsImporting(true);
    setShowsLoadError(null);
    let remoteError: string | null = null;
    try {
      const allExtractedShows: any[] = [];

      let dbShowsForPendingCheck: any[] = [];

      // 1. Fetch directly from authoritative Supabase `public.shows` table via shared cached query
      try {
        const client = getSupabase();
        if (!client) {
          remoteError = 'Supabase client unavailable.';
          console.error('[EventsDirectoryModal] Supabase client unavailable when loading shows.');
        } else if (isEgressCircuitBreakerActive()) {
          const snap = getEgressCircuitBreakerSnapshot();
          if (snap.trippedReason === 'quota') {
            remoteError = snap.bannerMessage;
          }
        } else {
          if (forceRefresh) {
            invalidateSupabaseQueryCache('shows:');
          }
          // public.shows is anon-readable; never block initial load behind auth session refresh
          const dbShows = await fetchCachedShowsList(client, { limit: 500, ascending: true });
          const lastErr = getLastShowsLoadError();
          if (lastErr) {
            if (isCircuitBreakerOrQuotaError(lastErr) || isTransientUpstreamError(lastErr)) {
              console.warn('[EventsDirectoryModal] Shows sync paused/temporarily unavailable:', lastErr);
              const snap = getEgressCircuitBreakerSnapshot();
              remoteError =
                isSupabaseQuotaRestrictedError(lastErr) || snap.trippedReason === 'quota'
                  ? snap.bannerMessage
                  : null;
            } else {
              remoteError = lastErr;
              console.error('[EventsDirectoryModal] Supabase shows query returned error:', lastErr);
            }
          }
          if (Array.isArray(dbShows) && dbShows.length > 0) {
            dbShowsForPendingCheck = dbShows;
            allExtractedShows.push(...dbShows);
            const capWarn = getShowsCapWarning(dbShows.length);
            setShowsCapWarning(capWarn);
            if (capWarn) {
              console.warn('[EventsDirectoryModal]', capWarn);
            }
          } else {
            setShowsCapWarning(null);
          }
        }
      } catch (err: any) {
        if (isCircuitBreakerOrQuotaError(err) || isTransientUpstreamError(err)) {
          console.warn('[EventsDirectoryModal] Shows sync paused/temporarily unavailable:', err);
          const snap = getEgressCircuitBreakerSnapshot();
          remoteError =
            isSupabaseQuotaRestrictedError(err) || snap.trippedReason === 'quota'
              ? snap.bannerMessage
              : null;
        } else {
          remoteError = err?.message || 'Unable to load shows from cloud.';
          console.error('[EventsDirectoryModal] Direct Supabase fetch for shows table failed:', err);
        }
      }

      // 2. Include confirmed props.shows (excluding un-synced `_pendingCloudSync: true` local drafts)
      if (shows && Array.isArray(shows) && shows.length > 0) {
        allExtractedShows.push(...shows.filter((s) => !isPendingLocalShow(s)));
      }

      // 3. Enrich matching authoritative rows with local extended metadata (e.g., locally attached flyers)
      //    WITHOUT appending un-synced device-local rows into public Community Shows counts.
      let extendedMap: Record<string, any> = {};
      try {
        const rawExt = localStorage.getItem('nexus_core_shows_extended');
        if (rawExt) {
          const parsedExt = JSON.parse(rawExt);
          if (parsedExt && typeof parsedExt === 'object') {
            extendedMap = parsedExt;
          }
        }
      } catch (_) {}

      const enrichedExtracted = enrichRemoteShowsWithLocalMetadata(allExtractedShows, extendedMap);

      // 4. Prune stale `_pendingCloudSync` flags for confirmed remote rows and track true unmatched drafts
      try {
        const pruned = await pruneSyncedLocalShowFlags(dbShowsForPendingCheck);
        setPendingLocalCount(pruned.remainingPendingCount);
      } catch {
        try {
          const { pendingToSync } = await listPendingLocalShows(dbShowsForPendingCheck);
          setPendingLocalCount(pendingToSync.length);
        } catch {
          setPendingLocalCount(countPendingExtendedShows());
        }
      }

      // 5. Deduplicate canonically by (date | city | venue | headliner) matching UniversalSocialFeed
      const normalizedCandidates: any[] = [];
      enrichedExtracted.forEach((s, idx) => {
        if (!s || isEmbargoedShow(s) || isPendingLocalShow(s)) return;
        const rawId = String(s.id || '').toLowerCase().trim();
        if (rawId && RETIRED_CLEANUP_SHOW_ID_SET.has(rawId)) return;
        normalizedCandidates.push(normalizeShowToEventDirectoryItem(s, idx));
      });
      const dedupedShows = deduplicateCommunityShowsCanonical(normalizedCandidates, {
        allowVenueHeadlinerFallback: true,
      });

      setLocalImportedShows(dedupedShows);

      // Only trigger parent re-fetch on explicit manual retry to prevent duplicate mount/revision fetches
      if (notifyParent && onImportShowsFromTable && !isEgressCircuitBreakerActive()) {
        await onImportShowsFromTable();
      }

      // Update parent liveEvents if setLiveEvents is available
      if (setLiveEvents && dedupedShows.length > 0) {
        setLiveEvents((prev: any[]) => {
          const currentList = Array.isArray(prev) ? prev.filter(e => !isEmbargoedShow(e)) : [];
          const existingSigs = new Set(
            currentList.map(e => String(e.id || '').toLowerCase().trim())
          );
          const toAdd = dedupedShows.filter(
            ds => !isEmbargoedShow(ds) && !existingSigs.has(String(ds.id).toLowerCase().trim())
          );
          return [...currentList, ...toAdd];
        });
      }
      if (remoteError) {
        setShowsLoadError(remoteError);
      }
    } catch (err: any) {
      console.error('[EventsDirectoryModal] Error aggregating shows table:', err);
      setShowsLoadError(err?.message || 'Unable to load community shows.');
    } finally {
      setIsImporting(false);
    }
  }, [shows, setLiveEvents, onImportShowsFromTable]);

  const showsRevision = useShowsStore((s) => s.showsRevision);

  // Auto-run show table import when modal opens, and re-sync when a user signs in or shows change
  useEffect(() => {
    if (!isOpen) return;
    handleImportShowsFromTable(showsRevision > 0);

    let lastUserId: string | null = null;
    const client = getSupabase();
    const authSub = client?.auth?.onAuthStateChange?.((event, session) => {
      if (event === 'SIGNED_IN') {
        const nextUserId = session?.user?.id || null;
        if (nextUserId && nextUserId !== lastUserId) {
          lastUserId = nextUserId;
          handleImportShowsFromTable(true);
        }
      }
    });

    const handleSyncStatus = (evt: Event) => {
      const detail = (evt as CustomEvent<{ pendingCount?: number }>)?.detail;
      if (typeof detail?.pendingCount === 'number' && Number.isFinite(detail.pendingCount)) {
        setPendingLocalCount(detail.pendingCount);
      } else {
        setPendingLocalCount(countPendingExtendedShows());
      }
    };
    window.addEventListener(COMMUNITY_SHOWS_SYNC_STATUS_EVENT, handleSyncStatus);

    return () => {
      window.removeEventListener(COMMUNITY_SHOWS_SYNC_STATUS_EVENT, handleSyncStatus);
      authSub?.data?.subscription?.unsubscribe?.();
    };
  }, [isOpen, handleImportShowsFromTable, showsRevision]);

  const handleManualFlushPendingShows = useCallback(async () => {
    if (isSyncingPending) return;
    setIsSyncingPending(true);
    setSyncProgressText('Preparing sync…');
    try {
      const res = await flushLocalShowsToCloud({
        force: true,
        onProgress: (info) => {
          if (info.message) {
            setSyncProgressText(info.message);
          } else if (info.total > 0) {
            setSyncProgressText(`Synced ${info.synced}/${info.total}…`);
          }
        },
      });
      setPendingLocalCount(res.remainingPendingCount);
      if (res.capWarning) {
        setShowsCapWarning(res.capWarning);
      }
      if (res.error) {
        triggerNotification?.(`Local sync incomplete: ${res.error}`);
      } else {
        triggerNotification?.(
          `Synced ${res.syncedCount} local show${res.syncedCount === 1 ? '' : 's'} to cloud (${res.skippedDuplicateCount} already in cloud).`
        );
      }
      if (res.syncedCount > 0 || res.skippedDuplicateCount > 0) {
        invalidateSupabaseQueryCache('shows:');
        await handleImportShowsFromTable(true, true);
      }
    } catch (err: any) {
      triggerNotification?.(`Local sync failed: ${err?.message || 'Unexpected error.'}`);
    } finally {
      setIsSyncingPending(false);
      setSyncProgressText(null);
    }
  }, [isSyncingPending, handleImportShowsFromTable, triggerNotification]);

  // Normalize incoming events combining database/props events, shows table items, and curated events
  const normalizedEvents = useMemo(() => {
    const rawList = (liveEvents && liveEvents.length > 0) ? liveEvents.filter(e => !isEmbargoedShow(e)) : [];
    
    // Merge liveEvents with localImportedShows, props.shows, and extended localStorage metadata
    // using canonical (date | city | venue + co-headliner fallback) deduplication
    const candidatesToMerge: any[] = [...rawList];

    const collectCandidate = (candidate: any) => {
      if (!candidate || isEmbargoedShow(candidate)) return;
      const candFlyer = candidate.flyerUrl || candidate.flyer_url || candidate.image_url || candidate.cover_url || candidate.image || candidate.thumbnail || '';
      const validCandFlyer =
        candFlyer &&
        !String(candFlyer).includes('photo-1514525253161-7a46d19cd819') &&
        !String(candFlyer).includes('photo-1470225620780-dba8ba36b745') &&
        !String(candFlyer).includes('photo-1516450360452-9312f5e86fc7')
          ? String(candFlyer).trim()
          : '';
      candidatesToMerge.push(
        validCandFlyer ? { ...candidate, flyerUrl: validCandFlyer, flyer_url: validCandFlyer } : candidate
      );
    };

    // Merge locally imported shows
    localImportedShows.forEach((showItem) => {
      collectCandidate(showItem);
    });

    // Merge confirmed props.shows (excluding un-synced `_pendingCloudSync: true` drafts)
    if (shows && Array.isArray(shows)) {
      shows.forEach((s, idx) => {
        if (isEmbargoedShow(s) || isPendingLocalShow(s)) return;
        const normalized = normalizeShowToEventDirectoryItem(s, idx, userProfile, promoterProfile);
        collectCandidate(normalized);
      });
    }

    // Add curated items not yet in list
    DEFAULT_CURATED_EVENTS.forEach(curated => {
      collectCandidate(curated);
    });

    // Enrich matching authoritative rows with local extended metadata (e.g., locally attached flyers)
    // WITHOUT inflating public counts with un-synced device-local rows.
    let extendedMapForMerge: Record<string, any> = {};
    try {
      const rawExt = localStorage.getItem('nexus_core_shows_extended');
      if (rawExt) {
        const parsedExt = JSON.parse(rawExt);
        if (parsedExt && typeof parsedExt === 'object') {
          extendedMapForMerge = parsedExt;
        }
      }
    } catch (_) {}

    const enrichedCandidates = enrichRemoteShowsWithLocalMetadata(
      candidatesToMerge.filter((c) => !isPendingLocalShow(c)),
      extendedMapForMerge
    );

    const combined = deduplicateCommunityShowsCanonical(enrichedCandidates, {
      allowVenueHeadlinerFallback: true,
    });

    // Load deleted show blacklist (matched strictly by ID or canonical stop:date|city|venue)
    let deletedSet = new Set<string>();
    try {
      const rawDel = localStorage.getItem('nexus_deleted_community_shows');
      if (rawDel) JSON.parse(rawDel).forEach((x: string) => deletedSet.add(String(x).toLowerCase().trim()));
      const rawPromDel = localStorage.getItem('nexus_promoter_deleted_shows');
      if (rawPromDel) JSON.parse(rawPromDel).forEach((x: string) => deletedSet.add(String(x).toLowerCase().trim()));
    } catch (_) {}

    const isDeleted = (evt: any) => {
      if (!evt) return true;
      const idStr = String(evt.id || '').toLowerCase().trim();
      if (idStr && RETIRED_CLEANUP_SHOW_ID_SET.has(idStr)) return true;
      return isShowInCanonicalDeletedSet(evt, deletedSet);
    };

    return combined
      .filter(evt => !isEmbargoedShow(evt) && !isDeleted(evt))
      .map((evt: any, idx: number) => {
      const isGeneric = (val?: any) => {
        if (!val || typeof val !== 'string') return true;
        const lower = val.trim().toLowerCase();
        return (
          !lower ||
          lower === 'tour show' ||
          lower === 'live show' ||
          lower === 'show' ||
          lower === 'gig' ||
          lower === 'live act' ||
          lower === 'underground show'
        );
      };

      const venue = evt.venue || evt.venue_name || 'Underground Venue';
      const rawHeadliner = evt.headliner || evt.band || evt.tour_name || evt.festival_name;
      let headliner = 'Live Act';
      if (!isGeneric(rawHeadliner)) {
        headliner = sanitizeHeadlinerFormatting(String(rawHeadliner), venue) || String(rawHeadliner).trim();
      } else if (!isGeneric(evt.tour_name)) {
        headliner = sanitizeHeadlinerFormatting(String(evt.tour_name), venue) || String(evt.tour_name).trim();
      } else if (!isGeneric(evt.name) && !String(evt.name).toLowerCase().includes('at live venue')) {
        headliner = sanitizeHeadlinerFormatting(String(evt.name), venue) || String(evt.name).trim();
      } else if (!isGeneric(evt.title)) {
        headliner = sanitizeHeadlinerFormatting(String(evt.title), venue) || String(evt.title).trim();
      } else {
        headliner = 'Live Act';
      }

      const city = formatShowCityLabel(evt) || evt.city || (evt.state_province ? `${evt.state_province}` : 'Location TBA');
      const date = evt.date || 'Upcoming';
      const rawTimeVal = evt.time || evt.doors_time;
      const time = rawTimeVal ? formatClockTime(String(rawTimeVal)) : `Doors ${formatClockTime('20:00')}`;
      const evtCurrency = normalizeCurrencyCode(evt.currency || readStoredLocalePreferences().currency);
      const price = evt.price || (evt.presale_price ? formatCurrency(Number(evt.presale_price) || 0, evtCurrency) : formatCurrency(25, evtCurrency));
      const genre = evt.genre || (evt.micro_genres && evt.micro_genres.length > 0 ? evt.micro_genres.join(' / ') : 'Extreme Metal / Underground');
      
      let supportList: string[] = [];
      if (Array.isArray(evt.support)) {
        supportList = evt.support;
      } else if (Array.isArray(evt.lineup)) {
        supportList = evt.lineup.map((l: any) => typeof l === 'string' ? l : (l.band || l.name)).filter(Boolean);
      } else if (typeof evt.support === 'string' && evt.support.trim()) {
        supportList = evt.support.split(',').map((s: string) => s.trim());
      }

      const ticketUrl = evt.ticketUrl || evt.ticket_url || evt.external_ticket_url || '';
      let extraNotesObj: any = {};
      if (typeof evt.additional_notes === 'string') {
        try { extraNotesObj = JSON.parse(evt.additional_notes); } catch (_) {}
      } else if (evt.additional_notes && typeof evt.additional_notes === 'object') {
        extraNotesObj = evt.additional_notes;
      }
      const rawFlyer =
        evt.flyerUrl ||
        evt.flyer_url ||
        extraNotesObj.flyer_url ||
        extraNotesObj.flyerUrl ||
        evt.image_url ||
        evt.cover_url ||
        evt.poster_url ||
        evt.image ||
        evt.thumbnail ||
        '';
      const flyerUrl =
        rawFlyer &&
        !String(rawFlyer).includes('photo-1514525253161-7a46d19cd819') &&
        !String(rawFlyer).includes('photo-1470225620780-dba8ba36b745') &&
        !String(rawFlyer).includes('photo-1516450360452-9312f5e86fc7')
          ? String(rawFlyer).trim()
          : '';
      const verified = Boolean(evt.verified || evt.is_community_submitted || evt.isFollowed || evt.isFromShowsTable || evt.source === 'shows_table');
      const isFromShowsTable = Boolean(evt.isFromShowsTable || evt.source === 'shows_table');
      const isPersonallyBooked = checkIsPersonallyBooked(evt, userProfile, promoterProfile);
      const isCommunityShow = !isPersonallyBooked || Boolean(evt.is_community_submitted || evt.is_community || evt.source === 'community');
      const rawDate = evt.rawDate || evt.show_date || (typeof evt.date === 'string' && /\d{4}-\d{1,2}-\d{1,2}/.test(evt.date) ? evt.date : undefined);
      const resolvedEndDate = getEffectiveShowEndDate({ ...evt, additional_notes: extraNotesObj });
      const computedIsPast = isShowPastOrEnded({ ...evt, rawDate, end_date: resolvedEndDate, additional_notes: extraNotesObj });
      const computedIsArchived = computedIsPast || Boolean(extraNotesObj?.archived || evt.isArchived);

      const resolvedCoords = resolveCityCoords({ ...evt, city });
      const festivalStopLabel =
        evt.festivalStopLabel ||
        extractParentheticalFestivalName({ ...evt, headliner, additional_notes: extraNotesObj });
      const isFestival = Boolean(
        evt.isFestival ||
          isMultiDayFestivalShow({ ...evt, headliner, end_date: resolvedEndDate, additional_notes: extraNotesObj }) ||
          isFestivalStopCandidate({ ...evt, headliner, venue, end_date: resolvedEndDate, additional_notes: extraNotesObj })
      );

      return {
        ...evt,
        id: evt.id || `event-${idx}`,
        title: evt.title || `${headliner} at ${venue}`,
        headliner,
        venue,
        city,
        date,
        ...(rawDate ? { rawDate } : {}),
        ...(resolvedEndDate ? { end_date: resolvedEndDate, endDate: resolvedEndDate } : {}),
        isPast: computedIsPast,
        isArchived: computedIsArchived,
        isFestival,
        ...(festivalStopLabel ? { festivalStopLabel } : {}),
        time,
        price,
        genre,
        support: supportList,
        ticketUrl,
        flyerUrl,
        verified,
        isFromShowsTable,
        isPersonallyBooked,
        isCommunityShow,
        is_community_submitted: isCommunityShow,
        lat: resolvedCoords?.lat ?? evt.lat ?? (34.0 + (idx % 8) * 0.1),
        lng: resolvedCoords?.lng ?? evt.lng ?? (-118.2 - (idx % 8) * 0.1),
        description: evt.description || (isFromShowsTable ? `Official booked tour date at ${venue}. Advance ticketing, tour merch and door entries active.` : `Live underground performance at ${venue}. All ages & support welcome.`),
        ticketsAvailable: Boolean(evt.ticketsAvailable || ticketUrl || evt.ticketStatus === 'active')
      };
    });
  }, [liveEvents, localImportedShows, shows, userProfile, promoterProfile]);

  // Dedicated list of community archive shows (shows concluded that were not booked personally by the promoter)
  const communityArchiveEvents = useMemo(() => {
    return normalizedEvents.filter(evt => {
      const isBooked = checkIsPersonallyBooked(evt, userProfile, promoterProfile);
      if (isBooked) return false;
      const isPast = Boolean(evt.isPast || evt.isArchived || isShowPastOrEnded(evt));
      return isPast;
    });
  }, [normalizedEvents, userProfile, promoterProfile]);

  // Extract distinct years from community archives
  const archiveYears = useMemo(() => {
    const years = new Set<string>();
    communityArchiveEvents.forEach(evt => {
      const raw = String(evt.rawDate || evt.date || '');
      const match = raw.match(/\b(20\d{2})\b/);
      if (match) years.add(match[1]);
    });
    return Array.from(years).sort().reverse();
  }, [communityArchiveEvents]);

  // Filtered community archives based on search, city, genre, and year
  const filteredCommunityArchives = useMemo(() => {
    return communityArchiveEvents.filter(evt => {
      const q = (archiveSearchQuery || searchQuery).trim().toLowerCase();
      if (q) {
        const inHeadliner = (evt.headliner || '').toLowerCase().includes(q);
        const inFestival = (evt.festival_name || evt.tour_name || '').toLowerCase().includes(q);
        const inTitle = (evt.title || '').toLowerCase().includes(q);
        const inVenue = (evt.venue || '').toLowerCase().includes(q);
        const inCity = (evt.city || '').toLowerCase().includes(q);
        const inGenre = (evt.genre || '').toLowerCase().includes(q);
        const inDesc = (evt.description || '').toLowerCase().includes(q);
        const inSupport = Array.isArray(evt.support) && evt.support.some((act: string) => act.toLowerCase().includes(q));
        if (!inHeadliner && !inFestival && !inTitle && !inVenue && !inCity && !inGenre && !inDesc && !inSupport) {
          return false;
        }
      }
      if (selectedCityFilter && selectedCityFilter.toLowerCase() !== 'all') {
        const targetCity = selectedCityFilter.toLowerCase().trim();
        const eventCity = (evt.city || '').toLowerCase().trim();
        if (!eventCity.includes(targetCity)) return false;
      }
      if (mapFilterGenre && mapFilterGenre.toLowerCase() !== 'all') {
        const targetGenre = mapFilterGenre.toLowerCase().trim();
        const eventGenre = (evt.genre || '').toLowerCase().trim();
        if (!eventGenre.includes(targetGenre)) return false;
      }
      if (archiveYearFilter && archiveYearFilter !== 'all') {
        const rawDate = String(evt.rawDate || evt.date || '');
        if (!rawDate.includes(archiveYearFilter)) return false;
      }
      return true;
    }).sort((a, b) => {
      const parseTs = (item: any): number => {
        if (!item) return 0;
        const raw = String(item.rawDate || item.date || item.show_date || '').trim();
        if (!raw) return 0;

        const isoMatch = raw.match(/\b(\d{4})[-/](\d{1,2})[-/](\d{1,2})\b/);
        if (isoMatch) {
          return new Date(parseInt(isoMatch[1], 10), parseInt(isoMatch[2], 10) - 1, parseInt(isoMatch[3], 10)).getTime();
        }

        const myMatch = raw.match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\s+(\d{1,2})[,\s]+(20\d{2})\b/i);
        if (myMatch) {
          const ts = Date.parse(`${myMatch[1]} ${myMatch[2]}, ${myMatch[3]}`);
          if (!isNaN(ts)) return ts;
        }

        const mMatch = raw.match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\s+(\d{1,2})\b/i);
        if (mMatch) {
          const ts = Date.parse(`${mMatch[1]} ${mMatch[2]}, ${new Date().getFullYear()}`);
          if (!isNaN(ts)) return ts;
        }

        const fallback = Date.parse(raw);
        return !isNaN(fallback) ? fallback : 0;
      };

      return parseTs(b) - parseTs(a);
    });
  }, [communityArchiveEvents, archiveSearchQuery, searchQuery, selectedCityFilter, mapFilterGenre, archiveYearFilter]);

  // Split community archives into Single Shows vs Concluded Tours
  const { archiveToursList, archiveSingleShowsList } = useMemo(() => {
    const isGeneric = (val?: string) => {
      if (!val || typeof val !== 'string') return true;
      const l = val.trim().toLowerCase();
      return !l || l === 'tour show' || l === 'live show' || l === 'show' || l === 'gig' || l === 'single';
    };

    const parseShowTs = (item: any): number => {
      if (!item) return 0;
      const raw = String(item.rawDate || item.date || item.show_date || '').trim();
      if (!raw) return 0;
      const isoMatch = raw.match(/\b(\d{4})[-/](\d{1,2})[-/](\d{1,2})\b/);
      if (isoMatch) {
        return new Date(parseInt(isoMatch[1], 10), parseInt(isoMatch[2], 10) - 1, parseInt(isoMatch[3], 10)).getTime();
      }
      const myMatch = raw.match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\s+(\d{1,2})[,\s]+(20\d{2})\b/i);
      if (myMatch) {
        const ts = Date.parse(`${myMatch[1]} ${myMatch[2]}, ${myMatch[3]}`);
        if (!isNaN(ts)) return ts;
      }
      const mMatch = raw.match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\s+(\d{1,2})\b/i);
      if (mMatch) {
        const ts = Date.parse(`${mMatch[1]} ${mMatch[2]}, ${new Date().getFullYear()}`);
        if (!isNaN(ts)) return ts;
      }
      const fallback = Date.parse(raw);
      return !isNaN(fallback) ? fallback : 0;
    };

    const tourMap = new Map<string, {
      id: string;
      tourName: string;
      headliner: string;
      supportBands: string[];
      flyerUrl?: string;
      genre: string;
      stops: any[];
      startDate?: string;
      endDate?: string;
    }>();
    const normTourToKey = new Map<string, string>();

    const standaloneSingle: any[] = [];

    filteredCommunityArchives.forEach(evt => {
      let extraNotes: any = {};
      if (typeof evt.additional_notes === 'string') {
        try { extraNotes = JSON.parse(evt.additional_notes); } catch (_) {}
      } else if (evt.additional_notes && typeof evt.additional_notes === 'object') {
        extraNotes = evt.additional_notes;
      }

      let tourName = evt.tour_name || evt.festival_name || extraNotes.tour_name || extraNotes.tour_title || extraNotes.tourTitle || evt.tourName || evt.tourTitle;

      if (!tourName && evt.show_name && evt.show_name.includes(' - ')) {
        const p = evt.show_name.split(' - ')[0].trim();
        if (p.length > 3 && !isGeneric(p)) tourName = p;
      }
      if (!tourName && evt.title && evt.title.includes(' - ')) {
        const p = evt.title.split(' - ')[0].trim();
        if (p.length > 3 && !isGeneric(p)) tourName = p;
      }

      const canonicalMeta = resolveCanonicalTourGroupMeta(evt, { eraBucket: 'past' });
      const resolvedTourTitle = canonicalMeta?.hasExplicitTour
        ? canonicalMeta.tourName
        : (!isGeneric(tourName) ? tourName!.trim() : '');

      if (resolvedTourTitle) {
        const primaryKey = canonicalMeta?.hasExplicitTour ? canonicalMeta.key : resolvedTourTitle.toLowerCase();
        const normTour = !isGenericTourLabel(resolvedTourTitle)
          ? normalizeTourNameForGrouping(resolvedTourTitle)
          : '';
        const key =
          (tourMap.has(primaryKey) ? primaryKey : '') ||
          (normTour ? normTourToKey.get(normTour) || '' : '') ||
          primaryKey;

        if (!tourMap.has(key)) {
          tourMap.set(key, {
            id: `arch_tour_${key.replace(/[^a-z0-9]/g, '_')}`,
            tourName: resolvedTourTitle,
            headliner: (!isGeneric(evt.headliner) ? evt.headliner : (extraNotes.headliner || resolvedTourTitle)),
            supportBands: Array.isArray(evt.support) ? [...evt.support] : [],
            flyerUrl: evt.flyerUrl || evt.flyer_url,
            genre: evt.genre || 'Extreme Metal / Archive Tour',
            stops: []
          });
        }
        if (normTour && !normTourToKey.has(normTour)) {
          normTourToKey.set(normTour, key);
        }
        const entry = tourMap.get(key)!;
        const dupIdx = entry.stops.findIndex(existing =>
          (existing.id && evt.id && existing.id === evt.id) ||
          areSameCanonicalStop(existing, evt, { allowVenueHeadlinerFallback: true })
        );

        if (dupIdx === -1) {
          entry.stops.push(evt);
        } else {
          entry.stops[dupIdx] = mergeCanonicalShowRecords(entry.stops[dupIdx], evt);
        }
        if (Array.isArray(evt.support)) {
          evt.support.forEach((b: string) => {
            if (b && !entry.supportBands.includes(b)) entry.supportBands.push(b);
          });
        }
        if (!entry.flyerUrl && (evt.flyerUrl || evt.flyer_url)) {
          entry.flyerUrl = evt.flyerUrl || evt.flyer_url;
        }
      } else {
        standaloneSingle.push(evt);
      }
    });

    const archiveToursList: typeof tourMap extends Map<string, infer V> ? V[] : never[] = [];
    Array.from(tourMap.values()).forEach(tour => {
      tour.stops.sort((a, b) => compareShowsChronologically(a, b));
      if (isStandaloneSingleCityFestivalGroup(tour.stops, tour.tourName)) {
        tour.stops.forEach(s => standaloneSingle.push({ ...s, isFestival: true, isStandaloneFestival: true }));
        return;
      }
      tour.headliner = selectPrimaryTourHeadliner(tour.stops, tour.headliner);
      if (tour.stops.length > 0) {
        tour.startDate = tour.stops[0].date || tour.stops[0].rawDate;
        tour.endDate = tour.stops[tour.stops.length - 1].date || tour.stops[tour.stops.length - 1].rawDate;
      }
      archiveToursList.push(tour);
    });

    return { archiveToursList, archiveSingleShowsList: standaloneSingle };
  }, [filteredCommunityArchives]);

  // Extract unique cities & genres for quick filtering
  const { uniqueCities, uniqueGenres } = useMemo(() => {
    const cities = new Set<string>();
    const genres = new Set<string>();
    normalizedEvents.forEach(evt => {
      if (evt.city) cities.add(evt.city.trim());
      if (evt.genre) {
        evt.genre.split(/[/,]/).forEach((g: string) => {
          const trimmed = g.trim();
          if (trimmed && trimmed.length > 2) genres.add(trimmed);
        });
      }
    });
    return {
      uniqueCities: Array.from(cities).sort(),
      uniqueGenres: Array.from(genres).slice(0, 10).sort()
    };
  }, [normalizedEvents]);

  // Filter application
  const filteredEvents = useMemo(() => {
    return normalizedEvents.filter(evt => {
      // 1. Search Query (Matches headliner, support bands, venue, city, or genre)
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const inHeadliner = evt.headliner.toLowerCase().includes(q);
        const inFestival = (evt.festival_name || evt.tour_name || '').toLowerCase().includes(q);
        const inVenue = evt.venue.toLowerCase().includes(q);
        const inCity = evt.city.toLowerCase().includes(q);
        const inGenre = evt.genre.toLowerCase().includes(q);
        const inSupport = evt.support.some((act: string) => act.toLowerCase().includes(q));
        if (!inHeadliner && !inFestival && !inVenue && !inCity && !inGenre && !inSupport) {
          return false;
        }
      }

      // 2. City Filter
      if (selectedCityFilter && selectedCityFilter.toLowerCase() !== 'all') {
        const targetCity = selectedCityFilter.toLowerCase().trim();
        const eventCity = (evt.city || '').toLowerCase().trim();
        if (!eventCity.includes(targetCity)) {
          return false;
        }
      }

      // 3. Genre Filter
      if (mapFilterGenre && mapFilterGenre.toLowerCase() !== 'all') {
        const targetGenre = mapFilterGenre.toLowerCase().trim();
        const eventGenre = (evt.genre || '').toLowerCase().trim();
        if (!eventGenre.includes(targetGenre)) {
          return false;
        }
      }

      // 4. Date Presets & Past Event Filtering
      const rawDate = evt.rawDate || evt.show_date || evt.date || '';
      const isPastEvent = Boolean(
        evt.isPast ||
        evt.isArchived ||
        isShowPastOrEnded(evt) ||
        evt.id === '5c8a0bc3-aff4-491f-9693-d3ca3ed406ee' ||
        ((evt.headliner || '').toLowerCase().includes('vader') && String(rawDate).includes('2026-09-24'))
      );

      if (dateFilter === 'archives' || viewMode === 'community_archives') {
        if (!isPastEvent) return false;
      } else {
        // Active Upcoming Directory View: Always exclude past shows!
        if (isPastEvent) return false;

        if (dateFilter && dateFilter !== 'all' && dateFilter !== 'upcoming') {
          const d = (evt.date || '').toLowerCase();
          if (dateFilter === 'tonight' && !d.includes('tonight')) return false;
          if (dateFilter === 'tomorrow' && !d.includes('tomorrow')) return false;
          if (dateFilter === 'weekend' && (!d.includes('fri') && !d.includes('sat') && !d.includes('sun'))) return false;
        }
      }

      // 5. Checkboxes (Verified, Tickets)
      if (verifiedOnly && !evt.verified) return false;
      if (ticketOnly && !evt.ticketsAvailable && !evt.ticketUrl) return false;

      return true;
    });
  }, [normalizedEvents, searchQuery, selectedCityFilter, mapFilterGenre, dateFilter, viewMode, verifiedOnly, ticketOnly]);

  // Group upcoming shows into Tour Packages, Dedicated Festivals, and Single Shows (including closest tour stops)
  const { toursList, festivalsList, singleShowsList } = useMemo(() => {
    const isGeneric = (val?: string) => {
      if (!val || typeof val !== 'string') return true;
      const l = val.trim().toLowerCase();
      return !l || l === 'tour show' || l === 'live show' || l === 'show' || l === 'gig' || l === 'single';
    };

    // Determine active reference user location & coords
    const userCityHint = (
      (selectedCityFilter && selectedCityFilter.toLowerCase() !== 'all' ? selectedCityFilter : '') ||
      userProfile?.location ||
      userProfile?.city ||
      userProfile?.hometown ||
      promoterProfile?.location ||
      promoterProfile?.city ||
      promoterProfile?.default_city ||
      (() => {
        try {
          return localStorage.getItem('nexus_user_city') || localStorage.getItem('nexus_user_location') || '';
        } catch {
          return '';
        }
      })()
    ).toLowerCase().trim();

    const userLat = typeof userProfile?.lat === 'number' ? userProfile.lat : 30.2672;
    const userLng = typeof userProfile?.lng === 'number' ? userProfile.lng : -97.7431;

    const parseShowTs = (item: any): number => {
      if (!item) return 0;
      const raw = String(item.rawDate || item.date || item.show_date || '').trim();
      if (!raw) return 0;
      const lower = raw.toLowerCase();
      if (lower.includes('tonight')) return Date.now();
      if (lower.includes('tomorrow')) return Date.now() + 86400000;

      const isoMatch = raw.match(/\b(\d{4})[-/](\d{1,2})[-/](\d{1,2})\b/);
      if (isoMatch) {
        return new Date(parseInt(isoMatch[1], 10), parseInt(isoMatch[2], 10) - 1, parseInt(isoMatch[3], 10)).getTime();
      }
      const myMatch = raw.match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\s+(\d{1,2})[,\s]+(20\d{2})\b/i);
      if (myMatch) {
        const ts = Date.parse(`${myMatch[1]} ${myMatch[2]}, ${myMatch[3]}`);
        if (!isNaN(ts)) return ts;
      }
      const mMatch = raw.match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\s+(\d{1,2})\b/i);
      if (mMatch) {
        const ts = Date.parse(`${mMatch[1]} ${mMatch[2]}, ${new Date().getFullYear()}`);
        if (!isNaN(ts)) return ts;
      }
      const fallback = Date.parse(raw);
      return !isNaN(fallback) ? fallback : 0;
    };

    const tourMap = new Map<string, {
      id: string;
      tourName: string;
      headliner: string;
      supportBands: string[];
      flyerUrl?: string;
      genre: string;
      stops: any[];
      startDate?: string;
      endDate?: string;
    }>();
    const normTourToKey = new Map<string, string>();

    const standaloneSingleShows: any[] = [];
    const festivalCandidatesRaw: any[] = [];

    filteredEvents.forEach(evt => {
      let extraNotes: any = {};
      if (typeof evt.additional_notes === 'string') {
        try {
          extraNotes = JSON.parse(evt.additional_notes);
        } catch (_) {}
      } else if (evt.additional_notes && typeof evt.additional_notes === 'object') {
        extraNotes = evt.additional_notes;
      }

      let tourName = evt.tour_name || evt.festival_name || extraNotes.tour_name || extraNotes.tour_title || extraNotes.tourTitle || evt.tourName || evt.tourTitle;

      if (!tourName && evt.show_name && evt.show_name.includes(' - ')) {
        const p = evt.show_name.split(' - ')[0].trim();
        if (p.length > 3 && !isGeneric(p)) tourName = p;
      }
      if (!tourName && evt.title && evt.title.includes(' - ')) {
        const p = evt.title.split(' - ')[0].trim();
        if (p.length > 3 && !isGeneric(p)) tourName = p;
      }

      const canonicalMeta = resolveCanonicalTourGroupMeta(evt, { eraBucket: 'upcoming' });
      const resolvedTourTitle = canonicalMeta?.hasExplicitTour
        ? canonicalMeta.tourName
        : (!isGeneric(tourName) ? tourName!.trim() : '');

      if (resolvedTourTitle) {
        const primaryKey = canonicalMeta?.hasExplicitTour ? canonicalMeta.key : resolvedTourTitle.toLowerCase();
        const normTour = !isGenericTourLabel(resolvedTourTitle)
          ? normalizeTourNameForGrouping(resolvedTourTitle)
          : '';
        const key =
          (tourMap.has(primaryKey) ? primaryKey : '') ||
          (normTour ? normTourToKey.get(normTour) || '' : '') ||
          primaryKey;

        if (!tourMap.has(key)) {
          tourMap.set(key, {
            id: `tour_${key.replace(/[^a-z0-9]/g, '_')}`,
            tourName: resolvedTourTitle,
            headliner: (!isGeneric(evt.headliner) ? evt.headliner : (extraNotes.headliner || resolvedTourTitle)),
            supportBands: Array.isArray(evt.support) ? [...evt.support] : [],
            flyerUrl: evt.flyerUrl || evt.flyer_url,
            genre: evt.genre || 'Extreme Metal / Touring',
            stops: []
          });
        }
        if (normTour && !normTourToKey.has(normTour)) {
          normTourToKey.set(normTour, key);
        }
        const entry = tourMap.get(key)!;
        const dupIdx = entry.stops.findIndex(existing =>
          (existing.id && evt.id && existing.id === evt.id) ||
          areSameCanonicalStop(existing, evt, { allowVenueHeadlinerFallback: true })
        );

        if (dupIdx === -1) {
          entry.stops.push(evt);
        } else {
          entry.stops[dupIdx] = mergeCanonicalShowRecords(entry.stops[dupIdx], evt);
        }
        if (Array.isArray(evt.support)) {
          evt.support.forEach((b: string) => {
            if (b && !entry.supportBands.includes(b)) entry.supportBands.push(b);
          });
        }
        if (!entry.flyerUrl && (evt.flyerUrl || evt.flyer_url)) {
          entry.flyerUrl = evt.flyerUrl || evt.flyer_url;
        }
      } else {
        standaloneSingleShows.push(evt);
        if (evt.isFestival || isMultiDayFestivalShow(evt) || isFestivalStopCandidate(evt)) {
          festivalCandidatesRaw.push({
            ...evt,
            isFestival: true,
            isStandaloneFestival: true,
            isTourStop: false,
          });
        }
      }
    });

    const tours: typeof tourMap extends Map<string, infer V> ? V[] : never[] = [];

    Array.from(tourMap.values()).forEach(tour => {
      tour.stops.sort((a, b) => compareShowsChronologically(a, b));

      // Standalone single-city festivals (e.g. Helsinki Metal Festival 2027) belong in Festivals, NOT Tours
      if (isStandaloneSingleCityFestivalGroup(tour.stops, tour.tourName)) {
        tour.stops.forEach(stop => {
          const resolvedFlyer = stop.flyerUrl || stop.flyer_url || tour.flyerUrl || '';
          const festEntry = {
            ...stop,
            flyerUrl: resolvedFlyer,
            flyer_url: resolvedFlyer,
            isFestival: true,
            isStandaloneFestival: true,
            isTourStop: false,
            festival_name: stop.festival_name || tour.tourName,
          };
          festivalCandidatesRaw.push(festEntry);
          standaloneSingleShows.push(festEntry);
        });
        return;
      }

      tour.headliner = selectPrimaryTourHeadliner(tour.stops, tour.headliner);
      if (tour.stops.length > 0) {
        tour.startDate = tour.stops[0].date || tour.stops[0].rawDate;
        tour.endDate = tour.stops[tour.stops.length - 1].date || tour.stops[tour.stops.length - 1].rawDate;
      }
      if (tour.flyerUrl) {
        tour.stops = tour.stops.map(s =>
          s.flyerUrl || s.flyer_url ? s : { ...s, flyerUrl: tour.flyerUrl, flyer_url: tour.flyerUrl }
        );
      }

      // Tour dates that are also festival appearances (e.g. Obliteration Fest on Cosmic Decay 2027)
      // stay inside their parent tour schedule AND are also discoverable in Festivals.
      tour.stops.forEach(stop => {
        if (stop.isFestival || isMultiDayFestivalShow(stop) || isFestivalStopCandidate(stop)) {
          const stopFlyer = stop.flyerUrl || stop.flyer_url || tour.flyerUrl || '';
          const stopFestLabel = stop.festivalStopLabel || extractParentheticalFestivalName(stop);
          festivalCandidatesRaw.push({
            ...stop,
            flyerUrl: stopFlyer,
            flyer_url: stopFlyer,
            isFestival: true,
            isStandaloneFestival: false,
            isTourStop: true,
            tourId: tour.id,
            tourName: tour.tourName,
            parentTourHeadliner: tour.headliner,
            totalTourDates: tour.stops.length,
            tourStartDate: tour.startDate,
            tourEndDate: tour.endDate,
            ...(stopFestLabel ? { festivalStopLabel: stopFestLabel } : {}),
          });
        }
      });

      tours.push(tour);
    });

    const dedupedFestivals = deduplicateCanonicalShows(festivalCandidatesRaw, {
      allowVenueHeadlinerFallback: true,
    });
    dedupedFestivals.sort((a, b) => compareShowsChronologically(a, b));

    // Build the final single shows list: Standalone shows + the closest tour stop for every tour package
    const combinedSingleShowsRaw = [...standaloneSingleShows];

    tours.forEach(tour => {
      if (tour.stops.length === 0) return;

      // Find the closest stop to user's location or next upcoming date
      let bestStop = tour.stops[0];
      let bestScore = Infinity;

      tour.stops.forEach((stop, stopIdx) => {
        let score = 10000;
        const stopCity = String(stop.city || stop.state_province || '').toLowerCase();

        // Exact city match with filter or user hometown is top rank
        if (userCityHint && stopCity.includes(userCityHint)) {
          score = 0 + stopIdx * 0.01;
        } else {
          const distMiles = calculateShowDistanceMiles(stop, userProfile || promoterProfile);
          if (distMiles < 99999) {
            score = 10 + distMiles;
          } else if (typeof stop.lat === 'number' && typeof stop.lng === 'number') {
            const dist = Math.hypot(stop.lat - userLat, stop.lng - userLng);
            score = 5000 + dist;
          } else {
            score = 9000 + stopIdx;
          }
        }

        if (score < bestScore) {
          bestScore = score;
          bestStop = stop;
        }
      });

      if (bestStop) {
        const resolvedBestFlyer = bestStop.flyerUrl || bestStop.flyer_url || tour.flyerUrl || '';
        combinedSingleShowsRaw.push({
          ...bestStop,
          flyerUrl: resolvedBestFlyer,
          flyer_url: resolvedBestFlyer,
          isTourStop: true,
          tourId: tour.id,
          tourName: tour.tourName,
          totalTourDates: tour.stops.length,
          tourStartDate: tour.startDate,
          tourEndDate: tour.endDate,
          isClosestTourStop: true,
          otherTourStopsCount: Math.max(0, tour.stops.length - 1)
        });
      }
    });

    // Final-pass canonical stop deduplication so proximity selection never emits two cards for the same night
    const combinedSingleShows = deduplicateCanonicalShows(combinedSingleShowsRaw, {
      allowVenueHeadlinerFallback: true,
    });

    // Chronologically sort all single shows & closest tour stops (missing dates pushed to the end)
    combinedSingleShows.sort((a, b) => compareShowsChronologically(a, b));

    // Chronologically sort tours by their earliest stop (empty/undated tours pushed to the end)
    tours.sort((a, b) => compareShowsChronologically(a.stops[0] || {}, b.stops[0] || {}));

    return { toursList: tours, festivalsList: dedupedFestivals, singleShowsList: combinedSingleShows };
  }, [filteredEvents, selectedCityFilter, userProfile, promoterProfile]);

  const activeEvent = selectedMapEvent ||
    (viewMode === 'community_archives'
      ? filteredCommunityArchives[0]
      : viewMode === 'festivals'
      ? festivalsList[0] || null
      : viewMode === 'single'
      ? singleShowsList[0] || filteredEvents[0]
      : toursList[0]?.stops[0] || filteredEvents[0]) ||
    null;

  const activeFestivalEvent = useMemo(() => {
    if (selectedMapEvent && festivalsList.some((f) => f.id === selectedMapEvent.id)) {
      return selectedMapEvent;
    }
    return festivalsList[0] || null;
  }, [selectedMapEvent, festivalsList]);

  const resolveFestivalCardHeading = useCallback((evt: any) => {
    const cleanHeadliner = getCleanHeadlinerForShow(evt) || evt.headliner || '';
    const stopFestLabel = (evt?.festivalStopLabel || extractParentheticalFestivalName(evt) || '').trim();

    if (stopFestLabel) {
      const strippedBand = cleanHeadliner.replace(/\s*\([^)]*\)?\s*$/g, '').trim() || cleanHeadliner;
      return {
        title: stopFestLabel,
        subtitle: strippedBand && strippedBand.toLowerCase() !== stopFestLabel.toLowerCase() ? strippedBand : '',
        subtitleLabel: evt?.isTourStop ? 'Featuring' : 'Headlining',
      };
    }

    const explicitFestName = (evt?.festival_name || getEffectiveFestivalName(evt) || '').trim();
    if (explicitFestName && (evt?.isStandaloneFestival || isMultiDayFestivalShow(evt) || isFestivalTitleLabel(explicitFestName))) {
      return {
        title: explicitFestName,
        subtitle: cleanHeadliner && cleanHeadliner.toLowerCase() !== explicitFestName.toLowerCase() ? cleanHeadliner : '',
        subtitleLabel: 'Headlining',
      };
    }

    const fallbackTitle = getCommunityShowDisplayTitle(evt, evt?.headliner || evt?.title || 'Festival');
    return {
      title: fallbackTitle,
      subtitle: cleanHeadliner && cleanHeadliner.toLowerCase() !== fallbackTitle.toLowerCase() ? cleanHeadliner : '',
      subtitleLabel: 'Headlining',
    };
  }, []);

  const headerMeta = useMemo(() => {
    switch (viewMode) {
      case 'community_archives':
        return {
          title: 'Community & Scene Show Archives',
          subtitle: 'Concluded community and DIY shows, separate from personal promoter archives',
          stat: `${filteredCommunityArchives.length} concluded shows`,
        };
      case 'festivals':
        return {
          title: 'Upcoming Festivals & Open Airs',
          subtitle: 'Standalone multi-day fests, open airs, and festival tour appearances',
          stat: `${festivalsList.length} ${festivalsList.length === 1 ? 'festival' : 'festivals'}`,
        };
      case 'tours':
        return {
          title: 'Upcoming Tours & Itineraries',
          subtitle: 'Multi-city tour packages, routing schedules, and supporting lineups',
          stat: `${toursList.length} tour packages`,
        };
      case 'extreme_discovery':
        return {
          title: 'Box Office & Live Discovery',
          subtitle: 'Upcoming shows, direct passes, and featured regional bills',
          stat: `${filteredEvents.length} upcoming shows`,
        };
      case 'tickets_resale':
        return {
          title: 'Tickets & Resale Wallet',
          subtitle: 'Manage your active show passes, QR entries, and verified transfers',
          stat: 'Active wallet',
        };
      case 'share_earn':
        return {
          title: 'Share & Earn',
          subtitle: 'Track referral links and earned show rewards across the scene',
          stat: 'Referral hub',
        };
      case 'street_team':
        return {
          title: 'Street Team Operations',
          subtitle: 'Regional flyer drops, local missions, and promoter support',
          stat: 'Field missions',
        };
      default:
        return {
          title: 'Upcoming Single Shows',
          subtitle: 'One-off concerts, club gigs, and nearest tour stops',
          stat: `${singleShowsList.length > 0 ? singleShowsList.length : filteredEvents.length} shows`,
        };
    }
  }, [viewMode, filteredCommunityArchives.length, festivalsList.length, toursList.length, filteredEvents.length, singleShowsList.length]);

  const showDirectoryToolbar =
    viewMode === 'extreme_discovery' ||
    viewMode === 'single' ||
    viewMode === 'festivals' ||
    viewMode === 'tours' ||
    viewMode === 'community_archives';

  return (
    <AnimatePresence>
      {isOpen && (
        <div className="fixed inset-0 z-[10050] bg-black/85 flex items-center justify-center p-1.5 sm:p-4 backdrop-blur-md animate-in fade-in duration-200">
          <motion.div
            initial={{ scale: 0.97, opacity: 0, y: 10 }}
            animate={{ scale: 1, opacity: 1, y: 0 }}
            exit={{ scale: 0.97, opacity: 0, y: 10 }}
            className="bg-[#070709] border border-white/[0.08] rounded-2xl w-full max-w-6xl h-[94vh] sm:h-[90vh] max-h-[900px] overflow-hidden flex flex-col relative shadow-2xl"
          >
            {/* TOP HEADER & TITLE BAR */}
            <div className="px-4 py-3.5 sm:px-5 border-b border-white/[0.08] bg-[#0a0a0d] flex flex-col gap-3 shrink-0 relative">
              <div className="flex items-start justify-between gap-3 pr-10">
                <div className="flex items-start gap-3 min-w-0">
                  <div
                    className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 border ${
                      viewMode === 'community_archives'
                        ? 'bg-amber-500/10 border-amber-500/35 text-amber-400'
                        : `${workspaceTheme.bgSoft} ${workspaceTheme.border} ${workspaceTheme.text}`
                    }`}
                  >
                    {viewMode === 'community_archives' ? (
                      <History className="w-4 h-4" />
                    ) : viewMode === 'festivals' ? (
                      <Sparkles className="w-4 h-4" />
                    ) : viewMode === 'tours' ? (
                      <Radio className="w-4 h-4" />
                    ) : viewMode === 'tickets_resale' ? (
                      <Ticket className="w-4 h-4" />
                    ) : viewMode === 'share_earn' ? (
                      <Share2 className="w-4 h-4" />
                    ) : viewMode === 'street_team' ? (
                      <MapPin className="w-4 h-4" />
                    ) : (
                      <Calendar className="w-4 h-4" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h2 className="text-white font-black uppercase text-sm sm:text-base tracking-wide font-mono truncate">
                        {headerMeta.title}
                      </h2>
                      <span className="text-zinc-600 text-xs">·</span>
                      <span
                        className={`text-[11px] font-mono font-semibold tabular-nums ${
                          viewMode === 'community_archives' ? 'text-amber-400' : workspaceTheme.text
                        }`}
                      >
                        {headerMeta.stat}
                      </span>
                      {pendingLocalCount > 0 && (
                        <button
                          type="button"
                          disabled={isSyncingPending}
                          onClick={handleManualFlushPendingShows}
                          className="text-[10px] font-mono font-semibold tabular-nums text-amber-300 bg-[#111116] hover:bg-amber-500/15 disabled:opacity-50 border border-amber-500/35 px-2 py-0.5 rounded-md inline-flex items-center gap-1 transition-colors cursor-pointer"
                          title="Local un-synced drafts are excluded from public Community Shows counts. Click to deduplicate and sync to Supabase."
                        >
                          <RefreshCw className={`w-2.5 h-2.5 ${isSyncingPending ? 'animate-spin' : ''}`} />
                          <span>
                            {isSyncingPending
                              ? (syncProgressText || 'Syncing…')
                              : `${pendingLocalCount} local pending · Sync`}
                          </span>
                        </button>
                      )}
                    </div>
                    <p className="text-[11px] text-zinc-400 font-mono hidden sm:block truncate mt-0.5">
                      {headerMeta.subtitle}
                    </p>
                    {showsCapWarning && (
                      <p className="text-[10px] text-amber-300/90 font-mono mt-1 flex items-center gap-1">
                        <AlertTriangle className="w-3 h-3 shrink-0" />
                        <span className="truncate">{showsCapWarning}</span>
                      </p>
                    )}
                  </div>
                </div>

                {/* Action Buttons: AI Flyer Auto-Fill & Post Show */}
                <div className="hidden sm:flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      setIsAiFlyerModalOpen(true);
                      triggerNotification?.('AI Flyer & Text Auto-Fill Parser ready');
                    }}
                    className="text-xs font-mono font-semibold text-zinc-200 bg-[#111116] hover:bg-white/[0.06] border border-white/[0.09] hover:border-white/[0.16] px-3 py-1.5 rounded-lg inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                    title="Upload flyer photo or copy text to auto-fill show details"
                  >
                    <Sparkles className={`w-3.5 h-3.5 ${workspaceTheme.text}`} />
                    <span>AI Flyer Auto-Fill</span>
                  </button>

                  {onOpenShowCreator && (
                    <button
                      type="button"
                      onClick={() => {
                        setMobileDetailOpen(false);
                        onClose();
                        onOpenShowCreator();
                      }}
                      className={`text-xs font-mono font-bold px-3 py-1.5 rounded-lg inline-flex items-center gap-1.5 transition-colors cursor-pointer ${workspaceTheme.ctaSolid}`}
                    >
                      + Post Show
                    </button>
                  )}
                </div>
              </div>

              {/* View Mode Tab Bar */}
              <div
                role="tablist"
                aria-label="Events directory sections"
                className="flex items-center gap-1 overflow-x-auto no-scrollbar bg-[#070709] border border-white/[0.08] rounded-xl p-1"
              >
                {[
                  { id: 'extreme_discovery' as const, label: 'Box Office', icon: Flame },
                  { id: 'single' as const, label: 'Single Shows', icon: List },
                  {
                    id: 'festivals' as const,
                    label: festivalsList.length > 0 ? `Festivals (${festivalsList.length})` : 'Festivals',
                    icon: Sparkles,
                  },
                  {
                    id: 'tours' as const,
                    label: toursList.length > 0 ? `Tours (${toursList.length})` : 'Tours',
                    icon: Radio,
                  },
                  { id: 'tickets_resale' as const, label: 'Tickets & Resale', icon: Ticket },
                  { id: 'share_earn' as const, label: 'Share & Earn', icon: Share2 },
                  { id: 'street_team' as const, label: 'Street Team', icon: MapPin },
                  { id: 'community_archives' as const, label: 'Archives', icon: History },
                ].map((tab) => {
                  const Icon = tab.icon;
                  const isActive = viewMode === tab.id;
                  const activeClasses =
                    tab.id === 'community_archives'
                      ? 'bg-amber-500/15 text-amber-300 border-amber-500/40'
                      : `${workspaceTheme.bgTint} ${workspaceTheme.text} ${workspaceTheme.border}`;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      onClick={() => {
                        setViewMode(tab.id);
                        if (tab.id === 'community_archives') {
                          setDateFilter('archives');
                          triggerNotification?.('Viewing Community & Scene Show Archives');
                        } else if (dateFilter === 'archives') {
                          setDateFilter('all');
                        }
                        if (tab.id === 'festivals') {
                          triggerNotification?.('Viewing Upcoming Festivals & Open Airs');
                        }
                        if (tab.id === 'tours') {
                          triggerNotification?.('Viewing Upcoming Tour Itineraries');
                        }
                        setMobileDetailOpen(false);
                      }}
                      className={`px-3 py-1.5 rounded-lg text-xs font-mono font-semibold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap border tabular-nums ${
                        isActive
                          ? activeClasses
                          : 'border-transparent text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.04]'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5 shrink-0" />
                      <span>{tab.label}</span>
                    </button>
                  );
                })}
              </div>

              {/* Pinned Upper Right Corner Close Button */}
              <button
                type="button"
                onClick={() => {
                  setMobileDetailOpen(false);
                  onClose();
                }}
                aria-label="Close events directory"
                className="absolute top-3.5 right-3.5 sm:top-4 sm:right-4 w-8 h-8 rounded-lg bg-[#111116] hover:bg-white/[0.08] border border-white/[0.08] flex items-center justify-center text-zinc-400 hover:text-white transition-colors cursor-pointer z-20"
                title="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* INTEGRATED COLLAPSIBLE SEARCH & FILTER BAR */}
            {showDirectoryToolbar && (
              <div className="bg-[#0a0a0d] border-b border-white/[0.08] shrink-0">
                {/* Primary Single-Row Toolbar (Search + Filters Toggle + Year Selector for Archives) */}
                <div className="px-4 py-2.5 sm:px-5 flex items-center gap-2 flex-wrap sm:flex-nowrap">
                  {/* Search Bar (Band, Venue, City, etc.) */}
                  <div className="flex-1 min-w-[180px] relative">
                    <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder={
                        viewMode === 'community_archives'
                          ? 'Search archived shows, bands, venues...'
                          : 'Search by band, venue, or city...'
                      }
                      className={`w-full bg-[#070709] border border-white/[0.08] rounded-lg pl-8 pr-8 py-1.5 text-xs text-white placeholder-zinc-500 font-mono focus:outline-none ${workspaceTheme.focusBorder} transition-colors`}
                    />
                    {searchQuery && (
                      <button
                        type="button"
                        onClick={() => setSearchQuery('')}
                        aria-label="Clear search"
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-white cursor-pointer"
                        title="Clear search"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  {/* Inline Year Filters when in Community Archives mode */}
                  {viewMode === 'community_archives' && archiveYears.length > 0 && (
                    <div className="flex items-center gap-1 overflow-x-auto no-scrollbar py-0.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => setArchiveYearFilter('all')}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-mono font-semibold transition-colors cursor-pointer border ${
                          archiveYearFilter === 'all'
                            ? 'bg-amber-500/15 text-amber-300 border-amber-500/40'
                            : 'bg-[#111116] text-zinc-400 hover:text-white border-white/[0.08]'
                        }`}
                      >
                        All Years
                      </button>
                      {archiveYears.slice(0, 4).map((yr) => (
                        <button
                          key={`yr-pill-${yr}`}
                          type="button"
                          onClick={() => setArchiveYearFilter(String(yr))}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-mono font-semibold transition-colors cursor-pointer border tabular-nums ${
                            archiveYearFilter === String(yr)
                              ? 'bg-amber-500/15 text-amber-300 border-amber-500/40'
                              : 'bg-[#111116] text-zinc-400 hover:text-white border-white/[0.08]'
                          }`}
                        >
                          {yr}
                        </button>
                      ))}
                    </div>
                  )}

                  {/* Filters Expand/Collapse Toggle Button */}
                  <button
                    type="button"
                    onClick={() => setIsFiltersExpanded(!isFiltersExpanded)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-mono font-semibold flex items-center gap-1.5 transition-colors cursor-pointer shrink-0 border ${
                      isFiltersExpanded || activeFilterCount > 0
                        ? viewMode === 'community_archives'
                          ? 'bg-amber-500/15 text-amber-300 border-amber-500/40'
                          : `${workspaceTheme.bgSoft} ${workspaceTheme.text} ${workspaceTheme.border}`
                        : 'bg-[#111116] hover:bg-white/[0.06] text-zinc-300 hover:text-white border-white/[0.08]'
                    }`}
                    title={isFiltersExpanded ? 'Collapse filters' : 'Expand filters'}
                  >
                    <SlidersHorizontal
                      className={`w-3.5 h-3.5 ${
                        viewMode === 'community_archives' ? 'text-amber-400' : workspaceTheme.text
                      }`}
                    />
                    <span>Filters</span>
                    {activeFilterCount > 0 && (
                      <span className="font-mono text-[10px] font-bold tabular-nums opacity-90">
                        ({activeFilterCount})
                      </span>
                    )}
                    {isFiltersExpanded ? (
                      <ChevronUp className="w-3.5 h-3.5 text-zinc-400" />
                    ) : (
                      <ChevronDown className="w-3.5 h-3.5 text-zinc-400" />
                    )}
                  </button>

                  {/* Quick reset button if any filters active and toolbar collapsed */}
                  {!isFiltersExpanded && (activeFilterCount > 0 || searchQuery || archiveYearFilter !== 'all') && (
                    <button
                      type="button"
                      onClick={() => {
                        setSearchQuery('');
                        setArchiveSearchQuery('');
                        setArchiveYearFilter('all');
                        setSelectedCityFilter('all');
                        setMapFilterGenre('all');
                        setDateFilter('all');
                        setVerifiedOnly(false);
                        setTicketOnly(false);
                      }}
                      className="text-[11px] font-mono text-zinc-400 hover:text-rose-400 transition-colors cursor-pointer shrink-0"
                    >
                      Reset
                    </button>
                  )}
                </div>

                {/* Active Filter Chips Summary (Visible when collapsed with active filters) */}
                {!isFiltersExpanded && activeFilterCount > 0 && (
                  <div className="px-4 pb-2.5 sm:px-5 flex items-center gap-1.5 flex-wrap text-[11px] font-mono">
                    <span className="text-zinc-500 font-semibold">Active:</span>
                    {selectedCityFilter !== 'all' && (
                      <button
                        type="button"
                        onClick={() => setSelectedCityFilter('all')}
                        className="px-2 py-0.5 rounded-md bg-[#111116] border border-white/[0.09] text-zinc-300 hover:text-white flex items-center gap-1 cursor-pointer"
                      >
                        <MapPin className="w-3 h-3 text-zinc-400" />
                        <span>{selectedCityFilter}</span>
                        <X className="w-2.5 h-2.5 text-zinc-500" />
                      </button>
                    )}
                    {mapFilterGenre !== 'all' && (
                      <button
                        type="button"
                        onClick={() => setMapFilterGenre('all')}
                        className="px-2 py-0.5 rounded-md bg-[#111116] border border-white/[0.09] text-zinc-300 hover:text-white flex items-center gap-1 cursor-pointer"
                      >
                        <Music className="w-3 h-3 text-zinc-400" />
                        <span>{mapFilterGenre}</span>
                        <X className="w-2.5 h-2.5 text-zinc-500" />
                      </button>
                    )}
                    {dateFilter !== 'all' && dateFilter !== 'archives' && (
                      <button
                        type="button"
                        onClick={() => setDateFilter('all')}
                        className="px-2 py-0.5 rounded-md bg-[#111116] border border-white/[0.09] text-zinc-300 hover:text-white flex items-center gap-1 cursor-pointer"
                      >
                        <Clock className="w-3 h-3 text-zinc-400" />
                        <span>{dateFilter}</span>
                        <X className="w-2.5 h-2.5 text-zinc-500" />
                      </button>
                    )}
                    {ticketOnly && (
                      <button
                        type="button"
                        onClick={() => setTicketOnly(false)}
                        className="px-2 py-0.5 rounded-md bg-emerald-500/10 border border-emerald-500/35 text-emerald-300 flex items-center gap-1 cursor-pointer"
                      >
                        <Ticket className="w-3 h-3" />
                        <span>Tickets Only</span>
                        <X className="w-2.5 h-2.5" />
                      </button>
                    )}
                    {verifiedOnly && (
                      <button
                        type="button"
                        onClick={() => setVerifiedOnly(false)}
                        className="px-2 py-0.5 rounded-md bg-amber-500/10 border border-amber-500/35 text-amber-300 flex items-center gap-1 cursor-pointer"
                      >
                        <ShieldCheck className="w-3 h-3" />
                        <span>Verified</span>
                        <X className="w-2.5 h-2.5" />
                      </button>
                    )}
                  </div>
                )}

                {/* Collapsible Expanded Filters Panel */}
                {isFiltersExpanded && (
                  <div className="px-4 pb-3 sm:px-5 pt-2.5 space-y-2.5 animate-in fade-in slide-in-from-top-1 duration-200 border-t border-white/[0.06]">
                    {/* Row 1: City & Genre Selectors */}
                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-center">
                      {/* City Dropdown */}
                      <div className="sm:col-span-6 relative">
                        <MapPin className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <select
                          value={selectedCityFilter}
                          onChange={(e) => setSelectedCityFilter(e.target.value)}
                          className={`w-full bg-[#070709] border border-white/[0.08] text-xs text-zinc-200 font-mono rounded-lg pl-8 pr-3 py-2 focus:outline-none ${workspaceTheme.focusBorder} transition-colors appearance-none cursor-pointer`}
                        >
                          <option value="all">All Locations ({normalizedEvents.length})</option>
                          {uniqueCities.map((city, cIdx) => (
                            <option key={`city-${cIdx}`} value={city}>
                              {city}
                            </option>
                          ))}
                        </select>
                      </div>

                      {/* Genre Dropdown */}
                      <div className="sm:col-span-6 relative">
                        <Music className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <select
                          value={mapFilterGenre}
                          onChange={(e) => setMapFilterGenre(e.target.value)}
                          className={`w-full bg-[#070709] border border-white/[0.08] text-xs text-zinc-200 font-mono rounded-lg pl-8 pr-3 py-2 focus:outline-none ${workspaceTheme.focusBorder} transition-colors appearance-none cursor-pointer`}
                        >
                          <option value="all">All Genres</option>
                          {uniqueGenres.map((genre, gIdx) => (
                            <option key={`genre-${gIdx}`} value={genre}>
                              {genre}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    {/* Row 2: Date Presets & Quick Filter Chips */}
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/[0.06] text-xs font-mono">
                      {/* Date presets */}
                      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5">
                        <span className="text-[10px] text-zinc-500 uppercase font-semibold mr-1 flex items-center gap-1">
                          <Clock className="w-3 h-3 text-zinc-500" /> When
                        </span>
                        {[
                          { id: 'all', label: 'All Dates' },
                          { id: 'tonight', label: 'Tonight' },
                          { id: 'tomorrow', label: 'Tomorrow' },
                          { id: 'weekend', label: 'This Weekend' },
                          { id: 'upcoming', label: 'Later Tours' },
                        ].map((preset) => (
                          <button
                            key={preset.id}
                            type="button"
                            onClick={() => {
                              setDateFilter(preset.id as any);
                              if (viewMode === 'community_archives') {
                                setViewMode('single');
                              }
                            }}
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer border ${
                              dateFilter === preset.id
                                ? `${workspaceTheme.bgSoft} ${workspaceTheme.text} ${workspaceTheme.border}`
                                : 'bg-[#070709] text-zinc-400 border-white/[0.08] hover:text-zinc-200 hover:border-white/[0.15]'
                            }`}
                          >
                            {preset.label}
                          </button>
                        ))}
                      </div>

                      {/* Fast toggles */}
                      <div className="flex items-center gap-2 flex-wrap">
                        <button
                          type="button"
                          onClick={() => setTicketOnly(!ticketOnly)}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors flex items-center gap-1 cursor-pointer ${
                            ticketOnly
                              ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40'
                              : 'bg-[#070709] text-zinc-400 border-white/[0.08] hover:text-zinc-200'
                          }`}
                        >
                          <Ticket className="w-3 h-3" /> Tickets Available
                        </button>

                        <button
                          type="button"
                          onClick={() => setVerifiedOnly(!verifiedOnly)}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors flex items-center gap-1 cursor-pointer ${
                            verifiedOnly
                              ? 'bg-amber-500/15 text-amber-300 border-amber-500/40'
                              : 'bg-[#070709] text-zinc-400 border-white/[0.08] hover:text-zinc-200'
                          }`}
                        >
                          <ShieldCheck className="w-3 h-3" /> Verified Gigs
                        </button>

                        {(searchQuery || selectedCityFilter !== 'all' || mapFilterGenre !== 'all' || dateFilter !== 'all' || verifiedOnly || ticketOnly || archiveYearFilter !== 'all') && (
                          <button
                            type="button"
                            onClick={() => {
                              setSearchQuery('');
                              setArchiveSearchQuery('');
                              setArchiveYearFilter('all');
                              setSelectedCityFilter('all');
                              setMapFilterGenre('all');
                              setDateFilter('all');
                              setVerifiedOnly(false);
                              setTicketOnly(false);
                            }}
                            className="text-[11px] text-zinc-400 hover:text-rose-400 cursor-pointer ml-1"
                          >
                            Reset all
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* EXPLICIT LOAD ERROR BANNER */}
            {showsLoadError && (
              <div className="mx-4 mt-2.5 mb-1 px-3 py-2 rounded-lg bg-rose-950/35 border border-rose-500/35 flex flex-wrap items-center justify-between gap-2 text-xs font-mono text-rose-200 shrink-0">
                <div className="flex items-center gap-2 min-w-0">
                  <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
                  <span className="truncate">
                    Could not load live community shows: {showsLoadError}
                  </span>
                </div>
                <button
                  type="button"
                  disabled={isImporting}
                  onClick={() => handleImportShowsFromTable(true, true)}
                  className="px-2.5 py-1 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-400/40 text-rose-100 text-[10px] font-bold uppercase cursor-pointer disabled:opacity-50 shrink-0"
                >
                  {isImporting ? 'Retrying...' : 'Retry'}
                </button>
              </div>
            )}

            {/* MAIN CONTENT AREA: BOX OFFICE DISCOVERY, RESALE, SHARE & EARN, SINGLE SHOWS, TOURS, OR ARCHIVES */}
            <div className="flex-1 min-h-0 min-w-0 overflow-hidden flex flex-col md:flex-row relative">
              {viewMode === 'extreme_discovery' ? (
                <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-5 bg-[#070709]">
                  <ExtremeMetalDiscoveryFeed
                    shows={filteredEvents}
                    onNotify={triggerNotification}
                    onSelectShowForTickets={(show) => {
                      setSelectedMapEvent?.(show);
                      if (onSelectEvent) onSelectEvent(show);
                      handleOpenFullEventPage(show, 'info');
                    }}
                  />
                </div>
              ) : viewMode === 'tickets_resale' ? (
                <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-5 bg-[#070709]">
                  <div className="max-w-2xl mx-auto">
                    <NativeTicketsWallet
                      currentUserId={userProfile?.id}
                      onNotify={triggerNotification}
                    />
                  </div>
                </div>
              ) : viewMode === 'share_earn' ? (
                <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-5 bg-[#070709]">
                  <div className="max-w-2xl mx-auto">
                    <ShareEarnDashboard onNotify={triggerNotification} />
                  </div>
                </div>
              ) : viewMode === 'street_team' ? (
                <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-5 bg-[#070709]">
                  <div className="max-w-4xl mx-auto">
                    <StreetTeamHub
                      mode="fan"
                      currentUserId={userProfile?.id}
                      onNotify={triggerNotification}
                    />
                  </div>
                </div>
              ) : viewMode === 'single' ? (
                /* ======================== 1. UPCOMING SINGLE SHOWS & FESTIVALS VIEW ======================== */
                <div className="flex-1 min-h-0 min-w-0 flex flex-col md:flex-row overflow-hidden w-full h-full">
                  {/* Left Column: Events Grid / List (Hidden on mobile when detailed view is open) */}
                  <div className={`${mobileDetailOpen ? 'hidden md:block' : 'block'} flex-1 min-h-0 min-w-0 h-full overflow-y-auto overscroll-contain p-3.5 sm:p-5 space-y-3.5 bg-[#070709] scrollbar-thin scrollbar-thumb-zinc-800 scrollbar-track-transparent`}>
                    {singleShowsList.length === 0 ? (
                      <div className="h-full min-h-[300px] flex flex-col items-center justify-center text-center p-6 space-y-3">
                        <div className="w-12 h-12 rounded-xl bg-[#111116] border border-white/[0.08] flex items-center justify-center text-zinc-500">
                          <Filter className="w-5 h-5" />
                        </div>
                        <div>
                          <h4 className="text-white font-mono font-bold text-sm">No Events Match Your Filters</h4>
                          <p className="text-xs font-mono text-zinc-500 max-w-sm mt-1">
                            Try expanding your search query, selecting "All Locations", or clearing active date restrictions.
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setSearchQuery('');
                            setSelectedCityFilter('all');
                            setMapFilterGenre('all');
                            setDateFilter('all');
                            setVerifiedOnly(false);
                            setTicketOnly(false);
                          }}
                          className={`px-3.5 py-1.5 rounded-lg bg-[#111116] hover:bg-white/[0.06] text-xs font-mono font-semibold border cursor-pointer ${workspaceTheme.text} ${workspaceTheme.border}`}
                        >
                          Clear All Filters
                        </button>
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5 pb-8 sm:pb-0">
                        {singleShowsList.map((evt, idx) => {
                          const isSelected = selectedMapEvent?.id === evt.id;
                          const isTonight = evt.date.toLowerCase().includes('tonight');
                          const isTomorrow = evt.date.toLowerCase().includes('tomorrow');
                          const cardFlyerUrl = evt.flyerUrl || evt.flyer_url || '';

                          return (
                            <div
                              key={`single-show-${evt.id || 'show'}-${idx}`}
                              onClick={() => {
                                setSelectedMapEvent(evt);
                                onSelectEvent?.(evt);
                                setMobileDetailOpen(true);
                              }}
                              className={`group rounded-xl p-4 transition-colors cursor-pointer relative overflow-hidden flex flex-col justify-between border ${
                                isSelected
                                  ? `bg-[#111116] ${workspaceTheme.borderStrong}`
                                  : 'bg-[#0d0d11] border-white/[0.08] hover:border-white/[0.16]'
                              }`}
                            >
                              {cardFlyerUrl && (
                                <div
                                  className="absolute inset-0 pointer-events-none select-none z-0 overflow-hidden"
                                  data-testid="show-card-flyer-bg"
                                >
                                  <img
                                    src={cardFlyerUrl}
                                    alt=""
                                    aria-hidden="true"
                                    referrerPolicy="no-referrer"
                                    className="w-full h-full object-cover object-center opacity-[0.18] group-hover:opacity-[0.24] group-hover:scale-[1.02] transition-all duration-500"
                                  />
                                  <div className="absolute inset-0 bg-gradient-to-t from-[#0d0d11]/95 via-[#0d0d11]/60 to-[#0d0d11]/70" />
                                </div>
                              )}

                              {/* Top Scannable Metadata Row */}
                              <div className="relative z-10 flex items-start justify-between gap-2 mb-2.5">
                                <div className="flex items-center gap-1.5 flex-wrap text-[10.5px] font-mono min-w-0">
                                  {isTonight ? (
                                    <span className="text-rose-400 font-bold inline-flex items-center gap-1 uppercase">
                                      <Flame className="w-3 h-3" /> Tonight
                                    </span>
                                  ) : isTomorrow ? (
                                    <span className="text-amber-300 font-bold uppercase">Tomorrow</span>
                                  ) : (
                                    <span className="text-zinc-200 font-semibold tabular-nums">{evt.date}</span>
                                  )}

                                  {(evt.isFestival || isMultiDayFestivalShow(evt)) && !(evt.totalTourDates && evt.totalTourDates > 1) ? (
                                    <>
                                      <span className="text-zinc-600">·</span>
                                      <span
                                        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-amber-500/10 border border-amber-500/30 text-amber-300 font-semibold"
                                        title="Festival event"
                                      >
                                        Festival
                                      </span>
                                    </>
                                  ) : evt.isTourStop || evt.tour_name ? (
                                    <>
                                      <span className="text-zinc-600">·</span>
                                      <span
                                        className="text-purple-300 font-semibold"
                                        title={
                                          evt.totalTourDates && evt.totalTourDates > 1
                                            ? `Part of ${evt.totalTourDates}-city tour: "${evt.tourName || evt.tour_name}". Showing nearest date.`
                                            : 'Tour stop'
                                        }
                                      >
                                        Tour Stop
                                        {evt.isClosestTourStop && evt.totalTourDates && evt.totalTourDates > 1
                                          ? ' (Nearest)'
                                          : ''}
                                      </span>
                                    </>
                                  ) : null}

                                  <span className="text-zinc-600">·</span>
                                  {evt.isPersonallyBooked || evt.verified ? (
                                    <span
                                      className="text-emerald-400 inline-flex items-center gap-1"
                                      title="Verified show booked by official promoter/venue"
                                    >
                                      <ShieldCheck className="w-3 h-3" /> Official
                                    </span>
                                  ) : (
                                    <span
                                      className="text-zinc-400 inline-flex items-center gap-1"
                                      title="Community submitted show by fan/band contributor"
                                    >
                                      <Award className="w-3 h-3 text-amber-400" /> Community
                                    </span>
                                  )}

                                  {evt.genre && (
                                    <>
                                      <span className="text-zinc-600">·</span>
                                      <span className="text-zinc-400 truncate max-w-[140px]">{evt.genre}</span>
                                    </>
                                  )}
                                </div>

                                <span className="text-emerald-400 font-mono font-bold text-xs shrink-0 tabular-nums">
                                  {evt.price}
                                </span>
                              </div>

                              {/* Headliner & Title */}
                              {(() => {
                                const isStandaloneFestCard =
                                  Boolean(evt.isStandaloneFestival || evt.isFestival || isMultiDayFestivalShow(evt)) &&
                                  !(evt.totalTourDates && evt.totalTourDates > 1);
                                const festHeading = isStandaloneFestCard ? resolveFestivalCardHeading(evt) : null;
                                const cardDisplayTitle = festHeading
                                  ? festHeading.title
                                  : getCommunityShowDisplayTitle(evt, evt.headliner);
                                const cleanHeadliner = getCleanHeadlinerForShow(evt) || evt.headliner;
                                return (
                                  <div className="relative z-10 space-y-1 mb-2.5">
                                    <h3 className={`text-sm sm:text-base font-black text-white transition-colors font-mono tracking-tight leading-snug ${workspaceTheme.hoverText}`}>
                                      {cardDisplayTitle}
                                    </h3>
                                    {isStandaloneFestCard && festHeading?.subtitle ? (
                                      <p className="text-[11px] font-mono text-amber-300/90 font-semibold truncate">
                                        {festHeading.subtitleLabel}: {festHeading.subtitle}
                                      </p>
                                    ) : !isStandaloneFestCard && evt.tour_name && !cleanHeadliner.toLowerCase().includes(evt.tour_name.toLowerCase()) && evt.tour_name.toLowerCase() !== 'tour show' ? (
                                      <p className={`text-[11px] font-mono font-semibold truncate ${workspaceTheme.textMuted}`}>
                                        Tour: {evt.tour_name}
                                      </p>
                                    ) : null}
                                    <div className="flex items-center gap-1.5 text-zinc-400 text-xs font-mono">
                                      <Building className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                                      <span className="text-zinc-200 font-semibold truncate">{evt.venue}</span>
                                      <span className="text-zinc-600">·</span>
                                      <span className="text-zinc-400 truncate">{evt.city}</span>
                                    </div>
                                  </div>
                                );
                              })()}

                              {/* Support Bands Lineup */}
                              {evt.support && evt.support.length > 0 && (
                                <div className="relative z-10 mb-3">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="text-[10px] font-mono text-zinc-500 uppercase font-semibold">
                                      w/
                                    </span>
                                    {evt.support.map((band: string, bIdx: number) => (
                                      <button
                                        key={`supp-${band}-${bIdx}`}
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          setSearchQuery(band);
                                          triggerNotification?.(`Filtered by lineup band: "${band}"`);
                                        }}
                                        className="text-[10.5px] font-mono px-2 py-0.5 rounded-md bg-[#111116] border border-white/[0.08] text-zinc-300 hover:text-white hover:border-white/[0.2] transition-colors cursor-pointer"
                                        title={`Filter shows with ${band}`}
                                      >
                                        {band}
                                      </button>
                                    ))}
                                  </div>
                                </div>
                              )}

                              {/* Quick Jump to Full Tour Itinerary if part of a tour package */}
                              {evt.isTourStop && evt.totalTourDates && evt.totalTourDates > 1 && (
                                <div className="relative z-10 mb-2.5">
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setViewMode('tours');
                                      if (evt.tourId) {
                                        setExpandedTourIds(prev => new Set(prev).add(evt.tourId));
                                      }
                                      triggerNotification?.(`Opened tour itinerary for "${evt.tourName || evt.headliner}" (${evt.totalTourDates} dates)`);
                                    }}
                                    className="w-full py-1.5 px-2.5 rounded-lg bg-[#111116] hover:bg-white/[0.06] text-purple-300 border border-purple-500/30 text-[10.5px] font-mono font-semibold flex items-center justify-between transition-colors cursor-pointer"
                                    title="Switch to Upcoming Tours tab and drop down the full itinerary"
                                  >
                                    <span className="flex items-center gap-1.5 tabular-nums">
                                      <Radio className="w-3.5 h-3.5 text-purple-400" />
                                      <span>Tour Route ({evt.totalTourDates} Dates)</span>
                                    </span>
                                    <span className="text-[10px] text-purple-400 inline-flex items-center gap-0.5">
                                      View All Dates <ChevronRight className="w-3 h-3" />
                                    </span>
                                  </button>
                                </div>
                              )}

                              {/* Card Bottom: Doors, RSVP Pit, Google Cal & Action CTA */}
                              <div className="relative z-10 pt-2.5 border-t border-white/[0.06] flex items-center justify-between mt-auto flex-wrap gap-1.5">
                                <span className="text-[10.5px] font-mono text-zinc-400 flex items-center gap-1 tabular-nums">
                                  <Clock className="w-3 h-3 text-zinc-500" /> {evt.time}
                                </span>

                                <div className="flex items-center gap-1.5 flex-wrap">
                                  {/* RSVP Pit List Toggle */}
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      toggleShowRsvp(evt.id, getCommunityShowDisplayTitle(evt, evt.headliner));
                                    }}
                                    className={`px-2 py-1 rounded-lg text-[10px] font-mono font-semibold uppercase transition-colors flex items-center gap-1 cursor-pointer border ${
                                      rsvpedShowIds.has(evt.id)
                                        ? 'bg-rose-500/15 text-rose-300 border-rose-500/40'
                                        : 'bg-[#111116] hover:bg-white/[0.06] text-zinc-400 hover:text-white border-white/[0.08]'
                                    }`}
                                    title={rsvpedShowIds.has(evt.id) ? 'You are in the pit list' : 'RSVP and join pit list'}
                                  >
                                    <Flame className={`w-3 h-3 ${rsvpedShowIds.has(evt.id) ? 'text-rose-400' : 'text-zinc-500'}`} />
                                    <span>{rsvpedShowIds.has(evt.id) ? 'In Pit' : 'Pit RSVP'}</span>
                                  </button>

                                  {/* Add to Google Calendar Link */}
                                  <a
                                    href={getGoogleCalendarUrl(evt)}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    onClick={(e) => e.stopPropagation()}
                                    className="p-1.5 rounded-lg bg-[#111116] hover:bg-white/[0.06] text-zinc-400 hover:text-zinc-100 border border-white/[0.08] transition-colors"
                                    title="Add show date to Google Calendar"
                                  >
                                    <Calendar className="w-3.5 h-3.5" />
                                  </a>

                                  {evt.ticketUrl ? (
                                    <a
                                      href={evt.ticketUrl}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      onClick={(e) => e.stopPropagation()}
                                      className={`px-2.5 py-1 rounded-lg text-[10px] font-mono font-bold uppercase transition-colors flex items-center gap-1 ${workspaceTheme.ctaSolid}`}
                                    >
                                      <Ticket className="w-3 h-3" /> Tickets
                                    </a>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setSelectedMapEvent(evt);
                                        onSelectEvent?.(evt);
                                        setMobileDetailOpen(true);
                                      }}
                                      className="px-2.5 py-1 bg-[#111116] hover:bg-white/[0.06] text-zinc-200 border border-white/[0.08] rounded-lg text-[10px] font-mono font-semibold uppercase transition-colors cursor-pointer"
                                    >
                                      Details
                                    </button>
                                  )}

                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setSelectedMapEvent(evt);
                                      onSelectEvent?.(evt);
                                      setMobileDetailOpen(true);
                                    }}
                                    className="p-1 rounded-lg text-zinc-400 hover:text-white hover:bg-white/[0.06] flex items-center gap-0.5 font-mono text-[10px] cursor-pointer"
                                    title="View Full Show Dossier"
                                  >
                                    <ChevronRight className="w-4 h-4" />
                                  </button>
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Right Column: Selected Show Detail Panel (Rich Dossier) */}
                  <div className={`${mobileDetailOpen ? 'flex' : 'hidden md:flex'} w-full md:w-80 lg:w-96 bg-[#0a0a0d] border-t md:border-t-0 md:border-l border-white/[0.08] p-4 sm:p-5 flex-col justify-between overflow-y-auto overscroll-contain shrink-0 min-h-0 h-full scrollbar-thin scrollbar-thumb-zinc-800 scrollbar-track-transparent`}>
                    {/* Mobile Back Button */}
                    <div className="flex items-center justify-between pb-3 mb-2 border-b border-white/[0.08] md:hidden shrink-0">
                      <button
                        type="button"
                        onClick={() => setMobileDetailOpen(false)}
                        className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg border font-mono text-xs font-semibold cursor-pointer transition-colors ${workspaceTheme.bgSoft} ${workspaceTheme.border} ${workspaceTheme.text}`}
                      >
                        <ArrowLeft className="w-4 h-4" /> Back to All Shows
                      </button>
                      <span className="text-[10px] font-mono text-zinc-500 uppercase font-semibold">Show Dossier</span>
                    </div>

                    {activeEvent ? (
                      <div className="space-y-4 pb-8 sm:pb-0">
                        {/* Event Flyer / Photo Banner */}
                        {activeEvent.flyerUrl && (
                          <div className="w-full h-36 rounded-xl overflow-hidden bg-[#070709] border border-white/[0.08] relative group">
                            <img
                              src={activeEvent.flyerUrl}
                              alt={activeEvent.title}
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
                            />
                            <div className="absolute inset-0 bg-gradient-to-t from-[#070709]/95 via-[#070709]/30 to-transparent" />
                            <div className="absolute bottom-2.5 left-3 right-3 flex items-center justify-between text-[11px] font-mono font-semibold text-white">
                              <span className="truncate">{activeEvent.city}</span>
                              <span className="text-emerald-400 font-bold tabular-nums shrink-0 ml-2">
                                {activeEvent.price}
                              </span>
                            </div>
                          </div>
                        )}

                        <div>
                          <div className={`flex items-center gap-1.5 text-[10.5px] font-mono uppercase tracking-wider font-semibold mb-1 flex-wrap ${workspaceTheme.text}`}>
                            {activeEvent.verified && <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />}
                            {(activeEvent.isFestival || isMultiDayFestivalShow(activeEvent)) && (
                              <span className="px-1.5 py-0.5 rounded-md bg-amber-500/10 border border-amber-500/30 text-amber-300 text-[10px] font-semibold normal-case tracking-normal">
                                Festival
                              </span>
                            )}
                            <span>{activeEvent.genre}</span>
                          </div>
                          <h3 className="text-base font-black text-white font-mono leading-tight">
                            {activeEvent.isStandaloneFestival || isMultiDayFestivalShow(activeEvent)
                              ? resolveFestivalCardHeading(activeEvent).title
                              : activeEvent.title}
                          </h3>
                        </div>

                        {/* Tour Date Banner if part of a multi-city tour */}
                        {(activeEvent.isTourStop || activeEvent.tour_name || activeEvent.tourName) &&
                          !activeEvent.isStandaloneFestival &&
                          !((activeEvent.isFestival || isMultiDayFestivalShow(activeEvent)) && !(activeEvent.totalTourDates && activeEvent.totalTourDates > 1)) && (
                          <div className="bg-[#111116] border border-purple-500/35 p-3 rounded-xl flex items-center justify-between gap-2">
                            <div className="space-y-0.5 min-w-0">
                              <div className="flex items-center gap-1.5 text-purple-300 font-mono font-semibold text-[10.5px] uppercase">
                                <Radio className="w-3.5 h-3.5 text-purple-400 shrink-0" />
                                <span className="truncate">Official Tour Package</span>
                              </div>
                              <p className="text-[11px] font-mono text-zinc-300 truncate">
                                Part of <strong className="text-white">{activeEvent.tourName || activeEvent.tour_name}</strong>
                                {activeEvent.totalTourDates ? ` (${activeEvent.totalTourDates} Dates)` : ''}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                setViewMode('tours');
                                if (activeEvent.tourId) {
                                  setExpandedTourIds(prev => new Set(prev).add(activeEvent.tourId));
                                }
                                triggerNotification?.(`Opened tour route for "${activeEvent.tourName || activeEvent.headliner}"`);
                              }}
                              className="px-2.5 py-1.5 rounded-lg bg-purple-700 hover:bg-purple-600 text-white font-mono font-bold text-[10px] uppercase shrink-0 cursor-pointer transition-colors"
                            >
                              Tour Route
                            </button>
                          </div>
                        )}

                        {/* Quick Spec Box */}
                        <div className="space-y-2 bg-[#111116] p-3.5 rounded-xl border border-white/[0.08] text-xs font-mono">
                          <div className="flex items-center gap-2 text-zinc-200">
                            <Building className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                            <span>
                              {activeEvent.venue} · {activeEvent.city}
                            </span>
                          </div>
                          <div className="flex items-center gap-2 text-zinc-300 tabular-nums">
                            <Calendar className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                            <span>{activeEvent.date}</span>
                          </div>
                          <div className="flex items-center gap-2 text-zinc-300 tabular-nums">
                            <Clock className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                            <span>{activeEvent.time}</span>
                          </div>
                          <div className="flex items-center gap-2 text-zinc-300 tabular-nums">
                            <Ticket className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                            <span>Admission: <strong className="text-emerald-400">{activeEvent.price}</strong></span>
                          </div>
                        </div>

                        {/* Description */}
                        {activeEvent.description && (
                          <div className="bg-[#0d0d11] p-3.5 rounded-xl border border-white/[0.06]">
                            <span className="text-[10px] font-mono text-zinc-500 uppercase font-semibold block mb-1">
                              Show Details
                            </span>
                            <p className="text-xs text-zinc-300 font-mono leading-relaxed">
                              {activeEvent.description}
                            </p>
                          </div>
                        )}

                        {/* Full Lineup */}
                        {activeEvent.support && activeEvent.support.length > 0 && (
                          <div>
                            <span className="text-[10px] font-mono text-zinc-500 uppercase font-semibold block mb-1.5">
                              Lineup & Support
                            </span>
                            <div className="flex flex-wrap gap-1.5">
                              <span className={`px-2 py-0.5 rounded-md border text-xs font-mono font-bold ${workspaceTheme.badge}`}>
                                {activeEvent.headliner} (Headliner)
                              </span>
                              {activeEvent.support.map((act: string, i: number) => (
                                <button
                                  key={`dossier-act-${act}-${i}`}
                                  type="button"
                                  onClick={() => {
                                    setSearchQuery(act);
                                    triggerNotification?.(`Filtered shows by "${act}"`);
                                  }}
                                  className="px-2 py-0.5 rounded-md bg-[#111116] text-zinc-300 text-xs font-mono border border-white/[0.08] hover:border-white/[0.2] hover:text-white transition-colors cursor-pointer"
                                >
                                  {act}
                                </button>
                              ))}
                            </div>
                          </div>
                        )}

                        {/* CTAs */}
                        <div className="pt-2 space-y-2">
                          <button
                            type="button"
                            onClick={() => handleOpenFullEventPage(activeEvent, 'info')}
                            className={`w-full font-mono uppercase font-bold text-xs py-2.5 rounded-xl transition-colors flex items-center justify-center gap-2 cursor-pointer ${workspaceTheme.ctaSolid}`}
                          >
                            <Sparkles className="w-4 h-4" /> Open Full Event Page
                          </button>

                          <button
                            type="button"
                            onClick={() => handleOpenFullEventPage(activeEvent, 'chat')}
                            className="w-full bg-[#111116] hover:bg-white/[0.06] text-rose-300 hover:text-rose-200 font-mono uppercase font-bold text-xs py-2.5 rounded-xl transition-colors flex items-center justify-center gap-2 cursor-pointer border border-rose-500/35"
                          >
                            <MessageSquare className="w-4 h-4 text-rose-400" /> Enter Venue Pit Wall (Live Chat)
                          </button>

                          {(() => {
                            const externalUrl = getExternalTicketUrl(activeEvent);
                            const externalProvider = getExternalTicketProviderName(externalUrl);
                            if (externalUrl) {
                              return (
                                <div className="space-y-2 pt-1">
                                  <div className="p-2.5 rounded-xl bg-amber-950/25 border border-amber-500/30 flex items-start gap-2 text-[10.5px] font-mono text-amber-200/90 leading-snug">
                                    <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
                                    <span>
                                      Tickets sold off-platform via <strong className="text-white">{externalProvider}</strong>. Nexus Core does not track external purchases or issue scannable QR entry codes for them.
                                    </span>
                                  </div>
                                  <a
                                    href={externalUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="w-full bg-[#111116] hover:bg-white/[0.06] text-amber-300 border border-amber-500/35 font-mono uppercase font-bold text-xs py-2.5 rounded-xl transition-colors flex items-center justify-center gap-2"
                                  >
                                    <ExternalLink className="w-3.5 h-3.5" />
                                    <span>Buy Tickets on {externalProvider}</span>
                                  </a>
                                </div>
                              );
                            }
                            return (
                              <button
                                type="button"
                                onClick={() => handleOpenFullEventPage(activeEvent, 'info')}
                                className="w-full bg-[#111116] hover:bg-white/[0.06] text-zinc-200 hover:text-white border border-white/[0.09] font-mono uppercase font-bold text-xs py-2.5 rounded-xl transition-colors flex items-center justify-center gap-2 cursor-pointer"
                              >
                                <Ticket className="w-4 h-4" /> View Box Office & Passes
                              </button>
                            );
                          })()}
                        </div>
                      </div>
                    ) : (
                      <div className="h-full flex flex-col items-center justify-center text-center p-4 space-y-2">
                        <Calendar className="w-8 h-8 text-zinc-700" />
                        <p className="text-xs font-mono text-zinc-500">
                          Select an event from the list to view full lineup, venue info & tickets.
                        </p>
                      </div>
                    )}
                  </div>
                </div>
              ) : viewMode === 'festivals' ? (
                /* ======================== 2. UPCOMING FESTIVALS & OPEN AIRS VIEW ======================== */
                <div className="flex-1 min-h-0 min-w-0 flex flex-col md:flex-row overflow-hidden w-full h-full">
                  {/* Left Column: Festivals Grid */}
                  <div className={`${mobileDetailOpen ? 'hidden md:block' : 'block'} flex-1 min-h-0 min-w-0 h-full overflow-y-auto overscroll-contain p-3.5 sm:p-5 space-y-3.5 bg-[#070709] scrollbar-thin scrollbar-thumb-zinc-800 scrollbar-track-transparent`}>
                    {festivalsList.length === 0 ? (
                      <div className="h-full min-h-[300px] flex flex-col items-center justify-center text-center p-6 space-y-3">
                        <div className="w-12 h-12 rounded-xl bg-[#111116] border border-white/[0.08] flex items-center justify-center text-amber-400">
                          <Sparkles className="w-5 h-5" />
                        </div>
                        <div>
                          <h4 className="text-white font-mono font-bold text-sm">No Festivals Match Your Filters</h4>
                          <p className="text-xs font-mono text-zinc-500 max-w-sm mt-1">
                            Try clearing your search or location filter to browse all upcoming metal festivals, open airs, and festival tour appearances.
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setSearchQuery('');
                            setSelectedCityFilter('all');
                            setMapFilterGenre('all');
                            setDateFilter('all');
                            setVerifiedOnly(false);
                            setTicketOnly(false);
                          }}
                          className={`px-3.5 py-1.5 rounded-lg bg-[#111116] hover:bg-white/[0.06] text-xs font-mono font-semibold border cursor-pointer ${workspaceTheme.text} ${workspaceTheme.border}`}
                        >
                          Clear All Filters
                        </button>
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5 pb-8 sm:pb-0">
                        {festivalsList.map((evt, idx) => {
                          const isSelected = activeFestivalEvent?.id === evt.id;
                          const isTonight = (evt.date || '').toLowerCase().includes('tonight');
                          const isTomorrow = (evt.date || '').toLowerCase().includes('tomorrow');
                          const cardFlyerUrl = evt.flyerUrl || evt.flyer_url || '';
                          const festHeading = resolveFestivalCardHeading(evt);

                          return (
                            <div
                              key={`festival-card-${evt.id || 'fest'}-${idx}`}
                              data-testid="festival-directory-card"
                              onClick={() => {
                                setSelectedMapEvent(evt);
                                onSelectEvent?.(evt);
                                setMobileDetailOpen(true);
                              }}
                              className={`group rounded-xl p-4 transition-colors cursor-pointer relative overflow-hidden flex flex-col justify-between border ${
                                isSelected
                                  ? `bg-[#111116] ${workspaceTheme.borderStrong}`
                                  : 'bg-[#0d0d11] border-white/[0.08] hover:border-white/[0.16]'
                              }`}
                            >
                              {cardFlyerUrl && (
                                <div
                                  className="absolute inset-0 pointer-events-none select-none z-0 overflow-hidden"
                                  data-testid="festival-card-flyer-bg"
                                >
                                  <img
                                    src={cardFlyerUrl}
                                    alt=""
                                    aria-hidden="true"
                                    referrerPolicy="no-referrer"
                                    className="w-full h-full object-cover object-center opacity-[0.18] group-hover:opacity-[0.24] group-hover:scale-[1.02] transition-all duration-500"
                                  />
                                  <div className="absolute inset-0 bg-gradient-to-t from-[#0d0d11]/95 via-[#0d0d11]/60 to-[#0d0d11]/70" />
                                </div>
                              )}

                              {/* Top Metadata Row */}
                              <div className="relative z-10 flex items-start justify-between gap-2 mb-2.5">
                                <div className="flex items-center gap-1.5 flex-wrap text-[10.5px] font-mono min-w-0">
                                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-amber-500/10 border border-amber-500/30 text-amber-300 font-semibold">
                                    <Sparkles className="w-2.5 h-2.5" /> Festival
                                  </span>

                                  <span className="text-zinc-600">·</span>
                                  {isTonight ? (
                                    <span className="text-rose-400 font-bold inline-flex items-center gap-1 uppercase">
                                      <Flame className="w-3 h-3" /> Tonight
                                    </span>
                                  ) : isTomorrow ? (
                                    <span className="text-amber-300 font-bold uppercase">Tomorrow</span>
                                  ) : (
                                    <span className="text-zinc-200 font-semibold tabular-nums">{evt.date}</span>
                                  )}

                                  {evt.isTourStop && evt.tourName && (
                                    <>
                                      <span className="text-zinc-600">·</span>
                                      <span className="text-purple-300 font-semibold truncate max-w-[160px]" title={`Also part of ${evt.tourName}`}>
                                        Tour Date
                                      </span>
                                    </>
                                  )}

                                  {evt.genre && (
                                    <>
                                      <span className="text-zinc-600">·</span>
                                      <span className="text-zinc-400 truncate max-w-[140px]">{evt.genre}</span>
                                    </>
                                  )}
                                </div>

                                <span className="text-emerald-400 font-mono font-bold text-xs shrink-0 tabular-nums">
                                  {evt.price}
                                </span>
                              </div>

                              {/* Festival Title, Headliner / Featuring Line & Venue */}
                              <div className="relative z-10 space-y-1 mb-2.5">
                                <h3 className={`text-sm sm:text-base font-black text-white transition-colors font-mono tracking-tight leading-snug ${workspaceTheme.hoverText}`}>
                                  {festHeading.title}
                                </h3>
                                {festHeading.subtitle && (
                                  <p className="text-[11px] font-mono text-amber-300/90 font-semibold truncate">
                                    {festHeading.subtitleLabel}: {festHeading.subtitle}
                                  </p>
                                )}
                                <div className="flex items-center gap-1.5 text-zinc-400 text-xs font-mono">
                                  <Building className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                                  <span className="text-zinc-200 font-semibold truncate">{evt.venue}</span>
                                  <span className="text-zinc-600">·</span>
                                  <span className="text-zinc-400 truncate">{evt.city}</span>
                                </div>
                              </div>

                              {/* Support Lineup */}
                              {evt.support && evt.support.length > 0 && (
                                <div className="relative z-10 mb-3">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="text-[10px] font-mono text-zinc-500 uppercase font-semibold">
                                      w/
                                    </span>
                                    {evt.support.slice(0, 6).map((band: string, bIdx: number) => (
                                      <button
                                        key={`fest-supp-${band}-${bIdx}`}
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          setSearchQuery(band);
                                          triggerNotification?.(`Filtered festivals by "${band}"`);
                                        }}
                                        className="text-[10.5px] font-mono px-2 py-0.5 rounded-md bg-[#111116] border border-white/[0.08] text-zinc-300 hover:text-white hover:border-white/[0.2] transition-colors cursor-pointer"
                                      >
                                        {band}
                                      </button>
                                    ))}
                                    {evt.support.length > 6 && (
                                      <span className="text-[10px] font-mono text-zinc-500 tabular-nums">
                                        +{evt.support.length - 6} more
                                      </span>
                                    )}
                                  </div>
                                </div>
                              )}

                              {/* Parent Tour Link if this festival stop is also part of a multi-city tour */}
                              {evt.isTourStop && evt.totalTourDates && evt.totalTourDates > 1 && (
                                <div className="relative z-10 mb-2.5">
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setViewMode('tours');
                                      if (evt.tourId) {
                                        setExpandedTourIds(prev => new Set(prev).add(evt.tourId));
                                      }
                                      triggerNotification?.(`Opened parent tour "${evt.tourName}" (${evt.totalTourDates} dates)`);
                                    }}
                                    className="w-full py-1.5 px-2.5 rounded-lg bg-[#111116] hover:bg-white/[0.06] text-purple-300 border border-purple-500/30 text-[10.5px] font-mono font-semibold flex items-center justify-between gap-2 transition-colors cursor-pointer"
                                    title="View full parent tour schedule in Tours tab"
                                  >
                                    <span className="flex items-center gap-1.5 truncate tabular-nums">
                                      <Radio className="w-3.5 h-3.5 text-purple-400 shrink-0" />
                                      <span className="truncate">
                                        {evt.tourName} ({evt.totalTourDates} Dates)
                                      </span>
                                    </span>
                                    <span className="text-[10px] text-purple-400 inline-flex items-center gap-0.5 shrink-0">
                                      View Tour <ChevronRight className="w-3 h-3" />
                                    </span>
                                  </button>
                                </div>
                              )}

                              {/* Card Bottom Row */}
                              <div className="relative z-10 pt-2.5 border-t border-white/[0.06] flex items-center justify-between mt-auto flex-wrap gap-1.5">
                                <span className="text-[10.5px] font-mono text-zinc-400 flex items-center gap-1 tabular-nums">
                                  <Clock className="w-3 h-3 text-zinc-500" /> {evt.time}
                                </span>

                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      toggleShowRsvp(evt.id, festHeading.title);
                                    }}
                                    className={`px-2 py-1 rounded-lg text-[10px] font-mono font-semibold uppercase transition-colors flex items-center gap-1 cursor-pointer border ${
                                      rsvpedShowIds.has(evt.id)
                                        ? 'bg-rose-500/15 text-rose-300 border-rose-500/40'
                                        : 'bg-[#111116] hover:bg-white/[0.06] text-zinc-400 hover:text-white border-white/[0.08]'
                                    }`}
                                  >
                                    <Flame className={`w-3 h-3 ${rsvpedShowIds.has(evt.id) ? 'text-rose-400' : 'text-zinc-500'}`} />
                                    <span>{rsvpedShowIds.has(evt.id) ? 'In Pit' : 'Pit RSVP'}</span>
                                  </button>

                                  <a
                                    href={getGoogleCalendarUrl(evt)}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    onClick={(e) => e.stopPropagation()}
                                    className="p-1.5 rounded-lg bg-[#111116] hover:bg-white/[0.06] text-zinc-400 hover:text-zinc-100 border border-white/[0.08] transition-colors"
                                    title="Add festival date to Google Calendar"
                                  >
                                    <Calendar className="w-3.5 h-3.5" />
                                  </a>

                                  {evt.ticketUrl ? (
                                    <a
                                      href={evt.ticketUrl}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      onClick={(e) => e.stopPropagation()}
                                      className={`px-2.5 py-1 rounded-lg text-[10px] font-mono font-bold uppercase transition-colors flex items-center gap-1 ${workspaceTheme.ctaSolid}`}
                                    >
                                      <Ticket className="w-3 h-3" /> Passes
                                    </a>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setSelectedMapEvent(evt);
                                        onSelectEvent?.(evt);
                                        setMobileDetailOpen(true);
                                      }}
                                      className="px-2.5 py-1 bg-[#111116] hover:bg-white/[0.06] text-zinc-200 border border-white/[0.08] rounded-lg text-[10px] font-mono font-semibold uppercase transition-colors cursor-pointer"
                                    >
                                      Details
                                    </button>
                                  )}
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Right Column: Selected Festival Dossier */}
                  <div className={`${mobileDetailOpen ? 'flex' : 'hidden md:flex'} w-full md:w-80 lg:w-96 bg-[#0a0a0d] border-t md:border-t-0 md:border-l border-white/[0.08] p-4 sm:p-5 flex-col justify-between overflow-y-auto overscroll-contain shrink-0 min-h-0 h-full scrollbar-thin scrollbar-thumb-zinc-800 scrollbar-track-transparent`}>
                    <div className="flex items-center justify-between pb-3 mb-2 border-b border-white/[0.08] md:hidden shrink-0">
                      <button
                        type="button"
                        onClick={() => setMobileDetailOpen(false)}
                        className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg border font-mono text-xs font-semibold cursor-pointer transition-colors ${workspaceTheme.bgSoft} ${workspaceTheme.border} ${workspaceTheme.text}`}
                      >
                        <ArrowLeft className="w-4 h-4" /> Back to Festivals
                      </button>
                      <span className="text-[10px] font-mono text-zinc-500 uppercase font-semibold">Festival Dossier</span>
                    </div>

                    {activeFestivalEvent ? (() => {
                      const activeFestHeading = resolveFestivalCardHeading(activeFestivalEvent);
                      return (
                        <div className="space-y-4 pb-8 sm:pb-0">
                          {activeFestivalEvent.flyerUrl && (
                            <div className="w-full h-36 rounded-xl overflow-hidden bg-[#070709] border border-white/[0.08] relative group">
                              <img
                                src={activeFestivalEvent.flyerUrl}
                                alt={activeFestHeading.title}
                                referrerPolicy="no-referrer"
                                className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
                              />
                              <div className="absolute inset-0 bg-gradient-to-t from-[#070709]/95 via-[#070709]/30 to-transparent" />
                              <div className="absolute bottom-2.5 left-3 right-3 flex items-center justify-between text-[11px] font-mono font-semibold text-white">
                                <span className="truncate">{activeFestivalEvent.city}</span>
                                <span className="text-emerald-400 font-bold tabular-nums shrink-0 ml-2">
                                  {activeFestivalEvent.price}
                                </span>
                              </div>
                            </div>
                          )}

                          <div>
                            <div className={`flex items-center gap-1.5 text-[10.5px] font-mono uppercase tracking-wider font-semibold mb-1.5 flex-wrap ${workspaceTheme.text}`}>
                              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-amber-500/10 border border-amber-500/30 text-amber-300 text-[10px] font-semibold normal-case tracking-normal">
                                <Sparkles className="w-2.5 h-2.5" /> Festival
                              </span>
                              {activeFestivalEvent.verified && <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />}
                              <span>{activeFestivalEvent.genre}</span>
                            </div>
                            <h3 className="text-base font-black text-white font-mono leading-tight">
                              {activeFestHeading.title}
                            </h3>
                            {activeFestHeading.subtitle && (
                              <p className="text-xs font-mono text-amber-300/90 font-semibold mt-1">
                                {activeFestHeading.subtitleLabel}: {activeFestHeading.subtitle}
                              </p>
                            )}
                          </div>

                          {activeFestivalEvent.isTourStop && activeFestivalEvent.totalTourDates && activeFestivalEvent.totalTourDates > 1 && (
                            <div className="bg-[#111116] border border-purple-500/35 p-3 rounded-xl flex items-center justify-between gap-2">
                              <div className="space-y-0.5 min-w-0">
                                <div className="flex items-center gap-1.5 text-purple-300 font-mono font-semibold text-[10.5px] uppercase">
                                  <Radio className="w-3.5 h-3.5 text-purple-400 shrink-0" />
                                  <span className="truncate">Parent Tour Package</span>
                                </div>
                                <p className="text-[11px] font-mono text-zinc-300 truncate">
                                  Part of <strong className="text-white">{activeFestivalEvent.tourName}</strong> ({activeFestivalEvent.totalTourDates} Dates)
                                </p>
                              </div>
                              <button
                                type="button"
                                onClick={() => {
                                  setViewMode('tours');
                                  if (activeFestivalEvent.tourId) {
                                    setExpandedTourIds(prev => new Set(prev).add(activeFestivalEvent.tourId));
                                  }
                                  triggerNotification?.(`Opened tour route for "${activeFestivalEvent.tourName}"`);
                                }}
                                className="px-2.5 py-1.5 rounded-lg bg-purple-700 hover:bg-purple-600 text-white font-mono font-bold text-[10px] uppercase shrink-0 cursor-pointer transition-colors"
                              >
                                Tour Route
                              </button>
                            </div>
                          )}

                          <div className="space-y-2 bg-[#111116] p-3.5 rounded-xl border border-white/[0.08] text-xs font-mono">
                            <div className="flex items-center gap-2 text-zinc-200">
                              <Building className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                              <span>{activeFestivalEvent.venue} · {activeFestivalEvent.city}</span>
                            </div>
                            <div className="flex items-center gap-2 text-zinc-300 tabular-nums">
                              <Calendar className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                              <span>{activeFestivalEvent.date}</span>
                            </div>
                            <div className="flex items-center gap-2 text-zinc-300 tabular-nums">
                              <Clock className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                              <span>{activeFestivalEvent.time}</span>
                            </div>
                            <div className="flex items-center gap-2 text-zinc-300 tabular-nums">
                              <Ticket className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                              <span>Admission: <strong className="text-emerald-400">{activeFestivalEvent.price}</strong></span>
                            </div>
                          </div>

                          {activeFestivalEvent.description && (
                            <div className="bg-[#0d0d11] p-3.5 rounded-xl border border-white/[0.06]">
                              <span className="text-[10px] font-mono text-zinc-500 uppercase font-semibold block mb-1">
                                Festival Details
                              </span>
                              <p className="text-xs text-zinc-300 font-mono leading-relaxed">
                                {activeFestivalEvent.description}
                              </p>
                            </div>
                          )}

                          {activeFestivalEvent.support && activeFestivalEvent.support.length > 0 && (
                            <div>
                              <span className="text-[10px] font-mono text-zinc-500 uppercase font-semibold block mb-1.5">
                                Lineup & Support
                              </span>
                              <div className="flex flex-wrap gap-1.5">
                                {activeFestHeading.subtitle && (
                                  <span className={`px-2 py-0.5 rounded-md border text-xs font-mono font-bold ${workspaceTheme.badge}`}>
                                    {activeFestHeading.subtitle}
                                  </span>
                                )}
                                {activeFestivalEvent.support.map((act: string, i: number) => (
                                  <button
                                    key={`fest-dossier-act-${act}-${i}`}
                                    type="button"
                                    onClick={() => {
                                      setSearchQuery(act);
                                      triggerNotification?.(`Filtered festivals by "${act}"`);
                                    }}
                                    className="px-2 py-0.5 rounded-md bg-[#111116] text-zinc-300 text-xs font-mono border border-white/[0.08] hover:border-white/[0.2] hover:text-white transition-colors cursor-pointer"
                                  >
                                    {act}
                                  </button>
                                ))}
                              </div>
                            </div>
                          )}

                          <div className="pt-2 space-y-2">
                            <button
                              type="button"
                              onClick={() => handleOpenFullEventPage(activeFestivalEvent, 'info')}
                              className={`w-full font-mono uppercase font-bold text-xs py-2.5 rounded-xl transition-colors flex items-center justify-center gap-2 cursor-pointer ${workspaceTheme.ctaSolid}`}
                            >
                              <Sparkles className="w-4 h-4" /> Open Full Event Page
                            </button>

                            <button
                              type="button"
                              onClick={() => handleOpenFullEventPage(activeFestivalEvent, 'chat')}
                              className="w-full bg-[#111116] hover:bg-white/[0.06] text-rose-300 hover:text-rose-200 font-mono uppercase font-bold text-xs py-2.5 rounded-xl transition-colors flex items-center justify-center gap-2 cursor-pointer border border-rose-500/35"
                            >
                              <MessageSquare className="w-4 h-4 text-rose-400" /> Enter Venue Pit Wall (Live Chat)
                            </button>

                            {(() => {
                              const externalUrl = getExternalTicketUrl(activeFestivalEvent);
                              const externalProvider = getExternalTicketProviderName(externalUrl);
                              if (externalUrl) {
                                return (
                                  <a
                                    href={externalUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="w-full bg-[#111116] hover:bg-white/[0.06] text-amber-300 border border-amber-500/35 font-mono uppercase font-bold text-xs py-2.5 rounded-xl transition-colors flex items-center justify-center gap-2"
                                  >
                                    <ExternalLink className="w-3.5 h-3.5" />
                                    <span>Buy Passes on {externalProvider}</span>
                                  </a>
                                );
                              }
                              return (
                                <button
                                  type="button"
                                  onClick={() => handleOpenFullEventPage(activeFestivalEvent, 'info')}
                                  className="w-full bg-[#111116] hover:bg-white/[0.06] text-zinc-200 hover:text-white border border-white/[0.09] font-mono uppercase font-bold text-xs py-2.5 rounded-xl transition-colors flex items-center justify-center gap-2 cursor-pointer"
                                >
                                  <Ticket className="w-4 h-4" /> View Box Office & Passes
                                </button>
                              );
                            })()}
                          </div>
                        </div>
                      );
                    })() : (
                      <div className="h-full flex flex-col items-center justify-center text-center p-4 space-y-2">
                        <Sparkles className="w-8 h-8 text-zinc-700" />
                        <p className="text-xs font-mono text-zinc-500">
                          Select a festival from the list to view full lineup, venue info & passes.
                        </p>
                      </div>
                    )}
                  </div>
                </div>
              ) : viewMode === 'community_archives' ? (
                /* ======================== COMMUNITY ARCHIVES VIEW (2-TAB SPLIT) ======================== */
                <div className="flex-1 min-h-0 min-w-0 flex flex-col md:flex-row overflow-hidden w-full h-full">
                  {/* Left Column: Archive Content */}
                  <div className={`${mobileDetailOpen ? 'hidden md:block' : 'block'} flex-1 min-h-0 min-w-0 h-full overflow-y-auto overscroll-contain p-3.5 sm:p-5 space-y-3.5 bg-[#070709] scrollbar-thin scrollbar-thumb-zinc-800 scrollbar-track-transparent`}>

                    {/* Sub-tab Navigation Bar for Community Archives */}
                    <div className="flex items-center justify-between pb-3 border-b border-white/[0.08] gap-2 flex-wrap sticky top-0 bg-[#070709]/95 backdrop-blur-md z-10 pt-0.5">
                      <div
                        role="tablist"
                        aria-label="Community archives categories"
                        className="flex items-center bg-[#0a0a0d] border border-white/[0.08] rounded-xl p-1 gap-1"
                      >
                        <button
                          type="button"
                          role="tab"
                          aria-selected={archiveSubTab === 'single'}
                          onClick={() => {
                            setArchiveSubTab('single');
                            setMobileDetailOpen(false);
                          }}
                          className={`px-3 py-1.5 rounded-lg text-xs font-mono font-semibold flex items-center gap-1.5 transition-colors cursor-pointer border tabular-nums ${
                            archiveSubTab === 'single'
                              ? 'bg-amber-500/15 text-amber-300 border-amber-500/40'
                              : 'border-transparent text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.04]'
                          }`}
                        >
                          <List className="w-3.5 h-3.5" />
                          <span>Single Shows {archiveSingleShowsList.length > 0 ? `(${archiveSingleShowsList.length})` : ''}</span>
                        </button>
                        <button
                          type="button"
                          role="tab"
                          aria-selected={archiveSubTab === 'tours'}
                          onClick={() => {
                            setArchiveSubTab('tours');
                            setMobileDetailOpen(false);
                          }}
                          className={`px-3 py-1.5 rounded-lg text-xs font-mono font-semibold flex items-center gap-1.5 transition-colors cursor-pointer border tabular-nums ${
                            archiveSubTab === 'tours'
                              ? 'bg-amber-500/15 text-amber-300 border-amber-500/40'
                              : 'border-transparent text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.04]'
                          }`}
                        >
                          <Radio className="w-3.5 h-3.5" />
                          <span>Archived Tours {archiveToursList.length > 0 ? `(${archiveToursList.length})` : ''}</span>
                        </button>
                      </div>

                      <span className="text-[11px] font-mono text-zinc-400 tabular-nums">
                        {archiveSubTab === 'single'
                          ? `${archiveSingleShowsList.length} archived single gigs`
                          : `${archiveToursList.length} concluded multi-city tours`}
                      </span>
                    </div>

                    {/* SUB-TAB 1: ARCHIVED SINGLE SHOWS */}
                    {archiveSubTab === 'single' && (
                      <>
                        {archiveSingleShowsList.length === 0 ? (
                          <div className="h-full min-h-[300px] flex flex-col items-center justify-center text-center p-6 space-y-3">
                            <div className="w-12 h-12 rounded-xl bg-[#111116] border border-white/[0.08] flex items-center justify-center text-amber-400">
                              <History className="w-5 h-5" />
                            </div>
                            <div>
                              <h4 className="text-white font-mono font-bold text-sm">No Archived Single Shows Found</h4>
                              <p className="text-xs font-mono text-zinc-500 max-w-sm mt-1">
                                No past standalone community gigs match your search or filters.
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                setSearchQuery('');
                                setArchiveSearchQuery('');
                                setArchiveYearFilter('all');
                                setSelectedCityFilter('all');
                                setMapFilterGenre('all');
                              }}
                              className="px-3.5 py-1.5 rounded-lg bg-[#111116] hover:bg-white/[0.06] text-xs font-mono font-semibold text-amber-300 border border-amber-500/35 cursor-pointer"
                            >
                              Reset Archive Filters
                            </button>
                          </div>
                        ) : (
                          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5 pb-8 sm:pb-0">
                            {archiveSingleShowsList.map((evt, idx) => {
                              const isSelected = selectedMapEvent?.id === evt.id;
                              const archFlyerUrl = evt.flyerUrl || evt.flyer_url || '';
                              return (
                                <div
                                  key={`comm-arch-${evt.id || 'arch'}-${idx}`}
                                  onClick={() => {
                                    setSelectedMapEvent(evt);
                                    onSelectEvent?.(evt);
                                    setMobileDetailOpen(true);
                                  }}
                                  className={`group rounded-xl p-4 transition-colors cursor-pointer relative overflow-hidden flex flex-col justify-between border ${
                                    isSelected
                                      ? 'bg-[#111116] border-amber-500/55'
                                      : 'bg-[#0d0d11] border-white/[0.08] hover:border-white/[0.16]'
                                  }`}
                                >
                                  {archFlyerUrl && (
                                    <div
                                      className="absolute inset-0 pointer-events-none select-none z-0 overflow-hidden"
                                      data-testid="archive-card-flyer-bg"
                                    >
                                      <img
                                        src={archFlyerUrl}
                                        alt=""
                                        aria-hidden="true"
                                        referrerPolicy="no-referrer"
                                        className="w-full h-full object-cover object-center opacity-[0.18] group-hover:opacity-[0.24] group-hover:scale-[1.02] transition-all duration-500"
                                      />
                                      <div className="absolute inset-0 bg-gradient-to-t from-[#0d0d11]/95 via-[#0d0d11]/60 to-[#0d0d11]/70" />
                                    </div>
                                  )}

                                  {/* Top Scannable Metadata Row */}
                                  <div className="relative z-10 flex items-center justify-between gap-2 mb-2 text-[10.5px] font-mono">
                                    <div className="flex items-center gap-1.5 flex-wrap min-w-0">
                                      <span className="text-amber-300 font-semibold inline-flex items-center gap-1 tabular-nums">
                                        <CheckCircle2 className="w-3 h-3 text-amber-400" /> Concluded · {evt.date}
                                      </span>
                                      <span className="text-zinc-600">·</span>
                                      <span className="text-zinc-400">Community Gig</span>
                                    </div>
                                    <span className="text-[10px] text-zinc-500 uppercase tracking-wider shrink-0">
                                      Archived
                                    </span>
                                  </div>

                                  {/* Headliner & Show Title */}
                                  {(() => {
                                    const archiveTitle = getCommunityShowDisplayTitle(evt, evt.headliner);
                                    const archiveIsFest = isMultiDayFestivalShow(evt);
                                    const archiveHeadliner = getCleanHeadlinerForShow(evt) || evt.headliner;
                                    return (
                                      <div className="relative z-10 space-y-1 mb-2.5">
                                        <h3 className="text-sm sm:text-base font-black text-white group-hover:text-amber-300 transition-colors font-mono tracking-tight leading-snug">
                                          {archiveTitle}
                                        </h3>
                                        {archiveIsFest && archiveHeadliner && archiveHeadliner.toLowerCase() !== archiveTitle.toLowerCase() ? (
                                          <p className="text-xs font-mono text-amber-400/85 font-semibold truncate">
                                            Headlining: {archiveHeadliner}
                                          </p>
                                        ) : evt.show_name && evt.show_name !== archiveTitle && evt.show_name !== evt.headliner ? (
                                          <p className="text-xs font-mono text-amber-400/85 font-semibold truncate">
                                            {evt.show_name}
                                          </p>
                                        ) : null}
                                        <div className="flex items-center gap-1.5 text-zinc-400 text-xs font-mono">
                                          <Building className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                                          <span className="text-zinc-200 font-semibold truncate">{evt.venue}</span>
                                          <span className="text-zinc-600">·</span>
                                          <span className="text-zinc-400 truncate">{evt.city}</span>
                                        </div>
                                      </div>
                                    );
                                  })()}

                                  {/* Description / Archive notes */}
                                  {evt.description && (
                                    <p className="relative z-10 text-[11px] font-mono text-zinc-400 bg-[#070709]/80 border border-white/[0.06] rounded-lg p-2.5 mb-3 line-clamp-2 leading-relaxed">
                                      {evt.description}
                                    </p>
                                  )}

                                  {/* Support Bands Lineup */}
                                  {evt.support && evt.support.length > 0 && (
                                    <div className="relative z-10 mb-3 text-[11px] font-mono text-zinc-400 truncate">
                                      <span className="text-zinc-500 uppercase text-[10px] font-semibold mr-1.5">Bill:</span>
                                      <span className="text-amber-300 font-semibold">{evt.headliner}</span>
                                      {evt.support.map((band: string, bIdx: number) => (
                                        <span key={`comm-supp-${band}-${bIdx}`}> · {band}</span>
                                      ))}
                                    </div>
                                  )}

                                  {/* Card Bottom: Archive Status & Actions */}
                                  <div className="relative z-10 pt-2.5 border-t border-white/[0.06] flex items-center justify-between mt-auto gap-1.5 flex-wrap">
                                    <span className="text-[10px] font-mono text-zinc-500 flex items-center gap-1">
                                      <Clock className="w-3 h-3 text-zinc-600" /> Preserved Record
                                    </span>

                                    <div className="flex items-center gap-1.5 flex-wrap">
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          handleOpenFullEventPage(evt);
                                        }}
                                        className="px-2 py-1 bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/35 rounded-lg text-[10px] font-mono font-semibold uppercase transition-colors flex items-center gap-1 cursor-pointer"
                                      >
                                        <Sparkles className="w-3 h-3" /> Event Page
                                      </button>

                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          handleEditArchiveShow(evt);
                                        }}
                                        className="px-2 py-1 bg-[#111116] hover:bg-white/[0.06] text-zinc-300 hover:text-white border border-white/[0.08] rounded-lg text-[10px] font-mono font-semibold uppercase transition-colors flex items-center gap-1 cursor-pointer"
                                        title="Edit show details in community archive"
                                      >
                                        <Edit3 className="w-3 h-3 text-zinc-400" /> Edit
                                      </button>

                                      {deleteConfirmId === evt.id ? (
                                        <div className="flex items-center gap-1">
                                          <button
                                            type="button"
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              handleDeleteArchiveShow(evt, true);
                                            }}
                                            className="px-2 py-1 bg-rose-600 hover:bg-rose-500 text-white font-mono text-[10px] font-bold uppercase rounded-lg flex items-center gap-1 cursor-pointer"
                                            title="Click to confirm permanent deletion"
                                          >
                                            <Trash2 className="w-3 h-3" /> Confirm Delete
                                          </button>
                                          <button
                                            type="button"
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              setDeleteConfirmId(null);
                                            }}
                                            className="px-1.5 py-1 bg-[#111116] hover:bg-white/[0.08] text-zinc-300 border border-white/[0.08] font-mono text-[10px] font-semibold rounded-lg cursor-pointer"
                                          >
                                            Cancel
                                          </button>
                                        </div>
                                      ) : (
                                        <button
                                          type="button"
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            handleDeleteArchiveShow(evt);
                                          }}
                                          className="px-2 py-1 bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 border border-rose-500/35 rounded-lg text-[10px] font-mono font-semibold uppercase transition-colors flex items-center gap-1 cursor-pointer"
                                          title="Permanently delete this show from archives"
                                        >
                                          <Trash2 className="w-3 h-3 text-rose-400" /> Delete
                                        </button>
                                      )}

                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          setSelectedMapEvent(evt);
                                          onSelectEvent?.(evt);
                                          setMobileDetailOpen(true);
                                        }}
                                        className="p-1 rounded-lg text-zinc-400 hover:text-white hover:bg-white/[0.06] flex items-center gap-0.5 font-mono text-[10px] cursor-pointer"
                                        title="View Archive Dossier"
                                      >
                                        <ChevronRight className="w-4 h-4" />
                                      </button>
                                    </div>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </>
                    )}

                    {/* SUB-TAB 2: ARCHIVED TOURS */}
                    {archiveSubTab === 'tours' && (
                      <>
                        {archiveToursList.length === 0 ? (
                          <div className="h-full min-h-[300px] flex flex-col items-center justify-center text-center p-6 space-y-3">
                            <div className="w-12 h-12 rounded-xl bg-[#111116] border border-white/[0.08] flex items-center justify-center text-amber-400">
                              <Radio className="w-5 h-5" />
                            </div>
                            <div>
                              <h4 className="text-white font-mono font-bold text-sm">No Concluded Tours Found</h4>
                              <p className="text-xs font-mono text-zinc-500 max-w-sm mt-1">
                                No past multi-date tours currently match your search query or location filter.
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                setSearchQuery('');
                                setArchiveSearchQuery('');
                                setArchiveYearFilter('all');
                                setSelectedCityFilter('all');
                                setMapFilterGenre('all');
                              }}
                              className="px-3.5 py-1.5 rounded-lg bg-[#111116] hover:bg-white/[0.06] text-xs font-mono font-semibold text-amber-300 border border-amber-500/35 cursor-pointer"
                            >
                              Reset Archive Filters
                            </button>
                          </div>
                        ) : (
                          <div className="space-y-3.5 pb-8 sm:pb-0">
                            {archiveToursList.map((tour, tIdx) => {
                              const isExpanded = expandedTourIds.has(tour.id);
                              const uniqueCities = Array.from(new Set(tour.stops.map((s: any) => s.city).filter(Boolean)));
                              const citiesPreview = uniqueCities.slice(0, 5).join(' · ') + (uniqueCities.length > 5 ? ` +${uniqueCities.length - 5} more` : '');
                              const isSelected = selectedMapEvent && tour.stops.some((s: any) => s.id === selectedMapEvent.id);
                              const archTourFlyer = tour.flyerUrl || tour.stops.find((s: any) => s.flyerUrl || s.flyer_url)?.flyerUrl || '';

                              return (
                                <div
                                  key={`arch-tour-card-${tour.id || 'tour'}-${tIdx}`}
                                  className={`group rounded-xl p-4 sm:p-5 transition-colors relative overflow-hidden border ${
                                    isSelected
                                      ? 'bg-[#111116] border-amber-500/55'
                                      : 'bg-[#0d0d11] border-white/[0.08] hover:border-white/[0.16]'
                                  }`}
                                >
                                  {archTourFlyer && (
                                    <div
                                      className="absolute inset-0 pointer-events-none select-none z-0 overflow-hidden"
                                      data-testid="archive-tour-card-flyer-bg"
                                    >
                                      <img
                                        src={archTourFlyer}
                                        alt=""
                                        aria-hidden="true"
                                        referrerPolicy="no-referrer"
                                        className="w-full h-full object-cover object-center opacity-[0.18] group-hover:opacity-[0.24] group-hover:scale-[1.02] transition-all duration-500"
                                      />
                                      <div className="absolute inset-0 bg-gradient-to-t from-[#0d0d11]/95 via-[#0d0d11]/60 to-[#0d0d11]/70" />
                                    </div>
                                  )}

                                  {/* Top Metadata & Schedule Toggle */}
                                  <div className="relative z-10 flex items-start justify-between gap-2 mb-2.5">
                                    <div className="flex items-center gap-1.5 flex-wrap text-[10.5px] font-mono tabular-nums">
                                      <span className="text-amber-300 font-semibold inline-flex items-center gap-1">
                                        <History className="w-3 h-3 text-amber-400" /> Concluded Tour
                                      </span>
                                      <span className="text-zinc-600">·</span>
                                      <span className="text-zinc-200 font-semibold">
                                        {tour.stops.length} {tour.stops.length === 1 ? 'Date' : 'Dates'}
                                      </span>
                                      {(tour.startDate || tour.endDate) && (
                                        <>
                                          <span className="text-zinc-600">·</span>
                                          <span className="text-zinc-400">
                                            {tour.startDate}{tour.endDate && tour.endDate !== tour.startDate ? ` — ${tour.endDate}` : ''}
                                          </span>
                                        </>
                                      )}
                                      {tour.genre && (
                                        <>
                                          <span className="text-zinc-600">·</span>
                                          <span className="text-zinc-400">{tour.genre}</span>
                                        </>
                                      )}
                                    </div>

                                    <button
                                      type="button"
                                      onClick={() => toggleTourExpand(tour.id)}
                                      className="px-2.5 py-1 bg-[#111116] hover:bg-white/[0.06] border border-amber-500/35 text-amber-300 text-xs font-mono font-semibold rounded-lg transition-colors flex items-center gap-1 cursor-pointer shrink-0 tabular-nums"
                                    >
                                      <span>{isExpanded ? 'Hide Schedule' : `View Schedule (${tour.stops.length})`}</span>
                                      {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                                    </button>
                                  </div>

                                  {/* Tour Package Title & Headliner */}
                                  <div className="relative z-10 space-y-1 mb-2">
                                    <h3 className="text-base sm:text-lg font-black text-white font-mono tracking-tight">
                                      {tour.tourName}
                                    </h3>
                                    <div className="flex items-center gap-2 text-xs font-mono">
                                      <span className="text-amber-400 font-semibold flex items-center gap-1">
                                        <Music className="w-3.5 h-3.5" /> Headliner: {tour.headliner}
                                      </span>
                                    </div>
                                  </div>

                                  {/* Cities Visited Summary */}
                                  <div className="relative z-10 flex items-center gap-1.5 text-zinc-400 text-xs font-mono mb-3">
                                    <MapPin className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                                    <span className="truncate">{citiesPreview}</span>
                                  </div>

                                  {/* Lineup */}
                                  {tour.supportBands.length > 0 && (
                                    <div className="relative z-10 mb-2 text-[11px] font-mono text-zinc-400">
                                      <span className="text-zinc-500 uppercase text-[10px] font-semibold mr-1.5">
                                        Touring Support:
                                      </span>
                                      <span>{tour.supportBands.join(' · ')}</span>
                                    </div>
                                  )}

                                  {/* Collapsible Full Itinerary Dropdown */}
                                  <AnimatePresence>
                                    {isExpanded && (
                                      <motion.div
                                        initial={{ opacity: 0, height: 0 }}
                                        animate={{ opacity: 1, height: 'auto' }}
                                        exit={{ opacity: 0, height: 0 }}
                                        className="relative z-10 pt-3 border-t border-white/[0.08] space-y-2 mt-3"
                                      >
                                        <div className="flex items-center justify-between text-[10.5px] font-mono text-amber-400 uppercase font-semibold px-1 tabular-nums">
                                          <span>Complete Concluded Itinerary ({tour.stops.length} Dates)</span>
                                          <span className="text-zinc-500 normal-case font-normal">Tap date to view archive dossier</span>
                                        </div>

                                        <div className="space-y-1.5 max-h-72 overflow-y-auto pr-1">
                                          {tour.stops.map((stop: any, sIdx: number) => {
                                            const isStopSelected = selectedMapEvent?.id === stop.id;
                                            return (
                                              <div
                                                key={`arch-tour-stop-${stop.id || sIdx}`}
                                                onClick={() => {
                                                  setSelectedMapEvent(stop);
                                                  onSelectEvent?.(stop);
                                                  setMobileDetailOpen(true);
                                                }}
                                                className={`p-2.5 rounded-lg border transition-colors flex items-center justify-between gap-2 cursor-pointer font-mono ${
                                                  isStopSelected
                                                    ? 'bg-amber-500/10 border-amber-500/50 text-white'
                                                    : 'bg-[#070709] border-white/[0.07] hover:border-white/[0.16] text-zinc-300'
                                                }`}
                                              >
                                                <div className="flex items-center gap-2.5 min-w-0 tabular-nums">
                                                  <span className="text-[10px] text-amber-400/80 font-bold shrink-0 w-6">
                                                    #{sIdx + 1}
                                                  </span>
                                                  <span className="text-amber-300 font-semibold text-xs shrink-0">
                                                    {formatShowDate(stop.date)}
                                                  </span>
                                                  <span className="text-white text-xs truncate">
                                                    {stop.city}
                                                  </span>
                                                  <span className="text-zinc-500 text-xs truncate hidden sm:inline">
                                                    @ {stop.venue}
                                                  </span>
                                                </div>

                                                <div className="flex items-center gap-1.5 shrink-0">
                                                  <button
                                                    type="button"
                                                    onClick={(e) => {
                                                      e.stopPropagation();
                                                      handleOpenFullEventPage(stop);
                                                    }}
                                                    className="px-2 py-0.5 bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/35 rounded-md text-[10px] font-mono font-semibold uppercase transition-colors flex items-center gap-1 cursor-pointer"
                                                  >
                                                    <Sparkles className="w-2.5 h-2.5" /> Event Page
                                                  </button>
                                                  <ChevronRight className="w-3.5 h-3.5 text-zinc-500" />
                                                </div>
                                              </div>
                                            );
                                          })}
                                        </div>
                                      </motion.div>
                                    )}
                                  </AnimatePresence>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </>
                    )}
                  </div>

                  {/* Right Column: Selected Community Archive Detail Panel */}
                  <div className={`${mobileDetailOpen ? 'flex' : 'hidden md:flex'} w-full md:w-80 lg:w-96 bg-[#0a0a0d] border-t md:border-t-0 md:border-l border-white/[0.08] p-4 sm:p-5 flex-col justify-between overflow-y-auto overscroll-contain shrink-0 min-h-0 h-full scrollbar-thin scrollbar-thumb-zinc-800 scrollbar-track-transparent`}>
                    {/* Mobile Back Button */}
                    <div className="flex items-center justify-between pb-3 mb-2 border-b border-white/[0.08] md:hidden shrink-0">
                      <button
                        type="button"
                        onClick={() => setMobileDetailOpen(false)}
                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500/15 border border-amber-500/35 text-amber-300 font-mono text-xs font-semibold cursor-pointer hover:bg-amber-500/25 transition-colors"
                      >
                        <ArrowLeft className="w-4 h-4" /> Back to Community Archives
                      </button>
                      <span className="text-[10px] font-mono text-zinc-500 uppercase font-semibold">Archive Dossier</span>
                    </div>

                    {activeEvent ? (
                      <div className="space-y-4 pb-8 sm:pb-0">
                        {/* Event Flyer / Photo Banner */}
                        {activeEvent.flyerUrl && (
                          <div className="w-full h-36 rounded-xl overflow-hidden bg-[#070709] border border-white/[0.08] relative group">
                            <img
                              src={activeEvent.flyerUrl}
                              alt={activeEvent.title}
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover grayscale-[30%] group-hover:grayscale-0 transition-all duration-500"
                            />
                            <div className="absolute inset-0 bg-gradient-to-t from-[#070709]/95 via-[#070709]/30 to-transparent" />
                            <div className="absolute bottom-2.5 left-3 right-3 flex items-center justify-between text-[11px] font-mono font-semibold text-white">
                              <span className="truncate">{activeEvent.city}</span>
                              <span className="text-amber-300 font-bold uppercase text-[10px] shrink-0 ml-2">
                                Concluded
                              </span>
                            </div>
                          </div>
                        )}

                        <div>
                          <div className="flex items-center gap-1.5 text-amber-400 text-[10.5px] font-mono uppercase tracking-wider font-semibold mb-1 flex-wrap">
                            <CheckCircle2 className="w-3.5 h-3.5 text-amber-400" />
                            <span>Community Show Archive</span>
                            <span className="text-zinc-600">·</span>
                            <span className="text-zinc-400">{activeEvent.genre}</span>
                          </div>
                          <h3 className="text-base font-black text-white font-mono leading-tight">
                            {activeEvent.title}
                          </h3>
                        </div>

                        {/* Quick Spec Box */}
                        <div className="space-y-2 bg-[#111116] p-3.5 rounded-xl border border-white/[0.08] text-xs font-mono">
                          <div className="flex items-center gap-2 text-zinc-200">
                            <Building className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                            <span>
                              {activeEvent.venue} · {activeEvent.city}
                            </span>
                          </div>
                          <div className="flex items-center gap-2 text-zinc-300 tabular-nums">
                            <Calendar className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                            <span>Concluded on {activeEvent.date}</span>
                          </div>
                          <div className="flex items-center gap-2 text-zinc-400">
                            <Tag className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                            <span>Community Booking (Not on promoter roster)</span>
                          </div>
                        </div>

                        {/* Distinction note */}
                        <div className="bg-amber-950/20 border border-amber-500/25 rounded-xl p-3 text-[11px] font-mono text-amber-200/85 leading-relaxed flex items-start gap-2">
                          <Info className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                          <span>
                            This show was submitted by the community and is filed here in the Scene Directory archives rather than your promoter festival archives.
                          </span>
                        </div>

                        {/* Description */}
                        {activeEvent.description && (
                          <div className="bg-[#0d0d11] p-3.5 rounded-xl border border-white/[0.06]">
                            <span className="text-[10px] font-mono text-zinc-500 uppercase font-semibold block mb-1">
                              Archive Notes
                            </span>
                            <p className="text-xs text-zinc-300 font-mono leading-relaxed">
                              {activeEvent.description}
                            </p>
                          </div>
                        )}

                        {/* Full Lineup */}
                        {activeEvent.support && activeEvent.support.length > 0 && (
                          <div>
                            <span className="text-[10px] font-mono text-zinc-500 uppercase font-semibold block mb-1.5">
                              Lineup on Bill
                            </span>
                            <div className="flex flex-wrap gap-1.5">
                              <span className="px-2 py-0.5 rounded-md bg-amber-500/15 border border-amber-500/35 text-amber-300 text-xs font-mono font-bold">
                                {activeEvent.headliner} (Headliner)
                              </span>
                              {activeEvent.support.map((act: string, i: number) => (
                                <span
                                  key={`arch-act-${act}-${i}`}
                                  className="px-2 py-0.5 rounded-md bg-[#111116] text-zinc-300 text-xs font-mono border border-white/[0.08]"
                                >
                                  {act}
                                </span>
                              ))}
                            </div>
                          </div>
                        )}

                        {/* CTAs */}
                        <div className="pt-2 space-y-2">
                          <button
                            type="button"
                            onClick={() => handleOpenFullEventPage(activeEvent)}
                            className="w-full bg-amber-600 hover:bg-amber-500 text-black font-mono uppercase font-bold text-xs py-2.5 rounded-xl transition-colors flex items-center justify-center gap-2 cursor-pointer"
                          >
                            <Sparkles className="w-4 h-4" /> Open Full Event Page
                          </button>

                          <div className="grid grid-cols-2 gap-2">
                            <button
                              type="button"
                              onClick={() => handleEditArchiveShow(activeEvent)}
                              className="bg-[#111116] hover:bg-white/[0.06] text-zinc-200 hover:text-white font-mono uppercase font-semibold text-xs py-2.5 rounded-xl transition-colors flex items-center justify-center gap-1.5 border border-white/[0.09] cursor-pointer"
                            >
                              <Edit3 className="w-3.5 h-3.5 text-zinc-400" /> Edit
                            </button>

                            {deleteConfirmId === activeEvent.id ? (
                              <button
                                type="button"
                                onClick={() => handleDeleteArchiveShow(activeEvent, true)}
                                className="bg-rose-600 hover:bg-rose-500 text-white font-mono uppercase font-bold text-xs py-2.5 rounded-xl transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" /> Confirm Delete
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => handleDeleteArchiveShow(activeEvent)}
                                className="bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 font-mono uppercase font-semibold text-xs py-2.5 rounded-xl transition-colors flex items-center justify-center gap-1.5 border border-rose-500/35 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5 text-rose-400" /> Delete
                              </button>
                            )}
                          </div>

                          <button
                            type="button"
                            onClick={() => {
                              triggerNotification?.(`Archived link ready for ${activeEvent.title}`);
                            }}
                            className="w-full bg-[#111116] hover:bg-white/[0.06] text-zinc-300 hover:text-white font-mono uppercase font-semibold text-xs py-2.5 rounded-xl transition-colors flex items-center justify-center gap-1.5 border border-white/[0.08] cursor-pointer"
                          >
                            <Share2 className="w-3.5 h-3.5" /> Share Scene Archive
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="h-full flex flex-col items-center justify-center text-center p-4 space-y-2">
                        <History className="w-8 h-8 text-zinc-700" />
                        <p className="text-xs font-mono text-zinc-500">
                          Select an archived show to view venue and performance records.
                        </p>
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                /* ======================== 2. UPCOMING TOURS & ITINERARIES VIEW ======================== */
                <div className="flex-1 min-h-0 min-w-0 flex flex-col md:flex-row overflow-hidden w-full h-full">
                  {/* Left Column: Tour Packages List (Collapsed by default with expandable dropdowns) */}
                  <div className={`${mobileDetailOpen ? 'hidden md:block' : 'block'} flex-1 min-h-0 min-w-0 h-full overflow-y-auto overscroll-contain p-3.5 sm:p-5 space-y-3.5 bg-[#070709] scrollbar-thin scrollbar-thumb-zinc-800 scrollbar-track-transparent`}>
                    {toursList.length === 0 ? (
                      <div className="h-full min-h-[300px] flex flex-col items-center justify-center text-center p-6 space-y-3">
                        <div className="w-12 h-12 rounded-xl bg-[#111116] border border-white/[0.08] flex items-center justify-center text-zinc-400">
                          <Radio className="w-5 h-5" />
                        </div>
                        <div>
                          <h4 className="text-white font-mono font-bold text-sm">No Upcoming Tours Found</h4>
                          <p className="text-xs font-mono text-zinc-500 max-w-sm mt-1">
                            No multi-date tour packages currently match your search query or location filter.
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setSearchQuery('');
                            setSelectedCityFilter('all');
                            setMapFilterGenre('all');
                            setDateFilter('all');
                            setVerifiedOnly(false);
                            setTicketOnly(false);
                          }}
                          className={`px-3.5 py-1.5 rounded-lg bg-[#111116] hover:bg-white/[0.06] text-xs font-mono font-semibold border cursor-pointer ${workspaceTheme.text} ${workspaceTheme.border}`}
                        >
                          Clear Tour Filters
                        </button>
                      </div>
                    ) : (
                      <div className="space-y-3.5 pb-8 sm:pb-0">
                        {toursList.map((tour, tIdx) => {
                          const isExpanded = expandedTourIds.has(tour.id);
                          const uniqueCities = Array.from(new Set(tour.stops.map((s: any) => s.city).filter(Boolean)));
                          const citiesPreview = uniqueCities.slice(0, 5).join(' · ') + (uniqueCities.length > 5 ? ` +${uniqueCities.length - 5} more` : '');
                          const isSelected = selectedMapEvent && tour.stops.some((s: any) => s.id === selectedMapEvent.id);
                          const tourCardFlyerUrl = tour.flyerUrl || tour.stops.find((s: any) => s.flyerUrl || s.flyer_url)?.flyerUrl || '';

                          return (
                            <div
                              key={`tour-card-${tour.id || 'tour'}-${tIdx}`}
                              className={`group rounded-xl p-4 sm:p-5 transition-colors relative overflow-hidden border ${
                                isSelected
                                  ? `bg-[#111116] ${workspaceTheme.borderStrong}`
                                  : 'bg-[#0d0d11] border-white/[0.08] hover:border-white/[0.16]'
                              }`}
                            >
                              {tourCardFlyerUrl && (
                                <div
                                  className="absolute inset-0 pointer-events-none select-none z-0 overflow-hidden"
                                  data-testid="tour-card-flyer-bg"
                                >
                                  <img
                                    src={tourCardFlyerUrl}
                                    alt=""
                                    aria-hidden="true"
                                    referrerPolicy="no-referrer"
                                    className="w-full h-full object-cover object-center opacity-[0.18] group-hover:opacity-[0.24] group-hover:scale-[1.02] transition-all duration-500"
                                  />
                                  <div className="absolute inset-0 bg-gradient-to-t from-[#0d0d11]/95 via-[#0d0d11]/60 to-[#0d0d11]/70" />
                                </div>
                              )}

                              {/* Top Metadata & Schedule Toggle */}
                              <div className="relative z-10 flex items-start justify-between gap-2 mb-2.5">
                                <div className="flex items-center gap-1.5 flex-wrap text-[10.5px] font-mono tabular-nums">
                                  <span className={`font-semibold inline-flex items-center gap-1 ${workspaceTheme.text}`}>
                                    <Radio className="w-3 h-3" /> Multi-City Tour
                                  </span>
                                  <span className="text-zinc-600">·</span>
                                  <span className="text-zinc-200 font-semibold">
                                    {tour.stops.length} {tour.stops.length === 1 ? 'Date' : 'Dates'}
                                  </span>
                                  {(tour.startDate || tour.endDate) && (
                                    <>
                                      <span className="text-zinc-600">·</span>
                                      <span className="text-zinc-400">
                                        {tour.startDate}{tour.endDate && tour.endDate !== tour.startDate ? ` — ${tour.endDate}` : ''}
                                      </span>
                                    </>
                                  )}
                                  {tour.genre && (
                                    <>
                                      <span className="text-zinc-600">·</span>
                                      <span className="text-zinc-400">{tour.genre}</span>
                                    </>
                                  )}
                                </div>

                                <button
                                  type="button"
                                  onClick={() => toggleTourExpand(tour.id)}
                                  className={`px-2.5 py-1 rounded-lg bg-[#111116] hover:bg-white/[0.06] border font-mono text-[11px] font-semibold flex items-center gap-1 transition-colors cursor-pointer shrink-0 tabular-nums ${workspaceTheme.border} ${workspaceTheme.text}`}
                                >
                                  {isExpanded ? (
                                    <>
                                      <ChevronUp className="w-3.5 h-3.5" /> Hide Schedule
                                    </>
                                  ) : (
                                    <>
                                      <ChevronDown className="w-3.5 h-3.5" /> View Schedule ({tour.stops.length})
                                    </>
                                  )}
                                </button>
                              </div>

                              {/* Tour Title & Headliner Info */}
                              <div className="relative z-10 space-y-1.5 mb-2.5">
                                <h3 className="text-base sm:text-lg font-black text-white font-mono tracking-tight leading-snug">
                                  {tour.tourName}
                                </h3>
                                {tour.headliner && tour.headliner.toLowerCase() !== tour.tourName.toLowerCase() && (
                                  <p className={`text-xs sm:text-sm font-mono font-semibold flex items-center gap-1.5 ${workspaceTheme.textMuted}`}>
                                    <Music className="w-3.5 h-3.5" /> Headliner: {tour.headliner}
                                  </p>
                                )}
                                {citiesPreview && (
                                  <div className="flex items-center gap-1.5 text-zinc-400 text-xs font-mono">
                                    <MapPin className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                                    <span className="text-zinc-300 truncate">{citiesPreview}</span>
                                  </div>
                                )}
                              </div>

                              {/* Tour Package Lineup */}
                              {tour.supportBands && tour.supportBands.length > 0 && (
                                <div className="relative z-10 mb-2 text-[11px] font-mono text-zinc-400">
                                  <span className="text-zinc-500 uppercase text-[10px] font-semibold mr-1.5">
                                    Package Lineup:
                                  </span>
                                  <span className="text-zinc-200 font-semibold">{tour.headliner}</span>
                                  {tour.supportBands.map((band: string, bIdx: number) => (
                                    <span key={`tour-supp-${band}-${bIdx}`}> · {band}</span>
                                  ))}
                                </div>
                              )}

                              {/* Collapsible Dropdown Schedule Container */}
                              <AnimatePresence>
                                {isExpanded && (
                                  <motion.div
                                    initial={{ opacity: 0, height: 0 }}
                                    animate={{ opacity: 1, height: 'auto' }}
                                    exit={{ opacity: 0, height: 0 }}
                                    transition={{ duration: 0.2 }}
                                    className="relative z-10 overflow-hidden mt-3 pt-3 border-t border-white/[0.08]"
                                  >
                                    <div className="flex items-center justify-between mb-2.5">
                                      <span className={`text-[10.5px] font-mono font-semibold uppercase tracking-wider flex items-center gap-1.5 tabular-nums ${workspaceTheme.text}`}>
                                        <Calendar className="w-3.5 h-3.5" /> Complete Tour Routing Itinerary ({tour.stops.length} Shows)
                                      </span>
                                      <span className="text-[10px] font-mono text-zinc-500 hidden sm:inline">
                                        Click any stop to inspect dossier & ticket links
                                      </span>
                                    </div>

                                    <div className="space-y-2">
                                      {tour.stops.map((stop: any, sIdx: number) => {
                                        const isStopSelected = selectedMapEvent?.id === stop.id;
                                        const isTonight = (stop.date || '').toLowerCase().includes('tonight');
                                        const isTomorrow = (stop.date || '').toLowerCase().includes('tomorrow');
                                        const isRsvped = rsvpedShowIds.has(stop.id);
                                        const isFestivalStop = Boolean(
                                          stop.isFestival || isMultiDayFestivalShow(stop) || isFestivalStopCandidate(stop)
                                        );
                                        const stopFestLabel = (stop.festivalStopLabel || extractParentheticalFestivalName(stop) || '').trim();
                                        const cleanStopHeadliner = sanitizeHeadlinerFormatting(stop.headliner || '', stop.venue || '');
                                        const showDistinctBilling =
                                          Boolean(cleanStopHeadliner) &&
                                          cleanStopHeadliner.toLowerCase() !== String(tour.headliner || '').toLowerCase();

                                        return (
                                          <div
                                            key={`tour-stop-${tour.id}-${stop.id || 'stop'}-${sIdx}`}
                                            onClick={() => {
                                              setSelectedMapEvent(stop);
                                              onSelectEvent?.(stop);
                                              setMobileDetailOpen(true);
                                            }}
                                            className={`p-3 rounded-lg border transition-colors cursor-pointer flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                                              isStopSelected
                                                ? `bg-[#111116] ${workspaceTheme.borderStrong}`
                                                : 'bg-[#070709] border-white/[0.07] hover:border-white/[0.16]'
                                            }`}
                                          >
                                            {/* Stop Number, Date & Venue */}
                                            <div className="flex items-start gap-2.5 min-w-0">
                                              <span className="text-zinc-500 text-[11px] font-mono font-bold pt-0.5 shrink-0 w-6 tabular-nums">
                                                #{sIdx + 1}
                                              </span>
                                              <div className="min-w-0">
                                                <div className="flex items-center gap-1.5 flex-wrap tabular-nums">
                                                  {isTonight ? (
                                                    <span className="text-rose-400 text-[11px] font-mono font-bold uppercase">
                                                      Tonight
                                                    </span>
                                                  ) : isTomorrow ? (
                                                    <span className="text-amber-300 text-[11px] font-mono font-bold uppercase">
                                                      Tomorrow
                                                    </span>
                                                  ) : (
                                                    <span className="text-zinc-200 font-mono font-semibold text-xs">
                                                      {stop.date}
                                                    </span>
                                                  )}
                                                  <span className="text-zinc-600 font-mono">·</span>
                                                  <span className={`font-mono font-semibold text-xs truncate ${workspaceTheme.text}`}>
                                                    {stop.city}
                                                  </span>
                                                  {isFestivalStop && (
                                                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-amber-500/10 border border-amber-500/30 text-amber-300 text-[10px] font-mono font-semibold">
                                                      <Sparkles className="w-2.5 h-2.5" />
                                                      <span>{stopFestLabel || 'Festival'}</span>
                                                    </span>
                                                  )}
                                                </div>
                                                <div className="flex items-center gap-1.5 text-[11px] font-mono text-zinc-400 mt-0.5 truncate">
                                                  <Building className="w-3 h-3 text-zinc-500 shrink-0" />
                                                  <span className="text-zinc-300 font-semibold truncate">{stop.venue}</span>
                                                  {stop.price && (
                                                    <>
                                                      <span className="text-zinc-600">·</span>
                                                      <span className="text-emerald-400 font-semibold tabular-nums">{stop.price}</span>
                                                    </>
                                                  )}
                                                </div>
                                                {showDistinctBilling && (
                                                  <div className="text-[10.5px] font-mono text-zinc-400 mt-0.5 truncate">
                                                    Billing: <span className="text-zinc-200">{cleanStopHeadliner}</span>
                                                  </div>
                                                )}
                                              </div>
                                            </div>

                                            {/* Stop Actions: Ticket, RSVP, Event Page, Edit, Delete */}
                                            <div className="flex items-center gap-1.5 flex-wrap shrink-0 sm:self-center" onClick={(e) => e.stopPropagation()}>
                                              <button
                                                type="button"
                                                onClick={() => toggleShowRsvp(stop.id, stop.headliner)}
                                                className={`px-2 py-1 rounded-lg text-[10px] font-mono font-semibold uppercase transition-colors flex items-center gap-1 cursor-pointer border ${
                                                  isRsvped
                                                    ? 'bg-rose-500/15 text-rose-300 border-rose-500/40'
                                                    : 'bg-[#111116] text-zinc-400 hover:text-white border-white/[0.08]'
                                                }`}
                                                title="RSVP / In the Pit"
                                              >
                                                <Flame className={`w-3 h-3 ${isRsvped ? 'text-rose-400' : 'text-zinc-500'}`} />
                                                <span>{isRsvped ? 'In Pit' : 'RSVP'}</span>
                                              </button>

                                              <button
                                                type="button"
                                                onClick={() => handleOpenFullEventPage(stop)}
                                                className={`px-2 py-1 rounded-lg border text-[10px] font-mono font-semibold uppercase flex items-center gap-1 cursor-pointer transition-colors ${workspaceTheme.bgSoft} ${workspaceTheme.border} ${workspaceTheme.text}`}
                                              >
                                                <Sparkles className="w-3 h-3" /> Event Page
                                              </button>

                                              {stop.ticketUrl && (
                                                <a
                                                  href={stop.ticketUrl}
                                                  target="_blank"
                                                  rel="noopener noreferrer"
                                                  className="px-2 py-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/35 text-[10px] font-mono font-semibold uppercase flex items-center gap-1"
                                                >
                                                  <Ticket className="w-3 h-3" /> Tickets
                                                </a>
                                              )}

                                              <button
                                                type="button"
                                                onClick={() => handleEditArchiveShow(stop)}
                                                className="px-1.5 py-1 rounded-lg bg-[#111116] hover:bg-white/[0.06] text-zinc-400 hover:text-white border border-white/[0.08] text-[10px] font-mono cursor-pointer"
                                                title="Edit this tour stop"
                                              >
                                                <Edit3 className="w-3 h-3" />
                                              </button>

                                              <button
                                                type="button"
                                                onClick={() => handleDeleteArchiveShow(stop)}
                                                className="px-1.5 py-1 rounded-lg bg-[#111116] hover:bg-rose-500/15 text-zinc-400 hover:text-rose-400 border border-white/[0.08] text-[10px] font-mono cursor-pointer"
                                                title="Delete this tour stop"
                                              >
                                                <Trash2 className="w-3 h-3" />
                                              </button>

                                              <button
                                                type="button"
                                                onClick={() => {
                                                  setSelectedMapEvent(stop);
                                                  onSelectEvent?.(stop);
                                                  setMobileDetailOpen(true);
                                                }}
                                                className="p-1 rounded-lg text-zinc-500 hover:text-white cursor-pointer"
                                                title="View Stop Details"
                                              >
                                                <ChevronRight className="w-4 h-4" />
                                              </button>
                                            </div>
                                          </div>
                                        );
                                      })}
                                    </div>
                                  </motion.div>
                                )}
                              </AnimatePresence>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Right Column: Selected Tour / Stop Detail Panel */}
                  <div className={`${mobileDetailOpen ? 'flex' : 'hidden md:flex'} w-full md:w-80 lg:w-96 bg-[#0a0a0d] border-t md:border-t-0 md:border-l border-white/[0.08] p-4 sm:p-5 flex-col justify-between overflow-y-auto overscroll-contain shrink-0 min-h-0 h-full scrollbar-thin scrollbar-thumb-zinc-800 scrollbar-track-transparent`}>
                    {/* Mobile Back Button */}
                    <div className="flex items-center justify-between pb-3 mb-2 border-b border-white/[0.08] md:hidden shrink-0">
                      <button
                        type="button"
                        onClick={() => setMobileDetailOpen(false)}
                        className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg border font-mono text-xs font-semibold cursor-pointer transition-colors ${workspaceTheme.bgSoft} ${workspaceTheme.border} ${workspaceTheme.text}`}
                      >
                        <ArrowLeft className="w-4 h-4" /> Back to Tours List
                      </button>
                      <span className="text-[10px] font-mono text-zinc-500 uppercase font-semibold">Tour Dossier</span>
                    </div>

                    {activeEvent ? (
                      <div className="space-y-4 pb-8 sm:pb-0">
                        {/* Event Flyer / Photo Banner */}
                        {activeEvent.flyerUrl && (
                          <div className="w-full h-36 rounded-xl overflow-hidden bg-[#070709] border border-white/[0.08] relative group">
                            <img
                              src={activeEvent.flyerUrl}
                              alt={activeEvent.title}
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
                            />
                            <div className="absolute inset-0 bg-gradient-to-t from-[#070709]/95 via-[#070709]/30 to-transparent" />
                            <div className="absolute bottom-2.5 left-3 right-3 flex items-center justify-between text-[11px] font-mono font-semibold text-white">
                              <span className="truncate">{activeEvent.city}</span>
                              <span className={`text-[10px] uppercase font-bold shrink-0 ml-2 ${workspaceTheme.text}`}>
                                Tour Stop
                              </span>
                            </div>
                          </div>
                        )}

                        <div>
                          <div className={`flex items-center gap-1.5 text-[10.5px] font-mono uppercase tracking-wider font-semibold mb-1 flex-wrap ${workspaceTheme.text}`}>
                            <Radio className="w-3.5 h-3.5" />
                            <span>Tour Itinerary Dossier</span>
                            <span className="text-zinc-600">·</span>
                            <span className="text-zinc-400">{activeEvent.genre}</span>
                          </div>
                          <h3 className="text-base font-black text-white font-mono leading-tight">
                            {activeEvent.title}
                          </h3>
                        </div>

                        {/* Quick Spec Box */}
                        <div className="space-y-2 bg-[#111116] p-3.5 rounded-xl border border-white/[0.08] text-xs font-mono">
                          <div className="flex items-center gap-2 text-zinc-200">
                            <Building className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                            <span>
                              {activeEvent.venue} · {activeEvent.city}
                            </span>
                          </div>
                          <div className="flex items-center gap-2 text-zinc-300 tabular-nums">
                            <Calendar className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                            <span>Scheduled for {activeEvent.date}</span>
                          </div>
                          {activeEvent.price && (
                            <div className="flex items-center gap-2 text-zinc-300 tabular-nums">
                              <Ticket className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                              <span>Admission: <strong className="text-emerald-400">{activeEvent.price}</strong></span>
                            </div>
                          )}
                        </div>

                        {/* Description */}
                        {activeEvent.description && (
                          <div className="bg-[#0d0d11] p-3.5 rounded-xl border border-white/[0.06]">
                            <span className="text-[10px] font-mono text-zinc-500 uppercase font-semibold block mb-1">
                              Tour Stop Notes
                            </span>
                            <p className="text-xs text-zinc-300 font-mono leading-relaxed">
                              {activeEvent.description}
                            </p>
                          </div>
                        )}

                        {/* Full Lineup */}
                        {activeEvent.support && activeEvent.support.length > 0 && (
                          <div>
                            <span className="text-[10px] font-mono text-zinc-500 uppercase font-semibold block mb-1.5">
                              Lineup on Tour Stop
                            </span>
                            <div className="flex flex-wrap gap-1.5">
                              <span className={`px-2 py-0.5 rounded-md border text-xs font-mono font-bold ${workspaceTheme.badge}`}>
                                {activeEvent.headliner} (Headliner)
                              </span>
                              {activeEvent.support.map((act: string, i: number) => (
                                <span
                                  key={`tour-lineup-act-${act}-${i}`}
                                  className="px-2 py-0.5 rounded-md bg-[#111116] text-zinc-300 text-xs font-mono border border-white/[0.08]"
                                >
                                  {act}
                                </span>
                              ))}
                            </div>
                          </div>
                        )}

                        {/* Actions */}
                        <div className="pt-2 space-y-2">
                          <button
                            type="button"
                            onClick={() => handleOpenFullEventPage(activeEvent)}
                            className={`w-full font-mono uppercase font-bold text-xs py-2.5 rounded-xl transition-colors flex items-center justify-center gap-2 cursor-pointer ${workspaceTheme.ctaSolid}`}
                          >
                            <Sparkles className="w-4 h-4" /> Open Event Page
                          </button>

                          <button
                            type="button"
                            onClick={() => toggleShowRsvp(activeEvent.id, activeEvent.headliner)}
                            className={`w-full font-mono uppercase font-bold text-xs py-2.5 rounded-xl transition-colors flex items-center justify-center gap-2 cursor-pointer border ${
                              rsvpedShowIds.has(activeEvent.id)
                                ? 'bg-rose-500/15 text-rose-300 border-rose-500/45'
                                : 'bg-[#111116] hover:bg-white/[0.06] text-zinc-200 border-white/[0.09]'
                            }`}
                          >
                            <Flame className={`w-4 h-4 ${rsvpedShowIds.has(activeEvent.id) ? 'text-rose-400' : 'text-zinc-500'}`} />
                            <span>{rsvpedShowIds.has(activeEvent.id) ? 'In Pit (RSVP Confirmed)' : 'RSVP to Pit List'}</span>
                          </button>

                          {activeEvent.ticketUrl && (
                            <a
                              href={activeEvent.ticketUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="w-full bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 font-mono uppercase font-bold text-xs py-2.5 rounded-xl transition-colors flex items-center justify-center gap-1.5 border border-emerald-500/35"
                            >
                              <Ticket className="w-3.5 h-3.5" /> Official Ticket Link
                            </a>
                          )}
                        </div>
                      </div>
                    ) : (
                      <div className="h-full flex flex-col items-center justify-center text-center p-4 space-y-2">
                        <Radio className="w-8 h-8 text-zinc-700" />
                        <p className="text-xs font-mono text-zinc-500">
                          Select a tour package or stop to view lineup and venue records.
                        </p>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          </motion.div>
        </div>
      )}

      {/* AI Flyer & Show Announcement Parser Modal */}
      {isAiFlyerModalOpen && (
        <div className="fixed inset-0 bg-black/85 backdrop-blur-md z-[110] flex items-center justify-center p-4">
          <motion.div
            initial={{ opacity: 0, scale: 0.96 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.96 }}
            className="w-full max-w-lg bg-[#0a0a0d] border border-white/[0.10] rounded-2xl p-5 sm:p-6 shadow-2xl relative overflow-hidden font-mono space-y-4"
          >
            <div className="flex items-center justify-between pb-3 border-b border-white/[0.08]">
              <div className={`flex items-center gap-2 font-bold text-sm ${workspaceTheme.text}`}>
                <Sparkles className="w-4 h-4" />
                <span>AI Flyer & Announcement Parser</span>
              </div>
              <button
                type="button"
                onClick={() => setIsAiFlyerModalOpen(false)}
                aria-label="Close AI flyer parser"
                className="w-7 h-7 rounded-lg bg-[#111116] hover:bg-white/[0.08] border border-white/[0.08] text-zinc-400 hover:text-white flex items-center justify-center transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-zinc-400 leading-relaxed">
              Upload a concert flyer image or paste raw show announcement copy (e.g. from an Instagram or Facebook post) to extract headliner, support, venue, date, doors time, ticket price, and ticket URL automatically.
            </p>

            {/* Image Upload Input */}
            <div className="space-y-1.5">
              <label className="text-[11px] text-zinc-300 font-semibold block">Option 1: Upload Flyer Photo</label>
              <input
                type="file"
                accept="image/*"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) {
                    const reader = new FileReader();
                    reader.onload = () => {
                      setAiFlyerImage(reader.result as string);
                      triggerNotification?.('Flyer image uploaded ready for parsing');
                    };
                    reader.readAsDataURL(file);
                  }
                }}
                className="w-full text-xs text-zinc-400 file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border file:border-white/[0.09] file:text-xs file:font-mono file:font-semibold file:bg-[#111116] file:text-zinc-200 hover:file:bg-white/[0.08] cursor-pointer"
              />
              {aiFlyerImage && (
                <div className="w-full h-28 rounded-xl border border-white/[0.09] overflow-hidden relative mt-2 bg-[#070709]">
                  <img src={aiFlyerImage} alt="Flyer Preview" className="w-full h-full object-contain" />
                  <button
                    type="button"
                    onClick={() => setAiFlyerImage(null)}
                    aria-label="Remove flyer preview"
                    className="absolute top-1.5 right-1.5 bg-[#111116] border border-white/[0.1] text-rose-400 p-1 rounded-lg hover:bg-black cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </div>

            {/* Text Paste Input */}
            <div className="space-y-1.5">
              <label className="text-[11px] text-zinc-300 font-semibold block">Option 2: Paste Show Copy / Text</label>
              <textarea
                value={aiFlyerText}
                onChange={(e) => setAiFlyerText(e.target.value)}
                placeholder="Paste Instagram/Facebook show post copy here (e.g., 'DYING FETUS live at The Bomb Factory Oct 18 w/ Incantation & Fulci. Doors 7pm, $35 presale...')"
                rows={4}
                className={`w-full bg-[#070709] border border-white/[0.08] rounded-xl p-3 text-xs text-white placeholder-zinc-600 focus:outline-none ${workspaceTheme.focusBorder} resize-none font-mono`}
              />
            </div>

            {/* Submit Action */}
            <div className="pt-2 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setIsAiFlyerModalOpen(false)}
                className="px-4 py-2 bg-[#111116] hover:bg-white/[0.06] border border-white/[0.08] text-zinc-300 hover:text-white rounded-lg text-xs font-semibold transition-colors cursor-pointer"
              >
                Cancel
              </button>

              <button
                type="button"
                disabled={isAiParsing || (!aiFlyerText.trim() && !aiFlyerImage)}
                onClick={handleParseFlyerWithAi}
                className={`px-5 py-2 disabled:opacity-50 font-bold text-xs uppercase rounded-lg transition-colors flex items-center gap-2 cursor-pointer ${workspaceTheme.ctaSolid}`}
              >
                {isAiParsing ? (
                  <>
                    <RefreshCw className="w-4 h-4 animate-spin" />
                    <span>Parsing Flyer...</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="w-4 h-4" />
                    <span>Auto-Fill Show Details</span>
                  </>
                )}
              </button>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
