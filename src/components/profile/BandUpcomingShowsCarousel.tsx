import React from 'react';
import { Calendar, ChevronLeft, ChevronRight, MapPin, ArrowUpRight } from 'lucide-react';
import {
  getLocalTodayIso,
  getShowDateBadgeParts,
} from '../../utils/showDisplayUtils';

export interface BandUpcomingShowItem {
  id?: string | number;
  date?: string;
  show_date?: string;
  end_date?: string;
  headliner?: string;
  name?: string;
  show_name?: string;
  title?: string;
  festival_name?: string;
  tour_name?: string;
  venue?: string;
  venue_name?: string;
  city?: string;
  state_province?: string;
  country?: string;
  flyer_url?: string;
  flyerUrl?: string;
  image_url?: string;
  cover_url?: string;
  _startRaw?: string;
  _endRaw?: string | null;
  _billingRole?: 'headliner' | 'support' | 'promoter' | null;
  _lineup?: string[];
  _isMultiDay?: boolean;
  _spanDays?: number;
  _formattedDate?: string;
  [key: string]: any;
}

interface BandUpcomingShowsCarouselProps {
  upcomingShows: BandUpcomingShowItem[];
  bandName?: string | null;
  isModalOpen?: boolean;
  onOpenShowCalendar: (show?: BandUpcomingShowItem) => void;
  onJumpToEvents: () => void;
}

const AUTO_ADVANCE_MS = 4600;
const TOUCH_RESUME_DELAY_MS = 4000;

