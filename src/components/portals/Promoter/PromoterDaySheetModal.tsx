import React, { useMemo, useState } from 'react';
import { X, Copy, Printer, Send, CheckCircle2, FileText, MapPin, Clock, Wifi, Car, Phone } from 'lucide-react';
import { getSupabase, executeWithSchemaResilience, ensureUUID } from '../../../supabase';
import { invalidateSupabaseQueryCache } from '../../../lib/supabaseQueryCache';
import { Offer, UserProfile } from '../../../types';
import {
  useLocalePreferences,
  formatClockTime,
  formatTimezoneShort,
  TimeFormat,
} from '../../../utils/localePreferences';

export interface CompiledDaySheet {
  event_id: string;
  event_name: string;
  date: string;
  venue_name: string;
  venue_address: string;
  city_state: string;
  capacity: number | string;
  load_in_time: string;
  soundcheck_time: string;
  doors_time: string;
  show_start_time: string;
  curfew_time: string;
  wifi_network: string;
  wifi_password: string;
  parking_notes: string;
  hospitality_notes: string;
  tech_notes: string;
  promoter_name: string;
  promoter_email: string;
  promoter_phone: string;
  foh_contact: string;
  running_order: Array<{
    band_id: string;
    band_name: string;
    set_time: string;
    load_in: string;
    stage: string;
    status: string;
  }>;
  compiled_at: string;
}

interface PromoterDaySheetModalProps {
  isOpen: boolean;
  onClose: () => void;
  eventData: any | null;
  activeVenue?: any | null;
  userProfile: UserProfile;
  offers?: Offer[];
  bands?: any[];
  onDaySheetPushed?: (eventId: string, daySheet: CompiledDaySheet) => void;
  triggerNotification?: (msg: string) => void;
}

function formatScheduleTime(timeStr: string | undefined, timeFormat: TimeFormat): string {
  if (!timeStr) return 'TBA';
  const clean = String(timeStr).trim();
  if (!clean) return 'TBA';
  if (clean.includes('-')) {
    return clean
      .split('-')
      .map((part) => formatScheduleTime(part.trim(), timeFormat))
      .join(' - ');
  }
  return formatClockTime(clean, timeFormat);
}

