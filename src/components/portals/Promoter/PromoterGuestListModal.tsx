import React, { useEffect, useMemo, useState } from 'react';
import {
  X,
  Users,
  Plus,
  Trash2,
  CheckCircle2,
  Copy,
  Download,
  UserCheck,
  Search,
} from 'lucide-react';
import { getSupabase, executeWithSchemaResilience, ensureUUID } from '../../../supabase';
import { invalidateSupabaseQueryCache } from '../../../lib/supabaseQueryCache';
import { Offer } from '../../../types';
import { buildCsvString, triggerSafeFileDownload } from '../../../utils/financeExport';
import { useLocalePreferences, formatDateWithPreference } from '../../../utils/localePreferences';

export interface GuestListAllotment {
  id: string;
  label: string;
  type: 'band' | 'press' | 'vip' | 'venue';
  limit: number;
}

export interface GuestListEntry {
  id: string;
  name: string;
  plusOnes: number;
  allotmentId: string;
  allotmentLabel: string;
  notes?: string;
  checkedIn: boolean;
  checkedInAt?: string | null;
}

export interface ShowGuestListRecord {
  event_id: string;
  comp_cap: number;
  allotments: GuestListAllotment[];
  entries: GuestListEntry[];
  updated_at: string;
}

interface PromoterGuestListModalProps {
  isOpen: boolean;
  onClose: () => void;
  eventData: any | null;
  offers?: Offer[];
  triggerNotification?: (msg: string) => void;
  onGuestListSaved?: (eventId: string, record: ShowGuestListRecord) => void;
}

export function buildDefaultGuestAllotments(eventData: any, offers: Offer[] = []): GuestListAllotment[] {
  const orig = eventData?.original || eventData || {};
  const eventId = String(eventData?.id || orig?.id || '');
  const list: GuestListAllotment[] = [];
  const seen = new Set<string>();

  const rawLineup: any[] = Array.isArray(orig?.lineup) ? orig.lineup : [];
  rawLineup.forEach((act: any, idx: number) => {
    const label = act.band_name || act.custom_name || act.name;
    if (!label) return;
    const key = label.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    list.push({
      id: `band-${act.band_id || idx}`,
      label,
      type: 'band',
      limit: idx === 0 ? 4 : 2,
    });
  });

  (offers || [])
    .filter((o) => o.event_id === eventId && o.status !== 'declined')
    .forEach((o) => {
      if (!o.band_name) return;
      const key = o.band_name.toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      list.push({
        id: `band-${o.band_id || o.id}`,
        label: o.band_name,
        type: 'band',
        limit: list.length === 0 ? 4 : 2,
      });
    });

  list.push(
    { id: 'press-photo', label: 'Press / Photo', type: 'press', limit: 4 },
    { id: 'promoter-vip', label: 'Promoter / Venue VIP', type: 'vip', limit: 6 }
  );
  return list;
}

