import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import mapboxgl from 'mapbox-gl';
import 'mapbox-gl/dist/mapbox-gl.css';
import {
  MapPin,
  Plus,
  Trash2,
  Calendar,
  Users,
  Compass,
  RefreshCw,
  Search,
  Eye,
  EyeOff,
  Navigation,
  Copy,
  KeyRound,
  X,
  Phone,
  UserCheck,
  Radio,
  Info,
} from 'lucide-react';
import { Band, Show, UserProfile } from '../../../types';
import {
  tourPackageManager,
  TourPackageRecord,
  TourPackageBand,
  TourPackageStop,
  TourPackageStatus,
  deriveLineupBandIds,
} from '../../../lib/tourPackageManager';
import {
  useLocalePreferences,
  formatDistanceWithUnit,
} from '../../../utils/localePreferences';
import {
  getResolvedMapboxToken,
  TOUR_LAYER_PALETTE,
  findTourStopGeoLocation,
} from '../Band/ShowsView';
import UsMapOutlineBackground from '../Band/UsMapOutlineBackground';
import { searchBlackBookVenues, VenueResult } from '../../../services/venueSearchService';
import { communityBandManager, isCommunityBandRecord } from '../../../lib/communityBands';
import { resolveLocationCoordinates } from '../../../lib/geoResolution';

export type PromoterRoutingMode = 'single' | 'packages';

interface PromoterTourPackagesViewProps {
  userProfile: UserProfile;
  bands: Band[];
  shows: Show[];
  mode: PromoterRoutingMode;
  onModeChange: (next: PromoterRoutingMode) => void;
  triggerNotification?: (msg: string) => void;
  addLog?: (msg: string) => void;
}

const MAPBOX_STYLE = 'mapbox://styles/mapbox/dark-v11';

