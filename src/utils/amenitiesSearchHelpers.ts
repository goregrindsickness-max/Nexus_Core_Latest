import type { Show } from '../types';
import { isShowEligibleForBand } from './guestListHelpers';

export type AmenityCategoryId =
  | 'food'
  | 'hotels'
  | 'pharmacy'
  | 'grocery'
  | 'hardware_auto'
  | 'music_gear';

export interface AmenityCategoryConfig {
  id: AmenityCategoryId;
  label: string;
  shortLabel: string;
  accentClass: string;
  activeClass: string;
  overpassClauses: string[];
}

export const AMENITY_CATEGORIES: AmenityCategoryConfig[] = [
  {
    id: 'food',
    label: 'Food & Late-Night',
    shortLabel: 'Food',
    accentClass: 'text-emerald-300',
    activeClass:
      'bg-emerald-500/20 border-emerald-400/70 text-emerald-200 shadow-[0_0_14px_rgba(16,185,129,0.22)]',
    overpassClauses: ['["amenity"~"restaurant|fast_food|cafe|bar|pub"]'],
  },
  {
    id: 'hotels',
    label: 'Hotels & Motels',
    shortLabel: 'Hotels',
    accentClass: 'text-purple-300',
    activeClass:
      'bg-purple-500/20 border-purple-400/70 text-purple-200 shadow-[0_0_14px_rgba(168,85,247,0.22)]',
    overpassClauses: ['["tourism"~"hotel|motel|hostel"]'],
  },
  {
    id: 'pharmacy',
    label: 'Pharmacy & Urgent Care',
    shortLabel: 'Pharmacy',
    accentClass: 'text-cyan-300',
    activeClass:
      'bg-cyan-500/20 border-cyan-400/70 text-cyan-200 shadow-[0_0_14px_rgba(6,182,212,0.22)]',
    overpassClauses: ['["amenity"~"pharmacy|clinic|hospital"]'],
  },
  {
    id: 'grocery',
    label: 'Grocery & Supplies',
    shortLabel: 'Grocery',
    accentClass: 'text-emerald-300',
    activeClass:
      'bg-emerald-500/20 border-emerald-400/70 text-emerald-200 shadow-[0_0_14px_rgba(16,185,129,0.22)]',
    overpassClauses: ['["shop"~"supermarket|convenience|department_store"]'],
  },
  {
    id: 'hardware_auto',
    label: 'Hardware & Van Auto',
    shortLabel: 'Auto / HW',
    accentClass: 'text-amber-300',
    activeClass:
      'bg-amber-500/20 border-amber-400/70 text-amber-200 shadow-[0_0_14px_rgba(245,158,11,0.22)]',
    overpassClauses: [
      '["shop"~"hardware|car_parts|tyres"]',
      '["amenity"~"fuel"]',
    ],
  },
  {
    id: 'music_gear',
    label: 'Music & Gear Shops',
    shortLabel: 'Gear',
    accentClass: 'text-purple-300',
    activeClass:
      'bg-purple-500/20 border-purple-400/70 text-purple-200 shadow-[0_0_14px_rgba(168,85,247,0.22)]',
    overpassClauses: ['["shop"~"musical_instrument|electronics"]'],
  },
];

export const AMENITY_CATEGORY_MAP: Record<AmenityCategoryId, AmenityCategoryConfig> =
  AMENITY_CATEGORIES.reduce((acc, cat) => {
    acc[cat.id] = cat;
    return acc;
  }, {} as Record<AmenityCategoryId, AmenityCategoryConfig>);

export const OVERPASS_ENDPOINTS = [
  'https://overpass.openstreetmap.fr/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass-api.de/api/interpreter',
] as const;

export const CATEGORY_OSM_FALLBACK_META: Record<
  AmenityCategoryId,
  { osmTags: string[]; terms: string[] }
