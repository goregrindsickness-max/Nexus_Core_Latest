import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Clock,
  Crosshair,
  ExternalLink,
  LocateFixed,
  MapPin,
  Navigation,
  Phone,
  RefreshCw,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import type { Band, Show } from '../../../types';
import { getCurrentCoordinates } from '../../../services/locationService';
import { getApiEndpoint } from '../../../utils/apiConfig';
import {
  AMENITY_CATEGORIES,
  AMENITY_CATEGORY_MAP,
  AmenityCategoryId,
  PlaceResult,
  buildAppleMapsPlaceUrl,
  buildGoogleMapsPlaceUrl,
  buildShowVenueSearchQuery,
  formatShowVenueDisplayLabel,
  getBandScheduledShowsForAmenities,
  pickNextUpcomingShowId,
  resolveAmenityOriginCoords,
  searchAmenitiesResilient,
} from '../../../utils/amenitiesSearchHelpers';

interface OnRouteEssentialsViewProps {
  onBack: () => void;
  venueAddress?: string | null;
  shows?: Show[];
  activeBand?: Band | null;
  activeBandId?: string;
  embedded?: boolean;
}

const RADIUS_OPTIONS = [1, 3, 5, 10, 15, 25, 50] as const;

export default function OnRouteEssentialsView({
  onBack,
  venueAddress,
  shows = [],
  activeBand = null,
  activeBandId = '',
  embedded = false,
}: OnRouteEssentialsViewProps) {
  const resolvedBandId = String(activeBand?.id || activeBandId || '').trim();
  const resolvedBandName = (activeBand?.name || '').trim();

  const bandShows = useMemo(
    () => getBandScheduledShowsForAmenities(shows, resolvedBandId, resolvedBandName),
    [shows, resolvedBandId, resolvedBandName]
  );

  const [selectedShowId, setSelectedShowId] = useState<string>(() =>
    pickNextUpcomingShowId(bandShows)
  );

  // Sync selectedShowId when switching bands or when shows load
  useEffect(() => {
    if (bandShows.length === 0) {
      setSelectedShowId('');
      return;
    }
    if (!selectedShowId || !bandShows.some((s) => s.id === selectedShowId)) {
      setSelectedShowId(pickNextUpcomingShowId(bandShows));
    }
  }, [bandShows, selectedShowId]);

  const hasExplicitVenueProp = Boolean(venueAddress && venueAddress.trim());
  const [operationalMode, setOperationalMode] = useState<'venue' | 'roaming'>(() =>
    hasExplicitVenueProp || bandShows.length > 0 ? 'venue' : 'roaming'
  );

  useEffect(() => {
    if (hasExplicitVenueProp) {
      setOperationalMode('venue');
    }
  }, [hasExplicitVenueProp]);

  const [sourceLocation, setSourceLocation] = useState('');
  const [customSearch, setCustomSearch] = useState('');
  const [activeCategory, setActiveCategory] = useState<AmenityCategoryId | null>('food');
  const [radialRangeMiles, setRadialRangeMiles] = useState<number>(10);

  const [results, setResults] = useState<PlaceResult[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [isCapturingGps, setIsCapturingGps] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [searchStatus, setSearchStatus] = useState<string | null>(null);
  const [hasSearchedOnce, setHasSearchedOnce] = useState(false);

  // Reset transient search results when switching active band
  useEffect(() => {
    setResults([]);
    setSearchError(null);
    setSearchStatus(null);
    setHasSearchedOnce(false);
  }, [resolvedBandId]);

  const selectedShow = useMemo(
    () => bandShows.find((s) => s.id === selectedShowId),
    [bandShows, selectedShowId]
  );

  // Active venue origin query in VENUE MODE
  const activeVenueOrigin = useMemo(() => {
    if (selectedShow) {
      const q = buildShowVenueSearchQuery(selectedShow);
      if (q) return q;
    }
    if (hasExplicitVenueProp) return String(venueAddress).trim();
    return '';
  }, [selectedShow, hasExplicitVenueProp, venueAddress]);

  const handleCaptureGPS = async () => {
    setSearchError(null);
    setIsCapturingGps(true);
    setSearchStatus('Acquiring GPS coordinates...');

    try {
      const coords = await getCurrentCoordinates({ enableHighAccuracy: true, timeout: 10000 });
      if (coords) {
        setSourceLocation(`${coords.latitude.toFixed(6)}, ${coords.longitude.toFixed(6)}`);
        setOperationalMode('roaming');
        setSearchStatus('Live GPS coordinates locked');
      } else {
        setSearchError(
          'Unable to capture GPS. Enable location permissions in your browser/device or enter a city/address manually.'
        );
        setSearchStatus(null);
      }
    } catch {
      setSearchError(
        'Location access was blocked or timed out. Enter a city/address manually in Roaming Mode.'
      );
      setSearchStatus(null);
    } finally {
      setIsCapturingGps(false);
    }
  };

  const executeRealSearch = async (overrides?: {
    categoryId?: AmenityCategoryId | null;
    customText?: string;
    radiusMiles?: number;
  }) => {
    const categoryToUse =
      overrides && 'categoryId' in overrides ? overrides.categoryId : activeCategory;
    const customToUse =
      overrides && 'customText' in overrides ? overrides.customText || '' : customSearch;
    const radiusToUse =
      overrides?.radiusMiles !== undefined ? overrides.radiusMiles : radialRangeMiles;

    const cleanCustom = customToUse.trim();
    const effectiveCategory = categoryToUse ?? (cleanCustom ? null : 'food');

    setSearchError(null);
    setHasSearchedOnce(true);

    const rawOrigin = operationalMode === 'venue' ? activeVenueOrigin : sourceLocation.trim();
    if (!rawOrigin) {
      setResults([]);
      setSearchStatus(null);
      setSearchError(
        operationalMode === 'venue'
          ? 'No venue address is linked to this show yet. Select another show or switch to Roaming Mode for GPS/city search.'
          : 'Enter a city, address, or tap GPS in Roaming Mode before searching.'
      );
      return;
    }

    setIsSearching(true);
    setSearchStatus(`Resolving origin & scanning ${radiusToUse}-mile radius...`);

    try {
      const origin = await resolveAmenityOriginCoords(rawOrigin);
      const proxyUrl = getApiEndpoint('/api/amenities/search');

      let { results: found } = await searchAmenitiesResilient({
        lat: origin.lat,
        lon: origin.lon,
        radiusMiles: radiusToUse,
        categoryId: effectiveCategory,
        customQuery: cleanCustom || undefined,
        proxyUrl,
      });

      let expandedToAllCategories = false;
      // If user entered a custom supplier (e.g. "Guitar Center") while default category was active and got 0 matches,
      // automatically run an all-category name/brand search so custom suppliers are never hidden.
      if (found.length === 0 && cleanCustom && effectiveCategory !== null) {
        const fallbackRes = await searchAmenitiesResilient({
          lat: origin.lat,
          lon: origin.lon,
          radiusMiles: radiusToUse,
          categoryId: null,
          customQuery: cleanCustom,
          proxyUrl,
        });
        if (fallbackRes.results.length > 0) {
          found = fallbackRes.results;
          expandedToAllCategories = true;
        }
      }

      const trimmed = found.slice(0, 35);
      setResults(trimmed);

      const scopeLabel =
        expandedToAllCategories || effectiveCategory === null
          ? `"${cleanCustom || 'Custom'}"`
          : AMENITY_CATEGORY_MAP[effectiveCategory].label;

      if (trimmed.length > 0) {
        setSearchStatus(
          `${trimmed.length} ${trimmed.length === 1 ? 'spot' : 'spots'} within ${radiusToUse} mi (${scopeLabel})`
        );
      } else {
        setSearchStatus(
          `0 results within ${radiusToUse} mi for ${scopeLabel}. Try expanding radius or clearing keyword filter.`
        );
      }
    } catch (err: any) {
      setResults([]);
      setSearchStatus(null);
      setSearchError(
        err?.message ||
          'Amenity radar failed to reach nearby search services. Check your connection and retry.'
      );
    } finally {
      setIsSearching(false);
    }
  };

  const handleCategorySelect = (catId: AmenityCategoryId) => {
    setActiveCategory(catId);
    executeRealSearch({ categoryId: catId });
  };

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    executeRealSearch();
  };

  return (
    <div
      className={`${
        embedded ? 'bg-[#06070a]' : 'bg-[#06070a] min-h-screen pb-24'
      } text-zinc-100 font-sans flex flex-col relative`}
    >
      {/* Compact standalone header only when NOT embedded inside the accordion */}
      {!embedded && (
        <div className="sticky top-0 z-30 flex items-center justify-between gap-3 px-4 py-3 bg-[#090b11]/95 backdrop-blur border-b border-zinc-800/80">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={onBack}
              className="p-2 rounded-xl bg-[#111521] border border-zinc-800 text-zinc-300 hover:text-white hover:border-zinc-700 transition-colors cursor-pointer shrink-0"
              aria-label="Go back"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div className="min-w-0">
              <h1 className="text-sm font-display font-black uppercase tracking-widest text-white truncate">
                Amenities Finder
              </h1>
              <p className="text-[10px] font-mono text-zinc-400 truncate">
                Overpass Radius POI Radar · Nearby Food, Lodging, Medical &amp; Gear
              </p>
            </div>
          </div>
        </div>
      )}

      <div className="p-3.5 sm:p-4 space-y-3.5 w-full">
        {/* OPERATIONAL MODE & ORIGIN TARGET CARD */}
        <div className="bg-[#0b0d14] border border-zinc-800/90 rounded-2xl p-3.5 space-y-3">
          {/* Mode Segment Toggle */}
          <div
            role="group"
            aria-label="Location source mode"
            className="grid grid-cols-2 gap-1 bg-[#06070a] p-1 border border-zinc-800 rounded-xl"
          >
            <button
              type="button"
              onClick={() => {
                setOperationalMode('venue');
                setSearchError(null);
              }}
              className={`py-2 px-3 rounded-lg text-[10.5px] font-mono font-black uppercase tracking-wider transition-all cursor-pointer ${
                operationalMode === 'venue'
                  ? 'bg-purple-500/20 text-purple-200 border border-purple-500/50 shadow-[0_0_14px_rgba(168,85,247,0.2)]'
                  : 'text-zinc-400 hover:text-white border border-transparent'
              }`}
            >
              Venue Mode
            </button>
            <button
              type="button"
              onClick={() => {
                setOperationalMode('roaming');
                setSearchError(null);
              }}
              className={`py-2 px-3 rounded-lg text-[10.5px] font-mono font-black uppercase tracking-wider transition-all cursor-pointer ${
                operationalMode === 'roaming'
                  ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-500/50 shadow-[0_0_14px_rgba(6,182,212,0.2)]'
                  : 'text-zinc-400 hover:text-white border border-transparent'
              }`}
            >
              Roaming Mode
            </button>
          </div>

          {operationalMode === 'venue' ? (
            <div className="space-y-2">
              {bandShows.length > 0 ? (
                <>
                  <label
                    htmlFor="amenities-show-select"
                    className="text-[10px] font-mono font-bold uppercase tracking-widest text-zinc-400 flex items-center gap-1.5"
                  >
                    <MapPin className="w-3.5 h-3.5 text-purple-400" />
                    <span>TARGET SHOW VENUE</span>
                  </label>
                  <select
                    id="amenities-show-select"
                    value={selectedShowId}
                    onChange={(e) => {
                      setSelectedShowId(e.target.value);
                      setSearchError(null);
                    }}
                    className="w-full bg-[#111521] border border-zinc-800 focus:border-purple-500/70 rounded-xl px-3 py-2.5 pr-6 text-xs text-white font-medium focus:outline-none truncate cursor-pointer"
                  >
                    {bandShows.map((show, idx) => (
                      <option key={`${show.id}-${idx}`} value={show.id}>
                        {formatShowVenueDisplayLabel(show)}
                      </option>
                    ))}
                  </select>
                  <div className="px-3 py-2 rounded-xl bg-[#07090e] border border-zinc-800/80 flex items-center justify-between gap-2 text-[11px] font-mono text-zinc-300">
                    <span className="truncate">
                      {activeVenueOrigin
                        ? `📍 ${activeVenueOrigin}`
                        : 'No street address or coordinates saved on this show'}
                    </span>
                  </div>
                </>
              ) : hasExplicitVenueProp ? (
                <div className="space-y-1.5">
                  <span className="text-[10px] font-mono font-bold uppercase tracking-widest text-purple-300 block">
                    📍 VENUE ANCHOR ACTIVE
                  </span>
                  <div className="w-full bg-[#111521] border border-zinc-800 rounded-xl px-3 py-2.5 text-xs font-mono text-zinc-200 break-words">
                    {venueAddress}
                  </div>
                </div>
              ) : (
                <div className="p-3 rounded-xl bg-[#07090e] border border-dashed border-zinc-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                  <p className="text-[10.5px] font-mono text-zinc-400">
                    No scheduled shows for this band yet. Use Roaming Mode for GPS or city search.
                  </p>
                  <button
                    type="button"
                    onClick={() => setOperationalMode('roaming')}
                    className="px-3 py-1.5 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/40 text-cyan-300 font-mono font-bold text-[10px] uppercase tracking-wider cursor-pointer shrink-0"
                  >
                    Switch to Roaming
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                aria-label="City, address, or coordinates"
                placeholder="City, state, venue address, or lat, lon..."
                value={sourceLocation}
                onChange={(e) => setSourceLocation(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    executeRealSearch();
                  }
                }}
                className="flex-1 min-w-0 bg-[#111521] border border-zinc-800 focus:border-cyan-400/70 rounded-xl px-3 py-2.5 text-xs text-white placeholder-zinc-500 focus:outline-none"
              />
              <button
                type="button"
                onClick={handleCaptureGPS}
                disabled={isCapturingGps}
                className="px-3.5 py-2.5 rounded-xl bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/45 text-cyan-200 font-mono font-bold text-[10.5px] uppercase tracking-wider flex items-center justify-center gap-1.5 cursor-pointer shrink-0 disabled:opacity-50 transition-colors"
              >
                <LocateFixed className={`w-3.5 h-3.5 ${isCapturingGps ? 'animate-spin' : ''}`} />
                <span>{isCapturingGps ? 'Locking GPS...' : 'Capture Live GPS'}</span>
              </button>
            </div>
          )}
        </div>

        {/* CATEGORY GRID, CUSTOM SUPPLIER & RADIUS FORM */}
        <form
          onSubmit={handleFormSubmit}
          className="bg-[#090b11] border border-zinc-800/90 rounded-2xl p-3.5 space-y-3"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] font-mono font-bold uppercase tracking-widest text-zinc-400 flex items-center gap-1.5">
              <Crosshair className="w-3.5 h-3.5 text-emerald-400" />
              <span>AMENITY CATEGORY</span>
            </span>
            {activeCategory === null ? (
              <span className="text-[9.5px] font-mono uppercase tracking-wider text-purple-300">
                All Categories Mode
              </span>
            ) : (
              <button
                type="button"
                onClick={() => setActiveCategory(null)}
                className="text-[9.5px] font-mono uppercase tracking-wider text-zinc-400 hover:text-purple-300 cursor-pointer"
              >
                Search All Categories
              </button>
            )}
          </div>

          {/* Responsive Wrapping Category Grid (No Horizontal Clipping) */}
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {AMENITY_CATEGORIES.map((cat) => {
              const isSelected = activeCategory === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => handleCategorySelect(cat.id)}
                  className={`px-2.5 py-2 rounded-xl border text-[10.5px] font-mono font-bold tracking-wide text-center transition-all cursor-pointer truncate ${
                    isSelected
                      ? cat.activeClass
                      : 'bg-[#111521] border-zinc-800 text-zinc-400 hover:text-zinc-200 hover:border-zinc-700'
                  }`}
                >
                  {cat.label}
                </button>
              );
            })}
          </div>

          {/* Optional Custom Supplier / Brand Filter */}
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              aria-label="Custom supplier or brand filter"
              placeholder="Optional supplier/brand (e.g. Guitar Center, Waffle House)..."
              value={customSearch}
              onChange={(e) => setCustomSearch(e.target.value)}
              className="w-full bg-[#111521] border border-zinc-800 focus:border-purple-500/70 rounded-xl py-2.5 pl-9 pr-8 text-xs text-white placeholder-zinc-500 focus:outline-none"
            />
            {customSearch && (
              <button
                type="button"
                aria-label="Clear custom search"
                onClick={() => setCustomSearch('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-white cursor-pointer p-0.5"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* Radius Selector Pills */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-zinc-400 mr-1">
                Radius:
              </span>
              {RADIUS_OPTIONS.map((miles) => (
                <button
                  key={miles}
                  type="button"
                  onClick={() => {
                    setRadialRangeMiles(miles);
                    if (hasSearchedOnce) {
                      executeRealSearch({ radiusMiles: miles });
                    }
                  }}
                  className={`px-2.5 py-1 rounded-lg border text-[10px] font-mono font-bold transition-all cursor-pointer ${
                    radialRangeMiles === miles
                      ? 'bg-emerald-500/20 border-emerald-400/70 text-emerald-200 shadow-[0_0_10px_rgba(16,185,129,0.2)]'
                      : 'bg-[#111521] border-zinc-800 text-zinc-400 hover:text-white'
                  }`}
                >
                  {miles} Mi
                </button>
              ))}
            </div>
          </div>

          {/* Submit CTA */}
          <button
            type="submit"
            disabled={isSearching}
            className="w-full py-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-black font-mono font-black text-xs uppercase tracking-[0.18em] flex items-center justify-center gap-2 cursor-pointer shadow-[0_0_20px_rgba(16,185,129,0.3)] disabled:opacity-50 disabled:cursor-not-allowed active:scale-[0.99] transition-all"
          >
            {isSearching ? (
              <>
                <RefreshCw className="w-4 h-4 animate-spin" />
                <span>SCANNING OVERPASS RADAR...</span>
              </>
            ) : (
              <>
                <Navigation className="w-4 h-4" />
                <span>FIND AMENITIES</span>
              </>
            )}
          </button>
        </form>

        {/* STATUS / ERROR BANNERS */}
        {searchError && (
          <div className="bg-rose-950/30 border border-rose-500/45 rounded-2xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs font-mono text-rose-200">
            <span>{searchError}</span>
            <button
              type="button"
              onClick={() => executeRealSearch()}
              className="px-3 py-1.5 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 border border-rose-400/50 text-rose-100 font-bold text-[10px] uppercase tracking-wider cursor-pointer shrink-0"
            >
              Retry Scan
            </button>
          </div>
        )}

        {searchStatus && !searchError && (
          <div className="bg-[#0b0d14] border border-zinc-800 rounded-xl px-3.5 py-2.5 flex items-center justify-between gap-2 text-[10.5px] font-mono text-zinc-300">
            <span className="flex items-center gap-2 truncate">
              <span
                className={`w-2 h-2 rounded-full shrink-0 ${
                  isSearching
                    ? 'bg-cyan-400 animate-ping'
                    : results.length > 0
                    ? 'bg-emerald-400'
                    : 'bg-amber-400'
                }`}
              />
              <span className="truncate">{searchStatus}</span>
            </span>
            {results.length === 0 && !isSearching && radialRangeMiles < 25 && (
              <button
                type="button"
                onClick={() => {
                  setRadialRangeMiles(25);
                  executeRealSearch({ radiusMiles: 25 });
                }}
                className="px-2.5 py-1 rounded-md bg-purple-500/20 border border-purple-400/50 text-purple-200 text-[9.5px] font-bold uppercase cursor-pointer shrink-0"
              >
                Expand 25 Mi
              </button>
            )}
          </div>
        )}

        {/* RESULTS LIST */}
        <div className="space-y-2.5">
          {results.map((res, i) => (
            <div
              key={`${res.id}-${i}`}
              className="bg-[#0b0d14] border border-zinc-800/90 hover:border-purple-500/45 rounded-2xl p-3.5 sm:p-4 space-y-3 transition-colors"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-sm font-bold text-white tracking-tight break-words">
                      {res.name}
                    </h3>
                    {res.categoryTag && (
                      <span className="text-[9.5px] font-mono uppercase px-2 py-0.5 rounded-md bg-purple-500/15 text-purple-300 border border-purple-500/35">
                        {res.categoryTag}
                      </span>
                    )}
                  </div>
                  <p className="text-xs font-mono text-zinc-400 break-words">{res.address}</p>
                  {res.openingHours && (
                    <p className="text-[10px] font-mono text-emerald-300 inline-flex items-center gap-1 pt-0.5">
                      <Clock className="w-3 h-3 shrink-0" />
                      <span>{res.openingHours}</span>
                    </p>
                  )}
                </div>

                <span className="px-2.5 py-1 rounded-lg bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 font-mono font-bold text-[10.5px] whitespace-nowrap shrink-0">
                  {res.distance}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-2.5 border-t border-zinc-800/80">
                <a
                  href={buildGoogleMapsPlaceUrl(res.lat, res.lon)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex-1 min-w-[130px] py-2 px-3 rounded-xl bg-[#111521] hover:bg-emerald-500/15 border border-zinc-800 hover:border-emerald-400/60 text-zinc-200 hover:text-emerald-200 font-mono font-bold text-[10.5px] uppercase tracking-wider flex items-center justify-center gap-1.5 transition-colors"
                >
                  <MapPin className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Google Maps</span>
                  <ExternalLink className="w-3 h-3 opacity-60" />
                </a>

                <a
                  href={buildAppleMapsPlaceUrl(res.lat, res.lon, res.name)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex-1 min-w-[130px] py-2 px-3 rounded-xl bg-[#111521] hover:bg-cyan-500/15 border border-zinc-800 hover:border-cyan-400/60 text-zinc-200 hover:text-cyan-200 font-mono font-bold text-[10.5px] uppercase tracking-wider flex items-center justify-center gap-1.5 transition-colors"
                >
                  <Navigation className="w-3.5 h-3.5 text-cyan-400" />
                  <span>Apple Maps</span>
                  <ExternalLink className="w-3 h-3 opacity-60" />
                </a>

                {res.phone && (
                  <a
                    href={`tel:${res.phone}`}
                    className="py-2 px-3 rounded-xl bg-[#111521] hover:bg-purple-500/15 border border-zinc-800 hover:border-purple-400/60 text-purple-200 font-mono font-bold text-[10.5px] uppercase tracking-wider flex items-center justify-center gap-1.5 transition-colors"
                  >
                    <Phone className="w-3.5 h-3.5 text-purple-400" />
                    <span>Call</span>
                  </a>
                )}
              </div>
            </div>
          ))}

          {!isSearching && !hasSearchedOnce && results.length === 0 && (
            <div className="p-6 rounded-2xl border border-dashed border-zinc-800 bg-[#07090e] text-center space-y-1.5">
              <Sparkles className="w-5 h-5 text-purple-400 mx-auto" />
              <p className="text-xs font-mono font-bold uppercase tracking-wider text-zinc-300">
                Ready for Sector Amenity Scan
              </p>
              <p className="text-[10.5px] font-mono text-zinc-500 max-w-md mx-auto">
                Pick a category or custom supplier above and tap FIND AMENITIES to locate nearby spots within your chosen radius.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
