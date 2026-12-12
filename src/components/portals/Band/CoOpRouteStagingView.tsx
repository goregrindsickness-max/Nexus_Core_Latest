import React, { useState, useEffect, useMemo } from 'react';
import {
  ChevronLeft,
  ChevronDown,
  ChevronUp,
  Plus,
  Trash2,
  Calendar,
  MapPin,
  Truck,
  Send,
  Clock,
  Sparkles,
  Users,
  Fuel,
  AlertTriangle,
  FileText,
  Check,
  Copy,
  TrendingUp,
  Sun,
  CloudSun,
  Wind,
  CloudRain,
  CloudSnow,
  CloudLightning,
  Cloud,
  Upload,
  Building2,
  Compass,
  ShieldAlert,
  Save,
  SlidersHorizontal,
  X,
  Package,
  DollarSign,
  CheckCircle2,
  Route,
  Layers,
} from 'lucide-react';
import { motion } from 'motion/react';
import { getShowWeatherAndWarnings } from '../../../utils/weatherUtils';
import { venuesStore } from '../../../utils/indexedDB';
import { MustVisitCityPin, OffDayPolicy, Offer, TourRouteConfig, TourShape } from '../../../types';
import {
  estimateDriveMetrics,
  validateTourLeg,
  autoBuildConstrainedRoute,
  matchVenuesForStop,
  buildProposalOfferFromStopAndVenue,
  MatchedVenueOption,
} from '../../../lib/tourRoutingEngine';
import { tourPackageManager } from '../../../lib/tourPackageManager';
import { useOffersManagement } from '../../../hooks/useOffersManagement';
import ItineraryImporterDrawer, { DraftImportedStop } from './ItineraryImporterDrawer';
import { ensureUUID, getSupabase } from '../../../supabase';
import {
  useLocalePreferences,
  formatCurrency,
  getCurrencySymbol,
  formatDistanceWithUnit,
} from '../../../utils/localePreferences';

type ActivePackageTab = 'route' | 'lineup' | 'backline' | 'fuel';

function getTransitMetrics(cityA: string, cityB: string) {
  const m = estimateDriveMetrics(cityA, cityB);
  return { distance: m.distanceMiles, hours: m.estimatedHours };
}

const getWeatherIcon = (conditions: string) => {
  const cond = conditions.toLowerCase();
  if (cond.includes('snow') || cond.includes('blizzard') || cond.includes('freezing')) return <CloudSnow className="w-3.5 h-3.5 text-sky-400" />;
  if (cond.includes('lightning') || cond.includes('thunderstorm')) return <CloudLightning className="w-3.5 h-3.5 text-yellow-400" />;
  if (cond.includes('rain') || cond.includes('shower') || cond.includes('storm')) return <CloudRain className="w-3.5 h-3.5 text-blue-400" />;
  if (cond.includes('wind') || cond.includes('breeze') || cond.includes('gale')) return <Wind className="w-3.5 h-3.5 text-teal-400" />;
  if (cond.includes('sunny') || cond.includes('clear') || cond.includes('heat')) return <Sun className="w-3.5 h-3.5 text-amber-400" />;
  if (cond.includes('cloudy') || cond.includes('overcast')) return <CloudSun className="w-3.5 h-3.5 text-zinc-400" />;
  return <Cloud className="w-3.5 h-3.5 text-zinc-400" />;
};

function generateCoOpShowContractDoc({
  tourName,
  node,
  bands,
  guaranteeBasis,
  gearAssets,
  currency = 'USD',
}: {
  tourName: string;
  node: any;
  bands: any[];
  guaranteeBasis: 'PER_SHOW' | 'FULL_RUN';
  gearAssets: any[];
  currency?: string;
}) {
  const dateStr = node.date || 'Date Pending';
  const venueStr = node.venue || 'Venue Pending';
  const cityStr = node.city || 'City Pending';
  const tourTitle = tourName ? tourName.toUpperCase() : 'CO-OPERATIVE TOUR PACKAGE';

  const bandGuaranteesText = bands
    .map((b: any) => {
      return `- ${b.name || 'Unnamed Band'}: ${formatCurrency(Number(b.guarantee) || 0, currency)} ${currency} (${guaranteeBasis === 'PER_SHOW' ? 'Per-Show Base Guarantee' : 'Consolidated Tour Split'})`;
    })
    .join('\n');

  const totalCoreGuar = bands.reduce((acc: number, b: any) => acc + (Number(b.guarantee) || 0), 0);
  const supportBands = node.localSupports || [];
  const supportGuar = supportBands.reduce((acc: number, s: any) => acc + (Number(s.guarantee) || 0), 0);
  const totalContractVal = totalCoreGuar + supportGuar;

  const supportText =
    supportBands.length > 0
      ? supportBands.map((s: any) => `- ${s.name || 'Local Support'} (Local Support): ${formatCurrency(Number(s.guarantee) || 0, currency)} ${currency}`).join('\n')
      : '- None (Core tour package lineup executes full bill)';

  const gearText =
    gearAssets.length > 0
      ? gearAssets
          .map((g: any) => {
            const supplier =
              g.supplierId === 'PROMOTER'
                ? 'Venue / Promoter'
                : bands.find((b: any) => b.id === g.supplierId)?.name || 'Unassigned';
            return `- ${g.name} (${g.category}) — Supplied by: ${supplier}`;
          })
          .join('\n')
      : '- Independent Load-In: No shared backline items specified.';

  return `===================================================================
CO-OPERATIVE PERFORMANCE BLOCK AGREEMENT & SHOW RIDER
===================================================================

TOUR PACKAGE: ${tourTitle}

SHOW DETAILS
Date: ${dateStr}
Venue: ${venueStr}
City: ${cityStr}

-------------------------------------------------------------------
Section 1: FINANCIAL ALLOCATIONS & GUARANTEES
-------------------------------------------------------------------
The promoter at ${venueStr} guarantees a combined package sum of
${formatCurrency(totalContractVal, currency)} ${currency} for this event.

Itemized Tour Package Splits:
${bandGuaranteesText}

Date-Specific Local Support:
${supportText}

-------------------------------------------------------------------
Section 2: TIMELINE & RUNNING ORDER
-------------------------------------------------------------------
Key Checkpoints:
- Load-In: ${node.loadIn || '14:00'}
- Performance Start: ${node.setTime || '21:00'}

-------------------------------------------------------------------
Section 3: SHARED BACKLINE & STAGE GEAR
-------------------------------------------------------------------
${gearText}

-------------------------------------------------------------------
Section 4: LINEUP AUTHORIZATION
-------------------------------------------------------------------
${bands.map((b: any) => `- ${b.accepted ? 'SIGNED' : 'PENDING'}: ${b.name || 'Unnamed Band'}`).join('\n')}

===================================================================`;
}

const BACKLINE_PRESETS = [
  { label: 'Drum Shell Pack', name: 'Shared Drum Shell Pack (Kick, Toms, Hardware)', category: 'Drums' },
  { label: 'Bass Rig', name: 'Shared Bass Rig (Amp Head + 8x10 / 4x10 Cab)', category: 'Amps & Cabinets' },
  { label: '2x 4x12 Cabs', name: 'Shared Guitar Cabinets (2x 4x12 Cabs)', category: 'Amps & Cabinets' },
  { label: 'IEM Rack', name: 'Shared Wireless IEM & Split Rack', category: 'Wireless / IEM' },
];

const FLEET_CONFIGS = [
  { name: 'Shared Van & Trailer', mpg: 14, detail: 'Single shared rig & trailer' },
  { name: 'Independent Vehicles', mpg: 12, detail: 'Multi-vehicle caravan avg' },
  { name: 'Tour Bus Rig', mpg: 6, detail: 'Coach bus + gear bay' },
  { name: 'Van & Trailer + Car', mpg: 10, detail: 'Combined van + chase vehicle' },
];

interface CoOpRouteStagingViewProps {
  onBack: () => void;
  triggerNotification: (msg: string) => void;
  addLog: (msg: string) => void;
  activeBandName?: string;
  activeBandId?: string;
  activeBandHomebase?: string;
  onCreateBatchOffers?: (newOffers: Offer[]) => void;
  onCommitImportedShows?: (selectedStops: DraftImportedStop[]) => void | Promise<void>;
}

const defaultSchedule = [
  { id: '1', time: '14:00', label: 'Co-op load-in & load-share' },
  { id: '2', time: '16:00', label: 'Shared Gear Setup' },
  { id: '3', time: '17:00', label: 'Co-Bill Soundcheck' },
  { id: '4', time: '18:00', label: 'Headliner Soundcheck' },
  { id: '5', time: '19:00', label: 'Doors Open' },
  { id: '6', time: '20:00', label: 'Support Performance' },
  { id: '7', time: '21:30', label: 'Headliner Performance' },
  { id: '8', time: '23:00', label: 'Curfew / Load-Out' },
];

