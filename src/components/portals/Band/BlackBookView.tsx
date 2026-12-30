import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Search, MapPin, Users, Mail, Phone, Star, MessageSquare, Send, ChevronLeft, ChevronRight, ChevronDown, Calendar, Plus, X, Radio, CheckCircle, XCircle, Clock, Edit2, Sparkles, Database, RefreshCw, Globe, Check, Trash2, Mic2, Music, Building2, SlidersHorizontal, Filter, AlertTriangle, Save, ChevronsUpDown, AlertOctagon, ShieldAlert, CheckSquare, Square, RotateCcw, Ban, Wrench, KeyRound, Briefcase, ArrowUpDown, Flag, BadgeCheck } from 'lucide-react';
import { Band, Offer, UserReview, Venue, VenueCrewMember } from '../../../types';
import { RoutingBeacon } from '../Promoter/promoterTypes';
import { getSupabase, executeWithSchemaResilience, ensureUUID } from '../../../supabase';
import { handleSendMessage as sendDbMessage } from '../../../store/useChatStore';
import VenueReputationCard from './VenueReputationCard';
import { batchResolveVenueBuyers, lookupResolvedBuyerForVenue, ResolvedVenueBuyersMap } from './TalentBuyerRow';
import { queryPaginatedVenues, queryDeletedVenues } from '../../../hooks/useVenues';
import { seedVenuesForCities, classifyPlace, isIrrelevantPlace, upsertVenuesInChunks, VENUE_UPSERT_CHUNK_SIZE } from '../../../services/musicBrainzSeederService';
import { searchPhotonVenues, geocodePlacePhoton, filterVenuesByRadius, VenueResult } from '../../../services/venueSearchService';
import { fetchCachedPromotersDirectory } from '../../../lib/supabaseQueryCache';
import {
  ROUTING_BEACON_COLUMNS,
  ROUTING_BEACON_CORE_COLUMNS,
  runProjectedQuery,
} from '../../../lib/queryProjections';
import { isEgressCircuitBreakerActive } from '../../../lib/egressCircuitBreaker';
import { resolveLocationCoordinates } from '../../../lib/geoResolution';
import { createMonogramPlaceholderSvg } from '../../../utils/imageFallbacks';
import { authFetch, getSupabaseAccessToken } from '../../../utils/apiConfig';
import {
  readScopedStorageItem,
  writeScopedStorageItem,
  removeScopedStorageItem,
  resolveActiveAuthScopeId,
} from '../../../utils/scopedStorage';
import {
  BLACK_BOOK_VENUES_UPDATED_EVENT,
  mergeVenueIntoIndexedDbCache,
  normalizeVenueNameClient,
} from '../../../services/venueStubService';
import {
  BLACK_BOOK_PAGE_SIZE,
  BlackBookSortMode,
  canUserEditBlackBookVenue,
  computeVenueGenreFit,
  paginateBlackBookItems,
  sortBlackBookVenues,
} from '../../../utils/blackBookHelpers';
import RoutingBeaconsPanel from './RoutingBeaconsPanel';
import {
  BandRoutingBeacon,
  filterBeaconsForBand,
  filterOffersForBand,
  resolveBandDirectContactEmail,
} from '../../../utils/routingOffersHelpers';
import { formatDistanceWithUnit, useLocalePreferences } from '../../../utils/localePreferences';
import { resolveObsidianWorkspaceTheme } from '../../../utils/obsidianWorkspaceTheme';

/**
 * Detect if an existing place record appears to be closed, defunct, or former
 */
export function detectDefunctReason(venue: any): string | null {
  if (!venue) return null;
  const name = (venue.name || '').toLowerCase();
  const address = (venue.address || '').toLowerCase();
  const notes = Array.isArray(venue.intelEntries) 
    ? venue.intelEntries.join(' ').toLowerCase() 
    : (Array.isArray(venue.intel_entries) ? venue.intel_entries.join(' ').toLowerCase() : '');

  if (
    name.includes('(closed') ||
    name.includes('[closed') ||
    name.includes('(defunct') ||
    name.includes('[defunct') ||
    name.includes('(former') ||
    name.includes('(demolished') ||
    name.includes('(historic') ||
    name.includes('permanently closed')
  ) {
    return 'Name marked as closed or former';
  }

  if (
    notes.includes('permanently closed') ||
    notes.includes('shut down') ||
    notes.includes('defunct') ||
    notes.includes('demolished') ||
    notes.includes('out of business') ||
    notes.includes('ceased operations')
  ) {
    return 'Intel notes report closure';
  }

  if (address.includes('closed') || address.includes('former location')) {
    return 'Address tagged as former location';
  }

  return null;
}

function isMissingColumnError(err: any): boolean {
  const code = String(err?.code || '');
  const msg = String(err?.message || err?.details || '').toLowerCase();
  return (
    code === '42703' ||
    code === 'PGRST204' ||
    msg.includes('does not exist') ||
    msg.includes('could not find the')
  );
}

interface BlackBookViewProps {
  onBack: () => void;
  triggerNotification: (msg: string) => void;
  userProfile: any;
  setUserProfile?: React.Dispatch<React.SetStateAction<any>>;
  activeBandId?: string;
  activeBandName: string;
  activeBand?: Band | null;
  offers?: Offer[];
  blockedPromoters?: string[];
  onUpdateOffer?: (offer: Offer) => void;
  onCreateOffer?: (offer: Offer) => void;
  userReviews?: UserReview[];
  venues?: Venue[];
  setVenues?: React.Dispatch<React.SetStateAction<Venue[]>>;
  initialTab?: 'directory' | 'beacons';
  hideTabs?: boolean;
  disableScrollToTop?: boolean;
  onFocusVenueInBlackBook?: (venueQuery: { venueName: string; venueId?: string; city?: string }) => void;
  focusedVenueRequest?: { venueName: string; venueId?: string; city?: string; nonce: number } | null;
}

const mockVenues: any[] = [];