> = {
  food: {
    osmTags: ['amenity:restaurant', 'amenity:fast_food', 'amenity:cafe'],
    terms: ['restaurant', 'cafe', 'diner'],
  },
  hotels: {
    osmTags: ['tourism:hotel', 'tourism:motel', 'tourism:hostel'],
    terms: ['hotel', 'motel', 'inn'],
  },
  pharmacy: {
    osmTags: ['amenity:pharmacy', 'amenity:hospital', 'amenity:clinic'],
    terms: ['pharmacy', 'hospital', 'urgent care'],
  },
  grocery: {
    osmTags: ['shop:supermarket', 'shop:convenience'],
    terms: ['supermarket', 'grocery', 'convenience store'],
  },
  hardware_auto: {
    osmTags: ['shop:hardware', 'shop:car_parts', 'amenity:fuel'],
    terms: ['hardware', 'auto parts', 'gas station'],
  },
  music_gear: {
    osmTags: ['shop:musical_instrument', 'shop:electronics'],
    terms: ['music store', 'guitar', 'musical instruments'],
  },
};

export interface PlaceResult {
  id: string;
  name: string;
  lat: number;
  lon: number;
  distanceMiles: number;
  distance: string;
  address: string;
  phone?: string;
  openingHours?: string;
  categoryTag?: string;
}

export function getDistanceMilesNumber(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const R = 3959;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Number((R * c).toFixed(1));
}

