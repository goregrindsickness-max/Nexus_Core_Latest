import React, { useEffect, useRef, useState } from 'react';
import mapboxgl from 'mapbox-gl';
import 'mapbox-gl/dist/mapbox-gl.css';
import { Compass, Loader2, MapPin, Navigation } from 'lucide-react';
import { getResolvedMapboxToken } from './ShowsView';
import { resolveLocationCoordinates } from '../../../lib/geoResolution';
import { useLocalePreferences } from '../../../utils/localePreferences';

export interface RouteWaypoint {
  id: string;
  name: string;
  type?: string;
  distance?: string;
}

export interface RoutePoint {
  lng: number;
  lat: number;
  label: string;
}

export interface RouteTelemetry {
  distanceMiles: number;
  distanceKm: number;
  durationMinutes: number;
  routeSummary: string;
  originLabel: string;
  destinationLabel: string;
  source: 'mapbox' | 'haversine';
  geometry?: GeoJSON.LineString;
  originPoint?: RoutePoint;
  destinationPoint?: RoutePoint;
  waypointPoints?: Array<RoutePoint & { name: string; type?: string }>;
}

const DARK_STYLE_URL = 'mapbox://styles/mapbox/dark-v11';
const geocodeCache = new Map<string, RoutePoint | null>();
const directionsCache = new Map<string, RouteTelemetry>();

