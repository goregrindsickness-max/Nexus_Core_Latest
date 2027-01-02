import React, { useState, useRef, useEffect, useMemo } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  X,
  Calendar,
  MapPin,
  Clock,
  Ticket,
  Upload,
  Plus,
  Trash2,
  Check,
  ZoomIn,
  Layers,
  Music,
  Shield,
  ExternalLink,
  ChevronDown,
  ChevronUp,
  ChevronLeft,
  ChevronRight,
  ClipboardPaste,
  Pin,
  Eye,
  Building2,
  Wand2,
  FileJson,
  FolderOpen,
  RotateCcw,
} from 'lucide-react';
import { ShowJsonImportPanel } from './ShowJsonImportPanel';
import {
  deriveTourBatchFromImportedShows,
  type NormalizedShowImport,
} from './showJsonImportUtils';
import {
  mergeNonDestructiveSingleForm,
  type ShowImportDiffEntry,
} from './showJsonImportDiff';
import { extractStreetAddress } from '../../../utils/venueAddressUtils';
import {
  findMatchingTourGroupForShow,
  groupShowsIntoExistingTours,
  resolveBatchStopFlyer,
  type ExistingTourGroup,
  type TourPosterApplyMode,
} from './tourBatchEditUtils';
import { compressImageInSocialFeed, getShowTicketTiers } from '../../../utils/socialFeedUtils';
import {
  findMatchingExistingShowForBatchStop,
  getMultiDaySpanDays,
  isShowPastOrEnded,
  parseShowExtraNotes,
  shiftIsoDateYear,
} from '../../../utils/showDisplayUtils';
import {
  getCleanHeadlinerForShow,
  getEffectiveFestivalName,
} from '../../../utils/festivalDisplayHelpers';
import {
  areSameCanonicalStop,
  extractCanonicalTourId,
  extractCanonicalTourSlug,
  findCanonicalMatchingShow,
  mergeCanonicalShowRecords,
} from '../../../utils/canonicalTourStopUtils';
import { buildTourGroupSlug } from '../../../utils/eventDiscoveryUtils';
import { loadAllMergedShows } from '../../../services/showEventsLoader';
import { showsStore, venuesStore } from '../../../utils/indexedDB';
import {
  getSupabase,
  generateUUID,
  ensureUUID,
  uploadShowFlyerToStorage,
} from '../../../supabase';
import { syncCommunityShowsBatchToCloud } from '../../../services/communityShowSyncService';
import { invalidateSupabaseQueryCache } from '../../../lib/supabaseQueryCache';
import { isEgressCircuitBreakerActive } from '../../../lib/egressCircuitBreaker';
import { CustomTicketTiersBuilder } from '../../shows/CustomTicketTiersBuilder';
import { PhotoLightboxModal } from './PhotoLightboxModal';
import type { TicketTier } from '../../../types';
import {
  upsertVenueStubFromShow,
  fillMissingVenueStubAddress,
  flushBlackBookVenuesInvalidation,
  isPlaceholderVenueNameClient,
  type EnsureBlackBookVenueResult,
} from '../../../services/venueStubService';
import { resolveObsidianWorkspaceTheme } from '../../../utils/obsidianWorkspaceTheme';

export interface CreateCommunityShowModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSubmit: (showData: any) => void;
  editingShow?: any | null;
  triggerNotification?: (msg: string) => void;
  portalRole?: string;
  userProfile?: any;
}

export interface TourStopItem {
  id: string;
  existingShowId?: string;
  title?: string;
  show_date: string;
  end_date?: string;
  city: string;
  state: string;
  country?: string;
  venue_name: string;
  street_address?: string;
  capacity?: string;
  doors_time?: string;
  set_time?: string;
  door_price?: string;
  presale_price?: string;
  age_policy?: string;
  ticket_url?: string;
  ticket_tiers?: TicketTier[];
  flyer_url?: string;
  source_url?: string;
  notes?: string;
  subgenres?: string[];
  support_lineup?: string[];
}

interface BandSuggestionItem {
  name: string;
  logo?: string;
  genre?: string;
  location?: string;
}

interface VenueSuggestionItem {
  id?: string;
  name: string;
  city: string;
  state: string;
  street_address?: string;
  capacity?: number;
}

const PRICE_PRESETS = ['Free', 'Cover at Door', '$15', '$20', '$25', '$30'];
const AGE_PRESETS = ['All Ages', '16+', '18+', '21+'];

const MONTH_NAME_MAP: Record<string, number> = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
};

function addDaysToIsoDate(isoDate: string, daysToAdd: number): string {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return isoDate;
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + daysToAdd);
  const ny = dt.getFullYear();
  const nm = String(dt.getMonth() + 1).padStart(2, '0');
  const nd = String(dt.getDate()).padStart(2, '0');
  return `${ny}-${nm}-${nd}`;
}

