import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Calendar,
  CheckSquare,
  ChevronDown,
  ChevronUp,
  Clock,
  Compass,
  ExternalLink,
  Fuel,
  Map as MapIcon,
  MapPin,
  Navigation,
  Plus,
  RefreshCw,
  RotateCcw,
  Square,
  Trash2,
  Truck,
  Users,
} from 'lucide-react';
import InteractiveRoutePreview, {
  RouteTelemetry,
  computeDrivingRouteTelemetry,
  formatDriveDuration,
} from './InteractiveRoutePreview';
import {
  formatCurrency,
  getCurrencySymbol,
  useLocalePreferences,
} from '../../../utils/localePreferences';

interface DrivingDirectionsPanelProps {
  activeBand: any;
  activeBandId?: string;
  userProfile?: any;
  shows?: any[];
  sortedShows?: any[];
  currentOrNextShow?: any;
  currentCoords?: { latitude: number; longitude: number } | null;
  localWeather?: { cityName?: string } | null;
  isTime24Hour?: boolean;
  customNavDestination: string;
  setCustomNavDestination: (val: string) => void;
  isInteractiveMapExpanded: boolean;
  setIsInteractiveMapExpanded: (val: boolean) => void;
  isWaypointsExpanded: boolean;
  setIsWaypointsExpanded: (val: boolean) => void;
  isFuelCalculatorExpanded: boolean;
  setIsFuelCalculatorExpanded: (val: boolean) => void;
  isPreDriveChecklistExpanded: boolean;
  setIsPreDriveChecklistExpanded: (val: boolean) => void;
  isDriverRotationExpanded: boolean;
  setIsDriverRotationExpanded: (val: boolean) => void;
  waypoints: Array<{ id: string; name: string; type: string; distance: string }>;
  setWaypoints: React.Dispatch<React.SetStateAction<Array<{ id: string; name: string; type: string; distance: string }>>>;
  newWaypointName: string;
  setNewWaypointName: (val: string) => void;
  newWaypointType: string;
  setNewWaypointType: (val: string) => void;
  vehicleType: 'van' | 'bus' | 'car';
  setVehicleType: (val: 'van' | 'bus' | 'car') => void;
  fuelPrice: string;
  setFuelPrice: (val: string) => void;
  customMpg: string;
  setCustomMpg: (val: string) => void;
  checkedPreDriveItems: Record<string, boolean>;
  setCheckedPreDriveItems: React.Dispatch<React.SetStateAction<Record<string, boolean>>>;
  activeDriver: string;
  setActiveDriver: (val: string) => void;
  driveHoursElapsed: number;
  setDriveHoursElapsed: React.Dispatch<React.SetStateAction<number>>;
  triggerNotification: (msg: string) => void;
}

const PRE_DRIVE_CHECKLIST_ITEMS = [
  { key: 'tires', label: 'Tire Pressure & Tread' },
  { key: 'trailer', label: 'Trailer Latch & Safety Chains' },
  { key: 'instruments', label: 'Backline Secure in Road Cases' },
  { key: 'merch', label: 'Merchandise Counts Verified' },
  { key: 'fluids', label: 'Engine Oil & Washer Fluids' },
  { key: 'gps', label: 'GPS / Navigation Offline Sync' },
] as const;

const RIG_PRESETS = [
  { id: 'van_trailer', label: 'Van + Trailer', mpg: '14', lPer100Km: '16.8', vehicleType: 'van' as const },
  { id: 'sprinter', label: 'Sprinter', mpg: '18', lPer100Km: '13.1', vehicleType: 'car' as const },
  { id: 'tour_bus', label: 'Tour Bus', mpg: '6', lPer100Km: '39.2', vehicleType: 'bus' as const },
] as const;

function mpgToLitersPer100Km(mpg: number): number {
  if (!Number.isFinite(mpg) || mpg <= 0) return 16.8;
  return Number((235.214583 / mpg).toFixed(1));
}

function litersPer100KmToMpg(lPer100: number): number {
  if (!Number.isFinite(lPer100) || lPer100 <= 0) return 14;
  return Number((235.214583 / lPer100).toFixed(1));
}

function parseShowDateMs(show: any): number {
  const raw = show?.date || show?.show_date || '';
  if (!raw) return Number.MAX_SAFE_INTEGER;
  const iso = /^\d{4}-\d{2}-\d{2}$/.test(String(raw).trim())
    ? `${String(raw).trim()}T12:00:00`
    : String(raw);
  const ts = Date.parse(iso);
  return Number.isFinite(ts) ? ts : Number.MAX_SAFE_INTEGER;
}

