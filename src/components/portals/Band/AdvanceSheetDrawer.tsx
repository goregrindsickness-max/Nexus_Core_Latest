import React, { useEffect, useState } from 'react';
import {
  X,
  Clock,
  Zap,
  Wifi,
  ShieldAlert,
  Plus,
  Trash2,
  Save,
  CheckCircle2,
  FileText,
  Table2,
  Layers,
} from 'lucide-react';
import { Show } from '../../../types';
import { getSupabase, executeWithSchemaResilience, sanitizeShowForDb, generateUUID } from '../../../supabase';
import { invalidateSupabaseQueryCache } from '../../../lib/supabaseQueryCache';
import { getMissingAdvanceCheckpoints } from './showsPipelineUtils';
import {
  useLocalePreferences,
  formatClockTime,
  formatTimezoneShort,
} from '../../../utils/localePreferences';

export interface ItineraryRow {
  id: string;
  show_id: string;
  time: string;
  activity: string;
  notes?: string;
}

interface AdvanceSheetDrawerProps {
  show: Show | null;
  onClose: () => void;
  onSaveShow: (updatedShow: Show) => Promise<void> | void;
  onItinerariesUpdated?: (showId: string, count: number) => void;
  onOpenStagePlot?: (show: Show) => void;
  triggerNotification: (msg: string) => void;
}