function haversineMiles(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const R = 3958.8;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h =
    sinLat * sinLat +
    Math.cos((a.lat * Math.PI) / 180) * Math.cos((b.lat * Math.PI) / 180) * sinLng * sinLng;
  return 2 * R * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

export async function geocodeLocationQuery(
  query: string,
  token: string
): Promise<RoutePoint | null> {
  const cleaned = query.trim();
  if (!cleaned) return null;

  const cacheKey = `${token ? 'mb' : 'local'}:${cleaned.toLowerCase()}`;
  if (geocodeCache.has(cacheKey)) {
    return geocodeCache.get(cacheKey) || null;
  }

  if (token) {
    try {
      const url = `https://api.mapbox.com/geocoding/v5/mapbox.places/${encodeURIComponent(
        cleaned
      )}.json?limit=1&access_token=${encodeURIComponent(token)}`;
      const res = await fetch(url);
      if (res.ok) {
        const data = await res.json();
        const feature = data?.features?.[0];
        if (feature && Array.isArray(feature.center) && feature.center.length >= 2) {
          const pt: RoutePoint = {
            lng: Number(feature.center[0]),
            lat: Number(feature.center[1]),
            label: feature.place_name || cleaned,
          };
          geocodeCache.set(cacheKey, pt);
          return pt;
        }
      }
    } catch {
      // Fallback to local city/state database below
    }
  }

  // Local fallback from curated city/state coordinate database
  const localResolved = resolveLocationCoordinates({ city: cleaned, venueName: cleaned });
  if (localResolved && localResolved.label !== 'Procedural Location') {
    const pt: RoutePoint = {
      lng: localResolved.lng,
      lat: localResolved.lat,
      label: localResolved.label || cleaned,
    };
    geocodeCache.set(cacheKey, pt);
    return pt;
  }

  geocodeCache.set(cacheKey, null);
  return null;
}

export async function computeDrivingRouteTelemetry(params: {
  origin?: string;
  originCoords?: { lat: number; lng: number } | null;
  destination?: string;
  destinationCoords?: { lat: number; lng: number } | null;
  waypoints?: RouteWaypoint[];
}): Promise<RouteTelemetry | null> {
  const { origin, originCoords, destination, destinationCoords, waypoints = [] } = params;
  const destText = (destination || '').trim();
  const originText = (origin || '').trim();

  if (!destText && !destinationCoords) return null;

  const token = getResolvedMapboxToken();

  // Resolve origin
  let originPoint: RoutePoint | null = null;
  if (originText) {
    originPoint = await geocodeLocationQuery(originText, token);
  }
  if (!originPoint && originCoords && Number.isFinite(originCoords.lat) && Number.isFinite(originCoords.lng)) {
    originPoint = {
      lng: originCoords.lng,
      lat: originCoords.lat,
      label: originText || 'Current GPS',
    };
  }

  // Resolve destination
  let destPoint: RoutePoint | null = null;
  if (destinationCoords && Number.isFinite(destinationCoords.lat) && Number.isFinite(destinationCoords.lng)) {
    destPoint = {
      lng: destinationCoords.lng,
      lat: destinationCoords.lat,
      label: destText || 'Selected Venue',
    };
  }
  if (!destPoint && destText) {
    destPoint = await geocodeLocationQuery(destText, token);
  }

  if (!destPoint) return null;

  // If no origin resolved yet, we still return destination point with 0 distance so marker can render
  if (!originPoint) {
    return {
      distanceMiles: 0,
      distanceKm: 0,
      durationMinutes: 0,
      routeSummary: 'Set origin city or enable GPS for route mileage',
      originLabel: originText || 'Origin Needed',
      destinationLabel: destPoint.label,
      source: 'haversine',
      destinationPoint: destPoint,
      waypointPoints: [],
    };
  }

  // Resolve custom waypoints (limit to 6 for Mapbox Directions speed)
  const resolvedWaypoints: Array<RoutePoint & { name: string; type?: string }> = [];
  for (const wp of waypoints.slice(0, 6)) {
    if (!wp?.name?.trim()) continue;
    const pt = await geocodeLocationQuery(wp.name, token);
    if (pt) {
      resolvedWaypoints.push({ ...pt, name: wp.name, type: wp.type });
    }
  }

  const allPoints: RoutePoint[] = [originPoint, ...resolvedWaypoints, destPoint];
  const coordStr = allPoints.map((p) => `${p.lng.toFixed(5)},${p.lat.toFixed(5)}`).join(';');
  const cacheKey = `${token ? 'mb' : 'hv'}:${coordStr}`;
  if (directionsCache.has(cacheKey)) {
    return directionsCache.get(cacheKey)!;
  }

  if (token) {
    try {
      const url = `https://api.mapbox.com/directions/v5/mapbox/driving/${coordStr}?geometries=geojson&overview=full&steps=false&access_token=${encodeURIComponent(
        token
      )}`;
      const res = await fetch(url);
      if (res.ok) {
        const data = await res.json();
        const route = data?.routes?.[0];
        if (route && typeof route.distance === 'number') {
          const rawMiles = route.distance * 0.000621371;
          const distanceMiles = rawMiles < 10 ? Math.round(rawMiles * 10) / 10 : Math.round(rawMiles);
          const distanceKm = Math.round(route.distance / 1000);
          const durationMinutes = Math.max(1, Math.round((route.duration || 0) / 60));
          const legSummaries = Array.isArray(route.legs)
            ? route.legs
                .map((l: any) => (typeof l?.summary === 'string' ? l.summary.trim() : ''))
                .filter(Boolean)
            : [];
          const routeSummary =
            legSummaries.length > 0 ? `via ${legSummaries.join(' → ')}` : 'Direct Highway Route';

          const result: RouteTelemetry = {
            distanceMiles,
            distanceKm,
            durationMinutes,
            routeSummary,
            originLabel: originPoint.label,
            destinationLabel: destPoint.label,
            source: 'mapbox',
            geometry: route.geometry,
            originPoint,
            destinationPoint: destPoint,
            waypointPoints: resolvedWaypoints,
          };
          directionsCache.set(cacheKey, result);
          return result;
        }
      }
    } catch {
      // Fall through to road-factored Haversine fallback
    }
  }

  // Road-factored Haversine fallback across all legs
  let totalStraightMiles = 0;
  for (let i = 0; i < allPoints.length - 1; i++) {
    totalStraightMiles += haversineMiles(allPoints[i], allPoints[i + 1]);
  }
  const roadMiles = Math.round(totalStraightMiles * 1.18);
  const distanceKm = Math.round(roadMiles * 1.60934);
  const durationMinutes = roadMiles > 0 ? Math.max(5, Math.round((roadMiles / 56) * 60)) : 0;

  const fallbackResult: RouteTelemetry = {
    distanceMiles: roadMiles,
    distanceKm,
    durationMinutes,
    routeSummary: 'Estimated Highway Corridor',
    originLabel: originPoint.label,
    destinationLabel: destPoint.label,
    source: 'haversine',
    geometry: {
      type: 'LineString',
      coordinates: allPoints.map((p) => [p.lng, p.lat]),
    },
    originPoint,
    destinationPoint: destPoint,
    waypointPoints: resolvedWaypoints,
  };
  directionsCache.set(cacheKey, fallbackResult);
  return fallbackResult;
}

export function formatDriveDuration(minutes: number): string {
  if (!Number.isFinite(minutes) || minutes <= 0) return '--';
  const hrs = Math.floor(minutes / 60);
  const mins = Math.round(minutes % 60);
  if (hrs <= 0) return `${mins}m`;
  if (mins <= 0) return `${hrs}h`;
  return `${hrs}h ${mins}m`;
}

interface InteractiveRoutePreviewProps {
  origin?: string;
  originCoords?: { lat: number; lng: number } | null;
  destination?: string;
  destinationCoords?: { lat: number; lng: number } | null;
  waypoints?: RouteWaypoint[];
  telemetry?: RouteTelemetry | null;
  isLoadingRoute?: boolean;
  onRouteCalculated?: (metrics: RouteTelemetry | null) => void;
}

export default function InteractiveRoutePreview({
  origin,
  originCoords,
  destination,
  destinationCoords,
  waypoints = [],
  telemetry: externalTelemetry,
  isLoadingRoute = false,
  onRouteCalculated,
}: InteractiveRoutePreviewProps) {
  const { preferences: localePrefs } = useLocalePreferences();
  const isMetric = localePrefs.distanceUnit === 'km';
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<mapboxgl.Map | null>(null);
  const markersRef = useRef<mapboxgl.Marker[]>([]);
  const [internalTelemetry, setInternalTelemetry] = useState<RouteTelemetry | null>(null);
  const [internalLoading, setInternalLoading] = useState(false);
  const [mapReady, setMapReady] = useState(false);
  const [mapError, setMapError] = useState<string | null>(null);

  const hasDestination = Boolean(destination?.trim() || destinationCoords);
  const activeTelemetry = externalTelemetry !== undefined ? externalTelemetry : internalTelemetry;
  const loading = externalTelemetry !== undefined ? isLoadingRoute : internalLoading;
  const mapboxToken = getResolvedMapboxToken();

  // Compute route internally only when parent doesn't supply externalTelemetry
  useEffect(() => {
    if (externalTelemetry !== undefined) return;
    if (!hasDestination) {
      setInternalTelemetry(null);
      onRouteCalculated?.(null);
      return;
    }

    let cancelled = false;
    setInternalLoading(true);
    computeDrivingRouteTelemetry({
      origin,
      originCoords,
      destination,
      destinationCoords,
      waypoints,
    })
      .then((res) => {
        if (cancelled) return;
        setInternalTelemetry(res);
        onRouteCalculated?.(res);
      })
      .finally(() => {
        if (!cancelled) setInternalLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [
    externalTelemetry,
    hasDestination,
    origin,
    originCoords?.lat,
    originCoords?.lng,
    destination,
    destinationCoords?.lat,
    destinationCoords?.lng,
    JSON.stringify(waypoints.map((w) => w.name)),
  ]);

  // Initialize Mapbox GL dark map when destination is active and token is available
  useEffect(() => {
    if (!hasDestination || !mapboxToken || !mapContainerRef.current) return;
    if (mapRef.current) return;

    try {
      mapboxgl.accessToken = mapboxToken;
      const map = new mapboxgl.Map({
        container: mapContainerRef.current,
        style: DARK_STYLE_URL,
        center: [-96.5, 39.5],
        zoom: 3.4,
        attributionControl: false,
      });

      map.addControl(new mapboxgl.NavigationControl({ showCompass: false }), 'top-right');

      map.on('load', () => {
        setMapReady(true);
        map.resize();
      });

      map.on('error', () => {
        // Keep UI graceful if tiles transiently fail
      });

      mapRef.current = map;

      const observer = new ResizeObserver(() => {
        try {
          map.resize();
        } catch {
          // ignore resize after unmount
        }
      });
      observer.observe(mapContainerRef.current);

      return () => {
        observer.disconnect();
        markersRef.current.forEach((m) => m.remove());
        markersRef.current = [];
        map.remove();
        mapRef.current = null;
        setMapReady(false);
      };
    } catch (err: any) {
      setMapError(err?.message || 'Unable to initialize Mapbox renderer');
    }
  }, [hasDestination, mapboxToken]);

  // Draw emerald route polyline & origin/waypoint/destination markers
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;

    // Remove previous markers
    markersRef.current.forEach((m) => m.remove());
    markersRef.current = [];

    const sourceId = 'nexus-driving-route-src';
    const glowLayerId = 'nexus-driving-route-glow';
    const lineLayerId = 'nexus-driving-route-line';

    const routeGeoJson: GeoJSON.FeatureCollection = {
      type: 'FeatureCollection',
      features: activeTelemetry?.geometry
        ? [
            {
              type: 'Feature',
              properties: {},
              geometry: activeTelemetry.geometry,
            },
          ]
        : [],
    };

    const existingSource = map.getSource(sourceId) as mapboxgl.GeoJSONSource | undefined;
    if (existingSource) {
      existingSource.setData(routeGeoJson);
    } else {
      map.addSource(sourceId, { type: 'geojson', data: routeGeoJson });
      map.addLayer({
        id: glowLayerId,
        type: 'line',
        source: sourceId,
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: {
          'line-color': '#10b981',
          'line-width': 8,
          'line-opacity': 0.22,
        },
      });
      map.addLayer({
        id: lineLayerId,
        type: 'line',
        source: sourceId,
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: {
          'line-color': '#10b981',
          'line-width': 3.5,
          'line-opacity': 0.95,
        },
      });
    }

    const bounds = new mapboxgl.LngLatBounds();
    let hasBounds = false;

    const addPin = (
      pt: { lng: number; lat: number },
      bg: string,
      border: string,
      label: string,
      popupTitle: string,
      popupSubtitle: string
    ) => {
      const el = document.createElement('div');
      el.style.width = '24px';
      el.style.height = '24px';
      el.style.borderRadius = '9999px';
      el.style.background = bg;
      el.style.border = `2px solid ${border}`;
      el.style.color = '#000';
      el.style.fontFamily = 'ui-monospace, SFMono-Regular, Menlo, monospace';
      el.style.fontSize = '10px';
      el.style.fontWeight = '900';
      el.style.display = 'flex';
      el.style.alignItems = 'center';
      el.style.justifyContent = 'center';
      el.style.boxShadow = '0 0 12px rgba(0,0,0,0.75)';
      el.textContent = label;

      const popup = new mapboxgl.Popup({ offset: 16, closeButton: false }).setHTML(
        `<div style="background:#09090b;color:#f4f4f5;padding:6px 8px;border:1px solid #27272a;border-radius:6px;font-family:ui-sans-serif,system-ui,sans-serif;font-size:11px;">
          <div style="font-weight:700;color:#10b981;font-size:10px;text-transform:uppercase;letter-spacing:0.06em;">${popupTitle}</div>
          <div style="margin-top:2px;color:#e4e4e7;">${popupSubtitle}</div>
        </div>`
      );

      const marker = new mapboxgl.Marker({ element: el })
        .setLngLat([pt.lng, pt.lat])
        .setPopup(popup)
        .addTo(map);

      markersRef.current.push(marker);
      bounds.extend([pt.lng, pt.lat]);
      hasBounds = true;
    };

    if (activeTelemetry?.originPoint) {
      addPin(
        activeTelemetry.originPoint,
        '#f4f4f5',
        '#18181b',
        'A',
        'Origin',
        activeTelemetry.originPoint.label
      );
    }

    if (activeTelemetry?.waypointPoints?.length) {
      activeTelemetry.waypointPoints.forEach((wp, idx) => {
        addPin(
          wp,
          '#f59e0b',
          '#18181b',
          String(idx + 1),
          wp.type || 'Waypoint',
          wp.name
        );
      });
    }

    if (activeTelemetry?.destinationPoint) {
      addPin(
        activeTelemetry.destinationPoint,
        '#10b981',
        '#022c22',
        'B',
        'Destination',
        activeTelemetry.destinationPoint.label
      );
    }

    if (activeTelemetry?.geometry?.coordinates?.length) {
      for (const coord of activeTelemetry.geometry.coordinates) {
        if (Array.isArray(coord) && coord.length >= 2) {
          bounds.extend([coord[0], coord[1]]);
          hasBounds = true;
        }
      }
    }

    if (hasBounds) {
      try {
        map.fitBounds(bounds, { padding: 48, maxZoom: 12, duration: 450 });
      } catch {
        // ignore if bounds degenerate
      }
    }
  }, [mapReady, activeTelemetry]);

  // Clean compact dark standby state when no destination or upcoming show is active
  if (!hasDestination) {
    return (
      <div className="bg-zinc-950/90 border border-dashed border-zinc-800 rounded-xl px-4 py-6 flex flex-col items-center justify-center text-center gap-2">
        <div className="w-9 h-9 rounded-lg bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center">
          <Compass className="w-4 h-4 text-emerald-400" />
        </div>
        <p className="text-xs font-mono font-bold text-zinc-200 uppercase tracking-wider">
          Route Preview Standby
        </p>
        <p className="text-[11px] font-sans text-zinc-500 max-w-sm leading-relaxed">
          Select an upcoming show or enter a destination above to preview route &amp; drive time.
        </p>
      </div>
    );
  }

  return (
    <div className="bg-zinc-950 border border-zinc-800/90 rounded-xl overflow-hidden flex flex-col">
      <div className="h-64 relative w-full bg-[#07080b]">
        {mapboxToken && !mapError ? (
          <div ref={mapContainerRef} className="w-full h-full" />
        ) : (
          <div className="w-full h-full flex flex-col items-center justify-center p-4 text-center gap-2 bg-zinc-950">
            <Navigation className="w-5 h-5 text-emerald-400" />
            <p className="text-xs font-mono font-bold text-zinc-200 uppercase tracking-wider">
              {activeTelemetry
                ? `${activeTelemetry.originLabel} → ${activeTelemetry.destinationLabel}`
                : 'Route Telemetry Active'}
            </p>
            <p className="text-[11px] text-zinc-500 font-sans max-w-xs">
              Map tiles unavailable in this environment; live route distance and external turn-by-turn navigation remain ready.
            </p>
          </div>
        )}

        {loading && (
          <div className="absolute inset-0 bg-black/65 flex items-center justify-center gap-2 backdrop-blur-[2px] z-10 pointer-events-none">
            <Loader2 className="w-4 h-4 text-emerald-400 animate-spin" />
            <span className="text-emerald-400 font-mono text-[11px] uppercase tracking-wider font-bold">
              Calculating Route...
            </span>
          </div>
        )}

        {/* Legend Pill */}
        {activeTelemetry && (
          <div className="absolute bottom-2.5 left-2.5 z-10 flex items-center gap-2.5 bg-black/80 border border-zinc-800/90 rounded-lg px-2.5 py-1 text-[9px] font-mono text-zinc-300 backdrop-blur-sm">
            <span className="flex items-center gap-1">
              <span className="w-2 h-2 rounded-full bg-zinc-100 inline-block" />
              Origin
            </span>
            {activeTelemetry.waypointPoints && activeTelemetry.waypointPoints.length > 0 && (
              <span className="flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-amber-400 inline-block" />
                Stops ({activeTelemetry.waypointPoints.length})
              </span>
            )}
            <span className="flex items-center gap-1">
              <span className="w-2 h-2 rounded-full bg-emerald-400 inline-block" />
              Venue
            </span>
          </div>
        )}
      </div>

      {/* Map Telemetry Bar */}
      <div className="bg-black/80 border-t border-zinc-900 px-3.5 py-2.5 flex flex-wrap gap-x-5 gap-y-2 items-center justify-between">
        <div className="flex items-center gap-4">
          <div className="flex flex-col">
            <span className="text-[9px] font-mono text-zinc-500 uppercase tracking-widest font-bold">
              Distance
            </span>
            <span className="text-zinc-100 font-mono text-xs font-bold tabular-nums">
              {activeTelemetry && activeTelemetry.distanceMiles > 0
                ? isMetric
                  ? `${activeTelemetry.distanceKm} km · ${activeTelemetry.distanceMiles} mi`
                  : `${activeTelemetry.distanceMiles} mi · ${activeTelemetry.distanceKm} km`
                : '--'}
            </span>
          </div>
          <div className="flex flex-col">
            <span className="text-[9px] font-mono text-zinc-500 uppercase tracking-widest font-bold">
              Drive Time
            </span>
            <span className="text-emerald-400 font-mono text-xs font-bold tabular-nums">
              {activeTelemetry && activeTelemetry.durationMinutes > 0
                ? formatDriveDuration(activeTelemetry.durationMinutes)
                : '--'}
            </span>
          </div>
        </div>
        <div className="flex items-center gap-1.5 min-w-0 max-w-full sm:max-w-[55%]">
          <MapPin className="w-3.5 h-3.5 text-emerald-500/80 shrink-0" />
          <span className="text-[10px] font-mono text-zinc-400 truncate">
            {activeTelemetry?.routeSummary || 'Mapbox Driving Corridor'}
          </span>
        </div>
      </div>
    </div>
  );
}