export default function PromoterDaySheetModal({
  isOpen,
  onClose,
  eventData,
  activeVenue,
  userProfile,
  offers = [],
  bands = [],
  onDaySheetPushed,
  triggerNotification,
}: PromoterDaySheetModalProps) {
  const { prefs: localePrefs } = useLocalePreferences();
  const [copied, setCopied] = useState(false);
  const [pushing, setPushing] = useState(false);
  const [pushedCount, setPushedCount] = useState<number | null>(null);
  const showTimezone = eventData?.original?.timezone || eventData?.timezone || activeVenue?.timezone || localePrefs.timezone;
  const tzBadge = formatTimezoneShort(showTimezone);
  const fmtClock = (t?: string) => formatScheduleTime(t, localePrefs.timeFormat);

  const daySheet = useMemo<CompiledDaySheet | null>(() => {
    if (!eventData) return null;
    const orig = eventData.original || eventData;
    const homeVenue = userProfile?.promoter_metadata?.home_venue || userProfile?.creative_metadata?.home_venue || {};
    const venueObj = activeVenue && !activeVenue.isFallback ? activeVenue : homeVenue;

    const eventId = String(eventData.id || orig.id || '');
    const eventName = eventData.name || orig.festival_name || orig.name || 'Untitled Event';
    const eventDate = eventData.dateString || orig.date || new Date().toISOString().split('T')[0];

    const venueName = eventData.venueName || orig.venue_name || orig.venue || venueObj?.name || 'Venue TBA';
    const venueAddress = orig.venue_address || venueObj?.address || userProfile?.promoter_metadata?.street_address || 'Address TBA';
    const city = orig.city || venueObj?.city || userProfile?.promoter_metadata?.city || '';
    const state = orig.state_province || orig.state || venueObj?.state || venueObj?.state_province || userProfile?.promoter_metadata?.state || '';
    const cityState = [city, state].filter(Boolean).join(', ') || 'Location TBA';
    const capacity = orig.capacity || venueObj?.capacity || 'TBA';

    const loadIn = eventData.times?.load_in || orig.load_in_time || venueObj?.load_in_time || '16:00';
    const soundcheck = orig.soundcheck_time || venueObj?.soundcheck_time || '17:30';
    const doors = eventData.times?.doors || orig.doors_time || venueObj?.doors_time || '19:00';
    const showStart = eventData.times?.set_time || orig.show_start || orig.set_time || venueObj?.set_time || '20:00';
    const curfew = eventData.times?.curfew || orig.curfew_time || venueObj?.curfew_time || '23:30';

    const wifiNet = orig.wifi_network || venueObj?.wifi_network || 'Ask Production / Bar Staff';
    const wifiPass = orig.wifi_password || venueObj?.wifi_password || 'Provided at Load-In';
    const parking = orig.parking_arrangements || venueObj?.parking_arrangements || 'Load-in zone behind venue; van parking on adjacent lot.';
    const hospitality = orig.dinner_arrangements || venueObj?.dinner_arrangements || 'Green room water, towels & band buyouts per contract.';
    const techNotes = orig.audio_production_requirements || venueObj?.audio_requirements || venueObj?.gear_provided || 'Full house PA, wedges, and FOH engineer provided.';

    const promoterName =
      userProfile?.promoter_metadata?.brand_name ||
      userProfile?.promoter_metadata?.business_name ||
      userProfile?.name ||
      'Promoter Production';
    const promoterEmail =
      userProfile?.promoter_metadata?.booking_email ||
      userProfile?.promoter_booking_email ||
      userProfile?.email ||
      '';
    const promoterPhone =
      (userProfile as any)?.phone ||
      userProfile?.promoter_metadata?.phone ||
      venueObj?.phone ||
      'Available via Nexus Direct';
    const fohContact =
      venueObj?.foh_contact ||
      userProfile?.promoter_metadata?.foh_contact ||
      `${promoterName} (Production Desk)`;

    // Compile running order from lineup + matching offers
    const rawLineup: any[] = Array.isArray(orig.lineup) ? orig.lineup : [];
    const matchingOffers = (offers || []).filter((o) => {
      if (o.event_id && o.event_id === eventId) return true;
      if (o.date && o.date === eventDate && venueName && (o.venue_name || '').toLowerCase().includes(venueName.toLowerCase())) return true;
      return false;
    });

    const runningMap = new Map<string, { band_id: string; band_name: string; set_time: string; load_in: string; stage: string; status: string }>();

    rawLineup.forEach((act: any) => {
      const bName = act.band_name || act.custom_name || act.name || 'TBA Act';
      const key = String(act.band_id || bName).toLowerCase();
      runningMap.set(key, {
        band_id: act.band_id || '',
        band_name: bName,
        set_time: act.set_time || showStart,
        load_in: act.load_in_time || act.load_in || loadIn,
        stage: act.stage_name || orig.stage_name || 'Main Stage',
        status: act.status || 'pending',
      });
    });

    matchingOffers.forEach((o) => {
      const key = String(o.band_id || o.band_name).toLowerCase();
      const existing = runningMap.get(key);
      if (existing) {
        runningMap.set(key, {
          ...existing,
          band_id: existing.band_id || o.band_id,
          status: o.status === 'accepted' ? 'accepted' : existing.status,
          set_time: existing.set_time || o.set_time || showStart,
          load_in: existing.load_in || o.load_in_time || loadIn,
        });
      } else {
        runningMap.set(key, {
          band_id: o.band_id,
          band_name: o.band_name,
          set_time: o.set_time || showStart,
          load_in: o.load_in_time || loadIn,
          stage: o.stage_name || 'Main Stage',
          status: o.status,
        });
      }
    });

    if (runningMap.size === 0 && orig.band_name) {
      runningMap.set(String(orig.band_id || orig.band_name).toLowerCase(), {
        band_id: orig.band_id || '',
        band_name: orig.band_name,
        set_time: showStart,
        load_in: loadIn,
        stage: orig.stage_name || 'Main Stage',
        status: 'accepted',
      });
    }

    return {
      event_id: eventId,
      event_name: eventName,
      date: eventDate,
      venue_name: venueName,
      venue_address: venueAddress,
      city_state: cityState,
      capacity,
      load_in_time: loadIn,
      soundcheck_time: soundcheck,
      doors_time: doors,
      show_start_time: showStart,
      curfew_time: curfew,
      wifi_network: wifiNet,
      wifi_password: wifiPass,
      parking_notes: parking,
      hospitality_notes: hospitality,
      tech_notes: techNotes,
      promoter_name: promoterName,
      promoter_email: promoterEmail,
      promoter_phone: promoterPhone,
      foh_contact: fohContact,
      running_order: Array.from(runningMap.values()),
      compiled_at: new Date().toISOString(),
    };
  }, [eventData, activeVenue, userProfile, offers]);

  if (!isOpen || !daySheet) return null;

  const buildPlainText = (): string => {
    const lines = [
      `==========================================`,
      `DAY SHEET & TECH PACK — ${daySheet.event_name.toUpperCase()}`,
      `DATE: ${daySheet.date}`,
      `==========================================`,
      ``,
      `VENUE & LOGISTICS`,
      `Venue: ${daySheet.venue_name}`,
      `Address: ${daySheet.venue_address} (${daySheet.city_state})`,
      `Capacity: ${daySheet.capacity}`,
      ``,
      `SCHEDULE${tzBadge ? ` (${tzBadge})` : ''}`,
      `Load-In: ${fmtClock(daySheet.load_in_time)}`,
      `Soundcheck: ${fmtClock(daySheet.soundcheck_time)}`,
      `Doors: ${fmtClock(daySheet.doors_time)}`,
      `Show Start: ${fmtClock(daySheet.show_start_time)}`,
      `Curfew: ${fmtClock(daySheet.curfew_time)}`,
      ``,
      `RUNNING ORDER`,
      ...(daySheet.running_order.length > 0
        ? daySheet.running_order.map(
            (act, idx) =>
              `${idx + 1}. ${act.band_name} | Set: ${fmtClock(act.set_time)} | Load-In: ${fmtClock(act.load_in)} | Stage: ${act.stage} [${act.status.toUpperCase()}]`
          )
        : ['No acts scheduled yet.']),
      ``,
      `VENUE SPECS & HOSPITALITY`,
      `Wi-Fi: ${daySheet.wifi_network} / Pass: ${daySheet.wifi_password}`,
      `Parking / Load-In: ${daySheet.parking_notes}`,
      `Hospitality: ${daySheet.hospitality_notes}`,
      `Audio / Backline: ${daySheet.tech_notes}`,
      ``,
      `CONTACTS`,
      `Promoter: ${daySheet.promoter_name} (${daySheet.promoter_email || 'N/A'}) | ${daySheet.promoter_phone}`,
      `FOH / Production: ${daySheet.foh_contact}`,
    ];
    return lines.join('\n');
  };

  const handleCopyText = async () => {
    try {
      await navigator.clipboard.writeText(buildPlainText());
      setCopied(true);
      triggerNotification?.('Day Sheet copied to clipboard!');
      setTimeout(() => setCopied(false), 2200);
    } catch (_) {
      triggerNotification?.('Could not access clipboard.');
    }
  };

  const handlePrint = () => {
    try {
      window.print();
    } catch (_) {}
  };

  const handlePushToConfirmedBands = async () => {
    setPushing(true);
    try {
      const pushedAt = new Date().toISOString();
      const eventUuid = ensureUUID(daySheet.event_id);

      // Persist local mirror for instant band + promoter hydration
      try {
        localStorage.setItem(`nexus_event_daysheet_${daySheet.event_id}`, JSON.stringify(daySheet));
        localStorage.setItem(`nexus_event_daysheet_${eventUuid}`, JSON.stringify(daySheet));
      } catch (_) {}

      const supabase = getSupabase();
      if (supabase) {
        // 1. Update event record in `shows`
        await executeWithSchemaResilience(
          (payload) => supabase.from('shows').update(payload).eq('id', eventUuid),
          {
            day_sheet: daySheet,
            day_sheet_pushed_at: pushedAt,
            load_in_time: daySheet.load_in_time,
            soundcheck_time: daySheet.soundcheck_time,
            doors_time: daySheet.doors_time,
            set_time: daySheet.show_start_time,
            curfew_time: daySheet.curfew_time,
            wifi_network: daySheet.wifi_network,
            wifi_password: daySheet.wifi_password,
            parking_arrangements: daySheet.parking_notes,
            promoter_contact: `${daySheet.promoter_name} (${daySheet.promoter_email})`,
          }
        );
        invalidateSupabaseQueryCache('shows:');
      }

      // 2. Identify confirmed/accepted bands (fallback to all lineup bands if none explicitly marked accepted yet)
      const acceptedActs = daySheet.running_order.filter(
        (a) => a.status === 'accepted' || a.status === 'confirmed' || a.status === 'Active'
      );
      const targetActs = acceptedActs.length > 0 ? acceptedActs : daySheet.running_order;

      let notified = 0;
      for (const act of targetActs) {
        const matchedBand = bands.find(
          (b) =>
            (act.band_id && String(b.id) === String(act.band_id)) ||
            (b.name && act.band_name && b.name.toLowerCase() === act.band_name.toLowerCase())
        );
        const targetBandId = act.band_id || matchedBand?.id || '';
        const targetUserId = matchedBand?.user_id || matchedBand?.owner_id || targetBandId;

        // Store band-scoped day sheet mirror so Band EVENTS tab shows it immediately
        if (targetBandId) {
          try {
            const key = `nexus_band_daysheets_${targetBandId}`;
            const existingRaw = localStorage.getItem(key);
            const existingMap = existingRaw ? JSON.parse(existingRaw) : {};
            existingMap[daySheet.event_id] = daySheet;
            existingMap[`${daySheet.date}_${daySheet.venue_name.toLowerCase()}`] = daySheet;
            localStorage.setItem(key, JSON.stringify(existingMap));
          } catch (_) {}
        }

        if (supabase && targetBandId) {
          // Update any matching band-owned show row for the same date & band
          try {
            const { data: bandShows } = await supabase
              .from('shows')
              .select('id')
              .eq('band_id', ensureUUID(targetBandId))
              .eq('date', daySheet.date)
              .limit(5);

            if (Array.isArray(bandShows) && bandShows.length > 0) {
              for (const bs of bandShows) {
                await executeWithSchemaResilience(
                  (payload) => supabase.from('shows').update(payload).eq('id', bs.id),
                  {
                    day_sheet: daySheet,
                    day_sheet_pushed_at: pushedAt,
                    load_in_time: act.load_in || daySheet.load_in_time,
                    soundcheck_time: daySheet.soundcheck_time,
                    doors_time: daySheet.doors_time,
                    set_time: act.set_time || daySheet.show_start_time,
                    curfew_time: daySheet.curfew_time,
                    wifi_network: daySheet.wifi_network,
                    wifi_password: daySheet.wifi_password,
                    parking_arrangements: daySheet.parking_notes,
                    promoter_contact: `${daySheet.promoter_name} • ${daySheet.promoter_email}`,
                  }
                );
              }
              invalidateSupabaseQueryCache('shows:');
            }
          } catch (_) {}

          // Send notification + Day Sheet reference to the band
          if (targetUserId && !String(targetUserId).startsWith('external_')) {
            try {
              await executeWithSchemaResilience(
                (payload) => supabase.from('nexus_notifications').insert([payload]),
                {
                  id: ensureUUID(`daysheet-${daySheet.event_id}-${targetBandId}-${Date.now()}`),
                  user_id: ensureUUID(String(targetUserId)),
                  recipient_id: ensureUUID(String(targetUserId)),
                  band_id: ensureUUID(String(targetBandId)),
                  category: 'DAY SHEET',
                  type: 'day_sheet',
                  title: `Day Sheet Ready: ${daySheet.event_name}`,
                  message: `${daySheet.promoter_name} pushed the finalized Day Sheet & Tech Pack for ${daySheet.event_name} (${daySheet.date}). Load-In: ${fmtClock(act.load_in || daySheet.load_in_time)} • Set: ${fmtClock(act.set_time)}.`,
                  reference_id: eventUuid,
                  data: daySheet,
                  is_read: false,
                  requires_push: true,
                  created_at: pushedAt,
                }
              );
            } catch (notifErr) {
              console.warn('[DaySheet] Notification insert note:', notifErr);
            }
          }
        }
        notified += 1;
      }

      onDaySheetPushed?.(daySheet.event_id, daySheet);
      window.dispatchEvent(new CustomEvent('nexus_daysheet_pushed', { detail: daySheet }));
      setPushedCount(notified);
      triggerNotification?.(
        `📋 Day Sheet saved & pushed to ${notified} band${notified === 1 ? '' : 's'} on the bill!`
      );
    } finally {
      setPushing(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[140] bg-black/85 backdrop-blur-md flex items-center justify-center p-3 sm:p-5 font-mono"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl bg-[#090b0e] border-2 border-yellow-500/40 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]"
      >
        <div className="h-1 bg-gradient-to-r from-yellow-500 via-amber-400 to-yellow-600" />

        {/* Modal Header */}
        <div className="px-5 py-4 bg-zinc-950 border-b border-zinc-900 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="p-2 rounded-lg bg-yellow-500/10 border border-yellow-500/30 text-yellow-400 shrink-0">
              <FileText className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <span className="text-[9px] text-yellow-500 uppercase tracking-widest font-black block">
                DAY SHEET &amp; TECH PACK
              </span>
              <h3 className="text-sm sm:text-base font-black text-white uppercase tracking-wider truncate">
                {daySheet.event_name}
              </h3>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg bg-zinc-900 border border-zinc-800 text-zinc-400 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="p-5 overflow-y-auto space-y-4 text-left flex-1">
          {/* Venue + Date Header Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="bg-black/60 border border-zinc-800 rounded-xl p-3.5 space-y-1">
              <div className="text-[9px] text-yellow-500 uppercase tracking-widest font-black flex items-center gap-1.5">
                <MapPin className="w-3 h-3" /> VENUE COORDINATES
              </div>
              <div className="text-xs font-black text-white uppercase">{daySheet.venue_name}</div>
              <div className="text-[11px] text-zinc-400 font-sans">{daySheet.venue_address}</div>
              <div className="text-[10px] text-zinc-500 uppercase">
                {daySheet.city_state} • CAP: <span className="text-yellow-400 font-bold">{daySheet.capacity}</span>
              </div>
            </div>

            <div className="bg-black/60 border border-zinc-800 rounded-xl p-3.5 space-y-1">
              <div className="text-[9px] text-yellow-500 uppercase tracking-widest font-black flex items-center gap-1.5">
                <Phone className="w-3 h-3" /> PRODUCTION &amp; FOH CONTACTS
              </div>
              <div className="text-xs font-black text-white uppercase">{daySheet.promoter_name}</div>
              <div className="text-[10px] text-zinc-400 truncate">{daySheet.promoter_email || 'No email set'}</div>
              <div className="text-[10px] text-zinc-400">FOH: <span className="text-zinc-200">{daySheet.foh_contact}</span></div>
              <div className="text-[10px] text-zinc-500">Phone: <span className="text-yellow-400">{daySheet.promoter_phone}</span></div>
            </div>
          </div>

          {/* Master Production Timeline */}
          <div className="bg-zinc-950 border border-yellow-500/20 rounded-xl p-4">
            <div className="text-[10px] text-yellow-400 uppercase tracking-widest font-black mb-3 flex items-center justify-between">
              <span className="flex items-center gap-1.5"><Clock className="w-3.5 h-3.5" /> MASTER SCHEDULE {tzBadge ? <span className="text-[9px] text-zinc-400 font-normal">({tzBadge})</span> : null}</span>
              <span className="text-zinc-400">{daySheet.date}</span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-center">
              {[
                { label: 'LOAD-IN', value: fmtClock(daySheet.load_in_time) },
                { label: 'SOUNDCHECK', value: fmtClock(daySheet.soundcheck_time) },
                { label: 'DOORS', value: fmtClock(daySheet.doors_time) },
                { label: 'SHOW START', value: fmtClock(daySheet.show_start_time) },
                { label: 'CURFEW', value: fmtClock(daySheet.curfew_time) },
              ].map((slot) => (
                <div key={slot.label} className="bg-black border border-zinc-800 rounded-lg p-2">
                  <div className="text-[8px] text-zinc-500 uppercase font-bold tracking-widest">{slot.label}</div>
                  <div className="text-[11px] font-black text-yellow-300 mt-0.5">{slot.value}</div>
                </div>
              ))}
            </div>
          </div>

          {/* Running Order */}
          <div className="bg-zinc-950 border border-zinc-800 rounded-xl p-4 space-y-2.5">
            <div className="text-[10px] text-zinc-400 uppercase tracking-widest font-black flex items-center justify-between">
              <span>RUNNING ORDER ({daySheet.running_order.length} ACTS)</span>
              <span className="text-[9px] text-zinc-500">BILL ORDER</span>
            </div>
            {daySheet.running_order.length === 0 ? (
              <div className="text-[11px] text-zinc-500 py-3 text-center border border-dashed border-zinc-800 rounded-lg">
                No acts assigned yet. Add bands in Workspace Step 2 to populate running set times.
              </div>
            ) : (
              <div className="space-y-1.5">
                {daySheet.running_order.map((act, i) => (
                  <div
                    key={`${act.band_id || act.band_name}-${i}`}
                    className="flex flex-wrap items-center justify-between gap-2 bg-black border border-zinc-900 rounded-lg px-3 py-2 text-xs"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="text-[10px] font-black text-yellow-500 w-5">{i + 1}.</span>
                      <span className="font-black text-white uppercase truncate">{act.band_name}</span>
                      <span className="text-[9px] px-1.5 py-0.5 rounded bg-zinc-900 border border-zinc-800 text-zinc-400 uppercase">
                        {act.stage}
                      </span>
                    </div>
                    <div className="flex items-center gap-3 text-[10px]">
                      <span className="text-zinc-400">Load-In: <strong className="text-zinc-200">{fmtClock(act.load_in)}</strong></span>
                      <span className="text-yellow-400 font-bold">Set: {fmtClock(act.set_time)}</span>
                      <span className={`text-[8.5px] uppercase px-1.5 py-0.5 rounded font-bold ${
                        act.status === 'accepted' ? 'bg-emerald-950/60 text-emerald-400 border border-emerald-500/30' : 'bg-amber-950/40 text-amber-400 border border-amber-500/30'
                      }`}>
                        {act.status}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Wi-Fi, Parking, Hospitality, Tech Specs */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-[11px]">
            <div className="bg-black/60 border border-zinc-800 rounded-xl p-3 space-y-1">
              <div className="text-[9px] text-amber-400 uppercase font-black tracking-widest flex items-center gap-1.5">
                <Wifi className="w-3 h-3" /> WI-FI &amp; HOSPITALITY
              </div>
              <div className="text-zinc-300">Network: <strong className="text-white">{daySheet.wifi_network}</strong></div>
              <div className="text-zinc-400">Password: <span className="text-yellow-300">{daySheet.wifi_password}</span></div>
              <div className="text-zinc-400 font-sans pt-1 border-t border-zinc-900">{daySheet.hospitality_notes}</div>
            </div>
            <div className="bg-black/60 border border-zinc-800 rounded-xl p-3 space-y-1">
              <div className="text-[9px] text-amber-400 uppercase font-black tracking-widest flex items-center gap-1.5">
                <Car className="w-3 h-3" /> PARKING &amp; TECH PACK
              </div>
              <div className="text-zinc-300 font-sans">{daySheet.parking_notes}</div>
              <div className="text-zinc-400 font-sans pt-1 border-t border-zinc-900">{daySheet.tech_notes}</div>
            </div>
          </div>

          {pushedCount !== null && (
            <div className="bg-emerald-950/30 border border-emerald-500/40 rounded-xl p-3 flex items-center gap-2 text-emerald-300 text-xs">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>
                Finalized Day Sheet saved &amp; pushed to <strong>{pushedCount}</strong> band{pushedCount === 1 ? '' : 's'} — live in their Band EVENTS schedule.
              </span>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="px-5 py-3.5 bg-zinc-950 border-t border-zinc-900 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleCopyText}
              className="px-3 py-2 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 text-[10px] font-black uppercase tracking-wider flex items-center gap-1.5 cursor-pointer transition-all"
            >
              <Copy className="w-3.5 h-3.5 text-yellow-400" />
              {copied ? 'Copied!' : 'Copy Text'}
            </button>
            <button
              type="button"
              onClick={handlePrint}
              className="px-3 py-2 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 text-[10px] font-black uppercase tracking-wider flex items-center gap-1.5 cursor-pointer transition-all"
            >
              <Printer className="w-3.5 h-3.5 text-zinc-400" />
              Print
            </button>
          </div>
          <button
            type="button"
            disabled={pushing}
            onClick={handlePushToConfirmedBands}
            className="px-4 py-2 rounded-lg bg-yellow-400 hover:bg-yellow-300 disabled:opacity-50 text-black text-[10px] font-black uppercase tracking-widest flex items-center gap-1.5 cursor-pointer transition-all shadow-[0_0_16px_rgba(234,179,8,0.25)]"
          >
            <Send className="w-3.5 h-3.5" />
            {pushing ? 'Pushing...' : 'Push to Confirmed Bands'}
          </button>
        </div>
      </div>
    </div>
  );
}
