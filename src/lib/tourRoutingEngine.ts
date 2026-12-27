import { CITIES_DATABASE, resolveLocationCoordinates } from './geoResolution';
import { MustVisitCityPin, Offer, TourLegValidation, TourRouteConfig } from '../types';
import { TourPackageStop } from './tourPackageManager';
import { getAllBlackBookVenues } from '../services/venueSearchService';
import { ensureUUID } from '../supabase';
import { isEgressCircuitBreakerActive } from './egressCircuitBreaker';

export interface MatchedVenueCandidate {
  id: string;
  name: string;
  city: string;
  state_province?: string;
  country?: string;
  address?: string;
  capacity?: number;
  genre_fit?: number;
  payout_rating?: number;
  load_in_rating?: number;
  email?: string;
  buyers?: string;
  website?: string;
  place_type?: string;
  lat?: number;
  lng?: number;
}

export type MatchedVenueOption = MatchedVenueCandidate;

const EARTH_RADIUS_MILES = 3958.8;
const ROAD_MULTIPLIER = 1.15;
const AVG_HIGHWAY_MPH = 55;
export const VAN_TRAILER_BUFFER_MULTIPLIER = 1.18; // +18% pessimistic buffer for van/trailer, fuel & traffic

export interface TimezoneShiftResult {
  originTimezone?: string;
  destTimezone?: string;
  /** Positive means travelers gain clock time (e.g. EST -> CST = +60m); negative means clock time lost (CST -> EST = -60m). */
  deltaMinutes: number;
  deltaHours: number;
  label: string | null;
}

export interface LegArrivalEvaluation {
  baseDriveHours: number;
  vanBufferedHours: number;
  bufferPercent: number;
  timezoneShift: TimezoneShiftResult;
  departureTime24h: string;
  estimatedArrivalTime24h: string;
  estimatedArrivalTime12h: string;
  destLoadInTime24h: string | null;
  minutesBeforeLoadIn: number | null;
  status: 'on_time' | 'tight' | 'late_risk' | 'unknown';
  warningLabel: string | null;
}

function parseTimeStringToMinutes(timeStr?: string): number | null {
  if (!timeStr) return null;
  const clean = String(timeStr).trim().toUpperCase();
  if (!clean) return null;
  const match12 = clean.match(/^(\d{1,2})(?::(\d{2}))?\s*(AM|PM)$/);
  if (match12) {
    let h = parseInt(match12[1], 10);
    const m = parseInt(match12[2] || '0', 10);
    if (!Number.isFinite(h) || !Number.isFinite(m) || h > 12 || m > 59) return null;
    if (match12[3] === 'PM' && h !== 12) h += 12;
    if (match12[3] === 'AM' && h === 12) h = 0;
    return h * 60 + m;
  }
  const match24 = clean.match(/^(\d{1,2}):(\d{2})/);
  if (match24) {
    const h = parseInt(match24[1], 10);
    const m = parseInt(match24[2], 10);
    if (!Number.isFinite(h) || !Number.isFinite(m) || h > 23 || m > 59) return null;
    return h * 60 + m;
  }
  return null;
}