export const AdvanceSheetDrawer: React.FC<AdvanceSheetDrawerProps> = ({
  show,
  onClose,
  onSaveShow,
  onItinerariesUpdated,
  onOpenStagePlot,
  triggerNotification,
}) => {
  const { preferences: localePrefs } = useLocalePreferences();
  const tzShort = formatTimezoneShort(show?.timezone);
  const [loadInTime, setLoadInTime] = useState('');
  const [doorsTime, setDoorsTime] = useState('');
  const [setTime, setSetTime] = useState('');
  const [curfewTime, setCurfewTime] = useState('');
  const [tablesProvided, setTablesProvided] = useState(false);
  const [shorePower, setShorePower] = useState(false);
  const [wifiNetwork, setWifiNetwork] = useState('');
  const [wifiPassword, setWifiPassword] = useState('');
  const [emergencyMedicalInfo, setEmergencyMedicalInfo] = useState('');
  const [techHospitalityNotes, setTechHospitalityNotes] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  const [itineraries, setItineraries] = useState<ItineraryRow[]>([]);
  const [loadingItin, setLoadingItin] = useState(false);
  const [newTime, setNewTime] = useState('16:00');
  const [newActivity, setNewActivity] = useState('');
  const [newNotes, setNewNotes] = useState('');

  useEffect(() => {
    if (!show) return;
    setLoadInTime(show.load_in_time || '');
    setDoorsTime(show.doors_time || '');
    setSetTime(show.set_time || '');
    setCurfewTime(show.curfew_time || '');
    setTablesProvided(Boolean(show.tables_provided));
    setShorePower(Boolean(show.shore_power));
    setWifiNetwork(show.wifi_network || '');
    setWifiPassword(show.wifi_password || '');
    setEmergencyMedicalInfo(show.emergency_medical_info || '');

    let parsedNotes = '';
    if (typeof show.additional_notes === 'string') {
      try {
        const obj = JSON.parse(show.additional_notes);
        parsedNotes = obj?.notes || obj?.hospitality || show.additional_notes;
      } catch {
        parsedNotes = show.additional_notes;
      }
    }
    setTechHospitalityNotes(parsedNotes);
  }, [show]);

  useEffect(() => {
    if (!show?.id) return;
    let cancelled = false;

    const loadItineraries = async () => {
      setLoadingItin(true);
      try {
        const supabase = getSupabase();
        if (supabase) {
          const { data, error } = await supabase
            .from('itineraries')
            .select('id, show_id, time, activity, notes')
            .eq('show_id', show.id);

          if (!cancelled && !error && Array.isArray(data)) {
            const sorted = [...data].sort((a, b) => String(a.time || '').localeCompare(String(b.time || '')));
            setItineraries(sorted);
            onItinerariesUpdated?.(show.id, sorted.length);
            return;
          }
        }
        if (!cancelled) {
          const localKey = `nexus_show_itineraries_${show.id}`;
          const saved = localStorage.getItem(localKey);
          const parsed = saved ? JSON.parse(saved) : [];
          setItineraries(Array.isArray(parsed) ? parsed : []);
          onItinerariesUpdated?.(show.id, Array.isArray(parsed) ? parsed.length : 0);
        }
      } catch {
        if (!cancelled) setItineraries([]);
      } finally {
        if (!cancelled) setLoadingItin(false);
      }
    };

    loadItineraries();
    return () => {
      cancelled = true;
    };
  }, [show?.id, onItinerariesUpdated]);

  if (!show) return null;

  const livePreviewShow: Show = {
    ...show,
    load_in_time: loadInTime,
    doors_time: doorsTime,
    set_time: setTime,
    curfew_time: curfewTime,
    tables_provided: tablesProvided,
    shore_power: shorePower,
    wifi_network: wifiNetwork,
    wifi_password: wifiPassword,
    emergency_medical_info: emergencyMedicalInfo,
  };

  const missingCheckpoints = getMissingAdvanceCheckpoints(livePreviewShow, itineraries.length);

  const handleAddItineraryRow = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTime.trim() || !newActivity.trim()) return;

    const row: ItineraryRow = {
      id: generateUUID(),
      show_id: show.id,
      time: newTime.trim(),
      activity: newActivity.trim(),
      notes: newNotes.trim() || undefined,
    };

    const nextRows = [...itineraries, row].sort((a, b) => a.time.localeCompare(b.time));
    setItineraries(nextRows);
    onItinerariesUpdated?.(show.id, nextRows.length);
    setNewActivity('');
    setNewNotes('');

    try {
      localStorage.setItem(`nexus_show_itineraries_${show.id}`, JSON.stringify(nextRows));
    } catch {}

    const supabase = getSupabase();
    if (supabase) {
      const { error } = await executeWithSchemaResilience(
        async (clean) => await supabase.from('itineraries').insert([clean]),
        row
      );
      if (error) {
        triggerNotification('Saved run-of-show item locally (offline sync pending).');
      } else {
        triggerNotification('Added run-of-show item to itineraries.');
      }
    }
  };

  const handleDeleteItineraryRow = async (rowId: string) => {
    const nextRows = itineraries.filter((r) => r.id !== rowId);
    setItineraries(nextRows);
    onItinerariesUpdated?.(show.id, nextRows.length);
    try {
      localStorage.setItem(`nexus_show_itineraries_${show.id}`, JSON.stringify(nextRows));
    } catch {}

    const supabase = getSupabase();
    if (supabase) {
      await supabase.from('itineraries').delete().eq('id', rowId);
    }
    triggerNotification('Removed run-of-show slot.');
  };

  const handleSeedDefaultRunOfShow = async () => {
    const baseItems: ItineraryRow[] = [
      { id: generateUUID(), show_id: show.id, time: loadInTime || '15:00', activity: 'Load-In & Trailer Spot' },
      { id: generateUUID(), show_id: show.id, time: '16:30', activity: 'Soundcheck / Line Check' },
      { id: generateUUID(), show_id: show.id, time: doorsTime || '19:00', activity: 'Doors Open' },
      { id: generateUUID(), show_id: show.id, time: setTime || '21:00', activity: 'Performance Set Time' },
      { id: generateUUID(), show_id: show.id, time: curfewTime || '23:30', activity: 'Curfew & Payout Settlement' },
    ];
    setItineraries(baseItems);
    onItinerariesUpdated?.(show.id, baseItems.length);
    try {
      localStorage.setItem(`nexus_show_itineraries_${show.id}`, JSON.stringify(baseItems));
    } catch {}

    const supabase = getSupabase();
    if (supabase) {
      await executeWithSchemaResilience(
        async (clean) => await supabase.from('itineraries').insert(clean),
        baseItems
      );
    }
    triggerNotification('Populated default run-of-show schedule.');
  };

  const handleSaveAdvance = async () => {
    setIsSaving(true);
    try {
      let mergedNotes: string = techHospitalityNotes;
      if (typeof show.additional_notes === 'string' && show.additional_notes.trim().startsWith('{')) {
        try {
          const existingJson = JSON.parse(show.additional_notes);
          mergedNotes = JSON.stringify({
            ...existingJson,
            notes: techHospitalityNotes,
            load_in_time: loadInTime,
            curfew_time: curfewTime,
          });
        } catch {
          mergedNotes = techHospitalityNotes;
        }
      }

      const updatedShow: Show = {
        ...show,
        load_in_time: loadInTime,
        doors_time: doorsTime,
        set_time: setTime,
        curfew_time: curfewTime,
        tables_provided: tablesProvided,
        shore_power: shorePower,
        wifi_network: wifiNetwork,
        wifi_password: wifiPassword,
        emergency_medical_info: emergencyMedicalInfo,
        additional_notes: mergedNotes,
      };

      const supabase = getSupabase();
      if (supabase) {
        const sanitized = sanitizeShowForDb(updatedShow);
        await executeWithSchemaResilience(
          async (clean) => await supabase.from('shows').upsert(clean, { onConflict: 'id' }),
          sanitized
        );
        invalidateSupabaseQueryCache('shows:');
      }

      await onSaveShow(updatedShow);
      triggerNotification(`Advance Sheet saved for ${show.venue_name || show.name}.`);
      onClose();
    } catch (err: any) {
      triggerNotification(`Advance save failed: ${err?.message || 'Unknown error'}`);
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/80 backdrop-blur-sm">
      <div className="w-full max-w-2xl h-full bg-[#09090b] border-l border-zinc-800 flex flex-col shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 bg-[#121216] border-b border-zinc-800 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="text-[10px] font-mono font-black uppercase tracking-widest px-2 py-0.5 rounded bg-[#00ffcc]/15 text-[#00ffcc] border border-[#00ffcc]/40">
                Advance Sheet
              </span>
              <span className="text-xs font-mono text-zinc-400">{show.show_date || show.date}</span>
              {tzShort && (
                <span className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded bg-purple-950/40 border border-purple-500/35 text-purple-300">
                  {tzShort}
                </span>
              )}
            </div>
            <h2 className="text-base font-black text-white uppercase tracking-wide truncate mt-1">
              {show.venue_name || show.venue || show.name}
            </h2>
            <p className="text-xs text-zinc-400 truncate">
              {[show.city, show.state_province, show.country].filter(Boolean).join(', ')}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {onOpenStagePlot && (
              <button
                type="button"
                onClick={() => onOpenStagePlot(show)}
                className="inline-flex items-center gap-1.5 px-2.5 py-2 rounded-lg bg-violet-500/20 hover:bg-violet-500/30 border border-violet-400/50 text-violet-100 text-[10px] font-mono font-bold uppercase tracking-wider whitespace-nowrap transition-colors cursor-pointer"
              >
                <Layers className="w-3.5 h-3.5 text-violet-300" />
                <span>Stage Plot</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-lg bg-[#18181b] border border-zinc-800 text-zinc-400 hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {/* Checkpoint Readiness */}
          <div className="bg-[#121216] border border-zinc-800 rounded-xl p-3.5 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-mono font-black uppercase tracking-widest text-zinc-300">
                Advancing Readiness
              </span>
              {missingCheckpoints.length === 0 ? (
                <span className="text-[10px] font-mono font-bold text-emerald-400 flex items-center gap-1">
                  <CheckCircle2 className="w-3.5 h-3.5" /> Ready for Load-In
                </span>
              ) : (
                <span className="text-[10px] font-mono font-bold text-[#E11D48]">
                  {missingCheckpoints.length} Remaining
                </span>
              )}
            </div>
            {missingCheckpoints.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {missingCheckpoints.map((chk) => (
                  <span
                    key={chk.key}
                    className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded border ${
                      chk.severity === 'critical'
                        ? 'bg-[#E11D48]/15 border-[#E11D48]/50 text-[#E11D48]'
                        : 'bg-amber-500/15 border-amber-500/45 text-amber-300'
                    }`}
                  >
                    Missing: {chk.label}
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* Timing Grid */}
          <div className="bg-[#18181b] border border-zinc-800 rounded-xl p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-mono font-black uppercase tracking-widest text-[#00ffcc] flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5" /> Show Schedule Times
              </h3>
              <span className="text-[10px] font-mono text-zinc-400">
                {localePrefs.timeFormat === '24h' ? '24h' : '12h'}{tzShort ? ` · ${tzShort}` : ''}
              </span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div>
                <label className="text-[10px] font-mono uppercase text-zinc-400 block mb-1">Load-In</label>
                <input
                  type="text"
                  value={loadInTime}
                  onChange={(e) => setLoadInTime(e.target.value)}
                  placeholder="15:00"
                  className="w-full bg-[#09090b] border border-zinc-800 rounded-lg px-2.5 py-2 text-xs text-white font-mono focus:outline-none focus:border-[#00ffcc]"
                />
              </div>
              <div>
                <label className="text-[10px] font-mono uppercase text-zinc-400 block mb-1">Doors Time *</label>
                <input
                  type="text"
                  value={doorsTime}
                  onChange={(e) => setDoorsTime(e.target.value)}
                  placeholder="19:00"
                  className="w-full bg-[#09090b] border border-zinc-800 rounded-lg px-2.5 py-2 text-xs text-white font-mono focus:outline-none focus:border-[#00ffcc]"
                />
              </div>
              <div>
                <label className="text-[10px] font-mono uppercase text-zinc-400 block mb-1">Set Time *</label>
                <input
                  type="text"
                  value={setTime}
                  onChange={(e) => setSetTime(e.target.value)}
                  placeholder="21:00"
                  className="w-full bg-[#09090b] border border-zinc-800 rounded-lg px-2.5 py-2 text-xs text-white font-mono focus:outline-none focus:border-[#00ffcc]"
                />
              </div>
              <div>
                <label className="text-[10px] font-mono uppercase text-zinc-400 block mb-1">Curfew</label>
                <input
                  type="text"
                  value={curfewTime}
                  onChange={(e) => setCurfewTime(e.target.value)}
                  placeholder="23:30"
                  className="w-full bg-[#09090b] border border-zinc-800 rounded-lg px-2.5 py-2 text-xs text-white font-mono focus:outline-none focus:border-[#00ffcc]"
                />
              </div>
            </div>
          </div>

          {/* Venue Specs & Logistics */}
          <div className="bg-[#18181b] border border-zinc-800 rounded-xl p-4 space-y-3">
            <h3 className="text-xs font-mono font-black uppercase tracking-widest text-[#A855F7]">
              Venue &amp; Merch Logistics
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setTablesProvided(!tablesProvided)}
                className={`p-3 rounded-lg border text-left flex items-center justify-between cursor-pointer ${
                  tablesProvided
                    ? 'bg-emerald-950/30 border-emerald-500/50 text-emerald-300'
                    : 'bg-[#09090b] border-zinc-800 text-zinc-400'
                }`}
              >
                <span className="flex items-center gap-2 text-xs font-mono font-bold uppercase">
                  <Table2 className="w-4 h-4" /> Tables Provided
                </span>
                <span className="text-[10px] font-mono font-black">{tablesProvided ? 'CONFIRMED' : 'UNSET'}</span>
              </button>

              <button
                type="button"
                onClick={() => setShorePower(!shorePower)}
                className={`p-3 rounded-lg border text-left flex items-center justify-between cursor-pointer ${
                  shorePower
                    ? 'bg-emerald-950/30 border-emerald-500/50 text-emerald-300'
                    : 'bg-[#09090b] border-zinc-800 text-zinc-400'
                }`}
              >
                <span className="flex items-center gap-2 text-xs font-mono font-bold uppercase">
                  <Zap className="w-4 h-4" /> Shore Power Confirmed
                </span>
                <span className="text-[10px] font-mono font-black">{shorePower ? 'CONFIRMED' : 'UNSET'}</span>
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-[10px] font-mono uppercase text-zinc-400 mb-1 flex items-center gap-1">
                  <Wifi className="w-3 h-3 text-[#00ffcc]" /> Wi-Fi Network
                </label>
                <input
                  type="text"
                  value={wifiNetwork}
                  onChange={(e) => setWifiNetwork(e.target.value)}
                  placeholder="Venue-Production-5G"
                  className="w-full bg-[#09090b] border border-zinc-800 rounded-lg px-3 py-2 text-xs text-white font-mono focus:outline-none focus:border-[#00ffcc]"
                />
              </div>
              <div>
                <label className="text-[10px] font-mono uppercase text-zinc-400 block mb-1">Wi-Fi Password</label>
                <input
                  type="text"
                  value={wifiPassword}
                  onChange={(e) => setWifiPassword(e.target.value)}
                  placeholder="Backstage passkey"
                  className="w-full bg-[#09090b] border border-zinc-800 rounded-lg px-3 py-2 text-xs text-white font-mono focus:outline-none focus:border-[#00ffcc]"
                />
              </div>
            </div>

            <div>
              <label className="text-[10px] font-mono uppercase text-zinc-400 mb-1 flex items-center gap-1">
                <ShieldAlert className="w-3 h-3 text-[#E11D48]" /> Emergency Medical Info
              </label>
              <input
                type="text"
                value={emergencyMedicalInfo}
                onChange={(e) => setEmergencyMedicalInfo(e.target.value)}
                placeholder="Nearest ER / Trauma Center address & venue medic contact"
                className="w-full bg-[#09090b] border border-zinc-800 rounded-lg px-3 py-2 text-xs text-white font-sans focus:outline-none focus:border-[#E11D48]"
              />
            </div>

            <div>
              <label className="text-[10px] font-mono uppercase text-zinc-400 mb-1 flex items-center gap-1">
                <FileText className="w-3 h-3 text-[#A855F7]" /> Tech &amp; Hospitality Advance Notes
              </label>
              <textarea
                rows={3}
                value={techHospitalityNotes}
                onChange={(e) => setTechHospitalityNotes(e.target.value)}
                placeholder="Backline share rules, buyouts, runner info, green room access..."
                className="w-full bg-[#09090b] border border-zinc-800 rounded-lg px-3 py-2 text-xs text-white font-sans focus:outline-none focus:border-[#A855F7]"
              />
            </div>
          </div>

          {/* public.itineraries Run-of-Show Editor */}
          <div className="bg-[#18181b] border border-zinc-800 rounded-xl p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-mono font-black uppercase tracking-widest text-white">
                Run-of-Show Itineraries ({itineraries.length})
              </h3>
              {itineraries.length === 0 && (
                <button
                  type="button"
                  onClick={handleSeedDefaultRunOfShow}
                  className="px-2.5 py-1 rounded bg-[#00ffcc]/15 border border-[#00ffcc]/40 text-[#00ffcc] text-[10px] font-mono font-bold uppercase cursor-pointer"
                >
                  Auto-Seed Standard Schedule
                </button>
              )}
            </div>

            {loadingItin ? (
              <p className="text-xs font-mono text-zinc-500">Loading itineraries...</p>
            ) : itineraries.length === 0 ? (
              <p className="text-xs font-mono text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-lg p-2.5">
                No rows in itineraries yet. Add slots below or auto-seed standard run-of-show times.
              </p>
            ) : (
              <div className="space-y-1.5">
                {itineraries.map((row) => (
                  <div
                    key={row.id}
                    className="flex items-center justify-between gap-2 bg-[#09090b] border border-zinc-800 rounded-lg px-3 py-2"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="text-xs font-mono font-black text-[#00ffcc] shrink-0">
                        {formatClockTime(row.time, localePrefs.timeFormat)}
                      </span>
                      <span className="text-xs text-white truncate">{row.activity}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleDeleteItineraryRow(row.id)}
                      className="text-zinc-500 hover:text-[#E11D48] p-1 cursor-pointer shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            <form onSubmit={handleAddItineraryRow} className="grid grid-cols-12 gap-2 pt-2 border-t border-zinc-800">
              <input
                type="text"
                value={newTime}
                onChange={(e) => setNewTime(e.target.value)}
                placeholder="16:30"
                className="col-span-3 bg-[#09090b] border border-zinc-800 rounded-lg px-2.5 py-2 text-xs font-mono text-white focus:outline-none focus:border-[#00ffcc]"
              />
              <input
                type="text"
                value={newActivity}
                onChange={(e) => setNewActivity(e.target.value)}
                placeholder="Soundcheck / Catering / Press"
                className="col-span-7 bg-[#09090b] border border-zinc-800 rounded-lg px-2.5 py-2 text-xs text-white focus:outline-none focus:border-[#00ffcc]"
              />
              <button
                type="submit"
                className="col-span-2 bg-[#A855F7] hover:brightness-110 text-white rounded-lg text-xs font-mono font-bold uppercase flex items-center justify-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" /> Add
              </button>
            </form>
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 bg-[#121216] border-t border-zinc-800 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg bg-[#18181b] border border-zinc-800 text-zinc-300 text-xs font-mono font-bold uppercase cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={isSaving}
            onClick={handleSaveAdvance}
            className="px-5 py-2 rounded-lg bg-[#00ffcc] hover:brightness-110 text-black text-xs font-mono font-black uppercase flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <Save className="w-3.5 h-3.5" />
            {isSaving ? 'Saving Advance...' : 'Save Advance Sheet'}
          </button>
        </div>
      </div>
    </div>
  );
};

export default AdvanceSheetDrawer;