export default function PromoterGuestListModal({
  isOpen,
  onClose,
  eventData,
  offers = [],
  triggerNotification,
  onGuestListSaved,
}: PromoterGuestListModalProps) {
  const { prefs: localePrefs } = useLocalePreferences();
  const orig = eventData?.original || eventData || {};
  const eventId = String(eventData?.id || orig?.id || '');
  const eventName = eventData?.name || orig?.festival_name || orig?.name || 'Show Guest List';
  const eventDate = eventData?.dateString || orig?.date || '';
  const formattedEventDate = eventDate
    ? formatDateWithPreference(eventDate, localePrefs.dateFormat, 'numeric')
    : '';

  const [compCap, setCompCap] = useState<number>(20);
  const [allotments, setAllotments] = useState<GuestListAllotment[]>([]);
  const [entries, setEntries] = useState<GuestListEntry[]>([]);
  const [guestName, setGuestName] = useState('');
  const [plusOnes, setPlusOnes] = useState<number>(0);
  const [selectedAllotmentId, setSelectedAllotmentId] = useState<string>('');
  const [guestNotes, setGuestNotes] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [filterBucket, setFilterBucket] = useState<string>('all');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!isOpen || !eventId) return;
    let cancelled = false;

    const hydrate = async () => {
      let record: ShowGuestListRecord | null = orig?.guest_list_data || null;
      try {
        const localRaw = localStorage.getItem(`nexus_show_guestlist_${eventId}`);
        if (localRaw) {
          const parsed = JSON.parse(localRaw) as ShowGuestListRecord;
          if (!record || (parsed.updated_at && parsed.updated_at >= (record.updated_at || ''))) {
            record = parsed;
          }
        }
      } catch {
        // ignore
      }

      const supabase = getSupabase();
      if (supabase) {
        try {
          const { data } = await supabase
            .from('shows')
            .select('guest_list_data')
            .eq('id', ensureUUID(eventId))
            .maybeSingle();
          if (!cancelled && data?.guest_list_data) {
            const cloud = data.guest_list_data as ShowGuestListRecord;
            if (!record || (cloud.updated_at && cloud.updated_at >= (record.updated_at || ''))) {
              record = cloud;
            }
          }
        } catch {
          // ignore schema mismatch
        }
      }

      if (cancelled) return;

      const defaultBuckets = buildDefaultGuestAllotments(eventData, offers);
      const nextAllotments =
        record && Array.isArray(record.allotments) && record.allotments.length > 0
          ? record.allotments
          : defaultBuckets;
      setAllotments(nextAllotments);
      setEntries(Array.isArray(record?.entries) ? record.entries : []);
      setCompCap(
        typeof record?.comp_cap === 'number' && record.comp_cap > 0
          ? record.comp_cap
          : Math.max(20, nextAllotments.reduce((s, a) => s + a.limit, 0))
      );
      setSelectedAllotmentId((prev) => prev || nextAllotments[0]?.id || 'promoter-vip');
    };

    void hydrate();
    return () => {
      cancelled = true;
    };
  }, [isOpen, eventId]);

  const totalAllocatedSpots = useMemo(
    () => entries.reduce((sum, e) => sum + 1 + (Number(e.plusOnes) || 0), 0),
    [entries]
  );

  const totalCheckedInSpots = useMemo(
    () =>
      entries
        .filter((e) => e.checkedIn)
        .reduce((sum, e) => sum + 1 + (Number(e.plusOnes) || 0), 0),
    [entries]
  );

  const usedByAllotment = useMemo(() => {
    const map: Record<string, number> = {};
    entries.forEach((e) => {
      map[e.allotmentId] = (map[e.allotmentId] || 0) + 1 + (Number(e.plusOnes) || 0);
    });
    return map;
  }, [entries]);

  const filteredEntries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return entries.filter((e) => {
      if (filterBucket !== 'all' && e.allotmentId !== filterBucket) return false;
      if (q) {
        const hay = `${e.name} ${e.allotmentLabel} ${e.notes || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [entries, filterBucket, searchQuery]);

  if (!isOpen || !eventData) return null;

  const persistGuestList = async (
    nextCap: number,
    nextAllotments: GuestListAllotment[],
    nextEntries: GuestListEntry[]
  ) => {
    const record: ShowGuestListRecord = {
      event_id: eventId,
      comp_cap: nextCap,
      allotments: nextAllotments,
      entries: nextEntries,
      updated_at: new Date().toISOString(),
    };

    try {
      localStorage.setItem(`nexus_show_guestlist_${eventId}`, JSON.stringify(record));
      localStorage.setItem(`nexus_show_guestlist_${ensureUUID(eventId)}`, JSON.stringify(record));
      window.dispatchEvent(new CustomEvent('nexus_guestlist_updated', { detail: record }));
    } catch {
      // ignore
    }

    const supabase = getSupabase();
    if (supabase) {
      try {
        await executeWithSchemaResilience(
          (payload) => supabase.from('shows').update(payload).eq('id', ensureUUID(eventId)),
          { guest_list_data: record }
        );
        invalidateSupabaseQueryCache('shows:');
      } catch (err) {
        console.warn('[GuestList] Supabase sync note:', err);
      }
    }

    onGuestListSaved?.(eventId, record);
    return record;
  };

  const handleAddGuest = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = guestName.trim();
    if (!cleanName) return;

    const bucket =
      allotments.find((a) => a.id === selectedAllotmentId) ||
      allotments[0] || { id: 'promoter-vip', label: 'Promoter / Venue VIP', type: 'vip', limit: 6 };

    const spotsRequested = 1 + Math.max(0, plusOnes);
    if (compCap > 0 && totalAllocatedSpots + spotsRequested > compCap) {
      triggerNotification?.(
        `Heads up: Adding ${cleanName} (+${plusOnes}) exceeds the ${compCap}-spot comp cap (${totalAllocatedSpots + spotsRequested}/${compCap}).`
      );
    }

    const nextEntry: GuestListEntry = {
      id: `guest-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: cleanName,
      plusOnes: Math.max(0, plusOnes),
      allotmentId: bucket.id,
      allotmentLabel: bucket.label,
      notes: guestNotes.trim() || undefined,
      checkedIn: false,
      checkedInAt: null,
    };

    const nextEntries = [nextEntry, ...entries];
    setEntries(nextEntries);
    setGuestName('');
    setPlusOnes(0);
    setGuestNotes('');
    await persistGuestList(compCap, allotments, nextEntries);
    triggerNotification?.(`Added ${cleanName}${plusOnes > 0 ? ` (+${plusOnes})` : ''} to ${bucket.label} guest list.`);
  };

  const handleToggleCheckIn = async (entryId: string) => {
    const nowIso = new Date().toISOString();
    const nextEntries = entries.map((e) =>
      e.id === entryId
        ? { ...e, checkedIn: !e.checkedIn, checkedInAt: !e.checkedIn ? nowIso : null }
        : e
    );
    setEntries(nextEntries);
    await persistGuestList(compCap, allotments, nextEntries);
  };

  const handleRemoveEntry = async (entryId: string) => {
    const nextEntries = entries.filter((e) => e.id !== entryId);
    setEntries(nextEntries);
    await persistGuestList(compCap, allotments, nextEntries);
  };

  const handleUpdateAllotmentLimit = async (id: string, nextLimit: number) => {
    const updated = allotments.map((a) =>
      a.id === id ? { ...a, limit: Math.max(0, nextLimit) } : a
    );
    setAllotments(updated);
    await persistGuestList(compCap, updated, entries);
  };

  const handleSaveCap = async (nextCap: number) => {
    const clean = Math.max(0, nextCap);
    setCompCap(clean);
    await persistGuestList(clean, allotments, entries);
  };

  const handleCopyList = async () => {
    const lines = [
      `GUEST LIST — ${eventName.toUpperCase()} (${formattedEventDate || 'TBA'})`,
      `Allocated: ${totalAllocatedSpots} / ${compCap} Comps | Checked In: ${totalCheckedInSpots}`,
      '',
      ...(entries.length > 0
        ? entries.map(
            (e, idx) =>
              `${idx + 1}. ${e.name}${e.plusOnes > 0 ? ` (+${e.plusOnes})` : ''} — ${e.allotmentLabel}${e.notes ? ` [${e.notes}]` : ''} ${e.checkedIn ? '[CHECKED IN]' : ''}`
          )
        : ['No guests listed yet.']),
    ];
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      triggerNotification?.('Guest list copied to clipboard.');
    } catch {
      triggerNotification?.('Unable to copy guest list.');
    }
  };

  const handleExportCsv = async () => {
    const safeName = (eventName || 'guestlist').toLowerCase().replace(/[^a-z0-9]+/g, '_');
    const csv = buildCsvString(
      ['Guest Name', 'Plus Ones', 'Total Spots', 'Allotment / Act', 'Notes', 'Checked In'],
      entries.map((e) => [
        e.name,
        e.plusOnes,
        1 + e.plusOnes,
        e.allotmentLabel,
        e.notes || '',
        e.checkedIn ? 'YES' : 'NO',
      ])
    );
    await triggerSafeFileDownload({
      content: csv,
      filename: `guestlist_${safeName}.csv`,
      mimeType: 'text/csv;charset=utf-8',
      plainTextFallback: csv,
      triggerNotification,
    });
  };

  const capPct = compCap > 0 ? Math.min(100, Math.round((totalAllocatedSpots / compCap) * 100)) : 0;
  const overCap = compCap > 0 && totalAllocatedSpots > compCap;

  return (
    <div
      className="fixed inset-0 z-[140] bg-black/85 backdrop-blur-md flex items-center justify-center p-3 sm:p-5 font-mono"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-3xl bg-[#090a0f] border border-amber-500/40 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[92vh]"
      >
        <div className="h-1 bg-gradient-to-r from-amber-500 via-yellow-400 to-emerald-400" />

        {/* Header */}
        <div className="px-5 py-4 bg-[#0d1017] border-b border-zinc-800/80 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="p-2 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-400 shrink-0">
              <Users className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <span className="text-[9.5px] text-amber-400 uppercase tracking-widest font-black block">
                Guest List &amp; Comp Allotments
              </span>
              <h3 className="text-sm sm:text-base font-black text-white tracking-tight truncate">
                {eventName}{' '}
                {formattedEventDate && <span className="text-zinc-400 text-xs font-normal">· {formattedEventDate}</span>}
              </h3>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close guest list"
            className="p-2 rounded-xl bg-zinc-900 border border-zinc-800 text-zinc-400 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-4 flex-1 text-left">
          {/* Comp Cap Progress + Sync Indicator */}
          <div className="bg-[#0d1017] border border-zinc-800/90 rounded-xl p-4 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-[10px] text-zinc-400 uppercase font-bold tracking-wider">
                  Show Comp Cap &amp; Door Check-In Sync
                </div>
                <div className="text-xs text-zinc-200 mt-0.5 tabular-nums">
                  <strong className={overCap ? 'text-rose-400' : 'text-amber-300'}>
                    {totalAllocatedSpots} / {compCap}
                  </strong>{' '}
                  spots allocated ·{' '}
                  <strong className="text-emerald-400">{totalCheckedInSpots} checked in</strong>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <label className="text-[10px] text-zinc-400 uppercase">Max Cap</label>
                <input
                  type="number"
                  min={0}
                  value={compCap}
                  onChange={(e) => void handleSaveCap(parseInt(e.target.value, 10) || 0)}
                  className="w-20 bg-black border border-zinc-800 focus:border-amber-400 rounded-lg px-2.5 py-1.5 text-xs text-amber-300 font-bold text-right tabular-nums focus:outline-none"
                />
              </div>
            </div>
            <div className="w-full h-2 bg-black rounded-full overflow-hidden border border-zinc-800">
              <div
                className={`h-full transition-all ${overCap ? 'bg-rose-500' : 'bg-amber-400'}`}
                style={{ width: `${capPct}%` }}
              />
            </div>
            <div className="text-[10px] text-zinc-500">
              Changes sync straight to Door Crew Mode so door staff can check in band guests and comps in one tap.
            </div>
          </div>

          {/* Per-Act & Category Allotments */}
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {allotments.map((bucket) => {
              const used = usedByAllotment[bucket.id] || 0;
              const isOver = bucket.limit > 0 && used > bucket.limit;
              return (
                <div
                  key={bucket.id}
                  className={`bg-black/70 border rounded-xl p-2.5 flex flex-col justify-between gap-1.5 ${
                    isOver ? 'border-rose-500/45' : 'border-zinc-800/90'
                  }`}
                >
                  <div className="text-[10.5px] font-bold text-white truncate">{bucket.label}</div>
                  <div className="flex items-center justify-between gap-2 text-[10px] tabular-nums">
                    <span className={isOver ? 'text-rose-400 font-bold' : 'text-zinc-400'}>
                      Used: <strong className="text-zinc-200">{used}</strong>
                    </span>
                    <div className="flex items-center gap-1">
                      <span className="text-zinc-500">Limit</span>
                      <input
                        type="number"
                        min={0}
                        value={bucket.limit}
                        onChange={(e) =>
                          void handleUpdateAllotmentLimit(bucket.id, parseInt(e.target.value, 10) || 0)
                        }
                        className="w-12 bg-[#090a0f] border border-zinc-800 rounded px-1.5 py-0.5 text-[10px] text-amber-300 text-right font-bold"
                      />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Add Guest Form */}
          <form
            onSubmit={handleAddGuest}
            className="bg-[#0d1017] border border-zinc-800/90 rounded-xl p-3.5 space-y-2.5"
          >
            <div className="text-[10px] text-amber-400 uppercase font-black tracking-wider">
              Add Guest or Comp Pass
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
              <input
                type="text"
                value={guestName}
                onChange={(e) => setGuestName(e.target.value)}
                placeholder="Full guest name..."
                required
                className="sm:col-span-4 bg-black border border-zinc-800 focus:border-amber-400 rounded-lg px-3 py-2 text-xs text-white placeholder-zinc-500 focus:outline-none"
              />
              <select
                value={selectedAllotmentId}
                onChange={(e) => setSelectedAllotmentId(e.target.value)}
                className="sm:col-span-4 bg-black border border-zinc-800 focus:border-amber-400 rounded-lg px-2.5 py-2 text-xs text-zinc-200 focus:outline-none"
              >
                {allotments.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.label} ({usedByAllotment[a.id] || 0}/{a.limit})
                  </option>
                ))}
              </select>
              <select
                value={plusOnes}
                onChange={(e) => setPlusOnes(parseInt(e.target.value, 10) || 0)}
                className="sm:col-span-2 bg-black border border-zinc-800 rounded-lg px-2 py-2 text-xs text-amber-300 focus:outline-none"
              >
                <option value={0}>+0 Guest</option>
                <option value={1}>+1</option>
                <option value={2}>+2</option>
                <option value={3}>+3</option>
              </select>
              <button
                type="submit"
                disabled={saving || !guestName.trim()}
                className="sm:col-span-2 inline-flex items-center justify-center gap-1 px-3 py-2 rounded-lg bg-amber-400 hover:bg-amber-300 text-black text-[10.5px] font-black uppercase tracking-wider cursor-pointer disabled:opacity-40 whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" /> Add
              </button>
            </div>
            <input
              type="text"
              value={guestNotes}
              onChange={(e) => setGuestNotes(e.target.value)}
              placeholder="Optional note (e.g., Photo Pit Pass, Tour Manager, Press Outlet)..."
              className="w-full bg-black border border-zinc-800 focus:border-amber-400 rounded-lg px-3 py-1.5 text-[11px] text-zinc-300 placeholder-zinc-600 focus:outline-none"
            />
          </form>

          {/* Filter + Roster */}
          <div className="space-y-2.5">
            <div className="flex flex-col sm:flex-row gap-2 sm:items-center justify-between">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setFilterBucket('all')}
                  className={`px-2.5 py-1 rounded-full text-[10px] font-bold uppercase border cursor-pointer whitespace-nowrap ${
                    filterBucket === 'all'
                      ? 'bg-amber-400/15 border-amber-400/70 text-amber-300'
                      : 'bg-black border-zinc-800 text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  All ({entries.length})
                </button>
                {allotments.map((a) => (
                  <button
                    key={a.id}
                    type="button"
                    onClick={() => setFilterBucket(a.id)}
                    className={`px-2.5 py-1 rounded-full text-[10px] font-bold uppercase border cursor-pointer whitespace-nowrap ${
                      filterBucket === a.id
                        ? 'bg-amber-400/15 border-amber-400/70 text-amber-300'
                        : 'bg-black border-zinc-800 text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    {a.label}
                  </button>
                ))}
              </div>
              <div className="relative sm:w-52">
                <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Find guest..."
                  className="w-full bg-black border border-zinc-800 rounded-lg pl-8 pr-3 py-1.5 text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-amber-400"
                />
              </div>
            </div>

            {filteredEntries.length === 0 ? (
              <div className="py-8 text-center text-xs text-zinc-500 border border-dashed border-zinc-800 rounded-xl">
                No guests on the list yet. Add band guests, photographers, or VIP comps above.
              </div>
            ) : (
              <div className="divide-y divide-zinc-800/70 border border-zinc-800/90 rounded-xl overflow-hidden bg-black/50">
                {filteredEntries.map((entry) => (
                  <div
                    key={entry.id}
                    className={`flex items-center justify-between gap-2 px-3.5 py-2.5 ${
                      entry.checkedIn ? 'bg-emerald-950/15' : ''
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-white flex items-center gap-2 truncate">
                        <span className={entry.checkedIn ? 'line-through text-zinc-400' : ''}>
                          {entry.name}
                        </span>
                        {entry.plusOnes > 0 && (
                          <span className="text-[10px] text-amber-300 font-black">
                            +{entry.plusOnes}
                          </span>
                        )}
                      </div>
                      <div className="text-[10px] text-zinc-500 truncate">
                        {entry.allotmentLabel}
                        {entry.notes ? ` · ${entry.notes}` : ''}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => void handleToggleCheckIn(entry.id)}
                        className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[10px] font-black uppercase cursor-pointer whitespace-nowrap border transition-colors ${
                          entry.checkedIn
                            ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                            : 'bg-zinc-900 border-zinc-700 text-zinc-300 hover:border-amber-400/60 hover:text-amber-300'
                        }`}
                      >
                        {entry.checkedIn ? (
                          <>
                            <CheckCircle2 className="w-3 h-3" /> In
                          </>
                        ) : (
                          <>
                            <UserCheck className="w-3 h-3" /> Check In
                          </>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleRemoveEntry(entry.id)}
                        aria-label="Remove guest"
                        className="p-1.5 text-zinc-500 hover:text-rose-400 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 bg-[#0d1017] border-t border-zinc-800/80 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleCopyList}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 text-[10px] font-black uppercase cursor-pointer whitespace-nowrap"
            >
              <Copy className="w-3.5 h-3.5 text-amber-400" />
              Copy List
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 text-[10px] font-black uppercase cursor-pointer whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5 text-emerald-400" />
              Export CSV
            </button>
          </div>
          <button
            type="button"
            onClick={async () => {
              setSaving(true);
              try {
                await persistGuestList(compCap, allotments, entries);
                triggerNotification?.(`Guest list synced for ${eventName}.`);
                onClose();
              } finally {
                setSaving(false);
              }
            }}
            className="px-4 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-black text-[10px] font-black uppercase tracking-widest cursor-pointer whitespace-nowrap"
          >
            {saving ? 'Syncing...' : 'Done & Sync to Door'}
          </button>
        </div>
      </div>
    </div>
  );
}
