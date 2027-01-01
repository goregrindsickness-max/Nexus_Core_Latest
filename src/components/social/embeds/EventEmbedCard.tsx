import React, { useState } from 'react';
import {
  Calendar,
  MapPin,
  EyeOff,
  Users,
  Check,
  Clock,
  Ticket,
  Navigation,
  CheckCircle2,
  ArrowUpRight,
} from 'lucide-react';
import { FeedPost } from '../TimelineFeed';
import {
  buildGoogleMapsSearchUrl,
  buildVenueMapsQuery,
} from '../../../utils/venueAddressUtils';

function formatDoorsTime(raw?: string): string {
  const value = String(raw || '').trim();
  if (!value) return '';
  if (/(am|pm)/i.test(value)) return value;
  const match = value.match(/^(\d{1,2}):(\d{2})/);
  if (!match) return value;
  const h = parseInt(match[1], 10);
  const m = match[2];
  if (Number.isNaN(h)) return value;
  const period = h >= 12 ? 'PM' : 'AM';
  const displayH = h % 12 === 0 ? 12 : h % 12;
  return `${displayH}:${m} ${period}`;
}

export interface EventEmbedCardProps {
  post?: FeedPost;
  postId?: string;
  eventData?: {
    id?: string;
    linkedEventId?: string;
    eventTitle?: string;
    title?: string;
    date?: string;
    rawDate?: string;
    doorsTime?: string;
    venue?: string;
    city?: string;
    isSecretLocation?: boolean;
    isConfirmedVenue?: boolean;
    isPromoterEvent?: boolean;
    flyerUrl?: string;
    category?: string;
    lineup?: string[];
    description?: string;
    rsvpCount?: number;
    interestedCount?: number;
    ticketPrice?: string;
    ticketUrl?: string;
  };
  isRsvped?: boolean;
  rsvpCount?: number;
  rsvpedEvents?: Record<string, boolean>;
  rsvpCounts?: Record<string, number>;
  onToggleRsvp?: (postId: string) => void;
  handleToggleRsvp?: (postId: string) => void;
  onViewEvent?: (showPayload: any) => void;
}

function parseCalendarPill(rawDate?: string, displayDate?: string): { month: string; day: string; full: string } {
  const source = String(rawDate || displayDate || '').trim();
  if (!source) {
    return { month: 'TBA', day: '--', full: 'Date TBA' };
  }

  // ISO YYYY-MM-DD
  const isoMatch = source.match(/\b(\d{4})[-/](\d{1,2})[-/](\d{1,2})\b/);
  if (isoMatch) {
    const y = parseInt(isoMatch[1], 10);
    const m = parseInt(isoMatch[2], 10);
    const d = parseInt(isoMatch[3], 10);
    const dt = new Date(y, m - 1, d);
    if (!Number.isNaN(dt.getTime())) {
      return {
        month: dt.toLocaleDateString(undefined, { month: 'short' }).toUpperCase(),
        day: String(d).padStart(2, '0'),
        full: dt.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }),
      };
    }
  }

  // Month name + day (e.g., "Dec 19, 2026" or "Saturday, Dec 19")
  const namedMatch = source.match(/\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?\s+(\d{1,2})\b/i);
  if (namedMatch) {
    return {
      month: namedMatch[1].slice(0, 3).toUpperCase(),
      day: String(parseInt(namedMatch[2], 10)).padStart(2, '0'),
      full: displayDate || source,
    };
  }

  const parsed = new Date(source);
  if (!Number.isNaN(parsed.getTime())) {
    return {
      month: parsed.toLocaleDateString(undefined, { month: 'short' }).toUpperCase(),
      day: String(parsed.getDate()).padStart(2, '0'),
      full: parsed.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' }),
    };
  }

  return { month: 'LIVE', day: '•', full: displayDate || source };
}

