import React, { useMemo, useState } from 'react';
import { ChevronDown, ChevronLeft, ChevronRight, MapPin, Building2, Star, Clock, Plus, Check, RefreshCw, Trash2, AlertTriangle } from 'lucide-react';
import { formatTimeTo12h, isPastShowDate, formatShowDate } from '../../utils/socialFeedUtils';
import {
  isShowEmbargoedOrDraft,
  formatSupportActsPreview,
  getEffectiveShowEndDate,
  isShowPastOrEnded,
  formatShowDateRange,
  isMultiDayShow,
  getMultiDaySpanDays,
  buildUpcomingShowsAndCities,
  isUpcomingFestivalShow,
  UPCOMING_CAROUSEL_MAX_FEATURED,
  type GeoCoords,
} from '../../utils/showDisplayUtils';
import { tourPackageManager } from '../../lib/tourPackageManager';
import { getCurrentCoordinates } from '../../services/locationService';
import {
  getCommunityShowDisplayTitle,
  getCommunityShowPreviewLineup,
} from '../../utils/festivalDisplayHelpers';
import { sortShowsChronologically } from '../../utils/showChronologicalSort';

export interface LiveTonightGig {
  id: string;
  headliner: string;
  name?: string;
  show_name?: string;
  festival_name?: string;
  tour_name?: string;
  is_festival?: boolean;
  isFestival?: boolean;
  isMultiDayFest?: boolean;
  show_type?: string;
  category?: string;
  format?: string;
  venue: string;
  time: string;
  date?: string;
  rawDate?: string;
  show_date?: string;
  end_date?: string;
  endDate?: string;
  additional_notes?: any;
  city?: string;
  distance?: string;
  isFollowed?: boolean;
  ticketUrl?: string;
  external_ticket_url?: string;
  ticket_url?: string;
  price?: string;
  presale_price?: string;
  day_of_show_price?: string;
  ticketsAvailable?: boolean;
  ticketStatus?: string;
  hasTickets?: boolean;
}

export interface UpcomingShowsCarouselProps {
  isLiveTonightOpen: boolean;
  setIsLiveTonightOpen: (open: boolean) => void;
  liveEvents: LiveTonightGig[];
  onSelectLiveTonight: (gig: LiveTonightGig) => void;
  onCheckoutTicket?: (gig: LiveTonightGig) => void;
  filterHideTicketPresales?: boolean;
  setFilterHideTicketPresales?: (val: boolean) => void;
  filterShowFollowedOnly?: boolean;
  setFilterShowFollowedOnly?: (val: boolean) => void;
  filterShowMerchDropsOnlyFromFollowed?: boolean;
  setFilterShowMerchDropsOnlyFromFollowed?: (val: boolean) => void;
  onOpenMapModal?: () => void;
  onOpenArchivesModal?: () => void;
  onOpenShowCreator?: () => void;
  onEditShow?: (gig: LiveTonightGig) => void;
  onDeleteGig?: (gig: LiveTonightGig) => void;
  portalRole?: string;
  userProfile?: any;
  discoverProfiles?: any[];
  allProfiles?: any[];
  onToggleFollow?: (profile: any) => void;
  onSelectProfile?: (profile: any) => void;
  triggerNotification?: (msg: string) => void;
  showsLoadError?: string | null;
  onRetryShows?: () => void;
  isLoadingShows?: boolean;
  pendingLocalCount?: number;
  pendingLocalShows?: any[];
  isSyncingPending?: boolean;
  syncProgressText?: string | null;
  syncStatusError?: string | null;
  onSyncPendingShows?: () => void;
  onEditPendingShow?: (show: any) => void;
  onDiscardPendingShow?: (show: any) => void;
}

