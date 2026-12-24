import React, { useState, useMemo, useCallback } from 'react';
import {
  Flame,
  Calendar,
  MapPin,
  ChevronDown,
  ChevronUp,
  RefreshCw,
  Ticket,
  Search,
  Share2,
} from 'lucide-react';
import { authFetch } from '../../utils/apiConfig';
import {
  EXTREME_METAL_GENRES,
  DISCOVERY_DATE_RANGE_OPTIONS,
  DiscoveryDateRange,
  matchesDiscoveryDateRange,
  groupShowsByAttraction,
  normalizeExtremeMetalGenre,
} from '../../utils/eventDiscoveryUtils';
import { COUNTRIES, normalizeCountryCode } from '../../constants/location';
import {
  formatClockTime,
  formatCurrency,
  formatTimezoneShort,
  normalizeCurrencyCode,
  useLocalePreferences,
} from '../../utils/localePreferences';

interface ExtremeMetalDiscoveryFeedProps {
  shows: any[];
  onSyncedShows?: (shows: any[]) => void;
  onSelectShowForTickets?: (show: any) => void;
  onNotify?: (msg: string) => void;
}

export const ExtremeMetalDiscoveryFeed: React.FC<ExtremeMetalDiscoveryFeedProps> = ({
  shows,
  onSyncedShows,
  onSelectShowForTickets,
  onNotify,
}) => {
  const { preferences: localePrefs } = useLocalePreferences();
  const [selectedGenre, setSelectedGenre] = useState<string>('all');
  const [selectedCountry, setSelectedCountry] = useState<string>(() => {
    const normalized = normalizeCountryCode(localePrefs.country);
    return normalized && normalized !== 'OTHER' ? normalized : 'ALL';
  });
  const [dateRange, setDateRange] = useState<DiscoveryDateRange>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedSlugs, setExpandedSlugs] = useState<Set<string>>(new Set());
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [syncedExtraShows, setSyncedExtraShows] = useState<any[]>([]);

  const mergedShows = useMemo(() => {
    const byId = new Map<string, any>();
    for (const s of [...(shows || []), ...syncedExtraShows]) {
      if (!s) continue;
      const key = String(s.id || `${s.headliner || s.name}_${s.date || s.rawDate}`);
      if (!byId.has(key)) byId.set(key, s);
    }
    return Array.from(byId.values());
  }, [shows, syncedExtraShows]);

  const filteredGroups = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const filtered = mergedShows.filter((s) => {
      if (s.is_published === false || s.publication_status === 'embargoed_private') return false;
      const genre = normalizeExtremeMetalGenre(s.genre, `${s.headliner || ''} ${s.name || ''} ${s.festival_name || ''}`);
      if (selectedGenre !== 'all' && genre !== selectedGenre) return false;
      if (!matchesDiscoveryDateRange(s.rawDate || s.date || s.show_date, dateRange)) return false;
      if (selectedCountry !== 'ALL' && s.country) {
        const showCountry = normalizeCountryCode(s.country);
        if (showCountry && showCountry !== 'OTHER' && showCountry !== selectedCountry) return false;
      }
      if (q) {
        const hay = `${s.headliner || ''} ${s.name || ''} ${s.venue || ''} ${s.city || ''} ${s.state_province || ''} ${s.country || ''} ${genre} ${s.tour_name || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    return groupShowsByAttraction(filtered);
  }, [mergedShows, selectedGenre, selectedCountry, dateRange, searchQuery]);

  const toggleGroupExpand = (slug: string) => {
    setExpandedSlugs((prev) => {
      const next = new Set(prev);
      if (next.has(slug)) next.delete(slug);
      else next.add(slug);
      return next;
    });
  };

  const handleSyncDiscovery = useCallback(async () => {
    setIsSyncing(true);
    setSyncError(null);
    try {
      const res = await authFetch('/api/shows/sync-discovery', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          countryCode: selectedCountry === 'ALL' ? undefined : selectedCountry,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const msg = data.error || `Discovery sync failed (HTTP ${res.status}).`;
        console.error('[ExtremeMetalDiscoveryFeed] Sync discovery error:', msg);
        setSyncError(msg);
        onNotify?.(msg);
        return;
      }
      if (Array.isArray(data.shows)) {
        setSyncedExtraShows(data.shows);
        onSyncedShows?.(data.shows);
      }
      if (data.ticketmasterConfigured) {
        onNotify?.(
          `Discovery synced (${data.syncedExternalCount || 0} Metal/Hardcore/Punk tour dates merged).`
        );
      } else {
        onNotify?.(`Refreshed ${data.groups?.length || 0} underground tour attractions from Nexus Box Office.`);
      }
    } catch (err: any) {
      const msg = err?.message || 'Unable to sync tour discovery.';
      console.error('[ExtremeMetalDiscoveryFeed] Sync discovery exception:', err);
      setSyncError(msg);
      onNotify?.(msg);
    } finally {
      setIsSyncing(false);
    }
  }, [onNotify, onSyncedShows, selectedCountry]);

  return (
    <div className="space-y-3.5">
      {/* Top Controls Bar */}
      <div className="bg-[#121216] border border-zinc-800 rounded-xl p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Flame className="w-4 h-4 text-[#E11D48]" />
            <span className="text-xs font-mono font-black uppercase tracking-widest text-white">
              Extreme Metal & Underground Box Office
            </span>
          </div>
          <button
            type="button"
            disabled={isSyncing}
            onClick={handleSyncDiscovery}
            className="px-3 py-1.5 rounded-lg bg-[#18181b] hover:bg-zinc-800 border border-[#00ffcc]/40 text-[#00ffcc] text-[10px] font-mono font-bold uppercase tracking-wider flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3 h-3 ${isSyncing ? 'animate-spin' : ''}`} />
            {isSyncing ? 'Syncing Tours...' : 'Sync Tours'}
          </button>
        </div>

        {/* Search + Country + Date Range Row */}
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
          <div className="relative sm:col-span-2">
            <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search band, tour, venue, or city..."
              className="w-full bg-[#18181b] border border-zinc-800 focus:border-[#00ffcc] rounded-lg pl-9 pr-3 py-2 text-xs text-white placeholder:text-zinc-500 focus:outline-none"
            />
          </div>
          <select
            value={selectedCountry}
            onChange={(e) => setSelectedCountry(e.target.value)}
            aria-label="Filter by country or region"
            className="w-full bg-[#18181b] border border-zinc-800 focus:border-[#00ffcc] rounded-lg px-3 py-2 text-xs font-mono text-zinc-200 focus:outline-none [color-scheme:dark]"
          >
            <option value="ALL">All Countries / Global</option>
            {COUNTRIES.filter((c) => c.code !== 'OTHER').map((c) => (
              <option key={c.code} value={c.code}>
                {c.name} ({c.code})
              </option>
            ))}
          </select>
          <select
            value={dateRange}
            onChange={(e) => setDateRange(e.target.value as DiscoveryDateRange)}
            aria-label="Filter by date range"
            className="w-full bg-[#18181b] border border-zinc-800 focus:border-[#00ffcc] rounded-lg px-3 py-2 text-xs font-mono text-zinc-200 focus:outline-none [color-scheme:dark]"
          >
            {DISCOVERY_DATE_RANGE_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        {/* Extreme Metal Subgenre Selector */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          <button
            type="button"
            onClick={() => setSelectedGenre('all')}
            className={`shrink-0 px-2.5 py-1.5 rounded-md text-[10px] font-mono font-bold uppercase tracking-wider border cursor-pointer transition-colors ${
              selectedGenre === 'all'
                ? 'bg-[#00ffcc] text-black border-[#00ffcc]'
                : 'bg-[#18181b] text-zinc-400 border-zinc-800 hover:text-white'
            }`}
          >
            All Extreme
          </button>
          {EXTREME_METAL_GENRES.map((genre) => (
            <button
              key={genre}
              type="button"
              onClick={() => setSelectedGenre(genre)}
              className={`shrink-0 px-2.5 py-1.5 rounded-md text-[10px] font-mono font-bold uppercase tracking-wider border cursor-pointer transition-colors ${
                selectedGenre === genre
                  ? 'bg-[#A855F7]/25 text-purple-200 border-[#A855F7]'
                  : 'bg-[#18181b] text-zinc-400 border-zinc-800 hover:text-white'
              }`}
            >
              {genre}
            </button>
          ))}
        </div>
      </div>

      {syncError && (
        <div className="bg-rose-950/40 border border-rose-500/40 rounded-xl p-3 flex flex-wrap items-center justify-between gap-2 text-xs font-mono text-rose-200">
          <span>Unable to sync discovery feed: {syncError}</span>
          <button
            type="button"
            disabled={isSyncing}
            onClick={handleSyncDiscovery}
            className="px-2.5 py-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 border border-rose-400/50 text-rose-100 text-[10px] font-bold uppercase cursor-pointer disabled:opacity-50"
          >
            Retry
          </button>
        </div>
      )}

      {/* Attraction-Grouped Results */}
      {filteredGroups.length === 0 ? (
        <div className="bg-[#121216] border border-zinc-800 rounded-xl p-8 text-center space-y-2.5">
          <Calendar className="w-8 h-8 text-zinc-600 mx-auto" />
          <div className="text-xs font-mono uppercase text-zinc-400">
            No underground shows match those filters.
          </div>
          {selectedCountry !== 'ALL' && (
            <button
              type="button"
              onClick={() => setSelectedCountry('ALL')}
              className="px-3 py-1.5 rounded-lg bg-[#18181b] hover:bg-zinc-800 border border-[#00ffcc]/40 text-[#00ffcc] text-[10px] font-mono font-bold uppercase cursor-pointer"
            >
              Show All Countries
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          {filteredGroups.map((group) => {
            const isExpanded = expandedSlugs.has(group.tour_group_slug);
            const nextStop = group.nextStop;
            return (
              <div
                key={group.tour_group_slug}
                className="bg-[#18181b] border border-zinc-800 hover:border-zinc-700 rounded-xl overflow-hidden transition-colors"
              >
                <div className="p-4 space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2 mb-1">
                        <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-[#A855F7]">
                          {group.genre}
                        </span>
                        {group.moreDatesCount > 0 && (
                          <button
                            type="button"
                            onClick={() => toggleGroupExpand(group.tour_group_slug)}
                            className="px-2 py-0.5 rounded bg-[#00ffcc]/10 border border-[#00ffcc]/40 text-[#00ffcc] text-[10px] font-mono font-extrabold uppercase tracking-wider inline-flex items-center gap-1 cursor-pointer"
                          >
                            +{group.moreDatesCount} more {group.moreDatesCount === 1 ? 'date' : 'dates'}
                            {isExpanded ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                          </button>
                        )}
                        {nextStop?.share_earn_enabled && (
                          <span className="px-2 py-0.5 rounded bg-[#E11D48]/15 border border-[#E11D48]/40 text-rose-300 text-[10px] font-mono font-bold uppercase inline-flex items-center gap-1">
                            <Share2 className="w-2.5 h-2.5" />
                            Share & Earn {Number(nextStop.share_earn_commission_pct) || 5}%
                          </span>
                        )}
                      </div>
                      <h4 className="text-base font-black text-white truncate">{group.headliner}</h4>
                      {group.tour_name && group.tour_name !== group.headliner && (
                        <div className="text-xs text-zinc-400 truncate">{group.tour_name}</div>
                      )}
                    </div>
                    <div className="text-right shrink-0 font-mono">
                      <div className="text-sm font-black text-[#00ffcc] tabular-nums">
                        {typeof nextStop?.price === 'number'
                          ? formatCurrency(nextStop.price, normalizeCurrencyCode(nextStop?.currency || localePrefs.currency))
                          : nextStop?.price || formatCurrency(25, normalizeCurrencyCode(nextStop?.currency || localePrefs.currency))}
                      </div>
                      <div className="text-[10px] text-zinc-500 uppercase">Next Stop</div>
                    </div>
                  </div>

                  {/* Next Local Stop Strip */}
                  <div className="bg-[#121216] border border-zinc-800/90 rounded-lg p-3 flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-zinc-100 flex items-center gap-1.5">
                        <MapPin className="w-3.5 h-3.5 text-[#E11D48] shrink-0" />
                        <span className="truncate">
                          {nextStop?.venue || nextStop?.name || 'Venue TBA'} — {nextStop?.city || 'City TBA'}
                          {nextStop?.state_province ? `, ${nextStop.state_province}` : ''}
                        </span>
                      </div>
                      <div className="text-[11px] font-mono text-zinc-400 mt-0.5">
                        {nextStop?.rawDate || nextStop?.date || 'Date TBA'}
                        {nextStop?.doors_time
                          ? ` • Doors ${formatClockTime(nextStop.doors_time, localePrefs.timeFormat)}${
                              nextStop?.timezone ? ` ${formatTimezoneShort(nextStop.timezone)}` : ''
                            }`
                          : ''}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onSelectShowForTickets?.(nextStop)}
                      className="px-3.5 py-2 rounded-lg bg-[#00ffcc] hover:bg-[#33ffd6] text-black text-[11px] font-mono font-extrabold uppercase tracking-wider inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Ticket className="w-3.5 h-3.5" /> Tickets
                    </button>
                  </div>
                </div>

                {/* Expandable Multi-City Tour Routing List */}
                {isExpanded && group.dates.length > 1 && (
                  <div className="border-t border-zinc-800 bg-[#09090b] px-4 py-3 space-y-2">
                    <div className="text-[10px] font-mono font-bold uppercase tracking-widest text-zinc-500">
                      Full Tour Routing ({group.dates.length} Stops)
                    </div>
                    <div className="divide-y divide-zinc-900">
                      {group.dates.map((stop: any) => (
                        <div
                          key={stop.id}
                          className="py-2 flex items-center justify-between gap-3 text-xs"
                        >
                          <div className="min-w-0">
                            <div className="font-mono font-bold text-zinc-200">
                              {stop.rawDate || stop.date || 'TBA'} •{' '}
                              <span className="text-white">
                                {stop.city || 'City TBA'}
                                {stop.state_province ? `, ${stop.state_province}` : ''}
                              </span>
                            </div>
                            <div className="text-[11px] text-zinc-500 truncate">
                              {stop.venue || stop.name || 'Venue TBA'}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => onSelectShowForTickets?.(stop)}
                            className="shrink-0 px-3 py-1.5 rounded-md bg-[#18181b] hover:bg-zinc-800 border border-[#00ffcc]/40 text-[#00ffcc] text-[10px] font-mono font-bold uppercase cursor-pointer"
                          >
                            {stop.price || 'Tickets'}
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default ExtremeMetalDiscoveryFeed;
