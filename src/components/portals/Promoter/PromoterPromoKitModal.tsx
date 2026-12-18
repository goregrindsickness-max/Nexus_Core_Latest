import React, { useMemo, useState } from 'react';
import {
  X,
  Megaphone,
  Copy,
  Check,
  Link2,
  Share2,
  Send,
  Sparkles,
  Calendar,
  MapPin,
  Clock,
  Ticket,
} from 'lucide-react';
import { Offer, UserProfile } from '../../../types';
import {
  useLocalePreferences,
  formatCurrency,
  normalizeCurrencyCode,
  formatClockTime,
  formatDateWithPreference,
} from '../../../utils/localePreferences';

interface PromoterPromoKitModalProps {
  isOpen: boolean;
  onClose: () => void;
  eventData: any | null;
  userProfile: UserProfile;
  offers?: Offer[];
  onPublishToSocial?: (eventData: any, customCaption: string) => void;
  onLaunchStreetTeamRun?: (prefill: {
    showId?: string;
    title?: string;
    city?: string;
    state?: string;
    venue?: string;
    date?: string;
  }) => void;
  triggerNotification?: (msg: string) => void;
}

export default function PromoterPromoKitModal({
  isOpen,
  onClose,
  eventData,
  userProfile,
  offers = [],
  onPublishToSocial,
  onLaunchStreetTeamRun,
  triggerNotification,
}: PromoterPromoKitModalProps) {
  const { prefs: localePrefs } = useLocalePreferences();
  const [tone, setTone] = useState<'hype' | 'press'>('hype');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [customCaption, setCustomCaption] = useState<string | null>(null);

  const orig = eventData?.original || eventData || {};
  const eventId = String(eventData?.id || orig?.id || '');
  const eventName = eventData?.name || orig?.festival_name || orig?.name || 'Live Show';
  const eventDateRaw = eventData?.dateString || orig?.date || '';
  const eventDate = eventDateRaw
    ? formatDateWithPreference(eventDateRaw, localePrefs.dateFormat, 'numeric')
    : 'Date TBA';
  const venueName = eventData?.venueName || orig?.venue_name || orig?.venue || 'Venue TBA';
  const city = orig?.city || userProfile?.promoter_metadata?.home_venue?.city || '';
  const state = orig?.state_province || orig?.state || userProfile?.promoter_metadata?.home_venue?.state || '';
  const locationLabel = [city, state].filter(Boolean).join(', ');
  const doorsTime = formatClockTime(
    eventData?.times?.doors || orig?.doors_time || '19:00',
    localePrefs.timeFormat
  );
  const showStart = formatClockTime(
    eventData?.times?.set_time || orig?.show_start || orig?.set_time || '20:00',
    localePrefs.timeFormat
  );
  const activeCurrency = normalizeCurrencyCode(
    orig?.settlement_currency || orig?.currency || localePrefs.currency
  );
  const ticketPrice = Number(orig?.ticket_price || orig?.ticket_tiers?.[0]?.price || 0) || 0;
  const promoterBrand =
    userProfile?.promoter_metadata?.business_name ||
    userProfile?.promoter_metadata?.brand_name ||
    userProfile?.name ||
    'Promoter';

  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const directTicketLink = `${origin}/pay?show_id=${encodeURIComponent(eventId)}&currency=${encodeURIComponent(
    activeCurrency.toLowerCase()
  )}`;

  const lineupBands = useMemo(() => {
    const map = new Map<string, { id: string; name: string }>();
    const rawLineup: any[] = Array.isArray(orig?.lineup) ? orig.lineup : [];
    rawLineup.forEach((act: any, idx: number) => {
      const name = act.band_name || act.custom_name || act.name;
      if (!name) return;
      const id = String(act.band_id || act.id || `act-${idx}`);
      if (!map.has(name.toLowerCase())) map.set(name.toLowerCase(), { id, name });
    });
    (offers || [])
      .filter((o) => o.event_id === eventId && o.status !== 'declined')
      .forEach((o) => {
        if (!o.band_name) return;
        if (!map.has(o.band_name.toLowerCase())) {
          map.set(o.band_name.toLowerCase(), { id: String(o.band_id || o.id), name: o.band_name });
        }
      });
    return Array.from(map.values());
  }, [orig, offers, eventId]);

  const defaultCaption = useMemo(() => {
    const billText =
      lineupBands.length > 0 ? lineupBands.map((b) => b.name).join(' / ') : 'Full Lineup TBA';
    const priceText = ticketPrice > 0 ? `${formatCurrency(ticketPrice, activeCurrency)} Adv` : 'Tickets Live';

    if (tone === 'press') {
      return [
        `JUST ANNOUNCED: ${promoterBrand} presents ${eventName}`,
        `Featuring: ${billText}`,
        `Date: ${eventDate} · Venue: ${venueName}${locationLabel ? ` (${locationLabel})` : ''}`,
        `Doors: ${doorsTime} · Show: ${showStart} · ${priceText}`,
        `Tickets & Info: ${directTicketLink}`,
      ].join('\n');
    }

    return [
      `SHOW ANNOUNCEMENT — ${eventName.toUpperCase()}`,
      `${billText}`,
      `${eventDate} at ${venueName}${locationLabel ? ` • ${locationLabel}` : ''}`,
      `Doors ${doorsTime} | Show ${showStart} | ${priceText}`,
      `Lock in advance tickets before doors: ${directTicketLink}`,
      `Presented by ${promoterBrand}`,
    ].join('\n');
  }, [
    tone,
    promoterBrand,
    eventName,
    lineupBands,
    eventDate,
    venueName,
    locationLabel,
    doorsTime,
    showStart,
    ticketPrice,
    activeCurrency,
    directTicketLink,
  ]);

  const activeCaption = customCaption !== null ? customCaption : defaultCaption;

  if (!isOpen || !eventData) return null;

  const copyValue = async (key: string, value: string, label: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      triggerNotification?.(`Copied ${label} to clipboard.`);
      setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      triggerNotification?.(`Unable to copy ${label}.`);
    }
  };

  const buildBandLink = (band: { id: string; name: string }) =>
    `${directTicketLink}&band_id=${encodeURIComponent(band.id)}&band_name=${encodeURIComponent(band.name)}`;

  const handleCopyAllBandLinks = async () => {
    if (lineupBands.length === 0) {
      await copyValue('all-links', directTicketLink, 'direct ticket link');
      return;
    }
    const block = [
      `TRACKED TICKET LINKS — ${eventName} (${eventDate})`,
      `Direct Storefront: ${directTicketLink}`,
      ...lineupBands.map((b) => `${b.name}: ${buildBandLink(b)}`),
    ].join('\n');
    await copyValue('all-links', block, 'all band affiliate links');
  };

  return (
    <div
      className="fixed inset-0 z-[140] bg-black/85 backdrop-blur-md flex items-center justify-center p-3 sm:p-5 font-mono"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-3xl bg-[#090a0f] border border-amber-500/40 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[92vh]"
      >
        <div className="h-1 bg-gradient-to-r from-amber-500 via-yellow-400 to-violet-500" />

        {/* Header */}
        <div className="px-5 py-4 bg-[#0d1017] border-b border-zinc-800/80 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="p-2 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-400 shrink-0">
              <Megaphone className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <span className="text-[9.5px] text-amber-400 uppercase tracking-widest font-black block">
                One-Click Show Promo Kit
              </span>
              <h3 className="text-sm sm:text-base font-black text-white tracking-tight truncate">
                {eventName} <span className="text-zinc-400 text-xs font-normal">· {eventDate}</span>
              </h3>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close promo kit"
            className="p-2 rounded-xl bg-zinc-900 border border-zinc-800 text-zinc-400 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-5 flex-1 text-left">
          {/* Typographic Poster Preview Card */}
          <div className="relative rounded-2xl border border-amber-500/35 bg-gradient-to-br from-[#0e1017] via-[#090a0f] to-[#141008] p-5 overflow-hidden">
            <div className="text-[10px] text-amber-400 uppercase tracking-[0.22em] font-black">
              {promoterBrand} Presents
            </div>
            <h4 className="text-xl sm:text-2xl font-black text-white uppercase tracking-tight mt-1 leading-tight">
              {eventName}
            </h4>
            {lineupBands.length > 0 && (
              <div className="mt-2.5 text-xs sm:text-sm font-bold text-amber-200 tracking-wide">
                {lineupBands.map((b) => b.name).join('  ·  ')}
              </div>
            )}
            <div className="mt-4 pt-3 border-t border-zinc-800/90 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px] text-zinc-300">
              <span className="inline-flex items-center gap-1.5">
                <Calendar className="w-3.5 h-3.5 text-amber-400" />
                {eventDate}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <MapPin className="w-3.5 h-3.5 text-amber-400" />
                {venueName}
                {locationLabel ? ` · ${locationLabel}` : ''}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-amber-400" />
                Doors {doorsTime} · Show {showStart}
              </span>
              {ticketPrice > 0 && (
                <span className="inline-flex items-center gap-1.5 text-emerald-400 font-bold">
                  <Ticket className="w-3.5 h-3.5" />
                  {formatCurrency(ticketPrice, activeCurrency)}
                </span>
              )}
            </div>
          </div>

          {/* Copy-Ready Announcement Caption */}
          <div className="bg-[#0d1017] border border-zinc-800/90 rounded-xl p-4 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[10px] text-amber-400 uppercase font-black tracking-wider flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5" /> Announcement Caption
              </span>
              <div className="inline-flex items-center p-0.5 bg-black border border-zinc-800 rounded-lg">
                <button
                  type="button"
                  onClick={() => {
                    setTone('hype');
                    setCustomCaption(null);
                  }}
                  className={`px-2.5 py-1 rounded text-[9.5px] font-black uppercase cursor-pointer ${
                    tone === 'hype' ? 'bg-amber-400 text-black' : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  Scene / Hype
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTone('press');
                    setCustomCaption(null);
                  }}
                  className={`px-2.5 py-1 rounded text-[9.5px] font-black uppercase cursor-pointer ${
                    tone === 'press' ? 'bg-amber-400 text-black' : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  Clean / Press
                </button>
              </div>
            </div>

            <textarea
              rows={5}
              value={activeCaption}
              onChange={(e) => setCustomCaption(e.target.value)}
              className="w-full bg-black border border-zinc-800 focus:border-amber-400 rounded-xl p-3 text-xs text-zinc-200 font-sans leading-relaxed focus:outline-none resize-none"
            />

            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => void copyValue('caption', activeCaption, 'announcement caption')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 text-[10px] font-black uppercase cursor-pointer whitespace-nowrap"
              >
                {copiedKey === 'caption' ? (
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                ) : (
                  <Copy className="w-3.5 h-3.5 text-amber-400" />
                )}
                {copiedKey === 'caption' ? 'Copied' : 'Copy Caption'}
              </button>

              {onPublishToSocial && (
                <button
                  type="button"
                  onClick={() => {
                    onPublishToSocial(eventData, activeCaption);
                    onClose();
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-black text-[10px] font-black uppercase tracking-wider cursor-pointer whitespace-nowrap"
                >
                  <Send className="w-3.5 h-3.5" />
                  Post Announcement to Social
                </button>
              )}
            </div>
          </div>

          {/* Direct Link + Per-Band Tracked Affiliate Links */}
          <div className="bg-[#0d1017] border border-zinc-800/90 rounded-xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[10px] text-emerald-400 uppercase font-black tracking-wider flex items-center gap-1.5">
                <Link2 className="w-3.5 h-3.5" /> Tracked Ticket &amp; Band Affiliate Links
              </span>
              <button
                type="button"
                onClick={() => void handleCopyAllBandLinks()}
                className="text-[10px] font-black uppercase text-amber-300 hover:text-amber-200 cursor-pointer whitespace-nowrap"
              >
                {copiedKey === 'all-links' ? 'Copied All!' : 'Copy All Links'}
              </button>
            </div>

            <div className="flex items-center justify-between gap-2 bg-black border border-zinc-800 rounded-lg px-3 py-2">
              <div className="min-w-0">
                <div className="text-[10px] text-zinc-400 font-bold uppercase">Direct Storefront</div>
                <div className="text-[11px] text-emerald-300 truncate">{directTicketLink}</div>
              </div>
              <button
                type="button"
                onClick={() => void copyValue('direct', directTicketLink, 'direct ticket link')}
                className="px-2.5 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 text-[10px] font-bold uppercase cursor-pointer shrink-0 whitespace-nowrap"
              >
                {copiedKey === 'direct' ? 'Copied' : 'Copy'}
              </button>
            </div>

            {lineupBands.length > 0 && (
              <div className="space-y-1.5">
                {lineupBands.map((band) => {
                  const url = buildBandLink(band);
                  return (
                    <div
                      key={band.id}
                      className="flex items-center justify-between gap-2 bg-black/70 border border-zinc-800/80 rounded-lg px-3 py-2"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-white truncate">{band.name}</div>
                        <div className="text-[10px] text-zinc-500 truncate">{url}</div>
                      </div>
                      <button
                        type="button"
                        onClick={() => void copyValue(`band-${band.id}`, url, `${band.name} ticket link`)}
                        className="px-2.5 py-1 rounded-lg bg-zinc-900 hover:bg-amber-400 hover:text-black border border-zinc-700 text-amber-300 text-[9.5px] font-black uppercase cursor-pointer shrink-0 whitespace-nowrap transition-colors"
                      >
                        {copiedKey === `band-${band.id}` ? 'Copied' : 'Copy Link'}
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 bg-[#0d1017] border-t border-zinc-800/80 flex flex-wrap items-center justify-between gap-2 shrink-0">
          {onLaunchStreetTeamRun ? (
            <button
              type="button"
              onClick={() => {
                onLaunchStreetTeamRun({
                  showId: eventId,
                  title: `${eventName} — Flyer Blitz`,
                  city,
                  state,
                  venue: venueName,
                  date: eventDate,
                });
                onClose();
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-violet-500/15 hover:bg-violet-500 hover:text-white border border-violet-500/40 text-violet-300 text-[10px] font-black uppercase tracking-wider cursor-pointer whitespace-nowrap transition-colors"
            >
              <Share2 className="w-3.5 h-3.5" />
              Launch Street Team Flyer Run
            </button>
          ) : (
            <span className="text-[10px] text-zinc-500">All links auto-attribute sales in Ticketing &amp; Sales</span>
          )}
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 text-[10px] font-black uppercase cursor-pointer whitespace-nowrap"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