export const UpcomingShowsCarousel: React.FC<UpcomingShowsCarouselProps> = ({
  isLiveTonightOpen,
  setIsLiveTonightOpen,
  liveEvents = [],
  onSelectLiveTonight,
  onOpenMapModal,
  onOpenShowCreator,
  portalRole = 'band',
  userProfile,
  showsLoadError = null,
  onRetryShows,
  isLoadingShows = false,
  pendingLocalCount = 0,
  pendingLocalShows = [],
  isSyncingPending = false,
  syncProgressText = null,
  syncStatusError = null,
  onSyncPendingShows,
  onEditPendingShow,
  onDiscardPendingShow,
}) => {
  const activeWorkspace = (
    portalRole && !['industry_pro', ''].includes(portalRole.toLowerCase())
      ? portalRole
      : userProfile?.active_workspace || portalRole || ''
  ).toLowerCase();
  const isBand = activeWorkspace === 'band';
  const isPromoter = activeWorkspace === 'promoter';
  const isLabel = activeWorkspace === 'label';
  const isCreative = activeWorkspace === 'creative';
  const isFan = activeWorkspace === 'fan_only' || activeWorkspace === 'fan';
  const isIndustryPro = !isBand && !isPromoter && !isFan && !isLabel && !isCreative;

  const scrollRef = React.useRef<HTMLDivElement>(null);
  const isHoveredRef = React.useRef(false);

  const [selectedCity, setSelectedCity] = useState<string>('ALL');
  const [showPendingDrafts, setShowPendingDrafts] = useState(false);
  const [gpsCoords, setGpsCoords] = useState<GeoCoords | null>(() => {
    try {
      const raw = localStorage.getItem('nexus_user_gps_coords');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed.lat === 'number' && typeof parsed.lng === 'number') {
          return { lat: parsed.lat, lng: parsed.lng };
        }
      }
    } catch {}
    return null;
  });

  React.useEffect(() => {
    let mounted = true;
    getCurrentCoordinates({ enableHighAccuracy: false, timeout: 8000 })
      .then((res) => {
        if (!mounted || !res) return;
        const coords = { lat: res.latitude, lng: res.longitude };
        setGpsCoords(coords);
        try {
          localStorage.setItem('nexus_user_gps_coords', JSON.stringify(coords));
        } catch {}
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, []);

  const [rsvpedIds, setRsvpedIds] = useState<Set<string>>(() => {
    try {
      const raw = localStorage.getItem('nexus_rsvped_events_v1');
      const parsed = raw ? JSON.parse(raw) : [];
      return new Set(Array.isArray(parsed) ? parsed.map(String) : []);
    } catch {
      return new Set();
    }
  });

  React.useEffect(() => {
    const syncRsvps = () => {
      try {
        const raw = localStorage.getItem('nexus_rsvped_events_v1');
        const parsed = raw ? JSON.parse(raw) : [];
        setRsvpedIds(new Set(Array.isArray(parsed) ? parsed.map(String) : []));
      } catch {}
    };
    window.addEventListener('nexus_rsvp_updated', syncRsvps as EventListener);
    window.addEventListener('storage', syncRsvps);
    return () => {
      window.removeEventListener('nexus_rsvp_updated', syncRsvps as EventListener);
      window.removeEventListener('storage', syncRsvps);
    };
  }, []);

  const {
    allValidUpcomingGigs,
    featuredByProximityGigs: uniqueLiveEvents,
    availableCities,
    cityCounts,
    filteredGigs: rawFilteredGigs,
    totalFeaturedCount,
    totalFilteredCount,
  } = useMemo(() => {
    return buildUpcomingShowsAndCities<LiveTonightGig>({
      liveEvents,
      userProfile,
      selectedCity,
      gpsCoords,
      activeTours: tourPackageManager.getAllTours(),
      maxFeatured: UPCOMING_CAROUSEL_MAX_FEATURED,
    });
  }, [liveEvents, userProfile, selectedCity, gpsCoords]);

  const filteredGigs = useMemo(
    () => sortShowsChronologically(rawFilteredGigs),
    [rawFilteredGigs]
  );

  const isAllCitiesFilter = !selectedCity || selectedCity.trim().toLowerCase() === 'all';
  const totalUpcomingForView = isAllCitiesFilter
    ? Math.max(totalFeaturedCount, allValidUpcomingGigs.length)
    : totalFilteredCount;
  const overflowCount = Math.max(
    0,
    (isAllCitiesFilter ? totalFeaturedCount : totalFilteredCount) - filteredGigs.length
  );
  const showSeeAllTrailingCard =
    Boolean(onOpenMapModal) && totalUpcomingForView > UPCOMING_CAROUSEL_MAX_FEATURED;

  const getGigCountdownBadge = (gig: LiveTonightGig) => {
    const dateStr = (gig.date || '').toLowerCase().trim();
    const timeStr = (gig.time || '').toLowerCase().trim();

    if (dateStr === 'tonight' || timeStr.includes('tonight')) {
      return { text: '🔥 TONIGHT', style: 'bg-rose-950/80 border-rose-500/60 text-rose-300 animate-pulse font-bold' };
    }
    if (dateStr === 'tomorrow') {
      return { text: '⚡ TOMORROW', style: 'bg-amber-950/70 border-amber-500/60 text-amber-300 font-bold' };
    }

    const rawEnd = getEffectiveShowEndDate(gig);
    const rawSource = String(gig.rawDate || gig.show_date || gig.date || '').trim();
    if (rawSource) {
      try {
        let gigDate: Date | null = null;
        const isoMatch = rawSource.match(/\b(\d{4})[-/](\d{1,2})[-/](\d{1,2})\b/);
        if (isoMatch) {
          gigDate = new Date(parseInt(isoMatch[1], 10), parseInt(isoMatch[2], 10) - 1, parseInt(isoMatch[3], 10));
        } else if (/\b(20\d{2})\b/.test(rawSource)) {
          const parsed = new Date(rawSource);
          if (!isNaN(parsed.getTime())) gigDate = parsed;
        }
        let endDateObj: Date | null = null;
        if (rawEnd) {
          const endIso = rawEnd.match(/\b(\d{4})[-/](\d{1,2})[-/](\d{1,2})\b/);
          if (endIso) {
            endDateObj = new Date(parseInt(endIso[1], 10), parseInt(endIso[2], 10) - 1, parseInt(endIso[3], 10));
          }
        }
        if (gigDate && !isNaN(gigDate.getTime())) {
          gigDate.setHours(0, 0, 0, 0);
          const today = new Date();
          today.setHours(0, 0, 0, 0);
          if (endDateObj) {
            endDateObj.setHours(0, 0, 0, 0);
            if (today >= gigDate && today <= endDateObj) {
              return { text: '🔥 HAPPENING NOW', style: 'bg-rose-950/80 border-rose-500/60 text-rose-300 animate-pulse font-bold' };
            }
          }
          const diffDays = Math.round((gigDate.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
          if (diffDays === 0) return { text: '🔥 TONIGHT', style: 'bg-rose-950/80 border-rose-500/60 text-rose-300 animate-pulse font-bold' };
          if (diffDays === 1) return { text: '⚡ TOMORROW', style: 'bg-amber-950/70 border-amber-500/60 text-amber-300 font-bold' };
          if (diffDays > 1 && diffDays <= 7) return { text: `⏳ IN ${diffDays} DAYS`, style: 'bg-cyan-950/70 border-cyan-500/50 text-cyan-300 font-bold' };
        }
      } catch {}
    }

    return null;
  };

  React.useEffect(() => {
    if (!isLiveTonightOpen || filteredGigs.length <= 1) return;
    const el = scrollRef.current;
    if (!el) return;

    const intervalId = setInterval(() => {
      if (!scrollRef.current || isHoveredRef.current) return;
      const target = scrollRef.current;
      const maxScroll = target.scrollWidth - target.clientWidth;
      if (maxScroll <= 0) return;

      if (target.scrollLeft >= maxScroll - 15) {
        target.scrollTo({ left: 0, behavior: 'smooth' });
      } else {
        target.scrollBy({ left: 240, behavior: 'smooth' });
      }
    }, 3500);

    return () => {
      clearInterval(intervalId);
    };
  }, [isLiveTonightOpen, filteredGigs.length]);

  return (
    <div className={`w-full border-b ${
      isCreative
        ? 'bg-[#090a0f]/95 border-pink-500/20'
        : 'bg-black/60 border-zinc-900'
    }`}>
      <div className={`py-2.5 pl-1 sm:pl-0 border-t ${
        isCreative ? 'border-pink-500/15' : 'border-zinc-900/60'
      }`}>
        <div
          className="px-4 mb-2 flex items-center justify-between gap-2 cursor-pointer select-none"
          onClick={() => setIsLiveTonightOpen(!isLiveTonightOpen)}
        >
          <div className="flex items-center gap-2 min-w-0">
            <div
              className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                isLiveTonightOpen
                  ? isBand
                    ? 'bg-[#39ff14] shadow-[0_0_8px_#39ff14] animate-pulse'
                    : isPromoter
                    ? 'bg-yellow-400 animate-pulse'
                    : isLabel
                    ? 'bg-orange-500 shadow-[0_0_8px_rgba(249,115,22,0.85)] animate-pulse'
                    : isCreative
                    ? 'bg-pink-500 shadow-[0_0_8px_rgba(236,72,153,0.9)] animate-pulse'
                    : isFan
                    ? 'bg-cyan-400 animate-pulse'
                    : 'bg-purple-400 shadow-[0_0_8px_rgba(168,85,247,0.8)] animate-pulse'
                  : 'bg-zinc-600'
              }`}
            />
            <span
              className={`text-xs font-black uppercase tracking-widest truncate ${
                isLiveTonightOpen
                  ? isBand
                    ? 'text-[#39ff14]'
                    : isPromoter
                    ? 'text-yellow-400'
                    : isLabel
                    ? 'text-orange-400'
                    : isCreative
                    ? 'text-pink-400'
                    : isFan
                    ? 'text-cyan-400'
                    : 'text-purple-400'
                  : 'text-zinc-500'
              }`}
            >
              Upcoming Shows
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0 pr-5 sm:pr-0">
            {onOpenMapModal && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenMapModal();
                }}
                className={`inline-flex items-center gap-0.5 text-[10px] font-mono font-bold uppercase tracking-wider transition-colors cursor-pointer whitespace-nowrap ${
                  isLabel || isPromoter
                    ? 'text-amber-400/90 hover:text-amber-300'
                    : isCreative
                    ? 'text-pink-400/90 hover:text-pink-300'
                    : 'text-cyan-400/85 hover:text-cyan-300'
                }`}
                title="Explore all upcoming events, single shows, multi-city tours, and scene archives"
              >
                <span>All Events</span>
                <ChevronRight className="w-3 h-3" />
              </button>
            )}
            <ChevronDown
              className={`w-4 h-4 text-zinc-400 transition-transform duration-300 ${
                isLiveTonightOpen ? 'rotate-180' : ''
              }`}
            />
          </div>
        </div>

        <div className="pl-4 pr-9 sm:px-4 mb-2.5 flex items-center justify-between gap-2">
          {availableCities.length > 0 ? (
            <div
              onClick={(e) => e.stopPropagation()}
              className="flex-1 max-w-[230px] sm:max-w-none flex items-center bg-zinc-900/90 border border-amber-500/50 hover:border-amber-400 rounded-lg px-2 py-1.5 text-[11px] font-mono font-bold text-amber-300 shadow-sm transition-all min-w-0"
            >
              <select
                value={selectedCity}
                onChange={(e) => setSelectedCity(e.target.value)}
                className="w-full bg-transparent text-amber-300 font-mono font-bold focus:outline-none cursor-pointer text-[10.5px] sm:text-[11px] truncate"
              >
                <option value="ALL" className="bg-zinc-950 text-white">
                  📍 Nearest to You • {uniqueLiveEvents.length} Featured / {allValidUpcomingGigs.length} Dates
                </option>
                {availableCities.map(c => (
                  <option key={c} value={c} className="bg-zinc-950 text-white">
                    {c}{cityCounts[c] ? ` (${cityCounts[c]})` : ''}
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <div />
          )}

          {onOpenShowCreator && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onOpenShowCreator();
              }}
              className={`shrink-0 min-h-[36px] sm:min-h-[40px] inline-flex items-center gap-1 rounded-lg px-2.5 sm:px-3.5 py-1.5 text-[10.5px] sm:text-[11px] font-mono font-black uppercase tracking-wider text-black transition-all cursor-pointer active:scale-95 whitespace-nowrap ${
                isLabel
                  ? 'bg-gradient-to-r from-orange-500 to-amber-500 hover:from-orange-400 hover:to-amber-400 border border-amber-400/70 shadow-[0_0_14px_rgba(249,115,22,0.35)]'
                  : isPromoter
                  ? 'bg-gradient-to-r from-amber-400 to-yellow-400 hover:from-amber-300 hover:to-yellow-300 border border-yellow-300/80 shadow-[0_0_14px_rgba(245,158,11,0.32)]'
                  : 'bg-[#00ffcc] hover:bg-[#33ffd6] border border-[#00ffcc] shadow-[0_0_14px_rgba(0,255,204,0.32)]'
              }`}
            >
              <Plus className="w-3.5 h-3.5 shrink-0" strokeWidth={2.75} />
              <span>Post Show</span>
            </button>
          )}
        </div>

        {(pendingLocalCount > 0 || syncStatusError) && (
          <div className="mx-4 mb-2 px-3 py-2 rounded-lg bg-[#111116] border border-amber-500/35 flex flex-col gap-1.5 text-[10.5px] font-mono text-amber-200">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="min-w-0 leading-snug tabular-nums">
                {isSyncingPending && syncProgressText
                  ? syncProgressText
                  : pendingLocalCount > 0
                  ? `${pendingLocalCount} local draft${pendingLocalCount === 1 ? '' : 's'} pending cloud sync (excluded from public count)`
                  : 'Local sync status'}
              </span>
              <div className="flex items-center gap-1.5 shrink-0">
                {pendingLocalShows.length > 0 && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setShowPendingDrafts((prev) => !prev);
                    }}
                    className="px-2 py-1 rounded-md bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 text-[10px] font-semibold uppercase tracking-wider cursor-pointer transition-colors"
                  >
                    {showPendingDrafts ? 'Hide Drafts' : `View ${pendingLocalShows.length}`}
                  </button>
                )}
                {onSyncPendingShows && pendingLocalCount > 0 && (
                  <button
                    type="button"
                    disabled={isSyncingPending}
                    onClick={(e) => {
                      e.stopPropagation();
                      onSyncPendingShows();
                    }}
                    className="px-2.5 py-1 rounded-md bg-amber-500/15 hover:bg-amber-500/25 disabled:opacity-60 border border-amber-500/40 text-amber-200 text-[10px] font-semibold uppercase tracking-wider cursor-pointer shrink-0 transition-colors inline-flex items-center gap-1.5"
                  >
                    {isSyncingPending && <RefreshCw className="w-3 h-3 animate-spin" />}
                    <span>{isSyncingPending ? (syncProgressText ? 'Syncing…' : 'Starting…') : 'Sync Local Shows'}</span>
                  </button>
                )}
              </div>
            </div>
            {syncStatusError && !isSyncingPending && (
              <span className="text-[10px] text-rose-300 leading-snug">
                Last sync failed: {syncStatusError}
              </span>
            )}
            {showPendingDrafts && pendingLocalShows.length > 0 && (
              <div className="mt-1 pt-2 border-t border-amber-500/20 flex flex-col gap-1.5 max-h-64 overflow-y-auto">
                {pendingLocalShows.map((draft, idx) => {
                  const title = String(draft?.headliner || draft?.band_name || draft?.name || draft?.show_name || 'Untitled Show').trim();
                  const venue = String(draft?.venue_name || draft?.venue || 'No venue').trim();
                  const city = String(draft?.city || draft?.state_province || '').trim();
                  const rawDate = String(draft?.date || draft?.show_date || '').trim();
                  const isBadDate = Boolean(rawDate && !/^\d{4}-\d{2}-\d{2}/.test(rawDate));
                  const errMsg = String(draft?._lastSyncError || '').trim();
                  return (
                    <div
                      key={String(draft?.id || idx)}
                      className="rounded-md bg-zinc-950/90 border border-zinc-800 px-2.5 py-2 flex flex-col gap-1"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-[11px] font-bold text-zinc-100 truncate">{title}</div>
                          <div className="text-[10px] text-zinc-400 truncate">
                            {venue}{city ? ` · ${city}` : ''}
                          </div>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          {onEditPendingShow && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onEditPendingShow(draft);
                              }}
                              className="px-2 py-0.5 rounded bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/40 text-cyan-200 text-[9.5px] font-semibold uppercase cursor-pointer"
                            >
                              Edit
                            </button>
                          )}
                          {onDiscardPendingShow && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onDiscardPendingShow(draft);
                              }}
                              aria-label={`Delete local draft ${title}`}
                              className="p-1 rounded bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/40 text-rose-200 cursor-pointer"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      </div>
                      <div className={`text-[10px] flex items-center gap-1 ${isBadDate ? 'text-rose-300 font-semibold' : 'text-zinc-400'}`}>
                        {isBadDate && <AlertTriangle className="w-3 h-3 shrink-0" />}
                        <span>
                          Date: {rawDate ? `"${rawDate}"` : 'missing'}
                          {isBadDate ? ' (invalid — needs YYYY-MM-DD)' : ''}
                        </span>
                      </div>
                      {errMsg && (
                        <div className="text-[9.5px] text-rose-300/90 leading-snug break-words">
                          Error: {errMsg}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {showsLoadError && (
          <div className="mx-4 mb-2 px-3 py-2 rounded-lg bg-rose-950/50 border border-rose-500/40 flex flex-wrap items-center justify-between gap-2 text-[10.5px] font-mono text-rose-200">
            <span className="min-w-0 truncate">Could not load upcoming shows: {showsLoadError}</span>
            {onRetryShows && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onRetryShows();
                }}
                className="px-2.5 py-1 rounded bg-rose-500/20 hover:bg-rose-500/30 border border-rose-400/50 text-rose-100 text-[10px] font-bold uppercase cursor-pointer shrink-0"
              >
                Retry
              </button>
            )}
          </div>
        )}

        {isLiveTonightOpen && (
          <>
            {filteredGigs.length === 0 ? (() => {
              if (isLoadingShows) {
                return (
                  <div className="mx-4 my-2 p-4 rounded-xl bg-zinc-950/80 border border-zinc-800 text-center flex items-center justify-center gap-2 text-[11px] font-mono text-zinc-300">
                    <RefreshCw className="w-3.5 h-3.5 animate-spin text-amber-400" />
                    <span>Loading upcoming shows…</span>
                  </div>
                );
              }
              const isAllFilter = !selectedCity || selectedCity.trim().toLowerCase() === 'all';
              return (
                <div className="mx-4 my-2 p-3.5 rounded-xl bg-zinc-950/80 border border-dashed border-amber-500/40 text-center space-y-2">
                  <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-950/60 text-amber-300 border border-amber-500/40 text-[10px] font-mono font-bold">
                    <MapPin className="w-3 h-3 text-amber-400" />
                    {isAllFilter ? 'No upcoming shows listed yet' : `No shows currently listed for ${selectedCity}`}
                  </div>
                  <p className="text-[10px] font-mono text-zinc-400 max-w-sm mx-auto">
                    {isAllFilter
                      ? 'Be the first to post a local gig, venue flyer, or tour date!'
                      : `Be the first to submit a local gig, venue flyer, or tour date in ${selectedCity}!`}
                  </p>
                  {onOpenShowCreator && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpenShowCreator();
                      }}
                      className="px-3.5 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-black font-mono font-black text-[10px] uppercase tracking-wider inline-flex items-center gap-1.5 cursor-pointer shadow-md"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>{isAllFilter ? 'Post a Show' : `Post Show in ${selectedCity}`}</span>
                    </button>
                  )}
                </div>
              );
            })() : (
              <div className="relative group/carousel">
                {filteredGigs.length > 1 && (
                  <>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        scrollRef.current?.scrollBy({ left: -290, behavior: 'smooth' });
                      }}
                      aria-label="Scroll shows left"
                      className="hidden sm:flex absolute left-1.5 top-1/2 -translate-y-1/2 z-20 w-9 h-9 rounded-full bg-black/85 hover:bg-zinc-900 border border-zinc-700/80 text-white items-center justify-center shadow-xl opacity-0 group-hover/carousel:opacity-100 transition-opacity cursor-pointer"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        scrollRef.current?.scrollBy({ left: 290, behavior: 'smooth' });
                      }}
                      aria-label="Scroll shows right"
                      className="hidden sm:flex absolute right-1.5 top-1/2 -translate-y-1/2 z-20 w-9 h-9 rounded-full bg-black/85 hover:bg-zinc-900 border border-zinc-700/80 text-white items-center justify-center shadow-xl opacity-0 group-hover/carousel:opacity-100 transition-opacity cursor-pointer"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </>
                )}
              <div
                ref={scrollRef}
                onMouseEnter={() => { isHoveredRef.current = true; }}
                onMouseLeave={() => { isHoveredRef.current = false; }}
                onTouchStart={() => { isHoveredRef.current = true; }}
                onTouchEnd={() => { isHoveredRef.current = false; }}
                className="overflow-x-auto no-scrollbar px-4 flex gap-3 pb-1 animate-in slide-in-from-top-2 fade-in duration-200 scroll-smooth"
              >
                {filteredGigs.map((gig, idx) => {
                  const isTonight = gig.date?.toLowerCase() === 'tonight' || (!gig.date && gig.time.toLowerCase().includes('tonight'));
                  const isTomorrow = gig.date?.toLowerCase() === 'tomorrow';
                  const formattedTime = formatTimeTo12h(gig.time);
                  const countdownBadge = getGigCountdownBadge(gig);
                  const rawFlyer = (gig as any).flyer_url || (gig as any).flyerUrl || (gig as any).image_url || (gig as any).cover_url;
                  const flyerUrl = (typeof rawFlyer === 'string' && !rawFlyer.includes('photo-1514525253161-7a46d19cd819') && !rawFlyer.includes('photo-1470225620780-dba8ba36b745') && !rawFlyer.includes('photo-1516450360452-9312f5e86fc7')) ? rawFlyer : undefined;
                  const cardTitle = getCommunityShowDisplayTitle(gig, gig.headliner || 'Live Show');
                  const supportPreview = getCommunityShowPreviewLineup(gig, 2);
                  
                  return (
                    <div
                      key={`gig-${gig.id}-${idx}`}
                      className={`w-[258px] sm:w-[274px] max-w-[274px] shrink-0 bg-[#090a0f] border rounded-xl px-2.5 py-2 flex items-center gap-3 shadow-lg shadow-black/50 transition-all group cursor-pointer relative overflow-hidden ${
                        isBand
                          ? 'border-[#39ff14]/60 hover:border-[#39ff14] bg-gradient-to-r from-[#39ff14]/10 to-[#0a0c10] shadow-[0_0_12px_rgba(57,255,20,0.15)]'
                          : isLabel
                          ? 'border-orange-500/60 hover:border-amber-400 bg-gradient-to-r from-orange-950/30 to-[#0a0c10] shadow-[0_0_14px_rgba(249,115,22,0.18)]'
                          : isCreative
                          ? 'border-pink-500/65 hover:border-fuchsia-400 bg-gradient-to-r from-pink-950/35 via-[#180715] to-[#090a0f] shadow-[0_0_14px_rgba(236,72,153,0.22)]'
                          : isIndustryPro
                          ? 'border-purple-500/70 hover:border-purple-400 bg-gradient-to-r from-purple-950/40 via-[#130826] to-[#0a0c10] shadow-[0_0_14px_rgba(168,85,247,0.25)]'
                          : isPromoter
                          ? 'border-yellow-500/60 hover:border-yellow-400 bg-gradient-to-r from-yellow-950/20 to-[#0a0c10]'
                          : isFan
                          ? 'border-cyan-500/60 hover:border-cyan-400 bg-gradient-to-r from-cyan-950/20 to-[#0a0c10]'
                          : gig.isFollowed 
                          ? 'border-amber-500/50 hover:border-amber-400/80 bg-gradient-to-r from-amber-950/20 to-[#0a0c10]' 
                          : 'border-zinc-800 hover:border-zinc-700'
                      }`}
                      onClick={() => onSelectLiveTonight(gig)}
                    >
                      {flyerUrl && (
                        <div className="absolute inset-0 z-0 pointer-events-none overflow-hidden rounded-xl">
                          <img
                            src={flyerUrl}
                            alt=""
                            aria-hidden="true"
                            loading="lazy"
                            decoding="async"
                            className="w-full h-full object-cover object-center opacity-[0.22] group-hover:opacity-[0.27] transition-opacity duration-300"
                            referrerPolicy="no-referrer"
                          />
                          <div className="absolute inset-0 bg-gradient-to-r from-[#0a0c10]/80 via-[#0a0c10]/55 to-[#0a0c10]/80" />
                        </div>
                      )}
                      <div className="w-14 h-[68px] sm:w-[60px] sm:h-[72px] rounded-lg bg-zinc-950 border border-zinc-800 flex items-center justify-center shrink-0 overflow-hidden relative z-10 shadow-inner">
                        {flyerUrl ? (
                          <img src={flyerUrl} alt={cardTitle} loading="lazy" decoding="async" className="w-full h-full object-cover" referrerPolicy="no-referrer" />
                        ) : (
                          <div className="flex flex-col items-center justify-center text-amber-400">
                            <Building2 className="w-5 h-5 text-amber-400" />
                          </div>
                        )}
                      </div>

                      <div className="flex-1 space-y-0.5 min-w-0 overflow-hidden pl-0.5 relative z-10">
                        <div className="flex items-center gap-1 min-w-0 flex-wrap">
                          <div
                            className={`text-xs font-black text-white uppercase tracking-wide ${
                              isBand ? 'group-hover:text-[#39ff14]' : isLabel ? 'group-hover:text-orange-300' : isCreative ? 'group-hover:text-pink-300' : isIndustryPro ? 'group-hover:text-purple-300' : 'group-hover:text-rose-400'
                            } transition-colors truncate max-w-full`}
                            title={cardTitle}
                          >
                            {cardTitle}
                          </div>

                          {countdownBadge && (
                            <span className={`text-[8px] font-mono px-1.5 py-0.2 rounded border shrink-0 whitespace-nowrap ${countdownBadge.style}`}>
                              {countdownBadge.text}
                            </span>
                          )}

                          {gig.isFollowed && (
                            <span className="inline-flex items-center gap-0.5 text-[8px] font-mono font-bold px-1.5 py-0.2 rounded bg-amber-500/20 text-amber-300 border border-amber-500/40 shrink-0 whitespace-nowrap">
                              <Star className="w-2 h-2 fill-amber-300" /> Following
                            </span>
                          )}

                          {rsvpedIds.has(String(gig.id)) && (
                            <span className="inline-flex items-center gap-0.5 text-[8px] font-mono font-bold px-1.5 py-0.2 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 shrink-0 whitespace-nowrap">
                              <Check className="w-2.5 h-2.5" /> Going
                            </span>
                          )}

                          {isUpcomingFestivalShow(gig) && !isMultiDayShow(gig) && (
                            <span className="text-[8px] font-mono font-bold px-1.5 py-0.2 rounded border bg-amber-950/70 border-amber-500/50 text-amber-300 shrink-0 whitespace-nowrap uppercase">
                              Fest
                            </span>
                          )}

                          {(gig.date || gig.rawDate) && (!countdownBadge || isMultiDayShow(gig)) && (
                            <span className={`text-[8.5px] font-mono font-bold px-1.5 py-0.2 rounded border shrink-0 whitespace-nowrap ${
                              isMultiDayShow(gig)
                                ? 'bg-amber-950/70 border-amber-500/50 text-amber-300'
                                : isTonight 
                                ? isBand ? 'bg-emerald-950/70 border-emerald-500/50 text-emerald-300 animate-pulse' : isCreative ? 'bg-pink-950/80 border-pink-500/60 text-pink-200 animate-pulse' : isIndustryPro ? 'bg-purple-950/80 border-purple-500/60 text-purple-200 animate-pulse' : 'bg-rose-950/70 border-rose-500/50 text-rose-300 animate-pulse' 
                                : isTomorrow
                                ? 'bg-amber-950/60 border-amber-500/50 text-amber-300'
                                : 'bg-zinc-900 border-zinc-800 text-zinc-300'
                            }`}>
                              {isMultiDayShow(gig)
                                ? `${formatShowDateRange(gig.rawDate || gig.date, getEffectiveShowEndDate(gig))} (${getMultiDaySpanDays(gig.rawDate || gig.date, getEffectiveShowEndDate(gig))}d)`
                                : formatShowDate(gig.date)}
                            </span>
                          )}
                        </div>

                        {supportPreview && (
                          <div
                            className="text-[9px] font-mono text-zinc-300/85 truncate leading-tight"
                            title={supportPreview}
                          >
                            {supportPreview}
                          </div>
                        )}

                        <div className="text-[9px] text-zinc-400 flex items-center gap-1 font-mono min-w-0">
                          <MapPin className={`w-2.5 h-2.5 ${isBand ? 'text-[#39ff14]' : isLabel ? 'text-orange-400' : isCreative ? 'text-pink-400' : isIndustryPro ? 'text-purple-400' : 'text-rose-500'} shrink-0`} /> 
                          <span className="truncate flex-1 min-w-0">{gig.venue}{gig.city ? ` • ${gig.city}` : ''}</span>
                          {gig.distance && (
                            <span className={`${isLabel ? 'text-amber-300' : 'text-[#00ffcc]'} shrink-0 whitespace-nowrap`}>({gig.distance})</span>
                          )}
                        </div>

                        <div className="text-[8.5px] text-zinc-300 flex items-center gap-1 font-mono min-w-0">
                          <Clock className="w-2.5 h-2.5 text-zinc-500 shrink-0" />
                          <span className="truncate">{formattedTime}</span>
                          {gig.price && (
                            <span className="text-emerald-400 font-bold ml-1 shrink-0 whitespace-nowrap">{gig.price}</span>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}

                {showSeeAllTrailingCard && onOpenMapModal && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onOpenMapModal();
                    }}
                    className={`w-[168px] sm:w-[184px] shrink-0 bg-[#0d0d11] hover:bg-[#111116] border rounded-xl px-3 py-2 flex flex-col items-center justify-center gap-1 text-center transition-colors cursor-pointer group ${
                      isBand
                        ? 'border-white/[0.08] hover:border-[#39ff14]/60 text-[#39ff14]'
                        : isLabel
                        ? 'border-white/[0.08] hover:border-orange-400/60 text-orange-400'
                        : isPromoter
                        ? 'border-white/[0.08] hover:border-amber-400/60 text-amber-400'
                        : isCreative
                        ? 'border-white/[0.08] hover:border-pink-400/60 text-pink-400'
                        : isFan
                        ? 'border-white/[0.08] hover:border-cyan-400/60 text-cyan-400'
                        : 'border-white/[0.08] hover:border-purple-400/60 text-purple-300'
                    }`}
                  >
                    <span className="inline-flex items-center gap-1 text-[11px] font-mono font-black uppercase tracking-wider whitespace-nowrap">
                      <span>See All Events →</span>
                    </span>
                    <span className="text-[9.5px] font-mono text-zinc-400 tabular-nums">
                      {overflowCount > 0
                        ? `+${overflowCount} more • ${allValidUpcomingGigs.length} dates`
                        : `${allValidUpcomingGigs.length} upcoming dates`}
                    </span>
                  </button>
                )}
              </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
};

// Alias for backward compatibility
export const SubViewControlPanels = UpcomingShowsCarousel;
export type SubViewControlPanelsProps = UpcomingShowsCarouselProps;

export default UpcomingShowsCarousel;