export function escapeOverpassRegex(input: string): string {
  return input
    .trim()
    .replace(/[\\.*+?^${}()|[\]"]/g, (ch) => `\\${ch}`);
}

export function buildOverpassQuery(params: {
  lat: number;
  lon: number;
  radiusMiles: number;
  categoryId: AmenityCategoryId | null;
  customQuery?: string;
}): string {
  const { lat, lon, radiusMiles, categoryId, customQuery } = params;
  const radiusMeters = Math.round(Math.max(0.5, Math.min(60, radiusMiles)) * 1609.34);
  const cleanCustom = (customQuery || '').trim();
  const statements: string[] = [];

  if (cleanCustom && !categoryId) {
    // Pure custom supplier / brand search (full intact phrase — never split into single words)
    const escaped = escapeOverpassRegex(cleanCustom);
    statements.push(`nwr(around:${radiusMeters},${lat},${lon})["name"~"${escaped}",i];`);
    statements.push(`nwr(around:${radiusMeters},${lat},${lon})["brand"~"${escaped}",i];`);
  } else if (categoryId && AMENITY_CATEGORY_MAP[categoryId]) {
    const clauses = AMENITY_CATEGORY_MAP[categoryId].overpassClauses;
    if (cleanCustom) {
      const escaped = escapeOverpassRegex(cleanCustom);
      clauses.forEach((clause) => {
        statements.push(`nwr(around:${radiusMeters},${lat},${lon})${clause}["name"~"${escaped}",i];`);
        statements.push(`nwr(around:${radiusMeters},${lat},${lon})${clause}["brand"~"${escaped}",i];`);
      });
    } else {
      clauses.forEach((clause) => {
        statements.push(`nwr(around:${radiusMeters},${lat},${lon})${clause};`);
      });
    }
  } else {
    // Default fallback to Food & Late-Night
    AMENITY_CATEGORY_MAP.food.overpassClauses.forEach((clause) => {
      statements.push(`nwr(around:${radiusMeters},${lat},${lon})${clause};`);
    });
  }

  return `[out:json][timeout:20];(\n  ${statements.join('\n  ')}\n);\nout center 80;`;
}

export function sanitizeOsmPhone(rawPhone?: string | null): string | undefined {
  const clean = String(rawPhone || '').trim();
  if (!clean) return undefined;
  // Must contain at least 7 digits to be a real callable number
  const digits = clean.replace(/\D/g, '');
  if (digits.length < 7) return undefined;
  return clean;
}

export function formatOsmAddress(tags: Record<string, any> | undefined, lat: number, lon: number): string {
  if (!tags) return `${lat.toFixed(4)}, ${lon.toFixed(4)}`;
  const full = String(tags['addr:full'] || '').trim();
  if (full) return full;

  const streetLine = [tags['addr:housenumber'], tags['addr:street']].filter(Boolean).join(' ').trim();
  const city = tags['addr:city'] || tags['addr:town'] || tags['addr:village'] || '';
  const state = tags['addr:state'] || '';
  const postcode = tags['addr:postcode'] || '';
  const composed = [streetLine, city, state, postcode].filter(Boolean).join(', ');
  return composed || `${lat.toFixed(4)}, ${lon.toFixed(4)}`;
}

export function parseOverpassElements(
  elements: any[],
  originLat: number,
  originLon: number,
  maxRadiusMiles: number
): PlaceResult[] {
  if (!Array.isArray(elements)) return [];
  const results: PlaceResult[] = [];

  elements.forEach((el: any) => {
    if (!el || typeof el !== 'object') return;
    const lat = Number(el.lat ?? el.center?.lat);
    const lon = Number(el.lon ?? el.center?.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;

    const tags = el.tags || {};
    const rawName = String(tags.name || tags.brand || tags.operator || '').trim();
    if (!rawName) return;

    const dist = getDistanceMilesNumber(originLat, originLon, lat, lon);
    if (dist > maxRadiusMiles + 0.15) return;

    const lowerName = rawName.toLowerCase();
    const isDuplicate = results.some(
      (existing) =>
        existing.name.toLowerCase() === lowerName &&
        getDistanceMilesNumber(existing.lat, existing.lon, lat, lon) <= 0.15
    );
    if (isDuplicate) return;

    const phone = sanitizeOsmPhone(
      tags.phone || tags['contact:phone'] || tags['contact:mobile']
    );
    const openingHours = String(tags.opening_hours || '').trim() || undefined;
    const categoryTag = String(
      tags.cuisine || tags.amenity || tags.shop || tags.tourism || ''
    )
      .replace(/_/g, ' ')
      .trim() || undefined;

    results.push({
      id: `${el.type || 'node'}_${el.id ?? `${lat}_${lon}`}`,
      name: rawName,
      lat,
      lon,
      distanceMiles: dist,
      distance: `${dist.toFixed(1)} MI`,
      address: formatOsmAddress(tags, lat, lon),
      phone,
      openingHours,
      categoryTag,
    });
  });

  results.sort((a, b) => a.distanceMiles - b.distanceMiles);
  return results;
}

export async function queryOverpassPois(params: {
  lat: number;
  lon: number;
  radiusMiles: number;
  categoryId: AmenityCategoryId | null;
  customQuery?: string;
  fetchImpl?: typeof fetch;
}): Promise<{ results: PlaceResult[]; endpointUsed: string }> {
  const { lat, lon, radiusMiles, categoryId, customQuery, fetchImpl = fetch } = params;
  const query = buildOverpassQuery({ lat, lon, radiusMiles, categoryId, customQuery });
  const errors: string[] = [];

  for (const endpoint of OVERPASS_ENDPOINTS) {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), 14000) : null;

    try {
      const response = await fetchImpl(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
        },
        body: `data=${encodeURIComponent(query)}`,
        ...(controller ? { signal: controller.signal } : {}),
      });

      if (!response.ok) {
        errors.push(`${endpoint}: HTTP ${response.status}`);
        continue;
      }

      const contentType = response.headers?.get?.('content-type') || '';
      if (contentType && !contentType.includes('json') && !contentType.includes('text/plain')) {
        errors.push(`${endpoint}: non-JSON response`);
        continue;
      }

      const payload = await response.json();
      if (!payload || payload.error || !Array.isArray(payload.elements)) {
        const reason = payload?.error
          ? String(payload.error).slice(0, 80)
          : payload?.remark
          ? String(payload.remark).slice(0, 80)
          : 'malformed payload';
        errors.push(`${endpoint}: ${reason}`);
        continue;
      }

      const parsed = parseOverpassElements(payload.elements, lat, lon, radiusMiles);
      return { results: parsed, endpointUsed: endpoint };
    } catch (err: any) {
      errors.push(`${endpoint}: ${err?.name === 'AbortError' ? 'timeout' : err?.message || 'network error'}`);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  throw new Error(`POI radar endpoints unavailable (${errors.join('; ')})`);
}

export async function queryBoundedOsmFallbackPois(params: {
  lat: number;
  lon: number;
  radiusMiles: number;
  categoryId: AmenityCategoryId | null;
  customQuery?: string;
  fetchImpl?: typeof fetch;
}): Promise<{ results: PlaceResult[]; endpointUsed: string }> {
  const { lat, lon, radiusMiles, categoryId, customQuery, fetchImpl = fetch } = params;
  const cleanCustom = (customQuery || '').trim();
  const latDelta = radiusMiles / 69.0;
  const lonDelta = radiusMiles / (69.0 * Math.max(0.2, Math.cos((lat * Math.PI) / 180)));
  const minLon = (lon - lonDelta).toFixed(5);
  const maxLon = (lon + lonDelta).toFixed(5);
  const minLat = (lat - latDelta).toFixed(5);
  const maxLat = (lat + latDelta).toFixed(5);

  const results: PlaceResult[] = [];
  let succeededOnce = false;

  const pushPlace = (place: Omit<PlaceResult, 'distanceMiles' | 'distance'>) => {
    const dist = getDistanceMilesNumber(lat, lon, place.lat, place.lon);
    if (dist > radiusMiles + 0.25) return;
    const lowerName = place.name.toLowerCase();
    const isDuplicate = results.some(
      (existing) =>
        existing.name.toLowerCase() === lowerName &&
        getDistanceMilesNumber(existing.lat, existing.lon, place.lat, place.lon) <= 0.15
    );
    if (isDuplicate) return;
    results.push({
      ...place,
      distanceMiles: dist,
      distance: `${dist.toFixed(1)} MI`,
    });
  };

  const meta = CATEGORY_OSM_FALLBACK_META[categoryId || 'food'];
  const requests: Promise<void>[] = [];

  if (cleanCustom) {
    requests.push(
      fetchImpl(
        `https://photon.komoot.io/api/?q=${encodeURIComponent(cleanCustom)}&lat=${lat}&lon=${lon}&bbox=${minLon},${minLat},${maxLon},${maxLat}&limit=25`
      )
        .then(async (r) => {
          if (!r.ok) return;
          succeededOnce = true;
          const data = await r.json();
          (data?.features || []).forEach((f: any) => {
            const p = f?.properties || {};
            const coords = f?.geometry?.coordinates;
            if (!coords || coords.length < 2 || !p.name) return;
            const pLat = Number(coords[1]);
            const pLon = Number(coords[0]);
            const street = [p.housenumber, p.street].filter(Boolean).join(' ').trim();
            const addr = [street, p.city || p.district, p.state, p.postcode].filter(Boolean).join(', ');
            pushPlace({
              id: `photon_${p.osm_id || `${pLat}_${pLon}`}`,
              name: String(p.name).trim(),
              lat: pLat,
              lon: pLon,
              address: addr || `${pLat.toFixed(4)}, ${pLon.toFixed(4)}`,
              categoryTag: String(p.osm_value || p.osm_key || '').replace(/_/g, ' ').trim() || undefined,
            });
          });
        })
        .catch(() => {})
    );
  } else {
    meta.osmTags.slice(0, 2).forEach((osmTag, idx) => {
      const keyword = osmTag.split(':')[1]?.replace(/_/g, ' ') || meta.terms[idx] || 'restaurant';
      requests.push(
        fetchImpl(
          `https://photon.komoot.io/api/?q=${encodeURIComponent(keyword)}&lat=${lat}&lon=${lon}&bbox=${minLon},${minLat},${maxLon},${maxLat}&osm_tag=${encodeURIComponent(osmTag)}&limit=20`
        )
          .then(async (r) => {
            if (!r.ok) return;
            succeededOnce = true;
            const data = await r.json();
            (data?.features || []).forEach((f: any) => {
              const p = f?.properties || {};
              const coords = f?.geometry?.coordinates;
              if (!coords || coords.length < 2 || !p.name) return;
              const pLat = Number(coords[1]);
              const pLon = Number(coords[0]);
              const street = [p.housenumber, p.street].filter(Boolean).join(' ').trim();
              const addr = [street, p.city || p.district, p.state, p.postcode].filter(Boolean).join(', ');
              pushPlace({
                id: `photon_${p.osm_id || `${pLat}_${pLon}`}`,
                name: String(p.name).trim(),
                lat: pLat,
                lon: pLon,
                address: addr || `${pLat.toFixed(4)}, ${pLon.toFixed(4)}`,
                categoryTag: String(p.osm_value || '').replace(/_/g, ' ').trim() || undefined,
              });
            });
          })
          .catch(() => {})
      );
    });
  }

  const nomTerm = cleanCustom || meta.terms[0];
  requests.push(
    fetchImpl(
      `https://nominatim.openstreetmap.org/search?format=jsonv2&q=${encodeURIComponent(nomTerm)}&viewbox=${minLon},${maxLat},${maxLon},${minLat}&bounded=1&extratags=1&addressdetails=1&limit=25`
    )
      .then(async (r) => {
        if (!r.ok) return;
        succeededOnce = true;
        const items = await r.json();
        if (!Array.isArray(items)) return;
        items.forEach((item: any) => {
          const pLat = parseFloat(item.lat);
          const pLon = parseFloat(item.lon);
          const rawName = String(item.name || '').trim();
          if (!Number.isFinite(pLat) || !Number.isFinite(pLon) || !rawName) return;
          const addrObj = item.address || {};
          const street = [addrObj.house_number, addrObj.road].filter(Boolean).join(' ').trim();
          const city = addrObj.city || addrObj.town || addrObj.village || '';
          const state = addrObj.state || '';
          const composed = [street, city, state, addrObj.postcode].filter(Boolean).join(', ');
          const extra = item.extratags || {};
          pushPlace({
            id: `nom_${item.place_id || `${pLat}_${pLon}`}`,
            name: rawName,
            lat: pLat,
            lon: pLon,
            address: composed || item.display_name || `${pLat.toFixed(4)}, ${pLon.toFixed(4)}`,
            phone: sanitizeOsmPhone(extra.phone || extra['contact:phone']),
            openingHours: String(extra.opening_hours || '').trim() || undefined,
            categoryTag: String(extra.cuisine || item.type || '').replace(/_/g, ' ').trim() || undefined,
          });
        });
      })
      .catch(() => {})
  );

  await Promise.all(requests);
  if (!succeededOnce && results.length === 0) {
    throw new Error('Unable to reach nearby POI search providers. Check network connectivity and retry.');
  }

  results.sort((a, b) => a.distanceMiles - b.distanceMiles);
  return { results: results.slice(0, 40), endpointUsed: 'osm-bounded-fallback' };
}

export async function searchAmenitiesResilient(params: {
  lat: number;
  lon: number;
  radiusMiles: number;
  categoryId: AmenityCategoryId | null;
  customQuery?: string;
  fetchImpl?: typeof fetch;
  proxyUrl?: string;
}): Promise<{ results: PlaceResult[]; endpointUsed: string }> {
  const {
    lat,
    lon,
    radiusMiles,
    categoryId,
    customQuery,
    fetchImpl = fetch,
    proxyUrl = '/api/amenities/search',
  } = params;

  // 1. Prefer server-side proxy when running in browser so proper User-Agent + multi-mirror fallback applies
  if (typeof window !== 'undefined' && proxyUrl) {
    try {
      const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timer = controller ? setTimeout(() => controller.abort(), 16000) : null;
      try {
        const res = await fetchImpl(proxyUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ lat, lon, radiusMiles, categoryId, customQuery }),
          ...(controller ? { signal: controller.signal } : {}),
        });
        if (res.ok) {
          const data = await res.json();
          if (data && Array.isArray(data.results)) {
            return {
              results: data.results,
              endpointUsed: String(data.endpointUsed || proxyUrl),
            };
          }
        }
      } finally {
        if (timer) clearTimeout(timer);
      }
    } catch {
      // Fall back cleanly to direct Overpass + OSM bounded search
    }
  }

  // 2. Direct Overpass mirrors (with overpass.openstreetmap.fr prioritized first)
  try {
    return await queryOverpassPois({ lat, lon, radiusMiles, categoryId, customQuery, fetchImpl });
  } catch {
    // 3. Direct bounded Photon + Nominatim fallback
    return await queryBoundedOsmFallbackPois({
      lat,
      lon,
      radiusMiles,
      categoryId,
      customQuery,
      fetchImpl,
    });
  }
}