function formatShortShowDate(show: any): string {
  const raw = show?.date || show?.show_date || '';
  if (!raw) return 'TBD';
  const iso = /^\d{4}-\d{2}-\d{2}$/.test(String(raw).trim())
    ? `${String(raw).trim()}T12:00:00`
    : String(raw);
  const d = new Date(iso);
  if (isNaN(d.getTime())) return String(raw);
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

function buildShowDestinationText(show: any): string {
  if (!show) return '';
  const parts = [show.venue_address, show.city, show.state_province || show.state, show.country]
    .map((p) => (typeof p === 'string' ? p.trim() : ''))
    .filter(Boolean);
  if (parts.length > 0) return parts.join(', ');
  return String(show.venue_name || show.name || show.festival_name || '').trim();
}

function buildShowCityLabel(show: any): string {
  if (!show) return '';
  const cityState = [show.city, show.state_province || show.state]
    .map((p) => (typeof p === 'string' ? p.trim() : ''))
    .filter(Boolean)
    .join(', ');
  return cityState || String(show.venue_name || show.name || 'Scheduled Show').trim();
}

/**
 * Parses load-in time strings like "16:00", "4:00 PM", "16:30:00", "4:15pm" into minutes from midnight.
 */
function parseTimeToMinutes(timeStr?: string | null): number | null {
  if (!timeStr || typeof timeStr !== 'string') return null;
  const trimmed = timeStr.trim();
  if (!trimmed) return null;

  const ampmMatch = trimmed.match(/^(\d{1,2}):(\d{2})(?::\d{2})?\s*(am|pm)$/i);
  if (ampmMatch) {
    let h = parseInt(ampmMatch[1], 10);
    const m = parseInt(ampmMatch[2], 10);
    const meridiem = ampmMatch[3].toLowerCase();
    if (h === 12) h = meridiem === 'am' ? 0 : 12;
    else if (meridiem === 'pm') h += 12;
    if (h >= 0 && h < 24 && m >= 0 && m < 60) return h * 60 + m;
    return null;
  }

  const h24Match = trimmed.match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
  if (h24Match) {
    const h = parseInt(h24Match[1], 10);
    const m = parseInt(h24Match[2], 10);
    if (h >= 0 && h < 24 && m >= 0 && m < 60) return h * 60 + m;
  }

  return null;
}

function formatMinutesClock(totalMinutes: number, is24Hour = false): { clock: string; prevDay: boolean } {
  const prevDay = totalMinutes < 0;
  const wrapped = ((Math.round(totalMinutes) % 1440) + 1440) % 1440;
  const h24 = Math.floor(wrapped / 60);
  const mins = wrapped % 60;
  const mm = String(mins).padStart(2, '0');
  if (is24Hour) {
    return { clock: `${String(h24).padStart(2, '0')}:${mm}`, prevDay };
  }
  const period = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return { clock: `${h12}:${mm} ${period}`, prevDay };
}

export default function DrivingDirectionsPanel(props: DrivingDirectionsPanelProps) {
  const {
    activeBand,
    activeBandId,
    userProfile,
    shows = [],
    sortedShows = [],
    currentOrNextShow,
    currentCoords,
    localWeather,
    isTime24Hour = false,
    customNavDestination,
    setCustomNavDestination,
    isInteractiveMapExpanded,
    setIsInteractiveMapExpanded,
    isWaypointsExpanded,
    setIsWaypointsExpanded,
    isFuelCalculatorExpanded,
    setIsFuelCalculatorExpanded,
    isPreDriveChecklistExpanded,
    setIsPreDriveChecklistExpanded,
    isDriverRotationExpanded,
    setIsDriverRotationExpanded,
    waypoints,
    setWaypoints,
    newWaypointName,
    setNewWaypointName,
    newWaypointType,
    setNewWaypointType,
    setVehicleType,
    fuelPrice,
    setFuelPrice,
    customMpg,
    setCustomMpg,
    checkedPreDriveItems,
    setCheckedPreDriveItems,
    activeDriver,
    setActiveDriver,
    driveHoursElapsed,
    setDriveHoursElapsed,
    triggerNotification,
  } = props;

  const { preferences: localePrefs } = useLocalePreferences();
  const isMetric = localePrefs.distanceUnit === 'km';
  const effectiveIs24Hour = isTime24Hour || localePrefs.timeFormat === '24h';

  // Chronological list of all shows & upcoming shows
  const chronologicalShows = useMemo(() => {
    const base = Array.isArray(sortedShows) && sortedShows.length > 0 ? sortedShows : shows;
    return [...(base || [])].sort((a, b) => parseShowDateMs(a) - parseShowDateMs(b));
  }, [sortedShows, shows]);

  const upcomingShows = useMemo(() => {
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    const cutoff = startOfToday.getTime();
    return chronologicalShows.filter((s) => {
      if (s?.status === 'canceled' || s?.status === 'cancelled') return false;
      return parseShowDateMs(s) >= cutoff;
    });
  }, [chronologicalShows]);

  // Selected show for routing (defaults to currentOrNextShow or first upcoming show)
  const [selectedShowId, setSelectedShowId] = useState<string | null>(() => {
    return currentOrNextShow?.id || upcomingShows[0]?.id || null;
  });

  useEffect(() => {
    if (selectedShowId && chronologicalShows.some((s) => s.id === selectedShowId)) return;
    setSelectedShowId(currentOrNextShow?.id || upcomingShows[0]?.id || null);
  }, [currentOrNextShow?.id, upcomingShows, chronologicalShows, selectedShowId]);

  const selectedShow = useMemo(() => {
    if (customNavDestination.trim()) return null;
    if (selectedShowId) {
      return chronologicalShows.find((s) => s.id === selectedShowId) || currentOrNextShow || null;
    }
    return currentOrNextShow || upcomingShows[0] || null;
  }, [customNavDestination, selectedShowId, chronologicalShows, currentOrNextShow, upcomingShows]);

  // Auto-populate origin from prior tour stop (within 10 days), band homebase, or GPS
  const defaultOriginInfo = useMemo(() => {
    if (selectedShow) {
      const idx = chronologicalShows.findIndex((s) => s.id === selectedShow.id);
      if (idx > 0) {
        const prior = chronologicalShows[idx - 1];
        const gapDays = (parseShowDateMs(selectedShow) - parseShowDateMs(prior)) / (1000 * 60 * 60 * 24);
        const priorLocation = buildShowDestinationText(prior);
        if (priorLocation && gapDays >= 0 && gapDays <= 10) {
          return {
            text: priorLocation,
            sourceLabel: 'Prior Tour Stop',
          };
        }
      }
    }

    const homebase = [
      activeBand?.homebase,
      [activeBand?.city, activeBand?.state || activeBand?.state_province].filter(Boolean).join(', '),
    ].find((v) => typeof v === 'string' && v.trim().length > 0);

    if (homebase) {
      return { text: homebase.trim(), sourceLabel: 'Band Homebase' };
    }

    if (localWeather?.cityName && localWeather.cityName !== 'Current Location') {
      return { text: localWeather.cityName, sourceLabel: 'GPS Location' };
    }

    return { text: '', sourceLabel: 'GPS / Custom' };
  }, [selectedShow, chronologicalShows, activeBand, localWeather?.cityName]);

  const [customOriginInput, setCustomOriginInput] = useState<string>('');
  const effectiveOrigin = customOriginInput.trim() || defaultOriginInfo.text;
  const effectiveDestination = customNavDestination.trim() || buildShowDestinationText(selectedShow);
  const hasActiveRoute = Boolean(effectiveDestination);

  const originCoords = useMemo(() => {
    if (customOriginInput.trim() || defaultOriginInfo.text) return null;
    if (currentCoords && Number.isFinite(currentCoords.latitude) && Number.isFinite(currentCoords.longitude)) {
      return { lat: currentCoords.latitude, lng: currentCoords.longitude };
    }
    return null;
  }, [customOriginInput, defaultOriginInfo.text, currentCoords]);

  const destinationCoords = useMemo(() => {
    if (customNavDestination.trim() || !selectedShow) return null;
    const lat = Number(selectedShow.latitude ?? selectedShow.lat);
    const lng = Number(selectedShow.longitude ?? selectedShow.lng);
    if (Number.isFinite(lat) && Number.isFinite(lng) && (lat !== 0 || lng !== 0)) {
      return { lat, lng };
    }
    return null;
  }, [customNavDestination, selectedShow]);

  // Live Mapbox Directions route telemetry shared across HUD, Map Preview, and Fuel Budget
  const [routeTelemetry, setRouteTelemetry] = useState<RouteTelemetry | null>(null);
  const [isCalculatingRoute, setIsCalculatingRoute] = useState(false);

  const waypointsKey = useMemo(() => waypoints.map((w) => w.name).join('|'), [waypoints]);

  useEffect(() => {
    if (!hasActiveRoute) {
      setRouteTelemetry(null);
      setIsCalculatingRoute(false);
      return;
    }

    let cancelled = false;
    setIsCalculatingRoute(true);

    const timer = setTimeout(() => {
      computeDrivingRouteTelemetry({
        origin: effectiveOrigin,
        originCoords,
        destination: effectiveDestination,
        destinationCoords,
        waypoints,
      })
        .then((res) => {
          if (!cancelled) setRouteTelemetry(res);
        })
        .finally(() => {
          if (!cancelled) setIsCalculatingRoute(false);
        });
    }, 280);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [
    hasActiveRoute,
    effectiveOrigin,
    originCoords?.lat,
    originCoords?.lng,
    effectiveDestination,
    destinationCoords?.lat,
    destinationCoords?.lng,
    waypointsKey,
  ]);

  // Departure time calculation: load_in_time - driveDurationMinutes - 30 min buffer
  const departureComputation = useMemo(() => {
    if (!hasActiveRoute) {
      return { label: '--', sublabel: 'Standby' };
    }
    const loadInRaw = selectedShow?.load_in_time || selectedShow?.loadInTime || '';
    const loadInMinutes = parseTimeToMinutes(loadInRaw);
    if (loadInMinutes === null) {
      return {
        label: selectedShow ? 'Set load-in' : 'Custom Leg',
        sublabel: selectedShow ? 'Add load-in time on show' : '30m buffer ready',
      };
    }
    if (!routeTelemetry || routeTelemetry.durationMinutes <= 0) {
      const loadInFmt = formatMinutesClock(loadInMinutes, effectiveIs24Hour);
      return {
        label: '--',
        sublabel: `Load-in ${loadInFmt.clock}`,
      };
    }
    const BUFFER_MINUTES = 30;
    const departTotal = loadInMinutes - routeTelemetry.durationMinutes - BUFFER_MINUTES;
    const departFmt = formatMinutesClock(departTotal, effectiveIs24Hour);
    const loadInFmt = formatMinutesClock(loadInMinutes, effectiveIs24Hour);
    return {
      label: departFmt.prevDay ? `${departFmt.clock}*` : departFmt.clock,
      sublabel: `${departFmt.prevDay ? 'Prev day · ' : ''}Load-in ${loadInFmt.clock} (-30m)`,
    };
  }, [hasActiveRoute, selectedShow, routeTelemetry, effectiveIs24Hour]);

  // External navigation links with Origin + Custom Waypoints
  const { googleNavUrl, appleNavUrl } = useMemo(() => {
    if (!hasActiveRoute) {
      return { googleNavUrl: '', appleNavUrl: '' };
    }
    const wpNames = waypoints.map((w) => w.name.trim()).filter(Boolean);

    const gParams = new URLSearchParams({
      api: '1',
      destination: effectiveDestination,
      travelmode: 'driving',
    });
    if (effectiveOrigin) {
      gParams.set('origin', effectiveOrigin);
    }
    if (wpNames.length > 0) {
      gParams.set('waypoints', wpNames.join('|'));
    }
    const googleUrl = `https://www.google.com/maps/dir/?${gParams.toString()}`;

    const appleDaddr =
      wpNames.length > 0
        ? [...wpNames.map((n) => encodeURIComponent(n)), encodeURIComponent(effectiveDestination)].join('+to:')
        : encodeURIComponent(effectiveDestination);
    const appleOriginPart = effectiveOrigin ? `saddr=${encodeURIComponent(effectiveOrigin)}&` : '';
    const appleUrl = `https://maps.apple.com/?${appleOriginPart}daddr=${appleDaddr}&dirflg=d`;

    return { googleNavUrl: googleUrl, appleNavUrl: appleUrl };
  }, [hasActiveRoute, effectiveOrigin, effectiveDestination, waypoints]);

  // Band Roster Drivers (hydrated from activeBand members + team localStorage + userProfile)
  const [customDrivers, setCustomDrivers] = useState<string[]>([]);
  const [isAddingCustomDriver, setIsAddingCustomDriver] = useState(false);
  const [newDriverNameInput, setNewDriverNameInput] = useState('');

  const rosterDrivers = useMemo(() => {
    const names: string[] = [];
    const pushUnique = (raw?: string | null) => {
      const cleaned = (raw || '').trim();
      if (!cleaned) return;
      if (!names.some((n) => n.toLowerCase() === cleaned.toLowerCase())) {
        names.push(cleaned);
      }
    };

    const formatMember = (m: any) => {
      if (typeof m === 'string') return m;
      if (!m || typeof m !== 'object') return '';
      const rawName = String(m.name || m.full_name || m.username || '').trim();
      if (!rawName) return '';
      const cleanName = rawName.replace(/^You\s*\((.+)\)$/i, '$1').trim();
      const role = String(m.instrument || m.role || '').trim();
      if (role && !cleanName.toLowerCase().includes(role.toLowerCase()) && role.length <= 28) {
        return `${cleanName} (${role})`;
      }
      return cleanName;
    };

    const candidateLists = [activeBand?.members, activeBand?.band_members, activeBand?.lineup];
    for (const list of candidateLists) {
      if (Array.isArray(list)) {
        list.forEach((m) => pushUnique(formatMember(m)));
      }
    }

    // Read band team roster saved by Band Settings / Team workspace
    const resolvedBandId = activeBand?.id || activeBandId;
    if (resolvedBandId && typeof window !== 'undefined') {
      try {
        const saved = localStorage.getItem(`nexus_core_team_members_${resolvedBandId}`);
        if (saved) {
          const parsed = JSON.parse(saved);
          if (Array.isArray(parsed)) {
            parsed.forEach((m) => pushUnique(formatMember(m)));
          }
        }
      } catch {
        // ignore storage parse issues
      }
    }

    // Current signed-in user fallback
    const currentUserName = userProfile?.full_name || userProfile?.name || userProfile?.username;
    if (currentUserName) {
      pushUnique(currentUserName);
    }

    customDrivers.forEach((d) => pushUnique(d));

    if (names.length === 0) {
      names.push('Tour Manager / Crew');
    }

    return names;
  }, [activeBand, activeBandId, userProfile, customDrivers]);

  const rosterDriversKey = rosterDrivers.join('|');
  const rosterDriversRef = useRef(rosterDrivers);
  rosterDriversRef.current = rosterDrivers;

  // Ensure activeDriver stays hydrated to a valid roster driver (clear legacy placeholder)
  useEffect(() => {
    const drivers = rosterDriversRef.current;
    const isLegacyPlaceholder =
      !activeDriver ||
      activeDriver === 'Driver A (Guitarist)' ||
      activeDriver === 'Driver B (Bassist)' ||
      activeDriver === 'Driver C (Vocalist)';

    if ((isLegacyPlaceholder || !drivers.includes(activeDriver)) && drivers.length > 0) {
      setActiveDriver(drivers[0]);
    }
  }, [rosterDriversKey, activeDriver, setActiveDriver]);

  const currentDriverDisplay = activeDriver || rosterDrivers[0] || 'Unassigned';

  const handleSwapDriver = () => {
    if (rosterDrivers.length <= 1) {
      setDriveHoursElapsed(0);
      setIsAddingCustomDriver(true);
      triggerNotification('Shift timer reset to 0.0h. Add another crew member to rotate drivers.');
      return;
    }
    const currentIdx = rosterDrivers.indexOf(currentDriverDisplay);
    const nextDriver = rosterDrivers[(currentIdx + 1) % rosterDrivers.length];
    setActiveDriver(nextDriver);
    setDriveHoursElapsed(0);
    triggerNotification(`Driver swapped: ${nextDriver} is now behind the wheel (0.0h).`);
  };

  const handleAddCustomDriver = () => {
    const trimmed = newDriverNameInput.trim();
    if (!trimmed) return;
    setCustomDrivers((prev) => (prev.includes(trimmed) ? prev : [...prev, trimmed]));
    setActiveDriver(trimmed);
    setDriveHoursElapsed(0);
    setNewDriverNameInput('');
    setIsAddingCustomDriver(false);
    triggerNotification(`${trimmed} added to driver rotation and set active.`);
  };

  // Pre-drive checklist counts
  const checkedCount = PRE_DRIVE_CHECKLIST_ITEMS.filter((i) => Boolean(checkedPreDriveItems[i.key])).length;
  const totalChecklistCount = PRE_DRIVE_CHECKLIST_ITEMS.length;
  const checklistPct = Math.round((checkedCount / totalChecklistCount) * 100);

  const handleResetChecklist = () => {
    const resetObj: Record<string, boolean> = {};
    PRE_DRIVE_CHECKLIST_ITEMS.forEach((item) => {
      resetObj[item.key] = false;
    });
    setCheckedPreDriveItems(resetObj);
    triggerNotification('Pre-drive vehicle checklist reset to 0/6.');
  };

  // Fuel calculations (strictly zeroed when no route is active)
  const activeCurrency =
    selectedShow?.settlement_currency || selectedShow?.currency || localePrefs.currency || 'USD';
  const currencySymbol = getCurrencySymbol(activeCurrency);
  const distanceMiles = hasActiveRoute ? routeTelemetry?.distanceMiles || 0 : 0;
  const distanceKm = hasActiveRoute ? routeTelemetry?.distanceKm || 0 : 0;
  const durationMinutes = hasActiveRoute ? routeTelemetry?.durationMinutes || 0 : 0;
  const mpgVal = Math.max(parseFloat(customMpg) || 14, 1);
  const litersPer100KmVal = mpgToLitersPer100Km(mpgVal);
  const [metricFuelPrice, setMetricFuelPrice] = useState<string>('1.75');
  const pricePerGalVal = Math.max(parseFloat(fuelPrice) || 3.89, 0.1);
  const pricePerLiterVal = Math.max(parseFloat(metricFuelPrice) || 1.75, 0.05);
  const gallonsNeeded = distanceMiles > 0 ? distanceMiles / mpgVal : 0;
  const litersNeeded = distanceKm > 0 ? (distanceKm * litersPer100KmVal) / 100 : 0;
  const estFuelCost = isMetric ? litersNeeded * pricePerLiterVal : gallonsNeeded * pricePerGalVal;
  const guaranteeAmount =
    hasActiveRoute && selectedShow && Number.isFinite(Number(selectedShow.guarantee_amount))
      ? Math.max(0, Number(selectedShow.guarantee_amount))
      : 0;
  const netAfterFuel = guaranteeAmount > 0 ? guaranteeAmount - estFuelCost : -estFuelCost;
  const fuelBurnSharePct =
    guaranteeAmount > 0
      ? Math.min(100, Math.max(0, (estFuelCost / guaranteeAmount) * 100))
      : estFuelCost > 0
      ? 100
      : 0;
  const netRetainedPct = guaranteeAmount > 0 ? Math.max(0, 100 - fuelBurnSharePct) : 0;

  // Driver Fatigue Meter Status (< 2.5h Emerald | 2.5h - 3.5h Amber | > 3.5h Crimson)
  const fatigueZone: 'emerald' | 'amber' | 'crimson' =
    driveHoursElapsed > 3.5 ? 'crimson' : driveHoursElapsed >= 2.5 ? 'amber' : 'emerald';
  const fatiguePct = Math.min(100, (driveHoursElapsed / 4) * 100);

  const handleAddWaypoint = () => {
    const trimmed = newWaypointName.trim();
    if (!trimmed) {
      triggerNotification('Enter a waypoint city, truck stop, or landmark.');
      return;
    }
    const newWp = {
      id: `wp-${Date.now()}`,
      name: trimmed,
      type: newWaypointType,
      distance: 'Along route',
    };
    setWaypoints([...waypoints, newWp]);
    setNewWaypointName('');
    triggerNotification(`Added waypoint: ${newWp.name}`);
  };

  return (
    <div className="space-y-4 text-left font-sans">
      {/* NEXT-LEG DEPARTURE TELEMETRY HUD */}
      <div className="bg-black/70 border border-zinc-800/90 rounded-xl p-4 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-900 pb-2.5">
          <div className="flex items-center gap-2 min-w-0">
            <Navigation className="w-4 h-4 text-emerald-400 shrink-0" />
            <span className="text-[11px] font-mono text-zinc-200 uppercase tracking-widest font-black truncate">
              Next-Leg Departure HUD
            </span>
          </div>
          <span
            className={`text-[10px] font-mono uppercase tracking-wider px-2 py-0.5 rounded border font-bold shrink-0 ${
              hasActiveRoute
                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'
                : 'bg-zinc-900 border-zinc-800 text-zinc-500'
            }`}
          >
            {hasActiveRoute
              ? isCalculatingRoute
                ? 'Routing...'
                : routeTelemetry?.source === 'mapbox'
                ? 'Mapbox Live'
                : 'Route Active'
              : 'Standby'}
          </span>
        </div>

        {/* 1-Tap Upcoming Show Selector */}
        {upcomingShows.length > 0 && (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[9px] font-mono text-zinc-500 uppercase tracking-widest font-bold">
                1-Tap Scheduled Leg
              </span>
              <span className="text-[9px] font-mono text-zinc-600 tabular-nums">
                {upcomingShows.length} upcoming
              </span>
            </div>
            <div className="flex items-center gap-2 overflow-x-auto pb-1">
              {upcomingShows.slice(0, 6).map((show, idx) => {
                const isSelected = !customNavDestination.trim() && selectedShow?.id === show.id;
                return (
                  <button
                    key={show.id || `leg-${idx}`}
                    type="button"
                    onClick={() => {
                      setCustomNavDestination('');
                      setSelectedShowId(show.id);
                    }}
                    className={`shrink-0 flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-[11px] font-mono transition-all cursor-pointer ${
                      isSelected
                        ? 'bg-emerald-500/15 border-emerald-500/50 text-emerald-300 font-bold'
                        : 'bg-zinc-950 border-zinc-800 text-zinc-400 hover:text-zinc-200 hover:border-zinc-700'
                    }`}
                  >
                    <Calendar className="w-3 h-3 shrink-0" />
                    <span className="tabular-nums">{formatShortShowDate(show)}</span>
                    <span className="text-zinc-600">·</span>
                    <span className="max-w-[140px] truncate">{buildShowCityLabel(show)}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Origin & Destination Inputs */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
          <div className="space-y-1">
            <div className="flex items-center justify-between gap-2">
              <label className="text-[9px] font-mono text-zinc-500 uppercase tracking-wider font-bold">
                Origin ({defaultOriginInfo.sourceLabel})
              </label>
              {customOriginInput.trim() && (
                <button
                  type="button"
                  onClick={() => setCustomOriginInput('')}
                  className="text-[9px] font-mono text-emerald-400 hover:text-emerald-300 uppercase cursor-pointer"
                >
                  Use Default
                </button>
              )}
            </div>
            <input
              type="text"
              value={customOriginInput}
              onChange={(e) => setCustomOriginInput(e.target.value)}
              placeholder={defaultOriginInfo.text || 'Enter departure city or use GPS...'}
              className="w-full bg-zinc-950 border border-zinc-800/90 rounded-lg px-3 py-2 text-xs text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-emerald-500/60 transition-colors"
            />
          </div>

          <div className="space-y-1">
            <div className="flex items-center justify-between gap-2">
              <label className="text-[9px] font-mono text-zinc-500 uppercase tracking-wider font-bold">
                Destination Venue / City
              </label>
              {customNavDestination.trim() && (
                <button
                  type="button"
                  onClick={() => setCustomNavDestination('')}
                  className="text-[9px] font-mono text-zinc-400 hover:text-zinc-200 uppercase cursor-pointer"
                >
                  Clear
                </button>
              )}
            </div>
            <input
              type="text"
              value={customNavDestination}
              onChange={(e) => setCustomNavDestination(e.target.value)}
              placeholder={
                selectedShow
                  ? `${buildShowDestinationText(selectedShow)} (active show)`
                  : 'Enter custom city, venue, or address...'
              }
              className="w-full bg-zinc-950 border border-zinc-800/90 rounded-lg px-3 py-2 text-xs text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-emerald-500/60 transition-colors"
            />
          </div>
        </div>

        {/* 3-Metric Departure Telemetry Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <div className="bg-zinc-950 border border-zinc-900 rounded-lg p-3">
            <div className="flex items-center gap-1.5 text-[9px] font-mono text-zinc-500 uppercase tracking-widest font-bold">
              <Truck className="w-3 h-3 text-emerald-400 shrink-0" />
              <span>Distance</span>
            </div>
            <p className="mt-1 text-base font-mono font-bold text-white tabular-nums">
              {isMetric
                ? hasActiveRoute && distanceKm > 0
                  ? `${distanceKm} km`
                  : '0 km'
                : hasActiveRoute && distanceMiles > 0
                ? `${distanceMiles} mi`
                : '0 mi'}
            </p>
            <p className="text-[10px] font-mono text-zinc-500 tabular-nums truncate">
              {hasActiveRoute && distanceKm > 0
                ? isMetric
                  ? `${distanceMiles} mi · ${routeTelemetry?.routeSummary || 'Direct'}`
                  : `${distanceKm} km · ${routeTelemetry?.routeSummary || 'Direct'}`
                : 'No destination active'}
            </p>
          </div>

          <div className="bg-zinc-950 border border-zinc-900 rounded-lg p-3">
            <div className="flex items-center gap-1.5 text-[9px] font-mono text-zinc-500 uppercase tracking-widest font-bold">
              <Compass className="w-3 h-3 text-emerald-400 shrink-0" />
              <span>Est. Drive Time</span>
            </div>
            <p className="mt-1 text-base font-mono font-bold text-emerald-400 tabular-nums">
              {hasActiveRoute && durationMinutes > 0 ? formatDriveDuration(durationMinutes) : '--'}
            </p>
            <p className="text-[10px] font-mono text-zinc-500 truncate">
              {waypoints.length > 0
                ? `Includes ${waypoints.length} ${waypoints.length === 1 ? 'stop' : 'stops'}`
                : hasActiveRoute
                ? 'Non-stop drive estimate'
                : 'Select show or city'}
            </p>
          </div>

          <div className="bg-zinc-950 border border-zinc-900 rounded-lg p-3">
            <div className="flex items-center gap-1.5 text-[9px] font-mono text-zinc-500 uppercase tracking-widest font-bold">
              <Clock className="w-3 h-3 text-amber-400 shrink-0" />
              <span>Rec. Departure</span>
            </div>
            <p className="mt-1 text-base font-mono font-bold text-zinc-100 tabular-nums">
              {departureComputation.label}
            </p>
            <p className="text-[10px] font-mono text-zinc-500 truncate">
              {departureComputation.sublabel}
            </p>
          </div>
        </div>

        {/* External Turn-by-Turn Nav Actions (Google & Apple with Origin + Waypoints) */}
        <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
          {hasActiveRoute ? (
            <>
              <a
                href={googleNavUrl}
                target="_blank"
                rel="noopener noreferrer"
                referrerPolicy="no-referrer"
                className="flex-1 text-xs font-mono font-bold tracking-wider uppercase text-emerald-300 hover:text-emerald-200 bg-emerald-500/10 hover:bg-emerald-500/15 border border-emerald-500/30 py-2.5 px-4 rounded-xl transition-colors flex items-center justify-center gap-2 no-underline"
              >
                <span>Google Directions</span>
                {waypoints.length > 0 && (
                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 tabular-nums">
                    +{waypoints.length}
                  </span>
                )}
                <ExternalLink className="w-3.5 h-3.5 shrink-0" />
              </a>
              <a
                href={appleNavUrl}
                target="_blank"
                rel="noopener noreferrer"
                referrerPolicy="no-referrer"
                className="flex-1 text-xs font-mono font-bold tracking-wider uppercase text-zinc-200 hover:text-white bg-zinc-900/90 hover:bg-zinc-800 border border-zinc-700/80 py-2.5 px-4 rounded-xl transition-colors flex items-center justify-center gap-2 no-underline"
              >
                <span>Apple Directions</span>
                {waypoints.length > 0 && (
                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-300 tabular-nums">
                    +{waypoints.length}
                  </span>
                )}
                <ExternalLink className="w-3.5 h-3.5 shrink-0" />
              </a>
            </>
          ) : (
            <div className="w-full text-center py-2.5 px-3 rounded-xl bg-zinc-950/70 border border-zinc-900 text-[11px] font-mono text-zinc-500">
              Select a scheduled show or enter a destination above to unlock Google &amp; Apple turn-by-turn links.
            </div>
          )}
        </div>
      </div>

      {/* 5 TRANSIT SUB-CARDS */}
      <div className="pt-1 space-y-2.5">
        {/* SUB-CARD 1: LIVE INTERACTIVE ROUTE PREVIEW (MAPBOX GL) */}
        <div className="border border-zinc-800/80 bg-zinc-950/40 rounded-xl overflow-hidden">
          <button
            type="button"
            onClick={() => setIsInteractiveMapExpanded(!isInteractiveMapExpanded)}
            className="w-full flex items-center justify-between gap-2 px-3.5 py-3 hover:bg-zinc-900/50 transition-colors text-left cursor-pointer"
          >
            <div className="flex items-center gap-2.5 min-w-0 flex-1">
              <MapIcon className="w-4 h-4 text-emerald-400 shrink-0" />
              <span className="text-xs font-mono font-bold text-zinc-100 uppercase tracking-wide truncate">
                Live Interactive Route Preview
              </span>
            </div>
            {isInteractiveMapExpanded ? (
              <ChevronUp className="w-4 h-4 text-zinc-500 shrink-0" />
            ) : (
              <ChevronDown className="w-4 h-4 text-zinc-500 shrink-0" />
            )}
          </button>

          {isInteractiveMapExpanded && (
            <div className="p-3.5 bg-zinc-950/80 border-t border-zinc-900">
              <InteractiveRoutePreview
                origin={effectiveOrigin}
                originCoords={originCoords}
                destination={effectiveDestination}
                destinationCoords={destinationCoords}
                waypoints={waypoints}
                telemetry={routeTelemetry}
                isLoadingRoute={isCalculatingRoute}
              />
            </div>
          )}
        </div>

        {/* SUB-CARD 2: REST STOPS & WAYPOINTS */}
        <div className="border border-zinc-800/80 bg-zinc-950/40 rounded-xl overflow-hidden">
          <button
            type="button"
            onClick={() => setIsWaypointsExpanded(!isWaypointsExpanded)}
            className="w-full flex items-center justify-between gap-2 px-3.5 py-3 hover:bg-zinc-900/50 transition-colors text-left cursor-pointer"
          >
            <div className="flex items-center gap-2.5 min-w-0 flex-1">
              <MapPin className="w-4 h-4 text-emerald-400 shrink-0" />
              <span className="text-xs font-mono font-bold text-zinc-100 uppercase tracking-wide truncate">
                Rest Stops &amp; Waypoints
              </span>
              <span className="text-[10px] font-mono px-1.5 py-0.5 bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 rounded font-bold shrink-0 tabular-nums">
                {waypoints.length} {waypoints.length === 1 ? 'stop' : 'stops'}
              </span>
            </div>
            {isWaypointsExpanded ? (
              <ChevronUp className="w-4 h-4 text-zinc-500 shrink-0" />
            ) : (
              <ChevronDown className="w-4 h-4 text-zinc-500 shrink-0" />
            )}
          </button>

          {isWaypointsExpanded && (
            <div className="p-3.5 bg-zinc-950/80 border-t border-zinc-900 space-y-3">
              <div className="space-y-2 bg-black/50 p-3 rounded-lg border border-zinc-900">
                <p className="text-[9px] font-mono text-zinc-500 uppercase tracking-wider font-bold">
                  Add Route Waypoint (synced to Mapbox &amp; Nav Links)
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    type="text"
                    placeholder="City, truck stop, hotel, or diner..."
                    value={newWaypointName}
                    onChange={(e) => setNewWaypointName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddWaypoint();
                      }
                    }}
                    className="bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-1.5 text-xs text-zinc-100 placeholder-zinc-600 focus:outline-none focus:border-emerald-500/50"
                  />
                  <div className="flex gap-1.5">
                    <select
                      value={newWaypointType}
                      onChange={(e) => setNewWaypointType(e.target.value)}
                      className="flex-1 bg-zinc-950 border border-zinc-800 rounded-lg px-2.5 py-1.5 text-xs text-zinc-200 focus:outline-none focus:border-emerald-500/50"
                    >
                      <option value="Rest Stop">Rest Stop</option>
                      <option value="Gas Station">Gas Station</option>
                      <option value="Food">Food</option>
                      <option value="Hotel">Hotel</option>
                      <option value="Scenic">Scenic</option>
                    </select>
                    <button
                      type="button"
                      onClick={handleAddWaypoint}
                      className="bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/35 px-3 py-1.5 rounded-lg text-xs font-mono uppercase font-bold transition-colors cursor-pointer flex items-center gap-1 shrink-0"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Add</span>
                    </button>
                  </div>
                </div>
              </div>

              <div className="space-y-1.5">
                {waypoints.length === 0 ? (
                  <p className="text-zinc-500 font-mono text-center py-3 text-[11px]">
                    No stops added yet. Add a fuel stop, diner, or hotel to include it in route mileage and external directions.
                  </p>
                ) : (
                  waypoints.map((wp, idx) => (
                    <div
                      key={wp.id ? `wp-${wp.id}-${idx}` : `wp-${idx}`}
                      className="flex items-center justify-between gap-2 p-2.5 bg-black/40 border border-zinc-900 rounded-lg text-xs"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="w-5 h-5 rounded bg-amber-500/15 border border-amber-500/30 text-[10px] font-mono text-amber-300 flex items-center justify-center font-bold shrink-0 tabular-nums">
                          {idx + 1}
                        </span>
                        <div className="min-w-0">
                          <p className="text-zinc-100 font-medium truncate">{wp.name}</p>
                          <span className="text-[9px] font-mono uppercase tracking-wider text-zinc-500">
                            {wp.type || 'Waypoint'}
                          </span>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setWaypoints(waypoints.filter((item) => item.id !== wp.id));
                          triggerNotification(`Removed waypoint: ${wp.name}`);
                        }}
                        className="text-zinc-500 hover:text-rose-400 p-1 rounded hover:bg-zinc-900 transition-colors cursor-pointer shrink-0"
                        title="Remove waypoint"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>

        {/* SUB-CARD 3: FUEL BUDGET */}
        <div className="border border-zinc-800/80 bg-zinc-950/40 rounded-xl overflow-hidden">
          <button
            type="button"
            onClick={() => setIsFuelCalculatorExpanded(!isFuelCalculatorExpanded)}
            className="w-full flex items-center justify-between gap-2 px-3.5 py-3 hover:bg-zinc-900/50 transition-colors text-left cursor-pointer"
          >
            <div className="flex items-center gap-2.5 min-w-0 flex-1">
              <Fuel className="w-4 h-4 text-amber-400 shrink-0" />
              <span className="text-xs font-mono font-bold text-zinc-100 uppercase tracking-wide truncate">
                Fuel Budget
              </span>
              <span className="text-[10px] font-mono px-1.5 py-0.5 bg-zinc-900 border border-zinc-800 text-zinc-300 rounded font-bold shrink-0 tabular-nums">
                {hasActiveRoute && estFuelCost > 0
                  ? formatCurrency(estFuelCost, activeCurrency)
                  : formatCurrency(0, activeCurrency)}
              </span>
            </div>
            {isFuelCalculatorExpanded ? (
              <ChevronUp className="w-4 h-4 text-zinc-500 shrink-0" />
            ) : (
              <ChevronDown className="w-4 h-4 text-zinc-500 shrink-0" />
            )}
          </button>

          {isFuelCalculatorExpanded && (
            <div className="p-3.5 bg-zinc-950/80 border-t border-zinc-900 space-y-3.5">
              {/* Rig Preset Pills */}
              <div className="space-y-1.5">
                <span className="text-[9px] font-mono text-zinc-500 uppercase tracking-widest font-bold block">
                  Rig Presets
                </span>
                <div className="flex flex-wrap gap-2">
                  {RIG_PRESETS.map((preset) => {
                    const isActive = Math.abs(mpgVal - parseFloat(preset.mpg)) < 0.25;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => {
                          setCustomMpg(preset.mpg);
                          setVehicleType(preset.vehicleType);
                        }}
                        className={`px-2.5 py-1.5 rounded-lg text-[11px] font-mono border transition-colors cursor-pointer ${
                          isActive
                            ? 'bg-emerald-500/15 border-emerald-500/50 text-emerald-300 font-bold'
                            : 'bg-black/50 border-zinc-800 text-zinc-400 hover:text-zinc-200 hover:border-zinc-700'
                        }`}
                      >
                        {preset.label} · {isMetric ? `${preset.lPer100Km} L/100km` : `${preset.mpg} MPG`}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Explicit Mini-Labeled Inputs + Dynamic Distance Capsule */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div className="space-y-1">
                  <label className="text-[9px] font-mono text-zinc-500 uppercase tracking-widest font-bold block">
                    {isMetric ? `Fuel (${currencySymbol}/L)` : `Fuel (${currencySymbol}/Gal)`}
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0.05"
                    value={isMetric ? metricFuelPrice : fuelPrice}
                    onChange={(e) =>
                      isMetric ? setMetricFuelPrice(e.target.value) : setFuelPrice(e.target.value)
                    }
                    placeholder={isMetric ? '1.75' : '3.89'}
                    className="w-full bg-black/60 border border-zinc-800 rounded-lg px-3 py-2 text-xs font-mono text-zinc-100 tabular-nums focus:outline-none focus:border-emerald-500/60"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[9px] font-mono text-zinc-500 uppercase tracking-widest font-bold block">
                    {isMetric ? 'Consumption (L/100km)' : 'Vehicle MPG'}
                  </label>
                  <input
                    type="number"
                    step={isMetric ? '0.1' : '1'}
                    min="1"
                    value={isMetric ? String(litersPer100KmVal) : customMpg}
                    onChange={(e) => {
                      if (isMetric) {
                        const parsed = parseFloat(e.target.value);
                        if (Number.isFinite(parsed) && parsed > 0) {
                          setCustomMpg(String(litersPer100KmToMpg(parsed)));
                        }
                      } else {
                        setCustomMpg(e.target.value);
                      }
                    }}
                    placeholder={isMetric ? '16.8' : '14'}
                    className="w-full bg-black/60 border border-zinc-800 rounded-lg px-3 py-2 text-xs font-mono text-zinc-100 tabular-nums focus:outline-none focus:border-emerald-500/60"
                  />
                </div>

                <div className="space-y-1">
                  <span className="text-[9px] font-mono text-zinc-500 uppercase tracking-widest font-bold block">
                    Route Distance
                  </span>
                  <div className="h-[34px] bg-zinc-900/70 border border-zinc-800 rounded-lg px-3 text-xs font-mono flex items-center justify-between text-emerald-400 tabular-nums">
                    <span className="font-bold">
                      {isMetric ? `${distanceKm} km` : `${distanceMiles} mi`}
                    </span>
                    <span className="text-[10px] text-zinc-500">
                      {hasActiveRoute
                        ? routeTelemetry?.source === 'mapbox'
                          ? 'Mapbox'
                          : 'Est.'
                        : 'Standby'}
                    </span>
                  </div>
                </div>
              </div>

              {/* Visual Emerald-vs-Amber Guarantee vs. Fuel Burn Bar */}
              <div className="bg-black/50 border border-zinc-900 rounded-xl p-3 space-y-2.5">
                <div className="flex items-center justify-between text-[10px] font-mono uppercase tracking-wider">
                  <span className="text-zinc-400 font-bold">Guarantee vs. Fuel Burn</span>
                  <span className="text-zinc-500 tabular-nums">
                    {guaranteeAmount > 0
                      ? `${Math.round(fuelBurnSharePct)}% fuel · ${Math.round(netRetainedPct)}% retained`
                      : hasActiveRoute
                      ? 'No guarantee set on leg'
                      : `Standby · ${formatCurrency(0, activeCurrency)}`}
                  </span>
                </div>

                <div className="w-full h-2.5 bg-zinc-900 rounded-full overflow-hidden flex border border-zinc-800/80">
                  {hasActiveRoute && (estFuelCost > 0 || guaranteeAmount > 0) ? (
                    <>
                      <div
                        className="bg-amber-400 h-full transition-all duration-300"
                        style={{ width: `${fuelBurnSharePct}%` }}
                        title={`Fuel Burn: ${formatCurrency(estFuelCost, activeCurrency)}`}
                      />
                      <div
                        className="bg-emerald-500 h-full transition-all duration-300"
                        style={{ width: `${netRetainedPct}%` }}
                        title={`Net Retained: ${formatCurrency(Math.max(0, netAfterFuel), activeCurrency)}`}
                      />
                    </>
                  ) : null}
                </div>

                <div className="grid grid-cols-3 gap-2 pt-1 border-t border-zinc-900/80 text-xs">
                  <div>
                    <span className="text-[9px] font-mono text-zinc-500 uppercase block">Fuel Burn</span>
                    <span className="font-mono font-bold text-amber-400 tabular-nums">
                      {formatCurrency(estFuelCost, activeCurrency)}
                    </span>
                    <span className="text-[9px] font-mono text-zinc-600 block tabular-nums">
                      {isMetric ? `${litersNeeded.toFixed(1)} L` : `${gallonsNeeded.toFixed(1)} gal`}
                    </span>
                  </div>
                  <div>
                    <span className="text-[9px] font-mono text-zinc-500 uppercase block">Guarantee</span>
                    <span className="font-mono font-bold text-zinc-200 tabular-nums">
                      {formatCurrency(guaranteeAmount, activeCurrency)}
                    </span>
                  </div>
                  <div className="text-right">
                    <span className="text-[9px] font-mono text-zinc-500 uppercase block">Net After Fuel</span>
                    <span
                      className={`font-mono font-bold tabular-nums ${
                        !hasActiveRoute
                          ? 'text-zinc-400'
                          : netAfterFuel >= 0
                          ? 'text-emerald-400'
                          : 'text-rose-400'
                      }`}
                    >
                      {hasActiveRoute
                        ? `${netAfterFuel < 0 ? '-' : ''}${formatCurrency(Math.abs(netAfterFuel), activeCurrency)}`
                        : formatCurrency(0, activeCurrency)}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* SUB-CARD 4: PRE-DRIVE VEHICLE CHECKLIST */}
        <div className="border border-zinc-800/80 bg-zinc-950/40 rounded-xl overflow-hidden">
          <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 hover:bg-zinc-900/40 transition-colors">
            <button
              type="button"
              onClick={() => setIsPreDriveChecklistExpanded(!isPreDriveChecklistExpanded)}
              className="flex items-center gap-2.5 min-w-0 flex-1 text-left py-0.5 cursor-pointer"
            >
              <CheckSquare className="w-4 h-4 text-emerald-400 shrink-0" />
              <span className="text-xs font-mono font-bold text-zinc-100 uppercase tracking-wide truncate">
                Pre-Drive Vehicle Checklist
              </span>
              <span
                className={`text-[10px] font-mono px-1.5 py-0.5 rounded font-bold shrink-0 tabular-nums border ${
                  checkedCount === totalChecklistCount
                    ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
                    : 'bg-zinc-900 border-zinc-800 text-zinc-400'
                }`}
              >
                {checkedCount}/{totalChecklistCount}
              </span>
            </button>

            <div className="flex items-center gap-2 shrink-0">
              {checkedCount > 0 && (
                <button
                  type="button"
                  onClick={handleResetChecklist}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-[10px] font-mono font-bold uppercase text-zinc-400 hover:text-zinc-200 transition-colors cursor-pointer"
                  title="Clear checklist for next stop"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Reset</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setIsPreDriveChecklistExpanded(!isPreDriveChecklistExpanded)}
                className="p-0.5 text-zinc-500 hover:text-zinc-300 cursor-pointer"
                aria-label="Toggle pre-drive vehicle checklist"
              >
                {isPreDriveChecklistExpanded ? (
                  <ChevronUp className="w-4 h-4" />
                ) : (
                  <ChevronDown className="w-4 h-4" />
                )}
              </button>
            </div>
          </div>

          {isPreDriveChecklistExpanded && (
            <div className="p-3.5 bg-zinc-950/80 border-t border-zinc-900 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[11px] font-sans text-zinc-400 leading-normal">
                  Verify mechanical and backline securing points before pulling out of load-out.
                </p>
                <button
                  type="button"
                  onClick={handleResetChecklist}
                  disabled={checkedCount === 0}
                  className="shrink-0 inline-flex items-center gap-1 px-2 py-1 rounded-md bg-zinc-900 hover:bg-zinc-800 disabled:opacity-40 border border-zinc-800 text-[10px] font-mono font-bold uppercase text-zinc-300 transition-colors cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Reset</span>
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {PRE_DRIVE_CHECKLIST_ITEMS.map((item) => {
                  const isChecked = Boolean(checkedPreDriveItems[item.key]);
                  return (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => {
                        const updated = {
                          ...checkedPreDriveItems,
                          [item.key]: !isChecked,
                        };
                        setCheckedPreDriveItems(updated);
                        const nextCount = PRE_DRIVE_CHECKLIST_ITEMS.filter((i) => Boolean(updated[i.key])).length;
                        if (nextCount === totalChecklistCount) {
                          triggerNotification('All pre-drive vehicle inspections cleared. Safe travels!');
                        }
                      }}
                      className={`flex items-center gap-2.5 p-2.5 rounded-lg border text-left transition-colors cursor-pointer text-xs ${
                        isChecked
                          ? 'bg-emerald-500/5 border-emerald-500/20 hover:bg-emerald-500/10'
                          : 'bg-black/50 border-zinc-800/90 hover:bg-zinc-900/70'
                      }`}
                    >
                      {isChecked ? (
                        <CheckSquare className="w-4 h-4 text-emerald-400 shrink-0" />
                      ) : (
                        <Square className="w-4 h-4 text-zinc-500 shrink-0" />
                      )}
                      <span className={isChecked ? 'line-through text-zinc-500' : 'text-zinc-100 font-medium'}>
                        {item.label}
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className="space-y-1.5 pt-1">
                <div className="flex justify-between items-center text-[10px] font-mono uppercase font-bold">
                  <span className="text-zinc-500">Inspection Readiness</span>
                  <span className={checklistPct === 100 ? 'text-emerald-400 tabular-nums' : 'text-zinc-300 tabular-nums'}>
                    {checkedCount}/{totalChecklistCount} · {checklistPct}% CLEARED
                  </span>
                </div>
                <div className="w-full bg-zinc-900 rounded-full h-1.5 overflow-hidden">
                  <div
                    className="bg-emerald-500 h-full transition-all duration-300"
                    style={{ width: `${checklistPct}%` }}
                  />
                </div>
              </div>
            </div>
          )}
        </div>

        {/* SUB-CARD 5: DRIVER ROTATION & FATIGUE ALERT */}
        <div className="border border-zinc-800/80 bg-zinc-950/40 rounded-xl overflow-hidden">
          <button
            type="button"
            onClick={() => setIsDriverRotationExpanded(!isDriverRotationExpanded)}
            className="w-full flex items-center justify-between gap-2 px-3.5 py-3 hover:bg-zinc-900/50 transition-colors text-left cursor-pointer"
          >
            <div className="flex items-center gap-2.5 min-w-0 flex-1">
              <Users className="w-4 h-4 text-emerald-400 shrink-0" />
              <span className="text-xs font-mono font-bold text-zinc-100 uppercase tracking-wide truncate">
                Driver Rotation &amp; Fatigue Alert
              </span>
              <span
                className={`text-[10px] font-mono px-1.5 py-0.5 rounded font-bold shrink-0 tabular-nums border ${
                  fatigueZone === 'crimson'
                    ? 'bg-rose-500/15 border-rose-500/40 text-rose-400'
                    : fatigueZone === 'amber'
                    ? 'bg-amber-500/15 border-amber-500/35 text-amber-300'
                    : 'bg-emerald-500/10 border-emerald-500/25 text-emerald-400'
                }`}
              >
                {fatigueZone === 'crimson' ? 'Swap Driver' : `${driveHoursElapsed.toFixed(1)}h`}
              </span>
            </div>
            {isDriverRotationExpanded ? (
              <ChevronUp className="w-4 h-4 text-zinc-500 shrink-0" />
            ) : (
              <ChevronDown className="w-4 h-4 text-zinc-500 shrink-0" />
            )}
          </button>

          {isDriverRotationExpanded && (
            <div className="p-3.5 bg-zinc-950/80 border-t border-zinc-900 space-y-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-[9px] font-mono text-zinc-500 uppercase tracking-wider font-bold">
                      Active Driver Behind Wheel
                    </label>
                    <button
                      type="button"
                      onClick={() => setIsAddingCustomDriver(!isAddingCustomDriver)}
                      className="text-[9px] font-mono text-emerald-400 hover:text-emerald-300 uppercase font-bold cursor-pointer"
                    >
                      {isAddingCustomDriver ? 'Cancel' : '+ Add Driver'}
                    </button>
                  </div>

                  {isAddingCustomDriver ? (
                    <div className="flex gap-1.5">
                      <input
                        type="text"
                        value={newDriverNameInput}
                        onChange={(e) => setNewDriverNameInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleAddCustomDriver();
                          }
                        }}
                        placeholder="Crew or member name..."
                        className="flex-1 bg-black/60 border border-zinc-800 rounded-lg px-2.5 py-1.5 text-xs text-zinc-100 placeholder-zinc-600 focus:outline-none focus:border-emerald-500/60"
                      />
                      <button
                        type="button"
                        onClick={handleAddCustomDriver}
                        className="px-2.5 py-1.5 rounded-lg bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 text-xs font-mono font-bold uppercase cursor-pointer"
                      >
                        Set
                      </button>
                    </div>
                  ) : (
                    <select
                      value={currentDriverDisplay}
                      onChange={(e) => {
                        setActiveDriver(e.target.value);
                        setDriveHoursElapsed(0);
                        triggerNotification(`Driver rotated: ${e.target.value} is now driving (0.0h).`);
                      }}
                      className="w-full bg-black/60 border border-zinc-800 rounded-lg px-2.5 py-2 text-xs text-zinc-100 focus:outline-none focus:border-emerald-500/60"
                    >
                      {rosterDrivers.map((driver) => (
                        <option key={driver} value={driver}>
                          {driver}
                        </option>
                      ))}
                    </select>
                  )}
                </div>

                <div className="space-y-1.5">
                  <label className="text-[9px] font-mono text-zinc-500 uppercase tracking-wider block font-bold">
                    Current Shift Duration
                  </label>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={driveHoursElapsed <= 0}
                      onClick={() => setDriveHoursElapsed((prev) => Math.max(0, Number((prev - 0.5).toFixed(1))))}
                      className="bg-zinc-900 hover:bg-zinc-800 disabled:opacity-40 text-zinc-200 border border-zinc-800 w-8 h-8 rounded-lg flex items-center justify-center font-bold font-mono cursor-pointer transition-colors"
                    >
                      -
                    </button>
                    <span className="flex-1 bg-black/60 border border-zinc-800 rounded-lg text-center font-mono text-xs text-white py-2 font-bold tabular-nums">
                      {driveHoursElapsed.toFixed(1)}h
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        const nextVal = Number((driveHoursElapsed + 0.5).toFixed(1));
                        setDriveHoursElapsed(nextVal);
                        if (nextVal > 3.5) {
                          triggerNotification(
                            `Shift Alert: ${currentDriverDisplay} is at ${nextVal.toFixed(1)}h. Pull over and swap drivers.`
                          );
                        }
                      }}
                      className="bg-zinc-900 hover:bg-zinc-800 text-zinc-200 border border-zinc-800 w-8 h-8 rounded-lg flex items-center justify-center font-bold font-mono cursor-pointer transition-colors"
                    >
                      +
                    </button>
                    <button
                      type="button"
                      onClick={handleSwapDriver}
                      className="inline-flex items-center gap-1.5 px-3 h-8 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-emerald-300 text-[10px] font-mono font-bold uppercase tracking-wider cursor-pointer transition-colors shrink-0"
                    >
                      <RefreshCw className="w-3 h-3" />
                      <span>Swap Driver</span>
                    </button>
                  </div>
                </div>
              </div>

              {/* Color-Coded 4.0h Shift Fatigue Meter */}
              <div
                className={`p-3 rounded-xl border space-y-2 ${
                  fatigueZone === 'crimson'
                    ? 'bg-rose-500/10 border-rose-500/35'
                    : fatigueZone === 'amber'
                    ? 'bg-amber-500/10 border-amber-500/30'
                    : 'bg-black/50 border-zinc-900'
                }`}
              >
                <div className="flex justify-between items-center text-[10px] font-mono font-bold uppercase">
                  <span
                    className={
                      fatigueZone === 'crimson'
                        ? 'text-rose-400'
                        : fatigueZone === 'amber'
                        ? 'text-amber-300'
                        : 'text-emerald-400'
                    }
                  >
                    {fatigueZone === 'crimson'
                      ? 'Swap Driver — Fatigue Limit'
                      : fatigueZone === 'amber'
                      ? 'Approaching Shift Cap — Plan Swap'
                      : 'Fresh Shift Window'}
                  </span>
                  <span
                    className={`tabular-nums ${
                      fatigueZone === 'crimson'
                        ? 'text-rose-400'
                        : fatigueZone === 'amber'
                        ? 'text-amber-300'
                        : 'text-zinc-300'
                    }`}
                  >
                    {driveHoursElapsed.toFixed(1)}h / 4.0h Max
                  </span>
                </div>

                <div className="w-full bg-zinc-900 rounded-full h-2 overflow-hidden">
                  <div
                    className={`h-full transition-all duration-300 ${
                      fatigueZone === 'crimson'
                        ? 'bg-rose-500'
                        : fatigueZone === 'amber'
                        ? 'bg-amber-400'
                        : 'bg-emerald-500'
                    }`}
                    style={{ width: `${fatiguePct}%` }}
                  />
                </div>

                <p className="text-[11px] text-zinc-400 leading-relaxed font-sans">
                  {fatigueZone === 'crimson'
                    ? `${currentDriverDisplay} has passed 3.5 hours behind the wheel. Pull off at the next exit and tap Swap Driver.`
                    : fatigueZone === 'amber'
                    ? `${currentDriverDisplay} is between 2.5h and 3.5h. Wake the relief driver and plan a handoff stop.`
                    : `Active driver: ${currentDriverDisplay}. Keep shifts under 4.0 hours to prevent highway fatigue.`}
                </p>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