function haversineMiles(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const R = 3958.8;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

const STOP_STATUS_META: Record<
  TourPackageStop['status'],
  { label: string; cls: string }
> = {
  pending: {
    label: 'VENUE HOLD',
    cls: 'bg-amber-500/15 text-amber-300 border-amber-500/40',
  },
  advancing: {
    label: 'ADVANCING',
    cls: 'bg-cyan-500/15 text-cyan-300 border-cyan-500/40',
  },
  confirmed: {
    label: 'CONFIRMED',
    cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40',
  },
  settled: {
    label: 'SETTLED',
    cls: 'bg-purple-500/15 text-purple-300 border-purple-500/40',
  },
};

const TOUR_STATUS_META: Record<
  TourPackageStatus,
  { label: string; cls: string }
> = {
  ACTIVE: {
    label: 'ACTIVE',
    cls: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/50',
  },
  CANCELED: {
    label: 'CANCELED',
    cls: 'bg-rose-500/20 text-rose-300 border-rose-500/50',
  },
  ARCHIVED: {
    label: 'ARCHIVED',
    cls: 'bg-zinc-800 text-zinc-400 border-zinc-700',
  },
};

export const PromoterTourPackagesView: React.FC<PromoterTourPackagesViewProps> = ({
  userProfile,
  bands,
  shows,
  mode,
  onModeChange,
  triggerNotification,
  addLog,
}) => {
  const { prefs: localePrefs } = useLocalePreferences();
  const activePromoterId = useMemo(
    () =>
      (userProfile as any)?.promoter_metadata?.promoter_id ||
      (userProfile as any)?.promoter_id ||
      (userProfile as any)?.registered_promoter_id ||
      userProfile?.id ||
      '',
    [userProfile]
  );
  const activePromoterIds = useMemo(
    () =>
      new Set(
        [
          activePromoterId,
          (userProfile as any)?.promoter_metadata?.promoter_id,
          (userProfile as any)?.promoter_id,
          (userProfile as any)?.registered_promoter_id,
          userProfile?.id,
        ]
          .filter(Boolean)
          .map((id) => String(id).trim())
      ),
    [activePromoterId, userProfile]
  );
  const promoterDisplayName = useMemo(
    () =>
      userProfile?.promoter_metadata?.business_name ||
      (userProfile as any)?.promoter_agency ||
      (userProfile as any)?.promoter_brand ||
      (userProfile as any)?.promoter_name ||
      userProfile?.full_name ||
      'Promoter HQ',
    [userProfile]
  );

  // Known community band IDs & names (never auto-treated as promoter-owned unless explicitly tagged with this promoter_id)
  const { communityBandIdSet, communityBandNameSet } = useMemo(() => {
    const idSet = new Set<string>();
    const nameSet = new Set<string>();
    const commList = communityBandManager.getAll();
    commList.forEach((cb: any) => {
      if (cb?.id) idSet.add(String(cb.id).trim());
      if (cb?.name) nameSet.add(String(cb.name).trim().toLowerCase());
    });
    (bands || []).forEach((b: any) => {
      if (isCommunityBandRecord(b)) {
        if (b?.id) idSet.add(String(b.id).trim());
        if (b?.name) nameSet.add(String(b.name).trim().toLowerCase());
      }
    });
    return { communityBandIdSet: idSet, communityBandNameSet: nameSet };
  }, [bands]);

  // Visibility & Sync State
  const [showInactiveTours, setShowInactiveTours] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [toursVersion, setToursVersion] = useState(0);

  // Strict Promoter Ownership Filter: ONLY packages explicitly organized/operated by this promoter
  const promoterTours = useMemo(() => {
    return tourPackageManager.getToursForPromoter({
      promoterId: activePromoterId,
      promoterIds: Array.from(activePromoterIds),
      userId: userProfile?.id,
      includeInactive: showInactiveTours,
    });
  }, [activePromoterId, activePromoterIds, userProfile?.id, showInactiveTours, toursVersion]);

  // Also count hidden canceled/archived tours so the promoter knows they exist
  const hiddenInactiveCount = useMemo(() => {
    const allOwned = tourPackageManager.getToursForPromoter({
      promoterId: activePromoterId,
      promoterIds: Array.from(activePromoterIds),
      userId: userProfile?.id,
      includeInactive: true,
    });
    return allOwned.filter(t => t.status === 'CANCELED' || t.status === 'ARCHIVED').length;
  }, [activePromoterId, activePromoterIds, userProfile?.id, toursVersion]);

  const [selectedTourId, setSelectedTourId] = useState<string>(() => promoterTours[0]?.id || '');

  useEffect(() => {
    if (!selectedTourId || !promoterTours.some(t => t.id === selectedTourId)) {
      setSelectedTourId(promoterTours[0]?.id || '');
    }
  }, [promoterTours, selectedTourId]);

  const selectedTour = useMemo(
    () => promoterTours.find(t => t.id === selectedTourId) || null,
    [promoterTours, selectedTourId]
  );

  // Sync tourPackageManager scope to active user/promoter
  useEffect(() => {
    tourPackageManager.setScopeUser(userProfile?.id);
  }, [userProfile?.id]);

  // Subscribe to shared tourPackageManager updates & initial cloud sync
  useEffect(() => {
    const bump = () => setToursVersion(v => v + 1);
    window.addEventListener('tour_manager_packages_updated', bump);
    window.addEventListener('tour_manager_package_saved', bump);
    tourPackageManager.pullFromCloud().then(bump).catch(() => {});
    const unsubPromoterTours = tourPackageManager.subscribeToPromoterToursRealtime(
      activePromoterId || userProfile?.id,
      bump
    );
    return () => {
      window.removeEventListener('tour_manager_packages_updated', bump);
      window.removeEventListener('tour_manager_package_saved', bump);
      unsubPromoterTours();
    };
  }, [activePromoterId, userProfile?.id]);

  // Subscribe to active tour realtime updates (staged_tours_${tourId})
  useEffect(() => {
    if (!selectedTourId) return;
    const bump = () => setToursVersion(v => v + 1);
    return tourPackageManager.subscribeToTourRealtime(selectedTourId, bump);
  }, [selectedTourId]);

  // Promoter-owned single shows for the SINGLE SHOWS map mode (strictly excludes community band shows)
  const promoterSingleShows = useMemo(() => {
    const promoterNameLower = promoterDisplayName.trim().toLowerCase();
    return (shows || []).filter((s: any) => {
      if (!s) return false;
      if (
        s.is_community_submitted === true ||
        s.is_community_flyer === true ||
        s.is_community === true ||
        s.source === 'community' ||
        s.source === 'events_directory'
      ) {
        return false;
      }
      const statusLower = String(s.status || '').toLowerCase();
      if (statusLower === 'archived' || statusLower === 'deleted' || statusLower === 'canceled') {
        return false;
      }
      if (
        typeof s.id === 'string' &&
        (s.id.startsWith('sh_comm_') || s.id.startsWith('evt_') || s.id.includes('df000'))
      ) {
        return false;
      }
      if (s.band_id && (s.band_id === 'community_hub' || String(s.band_id).startsWith('community'))) {
        return false;
      }

      // Require explicit promoter ownership (`promoter_id` matching this promoter)
      const rawPromoterId = String(s.promoter_id || '').trim();
      const hasMatchingPromoterId = Boolean(rawPromoterId && activePromoterIds.has(rawPromoterId));
      const rawPromoterName = String(s.promoter_name || s.organizer_promoter_name || '').trim().toLowerCase();
      const hasMatchingPromoterName = Boolean(
        rawPromoterName && promoterNameLower && rawPromoterName === promoterNameLower
      );

      // Explicitly block community-band shows that don't belong to this promoter
      const showBandId = String(s.band_id || '').trim();
      const showHeadlinerLower = String(s.headliner || s.band_name || '').trim().toLowerCase();
      const belongsToCommunityBand =
        (showBandId && communityBandIdSet.has(showBandId)) ||
        (showHeadlinerLower && communityBandNameSet.has(showHeadlinerLower));
      if (belongsToCommunityBand && !hasMatchingPromoterId && !hasMatchingPromoterName) {
        return false;
      }

      return hasMatchingPromoterId || (rawPromoterId === 'promoter-direct' && hasMatchingPromoterName);
    });
  }, [shows, activePromoterIds, promoterDisplayName, communityBandIdSet, communityBandNameSet]);

  // Mapbox state
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<mapboxgl.Map | null>(null);
  const markersRef = useRef<mapboxgl.Marker[]>([]);
  const renderedRouteLayerIdsRef = useRef<string[]>([]);
  const [activeMapboxToken, setActiveMapboxToken] = useState<string>(getResolvedMapboxToken);
  const [mapError, setMapError] = useState(false);
  const [isMapLoaded, setIsMapLoaded] = useState(false);
  const [showTokenConfig, setShowTokenConfig] = useState(false);
  const [showMapLegend, setShowMapLegend] = useState(false);
  const [tokenDraft, setTokenDraft] = useState('');
  const [selectedMapStop, setSelectedMapStop] = useState<{
    tourTitle: string;
    tourStatus?: TourPackageStatus;
    stop: TourPackageStop;
    colorHex: string;
  } | null>(null);

  // Initialize Mapbox GL
  useEffect(() => {
    if (!activeMapboxToken || !mapContainerRef.current || mapError) return;
    if (typeof mapboxgl.supported === 'function' && !mapboxgl.supported()) {
      setMapError(true);
      return;
    }

    let map: mapboxgl.Map | null = null;
    try {
      mapboxgl.accessToken = activeMapboxToken;
      map = new mapboxgl.Map({
        container: mapContainerRef.current,
        style: MAPBOX_STYLE,
        center: [-96.5, 38.5],
        zoom: 3.3,
        attributionControl: false,
      });

      map.addControl(new mapboxgl.NavigationControl({ showCompass: false }), 'top-right');

      map.on('load', () => {
        setIsMapLoaded(true);
      });

      map.on('error', (e: any) => {
        const msg = String(e?.error?.message || '');
        if (msg.toLowerCase().includes('unauthorized') || msg.toLowerCase().includes('token')) {
          setMapError(true);
        }
      });

      mapRef.current = map;
    } catch {
      setMapError(true);
    }

    return () => {
      markersRef.current.forEach(m => m.remove());
      markersRef.current = [];
      renderedRouteLayerIdsRef.current = [];
      setIsMapLoaded(false);
      if (map) {
        try {
          map.remove();
        } catch {}
      }
      mapRef.current = null;
    };
  }, [activeMapboxToken, mapError]);

  // Render Mapbox pins + routing legs for SINGLE SHOWS vs TOUR PACKAGES
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !isMapLoaded) return;

    // Clear previous markers
    markersRef.current.forEach(m => m.remove());
    markersRef.current = [];

    // Clear previous route layers/sources
    const clearOldLayers = () => {
      for (const layerId of renderedRouteLayerIdsRef.current) {
        try {
          if (map.getLayer(layerId)) map.removeLayer(layerId);
          if (map.getSource(layerId)) map.removeSource(layerId);
        } catch {}
      }
      renderedRouteLayerIdsRef.current = [];
    };

    const drawLayers = () => {
      clearOldLayers();
      const bounds = new mapboxgl.LngLatBounds();
      let pointsAdded = 0;

      if (mode === 'single') {
        const singleCoords: [number, number][] = [];
        const sortedSingle = [...promoterSingleShows].sort(
          (a, b) => new Date(a.date || 0).getTime() - new Date(b.date || 0).getTime()
        );

        sortedSingle.forEach((show, idx) => {
          const geo = resolveLocationCoordinates({
            city: show.city,
            state: (show as any).state_province || (show as any).state,
            venueName: show.venue || show.name,
            venueLat: (show as any).venue_lat,
            venueLng: (show as any).venue_lng,
            fallbackKey: `${show.city || ''} ${show.name || show.id}`,
            stopIndex: idx,
          });
          singleCoords.push([geo.lng, geo.lat]);
          bounds.extend([geo.lng, geo.lat]);
          pointsAdded++;

          const el = document.createElement('div');
          el.className = 'group cursor-pointer relative';
          el.style.width = '14px';
          el.style.height = '14px';
          el.style.borderRadius = '50%';
          el.style.backgroundColor = '#ccff00';
          el.style.border = '2px solid #000000';
          el.style.boxShadow = '0 0 12px rgba(204,255,0,0.7)';

          const tooltip = document.createElement('div');
          tooltip.className =
            'absolute bottom-5 left-1/2 -translate-x-1/2 bg-black/95 text-[9.5px] font-mono text-white px-2 py-1 rounded border border-lime-400/50 whitespace-nowrap opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none z-50';
          tooltip.textContent = `${show.venue || show.name || 'Show'} • ${show.city || ''} (${show.date || 'TBD'})`;
          el.appendChild(tooltip);

          const marker = new mapboxgl.Marker({ element: el, anchor: 'center' })
            .setLngLat([geo.lng, geo.lat])
            .addTo(map);
          markersRef.current.push(marker);
        });

        if (singleCoords.length >= 2) {
          const id = 'promoter-single-shows-route';
          try {
            map.addSource(id, {
              type: 'geojson',
              data: {
                type: 'Feature',
                properties: {},
                geometry: { type: 'LineString', coordinates: singleCoords },
              },
            });
            map.addLayer({
              id,
              type: 'line',
              source: id,
              layout: { 'line-join': 'round', 'line-cap': 'round' },
              paint: {
                'line-color': '#ccff00',
                'line-width': 2.5,
                'line-opacity': 0.75,
                'line-dasharray': [2, 2],
              },
            });
            renderedRouteLayerIdsRef.current.push(id);
          } catch {}
        }
      } else {
        // TOUR PACKAGES mode: render promoter's visible packages
        promoterTours.forEach((tour, tourIdx) => {
          const isSelected = tour.id === selectedTourId;
          const color = TOUR_LAYER_PALETTE[tourIdx % TOUR_LAYER_PALETTE.length];
          const isInactive = tour.status === 'CANCELED' || tour.status === 'ARCHIVED';
          const sortedStops = [...(tour.stops || [])].sort(
            (a, b) => new Date(a.date || 0).getTime() - new Date(b.date || 0).getTime()
          );

          const coords: [number, number][] = [];
          sortedStops.forEach((stop, stopIdx) => {
            const geo = findTourStopGeoLocation(stop, stopIdx);
            coords.push([geo.lng, geo.lat]);
            bounds.extend([geo.lng, geo.lat]);
            pointsAdded++;

            const el = document.createElement('div');
            el.className = 'group cursor-pointer relative flex items-center justify-center';
            el.style.width = isSelected ? '22px' : '16px';
            el.style.height = isSelected ? '22px' : '16px';
            el.style.borderRadius = '50%';
            el.style.backgroundColor = isInactive ? '#52525b' : color.hex;
            el.style.border = isSelected ? '2.5px solid #ffffff' : '2px solid #090b0e';
            el.style.boxShadow = isInactive
              ? 'none'
              : `0 0 ${isSelected ? '16px' : '10px'} ${color.hex}`;
            el.style.color = '#000000';
            el.style.fontSize = '9px';
            el.style.fontWeight = '900';
            el.style.fontFamily = 'monospace';
            el.textContent = String(stopIdx + 1);

            const tooltip = document.createElement('div');
            tooltip.className =
              'absolute bottom-7 left-1/2 -translate-x-1/2 bg-black/95 text-[9.5px] font-mono text-white px-2.5 py-1 rounded border border-zinc-700 whitespace-nowrap opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none z-50 shadow-2xl';
            tooltip.textContent = `[${tour.title}] #${stopIdx + 1} ${stop.venueName} • ${stop.city}${stop.state ? `, ${stop.state}` : ''} ($${(stop.grossDeal || 0).toLocaleString()})`;
            el.appendChild(tooltip);

            el.addEventListener('click', ev => {
              ev.stopPropagation();
              setSelectedTourId(tour.id);
              setSelectedMapStop({
                tourTitle: tour.title,
                tourStatus: tour.status,
                stop,
                colorHex: isInactive ? '#71717a' : color.hex,
              });
            });

            const marker = new mapboxgl.Marker({ element: el, anchor: 'center' })
              .setLngLat([geo.lng, geo.lat])
              .addTo(map);
            markersRef.current.push(marker);
          });

          if (coords.length >= 2) {
            const id = `promoter-tour-leg-${tour.id}`;
            try {
              map.addSource(id, {
                type: 'geojson',
                data: {
                  type: 'Feature',
                  properties: {},
                  geometry: { type: 'LineString', coordinates: coords },
                },
              });
              map.addLayer({
                id,
                type: 'line',
                source: id,
                layout: { 'line-join': 'round', 'line-cap': 'round' },
                paint: {
                  'line-color': isInactive ? '#71717a' : color.hex,
                  'line-width': isSelected ? 3.5 : 2,
                  'line-opacity': isInactive ? 0.4 : isSelected ? 0.95 : 0.55,
                  'line-dasharray': isInactive ? [1, 2] : [2, 1.5],
                },
              });
              renderedRouteLayerIdsRef.current.push(id);
            } catch {}
          }
        });
      }

      if (pointsAdded >= 2) {
        try {
          map.fitBounds(bounds, { padding: 48, maxZoom: 6.5, duration: 600 });
        } catch {}
      } else if (pointsAdded === 1) {
        const c = bounds.getCenter();
        try {
          map.flyTo({ center: [c.lng, c.lat], zoom: 5.5, duration: 600 });
        } catch {}
      }
    };

    if (map.isStyleLoaded()) {
      drawLayers();
    } else {
      map.once('style.load', drawLayers);
    }
  }, [isMapLoaded, mode, promoterTours, selectedTourId, promoterSingleShows]);

  const flyToStop = useCallback((stop: TourPackageStop, idx: number) => {
    const map = mapRef.current;
    if (!map) return;
    const geo = findTourStopGeoLocation(stop, idx);
    try {
      map.flyTo({ center: [geo.lng, geo.lat], zoom: 7.5, duration: 750 });
    } catch {}
  }, []);

  // Create New Tour Package Form State
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newHeadlinerQuery, setNewHeadlinerQuery] = useState('');
  const [newHeadlinerBandId, setNewHeadlinerBandId] = useState<string | undefined>(undefined);
  const [newStatus, setNewStatus] = useState<TourPackageStatus>('ACTIVE');
  const [newTmId, setNewTmId] = useState('');
  const [newTmName, setNewTmName] = useState('');

  // Lineup Band Picker State (for selected tour)
  const [bandSearchQuery, setBandSearchQuery] = useState('');
  const [newBandRole, setNewBandRole] = useState<TourPackageBand['role']>('direct_support');
  const [newBandSetMins, setNewBandSetMins] = useState(40);
  const [newBandGuarantee, setNewBandGuarantee] = useState(1000);

  // Stop Creator State (for selected tour)
  const [isAddStopOpen, setIsAddStopOpen] = useState(false);
  const [stopDate, setStopDate] = useState(() => new Date().toISOString().split('T')[0]);
  const [stopVenueName, setStopVenueName] = useState('');
  const [stopCity, setStopCity] = useState('');
  const [stopState, setStopState] = useState('');
  const [stopStatus, setStopStatus] = useState<TourPackageStop['status']>('pending');
  const [stopGuarantee, setStopGuarantee] = useState(2500);
  const [stopLoadIn, setStopLoadIn] = useState('15:00');
  const [stopDoors, setStopDoors] = useState('19:00');
  const [stopSetTime, setStopSetTime] = useState('20:00');
  const [stopCurfew, setStopCurfew] = useState('23:30');
  const [stopContactName, setStopContactName] = useState('');
  const [stopContactPhone, setStopContactPhone] = useState('');
  const [stopContactEmail, setStopContactEmail] = useState('');
  const [stopLat, setStopLat] = useState<number | undefined>(undefined);
  const [stopLng, setStopLng] = useState<number | undefined>(undefined);
  const [venueSuggestions, setVenueSuggestions] = useState<VenueResult[]>([]);

  // Hired TM inline editor
  const [tmIdDraft, setTmIdDraft] = useState('');
  const [tmNameDraft, setTmNameDraft] = useState('');
  useEffect(() => {
    setTmIdDraft(selectedTour?.tour_manager_id || '');
    setTmNameDraft(selectedTour?.tour_manager_name || '');
  }, [selectedTour?.id, selectedTour?.tour_manager_id, selectedTour?.tour_manager_name]);

  // Combined searchable Nexus Core bands catalog
  const searchableBands = useMemo(() => {
    const byKey = new Map<string, { id?: string; name: string; city?: string; isNexusBand: boolean }>();
    for (const b of bands || []) {
      if (!b?.name) continue;
      byKey.set(b.name.toLowerCase(), {
        id: b.id,
        name: b.name,
        city: (b as any).city || (b as any).hometown || '',
        isNexusBand: true,
      });
    }
    try {
      for (const cb of communityBandManager.getAll() || []) {
        if (!cb?.name) continue;
        const key = cb.name.toLowerCase();
        if (!byKey.has(key)) {
          byKey.set(key, {
            id: cb.id,
            name: cb.name,
            city: cb.city || '',
            isNexusBand: true,
          });
        }
      }
    } catch {}
    return Array.from(byKey.values());
  }, [bands]);

  const filteredHeadlinerSuggestions = useMemo(() => {
    const q = newHeadlinerQuery.trim().toLowerCase();
    if (!q) return searchableBands.slice(0, 6);
    return searchableBands.filter(b => b.name.toLowerCase().includes(q)).slice(0, 6);
  }, [searchableBands, newHeadlinerQuery]);

  const filteredLineupSuggestions = useMemo(() => {
    const q = bandSearchQuery.trim().toLowerCase();
    if (!q) return [];
    return searchableBands.filter(b => b.name.toLowerCase().includes(q)).slice(0, 6);
  }, [searchableBands, bandSearchQuery]);

  // Venue autocomplete for stop builder
  useEffect(() => {
    const q = stopVenueName.trim();
    if (q.length < 2) {
      setVenueSuggestions([]);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const results = await searchBlackBookVenues(q);
        if (!cancelled) setVenueSuggestions((results || []).slice(0, 5));
      } catch {
        if (!cancelled) setVenueSuggestions([]);
      }
    }, 220);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [stopVenueName]);

  const commitTourUpdate = async (updated: TourPackageRecord, message?: string) => {
    const normalized: TourPackageRecord = {
      ...updated,
      organizer_promoter_id: updated.organizer_promoter_id || activePromoterId,
      organizerPromoterName: updated.organizerPromoterName || promoterDisplayName,
      creator_id: updated.creator_id || userProfile?.id,
      lineup_band_ids: deriveLineupBandIds(updated.bands, updated.lineup_band_ids),
    };
    await tourPackageManager.saveTour(normalized, true);
    setToursVersion(v => v + 1);
    if (message) {
      triggerNotification?.(message);
      addLog?.(message);
    }
  };

  const handleCreateTourPackage = (e: React.FormEvent) => {
    e.preventDefault();
    const title = newTitle.trim();
    const headliner = newHeadlinerQuery.trim();
    if (!title || !headliner) {
      triggerNotification?.('Enter both a tour package name and headliner band.');
      return;
    }

    const matchedBand =
      searchableBands.find(b => b.id && b.id === newHeadlinerBandId) ||
      searchableBands.find(b => b.name.toLowerCase() === headliner.toLowerCase());

    const headlinerEntry: TourPackageBand = {
      id: `pkg-b-${Date.now()}-1`,
      bandId: matchedBand?.id,
      name: matchedBand?.name || headliner,
      role: 'headliner',
      setMinutes: 60,
      guarantee: 2500,
      guaranteeType: 'fixed',
      contactName: 'Tour Manager',
      contactPhone: '',
      contactEmail: '',
      sharedGearNotes: 'Headliner backline package.',
      membersCount: 4,
      avatarColor: 'from-lime-500 to-emerald-950',
      city: matchedBand?.city || '',
    };

    const created = tourPackageManager.createNewTour(title, headlinerEntry.name, {
      organizerPromoterId: activePromoterId,
      organizerPromoterName: promoterDisplayName,
      creatorId: userProfile?.id,
      tourManagerId: newTmId.trim() || undefined,
      tourManagerName: newTmName.trim() || undefined,
      status: newStatus,
      bands: [headlinerEntry],
      lineupBandIds: matchedBand?.id ? [matchedBand.id] : [],
      stops: [],
      publicationStatus: 'confirmed_routing',
    });

    setToursVersion(v => v + 1);
    setSelectedTourId(created.id);
    setNewTitle('');
    setNewHeadlinerQuery('');
    setNewHeadlinerBandId(undefined);
    setNewStatus('ACTIVE');
    setNewTmId('');
    setNewTmName('');
    setIsCreateOpen(false);
    triggerNotification?.(
      `Created tour package "${created.title}"${matchedBand?.id ? ` — synced to ${headlinerEntry.name}'s Band Workspace` : ''}.`
    );
    addLog?.(`Promoter Routing: Created tour package "${created.title}".`);
  };

  const handleSetTourStatus = async (status: TourPackageStatus) => {
    if (!selectedTour) return;
    await commitTourUpdate(
      { ...selectedTour, status },
      `"${selectedTour.title}" marked ${status}${status !== 'ACTIVE' ? ' (hidden from active map layers)' : ' (live on map)'}.`
    );
  };

  const handleAddLineupBand = async (bandOption?: { id?: string; name: string; city?: string }) => {
    if (!selectedTour) return;
    const name = (bandOption?.name || bandSearchQuery).trim();
    if (!name) return;

    const matched =
      bandOption ||
      searchableBands.find(b => b.name.toLowerCase() === name.toLowerCase());

    const alreadyInLineup = selectedTour.bands.some(
      b =>
        (matched?.id && (b.bandId === matched.id || b.id === matched.id)) ||
        b.name.toLowerCase() === name.toLowerCase()
    );
    if (alreadyInLineup) {
      triggerNotification?.(`${name} is already on this tour package lineup.`);
      return;
    }

    const newBand: TourPackageBand = {
      id: `pkg-b-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      bandId: matched?.id,
      name: matched?.name || name,
      role: newBandRole,
      setMinutes: Number(newBandSetMins) || 40,
      guarantee: Number(newBandGuarantee) || 0,
      guaranteeType: 'fixed',
      contactName: 'Band Rep',
      contactPhone: '',
      contactEmail: '',
      sharedGearNotes: '',
      membersCount: 4,
      avatarColor:
        newBandRole === 'headliner'
          ? 'from-amber-500 to-yellow-950'
          : 'from-cyan-500 to-blue-950',
      city: matched?.city || '',
    };

    const nextBands =
      newBandRole === 'headliner'
        ? [
            newBand,
            ...selectedTour.bands.map(b =>
              b.role === 'headliner' ? { ...b, role: 'direct_support' as const } : b
            ),
          ]
        : [...selectedTour.bands, newBand];

    await commitTourUpdate(
      {
        ...selectedTour,
        headlinerClientName:
          newBandRole === 'headliner' ? newBand.name : selectedTour.headlinerClientName,
        bands: nextBands,
        lineup_band_ids: deriveLineupBandIds(nextBands, selectedTour.lineup_band_ids),
      },
      `Added ${newBand.name} to "${selectedTour.title}" — live synced to Band Tour Manager.`
    );
    setBandSearchQuery('');
  };

  const handleRemoveLineupBand = async (bandRowId: string) => {
    if (!selectedTour) return;
    const nextBands = selectedTour.bands.filter(b => b.id !== bandRowId);
    await commitTourUpdate(
      {
        ...selectedTour,
        bands: nextBands,
        lineup_band_ids: deriveLineupBandIds(nextBands),
      },
      'Updated tour lineup & synced.'
    );
  };

  const handleSaveTourManagerAssignment = async () => {
    if (!selectedTour) return;
    await commitTourUpdate(
      {
        ...selectedTour,
        tour_manager_id: tmIdDraft.trim() || undefined,
        tour_manager_name: tmNameDraft.trim() || undefined,
      },
      tmIdDraft.trim()
        ? `Assigned Tour Manager (${tmNameDraft.trim() || tmIdDraft.trim()}) to "${selectedTour.title}".`
        : `Cleared Tour Manager assignment on "${selectedTour.title}".`
    );
  };

  const handleAddStop = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTour) return;
    if (!stopVenueName.trim() || !stopCity.trim()) {
      triggerNotification?.('Enter at least a venue name and city for this stop.');
      return;
    }

    const nextStop: TourPackageStop = {
      id: `pkg-stop-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      date: stopDate || new Date().toISOString().split('T')[0],
      venueName: stopVenueName.trim(),
      city: stopCity.trim(),
      state: stopState.trim().toUpperCase(),
      status: stopStatus,
      loadInTime: stopLoadIn || '15:00',
      soundcheckTime: '17:00',
      doorsTime: stopDoors || '19:00',
      showStartTime: stopSetTime || '20:00',
      curfewTime: stopCurfew || '23:30',
      venueContactName: stopContactName.trim(),
      venueContactPhone: stopContactPhone.trim(),
      venueContactEmail: stopContactEmail.trim(),
      grossDeal: Number(stopGuarantee) || 0,
      merchCutVenuePct: 10,
      parkingNotes: '',
      hospitalityNotes: '',
      advancingDone: stopStatus === 'confirmed' || stopStatus === 'settled',
      venue_lat: stopLat,
      venue_lng: stopLng,
    };

    const nextStops = [...selectedTour.stops, nextStop].sort(
      (a, b) => new Date(a.date || 0).getTime() - new Date(b.date || 0).getTime()
    );

    await commitTourUpdate(
      { ...selectedTour, stops: nextStops },
      `Plotted stop #${nextStops.length}: ${nextStop.venueName} (${nextStop.city}) on Mapbox & synced to lineup bands.`
    );

    setStopVenueName('');
    setStopCity('');
    setStopState('');
    setStopContactName('');
    setStopContactPhone('');
    setStopContactEmail('');
    setStopLat(undefined);
    setStopLng(undefined);
    setIsAddStopOpen(false);
  };

  const handleCycleStopStatus = async (stopId: string) => {
    if (!selectedTour) return;
    const order: TourPackageStop['status'][] = ['pending', 'advancing', 'confirmed', 'settled'];
    const nextStops = selectedTour.stops.map(s => {
      if (s.id !== stopId) return s;
      const next = order[(order.indexOf(s.status) + 1) % order.length];
      return {
        ...s,
        status: next,
        advancingDone: next === 'confirmed' || next === 'settled',
      };
    });
    await commitTourUpdate({ ...selectedTour, stops: nextStops });
  };

  const handleDeleteStop = async (stopId: string) => {
    if (!selectedTour) return;
    const nextStops = selectedTour.stops.filter(s => s.id !== stopId);
    await commitTourUpdate({ ...selectedTour, stops: nextStops }, 'Removed tour stop.');
  };

  const handleDeleteSelectedTour = () => {
    if (!selectedTour) return;
    const title = selectedTour.title;
    tourPackageManager.deleteTour(selectedTour.id);
    setToursVersion(v => v + 1);
    triggerNotification?.(`Deleted tour package "${title}".`);
  };

  const handleSyncCloud = async () => {
    setIsSyncing(true);
    try {
      await tourPackageManager.pullFromCloud();
      setToursVersion(v => v + 1);
      triggerNotification?.('Synchronized Promoter tour packages from cloud.');
    } finally {
      setIsSyncing(false);
    }
  };

  // Compute sorted stops + leg mileages for the selected tour
  const sortedStopsWithLegs = useMemo(() => {
    if (!selectedTour) return [];
    const sorted = [...selectedTour.stops].sort(
      (a, b) => new Date(a.date || 0).getTime() - new Date(b.date || 0).getTime()
    );
    return sorted.map((stop, idx) => {
      const geo = findTourStopGeoLocation(stop, idx);
      let legMiles: number | null = null;
      if (idx > 0) {
        const prevGeo = findTourStopGeoLocation(sorted[idx - 1], idx - 1);
        legMiles = haversineMiles(prevGeo.lat, prevGeo.lng, geo.lat, geo.lng);
      }
      return { stop, geo, legMiles };
    });
  }, [selectedTour]);

  const totalPackageGuarantees = useMemo(
    () => (selectedTour?.stops || []).reduce((acc, s) => acc + (Number(s.grossDeal) || 0), 0),
    [selectedTour]
  );

  const totalRoutingMiles = useMemo(
    () => sortedStopsWithLegs.reduce((acc, item) => acc + (item.legMiles || 0), 0),
    [sortedStopsWithLegs]
  );

  return (
    <div className="space-y-4">
      {/* TOP BAR: SINGLE SHOWS | TOUR PACKAGES MODE SWITCH + MAP CONTROLS */}
      <div className="rounded-2xl border border-amber-500/25 bg-[#090a0f] overflow-hidden shadow-2xl">
        <div className="px-3.5 py-2.5 border-b border-zinc-800/90 bg-[#0d1017] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0 flex-wrap">
            {/* SINGLE SHOWS | TOUR PACKAGES Switch */}
            <div
              role="group"
              aria-label="Promoter routing view mode"
              className="inline-flex items-center bg-black border border-zinc-800 rounded-xl p-1 font-mono text-[9.5px] sm:text-[10px] font-black uppercase tracking-wider shrink-0"
            >
              <button
                type="button"
                onClick={() => onModeChange('single')}
                className={`px-2.5 sm:px-3 py-1.5 rounded-lg transition-all cursor-pointer flex items-center gap-1.5 whitespace-nowrap ${
                  mode === 'single'
                    ? 'bg-amber-400 text-black shadow-sm'
                    : 'text-zinc-400 hover:text-white'
                }`}
              >
                <Calendar className="w-3.5 h-3.5 shrink-0" />
                <span>SINGLE SHOWS</span>
              </button>
              <button
                type="button"
                onClick={() => onModeChange('packages')}
                className={`px-2.5 sm:px-3 py-1.5 rounded-lg transition-all cursor-pointer flex items-center gap-1.5 whitespace-nowrap ${
                  mode === 'packages'
                    ? 'bg-amber-400 text-black shadow-sm'
                    : 'text-zinc-400 hover:text-white'
                }`}
              >
                <Compass className="w-3.5 h-3.5 shrink-0" />
                <span>TOUR PACKAGES</span>
                <span
                  className={`px-1.5 py-0.5 rounded text-[9px] font-black ${
                    mode === 'packages' ? 'bg-black/20 text-black' : 'bg-zinc-900 text-emerald-400'
                  }`}
                >
                  {promoterTours.length}
                </span>
              </button>
            </div>

            {mode === 'packages' && (
              <button
                type="button"
                onClick={() => setShowInactiveTours(v => !v)}
                className={`px-2.5 py-1.5 rounded-lg border font-mono text-[9.5px] font-bold uppercase tracking-wider flex items-center gap-1.5 cursor-pointer transition-all whitespace-nowrap ${
                  showInactiveTours
                    ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                    : 'bg-zinc-950 border-zinc-800 text-zinc-400 hover:text-zinc-200'
                }`}
                title="Canceled & Archived tours stay hidden from active map layers unless toggled on"
              >
                {showInactiveTours ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                <span>
                  Archived {hiddenInactiveCount > 0 ? `(${hiddenInactiveCount})` : ''}
                </span>
              </button>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {mode === 'packages' && (
              <>
                <button
                  type="button"
                  onClick={handleSyncCloud}
                  disabled={isSyncing}
                  className="px-2.5 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-300 font-mono text-[10px] font-bold uppercase tracking-wider flex items-center gap-1.5 cursor-pointer transition-all whitespace-nowrap"
                >
                  <RefreshCw className={`w-3.5 h-3.5 text-emerald-400 ${isSyncing ? 'animate-spin' : ''}`} />
                  <span className="hidden sm:inline">Sync</span>
                </button>
                <button
                  type="button"
                  onClick={() => setIsCreateOpen(v => !v)}
                  className="px-2.5 sm:px-3 py-1.5 rounded-lg bg-emerald-400 hover:bg-emerald-300 text-black font-mono text-[10px] font-black uppercase tracking-wider flex items-center gap-1 cursor-pointer transition-all whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5 stroke-[3]" />
                  <span>New Tour</span>
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => setShowMapLegend(v => !v)}
              className={`p-1.5 rounded-lg border cursor-pointer transition-colors ${
                showMapLegend
                  ? 'bg-emerald-500/15 border-emerald-500/45 text-emerald-300'
                  : 'bg-zinc-900 hover:bg-zinc-800 border-zinc-800 text-zinc-400 hover:text-emerald-300'
              }`}
              title="Toggle Map Key & Layer Legend"
            >
              <Info className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                setTokenDraft(activeMapboxToken);
                setShowTokenConfig(v => !v);
              }}
              className={`p-1.5 rounded-lg border cursor-pointer transition-colors ${
                showTokenConfig
                  ? 'bg-amber-500/15 border-amber-500/45 text-amber-300'
                  : 'bg-zinc-900 hover:bg-zinc-800 border-zinc-800 text-zinc-400 hover:text-amber-300'
              }`}
              title="Configure Mapbox Access Token"
            >
              <KeyRound className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Compact Map Key / Legend Strip */}
        {showMapLegend && (
          <div className="px-4 py-2 bg-[#0b0e15] border-b border-zinc-800/80 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[10px] font-mono text-zinc-300">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-[#ccff00] border border-black inline-block" />
              Single Show Pin
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-amber-400 inline-block" />
              Active Tour Route
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 inline-block" />
              Confirmed Stop
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-zinc-500 inline-block" />
              Archived / Inactive
            </span>
          </div>
        )}

        {/* Optional Mapbox Token Configuration Drawer */}
        {showTokenConfig && (
          <div className="px-4 py-3 bg-zinc-950 border-b border-zinc-800 flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={tokenDraft}
              onChange={e => setTokenDraft(e.target.value)}
              placeholder="Paste Mapbox public token (pk.eyJ...)"
              className="flex-1 min-w-[220px] bg-black border border-zinc-800 rounded-lg px-3 py-1.5 text-xs font-mono text-white focus:outline-none focus:border-amber-400"
            />
            <button
              type="button"
              onClick={() => {
                const trimmed = tokenDraft.trim();
                try {
                  if (trimmed) localStorage.setItem('nexus_mapbox_token', trimmed);
                  else localStorage.removeItem('nexus_mapbox_token');
                } catch {}
                setActiveMapboxToken(trimmed);
                setMapError(false);
                setShowTokenConfig(false);
                triggerNotification?.(trimmed ? 'Mapbox token updated.' : 'Mapbox token cleared.');
              }}
              className="px-3 py-1.5 rounded-lg bg-amber-400 text-black font-mono text-[10px] font-black uppercase cursor-pointer"
            >
              Save Token
            </button>
            <button
              type="button"
              onClick={() => setShowTokenConfig(false)}
              className="p-1.5 text-zinc-500 hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* MAPBOX / INTERACTIVE VECTOR ROUTING VIEWPORT */}
        <div className="relative w-full h-[260px] sm:h-[310px] bg-[#06080d] overflow-hidden">
          {activeMapboxToken && !mapError ? (
            <div ref={mapContainerRef} className="w-full h-full" />
          ) : (
            <div className="relative w-full h-full bg-[#06080d] flex items-center justify-center">
              <UsMapOutlineBackground />
              {(() => {
                // Project US lon/lat (-126..-66, 24..50) cleanly onto an interactive SVG overlay
                const project = (lng: number, lat: number) => {
                  const x = Math.min(94, Math.max(6, ((lng + 126) / 60) * 88 + 6));
                  const y = Math.min(88, Math.max(14, ((50 - lat) / 26) * 74 + 14));
                  return { x, y };
                };

                const packagePoints =
                  mode === 'packages' && selectedTour
                    ? sortedStopsWithLegs
                        .filter((item) => item.geo)
                        .map((item, idx) => ({
                          key: item.stop.id || `stop-${idx}`,
                          label: item.stop.city || item.stop.venueName,
                          sub: `${item.stop.venueName} · ${item.stop.date}`,
                          status: item.stop.status,
                          stop: item.stop,
                          tourTitle: selectedTour.title,
                          colorHex: TOUR_LAYER_PALETTE[0]?.hex || '#f59e0b',
                          ...project(item.geo!.lng, item.geo!.lat),
                        }))
                    : [];

                const singlePoints =
                  mode === 'single'
                    ? promoterSingleShows.slice(0, 20).map((s: any, idx: number) => {
                        const geo = resolveLocationCoordinates({
                          city: s.city,
                          state: s.state_province || s.state,
                          venueName: s.venue || s.name,
                          venueLat: s.venue_lat,
                          venueLng: s.venue_lng,
                          fallbackKey: `${s.city || ''} ${s.name || s.id}`,
                          stopIndex: idx,
                        });
                        return {
                          key: String(s.id || `single-${idx}`),
                          label: s.city || s.venue || s.name || `Show ${idx + 1}`,
                          sub: `${s.name || 'Show'} · ${s.date || 'TBA'}`,
                          ...project(geo.lng, geo.lat),
                        };
                      })
                    : [];

                const hasPoints = packagePoints.length > 0 || singlePoints.length > 0;

                return (
                  <>
                    <svg
                      viewBox="0 0 100 100"
                      preserveAspectRatio="none"
                      className="absolute inset-0 w-full h-full z-10 pointer-events-none"
                    >
                      {packagePoints.length > 1 && (
                        <polyline
                          fill="none"
                          stroke="#f59e0b"
                          strokeWidth="0.65"
                          strokeDasharray="1.8 1.2"
                          strokeOpacity="0.85"
                          points={packagePoints.map((p) => `${p.x},${p.y}`).join(' ')}
                        />
                      )}
                    </svg>

                    {packagePoints.map((pt, idx) => (
                      <button
                        key={pt.key}
                        type="button"
                        onClick={() =>
                          setSelectedMapStop({
                            tourTitle: pt.tourTitle,
                            colorHex: pt.colorHex,
                            stop: pt.stop,
                          })
                        }
                        style={{ left: `${pt.x}%`, top: `${pt.y}%` }}
                        title={pt.sub}
                        className="absolute -translate-x-1/2 -translate-y-1/2 z-20 group cursor-pointer flex flex-col items-center"
                      >
                        <span className="w-5 h-5 rounded-full bg-amber-400 text-black border-2 border-[#090a0f] font-mono text-[9px] font-black flex items-center justify-center shadow-[0_0_12px_rgba(245,158,11,0.55)] group-hover:scale-115 transition-transform">
                          {idx + 1}
                        </span>
                        <span className="mt-0.5 px-1.5 py-0.5 rounded bg-black/85 border border-zinc-800 text-[8.5px] font-mono font-bold text-zinc-200 whitespace-nowrap">
                          {pt.label}
                        </span>
                      </button>
                    ))}

                    {singlePoints.map((pt) => (
                      <div
                        key={pt.key}
                        style={{ left: `${pt.x}%`, top: `${pt.y}%` }}
                        title={pt.sub}
                        className="absolute -translate-x-1/2 -translate-y-1/2 z-20 flex flex-col items-center pointer-events-auto"
                      >
                        <span className="w-3 h-3 rounded-full bg-emerald-400 border-2 border-[#090a0f] shadow-[0_0_10px_rgba(16,185,129,0.6)]" />
                        <span className="mt-0.5 px-1.5 py-0.5 rounded bg-black/80 border border-zinc-800 text-[8px] font-mono text-zinc-300 whitespace-nowrap">
                          {pt.label}
                        </span>
                      </div>
                    ))}

                    {!hasPoints && (
                      <div className="relative z-10 text-center px-4 py-3 rounded-xl bg-[#090a0f]/90 border border-zinc-800 backdrop-blur-sm max-w-sm">
                        <p className="font-mono text-[11px] font-black text-amber-300 uppercase tracking-wider">
                          {mode === 'packages'
                            ? `${promoterTours.length} Owned Tour Package${promoterTours.length === 1 ? '' : 's'} Ready`
                            : `${promoterSingleShows.length} Promoter Single Show${promoterSingleShows.length === 1 ? '' : 's'}`}
                        </p>
                        <p className="font-mono text-[10px] text-zinc-400 mt-1">
                          {mode === 'packages'
                            ? 'Plot stops below to visualize your routing legs and drive mileage live.'
                            : 'Add shows with a city or venue to plot them on your routing map.'}
                        </p>
                      </div>
                    )}
                  </>
                );
              })()}
            </div>
          )}

          {/* Top-Left Live Layer Badge */}
          <div className="absolute top-3 left-3 z-20 flex flex-wrap items-center gap-2 pointer-events-none">
            <span className="px-2.5 py-1 rounded-lg bg-black/85 border border-emerald-500/40 text-emerald-300 font-mono text-[9.5px] font-black uppercase tracking-wider backdrop-blur-md flex items-center gap-1.5">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
              {mode === 'single'
                ? `PROMOTER SINGLE SHOWS (${promoterSingleShows.length})`
                : `PROMOTER TOUR PACKAGES (${promoterTours.length} OWNED)`}
            </span>
            {mode === 'packages' && selectedTour && (
              <span className="px-2.5 py-1 rounded-lg bg-black/85 border border-zinc-700 text-zinc-200 font-mono text-[9.5px] font-bold uppercase backdrop-blur-md">
                {selectedTour.title} • {selectedTour.stops.length} Stops • {totalRoutingMiles.toLocaleString()} mi
              </span>
            )}
          </div>

          {/* Selected Stop Map Popover */}
          {selectedMapStop && mode === 'packages' && (
            <div className="absolute bottom-3 left-3 right-3 sm:right-auto sm:w-80 z-20 p-3 rounded-xl bg-black/95 border border-zinc-700 backdrop-blur-md shadow-2xl text-left">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <span
                    className="font-mono text-[9px] font-black uppercase tracking-wider block truncate"
                    style={{ color: selectedMapStop.colorHex }}
                  >
                    {selectedMapStop.tourTitle}
                  </span>
                  <h4 className="font-display font-black text-sm text-white truncate">
                    {selectedMapStop.stop.venueName}
                  </h4>
                  <p className="font-mono text-[10px] text-zinc-400">
                    {selectedMapStop.stop.city}
                    {selectedMapStop.stop.state ? `, ${selectedMapStop.stop.state}` : ''} • {selectedMapStop.stop.date}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedMapStop(null)}
                  className="text-zinc-500 hover:text-white p-0.5 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="mt-2 pt-2 border-t border-zinc-800 flex items-center justify-between font-mono text-[10px]">
                <span
                  className={`px-1.5 py-0.5 rounded border text-[9px] font-black ${
                    STOP_STATUS_META[selectedMapStop.stop.status]?.cls || STOP_STATUS_META.pending.cls
                  }`}
                >
                  {STOP_STATUS_META[selectedMapStop.stop.status]?.label || 'HOLD'}
                </span>
                <span className="text-emerald-400 font-black">
                  ${(selectedMapStop.stop.grossDeal || 0).toLocaleString()} Guarantee
                </span>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* TOUR PACKAGE BUILDER PANEL (ONLY IN TOUR PACKAGES MODE) */}
      {mode === 'packages' && (
        <div className="space-y-4">
          {/* Create New Tour Package Inline Form */}
          {isCreateOpen && (
            <form
              onSubmit={handleCreateTourPackage}
              className="p-4 sm:p-5 rounded-2xl bg-[#0b0e12] border-2 border-lime-500/40 shadow-2xl space-y-4"
            >
              <div className="flex items-center justify-between border-b border-zinc-800 pb-2.5">
                <div className="flex items-center gap-2">
                  <Compass className="w-4 h-4 text-[#ccff00]" />
                  <h3 className="font-mono text-xs font-black text-white uppercase tracking-wider">
                    Create Multi-Stop Tour Package
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setIsCreateOpen(false)}
                  className="text-zinc-500 hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="space-y-1">
                  <label className="text-[9.5px] font-mono font-bold text-zinc-400 uppercase block">
                    Tour Package Name *
                  </label>
                  <input
                    type="text"
                    value={newTitle}
                    onChange={e => setNewTitle(e.target.value)}
                    placeholder="e.g. Primordial Hatred"
                    className="w-full bg-black border border-zinc-800 focus:border-lime-400 rounded-xl px-3 py-2 text-xs font-mono text-white focus:outline-none"
                    required
                  />
                </div>

                <div className="space-y-1 relative">
                  <label className="text-[9.5px] font-mono font-bold text-zinc-400 uppercase block">
                    Headliner Band *
                  </label>
                  <input
                    type="text"
                    value={newHeadlinerQuery}
                    onChange={e => {
                      setNewHeadlinerQuery(e.target.value);
                      setNewHeadlinerBandId(undefined);
                    }}
                    placeholder="Search Nexus Core band..."
                    className="w-full bg-black border border-zinc-800 focus:border-lime-400 rounded-xl px-3 py-2 text-xs font-mono text-white focus:outline-none"
                    required
                  />
                  {newHeadlinerQuery.trim().length > 0 &&
                    !newHeadlinerBandId &&
                    filteredHeadlinerSuggestions.length > 0 && (
                      <div className="absolute left-0 right-0 top-full mt-1 bg-zinc-950 border border-lime-500/40 rounded-xl shadow-2xl z-30 max-h-40 overflow-y-auto p-1">
                        {filteredHeadlinerSuggestions.map((b, i) => (
                          <button
                            key={`${b.id || b.name}-${i}`}
                            type="button"
                            onClick={() => {
                              setNewHeadlinerQuery(b.name);
                              setNewHeadlinerBandId(b.id);
                            }}
                            className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-lime-500/15 text-xs font-mono text-white flex items-center justify-between cursor-pointer"
                          >
                            <span className="truncate font-bold">{b.name}</span>
                            {b.id && (
                              <span className="text-[9px] text-emerald-400 shrink-0 ml-2">
                                LIVE SYNC
                              </span>
                            )}
                          </button>
                        ))}
                      </div>
                    )}
                </div>

                <div className="space-y-1">
                  <label className="text-[9.5px] font-mono font-bold text-zinc-400 uppercase block">
                    Initial Status
                  </label>
                  <select
                    value={newStatus}
                    onChange={e => setNewStatus(e.target.value as TourPackageStatus)}
                    className="w-full bg-black border border-zinc-800 focus:border-lime-400 rounded-xl px-3 py-2 text-xs font-mono text-white focus:outline-none"
                  >
                    <option value="ACTIVE">ACTIVE (Live Map Layer)</option>
                    <option value="CANCELED">CANCELED</option>
                    <option value="ARCHIVED">ARCHIVED</option>
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="text-[9.5px] font-mono font-bold text-zinc-400 uppercase block">
                    Hired Tour Manager (Optional)
                  </label>
                  <input
                    type="text"
                    value={newTmName}
                    onChange={e => setNewTmName(e.target.value)}
                    placeholder="TM Name (assign ID inside)"
                    className="w-full bg-black border border-zinc-800 focus:border-lime-400 rounded-xl px-3 py-2 text-xs font-mono text-white focus:outline-none"
                  />
                </div>
              </div>

              <div className="flex items-center justify-between gap-3 pt-1">
                <span className="font-mono text-[10px] text-zinc-500">
                  Scoped to <strong className="text-lime-400">{promoterDisplayName}</strong> • Bands added to lineup auto-sync into their Band Tour Manager.
                </span>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-[#ccff00] hover:bg-lime-300 text-black font-mono text-xs font-black uppercase tracking-wider cursor-pointer transition-all"
                >
                  Create Package
                </button>
              </div>
            </form>
          )}

          {/* Owned Tour Packages Selector Strip */}
          {promoterTours.length === 0 ? (
            <div className="p-8 rounded-2xl border-2 border-dashed border-zinc-800 bg-[#090b0e] text-center space-y-3">
              <div className="w-12 h-12 rounded-2xl bg-lime-500/10 border border-lime-500/30 flex items-center justify-center mx-auto">
                <Compass className="w-6 h-6 text-[#ccff00]" />
              </div>
              <div className="space-y-1">
                <h3 className="font-display font-black text-base text-white uppercase tracking-wide">
                  No Active Promoter Tour Packages Yet
                </h3>
                <p className="font-mono text-[11px] text-zinc-400 max-w-md mx-auto">
                  Build multi-stop routing packages here (e.g., Primordial Hatred), assign headliner &amp; support bands, and plot venue holds on Mapbox. Every band you add receives live read/advance access automatically.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsCreateOpen(true)}
                className="px-4 py-2.5 rounded-xl bg-[#ccff00] hover:bg-lime-300 text-black font-mono text-xs font-black uppercase tracking-wider inline-flex items-center gap-2 cursor-pointer shadow-[0_0_15px_rgba(204,255,0,0.25)]"
              >
                <Plus className="w-4 h-4 stroke-[3]" />
                <span>Create First Tour Package</span>
              </button>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {promoterTours.map((tour, idx) => {
                  const isSelected = tour.id === selectedTour?.id;
                  const color = TOUR_LAYER_PALETTE[idx % TOUR_LAYER_PALETTE.length];
                  const statusMeta = TOUR_STATUS_META[tour.status || 'ACTIVE'];
                  const gross = (tour.stops || []).reduce((s, st) => s + (st.grossDeal || 0), 0);

                  return (
                    <button
                      key={tour.id}
                      type="button"
                      onClick={() => setSelectedTourId(tour.id)}
                      className={`text-left p-3.5 rounded-2xl border transition-all cursor-pointer relative overflow-hidden ${
                        isSelected
                          ? 'bg-[#0e1217] border-lime-400/70 shadow-[0_0_20px_rgba(204,255,0,0.12)]'
                          : 'bg-[#090b0e] border-zinc-800/90 hover:border-zinc-700'
                      }`}
                    >
                      <div
                        className="absolute top-0 left-0 bottom-0 w-1"
                        style={{
                          backgroundColor:
                            tour.status === 'ACTIVE' ? color.hex : '#52525b',
                        }}
                      />
                      <div className="pl-2 space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-display font-black text-sm text-white uppercase truncate">
                            {tour.title}
                          </span>
                          <span
                            className={`px-1.5 py-0.5 rounded border font-mono text-[8.5px] font-black uppercase shrink-0 ${statusMeta.cls}`}
                          >
                            {statusMeta.label}
                          </span>
                        </div>
                        <p className="font-mono text-[10px] text-zinc-400 truncate">
                          Headliner: <strong className="text-zinc-200">{tour.headlinerClientName}</strong>
                        </p>
                        <div className="flex items-center justify-between font-mono text-[9.5px] text-zinc-500 pt-1 border-t border-zinc-800/70">
                          <span>
                            {tour.bands.length} band{tour.bands.length === 1 ? '' : 's'} • {tour.stops.length} stop{tour.stops.length === 1 ? '' : 's'}
                          </span>
                          <span className="text-emerald-400 font-bold">
                            ${gross.toLocaleString()}
                          </span>
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* SELECTED TOUR PACKAGE DETAIL BUILDER */}
              {selectedTour && (
                <div className="rounded-2xl border border-zinc-800 bg-[#090b0e] p-4 sm:p-5 space-y-5 shadow-2xl">
                  {/* Tour Header + Status Switcher */}
                  <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pb-4 border-b border-zinc-800/90">
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="font-display font-black text-lg sm:text-xl text-white uppercase tracking-tight">
                          {selectedTour.title}
                        </h3>
                        <span className="px-2 py-0.5 rounded-md bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 font-mono text-[9px] font-bold uppercase flex items-center gap-1">
                          <Radio className="w-3 h-3" />
                          Live Band Sync ({selectedTour.lineup_band_ids.length} linked)
                        </span>
                      </div>
                      <p className="font-mono text-[10.5px] text-zinc-400">
                        Organizer: <span className="text-lime-300">{selectedTour.organizerPromoterName || promoterDisplayName}</span> • {selectedTour.stops.length} stops • ${totalPackageGuarantees.toLocaleString()} total guarantees • {totalRoutingMiles.toLocaleString()} est. miles
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {/* ACTIVE | CANCELED | ARCHIVED Status Switcher */}
                      <div className="inline-flex items-center bg-black border border-zinc-800 rounded-xl p-0.5 font-mono text-[9.5px] font-black uppercase">
                        {(['ACTIVE', 'CANCELED', 'ARCHIVED'] as TourPackageStatus[]).map(st => (
                          <button
                            key={st}
                            type="button"
                            onClick={() => handleSetTourStatus(st)}
                            className={`px-2.5 py-1 rounded-lg transition-all cursor-pointer ${
                              selectedTour.status === st
                                ? st === 'ACTIVE'
                                  ? 'bg-emerald-500 text-black'
                                  : st === 'CANCELED'
                                    ? 'bg-rose-500 text-white'
                                    : 'bg-zinc-700 text-white'
                                : 'text-zinc-500 hover:text-zinc-200'
                            }`}
                          >
                            {st}
                          </button>
                        ))}
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          const cloned = tourPackageManager.duplicateTour(selectedTour.id);
                          if (cloned) {
                            setToursVersion(v => v + 1);
                            setSelectedTourId(cloned.id);
                            triggerNotification?.(`Duplicated "${selectedTour.title}".`);
                          }
                        }}
                        className="p-2 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-400 hover:text-white cursor-pointer"
                        title="Duplicate Tour Package"
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={handleDeleteSelectedTour}
                        className="p-2 rounded-lg bg-rose-950/30 hover:bg-rose-900/50 border border-rose-500/30 text-rose-400 cursor-pointer"
                        title="Delete Tour Package"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* GRID: LINEUP BANDS & HIRED TM | ROUTING STOPS & VENUE HOLDS */}
                  <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
                    {/* LEFT: LINEUP & BAND SYNC */}
                    <div className="xl:col-span-5 space-y-4">
                      <div className="p-4 rounded-xl bg-black/70 border border-zinc-800/90 space-y-3">
                        <div className="flex items-center justify-between">
                          <h4 className="font-mono text-[11px] font-black text-[#ccff00] uppercase tracking-wider flex items-center gap-1.5">
                            <Users className="w-3.5 h-3.5" />
                            Package Lineup ({selectedTour.bands.length})
                          </h4>
                          <span className="font-mono text-[9px] text-zinc-500 uppercase">
                            Auto-surfaces in Band TM
                          </span>
                        </div>

                        {/* Add Band to Lineup */}
                        <div className="space-y-2 p-2.5 rounded-xl bg-zinc-950 border border-zinc-800/80">
                          <div className="relative">
                            <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
                            <input
                              type="text"
                              value={bandSearchQuery}
                              onChange={e => setBandSearchQuery(e.target.value)}
                              placeholder="Search Nexus Core band or type name..."
                              className="w-full bg-black border border-zinc-800 focus:border-lime-400 rounded-lg pl-8 pr-3 py-1.5 text-xs font-mono text-white focus:outline-none"
                            />
                            {filteredLineupSuggestions.length > 0 && (
                              <div className="absolute left-0 right-0 top-full mt-1 bg-zinc-950 border border-lime-500/40 rounded-xl shadow-2xl z-30 max-h-40 overflow-y-auto p-1">
                                {filteredLineupSuggestions.map((b, i) => (
                                  <button
                                    key={`${b.id || b.name}-${i}`}
                                    type="button"
                                    onClick={() => handleAddLineupBand(b)}
                                    className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-lime-500/15 text-xs font-mono text-white flex items-center justify-between cursor-pointer"
                                  >
                                    <span className="truncate font-bold">{b.name}</span>
                                    <span className="text-[9px] text-emerald-400 shrink-0 ml-2">
                                      + Add &amp; Sync
                                    </span>
                                  </button>
                                ))}
                              </div>
                            )}
                          </div>
                          <div className="grid grid-cols-3 gap-2">
                            <select
                              value={newBandRole}
                              onChange={e => setNewBandRole(e.target.value as TourPackageBand['role'])}
                              className="bg-black border border-zinc-800 rounded-lg px-2 py-1 text-[10px] font-mono text-zinc-200 focus:outline-none"
                            >
                              <option value="headliner">Headliner</option>
                              <option value="direct_support">Direct Support</option>
                              <option value="opener">Opener</option>
                              <option value="local_support">Local Support</option>
                            </select>
                            <input
                              type="number"
                              value={newBandSetMins}
                              onChange={e => setNewBandSetMins(Number(e.target.value))}
                              min={15}
                              max={120}
                              placeholder="Mins"
                              title="Set Length (Minutes)"
                              className="bg-black border border-zinc-800 rounded-lg px-2 py-1 text-[10px] font-mono text-zinc-200 focus:outline-none"
                            />
                            <button
                              type="button"
                              onClick={() => handleAddLineupBand()}
                              className="px-2 py-1 rounded-lg bg-lime-400 hover:bg-lime-300 text-black font-mono text-[10px] font-black uppercase cursor-pointer"
                            >
                              + Add Band
                            </button>
                          </div>
                        </div>

                        {/* Lineup List */}
                        <div className="space-y-2">
                          {selectedTour.bands.map(b => (
                            <div
                              key={b.id}
                              className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-zinc-950/90 border border-zinc-800/80"
                            >
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5">
                                  <span className="font-display font-bold text-xs text-white truncate">
                                    {b.name}
                                  </span>
                                  <span
                                    className={`px-1.5 py-0.5 rounded font-mono text-[8px] font-black uppercase ${
                                      b.role === 'headliner'
                                        ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                                        : 'bg-zinc-800 text-zinc-300'
                                    }`}
                                  >
                                    {b.role.replace('_', ' ')}
                                  </span>
                                </div>
                                <div className="flex items-center gap-2 mt-0.5 font-mono text-[9.5px] text-zinc-500">
                                  <span>{b.setMinutes}m set</span>
                                  <span>•</span>
                                  <span className="text-emerald-400">
                                    ${(b.guarantee || 0).toLocaleString()}
                                  </span>
                                  {b.bandId && (
                                    <>
                                      <span>•</span>
                                      <span className="text-emerald-400 font-bold">Synced ID</span>
                                    </>
                                  )}
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={() => handleRemoveLineupBand(b.id)}
                                className="p-1.5 text-zinc-600 hover:text-rose-400 cursor-pointer shrink-0"
                                title="Remove band from lineup"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          ))}
                        </div>
                      </div>

                      {/* Hired Tour Manager Assignment */}
                      <div className="p-4 rounded-xl bg-black/70 border border-zinc-800/90 space-y-2.5">
                        <h4 className="font-mono text-[10.5px] font-black text-amber-300 uppercase tracking-wider flex items-center gap-1.5">
                          <UserCheck className="w-3.5 h-3.5" />
                          Hired Tour Manager Assignment
                        </h4>
                        <p className="font-mono text-[9.5px] text-zinc-500">
                          Assign a Nexus Core user ID as <code className="text-zinc-300">tour_manager_id</code> to grant road-advance access even if they aren&apos;t a band member.
                        </p>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <input
                            type="text"
                            value={tmNameDraft}
                            onChange={e => setTmNameDraft(e.target.value)}
                            placeholder="TM Display Name"
                            className="bg-zinc-950 border border-zinc-800 focus:border-amber-400 rounded-lg px-2.5 py-1.5 text-xs font-mono text-white focus:outline-none"
                          />
                          <input
                            type="text"
                            value={tmIdDraft}
                            onChange={e => setTmIdDraft(e.target.value)}
                            placeholder="TM User ID (auth.uid)"
                            className="bg-zinc-950 border border-zinc-800 focus:border-amber-400 rounded-lg px-2.5 py-1.5 text-xs font-mono text-white focus:outline-none"
                          />
                        </div>
                        <button
                          type="button"
                          onClick={handleSaveTourManagerAssignment}
                          className="w-full py-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-300 font-mono text-[10px] font-black uppercase tracking-wider cursor-pointer transition-all"
                        >
                          Save Tour Manager Assignment
                        </button>
                      </div>
                    </div>

                    {/* RIGHT: ROUTING STOPS, VENUE HOLDS & GUARANTEES */}
                    <div className="xl:col-span-7 space-y-3">
                      <div className="flex items-center justify-between">
                        <h4 className="font-mono text-[11px] font-black text-[#ccff00] uppercase tracking-wider flex items-center gap-1.5">
                          <MapPin className="w-3.5 h-3.5" />
                          Routing Stops, Venue Holds &amp; Guarantees ({selectedTour.stops.length})
                        </h4>
                        <button
                          type="button"
                          onClick={() => setIsAddStopOpen(v => !v)}
                          className="px-3 py-1.5 rounded-lg bg-lime-400/15 hover:bg-lime-400/25 border border-lime-400/40 text-lime-300 font-mono text-[10px] font-black uppercase tracking-wider flex items-center gap-1 cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>Plot Stop</span>
                        </button>
                      </div>

                      {/* Add Stop Form */}
                      {isAddStopOpen && (
                        <form
                          onSubmit={handleAddStop}
                          className="p-3.5 rounded-xl bg-zinc-950 border border-lime-500/35 space-y-3"
                        >
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                            <div>
                              <label className="text-[9px] font-mono text-zinc-400 uppercase block mb-1">
                                Date *
                              </label>
                              <input
                                type="date"
                                value={stopDate}
                                onChange={e => setStopDate(e.target.value)}
                                className="w-full bg-black border border-zinc-800 rounded-lg px-2.5 py-1.5 text-xs font-mono text-white focus:outline-none focus:border-lime-400"
                                required
                              />
                            </div>
                            <div className="sm:col-span-2 relative">
                              <label className="text-[9px] font-mono text-zinc-400 uppercase block mb-1">
                                Venue Name (Black Book Autocomplete) *
                              </label>
                              <input
                                type="text"
                                value={stopVenueName}
                                onChange={e => setStopVenueName(e.target.value)}
                                placeholder="e.g. The Belasco Theater"
                                className="w-full bg-black border border-zinc-800 rounded-lg px-2.5 py-1.5 text-xs font-mono text-white focus:outline-none focus:border-lime-400"
                                required
                              />
                              {venueSuggestions.length > 0 && (
                                <div className="absolute left-0 right-0 top-full mt-1 bg-zinc-950 border border-lime-500/40 rounded-xl shadow-2xl z-30 max-h-40 overflow-y-auto p-1">
                                  {venueSuggestions.map((v, i) => (
                                    <button
                                      key={`${v.id || v.name}-${i}`}
                                      type="button"
                                      onClick={() => {
                                        setStopVenueName(v.name);
                                        if (v.city) setStopCity(v.city);
                                        if (v.state) setStopState(v.state);
                                        if (v.lat) setStopLat(v.lat);
                                        if (v.lng) setStopLng(v.lng);
                                        setVenueSuggestions([]);
                                      }}
                                      className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-lime-500/15 text-xs font-mono text-white flex items-center justify-between cursor-pointer"
                                    >
                                      <span className="truncate font-bold">{v.name}</span>
                                      <span className="text-[9.5px] text-zinc-400 shrink-0 ml-2">
                                        {v.city}
                                        {v.state ? `, ${v.state}` : ''}
                                      </span>
                                    </button>
                                  ))}
                                </div>
                              )}
                            </div>
                          </div>

                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                            <div>
                              <label className="text-[9px] font-mono text-zinc-400 uppercase block mb-1">
                                City *
                              </label>
                              <input
                                type="text"
                                value={stopCity}
                                onChange={e => setStopCity(e.target.value)}
                                placeholder="Los Angeles"
                                className="w-full bg-black border border-zinc-800 rounded-lg px-2.5 py-1.5 text-xs font-mono text-white focus:outline-none focus:border-lime-400"
                                required
                              />
                            </div>
                            <div>
                              <label className="text-[9px] font-mono text-zinc-400 uppercase block mb-1">
                                State
                              </label>
                              <input
                                type="text"
                                value={stopState}
                                onChange={e => setStopState(e.target.value)}
                                placeholder="CA"
                                maxLength={4}
                                className="w-full bg-black border border-zinc-800 rounded-lg px-2.5 py-1.5 text-xs font-mono text-white uppercase focus:outline-none focus:border-lime-400"
                              />
                            </div>
                            <div>
                              <label className="text-[9px] font-mono text-zinc-400 uppercase block mb-1">
                                Hold / Status
                              </label>
                              <select
                                value={stopStatus}
                                onChange={e => setStopStatus(e.target.value as TourPackageStop['status'])}
                                className="w-full bg-black border border-zinc-800 rounded-lg px-2 py-1.5 text-xs font-mono text-white focus:outline-none"
                              >
                                <option value="pending">Venue Hold</option>
                                <option value="advancing">Advancing</option>
                                <option value="confirmed">Confirmed</option>
                                <option value="settled">Settled</option>
                              </select>
                            </div>
                            <div>
                              <label className="text-[9px] font-mono text-zinc-400 uppercase block mb-1">
                                Guarantee ($)
                              </label>
                              <input
                                type="number"
                                value={stopGuarantee}
                                onChange={e => setStopGuarantee(Number(e.target.value))}
                                min={0}
                                className="w-full bg-black border border-zinc-800 rounded-lg px-2.5 py-1.5 text-xs font-mono text-emerald-300 focus:outline-none focus:border-lime-400"
                              />
                            </div>
                          </div>

                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                            <input
                              type="time"
                              value={stopLoadIn}
                              onChange={e => setStopLoadIn(e.target.value)}
                              title="Load-in Time"
                              className="bg-black border border-zinc-800 rounded-lg px-2 py-1 text-[11px] font-mono text-zinc-300"
                            />
                            <input
                              type="time"
                              value={stopDoors}
                              onChange={e => setStopDoors(e.target.value)}
                              title="Doors Time"
                              className="bg-black border border-zinc-800 rounded-lg px-2 py-1 text-[11px] font-mono text-zinc-300"
                            />
                            <input
                              type="time"
                              value={stopSetTime}
                              onChange={e => setStopSetTime(e.target.value)}
                              title="Show Start / Set Time"
                              className="bg-black border border-zinc-800 rounded-lg px-2 py-1 text-[11px] font-mono text-zinc-300"
                            />
                            <input
                              type="time"
                              value={stopCurfew}
                              onChange={e => setStopCurfew(e.target.value)}
                              title="Curfew Time"
                              className="bg-black border border-zinc-800 rounded-lg px-2 py-1 text-[11px] font-mono text-zinc-300"
                            />
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                            <input
                              type="text"
                              value={stopContactName}
                              onChange={e => setStopContactName(e.target.value)}
                              placeholder="Venue / Buyer Contact Name"
                              className="bg-black border border-zinc-800 rounded-lg px-2.5 py-1.5 text-xs font-mono text-white"
                            />
                            <input
                              type="text"
                              value={stopContactPhone}
                              onChange={e => setStopContactPhone(e.target.value)}
                              placeholder="Contact Phone"
                              className="bg-black border border-zinc-800 rounded-lg px-2.5 py-1.5 text-xs font-mono text-white"
                            />
                            <input
                              type="email"
                              value={stopContactEmail}
                              onChange={e => setStopContactEmail(e.target.value)}
                              placeholder="Contact Email"
                              className="bg-black border border-zinc-800 rounded-lg px-2.5 py-1.5 text-xs font-mono text-white"
                            />
                          </div>

                          <div className="flex items-center justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => setIsAddStopOpen(false)}
                              className="px-3 py-1.5 rounded-lg bg-zinc-900 text-zinc-400 font-mono text-[10px] font-bold uppercase cursor-pointer"
                            >
                              Cancel
                            </button>
                            <button
                              type="submit"
                              className="px-4 py-1.5 rounded-lg bg-[#ccff00] hover:bg-lime-300 text-black font-mono text-[10px] font-black uppercase tracking-wider cursor-pointer"
                            >
                              Save &amp; Plot on Map
                            </button>
                          </div>
                        </form>
                      )}

                      {/* Stops List */}
                      {sortedStopsWithLegs.length === 0 ? (
                        <div className="p-6 rounded-xl border border-dashed border-zinc-800 bg-black/40 text-center font-mono text-xs text-zinc-500">
                          No stops plotted on this tour package yet. Click <strong className="text-lime-300">+ Plot Stop</strong> to place venue holds and routing legs on Mapbox.
                        </div>
                      ) : (
                        <div className="space-y-2">
                          {sortedStopsWithLegs.map(({ stop, legMiles }, idx) => {
                            const stMeta = STOP_STATUS_META[stop.status] || STOP_STATUS_META.pending;
                            return (
                              <div
                                key={stop.id}
                                className="p-3 rounded-xl bg-black/75 border border-zinc-800/90 hover:border-lime-500/40 transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                              >
                                <div
                                  onClick={() => flyToStop(stop, idx)}
                                  className="flex items-start gap-3 min-w-0 cursor-pointer flex-1"
                                  title="Click to fly Mapbox camera to this stop"
                                >
                                  <div className="w-7 h-7 rounded-lg bg-lime-400/15 border border-lime-400/40 text-[#ccff00] font-mono text-xs font-black flex items-center justify-center shrink-0">
                                    {idx + 1}
                                  </div>
                                  <div className="min-w-0 space-y-0.5">
                                    <div className="flex flex-wrap items-center gap-2">
                                      <span className="font-display font-bold text-sm text-white truncate">
                                        {stop.venueName}
                                      </span>
                                      <span className="font-mono text-[10px] text-zinc-400">
                                        {stop.city}
                                        {stop.state ? `, ${stop.state}` : ''}
                                      </span>
                                      {legMiles !== null && (
                                        <span className="px-1.5 py-0.5 rounded bg-zinc-900 border border-zinc-800 font-mono text-[9px] text-cyan-300 flex items-center gap-1">
                                          <Navigation className="w-2.5 h-2.5" />
                                          {formatDistanceWithUnit(legMiles, localePrefs.distanceUnit)} leg
                                        </span>
                                      )}
                                    </div>
                                    <div className="flex flex-wrap items-center gap-2 font-mono text-[10px] text-zinc-500">
                                      <span className="text-zinc-300 font-bold">{stop.date}</span>
                                      <span>•</span>
                                      <span>Load-In {stop.loadInTime}</span>
                                      <span>•</span>
                                      <span>Doors {stop.doorsTime}</span>
                                      <span>•</span>
                                      <span>Set {stop.showStartTime}</span>
                                      {stop.venueContactName && (
                                        <>
                                          <span>•</span>
                                          <span className="text-zinc-400 truncate max-w-[160px]">
                                            {stop.venueContactName}
                                          </span>
                                        </>
                                      )}
                                    </div>
                                  </div>
                                </div>

                                <div className="flex items-center gap-2 shrink-0">
                                  <span className="font-mono text-xs font-black text-emerald-400">
                                    ${(stop.grossDeal || 0).toLocaleString()}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => handleCycleStopStatus(stop.id)}
                                    className={`px-2 py-1 rounded-lg border font-mono text-[9px] font-black uppercase cursor-pointer transition-all ${stMeta.cls}`}
                                    title="Click to cycle Venue Hold → Advancing → Confirmed → Settled"
                                  >
                                    {stMeta.label}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteStop(stop.id)}
                                    className="p-1.5 text-zinc-600 hover:text-rose-400 cursor-pointer"
                                    title="Remove stop"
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
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
};

export default PromoterTourPackagesView;