export function getResolvedMapboxTokenForAmenities(): string {
  const envs = ((import.meta as any)?.env || {}) as Record<string, any>;
  const envToken = envs.VITE_MAPBOX_TOKEN || envs.VITE_MAPBOX_ACCESS_TOKEN;
  if (typeof envToken === 'string' && envToken.trim() !== '') {
    return envToken.trim();
  }
  if (typeof window !== 'undefined' && typeof localStorage !== 'undefined') {
    const local =
      localStorage.getItem('nexus_mapbox_token') ||
      localStorage.getItem('VITE_MAPBOX_TOKEN') ||
      localStorage.getItem('VITE_MAPBOX_ACCESS_TOKEN') ||
      localStorage.getItem('mapbox_token');
    if (local && local.trim() !== '') return local.trim();
    if ((window as any).__MAPBOX_TOKEN__) return String((window as any).__MAPBOX_TOKEN__).trim();
  }
  return '';
}

export async function resolveAmenityOriginCoords(
  locationInput: string,
  options?: { fetchImpl?: typeof fetch; mapboxToken?: string }
): Promise<{ lat: number; lon: number; label?: string }> {
  const clean = String(locationInput || '').trim();
  if (!clean) {
    throw new Error('Enter a city/address or capture live GPS coordinates.');
  }

  // 1. Direct "lat, lon" pair
  const coordMatch = clean.match(/^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/);
  if (coordMatch) {
    const lat = parseFloat(coordMatch[1]);
    const lon = parseFloat(coordMatch[2]);
    if (Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180) {
      return { lat, lon, label: `${lat.toFixed(4)}, ${lon.toFixed(4)}` };
    }
  }

  const fetchImpl = options?.fetchImpl || fetch;
  const mapboxToken =
    options?.mapboxToken !== undefined ? options.mapboxToken : getResolvedMapboxTokenForAmenities();

  // 2. Mapbox Geocoding when token is configured
  if (mapboxToken) {
    try {
      const mbRes = await fetchImpl(
        `https://api.mapbox.com/geocoding/v5/mapbox.places/${encodeURIComponent(clean)}.json?access_token=${encodeURIComponent(mapboxToken)}&limit=1`
      );
      if (mbRes.ok) {
        const mbData = await mbRes.json();
        const feat = mbData?.features?.[0];
        if (feat?.center && Array.isArray(feat.center) && feat.center.length >= 2) {
          const [lon, lat] = feat.center;
          if (Number.isFinite(lat) && Number.isFinite(lon)) {
            return { lat, lon, label: feat.place_name || clean };
          }
        }
      }
    } catch {
      // Fall through to Nominatim / Photon
    }
  }

  // 3. Clean Nominatim lookup
  let nomHttpStatus: number | null = null;
  try {
    const nomRes = await fetchImpl(
      `https://nominatim.openstreetmap.org/search?format=jsonv2&q=${encodeURIComponent(clean)}&limit=1`
    );
    if (nomRes.ok) {
      const nomData = await nomRes.json();
      if (Array.isArray(nomData) && nomData.length > 0) {
        const lat = parseFloat(nomData[0].lat);
        const lon = parseFloat(nomData[0].lon);
        if (Number.isFinite(lat) && Number.isFinite(lon)) {
          return { lat, lon, label: nomData[0].display_name || clean };
        }
      }
    } else {
      nomHttpStatus = nomRes.status;
    }
  } catch {
    // Fall through to Photon
  }

  // 4. Photon fallback if Nominatim rate-limits or misses
  try {
    const pRes = await fetchImpl(
      `https://photon.komoot.io/api/?q=${encodeURIComponent(clean)}&limit=1`
    );
    if (pRes && pRes.ok) {
      const pData = await pRes.json();
      const feat = pData?.features?.[0];
      if (feat?.geometry?.coordinates?.length >= 2) {
        const [lon, lat] = feat.geometry.coordinates;
        if (Number.isFinite(lat) && Number.isFinite(lon)) {
          const props = feat.properties || {};
          return {
            lat,
            lon,
            label: [props.name, props.city, props.state].filter(Boolean).join(', ') || clean,
          };
        }
      }
    }
  } catch {
    // Fall through
  }

  if (nomHttpStatus !== null) {
    throw new Error(`Geocoding service returned HTTP ${nomHttpStatus}. Try GPS capture or a fuller city/state.`);
  }
  throw new Error(`Could not resolve coordinates for "${clean}". Try "City, State" or tap GPS.`);
}