function parsePastedTourRoutingText(rawText: string, defaultYear: number): TourStopItem[] {
  if (!rawText || !rawText.trim()) return [];

  // Check if the pasted block mentions an explicit 4-digit tour year like "U.S. TOUR 2027"
  const globalYearMatch = rawText.match(/\b(202[5-9]|203\d)\b/);
  const effectiveYear = globalYearMatch ? parseInt(globalYearMatch[1], 10) : defaultYear;

  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length >= 4);

  const parsedStops: TourStopItem[] = [];

  for (const rawLine of lines) {
    // Strip leading bullets or asterisks
    const line = rawLine.replace(/^[*•\-–—]+\s*/, '').trim();
    if (!line) continue;

    let isoDate = '';
    let remainder = '';

    // Pattern 1: YYYY-MM-DD at start
    const isoMatch = line.match(/^(\d{4})-(\d{1,2})-(\d{1,2})\b[\s|:\-–—•]*(.*)$/);
    if (isoMatch) {
      const y = isoMatch[1];
      const m = isoMatch[2].padStart(2, '0');
      const d = isoMatch[3].padStart(2, '0');
      isoDate = `${y}-${m}-${d}`;
      remainder = isoMatch[4].trim();
    }

    // Pattern 2: MM/DD/YYYY or MM/DD/YY or M/D at start
    if (!isoDate) {
      const slashMatch = line.match(/^(\d{1,2})[/.](\d{1,2})(?:[/.](\d{2,4}))?\b[\s|:\-–—•]*(.*)$/);
      if (slashMatch) {
        const mNum = parseInt(slashMatch[1], 10);
        const dNum = parseInt(slashMatch[2], 10);
        if (mNum >= 1 && mNum <= 12 && dNum >= 1 && dNum <= 31) {
          let yNum = effectiveYear;
          if (slashMatch[3]) {
            const rawY = parseInt(slashMatch[3], 10);
            yNum = rawY < 100 ? 2000 + rawY : rawY;
          }
          isoDate = `${yNum}-${String(mNum).padStart(2, '0')}-${String(dNum).padStart(2, '0')}`;
          remainder = slashMatch[4].trim();
        }
      }
    }

    // Pattern 3: MonthName DD[, YYYY] at start (e.g., "Mar 9 Dallas, TX - Puzzles")
    if (!isoDate) {
      const monthMatch = line.match(
        /^([A-Za-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s*(20\d{2}))?\b[\s|:\-–—•]*(.*)$/i
      );
      if (monthMatch) {
        const mKey = monthMatch[1].toLowerCase();
        const mNum = MONTH_NAME_MAP[mKey];
        const dNum = parseInt(monthMatch[2], 10);
        if (mNum && dNum >= 1 && dNum <= 31) {
          const yNum = monthMatch[3] ? parseInt(monthMatch[3], 10) : effectiveYear;
          isoDate = `${yNum}-${String(mNum).padStart(2, '0')}-${String(dNum).padStart(2, '0')}`;
          remainder = monthMatch[4].trim();
        }
      }
    }

    if (!isoDate || !remainder) continue;

    // Now extract City, State and Venue from remainder
    // Common separators: " - ", " – ", " — ", " @ ", " | ", or 2+ spaces
    let cityPart = '';
    let venuePart = '';

    if (remainder.includes(' @ ')) {
      const parts = remainder.split(' @ ').map((s) => s.trim());
      cityPart = parts[0];
      venuePart = parts.slice(1).join(' @ ');
    } else if (remainder.includes(' | ')) {
      const parts = remainder.split(' | ').map((s) => s.trim());
      cityPart = parts[0];
      venuePart = parts.slice(1).join(' - ');
    } else if (/\s+[-–—]\s+/.test(remainder)) {
      const parts = remainder.split(/\s+[-–—]\s+/).map((s) => s.trim());
      cityPart = parts[0];
      venuePart = parts.slice(1).join(' - ');
    } else if (/\s{2,}/.test(remainder)) {
      const parts = remainder.split(/\s{2,}/).map((s) => s.trim());
      cityPart = parts[0];
      venuePart = parts.slice(1).join(' ');
    } else {
      // Try matching "City, ST Venue Name"
      const cityStateVenueMatch = remainder.match(/^([A-Za-z .'-]+,\s*[A-Za-z]{2})\s+(.+)$/);
      if (cityStateVenueMatch) {
        cityPart = cityStateVenueMatch[1].trim();
        venuePart = cityStateVenueMatch[2].trim();
      } else {
        cityPart = remainder;
        venuePart = 'Live Venue';
      }
    }

    let city = cityPart.trim();
    let state = '';
    if (city.includes(',')) {
      const [c, s] = city.split(',').map((p) => p.trim());
      city = c || city;
      // Strip trailing venue tokens if state accidentally captured them
      const stateTokens = (s || '').split(/\s+/);
      if (stateTokens.length > 1 && stateTokens[0].length === 2 && !venuePart) {
        state = stateTokens[0].toUpperCase();
        venuePart = stateTokens.slice(1).join(' ');
      } else {
        state = (s || '').toUpperCase();
      }
    }

    if (!city) continue;

    parsedStops.push({
      id: 'stop_' + Math.random().toString(36).substring(2, 9) + '_' + parsedStops.length,
      show_date: isoDate,
      city,
      state,
      venue_name: venuePart.trim() || 'Live Venue',
      doors_time: '19:00',
    });
  }

  return parsedStops;
}

export const CreateCommunityShowModal: React.FC<CreateCommunityShowModalProps> = ({
  isOpen,
  onClose,
  onSubmit,
  editingShow,
  triggerNotification,
  portalRole,
  userProfile,
}) => {
  // Active Tab: 'single' (Default) | 'tour' (Batch Multi-Date Tour)
  const [activeTab, setActiveTab] = useState<'single' | 'tour'>('single');
  const [openSingleSections, setOpenSingleSections] = useState<{
    core: boolean;
    lineup: boolean;
    tickets: boolean;
  }>({
    core: true,
    lineup: false,
    tickets: false,
  });

  const obsidianTheme = useMemo(
    () =>
      resolveObsidianWorkspaceTheme(
        userProfile?.active_workspace || userProfile?.account_type,
        portalRole
      ),
    [portalRole, userProfile?.active_workspace, userProfile?.account_type]
  );
  const isPromoterTheme = obsidianTheme.key === 'promoter';

  const theme = useMemo(
    () => ({
      iconBox: `${obsidianTheme.bgSoft} ${obsidianTheme.border} ${obsidianTheme.text}`,
      badge: obsidianTheme.badge,
      badgeLabel: obsidianTheme.label,
      tabActive: `${obsidianTheme.borderStrong} ${obsidianTheme.text}`,
      tabCount: `${obsidianTheme.bgSoft} ${obsidianTheme.text} ${obsidianTheme.border}`,
      accentText: obsidianTheme.text,
      accentSoftText: obsidianTheme.textMuted,
      focusBorder: obsidianTheme.focusBorder,
      border: obsidianTheme.border,
      bgSoft: obsidianTheme.bgSoft,
      bgTint: obsidianTheme.bgTint,
      hoverText: obsidianTheme.hoverText,
      dropdownBorder: obsidianTheme.border,
      dropdownHover: 'hover:bg-white/[0.05]',
      avatarFallback: `${obsidianTheme.bgSoft} ${obsidianTheme.border} ${obsidianTheme.text}`,
      dateBadgeBorder: obsidianTheme.border,
      pillActive: `${obsidianTheme.bgTint} ${obsidianTheme.text} border ${obsidianTheme.border}`,
      chipActive: `${obsidianTheme.bgTint} ${obsidianTheme.border} ${obsidianTheme.text} font-bold`,
      toggleOn: `${obsidianTheme.bgTint} ${obsidianTheme.border} ${obsidianTheme.text}`,
      stepBadgeActive: obsidianTheme.ctaSolid,
      stepBadgeIdle: `${obsidianTheme.bgSoft} ${obsidianTheme.text} border ${obsidianTheme.border}`,
      primaryBtn: obsidianTheme.ctaSolid,
      uploadHover: obsidianTheme.hoverBorder,
      uploadDrag: `${obsidianTheme.bgSoft} ${obsidianTheme.borderStrong}`,
      tiersAccent: (
        obsidianTheme.key === 'promoter' || obsidianTheme.key === 'label' ? 'amber' : 'emerald'
      ) as 'amber' | 'emerald',
    }),
    [obsidianTheme]
  );

  // Resolve user location defaults for new show auto-fill
  const defaultLocation = useMemo(() => {
    const pm = userProfile?.promoter_metadata || {};
    const hv = pm?.home_venue && typeof pm.home_venue === 'object' ? pm.home_venue : null;
    let defCity = String(hv?.city || pm?.city || userProfile?.city || '').trim();
    let defState = String(
      hv?.state || hv?.state_province || pm?.state || pm?.state_province || userProfile?.state_province || userProfile?.state || ''
    ).trim();
    const defCountry = String(hv?.country || pm?.country || userProfile?.country || 'United States').trim() || 'United States';

    if (!defCity) {
      const locStr = String(pm?.location || pm?.region || userProfile?.location || '').trim();
      if (locStr && locStr.toLowerCase() !== 'global') {
        const parts = locStr.split(',').map((p) => p.trim()).filter(Boolean);
        if (parts[0]) defCity = parts[0];
        if (!defState && parts[1] && parts[1].length <= 16) defState = parts[1];
      }
    }
    return {
      city: defCity,
      state: defState,
      country: defCountry,
      homeVenue: hv?.name
        ? {
            id: hv.id,
            name: String(hv.name),
            city: String(hv.city || defCity || ''),
            state: String(hv.state || hv.state_province || defState || ''),
            street_address: hv.address || hv.street_address || undefined,
            capacity: hv.capacity ? Number(hv.capacity) || undefined : undefined,
          }
        : null,
    };
  }, [userProfile]);

  // ----------------------------------------------------
  // TAB A: Single Show State
  // ----------------------------------------------------
  const [name, setName] = useState('');
  const [festivalName, setFestivalName] = useState('');
  const [date, setDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [isMultiDayFest, setIsMultiDayFest] = useState(false);
  const [doorsTime, setDoorsTime] = useState('19:00');
  const [setTime, setSetTime] = useState('20:00');
  const [venueName, setVenueName] = useState('');
  const [venueAddress, setVenueAddress] = useState('');
  const [capacity, setCapacity] = useState('');
  const [venueId, setVenueId] = useState('');
  const [venueSource, setVenueSource] = useState<'matched-blackbook' | 'auto-stubbed' | null>(null);
  const [city, setCity] = useState('');
  const [stateProvince, setStateProvince] = useState('');
  const [country, setCountry] = useState('United States');
  const [externalTicketUrl, setExternalTicketUrl] = useState('');
  const [flyerUrl, setFlyerUrl] = useState('');
  const [dayOfShowPrice, setDayOfShowPrice] = useState('');
  const [presalePrice, setPresalePrice] = useState('');
  const [ticketTiers, setTicketTiers] = useState<TicketTier[]>([]);
  const [ageRestriction, setAgeRestriction] = useState('All Ages');
  const [safetyCode, setSafetyCode] = useState('');
  const [isTime24Hour, setIsTime24Hour] = useState<boolean>(() => {
    try {
      return localStorage.getItem('tour_time_is_24h') === 'true';
    } catch {
      return false;
    }
  });

  const [supportBands, setSupportBands] = useState<string[]>([]);
  const [newSupportBandInput, setNewSupportBandInput] = useState('');
  const [subgenresInput, setSubgenresInput] = useState('');
  const [sourceUrl, setSourceUrl] = useState('');
  const [showNotes, setShowNotes] = useState('');
  const [isDraggingSingleFlyer, setIsDraggingSingleFlyer] = useState(false);
  const [showAdvancedSingle, setShowAdvancedSingle] = useState(false);

  // Shared Offline JSON Auto-Fill Importer Panel Toggle
  const [isJsonImportOpen, setIsJsonImportOpen] = useState(false);

  // ----------------------------------------------------
  // TAB B: Tour Dates (Batch Multi-Date) State
  // ----------------------------------------------------
  const [tourHeadliner, setTourHeadliner] = useState('');
  const [tourSupportBands, setTourSupportBands] = useState<string[]>([]);
  const [newTourSupportInput, setNewTourSupportInput] = useState('');
  const [tourPackageName, setTourPackageName] = useState('');
  const [tourFlyerUrl, setTourFlyerUrl] = useState('');
  const [tourSubgenresInput, setTourSubgenresInput] = useState('');
  const [tourSourceUrl, setTourSourceUrl] = useState('');
  const [tourNotes, setTourNotes] = useState('');
  const [tourStops, setTourStops] = useState<TourStopItem[]>([]);
  const [isDraggingTourFlyer, setIsDraggingTourFlyer] = useState(false);
  const [lightboxImageUrl, setLightboxImageUrl] = useState<string | null>(null);
  const [isPosterPinnedMobile, setIsPosterPinnedMobile] = useState(false);

  // Quick-Paste Tour Routing State
  const [isQuickPasteOpen, setIsQuickPasteOpen] = useState(false);
  const [quickPasteText, setQuickPasteText] = useState('');
  const [quickPasteYear, setQuickPasteYear] = useState<number>(() => new Date().getFullYear());

  // Tour Stop Inline Add Form State
  const [stopDate, setStopDate] = useState('');
  const [stopEndDate, setStopEndDate] = useState('');
  const [stopCity, setStopCity] = useState('');
  const [stopState, setStopState] = useState('');
  const [stopVenue, setStopVenue] = useState('');
  const [stopDoorsTime, setStopDoorsTime] = useState('19:00');
  const [stopTicketUrl, setStopTicketUrl] = useState('');
  const [isBatchCreating, setIsBatchCreating] = useState(false);

  // Existing Tour Edit / Resume State
  const [allExistingShowsCache, setAllExistingShowsCache] = useState<any[]>([]);
  const [existingTours, setExistingTours] = useState<ExistingTourGroup[]>([]);
  const [connectedEditingTour, setConnectedEditingTour] = useState<ExistingTourGroup | null>(null);
  const [loadedTourGroup, setLoadedTourGroup] = useState<ExistingTourGroup | null>(null);
  const [posterApplyMode, setPosterApplyMode] = useState<TourPosterApplyMode>('overwrite-all');
  const [isTourPickerOpen, setIsTourPickerOpen] = useState(false);
  const [tourPickerSearch, setTourPickerSearch] = useState('');

  // Directory Autocomplete Data & Focus Tracking
  const [bandCatalog, setBandCatalog] = useState<BandSuggestionItem[]>([]);
  const [venueCatalog, setVenueCatalog] = useState<VenueSuggestionItem[]>([]);
  const [activeAutocompleteField, setActiveAutocompleteField] = useState<
    null | 'single-headliner' | 'single-support' | 'single-venue' | 'tour-headliner' | 'tour-support' | 'tour-venue'
  >(null);

  // File Inputs Refs
  const singleFlyerInputRef = useRef<HTMLInputElement>(null);
  const tourFlyerInputRef = useRef<HTMLInputElement>(null);

  // Helper: Format 24h to 12h AM/PM
  const formatTimeToDisplay = (time24: string) => {
    if (!time24) return '';
    if (isTime24Hour) return time24;
    const [hStr, mStr] = time24.split(':');
    const h = parseInt(hStr, 10);
    if (isNaN(h)) return time24;
    const m = mStr || '00';
    const period = h >= 12 ? 'PM' : 'AM';
    const displayH = h % 12 === 0 ? 12 : h % 12;
    return `${displayH}:${m} ${period}`;
  };

  // Load Known Bands & Black Book Venues for Instant Autocomplete
  useEffect(() => {
    if (!isOpen) return;

    const loadAutocompleteDirectories = async () => {
      // 1. Aggregate Bands
      const bandMap = new Map<string, BandSuggestionItem>();
      const registerBandCandidate = (raw: any) => {
        if (!raw) return;
        const bName = String(raw.band_name || raw.name || '').trim();
        if (!bName || bName.length < 2) return;
        const key = bName.toLowerCase();
        const logo =
          raw.logo_url || raw.avatar_url || raw.image_url || raw.avatar || undefined;
        const genre = Array.isArray(raw.micro_genres)
          ? raw.micro_genres.slice(0, 2).join(' • ')
          : typeof raw.genre === 'string'
          ? raw.genre
          : undefined;
        const loc =
          [raw.city, raw.state_province || raw.state].filter(Boolean).join(', ') ||
          raw.homebase ||
          raw.location ||
          undefined;

        const existing = bandMap.get(key);
        bandMap.set(key, {
          name: existing?.name || bName,
          logo: existing?.logo || (typeof logo === 'string' && !logo.includes('unsplash') ? logo : undefined),
          genre: existing?.genre || genre,
          location: existing?.location || loc,
        });
      };

      try {
        const storageKeys = ['nexus_community_bands_v2', 'nexus_registered_bands', 'nexus_bands_list'];
        for (const k of storageKeys) {
          const rawStr = localStorage.getItem(k);
          if (rawStr) {
            const parsed = JSON.parse(rawStr);
            if (Array.isArray(parsed)) parsed.forEach(registerBandCandidate);
          }
        }
      } catch (_) {}

      // Also pull bands from existing shows & Supabase
      try {
        await showsStore.iterate((val: any) => {
          if (val && typeof val === 'object') {
            if (val.headliner) registerBandCandidate({ name: val.headliner });
            if (typeof val.support_bands === 'string') {
              val.support_bands
                .split(',')
                .map((s: string) => s.trim())
                .filter(Boolean)
                .forEach((b: string) => registerBandCandidate({ name: b }));
            }
          }
        });
      } catch (_) {}

      try {
        const supabase = getSupabase();
        if (supabase) {
          const { data } = await supabase
            .from('bands')
            .select('band_name, logo_url, micro_genres, city, state_province')
            .limit(120);
          if (Array.isArray(data)) {
            data.forEach(registerBandCandidate);
          }
        }
      } catch (_) {}

      setBandCatalog(Array.from(bandMap.values()).sort((a, b) => a.name.localeCompare(b.name)));

      // 2. Aggregate Black Book Venues
      const venueMap = new Map<string, VenueSuggestionItem>();
      const registerVenueCandidate = (v: any) => {
        if (!v || typeof v !== 'object') return;
        const vName = String(v.name || v.venue_name || v.venue || '').trim();
        if (!vName || vName.toLowerCase() === 'live venue' || vName.toLowerCase() === 'live stage') return;
        const vCity = String(v.city || '').trim();
        const vState = String(v.state || v.state_province || '').trim();
        const key = `${vName.toLowerCase()}|${vCity.toLowerCase()}`;
        const existing = venueMap.get(key);
        const capNum = Number(v.capacity || v.venue_capacity);
        venueMap.set(key, {
          id: v.id || existing?.id,
          name: existing?.name || vName,
          city: existing?.city || vCity,
          state: existing?.state || vState,
          street_address: v.street_address || v.venue_address || existing?.street_address,
          capacity: Number.isFinite(capNum) && capNum > 0 ? capNum : existing?.capacity,
        });
      };

      try {
        const masterVenues = await venuesStore.getItem<any>('nexus_master_venues');
        if (masterVenues) {
          const parsed = typeof masterVenues === 'string' ? JSON.parse(masterVenues) : masterVenues;
          if (Array.isArray(parsed)) parsed.forEach(registerVenueCandidate);
        }
        await venuesStore.iterate((val: any, key: string) => {
          if (
            key !== 'nexus_master_venues' &&
            !String(key).startsWith('ven_') &&
            val &&
            typeof val === 'object'
          ) {
            registerVenueCandidate(val);
          }
        });
      } catch (_) {}

      try {
        await showsStore.iterate((val: any) => {
          if (val && typeof val === 'object' && (val.venue_name || val.venue)) {
            registerVenueCandidate(val);
          }
        });
      } catch (_) {}

      setVenueCatalog(Array.from(venueMap.values()).sort((a, b) => a.name.localeCompare(b.name)));
    };

    loadAutocompleteDirectories();
  }, [isOpen]);

  // Load existing tours (and connected tour siblings for editingShow) whenever modal opens
  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;

    const loadExistingToursForModal = async () => {
      try {
        const merged = await loadAllMergedShows(getSupabase());
        if (cancelled) return;
        const safeMerged = Array.isArray(merged) ? merged : [];
        setAllExistingShowsCache(safeMerged);
        setExistingTours(groupShowsIntoExistingTours(safeMerged));
        if (editingShow) {
          setConnectedEditingTour(findMatchingTourGroupForShow(editingShow, safeMerged));
        } else {
          setConnectedEditingTour(null);
        }
      } catch {
        if (cancelled) return;
        if (editingShow) {
          setConnectedEditingTour(findMatchingTourGroupForShow(editingShow, [editingShow]));
        } else {
          setConnectedEditingTour(null);
        }
      }
    };

    loadExistingToursForModal();
    return () => {
      cancelled = true;
    };
  }, [isOpen, editingShow]);

  // Hydrate Tour Batch form from an existing tour group (for bulk edit or appending new stops)
  const hydrateBatchFormFromTourGroup = (group: ExistingTourGroup, switchToTourTab = true) => {
    setLoadedTourGroup(group);
    setTourHeadliner(group.headliner);
    setTourPackageName(group.tourName);
    setTourFlyerUrl(group.flyerUrl);
    setTourSupportBands(group.supportBands);
    setNewTourSupportInput('');
    setTourSubgenresInput(group.subgenres.join(', '));
    setTourSourceUrl(group.sourceUrl);
    setTourNotes(group.notes);
    setTourStops(group.stops.map((s) => ({ ...s })));
    setPosterApplyMode('overwrite-all');
    setStopDate(group.latestDate ? addDaysToIsoDate(group.latestDate, 1) : '');
    setStopEndDate('');
    setStopCity('');
    setStopState('');
    setStopVenue('');
    setStopTicketUrl('');
    setIsTourPickerOpen(false);
    setTourPickerSearch('');
    if (switchToTourTab) {
      setActiveTab('tour');
    }
  };

  const resetBatchTourForm = () => {
    setLoadedTourGroup(null);
    setTourHeadliner('');
    setTourSupportBands([]);
    setNewTourSupportInput('');
    setTourPackageName('');
    setTourFlyerUrl('');
    setTourSubgenresInput('');
    setTourSourceUrl('');
    setTourNotes('');
    setTourStops([]);
    setPosterApplyMode('overwrite-all');
    setStopDate('');
    setStopEndDate('');
    setStopCity(defaultLocation.city);
    setStopState(defaultLocation.state);
    setStopVenue('');
    setStopDoorsTime('19:00');
    setStopTicketUrl('');
    setIsQuickPasteOpen(false);
    setQuickPasteText('');
    setIsTourPickerOpen(false);
    setTourPickerSearch('');
  };

  // Populate from editingShow when available
  useEffect(() => {
    if (editingShow) {
      setActiveTab('single');
      setLoadedTourGroup(null);
      setIsTourPickerOpen(false);

      const isGeneric = (str?: string) => {
        if (!str) return true;
        const lower = str.toLowerCase().trim();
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

      const extraEditEarly = parseShowExtraNotes(editingShow);
      let festivalVal =
        getEffectiveFestivalName({ ...editingShow, additional_notes: extraEditEarly }) ||
        editingShow.festival_name ||
        editingShow.tour_name ||
        '';
      let headlinerVal =
        getCleanHeadlinerForShow({
          ...editingShow,
          festival_name: festivalVal || editingShow.festival_name,
          additional_notes: extraEditEarly,
        }) ||
        editingShow.headliner ||
        editingShow.band_name ||
        editingShow.artist_name ||
        '';
      let venueVal =
        editingShow.venue_name ||
        (editingShow.venue && !editingShow.venue.toLowerCase().includes('live show') ? editingShow.venue : '') ||
        '';
      let cityVal = editingShow.city || '';
      let stateVal = editingShow.state_province || editingShow.state || '';

      const compositeStr = editingShow.name || editingShow.show_name || editingShow.title || '';

      if (compositeStr.includes(' | ') || compositeStr.includes(' - ') || isGeneric(headlinerVal)) {
        let leftPart = compositeStr;

        if (compositeStr.includes(' | ')) {
          const parts = compositeStr.split(' | ').map((s: string) => s.trim());
          leftPart = parts[0];
          if (parts[1]) {
            const extractedVenue = parts[1].replace(/\(Tour\)/gi, '').trim();
            if (extractedVenue && (isGeneric(venueVal) || !venueVal)) {
              venueVal = extractedVenue;
            }
          }
        }

        if (leftPart.includes(' - ')) {
          const [hPart, locPart] = leftPart.split(' - ').map((s: string) => s.trim());
          if (hPart && !isGeneric(hPart)) {
            headlinerVal = hPart;
          }
          if (locPart && (!cityVal || cityVal === 'Tour Stop')) {
            if (locPart.includes(',')) {
              const [c, s] = locPart.split(',').map((str: string) => str.trim());
              cityVal = c;
              stateVal = s;
            } else {
              cityVal = locPart;
            }
          }
        } else if (leftPart && !isGeneric(leftPart) && isGeneric(headlinerVal)) {
          if (leftPart.includes(' at ')) {
            const [hPart, vPart] = leftPart.split(' at ').map((s: string) => s.trim());
            if (hPart && !isGeneric(hPart)) headlinerVal = hPart;
            if (vPart && isGeneric(venueVal)) venueVal = vPart;
          } else {
            headlinerVal = leftPart;
          }
        }
      }

      if (isGeneric(headlinerVal)) {
        headlinerVal = festivalVal && !isGeneric(festivalVal) ? festivalVal : 'Vader';
      }

      if (cityVal.includes(',')) {
        const parts = cityVal
          .split(',')
          .map((p: string) => p.trim())
          .filter(Boolean);
        cityVal = parts[0] || '';
        if (!stateVal && parts[1]) stateVal = parts[1];
      }

      setName(headlinerVal);
      setFestivalName(festivalVal);
      setVenueName(venueVal);
      setVenueId(editingShow.venue_id || '');
      setCity(cityVal);
      setStateProvince(stateVal);

      const rawDate = editingShow.rawDate || editingShow.date || editingShow.show_date || '';
      const parsedStart =
        rawDate && /^\d{4}-\d{2}-\d{2}/.test(String(rawDate)) ? String(rawDate).split('T')[0] : '';
      setDate(parsedStart);

      const extraEdit = parseShowExtraNotes(editingShow);
      const rawEnd =
        editingShow.end_date || editingShow.endDate || extraEdit.end_date || extraEdit.endDate || '';
      const parsedEnd =
        rawEnd && /^\d{4}-\d{2}-\d{2}/.test(String(rawEnd)) ? String(rawEnd).split('T')[0] : '';
      setEndDate(parsedEnd);
      setIsMultiDayFest(Boolean(parsedEnd && (!parsedStart || parsedEnd > parsedStart)));

      setDoorsTime(editingShow.doors_time || '19:00');
      setSetTime(editingShow.set_time || '20:00');

      const rawVAddr =
        editingShow.venue_address ||
        (editingShow.venue && editingShow.venue !== venueVal ? editingShow.venue : '') ||
        '';
      setVenueAddress(rawVAddr);
      setCountry(editingShow.country || 'United States');
      const rawCap = editingShow.venue_capacity || editingShow.capacity || '';
      setCapacity(rawCap ? String(rawCap) : '');

      let dosP = editingShow.day_of_show_price ? String(editingShow.day_of_show_price) : '';
      let advP = editingShow.presale_price ? String(editingShow.presale_price) : '';
      const combinedPrice = editingShow.price || editingShow.ticket_price || '';

      if (!dosP && !advP && combinedPrice) {
        const priceStr = String(combinedPrice);
        if (priceStr.includes('/')) {
          const [p1, p2] = priceStr.split('/').map((s) => s.trim());
          advP = p1.replace(/^(dos|presale|adv|door)\s*/gi, '').trim();
          dosP = (p2 || '').replace(/^(dos|presale|adv|door)\s*/gi, '').trim();
        } else {
          dosP = priceStr.replace(/^(dos|presale|adv|door)\s*/gi, '').trim();
        }
      }
      setDayOfShowPrice(dosP || (typeof combinedPrice === 'string' ? combinedPrice : ''));
      setPresalePrice(advP);

      setExternalTicketUrl(editingShow.external_ticket_url || editingShow.ticket_url || '');
      setFlyerUrl(editingShow.flyer_url || '');
      const loadedTiers = getShowTicketTiers(editingShow);
      setTicketTiers(loadedTiers);
      setAgeRestriction(editingShow.age_restriction || editingShow.age || 'All Ages');
      const loadedSafety = editingShow.safety_code || editingShow.safetyCode || '';
      setSafetyCode(loadedSafety);

      const loadedSubgenres = Array.isArray(extraEdit.subgenres)
        ? extraEdit.subgenres.join(', ')
        : Array.isArray(editingShow.subgenres)
        ? editingShow.subgenres.join(', ')
        : typeof editingShow.genre === 'string'
        ? editingShow.genre
        : '';
      const loadedSourceUrl =
        (typeof extraEdit.source_url === 'string' ? extraEdit.source_url : '') ||
        (typeof editingShow.source_url === 'string' ? editingShow.source_url : '');
      const loadedNotes =
        (typeof extraEdit.notes === 'string' ? extraEdit.notes : '') ||
        (typeof editingShow.notes === 'string' ? editingShow.notes : '');
      setSubgenresInput(loadedSubgenres);
      setSourceUrl(loadedSourceUrl);
      setShowNotes(loadedNotes);
      setIsJsonImportOpen(false);

      // Automatically expand advanced accordion if editing show has advanced properties populated
      setShowAdvancedSingle(
        Boolean(loadedTiers.length > 0 || rawVAddr || rawCap || loadedSafety)
      );
      setOpenSingleSections({
        core: true,
        lineup: Boolean(
          editingShow.flyer_url ||
            editingShow.festival_name ||
            editingShow.support_bands ||
            loadedSubgenres ||
            loadedSourceUrl ||
            loadedNotes ||
            (Array.isArray(editingShow.support_lineup) && editingShow.support_lineup.length > 0)
        ),
        tickets: Boolean(dosP || advP || editingShow.external_ticket_url || loadedTiers.length > 0 || loadedSafety),
      });

      if (Array.isArray(editingShow.support_lineup)) {
        setSupportBands(
          editingShow.support_lineup.map((s: any) =>
            typeof s === 'string' ? s : s.band_name || s.name || ''
          )
        );
      } else if (typeof editingShow.support_bands === 'string') {
        setSupportBands(
          editingShow.support_bands
            .split(',')
            .map((s: string) => s.trim())
            .filter(Boolean)
        );
      }
    } else {
      // Reset single show form with smart user location defaults
      setName('');
      setFestivalName('');
      setDate('');
      setEndDate('');
      setIsMultiDayFest(false);
      setDoorsTime('19:00');
      setSetTime('20:00');
      setVenueName('');
      setVenueId('');
      setVenueSource(null);
      setVenueAddress('');
      setCapacity('');
      setCity(defaultLocation.city);
      setStateProvince(defaultLocation.state);
      setCountry(defaultLocation.country);
      setExternalTicketUrl('');
      setFlyerUrl('');
      setDayOfShowPrice('');
      setPresalePrice('');
      setTicketTiers([]);
      setAgeRestriction('All Ages');
      setSafetyCode('');
      setSupportBands([]);
      setNewSupportBandInput('');
      setSubgenresInput('');
      setSourceUrl('');
      setShowNotes('');
      setShowAdvancedSingle(false);
      setIsJsonImportOpen(false);
      setOpenSingleSections({ core: true, lineup: false, tickets: false });

      // Reset tour batch form
      setLoadedTourGroup(null);
      setConnectedEditingTour(null);
      setPosterApplyMode('overwrite-all');
      setIsTourPickerOpen(false);
      setTourPickerSearch('');
      setTourHeadliner('');
      setTourSupportBands([]);
      setNewTourSupportInput('');
      setTourPackageName('');
      setTourFlyerUrl('');
      setTourSubgenresInput('');
      setTourSourceUrl('');
      setTourNotes('');
      setTourStops([]);
      setStopDate('');
      setStopEndDate('');
      setStopCity(defaultLocation.city);
      setStopState(defaultLocation.state);
      setStopVenue('');
      setStopDoorsTime('19:00');
      setStopTicketUrl('');
      setIsQuickPasteOpen(false);
      setQuickPasteText('');
    }
  }, [editingShow, isOpen, defaultLocation]);

  // Venue auto-match detection for Single Show
  useEffect(() => {
    if (!venueName.trim() || isPlaceholderVenueNameClient(venueName)) {
      setVenueSource(null);
      setVenueId('');
      return;
    }
    const matched = venueCatalog.find(
      (v) =>
        v.name.toLowerCase().trim() === venueName.toLowerCase().trim() ||
        (city.trim() &&
          v.city.toLowerCase().trim() === city.toLowerCase().trim() &&
          v.name.toLowerCase().includes(venueName.toLowerCase().trim()))
    );
    if (matched) {
      setVenueSource('matched-blackbook');
      setVenueId(matched.id || '');
      if (!capacity && matched.capacity) setCapacity(String(matched.capacity));
      if (!venueAddress && matched.street_address) setVenueAddress(matched.street_address);
      if (!city && matched.city) setCity(matched.city);
      if (!stateProvince && matched.state) setStateProvince(matched.state);
    } else {
      setVenueId('');
      setVenueSource('auto-stubbed');
    }
  }, [venueName, city, venueCatalog]);

  // Computed Autocomplete Suggestions
  const getFilteredBands = (query: string, excludeList: string[] = []): BandSuggestionItem[] => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    const excluded = new Set(excludeList.map((b) => b.toLowerCase()));
    return bandCatalog
      .filter((b) => !excluded.has(b.name.toLowerCase()) && b.name.toLowerCase().includes(q))
      .slice(0, 6);
  };

  const getFilteredVenues = (query: string, cityFilter?: string): VenueSuggestionItem[] => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    return venueCatalog
      .filter((v) => {
        const nameMatch = v.name.toLowerCase().includes(q);
        const cityMatch = v.city.toLowerCase().includes(q);
        if (!nameMatch && !cityMatch) return false;
        if (cityFilter && cityFilter.trim() && v.city) {
          // Prioritize or allow matching
          return true;
        }
        return true;
      })
      .slice(0, 6);
  };

  // Advanced Fields Active Count Badge
  const advancedFieldsCount = useMemo(() => {
    let count = 0;
    if (ticketTiers.length > 0) count += 1;
    if (venueAddress.trim()) count += 1;
    if (capacity.trim()) count += 1;
    if (safetyCode.trim()) count += 1;
    if (country.trim() && country.trim().toLowerCase() !== 'united states') count += 1;
    return count;
  }, [ticketTiers.length, venueAddress, capacity, safetyCode, country]);

  // Computed Preview Price String for Live Event Card Preview
  const previewPriceLabel = useMemo(() => {
    const cleanDos = dayOfShowPrice.trim();
    const cleanPresale = presalePrice.trim();
    if (cleanDos && cleanPresale) {
      return `$${cleanPresale.replace(/^\$/, '')} adv / $${cleanDos.replace(/^\$/, '')} dos`;
    }
    if (cleanDos) {
      return cleanDos.startsWith('$') ||
        cleanDos.toLowerCase().includes('free') ||
        cleanDos.toLowerCase().includes('cover')
        ? cleanDos
        : `$${cleanDos}`;
    }
    if (cleanPresale) {
      return `$${cleanPresale.replace(/^\$/, '')} adv`;
    }
    if (ticketTiers.length > 0) {
      const validPrices = ticketTiers
        .map((t) => Number(t.price))
        .filter((p) => Number.isFinite(p) && p >= 0);
      if (validPrices.length > 0) {
        const minP = Math.min(...validPrices);
        return validPrices.length > 1 ? `From $${minP}` : `$${minP}`;
      }
    }
    if (externalTicketUrl.trim()) return 'External Tickets';
    return 'Cover at Door';
  }, [dayOfShowPrice, presalePrice, ticketTiers, externalTicketUrl]);

  // Single Show Date Badge Helper for Live Card Preview
  const previewDateParts = useMemo(() => {
    if (!date || !/^\d{4}-\d{2}-\d{2}/.test(date)) {
      return { month: 'TBD', day: '--', year: String(new Date().getFullYear()) };
    }
    const [y, m, d] = date.split('-').map(Number);
    const dt = new Date(y, m - 1, d);
    return {
      month: dt.toLocaleDateString(undefined, { month: 'short' }).toUpperCase(),
      day: String(d).padStart(2, '0'),
      year: String(y),
    };
  }, [date]);

  if (!isOpen) return null;

  // Process manual flyer upload with compression & Storage upload (never saves base64)
  const processImageFile = async (file: File, onSuccess: (publicUrl: string) => void) => {
    if (!file) return;
    if (file.size > 12 * 1024 * 1024) {
      triggerNotification?.('⚠️ Flyer image exceeds 12MB limit.');
      return;
    }
    try {
      const uploadedUrl = await uploadShowFlyerToStorage(file, 'community_show', 'flyer');
      if (uploadedUrl && !uploadedUrl.startsWith('data:')) {
        onSuccess(uploadedUrl);
      } else {
        triggerNotification?.('⚠️ Failed to upload flyer to storage. Please try again.');
      }
    } catch (err: any) {
      triggerNotification?.(err?.message || '⚠️ Failed to upload flyer to storage. Please try again.');
    }
  };

  // Multi-Band Parse & Add Helper (supports comma/semicolon/newline separated paste)
  const addBandsToList = (
    rawInput: string,
    currentList: string[],
    setList: React.Dispatch<React.SetStateAction<string[]>>,
    clearInput: () => void
  ) => {
    const tokens = rawInput
      .split(/[,;\n]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (tokens.length === 0) return;
    setList((prev) => {
      const existingLower = new Set(prev.map((b) => b.toLowerCase()));
      const additions: string[] = [];
      for (const t of tokens) {
        if (!existingLower.has(t.toLowerCase())) {
          existingLower.add(t.toLowerCase());
          additions.push(t);
        }
      }
      return additions.length > 0 ? [...prev, ...additions] : prev;
    });
    clearInput();
  };

  const moveBandInList = (
    index: number,
    direction: -1 | 1,
    setList: React.Dispatch<React.SetStateAction<string[]>>
  ) => {
    setList((prev) => {
      const targetIdx = index + direction;
      if (targetIdx < 0 || targetIdx >= prev.length) return prev;
      const copy = [...prev];
      const [item] = copy.splice(index, 1);
      copy.splice(targetIdx, 0, item);
      return copy;
    });
  };

  // Support Bands Handlers for Single Show
  const handleAddSupportBand = (overrideValue?: string) => {
    addBandsToList(
      overrideValue ?? newSupportBandInput,
      supportBands,
      setSupportBands,
      () => setNewSupportBandInput('')
    );
  };

  const handleRemoveSupportBand = (index: number) => {
    setSupportBands((prev) => prev.filter((_, i) => i !== index));
  };

  // Support Bands Handlers for Tour Dates Tab
  const handleAddTourSupportBand = (overrideValue?: string) => {
    addBandsToList(
      overrideValue ?? newTourSupportInput,
      tourSupportBands,
      setTourSupportBands,
      () => setNewTourSupportInput('')
    );
  };

  const handleRemoveTourSupportBand = (index: number) => {
    setTourSupportBands((prev) => prev.filter((_, i) => i !== index));
  };

  // Select Venue Suggestion for Single Show
  const handleSelectSingleVenueSuggestion = (v: VenueSuggestionItem) => {
    setVenueName(v.name);
    if (v.city) setCity(v.city);
    if (v.state) setStateProvince(v.state);
    if (v.street_address) setVenueAddress(v.street_address);
    if (v.capacity) setCapacity(String(v.capacity));
    if (v.id) setVenueId(v.id);
    setVenueSource('matched-blackbook');
    setActiveAutocompleteField(null);
  };

  // Select Venue Suggestion for Tour Stop
  const handleSelectTourStopVenueSuggestion = (v: VenueSuggestionItem) => {
    setStopVenue(v.name);
    if (v.city) setStopCity(v.city);
    if (v.state) setStopState(v.state);
    setActiveAutocompleteField(null);
  };

  // Tour Stop Add Handler (with Auto-Incrementing Date Picker)
  const handleAddTourStop = () => {
    if (!stopDate) {
      triggerNotification?.('⚠️ Please select a date for the tour stop.');
      return;
    }
    if (!stopCity.trim()) {
      triggerNotification?.('⚠️ Please enter the city for this stop.');
      return;
    }
    const cleanStopEnd = stopEndDate && stopEndDate > stopDate ? stopEndDate : undefined;

    const newStop: TourStopItem = {
      id: 'stop_' + Math.random().toString(36).substring(2, 9),
      show_date: stopDate,
      ...(cleanStopEnd ? { end_date: cleanStopEnd } : {}),
      city: stopCity.trim(),
      state: stopState.trim().toUpperCase(),
      venue_name: stopVenue.trim() || 'Live Venue',
      doors_time: stopDoorsTime || '19:00',
      ticket_url: stopTicketUrl.trim() || undefined,
    };

    setTourStops((prev) =>
      [...prev, newStop].sort((a, b) => a.show_date.localeCompare(b.show_date))
    );

    // Auto-increment stopDate by +1 day for rapid sequential tour entry
    setStopDate(addDaysToIsoDate(stopDate, 1));
    setStopEndDate('');
    setStopCity('');
    setStopState('');
    setStopVenue('');
    setStopTicketUrl('');
  };

  // Merge incoming stops with existing stops so re-pasting a full tour routing updates
  // matching (date + city) stops in place (preserving existingShowId) instead of duplicating them.
  const mergeTourStopsPreservingExisting = (
    prevStops: TourStopItem[],
    incomingStops: TourStopItem[]
  ): { merged: TourStopItem[]; addedCount: number; updatedCount: number } => {
    const result = [...prevStops];
    let addedCount = 0;
    let updatedCount = 0;

    for (const incoming of incomingStops) {
      const incomingCandidate = {
        headliner: incoming.title || tourHeadliner,
        show_date: incoming.show_date,
        date: incoming.show_date,
        city: incoming.city,
        venue_name: incoming.venue_name,
      };
      const matchIdx = result.findIndex((existing) =>
        areSameCanonicalStop(
          {
            headliner: existing.title || tourHeadliner,
            show_date: existing.show_date,
            date: existing.show_date,
            city: existing.city,
            venue_name: existing.venue_name,
          },
          incomingCandidate,
          { allowVenueHeadlinerFallback: true }
        )
      );

      if (matchIdx !== -1) {
        const prev = result[matchIdx];
        const prevVenueGeneric =
          !prev.venue_name ||
          prev.venue_name.toLowerCase().includes('tba') ||
          prev.venue_name.toLowerCase() === 'live venue';
        result[matchIdx] = {
          ...prev,
          id: prev.id,
          existingShowId: prev.existingShowId || incoming.existingShowId,
          title: incoming.title || prev.title,
          show_date: incoming.show_date || prev.show_date,
          end_date: incoming.end_date || prev.end_date,
          venue_name:
            prevVenueGeneric && incoming.venue_name && !incoming.venue_name.toLowerCase().includes('live venue')
              ? incoming.venue_name
              : incoming.venue_name && !incoming.venue_name.toLowerCase().includes('live venue')
              ? incoming.venue_name
              : prev.venue_name || incoming.venue_name,
          street_address: incoming.street_address || prev.street_address,
          city: incoming.city || prev.city,
          state: incoming.state || prev.state,
          country: incoming.country || prev.country,
          capacity: incoming.capacity || prev.capacity,
          doors_time: incoming.doors_time || prev.doors_time,
          set_time: incoming.set_time || prev.set_time,
          door_price: incoming.door_price || prev.door_price,
          presale_price: incoming.presale_price || prev.presale_price,
          age_policy: incoming.age_policy || prev.age_policy,
          ticket_url: incoming.ticket_url || prev.ticket_url,
          ticket_tiers:
            incoming.ticket_tiers && incoming.ticket_tiers.length > 0
              ? incoming.ticket_tiers
              : prev.ticket_tiers,
          flyer_url: incoming.flyer_url || prev.flyer_url,
          source_url: incoming.source_url || prev.source_url,
          notes: incoming.notes || prev.notes,
          subgenres:
            incoming.subgenres && incoming.subgenres.length > 0
              ? incoming.subgenres
              : prev.subgenres,
          support_lineup:
            incoming.support_lineup && incoming.support_lineup.length > 0
              ? incoming.support_lineup
              : prev.support_lineup,
        };
        updatedCount++;
      } else {
        result.push(incoming);
        addedCount++;
      }
    }

    result.sort((a, b) => {
      if (!a.show_date && !b.show_date) return 0;
      if (!a.show_date) return 1;
      if (!b.show_date) return -1;
      return a.show_date.localeCompare(b.show_date);
    });

    return { merged: result, addedCount, updatedCount };
  };

  // Quick-Paste Tour Routing Handler
  const handleParseQuickPasteStops = () => {
    const parsed = parsePastedTourRoutingText(quickPasteText, quickPasteYear);
    if (parsed.length === 0) {
      triggerNotification?.(
        '⚠️ Could not detect tour dates. Format each line like: "2/11 Washington, DC - Pearl Street Warehouse"'
      );
      return;
    }

    let summary = { addedCount: parsed.length, updatedCount: 0 };
    setTourStops((prev) => {
      const res = mergeTourStopsPreservingExisting(prev, parsed);
      summary = { addedCount: res.addedCount, updatedCount: res.updatedCount };
      return res.merged;
    });
    const lastStop = parsed[parsed.length - 1];
    if (lastStop?.show_date) {
      setStopDate(addDaysToIsoDate(lastStop.show_date, 1));
    }
    setQuickPasteText('');
    setIsQuickPasteOpen(false);
    if (summary.updatedCount > 0) {
      triggerNotification?.(
        `✅ Added ${summary.addedCount} new ${summary.addedCount === 1 ? 'stop' : 'stops'} & matched ${summary.updatedCount} existing ${summary.updatedCount === 1 ? 'date' : 'dates'}!`
      );
    } else {
      triggerNotification?.(`✅ Parsed and added ${parsed.length} tour stops!`);
    }
  };

  const handleRemoveTourStop = (id: string) => {
    setTourStops((prev) => prev.filter((s) => s.id !== id));
  };

  const handleUpdateTourStopDate = (id: string, nextDate: string) => {
    if (!nextDate) return;
    setTourStops((prev) =>
      prev.map((s) => {
        if (s.id !== id) return s;
        const nextEnd = s.end_date && s.end_date > nextDate ? s.end_date : undefined;
        return {
          ...s,
          show_date: nextDate,
          ...(nextEnd ? { end_date: nextEnd } : { end_date: undefined }),
        };
      })
    );
  };

  const handleShiftAllPastStopsNextYear = () => {
    setTourStops((prev) =>
      prev.map((s) => {
        if (!isShowPastOrEnded({ date: s.show_date, end_date: s.end_date })) return s;
        const shiftedStart = shiftIsoDateYear(s.show_date, 1);
        const shiftedEnd = s.end_date ? shiftIsoDateYear(s.end_date, 1) : undefined;
        return {
          ...s,
          show_date: shiftedStart,
          ...(shiftedEnd ? { end_date: shiftedEnd } : {}),
        };
      })
    );
    triggerNotification?.('Updated past tour stop dates to next year.');
  };

  // Smart Upsert / Non-Destructive JSON Auto-Fill Handlers
  const handleApplyJsonToSingle = (
    imported: NormalizedShowImport,
    diffEntry?: ShowImportDiffEntry
  ) => {
    setActiveTab('single');
    const mergedForm = mergeNonDestructiveSingleForm(
      {
        name,
        subgenresInput,
        festivalName,
        isMultiDayFest,
        date,
        endDate,
        doorsTime,
        setTime,
        supportBands,
        venueName,
        venueAddress,
        city,
        stateProvince,
        country,
        capacity,
        dayOfShowPrice,
        presalePrice,
        ageRestriction,
        externalTicketUrl,
        ticketTiers,
        flyerUrl,
        sourceUrl,
        showNotes,
      },
      imported,
      defaultLocation.country || 'United States'
    );

    setName(mergedForm.name);
    setSubgenresInput(mergedForm.subgenresInput);
    setFestivalName(mergedForm.festivalName);
    setIsMultiDayFest(mergedForm.isMultiDayFest);
    setDate(mergedForm.date);
    setEndDate(mergedForm.endDate);
    setDoorsTime(mergedForm.doorsTime);
    setSetTime(mergedForm.setTime);
    setSupportBands(mergedForm.supportBands);
    setVenueName(mergedForm.venueName);
    setVenueAddress(mergedForm.venueAddress);
    setCity(mergedForm.city);
    setStateProvince(mergedForm.stateProvince);
    setCountry(mergedForm.country);
    setCapacity(mergedForm.capacity);
    setDayOfShowPrice(mergedForm.dayOfShowPrice);
    setPresalePrice(mergedForm.presalePrice);
    setAgeRestriction(mergedForm.ageRestriction);
    setExternalTicketUrl(mergedForm.externalTicketUrl);
    setTicketTiers(mergedForm.ticketTiers);
    setFlyerUrl(mergedForm.flyerUrl);
    setSourceUrl(mergedForm.sourceUrl);
    setShowNotes(mergedForm.showNotes);

    if (diffEntry?.matchedVenue?.id && !venueId) {
      setVenueId(String(diffEntry.matchedVenue.id));
    }

    // Bidirectional venue stub address fill (non-blocking, non-destructive)
    if (diffEntry?.willUpdateVenueAddress && diffEntry.matchedVenue?.id && diffEntry.effectiveStreetAddress) {
      void fillMissingVenueStubAddress(
        diffEntry.matchedVenue as Record<string, any>,
        diffEntry.effectiveStreetAddress
      );
      setVenueCatalog((prev) =>
        prev.map((v) =>
          v.id && String(v.id) === String(diffEntry.matchedVenue?.id) && !v.street_address
            ? { ...v, street_address: diffEntry.effectiveStreetAddress }
            : v
        )
      );
    }

    const hasLineupData = Boolean(
      mergedForm.festivalName ||
        mergedForm.supportBands.length > 0 ||
        mergedForm.flyerUrl ||
        mergedForm.subgenresInput ||
        mergedForm.sourceUrl ||
        mergedForm.showNotes
    );
    const hasAdvancedData = Boolean(
      mergedForm.venueAddress ||
        mergedForm.capacity ||
        mergedForm.ticketTiers.length > 0 ||
        (mergedForm.country && mergedForm.country.toLowerCase() !== 'united states')
    );
    const hasTicketsData = Boolean(
      mergedForm.dayOfShowPrice ||
        mergedForm.presalePrice ||
        mergedForm.ageRestriction ||
        mergedForm.externalTicketUrl ||
        hasAdvancedData
    );

    setShowAdvancedSingle(hasAdvancedData);
    setOpenSingleSections({
      core: true,
      lineup: hasLineupData,
      tickets: hasTicketsData,
    });
    setIsJsonImportOpen(false);

    const summaryLocation = [mergedForm.city, mergedForm.stateProvince].filter(Boolean).join(', ');
    const actionLabel = diffEntry?.status === 'update' ? 'Merged into Single Show' : 'Auto-filled Single Show';
    triggerNotification?.(
      `${actionLabel}${mergedForm.name ? `: ${mergedForm.name}` : ''}${
        mergedForm.date ? ` (${mergedForm.date}${summaryLocation ? ` · ${summaryLocation}` : ''})` : ''
      }.${diffEntry?.filledAddressFromVenue ? ' Venue address auto-filled.' : ''}`
    );
  };

  const handleApplyJsonToTourBatch = (
    importedShows: NormalizedShowImport[],
    mode: 'append' | 'replace',
    diffEntries?: ShowImportDiffEntry[]
  ) => {
    const derived = deriveTourBatchFromImportedShows(importedShows);
    if (derived.stops.length === 0) {
      triggerNotification?.('No valid tour stops found in the pasted JSON.');
      return;
    }

    // Trigger non-destructive bidirectional address backfill on matching venue stubs missing addresses
    let venueBackfillCount = 0;
    if (Array.isArray(diffEntries)) {
      const updatedIds = new Map<string, string>();
      for (const entry of diffEntries) {
        if (entry.willUpdateVenueAddress && entry.matchedVenue?.id && entry.effectiveStreetAddress) {
          const vid = String(entry.matchedVenue.id);
          if (!updatedIds.has(vid)) {
            updatedIds.set(vid, entry.effectiveStreetAddress);
            venueBackfillCount += 1;
            void fillMissingVenueStubAddress(
              entry.matchedVenue as Record<string, any>,
              entry.effectiveStreetAddress
            );
          }
        }
      }
      if (updatedIds.size > 0) {
        setVenueCatalog((prev) =>
          prev.map((v) => {
            const addr = v.id ? updatedIds.get(String(v.id)) : undefined;
            return addr && !v.street_address ? { ...v, street_address: addr } : v;
          })
        );
      }
    }

    setActiveTab('tour');

    if (derived.headliner && (mode === 'replace' || !tourHeadliner.trim())) {
      setTourHeadliner(derived.headliner);
    }
    if (derived.packageName && (mode === 'replace' || !tourPackageName.trim())) {
      setTourPackageName(derived.packageName);
    }
    if (derived.flyerUrl && (mode === 'replace' || !tourFlyerUrl.trim())) {
      setTourFlyerUrl(derived.flyerUrl);
    }
    if (derived.supportBands.length > 0) {
      setTourSupportBands((prev) => {
        if (mode === 'replace' || prev.length === 0) return derived.supportBands;
        const seen = new Set(prev.map((b) => b.toLowerCase()));
        const merged = [...prev];
        for (const band of derived.supportBands) {
          if (!seen.has(band.toLowerCase())) {
            seen.add(band.toLowerCase());
            merged.push(band);
          }
        }
        return merged;
      });
    }
    if (derived.subgenres.length > 0 && (mode === 'replace' || !tourSubgenresInput.trim())) {
      setTourSubgenresInput(derived.subgenres.join(', '));
    }
    if (derived.sourceUrl && (mode === 'replace' || !tourSourceUrl.trim())) {
      setTourSourceUrl(derived.sourceUrl);
    }
    if (derived.notes && (mode === 'replace' || !tourNotes.trim())) {
      setTourNotes(derived.notes);
    }

    setTourStops((prev) => {
      if (mode === 'replace') {
        return [...derived.stops].sort((a, b) => {
          if (!a.show_date && !b.show_date) return 0;
          if (!a.show_date) return 1;
          if (!b.show_date) return -1;
          return a.show_date.localeCompare(b.show_date);
        });
      }
      return mergeTourStopsPreservingExisting(prev, derived.stops).merged;
    });

    const lastDatedStop = [...derived.stops].reverse().find((s) => Boolean(s.show_date));
    if (lastDatedStop?.show_date) {
      setStopDate(addDaysToIsoDate(lastDatedStop.show_date, 1));
    }

    setIsJsonImportOpen(false);
    triggerNotification?.(
      `Merged ${derived.stops.length} tour ${derived.stops.length === 1 ? 'stop' : 'stops'} from JSON${
        derived.headliner ? ` (${derived.headliner})` : ''
      }.${venueBackfillCount > 0 ? ` Backfilled ${venueBackfillCount} venue address${venueBackfillCount === 1 ? '' : 'es'}.` : ''}`
    );
  };

  // Submit Handler for Single Show Tab
  const handleSingleShowSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    const headlinerVal = name.trim();
    if (!headlinerVal) {
      triggerNotification?.('⚠️ Please provide a band / headliner name.');
      return;
    }
    if (!date) {
      triggerNotification?.('⚠️ Please choose a show date.');
      return;
    }
    if (isMultiDayFest && endDate && endDate < date) {
      triggerNotification?.('⚠️ Festival end date cannot be earlier than the start date.');
      return;
    }
    if (!city.trim()) {
      triggerNotification?.('⚠️ City is required.');
      return;
    }

    const explicitVenueName = venueName.trim();
    const explicitVenueAddress = venueAddress.trim();
    const explicitCapacity = capacity.trim() ? parseInt(capacity.trim(), 10) : undefined;
    const trimmedFestival = festivalName.trim();
    const effectiveEndDate = isMultiDayFest && endDate && endDate > date ? endDate : undefined;
    const isMultiDayFestivalSubmission = Boolean((isMultiDayFest || effectiveEndDate) && trimmedFestival);

    const finalShowName = isMultiDayFestivalSubmission
      ? trimmedFestival
      : trimmedFestival
      ? `${headlinerVal} (${trimmedFestival})`
      : headlinerVal;

    const formattedSupportLineup = supportBands.map((bandName) => ({
      band_name: bandName,
      set_duration: '35 mins',
    }));

    const validTiers = ticketTiers
      .filter(
        (t) =>
          String(t.name || '').trim().length > 0 &&
          Number.isFinite(Number(t.price)) &&
          Number(t.price) >= 0
      )
      .map((t, idx) => ({
        ...t,
        id: t.id || `tier_${idx}_${Date.now()}`,
        name: String(t.name).trim(),
        price: Number(t.price),
        capacity:
          Number.isFinite(Number(t.capacity)) && Number(t.capacity) > 0 ? Number(t.capacity) : 0,
        sold: Number.isFinite(Number(t.sold)) && Number(t.sold) >= 0 ? Number(t.sold) : 0,
        description: t.description?.trim() || undefined,
        includesMerch: Boolean(t.includesMerch),
      }));

    const cleanDos = dayOfShowPrice.trim();
    const cleanPresale = presalePrice.trim();
    let computedPrice = 'Free';
    if (cleanDos && cleanPresale) {
      computedPrice = `$${cleanPresale.replace(/^\$/, '')} adv / $${cleanDos.replace(/^\$/, '')} dos`;
    } else if (cleanDos) {
      computedPrice =
        cleanDos.startsWith('$') ||
        cleanDos.toLowerCase().includes('free') ||
        cleanDos.toLowerCase().includes('cover')
          ? cleanDos
          : `$${cleanDos}`;
    } else if (cleanPresale) {
      computedPrice = `$${cleanPresale.replace(/^\$/, '')} adv`;
    } else if (validTiers.length > 0) {
      const lowestTier = Math.min(...validTiers.map((t) => t.price));
      computedPrice = validTiers.length > 1 ? `From $${lowestTier}` : `$${lowestTier}`;
    } else if (externalTicketUrl.trim()) {
      computedPrice = 'External Tickets';
    }

    const parsedSubgenres = subgenresInput
      .split(/[,;\n]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const cleanSourceUrl = sourceUrl.trim();
    const cleanNotes = showNotes.trim();

    const resolvedCityVal = city.trim() || stateProvince.trim() || 'Austin, TX';
    const resolvedVenueVal = explicitVenueName || explicitVenueAddress || 'Live Stage';

    // On create, match existing canonical stops (date | city | venue + co-headliner fallback)
    // before generating a brand-new UUID so single-show saves merge cleanly with tour stops.
    const matchedExistingShow = editingShow
      ? editingShow
      : findCanonicalMatchingShow(
          allExistingShowsCache,
          {
            headliner: headlinerVal,
            date,
            show_date: date,
            city: resolvedCityVal,
            venue_name: resolvedVenueVal,
            venue: resolvedVenueVal,
          },
          { allowVenueHeadlinerFallback: true }
        );

    const preservedTourSlug =
      extractCanonicalTourSlug(editingShow) ||
      extractCanonicalTourSlug(matchedExistingShow) ||
      undefined;
    const preservedTourId =
      extractCanonicalTourId(editingShow) ||
      extractCanonicalTourId(matchedExistingShow) ||
      undefined;
    const preservedTourName =
      trimmedFestival ||
      matchedExistingShow?.tour_name ||
      matchedExistingShow?.festival_name ||
      undefined;

    const showId = matchedExistingShow?.id
      ? ensureUUID(matchedExistingShow.id)
      : generateUUID();

    const basePayload = {
      id: showId,
      name: finalShowName,
      show_name: finalShowName,
      headliner: headlinerVal,
      festival_name: preservedTourName,
      tour_name: preservedTourName,
      ...(preservedTourSlug ? { tour_group_slug: preservedTourSlug } : {}),
      ...(preservedTourId ? { tour_id: preservedTourId } : {}),
      genre:
        parsedSubgenres.length > 0
          ? parsedSubgenres.join(', ')
          : matchedExistingShow?.genre || undefined,
      subgenres: parsedSubgenres.length > 0 ? parsedSubgenres : undefined,
      date,
      show_date: date,
      end_date: effectiveEndDate,
      endDate: effectiveEndDate,
      doors_time: doorsTime || matchedExistingShow?.doors_time || undefined,
      set_time: setTime || matchedExistingShow?.set_time || undefined,
      venue_name: resolvedVenueVal,
      venue_address: explicitVenueAddress || matchedExistingShow?.venue_address || undefined,
      venue: explicitVenueName || explicitVenueAddress || `${headlinerVal} Local Stage`,
      venue_id: venueId || matchedExistingShow?.venue_id || undefined,
      venue_source: venueSource || matchedExistingShow?.venue_source || undefined,
      capacity: explicitCapacity || matchedExistingShow?.capacity || undefined,
      venue_capacity: explicitCapacity || matchedExistingShow?.venue_capacity || undefined,
      expected_attendance: explicitCapacity || matchedExistingShow?.expected_attendance || undefined,
      city: resolvedCityVal,
      state_province: stateProvince.trim() || matchedExistingShow?.state_province || undefined,
      state: stateProvince.trim() || matchedExistingShow?.state || undefined,
      country: country.trim() || matchedExistingShow?.country || undefined,
      day_of_show_price: cleanDos || undefined,
      presale_price: cleanPresale || undefined,
      age_restriction: ageRestriction,
      age: ageRestriction,
      safety_code: safetyCode.trim() || undefined,
      price: computedPrice,
      ticket_price: cleanDos ? parseFloat(cleanDos.replace(/[^0-9.]/g, '')) || undefined : undefined,
      ticket_tiers: validTiers,
      external_ticket_url: externalTicketUrl.trim() || undefined,
      ticket_url: externalTicketUrl.trim() || undefined,
      flyer_url: flyerUrl || undefined,
      source_url: cleanSourceUrl || undefined,
      notes: cleanNotes || undefined,
      support_lineup: formattedSupportLineup,
      support_bands: supportBands.join(', '),
      is_time_24h: isTime24Hour,
      is_community_submitted: true,
      additional_notes: JSON.stringify({
        festival_name: preservedTourName,
        tour_name: preservedTourName,
        tour_title: preservedTourName,
        ...(preservedTourSlug ? { tour_group_slug: preservedTourSlug } : {}),
        ...(preservedTourId ? { tour_id: preservedTourId } : {}),
        format: isMultiDayFest ? 'multi_day' : 'single_night',
        end_date: effectiveEndDate,
        flyer_url: flyerUrl && !flyerUrl.startsWith('data:image/') ? flyerUrl : undefined,
        ...(parsedSubgenres.length > 0 ? { subgenres: parsedSubgenres } : {}),
        ...(cleanSourceUrl ? { source_url: cleanSourceUrl } : {}),
        ...(cleanNotes ? { notes: cleanNotes } : {}),
        ...(validTiers.length > 0 ? { ticket_tiers: validTiers } : {}),
      }),
      created_at: matchedExistingShow?.created_at || new Date().toISOString(),
    };

    const showPayload =
      !editingShow && matchedExistingShow
        ? mergeCanonicalShowRecords(matchedExistingShow, basePayload)
        : basePayload;

    onSubmit(showPayload);
  };

  // Batch Creation Handler for Tour Dates Tab
  const handleBatchCreateTour = async () => {
    const headlinerVal = tourHeadliner.trim();
    if (!headlinerVal) {
      triggerNotification?.('⚠️ Please enter the Headliner / Main Touring Artist.');
      return;
    }
    if (tourStops.length === 0) {
      triggerNotification?.('⚠️ Please add at least one tour stop date before creating events.');
      return;
    }

    setIsBatchCreating(true);
    let createdCount = 0;
    let updatedCount = 0;
    const activeTourName = tourPackageName.trim() || `${headlinerVal} Tour`;
    const activeTourGroupSlug =
      loadedTourGroup?.tourGroupSlug || buildTourGroupSlug(headlinerVal, activeTourName);
    const sharedSupport = tourSupportBands.join(', ');
    const sharedLineup = tourSupportBands.map((b) => ({ band_name: b, set_duration: '35 mins' }));
    const effectivePosterApplyMode: TourPosterApplyMode = loadedTourGroup
      ? posterApplyMode
      : 'overwrite-all';

    try {
      // Upload shared tour flyer ONCE before creating/updating stops so all dates share a single Storage URL
      let sharedTourFlyerUrl = typeof tourFlyerUrl === 'string' ? tourFlyerUrl.trim() : '';
      if (sharedTourFlyerUrl && sharedTourFlyerUrl.startsWith('data:')) {
        try {
          sharedTourFlyerUrl = await uploadShowFlyerToStorage(
            sharedTourFlyerUrl,
            'community_tour',
            activeTourName
          );
        } catch {
          sharedTourFlyerUrl = '';
        }
      }
      const existingFlyerUploadCache = new Map<string, string>();

      const existingShowsById = new Map<string, any>();
      const registerExistingShow = (val: any) => {
        if (!val || typeof val !== 'object') return;
        const idKey = String(val.id || '').trim().toLowerCase();
        if (idKey) {
          existingShowsById.set(idKey, { ...(existingShowsById.get(idKey) || {}), ...val });
        }
      };

      allExistingShowsCache.forEach(registerExistingShow);
      try {
        const mergedLive = await loadAllMergedShows(getSupabase());
        if (Array.isArray(mergedLive)) mergedLive.forEach(registerExistingShow);
      } catch (_) {}
      try {
        await showsStore.iterate((val: any) => registerExistingShow(val));
      } catch (_) {}
      const existingShowsList = Array.from(existingShowsById.values());

      const batchVenueCache = new Map<string, Promise<EnsureBlackBookVenueResult>>();
      const createdStubIds = new Set<string>();
      let lastCreatedStubVenue: Record<string, any> | null = null;
      const isMultiStopBatch = tourStops.length > 1;
      const batchShowPayloads: any[] = [];

      const resolveStopVenue = (stop: TourStopItem, existingShow?: any) => {
        const vName = String(stop.venue_name || '').trim();
        const vCity = String(stop.city || existingShow?.city || '').trim();
        const vState = String(stop.state || existingShow?.state_province || existingShow?.state || '').trim();
        if (!vName || !vCity || isPlaceholderVenueNameClient(vName)) {
          return Promise.resolve<EnsureBlackBookVenueResult>({
            venueId: existingShow?.venue_id || null,
            venue: null,
            matched: false,
            created: false,
            skipped: true,
          });
        }
        const key = `${vName.toLowerCase()}|${vCity.toLowerCase()}|${vState.toLowerCase()}`;
        const existingPromise = batchVenueCache.get(key);
        if (existingPromise) return existingPromise;
        const p = upsertVenueStubFromShow(
          {
            venue_name: vName,
            venue_address: stop.street_address || existingShow?.venue_address || undefined,
            city: vCity,
            state_province: vState,
            country: stop.country || existingShow?.country || 'United States',
            venue_id: existingShow?.venue_id,
          },
          {
            source: 'community_show_seed',
            preferLocalCache: isMultiStopBatch,
            deferBroadcast: isMultiStopBatch,
          }
        );
        batchVenueCache.set(key, p);
        return p;
      };

      for (const stop of tourStops) {
        const stopHeadliner = stop.title?.trim() || headlinerVal;
        const existingShow =
          (stop.existingShowId
            ? existingShowsById.get(stop.existingShowId.toLowerCase())
            : undefined) ||
          findMatchingExistingShowForBatchStop(
            existingShowsList,
            stopHeadliner,
            stop.show_date,
            stop.city,
            stop.venue_name
          );

        const isUpdatingExisting = Boolean(existingShow?.id || stop.existingShowId);
        const showId = ensureUUID(existingShow?.id || stop.existingShowId || generateUUID());
        const venueVal =
          stop.venue_name || existingShow?.venue_name || existingShow?.venue || 'Live Venue';
        const finalName = `${stopHeadliner} at ${venueVal}`;

        let resolvedStopVenueId: string | undefined = existingShow?.venue_id || undefined;
        let resolvedStopVenueSource: string | undefined = existingShow?.venue_source || undefined;
        let resolvedStopVenueAddress: string | undefined =
          stop.street_address || existingShow?.venue_address || undefined;
        try {
          const stubResult = await resolveStopVenue(stop, existingShow);
          if (stubResult.venueId) {
            resolvedStopVenueId = stubResult.venueId;
            resolvedStopVenueSource = stubResult.created ? 'auto-stubbed' : 'matched-blackbook';
            if (!resolvedStopVenueAddress && stubResult.venue) {
              const stubAddr = extractStreetAddress(stubResult.venue);
              if (stubAddr) resolvedStopVenueAddress = stubAddr;
            }
            if (stubResult.created) {
              createdStubIds.add(stubResult.venueId);
              if (stubResult.venue) {
                lastCreatedStubVenue = stubResult.venue;
              }
            }
          }
        } catch (_) {}

        let resolvedStopFlyer: string | undefined = resolveBatchStopFlyer({
          stopFlyer: stop.flyer_url,
          sharedTourFlyer: sharedTourFlyerUrl,
          existingShowFlyer: existingShow?.flyer_url || existingShow?.flyerUrl,
          posterApplyMode: effectivePosterApplyMode,
        });
        if (resolvedStopFlyer && resolvedStopFlyer.startsWith('data:')) {
          const cachedExisting = existingFlyerUploadCache.get(resolvedStopFlyer);
          if (cachedExisting) {
            resolvedStopFlyer = cachedExisting;
          } else {
            try {
              const uploadedExisting = await uploadShowFlyerToStorage(resolvedStopFlyer, showId, activeTourName);
              existingFlyerUploadCache.set(resolvedStopFlyer, uploadedExisting);
              resolvedStopFlyer = uploadedExisting;
            } catch {
              resolvedStopFlyer = undefined;
            }
          }
        }
        const resolvedStopEndDate = stop.end_date || existingShow?.end_date || undefined;
        const stopSupportList =
          loadedTourGroup && tourSupportBands.length > 0
            ? tourSupportBands
            : stop.support_lineup && stop.support_lineup.length > 0
            ? stop.support_lineup
            : tourSupportBands;
        const stopSupportJoined = stopSupportList.join(', ');
        const stopLineupObjects = stopSupportList.map((b) => ({
          band_name: b,
          set_duration: '35 mins',
        }));
        const parsedTourSubgenres = tourSubgenresInput
          .split(/[,;\n]+/)
          .map((s) => s.trim())
          .filter(Boolean);
        const stopSubgenres =
          loadedTourGroup && parsedTourSubgenres.length > 0
            ? parsedTourSubgenres
            : stop.subgenres && stop.subgenres.length > 0
            ? stop.subgenres
            : parsedTourSubgenres;
        const stopSourceUrl = stop.source_url?.trim() || tourSourceUrl.trim() || undefined;
        const stopNotes = stop.notes?.trim() || tourNotes.trim() || undefined;
        const stopCapacity = stop.capacity ? parseInt(stop.capacity, 10) || undefined : undefined;
        const stopDos = stop.door_price?.trim() || existingShow?.day_of_show_price || undefined;
        const stopPresale = stop.presale_price?.trim() || existingShow?.presale_price || undefined;
        const stopComputedPrice =
          stopDos && stopPresale
            ? `$${stopPresale.replace(/^\$/, '')} adv / $${stopDos.replace(/^\$/, '')} dos`
            : stopDos || (stopPresale ? `$${stopPresale.replace(/^\$/, '')} adv` : existingShow?.price || 'Cover at Door');
        const stopTiers =
          stop.ticket_tiers && stop.ticket_tiers.length > 0
            ? stop.ticket_tiers
            : existingShow?.ticket_tiers;

        const {
          isPast: _staleIsPast,
          isArchived: _staleIsArchived,
          is_past: _staleIsPastSnake,
          completed: _staleCompleted,
          ...safeExisting
        } = existingShow || {};
        const rawStopPayload: any = {
          ...safeExisting,
          id: showId,
          creator_id: existingShow?.creator_id,
          name: finalName,
          show_name: finalName,
          headliner: stopHeadliner,
          festival_name: activeTourName,
          tour_name: activeTourName,
          tour_group_slug: activeTourGroupSlug,
          ...(extractCanonicalTourId(existingShow)
            ? { tour_id: extractCanonicalTourId(existingShow) }
            : {}),
          genre: stopSubgenres.length > 0 ? stopSubgenres.join(', ') : existingShow?.genre || undefined,
          subgenres: stopSubgenres.length > 0 ? stopSubgenres : undefined,
          date: stop.show_date,
          show_date: stop.show_date,
          status: 'Active',
          ...(resolvedStopEndDate
            ? { end_date: resolvedStopEndDate, endDate: resolvedStopEndDate }
            : {}),
          doors_time: stop.doors_time || existingShow?.doors_time || '19:00',
          set_time: stop.set_time || existingShow?.set_time || '20:00',
          venue_name: venueVal,
          venue_address: resolvedStopVenueAddress || undefined,
          venue: venueVal,
          venue_id: resolvedStopVenueId,
          venue_source: resolvedStopVenueSource,
          capacity: stopCapacity || existingShow?.capacity || undefined,
          venue_capacity: stopCapacity || existingShow?.venue_capacity || undefined,
          city: (stop.city && String(stop.city).trim()) || existingShow?.city || 'Austin, TX',
          state_province: stop.state || existingShow?.state_province || undefined,
          state: stop.state || existingShow?.state || undefined,
          country: stop.country || existingShow?.country || 'United States',
          price: stopComputedPrice,
          day_of_show_price: stopDos || existingShow?.day_of_show_price || 'Cover at Door',
          presale_price: stopPresale,
          age_restriction: stop.age_policy || existingShow?.age_restriction || 'All Ages',
          age: stop.age_policy || existingShow?.age || 'All Ages',
          ticket_tiers: stopTiers,
          ticket_url: stop.ticket_url || existingShow?.ticket_url || undefined,
          external_ticket_url:
            stop.ticket_url || existingShow?.external_ticket_url || undefined,
          flyer_url: resolvedStopFlyer,
          flyerUrl: resolvedStopFlyer,
          source_url: stopSourceUrl,
          notes: stopNotes,
          support_bands: stopSupportJoined || sharedSupport || existingShow?.support_bands,
          support_lineup: stopLineupObjects.length > 0 ? stopLineupObjects : existingShow?.support_lineup,
          is_community_submitted: true,
          additional_notes: JSON.stringify({
            tour_name: activeTourName,
            tour_title: activeTourName,
            tour_group_slug: activeTourGroupSlug,
            ...(resolvedStopEndDate ? { end_date: resolvedStopEndDate } : {}),
            ...(stopSubgenres.length > 0 ? { subgenres: stopSubgenres } : {}),
            ...(stopSourceUrl ? { source_url: stopSourceUrl } : {}),
            ...(stopNotes ? { notes: stopNotes } : {}),
            ...(stopTiers && stopTiers.length > 0 ? { ticket_tiers: stopTiers } : {}),
            stop_id: showId,
            flyer_url:
              resolvedStopFlyer && !resolvedStopFlyer.startsWith('data:image/')
                ? resolvedStopFlyer
                : undefined,
          }),
          created_at: existingShow?.created_at || new Date().toISOString(),
          updated_at: new Date().toISOString(),
        };

        const showPayload = existingShow
          ? {
              ...mergeCanonicalShowRecords(existingShow, rawStopPayload),
              id: showId,
              headliner: stopHeadliner,
              festival_name: activeTourName,
              tour_name: activeTourName,
              tour_group_slug: activeTourGroupSlug,
              updated_at: new Date().toISOString(),
            }
          : rawStopPayload;

        await showsStore.setItem(showId, showPayload);
        batchShowPayloads.push(showPayload);

        if (isUpdatingExisting) {
          updatedCount++;
        } else {
          createdCount++;
        }
      }

      // Persist local extended metadata & created IDs in a single batched storage write
      try {
        const rawExt = localStorage.getItem('nexus_core_shows_extended');
        const extMap = rawExt ? JSON.parse(rawExt) : {};
        const rawCreated = localStorage.getItem('nexus_created_show_ids');
        const createdList: string[] = rawCreated ? JSON.parse(rawCreated) : [];
        const createdSet = new Set(createdList);
        for (const payload of batchShowPayloads) {
          extMap[payload.id] = { ...payload, _pendingCloudSync: true };
          if (!createdSet.has(payload.id)) {
            createdList.push(payload.id);
            createdSet.add(payload.id);
          }
        }
        localStorage.setItem('nexus_core_shows_extended', JSON.stringify(extMap));
        localStorage.setItem('nexus_created_show_ids', JSON.stringify(createdList));
      } catch (_) {}

      // Sync the full tour batch in chunked multi-row Supabase upserts (1–2 REST calls instead of N calls)
      const batchSyncResult = await syncCommunityShowsBatchToCloud(batchShowPayloads, {
        deferInvalidation: true,
        skipVenueStub: true,
      });

      if (isMultiStopBatch && createdStubIds.size > 0) {
        flushBlackBookVenuesInvalidation(lastCreatedStubVenue, true);
      }
      if (!isEgressCircuitBreakerActive()) {
        invalidateSupabaseQueryCache('shows:');
      }
      window.dispatchEvent(new CustomEvent('COMMUNITY_SHOWS_UPDATED'));
      window.dispatchEvent(new CustomEvent('COMMUNITY_SHOWS_SYNC_STATUS_CHANGED'));
      const stubCount = createdStubIds.size;
      const stubSummary =
        stubCount > 0
          ? ` Added ${stubCount} new venue stub${stubCount === 1 ? '' : 's'} to Black Book — edit details anytime via Edit Place.`
          : '';
      const totalProcessed = updatedCount + createdCount;
      const pendingCount = Math.max(0, batchSyncResult.total - batchSyncResult.syncedCount);
      if (pendingCount > 0) {
        const firstErr = batchSyncResult.results.find((r) => !r.synced && r.error)?.error;
        const reason =
          firstErr?.code === 'AUTH_REQUIRED'
            ? 'Sign in to publish globally'
            : firstErr?.message || 'Cloud sync queued';
        triggerNotification?.(
          `⚠️ Saved ${totalProcessed} tour ${totalProcessed === 1 ? 'stop' : 'stops'} — ${batchSyncResult.syncedCount} synced to cloud, ${pendingCount} pending locally (${reason}).${stubSummary}`
        );
      } else {
        const actionSummary =
          updatedCount > 0 && createdCount > 0
            ? `Updated ${updatedCount} existing ${updatedCount === 1 ? 'stop' : 'stops'} & added ${createdCount} new ${createdCount === 1 ? 'stop' : 'stops'} on ${activeTourName}!`
            : updatedCount > 0
            ? `Updated all ${updatedCount} connected tour ${updatedCount === 1 ? 'stop' : 'stops'} on ${activeTourName}!`
            : `Successfully created ${createdCount} tour show ${createdCount === 1 ? 'event' : 'events'}!`;
        triggerNotification?.(`🎉 ${actionSummary}${stubSummary}`);
      }

      if (tourStops.length > 0) {
        onSubmit({
          id: 'sh_batch_completed',
          _isBatch: true,
          count: totalProcessed,
        });
      }
      onClose();
    } catch (err) {
      console.error('Failed to create tour dates batch:', err);
      triggerNotification?.('⚠️ Failed to save all tour dates. Please try again.');
    } finally {
      setIsBatchCreating(false);
    }
  };

  const singleHeadlinerSuggestions =
    activeAutocompleteField === 'single-headliner' ? getFilteredBands(name, [name]) : [];
  const singleSupportSuggestions =
    activeAutocompleteField === 'single-support'
      ? getFilteredBands(newSupportBandInput, [name, ...supportBands])
      : [];
  const singleVenueSuggestions =
    activeAutocompleteField === 'single-venue' ? getFilteredVenues(venueName, city) : [];

  const tourHeadlinerSuggestions =
    activeAutocompleteField === 'tour-headliner'
      ? getFilteredBands(tourHeadliner, [tourHeadliner])
      : [];
  const tourSupportSuggestions =
    activeAutocompleteField === 'tour-support'
      ? getFilteredBands(newTourSupportInput, [tourHeadliner, ...tourSupportBands])
      : [];
  const tourVenueSuggestions =
    activeAutocompleteField === 'tour-venue' ? getFilteredVenues(stopVenue, stopCity) : [];

  const filteredExistingTours = useMemo(() => {
    const q = tourPickerSearch.trim().toLowerCase();
    if (!q) return existingTours.slice(0, 12);
    return existingTours
      .filter(
        (t) =>
          t.tourName.toLowerCase().includes(q) ||
          t.headliner.toLowerCase().includes(q) ||
          t.stops.some(
            (s) =>
              s.city.toLowerCase().includes(q) || s.venue_name.toLowerCase().includes(q)
          )
      )
      .slice(0, 12);
  }, [existingTours, tourPickerSearch]);

  const existingStopCountInBatch = useMemo(
    () => tourStops.filter((s) => Boolean(s.existingShowId)).length,
    [tourStops]
  );
  const newStopCountInBatch = tourStops.length - existingStopCountInBatch;

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-[100000] flex items-center justify-center p-2.5 sm:p-4 pb-14 sm:pb-6 bg-black/85 backdrop-blur-md animate-fadeIn">
        <motion.div
          initial={{ opacity: 0, scale: 0.96, y: 15 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.96, y: 15 }}
          className="relative w-full max-w-3xl bg-[#070709] border border-white/[0.08] rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[88vh] sm:max-h-[92vh]"
        >
          {/* Header */}
          <div className="flex items-center justify-between px-5 py-3.5 border-b border-white/[0.08] bg-[#0a0a0d]">
            <div className="flex items-center gap-3 min-w-0">
              <div className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 ${theme.iconBox}`}>
                <Ticket className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h3 className="text-sm font-black text-white tracking-wide font-mono uppercase truncate">
                  {loadedTourGroup && activeTab === 'tour'
                    ? 'Edit Full Tour (Batch)'
                    : editingShow
                    ? 'Edit Show Listing'
                    : isPromoterTheme
                    ? 'Post Show'
                    : 'Post Show Console'}
                </h3>
                <p className="text-[11px] text-zinc-400 truncate">
                  <span className={`font-mono font-semibold ${theme.accentText}`}>{theme.badgeLabel}</span>
                  <span className="mx-1.5 text-zinc-600">·</span>
                  <span>
                    {loadedTourGroup && activeTab === 'tour'
                      ? 'Update shared tour details or add remaining dates without removing existing stops'
                      : 'Publish a single concert date or batch-import a full multi-date tour'}
                  </span>
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close modal"
              className="text-zinc-400 hover:text-white p-1.5 rounded-lg hover:bg-white/[0.06] transition-colors cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Navigation Tab Switcher */}
          <div className="flex items-center justify-between border-b border-white/[0.08] bg-[#0a0a0d] px-5 pt-2">
            <div role="tablist" aria-label="Show creation mode" className="flex items-center gap-1.5">
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'single'}
                onClick={() => setActiveTab('single')}
                className={`pb-2.5 px-3.5 text-xs font-mono font-bold flex items-center gap-2 border-b-2 transition-all cursor-pointer ${
                  activeTab === 'single'
                    ? theme.tabActive
                    : 'border-transparent text-zinc-400 hover:text-zinc-200 hover:border-white/[0.14]'
                }`}
              >
                <Calendar className="w-3.5 h-3.5" />
                <span>{editingShow ? 'This Stop Only' : 'Single Show'}</span>
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'tour'}
                onClick={() => {
                  if (editingShow && connectedEditingTour && !loadedTourGroup) {
                    hydrateBatchFormFromTourGroup(connectedEditingTour, true);
                  } else {
                    setActiveTab('tour');
                  }
                }}
                className={`pb-2.5 px-3.5 text-xs font-mono font-bold flex items-center gap-2 border-b-2 transition-all cursor-pointer ${
                  activeTab === 'tour'
                    ? theme.tabActive
                    : 'border-transparent text-zinc-400 hover:text-zinc-200 hover:border-white/[0.14]'
                }`}
              >
                <Layers className="w-3.5 h-3.5" />
                <span>
                  {editingShow
                    ? connectedEditingTour && connectedEditingTour.stops.length > 1
                      ? 'Edit Full Tour'
                      : 'Tour Dates (Batch)'
                    : 'Tour Dates (Batch)'}
                </span>
                {(tourStops.length > 0 || (editingShow && (connectedEditingTour?.stops.length || 0) > 0)) && (
                  <span className={`ml-1 px-1.5 py-0.5 rounded-md text-[10px] border tabular-nums ${theme.tabCount}`}>
                    {tourStops.length > 0 ? tourStops.length : connectedEditingTour?.stops.length}
                  </span>
                )}
              </button>
            </div>

            <div className="flex items-center gap-3 pb-1.5 shrink-0">
              {bandCatalog.length > 0 && (
                <span className="hidden md:inline-block text-[10px] font-mono text-zinc-500 tabular-nums">
                  {bandCatalog.length} bands · {venueCatalog.length} venues
                </span>
              )}
              <button
                type="button"
                onClick={() => setIsJsonImportOpen((prev) => !prev)}
                aria-expanded={isJsonImportOpen}
                className={`px-2.5 py-1.5 rounded-lg font-mono text-[11px] font-bold inline-flex items-center gap-1.5 transition cursor-pointer border whitespace-nowrap shrink-0 ${
                  isJsonImportOpen
                    ? theme.pillActive
                    : 'bg-[#111116] hover:bg-white/[0.06] text-zinc-200 border-white/[0.09]'
                }`}
              >
                <FileJson className={`w-3.5 h-3.5 ${isJsonImportOpen ? '' : theme.accentText}`} />
                <span>Paste JSON</span>
              </button>
            </div>
          </div>

          {/* Shared Offline Paste JSON / Auto-Fill Panel (works for both Single Show & Tour Batch) */}
          {isJsonImportOpen && (
            <ShowJsonImportPanel
              activeTab={activeTab}
              canSwitchToTour={true}
              existingTourStopsCount={tourStops.length}
              existingShows={
                editingShow &&
                !allExistingShowsCache.some((s) => s?.id && editingShow?.id && s.id === editingShow.id)
                  ? [editingShow, ...allExistingShowsCache]
                  : allExistingShowsCache
              }
              existingVenues={venueCatalog}
              theme={{
                accentText: theme.accentText,
                accentSoftText: theme.accentSoftText,
                focusBorder: theme.focusBorder,
                pillActive: theme.pillActive,
                primaryBtn: theme.primaryBtn,
              }}
              onApplySingle={handleApplyJsonToSingle}
              onApplyTourBatch={handleApplyJsonToTourBatch}
              onClose={() => setIsJsonImportOpen(false)}
              triggerNotification={triggerNotification}
            />
          )}

          {/* ======================================================== */}
          {/* TAB A: SINGLE SHOW FORM                                   */}
          {/* ======================================================== */}
          {activeTab === 'single' && (
            <form
              onSubmit={(e) => {
                if (!name.trim() || !date || !city.trim()) {
                  setOpenSingleSections((prev) => ({ ...prev, core: true }));
                }
                handleSingleShowSubmit(e);
              }}
              className="flex flex-col flex-1 min-h-0"
            >
              {/* Connected Tour Quick-Switch Banner when editing a show */}
              {editingShow && connectedEditingTour && (
                <div className={`px-4 sm:px-5 py-2.5 border-b border-white/[0.08] bg-[#0d0d11] flex items-center justify-between gap-3 flex-wrap shrink-0`}>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className={`inline-flex items-center gap-1 text-[10px] font-mono font-bold uppercase tracking-wider ${theme.accentText}`}>
                        <Layers className="w-3 h-3" />
                        {connectedEditingTour.stops.length > 1
                          ? `Connected Tour (${connectedEditingTour.stops.length} stops)`
                          : 'Expand Into Tour Batch'}
                      </span>
                      <span className="text-[11px] font-mono text-white font-semibold truncate">
                        {connectedEditingTour.tourName}
                      </span>
                      {connectedEditingTour.missingPosterCount > 0 && (
                        <span className="px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/35 text-amber-300 text-[10px] font-mono tabular-nums">
                          {connectedEditingTour.missingPosterCount} missing poster
                        </span>
                      )}
                    </div>
                    <p className="text-[10px] font-mono text-zinc-400 mt-0.5">
                      {connectedEditingTour.stops.length > 1
                        ? 'Apply a tour poster or shared lineup across all connected stops, or append remaining dates.'
                        : 'Open this show in the batch form to add the rest of the tour dates without losing this entry.'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => hydrateBatchFormFromTourGroup(connectedEditingTour, true)}
                    className={`px-3 py-1.5 rounded-lg font-mono text-[11px] font-bold flex items-center gap-1.5 transition cursor-pointer border whitespace-nowrap shrink-0 ${theme.pillActive} hover:brightness-110`}
                  >
                    <Layers className="w-3.5 h-3.5" />
                    <span>
                      {connectedEditingTour.stops.length > 1
                        ? `Edit All ${connectedEditingTour.stops.length} Stops`
                        : 'Add More Tour Dates'}
                    </span>
                  </button>
                </div>
              )}

              {/* PINNED COMPACT LIVE CARD PREVIEW */}
              <div className="px-4 sm:px-5 pt-3.5 pb-3 border-b border-white/[0.08] bg-[#0a0a0d] shrink-0">
                <div className="relative rounded-xl border border-white/[0.08] overflow-hidden bg-[#070709]">
                  {flyerUrl && (
                    <div className="absolute inset-0 pointer-events-none overflow-hidden">
                      <img
                        src={flyerUrl}
                        alt=""
                        aria-hidden="true"
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover object-center opacity-20 blur-[2px] scale-105"
                      />
                      <div className="absolute inset-0 bg-gradient-to-r from-[#070709]/95 via-[#070709]/85 to-[#070709]/95" />
                    </div>
                  )}

                  <div className="relative z-10 px-3.5 py-2.5 flex items-center justify-between gap-3">
                    {/* Left: Compact Date + Show Metadata */}
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      <div className={`w-12 h-13 rounded-lg bg-[#0d0d11] border ${theme.dateBadgeBorder} flex flex-col items-center justify-center shrink-0 tabular-nums`}>
                        <span className={`text-[9px] font-mono font-bold uppercase tracking-wider leading-none ${theme.accentText}`}>
                          {previewDateParts.month}
                        </span>
                        <span className="text-base font-black text-white leading-tight font-mono">
                          {previewDateParts.day}
                        </span>
                        <span className="text-[8px] font-mono text-zinc-500 leading-none">
                          {previewDateParts.year}
                        </span>
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className={`inline-flex items-center gap-1 text-[9px] font-mono font-bold uppercase tracking-wider ${theme.accentSoftText}`}>
                            <Eye className="w-2.5 h-2.5" />
                            Live Preview
                          </span>
                          <span className="text-zinc-700">·</span>
                          <span className="text-[10px] font-mono text-zinc-400">{ageRestriction}</span>
                          <span className="text-zinc-700">·</span>
                          <span className={`text-[10px] font-mono font-bold ${theme.accentSoftText}`}>
                            {previewPriceLabel}
                          </span>
                          {festivalName.trim() && isMultiDayFest ? (
                            <>
                              <span className="text-zinc-700">·</span>
                              <span className="text-[10px] font-mono font-bold text-amber-300 tabular-nums">
                                {endDate && date && endDate > date
                                  ? `${getMultiDaySpanDays(date, endDate)}d Festival`
                                  : 'Multi-Day Festival'}
                              </span>
                            </>
                          ) : festivalName.trim() ? (
                            <>
                              <span className="text-zinc-700">·</span>
                              <span className="text-[10px] font-mono text-zinc-300 truncate max-w-[140px]">
                                {festivalName.trim()}
                              </span>
                            </>
                          ) : null}
                        </div>

                        {(() => {
                          const trimmedFest = festivalName.trim();
                          const trimmedHeadliner = name.trim();
                          const prioritizeFest = Boolean(isMultiDayFest && trimmedFest);
                          if (prioritizeFest) {
                            const festLower = trimmedFest.toLowerCase();
                            const lineupPreview: string[] = [];
                            const seen = new Set<string>();
                            const addAct = (act: string) => {
                              const cleaned = act.trim();
                              if (!cleaned) return;
                              const key = cleaned.toLowerCase();
                              if (key === festLower || seen.has(key)) return;
                              seen.add(key);
                              lineupPreview.push(cleaned);
                            };
                            if (trimmedHeadliner) addAct(trimmedHeadliner);
                            supportBands.forEach(addAct);
                            return (
                              <h4 className="text-sm font-black text-white font-mono truncate mt-0.5">
                                {trimmedFest}
                                {lineupPreview.length > 0 && (
                                  <span className="font-normal text-zinc-400 text-xs ml-1.5">
                                    ft. {lineupPreview.slice(0, 2).join(', ')}
                                    {lineupPreview.length > 2 ? ` +${lineupPreview.length - 2}` : ''}
                                  </span>
                                )}
                              </h4>
                            );
                          }
                          return (
                            <h4 className="text-sm font-black text-white font-mono truncate mt-0.5">
                              {trimmedHeadliner || 'Headliner / Event Title'}
                              {supportBands.length > 0 && (
                                <span className="font-normal text-zinc-400 text-xs ml-1.5">
                                  w/ {supportBands.slice(0, 2).join(', ')}
                                  {supportBands.length > 2 ? ` +${supportBands.length - 2}` : ''}
                                </span>
                              )}
                            </h4>
                          );
                        })()}

                        <div className="flex items-center gap-1.5 text-[11px] font-mono text-zinc-400 truncate mt-0.5">
                          <MapPin className={`w-3 h-3 shrink-0 ${theme.accentText}`} />
                          <span className="text-zinc-200 font-semibold truncate">
                            {venueName.trim() || 'Venue TBA'}
                          </span>
                          <span className="text-zinc-600">·</span>
                          <span className="truncate">
                            {city.trim() || 'City'}
                            {stateProvince.trim() ? `, ${stateProvince.trim()}` : ''}
                          </span>
                          <span className="text-zinc-600 hidden sm:inline">·</span>
                          <span className="text-zinc-500 shrink-0 hidden sm:inline tabular-nums">
                            Doors {formatTimeToDisplay(doorsTime)}
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Right: Compact Flyer Thumbnail / Quick Attach */}
                    <div
                      onDragOver={(e) => {
                        e.preventDefault();
                        setIsDraggingSingleFlyer(true);
                      }}
                      onDragLeave={(e) => {
                        e.preventDefault();
                        setIsDraggingSingleFlyer(false);
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        setIsDraggingSingleFlyer(false);
                        const file = e.dataTransfer.files?.[0];
                        if (file && file.type.startsWith('image/')) {
                          processImageFile(file, (url) => setFlyerUrl(url));
                        }
                      }}
                      className={`shrink-0 rounded-lg border border-dashed transition p-1.5 flex items-center gap-2 ${
                        isDraggingSingleFlyer
                          ? theme.uploadDrag
                          : `bg-[#0d0d11] border-white/[0.12] ${theme.uploadHover}`
                      }`}
                    >
                      {flyerUrl ? (
                        <>
                          <div
                            onClick={() => setLightboxImageUrl(flyerUrl)}
                            className="relative w-10 h-12 rounded-md overflow-hidden border border-white/[0.10] cursor-zoom-in group shrink-0"
                            title="Inspect full-size flyer"
                          >
                            <img
                              src={flyerUrl}
                              alt="Flyer"
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover"
                            />
                            <div className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 flex items-center justify-center transition">
                              <ZoomIn className="w-3.5 h-3.5 text-white" />
                            </div>
                          </div>
                          <div className="hidden sm:flex flex-col gap-0.5 pr-1">
                            <button
                              type="button"
                              onClick={() => singleFlyerInputRef.current?.click()}
                              className="text-[10px] font-mono text-zinc-300 hover:text-white cursor-pointer text-left"
                            >
                              Replace
                            </button>
                            <button
                              type="button"
                              onClick={() => setFlyerUrl('')}
                              className="text-[10px] font-mono text-rose-400 hover:underline cursor-pointer text-left"
                            >
                              Remove
                            </button>
                          </div>
                        </>
                      ) : (
                        <button
                          type="button"
                          onClick={() => singleFlyerInputRef.current?.click()}
                          className="px-2 py-1.5 flex items-center gap-1.5 text-left cursor-pointer group"
                        >
                          <Upload className={`w-3.5 h-3.5 ${theme.accentText}`} />
                          <span className="text-[10px] font-mono font-bold text-zinc-300 group-hover:text-white hidden sm:inline">
                            Flyer
                          </span>
                        </button>
                      )}
                      <input
                        ref={singleFlyerInputRef}
                        type="file"
                        accept="image/*"
                        className="sr-only"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) processImageFile(file, (url) => setFlyerUrl(url));
                        }}
                      />
                    </div>
                  </div>
                </div>
              </div>

              {/* SCROLLABLE 3-STEP COLLAPSIBLE BODY */}
              <div className="p-4 sm:p-5 space-y-3 overflow-y-auto flex-1 text-xs">
                {/* ====================================================== */}
                {/* STEP 1: CORE DETAILS (Headliner, Date, Venue, City)    */}
                {/* ====================================================== */}
                <div className="rounded-xl border border-white/[0.08] bg-[#0d0d11] overflow-hidden">
                  <button
                    type="button"
                    onClick={() =>
                      setOpenSingleSections((prev) => ({ ...prev, core: !prev.core }))
                    }
                    className="w-full px-4 py-3 flex items-center justify-between text-left hover:bg-white/[0.03] transition cursor-pointer"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className={`w-5 h-5 rounded-md flex items-center justify-center font-mono text-[11px] font-black shrink-0 tabular-nums ${
                          openSingleSections.core ? theme.stepBadgeActive : theme.stepBadgeIdle
                        }`}
                      >
                        1
                      </span>
                      <div className="min-w-0">
                        <div className="font-mono text-xs font-bold text-white uppercase tracking-wider">
                          Core Details
                        </div>
                        <div className="text-[10px] text-zinc-400 truncate">
                          {name.trim() && date && city.trim()
                            ? `${name.trim()} · ${previewDateParts.month} ${previewDateParts.day} · ${venueName.trim() || city.trim()}`
                            : 'Headliner, Date, Schedule, Venue & City'}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {Boolean(name.trim() && date && city.trim()) && (
                        <span className={`inline-flex items-center gap-1 text-[10px] font-mono font-bold ${theme.accentSoftText}`}>
                          <Check className="w-3 h-3" /> Ready
                        </span>
                      )}
                      {openSingleSections.core ? (
                        <ChevronUp className="w-4 h-4 text-zinc-400" />
                      ) : (
                        <ChevronDown className="w-4 h-4 text-zinc-400" />
                      )}
                    </div>
                  </button>

                  {openSingleSections.core && (
                    <div className="px-4 pb-4 pt-2 border-t border-white/[0.06] space-y-4">
                      {/* Headliner */}
                      <div className="relative">
                        <label className="block font-mono text-[11px] text-zinc-300 uppercase tracking-wider mb-1.5">
                          Headliner / Event Title <span className={theme.accentText}>*</span>
                        </label>
                        <input
                          type="text"
                          required
                          value={name}
                          onFocus={() => setActiveAutocompleteField('single-headliner')}
                          onBlur={() =>
                            setTimeout(() => {
                              setActiveAutocompleteField((prev) =>
                                prev === 'single-headliner' ? null : prev
                              );
                            }, 180)
                          }
                          onChange={(e) => {
                            setName(e.target.value);
                            setActiveAutocompleteField('single-headliner');
                          }}
                          placeholder="e.g. Dying Fetus, Mortician, PeelingFlesh"
                          className={`w-full bg-[#070709] border border-white/[0.09] rounded-lg px-3 py-2.5 text-white font-mono focus:outline-none ${theme.focusBorder}`}
                        />
                        {singleHeadlinerSuggestions.length > 0 && (
                          <div className={`absolute left-0 right-0 top-full mt-1 z-30 bg-[#111116] border ${theme.dropdownBorder} rounded-xl shadow-2xl overflow-hidden divide-y divide-white/[0.06]`}>
                            {singleHeadlinerSuggestions.map((b, idx) => (
                              <button
                                key={`hl-sug-${b.name}-${idx}`}
                                type="button"
                                onMouseDown={(e) => {
                                  e.preventDefault();
                                  setName(b.name);
                                  setActiveAutocompleteField(null);
                                }}
                                className={`w-full px-3 py-2 text-left ${theme.dropdownHover} flex items-center justify-between gap-2 transition cursor-pointer`}
                              >
                                <div className="flex items-center gap-2 min-w-0">
                                  {b.logo ? (
                                    <img
                                      src={b.logo}
                                      alt={b.name}
                                      referrerPolicy="no-referrer"
                                      className="w-6 h-6 rounded-full object-cover border border-white/[0.12] shrink-0"
                                    />
                                  ) : (
                                    <div className={`w-6 h-6 rounded-full border flex items-center justify-center text-[10px] font-mono font-bold shrink-0 ${theme.avatarFallback}`}>
                                      {b.name.charAt(0).toUpperCase()}
                                    </div>
                                  )}
                                  <span className="font-mono font-bold text-white truncate">
                                    {b.name}
                                  </span>
                                </div>
                                <span className="text-[10px] font-mono text-zinc-400 truncate max-w-[140px]">
                                  {b.genre || b.location || 'Band Hub'}
                                </span>
                              </button>
                            ))}
                          </div>
                        )}
                      </div>

                      {/* Date & Time with Clean Segmented Toggles */}
                      <div className="space-y-2.5">
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <div className="flex items-center gap-2">
                            <Clock className={`w-3.5 h-3.5 ${theme.accentText}`} />
                            <span className="font-mono text-[11px] text-zinc-300 uppercase tracking-wider font-bold">
                              Date & Time
                            </span>
                            {isMultiDayFest && date && endDate && endDate > date && (
                              <span className={`px-2 py-0.5 rounded border font-mono text-[10px] font-bold tabular-nums ${theme.badge}`}>
                                {getMultiDaySpanDays(date, endDate)}-Day Fest
                              </span>
                            )}
                          </div>

                          {/* Clean Segmented Toggles */}
                          <div className="flex items-center gap-2 flex-wrap">
                            <div className="inline-flex items-center rounded-lg bg-[#070709] border border-white/[0.08] p-0.5">
                              <button
                                type="button"
                                onClick={() => {
                                  setIsMultiDayFest(false);
                                  setEndDate('');
                                }}
                                className={`px-2.5 py-1 rounded-md font-mono text-[10px] font-bold transition cursor-pointer border ${
                                  !isMultiDayFest ? theme.pillActive : 'border-transparent text-zinc-400 hover:text-zinc-200'
                                }`}
                              >
                                Single Night
                              </button>
                              <button
                                type="button"
                                onClick={() => setIsMultiDayFest(true)}
                                className={`px-2.5 py-1 rounded-md font-mono text-[10px] font-bold transition cursor-pointer border ${
                                  isMultiDayFest ? theme.pillActive : 'border-transparent text-zinc-400 hover:text-zinc-200'
                                }`}
                              >
                                Multi-Day Fest
                              </button>
                            </div>

                            <div className="inline-flex items-center rounded-lg bg-[#070709] border border-white/[0.08] p-0.5">
                              <button
                                type="button"
                                onClick={() => setIsTime24Hour(false)}
                                className={`px-2 py-1 rounded-md font-mono text-[10px] font-bold transition cursor-pointer border ${
                                  !isTime24Hour ? theme.pillActive : 'border-transparent text-zinc-400 hover:text-zinc-200'
                                }`}
                              >
                                12h
                              </button>
                              <button
                                type="button"
                                onClick={() => setIsTime24Hour(true)}
                                className={`px-2 py-1 rounded-md font-mono text-[10px] font-bold transition cursor-pointer border ${
                                  isTime24Hour ? theme.pillActive : 'border-transparent text-zinc-400 hover:text-zinc-200'
                                }`}
                              >
                                24h
                              </button>
                            </div>
                          </div>
                        </div>

                        <div
                          className={`grid grid-cols-1 ${
                            isMultiDayFest ? 'sm:grid-cols-4' : 'sm:grid-cols-3'
                          } gap-3`}
                        >
                          <div>
                            <label className="block font-mono text-[11px] text-zinc-400 mb-1">
                              {isMultiDayFest ? 'Start Date' : 'Show Date'}{' '}
                              <span className={theme.accentText}>*</span>
                            </label>
                            <input
                              type="date"
                              required
                              value={date}
                              onChange={(e) => {
                                const nextStart = e.target.value;
                                setDate(nextStart);
                                if (endDate && nextStart && endDate < nextStart) {
                                  setEndDate(nextStart);
                                }
                              }}
                              className={`w-full bg-[#070709] border border-white/[0.09] rounded-lg px-3 py-2 text-white font-mono tabular-nums focus:outline-none ${theme.focusBorder}`}
                            />
                          </div>
                          {isMultiDayFest && (
                            <div>
                              <label className={`block font-mono text-[11px] mb-1 ${theme.accentSoftText}`}>
                                End Date
                              </label>
                              <input
                                type="date"
                                min={date || undefined}
                                value={endDate}
                                onChange={(e) => setEndDate(e.target.value)}
                                className={`w-full bg-[#070709] border border-white/[0.12] rounded-lg px-3 py-2 text-white font-mono tabular-nums focus:outline-none ${theme.focusBorder}`}
                              />
                            </div>
                          )}
                          <div>
                            <label className="block font-mono text-[11px] text-zinc-400 mb-1 flex items-center justify-between">
                              <span>Doors</span>
                              <span className={`text-[10px] tabular-nums ${theme.accentText}`}>
                                {formatTimeToDisplay(doorsTime)}
                              </span>
                            </label>
                            <input
                              type="time"
                              value={doorsTime}
                              onChange={(e) => setDoorsTime(e.target.value)}
                              className={`w-full bg-[#070709] border border-white/[0.09] rounded-lg px-3 py-2 text-white font-mono tabular-nums focus:outline-none ${theme.focusBorder}`}
                            />
                          </div>
                          <div>
                            <label className="block font-mono text-[11px] text-zinc-400 mb-1 flex items-center justify-between">
                              <span>Show / Set</span>
                              <span className={`text-[10px] tabular-nums ${theme.accentText}`}>
                                {formatTimeToDisplay(setTime)}
                              </span>
                            </label>
                            <input
                              type="time"
                              value={setTime}
                              onChange={(e) => setSetTime(e.target.value)}
                              className={`w-full bg-[#070709] border border-white/[0.09] rounded-lg px-3 py-2 text-white font-mono tabular-nums focus:outline-none ${theme.focusBorder}`}
                            />
                          </div>
                        </div>
                      </div>

                      {/* Venue, City, State + Saved Venue Quick-Fill */}
                      <div className="space-y-2.5">
                        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                          <div className="sm:col-span-6 relative">
                            <div className="flex items-center justify-between mb-1 gap-1">
                              <label className="block font-mono text-[11px] text-zinc-300 uppercase tracking-wider">
                                Venue Name <span className={theme.accentText}>*</span>
                              </label>
                              {venueSource === 'matched-blackbook' && (
                                <span className={`text-[10px] font-mono px-1.5 py-0.5 rounded border flex items-center gap-1 tabular-nums ${theme.badge}`}>
                                  <Check className="w-2.5 h-2.5" />
                                  {capacity ? `${capacity} Cap` : 'Saved Venue'}
                                </span>
                              )}
                            </div>
                            <input
                              type="text"
                              value={venueName}
                              onFocus={() => setActiveAutocompleteField('single-venue')}
                              onBlur={() =>
                                setTimeout(() => {
                                  setActiveAutocompleteField((prev) =>
                                    prev === 'single-venue' ? null : prev
                                  );
                                }, 180)
                              }
                              onChange={(e) => {
                                setVenueName(e.target.value);
                                setActiveAutocompleteField('single-venue');
                              }}
                              placeholder="e.g. Puzzles, The Rail Club, Trees"
                              className={`w-full bg-[#070709] border border-white/[0.09] rounded-lg px-3 py-2 text-white font-mono focus:outline-none ${theme.focusBorder}`}
                            />
                            {singleVenueSuggestions.length > 0 && (
                              <div className={`absolute left-0 right-0 top-full mt-1 z-30 bg-[#111116] border ${theme.dropdownBorder} rounded-xl shadow-2xl overflow-hidden divide-y divide-white/[0.06]`}>
                                {singleVenueSuggestions.map((v, idx) => (
                                  <button
                                    key={`ven-sug-${v.name}-${v.city}-${idx}`}
                                    type="button"
                                    onMouseDown={(e) => {
                                      e.preventDefault();
                                      handleSelectSingleVenueSuggestion(v);
                                    }}
                                    className={`w-full px-3 py-2 text-left ${theme.dropdownHover} flex items-center justify-between gap-2 transition cursor-pointer`}
                                  >
                                    <div className="flex items-center gap-2 min-w-0">
                                      <Building2 className={`w-3.5 h-3.5 shrink-0 ${theme.accentText}`} />
                                      <span className="font-mono font-bold text-white truncate">
                                        {v.name}
                                      </span>
                                    </div>
                                    <span className="text-[10px] font-mono text-zinc-400 shrink-0 tabular-nums">
                                      {[v.city, v.state].filter(Boolean).join(', ')}
                                      {v.capacity ? ` · ${v.capacity} cap` : ''}
                                    </span>
                                  </button>
                                ))}
                              </div>
                            )}
                          </div>

                          <div className="sm:col-span-4">
                            <label className="block font-mono text-[11px] text-zinc-300 uppercase tracking-wider mb-1">
                              City <span className={theme.accentText}>*</span>
                            </label>
                            <input
                              type="text"
                              required
                              value={city}
                              onChange={(e) => setCity(e.target.value)}
                              placeholder="e.g. Dallas, Austin"
                              className={`w-full bg-[#070709] border border-white/[0.09] rounded-lg px-3 py-2 text-white font-mono focus:outline-none ${theme.focusBorder}`}
                            />
                          </div>

                          <div className="sm:col-span-2">
                            <label className="block font-mono text-[11px] text-zinc-300 uppercase tracking-wider mb-1">
                              State
                            </label>
                            <input
                              type="text"
                              value={stateProvince}
                              onChange={(e) => setStateProvince(e.target.value.toUpperCase())}
                              placeholder="TX"
                              className={`w-full bg-[#070709] border border-white/[0.09] rounded-lg px-3 py-2 text-white font-mono focus:outline-none ${theme.focusBorder}`}
                            />
                          </div>
                        </div>

                        {/* Quick-pick saved venues for effortless auto-fill */}
                        {(() => {
                          const quickVenues: VenueSuggestionItem[] = [];
                          const seen = new Set<string>();
                          if (defaultLocation.homeVenue) {
                            quickVenues.push(defaultLocation.homeVenue);
                            seen.add(defaultLocation.homeVenue.name.toLowerCase());
                          }
                          const cityLower = (city || defaultLocation.city || '').toLowerCase().trim();
                          const prioritized = [...venueCatalog].sort((a, b) => {
                            const aMatch = cityLower && a.city.toLowerCase().includes(cityLower) ? 1 : 0;
                            const bMatch = cityLower && b.city.toLowerCase().includes(cityLower) ? 1 : 0;
                            return bMatch - aMatch;
                          });
                          for (const v of prioritized) {
                            if (quickVenues.length >= 4) break;
                            const k = v.name.toLowerCase();
                            if (!seen.has(k)) {
                              seen.add(k);
                              quickVenues.push(v);
                            }
                          }
                          if (quickVenues.length === 0) return null;
                          return (
                            <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
                              <span className="text-[10px] font-mono text-zinc-500 mr-0.5">
                                Saved venues:
                              </span>
                              {quickVenues.map((v, idx) => {
                                const isActive = venueName.trim().toLowerCase() === v.name.toLowerCase();
                                return (
                                  <button
                                    key={`qv-${v.name}-${idx}`}
                                    type="button"
                                    onClick={() => handleSelectSingleVenueSuggestion(v)}
                                    className={`px-2 py-0.5 rounded-md font-mono text-[10px] border transition cursor-pointer ${
                                      isActive
                                        ? theme.chipActive
                                        : 'bg-[#070709] border-white/[0.08] text-zinc-400 hover:text-zinc-200 hover:border-white/[0.16]'
                                    }`}
                                  >
                                    {v.name}
                                    {v.city ? ` (${v.city})` : ''}
                                  </button>
                                );
                              })}
                            </div>
                          );
                        })()}
                      </div>
                    </div>
                  )}
                </div>

                {/* ====================================================== */}
                {/* STEP 2: LINEUP & FLYER                                 */}
                {/* ====================================================== */}
                <div className="rounded-xl border border-white/[0.08] bg-[#0d0d11] overflow-hidden">
                  <button
                    type="button"
                    onClick={() =>
                      setOpenSingleSections((prev) => ({ ...prev, lineup: !prev.lineup }))
                    }
                    className="w-full px-4 py-3 flex items-center justify-between text-left hover:bg-white/[0.03] transition cursor-pointer"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className={`w-5 h-5 rounded-md flex items-center justify-center font-mono text-[11px] font-black shrink-0 tabular-nums ${
                          openSingleSections.lineup ? theme.stepBadgeActive : theme.stepBadgeIdle
                        }`}
                      >
                        2
                      </span>
                      <div className="min-w-0">
                        <div className="font-mono text-xs font-bold text-white uppercase tracking-wider">
                          Lineup & Flyer
                        </div>
                        <div className="text-[10px] text-zinc-400 truncate">
                          {supportBands.length > 0 || flyerUrl || festivalName.trim()
                            ? [
                                supportBands.length > 0 ? `${supportBands.length} support act${supportBands.length === 1 ? '' : 's'}` : null,
                                flyerUrl ? 'Flyer attached' : null,
                                festivalName.trim() || null,
                              ]
                                .filter(Boolean)
                                .join(' · ')
                            : 'Support bands, tour/festival billing, and show flyer'}
                        </div>
                      </div>
                    </div>
                    {openSingleSections.lineup ? (
                      <ChevronUp className="w-4 h-4 text-zinc-400 shrink-0" />
                    ) : (
                      <ChevronDown className="w-4 h-4 text-zinc-400 shrink-0" />
                    )}
                  </button>

                  {openSingleSections.lineup && (
                    <div className="px-4 pb-4 pt-2 border-t border-white/[0.06] space-y-4">
                      {/* Festival / Tour Package Name */}
                      <div>
                        <label className="block font-mono text-[11px] text-zinc-300 uppercase tracking-wider mb-1.5">
                          Festival or Tour Package Name (Optional)
                        </label>
                        <input
                          type="text"
                          value={festivalName}
                          onChange={(e) => setFestivalName(e.target.value)}
                          placeholder="e.g. U.S. Tour 2027, Chaos & Carnage"
                          className={`w-full bg-[#070709] border border-white/[0.09] rounded-lg px-3 py-2 text-white font-mono focus:outline-none ${theme.focusBorder}`}
                        />
                      </div>

                      {/* Support Lineup */}
                      <div className="relative">
                        <div className="flex items-center justify-between mb-1.5 gap-2">
                          <label className="block font-mono text-[11px] text-zinc-300 uppercase tracking-wider">
                            Support Lineup (Optional)
                          </label>
                          <span className="text-[10px] font-mono text-zinc-500">
                            Comma-separate to add multiple
                          </span>
                        </div>
                        <div className="flex gap-2">
                          <div className="relative flex-1">
                            <input
                              type="text"
                              value={newSupportBandInput}
                              onFocus={() => setActiveAutocompleteField('single-support')}
                              onBlur={() =>
                                setTimeout(() => {
                                  setActiveAutocompleteField((prev) =>
                                    prev === 'single-support' ? null : prev
                                  );
                                }, 180)
                              }
                              onChange={(e) => {
                                setNewSupportBandInput(e.target.value);
                                setActiveAutocompleteField('single-support');
                              }}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  handleAddSupportBand();
                                }
                              }}
                              placeholder="e.g. Cryptopsy, Gorgasm + Enter"
                              className={`w-full bg-[#070709] border border-white/[0.09] rounded-lg px-3 py-2 text-white font-mono focus:outline-none ${theme.focusBorder}`}
                            />
                            {singleSupportSuggestions.length > 0 && (
                              <div className={`absolute left-0 right-0 top-full mt-1 z-30 bg-[#111116] border ${theme.dropdownBorder} rounded-xl shadow-2xl overflow-hidden divide-y divide-white/[0.06]`}>
                                {singleSupportSuggestions.map((b, idx) => (
                                  <button
                                    key={`sup-sug-${b.name}-${idx}`}
                                    type="button"
                                    onMouseDown={(e) => {
                                      e.preventDefault();
                                      handleAddSupportBand(b.name);
                                      setActiveAutocompleteField(null);
                                    }}
                                    className={`w-full px-3 py-2 text-left ${theme.dropdownHover} flex items-center justify-between gap-2 transition cursor-pointer`}
                                  >
                                    <div className="flex items-center gap-2 min-w-0">
                                      {b.logo ? (
                                        <img
                                          src={b.logo}
                                          alt={b.name}
                                          referrerPolicy="no-referrer"
                                          className="w-5 h-5 rounded-full object-cover border border-white/[0.12] shrink-0"
                                        />
                                      ) : (
                                        <div className={`w-5 h-5 rounded-full border flex items-center justify-center text-[9px] font-mono font-bold shrink-0 ${theme.avatarFallback}`}>
                                          {b.name.charAt(0).toUpperCase()}
                                        </div>
                                      )}
                                      <span className="font-mono font-bold text-white truncate">
                                        {b.name}
                                      </span>
                                    </div>
                                    <span className={`text-[10px] font-mono ${theme.accentText}`}>
                                      + Add
                                    </span>
                                  </button>
                                ))}
                              </div>
                            )}
                          </div>

                          <button
                            type="button"
                            onClick={() => handleAddSupportBand()}
                            className="px-3.5 py-2 bg-[#111116] hover:bg-white/[0.06] text-zinc-200 rounded-lg font-mono text-xs flex items-center gap-1 cursor-pointer transition border border-white/[0.09]"
                          >
                            <Plus className={`w-3.5 h-3.5 ${theme.accentText}`} />
                            <span>Add</span>
                          </button>
                        </div>

                        {supportBands.length > 0 && (
                          <div className="flex flex-wrap gap-1.5 mt-2.5">
                            {supportBands.map((band, idx) => (
                              <span
                                key={`sup-band-${band}-${idx}`}
                                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#070709] border border-white/[0.08] text-zinc-200 font-mono text-[11px]"
                              >
                                <span className={`text-[9px] font-bold tabular-nums ${theme.accentText}`}>
                                  #{idx + 1}
                                </span>
                                <span className="font-semibold">{band}</span>
                                {supportBands.length > 1 && (
                                  <span className="inline-flex items-center gap-0.5 ml-0.5 border-l border-white/[0.08] pl-1">
                                    <button
                                      type="button"
                                      disabled={idx === 0}
                                      onClick={() => moveBandInList(idx, -1, setSupportBands)}
                                      className="text-zinc-500 hover:text-white disabled:opacity-25 cursor-pointer"
                                      title="Move earlier"
                                    >
                                      <ChevronLeft className="w-3 h-3" />
                                    </button>
                                    <button
                                      type="button"
                                      disabled={idx === supportBands.length - 1}
                                      onClick={() => moveBandInList(idx, 1, setSupportBands)}
                                      className="text-zinc-500 hover:text-white disabled:opacity-25 cursor-pointer"
                                      title="Move later"
                                    >
                                      <ChevronRight className="w-3 h-3" />
                                    </button>
                                  </span>
                                )}
                                <button
                                  type="button"
                                  onClick={() => handleRemoveSupportBand(idx)}
                                  className="text-zinc-500 hover:text-rose-400 transition-colors cursor-pointer ml-0.5"
                                  title="Remove band"
                                >
                                  <X className="w-3 h-3" />
                                </button>
                              </span>
                            ))}
                          </div>
                        )}
                      </div>

                      {/* Flyer Dropzone */}
                      <div>
                        <label className="block font-mono text-[11px] text-zinc-300 uppercase tracking-wider mb-1.5">
                          Show Flyer / Poster Artwork
                        </label>
                        <div
                          onDragOver={(e) => {
                            e.preventDefault();
                            setIsDraggingSingleFlyer(true);
                          }}
                          onDragLeave={(e) => {
                            e.preventDefault();
                            setIsDraggingSingleFlyer(false);
                          }}
                          onDrop={(e) => {
                            e.preventDefault();
                            setIsDraggingSingleFlyer(false);
                            const file = e.dataTransfer.files?.[0];
                            if (file && file.type.startsWith('image/')) {
                              processImageFile(file, (url) => setFlyerUrl(url));
                            }
                          }}
                          className={`rounded-xl border border-dashed p-3 flex items-center justify-between gap-3 transition ${
                            isDraggingSingleFlyer
                              ? theme.uploadDrag
                              : `bg-[#070709] border-white/[0.10] ${theme.uploadHover}`
                          }`}
                        >
                          {flyerUrl ? (
                            <>
                              <div className="flex items-center gap-3 min-w-0">
                                <img
                                  src={flyerUrl}
                                  alt="Show Flyer"
                                  referrerPolicy="no-referrer"
                                  onClick={() => setLightboxImageUrl(flyerUrl)}
                                  className="w-12 h-14 rounded-lg object-cover border border-white/[0.10] cursor-zoom-in shrink-0"
                                />
                                <div className="min-w-0">
                                  <div className="text-xs font-mono font-bold text-white">Flyer attached</div>
                                  <div className="text-[10px] text-zinc-400">Click image to inspect full size</div>
                                </div>
                              </div>
                              <div className="flex items-center gap-2 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => singleFlyerInputRef.current?.click()}
                                  className="px-2.5 py-1.5 rounded-lg bg-[#111116] hover:bg-white/[0.08] border border-white/[0.08] text-zinc-200 font-mono text-[10px] cursor-pointer"
                                >
                                  Replace
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setFlyerUrl('')}
                                  className="px-2.5 py-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 border border-rose-500/25 font-mono text-[10px] cursor-pointer"
                                >
                                  Remove
                                </button>
                              </div>
                            </>
                          ) : (
                            <button
                              type="button"
                              onClick={() => singleFlyerInputRef.current?.click()}
                              className="w-full py-2 flex items-center justify-center gap-2.5 text-zinc-300 hover:text-white cursor-pointer"
                            >
                              <div className={`w-8 h-8 rounded-lg border flex items-center justify-center ${theme.iconBox}`}>
                                <Upload className="w-4 h-4" />
                              </div>
                              <div className="text-left">
                                <div className="text-xs font-mono font-bold">Upload or drop show flyer</div>
                                <div className="text-[10px] text-zinc-500">PNG, JPG, or WebP up to 12MB</div>
                              </div>
                            </button>
                          )}
                        </div>
                      </div>
                      {/* Subgenres, Source URL & Notes (Optional / Auto-Filled via JSON) */}
                      <div className="pt-2 border-t border-white/[0.06] space-y-3">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div>
                            <label className="block font-mono text-[11px] text-zinc-300 uppercase tracking-wider mb-1">
                              Subgenres (Optional)
                            </label>
                            <input
                              type="text"
                              value={subgenresInput}
                              onChange={(e) => setSubgenresInput(e.target.value)}
                              placeholder="e.g. death metal, slam, goregrind"
                              className={`w-full bg-[#070709] border border-white/[0.09] rounded-lg px-3 py-2 text-white font-mono focus:outline-none ${theme.focusBorder}`}
                            />
                          </div>
                          <div>
                            <label className="block font-mono text-[11px] text-zinc-300 uppercase tracking-wider mb-1">
                              Source Announcement URL (Optional)
                            </label>
                            <input
                              type="url"
                              value={sourceUrl}
                              onChange={(e) => setSourceUrl(e.target.value)}
                              placeholder="https://..."
                              className={`w-full bg-[#070709] border border-white/[0.09] rounded-lg px-3 py-2 text-white font-mono focus:outline-none ${theme.focusBorder}`}
                            />
                          </div>
                        </div>
                        <div>
                          <label className="block font-mono text-[11px] text-zinc-300 uppercase tracking-wider mb-1">
                            Announcement / Update Notes (Optional)
                          </label>
                          <textarea
                            rows={2}
                            value={showNotes}
                            onChange={(e) => setShowNotes(e.target.value)}
                            placeholder="1-2 sentence announcement or update summary"
                            className={`w-full bg-[#070709] border border-white/[0.09] rounded-lg px-3 py-2 text-white font-mono focus:outline-none ${theme.focusBorder} resize-y`}
                          />
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                {/* ====================================================== */}
                {/* STEP 3: TICKETS & AGE / SAFETY                         */}
                {/* ====================================================== */}
                <div className="rounded-xl border border-white/[0.08] bg-[#0d0d11] overflow-hidden">
                  <button
                    type="button"
                    onClick={() =>
                      setOpenSingleSections((prev) => ({ ...prev, tickets: !prev.tickets }))
                    }
                    className="w-full px-4 py-3 flex items-center justify-between text-left hover:bg-white/[0.03] transition cursor-pointer"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className={`w-5 h-5 rounded-md flex items-center justify-center font-mono text-[11px] font-black shrink-0 tabular-nums ${
                          openSingleSections.tickets ? theme.stepBadgeActive : theme.stepBadgeIdle
                        }`}
                      >
                        3
                      </span>
                      <div className="min-w-0">
                        <div className="font-mono text-xs font-bold text-white uppercase tracking-wider">
                          Tickets & Age / Safety
                        </div>
                        <div className="text-[10px] text-zinc-400 truncate">
                          {previewPriceLabel} · {ageRestriction}
                          {externalTicketUrl.trim() ? ' · External link set' : ''}
                          {advancedFieldsCount > 0 ? ` · ${advancedFieldsCount} extra` : ''}
                        </div>
                      </div>
                    </div>
                    {openSingleSections.tickets ? (
                      <ChevronUp className="w-4 h-4 text-zinc-400 shrink-0" />
                    ) : (
                      <ChevronDown className="w-4 h-4 text-zinc-400 shrink-0" />
                    )}
                  </button>

                  {openSingleSections.tickets && (
                    <div className="px-4 pb-4 pt-2 border-t border-white/[0.06] space-y-4">
                      <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-start">
                        {/* Day of Show Price + Quick Presets */}
                        <div className="sm:col-span-5">
                          <label className="block font-mono text-[11px] text-zinc-300 uppercase tracking-wider mb-1">
                            Door / Day of Show Price
                          </label>
                          <input
                            type="text"
                            value={dayOfShowPrice}
                            onChange={(e) => setDayOfShowPrice(e.target.value)}
                            placeholder="e.g. $25, Free, Cover at Door"
                            className={`w-full bg-[#070709] border border-white/[0.09] rounded-lg px-3 py-2 text-white font-mono focus:outline-none ${theme.focusBorder}`}
                          />
                          <div className="flex flex-wrap gap-1 mt-1.5">
                            {PRICE_PRESETS.map((preset) => {
                              const isSelected =
                                dayOfShowPrice.trim().toLowerCase() === preset.toLowerCase();
                              return (
                                <button
                                  key={preset}
                                  type="button"
                                  onClick={() => setDayOfShowPrice(preset)}
                                  className={`px-2 py-0.5 rounded-md font-mono text-[10px] transition cursor-pointer border ${
                                    isSelected
                                      ? theme.chipActive
                                      : 'bg-[#070709] border-white/[0.08] text-zinc-400 hover:text-zinc-200 hover:border-white/[0.16]'
                                  }`}
                                >
                                  {preset}
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        {/* Pre-Sale Price */}
                        <div className="sm:col-span-3">
                          <label className="block font-mono text-[11px] text-zinc-300 uppercase tracking-wider mb-1">
                            Pre-Sale (Opt.)
                          </label>
                          <input
                            type="text"
                            value={presalePrice}
                            onChange={(e) => setPresalePrice(e.target.value)}
                            placeholder="e.g. $20 adv"
                            className={`w-full bg-[#070709] border border-white/[0.09] rounded-lg px-3 py-2 text-white font-mono focus:outline-none ${theme.focusBorder}`}
                          />
                        </div>

                        {/* Age Restriction Segmented Pills */}
                        <div className="sm:col-span-4">
                          <label className="block font-mono text-[11px] text-zinc-300 uppercase tracking-wider mb-1">
                            Age Policy
                          </label>
                          <div className="grid grid-cols-4 gap-1 bg-[#070709] p-1 rounded-lg border border-white/[0.08]">
                            {AGE_PRESETS.map((age) => {
                              const active = ageRestriction === age;
                              return (
                                <button
                                  key={age}
                                  type="button"
                                  onClick={() => setAgeRestriction(age)}
                                  className={`py-1.5 rounded-md font-mono text-[10px] font-bold transition cursor-pointer border ${
                                    active
                                      ? theme.pillActive
                                      : 'border-transparent text-zinc-400 hover:text-white'
                                  }`}
                                >
                                  {age}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      </div>

                      {/* External Ticket URL */}
                      <div>
                        <label className="block font-mono text-[11px] text-zinc-300 uppercase tracking-wider mb-1">
                          External Ticketing Link (Optional)
                        </label>
                        <input
                          type="url"
                          value={externalTicketUrl}
                          onChange={(e) => setExternalTicketUrl(e.target.value)}
                          placeholder="https://dice.fm/event/... or https://ticketmaster.com/..."
                          className={`w-full bg-[#070709] border border-white/[0.09] rounded-lg px-3 py-2 text-white font-mono focus:outline-none ${theme.focusBorder}`}
                        />
                      </div>

                      {/* Safety Code / Door Policy */}
                      <div>
                        <label className="block font-mono text-[11px] text-zinc-300 uppercase tracking-wider mb-1">
                          Safety Code / Door Policy (Optional)
                        </label>
                        <input
                          type="text"
                          value={safetyCode}
                          onChange={(e) => setSafetyCode(e.target.value)}
                          placeholder="e.g. Safe Space / Zero Tolerance / Bag Check at Door"
                          className={`w-full bg-[#070709] border border-white/[0.09] rounded-lg px-3 py-2 text-white font-mono focus:outline-none ${theme.focusBorder}`}
                        />
                      </div>

                      {/* Advanced Venue & Custom Ticket Tiers Sub-Toggle */}
                      <div className="rounded-lg border border-white/[0.08] bg-[#070709] overflow-hidden">
                        <button
                          type="button"
                          onClick={() => setShowAdvancedSingle((prev) => !prev)}
                          className="w-full px-3.5 py-2.5 flex items-center justify-between text-left hover:bg-white/[0.03] transition cursor-pointer"
                        >
                          <div className="flex items-center gap-2">
                            <Shield className={`w-3.5 h-3.5 ${theme.accentText}`} />
                            <span className="font-mono text-[11px] font-bold text-zinc-300 uppercase tracking-wider">
                              Street Address, Capacity & Custom Ticket Tiers
                            </span>
                          </div>
                          {showAdvancedSingle ? (
                            <ChevronUp className="w-3.5 h-3.5 text-zinc-400" />
                          ) : (
                            <ChevronDown className="w-3.5 h-3.5 text-zinc-400" />
                          )}
                        </button>

                        {showAdvancedSingle && (
                          <div className="p-3.5 pt-2 border-t border-white/[0.06] space-y-3.5">
                            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                              <div className="sm:col-span-2">
                                <label className="block font-mono text-[11px] text-zinc-400 uppercase tracking-wider mb-1">
                                  Street Address
                                </label>
                                <input
                                  type="text"
                                  value={venueAddress}
                                  onChange={(e) => setVenueAddress(e.target.value)}
                                  placeholder="e.g. 2709 Elm St"
                                  className={`w-full bg-[#0d0d11] border border-white/[0.09] rounded-lg px-3 py-2 text-white font-mono focus:outline-none ${theme.focusBorder}`}
                                />
                              </div>
                              <div>
                                <label className="block font-mono text-[11px] text-zinc-400 uppercase tracking-wider mb-1">
                                  Capacity
                                </label>
                                <input
                                  type="text"
                                  value={capacity}
                                  onChange={(e) => setCapacity(e.target.value)}
                                  placeholder="e.g. 650"
                                  className={`w-full bg-[#0d0d11] border border-white/[0.09] rounded-lg px-3 py-2 text-white font-mono tabular-nums focus:outline-none ${theme.focusBorder}`}
                                />
                              </div>
                              <div>
                                <label className="block font-mono text-[11px] text-zinc-400 uppercase tracking-wider mb-1">
                                  Country
                                </label>
                                <input
                                  type="text"
                                  value={country}
                                  onChange={(e) => setCountry(e.target.value)}
                                  placeholder="United States"
                                  className={`w-full bg-[#0d0d11] border border-white/[0.09] rounded-lg px-3 py-2 text-white font-mono focus:outline-none ${theme.focusBorder}`}
                                />
                              </div>
                            </div>

                            <CustomTicketTiersBuilder
                              tiers={ticketTiers}
                              onChange={setTicketTiers}
                              hasExternalUrl={Boolean(externalTicketUrl.trim())}
                              accentColor={theme.tiersAccent}
                            />
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* Sticky Footer Actions */}
              <div className="px-4 sm:px-5 py-3 flex items-center justify-between gap-3 border-t border-white/[0.08] bg-[#0a0a0d] shrink-0">
                <div className="hidden sm:flex items-center gap-1.5 text-[10px] font-mono text-zinc-500">
                  <button
                    type="button"
                    onClick={() => setOpenSingleSections({ core: true, lineup: true, tickets: true })}
                    className="hover:text-zinc-300 transition cursor-pointer"
                  >
                    Expand all
                  </button>
                  <span>·</span>
                  <button
                    type="button"
                    onClick={() => setOpenSingleSections({ core: true, lineup: false, tickets: false })}
                    className="hover:text-zinc-300 transition cursor-pointer"
                  >
                    Compact view
                  </button>
                </div>
                <div className="flex items-center justify-end gap-2.5 ml-auto">
                  <button
                    type="button"
                    onClick={onClose}
                    className="px-4 py-2 bg-[#111116] hover:bg-white/[0.06] border border-white/[0.09] text-zinc-300 rounded-lg font-mono text-xs transition-colors cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className={`px-5 py-2 font-black rounded-lg font-mono text-xs uppercase tracking-wider transition-colors cursor-pointer ${theme.primaryBtn}`}
                  >
                    {editingShow ? 'Save Show Changes' : isPromoterTheme ? 'Publish Show' : 'Post Show'}
                  </button>
                </div>
              </div>
            </form>
          )}

          {/* ======================================================== */}
          {/* TAB B: TOUR DATES (BATCH MULTI-DATE) FORM                */}
          {/* ======================================================== */}
          {activeTab === 'tour' && (
            <div className="p-4 sm:p-5 overflow-y-auto flex-1 text-xs space-y-4">
              {/* Mobile Pinned Poster Reference Bar (when user docks the poster on mobile) */}
              {isPosterPinnedMobile && tourFlyerUrl && (
                <div className={`sticky top-0 z-30 p-2.5 rounded-xl bg-[#0a0a0d]/95 backdrop-blur-md border ${theme.border} shadow-2xl flex items-center gap-3`}>
                  <img
                    src={tourFlyerUrl}
                    alt="Pinned Tour Poster"
                    referrerPolicy="no-referrer"
                    onClick={() => setLightboxImageUrl(tourFlyerUrl)}
                    className="w-16 h-20 object-contain bg-[#070709] rounded-lg border border-white/[0.10] cursor-zoom-in shrink-0"
                  />
                  <div className="flex-1 min-w-0">
                    <div className={`text-[11px] font-mono font-bold ${theme.accentSoftText} flex items-center gap-1.5`}>
                      <Pin className="w-3 h-3" />
                      <span>Tour Poster Pinned</span>
                    </div>
                    <p className="text-[10px] font-mono text-zinc-400 mt-0.5">
                      Tap poster to open full-screen pinch-to-zoom viewer anytime.
                    </p>
                    <div className="flex items-center gap-2 mt-1.5">
                      <button
                        type="button"
                        onClick={() => setLightboxImageUrl(tourFlyerUrl)}
                        className={`px-2 py-0.5 rounded border font-mono text-[10px] font-bold cursor-pointer ${theme.badge}`}
                      >
                        Full Pinch-Zoom
                      </button>
                      <button
                        type="button"
                        onClick={() => setIsPosterPinnedMobile(false)}
                        className="px-2 py-0.5 rounded bg-[#111116] border border-white/[0.08] text-zinc-300 font-mono text-[10px] cursor-pointer"
                      >
                        Unpin
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* Active Existing Tour Edit Banner */}
              {loadedTourGroup && (
                <div className={`p-3.5 rounded-xl bg-[#0d0d11] border ${theme.border} flex items-center justify-between gap-3 flex-wrap`}>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className={`text-[10px] font-mono font-bold uppercase tracking-wider px-2 py-0.5 rounded border ${theme.badge}`}>
                        Editing Existing Tour
                      </span>
                      <span className="text-xs font-mono font-bold text-white truncate">
                        {loadedTourGroup.tourName}
                      </span>
                      <span className="text-[10px] font-mono text-zinc-400 tabular-nums">
                        {existingStopCountInBatch} saved
                        {newStopCountInBatch > 0 ? ` · +${newStopCountInBatch} new` : ''}
                      </span>
                    </div>
                    <p className="text-[10px] font-mono text-zinc-400 mt-1">
                      Add a tour poster, update shared lineup, or paste/add remaining dates below. Removing a row only skips it from this save — existing show pages stay intact.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={resetBatchTourForm}
                    className="px-2.5 py-1.5 rounded-lg bg-[#111116] hover:bg-white/[0.06] border border-white/[0.09] text-zinc-300 font-mono text-[10px] font-bold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>Start Fresh Tour</span>
                  </button>
                </div>
              )}

              {/* Tour Shared Details: Headliner, Support Bands, Tour Name */}
              <div className="p-4 rounded-xl bg-[#0d0d11] border border-white/[0.08] space-y-3">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <div className={`flex items-center gap-2 ${theme.accentText} font-mono font-bold text-xs uppercase tracking-wider`}>
                    <Music className="w-3.5 h-3.5" />
                    <span>Tour Package & Shared Lineup</span>
                  </div>
                  <div className="flex items-center gap-2 flex-wrap">
                    {existingTours.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setIsTourPickerOpen((prev) => !prev)}
                        aria-expanded={isTourPickerOpen}
                        className={`px-2.5 py-1 rounded-lg font-mono text-[11px] font-bold flex items-center gap-1.5 transition cursor-pointer border whitespace-nowrap ${
                          isTourPickerOpen
                            ? theme.pillActive
                            : 'bg-[#111116] hover:bg-white/[0.06] text-zinc-200 border-white/[0.09]'
                        }`}
                      >
                        <FolderOpen className={`w-3.5 h-3.5 ${isTourPickerOpen ? '' : theme.accentText}`} />
                        <span>Load Existing Tour</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setIsJsonImportOpen((prev) => !prev)}
                      className={`px-2.5 py-1 rounded-lg font-mono text-[11px] font-bold flex items-center gap-1.5 transition cursor-pointer border whitespace-nowrap ${
                        isJsonImportOpen
                          ? theme.pillActive
                          : 'bg-[#111116] hover:bg-white/[0.06] text-zinc-200 border-white/[0.09]'
                      }`}
                    >
                      <FileJson className={`w-3.5 h-3.5 ${isJsonImportOpen ? '' : theme.accentText}`} />
                      <span>Paste JSON</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsQuickPasteOpen((prev) => !prev)}
                      className={`px-2.5 py-1 rounded-lg font-mono text-[11px] font-bold flex items-center gap-1.5 transition cursor-pointer border whitespace-nowrap ${
                        isQuickPasteOpen
                          ? theme.pillActive
                          : `${theme.bgSoft} ${theme.border} ${theme.accentSoftText} hover:bg-white/[0.06]`
                      }`}
                    >
                      <ClipboardPaste className="w-3.5 h-3.5" />
                      <span>Quick-Paste Tour Dates</span>
                    </button>
                  </div>
                </div>

                {/* Collapsible Existing Tour Picker */}
                {isTourPickerOpen && (
                  <div className={`p-3 rounded-xl bg-[#070709] border ${theme.border} space-y-2.5 animate-fadeIn`}>
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className={`text-[11px] font-mono font-bold ${theme.accentSoftText} flex items-center gap-1.5`}>
                        <FolderOpen className="w-3.5 h-3.5" />
                        <span>Load Existing Tour to Edit Poster or Add Dates</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => setIsTourPickerOpen(false)}
                        className="text-[10px] font-mono text-zinc-400 hover:text-white cursor-pointer"
                      >
                        Close
                      </button>
                    </div>
                    <input
                      type="text"
                      value={tourPickerSearch}
                      onChange={(e) => setTourPickerSearch(e.target.value)}
                      placeholder="Filter by headliner, tour name, city, or venue..."
                      className={`w-full bg-[#0a0a0d] border border-white/[0.09] rounded-lg px-2.5 py-1.5 text-xs text-white font-mono focus:outline-none ${theme.focusBorder}`}
                    />
                    {filteredExistingTours.length === 0 ? (
                      <div className="py-3 text-center text-[11px] font-mono text-zinc-500">
                        No matching tours found.
                      </div>
                    ) : (
                      <div className="max-h-48 overflow-y-auto space-y-1.5 pr-1">
                        {filteredExistingTours.map((tour) => {
                          const isLoaded = loadedTourGroup?.key === tour.key;
                          return (
                            <button
                              key={tour.key}
                              type="button"
                              onClick={() => hydrateBatchFormFromTourGroup(tour, true)}
                              className={`w-full text-left p-2.5 rounded-lg border transition flex items-center justify-between gap-3 cursor-pointer ${
                                isLoaded
                                  ? `${theme.bgSoft} ${theme.border}`
                                  : 'bg-[#0d0d11] border-white/[0.08] hover:border-white/[0.16] hover:bg-[#111116]'
                              }`}
                            >
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <span className="font-mono font-bold text-white text-xs truncate">
                                    {tour.headliner}
                                  </span>
                                  {tour.tourName &&
                                    tour.tourName.toLowerCase() !== `${tour.headliner.toLowerCase()} tour` && (
                                      <span className="text-[10px] font-mono text-zinc-400 truncate">
                                        · {tour.tourName}
                                      </span>
                                    )}
                                </div>
                                <div className="flex items-center gap-2 mt-0.5 text-[10px] font-mono text-zinc-500 tabular-nums flex-wrap">
                                  <span>{tour.stops.length} {tour.stops.length === 1 ? 'stop' : 'stops'}</span>
                                  <span>·</span>
                                  <span>{tour.dateRangeLabel}</span>
                                  {tour.missingPosterCount > 0 && (
                                    <span className="px-1.5 py-0.2 rounded bg-amber-500/15 border border-amber-500/35 text-amber-300">
                                      {tour.missingPosterCount} missing poster
                                    </span>
                                  )}
                                </div>
                              </div>
                              <span className={`px-2.5 py-1 rounded-md text-[10px] font-mono font-bold shrink-0 border ${isLoaded ? theme.badge : 'bg-[#111116] border-white/[0.10] text-zinc-200'}`}>
                                {isLoaded ? 'Loaded' : 'Load Tour'}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {/* Tour Headliner with Autocomplete */}
                  <div className="relative">
                    <label className="block font-mono text-[11px] text-zinc-300 uppercase tracking-wider mb-1">
                      Headliner / Main Artist <span className={theme.accentText}>*</span>
                    </label>
                    <input
                      type="text"
                      required
                      value={tourHeadliner}
                      onFocus={() => setActiveAutocompleteField('tour-headliner')}
                      onBlur={() =>
                        setTimeout(() => {
                          setActiveAutocompleteField((prev) =>
                            prev === 'tour-headliner' ? null : prev
                          );
                        }, 180)
                      }
                      onChange={(e) => {
                        setTourHeadliner(e.target.value);
                        setActiveAutocompleteField('tour-headliner');
                      }}
                      placeholder="e.g. Dying Fetus, Cannibal Corpse"
                      className={`w-full bg-[#070709] border border-white/[0.09] rounded-lg px-3 py-2 text-white font-mono focus:outline-none ${theme.focusBorder}`}
                    />
                    {tourHeadlinerSuggestions.length > 0 && (
                      <div className={`absolute left-0 right-0 top-full mt-1 z-30 bg-[#111116] border ${theme.dropdownBorder} rounded-xl shadow-2xl overflow-hidden divide-y divide-white/[0.06]`}>
                        {tourHeadlinerSuggestions.map((b, idx) => (
                          <button
                            key={`thl-sug-${b.name}-${idx}`}
                            type="button"
                            onMouseDown={(e) => {
                              e.preventDefault();
                              setTourHeadliner(b.name);
                              setActiveAutocompleteField(null);
                            }}
                            className={`w-full px-3 py-2 text-left ${theme.dropdownHover} flex items-center justify-between gap-2 transition cursor-pointer`}
                          >
                            <span className="font-mono font-bold text-white truncate">
                              {b.name}
                            </span>
                            <span className="text-[10px] font-mono text-zinc-400 truncate">
                              {b.genre || b.location || 'Band Hub'}
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  <div>
                    <label className="block font-mono text-[11px] text-zinc-300 uppercase tracking-wider mb-1">
                      Tour Package Name (Optional)
                    </label>
                    <input
                      type="text"
                      value={tourPackageName}
                      onChange={(e) => setTourPackageName(e.target.value)}
                      placeholder="e.g. U.S. Tour 2027"
                      className={`w-full bg-[#070709] border border-white/[0.09] rounded-lg px-3 py-2 text-white font-mono focus:outline-none ${theme.focusBorder}`}
                    />
                  </div>
                </div>

                {/* Shared Support Bands with Autocomplete, Comma Paste & Reordering */}
                <div className="relative">
                  <label className="block font-mono text-[11px] text-zinc-300 uppercase tracking-wider mb-1">
                    Support Bands (Shared Across All Tour Stops)
                  </label>
                  <div className="flex gap-2">
                    <div className="relative flex-1">
                      <input
                        type="text"
                        value={newTourSupportInput}
                        onFocus={() => setActiveAutocompleteField('tour-support')}
                        onBlur={() =>
                          setTimeout(() => {
                            setActiveAutocompleteField((prev) =>
                              prev === 'tour-support' ? null : prev
                            );
                          }, 180)
                        }
                        onChange={(e) => {
                          setNewTourSupportInput(e.target.value);
                          setActiveAutocompleteField('tour-support');
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleAddTourSupportBand();
                          }
                        }}
                        placeholder="Type or comma-paste package bands (e.g. Cryptopsy, Gorgasm)"
                        className={`w-full bg-[#070709] border border-white/[0.09] rounded-lg px-3 py-2 text-white font-mono focus:outline-none ${theme.focusBorder}`}
                      />
                      {tourSupportSuggestions.length > 0 && (
                        <div className={`absolute left-0 right-0 top-full mt-1 z-30 bg-[#111116] border ${theme.dropdownBorder} rounded-xl shadow-2xl overflow-hidden divide-y divide-white/[0.06]`}>
                          {tourSupportSuggestions.map((b, idx) => (
                            <button
                              key={`tsup-sug-${b.name}-${idx}`}
                              type="button"
                              onMouseDown={(e) => {
                                e.preventDefault();
                                handleAddTourSupportBand(b.name);
                                setActiveAutocompleteField(null);
                              }}
                              className={`w-full px-3 py-2 text-left ${theme.dropdownHover} flex items-center justify-between gap-2 transition cursor-pointer`}
                            >
                              <span className="font-mono font-bold text-white truncate">
                                {b.name}
                              </span>
                              <span className={`text-[10px] font-mono ${theme.accentText}`}>
                                + Add to Tour
                              </span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => handleAddTourSupportBand()}
                      className="px-3.5 py-2 bg-[#111116] hover:bg-white/[0.06] text-zinc-200 rounded-lg font-mono text-xs flex items-center gap-1 cursor-pointer transition border border-white/[0.09]"
                    >
                      <Plus className={`w-3.5 h-3.5 ${theme.accentText}`} />
                      <span>Add</span>
                    </button>
                  </div>

                  {tourSupportBands.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 mt-2">
                      {tourSupportBands.map((band, idx) => (
                        <span
                          key={`tour-sup-${band}-${idx}`}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#070709] border border-white/[0.08] text-zinc-200 font-mono text-[11px]"
                        >
                          <span className={`text-[9px] font-bold tabular-nums ${theme.accentText}`}>
                            #{idx + 1}
                          </span>
                          <span>{band}</span>
                          {tourSupportBands.length > 1 && (
                            <span className="inline-flex items-center gap-0.5 ml-0.5 border-l border-white/[0.08] pl-1">
                              <button
                                type="button"
                                disabled={idx === 0}
                                onClick={() => moveBandInList(idx, -1, setTourSupportBands)}
                                className="text-zinc-500 hover:text-white disabled:opacity-25 cursor-pointer"
                              >
                                <ChevronLeft className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                disabled={idx === tourSupportBands.length - 1}
                                onClick={() => moveBandInList(idx, 1, setTourSupportBands)}
                                className="text-zinc-500 hover:text-white disabled:opacity-25 cursor-pointer"
                              >
                                <ChevronRight className="w-3 h-3" />
                              </button>
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={() => handleRemoveTourSupportBand(idx)}
                            className="text-zinc-500 hover:text-rose-400 transition-colors cursor-pointer"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                {/* Optional Tour Metadata imported via JSON (Subgenres, Source URL, Notes) */}
                {(tourSubgenresInput.trim() || tourSourceUrl.trim() || tourNotes.trim()) && (
                  <div className="pt-2 border-t border-white/[0.06] grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="block font-mono text-[10px] text-zinc-400 uppercase tracking-wider mb-1">
                        Tour Subgenres
                      </label>
                      <input
                        type="text"
                        value={tourSubgenresInput}
                        onChange={(e) => setTourSubgenresInput(e.target.value)}
                        placeholder="e.g. death metal, slam"
                        className={`w-full bg-[#070709] border border-white/[0.09] rounded-lg px-2.5 py-1.5 text-xs text-white font-mono focus:outline-none ${theme.focusBorder}`}
                      />
                    </div>
                    <div>
                      <label className="block font-mono text-[10px] text-zinc-400 uppercase tracking-wider mb-1">
                        Source URL
                      </label>
                      <input
                        type="url"
                        value={tourSourceUrl}
                        onChange={(e) => setTourSourceUrl(e.target.value)}
                        placeholder="https://..."
                        className={`w-full bg-[#070709] border border-white/[0.09] rounded-lg px-2.5 py-1.5 text-xs text-white font-mono focus:outline-none ${theme.focusBorder}`}
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block font-mono text-[10px] text-zinc-400 uppercase tracking-wider mb-1">
                        Tour Notes
                      </label>
                      <input
                        type="text"
                        value={tourNotes}
                        onChange={(e) => setTourNotes(e.target.value)}
                        placeholder="Announcement summary"
                        className={`w-full bg-[#070709] border border-white/[0.09] rounded-lg px-2.5 py-1.5 text-xs text-white font-mono focus:outline-none ${theme.focusBorder}`}
                      />
                    </div>
                  </div>
                )}

                {/* Collapsible Quick-Paste Tour Routing Parser */}
                {isQuickPasteOpen && (
                  <div className={`p-3.5 rounded-xl bg-[#070709] border ${theme.border} space-y-2.5 animate-fadeIn`}>
                    <div className="flex items-center justify-between flex-wrap gap-2">
                      <div className={`flex items-center gap-1.5 ${theme.accentSoftText} font-mono font-bold text-xs`}>
                        <Wand2 className="w-3.5 h-3.5" />
                        <span>Quick-Paste Tour Routing Parser</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-[10px] font-mono text-zinc-400">Default Year:</span>
                        <select
                          value={quickPasteYear}
                          onChange={(e) => setQuickPasteYear(Number(e.target.value))}
                          className={`bg-[#111116] border border-white/[0.10] rounded px-2 py-0.5 text-[11px] font-mono tabular-nums ${theme.accentSoftText} outline-none`}
                        >
                          {[2026, 2027, 2028].map((yr) => (
                            <option key={yr} value={yr}>
                              {yr}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                    <p className="text-[10px] font-mono text-zinc-400 leading-relaxed">
                      Paste raw tour dates below (one stop per line). Supports formats like{' '}
                      <code className={theme.accentSoftText}>
                        2/11 Washington, DC - Pearl Street Warehouse
                      </code>{' '}
                      or <code className={theme.accentSoftText}>Mar 9 Dallas, TX @ Puzzles</code>.
                    </p>
                    <textarea
                      rows={5}
                      value={quickPasteText}
                      onChange={(e) => setQuickPasteText(e.target.value)}
                      placeholder={`2/11 Washington, DC - Pearl Street Warehouse\n2/12 Baltimore, MD - Metro\n3/09 Dallas, TX - Puzzles\n3/10 Austin, TX - Brushy Street Commons`}
                      className={`w-full bg-[#0a0a0d] border border-white/[0.09] rounded-lg p-2.5 text-xs font-mono text-white focus:outline-none ${theme.focusBorder}`}
                    />
                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setIsQuickPasteOpen(false)}
                        className="px-3 py-1.5 rounded-lg bg-[#111116] hover:bg-white/[0.06] border border-white/[0.08] text-zinc-300 font-mono text-[11px] cursor-pointer"
                      >
                        Close
                      </button>
                      <button
                        type="button"
                        onClick={handleParseQuickPasteStops}
                        className={`px-3.5 py-1.5 rounded-lg font-mono font-bold text-[11px] flex items-center gap-1.5 cursor-pointer transition-colors ${theme.primaryBtn}`}
                      >
                        <Wand2 className="w-3.5 h-3.5" />
                        <span>Parse & Add Tour Stops</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Responsive Layout: Tour Poster Drop/Viewer + Tour Stops Entry */}
              <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-start">
                {/* Left / Top: Tour Poster Dropzone & Full-Size Pinch-to-Zoom Trigger */}
                <div className="md:col-span-5 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-[11px] text-zinc-300 uppercase tracking-wider font-bold">
                      Tour Poster Reference
                    </span>
                    {tourFlyerUrl && (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setIsPosterPinnedMobile((prev) => !prev)}
                          className={`md:hidden text-[10px] font-mono flex items-center gap-1 px-2 py-0.5 rounded border cursor-pointer ${
                            isPosterPinnedMobile
                              ? theme.badge
                              : 'bg-[#111116] border-white/[0.09] text-zinc-300'
                          }`}
                        >
                          <Pin className="w-2.5 h-2.5" />
                          <span>{isPosterPinnedMobile ? 'Pinned' : 'Pin Top'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setLightboxImageUrl(tourFlyerUrl)}
                          className={`text-[10px] font-mono ${theme.accentText} hover:underline flex items-center gap-1 cursor-pointer`}
                        >
                          <ZoomIn className="w-3 h-3" />
                          <span>Pinch-Zoom</span>
                        </button>
                      </div>
                    )}
                  </div>

                  <div
                    onDragOver={(e) => {
                      e.preventDefault();
                      setIsDraggingTourFlyer(true);
                    }}
                    onDragLeave={(e) => {
                      e.preventDefault();
                      setIsDraggingTourFlyer(false);
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      setIsDraggingTourFlyer(false);
                      const file = e.dataTransfer.files?.[0];
                      if (file && file.type.startsWith('image/')) {
                        processImageFile(file, (url) => setTourFlyerUrl(url));
                      }
                    }}
                    onClick={() => {
                      if (tourFlyerUrl) {
                        setLightboxImageUrl(tourFlyerUrl);
                      } else {
                        tourFlyerInputRef.current?.click();
                      }
                    }}
                    className={`rounded-xl text-center border border-dashed transition cursor-pointer relative overflow-hidden flex flex-col items-center justify-center ${
                      isDraggingTourFlyer
                        ? theme.uploadDrag
                        : tourFlyerUrl
                        ? `bg-[#0a0a0d] border-white/[0.10] ${theme.uploadHover}`
                        : `bg-[#0d0d11] border-white/[0.10] ${theme.uploadHover} p-6`
                    }`}
                    style={{ minHeight: tourFlyerUrl ? '320px' : '180px' }}
                  >
                    {tourFlyerUrl ? (
                      <div className="relative w-full h-full flex flex-col group">
                        <img
                          src={tourFlyerUrl}
                          alt="Tour Poster"
                          referrerPolicy="no-referrer"
                          className="w-full h-80 object-contain bg-[#070709] rounded-lg"
                        />
                        <div className="absolute inset-x-0 bottom-0 p-2.5 bg-gradient-to-t from-black via-black/85 to-transparent flex items-center justify-between">
                          <span className={`text-[10px] font-mono tabular-nums ${theme.accentText} truncate`}>
                            {loadedTourGroup && posterApplyMode === 'fill-missing'
                              ? `Filling missing posters (${tourStops.length} stops)`
                              : `Attached to all ${tourStops.length} stops`}
                          </span>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setLightboxImageUrl(tourFlyerUrl);
                              }}
                              className={`px-2 py-0.5 bg-[#0a0a0d]/90 border rounded text-[10px] font-mono cursor-pointer ${theme.border} ${theme.accentText}`}
                            >
                              Zoom
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                tourFlyerInputRef.current?.click();
                              }}
                              className="px-2 py-0.5 bg-[#0a0a0d]/90 text-zinc-300 border border-white/[0.10] rounded text-[10px] font-mono hover:bg-white/[0.08] cursor-pointer"
                            >
                              Replace
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setTourFlyerUrl('');
                              }}
                              className="px-2 py-0.5 bg-[#0a0a0d]/90 text-rose-400 border border-rose-500/30 rounded text-[10px] font-mono hover:bg-rose-950/60 cursor-pointer"
                            >
                              Remove
                            </button>
                          </div>
                        </div>
                      </div>
                    ) : (
                      <div className="flex flex-col items-center p-4">
                        <Upload className={`w-6 h-6 ${theme.accentText} mb-1.5`} />
                        <span className={`text-xs font-semibold ${theme.accentSoftText} font-mono`}>
                          Drop Tour Poster Here
                        </span>
                        <span className="text-[10px] text-zinc-400 mt-1 font-mono text-center">
                          Upload poster to preview tour stops & dates side-by-side with pinch-to-zoom
                        </span>
                      </div>
                    )}
                    <input
                      ref={tourFlyerInputRef}
                      type="file"
                      accept="image/*"
                      className="sr-only"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) processImageFile(file, (url) => setTourFlyerUrl(url));
                      }}
                    />
                  </div>

                  {/* Poster Apply Scope Toggle when updating an existing tour */}
                  {loadedTourGroup && tourFlyerUrl && (
                    <div className="p-2.5 rounded-xl bg-[#0d0d11] border border-white/[0.08] space-y-1.5">
                      <span className="block text-[10px] font-mono text-zinc-400 uppercase tracking-wider">
                        Tour Poster Apply Mode
                      </span>
                      <div className="grid grid-cols-2 gap-1.5">
                        <button
                          type="button"
                          onClick={() => setPosterApplyMode('overwrite-all')}
                          className={`px-2 py-1.5 rounded-lg text-[10px] font-mono font-bold border transition cursor-pointer ${
                            posterApplyMode === 'overwrite-all'
                              ? theme.pillActive
                              : 'bg-[#070709] border-white/[0.08] text-zinc-400 hover:text-zinc-200'
                          }`}
                        >
                          All {tourStops.length} Stops
                        </button>
                        <button
                          type="button"
                          onClick={() => setPosterApplyMode('fill-missing')}
                          className={`px-2 py-1.5 rounded-lg text-[10px] font-mono font-bold border transition cursor-pointer ${
                            posterApplyMode === 'fill-missing'
                              ? theme.pillActive
                              : 'bg-[#070709] border-white/[0.08] text-zinc-400 hover:text-zinc-200'
                          }`}
                        >
                          Missing Only
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                {/* Right / Bottom: Tour Stops Inline Adder + List */}
                <div className="md:col-span-7 space-y-3">
                  {/* Inline Tour Stop Creator */}
                  <div className={`p-3.5 rounded-xl bg-[#0d0d11] border ${theme.border} space-y-2.5`}>
                    <div className="flex items-center justify-between flex-wrap gap-1">
                      <span className={`font-mono text-xs font-bold ${theme.accentText} flex items-center gap-1.5`}>
                        <Plus className="w-3.5 h-3.5" />
                        <span>Add Tour Stop</span>
                      </span>
                      <span className="text-[10px] text-zinc-500 font-mono">
                        Date auto-advances +1 day after adding each stop
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <div>
                        <div className="flex items-center justify-between mb-0.5">
                          <label className="block font-mono text-[10px] text-zinc-400">
                            Start Date <span className={theme.accentText}>*</span>
                          </label>
                          {stopDate && (
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => setStopDate(addDaysToIsoDate(stopDate, 1))}
                                className={`px-1.5 py-0.2 rounded bg-[#111116] hover:bg-white/[0.08] text-[9px] font-mono ${theme.accentSoftText} border border-white/[0.10] cursor-pointer tabular-nums`}
                                title="Advance date by 1 day"
                              >
                                +1d
                              </button>
                              <button
                                type="button"
                                onClick={() => setStopDate(addDaysToIsoDate(stopDate, 2))}
                                className={`px-1.5 py-0.2 rounded bg-[#111116] hover:bg-white/[0.08] text-[9px] font-mono ${theme.accentSoftText} border border-white/[0.10] cursor-pointer tabular-nums`}
                                title="Advance date by 2 days"
                              >
                                +2d
                              </button>
                            </div>
                          )}
                        </div>
                        <input
                          type="date"
                          value={stopDate}
                          onChange={(e) => {
                            const val = e.target.value;
                            setStopDate(val);
                            if (stopEndDate && val && stopEndDate < val) setStopEndDate(val);
                          }}
                          className={`w-full bg-[#070709] border border-white/[0.09] rounded px-2 py-1 text-xs text-white font-mono tabular-nums ${theme.focusBorder} outline-none`}
                        />
                      </div>
                      <div>
                        <label className="block font-mono text-[10px] text-zinc-400 mb-0.5">
                          End Date <span className="text-zinc-500">(Fest Opt.)</span>
                        </label>
                        <input
                          type="date"
                          min={stopDate || undefined}
                          value={stopEndDate}
                          onChange={(e) => setStopEndDate(e.target.value)}
                          className={`w-full bg-[#070709] border border-white/[0.09] rounded px-2 py-1 text-xs text-white font-mono tabular-nums ${theme.focusBorder} outline-none`}
                        />
                      </div>
                      <div className="relative">
                        <label className="block font-mono text-[10px] text-zinc-400 mb-0.5">
                          Venue Name
                        </label>
                        <input
                          type="text"
                          placeholder="e.g. Puzzles, Reggies"
                          value={stopVenue}
                          onFocus={() => setActiveAutocompleteField('tour-venue')}
                          onBlur={() =>
                            setTimeout(() => {
                              setActiveAutocompleteField((prev) =>
                                prev === 'tour-venue' ? null : prev
                              );
                            }, 180)
                          }
                          onChange={(e) => {
                            setStopVenue(e.target.value);
                            setActiveAutocompleteField('tour-venue');
                          }}
                          className={`w-full bg-[#070709] border border-white/[0.09] rounded px-2 py-1 text-xs text-white font-mono ${theme.focusBorder} outline-none`}
                        />
                        {tourVenueSuggestions.length > 0 && (
                          <div className={`absolute left-0 right-0 top-full mt-1 z-30 bg-[#111116] border ${theme.dropdownBorder} rounded-xl shadow-2xl overflow-hidden divide-y divide-white/[0.06]`}>
                            {tourVenueSuggestions.map((v, idx) => (
                              <button
                                key={`tven-sug-${v.name}-${v.city}-${idx}`}
                                type="button"
                                onMouseDown={(e) => {
                                  e.preventDefault();
                                  handleSelectTourStopVenueSuggestion(v);
                                }}
                                className={`w-full px-2.5 py-1.5 text-left ${theme.dropdownHover} flex items-center justify-between gap-2 transition cursor-pointer`}
                              >
                                <span className="font-mono font-bold text-white truncate">
                                  {v.name}
                                </span>
                                <span className="text-[10px] font-mono text-zinc-400 shrink-0">
                                  {[v.city, v.state].filter(Boolean).join(', ')}
                                </span>
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-2">
                      <div className="col-span-2">
                        <label className="block font-mono text-[10px] text-zinc-400 mb-0.5">
                          City <span className={theme.accentText}>*</span>
                        </label>
                        <input
                          type="text"
                          placeholder="e.g. Dallas, Chicago"
                          value={stopCity}
                          onChange={(e) => setStopCity(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              handleAddTourStop();
                            }
                          }}
                          className={`w-full bg-[#070709] border border-white/[0.09] rounded px-2 py-1 text-xs text-white font-mono ${theme.focusBorder} outline-none`}
                        />
                      </div>
                      <div>
                        <label className="block font-mono text-[10px] text-zinc-400 mb-0.5">
                          State / Prov
                        </label>
                        <input
                          type="text"
                          placeholder="e.g. TX, IL"
                          value={stopState}
                          onChange={(e) => setStopState(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              handleAddTourStop();
                            }
                          }}
                          className={`w-full bg-[#070709] border border-white/[0.09] rounded px-2 py-1 text-xs text-white font-mono ${theme.focusBorder} outline-none`}
                        />
                      </div>
                    </div>

                    <div className="flex items-center gap-2 pt-1">
                      <input
                        type="url"
                        placeholder="Ticket URL (Optional)"
                        value={stopTicketUrl}
                        onChange={(e) => setStopTicketUrl(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleAddTourStop();
                          }
                        }}
                        className={`flex-1 bg-[#070709] border border-white/[0.09] rounded px-2 py-1 text-xs text-white font-mono ${theme.focusBorder} outline-none`}
                      />
                      <button
                        type="button"
                        onClick={handleAddTourStop}
                        className={`px-4 py-1.5 font-bold font-mono text-xs rounded transition cursor-pointer shrink-0 ${theme.primaryBtn}`}
                      >
                        + Add Stop
                      </button>
                    </div>

                    {stopDate &&
                      isShowPastOrEnded({
                        date: stopDate,
                        end_date: stopEndDate || undefined,
                      }) && (
                        <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-amber-950/40 border border-amber-500/35 text-amber-200 font-mono text-[10px]">
                          <span>
                            Selected date ({stopDate}) is in the past and will be filed as an
                            archived show.
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              const nextYearDate = shiftIsoDateYear(stopDate, 1);
                              setStopDate(nextYearDate);
                              if (stopEndDate)
                                setStopEndDate(shiftIsoDateYear(stopEndDate, 1));
                            }}
                            className="px-2 py-0.5 rounded bg-amber-500 hover:bg-amber-400 text-black font-bold shrink-0 cursor-pointer tabular-nums"
                          >
                            Use {shiftIsoDateYear(stopDate, 1)}
                          </button>
                        </div>
                      )}
                  </div>

                  {/* List of Added Tour Stops */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs font-bold text-zinc-300 uppercase tracking-wider">
                          Tour Stops
                        </span>
                        <span className="text-[10px] bg-[#111116] border border-white/[0.08] text-zinc-300 px-2 py-0.5 rounded-md font-mono tabular-nums">
                          {tourStops.length} Total
                        </span>
                      </div>
                      {tourStops.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setTourStops([])}
                          className="text-[10px] font-mono text-zinc-500 hover:text-rose-400 cursor-pointer"
                        >
                          Clear All
                        </button>
                      )}
                    </div>

                    {(() => {
                      const pastCount = tourStops.filter((s) =>
                        isShowPastOrEnded({ date: s.show_date, end_date: s.end_date })
                      ).length;
                      if (pastCount === 0) return null;
                      return (
                        <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-amber-950/40 border border-amber-500/35 text-amber-200 font-mono text-[11px]">
                          <span>
                            {pastCount} tour {pastCount === 1 ? 'stop has' : 'stops have'} a past
                            date (check year) and will show under Past Shows.
                          </span>
                          <button
                            type="button"
                            onClick={handleShiftAllPastStopsNextYear}
                            className="px-2.5 py-1 rounded bg-amber-500 hover:bg-amber-400 text-black font-bold text-[10px] shrink-0 cursor-pointer"
                          >
                            Shift Past Stops +1 Year
                          </button>
                        </div>
                      );
                    })()}

                    {tourStops.length === 0 ? (
                      <div className="p-6 text-center rounded-xl border border-dashed border-white/[0.10] bg-[#0a0a0d] text-zinc-500 font-mono text-xs space-y-1.5">
                        <div>
                          No tour stops added yet. Use the form above or click{' '}
                          <button
                            type="button"
                            onClick={() => setIsQuickPasteOpen(true)}
                            className={`${theme.accentText} underline cursor-pointer`}
                          >
                            Quick-Paste Tour Dates
                          </button>{' '}
                          to import a full routing list at once.
                        </div>
                      </div>
                    ) : (
                      <div className="max-h-60 overflow-y-auto space-y-1.5 pr-1">
                        {tourStops.map((stop, idx) => {
                          const isStopPast = isShowPastOrEnded({
                            date: stop.show_date,
                            end_date: stop.end_date,
                          });
                          return (
                            <div
                              key={stop.id}
                              className={`p-2 rounded-lg bg-[#0a0a0d] border flex items-center justify-between gap-2 transition ${
                                isStopPast
                                  ? 'border-amber-500/40 bg-amber-950/20'
                                  : 'border-white/[0.08] hover:border-white/[0.16]'
                              }`}
                            >
                              <div className="flex items-center gap-2 min-w-0 font-mono flex-1">
                                <span className="text-[10px] text-zinc-500 shrink-0 font-bold w-5 tabular-nums">
                                  #{idx + 1}
                                </span>
                                <input
                                  type="date"
                                  value={stop.show_date}
                                  onChange={(e) =>
                                    handleUpdateTourStopDate(stop.id, e.target.value)
                                  }
                                  aria-label={`Date for stop ${idx + 1}`}
                                  className={`bg-[#070709] border rounded px-1.5 py-0.5 text-[11px] font-bold font-mono tabular-nums shrink-0 outline-none ${
                                    isStopPast
                                      ? 'border-amber-500/60 text-amber-300'
                                      : `border-white/[0.09] ${theme.accentText} ${theme.focusBorder}`
                                  }`}
                                />
                                {stop.end_date && stop.end_date > stop.show_date && (
                                  <span className="text-[10px] text-amber-300 shrink-0 tabular-nums">
                                    – {stop.end_date}
                                  </span>
                                )}
                                <span className="text-zinc-200 font-semibold truncate">
                                  {stop.city}
                                  {stop.state ? `, ${stop.state}` : ''}
                                </span>
                                <span className="text-zinc-400 truncate">
                                  @ {stop.venue_name}
                                </span>
                              </div>

                              <div className="flex items-center gap-1.5 shrink-0">
                                {loadedTourGroup && (
                                  <span
                                    className={`px-1.5 py-0.5 rounded text-[9px] font-mono font-bold uppercase tracking-wider border ${
                                      stop.existingShowId
                                        ? 'bg-[#111116] border-white/[0.10] text-zinc-400'
                                        : theme.badge
                                    }`}
                                  >
                                    {stop.existingShowId ? 'Saved' : 'New'}
                                  </span>
                                )}
                                {isStopPast && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleUpdateTourStopDate(
                                        stop.id,
                                        shiftIsoDateYear(stop.show_date, 1)
                                      )
                                    }
                                    className="px-1.5 py-0.5 rounded bg-amber-500/20 hover:bg-amber-400 hover:text-black border border-amber-500/50 text-amber-300 font-mono font-bold text-[10px] cursor-pointer"
                                    title="Shift year forward by 1 year"
                                  >
                                    +1 Yr
                                  </button>
                                )}
                                {stop.ticket_url && (
                                  <ExternalLink className="w-3 h-3 text-cyan-400" />
                                )}
                                <button
                                  type="button"
                                  onClick={() => handleRemoveTourStop(stop.id)}
                                  className="text-zinc-500 hover:text-rose-400 p-1 transition cursor-pointer"
                                  title={
                                    stop.existingShowId
                                      ? 'Skip from this batch save (existing show page will NOT be deleted)'
                                      : 'Remove stop'
                                  }
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Batch Actions Footer */}
              <div className="pt-3 flex items-center justify-between border-t border-white/[0.08] flex-wrap gap-2">
                <p className="text-[11px] text-zinc-400 font-mono tabular-nums">
                  {tourStops.length === 0
                    ? 'Add or paste tour dates to generate separate community events.'
                    : existingStopCountInBatch > 0 && newStopCountInBatch > 0
                    ? `Will update ${existingStopCountInBatch} existing ${existingStopCountInBatch === 1 ? 'stop' : 'stops'} & add ${newStopCountInBatch} new ${newStopCountInBatch === 1 ? 'stop' : 'stops'} on this tour.`
                    : existingStopCountInBatch > 0
                    ? `Will update all ${existingStopCountInBatch} connected tour ${existingStopCountInBatch === 1 ? 'stop' : 'stops'} in place.`
                    : `Will generate ${tourStops.length} separate community show pages that can each be edited individually.`}
                </p>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={onClose}
                    className="px-4 py-2 bg-[#111116] hover:bg-white/[0.06] border border-white/[0.09] text-zinc-300 rounded-lg font-mono text-xs transition-colors cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleBatchCreateTour}
                    disabled={
                      isBatchCreating || tourStops.length === 0 || !tourHeadliner.trim()
                    }
                    className={`px-5 py-2 disabled:opacity-50 disabled:cursor-not-allowed font-bold rounded-lg font-mono text-xs transition-colors cursor-pointer flex items-center gap-2 ${theme.primaryBtn}`}
                  >
                    <span className="tabular-nums">
                      {isBatchCreating
                        ? existingStopCountInBatch > 0
                          ? 'Saving Tour Changes...'
                          : 'Creating Events...'
                        : existingStopCountInBatch > 0
                        ? `Save Tour Changes (${tourStops.length} ${tourStops.length === 1 ? 'Stop' : 'Stops'})`
                        : `Save & Create All (${tourStops.length}) Events`}
                    </span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Full-Resolution Pinch-to-Zoom Lightbox Modal */}
          <PhotoLightboxModal
            previewImage={lightboxImageUrl}
            setPreviewImage={setLightboxImageUrl}
          />
        </motion.div>
      </div>
    </AnimatePresence>
  );
};

export default CreateCommunityShowModal;