export const BandUpcomingShowsCarousel: React.FC<BandUpcomingShowsCarouselProps> = ({
  upcomingShows,
  bandName,
  isModalOpen = false,
  onOpenShowCalendar,
  onJumpToEvents,
}) => {
  const trackRef = React.useRef<HTMLDivElement | null>(null);
  const isPausedRef = React.useRef<boolean>(false);
  const touchResumeTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const [activeIndex, setActiveIndex] = React.useState<number>(0);
  const [failedFlyerUrls, setFailedFlyerUrls] = React.useState<Record<string, true>>({});

  const total = Array.isArray(upcomingShows) ? upcomingShows.length : 0;
  const hasMultiple = total > 1;

  // Reset active card index whenever the show list identity changes
  const listSignature = React.useMemo(
    () =>
      (upcomingShows || [])
        .map((s, idx) => String(s?.id ?? `${s?._startRaw || s?.date || idx}`))
        .join('|'),
    [upcomingShows]
  );

  React.useEffect(() => {
    setActiveIndex(0);
    if (trackRef.current) {
      trackRef.current.scrollTo({ left: 0, behavior: 'auto' });
    }
  }, [listSignature]);

  React.useEffect(() => {
    return () => {
      if (touchResumeTimerRef.current) {
        clearTimeout(touchResumeTimerRef.current);
      }
    };
  }, []);

  const scrollToCardIndex = React.useCallback(
    (targetIdx: number) => {
      const container = trackRef.current;
      if (!container || total <= 1) return;
      const normalized = ((targetIdx % total) + total) % total;
      const cards = container.querySelectorAll<HTMLElement>('[data-show-carousel-card="true"]');
      const targetCard = cards[normalized];
      if (targetCard) {
        container.scrollTo({
          left: targetCard.offsetLeft,
          behavior: 'smooth',
        });
      } else {
        const approxStep = Math.max(280, Math.floor(container.clientWidth * 0.85));
        container.scrollTo({
          left: normalized * approxStep,
          behavior: 'smooth',
        });
      }
      setActiveIndex(normalized);
    },
    [total]
  );

  const handleTrackScroll = React.useCallback(() => {
    const container = trackRef.current;
    if (!container || total <= 1) return;
    const cards = container.querySelectorAll<HTMLElement>('[data-show-carousel-card="true"]');
    if (!cards.length) return;
    const scrollLeft = container.scrollLeft;
    let closestIdx = 0;
    let minDiff = Infinity;
    cards.forEach((card, idx) => {
      const diff = Math.abs(card.offsetLeft - scrollLeft);
      if (diff < minDiff) {
        minDiff = diff;
        closestIdx = idx;
      }
    });
    setActiveIndex(closestIdx);
  }, [total]);

  // Gentle auto-rotation respecting prefers-reduced-motion, hover/touch pause, and modal state
  React.useEffect(() => {
    if (!hasMultiple || isModalOpen) return;
    if (
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      return;
    }

    const timer = window.setInterval(() => {
      if (isPausedRef.current) return;
      const container = trackRef.current;
      if (!container) return;
      const maxScroll = container.scrollWidth - container.clientWidth;
      if (maxScroll <= 12) return;

      const cards = container.querySelectorAll<HTMLElement>('[data-show-carousel-card="true"]');
      if (!cards.length) return;

      const currentLeft = container.scrollLeft;
      let currentIdx = 0;
      let minDiff = Infinity;
      cards.forEach((card, idx) => {
        const diff = Math.abs(card.offsetLeft - currentLeft);
        if (diff < minDiff) {
          minDiff = diff;
          currentIdx = idx;
        }
      });

      const atEnd = currentLeft >= maxScroll - 16 || currentIdx >= cards.length - 1;
      const nextIdx = atEnd ? 0 : currentIdx + 1;
      const nextCard = cards[nextIdx];
      if (nextCard) {
        container.scrollTo({ left: nextCard.offsetLeft, behavior: 'smooth' });
        setActiveIndex(nextIdx);
      }
    }, AUTO_ADVANCE_MS);

    return () => window.clearInterval(timer);
  }, [hasMultiple, isModalOpen, listSignature]);

  if (total === 0) return null;

  const todayIso = getLocalTodayIso();
  const normalizedBandName = String(bandName || '').toLowerCase().trim();
  const fallbackTourFlyer =
    upcomingShows
      .map((s) => s.flyer_url || s.flyerUrl || s.image_url || s.cover_url)
      .find((url) => typeof url === 'string' && url.trim().length > 0 && !failedFlyerUrls[url]) || '';

  return (
    <section
      aria-label="Upcoming Shows"
      className="mt-4 text-left"
      onMouseEnter={() => {
        isPausedRef.current = true;
      }}
      onMouseLeave={() => {
        isPausedRef.current = false;
      }}
      onFocusCapture={() => {
        isPausedRef.current = true;
      }}
      onBlurCapture={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          isPausedRef.current = false;
        }
      }}
    >
      {/* Header Row */}
      <div className="flex items-center justify-between gap-2 mb-2.5 pb-1.5 border-b border-zinc-800/80">
        <div className="flex items-center gap-1.5 min-w-0">
          <Calendar className="w-3.5 h-3.5 text-yellow-400 shrink-0" />
          <span className="text-[10px] font-mono font-black text-yellow-400 uppercase tracking-widest truncate">
            {total === 1 ? 'Next Upcoming Show' : 'Upcoming Shows'}
          </span>
          {hasMultiple && (
            <span className="text-[9px] font-mono text-zinc-500 tabular-nums shrink-0">
              {Math.min(activeIndex + 1, total)} / {total}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {hasMultiple && (
            <div className="flex items-center gap-1">
              <button
                type="button"
                aria-label="Previous upcoming show"
                onClick={() => scrollToCardIndex(activeIndex - 1)}
                className="w-6 h-6 rounded-md bg-zinc-900/90 hover:bg-zinc-800 border border-zinc-800 hover:border-yellow-500/40 text-zinc-400 hover:text-yellow-300 flex items-center justify-center transition-colors cursor-pointer"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                aria-label="Next upcoming show"
                onClick={() => scrollToCardIndex(activeIndex + 1)}
                className="w-6 h-6 rounded-md bg-zinc-900/90 hover:bg-zinc-800 border border-zinc-800 hover:border-yellow-500/40 text-zinc-400 hover:text-yellow-300 flex items-center justify-center transition-colors cursor-pointer"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={onJumpToEvents}
            className="text-[9px] font-mono font-bold text-yellow-300/90 hover:text-yellow-200 uppercase tracking-wider flex items-center gap-1 cursor-pointer transition-colors whitespace-nowrap pl-1"
          >
            <span>
              {total} {total === 1 ? 'Date' : 'Dates'}
            </span>
            <span className="text-zinc-600" aria-hidden="true">
              ·
            </span>
            <span>All</span>
            <span aria-hidden="true">→</span>
          </button>
        </div>
      </div>

      {/* Horizontal Snap-Scroll Track */}
      <div
        ref={trackRef}
        data-no-swipe-back="true"
        onScroll={handleTrackScroll}
        onTouchStart={() => {
          if (touchResumeTimerRef.current) clearTimeout(touchResumeTimerRef.current);
          isPausedRef.current = true;
        }}
        onTouchEnd={() => {
          if (touchResumeTimerRef.current) clearTimeout(touchResumeTimerRef.current);
          touchResumeTimerRef.current = setTimeout(() => {
            isPausedRef.current = false;
          }, TOUCH_RESUME_DELAY_MS);
        }}
        className={`flex gap-3 overflow-x-auto pb-2.5 pt-0.5 scrollbar-thin scrollbar-thumb-zinc-800 scrollbar-track-transparent snap-x snap-mandatory ${
          hasMultiple ? '' : 'overflow-x-visible'
        }`}
      >
        {upcomingShows.map((show, idx) => {
          const startRaw = show._startRaw || show.date || show.show_date || '';
          const endRaw = show._endRaw || show.end_date || null;
          const badgeParts = getShowDateBadgeParts(startRaw, endRaw, show._formattedDate);
          const startIso = String(startRaw).slice(0, 10);
          const endIso = String(endRaw || '').slice(0, 10);
          const isHappeningNow = Boolean(
            show._isMultiDay && startIso && endIso && todayIso >= startIso && todayIso <= endIso
          );
          const isTonight = Boolean(startIso && startIso === todayIso && !isHappeningNow);

          const showTitle =
            show.festival_name ||
            show.tour_name ||
            show.name ||
            show.show_name ||
            show.title ||
            show.headliner ||
            'Confirmed Live Date';

          const venueName = show.venue_name || show.venue || 'TBA Venue';
          const cityLabel = show.city
            ? show.state_province
              ? `${show.city}, ${show.state_province}`
              : show.country && show.country !== 'USA' && show.country !== 'US'
                ? `${show.city}, ${show.country}`
                : show.city
            : '';

          const otherActs = (Array.isArray(show._lineup) ? show._lineup : []).filter(
            (act: string) =>
              !normalizedBandName ||
              String(act || '').toLowerCase().trim() !== normalizedBandName
          );

          const candidateFlyer =
            show.flyer_url ||
            show.flyerUrl ||
            show.image_url ||
            show.cover_url ||
            fallbackTourFlyer ||
            (String(showTitle || show.headliner || '')
              .toLowerCase()
              .includes('dying fetus')
              ? '/assets/aistudio/image_4f16032b.png'
              : '');

          const activeFlyerUrl =
            candidateFlyer && !failedFlyerUrls[candidateFlyer] ? candidateFlyer : '';

          // Clean unboxed single-line kicker (no stacked pill badges)
          const kickerParts: Array<{ text: string; tone: string }> = [];
          if (isHappeningNow) {
            kickerParts.push({ text: 'Happening Now', tone: 'text-red-400' });
          } else if (isTonight) {
            kickerParts.push({ text: 'Tonight', tone: 'text-red-400' });
          } else if (idx === 0) {
            kickerParts.push({ text: 'Next Show', tone: 'text-yellow-400' });
          }

          if (show._billingRole === 'headliner') {
            kickerParts.push({ text: 'Headliner', tone: 'text-amber-300' });
          } else if (show._billingRole === 'support') {
            kickerParts.push({ text: 'Support', tone: 'text-cyan-300' });
          }

          if (show._isMultiDay && show._spanDays) {
            kickerParts.push({ text: `${show._spanDays}-Day Fest`, tone: 'text-zinc-300' });
          }

          if (kickerParts.length === 0) {
            kickerParts.push({ text: 'Confirmed Live Date', tone: 'text-zinc-400' });
          }

          const cardKey = show.id ? `upcoming-carousel-${show.id}-${idx}` : `upcoming-carousel-${idx}`;

          return (
            <button
              key={cardKey}
              type="button"
              data-show-carousel-card="true"
              onClick={() => onOpenShowCalendar(show)}
              className={`${
                hasMultiple ? 'w-[276px] sm:w-[296px] shrink-0' : 'w-full'
              } text-left relative rounded-xl border border-zinc-800/90 hover:border-yellow-500/45 bg-gradient-to-br from-[#12131a] via-[#0c0d13] to-[#08090d] overflow-hidden snap-start group transition-all duration-200 cursor-pointer shadow-md hover:shadow-yellow-950/20 focus:outline-none focus-visible:ring-2 focus-visible:ring-yellow-400/60`}
            >
              {/* Optional Poster Backdrop + Scrim */}
              {activeFlyerUrl ? (
                <>
                  <img
                    src={activeFlyerUrl}
                    alt=""
                    loading="lazy"
                    decoding="async"
                    referrerPolicy="no-referrer"
                    onError={() => {
                      setFailedFlyerUrls((prev) =>
                        prev[activeFlyerUrl] ? prev : { ...prev, [activeFlyerUrl]: true }
                      );
                    }}
                    className="absolute inset-0 w-full h-full object-cover opacity-30 group-hover:opacity-40 group-hover:scale-[1.03] transition-all duration-500 pointer-events-none"
                  />
                  <div className="absolute inset-0 bg-gradient-to-r from-[#090a0f]/95 via-[#090a0f]/84 to-[#090a0f]/70 pointer-events-none" />
                </>
              ) : (
                <div
                  className="absolute inset-0 bg-[radial-gradient(ellipse_at_top_right,rgba(234,179,8,0.09),transparent_60%)] pointer-events-none"
                  aria-hidden="true"
                />
              )}

              <div className="relative z-10 p-3 flex items-start gap-3">
                {/* Date Block (tabular-nums) */}
                <div className="shrink-0 min-w-[54px] text-center bg-zinc-950/90 backdrop-blur-sm border border-yellow-500/30 group-hover:border-yellow-400/55 rounded-lg px-2 py-1.5 transition-colors">
                  <div className="text-[9px] font-mono font-black uppercase text-yellow-400 leading-none tracking-wider">
                    {badgeParts.month}
                  </div>
                  <div className="text-[15px] font-black text-white font-mono tabular-nums leading-tight mt-0.5 whitespace-nowrap">
                    {badgeParts.day}
                  </div>
                  <div className="text-[8px] font-mono tabular-nums text-zinc-400 leading-none mt-0.5">
                    {badgeParts.year}
                  </div>
                </div>

                {/* Metadata Stack */}
                <div className="min-w-0 flex-1 space-y-1">
                  {/* Single-line unboxed kicker */}
                  <div className="text-[9px] font-mono font-bold uppercase tracking-wider truncate flex items-center gap-1.5">
                    {kickerParts.map((part, pIdx) => (
                      <React.Fragment key={`${part.text}-${pIdx}`}>
                        {pIdx > 0 && (
                          <span className="text-zinc-600" aria-hidden="true">
                            ·
                          </span>
                        )}
                        <span className={part.tone}>{part.text}</span>
                      </React.Fragment>
                    ))}
                  </div>

                  {/* Show / Tour / Festival Title */}
                  <h4
                    className="text-xs font-black text-white uppercase tracking-tight font-mono truncate group-hover:text-yellow-300 transition-colors"
                    title={showTitle}
                  >
                    {showTitle}
                  </h4>

                  {/* Venue & City */}
                  <div className="text-[10px] font-mono text-zinc-200 flex items-center gap-1.5 min-w-0">
                    <MapPin className="w-3 h-3 text-amber-400 shrink-0" />
                    <span className="truncate min-w-0 flex-1">
                      <span className="font-bold text-amber-300/95">{venueName}</span>
                      {cityLabel && (
                        <>
                          <span className="text-zinc-500 mx-1">·</span>
                          <span className="text-zinc-300">{cityLabel}</span>
                        </>
                      )}
                    </span>
                  </div>

                  {/* Support / Lineup + Details Cue */}
                  <div className="flex items-center justify-between gap-2 pt-0.5">
                    <span className="text-[9px] font-mono text-zinc-400 truncate min-w-0">
                      {otherActs.length > 0
                        ? `w/ ${otherActs.slice(0, 2).join(', ')}${otherActs.length > 2 ? ` +${otherActs.length - 2}` : ''}`
                        : show._formattedDate || 'RSVP & Details'}
                    </span>
                    <span className="text-[9px] font-mono font-black uppercase tracking-wider text-yellow-400/90 group-hover:text-yellow-300 shrink-0 inline-flex items-center gap-0.5">
                      <span>RSVP</span>
                      <ArrowUpRight className="w-3 h-3" />
                    </span>
                  </div>
                </div>
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
};