export function buildGoogleMapsPlaceUrl(lat: number, lon: number): string {
  return `https://www.google.com/maps/search/?api=1&query=${lat},${lon}`;
}

export function buildAppleMapsPlaceUrl(lat: number, lon: number, name: string): string {
  return `https://maps.apple.com/?ll=${lat},${lon}&q=${encodeURIComponent(name || 'Destination')}`;
}

export function buildShowVenueSearchQuery(show: Show): string {
  if (Number.isFinite(show.venue_lat) && Number.isFinite(show.venue_lng)) {
    return `${show.venue_lat}, ${show.venue_lng}`;
  }
  const address = (show.venue_address || '').trim();
  const cityState = [show.city, show.state_province, show.country].filter(Boolean).join(', ');
  if (address && cityState && !address.toLowerCase().includes((show.city || '').toLowerCase())) {
    return `${address}, ${cityState}`;
  }
  if (address) return address;
  const venueLabel = (show.venue_name || show.venue || show.name || '').trim();
  return [venueLabel, cityState].filter(Boolean).join(', ');
}

export function formatShowVenueDisplayLabel(show: Show): string {
  const venueLabel = (show.venue_name || show.venue || show.festival_name || show.name || 'Show').trim();
  const cityState = [show.city, show.state_province].filter(Boolean).join(', ');
  return `${show.date} · ${venueLabel}${cityState ? ` (${cityState})` : ''}`;
}

export function getBandScheduledShowsForAmenities(
  shows: Show[],
  activeBandId?: string,
  bandName?: string
): Show[] {
  const eligible = (shows || []).filter((s) => isShowEligibleForBand(s, bandName, activeBandId));
  return [...eligible].sort((a, b) => (a.date || '').localeCompare(b.date || ''));
}

export function pickNextUpcomingShowId(shows: Show[], todayIso?: string): string {
  if (!shows || shows.length === 0) return '';
  const today = todayIso || new Date().toISOString().slice(0, 10);
  const upcoming = shows.find((s) => (s.date || '') >= today && Boolean(buildShowVenueSearchQuery(s)));
  if (upcoming) return upcoming.id;
  const anyWithLocation = shows.find((s) => Boolean(buildShowVenueSearchQuery(s)));
  return anyWithLocation?.id || shows[0].id;
}