function formatMinutesAs24h(totalMinutes: number): string {
  const normalized = ((Math.round(totalMinutes) % 1440) + 1440) % 1440;
  const h = Math.floor(normalized / 60);
  const m = normalized % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function formatMinutesAs12h(totalMinutes: number): string {
  const normalized = ((Math.round(totalMinutes) % 1440) + 1440) % 1440;
  const h24 = Math.floor(normalized / 60);
  const m = normalized % 60;
  const suffix = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${String(m).padStart(2, '0')} ${suffix}`;
}

export function getIanaTimezoneOffsetMinutes(timeZone?: string, dateIso?: string): number | null {
  if (!timeZone || typeof Intl === 'undefined') return null;
  try {
    const probeDate = dateIso ? new Date(`${dateIso.slice(0, 10)}T12:00:00Z`) : new Date();
    const safeDate = Number.isNaN(probeDate.getTime()) ? new Date() : probeDate;
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone,
      timeZoneName: 'shortOffset',
    }).formatToParts(safeDate);
    const tzPart = parts.find((p) => p.type === 'timeZoneName')?.value || '';
    if (tzPart === 'GMT' || tzPart === 'UTC') return 0;
    const match = tzPart.match(/(?:GMT|UTC)([+-])(\d{1,2})(?::?(\d{2}))?/);
    if (!match) return null;
    const sign = match[1] === '-' ? -1 : 1;
    const hours = parseInt(match[2], 10) || 0;
    const mins = parseInt(match[3] || '0', 10) || 0;
    return sign * (hours * 60 + mins);
  } catch {
    return null;
  }
}

export function getShortTimezoneAbbr(timeZone?: string, dateIso?: string): string {
  if (!timeZone || typeof Intl === 'undefined') return '';
  try {
    const probeDate = dateIso ? new Date(`${dateIso.slice(0, 10)}T12:00:00Z`) : new Date();
    const safeDate = Number.isNaN(probeDate.getTime()) ? new Date() : probeDate;
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone,
      timeZoneName: 'short',
    }).formatToParts(safeDate);
    return parts.find((p) => p.type === 'timeZoneName')?.value || timeZone;
  } catch {
    return timeZone;
  }
}

export function calculateTimezoneShift(
  originTimezone?: string,
  destTimezone?: string,
  dateIso?: string
): TimezoneShiftResult {
  if (!originTimezone || !destTimezone || originTimezone === destTimezone) {
    return {
      originTimezone,
      destTimezone,
      deltaMinutes: 0,
      deltaHours: 0,
      label: null,
    };
  }
  const originOffset = getIanaTimezoneOffsetMinutes(originTimezone, dateIso);
  const destOffset = getIanaTimezoneOffsetMinutes(destTimezone, dateIso);
  if (originOffset === null || destOffset === null) {
    return {
      originTimezone,
      destTimezone,
      deltaMinutes: 0,
      deltaHours: 0,
      label: null,
    };
  }

  // Moving East (e.g. CST -360 -> EST -300): clock advances +60m -> traveler LOSES 1h (-60m).
  // Moving West (e.g. EST -300 -> CST -360): clock falls back -60m -> traveler GAINS 1h (+60m).
  const deltaMinutes = originOffset - destOffset;
  if (deltaMinutes === 0) {
    return {
      originTimezone,
      destTimezone,
      deltaMinutes: 0,
      deltaHours: 0,
      label: null,
    };
  }

  const deltaHours = Number((deltaMinutes / 60).toFixed(2));
  const absHours = Math.abs(deltaHours);
  const formattedHours = Number.isInteger(absHours) ? `${absHours}h` : `${absHours}h`;
  const originShort = getShortTimezoneAbbr(originTimezone, dateIso);
  const destShort = getShortTimezoneAbbr(destTimezone, dateIso);
  const directionWord = deltaMinutes > 0 ? `+${formattedHours} gained` : `-${formattedHours} lost`;
  const label = `${directionWord} (${originShort} → ${destShort})`;

  return {
    originTimezone,
    destTimezone,
    deltaMinutes,
    deltaHours,
    label,
  };
}

export function applyVanTrailerBuffer(
  baseDriveHours: number,
  bufferMultiplier: number = VAN_TRAILER_BUFFER_MULTIPLIER
): number {
  const safeBase = Number.isFinite(baseDriveHours) ? Math.max(0, baseDriveHours) : 0;
  return Number((safeBase * bufferMultiplier).toFixed(1));
}

export function evaluateArrivalVsLoadIn(params: {
  departureTime?: string;
  baseDriveHours: number;
  originTimezone?: string;
  destTimezone?: string;
  destLoadInTime?: string;
  dateIso?: string;
  bufferMultiplier?: number;
}): LegArrivalEvaluation {
  const multiplier = params.bufferMultiplier ?? VAN_TRAILER_BUFFER_MULTIPLIER;
  const bufferPercent = Math.round((multiplier - 1) * 100);
  const safeBaseHours = Number.isFinite(params.baseDriveHours) ? Math.max(0, params.baseDriveHours) : 0;
  const vanBufferedHours = applyVanTrailerBuffer(safeBaseHours, multiplier);
  const timezoneShift = calculateTimezoneShift(
    params.originTimezone,
    params.destTimezone,
    params.dateIso
  );

  const departMins = parseTimeStringToMinutes(params.departureTime) ?? 8 * 60; // Default 08:00 van call
  const driveMins = Math.round(vanBufferedHours * 60);
  // Subtract deltaMinutes because losing 1h (-60m) pushes destination arrival clock 60m later
  const arrivalDestMins = departMins + driveMins - timezoneShift.deltaMinutes;
  const loadInMins = parseTimeStringToMinutes(params.destLoadInTime);

  const departureTime24h = formatMinutesAs24h(departMins);
  const estimatedArrivalTime24h = formatMinutesAs24h(arrivalDestMins);
  const estimatedArrivalTime12h = formatMinutesAs12h(arrivalDestMins);
  const destLoadInTime24h = loadInMins !== null ? formatMinutesAs24h(loadInMins) : null;

  if (loadInMins === null) {
    return {
      baseDriveHours: safeBaseHours,
      vanBufferedHours,
      bufferPercent,
      timezoneShift,
      departureTime24h,
      estimatedArrivalTime24h,
      estimatedArrivalTime12h,
      destLoadInTime24h: null,
      minutesBeforeLoadIn: null,
      status: 'unknown',
      warningLabel: null,
    };
  }

  const minutesBeforeLoadIn = loadInMins - arrivalDestMins;
  const tzNote = timezoneShift.label ? ` & ${timezoneShift.label}` : '';
  const loadIn12h = formatMinutesAs12h(loadInMins);

  if (minutesBeforeLoadIn < 0) {
    const minsLate = Math.abs(Math.round(minutesBeforeLoadIn));
    return {
      baseDriveHours: safeBaseHours,
      vanBufferedHours,
      bufferPercent,
      timezoneShift,
      departureTime24h,
      estimatedArrivalTime24h,
      estimatedArrivalTime12h,
      destLoadInTime24h,
      minutesBeforeLoadIn,
      status: 'late_risk',
      warningLabel: `Late risk: Est. arrival ${estimatedArrivalTime12h} is ${minsLate}m past ${loadIn12h} load-in (+${bufferPercent}% van buffer${tzNote}).`,
    };
  }

  if (minutesBeforeLoadIn < 45) {
    return {
      baseDriveHours: safeBaseHours,
      vanBufferedHours,
      bufferPercent,
      timezoneShift,
      departureTime24h,
      estimatedArrivalTime24h,
      estimatedArrivalTime12h,
      destLoadInTime24h,
      minutesBeforeLoadIn,
      status: 'tight',
      warningLabel: `Tight margin: Est. arrival ${estimatedArrivalTime12h} leaves only ${Math.round(minutesBeforeLoadIn)}m before ${loadIn12h} load-in (+${bufferPercent}% van buffer${tzNote}).`,
    };
  }

  return {
    baseDriveHours: safeBaseHours,
    vanBufferedHours,
    bufferPercent,
    timezoneShift,
    departureTime24h,
    estimatedArrivalTime24h,
    estimatedArrivalTime12h,
    destLoadInTime24h,
    minutesBeforeLoadIn,
    status: 'on_time',
    warningLabel: null,
  };
}

export function calculateHaversineMiles(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return EARTH_RADIUS_MILES * c;
}

export function splitCityState(input: string): { city: string; state: string } {
  const clean = String(input || '').trim();
  if (!clean) return { city: '', state: '' };
  const parts = clean.split(',').map((s) => s.trim()).filter(Boolean);
  if (parts.length >= 2) {
    return { city: parts[0], state: parts[1].toUpperCase() };
  }
  const spaceState = clean.match(/^(.+?)\s+([A-Z]{2})$/);
  if (spaceState) {
    return { city: spaceState[1].trim(), state: spaceState[2] };
  }
  return { city: clean, state: '' };
}

export function estimateDriveMetrics(
  originCityState: string,
  destCityState: string
): { distanceMiles: number; estimatedHours: number; vanBufferedHours: number; vanBufferPct: number } {
  const vanBufferPct = Math.round((VAN_TRAILER_BUFFER_MULTIPLIER - 1) * 100);
  const a = splitCityState(originCityState);
  const b = splitCityState(destCityState);
  if (!a.city || !b.city) return { distanceMiles: 0, estimatedHours: 0, vanBufferedHours: 0, vanBufferPct };

  if (a.city.toLowerCase() === b.city.toLowerCase() && (!a.state || !b.state || a.state === b.state)) {
    return { distanceMiles: 0, estimatedHours: 0, vanBufferedHours: 0, vanBufferPct };
  }

  const geoA = resolveLocationCoordinates({ city: a.city, state: a.state, fallbackKey: originCityState });
  const geoB = resolveLocationCoordinates({ city: b.city, state: b.state, fallbackKey: destCityState });

  const straightMiles = calculateHaversineMiles(geoA.lat, geoA.lng, geoB.lat, geoB.lng);
  const distanceMiles = Math.round(straightMiles * ROAD_MULTIPLIER);
  const estimatedHours = Number((distanceMiles / AVG_HIGHWAY_MPH).toFixed(1));
  const vanBufferedHours = applyVanTrailerBuffer(estimatedHours);
  return { distanceMiles, estimatedHours, vanBufferedHours, vanBufferPct };
}

export function validateTourLeg(
  distanceMiles: number,
  idealMinMiles: number = 250,
  idealMaxMiles: number = 310,
  ceilingMiles: number = 400,
  context?: {
    originTimezone?: string;
    destTimezone?: string;
    destLoadInTime?: string;
    departureTime?: string;
    dateIso?: string;
  }
): TourLegValidation {
  const roundedMiles = Math.max(0, Math.round(distanceMiles));
  const estimatedHours = Number((roundedMiles / AVG_HIGHWAY_MPH).toFixed(1));
  const vanBufferedHours = applyVanTrailerBuffer(estimatedHours);
  const arrivalEval = context
    ? evaluateArrivalVsLoadIn({
        baseDriveHours: estimatedHours,
        originTimezone: context.originTimezone,
        destTimezone: context.destTimezone,
        destLoadInTime: context.destLoadInTime,
        departureTime: context.departureTime,
        dateIso: context.dateIso,
      })
    : null;
  const timezoneShiftLabel = arrivalEval?.timezoneShift.label || undefined;
  const arrivalWarning = arrivalEval?.warningLabel || undefined;
  const effectiveCautionStart = Math.min(idealMaxMiles, 310);
  const effectiveWarningStart = Math.min(ceilingMiles, 400);

  if (roundedMiles > 500) {
    return {
      distanceMiles: roundedMiles,
      estimatedHours,
      vanBufferedHours,
      timezoneShiftLabel,
      arrivalWarning,
      tier: 'violation',
      badgeLabel: 'Exceeds 500 mi ceiling',
      recommendation: arrivalWarning || 'Insert an intermediate routing market or scheduled rest day to avoid extreme haul fatigue.',
    };
  }

  if (roundedMiles > effectiveWarningStart) {
    return {
      distanceMiles: roundedMiles,
      estimatedHours,
      vanBufferedHours,
      timezoneShiftLabel,
      arrivalWarning,
      tier: 'warning',
      badgeLabel: 'Rest day recommended adjacent to leg',
      recommendation: arrivalWarning || `Exceeds ${effectiveWarningStart} mi threshold. Schedule an off-day or co-bill split before next load-in.`,
    };
  }

  if (roundedMiles > effectiveCautionStart) {
    return {
      distanceMiles: roundedMiles,
      estimatedHours,
      vanBufferedHours,
      timezoneShiftLabel,
      arrivalWarning,
      tier: 'caution',
      badgeLabel: 'Long drive leg',
      recommendation: arrivalWarning || `Above ${effectiveCautionStart} mi ideal target; confirm early morning bus/van call.`,
    };
  }

  if (roundedMiles > 0 && roundedMiles < idealMinMiles) {
    return {
      distanceMiles: roundedMiles,
      estimatedHours,
      vanBufferedHours,
      timezoneShiftLabel,
      arrivalWarning,
      tier: 'under_min',
      badgeLabel: 'Short regional hop',
      ...(arrivalWarning ? { recommendation: arrivalWarning } : {}),
    };
  }

  return {
    distanceMiles: roundedMiles,
    estimatedHours,
    vanBufferedHours,
    timezoneShiftLabel,
    arrivalWarning,
    tier: 'optimal',
    badgeLabel: 'Optimal routing window',
    ...(arrivalWarning ? { recommendation: arrivalWarning } : {}),
  };
}

function addDaysIso(startIso: string, offsetDays: number): string {
  const [y, m, d] = startIso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + offsetDays));
  return dt.toISOString().split('T')[0];
}

function daysBetweenIso(startIso: string, endIso: string): number {
  const [y1, m1, d1] = startIso.split('-').map(Number);
  const [y2, m2, d2] = endIso.split('-').map(Number);
  return Math.max(0, Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86_400_000));
}

function buildHubCatalog(): Array<{ key: string; label: string; city: string; state: string; lat: number; lng: number }> {
  const seenLabels = new Set<string>();
  const hubs: Array<{ key: string; label: string; city: string; state: string; lat: number; lng: number }> = [];

  for (const [key, entry] of Object.entries(CITIES_DATABASE)) {
    if (!entry.label || seenLabels.has(entry.label)) continue;
    // Focus North American + European tour markets with standard city, state formatting
    if (!entry.state || entry.state === 'UK' || entry.state === 'JP' || entry.state === 'AU' || entry.state === 'BR') continue;
    seenLabels.add(entry.label);
    const [cityPart, statePart] = entry.label.split(',').map((s) => s.trim());
    hubs.push({
      key,
      label: `${cityPart}, ${statePart}`,
      city: cityPart,
      state: statePart || entry.state,
      lat: entry.lat,
      lng: entry.lng,
    });
  }
  return hubs;
}

export function autoBuildConstrainedRoute(config: TourRouteConfig): TourPackageStop[] {
  const today = new Date().toISOString().split('T')[0];
  const startDate = config.startDate || addDaysIso(today, 14);
  const endDate = config.endDate && config.endDate >= startDate ? config.endDate : addDaysIso(startDate, 6);
  const totalDays = Math.min(28, Math.max(2, daysBetweenIso(startDate, endDate) + 1));

  const startInfo = splitCityState(config.startCity || 'Austin, TX');
  const endCityRaw =
    config.tourShape === 'one_way' && config.flyOutCity?.trim()
      ? config.flyOutCity.trim()
      : config.startCity || 'Austin, TX';
  const endInfo = splitCityState(endCityRaw);

  const startGeo = resolveLocationCoordinates({ city: startInfo.city, state: startInfo.state, fallbackKey: config.startCity });
  const endGeo = resolveLocationCoordinates({ city: endInfo.city, state: endInfo.state, fallbackKey: endCityRaw });

  const pinnedByDate = new Map<string, MustVisitCityPin>();
  for (const pin of config.mustVisitCities || []) {
    if (pin.date && pin.city) {
      pinnedByDate.set(pin.date.split('T')[0], pin);
    }
  }

  const allHubs = buildHubCatalog();
  const visitedCities = new Set<string>();
  const stops: TourPackageStop[] = [];
  let restDaysInCurrentWeek = 0;

  for (let dayIdx = 0; dayIdx < totalDays; dayIdx++) {
    if (dayIdx > 0 && dayIdx % 7 === 0) {
      restDaysInCurrentWeek = 0;
    }
    const dateStr = addDaysIso(startDate, dayIdx);
    const pin = pinnedByDate.get(dateStr);

    if (dayIdx === 0) {
      const cityName = pin ? splitCityState(pin.city).city : startInfo.city || 'Austin';
      const stateName = pin?.state || splitCityState(pin?.city || '').state || startInfo.state || 'TX';
      visitedCities.add(cityName.toLowerCase());
      stops.push({
        id: `route-stop-${dayIdx + 1}-${Date.now()}`,
        date: dateStr,
        venueName: pin?.venueName || 'Venue TBD',
        city: cityName,
        state: stateName,
        capacity: 400,
        status: 'pending',
        loadInTime: '15:00',
        soundcheckTime: '17:00',
        doorsTime: '19:00',
        showStartTime: '20:30',
        curfewTime: '23:30',
        venueContactName: '',
        venueContactPhone: '',
        venueContactEmail: '',
        grossDeal: 1500,
        merchCutVenuePct: 10,
        parkingNotes: '',
        hospitalityNotes: '',
        advancingDone: false,
      });
      continue;
    }

    if (dayIdx === totalDays - 1 && !pin) {
      stops.push({
        id: `route-stop-${dayIdx + 1}-${Date.now()}`,
        date: dateStr,
        venueName: 'Venue TBD',
        city: endInfo.city || startInfo.city || 'Austin',
        state: endInfo.state || startInfo.state || 'TX',
        capacity: 500,
        status: 'pending',
        loadInTime: '15:00',
        soundcheckTime: '17:00',
        doorsTime: '19:00',
        showStartTime: '20:30',
        curfewTime: '23:30',
        venueContactName: '',
        venueContactPhone: '',
        venueContactEmail: '',
        grossDeal: 1800,
        merchCutVenuePct: 10,
        parkingNotes: '',
        hospitalityNotes:
          config.tourShape === 'one_way' ? 'Fly-Out Airport Hub Finale' : 'Homecoming / Circle Tour Finale',
        advancingDone: false,
      });
      continue;
    }

    if (pin) {
      const parsed = splitCityState(pin.city);
      visitedCities.add(parsed.city.toLowerCase());
      stops.push({
        id: `route-stop-${dayIdx + 1}-${Date.now()}`,
        date: dateStr,
        venueName: pin.venueName || 'Pinned Market Venue TBD',
        city: parsed.city,
        state: pin.state || parsed.state || '',
        capacity: 450,
        status: 'pending',
        loadInTime: '15:00',
        soundcheckTime: '17:00',
        doorsTime: '19:00',
        showStartTime: '20:30',
        curfewTime: '23:30',
        venueContactName: '',
        venueContactPhone: '',
        venueContactEmail: '',
        grossDeal: 1600,
        merchCutVenuePct: 10,
        parkingNotes: 'Pinned Must-Visit Market',
        hospitalityNotes: '',
        advancingDone: false,
      });
      continue;
    }

    const prevStop = stops[stops.length - 1];
    const prevGeo = resolveLocationCoordinates({
      city: prevStop.city,
      state: prevStop.state,
      fallbackKey: `${prevStop.city}, ${prevStop.state}`,
    });

    // Respect max_1_per_week off-day policy if scheduled a week-long stretch or near end
    const remainingDays = totalDays - dayIdx;
    const distFromPrevToEnd =
      Math.round(calculateHaversineMiles(prevGeo.lat, prevGeo.lng, endGeo.lat, endGeo.lng) * ROAD_MULTIPLIER);

    if (
      config.offDayPolicy === 'max_1_per_week' &&
      restDaysInCurrentWeek === 0 &&
      dayIdx >= 4 &&
      dayIdx < totalDays - 1 &&
      distFromPrevToEnd > config.ceilingMiles
    ) {
      restDaysInCurrentWeek++;
      continue; // Rest / Travel day inserted
    }

    // Score unvisited hubs that stay inside ceilingMiles while moving toward the final hub
    const idealMid = (config.idealMinMiles + config.idealMaxMiles) / 2;
    let bestHub: (typeof allHubs)[number] | null = null;
    let bestScore = Number.POSITIVE_INFINITY;

    for (const hub of allHubs) {
      if (visitedCities.has(hub.city.toLowerCase())) continue;
      if (remainingDays > 1 && hub.city.toLowerCase() === (endInfo.city || '').toLowerCase()) continue;

      const hopMiles = Math.round(calculateHaversineMiles(prevGeo.lat, prevGeo.lng, hub.lat, hub.lng) * ROAD_MULTIPLIER);
      if (hopMiles < 40) continue;

      const distToFinal = Math.round(calculateHaversineMiles(hub.lat, hub.lng, endGeo.lat, endGeo.lng) * ROAD_MULTIPLIER);
      const maxRemainingBudget = Math.max(config.ceilingMiles, remainingDays * config.ceilingMiles);

      let penalty = Math.abs(hopMiles - idealMid);
      if (hopMiles < config.idealMinMiles) penalty += (config.idealMinMiles - hopMiles) * 1.2;
      if (hopMiles > config.idealMaxMiles) penalty += (hopMiles - config.idealMaxMiles) * 2.5;
      if (hopMiles > config.ceilingMiles) penalty += (hopMiles - config.ceilingMiles) * 8;
      if (distToFinal > maxRemainingBudget) penalty += (distToFinal - maxRemainingBudget) * 3;
      if (config.tourShape === 'one_way' && distToFinal > distFromPrevToEnd) {
        penalty += 350;
      }

      if (penalty < bestScore) {
        bestScore = penalty;
        bestHub = hub;
      }
    }

    if (bestHub) {
      visitedCities.add(bestHub.city.toLowerCase());
      stops.push({
        id: `route-stop-${dayIdx + 1}-${Date.now()}`,
        date: dateStr,
        venueName: 'Venue TBD',
        city: bestHub.city,
        state: bestHub.state,
        capacity: 400,
        status: 'pending',
        loadInTime: '15:00',
        soundcheckTime: '17:00',
        doorsTime: '19:00',
        showStartTime: '20:30',
        curfewTime: '23:30',
        venueContactName: '',
        venueContactPhone: '',
        venueContactEmail: '',
        grossDeal: 1500,
        merchCutVenuePct: 10,
        parkingNotes: '',
        hospitalityNotes: '',
        advancingDone: false,
      });
    }
  }

  return stops;
}

export async function matchVenuesForStop(
  supabaseClient: any,
  cityInput: string,
  stateInput?: string
): Promise<MatchedVenueCandidate[]> {
  const { city, state } = splitCityState(cityInput);
  const resolvedState = (stateInput || state || '').trim();
  const cleanCity = city.trim();

  if (!cleanCity) return [];

  let results: MatchedVenueCandidate[] = [];

  if (supabaseClient && !isEgressCircuitBreakerActive()) {
    try {
      let query = supabaseClient
        .from('venues')
        .select('id, name, city, state_province, country, address, capacity, genre_fit, payout_rating, load_in_rating, email, buyers, website, place_type')
        .ilike('city', `%${cleanCity}%`)
        .limit(25);

      if (resolvedState && resolvedState.length <= 4) {
        query = query.ilike('state_province', `%${resolvedState}%`);
      }

      const { data, error } = await query;
      if (!error && Array.isArray(data) && data.length > 0) {
        results = data;
      }
    } catch {
      // Fall back below
    }
  }

  if (results.length === 0) {
    const blackBook = await getAllBlackBookVenues({ query: cleanCity, page: 0, pageSize: 25 });
    results = blackBook
      .filter((v) => (v.city || '').toLowerCase().includes(cleanCity.toLowerCase()))
      .map((v) => {
        const parsedCap = typeof v.capacity === 'number' ? v.capacity : Number(v.capacity);
        return {
          id: v.id,
          name: v.name,
          city: v.city || cleanCity,
          state_province: v.state,
          country: v.country,
          address: v.fullAddress || v.streetAddress,
          capacity: Number.isFinite(parsedCap) && parsedCap > 0 ? parsedCap : undefined,
          genre_fit: v.genreFit ?? 75,
          payout_rating: v.payoutRating ?? 4,
          load_in_rating: v.loadInRating ?? 4,
          email: v.contactEmail,
          buyers: v.contactName,
          website: v.website,
          place_type: v.category,
          lat: v.lat,
          lng: v.lng,
        };
      });
  }

  // Rank strictly by genre_fit DESC, then payout_rating DESC
  return [...results].sort((a, b) => {
    const genreDiff = (Number(b.genre_fit ?? 0) || 0) - (Number(a.genre_fit ?? 0) || 0);
    if (genreDiff !== 0) return genreDiff;
    return (Number(b.payout_rating ?? 0) || 0) - (Number(a.payout_rating ?? 0) || 0);
  });
}

export function buildProposalOfferFromStopAndVenue(params: {
  stop: Partial<TourPackageStop> & { id: string; date: string; city: string; venueName?: string };
  venue?: MatchedVenueCandidate;
  bandId: string;
  bandName: string;
  tourPackageId?: string;
  guaranteeAmount?: number;
}): Offer {
  const { stop, venue, bandId, bandName, tourPackageId, guaranteeAmount } = params;
  const venueKey = venue?.id || stop.venueId || stop.venueName || stop.city || 'custom';
  const offerId = ensureUUID(`proposal-${stop.id}-${venueKey}`);
  const guarantee = Number(guaranteeAmount ?? stop.grossDeal ?? 1500);
  const parsed = splitCityState(stop.city);
  const resolvedVenueName = venue?.name || stop.venueName || `Target Venue (${stop.city})`;

  return {
    id: offerId,
    promoter_id: `venue-${venueKey}`,
    promoter_name: venue?.buyers || `${resolvedVenueName} Talent Buyer`,
    promoter_email: venue?.email || `booking@${resolvedVenueName.toLowerCase().replace(/[^a-z0-9]/g, '') || 'venue'}.com`,
    band_id: bandId,
    band_name: bandName,
    venue_id: venue?.id || stop.venueId,
    venue_name: resolvedVenueName,
    venue_address: venue?.address || '',
    city: venue?.city || parsed.city,
    state_province: venue?.state_province || stop.state || parsed.state,
    country: venue?.country || 'USA',
    date: stop.date || new Date().toISOString().split('T')[0],
    show_date: stop.date || new Date().toISOString().split('T')[0],
    guarantee_amount: guarantee,
    status: 'pending',
    created_at: new Date().toISOString(),
    notes: `Co-Op Tour Package hold request (${tourPackageId || 'Tour Route'}). Requested guarantee: $${guarantee}.`,
    last_action_by: 'band',
    tour_package_id: tourPackageId,
    load_in_time: stop.loadInTime,
    doors_time: stop.doorsTime,
    set_time: stop.showStartTime,
    curfew_time: stop.curfewTime,
  };
}