function isSafeExternalTicketUrl(url?: string): boolean {
  if (!url || typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!/^https?:\/\//i.test(trimmed)) return false;
  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host.endsWith('.local') ||
      parsed.searchParams.has('event')
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export const EventEmbedCard: React.FC<EventEmbedCardProps> = ({
  post,
  postId,
  eventData,
  isRsvped: propIsRsvped,
  rsvpCount: propRsvpCount,
  rsvpedEvents,
  rsvpCounts,
  onToggleRsvp,
  handleToggleRsvp,
  onViewEvent,
}) => {
  const [flyerBroken, setFlyerBroken] = useState(false);

  const actualPostId = postId || post?.id || '';
  const actualEventData = (eventData || post?.eventData) as EventEmbedCardProps['eventData'];

  if (!actualEventData) return null;

  const isRsvped =
    propIsRsvped !== undefined
      ? propIsRsvped
      : rsvpedEvents
      ? Boolean(rsvpedEvents[actualPostId])
      : false;

  const baseGoingCount =
    propRsvpCount !== undefined
      ? propRsvpCount
      : rsvpCounts && rsvpCounts[actualPostId] !== undefined
      ? rsvpCounts[actualPostId]
      : actualEventData.rsvpCount ?? 0;

  const goingCount = Math.max(0, Number(baseGoingCount) || 0);
  const interestedCount = actualEventData.interestedCount;

  const toggleHandler = onToggleRsvp || handleToggleRsvp || (() => {});

  const resolvedTitle =
    actualEventData.eventTitle || actualEventData.title || 'Live Show Announcement';
  const resolvedVenue = String(actualEventData.venue || '').trim();
  const resolvedCity = String(actualEventData.city || '').trim();
  const resolvedFlyer =
    !flyerBroken && typeof actualEventData.flyerUrl === 'string' && actualEventData.flyerUrl.trim()
      ? actualEventData.flyerUrl.trim()
      : '';

  const formattedDoors = actualEventData.doorsTime
    ? formatDoorsTime(actualEventData.doorsTime)
    : '';
  const datePill = parseCalendarPill(actualEventData.rawDate, actualEventData.date);

  const eventLocationInput = {
    venue_name: resolvedVenue,
    street_address:
      (actualEventData as any).venueAddress ||
      (actualEventData as any).venue_address ||
      (actualEventData as any).street_address,
    city: resolvedCity,
    state:
      (actualEventData as any).state ||
      (actualEventData as any).state_province,
    country: (actualEventData as any).country,
    lat: (actualEventData as any).lat,
    lng: (actualEventData as any).lng,
  };
  const mapsQuery = buildVenueMapsQuery(eventLocationInput);
  const mapsUrl = buildGoogleMapsSearchUrl(eventLocationInput) || '';

  const hasRealExternalTicketUrl = isSafeExternalTicketUrl(actualEventData.ticketUrl);

  const handleOpenExternalSafe = async (e: React.MouseEvent, targetUrl: string) => {
    e.stopPropagation();
    const win = window as any;
    if (win?.Capacitor?.Plugins?.Browser?.open) {
      e.preventDefault();
      try {
        await win.Capacitor.Plugins.Browser.open({ url: targetUrl });
      } catch {
        // Let fallback proceed if plugin fails
      }
    }
  };

  const handlePrimaryEventAction = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (onViewEvent) {
      onViewEvent({
        id: actualEventData.id || actualEventData.linkedEventId || (post as any)?.linked_event_id || actualPostId,
        headliner: resolvedTitle,
        name: resolvedTitle,
        show_name: resolvedTitle,
        date: actualEventData.date || datePill.full,
        rawDate: actualEventData.rawDate || actualEventData.date || '',
        doors_time: actualEventData.doorsTime || undefined,
        time: formattedDoors ? `Doors ${formattedDoors}` : undefined,
        venue: resolvedVenue || 'Venue TBA',
        venue_name: resolvedVenue || 'Venue TBA',
        city: resolvedCity,
        price: actualEventData.ticketPrice || undefined,
        ticket_url: hasRealExternalTicketUrl ? actualEventData.ticketUrl : undefined,
        external_ticket_url: hasRealExternalTicketUrl ? actualEventData.ticketUrl : undefined,
        flyer_url: resolvedFlyer || undefined,
        flyerUrl: resolvedFlyer || undefined,
        support_bands: Array.isArray(actualEventData.lineup) ? actualEventData.lineup.join(', ') : undefined,
        lineup: Array.isArray(actualEventData.lineup)
          ? actualEventData.lineup.map((b) => ({ band_name: b }))
          : undefined,
      });
      return;
    }

    if (hasRealExternalTicketUrl && actualEventData.ticketUrl) {
      const win = window as any;
      if (win?.Capacitor?.Plugins?.Browser?.open) {
        win.Capacitor.Plugins.Browser.open({ url: actualEventData.ticketUrl }).catch(() => {});
      } else {
        window.location.href = actualEventData.ticketUrl;
      }
    }
  };

  const lineupList = Array.isArray(actualEventData.lineup)
    ? actualEventData.lineup.filter((b) => typeof b === 'string' && b.trim().length > 0)
    : [];

  return (
    <div className="my-3 rounded-2xl bg-[#090a0f] border border-amber-500/25 hover:border-amber-400/45 overflow-hidden shadow-[0_12px_36px_rgba(0,0,0,0.65)] transition-all group/event">
      {/* Optional Flyer Hero Header */}
      {resolvedFlyer && (
        <div
          onClick={handlePrimaryEventAction}
          className="relative w-full aspect-[16/9] max-h-64 bg-[#0d1017] overflow-hidden border-b border-zinc-800/80 cursor-pointer"
        >
          <img
            src={resolvedFlyer}
            alt={resolvedTitle}
            referrerPolicy="no-referrer"
            onError={() => setFlyerBroken(true)}
            className="w-full h-full object-cover object-center group-hover/event:scale-[1.02] transition-transform duration-500"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#090a0f] via-[#090a0f]/25 to-transparent pointer-events-none" />
          {actualEventData.ticketPrice && (
            <span className="absolute top-3 right-3 px-2.5 py-1 rounded-lg bg-[#090a0f]/85 backdrop-blur-md border border-amber-400/40 text-amber-300 font-mono text-[11px] font-bold tabular-nums">
              {actualEventData.ticketPrice}
            </span>
          )}
        </div>
      )}

      {/* Main Card Body */}
      <div className="p-4 sm:p-5 space-y-4">
        {/* Top Row: Calendar Date Pill + Show Title + Venue Status Badge */}
        <div className="flex items-start gap-3.5">
          {/* Crisp Calendar Date Pill */}
          <div className="w-13 sm:w-14 rounded-xl bg-[#10131c] border border-amber-500/35 overflow-hidden shrink-0 text-center shadow-inner tabular-nums">
            <div className="bg-amber-400/15 border-b border-amber-500/25 py-0.5 text-[9px] font-mono font-black text-amber-300 uppercase tracking-widest">
              {datePill.month}
            </div>
            <div className="py-1.5 text-lg sm:text-xl font-black text-white font-mono leading-none">
              {datePill.day}
            </div>
          </div>

          {/* Title & Venue Metadata */}
          <div className="min-w-0 flex-1 space-y-1.5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2 min-w-0">
                {actualEventData.isSecretLocation ? (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-500/10 border border-amber-500/35 text-[10px] font-mono font-bold text-amber-300 uppercase tracking-wider">
                    <EyeOff className="w-3 h-3" />
                    Secret Location
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-500/10 border border-amber-500/30 text-[10px] font-mono font-bold text-amber-300 uppercase tracking-wider">
                    <CheckCircle2 className="w-3 h-3 text-amber-400" />
                    Confirmed Venue
                  </span>
                )}
                {!resolvedFlyer && actualEventData.ticketPrice && (
                  <span className="px-2 py-0.5 rounded-md bg-zinc-900 border border-zinc-800 text-[10px] font-mono font-bold text-zinc-200 tabular-nums">
                    {actualEventData.ticketPrice}
                  </span>
                )}
              </div>
            </div>

            <h4
              onClick={handlePrimaryEventAction}
              className="text-base sm:text-lg font-black text-white tracking-tight leading-snug hover:text-amber-300 transition-colors cursor-pointer"
            >
              {resolvedTitle}
            </h4>

            {/* Venue + City + Doors Time + Subtle Inline Map/Directions Icon */}
            <div className="flex items-center flex-wrap gap-x-2 gap-y-1 text-xs font-mono text-zinc-400">
              <span className="inline-flex items-center gap-1.5 text-zinc-200 font-semibold min-w-0">
                <MapPin className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                <span className="truncate">{resolvedVenue || 'Venue TBA'}</span>
                {mapsUrl && !actualEventData.isSecretLocation && (
                  <a
                    href={mapsUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={(e) => handleOpenExternalSafe(e, mapsUrl)}
                    title={`Directions to ${mapsQuery}`}
                    aria-label={`Open ${mapsQuery} in Google Maps`}
                    className="inline-flex items-center justify-center w-5 h-5 rounded-md bg-zinc-900 hover:bg-amber-400/15 border border-zinc-800 hover:border-amber-400/40 text-zinc-400 hover:text-amber-300 transition-colors shrink-0"
                  >
                    <Navigation className="w-2.5 h-2.5" />
                  </a>
                )}
              </span>

              {resolvedCity && (
                <>
                  <span className="text-zinc-700">•</span>
                  <span className="text-zinc-400">{resolvedCity}</span>
                </>
              )}

              {formattedDoors && (
                <>
                  <span className="text-zinc-700">•</span>
                  <span className="inline-flex items-center gap-1 text-zinc-400 tabular-nums">
                    <Clock className="w-3 h-3 text-zinc-500" />
                    Doors {formattedDoors}
                  </span>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Styled Lineup Chips */}
        {lineupList.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
            {lineupList.map((band, idx) => (
              <span
                key={`event-lineup-${band}-${idx}`}
                className="px-2.5 py-1 rounded-lg bg-[#11141e] border border-zinc-800/90 text-[11px] font-mono font-semibold text-zinc-200"
              >
                {band}
              </span>
            ))}
          </div>
        )}

        {/* Optional Short Description */}
        {actualEventData.description && (
          <p className="text-xs text-zinc-400 leading-relaxed">
            {actualEventData.description}
          </p>
        )}

        {/* Clean Footer: Going / Interested Counter + Primary Amber CTA & RSVP Toggle */}
        <div className="pt-3 border-t border-zinc-800/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs font-mono text-zinc-400 tabular-nums">
            <Users className="w-3.5 h-3.5 text-amber-400/90 shrink-0" />
            <span>
              <strong className="text-white font-bold">{goingCount}</strong>{' '}
              <span className="text-zinc-400 uppercase text-[10px] tracking-wider">Going</span>
              {typeof interestedCount === 'number' && interestedCount > 0 && (
                <>
                  <span className="mx-1.5 text-zinc-700">•</span>
                  <strong className="text-zinc-200 font-bold">{interestedCount}</strong>{' '}
                  <span className="text-zinc-500 uppercase text-[10px] tracking-wider">Interested</span>
                </>
              )}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                toggleHandler(actualPostId);
              }}
              className={`min-h-[38px] px-3.5 py-1.5 rounded-xl font-mono text-[11px] font-bold uppercase tracking-wider transition-all flex items-center justify-center gap-1.5 cursor-pointer border ${
                isRsvped
                  ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/50'
                  : 'bg-[#11141e] hover:bg-zinc-800 text-zinc-200 border-zinc-700/80 hover:border-zinc-600'
              }`}
            >
              {isRsvped ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Going</span>
                </>
              ) : (
                <>
                  <Calendar className="w-3.5 h-3.5 text-amber-400" />
                  <span>RSVP</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={handlePrimaryEventAction}
              className="min-h-[38px] px-4 py-1.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-black font-mono text-[11px] font-black uppercase tracking-wider transition-all flex items-center justify-center gap-1.5 cursor-pointer shadow-lg shadow-amber-500/20 active:scale-[0.98]"
            >
              {actualEventData.ticketPrice || hasRealExternalTicketUrl ? (
                <>
                  <Ticket className="w-3.5 h-3.5" />
                  <span>Get Tickets</span>
                </>
              ) : (
                <>
                  <span>View Event</span>
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