export default function CoOpRouteStagingView({
  onBack,
  triggerNotification,
  addLog,
  activeBandName,
  activeBandId,
  activeBandHomebase,
  onCreateBatchOffers,
  onCommitImportedShows,
}: CoOpRouteStagingViewProps) {
  const { preferences: localePrefs, updatePreferences } = useLocalePreferences();
  const isMetric = localePrefs.distanceUnit === 'km';
  const activeCurrency = localePrefs.currency || 'USD';
  const currencySymbol = getCurrencySymbol(activeCurrency);

  const [tourName, setTourName] = useState('');
  const [transportType, setTransportType] = useState('Shared Van & Trailer');
  const [isLive, setIsLive] = useState(false);
  const [activePackageTab, setActivePackageTab] = useState<ActivePackageTab>('route');
  const [isConstraintsModalOpen, setIsConstraintsModalOpen] = useState(false);

  // Constraint-Based Route Config State — hydrated from active band homebase (no hardcoded Chicago, IL)
  const [tourShape, setTourShape] = useState<TourShape>('circle');
  const [startCity, setStartCity] = useState(() => (activeBandHomebase || '').trim());
  const [hasEditedStartCity, setHasEditedStartCity] = useState(false);
  const [flyOutCity, setFlyOutCity] = useState('');
  const [dateRangeStart, setDateRangeStart] = useState(() => new Date().toISOString().split('T')[0]);
  const [dateRangeEnd, setDateRangeEnd] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 10);
    return d.toISOString().split('T')[0];
  });
  const [idealMinMiles, setIdealMinMiles] = useState<number>(250);
  const [idealMaxMiles, setIdealMaxMiles] = useState<number>(310);
  const [ceilingMiles, setCeilingMiles] = useState<number>(400);
  const [offDayPolicy, setOffDayPolicy] = useState<OffDayPolicy>('max_1_per_week');
  const [mustVisitCities, setMustVisitCities] = useState<MustVisitCityPin[]>([]);
  const [pinCityInput, setPinCityInput] = useState('');
  const [pinDateInput, setPinDateInput] = useState('');
  const [venueMatchesByNodeId, setVenueMatchesByNodeId] = useState<Record<string, MatchedVenueOption[]>>({});
  const [loadingVenuesNodeId, setLoadingVenuesNodeId] = useState<string | null>(null);
  const [isImporterOpen, setIsImporterOpen] = useState(false);
  const [isSavingTourPackage, setIsSavingTourPackage] = useState(false);
  const [stagedTourPackageId] = useState<string>(() => ensureUUID(`tour-${Date.now()}`));

  useEffect(() => {
    const normalizedHomebase = (activeBandHomebase || '').trim();
    if (normalizedHomebase && !hasEditedStartCity && !startCity.trim()) {
      setStartCity(normalizedHomebase);
    }
  }, [activeBandHomebase, hasEditedStartCity, startCity]);

  // Time format toggle (12hr vs 24hr) synced with locale preferences
  const [use24Hour, setUse24Hour] = useState(() => localePrefs.timeFormat === '24h');
  useEffect(() => {
    setUse24Hour(localePrefs.timeFormat === '24h');
  }, [localePrefs.timeFormat]);

  // Venue Directory autocomplete
  const [venueDatabase, setVenueDatabase] = useState<any[]>([]);
  const [showVenueSuggestions, setShowVenueSuggestions] = useState<{ [nodeId: string]: boolean }>({});
  const [showCitySuggestions, setShowCitySuggestions] = useState<{ [nodeId: string]: boolean }>({});

  // Active expanded schedule planner ID
  const [expandedScheduleNodeId, setExpandedScheduleNodeId] = useState<string | null>(null);

  // Shared Backline starts empty (no hardcoded sample gear)
  const [gearAssets, setGearAssets] = useState<any[]>([]);
  const [newGearName, setNewGearName] = useState('');
  const [newGearCategory, setNewGearCategory] = useState('Amps & Cabinets');

  // Multi-band lineup starts with host band only (no hardcoded VOID_REAPER)
  const [bands, setBands] = useState<any[]>([
    {
      id: 'host',
      name: activeBandName && activeBandName !== 'Artist' ? activeBandName : '',
      guarantee: 800,
      accepted: true,
      isRegistered: true,
      isHost: true,
      role: 'HEADLINER',
    },
  ]);

  useEffect(() => {
    if (activeBandName && activeBandName !== 'Artist') {
      setBands((prev) =>
        prev.map((b) => (b.isHost && !b.name ? { ...b, name: activeBandName } : b.isHost ? { ...b, name: activeBandName } : b))
      );
    }
  }, [activeBandName]);

  // Financial verification shares — 100/0 for solo host, auto-rebalanced to 50/50 when first partner joins
  const [yourShare, setYourShare] = useState<number>(100);
  const [partnerShare, setPartnerShare] = useState<number>(0);

  // Active expanded stop index in Route & Stops tab
  const [activeNodeIndex, setActiveNodeIndex] = useState<number | null>(0);

  // Live Deal Calculator Slider States
  const [estimatedAttendance, setEstimatedAttendance] = useState<number>(300);
  const [avgTicketPrice, setAvgTicketPrice] = useState<number>(15);

  // Valuation basis setting
  const [guaranteeBasis, setGuaranteeBasis] = useState<'PER_SHOW' | 'FULL_RUN'>('PER_SHOW');

  // Gas & Transit estimation states
  const [gasPrice, setGasPrice] = useState<number>(3.65);
  const [metricFuelPrice, setMetricFuelPrice] = useState<number>(1.75);
  const [openedContractNodeId, setOpenedContractNodeId] = useState<string | null>(null);
  const [copiedContractNodeId, setCopiedContractNodeId] = useState<{ [nodeId: string]: boolean }>({});

  // Promoter pricing renegotiation state
  const [promoterProposedPrice] = useState<number>(0);
  const [negotiationStatus, setNegotiationStatus] = useState<'NONE' | 'PENDING' | 'ACCEPTED' | 'REJECTED'>('NONE');
  const [promoterGuarantees] = useState<{ [bandId: string]: number }>({});

  // Load registered venues on mount from IndexedDB
  useEffect(() => {
    let active = true;
    const defaultVenues = [
      { name: "Emo's Austin", city: 'Austin', state_province: 'TX' },
      { name: 'Tulips FTW', city: 'Fort Worth', state_province: 'TX' },
      { name: 'The Double Door', city: 'Chicago', state_province: 'IL' },
      { name: 'Cactus Club', city: 'Cudahy', state_province: 'WI' },
      { name: 'Whisky A Go Go', city: 'Los Angeles', state_province: 'CA' },
      { name: 'The Fillmore', city: 'San Francisco', state_province: 'CA' },
      { name: 'Bluebird Theater', city: 'Denver', state_province: 'CO' },
      { name: 'Showbox', city: 'Seattle', state_province: 'WA' },
    ];

    const loadVenues = async () => {
      try {
        const stored = await venuesStore.getItem('nexus_master_venues');
        if (active && stored) {
          const parsed = typeof stored === 'string' ? JSON.parse(stored) : stored;
          if (Array.isArray(parsed) && parsed.length > 0) {
            setVenueDatabase(parsed);
            return;
          }
        }
        const saved = localStorage.getItem('nexus_core_venues');
        if (active && saved) {
          const parsed = JSON.parse(saved);
          if (Array.isArray(parsed) && parsed.length > 0) {
            setVenueDatabase(parsed);
            return;
          }
        }
      } catch (e) {
        console.error(e);
      }
      if (active) setVenueDatabase(defaultVenues);
    };

    loadVenues();
    return () => {
      active = false;
    };
  }, []);

  // Stops list
  const [nodes, setNodes] = useState<any[]>([
    {
      id: 'node_1',
      date: '',
      city: '',
      venue: '',
      loadIn: '14:00',
      setTime: '21:00',
      backlineNotes: '',
      status: 'OPEN',
      schedule: defaultSchedule,
      localSupports: [],
    },
  ]);

  const routeConfig: TourRouteConfig = useMemo(
    () => ({
      tourShape,
      startCity,
      flyOutCity: tourShape === 'one_way' ? flyOutCity : startCity,
      startDate: dateRangeStart,
      endDate: dateRangeEnd,
      idealMinMiles,
      idealMaxMiles,
      ceilingMiles,
      offDayPolicy,
      mustVisitCities,
    }),
    [
      tourShape,
      startCity,
      flyOutCity,
      dateRangeStart,
      dateRangeEnd,
      idealMinMiles,
      idealMaxMiles,
      ceilingMiles,
      offDayPolicy,
      mustVisitCities,
    ]
  );

  const handleAddBandSlot = () => {
    if (bands.length >= 5) return;
    const newId = `band_${Date.now()}`;
    const nextBands = [
      ...bands,
      {
        id: newId,
        name: '',
        guarantee: 500,
        accepted: false,
        isRegistered: false,
        isHost: false,
        role: 'SUPPORT',
      },
    ];
    setBands(nextBands);
    if (bands.length === 1 && yourShare === 100 && partnerShare === 0) {
      setYourShare(50);
      setPartnerShare(50);
    }
    triggerNotification('Added band slot (max 5 total).');
  };

  const handleRemoveBandSlot = (bandId: string) => {
    const nextBands = bands.filter((item) => item.id !== bandId);
    setBands(nextBands);
    if (nextBands.length === 1) {
      setYourShare(100);
      setPartnerShare(0);
    }
    triggerNotification('Removed band slot.');
  };

  const handleAddMustVisitPin = () => {
    if (!pinCityInput.trim()) return;
    setMustVisitCities((prev) => [
      ...prev,
      {
        id: `pin_${Date.now()}`,
        city: pinCityInput.trim(),
        date: pinDateInput || undefined,
      },
    ]);
    setPinCityInput('');
    setPinDateInput('');
  };

  const handleAutoBuildRoute = (enterPlanner = false) => {
    if (!startCity.trim()) {
      triggerNotification('Enter a Start City before auto-building the route.');
      if (isLive) setIsConstraintsModalOpen(true);
      return;
    }
    const generated = autoBuildConstrainedRoute(routeConfig);
    if (generated.length === 0) {
      triggerNotification('Could not generate route stops from those parameters.');
      return;
    }
    const builtNodes = generated.map((g, i) => ({
      id: `auto_${Date.now()}_${i}`,
      date: g.date,
      city: g.city,
      venue: g.isOffDay ? 'Off Day / Travel Recovery' : '',
      loadIn: '14:00',
      setTime: '21:00',
      backlineNotes: g.notes || '',
      status: g.isOffDay ? 'OFF_DAY' : 'OPEN',
      schedule: defaultSchedule,
      localSupports: [],
    }));
    setNodes(builtNodes);
    setActiveNodeIndex(0);
    setIsConstraintsModalOpen(false);
    if (enterPlanner) {
      if (!tourName.trim()) setTourName(`${startCity.split(',')[0]} Run`);
      setIsLive(true);
      setActivePackageTab('route');
    }
    triggerNotification(`Built ${builtNodes.length}-stop ${tourShape === 'circle' ? 'Circle' : 'One-Way'} route.`);
    addLog(`Auto-built constrained ${tourShape} route (${builtNodes.length} stops, ceiling ${ceilingMiles} mi).`);
  };

  const handleMatchVenuesForNode = async (nodeId: string, city: string) => {
    if (!city || !city.trim()) {
      triggerNotification('Enter a City, State on this stop first to match venues.');
      return;
    }
    setLoadingVenuesNodeId(nodeId);
    try {
      const matches = await matchVenuesForStop(getSupabase(), city);
      setVenueMatchesByNodeId((prev) => ({ ...prev, [nodeId]: matches }));
      if (matches.length === 0) {
        triggerNotification(`No directory venues found near ${city}. Enter a custom venue name.`);
      } else {
        triggerNotification(`Matched ${matches.length} venues near ${city}.`);
      }
    } finally {
      setLoadingVenuesNodeId(null);
    }
  };

  const allBandsAccepted = bands.length > 0 && bands.every((b) => b.accepted);
  const originalPackagePrice = bands.reduce((total, b) => total + (Number(b.guarantee) || 0), 0);
  const currentPackagePrice = negotiationStatus === 'ACCEPTED' ? promoterProposedPrice : originalPackagePrice;
  const splitsValid = yourShare + partnerShare === 100;
  const isValidToDispatch = isLive && allBandsAccepted && bands.every((b) => b.name.trim()) && negotiationStatus !== 'PENDING' && splitsValid;

  const handleDraftProposalsForStop = (node: any) => {
    if (!node.city && !node.venue) {
      triggerNotification('Set a city or venue on this stop before drafting a proposal.');
      return;
    }
    const offer = buildProposalOfferFromStopAndVenue({
      bandId: activeBandId || 'b1',
      bandName: activeBandName || bands[0]?.name || 'Artist',
      tourPackageId: stagedTourPackageId,
      stop: {
        id: node.id,
        date: node.date || dateRangeStart,
        city: node.city,
        venueName: node.venue || `Target Venue (${node.city})`,
        venueId: node.venue_id,
        grossDeal: originalPackagePrice,
      },
      guaranteeAmount: originalPackagePrice || 750,
    });
    if (onCreateBatchOffers) {
      onCreateBatchOffers([offer]);
    } else {
      const cur = useOffersManagement.getState().offers;
      useOffersManagement.getState().setOffers([offer, ...cur]);
    }
    triggerNotification(`Drafted booking proposal for ${offer.venue_name}.`);
    addLog(`Drafted booking proposal to ${offer.venue_name} in ${offer.city}.`);
  };

  const handleDraftBatchProposalsAllStops = () => {
    const validNodes = nodes.filter((n) => n.status !== 'OFF_DAY' && (n.city || n.venue));
    if (validNodes.length === 0) {
      triggerNotification('Add or auto-build stops with cities/venues before drafting batch pitches.');
      return;
    }
    const batch = validNodes.map((n) => {
      const topMatch = (venueMatchesByNodeId[n.id] || [])[0];
      return buildProposalOfferFromStopAndVenue({
        bandId: activeBandId || 'b1',
        bandName: activeBandName || bands[0]?.name || 'Artist',
        tourPackageId: stagedTourPackageId,
        stop: {
          id: n.id,
          date: n.date || dateRangeStart,
          city: n.city || topMatch?.city || '',
          state: topMatch?.state_province,
          venueName: n.venue || topMatch?.name || `Target Room (${n.city})`,
          venueId: n.venue_id || topMatch?.id,
          grossDeal: originalPackagePrice,
        },
        venue: topMatch,
        guaranteeAmount: originalPackagePrice || 750,
      });
    });

    if (onCreateBatchOffers) {
      onCreateBatchOffers(batch);
    } else {
      const cur = useOffersManagement.getState().offers;
      useOffersManagement.getState().setOffers([...batch, ...cur]);
    }
    triggerNotification(`Drafted ${batch.length} booking pitches into your Offers pipeline.`);
    addLog(`Batch-drafted ${batch.length} booking offers from Multi-Band Tour Planner.`);
  };

  const handleSaveTourPackageToCloud = async () => {
    setIsSavingTourPackage(true);
    try {
      const nowIso = new Date().toISOString();
      const drumNotes = gearAssets
        .filter((g) => g.category === 'Drums')
        .map((g) => g.name)
        .join('; ');
      const bassNotes = gearAssets
        .filter((g) => g.category === 'Amps & Cabinets')
        .map((g) => g.name)
        .join('; ');
      const otherNotes = gearAssets
        .filter((g) => g.category !== 'Drums' && g.category !== 'Amps & Cabinets')
        .map((g) => g.name)
        .join('; ');

      await tourPackageManager.saveTour({
        id: stagedTourPackageId,
        title: tourName.trim() || `${(startCity || 'Regional').split(',')[0]} Tour Package`,
        headlinerClientName: activeBandName || bands[0]?.name || 'Artist',
        publicationStatus: 'embargoed_private',
        embargoUntilDate: dateRangeStart || nowIso.split('T')[0],
        status: 'ACTIVE',
        lineup_band_ids: activeBandId ? [activeBandId] : [],
        bands: bands.map((b, i) => ({
          id: `pkg-band-${i + 1}`,
          bandId: i === 0 && activeBandId ? activeBandId : undefined,
          name: b.name || `Band ${i + 1}`,
          role:
            b.role === 'HEADLINER'
              ? 'headliner'
              : b.role === 'CO-HEADLINER'
              ? 'direct_support'
              : 'opener',
          setMinutes: 45,
          guarantee: Number(b.guarantee) || 0,
          guaranteeType: 'fixed' as const,
          contactName: '',
          contactPhone: '',
          contactEmail: '',
          sharedGearNotes: '',
          membersCount: 4,
          avatarColor: '#A855F7',
        })),
        vehicles: [],
        backlineConfig: {
          drumKitNotes: drumNotes,
          bassRigNotes: bassNotes,
          trailerNotes: otherNotes,
        },
        routeConfig,
        createdAt: nowIso,
        updatedAt: nowIso,
        stops: nodes.map((n, idx) => ({
          id: n.id || `stop_${idx}`,
          date: n.date || dateRangeStart,
          venueName: n.venue || (n.status === 'OFF_DAY' ? 'OFF DAY' : `Pending Venue (${n.city || 'TBD'})`),
          city: n.city || '',
          state: n.state || '',
          status: 'pending' as const,
          loadInTime: n.loadIn || '15:00',
          soundcheckTime: '17:00',
          doorsTime: '19:00',
          showStartTime: n.setTime || '20:30',
          curfewTime: '23:30',
          venueContactName: '',
          venueContactPhone: '',
          venueContactEmail: '',
          grossDeal: originalPackagePrice,
          merchCutVenuePct: 10,
          parkingNotes: n.backlineNotes || '',
          hospitalityNotes: '',
          advancingDone: false,
          advancingStatus: n.status === 'OFF_DAY' ? 'Off Day' : 'Pending',
        })),
      });
      triggerNotification('Tour package saved to cloud.');
      addLog(`Saved tour package "${tourName || stagedTourPackageId}" with ${nodes.length} stops.`);
    } catch (e: any) {
      triggerNotification(`Failed to save tour package: ${e?.message || 'Unknown error'}`);
    } finally {
      setIsSavingTourPackage(false);
    }
  };

  const handleImportStopsIntoRouter = async (selected: DraftImportedStop[]) => {
    if (!selected || selected.length === 0) return;
    const importedNodes = selected.map((s, idx) => ({
      id: `imp_${Date.now()}_${idx}`,
      date: s.date,
      city: [s.city, s.state_province].filter(Boolean).join(', '),
      venue: s.matchedVenue?.name || s.venue_name || '',
      venue_id: s.matchedVenue?.id,
      loadIn: '14:00',
      setTime: '21:00',
      backlineNotes: s.notes || '',
      status: 'OPEN',
      schedule: defaultSchedule,
      localSupports: [],
    }));
    setNodes((prev) => {
      const hasOnlyBlank = prev.length === 1 && !prev[0].city && !prev[0].venue && !prev[0].date;
      return hasOnlyBlank ? importedNodes : [...prev, ...importedNodes];
    });
    setActiveNodeIndex(0);
    setIsLive(true);
    setActivePackageTab('route');
    if (onCommitImportedShows) {
      await onCommitImportedShows(selected);
    }
    triggerNotification(`Imported ${importedNodes.length} stops into Tour Package.`);
  };

  const handleInitializeStaging = () => {
    if (!tourName.trim()) {
      triggerNotification('Please enter a Tour Name.');
      return;
    }

    const blankBands = bands.filter((b) => !b.name.trim());
    if (blankBands.length > 0) {
      triggerNotification('Please enter names for all band slots.');
      return;
    }

    setIsLive(true);
    setActivePackageTab('route');
    triggerNotification('Tour package workspace initialized.');
    addLog(`Created tour package: ${tourName} (${bands.map((b) => b.name).join(', ')})`);
  };

  const handleAddNode = () => {
    const newId = `node_${Date.now()}`;
    setNodes((prev) => [
      ...prev,
      {
        id: newId,
        date: '',
        city: '',
        venue: '',
        loadIn: '14:00',
        setTime: '21:00',
        backlineNotes: '',
        status: 'OPEN',
        schedule: defaultSchedule,
        localSupports: [],
      },
    ]);
    setActiveNodeIndex(nodes.length);
  };

  const handleUpdateNode = (id: string, field: string, value: any) => {
    setNodes((prev) => prev.map((n) => (n.id === id ? { ...n, [field]: value } : n)));
  };

  const handleDeleteNode = (id: string) => {
    setNodes((prev) => prev.filter((n) => n.id !== id));
    setActiveNodeIndex(null);
  };

  const handleAddLocalSupport = (nodeId: string) => {
    setNodes((prev) =>
      prev.map((n) => {
        if (n.id !== nodeId) return n;
        const currentSupports = n.localSupports || [];
        return {
          ...n,
          localSupports: [
            ...currentSupports,
            {
              id: `support_${Date.now()}`,
              name: '',
              guarantee: 250,
              accepted: true,
              isRegistered: false,
            },
          ],
        };
      })
    );
    triggerNotification('Added local support slot.');
  };

  const handleUpdateLocalSupport = (nodeId: string, supportId: string, field: string, value: any) => {
    setNodes((prev) =>
      prev.map((n) => {
        if (n.id !== nodeId) return n;
        return {
          ...n,
          localSupports: (n.localSupports || []).map((s: any) => (s.id === supportId ? { ...s, [field]: value } : s)),
        };
      })
    );
  };

  const handleDeleteLocalSupport = (nodeId: string, supportId: string) => {
    setNodes((prev) =>
      prev.map((n) => {
        if (n.id !== nodeId) return n;
        return {
          ...n,
          localSupports: (n.localSupports || []).filter((s: any) => s.id !== supportId),
        };
      })
    );
    triggerNotification('Removed local support slot.');
  };

  const handleUpdateScheduleItem = (nodeId: string, itemId: string, field: string, value: string) => {
    setNodes((prev) =>
      prev.map((n) => {
        if (n.id !== nodeId) return n;
        const currentSchedule = n.schedule || defaultSchedule;
        return {
          ...n,
          schedule: currentSchedule.map((item: any) => (item.id === itemId ? { ...item, [field]: value } : item)),
        };
      })
    );
  };

  const handleAddScheduleItem = (nodeId: string) => {
    setNodes((prev) =>
      prev.map((n) => {
        if (n.id !== nodeId) return n;
        const currentSchedule = n.schedule || defaultSchedule;
        return {
          ...n,
          schedule: [...currentSchedule, { id: `sched_${Date.now()}`, time: '20:00', label: 'Custom Milestone' }],
        };
      })
    );
    triggerNotification('Added milestone to running order.');
  };

  const handleDeleteScheduleItem = (nodeId: string, itemId: string) => {
    setNodes((prev) =>
      prev.map((n) => {
        if (n.id !== nodeId) return n;
        const currentSchedule = n.schedule || defaultSchedule;
        return {
          ...n,
          schedule: currentSchedule.filter((item: any) => item.id !== itemId),
        };
      })
    );
  };

  const handleDispatch = () => {
    triggerNotification('Tour package pitched to regional promoters.');
    addLog(`Pitched tour package "${tourName}" to regional promoters.`);
  };

  const handleQuickAddBacklinePreset = (preset: { name: string; category: string }) => {
    const newAsset = {
      id: `gear_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name: preset.name,
      category: preset.category,
      supplierId: bands[0]?.id || 'host',
      utilizerIds: bands.map((b) => b.id),
      customDrumhead: {},
      wirelessIsolate: {},
    };
    setGearAssets((prev) => [...prev, newAsset]);
    triggerNotification(`Added "${preset.name}" to shared backline.`);
  };

  const handleAddCustomGearAsset = () => {
    if (!newGearName.trim()) {
      triggerNotification('Enter a gear asset name first.');
      return;
    }
    const newAsset = {
      id: `custom_gear_${Date.now()}`,
      name: newGearName.trim(),
      category: newGearCategory,
      supplierId: bands[0]?.id || 'host',
      utilizerIds: bands.map((b) => b.id),
      customDrumhead: {},
      wirelessIsolate: {},
    };
    setGearAssets((prev) => [...prev, newAsset]);
    setNewGearName('');
    triggerNotification(`Added "${newAsset.name}" to shared backline.`);
  };

  // Dynamic Transit & Financial Calculations
  const getRigMPG = (rig: string) => {
    const norm = rig.toLowerCase();
    if (norm.includes('bus')) return 6;
    if (norm.includes('sprinter') || norm.includes('cargo')) return 18;
    if (norm.includes('car') || norm.includes('combo')) return 10;
    if (norm.includes('independent')) return 12;
    return 14;
  };

  const activeRigMPG = getRigMPG(transportType);
  const activeRigLPer100Km = activeRigMPG > 0 ? 235.214583 / activeRigMPG : 16.8;

  const totalTourDistance = useMemo(() => {
    let total = 0;
    for (let i = 1; i < nodes.length; i++) {
      if (nodes[i - 1].city && nodes[i].city) {
        total += getTransitMetrics(nodes[i - 1].city, nodes[i].city).distance;
      }
    }
    return total;
  }, [nodes]);

  const totalTourDistanceKm = Math.round(totalTourDistance * 1.60934);
  const litersNeeded = totalTourDistanceKm > 0 ? (totalTourDistanceKm * activeRigLPer100Km) / 100 : 0;
  const gallonsNeeded = activeRigMPG > 0 ? totalTourDistance / activeRigMPG : 0;
  const estimatedFuelCost = isMetric
    ? litersNeeded * metricFuelPrice
    : gallonsNeeded * gasPrice;
  const fuelSplitPerBand = estimatedFuelCost / (bands.length || 1);

  const formatTime = (timeStr: string, is24h: boolean) => {
    if (!timeStr) return '';
    if (is24h) return timeStr;
    try {
      const cleaned = timeStr.trim().toUpperCase();
      if (cleaned.includes('AM') || cleaned.includes('PM')) return timeStr;
      const parts = cleaned.split(':');
      if (parts.length >= 1) {
        let h = parseInt(parts[0], 10);
        let mStr = '00';
        if (parts.length >= 2) {
          const mRaw = parseInt(parts[1], 10);
          mStr = isNaN(mRaw) ? '00' : mRaw < 10 ? `0${mRaw}` : mRaw.toString();
        }
        if (isNaN(h)) return timeStr;
        const ampm = h >= 12 ? 'PM' : 'AM';
        h = h % 12;
        h = h ? h : 12;
        return `${h}:${mStr} ${ampm}`;
      }
      return timeStr;
    } catch {
      return timeStr;
    }
  };

  // Backline Matrix Conflict Alerts
  const gearMatrixAlerts = useMemo(() => {
    const alerts: { type: 'danger' | 'warning' | 'info' | 'success'; text: string; action?: string }[] = [];
    const getBandName = (id: string) => {
      const b = bands.find((x) => x.id === id);
      return b?.name?.trim() || 'Host Band';
    };

    gearAssets.forEach((asset) => {
      if (asset.category === 'Drums' && asset.utilizerIds?.length >= 2) {
        const customDemandIds = asset.utilizerIds.filter((bid: string) => asset.customDrumhead?.[bid] === true);
        if (customDemandIds.length >= 2) {
          const names = customDemandIds.map((bid: string) => getBandName(bid)).join(' and ');
          alerts.push({
            type: 'danger',
            text: `Drumhead swap conflict: Both ${names} requested custom logo drumhead swaps on "${asset.name}".`,
            action: 'Use a standard neutral head or separate kits when changeovers are under 15 minutes.',
          });
        }
      }
      if (asset.category.includes('Wireless') && asset.utilizerIds?.length >= 2) {
        const isolatedIds = asset.utilizerIds.filter((bid: string) => asset.wirelessIsolate?.[bid] === true);
        if (isolatedIds.length >= 2) {
          const names = isolatedIds.map((bid: string) => getBandName(bid)).join(' and ');
          alerts.push({
            type: 'warning',
            text: `RF overlap warning: Multiple bands (${names}) marked isolated RF requirements on "${asset.name}".`,
            action: 'Coordinate frequency blocks in advance or run separate receivers.',
          });
        }
      }
      if (asset.supplierId && asset.supplierId !== 'PROMOTER' && (!asset.utilizerIds || asset.utilizerIds.length === 0)) {
        alerts.push({
          type: 'warning',
          text: `Unused payload: "${asset.name}" is hauled by ${getBandName(asset.supplierId)} with zero utilizing bands selected.`,
          action: 'Assign utilizing bands or remove to save trailer weight.',
        });
      }
      if (asset.utilizerIds && asset.utilizerIds.length > 0 && !asset.supplierId) {
        alerts.push({
          type: 'danger',
          text: `Unassigned supplier: "${asset.name}" has utilizing bands but no supplier assigned.`,
          action: 'Select which band or venue supplies this piece.',
        });
      }
    });

    ['Amps & Cabinets', 'Drums'].forEach((cat) => {
      const catAssets = gearAssets.filter((g) => g.category === cat);
      const exclusiveDeals = catAssets.filter(
        (g) => g.supplierId && g.supplierId !== 'PROMOTER' && g.utilizerIds?.length === 1 && g.utilizerIds[0] === g.supplierId
      );
      if (exclusiveDeals.length >= 2) {
        const names = exclusiveDeals.map((g) => getBandName(g.supplierId)).join(' and ');
        alerts.push({
          type: 'info',
          text: `Trailer redundancy: ${names} are hauling separate ${cat} rigs without sharing.`,
          action: 'Share a single rig to save trailer space and fuel.',
        });
      }
    });

    return alerts;
  }, [gearAssets, bands]);

  const renderRouteConstraintControls = (enterPlannerOnBuild: boolean) => (
    <div className="bg-[#0e1014] border border-zinc-800 rounded-xl p-4 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-zinc-800/80 pb-3">
        <div>
          <h4 className="text-xs font-bold uppercase tracking-wider text-white flex items-center gap-2">
            <Compass className="w-4 h-4 text-emerald-400 shrink-0" />
            Route Constraints &amp; Drive Guardrails
          </h4>
          <p className="text-[11px] text-zinc-400 font-sans mt-0.5">
            Set loop or fly-out geometry, daily mileage limits, rest days, and pinned cities.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setIsImporterOpen(true)}
            className="px-3 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 text-[10px] font-mono font-bold uppercase cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Upload className="w-3.5 h-3.5 text-emerald-400" /> Import Dates
          </button>
          <button
            type="button"
            onClick={() => handleAutoBuildRoute(enterPlannerOnBuild)}
            className="px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-black text-[10px] font-mono font-black uppercase cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Sparkles className="w-3.5 h-3.5" /> Auto-Build Route
          </button>
        </div>
      </div>

      {/* Tour Shape & Off-Day Policy */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <div>
          <label className="text-[10px] font-mono uppercase font-bold text-zinc-400 block mb-1">Tour Shape</label>
          <div className="grid grid-cols-2 gap-1 bg-black p-1 rounded-lg border border-zinc-800">
            <button
              type="button"
              onClick={() => setTourShape('circle')}
              className={`py-2 px-2 rounded-md text-[10px] font-mono font-bold uppercase cursor-pointer transition-colors ${
                tourShape === 'circle' ? 'bg-purple-500/20 text-purple-300 border border-purple-500/40' : 'text-zinc-500 hover:text-zinc-200'
              }`}
            >
              Circle (Loop)
            </button>
            <button
              type="button"
              onClick={() => setTourShape('one_way')}
              className={`py-2 px-2 rounded-md text-[10px] font-mono font-bold uppercase cursor-pointer transition-colors ${
                tourShape === 'one_way' ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40' : 'text-zinc-500 hover:text-zinc-200'
              }`}
            >
              One-Way (Fly-Out)
            </button>
          </div>
        </div>

        <div>
          <label className="text-[10px] font-mono uppercase font-bold text-zinc-400 block mb-1">Off-Day Policy</label>
          <div className="grid grid-cols-2 gap-1 bg-black p-1 rounded-lg border border-zinc-800">
            <button
              type="button"
              onClick={() => setOffDayPolicy('max_1_per_week')}
              className={`py-2 px-2 rounded-md text-[10px] font-mono font-bold uppercase cursor-pointer transition-colors ${
                offDayPolicy === 'max_1_per_week' ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40' : 'text-zinc-500 hover:text-zinc-200'
              }`}
            >
              Max 1 Rest / Wk
            </button>
            <button
              type="button"
              onClick={() => setOffDayPolicy('no_off_days')}
              className={`py-2 px-2 rounded-md text-[10px] font-mono font-bold uppercase cursor-pointer transition-colors ${
                offDayPolicy === 'no_off_days' ? 'bg-rose-500/20 text-rose-300 border border-rose-500/40' : 'text-zinc-500 hover:text-zinc-200'
              }`}
            >
              No Off Days
            </button>
          </div>
        </div>
      </div>

      {/* Start / Fly-Out / Date Range */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div>
          <label className="text-[10px] font-mono uppercase font-bold text-zinc-400 block mb-1">Start City</label>
          <input
            type="text"
            value={startCity}
            onChange={(e) => {
              setHasEditedStartCity(true);
              setStartCity(e.target.value);
            }}
            placeholder="e.g. Austin, TX"
            className="w-full bg-black border border-zinc-800 focus:border-emerald-400 rounded-lg px-3 py-2 text-xs text-white placeholder-zinc-600 font-mono outline-none"
          />
        </div>
        {tourShape === 'one_way' && (
          <div>
            <label className="text-[10px] font-mono uppercase font-bold text-zinc-400 block mb-1">Fly-Out City</label>
            <input
              type="text"
              value={flyOutCity}
              onChange={(e) => setFlyOutCity(e.target.value)}
              placeholder="e.g. Los Angeles, CA"
              className="w-full bg-black border border-zinc-800 focus:border-emerald-400 rounded-lg px-3 py-2 text-xs text-white placeholder-zinc-600 font-mono outline-none"
            />
          </div>
        )}
        <div>
          <label className="text-[10px] font-mono uppercase font-bold text-zinc-400 block mb-1">Window Start</label>
          <input
            type="date"
            value={dateRangeStart}
            onChange={(e) => setDateRangeStart(e.target.value)}
            className="w-full bg-black border border-zinc-800 focus:border-emerald-400 rounded-lg px-3 py-2 text-xs text-white font-mono outline-none"
          />
        </div>
        <div>
          <label className="text-[10px] font-mono uppercase font-bold text-zinc-400 block mb-1">Window End</label>
          <input
            type="date"
            value={dateRangeEnd}
            onChange={(e) => setDateRangeEnd(e.target.value)}
            className="w-full bg-black border border-zinc-800 focus:border-emerald-400 rounded-lg px-3 py-2 text-xs text-white font-mono outline-none"
          />
        </div>
      </div>

      {/* Drive-Distance Guardrails */}
      <div className="grid grid-cols-3 gap-2.5">
        <div>
          <label className="text-[10px] font-mono uppercase font-bold text-zinc-400 block mb-1 truncate">Ideal Min (mi)</label>
          <input
            type="number"
            value={idealMinMiles}
            onChange={(e) => setIdealMinMiles(Number(e.target.value) || 0)}
            className="w-full bg-black border border-zinc-800 focus:border-emerald-400 rounded-lg px-3 py-2 text-xs text-white font-mono tabular-nums outline-none"
          />
        </div>
        <div>
          <label className="text-[10px] font-mono uppercase font-bold text-zinc-400 block mb-1 truncate">Ideal Max (mi)</label>
          <input
            type="number"
            value={idealMaxMiles}
            onChange={(e) => setIdealMaxMiles(Number(e.target.value) || 0)}
            className="w-full bg-black border border-zinc-800 focus:border-emerald-400 rounded-lg px-3 py-2 text-xs text-white font-mono tabular-nums outline-none"
          />
        </div>
        <div>
          <label className="text-[10px] font-mono uppercase font-bold text-zinc-400 block mb-1 truncate">Ceiling (mi)</label>
          <input
            type="number"
            value={ceilingMiles}
            onChange={(e) => setCeilingMiles(Number(e.target.value) || 0)}
            className="w-full bg-black border border-zinc-800 focus:border-amber-400 rounded-lg px-3 py-2 text-xs text-amber-300 font-mono tabular-nums outline-none"
          />
        </div>
      </div>

      {/* Must-Visit Pinned Cities */}
      <div className="bg-black/60 border border-zinc-800/80 rounded-lg p-3 space-y-2">
        <span className="text-[10px] font-mono uppercase font-bold text-zinc-400 block">
          Must-Visit Pinned Cities
        </span>
        <div className="flex flex-col sm:flex-row gap-2">
          <input
            type="text"
            value={pinCityInput}
            onChange={(e) => setPinCityInput(e.target.value)}
            placeholder="e.g. Denver, CO"
            className="flex-1 bg-[#0e1014] border border-zinc-800 rounded-lg px-2.5 py-1.5 text-xs text-white placeholder-zinc-600 font-mono outline-none focus:border-purple-400"
          />
          <input
            type="date"
            value={pinDateInput}
            onChange={(e) => setPinDateInput(e.target.value)}
            className="bg-[#0e1014] border border-zinc-800 rounded-lg px-2.5 py-1.5 text-xs text-white font-mono outline-none focus:border-purple-400"
          />
          <button
            type="button"
            onClick={handleAddMustVisitPin}
            className="px-3 py-1.5 rounded-lg bg-purple-500/15 hover:bg-purple-500/25 border border-purple-500/40 text-purple-300 text-[10px] font-mono font-bold uppercase cursor-pointer whitespace-nowrap"
          >
            + Pin City
          </button>
        </div>
        {mustVisitCities.length > 0 && (
          <div className="flex flex-wrap gap-1.5 pt-1">
            {mustVisitCities.map((pin) => (
              <span
                key={pin.id}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-zinc-900 border border-zinc-700 text-[10px] font-mono text-zinc-200"
              >
                <MapPin className="w-2.5 h-2.5 text-emerald-400" />
                {pin.city}
                {pin.date ? ` · ${pin.date}` : ''}
                <button
                  type="button"
                  onClick={() => setMustVisitCities((prev) => prev.filter((p) => p.id !== pin.id))}
                  className="text-zinc-500 hover:text-rose-400 ml-1 cursor-pointer"
                  aria-label={`Remove ${pin.city}`}
                >
                  <X className="w-3 h-3" />
                </button>
              </span>
            ))}
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div className="flex flex-col h-full bg-black text-white font-sans">
      <div className="w-full space-y-4 mt-1 pb-6">
        {/* TOP NAVIGATION BAR */}
        <div className="flex items-center justify-between px-3 pt-1">
          <button
            type="button"
            onClick={onBack}
            className="px-3 py-1.5 rounded-lg bg-[#121216] hover:bg-[#18181b] border border-zinc-800 text-zinc-300 hover:text-white text-[10px] font-mono font-bold uppercase flex items-center gap-1 cursor-pointer whitespace-nowrap"
          >
            <ChevronLeft className="w-3.5 h-3.5" /> Back to Shows
          </button>
          <span className="text-[10px] font-mono uppercase tracking-widest text-purple-400 font-bold">
            Multi-Band Tour Planner
          </span>
        </div>

        {/* ================================================================
            STEP 1: INITIAL TOUR PACKAGE SETUP (!isLive)
            ================================================================ */}
        {!isLive && (
          <motion.div
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            className="space-y-4 w-full px-3"
          >
            <p className="text-zinc-400 text-xs max-w-xl mx-auto text-center leading-relaxed">
              Team up with partner bands to plan a shared tour route, lock guarantees and splits, coordinate backline, and pitch your run directly to regional promoters.
            </p>

            {/* Route Constraints (initial setup only — moved into modal once package is active) */}
            {renderRouteConstraintControls(true)}

            {/* Package Identity & Lineup */}
            <div className="bg-[#0e1014] border border-zinc-800 rounded-xl p-4 sm:p-5 space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-zinc-800/80 pb-3">
                <div>
                  <h4 className="text-xs font-bold uppercase tracking-wider text-white">Package Identity &amp; Lineup</h4>
                  <p className="text-[11px] text-zinc-400 mt-0.5">Name your run, select guarantee basis, and add up to 5 bands.</p>
                </div>
                <div className="grid grid-cols-2 bg-black rounded-lg p-1 border border-zinc-800 shrink-0">
                  <button
                    type="button"
                    onClick={() => setGuaranteeBasis('PER_SHOW')}
                    className={`text-[10px] px-3 py-1.5 font-mono font-bold uppercase rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                      guaranteeBasis === 'PER_SHOW' ? 'bg-purple-500/25 text-purple-200 border border-purple-500/40' : 'text-zinc-500 hover:text-zinc-300'
                    }`}
                  >
                    Per Show
                  </button>
                  <button
                    type="button"
                    onClick={() => setGuaranteeBasis('FULL_RUN')}
                    className={`text-[10px] px-3 py-1.5 font-mono font-bold uppercase rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                      guaranteeBasis === 'FULL_RUN' ? 'bg-purple-500/25 text-purple-200 border border-purple-500/40' : 'text-zinc-500 hover:text-zinc-300'
                    }`}
                  >
                    Full Run
                  </button>
                </div>
              </div>

              {/* Tour Name */}
              <div className="space-y-1.5">
                <label className="text-[10px] font-mono uppercase font-bold tracking-wider text-zinc-400 block">
                  Tour Name
                </label>
                <input
                  type="text"
                  placeholder="Enter tour name (e.g. Summer Midwest Assault)"
                  value={tourName}
                  onChange={(e) => setTourName(e.target.value)}
                  className="w-full bg-black border border-zinc-800 hover:border-purple-500/50 focus:border-purple-400 p-3 text-xs text-white placeholder-zinc-600 outline-none transition-colors rounded-lg font-mono"
                />
              </div>

              {/* Band Lineup Slots */}
              <div className="space-y-3">
                <div className="flex justify-between items-center gap-2">
                  <span className="text-[10px] font-mono uppercase font-bold tracking-wider text-zinc-400">
                    Tour Lineup &amp; Guarantees ({bands.length}/5)
                  </span>
                  {bands.length < 5 && (
                    <button
                      type="button"
                      onClick={handleAddBandSlot}
                      className="text-[10px] font-mono border border-purple-500/40 bg-purple-500/10 hover:bg-purple-500/20 text-purple-300 px-3 py-1.5 uppercase font-bold cursor-pointer transition-colors rounded-lg whitespace-nowrap"
                    >
                      + Add Partner Band
                    </button>
                  )}
                </div>

                <div className="space-y-2.5">
                  {bands.map((b, idx) => (
                    <div
                      key={`${b.id}-${idx}`}
                      className={`flex flex-col sm:flex-row gap-2.5 items-stretch sm:items-center p-3 rounded-lg border ${
                        b.isHost
                          ? 'border-emerald-500/30 bg-emerald-950/10'
                          : 'border-zinc-800 bg-black/60'
                      }`}
                    >
                      <div className="text-[10px] font-mono font-bold shrink-0 w-20 uppercase tracking-wider">
                        {b.isHost ? (
                          <span className="text-emerald-400">Host Band</span>
                        ) : (
                          <span className="text-purple-400">Partner #{idx}</span>
                        )}
                      </div>

                      <div className="flex-1 min-w-0">
                        <input
                          type="text"
                          placeholder={b.isHost ? 'Your band name' : 'Partner band name or @handle'}
                          value={b.name}
                          onChange={(e) => {
                            const val = e.target.value;
                            setBands((prev) => prev.map((item) => (item.id === b.id ? { ...item, name: val } : item)));
                          }}
                          className="w-full bg-black border border-zinc-800 focus:border-purple-400 text-white px-3 py-2 text-xs outline-none font-mono rounded-lg placeholder-zinc-600"
                        />
                      </div>

                      <div className="w-full sm:w-36 shrink-0 relative">
                        <select
                          value={b.role || (b.isHost ? 'HEADLINER' : 'SUPPORT')}
                          onChange={(e) => {
                            const val = e.target.value;
                            setBands((prev) => prev.map((item) => (item.id === b.id ? { ...item, role: val } : item)));
                          }}
                          className="w-full bg-black border border-zinc-800 focus:border-purple-400 text-white py-2 pl-3 pr-8 text-[10px] uppercase outline-none font-mono rounded-lg appearance-none cursor-pointer h-[36px]"
                        >
                          <option value="HEADLINER" className="bg-zinc-950">Headliner</option>
                          <option value="CO-HEADLINER" className="bg-zinc-950">Co-Headliner</option>
                          <option value="SUPPORT" className="bg-zinc-950">Support</option>
                        </select>
                        <ChevronDown className="absolute right-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-zinc-500 pointer-events-none" />
                      </div>

                      <div className="flex gap-2 items-center">
                        <div className="flex items-center bg-black border border-zinc-800 focus-within:border-emerald-400 px-2.5 w-36 shrink-0 h-[36px] rounded-lg">
                          <span className="text-emerald-400 text-xs font-mono font-bold">$</span>
                          <input
                            type="number"
                            placeholder="0"
                            value={b.guarantee}
                            onChange={(e) => {
                              const val = Number(e.target.value) || 0;
                              setBands((prev) => prev.map((item) => (item.id === b.id ? { ...item, guarantee: val } : item)));
                            }}
                            className="bg-transparent text-white pl-1.5 text-xs outline-none w-full text-left font-mono tabular-nums"
                          />
                          <span className="text-[9px] text-zinc-500 pl-1 uppercase font-mono shrink-0">
                            /{guaranteeBasis === 'PER_SHOW' ? 'show' : 'run'}
                          </span>
                        </div>

                        {!b.isHost && (
                          <button
                            type="button"
                            onClick={() => handleRemoveBandSlot(b.id)}
                            className="text-zinc-500 hover:text-rose-400 p-2 cursor-pointer bg-black border border-zinc-800 hover:border-rose-500/40 rounded-lg transition-colors shrink-0"
                            title="Remove Band"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Transport & Fuel Setup */}
            <div className="bg-[#0e1014] border border-zinc-800 rounded-xl p-4 sm:p-5 space-y-4">
              <div>
                <h4 className="text-xs font-bold uppercase tracking-wider text-white">Logistics &amp; Transportation</h4>
                <p className="text-[11px] text-zinc-400 mt-0.5">Select your touring rig and fuel benchmark for split estimates.</p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="text-[10px] font-mono uppercase font-bold tracking-wider text-zinc-400 block">
                    Transport Rig
                  </label>
                  <div className="relative">
                    <Truck className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <select
                      value={transportType}
                      onChange={(e) => setTransportType(e.target.value)}
                      className="w-full bg-black border border-zinc-800 focus:border-purple-400 py-2.5 pl-10 pr-8 text-xs text-white outline-none appearance-none cursor-pointer font-mono rounded-lg"
                    >
                      <option value="Shared Van & Trailer">Shared Van &amp; Trailer (14 MPG)</option>
                      <option value="Independent Vehicles">Independent Vehicles (12 MPG)</option>
                      <option value="Tour Bus Rig">Tour Bus Rig (6 MPG)</option>
                      <option value="Van & Trailer + Car">Van &amp; Trailer + Car (10 MPG)</option>
                    </select>
                    <ChevronDown className="w-3.5 h-3.5 text-zinc-500 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="text-[10px] font-mono uppercase font-bold tracking-wider text-zinc-400 block">
                    Fuel Benchmark ($/Gal)
                  </label>
                  <div className="flex items-center bg-black border border-zinc-800 focus-within:border-emerald-400 h-[40px] px-3 rounded-lg">
                    <span className="text-emerald-400 text-xs font-mono font-bold">$</span>
                    <input
                      type="number"
                      step="0.05"
                      min="1.00"
                      max="10.00"
                      value={gasPrice}
                      onChange={(e) => setGasPrice(Number(e.target.value) || 3.65)}
                      className="bg-transparent text-white pl-1.5 text-xs font-mono tabular-nums outline-none w-full text-left"
                      placeholder="3.65"
                    />
                  </div>
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={handleInitializeStaging}
              className="w-full py-3.5 px-4 rounded-xl font-mono font-black uppercase tracking-widest text-xs bg-gradient-to-r from-emerald-500 via-emerald-400 to-purple-500 text-black hover:brightness-110 active:scale-[0.99] transition-all cursor-pointer shadow-lg shadow-emerald-500/15"
            >
              Launch Tour Package Workspace
            </button>
          </motion.div>
        )}

        {/* ================================================================
            ACTIVE TOUR PACKAGE WORKSPACE: STICKY HUD + 4 FOCUSED SUB-TABS
            ================================================================ */}
        {isLive && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-4 px-2 sm:px-3">
            {/* STICKY PACKAGE SUMMARY HUD */}
            <div className="sticky top-0 z-30 bg-[#0b0d12]/95 backdrop-blur-md border border-zinc-800 rounded-xl p-3 sm:p-4 shadow-xl space-y-3">
              {/* Row 1: Title, Rig Badge & Compact Action Buttons */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div className="min-w-0 flex flex-wrap items-center gap-2">
                  <h3 className="text-sm sm:text-base font-display font-black tracking-tight text-white truncate">
                    {tourName || 'Untitled Tour Package'}
                  </h3>
                  <span className="inline-flex items-center gap-1 text-[10px] font-mono text-purple-300 bg-purple-500/10 border border-purple-500/30 px-2 py-0.5 rounded-md whitespace-nowrap">
                    <Truck className="w-3 h-3 shrink-0" />
                    {transportType}
                  </span>
                </div>

                {/* Compact Icon Actions: Save, Draft Pitches, 24H/12H */}
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={handleSaveTourPackageToCloud}
                    disabled={isSavingTourPackage}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-emerald-300 text-[10px] font-mono font-bold uppercase cursor-pointer transition-colors whitespace-nowrap"
                    title="Save Tour Package to Cloud"
                  >
                    <Save className="w-3.5 h-3.5 shrink-0" />
                    <span>{isSavingTourPackage ? 'Saving' : 'Save'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleDraftBatchProposalsAllStops}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-purple-500/15 hover:bg-purple-500/25 border border-purple-500/40 text-purple-300 text-[10px] font-mono font-bold uppercase cursor-pointer transition-colors whitespace-nowrap"
                    title="Draft Pitch Proposals for All Stops"
                  >
                    <Send className="w-3.5 h-3.5 shrink-0" />
                    <span>Draft Pitches</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const next = !use24Hour;
                      setUse24Hour(next);
                      updatePreferences({ timeFormat: next ? '24h' : '12h' });
                      triggerNotification(`Time format set to ${next ? '24H' : '12H'}.`);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 text-[10px] font-mono font-bold uppercase cursor-pointer transition-colors whitespace-nowrap"
                    title="Toggle 24-Hour / 12-Hour Clock"
                  >
                    <Clock className="w-3 h-3 text-zinc-400 shrink-0" />
                    <span>{use24Hour ? '24H' : '12H'}</span>
                  </button>
                </div>
              </div>

              {/* Row 2: Key Telemetry Strip (Tabular Numerals) */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2 border-t border-zinc-800/80 text-left">
                <div className="min-w-0">
                  <span className="text-[9px] font-mono uppercase tracking-wider text-zinc-500 block">Lineup</span>
                  <span className="text-xs sm:text-sm font-mono font-bold text-white tabular-nums">
                    {bands.length} {bands.length === 1 ? 'Band' : 'Bands'}
                  </span>
                </div>
                <div className="min-w-0">
                  <span className="text-[9px] font-mono uppercase tracking-wider text-zinc-500 block">Routing</span>
                  <span className="text-xs sm:text-sm font-mono font-bold text-white tabular-nums">
                    {nodes.length} {nodes.length === 1 ? 'Stop' : 'Stops'}
                  </span>
                </div>
                <div className="min-w-0">
                  <span className="text-[9px] font-mono uppercase tracking-wider text-zinc-500 block">
                    Guarantee / {guaranteeBasis === 'PER_SHOW' ? 'Show' : 'Run'}
                  </span>
                  <span className="text-xs sm:text-sm font-mono font-bold text-emerald-400 tabular-nums">
                    {formatCurrency(currentPackagePrice, activeCurrency, { maximumFractionDigits: 0 })}
                  </span>
                </div>
                <div className="min-w-0">
                  <span className="text-[9px] font-mono uppercase tracking-wider text-zinc-500 block">Est. Fuel Split</span>
                  <span className="text-xs sm:text-sm font-mono font-bold text-purple-300 tabular-nums">
                    {formatCurrency(fuelSplitPerBand, activeCurrency, { maximumFractionDigits: 0 })}/band
                  </span>
                </div>
              </div>

              {/* Row 3: 4 Segmented Sub-Tabs */}
              <div className="w-full overflow-x-auto scrollbar-none pt-1">
                <div className="grid grid-cols-4 min-w-[440px] gap-1 bg-black/90 border border-zinc-800 rounded-lg p-1 font-mono text-[10px] font-bold uppercase tracking-wider">
                  <button
                    type="button"
                    onClick={() => setActivePackageTab('route')}
                    className={`py-2 px-2.5 rounded-md flex items-center justify-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap ${
                      activePackageTab === 'route'
                        ? 'bg-emerald-500 text-black font-black shadow-sm'
                        : 'text-zinc-400 hover:text-white'
                    }`}
                  >
                    <Route className="w-3.5 h-3.5 shrink-0" />
                    <span>Route &amp; Stops</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActivePackageTab('lineup')}
                    className={`py-2 px-2.5 rounded-md flex items-center justify-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap ${
                      activePackageTab === 'lineup'
                        ? 'bg-emerald-500 text-black font-black shadow-sm'
                        : 'text-zinc-400 hover:text-white'
                    }`}
                  >
                    <Users className="w-3.5 h-3.5 shrink-0" />
                    <span>Lineup &amp; Splits</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActivePackageTab('backline')}
                    className={`py-2 px-2.5 rounded-md flex items-center justify-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap ${
                      activePackageTab === 'backline'
                        ? 'bg-purple-500 text-white font-black shadow-sm'
                        : 'text-zinc-400 hover:text-white'
                    }`}
                  >
                    <Layers className="w-3.5 h-3.5 shrink-0" />
                    <span>Backline</span>
                    <span
                      className={`text-[9px] px-1.5 py-0.2 rounded font-mono tabular-nums ${
                        activePackageTab === 'backline'
                          ? 'bg-black/30 text-white'
                          : 'bg-zinc-900 text-zinc-400 border border-zinc-800'
                      }`}
                    >
                      {gearAssets.length}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActivePackageTab('fuel')}
                    className={`py-2 px-2.5 rounded-md flex items-center justify-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap ${
                      activePackageTab === 'fuel'
                        ? 'bg-purple-500 text-white font-black shadow-sm'
                        : 'text-zinc-400 hover:text-white'
                    }`}
                  >
                    <Fuel className="w-3.5 h-3.5 shrink-0" />
                    <span>Fuel &amp; Rig</span>
                  </button>
                </div>
              </div>
            </div>

            {/* ================================================================
                SUB-TAB 1: ROUTE & STOPS (Default)
                ================================================================ */}
            {activePackageTab === 'route' && (
              <div className="space-y-4">
                {/* Compact Route Action Bar */}
                <div className="flex flex-wrap items-center justify-between gap-2 bg-[#0e1014] border border-zinc-800 rounded-xl p-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleAutoBuildRoute(false)}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-black font-mono font-black text-[10px] uppercase tracking-wider cursor-pointer transition-colors whitespace-nowrap"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      Auto-Build Route
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsConstraintsModalOpen(true)}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 font-mono font-bold text-[10px] uppercase tracking-wider cursor-pointer transition-colors whitespace-nowrap"
                    >
                      <SlidersHorizontal className="w-3.5 h-3.5 text-purple-400" />
                      Edit Route Constraints
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsImporterOpen(true)}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-300 font-mono font-bold text-[10px] uppercase tracking-wider cursor-pointer transition-colors whitespace-nowrap"
                    >
                      <Upload className="w-3.5 h-3.5 text-emerald-400" />
                      Import Dates
                    </button>
                  </div>
                  <span className="text-[10px] font-mono text-zinc-500 tabular-nums">
                    {startCity ? `Origin: ${startCity}` : 'Origin not set'} · Max {formatDistanceWithUnit(ceilingMiles, localePrefs.distanceUnit)}/leg
                  </span>
                </div>

                {/* Collapsible Stop Rows */}
                <div className="space-y-3">
                  {nodes.map((node, index) => {
                    const nodeSchedule = node.schedule || defaultSchedule;
                    const isExpanded = activeNodeIndex === index;
                    const prevNode = index > 0 ? nodes[index - 1] : null;
                    const legMetrics = prevNode ? estimateDriveMetrics(prevNode.city, node.city) : null;
                    const legValidation = legMetrics
                      ? validateTourLeg(
                          legMetrics.distanceMiles,
                          routeConfig.idealMinMiles,
                          routeConfig.idealMaxMiles,
                          routeConfig.ceilingMiles
                        )
                      : null;

                    const stopNum = String(index + 1).padStart(2, '0');
                    const statusLabel =
                      node.status === 'OFF_DAY'
                        ? 'Off Day'
                        : node.venue
                        ? 'Venue Set'
                        : node.city
                        ? 'Routing'
                        : 'Open';

                    return (
                      <React.Fragment key={`${node.id}-${index}`}>
                        {/* Transit Leg Divider */}
                        {index > 0 && prevNode && (
                          <div className="mx-3 pl-3.5 py-1 border-l border-dashed border-zinc-700 flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono text-zinc-400">
                            <span className="inline-flex items-center gap-1.5">
                              <Truck className="w-3 h-3 text-purple-400 shrink-0" />
                              Drive to <strong className="text-zinc-200">{node.city || 'Next Stop'}</strong>
                            </span>
                            <div className="flex flex-wrap items-center gap-2 tabular-nums">
                              {legValidation && legValidation.distanceMiles > 0 ? (
                                <>
                                  <span>{formatDistanceWithUnit(legValidation.distanceMiles, localePrefs.distanceUnit)}</span>
                                  <span className="text-zinc-600">·</span>
                                  <span>~{legValidation.estimatedHours} hrs</span>
                                  <span className="text-zinc-600">·</span>
                                  <span
                                    className={
                                      legValidation.tier === 'violation'
                                        ? 'text-rose-400 font-bold'
                                        : legValidation.tier === 'warning'
                                        ? 'text-orange-400 font-bold'
                                        : legValidation.tier === 'caution'
                                        ? 'text-amber-400 font-bold'
                                        : 'text-emerald-400 font-bold'
                                    }
                                  >
                                    {legValidation.badgeLabel}
                                  </span>
                                </>
                              ) : (
                                <span className="text-zinc-600">Add cities on both stops to calculate leg drive</span>
                              )}
                            </div>
                          </div>
                        )}

                        {/* Stop Card */}
                        <div className="border border-zinc-800 bg-[#0e1014] rounded-xl overflow-hidden">
                          {/* Compact Stop Row Header */}
                          <button
                            type="button"
                            onClick={() => setActiveNodeIndex(isExpanded ? null : index)}
                            className={`w-full px-3.5 py-3 bg-[#111319] hover:bg-[#161922] flex items-center justify-between gap-3 text-left cursor-pointer transition-colors ${
                              isExpanded ? 'border-b border-zinc-800' : ''
                            }`}
                          >
                            <div className="min-w-0 flex-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-mono">
                              <span className="font-black text-emerald-400 tabular-nums shrink-0">Stop {stopNum}</span>
                              <span className="text-zinc-600">·</span>
                              <span className="text-zinc-200 font-semibold tabular-nums">{node.date || 'Date TBD'}</span>
                              <span className="text-zinc-600">·</span>
                              <span className="text-white font-bold truncate">{node.city || 'City TBD'}</span>
                              {node.venue && (
                                <>
                                  <span className="text-zinc-600">·</span>
                                  <span className="text-zinc-400 truncate">{node.venue}</span>
                                </>
                              )}
                            </div>

                            <div className="flex items-center gap-2.5 shrink-0">
                              <span
                                className={`text-[10px] font-mono font-bold uppercase ${
                                  node.status === 'OFF_DAY'
                                    ? 'text-amber-400'
                                    : node.venue
                                    ? 'text-emerald-400'
                                    : 'text-zinc-500'
                                }`}
                              >
                                {statusLabel}
                              </span>
                              {isExpanded ? (
                                <ChevronUp className="w-4 h-4 text-zinc-400" />
                              ) : (
                                <ChevronDown className="w-4 h-4 text-zinc-400" />
                              )}
                            </div>
                          </button>

                          {/* Expanded Stop Details */}
                          {isExpanded && (
                            <div className="p-4 space-y-4 bg-[#0b0d12]">
                              {/* Date, City & Venue Inputs */}
                              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                                <div className="relative">
                                  <label className="text-[9px] font-mono uppercase text-zinc-500 block mb-1">Show Date</label>
                                  <div className="relative">
                                    <Calendar className="w-3.5 h-3.5 text-purple-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                                    <input
                                      type="date"
                                      value={node.date}
                                      onChange={(e) => handleUpdateNode(node.id, 'date', e.target.value)}
                                      className="w-full bg-black border border-zinc-800 focus:border-emerald-400 rounded-lg py-2 pl-9 pr-3 text-xs text-white font-mono outline-none"
                                    />
                                  </div>
                                </div>

                                <div className="relative">
                                  <label className="text-[9px] font-mono uppercase text-zinc-500 block mb-1">City, State</label>
                                  <div className="relative">
                                    <MapPin className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                                    <input
                                      type="text"
                                      placeholder="City, State"
                                      value={node.city}
                                      onChange={(e) => {
                                        handleUpdateNode(node.id, 'city', e.target.value);
                                        setShowCitySuggestions((prev) => ({ ...prev, [node.id]: true }));
                                      }}
                                      onFocus={() => setShowCitySuggestions((prev) => ({ ...prev, [node.id]: true }))}
                                      className="w-full bg-black border border-zinc-800 focus:border-emerald-400 rounded-lg py-2 pl-9 pr-3 text-xs text-white placeholder-zinc-600 font-mono outline-none"
                                    />
                                  </div>
                                  {showCitySuggestions[node.id] && node.city && (() => {
                                    const uniqueCities = Array.from(
                                      new Set(venueDatabase.map((v) => `${v.city}${v.state_province ? `, ${v.state_province}` : ''}`))
                                    ).filter((c: string) => c.toLowerCase().includes(node.city.toLowerCase()));
                                    if (uniqueCities.length === 0) return null;
                                    return (
                                      <div className="absolute z-40 left-0 right-0 mt-1 max-h-36 overflow-y-auto bg-[#0e1014] border border-zinc-700 rounded-lg divide-y divide-zinc-800 shadow-2xl">
                                        <div className="px-2.5 py-1.5 text-[9px] font-mono uppercase text-purple-400 flex justify-between items-center">
                                          <span>Suggested Cities</span>
                                          <button
                                            type="button"
                                            onClick={() => setShowCitySuggestions((prev) => ({ ...prev, [node.id]: false }))}
                                            className="text-zinc-500 hover:text-white cursor-pointer"
                                          >
                                            Close
                                          </button>
                                        </div>
                                        {uniqueCities.slice(0, 5).map((citySelection, cIdx) => (
                                          <button
                                            key={`${citySelection}-${cIdx}`}
                                            type="button"
                                            onClick={() => {
                                              handleUpdateNode(node.id, 'city', citySelection);
                                              setShowCitySuggestions((prev) => ({ ...prev, [node.id]: false }));
                                            }}
                                            className="w-full text-left px-2.5 py-2 hover:bg-zinc-800 text-xs text-zinc-200 font-mono cursor-pointer"
                                          >
                                            {citySelection}
                                          </button>
                                        ))}
                                      </div>
                                    );
                                  })()}
                                </div>

                                <div className="relative space-y-1.5">
                                  <label className="text-[9px] font-mono uppercase text-zinc-500 block">Target Venue</label>
                                  <div className="flex gap-1.5">
                                    <input
                                      type="text"
                                      placeholder="Venue name"
                                      value={node.venue}
                                      onChange={(e) => {
                                        handleUpdateNode(node.id, 'venue', e.target.value);
                                        setShowVenueSuggestions((prev) => ({ ...prev, [node.id]: true }));
                                      }}
                                      onFocus={() => setShowVenueSuggestions((prev) => ({ ...prev, [node.id]: true }))}
                                      className="w-full bg-black border border-zinc-800 focus:border-emerald-400 rounded-lg py-2 px-3 text-xs text-white placeholder-zinc-600 font-mono outline-none"
                                    />
                                    <button
                                      type="button"
                                      onClick={() => handleMatchVenuesForNode(node.id, node.city)}
                                      disabled={loadingVenuesNodeId === node.id}
                                      className="px-2.5 py-2 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-emerald-500/40 text-emerald-400 text-[10px] font-mono font-bold uppercase shrink-0 cursor-pointer inline-flex items-center gap-1 whitespace-nowrap"
                                    >
                                      <Building2 className="w-3.5 h-3.5" />
                                      {loadingVenuesNodeId === node.id ? '...' : 'Match'}
                                    </button>
                                  </div>

                                  {showVenueSuggestions[node.id] && node.venue && (() => {
                                    const filtered = venueDatabase.filter(
                                      (v) =>
                                        v.name.toLowerCase().includes(node.venue.toLowerCase()) ||
                                        (v.city && v.city.toLowerCase().includes(node.venue.toLowerCase()))
                                    );
                                    if (filtered.length === 0) return null;
                                    return (
                                      <div className="absolute z-40 left-0 right-0 mt-1 max-h-44 overflow-y-auto bg-[#0e1014] border border-zinc-700 rounded-lg divide-y divide-zinc-800 shadow-2xl">
                                        <div className="px-2.5 py-1.5 text-[9px] font-mono uppercase text-purple-400 flex justify-between items-center">
                                          <span>Directory Venues</span>
                                          <button
                                            type="button"
                                            onClick={() => setShowVenueSuggestions((prev) => ({ ...prev, [node.id]: false }))}
                                            className="text-zinc-500 hover:text-white cursor-pointer"
                                          >
                                            Close
                                          </button>
                                        </div>
                                        {filtered.slice(0, 5).map((vSelection, vIdx) => (
                                          <button
                                            key={`${vSelection.name}-${vIdx}`}
                                            type="button"
                                            onClick={() => {
                                              handleUpdateNode(node.id, 'venue', vSelection.name);
                                              if (vSelection.city) {
                                                const suffix = vSelection.state_province ? `, ${vSelection.state_province}` : '';
                                                handleUpdateNode(node.id, 'city', `${vSelection.city}${suffix}`);
                                              }
                                              setShowVenueSuggestions((prev) => ({ ...prev, [node.id]: false }));
                                              triggerNotification(`Selected ${vSelection.name}.`);
                                            }}
                                            className="w-full text-left px-2.5 py-2 hover:bg-zinc-800 text-xs text-zinc-200 flex justify-between items-center cursor-pointer"
                                          >
                                            <span className="font-semibold">{vSelection.name}</span>
                                            <span className="text-[10px] font-mono text-zinc-500">
                                              {vSelection.city}
                                              {vSelection.state_province ? `, ${vSelection.state_province}` : ''}
                                            </span>
                                          </button>
                                        ))}
                                      </div>
                                    );
                                  })()}
                                </div>
                              </div>

                              {/* Matched Venues Panel */}
                              {(venueMatchesByNodeId[node.id] || []).length > 0 && (
                                <div className="bg-black/70 border border-emerald-500/30 rounded-lg p-3 space-y-2">
                                  <div className="flex items-center justify-between text-[10px] font-mono uppercase text-emerald-400">
                                    <span>Venue Matches (Ranked by Fit &amp; Payout)</span>
                                    <button
                                      type="button"
                                      onClick={() => handleDraftProposalsForStop(node)}
                                      className="text-emerald-300 hover:underline font-bold cursor-pointer"
                                    >
                                      + Draft Offer
                                    </button>
                                  </div>
                                  <div className="space-y-1.5 max-h-36 overflow-y-auto">
                                    {(venueMatchesByNodeId[node.id] || []).map((v) => (
                                      <div
                                        key={v.id}
                                        className="flex items-center justify-between gap-2 bg-[#121216] border border-zinc-800 px-2.5 py-1.5 rounded-lg text-[10px] font-mono"
                                      >
                                        <div className="min-w-0">
                                          <span className="text-white font-bold truncate block">{v.name}</span>
                                          <span className="text-zinc-500 text-[9px]">
                                            {v.city}
                                            {v.state_province ? `, ${v.state_province}` : ''} · Cap {v.capacity || 'N/A'} · Fit {v.genre_fit ?? 75}%
                                          </span>
                                        </div>
                                        <button
                                          type="button"
                                          onClick={() => {
                                            handleUpdateNode(node.id, 'venue', v.name);
                                            handleUpdateNode(node.id, 'venue_id', v.id);
                                            if (v.city) {
                                              handleUpdateNode(node.id, 'city', [v.city, v.state_province].filter(Boolean).join(', '));
                                            }
                                            triggerNotification(`Attached ${v.name} to Stop ${stopNum}.`);
                                          }}
                                          className="px-2.5 py-1 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/40 text-[9px] font-bold uppercase shrink-0 cursor-pointer"
                                        >
                                          Select
                                        </button>
                                      </div>
                                    ))}
                                  </div>
                                </div>
                              )}

                              {/* Load-In, Set Time & Notes */}
                              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 bg-black/50 p-3 rounded-lg border border-zinc-800/80">
                                <div className="flex items-center justify-between gap-2 text-xs">
                                  <span className="text-zinc-400 font-mono uppercase text-[10px] font-bold">Load-In</span>
                                  <div className="flex items-center gap-2">
                                    <input
                                      type="text"
                                      value={node.loadIn}
                                      onChange={(e) => handleUpdateNode(node.id, 'loadIn', e.target.value)}
                                      className="bg-zinc-950 border border-zinc-800 focus:border-purple-400 rounded px-2 py-1 w-16 text-center text-white font-mono text-xs outline-none tabular-nums"
                                      placeholder="14:00"
                                    />
                                    <span className="text-[10px] text-zinc-500 font-mono tabular-nums">
                                      {formatTime(node.loadIn, use24Hour)}
                                    </span>
                                  </div>
                                </div>

                                <div className="flex items-center justify-between gap-2 text-xs">
                                  <span className="text-zinc-400 font-mono uppercase text-[10px] font-bold">Set Time</span>
                                  <div className="flex items-center gap-2">
                                    <input
                                      type="text"
                                      value={node.setTime}
                                      onChange={(e) => handleUpdateNode(node.id, 'setTime', e.target.value)}
                                      className="bg-zinc-950 border border-zinc-800 focus:border-purple-400 rounded px-2 py-1 w-16 text-center text-white font-mono text-xs outline-none tabular-nums"
                                      placeholder="21:00"
                                    />
                                    <span className="text-[10px] text-zinc-500 font-mono tabular-nums">
                                      {formatTime(node.setTime, use24Hour)}
                                    </span>
                                  </div>
                                </div>

                                <div className="flex items-center gap-2 text-xs">
                                  <span className="text-zinc-400 font-mono uppercase text-[10px] font-bold shrink-0">Notes</span>
                                  <input
                                    type="text"
                                    value={node.backlineNotes}
                                    onChange={(e) => handleUpdateNode(node.id, 'backlineNotes', e.target.value)}
                                    className="bg-zinc-950 border border-zinc-800 focus:border-purple-400 rounded px-2.5 py-1 flex-1 text-white placeholder-zinc-600 text-xs outline-none"
                                    placeholder="Backline or load-in notes"
                                  />
                                </div>
                              </div>

                              {/* Weather Forecast (when city is set) */}
                              {node.city && (() => {
                                const weatherData = getShowWeatherAndWarnings({
                                  id: node.id,
                                  name: node.venue || 'Show',
                                  city: node.city,
                                  date: node.date,
                                  show_type: 'Festival',
                                  festival_name:
                                    node.venue && (node.venue.toLowerCase().includes('festival') || node.venue.toLowerCase().includes('fest'))
                                      ? node.venue
                                      : '',
                                } as any);

                                return (
                                  <div className="bg-black/50 border border-zinc-800/80 rounded-lg p-3 space-y-2">
                                    <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono text-zinc-400">
                                      <span className="font-bold uppercase tracking-wider text-zinc-300 flex items-center gap-1.5">
                                        {getWeatherIcon(weatherData.conditions)}
                                        Weather Forecast · {weatherData.temp}°F {weatherData.conditions}
                                      </span>
                                      <span className="tabular-nums">
                                        Humidity {weatherData.humidity}% · Wind {weatherData.windSpeed} mph · {weatherData.isOutdoor ? 'Outdoor' : 'Indoor'}
                                      </span>
                                    </div>
                                    {weatherData.warnings.length > 0 && (
                                      <div className="space-y-1.5">
                                        {weatherData.warnings.map((w, wIdx) => (
                                          <div
                                            key={`warn-${node.id}-${wIdx}`}
                                            className={`p-2 border rounded-lg text-[11px] flex items-start gap-2 ${w.color}`}
                                          >
                                            <span className={`px-1.5 py-0.5 text-[9px] font-mono font-bold uppercase rounded shrink-0 ${w.badgeColor}`}>
                                              {w.severity}
                                            </span>
                                            <div>
                                              <strong className="block text-white font-semibold">{w.title}</strong>
                                              <span className="text-[10px] opacity-90">{w.description}</span>
                                            </div>
                                          </div>
                                        ))}
                                      </div>
                                    )}
                                  </div>
                                );
                              })()}

                              {/* Local Opening Acts */}
                              <div className="bg-black/50 border border-zinc-800/80 rounded-lg p-3 space-y-2.5">
                                <div className="flex justify-between items-center gap-2">
                                  <span className="text-xs font-bold text-zinc-200 uppercase tracking-wider">
                                    Local Opening Acts
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => handleAddLocalSupport(node.id)}
                                    className="text-[10px] font-mono border border-zinc-700 hover:border-purple-400 bg-zinc-900 text-purple-300 hover:text-white px-2.5 py-1 rounded-md uppercase font-bold transition-colors cursor-pointer"
                                  >
                                    + Add Local Support
                                  </button>
                                </div>

                                {!node.localSupports || node.localSupports.length === 0 ? (
                                  <p className="text-[11px] text-zinc-500">
                                    Core tour package lineup only — no local support added for this date.
                                  </p>
                                ) : (
                                  <div className="space-y-2">
                                    {node.localSupports.map((supp: any, sIdx: number) => (
                                      <div key={`${supp.id}-${sIdx}`} className="flex flex-col sm:flex-row gap-2 items-stretch sm:items-center">
                                        <span className="text-[10px] font-mono font-bold text-purple-400 uppercase shrink-0 w-20">
                                          Support {sIdx + 1}
                                        </span>
                                        <input
                                          type="text"
                                          placeholder="Local band name"
                                          value={supp.name}
                                          onChange={(e) => handleUpdateLocalSupport(node.id, supp.id, 'name', e.target.value)}
                                          className="bg-black border border-zinc-800 focus:border-purple-400 text-white px-2.5 py-1.5 text-xs outline-none flex-1 rounded-lg font-mono"
                                        />
                                        <div className="flex items-center bg-black border border-zinc-800 focus-within:border-emerald-400 px-2.5 w-28 rounded-lg h-[34px]">
                                          <span className="text-emerald-400 text-xs font-mono font-bold">{currencySymbol}</span>
                                          <input
                                            type="number"
                                            placeholder="0"
                                            value={supp.guarantee}
                                            onChange={(e) =>
                                              handleUpdateLocalSupport(node.id, supp.id, 'guarantee', Number(e.target.value) || 0)
                                            }
                                            className="bg-transparent text-white pl-1.5 text-xs outline-none w-full text-left font-mono tabular-nums"
                                          />
                                        </div>
                                        <button
                                          type="button"
                                          onClick={() => handleDeleteLocalSupport(node.id, supp.id)}
                                          className="text-zinc-500 hover:text-rose-400 p-1.5 cursor-pointer self-end sm:self-auto"
                                          title="Remove Local Support"
                                        >
                                          <Trash2 className="w-3.5 h-3.5" />
                                        </button>
                                      </div>
                                    ))}
                                    <div className="pt-2 border-t border-zinc-800/80 flex justify-between items-center text-[10px] font-mono text-zinc-400 tabular-nums">
                                      <span>Show Guarantee Total (Core + Local)</span>
                                      <span className="text-emerald-400 font-bold">
                                        {formatCurrency(
                                          originalPackagePrice +
                                            node.localSupports.reduce((sum: number, s: any) => sum + (Number(s.guarantee) || 0), 0),
                                          activeCurrency,
                                          { maximumFractionDigits: 0 }
                                        )}
                                      </span>
                                    </div>
                                  </div>
                                )}
                              </div>

                              {/* 8-Milestone Collapsible Running Order */}
                              <div className="border-t border-zinc-800/80 pt-3 space-y-2">
                                <button
                                  type="button"
                                  onClick={() => setExpandedScheduleNodeId(expandedScheduleNodeId === node.id ? null : node.id)}
                                  className="w-full flex items-center justify-between text-xs font-mono font-bold text-purple-300 hover:text-purple-200 cursor-pointer"
                                >
                                  <span className="inline-flex items-center gap-1.5">
                                    <Clock className="w-3.5 h-3.5" />
                                    Set Times &amp; Schedule ({nodeSchedule.length} milestones)
                                  </span>
                                  {expandedScheduleNodeId === node.id ? (
                                    <ChevronUp className="w-4 h-4" />
                                  ) : (
                                    <ChevronDown className="w-4 h-4" />
                                  )}
                                </button>

                                {expandedScheduleNodeId === node.id && (
                                  <div className="border border-zinc-800 bg-black rounded-lg p-3 space-y-2.5">
                                    <div className="flex justify-between items-center border-b border-zinc-800 pb-2">
                                      <span className="text-[10px] font-mono uppercase font-bold text-zinc-400">
                                        Running Order Milestones
                                      </span>
                                      <button
                                        type="button"
                                        onClick={() => handleAddScheduleItem(node.id)}
                                        className="text-[10px] font-mono border border-purple-500/40 bg-purple-500/10 hover:bg-purple-500/20 text-purple-300 px-2.5 py-1 rounded uppercase font-bold cursor-pointer"
                                      >
                                        + Add Milestone
                                      </button>
                                    </div>

                                    <div className="space-y-1.5 max-h-64 overflow-y-auto pr-1">
                                      {nodeSchedule.map((item: any, mIdx: number) => (
                                        <div key={`${item.id}-${mIdx}`} className="flex gap-2 items-center">
                                          <input
                                            type="text"
                                            value={item.time}
                                            onChange={(e) => handleUpdateScheduleItem(node.id, item.id, 'time', e.target.value)}
                                            className="bg-zinc-950 border border-zinc-800 focus:border-purple-400 text-white px-2 py-1.5 text-xs font-mono w-16 text-center rounded outline-none tabular-nums"
                                            placeholder="19:30"
                                          />
                                          <span className="text-[10px] text-zinc-500 font-mono hidden sm:inline w-16 tabular-nums">
                                            {formatTime(item.time, use24Hour)}
                                          </span>
                                          <input
                                            type="text"
                                            value={item.label}
                                            onChange={(e) => handleUpdateScheduleItem(node.id, item.id, 'label', e.target.value)}
                                            className="bg-zinc-950 border border-zinc-800 focus:border-purple-400 text-white px-2.5 py-1.5 text-xs flex-1 rounded outline-none"
                                            placeholder="Milestone description"
                                          />
                                          {nodeSchedule.length > 1 && (
                                            <button
                                              type="button"
                                              onClick={() => handleDeleteScheduleItem(node.id, item.id)}
                                              className="text-zinc-500 hover:text-rose-400 p-1 cursor-pointer"
                                              title="Remove Milestone"
                                            >
                                              <Trash2 className="w-3.5 h-3.5" />
                                            </button>
                                          )}
                                        </div>
                                      ))}
                                    </div>
                                  </div>
                                )}
                              </div>

                              {/* Regional Viability Index + Contract & Rider Generator */}
                              <div className="pt-3 border-t border-zinc-800/80 grid grid-cols-1 md:grid-cols-2 gap-3">
                                {/* Regional Viability Index */}
                                <div className="bg-black/60 border border-zinc-800 rounded-lg p-3.5 flex flex-col justify-between gap-2">
                                  <div className="flex items-center justify-between">
                                    <span className="text-[10px] font-mono uppercase font-bold text-zinc-300 flex items-center gap-1.5">
                                      <TrendingUp className="w-3.5 h-3.5 text-emerald-400" />
                                      Regional Viability Index
                                    </span>
                                  </div>
                                  {(() => {
                                    const totalShowGuarantees =
                                      originalPackagePrice +
                                      (node.localSupports
                                        ? node.localSupports.reduce((sum: number, s: any) => sum + (Number(s.guarantee) || 0), 0)
                                        : 0);
                                    const legDistance = prevNode ? getTransitMetrics(prevNode.city, node.city).distance : 0;

                                    let toneClass = 'bg-emerald-950/15 border-emerald-500/25 text-emerald-300';
                                    let label = 'Tour Kickoff Anchor';
                                    let desc = 'Opening stop of the tour package. Serves as your routing launch point.';

                                    if (legDistance > 0) {
                                      const yieldRatioMiles = totalShowGuarantees / legDistance;
                                      const displayDist = isMetric ? legDistance * 1.60934 : legDistance;
                                      const yieldRatioDisplay = totalShowGuarantees / displayDist;
                                      const unitSuffix = isMetric ? 'km' : 'mi';
                                      const formattedYield = `${formatCurrency(yieldRatioDisplay, activeCurrency, { maximumFractionDigits: 1 })}/${unitSuffix}`;
                                      if (yieldRatioMiles >= 8) {
                                        toneClass = 'bg-emerald-950/15 border-emerald-500/25 text-emerald-300';
                                        label = `Strong Payout Yield (${formattedYield})`;
                                        desc = 'High guarantee density relative to drive distance and fuel spend.';
                                      } else if (yieldRatioMiles >= 3) {
                                        toneClass = 'bg-amber-950/15 border-amber-500/25 text-amber-300';
                                        label = `Viable Transit Leg (${formattedYield})`;
                                        desc = 'Balanced guarantee-to-distance ratio for standard routing.';
                                      } else {
                                        toneClass = 'bg-rose-950/15 border-rose-500/25 text-rose-300';
                                        label = `Heavy Transit Overhead (${formattedYield})`;
                                        desc = 'Long drive relative to guarantee. Consider raising the ask or adding an interim stop.';
                                      }
                                    }

                                    return (
                                      <div className={`p-3 rounded-lg border text-xs space-y-1 ${toneClass}`}>
                                        <div className="font-mono font-bold uppercase text-[11px]">{label}</div>
                                        <p className="text-zinc-400 text-[11px] leading-relaxed">{desc}</p>
                                      </div>
                                    );
                                  })()}
                                </div>

                                {/* Contract & Rider Generator */}
                                <div className="bg-black/60 border border-zinc-800 rounded-lg p-3.5 flex flex-col justify-between gap-3">
                                  <div>
                                    <span className="text-[10px] font-mono uppercase font-bold text-zinc-300 flex items-center gap-1.5">
                                      <FileText className="w-3.5 h-3.5 text-purple-400" />
                                      Contract &amp; Rider Generator
                                    </span>
                                    <p className="text-zinc-400 text-[11px] leading-relaxed mt-1.5">
                                      Bundle this stop&apos;s timeline, local support, guaranteed splits, and shared backline into a ready-to-send promoter contract.
                                    </p>
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => setOpenedContractNodeId(openedContractNodeId === node.id ? null : node.id)}
                                    className="w-full py-2.5 px-3 rounded-lg font-mono font-bold uppercase tracking-wider text-[10px] bg-purple-500/15 hover:bg-purple-500/25 border border-purple-500/40 text-purple-200 transition-colors cursor-pointer flex items-center justify-center gap-1.5"
                                  >
                                    <span>{openedContractNodeId === node.id ? 'Hide Performance Contract' : 'Generate Performance Contract'}</span>
                                    {openedContractNodeId === node.id ? (
                                      <ChevronUp className="w-3.5 h-3.5" />
                                    ) : (
                                      <ChevronDown className="w-3.5 h-3.5" />
                                    )}
                                  </button>
                                </div>
                              </div>

                              {/* Contract Document Preview */}
                              {openedContractNodeId === node.id && (
                                <div className="border border-zinc-800 bg-black rounded-lg p-3.5 space-y-2.5">
                                  <div className="flex justify-between items-center gap-2">
                                    <span className="text-[10px] font-mono uppercase font-bold text-purple-300">
                                      Performance Agreement · Stop {stopNum}
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        const text = generateCoOpShowContractDoc({
                                          tourName,
                                          node,
                                          bands,
                                          guaranteeBasis,
                                          gearAssets,
                                          currency: activeCurrency,
                                        });
                                        navigator.clipboard.writeText(text);
                                        setCopiedContractNodeId((prev) => ({ ...prev, [node.id]: true }));
                                        triggerNotification(`Copied contract for Stop ${stopNum}.`);
                                        setTimeout(() => {
                                          setCopiedContractNodeId((prev) => ({ ...prev, [node.id]: false }));
                                        }, 2000);
                                      }}
                                      className="inline-flex items-center gap-1.5 bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-emerald-300 text-[10px] px-2.5 py-1 rounded-md font-mono font-bold uppercase cursor-pointer"
                                    >
                                      {copiedContractNodeId[node.id] ? (
                                        <>
                                          <Check className="w-3 h-3" /> Copied
                                        </>
                                      ) : (
                                        <>
                                          <Copy className="w-3 h-3" /> Copy Contract
                                        </>
                                      )}
                                    </button>
                                  </div>
                                  <textarea
                                    readOnly
                                    rows={11}
                                    value={generateCoOpShowContractDoc({
                                      tourName,
                                      node,
                                      bands,
                                      guaranteeBasis,
                                      gearAssets,
                                      currency: activeCurrency,
                                    })}
                                    className="w-full bg-[#07080b] text-[11px] text-zinc-300 p-3 border border-zinc-800 rounded-lg font-mono focus:outline-none focus:border-purple-400 resize-y whitespace-pre"
                                  />
                                </div>
                              )}

                              {/* Remove Stop */}
                              {nodes.length > 1 && (
                                <div className="flex justify-end pt-1">
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteNode(node.id)}
                                    className="inline-flex items-center gap-1.5 text-[10px] font-mono uppercase text-zinc-500 hover:text-rose-400 cursor-pointer transition-colors"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" /> Remove Stop {stopNum}
                                  </button>
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      </React.Fragment>
                    );
                  })}
                </div>

                {/* Single Clean + ADD TOUR STOP Button */}
                <button
                  type="button"
                  onClick={handleAddNode}
                  className="w-full py-3 px-4 rounded-xl bg-[#0e1014] hover:bg-zinc-900 border border-dashed border-zinc-700 hover:border-emerald-400 text-emerald-400 font-mono text-xs font-bold uppercase tracking-wider transition-colors flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Plus className="w-4 h-4" /> Add Tour Stop
                </button>

                {/* PITCH TOUR PACKAGE TO REGIONAL PROMOTERS CARD */}
                <div className="bg-[#0e1014] border border-zinc-800 rounded-xl p-4 space-y-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] font-bold">
                      <span
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border ${
                          splitsValid
                            ? 'bg-emerald-500/10 border-emerald-500/35 text-emerald-400'
                            : 'bg-rose-500/10 border-rose-500/35 text-rose-400'
                        }`}
                      >
                        {splitsValid ? <CheckCircle2 className="w-3.5 h-3.5" /> : <AlertTriangle className="w-3.5 h-3.5" />}
                        {splitsValid ? 'Splits Locked ✓' : `Splits Total ${yourShare + partnerShare}% (Must Equal 100%)`}
                      </span>

                      <span
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border ${
                          allBandsAccepted
                            ? 'bg-emerald-500/10 border-emerald-500/35 text-emerald-400'
                            : 'bg-amber-500/10 border-amber-500/35 text-amber-300'
                        }`}
                      >
                        {allBandsAccepted ? <CheckCircle2 className="w-3.5 h-3.5" /> : <Clock className="w-3.5 h-3.5" />}
                        {allBandsAccepted ? 'Co-Bill Authorized ✓' : 'Pending Partner Sign-Off'}
                      </span>
                    </div>

                    {(!splitsValid || !allBandsAccepted) && (
                      <button
                        type="button"
                        onClick={() => setActivePackageTab('lineup')}
                        className="text-[10px] font-mono font-bold uppercase text-purple-300 hover:text-purple-200 underline cursor-pointer"
                      >
                        Resolve in Lineup &amp; Splits
                      </button>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={handleDispatch}
                    disabled={!isValidToDispatch}
                    className={`w-full py-3.5 px-5 rounded-xl font-mono font-black text-xs uppercase tracking-wider transition-all flex items-center justify-center gap-2 ${
                      isValidToDispatch
                        ? 'bg-gradient-to-r from-emerald-500 via-emerald-400 to-purple-500 text-black hover:brightness-110 shadow-lg shadow-emerald-500/20 cursor-pointer'
                        : 'bg-zinc-900 border border-zinc-800 text-zinc-500 cursor-not-allowed'
                    }`}
                  >
                    <Send className="w-4 h-4 shrink-0" />
                    <span>Pitch Tour Package to Regional Promoters</span>
                  </button>
                </div>
              </div>
            )}

            {/* ================================================================
                SUB-TAB 2: LINEUP & SPLITS
                ================================================================ */}
            {activePackageTab === 'lineup' && (
              <div className="space-y-4">
                {/* Band Roster & Consent */}
                <div className="bg-[#0e1014] border border-zinc-800 rounded-xl p-4 space-y-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800/80 pb-3">
                    <div>
                      <h4 className="text-xs font-bold uppercase tracking-wider text-white flex items-center gap-2">
                        <Users className="w-4 h-4 text-emerald-400" />
                        Band Roster &amp; Co-Bill Consent
                      </h4>
                      <p className="text-[11px] text-zinc-400 mt-0.5">
                        Manage touring lineup billing roles, partner invites, and co-bill sign-off.
                      </p>
                    </div>
                    {bands.length < 5 && (
                      <button
                        type="button"
                        onClick={handleAddBandSlot}
                        className="px-3 py-1.5 rounded-lg bg-purple-500/15 hover:bg-purple-500/25 border border-purple-500/40 text-purple-300 text-[10px] font-mono font-bold uppercase cursor-pointer whitespace-nowrap"
                      >
                        + Add Band Slot
                      </button>
                    )}
                  </div>

                  <div className="space-y-2.5">
                    {bands.map((b, idx) => (
                      <div
                        key={`${b.id}-${idx}`}
                        className="bg-black/60 border border-zinc-800 rounded-lg p-3.5 flex flex-col lg:flex-row justify-between items-stretch lg:items-center gap-3"
                      >
                        <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 flex-1 min-w-0">
                          <div className="flex-1 min-w-0">
                            <input
                              type="text"
                              value={b.name}
                              placeholder={b.isHost ? 'Host band name' : 'Partner band name or @handle'}
                              onChange={(e) => {
                                const val = e.target.value;
                                setBands((prev) => prev.map((item) => (item.id === b.id ? { ...item, name: val } : item)));
                              }}
                              className="w-full bg-zinc-950 border border-zinc-800 focus:border-purple-400 rounded-lg px-3 py-1.5 text-xs font-mono font-bold text-white outline-none"
                            />
                            <div className="flex items-center gap-2 text-[10px] font-mono text-zinc-500 mt-1">
                              <span>{b.isHost ? 'Host' : 'Partner'}</span>
                              <span>·</span>
                              <span className={b.isRegistered ? 'text-emerald-400' : 'text-amber-400'}>
                                {b.isRegistered ? 'Verified Roster' : 'Invite Pending'}
                              </span>
                            </div>
                          </div>

                          <div className="relative w-full sm:w-36 shrink-0">
                            <select
                              value={b.role || (b.isHost ? 'HEADLINER' : 'SUPPORT')}
                              onChange={(e) => {
                                const val = e.target.value;
                                setBands((prev) => prev.map((item) => (item.id === b.id ? { ...item, role: val } : item)));
                              }}
                              className="w-full bg-zinc-950 border border-zinc-800 focus:border-purple-400 text-white py-1.5 pl-3 pr-8 text-[10px] uppercase font-mono rounded-lg appearance-none cursor-pointer"
                            >
                              <option value="HEADLINER" className="bg-zinc-950">Headliner</option>
                              <option value="CO-HEADLINER" className="bg-zinc-950">Co-Headliner</option>
                              <option value="SUPPORT" className="bg-zinc-950">Support</option>
                            </select>
                            <ChevronDown className="w-3.5 h-3.5 text-zinc-500 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-950 border border-zinc-800 cursor-pointer select-none">
                            <input
                              type="checkbox"
                              checked={b.accepted}
                              disabled={b.isHost}
                              onChange={(e) => {
                                const checked = e.target.checked;
                                setBands((prev) => prev.map((item) => (item.id === b.id ? { ...item, accepted: checked } : item)));
                                triggerNotification(`Consent updated for ${b.name || 'band'}.`);
                              }}
                              className="sr-only"
                            />
                            <span
                              className={`text-[10px] font-mono font-bold uppercase ${
                                b.accepted ? 'text-emerald-400' : 'text-zinc-400 hover:text-white'
                              }`}
                            >
                              {b.accepted ? 'Signed ✓' : 'Mark Signed'}
                            </span>
                          </label>

                          {!b.isRegistered && (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  const inviteLink = `${window.location.origin}/onboard?invite=coop_${tourName
                                    .toLowerCase()
                                    .replace(/\s+/g, '_')}&band=${encodeURIComponent(b.name)}`;
                                  navigator.clipboard.writeText(inviteLink);
                                  triggerNotification(`Copied invite link for ${b.name || 'partner band'}.`);
                                }}
                                className="text-[10px] bg-amber-500/10 hover:bg-amber-500/20 text-amber-300 border border-amber-500/30 font-mono font-bold px-2.5 py-1.5 uppercase cursor-pointer rounded-lg"
                              >
                                Copy Invite
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setBands((prev) =>
                                    prev.map((item) => (item.id === b.id ? { ...item, isRegistered: true, accepted: true } : item))
                                  );
                                  triggerNotification(`Verified ${b.name || 'partner band'}.`);
                                }}
                                className="text-[10px] bg-purple-500/10 hover:bg-purple-500/20 text-purple-300 border border-purple-500/30 font-mono font-bold px-2.5 py-1.5 uppercase cursor-pointer rounded-lg"
                              >
                                Verify
                              </button>
                            </>
                          )}

                          {!b.isHost && (
                            <button
                              type="button"
                              onClick={() => handleRemoveBandSlot(b.id)}
                              className="p-1.5 text-zinc-500 hover:text-rose-400 cursor-pointer"
                              title="Remove Band"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* PACKAGE ECONOMICS & SPLITS (fixed header — previously mislabeled Shared Backline) */}
                <div className="bg-[#0e1014] border border-zinc-800 rounded-xl p-4 space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-zinc-800/80 pb-3">
                    <div>
                      <h4 className="text-xs font-bold uppercase tracking-wider text-white flex items-center gap-2">
                        <DollarSign className="w-4 h-4 text-emerald-400" />
                        Package Economics &amp; Splits
                      </h4>
                      <p className="text-[11px] text-zinc-400 mt-0.5">
                        Configure itemized guarantees, percentage splits, and promoter profit buffer.
                      </p>
                    </div>
                    <div className="grid grid-cols-2 bg-black rounded-lg p-1 border border-zinc-800 shrink-0">
                      <button
                        type="button"
                        onClick={() => setGuaranteeBasis('PER_SHOW')}
                        className={`text-[10px] px-3 py-1 font-mono font-bold uppercase rounded-md cursor-pointer ${
                          guaranteeBasis === 'PER_SHOW' ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40' : 'text-zinc-500 hover:text-zinc-300'
                        }`}
                      >
                        Per Show
                      </button>
                      <button
                        type="button"
                        onClick={() => setGuaranteeBasis('FULL_RUN')}
                        className={`text-[10px] px-3 py-1 font-mono font-bold uppercase rounded-md cursor-pointer ${
                          guaranteeBasis === 'FULL_RUN' ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40' : 'text-zinc-500 hover:text-zinc-300'
                        }`}
                      >
                        Full Run
                      </button>
                    </div>
                  </div>

                  {/* Baseline Minimum Payout */}
                  <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 bg-black/60 p-3.5 border border-zinc-800 rounded-lg">
                    <div>
                      <span className="text-[10px] font-mono text-zinc-400 uppercase tracking-wider block">
                        Baseline Minimum Payout
                      </span>
                      <div className="text-lg font-black text-white font-mono tabular-nums mt-0.5">
                        {formatCurrency(originalPackagePrice, activeCurrency, { maximumFractionDigits: 0 })}{' '}
                        <span className="text-xs text-emerald-400 font-bold">
                          {activeCurrency} {guaranteeBasis === 'PER_SHOW' ? 'per show' : 'full tour run'}
                        </span>
                      </div>
                    </div>
                    {negotiationStatus === 'ACCEPTED' ? (
                      <span className="bg-emerald-500/15 border border-emerald-500/40 px-3 py-1.5 text-[10px] text-emerald-300 uppercase font-mono font-bold rounded-lg">
                        Terms Locked at {formatCurrency(promoterProposedPrice, activeCurrency, { maximumFractionDigits: 0 })}
                      </span>
                    ) : (
                      <span className="text-[11px] text-zinc-500 max-w-xs">
                        Combined guarantees set the block price pitched to regional promoters.
                      </span>
                    )}
                  </div>

                  {/* Itemized Guarantees */}
                  <div className="space-y-2.5">
                    <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-zinc-400 block">
                      Itemized Guarantees
                    </span>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {bands.map((b, bIdx) => (
                        <div key={`${b.id}-${bIdx}`} className="bg-black/60 border border-zinc-800 p-3 rounded-lg space-y-1.5">
                          <span className="text-[10px] font-mono uppercase font-bold text-zinc-400 block truncate">
                            {b.name || (b.isHost ? 'Host Band' : `Partner #${bIdx}`)}
                          </span>
                          <div className="flex items-center bg-zinc-950 border border-zinc-800 focus-within:border-emerald-400 px-2.5 py-1.5 rounded-lg">
                            <span className="text-emerald-400 text-xs font-mono font-bold">{currencySymbol}</span>
                            <input
                              type="number"
                              value={b.guarantee}
                              onChange={(e) => {
                                const val = Number(e.target.value) || 0;
                                setBands((prev) => prev.map((item) => (item.id === b.id ? { ...item, guarantee: val } : item)));
                              }}
                              className="w-full bg-transparent pl-1.5 text-white text-left outline-none font-bold text-xs font-mono tabular-nums"
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Percentage Splits */}
                  <div className="space-y-2.5 pt-2 border-t border-zinc-800/80">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-zinc-400">
                        Door / Backend Split Allocation
                      </span>
                      <span
                        className={`text-[10px] font-mono font-bold tabular-nums ${
                          splitsValid ? 'text-emerald-400' : 'text-rose-400'
                        }`}
                      >
                        Total: {yourShare + partnerShare}%
                      </span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="bg-black/60 border border-zinc-800 p-3 rounded-lg space-y-2">
                        <div className="flex items-center justify-between text-[10px] font-mono">
                          <span className="text-zinc-400 uppercase font-bold">Your Band Share</span>
                          <span className="text-emerald-400 font-bold tabular-nums">{yourShare}%</span>
                        </div>
                        <div className="flex items-center gap-2.5">
                          <input
                            type="range"
                            min="0"
                            max="100"
                            value={yourShare}
                            onChange={(e) => {
                              const next = Number(e.target.value) || 0;
                              setYourShare(next);
                              setPartnerShare(Math.max(0, 100 - next));
                            }}
                            className="flex-1 h-1.5 bg-zinc-800 accent-emerald-400 rounded-lg appearance-none cursor-pointer"
                          />
                          <input
                            type="number"
                            min="0"
                            max="100"
                            value={yourShare}
                            onChange={(e) => setYourShare(Number(e.target.value) || 0)}
                            className="w-16 bg-zinc-950 border border-zinc-800 px-2 py-1 text-white text-left font-mono text-xs rounded tabular-nums outline-none"
                          />
                        </div>
                      </div>

                      <div className="bg-black/60 border border-zinc-800 p-3 rounded-lg space-y-2">
                        <div className="flex items-center justify-between text-[10px] font-mono">
                          <span className="text-zinc-400 uppercase font-bold">Partner Band Share</span>
                          <span className="text-purple-400 font-bold tabular-nums">{partnerShare}%</span>
                        </div>
                        <div className="flex items-center gap-2.5">
                          <input
                            type="range"
                            min="0"
                            max="100"
                            value={partnerShare}
                            onChange={(e) => {
                              const next = Number(e.target.value) || 0;
                              setPartnerShare(next);
                              setYourShare(Math.max(0, 100 - next));
                            }}
                            className="flex-1 h-1.5 bg-zinc-800 accent-purple-400 rounded-lg appearance-none cursor-pointer"
                          />
                          <input
                            type="number"
                            min="0"
                            max="100"
                            value={partnerShare}
                            onChange={(e) => setPartnerShare(Number(e.target.value) || 0)}
                            className="w-16 bg-zinc-950 border border-zinc-800 px-2 py-1 text-white text-left font-mono text-xs rounded tabular-nums outline-none"
                          />
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Promoter Block-Price & Profit Buffer Simulator */}
                  <div className="pt-3 border-t border-zinc-800/80 space-y-3">
                    <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-zinc-400 block">
                      Promoter Block-Price &amp; Profit Buffer Simulator
                    </span>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div className="space-y-1.5">
                        <div className="flex justify-between text-[11px] font-mono text-zinc-400">
                          <span>Estimated Attendance</span>
                          <span className="text-purple-300 font-bold tabular-nums">{estimatedAttendance} Guests</span>
                        </div>
                        <input
                          type="range"
                          min="50"
                          max="1500"
                          step="25"
                          value={estimatedAttendance}
                          onChange={(e) => setEstimatedAttendance(Number(e.target.value))}
                          className="w-full h-1.5 bg-zinc-800 accent-purple-400 rounded-lg appearance-none cursor-pointer"
                        />
                      </div>
                      <div className="space-y-1.5">
                        <div className="flex justify-between text-[11px] font-mono text-zinc-400">
                          <span>Average Ticket Price</span>
                          <span className="text-purple-300 font-bold tabular-nums">{formatCurrency(avgTicketPrice, activeCurrency, { maximumFractionDigits: 0 })}</span>
                        </div>
                        <input
                          type="range"
                          min="5"
                          max="100"
                          step="1"
                          value={avgTicketPrice}
                          onChange={(e) => setAvgTicketPrice(Number(e.target.value))}
                          className="w-full h-1.5 bg-zinc-800 accent-purple-400 rounded-lg appearance-none cursor-pointer"
                        />
                      </div>
                    </div>

                    {(() => {
                      const grossSales = estimatedAttendance * avgTicketPrice;
                      const promoterMargin = grossSales - originalPackagePrice;
                      let statusText = '';
                      let tone = '';
                      if (grossSales >= originalPackagePrice * 1.8) {
                        statusText = `Strong profit buffer (+${formatCurrency(promoterMargin, activeCurrency, { maximumFractionDigits: 0 })} above package guarantee). Attractive deal for regional promoters.`;
                        tone = 'bg-emerald-950/20 border-emerald-500/30 text-emerald-300';
                      } else if (grossSales >= originalPackagePrice) {
                        statusText = `Marginal buffer (+${formatCurrency(promoterMargin, activeCurrency, { maximumFractionDigits: 0 })} above guarantee). Room margins will be tight.`;
                        tone = 'bg-amber-950/20 border-amber-500/30 text-amber-300';
                      } else {
                        statusText = `High risk (${formatCurrency(Math.abs(promoterMargin), activeCurrency, { maximumFractionDigits: 0 })} short of guarantee). Promoters will likely counter lower.`;
                        tone = 'bg-rose-950/20 border-rose-500/30 text-rose-300';
                      }
                      return (
                        <div className="bg-black border border-zinc-800 p-3.5 rounded-lg space-y-2.5">
                          <div className="flex flex-wrap justify-between items-baseline gap-2 font-mono">
                            <span className="text-xs text-zinc-400">Projected Gross Door Revenue</span>
                            <span className="text-sm font-black text-white tabular-nums">
                              {estimatedAttendance} × {formatCurrency(avgTicketPrice, activeCurrency, { maximumFractionDigits: 0 })} ={' '}
                              <span className="text-emerald-400">{formatCurrency(grossSales, activeCurrency, { maximumFractionDigits: 0 })}</span>
                            </span>
                          </div>
                          <p className={`p-2.5 rounded-lg border text-xs leading-relaxed ${tone}`}>{statusText}</p>
                        </div>
                      );
                    })()}
                  </div>

                  {/* Inbound Counter-Offer Box (if active) */}
                  {negotiationStatus === 'PENDING' && (
                    <div className="border border-amber-500/50 p-3.5 bg-amber-950/15 space-y-2.5 rounded-lg">
                      <div className="flex justify-between items-center text-xs font-mono font-bold uppercase text-amber-400">
                        <span>Inbound Promoter Counter-Offer</span>
                        <span className="text-[10px] text-zinc-400">Pending</span>
                      </div>
                      <p className="text-xs text-zinc-300">
                        A promoter has counter-offered <strong className="text-white">{formatCurrency(promoterProposedPrice, activeCurrency, { maximumFractionDigits: 0 })}</strong>.
                      </p>
                      <div className="flex gap-2 font-mono">
                        <button
                          type="button"
                          onClick={() => {
                            const acceptedBands = bands.map((b) => {
                              const proposedCut =
                                promoterGuarantees[b.id] !== undefined
                                  ? promoterGuarantees[b.id]
                                  : Math.round(b.guarantee * (promoterProposedPrice / (originalPackagePrice || 1)));
                              return { ...b, guarantee: proposedCut };
                            });
                            setBands(acceptedBands);
                            setNegotiationStatus('ACCEPTED');
                            triggerNotification('Accepted promoter terms.');
                          }}
                          className="bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/40 text-[10px] uppercase font-bold py-1.5 px-3 rounded-lg cursor-pointer"
                        >
                          Accept Offer
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setNegotiationStatus('REJECTED');
                            triggerNotification('Rejected promoter terms.');
                          }}
                          className="bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 border border-rose-500/40 text-[10px] uppercase font-bold py-1.5 px-3 rounded-lg cursor-pointer"
                        >
                          Reject Offer
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* ================================================================
                SUB-TAB 3: BACKLINE
                ================================================================ */}
            {activePackageTab === 'backline' && (
              <div className="bg-[#0e1014] border border-zinc-800 rounded-xl p-4 space-y-4">
                <div className="border-b border-zinc-800/80 pb-3">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-white flex items-center gap-2">
                    <Package className="w-4 h-4 text-purple-400" />
                    Shared Backline Coordinator
                  </h4>
                  <p className="text-[11px] text-zinc-400 mt-0.5">
                    Coordinate shared drums, cabinets, bass rigs, and IEM racks to cut trailer weight and speed up stage changeovers.
                  </p>
                </div>

                {/* 1-Tap Quick-Add Preset Chips */}
                <div className="space-y-1.5">
                  <span className="text-[10px] font-mono uppercase font-bold text-zinc-500 block">
                    Quick-Add Presets
                  </span>
                  <div className="flex flex-wrap gap-2">
                    {BACKLINE_PRESETS.map((preset) => (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() => handleQuickAddBacklinePreset(preset)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-900 hover:bg-purple-500/15 border border-zinc-800 hover:border-purple-500/40 text-zinc-200 hover:text-purple-200 text-[11px] font-mono font-bold transition-colors cursor-pointer"
                      >
                        <Plus className="w-3 h-3 text-emerald-400" />
                        {preset.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Backline Logistics Alerts */}
                {gearMatrixAlerts.length > 0 && (
                  <div className="space-y-2">
                    {gearMatrixAlerts.map((al, idx) => (
                      <div
                        key={`gear-alert-${idx}`}
                        className={`p-3 rounded-lg border text-xs space-y-1 ${
                          al.type === 'danger'
                            ? 'bg-rose-950/20 border-rose-500/35 text-rose-300'
                            : al.type === 'warning'
                            ? 'bg-amber-950/20 border-amber-500/35 text-amber-300'
                            : 'bg-sky-950/20 border-sky-500/30 text-sky-300'
                        }`}
                      >
                        <p className="font-semibold">{al.text}</p>
                        {al.action && <p className="text-[11px] text-zinc-400">{al.action}</p>}
                      </div>
                    ))}
                  </div>
                )}

                {/* Empty State or Backline Asset Cards */}
                {gearAssets.length === 0 ? (
                  <div className="p-6 text-center border border-dashed border-zinc-800 rounded-xl bg-black/50 space-y-1.5">
                    <p className="text-xs font-mono font-bold text-zinc-300 uppercase">No Shared Backline Added Yet</p>
                    <p className="text-xs text-zinc-500 max-w-md mx-auto">
                      Tap a quick-add preset above or register a custom gear item below to assign suppliers and utilizing bands.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {gearAssets.map((asset, idx) => (
                      <div key={`${asset.id}-${idx}`} className="bg-black/60 border border-zinc-800 p-3.5 rounded-lg space-y-3">
                        <div className="flex justify-between items-start gap-2">
                          <div className="min-w-0">
                            <span className="text-[10px] font-mono text-purple-400 uppercase font-bold block">
                              {asset.category}
                            </span>
                            <span className="text-xs font-bold text-white block mt-0.5">{asset.name}</span>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setGearAssets((prev) => prev.filter((item) => item.id !== asset.id));
                              triggerNotification('Removed backline item.');
                            }}
                            className="text-zinc-500 hover:text-rose-400 p-1 cursor-pointer shrink-0"
                            title="Remove Asset"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2.5 border-t border-zinc-800/80">
                          <div className="space-y-1">
                            <span className="text-[10px] font-mono uppercase font-bold text-zinc-500 block">
                              Supplied By
                            </span>
                            <select
                              value={asset.supplierId}
                              onChange={(e) => {
                                const val = e.target.value;
                                setGearAssets((prev) =>
                                  prev.map((item) => (item.id === asset.id ? { ...item, supplierId: val } : item))
                                );
                              }}
                              className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-2.5 py-1.5 text-xs text-zinc-200 outline-none cursor-pointer font-mono"
                            >
                              <option value="">Unassigned</option>
                              <option value="PROMOTER">Provided by Venue / Promoter</option>
                              {bands.map((b, bIdx) => (
                                <option key={`${b.id}-${bIdx}`} value={b.id}>
                                  {b.name || (b.isHost ? 'Host Band' : `Partner #${bIdx}`)}
                                </option>
                              ))}
                            </select>
                          </div>

                          <div className="space-y-1">
                            <span className="text-[10px] font-mono uppercase font-bold text-zinc-500 block">
                              Utilizing Bands
                            </span>
                            <div className="flex flex-wrap gap-1.5">
                              {bands.map((b, bIdx) => {
                                const isChecked = asset.utilizerIds?.includes(b.id);
                                return (
                                  <button
                                    key={`${b.id}-${bIdx}`}
                                    type="button"
                                    onClick={() => {
                                      setGearAssets((prev) =>
                                        prev.map((item) => {
                                          if (item.id !== asset.id) return item;
                                          const cur = item.utilizerIds || [];
                                          return {
                                            ...item,
                                            utilizerIds: cur.includes(b.id)
                                              ? cur.filter((id: string) => id !== b.id)
                                              : [...cur, b.id],
                                          };
                                        })
                                      );
                                    }}
                                    className={`px-2.5 py-1 rounded-md text-[10px] font-mono font-bold border transition-colors cursor-pointer ${
                                      isChecked
                                        ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                                        : 'bg-zinc-950 border-zinc-800 text-zinc-500 hover:text-zinc-300'
                                    }`}
                                  >
                                    {b.name || (b.isHost ? 'Host Band' : `Partner #${bIdx}`)}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        </div>

                        {/* Drumhead / RF Specific Options */}
                        {asset.utilizerIds &&
                          asset.utilizerIds.length > 0 &&
                          (asset.category === 'Drums' || asset.category.includes('Wireless')) && (
                            <div className="bg-zinc-950/70 p-2.5 border border-zinc-800/80 rounded-lg space-y-1.5">
                              {asset.utilizerIds.map((bid: string, uIdx: number) => {
                                const bName = bands.find((x) => x.id === bid)?.name || 'Band';
                                const isDrums = asset.category === 'Drums';
                                const checked = isDrums
                                  ? Boolean(asset.customDrumhead?.[bid])
                                  : Boolean(asset.wirelessIsolate?.[bid]);
                                return (
                                  <div key={`${asset.id}-${bid}-${uIdx}`} className="flex items-center justify-between text-[11px] font-mono">
                                    <span className="text-zinc-400">{bName}</span>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setGearAssets((prev) =>
                                          prev.map((item) => {
                                            if (item.id !== asset.id) return item;
                                            if (isDrums) {
                                              return {
                                                ...item,
                                                customDrumhead: { ...(item.customDrumhead || {}), [bid]: !checked },
                                              };
                                            }
                                            return {
                                              ...item,
                                              wirelessIsolate: { ...(item.wirelessIsolate || {}), [bid]: !checked },
                                            };
                                          })
                                        );
                                      }}
                                      className={`text-[10px] font-bold uppercase cursor-pointer ${
                                        checked ? 'text-purple-300' : 'text-zinc-500 hover:text-zinc-300'
                                      }`}
                                    >
                                      {checked ? '✓ ' : '+ '}
                                      {isDrums ? 'Custom Logo Drumhead' : 'Isolated RF Zone'}
                                    </button>
                                  </div>
                                );
                              })}
                            </div>
                          )}
                      </div>
                    ))}
                  </div>
                )}

                {/* Custom Backline Asset Form */}
                <div className="bg-black/60 border border-zinc-800 p-3.5 rounded-xl space-y-2.5">
                  <span className="text-[10px] font-mono uppercase font-bold text-zinc-400 tracking-wider block">
                    Add Backline Asset
                  </span>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="text"
                      placeholder="e.g. Ampeg SVT Classic + 8x10 Cab"
                      value={newGearName}
                      onChange={(e) => setNewGearName(e.target.value)}
                      className="flex-1 bg-zinc-950 border border-zinc-800 focus:border-purple-400 rounded-lg px-3 py-2 text-xs text-white placeholder-zinc-600 outline-none"
                    />
                    <select
                      value={newGearCategory}
                      onChange={(e) => setNewGearCategory(e.target.value)}
                      className="bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-xs text-zinc-300 cursor-pointer outline-none font-mono"
                    >
                      <option value="Amps & Cabinets">Amps &amp; Cabinets</option>
                      <option value="Drums">Drums</option>
                      <option value="Wireless / IEM">Wireless / IEM</option>
                      <option value="Synths & FX">Synths &amp; FX</option>
                    </select>
                    <button
                      type="button"
                      onClick={handleAddCustomGearAsset}
                      className="bg-emerald-500 hover:bg-emerald-400 text-black text-[10px] font-mono font-black uppercase px-4 py-2 rounded-lg tracking-wider transition-colors cursor-pointer whitespace-nowrap"
                    >
                      + Add Asset
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* ================================================================
                SUB-TAB 4: FUEL & RIG
                ================================================================ */}
            {activePackageTab === 'fuel' && (
              <div className="bg-[#0e1014] border border-zinc-800 rounded-xl p-4 space-y-4">
                <div className="border-b border-zinc-800/80 pb-3">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-white flex items-center gap-2">
                    <Fuel className="w-4 h-4 text-emerald-400" />
                    Fuel &amp; Fleet Rig Estimator
                  </h4>
                  <p className="text-[11px] text-zinc-400 mt-0.5">
                    Aggregate chained stop mileage, choose your touring rig, and split fuel bills across participating bands.
                  </p>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  {/* Left: Rig Cards & Fuel Benchmark Slider */}
                  <div className="space-y-4 bg-black/50 border border-zinc-800/80 p-4 rounded-xl">
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] font-mono uppercase font-bold text-zinc-400">
                          {isMetric ? `Fuel Benchmark (${currencySymbol}/L)` : `Fuel Benchmark (${currencySymbol}/Gal)`}
                        </span>
                        <span className="text-xs font-mono font-bold text-emerald-400 bg-zinc-950 border border-zinc-800 px-2.5 py-0.5 rounded tabular-nums">
                          {isMetric
                            ? `${formatCurrency(metricFuelPrice, activeCurrency)} / L`
                            : `${formatCurrency(gasPrice, activeCurrency)} / gal`}
                        </span>
                      </div>
                      {isMetric ? (
                        <input
                          type="range"
                          min="0.80"
                          max="3.50"
                          step="0.05"
                          value={metricFuelPrice}
                          onChange={(e) => setMetricFuelPrice(Number(e.target.value))}
                          className="w-full accent-emerald-400 bg-zinc-800 h-1.5 rounded-lg appearance-none cursor-pointer"
                        />
                      ) : (
                        <input
                          type="range"
                          min="2.50"
                          max="6.50"
                          step="0.05"
                          value={gasPrice}
                          onChange={(e) => setGasPrice(Number(e.target.value))}
                          className="w-full accent-emerald-400 bg-zinc-800 h-1.5 rounded-lg appearance-none cursor-pointer"
                        />
                      )}
                    </div>

                    <div className="space-y-2">
                      <span className="text-[10px] font-mono uppercase font-bold text-zinc-400 block">
                        Fleet Vehicle Configuration
                      </span>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {FLEET_CONFIGS.map((cfg) => {
                          const isSelected = transportType === cfg.name;
                          const metricRating = (235.214583 / cfg.mpg).toFixed(1);
                          const ratingLabel = isMetric ? `${metricRating} L/100km` : `${cfg.mpg} MPG`;
                          return (
                            <button
                              key={cfg.name}
                              type="button"
                              onClick={() => {
                                setTransportType(cfg.name);
                                triggerNotification(`Rig set to ${cfg.name} (${ratingLabel}).`);
                              }}
                              className={`p-3 rounded-lg border text-left transition-colors cursor-pointer space-y-0.5 ${
                                isSelected
                                  ? 'border-emerald-500/60 bg-emerald-500/10 text-white'
                                  : 'border-zinc-800 bg-zinc-950 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-[11px] font-bold">{cfg.name}</span>
                                <span className="text-[10px] font-mono font-bold text-emerald-400 tabular-nums">
                                  {ratingLabel}
                                </span>
                              </div>
                              <p className="text-[10px] text-zinc-500">{cfg.detail}</p>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>

                  {/* Right: Live Chained-Distance Fuel Split Breakdown */}
                  <div className="bg-black/50 border border-zinc-800/80 p-4 rounded-xl flex flex-col justify-between gap-4 font-mono">
                    <div className="space-y-2.5">
                      <span className="text-[10px] uppercase font-bold tracking-wider text-zinc-400 block border-b border-zinc-800/80 pb-2">
                        Chained Distance Breakdown
                      </span>

                      <div className="space-y-2 text-xs tabular-nums">
                        <div className="flex justify-between">
                          <span className="text-zinc-400">Chained Stops</span>
                          <span className="text-white font-bold">{nodes.length} Stops</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-zinc-400">Estimated Total Distance</span>
                          <span className="text-purple-300 font-bold">
                            {isMetric ? `${totalTourDistanceKm.toLocaleString()} km` : `${totalTourDistance.toLocaleString()} miles`}
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-zinc-400">Active Rig Rating</span>
                          <span className="text-zinc-200">
                            {isMetric ? `${activeRigLPer100Km.toFixed(1)} L/100km` : `${activeRigMPG} MPG`}
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-zinc-400">Estimated Fuel Volume</span>
                          <span className="text-zinc-200">
                            {isMetric
                              ? `${litersNeeded.toFixed(1)} L`
                              : `${gallonsNeeded.toFixed(1)} gal`}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="pt-3 border-t border-zinc-800 space-y-1.5 tabular-nums">
                      <div className="flex justify-between items-baseline">
                        <span className="text-[11px] text-zinc-400 uppercase font-bold">Total Estimated Fuel</span>
                        <span className="text-lg font-black text-white">
                          {formatCurrency(estimatedFuelCost, activeCurrency)}
                        </span>
                      </div>
                      <div className="flex justify-between items-baseline text-xs">
                        <span className="text-zinc-400">
                          Split ({bands.length} {bands.length === 1 ? 'Band' : 'Bands'})
                        </span>
                        <span className="text-emerald-400 font-black">
                          {formatCurrency(fuelSplitPerBand, activeCurrency)} / band
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </motion.div>
        )}
      </div>

      {/* COMPACT EDIT ROUTE CONSTRAINTS MODAL (for active tour package) */}
      {isConstraintsModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4">
          <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto bg-[#0b0d12] border border-zinc-700 rounded-2xl shadow-2xl p-4 space-y-3">
            <div className="flex items-center justify-between border-b border-zinc-800 pb-2.5">
              <span className="text-xs font-mono font-black uppercase tracking-wider text-white">
                Edit Route Constraints
              </span>
              <button
                type="button"
                onClick={() => setIsConstraintsModalOpen(false)}
                className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800 cursor-pointer"
                aria-label="Close modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {renderRouteConstraintControls(false)}
            <div className="flex justify-end pt-1">
              <button
                type="button"
                onClick={() => setIsConstraintsModalOpen(false)}
                className="px-4 py-2 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs font-mono font-bold uppercase text-white cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      <ItineraryImporterDrawer
        isOpen={isImporterOpen}
        onClose={() => setIsImporterOpen(false)}
        onCommitStops={handleImportStopsIntoRouter}
        triggerNotification={triggerNotification}
      />
    </div>
  );
}