export default function BlackBookView({
  onBack,
  triggerNotification,
  userProfile,
  setUserProfile,
  activeBandId,
  activeBandName,
  activeBand = null,
  offers = [],
  blockedPromoters = [],
  onUpdateOffer,
  onCreateOffer,
  userReviews = [],
  venues = [],
  setVenues,
  initialTab = 'directory',
  hideTabs = false,
  disableScrollToTop = false,
  onFocusVenueInBlackBook,
  focusedVenueRequest = null,
}: BlackBookViewProps) {
  const { preferences: localePrefs } = useLocalePreferences();
  const workspaceTheme = useMemo(() => resolveObsidianWorkspaceTheme('band'), []);
  const isMetric = localePrefs.distanceUnit === 'km';
  const resolvedBandId = activeBandId || activeBand?.id || '';
  const bandScopedOffers = useMemo(
    () => filterOffersForBand(offers, resolvedBandId, blockedPromoters),
    [offers, resolvedBandId, blockedPromoters]
  );

  const [activeTab, setActiveTab] = useState<'directory' | 'beacons'>(initialTab);
  const [beacons, setBeacons] = useState<BandRoutingBeacon[]>([]);

  const initialStorageScopeId = userProfile?.id || resolveActiveAuthScopeId() || '';
  const getStorageScopeId = useCallback(
    () => userProfile?.id || resolveActiveAuthScopeId() || '',
    [userProfile?.id]
  );

  // Promoter Messaging Drawer states
  const [selectedPromoter, setSelectedPromoter] = useState<any>(null);
  const [typedMessage, setTypedMessage] = useState('');
  const [chatMessages, setChatMessages] = useState<Record<string, Array<{ sender: 'user' | 'promoter'; text: string; time: string }>>>(() => {
    try {
      const saved = initialStorageScopeId
        ? readScopedStorageItem('nexus_promoter_chats_v1', initialStorageScopeId)
        : null;
      return saved ? JSON.parse(saved) : {};
    } catch (_) {
      return {};
    }
  });

  const routingGaps = React.useMemo(() => {
    const scopeId = getStorageScopeId();
    const localShowsStr = scopeId ? readScopedStorageItem('nexus_core_shows_offline', scopeId) : null;
    let showsList = [];
    if (localShowsStr) {
      try {
        showsList = JSON.parse(localShowsStr);
      } catch (e) {}
    }
    if (!showsList || showsList.length === 0) {
      showsList = [];
    }

    const filtered = showsList.filter((s: any) => !activeBandName || s.band_id === '' || s.band_id === activeBandName || !s.band_id);
    const sorted = [...filtered].sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
    if (sorted.length < 2) {
      return ["May 27 (Transit Corridor: Chicago -> Brooklyn)"];
    }

    const gaps: string[] = [];
    for (let i = 0; i < sorted.length - 1; i++) {
      const d1 = new Date(sorted[i].date);
      const d2 = new Date(sorted[i + 1].date);
      const diffTime = Math.abs(d2.getTime() - d1.getTime());
      const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
      
      if (diffDays > 1) {
        const gapDate = new Date(d1);
        gapDate.setDate(d1.getDate() + 1);
        const dateStr = gapDate.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
        gaps.push(`${dateStr} (Transit Corridor: ${sorted[i].city || sorted[i].name} -> ${sorted[i + 1].city || sorted[i + 1].name})`);
      }
    }

    if (gaps.length === 0) {
      return ["May 27 (Transit Corridor: Chicago -> Brooklyn)"];
    }
    return gaps;
  }, [activeBandName]);

  const handleSendMessage = async () => {
    if (!typedMessage.trim() || !selectedPromoter) return;
    const msgText = typedMessage.trim();
    const promoterKey = selectedPromoter.name;
    const newMsg = {
      sender: 'user' as const,
      text: msgText,
      time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    };

    const updated = {
      ...chatMessages,
      [promoterKey]: [...(chatMessages[promoterKey] || []), newMsg]
    };

    setChatMessages(updated);
    const chatScopeId = getStorageScopeId();
    if (chatScopeId) {
      writeScopedStorageItem('nexus_promoter_chats_v1', chatScopeId, JSON.stringify(updated));
    }
    setTypedMessage('');
    triggerNotification(`✉️ Message routed directly to ${selectedPromoter.name}!`);

    // Execute uninhibited DB write to Supabase
    const recipientId = selectedPromoter.id || selectedPromoter.email || selectedPromoter.name;
    sendDbMessage(recipientId, msgText);
  };

  // Scroll to top of the page on tab toggle inside BlackBookView
  useEffect(() => {
    if (disableScrollToTop) return;
    window.scrollTo({ top: 0, behavior: 'instant' });
    const scrollableDivs = document.querySelectorAll('.overflow-y-auto, .overflow-auto');
    scrollableDivs.forEach(div => {
      div.scrollTop = 0;
    });
  }, [activeTab, disableScrollToTop]);

  const [showBookmarksOnly, setShowBookmarksOnly] = useState(false);
  const [bookmarkMutating, setBookmarkMutating] = useState<string | null>(null);

  const toggleSavedVenue = async (venueId: string) => {
    if (!userProfile?.id) {
      triggerNotification("⚠️ PLEASE AUTHENTICATE TO BOOKMARK VENUES.");
      return;
    }

    setBookmarkMutating(venueId);

    const isCreative = userProfile?.account_type === 'creative';
    const metadataKey = isCreative ? 'creative_metadata' : 'promoter_metadata';
    const metadata = userProfile[metadataKey] || {};
    const oldSaved = metadata.saved_venues || [];

    let newSaved: string[];
    const index = oldSaved.indexOf(venueId);
    if (index >= 0) {
      newSaved = oldSaved.filter((id: string) => id !== venueId);
    } else {
      newSaved = [...oldSaved, venueId];
    }

    const updatedMetadata = {
      ...metadata,
      saved_venues: newSaved
    };

    const supabase = getSupabase();
    if (supabase && !isEgressCircuitBreakerActive()) {
      try {
        // Update user profile metadata cleanly
        const { error: updateError } = await supabase
          .from('profiles')
          .update({
            [metadataKey]: updatedMetadata
          })
          .eq('id', userProfile?.id);

        let error = updateError;

        // If row not found or update failed, fallback to safe upsert without invalid 'role' column
        if (updateError) {
          const { error: upsertError } = await supabase
            .from('profiles')
            .upsert({
              id: userProfile?.id,
              email: userProfile?.email || '',
              full_name: userProfile?.name || userProfile?.full_name || 'User',
              [metadataKey]: updatedMetadata
            }, { onConflict: 'id' });
          error = upsertError;
        }

        if (error) {
          console.error("Supabase upsert bookmark error:", error);
          triggerNotification("⚠️ CLOUD PORTAL SYNC INTERRUPTED. ASSIGNED LOCALLY.");
        } else {
          triggerNotification(index >= 0 ? "🗑️ REMOVED FROM BOOKMARKS" : "⭐ VENUE BOOKMARKED SUCCESSFULLY");
        }
      } catch (err) {
        console.error("Bookmark mutation failed:", err);
        triggerNotification("⚠️ OFFLINE OR DISCONNECTED. SAVED LOCALLY.");
      }
    } else {
      triggerNotification(index >= 0 ? "🗑️ REMOVED FROM LOCAL PROFILE" : "⭐ SAVED TO LOCAL PROFILE");
    }

    if (setUserProfile) {
      setUserProfile((prev: any) => ({
        ...prev,
        [metadataKey]: updatedMetadata
      }));
    }

    setBookmarkMutating(null);
  };

  React.useEffect(() => {
    let cancelled = false;
    const loadBandBeacons = async () => {
      let localMatched: BandRoutingBeacon[] = [];
      try {
        const beaconScopeId = getStorageScopeId();
        const localStr = beaconScopeId
          ? readScopedStorageItem('nexus_core_routing_beacons_v1', beaconScopeId)
          : null;
        if (localStr) {
          const parsed = JSON.parse(localStr);
          if (Array.isArray(parsed)) {
            localMatched = filterBeaconsForBand(parsed, resolvedBandId, activeBandName);
          }
        }
      } catch (_) {}

      if (!cancelled) {
        setBeacons(localMatched);
      }

      const supabase = getSupabase();
      const bandUuid = resolvedBandId ? ensureUUID(resolvedBandId) : '';
      if (supabase && bandUuid && !isEgressCircuitBreakerActive()) {
        try {
          const { data, error } = await runProjectedQuery(
            (cols) =>
              supabase
                .from('routing_beacons_v1')
                .select(cols)
                .eq('band_id', bandUuid)
                .order('created_at', { ascending: false })
                .limit(50),
            ROUTING_BEACON_COLUMNS,
            ROUTING_BEACON_CORE_COLUMNS
          );

          if (!cancelled && !error && Array.isArray(data)) {
            const normalizedRemote: BandRoutingBeacon[] = data.map((row: any) => ({
              id: String(row.id),
              band_id: row.band_id ? String(row.band_id) : resolvedBandId,
              band_name: row.band_name || activeBandName || 'Artist',
              target_region: row.target_region || '',
              start_date: row.start_date || row.availability_start || '',
              end_date: row.end_date || row.availability_end || '',
              availability_start: row.availability_start || row.start_date || '',
              availability_end: row.availability_end || row.end_date || '',
              radius_miles: typeof row.radius_miles === 'number' ? row.radius_miles : undefined,
              booking_email: row.booking_email || row.contact_local || '',
              contact_local: row.contact_local || row.booking_email || '',
              created_at: row.created_at || new Date().toISOString(),
              genre_tags: Array.isArray(row.genre_tags) ? row.genre_tags : [],
              is_active: row.is_active !== false,
            }));

            const byId = new Map<string, BandRoutingBeacon>();
            normalizedRemote.forEach((b) => byId.set(b.id, b));
            localMatched.forEach((b) => {
              if (!byId.has(b.id)) {
                byId.set(b.id, b);
              }
            });
            setBeacons(filterBeaconsForBand(Array.from(byId.values()), resolvedBandId, activeBandName));
          }
        } catch (err) {
          console.warn('[BlackBookView] Could not fetch routing_beacons_v1:', err);
        }
      }
    };

    void loadBandBeacons();
    return () => {
      cancelled = true;
    };
  }, [resolvedBandId, activeBandName, getStorageScopeId]);

  // MusicBrainz Hub Seeding State
  const [isSeederModalOpen, setIsSeederModalOpen] = useState(false);
  const [isSeedingActive, setIsSeedingActive] = useState(false);
  const [seedingLogs, setSeedingLogs] = useState<string[]>([]);
  const [seedingProgress, setSeedingProgress] = useState(0);
  const [seededHubs, setSeededHubs] = useState<string[]>(() => {
    try {
      const saved = initialStorageScopeId
        ? readScopedStorageItem('nexus_seeded_hubs', initialStorageScopeId)
        : null;
      return saved ? JSON.parse(saved) : [];
    } catch (e) {
      return [];
    }
  });
  const [customHubs, setCustomHubs] = useState<string[]>([]);
  const [selectedHubs, setSelectedHubs] = useState<string[]>([]);
  const [customCityInput, setCustomCityInput] = useState('');

  const TOUR_HUB_PRESETS = [
    { city: 'St. Louis', state: 'MO', label: 'St. Louis, MO' },
    { city: 'Austin', state: 'TX', label: 'Austin, TX' },
    { city: 'Dallas', state: 'TX', label: 'Dallas, TX' },
    { city: 'Oklahoma City', state: 'OK', label: 'Oklahoma City, OK' },
    { city: 'Houston', state: 'TX', label: 'Houston, TX' },
    { city: 'San Antonio', state: 'TX', label: 'San Antonio, TX' },
    { city: 'Chicago', state: 'IL', label: 'Chicago, IL' },
    { city: 'Denver', state: 'CO', label: 'Denver, CO' },
    { city: 'Los Angeles', state: 'CA', label: 'Los Angeles, CA' },
    { city: 'Phoenix', state: 'AZ', label: 'Phoenix, AZ' },
    { city: 'Sacramento', state: 'CA', label: 'Sacramento, CA' },
    { city: 'Salt Lake City', state: 'UT', label: 'Salt Lake City, UT' },
    { city: 'Seattle', state: 'WA', label: 'Seattle, WA' },
    { city: 'Nashville', state: 'TN', label: 'Nashville, TN' },
    { city: 'Atlanta', state: 'GA', label: 'Atlanta, GA' },
    { city: 'New York', state: 'NY', label: 'New York, NY' },
    { city: 'Philadelphia', state: 'PA', label: 'Philadelphia, PA' },
    { city: 'Portland', state: 'OR', label: 'Portland, OR' },
    { city: 'Minneapolis', state: 'MN', label: 'Minneapolis, MN' },
    { city: 'Detroit', state: 'MI', label: 'Detroit, MI' },
    { city: 'Baltimore', state: 'MD', label: 'Baltimore, MD' },
    { city: 'Toronto', state: 'ON', label: 'Toronto, ON' }
  ];

  const availablePresets = TOUR_HUB_PRESETS.filter(
    h => !seededHubs.some(sh => sh.toLowerCase() === h.city.toLowerCase())
  );

  const availableCustomHubs = customHubs.filter(
    ch => !seededHubs.some(sh => sh.toLowerCase() === ch.toLowerCase())
  );

  const toggleHubSelection = (cityName: string) => {
    setSelectedHubs(prev => 
      prev.includes(cityName) 
        ? prev.filter(c => c !== cityName) 
        : [...prev, cityName]
    );
  };

  const handleAddCustomHub = () => {
    const clean = customCityInput.trim();
    if (!clean) return;

    if (seededHubs.some(sh => sh.toLowerCase() === clean.toLowerCase())) {
      if (!selectedHubs.some(sh => sh.toLowerCase() === clean.toLowerCase())) {
        setSelectedHubs(prev => [...prev, clean]);
      }
      triggerNotification(`📍 Selected '${clean}' for re-seeding.`);
      setCustomCityInput('');
      return;
    }

    if (!customHubs.some(ch => ch.toLowerCase() === clean.toLowerCase())) {
      setCustomHubs(prev => [...prev, clean]);
    }

    if (!selectedHubs.some(sh => sh.toLowerCase() === clean.toLowerCase())) {
      setSelectedHubs(prev => [...prev, clean]);
    }

    setCustomCityInput('');
    triggerNotification(`📍 Selected new region: ${clean}`);
  };

  const handleRemoveCustomHub = (cityName: string) => {
    setCustomHubs(prev => prev.filter(c => c !== cityName));
    setSelectedHubs(prev => prev.filter(c => c !== cityName));
  };

  const [localVenues, setLocalVenues] = useState<any[]>(() => {
    return mockVenues.map(mv => {
      const cls = classifyPlace(mv.name, (mv as any).place_type);
      return {
        ...mv,
        place_type: (mv as any).place_type || cls.place_type,
        capacity: mv.capacity !== undefined ? mv.capacity : cls.estimated_capacity
      };
    });
  });

  // Deleted venues registry (IDs and Name+City keys to prevent re-hydration from external caches)
  const [deletedVenueIds, setDeletedVenueIds] = useState<Set<string>>(() => {
    try {
      const saved = initialStorageScopeId
        ? readScopedStorageItem('nexus_deleted_venue_ids', initialStorageScopeId)
        : null;
      if (!saved) return new Set();
      const parsed = JSON.parse(saved);
      if (!Array.isArray(parsed)) return new Set();
      const sanitized = parsed.filter((id: any) => typeof id === 'string' && id.trim().length > 0 && id !== 'undefined' && id !== 'null');
      if (sanitized.length !== parsed.length && initialStorageScopeId) {
        try { writeScopedStorageItem('nexus_deleted_venue_ids', initialStorageScopeId, JSON.stringify(sanitized)); } catch {}
      }
      return new Set(sanitized);
    } catch {
      return new Set();
    }
  });

  const [deletedVenueKeys, setDeletedVenueKeys] = useState<Set<string>>(() => {
    try {
      const saved = initialStorageScopeId
        ? readScopedStorageItem('nexus_deleted_venue_keys', initialStorageScopeId)
        : null;
      if (!saved) return new Set();
      const parsed = JSON.parse(saved);
      if (!Array.isArray(parsed)) return new Set();
      const sanitized = parsed.filter((k: any) => typeof k === 'string' && k.trim().length > 0 && k !== 'undefined_undefined');
      if (sanitized.length !== parsed.length && initialStorageScopeId) {
        try { writeScopedStorageItem('nexus_deleted_venue_keys', initialStorageScopeId, JSON.stringify(sanitized)); } catch {}
      }
      return new Set(sanitized);
    } catch {
      return new Set();
    }
  });

  // Archive of deleted venues allowing instant 1-click restore without reseeding
  const [deletedVenuesArchive, setDeletedVenuesArchive] = useState<Array<any>>(() => {
    try {
      const saved = initialStorageScopeId
        ? readScopedStorageItem('nexus_deleted_venues_archive', initialStorageScopeId)
        : null;
      if (!saved) return [];
      const parsed = JSON.parse(saved);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });
  const [isRestoreModalOpen, setIsRestoreModalOpen] = useState(false);
  const hasLoadedCloudTrashRef = useRef(false);

  // Category filter state: venue | studio | rehearsal | promoter | saved (Live Stages by default)
  const [categoryFilter, setCategoryFilter] = useState<'venue' | 'studio' | 'rehearsal' | 'promoter' | 'saved'>('venue');
  const [selectedCityFilter, setSelectedCityFilter] = useState<string | null>(null);
  const [standbyFilterOnly, setStandbyFilterOnly] = useState<boolean>(false);
  const [radiusMiles, setRadiusMiles] = useState<number | null>(null);
  const [sortBy, setSortBy] = useState<BlackBookSortMode>('genre_match');
  const [isFiltersExpanded, setIsFiltersExpanded] = useState<boolean>(false);
  const [isToolsMenuOpen, setIsToolsMenuOpen] = useState<boolean>(false);
  const toolsMenuRef = useRef<HTMLDivElement | null>(null);
  const [visibleCount, setVisibleCount] = useState<number>(BLACK_BOOK_PAGE_SIZE);

  // Pagination, batched buyers, promoters & OSM discovery states
  const [venuesPage, setVenuesPage] = useState(0);
  const [hasMoreVenues, setHasMoreVenues] = useState(true);
  const [isLoadingVenues, setIsLoadingVenues] = useState(false);
  const [isLoadingMoreVenues, setIsLoadingMoreVenues] = useState(false);
  const [resolvedBuyersMap, setResolvedBuyersMap] = useState<ResolvedVenueBuyersMap>({
    byEmail: {},
    byName: {},
    byPromoterId: {},
  });
  const [promotersList, setPromotersList] = useState<any[]>([]);
  const [loadingPromoters, setLoadingPromoters] = useState(false);
  const [osmDiscoveryResults, setOsmDiscoveryResults] = useState<VenueResult[]>([]);
  const [loadingOsm, setLoadingOsm] = useState(false);
  const [savingOsmId, setSavingOsmId] = useState<string | null>(null);

  // Play a Show (Pitch + Offer Draft), Rent Room & Crew Roster modals
  const [pitchOfferForm, setPitchOfferForm] = useState({
    targetDate: '',
    guaranteeAmount: '500',
    showType: 'standard' as 'standard' | 'festival',
  });
  const [rentRoomVenue, setRentRoomVenue] = useState<any>(null);
  const [rentRoomForm, setRentRoomForm] = useState({
    date: '',
    holdType: 'First Hold',
    rentalBudget: '',
    message: '',
  });
  const [isSubmittingRentRoom, setIsSubmittingRentRoom] = useState(false);
  const [crewRosterVenue, setCrewRosterVenue] = useState<any>(null);
  const [crewRosterMembers, setCrewRosterMembers] = useState<VenueCrewMember[]>([]);
  const [loadingCrewRoster, setLoadingCrewRoster] = useState(false);
  const [crewRosterForm, setCrewRosterForm] = useState({
    crew_name: '',
    role: 'FOH Engineer',
    email: '',
    phone: '',
    day_rate: '',
    availability_notes: '',
  });
  const [isSavingCrewMember, setIsSavingCrewMember] = useState(false);

  // Delete Hub Modal State & Long Press tracking
  const [hubToDelete, setHubToDelete] = useState<{
    city: string;
    placesCount: number;
    deletePlaces: boolean;
  } | null>(null);
  const [isDeleteHubModalOpen, setIsDeleteHubModalOpen] = useState(false);
  const longPressTimerRef = useRef<NodeJS.Timeout | null>(null);
  const isLongPressTriggeredRef = useRef<boolean>(false);

  // Edit Venue Modal State
  const [isEditVenueOpen, setIsEditVenueOpen] = useState(false);
  const [editVenueForm, setEditVenueForm] = useState({
    id: '',
    name: '',
    place_type: 'venue',
    capacity: '',
    address: '',
    city: '',
    state: '',
    country: '',
    website: '',
    lat: '',
    lng: '',
    buyers: '',
    email: '',
    phone: '',
    genreFit: 85,
    payoutRating: 4.5,
    loadInRating: 4.0,
    is_standby_open: false,
    standby_notes: '',
    notes: '',
    intelNote: ''
  });

  // Delete Venue Confirmation Modal State
  const [venueToDelete, setVenueToDelete] = useState<{ id: string; name: string; city?: string; state?: string; capacity?: any; source?: string } | null>(null);
  const [isDeleteConfirmOpen, setIsDeleteConfirmOpen] = useState(false);

  // Directory Audit & Defunct Places Cleaner State
  const [isAuditModalOpen, setIsAuditModalOpen] = useState(false);
  const [auditFlaggedPlaces, setAuditFlaggedPlaces] = useState<Array<{ venue: any; reason: string }>>([]);
  const [selectedAuditIds, setSelectedAuditIds] = useState<Set<string>>(new Set());
  const [auditSearch, setAuditSearch] = useState('');
  const [auditCustomTerm, setAuditCustomTerm] = useState('');
  const [isPurging, setIsPurging] = useState(false);

  const normalizeDbVenueRow = useCallback((v: any, idx = 0, customOverrides: Record<string, any> = {}) => {
    const cls = classifyPlace(v.name, v.place_type || v.type || v.category || v.source);
    const defaultPlaceType = v.place_type || cls.place_type;

    const isStubRow =
      v.status === 'unclaimed' ||
      v.status === 'unverified-stub' ||
      v.source === 'auto_show_entry';

    let effectiveCapacity = v.capacity;
    if (effectiveCapacity === 350 && (defaultPlaceType === 'studio' || defaultPlaceType === 'rehearsal')) {
      effectiveCapacity = 0;
    } else if (effectiveCapacity === undefined || effectiveCapacity === null) {
      effectiveCapacity = isStubRow ? 0 : cls.estimated_capacity;
    }

    const nameSlug = (v.name || '').toLowerCase().replace(/[^a-z0-9]/g, '_');
    const citySlug = (v.city || '').toLowerCase().replace(/[^a-z0-9]/g, '_');
    const stableId = (v.id && typeof v.id === 'string' && v.id.trim().length > 0 && v.id !== 'undefined' && v.id !== 'null')
      ? v.id
      : `v_${nameSlug}_${citySlug}_${idx}`;

    const baseItem = {
      id: stableId,
      name: v.name,
      address: v.address || v.streetAddress || '',
      full_address: v.full_address || v.fullAddress || '',
      city: v.city || '',
      state: v.state || v.state_province || '',
      state_province: v.state_province || v.state || '',
      country: v.country || '',
      lat: v.lat,
      lng: v.lng,
      place_type: defaultPlaceType,
      capacity: effectiveCapacity,
      email: v.email || v.booking_email || v.contactEmail || '',
      booking_email: v.booking_email || v.email || v.contactEmail || '',
      phone: v.phone || v.contactPhone || '',
      website: v.website || '',
      genreFit: v.genre_fit ?? v.genreFit ?? null,
      genre_fit_verified: Boolean(v.genre_fit_verified),
      payoutRating: v.payout_rating ?? v.payoutRating ?? null,
      loadInRating: v.load_in_rating ?? v.loadInRating ?? null,
      buyers: v.buyers || v.talent_buyer || v.contactName || '',
      talent_buyer: v.talent_buyer || v.buyers || '',
      sound_specs: v.sound_specs || '',
      load_in_notes: v.load_in_notes || '',
      promoter_id: v.promoter_id || '',
      is_standby_open: Boolean(v.is_standby_open),
      standby_notes: v.standby_notes || '',
      is_blacklisted: Boolean(v.is_blacklisted),
      blacklist_reason: v.blacklist_reason || '',
      created_by: v.created_by || null,
      updated_by: v.updated_by || null,
      updated_at: v.updated_at || '',
      deleted_at: v.deleted_at ?? null,
      operational_status: v.operational_status ?? null,
      age_policy: v.age_policy ?? null,
      booking_form_url: v.booking_form_url ?? null,
      social_links: v.social_links ?? null,
      contact_verified_at: v.contact_verified_at ?? null,
      last_show_at: v.last_show_at ?? null,
      claim_status: v.claim_status ?? null,
      is_locked: Boolean(v.is_locked),
      locked_by: v.locked_by ?? null,
      claimed_by: v.claimed_by ?? v.claimed_by_user_id ?? null,
      metal_friendly: typeof v.metal_friendly === 'boolean' ? v.metal_friendly : null,
      needs_enrichment: typeof v.needs_enrichment === 'boolean' ? v.needs_enrichment : null,
      intelEntries: Array.isArray(v.intel_entries)
        ? v.intel_entries
        : Array.isArray(v.intelEntries)
          ? v.intelEntries
          : [
              isStubRow
                ? 'Auto-created stub from Community Shows — open Edit Place to add buyer contact, stage specs, and ratings.'
                : v.lat && v.lng
                  ? `GPS: [${v.lat}, ${v.lng}] calibrated for tour routing.`
                  : 'Verified place directory.'
            ],
      source: v.source || 'MusicBrainz',
      status: v.status || '',
    };

    if (customOverrides[baseItem.id]) {
      return { ...baseItem, ...customOverrides[baseItem.id] };
    }
    return baseItem;
  }, []);

  // Load initial paginated venues (explicit columns, deleted_at IS NULL), deleted archive, and promoters
  useEffect(() => {
    let active = true;
    const loadInitialDirectory = async () => {
      setIsLoadingVenues(true);
      let customOverrides: Record<string, any> = {};
      try {
        const scopeId = getStorageScopeId();
        const overridesStr = scopeId
          ? readScopedStorageItem('nexus_venue_custom_overrides', scopeId)
          : null;
        if (overridesStr) customOverrides = JSON.parse(overridesStr);
      } catch {}

      try {
        const { venues: pageZero, hasMore } = await queryPaginatedVenues({ page: 0, pageSize: 30 });
        if (!active) return;

        setHasMoreVenues(hasMore);
        setVenuesPage(0);

        const combined = pageZero
          .filter((v) => !v.deleted_at && !isIrrelevantPlace(v))
          .map((v, idx) => normalizeDbVenueRow(v, idx, customOverrides));

        if (combined.length > 0) {
          setLocalVenues((prev) => {
            const existingIds = new Set(prev.map((p) => p.id).filter(Boolean));
            const existingKeys = new Set(
              prev.map((p) => `${(p.name || '').toLowerCase().trim()}_${(p.city || '').toLowerCase().trim()}`)
            );
            const uniqueNew: any[] = [];
            for (const m of combined) {
              if (m.deleted_at) continue;
              const key = `${(m.name || '').toLowerCase().trim()}_${(m.city || '').toLowerCase().trim()}`;
              if (deletedVenueKeys.has(key)) continue;
              if (m.id && deletedVenueIds.has(m.id)) continue;
              if (existingKeys.has(key)) continue;
              if (m.id && existingIds.has(m.id)) continue;
              existingKeys.add(key);
              if (m.id) existingIds.add(m.id);
              uniqueNew.push(m);
            }
            return [...prev, ...uniqueNew];
          });
        }
      } catch (err) {
        console.warn('[BlackBookView] Paginated initial load error:', err);
      } finally {
        if (active) setIsLoadingVenues(false);
      }

      // Hydrate promoters directory via cached explicit-column query (skip when egress breaker is active)
      const supabase = getSupabase();
      if (supabase && !isEgressCircuitBreakerActive()) {
        try {
          setLoadingPromoters(true);
          const rows = await fetchCachedPromotersDirectory(supabase, { limit: 60 });
          if (active && Array.isArray(rows)) {
            setPromotersList(rows);
          }
        } catch (_) {
        } finally {
          if (active) setLoadingPromoters(false);
        }
      }
    };

    loadInitialDirectory();
    return () => {
      active = false;
    };
  }, [normalizeDbVenueRow]);

  // Defer soft-deleted Trash query until the Restore Trash modal is actually opened
  useEffect(() => {
    if (!isRestoreModalOpen || hasLoadedCloudTrashRef.current || isEgressCircuitBreakerActive()) {
      return;
    }
    let active = true;
    hasLoadedCloudTrashRef.current = true;
    (async () => {
      try {
        const cloudDeleted = await queryDeletedVenues(50);
        if (active && cloudDeleted.length > 0) {
          setDeletedVenuesArchive((prev) => {
            const seen = new Set(prev.map((p) => p.id));
            const merged = [...prev];
            cloudDeleted.forEach((dv) => {
              if (!seen.has(dv.id)) {
                seen.add(dv.id);
                merged.push(normalizeDbVenueRow(dv));
              }
            });
            return merged;
          });
        }
      } catch (_) {}
    })();
    return () => {
      active = false;
    };
  }, [isRestoreModalOpen, normalizeDbVenueRow]);

  const handleLoadMoreVenues = useCallback(async () => {
    if (isLoadingMoreVenues || !hasMoreVenues) return;
    setIsLoadingMoreVenues(true);
    let customOverrides: Record<string, any> = {};
    try {
      const scopeId = getStorageScopeId();
      const overridesStr = scopeId
        ? readScopedStorageItem('nexus_venue_custom_overrides', scopeId)
        : null;
      if (overridesStr) customOverrides = JSON.parse(overridesStr);
    } catch {}

    try {
      const nextPage = venuesPage + 1;
      const { venues: nextRows, hasMore } = await queryPaginatedVenues({
        page: nextPage,
        pageSize: 30,
        cityFilter: selectedCityFilter,
        standbyOnly: standbyFilterOnly,
      });
      setVenuesPage(nextPage);
      setHasMoreVenues(hasMore);

      const mapped = nextRows
        .filter((v) => !v.deleted_at && !isIrrelevantPlace(v))
        .map((v, idx) => normalizeDbVenueRow(v, idx, customOverrides));

      setLocalVenues((prev) => {
        const existingIds = new Set(prev.map((p) => p.id).filter(Boolean));
        const existingKeys = new Set(
          prev.map((p) => `${(p.name || '').toLowerCase().trim()}_${(p.city || '').toLowerCase().trim()}`)
        );
        const added = mapped.filter((m) => {
          const key = `${(m.name || '').toLowerCase().trim()}_${(m.city || '').toLowerCase().trim()}`;
          if (deletedVenueKeys.has(key) || (m.id && deletedVenueIds.has(m.id))) return false;
          if (existingKeys.has(key) || (m.id && existingIds.has(m.id))) return false;
          existingKeys.add(key);
          if (m.id) existingIds.add(m.id);
          return true;
        });
        return [...prev, ...added];
      });
    } finally {
      setIsLoadingMoreVenues(false);
    }
  }, [isLoadingMoreVenues, hasMoreVenues, venuesPage, selectedCityFilter, standbyFilterOnly, normalizeDbVenueRow, deletedVenueKeys, deletedVenueIds]);

  useEffect(() => {
    // combine mockVenues with any dynamically passed global venues
    const mappedGlobal = (venues || [])
      .filter((v: any) => !v?.deleted_at)
      .map((v, idx) => normalizeDbVenueRow(v, idx));

    // Merge but don't duplicate (by id or name+city), skipping any deleted items
    setLocalVenues(prev => {
      const existingIds = new Set(prev.map(m => m.id).filter(Boolean));
      const existingKeys = new Set(prev.map(m => `${(m.name || '').toLowerCase().trim()}_${(m.city || '').toLowerCase().trim()}`));
      const newGlobals: any[] = [];
      for (const mg of mappedGlobal) {
        const mgName = (mg.name || '').toLowerCase().trim();
        const mgCity = (mg.city || '').toLowerCase().trim();
        const key = `${mgName}_${mgCity}`;
        if (deletedVenueKeys.has(key)) continue;
        if (mg.id && deletedVenueIds.has(mg.id)) continue;
        if (existingKeys.has(key)) continue;
        if (mg.id && existingIds.has(mg.id)) continue;
        existingKeys.add(key);
        if (mg.id) existingIds.add(mg.id);
        newGlobals.push(mg);
      }
      return [...prev, ...newGlobals];
    });
  }, [venues, normalizeDbVenueRow, deletedVenueIds, deletedVenueKeys]);

  // Listen for auto-created/matched venue stubs triggered by Community Show submissions
  useEffect(() => {
    const handleVenueUpdated = (e: Event) => {
      const incoming = (e as CustomEvent)?.detail?.venue;
      if (!incoming || !incoming.name) return;
      const normalizedIncoming = normalizeDbVenueRow(incoming, 0);
      const normInName = normalizeVenueNameClient(normalizedIncoming.name);
      const normInCity = String(normalizedIncoming.city || '').toLowerCase().trim();

      setLocalVenues((prev) => {
        let replaced = false;
        const next = prev.map((v) => {
          const sameId = normalizedIncoming.id && v.id === normalizedIncoming.id;
          const sameIdentity =
            normInName &&
            normInCity &&
            normalizeVenueNameClient(v.name) === normInName &&
            String(v.city || '').toLowerCase().trim() === normInCity;
          if (sameId || sameIdentity) {
            replaced = true;
            return { ...v, ...normalizedIncoming };
          }
          return v;
        });
        return replaced ? next : [normalizedIncoming, ...next];
      });
    };

    window.addEventListener(BLACK_BOOK_VENUES_UPDATED_EVENT, handleVenueUpdated);
    return () => {
      window.removeEventListener(BLACK_BOOK_VENUES_UPDATED_EVENT, handleVenueUpdated);
    };
  }, [normalizeDbVenueRow]);

  const syncVenuesBatchToSupabase = async (venuesList: any[]) => {
    if (!venuesList || venuesList.length === 0 || isEgressCircuitBreakerActive()) return;

    // 1. Post batch to server-side persistent endpoint (works across all devices & APK)
    try {
      if (await getSupabaseAccessToken()) {
        await authFetch('/api/venues/batch', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ venues: venuesList })
        });
      }
    } catch (_) {}

    // 2. Direct Supabase chunked batch upsert (50 rows per chunk)
    const supabase = getSupabase();
    if (supabase) {
      const records = venuesList.map((v) => {
        const venueId = v.id || `mb_${String(v.name || '').toLowerCase().replace(/[^a-z0-9]/g, '_')}_${String(v.city || '').toLowerCase().replace(/[^a-z0-9]/g, '_')}`;
        return {
          id: venueId,
          name: v.name,
          address: v.address || null,
          city: v.city,
          state_province: v.state_province || v.state || null,
          country: v.country || null,
          lat: v.lat ?? null,
          lng: v.lng ?? null,
          place_type: v.place_type || 'venue',
          capacity: v.capacity ?? null,
          email: v.email || null,
          buyers: v.buyers || null,
          genre_fit: v.genre_fit ?? v.genreFit ?? null,
          payout_rating: v.payout_rating ?? v.payoutRating ?? null,
          load_in_rating: v.load_in_rating ?? v.loadInRating ?? null,
          source: 'MusicBrainz',
          intel_entries: Array.isArray(v.intel_entries || v.intelEntries) ? (v.intel_entries || v.intelEntries) : []
        };
      });
      await upsertVenuesInChunks(supabase, records, { chunkSize: VENUE_UPSERT_CHUNK_SIZE });
    }
  };

  const handleRunVenueSeeder = async () => {
    if (selectedHubs.length === 0) {
      triggerNotification("⚠️ Please select at least one tour hub city.");
      return;
    }

    setIsSeedingActive(true);
    setSeedingProgress(10);
    setSeedingLogs([`[INIT] Starting MusicBrainz place seeder for ${selectedHubs.length} hub(s): ${selectedHubs.join(', ')}...`]);

    try {
      let apiSuccess = false;

      // 1. Try server-side API endpoint (skip when egress circuit breaker is active)
      if (!isEgressCircuitBreakerActive()) {
        try {
          setSeedingLogs(prev => [...prev, `[SERVER] Calling /api/venues/seed-musicbrainz...`]);
          if (await getSupabaseAccessToken()) {
            const res = await authFetch('/api/venues/seed-musicbrainz', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ cities: selectedHubs })
            });

            if (res.ok) {
              const data = await res.json();
              const importedList: any[] = Array.isArray(data?.importedVenues)
                ? data.importedVenues
                : [];
              if (data?.success && importedList.length > 0) {
                apiSuccess = true;
                setSeedingProgress(100);
                setSeedingLogs(prev => [
                  ...prev,
                  `[SUCCESS] Server imported ${importedList.length} places across ${selectedHubs.join(', ')}.`,
                  `[DATABASE] Categorized live venues, recording studios, and rehearsal spaces.`
                ]);

                const mapped = importedList.map((v: any) => {
                  const cls = classifyPlace(v.name, v.place_type);
                  return {
                    id: v.id,
                    name: v.name,
                    address: v.address || '',
                    city: v.city,
                    state: v.state_province || v.state || '',
                    country: v.country || '',
                    lat: v.lat,
                    lng: v.lng,
                    place_type: v.place_type || cls.place_type,
                    capacity: v.capacity !== undefined ? v.capacity : cls.estimated_capacity,
                    email: v.email || null,
                    genreFit: v.genre_fit ?? null,
                    payoutRating: v.payout_rating ?? null,
                    loadInRating: v.load_in_rating ?? null,
                    buyers: v.buyers || null,
                    intelEntries: v.intel_entries || [
                      v.lat && v.lng ? `GPS: [${v.lat}, ${v.lng}] calibrated for tour routing.` : 'Imported via MusicBrainz.'
                    ],
                    source: 'MusicBrainz'
                  };
                });

                setLocalVenues(prev => {
                  const existingKeys = new Set(prev.map(p => `${p.name.toLowerCase()}_${p.city.toLowerCase()}`));
                  const newlyAdded = mapped.filter((m: any) => !existingKeys.has(`${m.name.toLowerCase()}_${m.city.toLowerCase()}`));
                  return [...prev, ...newlyAdded];
                });

                if (setVenues) {
                  setVenues(prev => {
                    const existingNames = new Set(prev.map(p => p.name.toLowerCase()));
                    const added = importedList.filter((v: any) => !existingNames.has(v.name.toLowerCase()));
                    return [...prev, ...added];
                  });
                }

                triggerNotification(`⚡ Imported ${importedList.length} categorized places for tour routing!`);

                // Register these hubs as seeded and remove from active target list
                const newlySeeded = Array.from(new Set([...seededHubs, ...selectedHubs]));
                setSeededHubs(newlySeeded);
                try {
                  const scopeId = getStorageScopeId();
                  if (scopeId) {
                    writeScopedStorageItem('nexus_seeded_hubs', scopeId, JSON.stringify(newlySeeded));
                  }
                } catch (e) {}
                setSelectedHubs([]);

                // Sync only the newly imported venues (not the full server cache)
                syncVenuesBatchToSupabase(importedList);
              }
            }
          } else {
            setSeedingLogs(prev => [...prev, `[INFO] No active session token; falling back to client-side seeder.`]);
          }
        } catch (apiErr) {
          console.warn("Backend API seeder fallback to direct service:", apiErr);
        }
      }

      // 2. Client-side fallback if server-side is bypassed
      if (!apiSuccess) {
        setSeedingLogs(prev => [...prev, `[CLIENT] Running direct MusicBrainz seeder service...`]);
        const result = await seedVenuesForCities(
          selectedHubs,
          (msg, _city, pct) => {
            if (pct) setSeedingProgress(pct);
            setSeedingLogs(prev => [...prev, `[STATUS] ${msg}`]);
          },
          isEgressCircuitBreakerActive() ? null : undefined
        );

        if (result.venues.length > 0) {
          const mapped = result.venues.map(v => ({
            id: v.id,
            name: v.name,
            address: v.address || '',
            city: v.city,
            state: v.state_province || '',
            country: v.country || '',
            lat: v.lat,
            lng: v.lng,
            place_type: v.place_type || 'venue',
            capacity: v.capacity !== undefined ? v.capacity : null,
            email: v.email || null,
            genreFit: v.genre_fit ?? null,
            payoutRating: v.payout_rating ?? null,
            loadInRating: v.load_in_rating ?? null,
            buyers: v.buyers || null,
            intelEntries: v.intel_entries || [],
            source: 'MusicBrainz'
          }));

          setLocalVenues(prev => {
            const existingKeys = new Set(prev.map(p => `${p.name.toLowerCase()}_${p.city.toLowerCase()}`));
            const newlyAdded = mapped.filter(m => !existingKeys.has(`${m.name.toLowerCase()}_${m.city.toLowerCase()}`));
            return [...prev, ...newlyAdded];
          });

          if (setVenues) {
            setVenues(prev => {
              const existingNames = new Set(prev.map(p => p.name.toLowerCase()));
              const added = result.venues.filter(v => !existingNames.has(v.name.toLowerCase()));
              return [...prev, ...added];
            });
          }

          triggerNotification(`⚡ Seeded ${result.totalVenuesFound} places via MusicBrainz!`);

          // Register these hubs as seeded and remove from active target list
          const newlySeeded = Array.from(new Set([...seededHubs, ...selectedHubs]));
          setSeededHubs(newlySeeded);
          try {
            const scopeId = getStorageScopeId();
            if (scopeId) {
              writeScopedStorageItem('nexus_seeded_hubs', scopeId, JSON.stringify(newlySeeded));
            }
          } catch (e) {}
          setSelectedHubs([]);

          // Guarantee sync to Supabase venues table from client
          if (result.venues && result.venues.length > 0 && !isEgressCircuitBreakerActive()) {
            syncVenuesBatchToSupabase(result.venues);
          }
        }
      }
    } catch (err: any) {
      setSeedingLogs(prev => [...prev, `[ERROR] ${err.message || err}`]);
      triggerNotification("⚠️ Seeding completed with warnings.");
    } finally {
      setIsSeedingActive(false);
    }
  };
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedVenue, setSelectedVenue] = useState<any>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [pitchText, setPitchText] = useState('');
  
  // New State for contributions
  const [isAddVenueOpen, setIsAddVenueOpen] = useState(false);
  const [newVenueForm, setNewVenueForm] = useState({ 
    name: '', 
    city: '', 
    state: '', 
    country: '', 
    address: '',
    website: '',
    capacity: '', 
    email: '', 
    buyers: '',
    place_type: 'venue'
  });
  
  const [intelVenueId, setIntelVenueId] = useState<string | null>(null);
  const [newIntelForm, setNewIntelForm] = useState({ payout: 5, loadIn: 5, notes: '' });

  // Beacon System
  const [beaconForm, setBeaconForm] = useState(() => ({
    targetRegion: '',
    radius: '50 MI',
    startDate: '',
    endDate: '',
    contactLocal: resolveBandDirectContactEmail(activeBand, userProfile),
  }));

  React.useEffect(() => {
    const resolvedEmail = resolveBandDirectContactEmail(activeBand, userProfile);
    setBeaconForm((prev) => ({
      ...prev,
      contactLocal: resolvedEmail,
    }));
  }, [resolvedBandId, activeBand, userProfile?.email]);

  React.useEffect(() => {
    if (!focusedVenueRequest?.nonce || !focusedVenueRequest.venueName) return;
    setActiveTab('directory');
    setShowBookmarksOnly(false);
    setCategoryFilter('venue');
    setSelectedCityFilter(null);
    setSearchTerm(focusedVenueRequest.venueName);
    setAreAllExpanded(true);
    setGlobalExpandState(true);
  }, [focusedVenueRequest]);

  // Swipe logic indices tracker and handlers
  const [activeIntelIndex, setActiveIntelIndex] = useState<Record<string, number>>({});
  const [touchStart, setTouchStart] = useState<number | null>(null);
  const [touchEnd, setTouchEnd] = useState<number | null>(null);
  const minSwipeDistance = 40;

  const onTouchStart = (e: React.TouchEvent) => {
    setTouchEnd(null);
    setTouchStart(e.targetTouches[0].clientX);
  };

  const onTouchMove = (e: React.TouchEvent) => {
    setTouchEnd(e.targetTouches[0].clientX);
  };

  const onTouchEndHandler = (venueId: string, entriesLen: number) => {
    if (!touchStart || !touchEnd) return;
    const distance = touchStart - touchEnd;
    const isLeftSwipe = distance > minSwipeDistance;
    const isRightSwipe = distance < -minSwipeDistance;

    if (isLeftSwipe || isRightSwipe) {
      setActiveIntelIndex(prev => {
        const activeIdx = prev[venueId] !== undefined ? Math.max(0, Math.min(prev[venueId], entriesLen - 1)) : 0;
        let newIdx = activeIdx;
        if (isLeftSwipe) {
          newIdx = (activeIdx + 1) % entriesLen;
        } else if (isRightSwipe) {
          newIdx = (activeIdx - 1 + entriesLen) % entriesLen;
        }
        return { ...prev, [venueId]: newIdx };
      });
    }
  };

  // Contact Suggestion Tracker
  const [suggestionModalVenue, setSuggestionModalVenue] = useState<any>(null);
  const [suggestionForm, setSuggestionForm] = useState({ buyer_name: '', booking_email: '' });

  const handleOpenSuggestion = (venue: any) => {
    setSuggestionModalVenue(venue);
    setSuggestionForm({ buyer_name: venue.buyers, booking_email: venue.email });
  };

  const handleSubmitSuggestion = async () => {
    if (!suggestionModalVenue) return;
    const supabase = getSupabase();
    if (supabase && !isEgressCircuitBreakerActive()) {
        try {
            await supabase.from('contact_suggestions').insert([{
                venue_id: suggestionModalVenue.id,
                suggested_buyer_name: suggestionForm.buyer_name,
                suggested_booking_email: suggestionForm.booking_email,
                status: 'pending'
            }]);
            triggerNotification('Correction submitted to verification queue.');
        } catch (e) {
            triggerNotification('Correction submitted to verification queue (local reserve).');
        }
    } else {
        triggerNotification('Correction submitted to verification queue (offline auth).');
    }
    setSuggestionModalVenue(null);
  };

  // Community Upkeep Modals: Report Closed & Claim Venue (local pending queue via scopedStorage)
  const VENUE_CLOSURE_REPORTS_KEY = 'nexus_venue_closure_reports_v1';
  const VENUE_CLAIMS_KEY = 'nexus_venue_claims_v1';

  const readQueuedVenueIds = (storageKey: string): string[] => {
    const scopeId = userProfile?.id || resolveActiveAuthScopeId();
    if (!scopeId) return [];
    try {
      const raw = readScopedStorageItem(storageKey, scopeId);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      return parsed
        .map((entry: any) => (typeof entry === 'string' ? entry : entry?.venue_id))
        .filter((id: any): id is string => typeof id === 'string' && id.length > 0);
    } catch {
      return [];
    }
  };

  const [reportClosedVenue, setReportClosedVenue] = useState<any>(null);
  const [reportClosedReason, setReportClosedReason] = useState<string>('permanently_closed');
  const [reportClosedNote, setReportClosedNote] = useState<string>('');
  const [reportedClosedVenueIds, setReportedClosedVenueIds] = useState<string[]>(() =>
    readQueuedVenueIds(VENUE_CLOSURE_REPORTS_KEY)
  );

  const [claimVenueTarget, setClaimVenueTarget] = useState<any>(null);
  const [claimVenueForm, setClaimVenueForm] = useState({
    role: 'Venue Owner / Manager',
    contact_email: '',
    proof_url: '',
    notes: '',
  });
  const [pendingClaimVenueIds, setPendingClaimVenueIds] = useState<string[]>(() =>
    readQueuedVenueIds(VENUE_CLAIMS_KEY)
  );

  useEffect(() => {
    setReportedClosedVenueIds(readQueuedVenueIds(VENUE_CLOSURE_REPORTS_KEY));
    setPendingClaimVenueIds(readQueuedVenueIds(VENUE_CLAIMS_KEY));
  }, [userProfile?.id]);

  const handleOpenReportClosed = (venue: any) => {
    setReportClosedVenue(venue);
    setReportClosedReason('permanently_closed');
    setReportClosedNote('');
  };

  const handleSubmitReportClosed = () => {
    if (!reportClosedVenue?.id) return;
    const scopeId = userProfile?.id || resolveActiveAuthScopeId();
    const record = {
      venue_id: reportClosedVenue.id,
      venue_name: reportClosedVenue.name,
      reason: reportClosedReason,
      note: reportClosedNote.trim(),
      status: 'pending_local',
      created_at: new Date().toISOString(),
    };
    if (scopeId) {
      try {
        const raw = readScopedStorageItem(VENUE_CLOSURE_REPORTS_KEY, scopeId);
        const existing = raw ? JSON.parse(raw) : [];
        const nextList = Array.isArray(existing)
          ? [...existing.filter((x: any) => x?.venue_id !== reportClosedVenue.id), record]
          : [record];
        writeScopedStorageItem(VENUE_CLOSURE_REPORTS_KEY, scopeId, JSON.stringify(nextList));
      } catch {
        // Ignore storage quota failures cleanly
      }
    }
    setReportedClosedVenueIds((prev) =>
      prev.includes(reportClosedVenue.id) ? prev : [...prev, reportClosedVenue.id]
    );
    triggerNotification('Queued locally for review — will sync once venue flags are enabled.');
    setReportClosedVenue(null);
  };

  const handleOpenClaimVenue = (venue: any) => {
    setClaimVenueTarget(venue);
    setClaimVenueForm({
      role: 'Venue Owner / Manager',
      contact_email: userProfile?.email || '',
      proof_url: '',
      notes: '',
    });
  };

  const handleSubmitClaimVenue = () => {
    if (!claimVenueTarget?.id) return;
    if (!claimVenueForm.contact_email.trim()) {
      triggerNotification('Please enter a contact email for verification.');
      return;
    }
    const scopeId = userProfile?.id || resolveActiveAuthScopeId();
    const record = {
      venue_id: claimVenueTarget.id,
      venue_name: claimVenueTarget.name,
      role: claimVenueForm.role,
      contact_email: claimVenueForm.contact_email.trim(),
      proof_url: claimVenueForm.proof_url.trim(),
      notes: claimVenueForm.notes.trim(),
      status: 'pending_review',
      created_at: new Date().toISOString(),
    };
    if (scopeId) {
      try {
        const raw = readScopedStorageItem(VENUE_CLAIMS_KEY, scopeId);
        const existing = raw ? JSON.parse(raw) : [];
        const nextList = Array.isArray(existing)
          ? [...existing.filter((x: any) => x?.venue_id !== claimVenueTarget.id), record]
          : [record];
        writeScopedStorageItem(VENUE_CLAIMS_KEY, scopeId, JSON.stringify(nextList));
      } catch {
        // Ignore storage quota failures cleanly
      }
    }
    setPendingClaimVenueIds((prev) =>
      prev.includes(claimVenueTarget.id) ? prev : [...prev, claimVenueTarget.id]
    );
    triggerNotification(
      'Ownership verification claim queued locally for review — ready to sync once venue claims are enabled.'
    );
    setClaimVenueTarget(null);
  };

  const handleBroadcastBeacon = async () => {
    if (!beaconForm.targetRegion.trim() || !beaconForm.startDate || !beaconForm.endDate) {
      triggerNotification('Please fill required fields (Target Location, Window Start/End).');
      return;
    }
    const supabase = getSupabase();
    const parsedRadius = parseInt(String(beaconForm.radius).replace(/[^0-9]/g, ''), 10) || 50;
    const contactLocal = (beaconForm.contactLocal || resolveBandDirectContactEmail(activeBand, userProfile)).trim();
    const bandIdentifier = ensureUUID(resolvedBandId || activeBandName || 'band-routing');
    const payload: BandRoutingBeacon = {
      id: ensureUUID(`beacon_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`),
      band_id: bandIdentifier,
      band_name: activeBandName || activeBand?.name || userProfile?.band_name || 'Touring Artist',
      target_region: beaconForm.targetRegion.trim(),
      availability_start: beaconForm.startDate,
      availability_end: beaconForm.endDate,
      start_date: beaconForm.startDate,
      end_date: beaconForm.endDate,
      radius_miles: parsedRadius,
      contact_local: contactLocal,
      booking_email: contactLocal,
      genre_tags: (activeBand as any)?.genre_tags || userProfile?.genre_tags || [],
      is_active: true,
      created_at: new Date().toISOString(),
    };

    try {
      if (supabase && !isEgressCircuitBreakerActive()) {
        await executeWithSchemaResilience(
          async (clean) => await supabase.from('routing_beacons_v1').insert([clean]),
          payload
        );
      }

      setBeacons((prev) => {
        const next = [payload, ...prev];
        try {
          const scopeId = getStorageScopeId();
          if (scopeId) {
            const localStr = readScopedStorageItem('nexus_core_routing_beacons_v1', scopeId);
            const parsed = localStr ? JSON.parse(localStr) : [];
            const allBeacons = Array.isArray(parsed) ? [payload, ...parsed.filter((b: any) => b?.id !== payload.id)] : [payload];
            writeScopedStorageItem('nexus_core_routing_beacons_v1', scopeId, JSON.stringify(allBeacons));
          }
        } catch (_) {}
        return next;
      });
      triggerNotification(`Beacon broadcasted for ${beaconForm.targetRegion.trim()} (${parsedRadius} MI radius)`);
      setBeaconForm((p) => ({ ...p, targetRegion: '', startDate: '', endDate: '' }));
    } catch (_) {
      triggerNotification('Broadcast submitted to queue (local fallback).');
    }
  };

  const handleToggleBeaconStatus = async (beaconId: string) => {
    const current = beacons.find((b) => b.id === beaconId);
    if (!current) return;
    const nextActive = current.is_active === false;

    setBeacons((prev) =>
      prev.map((b) => (b.id === beaconId ? { ...b, is_active: nextActive } : b))
    );

    try {
      const scopeId = getStorageScopeId();
      const localStr = scopeId ? readScopedStorageItem('nexus_core_routing_beacons_v1', scopeId) : null;
      if (localStr && scopeId) {
        const parsed = JSON.parse(localStr);
        if (Array.isArray(parsed)) {
          const updatedAll = parsed.map((b: any) => (b?.id === beaconId ? { ...b, is_active: nextActive } : b));
          writeScopedStorageItem('nexus_core_routing_beacons_v1', scopeId, JSON.stringify(updatedAll));
        }
      }
    } catch (_) {}

    const supabase = getSupabase();
    if (supabase && !isEgressCircuitBreakerActive()) {
      try {
        await executeWithSchemaResilience(
          async (clean) => await supabase.from('routing_beacons_v1').update(clean).eq('id', beaconId),
          { is_active: nextActive }
        );
      } catch (err) {
        console.warn('[BlackBookView] Could not toggle beacon status in Supabase:', err);
      }
    }

    triggerNotification(nextActive ? `Resumed beacon for ${current.target_region}.` : `Paused beacon for ${current.target_region}.`);
  };

  const handleDeleteBeacon = async (beaconId: string) => {
    const current = beacons.find((b) => b.id === beaconId);
    setBeacons((prev) => prev.filter((b) => b.id !== beaconId));

    try {
      const scopeId = getStorageScopeId();
      const localStr = scopeId ? readScopedStorageItem('nexus_core_routing_beacons_v1', scopeId) : null;
      if (localStr && scopeId) {
        const parsed = JSON.parse(localStr);
        if (Array.isArray(parsed)) {
          const updatedAll = parsed.filter((b: any) => b?.id !== beaconId);
          writeScopedStorageItem('nexus_core_routing_beacons_v1', scopeId, JSON.stringify(updatedAll));
        }
      }
    } catch (_) {}

    const supabase = getSupabase();
    if (supabase && !isEgressCircuitBreakerActive()) {
      try {
        await supabase.from('routing_beacons_v1').delete().eq('id', beaconId);
      } catch (err) {
        console.warn('[BlackBookView] Could not delete beacon in Supabase:', err);
      }
    }

    triggerNotification(`Deleted routing beacon${current?.target_region ? ` for ${current.target_region}` : ''}.`);
  };

  const isCreativeField = userProfile?.account_type === 'creative';
  const activeMetadata = isCreativeField ? userProfile?.creative_metadata : userProfile?.promoter_metadata;
  const savedVenueIds = activeMetadata?.saved_venues || [];

  // Expand / Collapse state for all cards
  const [areAllExpanded, setAreAllExpanded] = useState<boolean>(false);
  const [globalExpandState, setGlobalExpandState] = useState<boolean | undefined>(undefined);

  // Active places excluding deleted records (both by ID and by normalized name_city key)
  const activePlaces = useMemo(() => {
    return localVenues.filter(v => {
      if (!v) return false;
      if (v.id && deletedVenueIds.has(v.id)) return false;
      const key = `${(v.name || '').toLowerCase().trim()}_${(v.city || '').toLowerCase().trim()}`;
      if (deletedVenueKeys.has(key)) return false;
      return true;
    });
  }, [localVenues, deletedVenueIds, deletedVenueKeys]);

  // Helper to classify place types consistently across filters, tabs, and city badge counts
  const isPlaceStudio = (v: any) => {
    return v.place_type === 'studio' || !!v.name?.toLowerCase().match(/\b(studio|recording|sound lab|mastering|tracking)\b/i);
  };

  const isPlaceRehearsal = (v: any) => {
    return v.place_type === 'rehearsal' || v.place_type === 'other' || !!v.name?.toLowerCase().match(/\b(rehearsal|lockout|jam space|production center)\b/i);
  };

  const isPlaceVenue = (v: any) => {
    if (v.place_type === 'studio' || v.place_type === 'rehearsal') return false;
    if (isPlaceStudio(v) || isPlaceRehearsal(v)) return false;
    return true;
  };

  const isPlaceInCategory = (v: any, cat: 'venue' | 'studio' | 'rehearsal' | 'promoter' | 'saved', isSavedOnly: boolean) => {
    if (cat === 'promoter') return false;
    if (cat === 'saved' || isSavedOnly) {
      return savedVenueIds.includes(v.id);
    }
    if (cat === 'studio') {
      return isPlaceStudio(v);
    }
    if (cat === 'rehearsal') {
      return isPlaceRehearsal(v);
    }
    return isPlaceVenue(v);
  };

  // Compute category counts for tab headers
  const venuesCount = useMemo(() => activePlaces.filter(v => isPlaceVenue(v)).length, [activePlaces]);
  const studiosCount = useMemo(() => activePlaces.filter(v => isPlaceStudio(v)).length, [activePlaces]);
  const rehearsalCount = useMemo(() => activePlaces.filter(v => isPlaceRehearsal(v)).length, [activePlaces]);
  const promotersCount = useMemo(() => promotersList.length, [promotersList]);
  const savedCount = useMemo(() => activePlaces.filter(v => savedVenueIds.includes(v.id)).length, [activePlaces, savedVenueIds]);
  const standbyCount = useMemo(() => activePlaces.filter(v => Boolean(v.is_standby_open)).length, [activePlaces]);
  const detectedDefunctCount = useMemo(() => {
    return activePlaces.filter(v => detectDefunctReason(v) !== null).length;
  }, [activePlaces]);

  // Debounced server-side query when searchTerm changes so full Postgres directory is searchable
  useEffect(() => {
    const cleanQ = searchTerm.trim();
    if (cleanQ.length < 2 || categoryFilter === 'promoter') return;
    let active = true;
    const timer = setTimeout(async () => {
      let customOverrides: Record<string, any> = {};
      try {
        const scopeId = getStorageScopeId();
        const overridesStr = scopeId
          ? readScopedStorageItem('nexus_venue_custom_overrides', scopeId)
          : null;
        if (overridesStr) customOverrides = JSON.parse(overridesStr);
      } catch {}

      try {
        const { venues: matchedRows } = await queryPaginatedVenues({
          search: cleanQ,
          page: 0,
          pageSize: 30,
          standbyOnly: standbyFilterOnly,
        });
        if (!active || matchedRows.length === 0) return;

        const mapped = matchedRows
          .filter((v) => !v.deleted_at && !isIrrelevantPlace(v))
          .map((v, idx) => normalizeDbVenueRow(v, idx, customOverrides));

        setLocalVenues((prev) => {
          const existingIds = new Set(prev.map((p) => p.id).filter(Boolean));
          const existingKeys = new Set(
            prev.map((p) => `${(p.name || '').toLowerCase().trim()}_${(p.city || '').toLowerCase().trim()}`)
          );
          const additions = mapped.filter((m) => {
            const key = `${(m.name || '').toLowerCase().trim()}_${(m.city || '').toLowerCase().trim()}`;
            if (deletedVenueKeys.has(key) || (m.id && deletedVenueIds.has(m.id))) return false;
            if (existingKeys.has(key) || (m.id && existingIds.has(m.id))) return false;
            existingKeys.add(key);
            if (m.id) existingIds.add(m.id);
            return true;
          });
          return additions.length > 0 ? [...prev, ...additions] : prev;
        });
      } catch (_) {}
    }, 320);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [searchTerm, categoryFilter, standbyFilterOnly, normalizeDbVenueRow, deletedVenueKeys, deletedVenueIds]);

  // Debounced Photon OpenStreetMap live venue discovery
  useEffect(() => {
    const cleanQ = searchTerm.trim();
    if (
      activeTab !== 'directory' ||
      categoryFilter === 'promoter' ||
      categoryFilter === 'saved' ||
      cleanQ.length < 2 ||
      isEgressCircuitBreakerActive()
    ) {
      setOsmDiscoveryResults([]);
      setLoadingOsm(false);
      return;
    }
    let active = true;
    setLoadingOsm(true);
    const timer = setTimeout(async () => {
      try {
        const results = await searchPhotonVenues(cleanQ);
        if (active) {
          setOsmDiscoveryResults(results);
        }
      } catch (_) {
        if (active) setOsmDiscoveryResults([]);
      } finally {
        if (active) setLoadingOsm(false);
      }
    }, 450);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [searchTerm, activeTab, categoryFilter]);

  // Derive unique seeded cities and places counts separated and filtered by the currently active category
  const seededHubsWithCounts = useMemo(() => {
    const totalCountsByCity: Record<string, number> = {};
    const categoryCountsByCity: Record<string, number> = {};

    activePlaces.forEach(p => {
      if (!p.city) return;
      const cleanCity = p.city.trim();
      if (!cleanCity) return;
      const normalized = cleanCity;
      totalCountsByCity[normalized] = (totalCountsByCity[normalized] || 0) + 1;
      if (isPlaceInCategory(p, categoryFilter, showBookmarksOnly)) {
        categoryCountsByCity[normalized] = (categoryCountsByCity[normalized] || 0) + 1;
      }
    });

    // Merge explicitly seeded hubs with all cities found in active places
    const allKnownCities = Array.from(new Set([...seededHubs, ...Object.keys(totalCountsByCity)]));
    return allKnownCities
      .map(city => ({
        city,
        count: categoryCountsByCity[city] || 0,
        totalCount: totalCountsByCity[city] || 0
      }))
      .filter(item => item.count > 0 || seededHubs.some(sh => sh.toLowerCase() === item.city.toLowerCase()))
      .sort((a, b) => b.count - a.count || b.totalCount - a.totalCount || a.city.localeCompare(b.city));
  }, [activePlaces, seededHubs, categoryFilter, showBookmarksOnly, savedVenueIds]);

  const activeCategoryPlacesCount = useMemo(() => {
    if (categoryFilter === 'promoter') return promotersCount;
    if (categoryFilter === 'saved' || showBookmarksOnly) return savedCount;
    if (categoryFilter === 'studio') return studiosCount;
    if (categoryFilter === 'rehearsal') return rehearsalCount;
    return venuesCount;
  }, [categoryFilter, showBookmarksOnly, promotersCount, savedCount, studiosCount, rehearsalCount, venuesCount]);

  // Radius anchor center resolution (City Filter -> Search Query City -> User Profile City)
  const radiusAnchor = useMemo(() => {
    if (!radiusMiles) return null;
    if (selectedCityFilter) {
      const geo = resolveLocationCoordinates({ city: selectedCityFilter, fallbackKey: selectedCityFilter });
      if (geo) return { ...geo, label: selectedCityFilter };
    }
    if (searchTerm.trim().length >= 2) {
      const geo = resolveLocationCoordinates({ city: searchTerm.trim(), fallbackKey: searchTerm.trim() });
      if (geo) return { ...geo, label: geo.label || searchTerm.trim() };
    }
    if (userProfile?.city) {
      const geo = resolveLocationCoordinates({
        city: userProfile.city,
        state: userProfile.state_province,
        fallbackKey: `${userProfile.city}, ${userProfile.state_province || ''}`,
      });
      if (geo) return { ...geo, label: `${userProfile.city}${userProfile.state_province ? `, ${userProfile.state_province}` : ''}` };
    }
    return null;
  }, [radiusMiles, selectedCityFilter, searchTerm, userProfile?.city, userProfile?.state_province]);

  useEffect(() => {
    if (!isToolsMenuOpen) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (toolsMenuRef.current && !toolsMenuRef.current.contains(event.target as Node)) {
        setIsToolsMenuOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setIsToolsMenuOpen(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isToolsMenuOpen]);

  useEffect(() => {
    setVisibleCount(BLACK_BOOK_PAGE_SIZE);
  }, [
    searchTerm,
    categoryFilter,
    showBookmarksOnly,
    selectedCityFilter,
    standbyFilterOnly,
    radiusMiles,
    sortBy,
    activeBand?.id,
  ]);

  const filteredVenues = useMemo(() => {
    const base = activePlaces.filter(v => {
      if (selectedCityFilter && v.city.toLowerCase() !== selectedCityFilter.toLowerCase()) {
        return false;
      }
      if (!isPlaceInCategory(v, categoryFilter, showBookmarksOnly)) {
        return false;
      }
      if (standbyFilterOnly && !v.is_standby_open) {
        return false;
      }
      if (!searchTerm.trim()) return true;
      const q = searchTerm.toLowerCase();
      return (
        v.city.toLowerCase().includes(q) ||
        v.name.toLowerCase().includes(q) ||
        (v.state && v.state.toLowerCase().includes(q)) ||
        (v.country && v.country.toLowerCase().includes(q)) ||
        (v.address && v.address.toLowerCase().includes(q)) ||
        (v.buyers && v.buyers.toLowerCase().includes(q)) ||
        (v.talent_buyer && v.talent_buyer.toLowerCase().includes(q)) ||
        (v.email && v.email.toLowerCase().includes(q)) ||
        (v.booking_email && v.booking_email.toLowerCase().includes(q)) ||
        (v.phone && v.phone.toLowerCase().includes(q))
      );
    });

    if (radiusMiles && radiusAnchor) {
      return filterVenuesByRadius(base, radiusAnchor, radiusMiles);
    }
    return base;
  }, [activePlaces, selectedCityFilter, categoryFilter, showBookmarksOnly, standbyFilterOnly, searchTerm, radiusMiles, radiusAnchor, savedVenueIds]);

  const sortedFilteredVenues = useMemo(
    () => sortBlackBookVenues(filteredVenues, sortBy, activeBand, radiusAnchor),
    [filteredVenues, sortBy, activeBand, radiusAnchor]
  );

  const paginatedVenues = useMemo(
    () => paginateBlackBookItems(sortedFilteredVenues, visibleCount),
    [sortedFilteredVenues, visibleCount]
  );

  const filteredPromoters = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return promotersList.filter((p) => {
      if (selectedCityFilter && !(p.location || '').toLowerCase().includes(selectedCityFilter.toLowerCase())) {
        return false;
      }
      if (!q) return true;
      const hay = [
        p.name,
        p.entity_name,
        p.location,
        p.email,
        p.bio,
        Array.isArray(p.genres) ? p.genres.join(' ') : '',
        Array.isArray(p.active_venues) ? p.active_venues.join(' ') : '',
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [promotersList, selectedCityFilter, searchTerm]);

  const paginatedPromoters = useMemo(
    () => paginateBlackBookItems(filteredPromoters, visibleCount),
    [filteredPromoters, visibleCount]
  );

  const uniqueOsmDiscoveries = useMemo(() => {
    if (!osmDiscoveryResults.length) return [];
    const existingKeys = new Set(
      activePlaces.map((v) => `${(v.name || '').toLowerCase().trim()}_${(v.city || '').toLowerCase().trim()}`)
    );
    const deduped = osmDiscoveryResults.filter((osm) => {
      const key = `${(osm.name || '').toLowerCase().trim()}_${(osm.city || '').toLowerCase().trim()}`;
      return !existingKeys.has(key);
    });
    if (radiusMiles && radiusAnchor) {
      return filterVenuesByRadius(deduped, radiusAnchor, radiusMiles);
    }
    return deduped;
  }, [osmDiscoveryResults, activePlaces, radiusMiles, radiusAnchor]);

  // Batch-resolve visible page buyer emails/names/promoter_ids once per page (zero N+1 queries)
  const buyerBatchSignature = useMemo(
    () => paginatedVenues.visibleItems.map((v) => `${v.id}:${v.email || ''}:${v.buyers || ''}:${v.promoter_id || ''}`).join('|'),
    [paginatedVenues.visibleItems]
  );

  useEffect(() => {
    if (categoryFilter === 'promoter' || paginatedVenues.visibleItems.length === 0) return;
    const supabase = getSupabase();
    if (!supabase) return;
    let active = true;
    const timer = setTimeout(async () => {
      try {
        const resolved = await batchResolveVenueBuyers(supabase, paginatedVenues.visibleItems);
        if (active) {
          setResolvedBuyersMap(resolved);
        }
      } catch (_) {}
    }, 150);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [buyerBatchSignature, categoryFilter, paginatedVenues.visibleItems]);

  const resolveVenueEditActor = useCallback(() => {
    const ownedEntityIds: string[] = [];
    const candidateOwned = [
      userProfile?.promoter_id,
      userProfile?.registered_promoter_id,
      userProfile?.promoter_metadata?.id,
      userProfile?.venue_id,
      userProfile?.activeEntityId,
    ];
    for (const c of candidateOwned) {
      if (typeof c === 'string' && c.trim()) ownedEntityIds.push(c.trim());
    }
    const roleLower = String(userProfile?.role || '').toLowerCase();
    return {
      userId: userProfile?.id || resolveActiveAuthScopeId() || null,
      isAdmin: roleLower === 'admin' || roleLower === 'super_admin' || userProfile?.is_admin === true,
      ownedEntityIds,
    };
  }, [userProfile]);

  const handleOpenEditVenue = (venue: any) => {
    const editPerm = canUserEditBlackBookVenue(venue, resolveVenueEditActor());
    if (!editPerm.allowed) {
      triggerNotification(
        'This venue card is claimed and locked by its verified owner. Use "Suggest Correction" to propose updates.'
      );
      return;
    }

    setEditVenueForm({
      id: venue.id,
      name: venue.name || '',
      place_type: venue.place_type || 'venue',
      capacity: venue.capacity !== undefined ? String(venue.capacity) : '',
      address: venue.address || '',
      city: venue.city || '',
      state: venue.state || venue.state_province || '',
      country: venue.country || '',
      website: venue.website || '',
      lat: venue.lat !== undefined && venue.lat !== null ? String(venue.lat) : '',
      lng: venue.lng !== undefined && venue.lng !== null ? String(venue.lng) : '',
      buyers: venue.talent_buyer || venue.buyers || '',
      email: venue.booking_email || venue.email || '',
      phone: venue.phone || '',
      genreFit:
        computeVenueGenreFit(venue, activeBand).score ??
        Number(venue.genreFit ?? venue.genre_fit ?? 85),
      payoutRating: Number(venue.payoutRating ?? venue.payout_rating ?? 4.5),
      loadInRating: Number(venue.loadInRating ?? venue.load_in_rating ?? 4.0),
      is_standby_open: Boolean(venue.is_standby_open),
      standby_notes: venue.standby_notes || '',
      notes: '',
      intelNote: ''
    });
    setIsEditVenueOpen(true);
  };

  const handleSaveEditVenue = async () => {
    if (!editVenueForm.id || !editVenueForm.name || !editVenueForm.city) {
      triggerNotification("Name and City are required.");
      return;
    }

    const existingTargetVenue = localVenues.find((v) => v.id === editVenueForm.id);
    if (existingTargetVenue) {
      const editPerm = canUserEditBlackBookVenue(existingTargetVenue, resolveVenueEditActor());
      if (!editPerm.allowed) {
        setIsEditVenueOpen(false);
        triggerNotification(
          'Edit blocked: this venue card is claimed and locked by its verified owner.'
        );
        return;
      }
    }

    const capNum = parseInt(editVenueForm.capacity, 10);
    const effectiveCap = isNaN(capNum) ? 0 : capNum;

    let parsedLat = editVenueForm.lat ? parseFloat(editVenueForm.lat) : null;
    let parsedLng = editVenueForm.lng ? parseFloat(editVenueForm.lng) : null;
    if (
      !isEgressCircuitBreakerActive() &&
      ((parsedLat === null || isNaN(parsedLat)) || (parsedLng === null || isNaN(parsedLng)))
    ) {
      const geoQuery = [editVenueForm.address, editVenueForm.city, editVenueForm.state, editVenueForm.country].filter(Boolean).join(', ');
      const geocoded = await geocodePlacePhoton(geoQuery);
      if (geocoded) {
        parsedLat = geocoded.lat;
        parsedLng = geocoded.lng;
      } else {
        parsedLat = null;
        parsedLng = null;
      }
    }

    const actorName = userProfile?.name || userProfile?.full_name || userProfile?.console_handle || 'MEMBER';
    const updatedTimestamp = new Date().toISOString();
    const fullAddress = [editVenueForm.address, editVenueForm.city, editVenueForm.state].filter(Boolean).join(', ');

    const wasAutoStub = Boolean(
      existingTargetVenue &&
        (existingTargetVenue.status === 'unclaimed' ||
          existingTargetVenue.status === 'unverified-stub' ||
          existingTargetVenue.source === 'auto_show_entry' ||
          existingTargetVenue.source === 'community_show_seed' ||
          existingTargetVenue.needs_enrichment === true)
    );

    const updatedData: any = {
      name: editVenueForm.name.trim(),
      place_type: editVenueForm.place_type,
      capacity: effectiveCap,
      address: editVenueForm.address.trim(),
      full_address: fullAddress,
      city: editVenueForm.city.trim(),
      state: editVenueForm.state.trim(),
      state_province: editVenueForm.state.trim(),
      country: editVenueForm.country.trim() || '',
      website: editVenueForm.website.trim(),
      lat: parsedLat,
      lng: parsedLng,
      buyers: editVenueForm.buyers.trim(),
      talent_buyer: editVenueForm.buyers.trim(),
      email: editVenueForm.email.trim(),
      booking_email: editVenueForm.email.trim(),
      phone: editVenueForm.phone.trim(),
      genreFit: Math.min(100, Math.max(0, Number(editVenueForm.genreFit) || 0)),
      genre_fit: Math.min(100, Math.max(0, Number(editVenueForm.genreFit) || 0)),
      genre_fit_verified: true,
      payoutRating: Number(editVenueForm.payoutRating),
      payout_rating: Number(editVenueForm.payoutRating),
      loadInRating: Number(editVenueForm.loadInRating),
      load_in_rating: Number(editVenueForm.loadInRating),
      is_standby_open: Boolean(editVenueForm.is_standby_open),
      standby_notes: editVenueForm.standby_notes.trim(),
      needs_enrichment: false,
      status: existingTargetVenue?.status === 'claimed' ? 'claimed' : 'verified',
      ...(wasAutoStub ? { source: 'community_verified' } : {}),
      updated_by: actorName,
      updated_at: updatedTimestamp,
    };

    // Update local state
    setLocalVenues(prev => prev.map(v => {
      if (v.id === editVenueForm.id) {
        const existingEntries = Array.isArray(v.intelEntries) ? [...v.intelEntries] : [];
        const noteToAdd = editVenueForm.notes?.trim() || editVenueForm.intelNote?.trim();
        if (noteToAdd) {
          existingEntries.unshift(`[UPDATED] ${noteToAdd}`);
        }
        return {
          ...v,
          ...updatedData,
          intelEntries: existingEntries,
          intel_entries: existingEntries,
        };
      }
      return v;
    }));

    if (setVenues) {
      setVenues(prev => prev.map(v => v.id === editVenueForm.id ? { ...v, ...updatedData } : v));
    }

    // Keep IndexedDB nexus_master_venues synchronized (explicit user edit overwrites curated fields)
    mergeVenueIntoIndexedDbCache({ id: editVenueForm.id, ...updatedData }, { overwriteCurated: true }).catch(() => {});

    // Save to scopedStorage overrides
    try {
      const scopeId = getStorageScopeId();
      if (scopeId) {
        const overridesStr = readScopedStorageItem('nexus_venue_custom_overrides', scopeId);
        const overrides = overridesStr ? JSON.parse(overridesStr) : {};
        overrides[editVenueForm.id] = updatedData;
        writeScopedStorageItem('nexus_venue_custom_overrides', scopeId, JSON.stringify(overrides));
      }
    } catch {}

    // Persist to Supabase with schema resilience (promote to upsert if offline-created stub wasn't in DB yet)
    const supabase = getSupabase();
    if (supabase && !isEgressCircuitBreakerActive()) {
      try {
        const dbPayload = {
          name: updatedData.name,
          place_type: updatedData.place_type,
          capacity: updatedData.capacity,
          address: updatedData.address,
          full_address: updatedData.full_address,
          city: updatedData.city,
          state_province: updatedData.state_province,
          country: updatedData.country,
          website: updatedData.website,
          lat: updatedData.lat,
          lng: updatedData.lng,
          buyers: updatedData.buyers,
          talent_buyer: updatedData.talent_buyer,
          email: updatedData.email,
          booking_email: updatedData.booking_email,
          phone: updatedData.phone,
          genre_fit: updatedData.genre_fit,
          payout_rating: updatedData.payout_rating,
          load_in_rating: updatedData.load_in_rating,
          is_standby_open: updatedData.is_standby_open,
          standby_notes: updatedData.standby_notes,
          needs_enrichment: false,
          status: updatedData.status,
          ...(wasAutoStub ? { source: updatedData.source } : {}),
          updated_by: updatedData.updated_by,
          updated_at: updatedData.updated_at,
        };
        const updateRes = await executeWithSchemaResilience(
          async (clean) =>
            await supabase
              .from('venues')
              .update(clean)
              .eq('id', editVenueForm.id)
              .select('id'),
          dbPayload
        );
        if (!updateRes.error && Array.isArray(updateRes.data) && updateRes.data.length === 0) {
          await executeWithSchemaResilience(
            async (clean) =>
              await supabase
                .from('venues')
                .upsert({ id: editVenueForm.id, ...clean }, { onConflict: 'id' }),
            dbPayload
          );
        }
      } catch (err) {
        console.warn("Could not sync edit to Supabase:", err);
      }
    }

    setIsEditVenueOpen(false);
    triggerNotification(`Updated details for ${editVenueForm.name}`);
  };

  const handleOpenDeleteVenue = (id: string, name: string, venueObj?: any) => {
    const targetVenue = venueObj || localVenues.find((v) => v.id === id);
    if (targetVenue) {
      const editPerm = canUserEditBlackBookVenue(targetVenue, resolveVenueEditActor());
      if (!editPerm.allowed) {
        triggerNotification(
          'This venue card is claimed and locked by its verified owner and cannot be deleted.'
        );
        return;
      }
    }

    setVenueToDelete({
      id,
      name,
      city: venueObj?.city,
      state: venueObj?.state || venueObj?.state_province,
      capacity: venueObj?.capacity,
      source: venueObj?.source
    });
    setIsDeleteConfirmOpen(true);
  };

  const softDeleteVenuesInSupabase = useCallback(async (ids: string[]) => {
    const supabase = getSupabase();
    if (!supabase || ids.length === 0 || isEgressCircuitBreakerActive()) return;
    const deletedAt = new Date().toISOString();
    const actor = userProfile?.name || userProfile?.full_name || 'MEMBER';
    try {
      const { error } = await supabase
        .from('venues')
        .update({ deleted_at: deletedAt, updated_by: actor, updated_at: deletedAt })
        .in('id', ids);
      if (error && isMissingColumnError(error)) {
        await supabase.from('venues').delete().in('id', ids);
      }
    } catch (err) {
      console.warn('Could not soft-delete venues in Supabase:', err);
    }
  }, [userProfile]);

  const handleConfirmDelete = async () => {
    if (!venueToDelete) return;
    const { id, name } = venueToDelete;
    const venueObj = localVenues.find(v => v.id === id) || venueToDelete;
    const city = (venueObj.city || '').trim().toLowerCase();
    const nameLower = (venueObj.name || name || '').trim().toLowerCase();
    const key = `${nameLower}_${city}`;
    const deletedAt = new Date().toISOString();
    const archivedVenue = { ...venueObj, deleted_at: deletedAt };

    // Remove from active localVenues
    setLocalVenues(prev => prev.filter(v => v.id !== id && `${(v.name || '').toLowerCase().trim()}_${(v.city || '').toLowerCase().trim()}` !== key));
    if (setVenues) {
      setVenues(prev => prev.filter(v => v.id !== id && `${(v.name || '').toLowerCase().trim()}_${(v.city || '').toLowerCase().trim()}` !== key));
    }

    // Update offline deleted registry
    const scopeId = getStorageScopeId();
    setDeletedVenueIds(prev => {
      const next = new Set(prev);
      if (id) next.add(id);
      if (scopeId) {
        try {
          writeScopedStorageItem('nexus_deleted_venue_ids', scopeId, JSON.stringify(Array.from(next)));
        } catch {}
      }
      return next;
    });

    setDeletedVenueKeys(prev => {
      const next = new Set(prev);
      if (key && key !== '_') next.add(key);
      if (scopeId) {
        try {
          writeScopedStorageItem('nexus_deleted_venue_keys', scopeId, JSON.stringify(Array.from(next)));
        } catch {}
      }
      return next;
    });

    // Save to deleted archive for restore
    setDeletedVenuesArchive(prev => {
      const existingIds = new Set(prev.map(p => p.id).filter(Boolean));
      const next = existingIds.has(id) ? prev : [archivedVenue, ...prev];
      if (scopeId) {
        try {
          writeScopedStorageItem('nexus_deleted_venues_archive', scopeId, JSON.stringify(next));
        } catch {}
      }
      return next;
    });

    // Sync deletion to server cache
    if (!isEgressCircuitBreakerActive()) {
      try {
        if (await getSupabaseAccessToken()) {
          await authFetch(`/api/venues/${encodeURIComponent(id || 'none')}?name=${encodeURIComponent(name || '')}&city=${encodeURIComponent(venueObj.city || '')}`, {
            method: 'DELETE'
          });
        }
      } catch (e) {
        console.warn("Could not sync delete to server cache:", e);
      }
    }

    // Soft delete in Supabase (`deleted_at = now()`)
    if (id) {
      await softDeleteVenuesInSupabase([id]);
    }

    setIsDeleteConfirmOpen(false);
    setVenueToDelete(null);
    triggerNotification(`Moved "${name}" to Trash.`);
  };

  const handleRestoreVenue = async (venue: any) => {
    if (!venue) return;
    const vId = venue.id;
    const vKey = `${(venue.name || '').toLowerCase().trim()}_${(venue.city || '').toLowerCase().trim()}`;
    const restoredVenue = { ...venue, deleted_at: null };

    // Remove from deleted trackers
    const scopeId = getStorageScopeId();
    setDeletedVenueIds(prev => {
      const next = new Set(prev);
      if (vId) next.delete(vId);
      if (scopeId) {
        try {
          writeScopedStorageItem('nexus_deleted_venue_ids', scopeId, JSON.stringify(Array.from(next)));
        } catch {}
      }
      return next;
    });

    setDeletedVenueKeys(prev => {
      const next = new Set(prev);
      if (vKey) next.delete(vKey);
      if (scopeId) {
        try {
          writeScopedStorageItem('nexus_deleted_venue_keys', scopeId, JSON.stringify(Array.from(next)));
        } catch {}
      }
      return next;
    });

    // Remove from archive
    setDeletedVenuesArchive(prev => {
      const next = prev.filter(item => item.id !== vId && `${(item.name || '').toLowerCase().trim()}_${(item.city || '').toLowerCase().trim()}` !== vKey);
      if (scopeId) {
        try {
          writeScopedStorageItem('nexus_deleted_venues_archive', scopeId, JSON.stringify(next));
        } catch {}
      }
      return next;
    });

    // Persist restore in Supabase (`deleted_at = null`)
    const supabase = getSupabase();
    if (supabase && vId && !isEgressCircuitBreakerActive()) {
      try {
        const actor = userProfile?.name || userProfile?.full_name || 'MEMBER';
        const { error } = await supabase
          .from('venues')
          .update({ deleted_at: null, updated_by: actor, updated_at: new Date().toISOString() })
          .eq('id', vId);
        if (error && !isMissingColumnError(error)) {
          await executeWithSchemaResilience(
            async (clean) => await supabase.from('venues').upsert(clean, { onConflict: 'id' }),
            {
              id: vId,
              name: venue.name,
              city: venue.city,
              state_province: venue.state || venue.state_province || null,
              country: venue.country || null,
              address: venue.address || null,
              place_type: venue.place_type || 'venue',
              capacity: venue.capacity ?? 0,
              email: venue.email || null,
              buyers: venue.buyers || null,
              deleted_at: null,
            }
          );
        }
      } catch (err) {
        console.warn('Could not restore venue in Supabase:', err);
      }
    }

    // Add back to localVenues
    setLocalVenues(prev => [restoredVenue, ...prev]);
    if (setVenues) {
      setVenues(prev => [restoredVenue, ...prev]);
    }

    triggerNotification(`Restored "${venue.name}" to directory.`);
  };

  // Long-press and Hub Deletion Handlers
  const startHubPress = (city: string) => {
    isLongPressTriggeredRef.current = false;
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
    }
    longPressTimerRef.current = setTimeout(() => {
      isLongPressTriggeredRef.current = true;
      if (typeof navigator !== 'undefined' && navigator.vibrate) {
        try { navigator.vibrate(60); } catch (e) {}
      }
      handleOpenDeleteHub(city);
    }, 550);
  };

  const cancelHubPress = () => {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  const handleHubClick = (city: string) => {
    if (isLongPressTriggeredRef.current) {
      isLongPressTriggeredRef.current = false;
      return;
    }
    if (selectedCityFilter?.toLowerCase() === city.toLowerCase()) {
      setSelectedCityFilter(null);
    } else {
      setSelectedCityFilter(city);
    }
  };

  const handleOpenDeleteHub = (city: string) => {
    const cityPlaces = activePlaces.filter(p => (p.city || '').trim().toLowerCase() === city.trim().toLowerCase());
    setHubToDelete({
      city,
      placesCount: cityPlaces.length,
      deletePlaces: true
    });
    setIsDeleteHubModalOpen(true);
  };

  const handleConfirmDeleteHub = async () => {
    if (!hubToDelete) return;
    const targetCity = hubToDelete.city.trim();
    const targetCityLower = targetCity.toLowerCase();

    // 1. Remove from seededHubs state and scopedStorage
    const scopeId = getStorageScopeId();
    setSeededHubs(prev => {
      const next = prev.filter(h => h.toLowerCase() !== targetCityLower);
      if (scopeId) {
        try {
          writeScopedStorageItem('nexus_seeded_hubs', scopeId, JSON.stringify(next));
        } catch (e) {}
      }
      return next;
    });

    // 2. If selectedCityFilter is this city, reset filter
    if (selectedCityFilter && selectedCityFilter.toLowerCase() === targetCityLower) {
      setSelectedCityFilter(null);
    }

    // 3. If deletePlaces is true, remove all places in that city
    if (hubToDelete.deletePlaces) {
      const cityPlaces = activePlaces.filter(p => (p.city || '').trim().toLowerCase() === targetCityLower);
      const placeIdsToDelete = cityPlaces.map(p => p.id).filter(Boolean) as string[];
      const placeKeysToDelete = cityPlaces.map(p => `${(p.name || '').toLowerCase().trim()}_${(p.city || '').toLowerCase().trim()}`).filter(k => k !== '_');

      // Remove from localVenues
      setLocalVenues(prev => prev.filter(v => {
        const vCity = (v.city || '').trim().toLowerCase();
        return vCity !== targetCityLower && !placeIdsToDelete.includes(v.id);
      }));

      if (setVenues) {
        setVenues(prev => prev.filter(v => {
          const vCity = (v.city || '').trim().toLowerCase();
          return vCity !== targetCityLower && !placeIdsToDelete.includes(v.id);
        }));
      }

      // Update deleted trackers
      setDeletedVenueIds(prev => {
        const next = new Set(prev);
        placeIdsToDelete.forEach(id => next.add(id));
        if (scopeId) {
          try {
            writeScopedStorageItem('nexus_deleted_venue_ids', scopeId, JSON.stringify(Array.from(next)));
          } catch (e) {}
        }
        return next;
      });

      setDeletedVenueKeys(prev => {
        const next = new Set(prev);
        placeKeysToDelete.forEach(key => next.add(key));
        if (scopeId) {
          try {
            writeScopedStorageItem('nexus_deleted_venue_keys', scopeId, JSON.stringify(Array.from(next)));
          } catch (e) {}
        }
        return next;
      });

      // Save to deleted archive (Trash)
      setDeletedVenuesArchive(prev => {
        const existingIds = new Set(prev.map(p => p.id).filter(Boolean));
        const newItemsToArchive = cityPlaces.filter(p => !existingIds.has(p.id));
        const next = [...newItemsToArchive, ...prev];
        if (scopeId) {
          try {
            writeScopedStorageItem('nexus_deleted_venues_archive', scopeId, JSON.stringify(next));
          } catch (e) {}
        }
        return next;
      });

      // Sync deletion to server cache for all deleted places in this city
      if (!isEgressCircuitBreakerActive()) {
        const hasToken = await getSupabaseAccessToken();
        if (hasToken) {
          for (const place of cityPlaces) {
            try {
              authFetch(`/api/venues/${encodeURIComponent(place.id || 'none')}?name=${encodeURIComponent(place.name || '')}&city=${encodeURIComponent(place.city || '')}`, {
                method: 'DELETE'
              }).catch(() => {});
            } catch (e) {}
          }
        }
      }

      // Soft delete in Supabase (`deleted_at = now()`)
      if (placeIdsToDelete.length > 0) {
        await softDeleteVenuesInSupabase(placeIdsToDelete);
      }

      triggerNotification(`Hub "${targetCity}" removed. ${cityPlaces.length} places moved to Trash.`);
    } else {
      triggerNotification(`Hub "${targetCity}" removed from seeded hubs list.`);
    }

    setIsDeleteHubModalOpen(false);
    setHubToDelete(null);
  };

  const handleClearTrashArchive = async () => {
    const supabase = getSupabase();
    const idsToPurge = deletedVenuesArchive.map((v) => v.id).filter(Boolean);
    if (supabase && idsToPurge.length > 0 && !isEgressCircuitBreakerActive()) {
      try {
        await supabase.from('venues').delete().in('id', idsToPurge);
      } catch (_) {}
    }
    setDeletedVenuesArchive([]);
    try {
      const scopeId = getStorageScopeId();
      if (scopeId) {
        removeScopedStorageItem('nexus_deleted_venues_archive', scopeId);
      }
    } catch {}
    triggerNotification("Trash archive cleared permanently.");
  };

  const handleOpenAuditModal = () => {
    const flagged: Array<{ venue: any; reason: string }> = [];
    const seenIds = new Set<string>();

    for (const v of activePlaces) {
      const reason = detectDefunctReason(v);
      if (reason && !seenIds.has(v.id)) {
        flagged.push({ venue: v, reason });
        seenIds.add(v.id);
      }
    }

    setAuditFlaggedPlaces(flagged);
    setSelectedAuditIds(new Set(flagged.map(f => f.venue.id)));
    setAuditSearch('');
    setAuditCustomTerm('');
    setIsAuditModalOpen(true);
  };

  const handleAddCustomAuditScan = () => {
    const term = auditCustomTerm.trim().toLowerCase();
    if (!term) return;

    const matching = activePlaces.filter(v => 
      v.name.toLowerCase().includes(term) || 
      v.city.toLowerCase().includes(term) ||
      (v.address && v.address.toLowerCase().includes(term))
    );

    if (matching.length === 0) {
      triggerNotification(`No active places found matching "${auditCustomTerm}".`);
      return;
    }

    setAuditFlaggedPlaces(prev => {
      const existingIds = new Set(prev.map(p => p.venue.id));
      const newlyFlagged = matching
        .filter(m => !existingIds.has(m.id))
        .map(m => ({ venue: m, reason: `Matches search: "${auditCustomTerm}"` }));
      return [...prev, ...newlyFlagged];
    });

    setSelectedAuditIds(prev => {
      const next = new Set(prev);
      matching.forEach(m => next.add(m.id));
      return next;
    });

    triggerNotification(`Flagged ${matching.length} matching places for review.`);
    setAuditCustomTerm('');
  };

  const handleToggleAuditSelect = (id: string) => {
    setSelectedAuditIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const handleToggleSelectAllAudit = (filteredList: Array<{ venue: any; reason: string }>) => {
    const allFilteredSelected = filteredList.every(item => selectedAuditIds.has(item.venue.id));
    setSelectedAuditIds(prev => {
      const next = new Set(prev);
      if (allFilteredSelected) {
        filteredList.forEach(item => next.delete(item.venue.id));
      } else {
        filteredList.forEach(item => next.add(item.venue.id));
      }
      return next;
    });
  };

  const handlePurgeSelectedDefunct = async () => {
    if (selectedAuditIds.size === 0) return;
    setIsPurging(true);
    const idsToPurge = Array.from(selectedAuditIds);
    const idSet = new Set(idsToPurge);

    const purgedItems = activePlaces.filter(v => idSet.has(v.id));
    const keysToPurge = purgedItems.map(v => `${(v.name || '').toLowerCase().trim()}_${(v.city || '').toLowerCase().trim()}`);
    const keySet = new Set(keysToPurge);

    // 1. Remove from local state
    setLocalVenues(prev => prev.filter(v => !idSet.has(v.id) && !keySet.has(`${(v.name || '').toLowerCase().trim()}_${(v.city || '').toLowerCase().trim()}`)));
    if (setVenues) {
      setVenues(prev => prev.filter(v => !idSet.has(v.id) && !keySet.has(`${(v.name || '').toLowerCase().trim()}_${(v.city || '').toLowerCase().trim()}`)));
    }

    // 2. Mark in deleted IDs and Keys set & scopedStorage
    const scopeId = getStorageScopeId();
    setDeletedVenueIds(prev => {
      const next = new Set(prev);
      idsToPurge.forEach(id => next.add(id));
      if (scopeId) {
        try {
          writeScopedStorageItem('nexus_deleted_venue_ids', scopeId, JSON.stringify(Array.from(next)));
        } catch {}
      }
      return next;
    });

    setDeletedVenueKeys(prev => {
      const next = new Set(prev);
      keysToPurge.forEach(k => { if (k && k !== '_') next.add(k); });
      if (scopeId) {
        try {
          writeScopedStorageItem('nexus_deleted_venue_keys', scopeId, JSON.stringify(Array.from(next)));
        } catch {}
      }
      return next;
    });

    // 3. Save to deleted archive
    setDeletedVenuesArchive(prev => {
      const existingIds = new Set(prev.map(p => p.id).filter(Boolean));
      const newlyArchived = purgedItems.filter(p => !existingIds.has(p.id));
      const next = [...newlyArchived, ...prev];
      if (scopeId) {
        try {
          writeScopedStorageItem('nexus_deleted_venues_archive', scopeId, JSON.stringify(next));
        } catch {}
      }
      return next;
    });

    // 4. Batch delete on server cache
    if (!isEgressCircuitBreakerActive()) {
      try {
        if (await getSupabaseAccessToken()) {
          await authFetch('/api/venues/batch-delete', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ids: idsToPurge, keys: keysToPurge })
          });
        }
      } catch (e) {
        console.warn("Could not sync batch delete to server cache:", e);
      }
    }

    // 5. Soft delete in Supabase (`deleted_at = now()`)
    await softDeleteVenuesInSupabase(idsToPurge);

    setIsPurging(false);
    setIsAuditModalOpen(false);
    triggerNotification(`Moved ${idsToPurge.length} defunct places to Trash.`);
  };

  const handleGeneratePitch = (venue: any) => {
    setSelectedVenue(venue);
    setPitchText(getPitchTemplate(venue));
    setPitchOfferForm({
      targetDate: new Date(Date.now() + 21 * 86400_000).toISOString().split('T')[0],
      guaranteeAmount: '500',
      showType: 'standard',
    });
    setIsModalOpen(true);
  };

  const handleSaveDraftOfferFromPitch = async () => {
    if (!selectedVenue) return;
    const offerDate = pitchOfferForm.targetDate || new Date().toISOString().split('T')[0];
    const guaranteeNum = Number(pitchOfferForm.guaranteeAmount) || 0;
    const resolvedBuyer = lookupResolvedBuyerForVenue(resolvedBuyersMap, selectedVenue);
    const draftOffer: Offer = {
      id: ensureUUID(`offer-bb-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`),
      promoter_id: resolvedBuyer?.promoter_id || selectedVenue.promoter_id || 'promoter-direct',
      promoter_name:
        resolvedBuyer?.full_name ||
        selectedVenue.talent_buyer ||
        selectedVenue.buyers ||
        'Talent Buyer',
      promoter_email:
        resolvedBuyer?.email ||
        selectedVenue.booking_email ||
        selectedVenue.email ||
        '',
      promoter_phone: selectedVenue.phone || '',
      band_id: ensureUUID(activeBandId || userProfile?.band_id || activeBandName || 'band-primary'),
      band_name: activeBandName || userProfile?.band_name || 'Artist',
      venue_id: selectedVenue.id,
      venue_name: selectedVenue.name,
      venue_address: selectedVenue.address || selectedVenue.fullAddress || '',
      city: selectedVenue.city || '',
      state_province: selectedVenue.state || selectedVenue.state_province || '',
      country: selectedVenue.country || '',
      date: offerDate,
      show_date: offerDate,
      guarantee_amount: guaranteeNum,
      status: 'draft',
      show_type: pitchOfferForm.showType,
      notes: pitchText.slice(0, 1000),
      last_action_by: 'band',
      created_at: new Date().toISOString(),
    };

    try {
      await navigator.clipboard?.writeText(pitchText);
    } catch (_) {}

    if (onCreateOffer) {
      onCreateOffer(draftOffer);
    } else {
      const supabase = getSupabase();
      if (supabase) {
        await executeWithSchemaResilience(
          async (clean) => await supabase.from('booking_offers').upsert(clean, { onConflict: 'id' }),
          {
            ...draftOffer,
            band_id: ensureUUID(draftOffer.band_id),
            venue_id: ensureUUID(selectedVenue.id),
          }
        );
      }
      triggerNotification(`Saved draft offer for ${selectedVenue.name} & copied pitch.`);
    }
    setIsModalOpen(false);
  };

  const handleOpenRentRoom = (venue: any) => {
    setRentRoomVenue(venue);
    setRentRoomForm({
      date: new Date(Date.now() + 30 * 86400_000).toISOString().split('T')[0],
      holdType: 'First Hold',
      rentalBudget: '',
      message: `Hi ${venue.talent_buyer || venue.buyers || 'Venue Management'},\n\nInquiring on room availability & rental/hold terms for ${venue.name} (${venue.capacity ? `${venue.capacity} cap` : 'full room'}) in ${venue.city}. Let us know open calendar holds and house production rates.`,
    });
  };

  const handleSubmitRentRoomInquiry = async () => {
    if (!rentRoomVenue || !rentRoomForm.message.trim()) return;
    setIsSubmittingRentRoom(true);
    try {
      const buyer = lookupResolvedBuyerForVenue(resolvedBuyersMap, rentRoomVenue);
      const targetKey = buyer?.id || rentRoomVenue.promoter_id || rentRoomVenue.booking_email || rentRoomVenue.email || rentRoomVenue.name;
      const summaryLine = `[ROOM HOLD INQUIRY — ${rentRoomForm.holdType} | ${rentRoomForm.date || 'Flexible'}${rentRoomForm.rentalBudget ? ` | Budget: $${rentRoomForm.rentalBudget}` : ''}]\n${rentRoomForm.message.trim()}`;

      await sendDbMessage(targetKey, summaryLine);

      try {
        await navigator.clipboard?.writeText(summaryLine);
      } catch (_) {}

      const promoterKey = buyer?.full_name || rentRoomVenue.talent_buyer || rentRoomVenue.buyers || rentRoomVenue.name;
      setChatMessages((prev) => {
        const next = {
          ...prev,
          [promoterKey]: [
            ...(prev[promoterKey] || []),
            {
              sender: 'user' as const,
              text: summaryLine,
              time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
            },
          ],
        };
        try {
          const scopeId = getStorageScopeId();
          if (scopeId) {
            writeScopedStorageItem('nexus_promoter_chats_v1', scopeId, JSON.stringify(next));
          }
        } catch (_) {}
        return next;
      });

      triggerNotification(`Room hold inquiry dispatched for ${rentRoomVenue.name}.`);
      setRentRoomVenue(null);
    } finally {
      setIsSubmittingRentRoom(false);
    }
  };

  const handleOpenCrewRoster = async (venue: any) => {
    setCrewRosterVenue(venue);
    setLoadingCrewRoster(true);
    setCrewRosterForm({
      crew_name: userProfile?.name || userProfile?.full_name || '',
      role: 'FOH Engineer',
      email: userProfile?.email || '',
      phone: userProfile?.phone || '',
      day_rate: '',
      availability_notes: '',
    });

    let localRoster: VenueCrewMember[] = [];
    try {
      const scopeId = getStorageScopeId();
      const saved = scopeId ? readScopedStorageItem('nexus_venue_crew_roster_v1', scopeId) : null;
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          localRoster = parsed.filter((m) => m.venue_id === venue.id);
        }
      }
    } catch (_) {}

    const supabase = getSupabase();
    if (supabase && !isEgressCircuitBreakerActive()) {
      try {
        const { data, error } = await supabase
          .from('venue_crew_roster')
          .select('id, venue_id, venue_name, user_id, crew_name, role, email, phone, day_rate, availability_notes, status, created_at')
          .eq('venue_id', venue.id)
          .order('created_at', { ascending: false })
          .limit(30);
        if (!error && Array.isArray(data)) {
          const seen = new Set(data.map((r: any) => r.id));
          const merged = [...data, ...localRoster.filter((l) => !seen.has(l.id))];
          setCrewRosterMembers(merged);
          setLoadingCrewRoster(false);
          return;
        }
      } catch (_) {}
    }

    setCrewRosterMembers(localRoster);
    setLoadingCrewRoster(false);
  };

  const handleSubmitCrewMember = async () => {
    if (!crewRosterVenue || !crewRosterForm.crew_name.trim()) {
      triggerNotification('Enter a crew member name.');
      return;
    }
    setIsSavingCrewMember(true);
    try {
      const newMember: VenueCrewMember = {
        id: ensureUUID(`crew-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`),
        venue_id: crewRosterVenue.id,
        venue_name: crewRosterVenue.name,
        user_id: userProfile?.id || null,
        crew_name: crewRosterForm.crew_name.trim(),
        role: crewRosterForm.role,
        email: crewRosterForm.email.trim(),
        phone: crewRosterForm.phone.trim(),
        day_rate: crewRosterForm.day_rate ? Number(crewRosterForm.day_rate) : null,
        availability_notes: crewRosterForm.availability_notes.trim(),
        status: 'available',
        created_at: new Date().toISOString(),
      };

      setCrewRosterMembers((prev) => [newMember, ...prev]);

      try {
        const scopeId = getStorageScopeId();
        if (scopeId) {
          const saved = readScopedStorageItem('nexus_venue_crew_roster_v1', scopeId);
          const all = saved ? JSON.parse(saved) : [];
          writeScopedStorageItem('nexus_venue_crew_roster_v1', scopeId, JSON.stringify([newMember, ...(Array.isArray(all) ? all : [])]));
        }
      } catch (_) {}

      const supabase = getSupabase();
      if (supabase && !isEgressCircuitBreakerActive()) {
        await executeWithSchemaResilience(
          async (clean) => await supabase.from('venue_crew_roster').insert([clean]),
          newMember
        );
      }

      setCrewRosterForm((p) => ({ ...p, day_rate: '', availability_notes: '' }));
      triggerNotification(`Logged ${newMember.role} availability for ${crewRosterVenue.name}.`);
    } finally {
      setIsSavingCrewMember(false);
    }
  };

  const handleToggleStandby = async (venue: any, nextOpen: boolean) => {
    const actor = userProfile?.name || userProfile?.full_name || 'MEMBER';
    const updatedAt = new Date().toISOString();

    setLocalVenues((prev) =>
      prev.map((v) =>
        v.id === venue.id ? { ...v, is_standby_open: nextOpen, updated_by: actor, updated_at: updatedAt } : v
      )
    );
    if (setVenues) {
      setVenues((prev) =>
        prev.map((v: any) =>
          v.id === venue.id ? { ...v, is_standby_open: nextOpen, updated_by: actor, updated_at: updatedAt } : v
        )
      );
    }
    try {
      const scopeId = getStorageScopeId();
      if (scopeId) {
        const overridesStr = readScopedStorageItem('nexus_venue_custom_overrides', scopeId);
        const overrides = overridesStr ? JSON.parse(overridesStr) : {};
        overrides[venue.id] = { ...(overrides[venue.id] || {}), is_standby_open: nextOpen, updated_by: actor, updated_at: updatedAt };
        writeScopedStorageItem('nexus_venue_custom_overrides', scopeId, JSON.stringify(overrides));
      }
    } catch {}

    const supabase = getSupabase();
    if (supabase && !isEgressCircuitBreakerActive()) {
      await executeWithSchemaResilience(
        async (clean) => await supabase.from('venues').update(clean).eq('id', venue.id),
        { is_standby_open: nextOpen, updated_by: actor, updated_at: updatedAt }
      );
    }

    triggerNotification(
      nextOpen
        ? `${venue.name} marked OPEN / STAND BY for routing holds.`
        : `${venue.name} standby status cleared.`
    );
  };

  const handleToggleBlacklist = async (venue: any, nextBlacklisted: boolean, reason = '') => {
    const actor = userProfile?.name || userProfile?.full_name || 'MEMBER';
    const updatedAt = new Date().toISOString();
    const cleanReason = nextBlacklisted ? (reason.trim() || 'Flagged in Black Book') : '';

    setLocalVenues((prev) =>
      prev.map((v) =>
        v.id === venue.id
          ? {
              ...v,
              is_blacklisted: nextBlacklisted,
              blacklist_reason: cleanReason || null,
              updated_by: actor,
              updated_at: updatedAt,
            }
          : v
      )
    );
    if (setVenues) {
      setVenues((prev) =>
        prev.map((v: any) =>
          v.id === venue.id
            ? {
                ...v,
                is_blacklisted: nextBlacklisted,
                blacklist_reason: cleanReason || null,
                updated_by: actor,
                updated_at: updatedAt,
              }
            : v
        )
      );
    }
    try {
      const scopeId = getStorageScopeId();
      if (scopeId) {
        const overridesStr = readScopedStorageItem('nexus_venue_custom_overrides', scopeId);
        const overrides = overridesStr ? JSON.parse(overridesStr) : {};
        overrides[venue.id] = {
          ...(overrides[venue.id] || {}),
          is_blacklisted: nextBlacklisted,
          blacklist_reason: cleanReason || null,
          updated_by: actor,
          updated_at: updatedAt,
        };
        writeScopedStorageItem('nexus_venue_custom_overrides', scopeId, JSON.stringify(overrides));
      }
    } catch {}

    const supabase = getSupabase();
    if (supabase && !isEgressCircuitBreakerActive()) {
      await executeWithSchemaResilience(
        async (clean) => await supabase.from('venues').update(clean).eq('id', venue.id),
        {
          is_blacklisted: nextBlacklisted,
          blacklist_reason: nextBlacklisted ? cleanReason : null,
          updated_by: actor,
          updated_at: updatedAt,
        }
      );
    }

    triggerNotification(
      nextBlacklisted
        ? `${venue.name} flagged on venue blacklist.`
        : `${venue.name} restored from blacklist.`
    );
  };

  const handleSaveOsmPlace = async (osm: VenueResult) => {
    setSavingOsmId(osm.id);
    try {
      const actor = userProfile?.name || userProfile?.full_name || 'MEMBER';
      const creatorUserId = userProfile?.id || null;
      const nowIso = new Date().toISOString();
      const placeType = osm.place_type || (categoryFilter === 'studio' ? 'studio' : categoryFilter === 'rehearsal' ? 'rehearsal' : 'venue');
      const venueId = `v_osm_${Date.now()}`;
      const newPlace: any = {
        id: venueId,
        name: osm.name,
        city: osm.city || osm.state || 'Unknown',
        state: osm.state || '',
        state_province: osm.state || '',
        country: osm.country || '',
        address: osm.address || osm.streetAddress || osm.fullAddress || '',
        full_address: osm.fullAddress || osm.address || '',
        place_type: placeType,
        lat: osm.lat ?? null,
        lng: osm.lng ?? null,
        capacity: placeType === 'venue' ? 250 : 0,
        genre_fit: null,
        genreFit: null,
        payout_rating: null,
        payoutRating: null,
        load_in_rating: null,
        loadInRating: null,
        buyers: null,
        intel_entries: [`Discovered via OpenStreetMap${osm.lat && osm.lng ? ` (${osm.lat.toFixed(4)}, ${osm.lng.toFixed(4)})` : ''}.`],
        intelEntries: [`Discovered via OpenStreetMap${osm.lat && osm.lng ? ` (${osm.lat.toFixed(4)}, ${osm.lng.toFixed(4)})` : ''}.`],
        source: 'OpenStreetMap',
        created_by: creatorUserId,
        updated_by: actor,
        updated_at: nowIso,
      };

      setLocalVenues((prev) => [newPlace, ...prev]);
      if (setVenues) {
        setVenues((prev) => [newPlace, ...prev]);
      }

      const supabase = getSupabase();
      if (supabase && !isEgressCircuitBreakerActive()) {
        await executeWithSchemaResilience(
          async (clean) => await supabase.from('venues').upsert(clean, { onConflict: 'id' }),
          {
            id: venueId,
            name: newPlace.name,
            city: newPlace.city,
            state_province: newPlace.state_province,
            country: newPlace.country,
            address: newPlace.address,
            full_address: newPlace.full_address,
            place_type: newPlace.place_type,
            lat: newPlace.lat,
            lng: newPlace.lng,
            capacity: newPlace.capacity,
            genre_fit: newPlace.genre_fit,
            payout_rating: newPlace.payout_rating,
            load_in_rating: newPlace.load_in_rating,
            buyers: newPlace.buyers,
            intel_entries: newPlace.intel_entries,
            source: 'OpenStreetMap',
            created_by: creatorUserId,
            updated_by: actor,
            updated_at: nowIso,
          }
        );
      }
      triggerNotification(`Saved "${osm.name}" to Black Book.`);
    } finally {
      setSavingOsmId(null);
    }
  };

  const getPitchTemplate = (venue: any) => {
    return `Subject: Booking Inquiry: ${activeBandName} / ${venue.city}, ${venue.state || ''} Routing

Hi ${venue.talent_buyer || venue.buyers || 'Booking Team'},

Hope this email finds you well. I'm reaching out regarding potential dates for ${activeBandName} routing through ${venue.city}. We know ${venue.name} is a strong fit for our genre, and we're looking to lock in a date for our upcoming run.

We typically draw solid numbers in the region and believe we'd be a great fit for your calendar. We can provide recent draw history and references upon request.

Let us know if you have any avails coming up.

Best,
${userProfile?.name || 'Manager'}
Representing ${activeBandName}`;
  };

  const handleCopyPitch = () => {
    if (selectedVenue) {
      navigator.clipboard.writeText(pitchText);
      setIsModalOpen(false);
    }
  };

  const handleAddVenue = async () => {
    if (!newVenueForm.name.trim() || !newVenueForm.city.trim()) {
      triggerNotification("Please fill required fields (Place Name and City).");
      return;
    }
    const venueId = `v_${Date.now()}`;
    const actor = userProfile?.name || userProfile?.full_name || 'MEMBER';
    const creatorUserId = userProfile?.id || null;
    const nowIso = new Date().toISOString();
    const fullAddress = [newVenueForm.address?.trim(), newVenueForm.city?.trim(), newVenueForm.state?.trim()].filter(Boolean).join(', ');
    const geocodeTarget = [newVenueForm.name.trim(), newVenueForm.address.trim(), newVenueForm.city.trim(), newVenueForm.state.trim(), newVenueForm.country.trim()].filter(Boolean).join(', ');
    const coords = isEgressCircuitBreakerActive() ? null : await geocodePlacePhoton(geocodeTarget);

    const venue = {
      id: venueId,
      name: newVenueForm.name.trim(),
      city: newVenueForm.city.trim(),
      state: newVenueForm.state.trim() || '',
      state_province: newVenueForm.state.trim() || '',
      country: newVenueForm.country.trim() || '',
      address: newVenueForm.address.trim() || fullAddress,
      full_address: fullAddress,
      street_address: newVenueForm.address.trim() || '',
      website: newVenueForm.website.trim() || '',
      place_type: newVenueForm.place_type || 'venue',
      lat: coords?.lat ?? null,
      lng: coords?.lng ?? null,
      capacity: parseInt(newVenueForm.capacity, 10) || 0,
      email: newVenueForm.email.trim() || null,
      booking_email: newVenueForm.email.trim() || null,
      buyers: newVenueForm.buyers.trim() || null,
      talent_buyer: newVenueForm.buyers.trim() || null,
      genre_fit: null,
      genreFit: null,
      payout_rating: null,
      payoutRating: null,
      load_in_rating: null,
      loadInRating: null,
      intel_entries: ['Community submitted place. Be the first to contribute intel notes!'],
      intelEntries: ['Community submitted place. Be the first to contribute intel notes!'],
      source: 'UserSubmission',
      created_by: creatorUserId,
      updated_by: actor,
      updated_at: nowIso,
    };

    setLocalVenues(prev => [venue, ...prev]);

    if (setVenues) {
      setVenues(prev => [venue as any, ...prev]);
    }

    try {
      const scopeId = getStorageScopeId();
      if (scopeId) {
        const overridesStr = readScopedStorageItem('nexus_venue_custom_overrides', scopeId);
        const overrides = overridesStr ? JSON.parse(overridesStr) : {};
        overrides[venueId] = venue;
        writeScopedStorageItem('nexus_venue_custom_overrides', scopeId, JSON.stringify(overrides));
      }
    } catch {}

    const supabase = getSupabase();
    if (supabase && !isEgressCircuitBreakerActive()) {
      try {
        await executeWithSchemaResilience(
          async (clean) => await supabase.from('venues').insert([clean]),
          {
            id: venueId,
            name: venue.name,
            address: venue.address,
            full_address: venue.full_address,
            website: venue.website,
            city: venue.city,
            state_province: venue.state_province,
            country: venue.country,
            place_type: venue.place_type,
            lat: venue.lat,
            lng: venue.lng,
            capacity: venue.capacity,
            email: venue.email,
            booking_email: venue.booking_email,
            genre_fit: venue.genre_fit,
            payout_rating: venue.payout_rating,
            load_in_rating: venue.load_in_rating,
            buyers: venue.buyers,
            talent_buyer: venue.talent_buyer,
            intel_entries: venue.intel_entries,
            source: venue.source,
            created_by: creatorUserId,
            updated_by: actor,
            updated_at: nowIso,
          }
        );
      } catch (err) {
        console.warn("Could not insert venue to Supabase:", err);
      }
    }

    setNewVenueForm({ 
      name: '', 
      city: '', 
      state: '', 
      country: '', 
      address: '',
      website: '',
      capacity: '', 
      email: '', 
      buyers: '', 
      place_type: 'venue' 
    });
    setIsAddVenueOpen(false);
    triggerNotification(`Added "${venue.name}" to the Black Book.`);
  };

  const handleAddIntel = async () => {
    if (!intelVenueId) return;
    if (!newIntelForm.notes) {
      triggerNotification("Please add some notes to your intel.");
      return;
    }

    let updatedVenueRecord: any = null;
    const actor = userProfile?.name || userProfile?.full_name || 'MEMBER';
    const updatedAt = new Date().toISOString();

    if (setVenues) {
      setVenues(prev => prev.map((v: any) => {
        if (v.id === intelVenueId) {
          const newPayout = (v.payoutRating || v.payout_rating || 0) === 0 ? newIntelForm.payout : ((v.payoutRating || v.payout_rating) + newIntelForm.payout) / 2;
          const newLoadIn = (v.loadInRating || v.load_in_rating || 0) === 0 ? newIntelForm.loadIn : ((v.loadInRating || v.load_in_rating) + newIntelForm.loadIn) / 2;

          const existingArr = v.intelEntries || v.intel_entries || [];
          const currentEntries = existingArr.length > 0 && existingArr[0] !== 'No intel yet. Be the first to contribute!'
            ? existingArr
            : [];

          const updatedEntries = [newIntelForm.notes, ...currentEntries];

          updatedVenueRecord = {
            ...v,
            payoutRating: newPayout,
            loadInRating: newLoadIn,
            payout_rating: newPayout,
            load_in_rating: newLoadIn,
            intelEntries: updatedEntries,
            intel_entries: updatedEntries,
            updated_by: actor,
            updated_at: updatedAt,
          };
          return updatedVenueRecord;
        }
        return v;
      }));
    }

    setLocalVenues(prev => prev.map((v: any) => {
      if (v.id === intelVenueId) {
        if (updatedVenueRecord) return updatedVenueRecord;
        const newPayout = (v.payoutRating || 0) === 0 ? newIntelForm.payout : (v.payoutRating + newIntelForm.payout) / 2;
        const newLoadIn = (v.loadInRating || 0) === 0 ? newIntelForm.loadIn : (v.loadInRating + newIntelForm.loadIn) / 2;
        const currentEntries = v.intelEntries && v.intelEntries[0] !== 'No intel yet. Be the first to contribute!' ? v.intelEntries : [];
        const updatedEntries = [newIntelForm.notes, ...currentEntries];
        updatedVenueRecord = {
          ...v,
          payoutRating: newPayout,
          loadInRating: newLoadIn,
          payout_rating: newPayout,
          load_in_rating: newLoadIn,
          intelEntries: updatedEntries,
          intel_entries: updatedEntries,
          updated_by: actor,
          updated_at: updatedAt,
        };
        return updatedVenueRecord;
      }
      return v;
    }));

    try {
      const scopeId = getStorageScopeId();
      if (updatedVenueRecord && scopeId) {
        const overridesStr = readScopedStorageItem('nexus_venue_custom_overrides', scopeId);
        const overrides = overridesStr ? JSON.parse(overridesStr) : {};
        overrides[intelVenueId] = updatedVenueRecord;
        writeScopedStorageItem('nexus_venue_custom_overrides', scopeId, JSON.stringify(overrides));
      }
    } catch {}

    const supabase = getSupabase();
    if (supabase && updatedVenueRecord && !isEgressCircuitBreakerActive()) {
      try {
        await executeWithSchemaResilience(
          async (clean) => await supabase.from('venues').update(clean).eq('id', intelVenueId),
          {
            payout_rating: updatedVenueRecord.payout_rating,
            load_in_rating: updatedVenueRecord.load_in_rating,
            intel_entries: updatedVenueRecord.intel_entries,
            updated_by: actor,
            updated_at: updatedAt,
          }
        );
      } catch (err) {
        console.warn("Could not sync intel to Supabase:", err);
      }
    }

    setActiveIntelIndex(prev => ({ ...prev, [intelVenueId]: 0 }));
    setIntelVenueId(null);
    setNewIntelForm({ payout: 5, loadIn: 5, notes: '' });
    triggerNotification("Intel contributed and synced globally.");
  };

  const activeFiltersCount =
    (selectedCityFilter ? 1 : 0) +
    (radiusMiles ? 1 : 0) +
    (standbyFilterOnly ? 1 : 0) +
    (sortBy !== 'genre_match' ? 1 : 0);

  const handleLoadMoreButtonClick = async () => {
    if (paginatedVenues.hasMoreLocal) {
      const nextCount = visibleCount + BLACK_BOOK_PAGE_SIZE;
      setVisibleCount(nextCount);
      if (nextCount >= sortedFilteredVenues.length && hasMoreVenues && !searchTerm.trim()) {
        await handleLoadMoreVenues();
      }
      return;
    }
    if (hasMoreVenues && !searchTerm.trim()) {
      setVisibleCount((prev) => prev + BLACK_BOOK_PAGE_SIZE);
      await handleLoadMoreVenues();
    }
  };

  return (
    <div
      className="flex flex-col h-full bg-[#070709] text-white"
      data-obsidian-workspace={workspaceTheme.key}
    >
      {/* Compact Header & Unified Controls */}
      {(!hideTabs || activeTab === 'directory') && (
      <div className="flex-none pt-4 pb-4 px-4 sm:px-5 border-b border-white/[0.08] bg-[#0a0a0d]/95 backdrop-blur z-20 relative">
        {!hideTabs && (
          <div className="flex flex-col gap-3 max-w-[760px] mx-auto mb-3.5">
            <div className="flex items-center justify-between gap-3">
              <div className="text-left">
                <h1 className="text-lg sm:text-xl font-display font-bold tracking-tight text-zinc-100 uppercase">
                  {activeTab === 'beacons' ? 'Routing Beacons & Offers' : 'The Black Book'}
                </h1>
                <p className="text-[11px] text-zinc-400 font-mono">
                  {activeTab === 'directory'
                    ? 'Verified rooms, studio contacts, and field routing intel.'
                    : 'Broadcast open dates and manage incoming promoter offers.'}
                </p>
              </div>
            </div>

            <div
              role="tablist"
              aria-label="Black Book Sections"
              className="flex bg-[#070709] rounded-xl p-1 border border-white/[0.08]"
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'directory'}
                onClick={() => setActiveTab('directory')}
                className={`flex-1 py-1.5 rounded-lg text-[10px] font-bold uppercase tracking-wider font-mono transition-colors cursor-pointer ${
                  activeTab === 'directory'
                    ? 'bg-[#39ff14]/15 text-[#39ff14] border border-[#39ff14]/40'
                    : 'text-zinc-400 hover:text-zinc-200 border border-transparent'
                }`}
              >
                Directory
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'beacons'}
                onClick={() => setActiveTab('beacons')}
                className={`flex-1 py-1.5 rounded-lg text-[10px] font-bold uppercase tracking-wider font-mono transition-colors cursor-pointer ${
                  activeTab === 'beacons'
                    ? 'bg-[#39ff14]/15 text-[#39ff14] border border-[#39ff14]/40'
                    : 'text-zinc-400 hover:text-zinc-200 border border-transparent'
                }`}
              >
                Beacons &amp; Offers
              </button>
            </div>
          </div>
        )}

        {/* Directory Controls */}
        {activeTab === 'directory' && (
          <div className="flex flex-col gap-3 max-w-[760px] mx-auto w-full">
            {/* Streamlined Top Bar: + ADD PLACE alongside DIRECTORY TOOLS */}
            <div className="flex items-center justify-between gap-2.5 flex-wrap">
              <div className="flex items-center gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={() => setIsAddVenueOpen(true)}
                  className="px-3.5 py-2 rounded-lg bg-[#39ff14] hover:bg-[#32e010] text-black font-mono font-bold text-xs uppercase tracking-wider inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5 shrink-0" />
                  <span>Add Place</span>
                </button>

                <div className="relative" ref={toolsMenuRef}>
                  <button
                    type="button"
                    onClick={() => setIsToolsMenuOpen((prev) => !prev)}
                    aria-expanded={isToolsMenuOpen}
                    aria-haspopup="menu"
                    className={`px-3 py-2 rounded-lg border font-mono font-bold text-xs uppercase tracking-wider inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                      isToolsMenuOpen || detectedDefunctCount > 0
                        ? 'bg-[#111116] border-[#39ff14]/40 text-zinc-100 hover:border-[#39ff14]/60'
                        : 'bg-[#0d0d11] border-white/[0.08] text-zinc-300 hover:border-white/[0.18] hover:text-white'
                    }`}
                  >
                    <Wrench className="w-3.5 h-3.5 text-[#39ff14] shrink-0" />
                    <span>Directory Tools</span>
                    {detectedDefunctCount > 0 && (
                      <span className="px-1.5 py-0.5 rounded bg-rose-500/20 border border-rose-500/40 text-rose-300 text-[10px] tabular-nums">
                        {detectedDefunctCount}
                      </span>
                    )}
                    <ChevronDown className={`w-3.5 h-3.5 text-zinc-400 transition-transform ${isToolsMenuOpen ? 'rotate-180' : ''}`} />
                  </button>

                  {isToolsMenuOpen && (
                    <div
                      role="menu"
                      className="absolute left-0 mt-1.5 w-60 rounded-xl bg-[#0d0d11] border border-white/[0.1] shadow-2xl p-1.5 z-40 space-y-1"
                    >
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setIsToolsMenuOpen(false);
                          setIsSeederModalOpen(true);
                        }}
                        className="w-full px-3 py-2 rounded-lg text-left text-xs font-mono font-bold uppercase tracking-wider text-[#39ff14] hover:bg-[#39ff14]/10 flex items-center justify-between gap-2 transition-colors cursor-pointer"
                      >
                        <span className="flex items-center gap-2">
                          <Sparkles className="w-3.5 h-3.5 shrink-0" />
                          <span>Seed Hubs</span>
                        </span>
                      </button>

                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setIsToolsMenuOpen(false);
                          handleOpenAuditModal();
                        }}
                        className={`w-full px-3 py-2 rounded-lg text-left text-xs font-mono font-bold uppercase tracking-wider flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                          detectedDefunctCount > 0
                            ? 'text-rose-300 hover:bg-rose-500/15'
                            : 'text-zinc-200 hover:bg-white/[0.06]'
                        }`}
                      >
                        <span className="flex items-center gap-2">
                          <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                          <span>Health Audit</span>
                        </span>
                        {detectedDefunctCount > 0 && (
                          <span className="px-1.5 py-0.5 rounded bg-rose-500/20 border border-rose-500/40 text-rose-200 text-[10px] tabular-nums">
                            {detectedDefunctCount}
                          </span>
                        )}
                      </button>

                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setIsToolsMenuOpen(false);
                          setIsRestoreModalOpen(true);
                        }}
                        className="w-full px-3 py-2 rounded-lg text-left text-xs font-mono font-bold uppercase tracking-wider text-zinc-200 hover:bg-white/[0.06] flex items-center justify-between gap-2 transition-colors cursor-pointer"
                      >
                        <span className="flex items-center gap-2">
                          <RotateCcw className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                          <span>Trash</span>
                        </span>
                        <span className="px-1.5 py-0.5 rounded bg-[#070709] border border-white/[0.08] text-zinc-300 text-[10px] tabular-nums">
                          {deletedVenuesArchive.length}
                        </span>
                      </button>
                    </div>
                  )}
                </div>
              </div>

              <div className="text-[11px] font-mono text-zinc-400 px-2.5 py-1.5 bg-[#070709] rounded-lg border border-white/[0.08] tabular-nums whitespace-nowrap">
                <span className="text-zinc-100 font-bold">
                  {categoryFilter === 'promoter' ? filteredPromoters.length : sortedFilteredVenues.length}
                </span>{' '}
                {categoryFilter === 'promoter'
                  ? filteredPromoters.length === 1 ? 'promoter' : 'promoters'
                  : sortedFilteredVenues.length === 1 ? 'place' : 'places'}
              </div>
            </div>

            {/* Category Filter Strip */}
            <div
              role="tablist"
              aria-label="Directory Categories"
              className="grid grid-cols-2 sm:grid-cols-5 gap-1.5 w-full"
            >
              {[
                { id: 'venue', label: 'Stages', count: venuesCount, icon: Music, color: 'text-[#39ff14]', activeBg: 'bg-[#39ff14]/12', activeBorder: 'border-[#39ff14]/50' },
                { id: 'studio', label: 'Studios', count: studiosCount, icon: Mic2, color: 'text-purple-300', activeBg: 'bg-purple-500/15', activeBorder: 'border-purple-400/50' },
                { id: 'rehearsal', label: 'Rehearsal', count: rehearsalCount, icon: Building2, color: 'text-sky-300', activeBg: 'bg-sky-500/15', activeBorder: 'border-sky-400/50' },
                { id: 'promoter', label: 'Promoters', count: promotersCount, icon: Briefcase, color: 'text-purple-300', activeBg: 'bg-purple-500/15', activeBorder: 'border-purple-400/50' },
                { id: 'saved', label: 'Bookmarks', count: savedCount, icon: Star, color: 'text-amber-300', activeBg: 'bg-amber-500/15', activeBorder: 'border-amber-400/50' }
              ].map(tab => {
                const isActive = (categoryFilter === tab.id && !showBookmarksOnly) || (tab.id === 'saved' && showBookmarksOnly);
                const Icon = tab.icon;
                return (
                  <button
                    key={`cat-tab-${tab.id}`}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    onClick={() => {
                      if (tab.id === 'saved') {
                        setShowBookmarksOnly(true);
                        setCategoryFilter('saved');
                      } else {
                        setShowBookmarksOnly(false);
                        setCategoryFilter(tab.id as any);
                      }
                    }}
                    className={`px-2.5 py-2 rounded-lg text-xs font-mono font-bold uppercase transition-colors flex items-center justify-between gap-1.5 cursor-pointer border select-none ${
                      isActive
                        ? `${tab.activeBg} ${tab.activeBorder} text-zinc-100`
                        : 'bg-[#0d0d11] border-white/[0.08] text-zinc-400 hover:text-zinc-200 hover:border-white/[0.16]'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 truncate">
                      <Icon className={`w-3.5 h-3.5 shrink-0 ${isActive ? tab.color : 'text-zinc-500'}`} />
                      <span className="truncate text-[10px] sm:text-[11px]">{tab.label}</span>
                    </div>
                    <span className={`px-1.5 py-0.5 rounded text-[10px] shrink-0 font-mono tabular-nums ${
                      isActive ? 'bg-[#070709] text-zinc-100 font-bold border border-white/[0.1]' : 'bg-[#070709] text-zinc-500'
                    }`}>
                      {tab.count}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Search Input + Collapsible FILTERS & HUBS Trigger */}
            <div className="flex flex-col gap-2 w-full">
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 w-full">
                <div className="relative flex-1 min-w-0">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-500" />
                  <input
                    type="text"
                    placeholder={
                      categoryFilter === 'promoter'
                        ? 'Search promoter, city, or genre...'
                        : 'Search venue, city, state, or contact...'
                    }
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    className="w-full bg-[#111116] border border-white/[0.08] text-sm rounded-lg pl-9 pr-8 py-2 focus:outline-none focus:border-[#39ff14]/60 transition-colors font-sans placeholder:text-zinc-500 text-zinc-100"
                  />
                  {searchTerm && (
                    <button
                      type="button"
                      onClick={() => setSearchTerm('')}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-300 p-1 cursor-pointer"
                      title="Clear Search"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                {categoryFilter !== 'promoter' && (
                  <button
                    type="button"
                    onClick={() => setIsFiltersExpanded((prev) => !prev)}
                    aria-expanded={isFiltersExpanded}
                    className={`px-3 py-2 rounded-lg text-xs font-mono font-bold uppercase transition-colors flex items-center justify-center gap-1.5 border cursor-pointer select-none whitespace-nowrap shrink-0 ${
                      isFiltersExpanded || activeFiltersCount > 0
                        ? 'bg-[#39ff14]/12 border-[#39ff14]/45 text-[#39ff14]'
                        : 'bg-[#0d0d11] border-white/[0.08] text-zinc-300 hover:text-white hover:border-white/[0.16]'
                    }`}
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
                    <span>Filters &amp; Hubs</span>
                    {activeFiltersCount > 0 && (
                      <span className="px-1.5 py-0.5 rounded bg-[#070709] border border-[#39ff14]/35 text-[#39ff14] text-[10px] tabular-nums">
                        {activeFiltersCount}
                      </span>
                    )}
                    <ChevronDown className={`w-3.5 h-3.5 transition-transform ${isFiltersExpanded ? 'rotate-180' : ''}`} />
                  </button>
                )}
              </div>

              {/* Compact active filter summary when drawer is collapsed */}
              {!isFiltersExpanded && categoryFilter !== 'promoter' && activeFiltersCount > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 rounded-lg bg-[#0d0d11] border border-white/[0.08] text-[10px] font-mono text-zinc-400">
                  <div className="flex flex-wrap items-center gap-2">
                    {selectedCityFilter && (
                      <span className="text-[#39ff14]">Hub: {selectedCityFilter}</span>
                    )}
                    {radiusMiles && (
                      <span className="text-sky-300 tabular-nums">
                        Radius: {formatDistanceWithUnit(radiusMiles, localePrefs.distanceUnit)}
                      </span>
                    )}
                    {standbyFilterOnly && (
                      <span className="text-[#39ff14]">Stand By Open</span>
                    )}
                    {sortBy !== 'genre_match' && (
                      <span className="text-purple-300">
                        Sort: {sortBy === 'nearest' ? 'Nearest' : 'A–Z'}
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedCityFilter(null);
                      setRadiusMiles(null);
                      setStandbyFilterOnly(false);
                      setSortBy('genre_match');
                    }}
                    className="text-zinc-400 hover:text-white underline cursor-pointer"
                  >
                    Reset
                  </button>
                </div>
              )}

              {/* Collapsible FILTERS & HUBS Drawer */}
              <AnimatePresence initial={false}>
                {isFiltersExpanded && categoryFilter !== 'promoter' && (
                  <motion.div
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: 'auto', opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    transition={{ duration: 0.18 }}
                    className="overflow-hidden"
                  >
                    <div className="bg-[#0d0d11] border border-white/[0.08] rounded-xl p-3 space-y-3">
                      {/* Sort + Standby + Expand All */}
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[10px] font-mono text-zinc-400 uppercase tracking-wider inline-flex items-center gap-1 mr-1">
                            <ArrowUpDown className="w-3 h-3 text-[#39ff14]" />
                            <span>Sort:</span>
                          </span>
                          {[
                            { id: 'genre_match' as const, label: 'Genre Match' },
                            { id: 'nearest' as const, label: 'Nearest' },
                            { id: 'alpha' as const, label: 'A–Z' },
                          ].map((opt) => (
                            <button
                              key={`sort-opt-${opt.id}`}
                              type="button"
                              onClick={() => setSortBy(opt.id)}
                              className={`px-2.5 py-1 rounded text-[10px] font-mono font-bold uppercase transition-colors border cursor-pointer whitespace-nowrap ${
                                sortBy === opt.id
                                  ? 'bg-[#39ff14]/15 border-[#39ff14]/50 text-[#39ff14]'
                                  : 'bg-[#070709] border-white/[0.08] text-zinc-400 hover:text-zinc-200 hover:border-white/[0.16]'
                              }`}
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setStandbyFilterOnly((prev) => !prev)}
                            className={`px-2.5 py-1 rounded text-[10px] font-mono font-bold uppercase transition-colors inline-flex items-center gap-1.5 border cursor-pointer whitespace-nowrap ${
                              standbyFilterOnly
                                ? 'bg-[#39ff14]/15 border-[#39ff14]/50 text-[#39ff14]'
                                : 'bg-[#070709] border-white/[0.08] text-zinc-400 hover:text-zinc-200 hover:border-[#39ff14]/35'
                            }`}
                            title="Filter places open for standby routing holds"
                          >
                            <Radio className="w-3 h-3" />
                            <span>Open / Stand By</span>
                            <span className="px-1 py-0.5 rounded bg-[#0a0a0d] text-[10px] tabular-nums">
                              {standbyCount}
                            </span>
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              const next = !areAllExpanded;
                              setAreAllExpanded(next);
                              setGlobalExpandState(next);
                            }}
                            className={`px-2.5 py-1 rounded text-[10px] font-mono font-bold uppercase transition-colors inline-flex items-center gap-1.5 border cursor-pointer whitespace-nowrap ${
                              areAllExpanded
                                ? 'bg-purple-500/20 border-purple-400/50 text-purple-200'
                                : 'bg-[#070709] border-white/[0.08] text-zinc-400 hover:text-zinc-200 hover:border-white/[0.16]'
                            }`}
                            title={areAllExpanded ? 'Collapse All Cards' : 'Expand All Cards'}
                          >
                            <ChevronsUpDown className="w-3 h-3" />
                            <span>{areAllExpanded ? 'Collapse All' : 'Expand All'}</span>
                          </button>
                        </div>
                      </div>

                      {/* Radius Filter Row */}
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/[0.06]">
                        <div className="flex items-center gap-1.5 text-[10px] font-mono text-zinc-400 uppercase tracking-wider">
                          <SlidersHorizontal className="w-3 h-3 text-sky-400" />
                          <span>Radius:</span>
                          {radiusMiles && (
                            <span className="text-sky-300 font-bold normal-case tabular-nums">
                              {radiusAnchor
                                ? `within ${formatDistanceWithUnit(radiusMiles, localePrefs.distanceUnit)} of ${radiusAnchor.label || 'anchor'}`
                                : 'Type a city or select a hub to anchor radius'}
                            </span>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-1">
                          {(isMetric
                            ? [
                                { label: 'All', value: null },
                                { label: '40 km', value: 25 },
                                { label: '80 km', value: 50 },
                                { label: '160 km', value: 100 },
                                { label: '400 km', value: 250 },
                              ]
                            : [
                                { label: 'All', value: null },
                                { label: '25 mi', value: 25 },
                                { label: '50 mi', value: 50 },
                                { label: '100 mi', value: 100 },
                                { label: '250 mi', value: 250 },
                              ]
                          ).map((opt) => {
                            const active = radiusMiles === opt.value;
                            return (
                              <button
                                key={`radius-opt-${opt.label}`}
                                type="button"
                                onClick={() => setRadiusMiles(opt.value)}
                                className={`px-2.5 py-1 rounded text-[10px] font-mono font-bold uppercase transition-colors border cursor-pointer tabular-nums whitespace-nowrap ${
                                  active
                                    ? 'bg-sky-500/20 border-sky-400/60 text-sky-200'
                                    : 'bg-[#070709] border-white/[0.08] text-zinc-400 hover:text-zinc-200 hover:border-white/[0.16]'
                                }`}
                              >
                                {opt.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      {/* Seeded Hubs City Chips */}
                      {seededHubsWithCounts.length > 0 && (
                        <div className="flex flex-col gap-1.5 pt-2 border-t border-white/[0.06]">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[10px] font-mono font-bold uppercase text-[#39ff14] tracking-wider flex items-center gap-1.5">
                              <MapPin className="w-3 h-3 text-[#39ff14]" />
                              <span>
                                Seeded Hubs ({categoryFilter === 'venue' ? 'Stages' : categoryFilter === 'studio' ? 'Studios' : categoryFilter === 'rehearsal' ? 'Rehearsal' : 'Bookmarks'})
                              </span>
                              <span className="text-zinc-500 font-normal normal-case hidden sm:inline">
                                · press &amp; hold to remove hub
                              </span>
                            </span>
                            {selectedCityFilter && (
                              <button
                                type="button"
                                onClick={() => setSelectedCityFilter(null)}
                                className="text-[10px] font-mono text-[#39ff14] hover:text-white underline cursor-pointer"
                              >
                                Show All Hubs
                              </button>
                            )}
                          </div>

                          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-thin scrollbar-thumb-zinc-800 scrollbar-track-transparent">
                            <button
                              type="button"
                              onClick={() => setSelectedCityFilter(null)}
                              className={`px-2.5 py-1 rounded-lg text-[11px] font-mono font-bold shrink-0 transition-colors cursor-pointer border flex items-center gap-1.5 ${
                                selectedCityFilter === null
                                  ? 'bg-[#39ff14] text-black border-[#39ff14] font-black'
                                  : 'bg-[#070709] border-white/[0.08] text-zinc-400 hover:text-zinc-200 hover:border-white/[0.16]'
                              }`}
                            >
                              <Globe className="w-3 h-3" />
                              <span>All Hubs</span>
                              <span className={`px-1.5 py-0.5 rounded text-[10px] tabular-nums ${
                                selectedCityFilter === null ? 'bg-black/20 text-black' : 'bg-[#111116] text-zinc-500'
                              }`}>
                                {activeCategoryPlacesCount}
                              </span>
                            </button>

                            {seededHubsWithCounts.map(({ city, count, totalCount }) => {
                              const isSelected = selectedCityFilter?.toLowerCase() === city.toLowerCase();
                              const categoryLabel = categoryFilter === 'venue' ? 'stages' : categoryFilter === 'studio' ? 'studios' : categoryFilter === 'rehearsal' ? 'rehearsal spaces' : 'saved places';
                              return (
                                <button
                                  key={`hub-filter-${city}`}
                                  type="button"
                                  onClick={() => handleHubClick(city)}
                                  onTouchStart={() => startHubPress(city)}
                                  onTouchEnd={cancelHubPress}
                                  onTouchCancel={cancelHubPress}
                                  onTouchMove={cancelHubPress}
                                  onMouseDown={() => startHubPress(city)}
                                  onMouseUp={cancelHubPress}
                                  onMouseLeave={cancelHubPress}
                                  onContextMenu={(e) => {
                                    e.preventDefault();
                                    handleOpenDeleteHub(city);
                                  }}
                                  title={`${count} ${categoryLabel} in ${city}${totalCount !== count ? ` (${totalCount} all categories)` : ''}\n• Click to filter\n• Press & hold or right-click to delete hub`}
                                  className={`px-2.5 py-1 rounded-lg text-[11px] font-mono font-bold shrink-0 transition-colors flex items-center gap-1.5 cursor-pointer border select-none ${
                                    isSelected
                                      ? 'bg-[#39ff14] text-black border-[#39ff14] font-black'
                                      : 'bg-[#070709] border-white/[0.08] text-zinc-300 hover:border-[#39ff14]/45 hover:text-[#39ff14]'
                                  }`}
                                >
                                  <MapPin className={`w-3 h-3 shrink-0 ${isSelected ? 'text-black' : 'text-[#39ff14]'}`} />
                                  <span>{city}</span>
                                  <span className={`px-1.5 py-0.5 rounded text-[10px] tabular-nums ${
                                    isSelected
                                      ? 'bg-black/25 text-black'
                                      : count > 0
                                        ? 'bg-[#111116] text-[#39ff14] border border-[#39ff14]/25'
                                        : 'bg-[#111116] text-zinc-500'
                                  }`}>
                                    {count}
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>
        )}
      </div>
      )}

      {/* Main Content Area */}
      <div className={`flex-1 overflow-y-auto ${activeTab === 'beacons' ? '' : 'p-4 sm:p-5 space-y-3.5'}`}>
        {activeTab === 'directory' ? (
          categoryFilter === 'promoter' ? (
            <div className="space-y-3 max-w-[760px] mx-auto">
              {loadingPromoters ? (
                <div className="py-16 text-center font-mono text-xs text-zinc-400">
                  Loading promoter roster...
                </div>
              ) : filteredPromoters.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-16 text-center border border-dashed border-white/[0.1] rounded-xl bg-[#0d0d11] p-6 space-y-2">
                  <Briefcase className="w-8 h-8 text-zinc-600" />
                  <p className="text-zinc-200 font-mono text-sm uppercase font-bold">No Promoters Found</p>
                  <p className="text-zinc-500 font-mono text-xs max-w-md">
                    {searchTerm ? `No registered promoters matching "${searchTerm}".` : 'No promoters have registered on the directory yet.'}
                  </p>
                </div>
              ) : (
                <>
                  {paginatedPromoters.visibleItems.map((promoter, idx) => {
                    const pName = promoter.entity_name || promoter.name || 'Promoter';
                    const initials = pName
                      .split(/\s+/)
                      .filter(Boolean)
                      .slice(0, 2)
                      .map((s: string) => s[0])
                      .join('')
                      .toUpperCase();
                    const activeVenuesList = Array.isArray(promoter.active_venues) ? promoter.active_venues : [];
                    const genresList = Array.isArray(promoter.genres) ? promoter.genres : [];
                    return (
                      <div
                        key={`bb-promoter-${promoter.id || idx}`}
                        className="bg-[#0d0d11] border border-white/[0.08] hover:border-purple-500/45 rounded-xl p-4 text-left space-y-3 transition-colors"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex items-center gap-3 min-w-0">
                            <div className="w-11 h-11 rounded-lg bg-[#070709] border border-purple-500/35 flex items-center justify-center font-display font-black text-sm text-purple-300 shrink-0 overflow-hidden">
                              {promoter.promoter_logo ? (
                                <img
                                  src={promoter.promoter_logo}
                                  alt={pName}
                                  referrerPolicy="no-referrer"
                                  className="w-full h-full object-cover"
                                />
                              ) : (
                                initials || 'PR'
                              )}
                            </div>
                            <div className="min-w-0">
                              <div className="flex items-center gap-2 flex-wrap">
                                <h3 className="text-base font-display font-bold text-zinc-100 break-words">
                                  {pName}
                                </h3>
                                {promoter.name && promoter.entity_name && promoter.name !== promoter.entity_name && (
                                  <span className="text-[11px] font-mono text-zinc-400">
                                    ({promoter.name})
                                  </span>
                                )}
                              </div>
                              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-mono text-zinc-400 mt-0.5">
                                {promoter.location && (
                                  <span className="flex items-center gap-1">
                                    <MapPin className="w-3 h-3 text-zinc-500" />
                                    {promoter.location}
                                  </span>
                                )}
                                {promoter.email && (
                                  <span className="flex items-center gap-1 select-all text-zinc-300">
                                    <Mail className="w-3 h-3 text-zinc-500" />
                                    {promoter.email}
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>
                        </div>

                        {promoter.bio && (
                          <p className="text-xs font-sans text-zinc-300 leading-relaxed line-clamp-2">
                            {promoter.bio}
                          </p>
                        )}

                        {(activeVenuesList.length > 0 || genresList.length > 0) && (
                          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] font-mono text-zinc-400 border-t border-white/[0.06] pt-2">
                            {activeVenuesList.length > 0 && (
                              <span>
                                <span className="text-zinc-500 uppercase">Rooms:</span>{' '}
                                <span className="text-zinc-200">{activeVenuesList.slice(0, 3).join(', ')}</span>
                              </span>
                            )}
                            {genresList.length > 0 && (
                              <span>
                                <span className="text-zinc-500 uppercase">Genres:</span>{' '}
                                <span className="text-[#39ff14]">{genresList.slice(0, 3).join(' · ')}</span>
                              </span>
                            )}
                          </div>
                        )}

                        <div className="grid grid-cols-2 gap-2 pt-1">
                          <button
                            type="button"
                            onClick={() =>
                              setSelectedPromoter({
                                id: promoter.user_id || promoter.id,
                                name: promoter.name || pName,
                                email: promoter.email || '',
                                venue: activeVenuesList[0] || promoter.location || pName,
                                avatar: initials || 'PR',
                              })
                            }
                            className="px-3 py-2 rounded-lg bg-[#111116] hover:bg-white/[0.06] border border-white/[0.1] text-zinc-200 font-mono font-bold text-[10px] uppercase tracking-wider flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors"
                          >
                            <MessageSquare className="w-3.5 h-3.5 text-[#39ff14]" />
                            <span>Direct Message</span>
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              handleGeneratePitch({
                                id: promoter.id,
                                name: activeVenuesList[0] || `${pName} Booking`,
                                city: promoter.location?.split(',')[0]?.trim() || 'Tour Route',
                                state: promoter.location?.split(',')[1]?.trim() || '',
                                country: promoter.country || '',
                                buyers: promoter.name || pName,
                                talent_buyer: promoter.name || pName,
                                email: promoter.email || '',
                                booking_email: promoter.email || '',
                                promoter_id: promoter.id,
                              })
                            }
                            className="px-3 py-2 rounded-lg bg-purple-500/15 hover:bg-purple-500/25 border border-purple-400/45 text-purple-200 font-mono font-bold text-[10px] uppercase tracking-wider flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors"
                          >
                            <Send className="w-3.5 h-3.5 text-purple-300" />
                            <span>Pitch / Send Offer</span>
                          </button>
                        </div>
                      </div>
                    );
                  })}

                  {paginatedPromoters.hasMoreLocal && (
                    <div className="pt-2 flex flex-col sm:flex-row items-center justify-center gap-2">
                      <button
                        type="button"
                        onClick={() => setVisibleCount((prev) => prev + BLACK_BOOK_PAGE_SIZE)}
                        className="px-5 py-2.5 rounded-lg bg-[#0d0d11] hover:bg-[#111116] border border-white/[0.1] hover:border-[#39ff14]/45 text-zinc-100 font-mono text-xs font-bold uppercase tracking-wider cursor-pointer tabular-nums transition-colors"
                      >
                        Showing {paginatedPromoters.shownCount} of {paginatedPromoters.totalCount} · Load More
                      </button>
                    </div>
                  )}
                </>
              )}
            </div>
          ) : (
          <>
            {isLoadingVenues && sortedFilteredVenues.length === 0 ? (
              <div className="py-16 text-center font-mono text-xs text-zinc-400">
                Loading Black Book directory...
              </div>
            ) : sortedFilteredVenues.length === 0 ? (
              <div className="max-w-[760px] mx-auto flex flex-col items-center justify-center py-14 text-center border border-dashed border-white/[0.1] rounded-xl bg-[#0d0d11] p-6 space-y-3">
                <MapPin className="w-9 h-9 text-zinc-600 mb-1" />
                <p className="text-zinc-200 font-mono text-sm uppercase tracking-wider font-bold">No saved Black Book matches</p>
                <p className="text-zinc-500 font-mono text-xs max-w-md">
                  {searchTerm
                    ? `No local places matching "${searchTerm}". Check live OpenStreetMap results below or add the room manually.`
                    : 'No places found in this filter. Seed tour hubs, clear filters, or add a place manually.'}
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setIsAddVenueOpen(true)}
                    className="px-4 py-2 bg-[#39ff14] hover:bg-[#32e010] text-black rounded-lg text-xs font-mono font-bold uppercase transition-colors cursor-pointer flex items-center gap-1.5"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Enter Venue Details Manually</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsSeederModalOpen(true)}
                    className="px-4 py-2 bg-[#111116] hover:bg-white/[0.06] border border-white/[0.1] text-zinc-200 rounded-lg text-xs font-mono font-bold uppercase transition-colors cursor-pointer flex items-center gap-1.5"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-[#39ff14]" />
                    <span>Seed More Hubs</span>
                  </button>
                </div>
              </div>
            ) : (
              <>
                {paginatedVenues.visibleItems.map((venue, idx) => (
                  <VenueReputationCard
                    key={`bb-venue-${userProfile?.id || 'no-user'}-${venue.id || 'v'}-${idx}`}
                    venue={venue}
                    userReviews={userReviews}
                    savedVenueIds={savedVenueIds}
                    bookmarkMutating={bookmarkMutating}
                    toggleSavedVenue={toggleSavedVenue}
                    handleOpenSuggestion={handleOpenSuggestion}
                    handleGeneratePitch={handleGeneratePitch}
                    setIntelVenueId={setIntelVenueId}
                    activeIntelIndex={activeIntelIndex}
                    setActiveIntelIndex={setActiveIntelIndex}
                    onTouchStart={onTouchStart}
                    onTouchMove={onTouchMove}
                    onTouchEndHandler={onTouchEndHandler}
                    triggerNotification={triggerNotification}
                    onBuyerClick={setSelectedPromoter}
                    resolvedBuyer={lookupResolvedBuyerForVenue(resolvedBuyersMap, venue)}
                    activeBand={activeBand}
                    distanceAnchor={radiusAnchor}
                    onEditVenue={handleOpenEditVenue}
                    onDeleteVenue={handleOpenDeleteVenue}
                    onPlayShow={handleGeneratePitch}
                    onRentRoom={handleOpenRentRoom}
                    onCrewRoster={handleOpenCrewRoster}
                    onToggleStandby={handleToggleStandby}
                    onToggleBlacklist={handleToggleBlacklist}
                    onReportClosed={handleOpenReportClosed}
                    onClaimVenue={handleOpenClaimVenue}
                    closureReportPending={reportedClosedVenueIds.includes(venue.id)}
                    claimPending={pendingClaimVenueIds.includes(venue.id)}
                    defaultExpanded={false}
                    isExpandedOverride={globalExpandState}
                    userId={userProfile?.id || null}
                  />
                ))}

                {(paginatedVenues.hasMoreLocal || (hasMoreVenues && !searchTerm.trim())) && (
                  <div className="max-w-[760px] mx-auto pt-2 flex flex-wrap items-center justify-center gap-2">
                    <button
                      type="button"
                      onClick={handleLoadMoreButtonClick}
                      disabled={isLoadingMoreVenues}
                      className="px-5 py-2.5 rounded-lg bg-[#0d0d11] hover:bg-[#111116] border border-white/[0.1] hover:border-[#39ff14]/45 text-zinc-100 font-mono text-xs font-bold uppercase tracking-wider cursor-pointer disabled:opacity-50 tabular-nums transition-colors"
                    >
                      {isLoadingMoreVenues
                        ? 'Loading More Places...'
                        : `Showing ${paginatedVenues.shownCount} of ${paginatedVenues.totalCount} · Load More`}
                    </button>

                    {paginatedVenues.hasMoreLocal && paginatedVenues.remainingCount > BLACK_BOOK_PAGE_SIZE && (
                      <button
                        type="button"
                        onClick={() => setVisibleCount(paginatedVenues.totalCount)}
                        className="px-4 py-2.5 rounded-lg bg-[#0a0a0d] hover:bg-[#111116] border border-white/[0.08] text-zinc-400 hover:text-zinc-200 font-mono text-xs font-bold uppercase tracking-wider cursor-pointer tabular-nums transition-colors"
                      >
                        Show All ({paginatedVenues.totalCount})
                      </button>
                    )}
                  </div>
                )}
              </>
            )}

            {/* OpenStreetMap / Photon Live Discovery Results (Category Monogram Cards) */}
            {searchTerm.trim().length >= 2 && (loadingOsm || uniqueOsmDiscoveries.length > 0) && (
              <div className="max-w-[680px] mx-auto pt-3 space-y-2.5 border-t border-white/[0.08]">
                <div className="flex items-center justify-between text-[11px] font-mono uppercase tracking-wider text-zinc-400">
                  <span className="flex items-center gap-1.5">
                    <Globe className="w-3.5 h-3.5 text-[#39ff14]" />
                    <span>Live OpenStreetMap Discovery</span>
                  </span>
                  {loadingOsm && <span className="text-[#39ff14]">Searching OSM...</span>}
                </div>

                <div className="space-y-2">
                  {uniqueOsmDiscoveries.map((osm) => {
                    const monogramUri = createMonogramPlaceholderSvg(
                      osm.name,
                      osm.place_type === 'studio' ? 'user' : 'venue'
                    );
                    return (
                      <div
                        key={`osm-disc-${osm.id}`}
                        className="bg-[#0d0d11] border border-white/[0.08] hover:border-[#39ff14]/45 rounded-xl p-3 flex items-center justify-between gap-3 text-left transition-colors"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <img
                            src={monogramUri}
                            alt={osm.name}
                            referrerPolicy="no-referrer"
                            className="w-10 h-10 rounded-lg border border-white/[0.08] shrink-0"
                          />
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-display font-bold text-sm text-zinc-100 truncate">
                                {osm.name}
                              </span>
                              <span className="text-[9px] font-mono uppercase px-1.5 py-0.5 rounded bg-[#111116] border border-white/[0.1] text-[#39ff14]">
                                {osm.place_type || 'venue'} • OSM
                              </span>
                            </div>
                            <div className="text-[11px] font-mono text-zinc-400 truncate mt-0.5 tabular-nums">
                              {osm.fullAddress || [osm.city, osm.state, osm.country].filter(Boolean).join(', ')}
                              {typeof osm.distanceMiles === 'number' &&
                                ` • ${formatDistanceWithUnit(osm.distanceMiles, localePrefs.distanceUnit)}`}
                            </div>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => handleSaveOsmPlace(osm)}
                          disabled={savingOsmId === osm.id}
                          className="px-3 py-2 rounded-lg bg-[#39ff14]/12 hover:bg-[#39ff14]/22 border border-[#39ff14]/45 text-[#39ff14] font-mono font-bold text-[10px] uppercase tracking-wider shrink-0 cursor-pointer whitespace-nowrap disabled:opacity-50 transition-colors"
                        >
                          {savingOsmId === osm.id ? 'Saving...' : 'Save to Black Book'}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </>
          )
        ) : (
          <RoutingBeaconsPanel
            activeBand={activeBand}
            activeBandName={activeBandName || activeBand?.name || 'Artist'}
            beacons={beacons}
            offers={bandScopedOffers}
            beaconForm={beaconForm}
            setBeaconForm={setBeaconForm}
            onBroadcastBeacon={handleBroadcastBeacon}
            onToggleBeaconStatus={handleToggleBeaconStatus}
            onDeleteBeacon={handleDeleteBeacon}
            onUpdateOffer={onUpdateOffer}
            triggerNotification={triggerNotification}
            onViewVenueProfile={(offer) => {
              if (onFocusVenueInBlackBook) {
                onFocusVenueInBlackBook({
                  venueName: offer.venue_name,
                  venueId: offer.venue_id,
                  city: offer.city,
                });
              } else {
                setShowBookmarksOnly(false);
                setCategoryFilter('venue');
                setSelectedCityFilter(null);
                setSearchTerm(offer.venue_name);
                setActiveTab('directory');
              }
            }}
          />
        )}
      </div>

      {/* Pitch & Draft Offer Modal */}
      <AnimatePresence>
        {isModalOpen && selectedVenue && (
          <>
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setIsModalOpen(false)}
              className="fixed inset-0 bg-black/80 backdrop-blur-sm z-50"
            />
            <motion.div
              initial={{ opacity: 0, y: 50, scale: 0.95 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 20, scale: 0.95 }}
              className="fixed left-4 right-4 top-1/2 -translate-y-1/2 bg-[#0a0a0d] border border-white/[0.08] rounded-xl z-50 overflow-hidden shadow-2xl max-h-[88vh] flex flex-col max-w-2xl mx-auto"
            >
              <div className="px-5 py-4 border-b border-white/[0.08] flex items-center justify-between bg-[#070709]">
                <div>
                  <h3 className="font-display font-bold text-zinc-100 flex items-center gap-2">
                    <Mail className="w-4 h-4 text-[#39ff14]" /> Route Pitch Composer
                  </h3>
                  <p className="text-[10px] font-mono text-zinc-400 mt-0.5">
                    {selectedVenue.name} • {[selectedVenue.city, selectedVenue.state].filter(Boolean).join(', ')}{' '}
                    {(selectedVenue.booking_email || selectedVenue.email) ? `• ${selectedVenue.booking_email || selectedVenue.email}` : ''}
                  </p>
                </div>
                <button 
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="text-zinc-500 hover:text-white cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              
              <div className="p-5 overflow-y-auto space-y-4 bg-[#0a0a0d] flex-1 flex flex-col min-h-0">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-left">
                  <div>
                    <label className="block text-[10px] uppercase font-mono text-zinc-400 mb-1">Proposed Show Date</label>
                    <input
                      type="date"
                      value={pitchOfferForm.targetDate}
                      onChange={(e) => setPitchOfferForm((p) => ({ ...p, targetDate: e.target.value }))}
                      className="w-full bg-[#111116] border border-white/[0.08] rounded-lg p-2 text-xs font-mono text-zinc-200 focus:outline-none focus:border-[#39ff14]/50"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] uppercase font-mono text-zinc-400 mb-1">Target Guarantee ($)</label>
                    <input
                      type="number"
                      min={0}
                      value={pitchOfferForm.guaranteeAmount}
                      onChange={(e) => setPitchOfferForm((p) => ({ ...p, guaranteeAmount: e.target.value }))}
                      className="w-full bg-[#111116] border border-white/[0.08] rounded-lg p-2 text-xs font-mono text-zinc-200 tabular-nums focus:outline-none focus:border-[#39ff14]/50"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] uppercase font-mono text-zinc-400 mb-1">Show Format</label>
                    <select
                      value={pitchOfferForm.showType}
                      onChange={(e) => setPitchOfferForm((p) => ({ ...p, showType: e.target.value as 'standard' | 'festival' }))}
                      className="w-full bg-[#111116] border border-white/[0.08] rounded-lg p-2 text-xs font-mono text-zinc-200 focus:outline-none focus:border-[#39ff14]/50"
                    >
                      <option value="standard">Standard Club / Venue</option>
                      <option value="festival">Festival / Showcase</option>
                    </select>
                  </div>
                </div>

                <div className="flex-1 flex flex-col min-h-0">
                  <label className="block text-[10px] uppercase font-mono text-zinc-400 mb-1.5 tracking-wider text-left">Custom Pitch Body</label>
                  <textarea
                    value={pitchText}
                    onChange={(e) => setPitchText(e.target.value)}
                    className="w-full flex-grow bg-[#111116] border border-white/[0.08] rounded-lg p-3 text-xs sm:text-sm font-mono text-zinc-200 focus:outline-none focus:border-[#39ff14]/50 resize-y min-h-[150px] leading-relaxed"
                    placeholder="Structure custom touring query details..."
                  />
                </div>
                
                {/* Custom suggestions container */}
                <div className="bg-[#0d0d11] p-3.5 rounded-lg border border-white/[0.08] text-left">
                  <p className="text-[10px] uppercase font-mono text-zinc-400 font-bold mb-2 tracking-widest">
                    Intel Suggestions Checklist
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {[
                      { label: "+ Add Draw Details", text: "\n\n- Expected Regional Draw: 150-250 heads based on recent ticket sales in nearby metros." },
                      { label: "+ Ask Ticket Splits", text: "\n\n- Room Economics: Inquire about average 80/20 splits or standard local guarantees." },
                      { label: "+ Introduce Opener Bands", text: "\n\n- Show Lineup: We are communicating with local support act [Enter Opener] to complete the night." },
                      { label: "+ Link Audio Session", text: "\n\n- Live Performance Reference: Check our live recording reel here: [ENTER_LINK]" },
                      { label: "+ Technical Brief", text: "\n\n- Production Specs: We travel with our own front-of-house tech engineer and carry minimal input racks." }
                    ].map((sug, i) => (
                      <button
                        key={`bb-pitch-sug-${i}-${sug.label}`}
                        type="button"
                        onClick={() => setPitchText(prev => prev + sug.text)}
                        className="px-2.5 py-1.5 bg-[#111116] hover:bg-white/[0.06] border border-white/[0.08] hover:border-[#39ff14]/40 text-[10px] uppercase font-bold text-zinc-200 rounded transition-colors cursor-pointer font-mono"
                      >
                        {sug.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="p-4 border-t border-white/[0.08] bg-[#070709] flex flex-col sm:flex-row gap-2.5">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2.5 bg-[#111116] hover:bg-white/[0.06] text-zinc-400 border border-white/[0.08] rounded-lg font-mono font-bold tracking-wider uppercase text-xs transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleCopyPitch}
                  className="flex-1 bg-[#111116] hover:bg-white/[0.06] text-zinc-100 border border-white/[0.12] py-2.5 rounded-lg font-mono font-bold tracking-wider uppercase text-xs transition-colors cursor-pointer"
                >
                  Copy Pitch Only
                </button>
                <button
                  type="button"
                  onClick={handleSaveDraftOfferFromPitch}
                  className="flex-1 bg-[#39ff14] hover:bg-[#32e612] text-black py-2.5 rounded-lg font-mono font-bold tracking-wider uppercase text-xs transition-colors cursor-pointer"
                >
                  Save Draft Offer & Copy
                </button>
              </div>
            </motion.div>
          </>
        )}

        {/* Add Place Modal */}
        {isAddVenueOpen && (
          <>
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setIsAddVenueOpen(false)}
              className="fixed inset-0 bg-black/80 backdrop-blur-sm z-50"
            />
            <motion.div
              initial={{ opacity: 0, y: 50, scale: 0.95 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 20, scale: 0.95 }}
              className="fixed left-4 right-4 top-[8%] bg-[#0a0a0d] border border-white/[0.08] rounded-xl z-50 overflow-hidden shadow-2xl max-h-[88vh] flex flex-col max-w-lg mx-auto"
            >
              <div className="px-5 py-4 border-b border-white/[0.08] flex items-center justify-between bg-[#070709]">
                <h3 className="font-display font-bold text-white flex items-center gap-2">
                  <MapPin className="w-4 h-4 text-[#39ff14]" /> Add New Place to Black Book
                </h3>
                <button type="button" onClick={() => setIsAddVenueOpen(false)} className="text-zinc-500 hover:text-white cursor-pointer"><X className="w-4 h-4" /></button>
              </div>
              <div className="p-5 overflow-y-auto space-y-4 bg-[#0a0a0d] text-left">
                <div>
                  <label className="block text-[10px] uppercase font-mono text-zinc-400 mb-1">Place / Facility Name</label>
                  <input type="text" value={newVenueForm.name} onChange={e => setNewVenueForm(p => ({ ...p, name: e.target.value }))} className="w-full bg-[#111116] border border-white/[0.08] rounded-lg p-2.5 text-sm focus:outline-none focus:border-[#39ff14]/50 text-white" placeholder="e.g., The Empty Bottle or Sunset Sound" />
                </div>

                <div>
                  <label className="block text-[10px] uppercase font-mono text-zinc-400 mb-1">Category / Place Type</label>
                  <div className="grid grid-cols-2 gap-2">
                    {[
                      { id: 'venue', label: 'Live Venue / Stage', icon: Music },
                      { id: 'studio', label: 'Recording Studio', icon: Mic2 },
                      { id: 'rehearsal', label: 'Rehearsal Space', icon: Building2 },
                      { id: 'other', label: 'Landmark / Other', icon: Globe }
                    ].map(typeOpt => {
                      const TypeIcon = typeOpt.icon;
                      const isSel = newVenueForm.place_type === typeOpt.id;
                      return (
                        <button
                          key={`new-pt-${typeOpt.id}`}
                          type="button"
                          onClick={() => setNewVenueForm(p => ({ ...p, place_type: typeOpt.id }))}
                          className={`py-2 px-2.5 rounded-lg border text-xs font-mono font-bold text-left flex items-center gap-2 transition-colors cursor-pointer ${
                            isSel
                              ? 'bg-[#39ff14]/15 border-[#39ff14]/50 text-[#39ff14]'
                              : 'bg-[#111116] border-white/[0.08] text-zinc-400 hover:text-zinc-200 hover:border-white/[0.14]'
                          }`}
                        >
                          <TypeIcon className={`w-3.5 h-3.5 shrink-0 ${isSel ? 'text-[#39ff14]' : 'text-zinc-500'}`} />
                          <span className="truncate">{typeOpt.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
                
                {/* State, Province & Country Inputs */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="sm:col-span-1">
                    <label className="block text-[10px] uppercase font-mono text-zinc-400 mb-1">City <span className="text-[#39ff14]">*</span></label>
                    <input type="text" value={newVenueForm.city} onChange={e => setNewVenueForm(p => ({ ...p, city: e.target.value }))} className="w-full bg-[#111116] border border-white/[0.08] rounded-lg p-2 text-sm focus:outline-none focus:border-[#39ff14]/50 text-white" placeholder="e.g. Chicago / Berlin" />
                  </div>
                  <div>
                    <label className="block text-[10px] uppercase font-mono text-zinc-400 mb-1">State/Province</label>
                    <input type="text" value={newVenueForm.state} onChange={e => setNewVenueForm(p => ({ ...p, state: e.target.value }))} className="w-full bg-[#111116] border border-white/[0.08] rounded-lg p-2 text-sm focus:outline-none focus:border-[#39ff14]/50 text-white" placeholder="Region / State" />
                  </div>
                  <div>
                    <label className="block text-[10px] uppercase font-mono text-zinc-400 mb-1">Country</label>
                    <input type="text" value={newVenueForm.country} onChange={e => setNewVenueForm(p => ({ ...p, country: e.target.value }))} className="w-full bg-[#111116] border border-white/[0.08] rounded-lg p-2 text-sm focus:outline-none focus:border-[#39ff14]/50 text-white" placeholder="US / DE / GB..." />
                  </div>
                </div>

                {/* Street Address Input */}
                <div>
                  <label className="block text-[10px] uppercase font-mono text-zinc-400 mb-1">Street Address</label>
                  <input 
                    type="text" 
                    value={newVenueForm.address} 
                    onChange={e => setNewVenueForm(p => ({ ...p, address: e.target.value }))} 
                    className="w-full bg-[#111116] border border-white/[0.08] rounded-lg p-2 text-sm focus:outline-none focus:border-[#39ff14]/50 text-white font-mono" 
                    placeholder="e.g., 2208 Elliston Pl or 1035 N Western Ave" 
                  />
                </div>

                {/* Website Input (Optional) */}
                <div>
                  <label className="block text-[10px] uppercase font-mono text-zinc-400 mb-1">Website URL <span className="text-zinc-500 lowercase">(optional)</span></label>
                  <input 
                    type="url" 
                    value={newVenueForm.website} 
                    onChange={e => setNewVenueForm(p => ({ ...p, website: e.target.value }))} 
                    className="w-full bg-[#111116] border border-white/[0.08] rounded-lg p-2 text-sm focus:outline-none focus:border-[#39ff14]/50 text-white font-mono" 
                    placeholder="https://venue.com" 
                  />
                </div>

                <div>
                  <div className="flex justify-between items-center mb-1">
                    <label className="block text-[10px] uppercase font-mono text-zinc-400">Max Room Capacity</label>
                    <span className="text-[10px] font-mono text-zinc-500">Set 0 for studios / rehearsals</span>
                  </div>
                  <input type="number" value={newVenueForm.capacity} onChange={e => setNewVenueForm(p => ({ ...p, capacity: e.target.value }))} className="w-full bg-[#111116] border border-white/[0.08] rounded-lg p-2 text-sm focus:outline-none focus:border-[#39ff14]/50 text-white font-mono tabular-nums" placeholder={newVenueForm.place_type === 'venue' ? '350' : '0'} />
                </div>
                <div>
                  <label className="block text-[10px] uppercase font-mono text-zinc-400 mb-1">Contact Email <span className="text-zinc-500 lowercase">(optional)</span></label>
                  <input type="email" value={newVenueForm.email} onChange={e => setNewVenueForm(p => ({ ...p, email: e.target.value }))} className="w-full bg-[#111116] border border-white/[0.08] rounded-lg p-2 text-sm focus:outline-none focus:border-[#39ff14]/50 text-white" placeholder="booking@venue.com" />
                </div>
                <div>
                  <label className="block text-[10px] uppercase font-mono text-zinc-400 mb-1">Contact / Talent Buyer Name <span className="text-zinc-500 lowercase">(optional)</span></label>
                  <input type="text" value={newVenueForm.buyers} onChange={e => setNewVenueForm(p => ({ ...p, buyers: e.target.value }))} className="w-full bg-[#111116] border border-white/[0.08] rounded-lg p-2 text-sm focus:outline-none focus:border-[#39ff14]/50 text-white" placeholder="Booking Coordinator / Studio Manager" />
                </div>
              </div>
              <div className="p-4 border-t border-white/[0.08] bg-[#070709]">
                <button type="button" onClick={handleAddVenue} className="w-full bg-[#39ff14] text-black hover:bg-[#32e612] py-3 rounded-lg font-bold tracking-wider uppercase text-xs font-mono transition-colors cursor-pointer">Save Place to Directory</button>
              </div>
            </motion.div>
          </>
        )}

        {/* Add Intel Modal */}
        {intelVenueId && (
          <>
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setIntelVenueId(null)}
              className="fixed inset-0 bg-black/80 backdrop-blur-sm z-50"
            />
            <motion.div
              initial={{ opacity: 0, y: 50, scale: 0.95 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 20, scale: 0.95 }}
              className="fixed left-4 right-4 top-[15%] bg-[#0a0a0d] border border-white/[0.08] rounded-xl z-50 overflow-hidden shadow-2xl max-h-[85vh] flex flex-col max-w-lg mx-auto"
            >
              <div className="px-5 py-4 border-b border-white/[0.08] flex items-center justify-between bg-[#070709]">
                <h3 className="font-display font-bold text-white flex items-center gap-2">
                  <Star className="w-4 h-4 text-amber-400" /> Contribute Intel
                </h3>
                <button type="button" onClick={() => setIntelVenueId(null)} className="text-zinc-500 hover:text-white cursor-pointer"><X className="w-4 h-4" /></button>
              </div>
              <div className="p-5 overflow-y-auto space-y-4 bg-[#0a0a0d] text-left">
                <div className="flex flex-col gap-4">
                  <div className="flex-1">
                    <label className="block text-[10px] uppercase font-mono text-amber-400 mb-1.5">Payout Rating</label>
                    <div className="flex items-center gap-1.5">
                      {[1, 2, 3, 4, 5].map((val, idx) => (
                        <button
                          key={`payout-${val}-${idx}`}
                          type="button"
                          onClick={() => setNewIntelForm(p => ({ ...p, payout: val }))}
                          className={`flex-1 h-8 rounded-lg border flex items-center justify-center cursor-pointer transition-colors ${
                            newIntelForm.payout >= val
                              ? 'bg-amber-500 text-black border-amber-500'
                              : 'bg-[#111116] text-zinc-500 border-white/[0.08] hover:border-amber-500/40'
                          }`}
                        >
                          <span className="font-mono font-bold text-xs tabular-nums">{val}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="flex-1">
                    <label className="block text-[10px] uppercase font-mono text-amber-400 mb-1.5">Load-in Rating</label>
                    <div className="flex items-center gap-1.5">
                      {[1, 2, 3, 4, 5].map((val, idx) => (
                        <button
                          key={`loadin-${val}-${idx}`}
                          type="button"
                          onClick={() => setNewIntelForm(p => ({ ...p, loadIn: val }))}
                          className={`flex-1 h-8 rounded-lg border flex items-center justify-center cursor-pointer transition-colors ${
                            newIntelForm.loadIn >= val
                              ? 'bg-amber-500 text-black border-amber-500'
                              : 'bg-[#111116] text-zinc-500 border-white/[0.08] hover:border-amber-500/40'
                          }`}
                        >
                          <span className="font-mono font-bold text-xs tabular-nums">{val}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
                <div>
                  <label className="block text-[10px] uppercase font-mono text-amber-400 mb-1">Intel Notes (Staff, rules, tips)</label>
                  <textarea rows={4} value={newIntelForm.notes} onChange={e => setNewIntelForm(p => ({ ...p, notes: e.target.value }))} className="w-full bg-[#111116] border border-white/[0.08] rounded-lg p-2.5 text-sm focus:outline-none focus:border-amber-400/50 text-white resize-none" placeholder="Sound guy was named Dave, super helpful..." />
                </div>
              </div>
              <div className="p-4 border-t border-white/[0.08] bg-[#070709]">
                <button type="button" onClick={handleAddIntel} className="w-full bg-amber-500 text-black hover:bg-amber-400 py-3 rounded-lg font-mono font-bold tracking-wider uppercase text-xs transition-colors cursor-pointer">Submit Intel</button>
              </div>
            </motion.div>
          </>
        )}
        {/* Contact Suggestion Modal */}
        {suggestionModalVenue && (
          <>
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setSuggestionModalVenue(null)}
              className="fixed inset-0 bg-black/80 backdrop-blur-sm z-50"
            />
            <motion.div
              initial={{ opacity: 0, y: 50, scale: 0.95 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 20, scale: 0.95 }}
              className="fixed left-4 right-4 top-[15%] bg-[#0a0a0d] border border-white/[0.08] rounded-xl z-50 overflow-hidden shadow-2xl max-h-[85vh] flex flex-col max-w-lg mx-auto"
            >
              <div className="px-5 py-4 border-b border-white/[0.08] flex items-center justify-between bg-[#070709]">
                <h3 className="font-display font-bold text-white flex items-center gap-2">
                  <Edit2 className="w-4 h-4 text-[#39ff14]" /> Suggest Contact Data Correction
                </h3>
                <button type="button" onClick={() => setSuggestionModalVenue(null)} className="text-zinc-500 hover:text-white cursor-pointer"><X className="w-4 h-4" /></button>
              </div>
              <div className="p-5 overflow-y-auto space-y-4 bg-[#0a0a0d] text-left">
                <div className="text-[11px] text-zinc-300 font-mono bg-[#0d0d11] border border-white/[0.08] p-3 rounded-lg leading-relaxed">
                  <span className="text-[#39ff14] font-bold uppercase tracking-widest">Network Protocol:</span> Submitted contact updates are routed through a verification queue to prevent dead links. Live sync occurs upon network confirmation.
                </div>
                <div>
                  <label className="block text-[10px] uppercase font-mono text-zinc-400 mb-1">New Talent Buyer Name</label>
                  <input type="text" value={suggestionForm.buyer_name} onChange={e => setSuggestionForm(p => ({ ...p, buyer_name: e.target.value }))} className="w-full bg-[#111116] border border-white/[0.08] rounded-lg p-2.5 text-sm focus:outline-none focus:border-[#39ff14]/50 text-white" placeholder="John Doe" />
                </div>
                <div>
                  <label className="block text-[10px] uppercase font-mono text-zinc-400 mb-1">New Booking Email Address</label>
                  <input type="email" value={suggestionForm.booking_email} onChange={e => setSuggestionForm(p => ({ ...p, booking_email: e.target.value }))} className="w-full bg-[#111116] border border-white/[0.08] rounded-lg p-2.5 text-sm focus:outline-none focus:border-[#39ff14]/50 text-white" placeholder="booking@venue.com" />
                </div>
              </div>
              <div className="p-4 border-t border-white/[0.08] bg-[#070709]">
                <button type="button" onClick={handleSubmitSuggestion} className="w-full bg-[#39ff14] text-black hover:bg-[#32e612] py-3 rounded-lg font-mono font-bold tracking-wider uppercase text-xs transition-colors cursor-pointer">Submit Correction</button>
              </div>
            </motion.div>
          </>
        )}

        {/* Report Closed / Flag Venue Modal */}
        {reportClosedVenue && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setReportClosedVenue(null)}
              className="fixed inset-0 bg-black/80 backdrop-blur-sm z-50"
            />
            <motion.div
              initial={{ opacity: 0, y: 40, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 20, scale: 0.96 }}
              className="fixed left-4 right-4 top-[15%] bg-[#0a0a0d] border border-rose-500/35 rounded-xl z-50 overflow-hidden shadow-2xl max-h-[85vh] flex flex-col max-w-lg mx-auto"
            >
              <div className="px-5 py-4 border-b border-white/[0.08] flex items-center justify-between bg-[#070709]">
                <h3 className="font-display font-bold text-white flex items-center gap-2 text-sm sm:text-base">
                  <Flag className="w-4 h-4 text-rose-400" /> Report Venue Closure / Flag
                </h3>
                <button
                  type="button"
                  onClick={() => setReportClosedVenue(null)}
                  className="text-zinc-500 hover:text-white cursor-pointer"
                  aria-label="Close Report Modal"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="p-5 overflow-y-auto space-y-4 bg-[#0a0a0d] text-left">
                <div className="text-[11px] text-zinc-300 font-mono bg-rose-950/25 border border-rose-500/30 p-3 rounded-lg leading-relaxed">
                  Flagging <strong className="text-white">{reportClosedVenue.name}</strong>. Reports are saved locally as pending review and will sync automatically once community venue flags are enabled.
                </div>
                <div>
                  <label className="block text-[10px] uppercase font-mono text-zinc-400 mb-1">Status Reason</label>
                  <select
                    value={reportClosedReason}
                    onChange={(e) => setReportClosedReason(e.target.value)}
                    className="w-full bg-[#111116] border border-white/[0.08] rounded-lg p-2.5 text-sm font-mono text-white focus:outline-none focus:border-rose-400/60"
                  >
                    <option value="permanently_closed">Permanently Closed</option>
                    <option value="temporarily_closed">Temporarily Closed / Renovating</option>
                    <option value="wrong_address">Moved / Wrong Address</option>
                    <option value="not_live_venue">Not a Live Music Venue</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] uppercase font-mono text-zinc-400 mb-1">Optional Note or Source Link</label>
                  <textarea
                    value={reportClosedNote}
                    onChange={(e) => setReportClosedNote(e.target.value)}
                    rows={3}
                    placeholder="e.g., Announcement post, shuttered date, or replacement room..."
                    className="w-full bg-[#111116] border border-white/[0.08] rounded-lg p-2.5 text-sm text-white focus:outline-none focus:border-rose-400/60 resize-none"
                  />
                </div>
              </div>
              <div className="p-4 border-t border-white/[0.08] bg-[#070709] flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setReportClosedVenue(null)}
                  className="px-4 py-2 rounded-lg border border-white/[0.08] bg-[#111116] hover:bg-white/[0.06] text-zinc-200 font-mono text-xs font-bold uppercase tracking-wider cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleSubmitReportClosed}
                  className="px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-mono text-xs font-bold uppercase tracking-wider cursor-pointer"
                >
                  Queue Closure Report
                </button>
              </div>
            </motion.div>
          </>
        )}

        {/* Claim Venue Ownership Modal */}
        {claimVenueTarget && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setClaimVenueTarget(null)}
              className="fixed inset-0 bg-black/80 backdrop-blur-sm z-50"
            />
            <motion.div
              initial={{ opacity: 0, y: 40, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 20, scale: 0.96 }}
              className="fixed left-4 right-4 top-[12%] bg-[#0a0a0d] border border-[#39ff14]/35 rounded-xl z-50 overflow-hidden shadow-2xl max-h-[85vh] flex flex-col max-w-lg mx-auto"
            >
              <div className="px-5 py-4 border-b border-white/[0.08] flex items-center justify-between bg-[#070709]">
                <h3 className="font-display font-bold text-white flex items-center gap-2 text-sm sm:text-base">
                  <BadgeCheck className="w-4 h-4 text-[#39ff14]" /> Ownership Verification Claim
                </h3>
                <button
                  type="button"
                  onClick={() => setClaimVenueTarget(null)}
                  className="text-zinc-500 hover:text-white cursor-pointer"
                  aria-label="Close Claim Modal"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="p-5 overflow-y-auto space-y-4 bg-[#0a0a0d] text-left">
                <div className="text-[11px] text-zinc-300 font-mono bg-[#39ff14]/10 border border-[#39ff14]/30 p-3 rounded-lg leading-relaxed">
                  Submitting an ownership verification claim for <strong className="text-white">{claimVenueTarget.name}</strong>. While under review, public claiming is marked pending. Saved locally for review until venue claims sync is enabled.
                </div>
                <div>
                  <label className="block text-[10px] uppercase font-mono text-zinc-400 mb-1">Your Role</label>
                  <select
                    value={claimVenueForm.role}
                    onChange={(e) => setClaimVenueForm((p) => ({ ...p, role: e.target.value }))}
                    className="w-full bg-[#111116] border border-white/[0.08] rounded-lg p-2.5 text-sm font-mono text-white focus:outline-none focus:border-[#39ff14]/50"
                  >
                    <option value="Venue Owner / Manager">Venue Owner / Manager</option>
                    <option value="Talent Buyer / Booker">Talent Buyer / Booker</option>
                    <option value="Production Manager">Production Manager</option>
                    <option value="Promoter / Resident">Promoter / Resident</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] uppercase font-mono text-zinc-400 mb-1">Verification Email</label>
                  <input
                    type="email"
                    value={claimVenueForm.contact_email}
                    onChange={(e) => setClaimVenueForm((p) => ({ ...p, contact_email: e.target.value }))}
                    placeholder="booking@venue.com"
                    className="w-full bg-[#111116] border border-white/[0.08] rounded-lg p-2.5 text-sm text-white focus:outline-none focus:border-[#39ff14]/50"
                  />
                </div>
                <div>
                  <label className="block text-[10px] uppercase font-mono text-zinc-400 mb-1">Proof Link (Website, IG Bio, or Domain)</label>
                  <input
                    type="url"
                    value={claimVenueForm.proof_url}
                    onChange={(e) => setClaimVenueForm((p) => ({ ...p, proof_url: e.target.value }))}
                    placeholder="https://instagram.com/yourvenue"
                    className="w-full bg-[#111116] border border-white/[0.08] rounded-lg p-2.5 text-sm text-white focus:outline-none focus:border-[#39ff14]/50"
                  />
                </div>
                <div>
                  <label className="block text-[10px] uppercase font-mono text-zinc-400 mb-1">Notes</label>
                  <textarea
                    value={claimVenueForm.notes}
                    onChange={(e) => setClaimVenueForm((p) => ({ ...p, notes: e.target.value }))}
                    rows={2}
                    placeholder="Optional details to verify booking authority..."
                    className="w-full bg-[#111116] border border-white/[0.08] rounded-lg p-2.5 text-sm text-white focus:outline-none focus:border-[#39ff14]/50 resize-none"
                  />
                </div>
              </div>
              <div className="p-4 border-t border-white/[0.08] bg-[#070709] flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setClaimVenueTarget(null)}
                  className="px-4 py-2 rounded-lg border border-white/[0.08] bg-[#111116] hover:bg-white/[0.06] text-zinc-200 font-mono text-xs font-bold uppercase tracking-wider cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleSubmitClaimVenue}
                  className="px-4 py-2 rounded-lg bg-[#39ff14] hover:bg-[#32e612] text-black font-mono text-xs font-bold uppercase tracking-wider cursor-pointer"
                >
                  Submit Verification Claim
                </button>
              </div>
            </motion.div>
          </>
        )}

        {/* Interaction Drawer: Direct Promoter Pipeline */}
        {selectedPromoter && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 0.6 }}
              exit={{ opacity: 0 }}
              onClick={() => setSelectedPromoter(null)}
              className="fixed inset-0 bg-black/80 backdrop-blur-sm z-40"
            />
            <motion.div
              initial={{ x: '100%' }}
              animate={{ x: 0 }}
              exit={{ x: '100%' }}
              transition={{ type: 'spring', damping: 25, stiffness: 220 }}
              className="fixed right-0 top-0 bottom-0 z-50 h-full w-full max-w-md bg-[#0a0a0d] border-l border-white/[0.08] shadow-2xl flex flex-col"
              onClick={e => e.stopPropagation()}
            >
              {/* Header */}
              <div className="p-5 border-b border-white/[0.08] flex items-center justify-between bg-[#070709] text-left">
                <div className="flex items-center space-x-3.5">
                  <div className="w-11 h-11 rounded-full bg-[#111116] text-zinc-100 border border-[#39ff14]/35 flex items-center justify-center font-bold font-display tracking-wider text-sm select-none relative">
                    {selectedPromoter.avatar}
                    <span className="absolute bottom-0 right-0 w-3 h-3 rounded-full bg-[#39ff14] border-2 border-[#070709]" />
                  </div>
                  <div>
                    <h4 className="text-sm font-black text-white tracking-wide uppercase select-all flex items-center space-x-1.5">
                      <span>{selectedPromoter.name}</span>
                    </h4>
                    <p className="text-[10px] text-[#39ff14] font-mono tracking-widest uppercase mt-0.5 select-text">
                      Promoter @ {selectedPromoter.venue}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedPromoter(null)}
                  className="w-8 h-8 rounded-lg border border-white/[0.08] bg-[#111116] hover:bg-white/[0.06] text-zinc-400 hover:text-white flex items-center justify-center transition-colors cursor-pointer"
                  title="Close Drawer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Contextual Attachment Block */}
              <div className="p-4 bg-[#0a0a0d] border-b border-white/[0.06] text-left">
                <div className="bg-[#0d0d11] border border-white/[0.08] rounded-xl p-3">
                  <span className="text-[9px] font-mono font-black text-zinc-400 uppercase tracking-widest block mb-1">
                    Current Active Unbooked Routing Gaps
                  </span>
                  <div className="space-y-1.5 mt-2">
                    {routingGaps.map((gap, gIdx) => (
                      <div key={`bb-genre-${gIdx}`} className="inline-flex bg-[#111116] text-zinc-200 border border-white/[0.06] px-2.5 py-1 rounded-md text-[10px] font-mono font-bold leading-normal w-full items-center space-x-1.5 select-all">
                        <span className="truncate">{gap}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* Secure Chat Area */}
              <div className="flex-1 overflow-y-auto p-5 space-y-4 bg-[#070709] flex flex-col text-left">
                <div className="text-[10px] text-zinc-500 font-mono text-center select-none uppercase tracking-widest border-b border-white/[0.06] pb-2.5">
                  Direct Native Message Router
                </div>

                <div className="flex-1 space-y-4">
                  {(!chatMessages[selectedPromoter.name] || chatMessages[selectedPromoter.name].length === 0) ? (
                    <div className="text-center text-zinc-500 font-mono text-xs py-16 select-none max-w-xs mx-auto">
                      No transmission history recorded. Initiate immediate pipeline message below to bypass email lag.
                    </div>
                  ) : (
                    chatMessages[selectedPromoter.name].map((msg, mIdx) => (
                      <div
                        key={`bb-chat-msg-${mIdx}`}
                        className={`flex flex-col max-w-[85%] ${
                          msg.sender === 'user' ? 'ml-auto items-end' : 'mr-auto items-start'
                        }`}
                      >
                        <div
                          className={`p-3 rounded-xl text-xs leading-relaxed font-sans ${
                            msg.sender === 'user'
                              ? 'bg-[#39ff14]/15 border border-[#39ff14]/40 text-zinc-100 rounded-tr-none font-medium'
                              : 'bg-[#111116] text-zinc-200 rounded-tl-none border border-white/[0.08]'
                          }`}
                        >
                          {msg.text}
                        </div>
                        <span className="text-[9px] text-zinc-500 font-mono mt-1 select-none tabular-nums">
                          {msg.time} {msg.sender === 'user' && '• Transmitted'}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </div>

              {/* Chat Input Matrix */}
              <div className="p-4 bg-[#070709] border-t border-white/[0.08] flex flex-col gap-2.5 text-left">
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={typedMessage}
                    onChange={e => setTypedMessage(e.target.value)}
                    onKeyDown={e => {
                      if (e.key === 'Enter') handleSendMessage();
                    }}
                    placeholder={`Direct message to ${selectedPromoter.name}...`}
                    className="flex-1 bg-[#111116] border border-white/[0.08] rounded-lg focus:border-[#39ff14]/50 text-sm p-3 text-zinc-100 outline-none placeholder:text-zinc-600 transition-colors"
                  />
                  <button
                    type="button"
                    onClick={handleSendMessage}
                    className="h-11 w-11 bg-[#39ff14] hover:bg-[#32e612] text-black rounded-lg flex items-center justify-center transition-colors cursor-pointer shrink-0 active:scale-95"
                    title="Send Message"
                  >
                    <Send className="w-4 h-4" />
                  </button>
                </div>
                <div className="text-[9px] text-zinc-500 font-mono select-none uppercase text-center tracking-widest">
                  Direct Promoter Channel Ready
                </div>
              </div>
            </motion.div>
          </>
        )}
        {/* MusicBrainz Tour Hub Seeder Modal */}
        {isSeederModalOpen && (
          <>
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => {
                if (!isSeedingActive) setIsSeederModalOpen(false);
              }}
              className="fixed inset-0 bg-black/85 backdrop-blur-md z-50"
            />
            <motion.div
              initial={{ opacity: 0, y: 40, scale: 0.95 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 20, scale: 0.95 }}
              className="fixed left-4 right-4 top-[10%] bottom-[10%] bg-[#0a0a0d] border border-white/[0.08] rounded-2xl z-50 overflow-hidden shadow-2xl flex flex-col max-w-2xl mx-auto"
            >
              {/* Modal Header */}
              <div className="px-6 py-4 border-b border-white/[0.08] flex items-center justify-between bg-[#070709]">
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-lg bg-[#111116] border border-[#39ff14]/35 flex items-center justify-center">
                    <Sparkles className="w-5 h-5 text-[#39ff14]" />
                  </div>
                  <div>
                    <h3 className="font-display font-bold text-white text-base tracking-wide flex items-center gap-2">
                      MusicBrainz Tour Hub Seeder
                    </h3>
                    <p className="text-[11px] text-zinc-400 font-mono">
                      Query open place databases & geocode tour routing coordinates
                    </p>
                  </div>
                </div>
                <button 
                  type="button"
                  onClick={() => setIsSeederModalOpen(false)} 
                  disabled={isSeedingActive}
                  className="text-zinc-500 hover:text-white cursor-pointer disabled:opacity-30 p-1"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Modal Content */}
              <div className="p-6 overflow-y-auto space-y-5 bg-[#0a0a0d] flex-1 text-left">
                {/* Info Protocol Note */}
                <div className="text-xs text-zinc-300 font-mono bg-[#0d0d11] border border-white/[0.08] p-3.5 rounded-xl leading-relaxed">
                  <span className="text-[#39ff14] font-bold uppercase tracking-wider block mb-1">
                    App-Wide Venue Seeding Protocol
                  </span>
                  Harvests verified music venues and recording/rehearsal spaces for selected hubs and persists them directly into the Supabase <code className="text-[#39ff14]">venues</code> table for all users app-wide. Automatically filters out irrelevant noise such as <strong>churches</strong>, <strong>arenas</strong>, and <strong>convention centers</strong>.
                </div>

                {/* Hub Selection Matrix */}
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <label className="text-[11px] uppercase font-mono font-bold text-zinc-200 tracking-wider tabular-nums">
                      Target Tour Hubs ({selectedHubs.length} Selected)
                    </label>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => setSelectedHubs([])}
                        className="text-[10px] font-mono text-zinc-400 hover:text-zinc-200 underline cursor-pointer"
                      >
                        Clear All
                      </button>
                      {availablePresets.length > 0 && (
                        <>
                          <span className="text-zinc-600">|</span>
                          <button
                            type="button"
                            onClick={() => setSelectedHubs([...new Set([...availablePresets.map(h => h.city), ...availableCustomHubs])])}
                            className="text-[10px] font-mono text-[#39ff14] hover:text-[#32e612] underline cursor-pointer"
                          >
                            Select Available
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Selected Hubs Visual Summary Bar */}
                  {selectedHubs.length > 0 ? (
                    <div className="mb-3 p-2.5 bg-[#0d0d11] border border-[#39ff14]/35 rounded-xl flex flex-wrap items-center gap-1.5">
                      <span className="text-[10px] font-mono font-bold text-[#39ff14] uppercase tracking-wider mr-1">
                        Active Queue:
                      </span>
                      {selectedHubs.map(hubCity => (
                        <span
                          key={`selected-pill-${hubCity}`}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#39ff14]/15 border border-[#39ff14]/40 text-zinc-100 text-[11px] font-mono font-bold"
                        >
                          <Check className="w-3 h-3 text-[#39ff14]" />
                          {hubCity}
                          <button
                            type="button"
                            onClick={() => toggleHubSelection(hubCity)}
                            disabled={isSeedingActive}
                            className="hover:text-rose-400 ml-0.5 cursor-pointer text-zinc-400"
                            title={`Deselect ${hubCity}`}
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </span>
                      ))}
                    </div>
                  ) : (
                    <div className="mb-2.5 p-2.5 bg-[#0d0d11] border border-white/[0.08] rounded-lg text-[11px] font-mono text-zinc-400">
                      <span className="text-zinc-200 font-semibold">No hubs selected.</span> Choose from available unseeded regions below or add a custom metro.
                    </div>
                  )}

                  {/* Available Unseeded Presets */}
                  {availablePresets.length > 0 ? (
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                      {availablePresets.map(hub => {
                        const isSelected = selectedHubs.includes(hub.city);
                        return (
                          <button
                            key={`hub-${hub.city}`}
                            type="button"
                            onClick={() => toggleHubSelection(hub.city)}
                            disabled={isSeedingActive}
                            className={`px-3 py-2 rounded-lg border text-xs font-mono font-bold text-left flex items-center justify-between transition-colors cursor-pointer ${
                              isSelected
                                ? 'bg-[#39ff14]/15 border-[#39ff14]/50 text-zinc-100'
                                : 'bg-[#111116] border-white/[0.08] text-zinc-400 hover:border-white/[0.16] hover:text-zinc-200'
                            }`}
                          >
                            <span className="truncate">{hub.label}</span>
                            {isSelected ? (
                              <Check className="w-3.5 h-3.5 text-[#39ff14] shrink-0 ml-1" />
                            ) : (
                              <Square className="w-3 h-3 text-zinc-600 shrink-0 ml-1" />
                            )}
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="p-3 bg-[#0d0d11] border border-white/[0.08] rounded-lg text-xs font-mono text-zinc-400">
                      All default preset tour hubs have been seeded. Add any custom metro or international region below.
                    </div>
                  )}
                </div>

                {/* Custom User-Added Metros / Regions */}
                {availableCustomHubs.length > 0 && (
                  <div className="space-y-2">
                    <label className="text-[11px] uppercase font-mono font-bold text-[#39ff14] tracking-wider flex items-center gap-1.5 tabular-nums">
                      <MapPin className="w-3.5 h-3.5 text-[#39ff14]" />
                      Custom Added Regions ({availableCustomHubs.length})
                    </label>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                      {availableCustomHubs.map(hubCity => {
                        const isSelected = selectedHubs.includes(hubCity);
                        return (
                          <div
                            key={`custom-hub-card-${hubCity}`}
                            className={`px-3 py-2 rounded-lg border text-xs font-mono font-bold flex items-center justify-between transition-colors ${
                              isSelected
                                ? 'bg-[#39ff14]/15 border-[#39ff14]/50 text-zinc-100'
                                : 'bg-[#111116] border-white/[0.08] text-zinc-300'
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => toggleHubSelection(hubCity)}
                              disabled={isSeedingActive}
                              className="flex items-center gap-1.5 truncate flex-1 text-left cursor-pointer"
                            >
                              <MapPin className={`w-3.5 h-3.5 shrink-0 ${isSelected ? 'text-[#39ff14]' : 'text-zinc-500'}`} />
                              <span className="truncate">{hubCity}</span>
                            </button>
                            <div className="flex items-center gap-1.5 shrink-0 ml-1">
                              {isSelected && <Check className="w-3.5 h-3.5 text-[#39ff14] shrink-0" />}
                              <button
                                type="button"
                                onClick={() => handleRemoveCustomHub(hubCity)}
                                disabled={isSeedingActive}
                                className="text-zinc-500 hover:text-rose-400 p-0.5 cursor-pointer transition-colors"
                                title={`Remove custom hub '${hubCity}'`}
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Custom Metro Input */}
                <div>
                  <label className="block text-[11px] uppercase font-mono font-bold text-zinc-300 mb-1.5 tracking-wider flex items-center justify-between">
                    <span>Add Custom Metro / Region</span>
                    <span className="text-[10px] text-zinc-400 font-normal normal-case">Automatically selected upon adding</span>
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={customCityInput}
                      onChange={e => setCustomCityInput(e.target.value)}
                      onKeyDown={e => { if (e.key === 'Enter') handleAddCustomHub(); }}
                      disabled={isSeedingActive}
                      placeholder="e.g. Portland, Minneapolis, Montreal, Leeds..."
                      className="flex-1 bg-[#111116] border border-white/[0.08] rounded-lg px-3.5 py-2.5 text-xs font-mono text-white focus:outline-none focus:border-[#39ff14]/50 placeholder:text-zinc-600"
                    />
                    <button
                      type="button"
                      onClick={handleAddCustomHub}
                      disabled={isSeedingActive || !customCityInput.trim()}
                      className="px-4 py-2.5 bg-[#39ff14] hover:bg-[#32e612] disabled:opacity-40 text-black font-mono font-bold rounded-lg text-xs uppercase tracking-wider transition-colors cursor-pointer"
                    >
                      + Add & Select
                    </button>
                  </div>
                </div>

                {/* Manual Venue Suggestion Notice */}
                <div className="p-3 bg-[#0d0d11] border border-white/[0.08] rounded-xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2.5">
                  <div className="space-y-0.5">
                    <p className="text-xs font-mono font-bold text-zinc-100 flex items-center gap-1.5">
                      <Sparkles className="w-3.5 h-3.5 text-[#39ff14]" />
                      Looking for a specific DIY space or basement venue?
                    </p>
                    <p className="text-[11px] font-mono text-zinc-400">
                      Public seeders only pull registered venues. If a spot is unlisted in a seeded location, enter any known details manually.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setIsSeederModalOpen(false);
                      setIsAddVenueOpen(true);
                    }}
                    className="px-3 py-1.5 bg-[#111116] hover:bg-white/[0.06] border border-white/[0.12] text-zinc-100 rounded-lg text-[11px] font-mono font-bold uppercase transition-colors shrink-0 cursor-pointer"
                  >
                    + Enter Manually
                  </button>
                </div>

                {/* Already Seeded Protected Hubs */}
                {seededHubs.length > 0 && (
                  <div className="pt-2 border-t border-white/[0.08]">
                    <div className="flex items-center justify-between mb-1.5">
                      <label className="text-[10px] uppercase font-mono font-bold text-zinc-400 tracking-wider flex items-center gap-1 tabular-nums">
                        <CheckCircle className="w-3.5 h-3.5 text-[#39ff14]" />
                        Already Seeded & Protected ({seededHubs.length})
                      </label>
                      <span className="text-[9.5px] font-mono text-zinc-500">
                        Locked to preserve curated entries & prevent noise
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {seededHubs.map(hubCity => (
                        <span
                          key={`seeded-hub-${hubCity}`}
                          className="px-2 py-0.5 rounded bg-[#111116] border border-white/[0.08] text-zinc-300 text-[10px] font-mono flex items-center gap-1.5 group"
                        >
                          <span className="w-1.5 h-1.5 rounded-full bg-[#39ff14]"></span>
                          <span>{hubCity}</span>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleOpenDeleteHub(hubCity);
                            }}
                            title={`Delete / Remove hub ${hubCity}`}
                            className="text-zinc-500 hover:text-rose-400 ml-0.5 p-0.5 rounded cursor-pointer transition-colors"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {/* Live Seeding Progress Logs */}
                {seedingLogs.length > 0 && (
                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label className="text-[10px] uppercase font-mono text-zinc-300 font-bold tracking-wider">
                        Live Seeding Progress Logs
                      </label>
                      {isSeedingActive && (
                        <span className="text-[10px] font-mono text-[#39ff14] flex items-center gap-1">
                          <RefreshCw className="w-3 h-3 animate-spin" /> Ingesting...
                        </span>
                      )}
                    </div>
                    
                    {/* Progress Bar */}
                    <div className="w-full bg-[#111116] rounded-full h-1.5 mb-2 overflow-hidden border border-white/[0.08]">
                      <div 
                        className="bg-[#39ff14] h-full transition-all duration-300 rounded-full"
                        style={{ width: `${seedingProgress}%` }}
                      />
                    </div>

                    <div className="bg-[#070709] border border-white/[0.08] rounded-lg p-3 max-h-40 overflow-y-auto font-mono text-[11px] space-y-1 text-zinc-300 select-text">
                      {seedingLogs.map((log, lIdx) => (
                        <div key={`seed-log-${lIdx}`} className="leading-relaxed">
                          {log.includes('[SUCCESS]') || log.includes('⚡') ? (
                            <span className="text-[#39ff14] font-bold">{log}</span>
                          ) : log.includes('[ERROR]') || log.includes('⚠️') ? (
                            <span className="text-rose-400 font-bold">{log}</span>
                          ) : log.includes('[DATABASE]') || log.includes('[SERVER]') ? (
                            <span className="text-zinc-200">{log}</span>
                          ) : (
                            <span className="text-zinc-400">{log}</span>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Modal Footer Actions */}
              <div className="p-5 border-t border-white/[0.08] bg-[#070709] flex items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() => setIsSeederModalOpen(false)}
                  disabled={isSeedingActive}
                  className="px-4 py-3 bg-[#111116] hover:bg-white/[0.06] border border-white/[0.08] disabled:opacity-40 text-zinc-300 rounded-xl text-xs font-mono font-bold uppercase transition-colors cursor-pointer"
                >
                  Close
                </button>
                <button
                  type="button"
                  onClick={handleRunVenueSeeder}
                  disabled={isSeedingActive || selectedHubs.length === 0}
                  className="flex-1 py-3 bg-[#39ff14] hover:bg-[#32e612] disabled:opacity-40 text-black rounded-xl font-bold font-mono tracking-wider uppercase text-xs transition-colors cursor-pointer flex items-center justify-center gap-2"
                >
                  {isSeedingActive ? (
                    <>
                      <RefreshCw className="w-4 h-4 animate-spin" />
                      <span>Seeding {selectedHubs.length} Hubs...</span>
                    </>
                  ) : (
                    <>
                      <Sparkles className="w-4 h-4" />
                      <span>Start Pre-Seeding Tour Hubs</span>
                    </>
                  )}
                </button>
              </div>
            </motion.div>
          </>
        )}

        {/* Edit Place / Venue Details Modal */}
        {isEditVenueOpen && (
          <>
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setIsEditVenueOpen(false)}
              className="fixed inset-0 bg-black/80 backdrop-blur-sm z-50"
            />
            <motion.div
              initial={{ opacity: 0, y: 50, scale: 0.95 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 20, scale: 0.95 }}
              className="fixed left-4 right-4 top-[6%] bg-[#0a0a0d] border border-white/[0.08] rounded-xl z-50 overflow-hidden shadow-2xl max-h-[88vh] flex flex-col max-w-xl mx-auto"
            >
              <div className="px-5 py-4 border-b border-white/[0.08] flex items-center justify-between bg-[#070709]">
                <div className="flex items-center gap-2.5">
                  <div className="p-2 rounded-lg bg-[#111116] border border-[#39ff14]/35 text-[#39ff14]">
                    <Edit2 className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="font-display font-bold text-white text-sm">
                      Edit Place Record
                    </h3>
                    <p className="text-[10px] font-mono text-zinc-400 uppercase tracking-widest">
                      Override & update custom details in your Black Book
                    </p>
                  </div>
                </div>
                <button type="button" onClick={() => setIsEditVenueOpen(false)} className="text-zinc-500 hover:text-white cursor-pointer">
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-5 overflow-y-auto space-y-4 bg-[#0a0a0d] text-left flex-1">
                <div>
                  <label className="block text-[10px] uppercase font-mono text-zinc-400 mb-1">Place Name</label>
                  <input
                    type="text"
                    value={editVenueForm.name}
                    onChange={e => setEditVenueForm(p => ({ ...p, name: e.target.value }))}
                    className="w-full bg-[#111116] border border-white/[0.08] rounded-lg p-2.5 text-sm focus:outline-none focus:border-[#39ff14]/50 text-white font-medium"
                    placeholder="Place name"
                  />
                </div>

                <div>
                  <label className="block text-[10px] uppercase font-mono text-zinc-400 mb-1">Place Category / Type</label>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {[
                      { id: 'venue', label: 'Live Stage', icon: Music, color: 'text-[#39ff14]' },
                      { id: 'studio', label: 'Studio', icon: Mic2, color: 'text-purple-400' },
                      { id: 'rehearsal', label: 'Rehearsal', icon: Building2, color: 'text-sky-400' },
                      { id: 'other', label: 'Other', icon: Globe, color: 'text-zinc-300' }
                    ].map(typeOpt => {
                      const Icon = typeOpt.icon;
                      const isSel = editVenueForm.place_type === typeOpt.id;
                      return (
                        <button
                          key={`edit-pt-${typeOpt.id}`}
                          type="button"
                          onClick={() => setEditVenueForm(p => ({ ...p, place_type: typeOpt.id }))}
                          className={`py-2 px-2.5 rounded-lg border text-xs font-mono font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                            isSel
                              ? 'bg-[#39ff14]/15 border-[#39ff14]/50 text-white'
                              : 'bg-[#111116] border-white/[0.08] text-zinc-400 hover:text-zinc-200'
                          }`}
                        >
                          <Icon className={`w-3.5 h-3.5 ${isSel ? typeOpt.color : 'text-zinc-500'}`} />
                          <span>{typeOpt.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="sm:col-span-1">
                    <label className="block text-[10px] uppercase font-mono text-zinc-400 mb-1">City</label>
                    <input
                      type="text"
                      value={editVenueForm.city}
                      onChange={e => setEditVenueForm(p => ({ ...p, city: e.target.value }))}
                      className="w-full bg-[#111116] border border-white/[0.08] rounded-lg p-2 text-sm focus:outline-none focus:border-[#39ff14]/50 text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] uppercase font-mono text-zinc-400 mb-1">State / Province</label>
                    <input
                      type="text"
                      value={editVenueForm.state}
                      onChange={e => setEditVenueForm(p => ({ ...p, state: e.target.value }))}
                      className="w-full bg-[#111116] border border-white/[0.08] rounded-lg p-2 text-sm focus:outline-none focus:border-[#39ff14]/50 text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] uppercase font-mono text-zinc-400 mb-1">Country</label>
                    <input
                      type="text"
                      value={editVenueForm.country}
                      onChange={e => setEditVenueForm(p => ({ ...p, country: e.target.value }))}
                      className="w-full bg-[#111116] border border-white/[0.08] rounded-lg p-2 text-sm focus:outline-none focus:border-[#39ff14]/50 text-white"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[10px] uppercase font-mono text-zinc-400 mb-1">Address / Street</label>
                  <input
                    type="text"
                    value={editVenueForm.address}
                    onChange={e => setEditVenueForm(p => ({ ...p, address: e.target.value }))}
                    className="w-full bg-[#111116] border border-white/[0.08] rounded-lg p-2 text-sm focus:outline-none focus:border-[#39ff14]/50 text-white font-mono"
                    placeholder="123 Main St"
                  />
                </div>

                <div>
                  <label className="block text-[10px] uppercase font-mono text-zinc-400 mb-1">Website URL <span className="text-zinc-500 lowercase">(optional)</span></label>
                  <input
                    type="url"
                    value={editVenueForm.website}
                    onChange={e => setEditVenueForm(p => ({ ...p, website: e.target.value }))}
                    className="w-full bg-[#111116] border border-white/[0.08] rounded-lg p-2 text-sm focus:outline-none focus:border-[#39ff14]/50 text-white font-mono"
                    placeholder="https://venue.com"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <div className="flex justify-between items-center mb-1">
                      <label className="block text-[10px] uppercase font-mono text-zinc-400">Capacity</label>
                      <span className="text-[10px] font-mono text-zinc-500">Heads</span>
                    </div>
                    <input
                      type="number"
                      value={editVenueForm.capacity}
                      onChange={e => setEditVenueForm(p => ({ ...p, capacity: e.target.value }))}
                      className="w-full bg-[#111116] border border-white/[0.08] rounded-lg p-2 text-sm focus:outline-none focus:border-[#39ff14]/50 text-white font-mono tabular-nums"
                      placeholder="350"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] uppercase font-mono text-zinc-400 mb-1">Contact Email <span className="text-zinc-500 lowercase">(optional)</span></label>
                    <input
                      type="email"
                      value={editVenueForm.email}
                      onChange={e => setEditVenueForm(p => ({ ...p, email: e.target.value }))}
                      className="w-full bg-[#111116] border border-white/[0.08] rounded-lg p-2 text-sm focus:outline-none focus:border-[#39ff14]/50 text-white"
                      placeholder="booking@venue.com"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[10px] uppercase font-mono text-zinc-400 mb-1">Talent Buyer / Manager Name</label>
                    <input
                      type="text"
                      value={editVenueForm.buyers}
                      onChange={e => setEditVenueForm(p => ({ ...p, buyers: e.target.value }))}
                      className="w-full bg-[#111116] border border-white/[0.08] rounded-lg p-2 text-sm focus:outline-none focus:border-[#39ff14]/50 text-white"
                      placeholder="Talent Coordinator"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] uppercase font-mono text-zinc-400 mb-1">Phone Number</label>
                    <input
                      type="tel"
                      value={editVenueForm.phone}
                      onChange={e => setEditVenueForm(p => ({ ...p, phone: e.target.value }))}
                      className="w-full bg-[#111116] border border-white/[0.08] rounded-lg p-2 text-sm focus:outline-none focus:border-[#39ff14]/50 text-white font-mono tabular-nums"
                      placeholder="+1 (555) 010-2000"
                    />
                  </div>
                </div>

                {/* Genre Fit %, Coordinates, and Standby Window */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[10px] uppercase font-mono text-zinc-400 mb-1">
                      Genre Fit (%)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={editVenueForm.genreFit}
                      onChange={e => setEditVenueForm(p => ({ ...p, genreFit: Number(e.target.value) }))}
                      className="w-full bg-[#111116] border border-white/[0.08] rounded-lg p-2 text-sm focus:outline-none focus:border-[#39ff14]/50 text-white font-mono tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] uppercase font-mono text-zinc-400 mb-1">
                      Latitude
                    </label>
                    <input
                      type="number"
                      step="any"
                      value={editVenueForm.lat}
                      onChange={e => setEditVenueForm(p => ({ ...p, lat: e.target.value }))}
                      className="w-full bg-[#111116] border border-white/[0.08] rounded-lg p-2 text-sm focus:outline-none focus:border-[#39ff14]/50 text-white font-mono tabular-nums"
                      placeholder="41.8781"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] uppercase font-mono text-zinc-400 mb-1">
                      Longitude
                    </label>
                    <input
                      type="number"
                      step="any"
                      value={editVenueForm.lng}
                      onChange={e => setEditVenueForm(p => ({ ...p, lng: e.target.value }))}
                      className="w-full bg-[#111116] border border-white/[0.08] rounded-lg p-2 text-sm focus:outline-none focus:border-[#39ff14]/50 text-white font-mono tabular-nums"
                      placeholder="-87.6298"
                    />
                  </div>
                </div>

                <div className="bg-[#0d0d11] p-3 rounded-lg border border-white/[0.08] space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] uppercase font-mono text-[#39ff14] font-bold">
                      Open / Stand By Availability
                    </span>
                    <button
                      type="button"
                      onClick={() => setEditVenueForm(p => ({ ...p, is_standby_open: !p.is_standby_open }))}
                      className={`px-3 py-1 rounded text-[10px] font-mono font-bold uppercase border cursor-pointer transition-colors ${
                        editVenueForm.is_standby_open
                          ? 'bg-[#39ff14]/15 border-[#39ff14]/50 text-[#39ff14]'
                          : 'bg-[#111116] border-white/[0.08] text-zinc-400'
                      }`}
                    >
                      {editVenueForm.is_standby_open ? 'OPEN / STAND BY ON' : 'OFF'}
                    </button>
                  </div>
                  {editVenueForm.is_standby_open && (
                    <input
                      type="text"
                      value={editVenueForm.standby_notes}
                      onChange={e => setEditVenueForm(p => ({ ...p, standby_notes: e.target.value }))}
                      placeholder="Standby hold dates or fill-in slot notes..."
                      className="w-full bg-[#111116] border border-white/[0.08] rounded-lg p-2 text-xs text-zinc-200 font-mono focus:outline-none focus:border-[#39ff14]/50"
                    />
                  )}
                </div>

                {/* Rating Sliders */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-[#0d0d11] p-3 rounded-lg border border-white/[0.08]">
                  <div>
                    <label className="block text-[10px] uppercase font-mono text-amber-400 mb-1 tabular-nums">
                      Payout Rating: {editVenueForm.payoutRating} / 5
                    </label>
                    <div className="flex gap-1">
                      {[1, 2, 3, 4, 5].map(val => (
                        <button
                          key={`ep-payout-${val}`}
                          type="button"
                          onClick={() => setEditVenueForm(p => ({ ...p, payoutRating: val }))}
                          className={`flex-1 h-7 rounded text-xs font-mono font-bold tabular-nums cursor-pointer transition-colors ${
                            editVenueForm.payoutRating >= val
                              ? 'bg-amber-500 text-black font-black'
                              : 'bg-[#111116] text-zinc-500 border border-white/[0.08]'
                          }`}
                        >
                          {val}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div>
                    <label className="block text-[10px] uppercase font-mono text-amber-400 mb-1 tabular-nums">
                      Load-in Rating: {editVenueForm.loadInRating} / 5
                    </label>
                    <div className="flex gap-1">
                      {[1, 2, 3, 4, 5].map(val => (
                        <button
                          key={`ep-loadin-${val}`}
                          type="button"
                          onClick={() => setEditVenueForm(p => ({ ...p, loadInRating: val }))}
                          className={`flex-1 h-7 rounded text-xs font-mono font-bold tabular-nums cursor-pointer transition-colors ${
                            editVenueForm.loadInRating >= val
                              ? 'bg-amber-500 text-black font-black'
                              : 'bg-[#111116] text-zinc-500 border border-white/[0.08]'
                          }`}
                        >
                          {val}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div>
                  <label className="block text-[10px] uppercase font-mono text-zinc-400 mb-1">Intel & Production Notes</label>
                  <textarea
                    rows={3}
                    value={editVenueForm.notes}
                    onChange={e => setEditVenueForm(p => ({ ...p, notes: e.target.value }))}
                    className="w-full bg-[#111116] border border-white/[0.08] rounded-lg p-2.5 text-xs text-white resize-none font-mono focus:outline-none focus:border-[#39ff14]/50"
                    placeholder="Enter gear specs, load-in quirks, parking information..."
                  />
                </div>
              </div>

              <div className="p-4 border-t border-white/[0.08] bg-[#070709] flex items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() => setIsEditVenueOpen(false)}
                  className="px-4 py-2.5 bg-[#111116] hover:bg-white/[0.06] border border-white/[0.08] text-zinc-300 rounded-lg text-xs font-mono font-bold uppercase transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleSaveEditVenue}
                  className="flex-1 py-2.5 bg-[#39ff14] hover:bg-[#32e612] text-black rounded-lg text-xs font-mono font-bold tracking-wider uppercase transition-colors flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Save className="w-4 h-4" />
                  <span>Save Changes</span>
                </button>
              </div>
            </motion.div>
          </>
        )}

        {/* Audit & Purge Defunct Listings Modal */}
        {isAuditModalOpen && (
          <>
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setIsAuditModalOpen(false)}
              className="fixed inset-0 bg-black/80 backdrop-blur-sm z-50"
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 20 }}
              className="fixed left-4 right-4 top-1/2 -translate-y-1/2 bg-[#0a0a0d] border border-rose-500/35 rounded-2xl z-50 overflow-hidden shadow-2xl max-w-2xl mx-auto max-h-[88vh] flex flex-col"
            >
              {/* Header */}
              <div className="p-5 border-b border-white/[0.08] bg-[#070709] flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-rose-950/50 border border-rose-500/35 text-rose-400 flex items-center justify-center shrink-0">
                    <ShieldAlert className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="font-display font-bold text-white text-base tracking-wide flex items-center gap-2">
                      <span>Directory Health Audit</span>
                      <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-rose-950/60 border border-rose-500/35 text-rose-300">
                        Defunct Cleaner
                      </span>
                    </h3>
                    <p className="text-xs font-mono text-zinc-400 mt-0.5">
                      Batch inspect and purge closed, defunct, or demolished venues
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setIsAuditModalOpen(false)}
                  className="p-1.5 rounded-lg bg-[#111116] border border-white/[0.08] text-zinc-400 hover:text-white transition-colors cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Body */}
              <div className="p-5 space-y-4 overflow-y-auto flex-1 custom-scrollbar bg-[#0a0a0d]">
                {/* Custom Search & Keyword Scanner */}
                <div className="bg-[#0d0d11] p-3 rounded-xl border border-white/[0.08] space-y-2">
                  <label className="block text-[10px] uppercase font-mono font-bold text-zinc-400">
                    Custom Defunct / Keyword Scanner
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={auditCustomTerm}
                      onChange={e => setAuditCustomTerm(e.target.value)}
                      onKeyDown={e => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleAddCustomAuditScan();
                        }
                      }}
                      placeholder="Search closed venue name, city, or keyword (e.g. 'Al\'s Bar' or 'closed')..."
                      className="flex-1 bg-[#111116] border border-white/[0.08] rounded-lg px-3 py-2 text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-rose-500/50 font-mono"
                    />
                    <button
                      type="button"
                      onClick={handleAddCustomAuditScan}
                      className="px-3.5 py-2 bg-rose-950/60 hover:bg-rose-900/60 border border-rose-500/35 text-rose-300 rounded-lg text-xs font-mono font-bold tracking-wider uppercase transition-colors cursor-pointer shrink-0 flex items-center gap-1.5"
                    >
                      <Search className="w-3.5 h-3.5" />
                      <span>Scan</span>
                    </button>
                  </div>
                </div>

                {/* Filter in Audit Results */}
                {auditFlaggedPlaces.length > 0 && (
                  <div className="flex items-center justify-between gap-3 pt-1">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          const filtered = auditFlaggedPlaces.filter(p => 
                            p.venue.name.toLowerCase().includes(auditSearch.toLowerCase()) ||
                            p.venue.city.toLowerCase().includes(auditSearch.toLowerCase())
                          );
                          handleToggleSelectAllAudit(filtered);
                        }}
                        className="text-xs font-mono font-bold text-rose-400 hover:text-rose-300 flex items-center gap-1.5 cursor-pointer bg-rose-950/30 px-2.5 py-1 rounded border border-rose-500/25"
                      >
                        {auditFlaggedPlaces.length > 0 && selectedAuditIds.size === auditFlaggedPlaces.length ? (
                          <>
                            <CheckSquare className="w-3.5 h-3.5" />
                            <span>Deselect All</span>
                          </>
                        ) : (
                          <>
                            <Square className="w-3.5 h-3.5" />
                            <span>Select All</span>
                          </>
                        )}
                      </button>
                      <span className="text-xs font-mono text-zinc-400 tabular-nums">
                        <strong className="text-white">{selectedAuditIds.size}</strong> of {auditFlaggedPlaces.length} selected for purge
                      </span>
                    </div>

                    <input
                      type="text"
                      value={auditSearch}
                      onChange={e => setAuditSearch(e.target.value)}
                      placeholder="Filter audit list..."
                      className="bg-[#111116] border border-white/[0.08] rounded-lg px-2.5 py-1 text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-rose-500/40 w-44 font-mono"
                    />
                  </div>
                )}

                {/* Flagged Places List */}
                {auditFlaggedPlaces.length === 0 ? (
                  <div className="p-8 text-center bg-[#0d0d11] rounded-xl border border-white/[0.08] space-y-2">
                    <CheckCircle className="w-10 h-10 text-[#39ff14] mx-auto opacity-85" />
                    <div className="text-sm font-bold text-white">Your Directory Is Clean</div>
                    <p className="text-xs font-mono text-zinc-400 max-w-md mx-auto">
                      No automated defunct or permanently closed venue patterns detected in your active listings. Use the custom scanner above to flag specific spots if needed.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-2 max-h-[340px] overflow-y-auto pr-1">
                    {auditFlaggedPlaces
                      .filter(p => 
                        p.venue.name.toLowerCase().includes(auditSearch.toLowerCase()) ||
                        p.venue.city.toLowerCase().includes(auditSearch.toLowerCase())
                      )
                      .map(({ venue, reason }) => {
                        const isSelected = selectedAuditIds.has(venue.id);
                        return (
                          <div
                            key={`audit-v-${venue.id}`}
                            onClick={() => handleToggleAuditSelect(venue.id)}
                            className={`p-3 rounded-xl border transition-colors cursor-pointer flex items-start justify-between gap-3 ${
                              isSelected
                                ? 'bg-rose-950/30 border-rose-500/45 text-white'
                                : 'bg-[#0d0d11] border-white/[0.08] text-zinc-400 hover:border-white/[0.16]'
                            }`}
                          >
                            <div className="flex items-start gap-3 min-w-0">
                              <div className="pt-0.5">
                                {isSelected ? (
                                  <CheckSquare className="w-4 h-4 text-rose-400 shrink-0" />
                                ) : (
                                  <Square className="w-4 h-4 text-zinc-600 shrink-0" />
                                )}
                              </div>
                              <div className="min-w-0">
                                <div className="font-bold text-sm text-white truncate flex items-center gap-2">
                                  <span>{venue.name}</span>
                                  <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-rose-950/70 border border-rose-500/35 text-rose-200">
                                    {reason}
                                  </span>
                                </div>
                                <div className="text-xs font-mono text-zinc-400 mt-0.5 truncate tabular-nums">
                                  {venue.city}{venue.state ? `, ${venue.state}` : ''} • Cap: {venue.capacity || 'N/A'} {venue.address ? `• ${venue.address}` : ''}
                                </div>
                              </div>
                            </div>

                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleOpenDeleteVenue(venue.id, venue.name, venue);
                              }}
                              className="p-1.5 rounded text-zinc-500 hover:text-rose-400 hover:bg-rose-950/40 transition-colors cursor-pointer"
                              title="Inspect / Single Delete"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        );
                      })}
                  </div>
                )}
              </div>

              {/* Footer */}
              <div className="p-4 border-t border-white/[0.08] bg-[#070709] flex items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() => setIsAuditModalOpen(false)}
                  className="px-4 py-2.5 bg-[#111116] hover:bg-white/[0.06] border border-white/[0.08] text-zinc-300 rounded-xl text-xs font-mono font-bold uppercase transition-colors cursor-pointer"
                >
                  Close
                </button>
                <button
                  type="button"
                  disabled={selectedAuditIds.size === 0 || isPurging}
                  onClick={handlePurgeSelectedDefunct}
                  className="flex-1 py-2.5 bg-rose-600 hover:bg-rose-500 disabled:opacity-40 disabled:cursor-not-allowed text-white rounded-xl text-xs font-mono font-bold tracking-wider uppercase transition-colors flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                  <span className="tabular-nums">
                    {isPurging
                      ? 'Purging Records...'
                      : `Purge Selected (${selectedAuditIds.size}) Listings`}
                  </span>
                </button>
              </div>
            </motion.div>
          </>
        )}

        {/* Delete Confirmation Modal */}
        {isDeleteConfirmOpen && venueToDelete && (
          <>
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setIsDeleteConfirmOpen(false)}
              className="fixed inset-0 bg-black/80 backdrop-blur-sm z-50"
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.92, y: 30 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.92, y: 20 }}
              className="fixed left-4 right-4 top-1/2 -translate-y-1/2 bg-[#0a0a0d] border border-rose-500/35 rounded-2xl z-50 overflow-hidden shadow-2xl max-w-md mx-auto"
            >
              <div className="p-6 text-left space-y-4">
                <div className="flex items-center gap-3">
                  <div className="w-12 h-12 rounded-xl bg-rose-950/50 border border-rose-500/35 text-rose-400 flex items-center justify-center shrink-0">
                    <Trash2 className="w-6 h-6" />
                  </div>
                  <div>
                    <h3 className="font-display font-bold text-white text-base">
                      Remove from Black Book?
                    </h3>
                    <p className="text-xs font-mono text-zinc-400 mt-0.5">
                      Exclude from directory & routing engine
                    </p>
                  </div>
                </div>

                <div className="bg-[#0d0d11] border border-white/[0.08] p-3.5 rounded-xl text-left space-y-1">
                  <div className="text-white font-bold text-sm">{venueToDelete.name}</div>
                  <div className="text-xs font-mono text-zinc-400 tabular-nums">
                    {venueToDelete.city}{venueToDelete.state ? `, ${venueToDelete.state}` : ''} • Cap: {venueToDelete.capacity || 'N/A'}
                  </div>
                  <div className="text-[10px] font-mono text-zinc-500 pt-1">
                    Source: {venueToDelete.source || 'Local Database'}
                  </div>
                </div>

                <p className="text-xs text-zinc-400 leading-relaxed">
                  This place will be permanently hidden from your Nexus Core database and will not appear in tour optimization suggestions.
                </p>
              </div>

              <div className="p-4 border-t border-white/[0.08] bg-[#070709] flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setIsDeleteConfirmOpen(false)}
                  className="flex-1 py-3 bg-[#111116] hover:bg-white/[0.06] border border-white/[0.08] text-zinc-300 rounded-xl text-xs font-mono font-bold uppercase transition-colors cursor-pointer"
                >
                  Keep Place
                </button>
                <button
                  type="button"
                  onClick={handleConfirmDelete}
                  className="flex-1 py-3 bg-rose-600 hover:bg-rose-500 text-white rounded-xl text-xs font-mono font-bold uppercase tracking-wider transition-colors flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                  <span>Delete Place</span>
                </button>
              </div>
            </motion.div>
          </>
        )}

        {/* Delete Hub Confirmation Modal */}
        {isDeleteHubModalOpen && hubToDelete && (
          <>
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => {
                setIsDeleteHubModalOpen(false);
                setHubToDelete(null);
              }}
              className="fixed inset-0 bg-black/80 backdrop-blur-sm z-50"
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 20 }}
              className="fixed left-4 right-4 top-1/2 -translate-y-1/2 bg-[#0a0a0d] border border-rose-500/35 rounded-2xl z-50 overflow-hidden shadow-2xl max-w-md mx-auto"
            >
              <div className="p-5 border-b border-white/[0.08] bg-[#070709] flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-rose-950/50 border border-rose-500/40 text-rose-400 flex items-center justify-center shrink-0">
                    <Trash2 className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="font-display font-bold text-white text-base tracking-wide">
                      Delete Hub City
                    </h3>
                    <p className="text-xs font-mono text-zinc-400 mt-0.5">
                      Remove <span className="text-rose-400 font-bold">{hubToDelete.city}</span> from Black Book
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setIsDeleteHubModalOpen(false);
                    setHubToDelete(null);
                  }}
                  className="p-1.5 rounded-lg bg-[#111116] border border-white/[0.08] text-zinc-400 hover:text-white transition-colors cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-5 space-y-4 text-left bg-[#0a0a0d]">
                <div className="p-3.5 rounded-xl bg-[#0d0d11] border border-white/[0.08] space-y-2">
                  <div className="flex items-center justify-between text-xs font-mono">
                    <span className="text-zinc-400">Target Hub City:</span>
                    <span className="text-white font-bold">{hubToDelete.city}</span>
                  </div>
                  <div className="flex items-center justify-between text-xs font-mono">
                    <span className="text-zinc-400">Places in this Hub:</span>
                    <span className="text-[#39ff14] font-bold tabular-nums">{hubToDelete.placesCount} places</span>
                  </div>
                </div>

                <label className="flex items-start gap-3 p-3 rounded-xl bg-rose-950/20 border border-rose-500/30 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={hubToDelete.deletePlaces}
                    onChange={(e) => setHubToDelete(prev => prev ? { ...prev, deletePlaces: e.target.checked } : null)}
                    className="mt-0.5 rounded border-white/[0.14] text-rose-500 focus:ring-rose-500/30 accent-rose-500"
                  />
                  <div className="space-y-0.5 text-left">
                    <p className="text-xs font-mono font-bold text-rose-200 tabular-nums">
                      Move all {hubToDelete.placesCount} places in {hubToDelete.city} to Trash
                    </p>
                    <p className="text-[11px] font-mono text-zinc-400">
                      Venues, studios, and rehearsals in {hubToDelete.city} will be archived to Trash and can be restored at any time.
                    </p>
                  </div>
                </label>

                <p className="text-[11px] font-mono text-zinc-500 text-left">
                  {hubToDelete.deletePlaces
                    ? `Deleting will unseed "${hubToDelete.city}" and purge its places from active filters.`
                    : `Unchecking will only remove the hub badge; places in "${hubToDelete.city}" will remain in the database.`}
                </p>
              </div>

              <div className="p-4 border-t border-white/[0.08] bg-[#070709] flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setIsDeleteHubModalOpen(false);
                    setHubToDelete(null);
                  }}
                  className="flex-1 py-2.5 bg-[#111116] hover:bg-white/[0.06] border border-white/[0.08] text-zinc-300 rounded-xl text-xs font-mono font-bold uppercase transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleConfirmDeleteHub}
                  className="flex-1 py-2.5 bg-rose-600 hover:bg-rose-500 text-white rounded-xl text-xs font-mono font-bold uppercase tracking-wider transition-colors flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                  <span>Delete Hub</span>
                </button>
              </div>
            </motion.div>
          </>
        )}
        {/* Restore Trash Archive Modal */}
        {isRestoreModalOpen && (
          <>
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setIsRestoreModalOpen(false)}
              className="fixed inset-0 bg-black/80 backdrop-blur-sm z-50"
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 20 }}
              className="fixed left-4 right-4 top-1/2 -translate-y-1/2 bg-[#0a0a0d] border border-white/[0.08] rounded-2xl z-50 overflow-hidden shadow-2xl max-w-2xl mx-auto max-h-[85vh] flex flex-col"
            >
              {/* Header */}
              <div className="p-5 border-b border-white/[0.08] bg-[#070709] flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-[#111116] border border-white/[0.08] text-zinc-300 flex items-center justify-center shrink-0">
                    <RotateCcw className="w-5 h-5 text-[#39ff14]" />
                  </div>
                  <div>
                    <h3 className="font-display font-bold text-white text-base tracking-wide flex items-center gap-2">
                      <span>Deleted Places Archive</span>
                      <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-[#111116] border border-white/[0.08] text-zinc-300 tabular-nums">
                        {deletedVenuesArchive.length} in trash
                      </span>
                    </h3>
                    <p className="text-xs font-mono text-zinc-400 mt-0.5">
                      Restore removed or purged venues back into the active directory
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setIsRestoreModalOpen(false)}
                  className="p-1.5 rounded-lg bg-[#111116] border border-white/[0.08] text-zinc-400 hover:text-white transition-colors cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Body */}
              <div className="p-5 space-y-3 overflow-y-auto flex-1 custom-scrollbar bg-[#0a0a0d]">
                {deletedVenuesArchive.length === 0 ? (
                  <div className="py-12 text-center space-y-2 border border-dashed border-white/[0.1] rounded-xl bg-[#0d0d11]">
                    <Trash2 className="w-8 h-8 text-zinc-600 mx-auto" />
                    <p className="text-sm font-mono text-zinc-300 font-bold">Trash is empty</p>
                    <p className="text-xs font-mono text-zinc-500">No deleted or purged venues in the trash archive.</p>
                  </div>
                ) : (
                  <div className="space-y-2">
                    {deletedVenuesArchive.map((v, idx) => (
                      <div
                        key={`archived-v-${v.id || idx}`}
                        className="p-3.5 rounded-xl border border-white/[0.08] bg-[#0d0d11] hover:border-white/[0.14] transition-colors flex items-center justify-between gap-3 text-left"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="font-bold text-white text-sm truncate">{v.name}</span>
                            <span className="text-[9px] font-mono uppercase px-1.5 py-0.5 rounded bg-[#111116] border border-white/[0.08] text-zinc-400 shrink-0">
                              {v.place_type || 'venue'}
                            </span>
                          </div>
                          <div className="text-xs font-mono text-zinc-400 truncate mt-0.5 tabular-nums">
                            {v.city}{v.state ? `, ${v.state}` : ''}{v.country ? ` (${v.country})` : ''} • Cap: {v.capacity || 'N/A'}
                          </div>
                          {v.address && (
                            <div className="text-[10px] font-mono text-zinc-500 truncate mt-0.5">
                              {v.address}
                            </div>
                          )}
                        </div>

                        <button
                          type="button"
                          onClick={() => handleRestoreVenue(v)}
                          className="px-3 py-1.5 bg-[#39ff14]/15 hover:bg-[#39ff14]/25 border border-[#39ff14]/45 text-[#39ff14] rounded-lg text-xs font-mono font-bold tracking-wider uppercase transition-colors shrink-0 flex items-center gap-1.5 cursor-pointer"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>Restore</span>
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Footer */}
              <div className="p-4 border-t border-white/[0.08] bg-[#070709] flex items-center justify-between gap-3">
                {deletedVenuesArchive.length > 0 && (
                  <button
                    type="button"
                    onClick={handleClearTrashArchive}
                    className="px-3 py-2 bg-rose-950/40 hover:bg-rose-900/40 border border-rose-500/35 text-rose-400 rounded-xl text-xs font-mono font-bold uppercase transition-colors cursor-pointer flex items-center gap-1.5"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Clear Trash</span>
                  </button>
                )}
                <div className="flex-1" />
                <button
                  type="button"
                  onClick={() => setIsRestoreModalOpen(false)}
                  className="px-5 py-2 bg-[#111116] hover:bg-white/[0.06] border border-white/[0.08] text-white rounded-xl text-xs font-mono font-bold uppercase transition-colors cursor-pointer"
                >
                  Close
                </button>
              </div>
            </motion.div>
          </>
        )}

        {/* Rent Room / Hold Inquiry Modal */}
        {rentRoomVenue && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setRentRoomVenue(null)}
              className="fixed inset-0 bg-black/80 backdrop-blur-sm z-50"
            />
            <motion.div
              initial={{ opacity: 0, y: 40, scale: 0.95 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 20, scale: 0.95 }}
              className="fixed left-4 right-4 top-1/2 -translate-y-1/2 bg-[#0a0a0d] border border-white/[0.08] rounded-xl z-50 overflow-hidden shadow-2xl max-h-[88vh] flex flex-col max-w-lg mx-auto"
            >
              <div className="px-5 py-4 border-b border-white/[0.08] flex items-center justify-between bg-[#070709]">
                <div>
                  <h3 className="font-display font-bold text-zinc-100 flex items-center gap-2">
                    <KeyRound className="w-4 h-4 text-[#39ff14]" /> Room Hold & Rental Inquiry
                  </h3>
                  <p className="text-[10px] font-mono text-zinc-400 mt-0.5 tabular-nums">
                    {rentRoomVenue.name} • {rentRoomVenue.capacity ? `${rentRoomVenue.capacity} CAP` : 'Full Room'} •{' '}
                    {rentRoomVenue.talent_buyer || rentRoomVenue.buyers || 'Venue Mgmt'}
                  </p>
                </div>
                <button type="button" onClick={() => setRentRoomVenue(null)} className="text-zinc-500 hover:text-white cursor-pointer">
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-5 overflow-y-auto space-y-3.5 text-left bg-[#0a0a0d]">
                <div className="bg-[#0d0d11] border border-white/[0.08] rounded-lg p-2.5 text-[11px] font-mono text-zinc-300 flex flex-wrap items-center justify-between gap-2">
                  <span>Contact: {rentRoomVenue.talent_buyer || rentRoomVenue.buyers || 'Booking Dept.'}</span>
                  <span className="text-[#39ff14] select-all">{rentRoomVenue.booking_email || rentRoomVenue.email || 'Direct pipeline'}</span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div>
                    <label className="block text-[10px] uppercase font-mono text-zinc-400 mb-1">Target Date</label>
                    <input
                      type="date"
                      value={rentRoomForm.date}
                      onChange={(e) => setRentRoomForm((p) => ({ ...p, date: e.target.value }))}
                      className="w-full bg-[#111116] border border-white/[0.08] rounded-lg p-2 text-xs font-mono text-zinc-200 focus:outline-none focus:border-[#39ff14]/50"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] uppercase font-mono text-zinc-400 mb-1">Hold Type</label>
                    <select
                      value={rentRoomForm.holdType}
                      onChange={(e) => setRentRoomForm((p) => ({ ...p, holdType: e.target.value }))}
                      className="w-full bg-[#111116] border border-white/[0.08] rounded-lg p-2 text-xs font-mono text-zinc-200 focus:outline-none focus:border-[#39ff14]/50"
                    >
                      <option value="First Hold">First Hold</option>
                      <option value="Full Room Rental">Full Room Rental</option>
                      <option value="Door Split Co-Pro">Door Split Co-Pro</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[10px] uppercase font-mono text-zinc-400 mb-1">Budget ($)</label>
                    <input
                      type="number"
                      min={0}
                      placeholder="1200"
                      value={rentRoomForm.rentalBudget}
                      onChange={(e) => setRentRoomForm((p) => ({ ...p, rentalBudget: e.target.value }))}
                      className="w-full bg-[#111116] border border-white/[0.08] rounded-lg p-2 text-xs font-mono text-zinc-200 tabular-nums focus:outline-none focus:border-[#39ff14]/50"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[10px] uppercase font-mono text-zinc-400 mb-1">Inquiry Message</label>
                  <textarea
                    rows={5}
                    value={rentRoomForm.message}
                    onChange={(e) => setRentRoomForm((p) => ({ ...p, message: e.target.value }))}
                    className="w-full bg-[#111116] border border-white/[0.08] rounded-lg p-2.5 text-xs font-mono text-zinc-200 resize-none focus:outline-none focus:border-[#39ff14]/50"
                  />
                </div>
              </div>

              <div className="p-4 border-t border-white/[0.08] bg-[#070709] flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setRentRoomVenue(null)}
                  className="px-4 py-2.5 bg-[#111116] hover:bg-white/[0.06] text-zinc-400 border border-white/[0.08] rounded-lg text-xs font-mono font-bold uppercase cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={isSubmittingRentRoom}
                  onClick={handleSubmitRentRoomInquiry}
                  className="flex-1 py-2.5 bg-[#39ff14] hover:bg-[#32e612] text-black rounded-lg text-xs font-mono font-bold uppercase tracking-wider cursor-pointer disabled:opacity-50 transition-colors"
                >
                  {isSubmittingRentRoom ? 'Sending...' : 'Send Room Hold Inquiry'}
                </button>
              </div>
            </motion.div>
          </>
        )}

        {/* Crew Roster (Tech / Stagehand) Modal */}
        {crewRosterVenue && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setCrewRosterVenue(null)}
              className="fixed inset-0 bg-black/80 backdrop-blur-sm z-50"
            />
            <motion.div
              initial={{ opacity: 0, y: 40, scale: 0.95 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 20, scale: 0.95 }}
              className="fixed left-4 right-4 top-1/2 -translate-y-1/2 bg-[#0a0a0d] border border-white/[0.08] rounded-xl z-50 overflow-hidden shadow-2xl max-h-[88vh] flex flex-col max-w-xl mx-auto"
            >
              <div className="px-5 py-4 border-b border-white/[0.08] flex items-center justify-between bg-[#070709]">
                <div>
                  <h3 className="font-display font-bold text-zinc-100 flex items-center gap-2">
                    <Wrench className="w-4 h-4 text-amber-400" /> House & Local Crew Roster
                  </h3>
                  <p className="text-[10px] font-mono text-zinc-400 mt-0.5">
                    {crewRosterVenue.name} • {crewRosterVenue.city}
                  </p>
                </div>
                <button type="button" onClick={() => setCrewRosterVenue(null)} className="text-zinc-500 hover:text-white cursor-pointer">
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-5 overflow-y-auto space-y-4 text-left flex-1 bg-[#0a0a0d]">
                {/* Roster list */}
                <div className="space-y-2">
                  <div className="text-[10px] font-mono uppercase tracking-wider text-zinc-400 tabular-nums">
                    Registered Techs & Stagehands ({crewRosterMembers.length})
                  </div>
                  {loadingCrewRoster ? (
                    <div className="py-6 text-center text-xs font-mono text-zinc-500">Loading house crew...</div>
                  ) : crewRosterMembers.length === 0 ? (
                    <div className="p-4 rounded-lg bg-[#0d0d11] border border-white/[0.08] text-xs font-mono text-zinc-400">
                      No house crew logged for this room yet. Log your sound, lighting, or stagehand availability below.
                    </div>
                  ) : (
                    <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                      {crewRosterMembers.map((member) => (
                        <div
                          key={member.id}
                          className="p-3 rounded-lg bg-[#0d0d11] border border-white/[0.08] flex items-start justify-between gap-3"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-bold text-xs text-zinc-100">{member.crew_name}</span>
                              <span className="px-1.5 py-0.5 rounded bg-[#111116] border border-white/[0.08] text-zinc-300 text-[9px] font-mono uppercase">
                                {member.role}
                              </span>
                            </div>
                            <div className="text-[11px] font-mono text-zinc-400 mt-1 flex flex-wrap gap-x-3">
                              {member.email && <span className="select-all">{member.email}</span>}
                              {member.phone && <span className="select-all tabular-nums">{member.phone}</span>}
                            </div>
                            {member.availability_notes && (
                              <p className="text-[11px] font-mono text-zinc-300 mt-1">{member.availability_notes}</p>
                            )}
                          </div>
                          {member.day_rate != null && (
                            <span className="text-xs font-mono font-bold text-[#39ff14] tabular-nums shrink-0">
                              ${member.day_rate}/day
                            </span>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Add availability form */}
                <div className="p-3.5 rounded-xl bg-[#0d0d11] border border-white/[0.08] space-y-2.5">
                  <div className="text-[10px] font-mono uppercase tracking-wider text-amber-400 font-bold">
                    Log Crew / Tech Availability
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <input
                      type="text"
                      placeholder="Tech / Stagehand Name *"
                      value={crewRosterForm.crew_name}
                      onChange={(e) => setCrewRosterForm((p) => ({ ...p, crew_name: e.target.value }))}
                      className="bg-[#111116] border border-white/[0.08] rounded-lg p-2 text-xs text-zinc-100 focus:outline-none focus:border-[#39ff14]/50"
                    />
                    <select
                      value={crewRosterForm.role}
                      onChange={(e) => setCrewRosterForm((p) => ({ ...p, role: e.target.value }))}
                      className="bg-[#111116] border border-white/[0.08] rounded-lg p-2 text-xs font-mono text-zinc-200 focus:outline-none focus:border-[#39ff14]/50"
                    >
                      <option value="FOH Engineer">FOH Engineer</option>
                      <option value="Monitor Engineer">Monitor Engineer</option>
                      <option value="Lighting Tech">Lighting Tech</option>
                      <option value="Stagehand">Stagehand</option>
                      <option value="Backline Tech">Backline Tech</option>
                    </select>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <input
                      type="email"
                      placeholder="Email"
                      value={crewRosterForm.email}
                      onChange={(e) => setCrewRosterForm((p) => ({ ...p, email: e.target.value }))}
                      className="bg-[#111116] border border-white/[0.08] rounded-lg p-2 text-xs text-zinc-100 focus:outline-none focus:border-[#39ff14]/50"
                    />
                    <input
                      type="tel"
                      placeholder="Phone"
                      value={crewRosterForm.phone}
                      onChange={(e) => setCrewRosterForm((p) => ({ ...p, phone: e.target.value }))}
                      className="bg-[#111116] border border-white/[0.08] rounded-lg p-2 text-xs font-mono text-zinc-100 focus:outline-none focus:border-[#39ff14]/50"
                    />
                    <input
                      type="number"
                      min={0}
                      placeholder="Day Rate ($)"
                      value={crewRosterForm.day_rate}
                      onChange={(e) => setCrewRosterForm((p) => ({ ...p, day_rate: e.target.value }))}
                      className="bg-[#111116] border border-white/[0.08] rounded-lg p-2 text-xs font-mono text-zinc-100 tabular-nums focus:outline-none focus:border-[#39ff14]/50"
                    />
                  </div>
                  <input
                    type="text"
                    placeholder="Board experience, local availability windows, or gear..."
                    value={crewRosterForm.availability_notes}
                    onChange={(e) => setCrewRosterForm((p) => ({ ...p, availability_notes: e.target.value }))}
                    className="w-full bg-[#111116] border border-white/[0.08] rounded-lg p-2 text-xs text-zinc-100 focus:outline-none focus:border-[#39ff14]/50"
                  />
                  <button
                    type="button"
                    disabled={isSavingCrewMember}
                    onClick={handleSubmitCrewMember}
                    className="w-full py-2.5 rounded-lg bg-[#39ff14] hover:bg-[#32e612] text-black font-mono text-xs font-bold uppercase tracking-wider cursor-pointer disabled:opacity-50 transition-colors"
                  >
                    {isSavingCrewMember ? 'Saving...' : 'Submit Availability to Roster'}
                  </button>
                </div>
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </div>
  );
}
