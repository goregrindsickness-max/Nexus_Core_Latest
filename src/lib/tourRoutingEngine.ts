import { CITIES_DATABASE, resolveLocationCoordinates } from './geoResolution';
import { MustVisitCityPin, Offer, TourLegValidation, TourRouteConfig } from '../types';
import { TourPackageStop } from './tourPackageManager';
import { getAllBlackBookVenues } from '../services/venueSearchService';
import { ensureUUID } from '../supabase';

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
): { distanceMiles: number; estimatedHours: number } {
  const a = splitCityState(originCityState);
  const b = splitCityState(destCityState);
  if (!a.city || !b.city) return { distanceMiles: 0, estimatedHours: 0 };

  if (a.city.toLowerCase() === b.city.toLowerCase() && (!a.state || !b.state || a.state === b.state)) {
    return { distanceMiles: 0, estimatedHours: 0 };
  }

  const geoA = resolveLocationCoordinates({ city: a.city, state: a.state, fallbackKey: originCityState });
  const geoB = resolveLocationCoordinates({ city: b.city, state: b.state, fallbackKey: destCityState });

  const straightMiles = calculateHaversineMiles(geoA.lat, geoA.lng, geoB.lat, geoB.lng);
  const distanceMiles = Math.round(straightMiles * ROAD_MULTIPLIER);
  const estimatedHours = Number((distanceMiles / AVG_HIGHWAY_MPH).toFixed(1));
  return { distanceMiles, estimatedHours };
}

export function validateTourLeg(
  distanceMiles: number,
  idealMinMiles: number = 250,
  idealMaxMiles: number = 310,
  ceilingMiles: number = 400
): TourLegValidation {
  const roundedMiles = Math.max(0, Math.round(distanceMiles));
  const estimatedHours = Number((roundedMiles / AVG_HIGHWAY_MPH).toFixed(1));
  const effectiveCautionStart = Math.min(idealMaxMiles, 310);
  const effectiveWarningStart = Math.min(ceilingMiles, 400);

  if (roundedMiles > 500) {
    return {
      distanceMiles: roundedMiles,
      estimatedHours,
      tier: 'violation',
      badgeLabel: 'Exceeds 500 mi ceiling',
      recommendation: 'Insert an intermediate routing market or scheduled rest day to avoid extreme haul fatigue.',
    };
  }

  if (roundedMiles > effectiveWarningStart) {
    return {
      distanceMiles: roundedMiles,
      estimatedHours,
      tier: 'warning',
      badgeLabel: 'Rest day recommended adjacent to leg',
      recommendation: `Exceeds ${effectiveWarningStart} mi threshold. Schedule an off-day or co-bill split before next load-in.`,
    };
  }

  if (roundedMiles > effectiveCautionStart) {
    return {
      distanceMiles: roundedMiles,
      estimatedHours,
      tier: 'caution',
      badgeLabel: 'Long drive leg',
      recommendation: `Above ${effectiveCautionStart} mi ideal target; confirm early morning bus/van call.`,
    };
  }

  if (roundedMiles > 0 && roundedMiles < idealMinMiles) {
    return {
      distanceMiles: roundedMiles,
      estimatedHours,
      tier: 'under_min',
      badgeLabel: 'Short regional hop',
    };
  }

  return {
    distanceMiles: roundedMiles,
    estimatedHours,
    tier: 'optimal',
    badgeLabel: 'Optimal routing window',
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

  if (supabaseClient) {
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
