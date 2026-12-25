import React, { useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  Download,
  ExternalLink,
  Plane,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  Sparkles,
  X,
} from 'lucide-react';
import { Flight } from '../../../types';
import { getSupabase, generateUUID } from '../../../supabase';
import {
  FLIGHT_LIST_COLUMNS,
  FLIGHT_LIST_CORE_COLUMNS,
  runProjectedQuery,
} from '../../../lib/queryProjections';
import { isEgressCircuitBreakerActive } from '../../../lib/egressCircuitBreaker';
import { fetchLiveFlightData } from '../../../flightService';
import { enqueuePendingMutation } from '../../../hooks/useOfflineSync';
import { itinerariesStore } from '../../../utils/indexedDB';
import FlightTicketCard from './FlightTicketCard';

interface FlightTrackerModalProps {
  onClose: () => void;
  flights: Flight[];
  setFlights: React.Dispatch<React.SetStateAction<Flight[]>>;
  commitFlightMutation?: (f: Flight | Flight[]) => void;
  triggerNotification: (msg: string) => void;
  addLog: (msg: string) => void;
  initialIsAdding?: boolean;
  isOffline?: boolean;
  activeBand?: any;
  activeBandId?: string;
  tourId?: string;
  userProfile?: any;
}

const HANDBOOK_TOPICS = [
  {
    key: 'batteries',
    label: 'Lithium Batteries',
    title: 'Lithium-Ion & Wireless Pack Mandate',
    body:
      'Spare lithium-ion cells, IEM rechargeable packs, and power banks are prohibited in checked pelicans. Keep all loose cells under 100Wh inside cabin carry-on bags with terminals taped or capped.',
  },
  {
    key: 'instruments',
    label: 'Guitars & Neck Tension',
    title: 'String Tension & Pressurization Safety',
    body:
      'Detune guitars and basses by one full step before gate or cargo check-in. Cargo hold temperature drops and pressure shifts contract wood and can crack headstock joints under full string tension.',
  },
  {
    key: 'cases',
    label: 'TSA Locks & 70lb Cap',
    title: 'TSA-007 Latches & Overweight Media Rate',
    body:
      'Equip ATA flight cases with TSA-007 latches so screeners never force hardware open. Flag cases over 50 lbs clearly and carry band media/union credentials for overweight baggage rate reductions.',
  },
  {
    key: 'rf_trackers',
    label: 'RF Racks & AirTags',
    title: 'RF Consoles & Hidden Case Trackers',
    body:
      'Remove internal backup batteries from rack units and declare wireless transmitters at check-in. Embed AirTag/SmartTag beacons inside case foam linings to verify tarmac loading before pushback.',
  },
] as const;

export default function FlightTrackerModal({
  flights,
  setFlights,
  commitFlightMutation,
  triggerNotification,
  addLog,
  initialIsAdding = false,
  isOffline = false,
  activeBand,
  activeBandId,
  tourId,
}: FlightTrackerModalProps) {
  const resolvedBandId = activeBand?.id || activeBandId || undefined;

  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');

  // Add Flight Form State (All itinerary fields visible by default)
  const [isAdding, setIsAdding] = useState(initialIsAdding);
  const [newTraveler, setNewTraveler] = useState('');
  const [newAirline, setNewAirline] = useState('');
  const [newFlightNo, setNewFlightNo] = useState('');
  const [newDepDate, setNewDepDate] = useState(() => new Date().toISOString().split('T')[0]);
  const [newDepAirport, setNewDepAirport] = useState('');
  const [newArrAirport, setNewArrAirport] = useState('');
  const [newDepTime, setNewDepTime] = useState('');
  const [newArrTime, setNewArrTime] = useState('');
  const [newStatus, setNewStatus] = useState<Flight['status']>('Scheduled');
  const [newTerminal, setNewTerminal] = useState('');
  const [newGate, setNewGate] = useState('');
  const [newSeat, setNewSeat] = useState('');
  const [newNotes, setNewNotes] = useState('');
  const [isSyncingLiveFlight, setIsSyncingLiveFlight] = useState(false);
  const [isRefreshingDb, setIsRefreshingDb] = useState(false);

  // Editing state for an existing card
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTraveler, setEditTraveler] = useState('');
  const [editAirline, setEditAirline] = useState('');
  const [editFlightNo, setEditFlightNo] = useState('');
  const [editDepAirport, setEditDepAirport] = useState('');
  const [editArrAirport, setEditArrAirport] = useState('');
  const [editDepTime, setEditDepTime] = useState('');
  const [editArrTime, setEditArrTime] = useState('');
  const [editStatus, setEditStatus] = useState<Flight['status']>('Scheduled');
  const [editTerminal, setEditTerminal] = useState('');
  const [editGate, setEditGate] = useState('');
  const [editSeat, setEditSeat] = useState('');
  const [editNotes, setEditNotes] = useState('');

  // Touring Transit Handbook state (4 tabs in a 2x2 grid)
  const [selectedTSATopic, setSelectedTSATopic] = useState<string>('batteries');

  // Populate quick-fill traveler chips strictly from the active band's actual roster members (hide if empty)
  const bandRosterMembers = useMemo(() => {
    const names: string[] = [];
    const pushUnique = (raw?: string | null) => {
      const cleaned = (raw || '').trim();
      if (!cleaned) return;
      if (!names.some((n) => n.toLowerCase() === cleaned.toLowerCase())) {
        names.push(cleaned);
      }
    };

    const formatMember = (m: any) => {
      if (typeof m === 'string') return m.trim();
      if (!m || typeof m !== 'object') return '';
      const rawName = String(m.name || m.full_name || m.username || '').trim();
      if (!rawName) return '';
      const cleanName = rawName.replace(/^You\s*\((.+)\)$/i, '$1').trim();
      if (!cleanName || cleanName === 'undefined') return '';
      const role = String(m.instrument || m.role || '').trim();
      if (role && !cleanName.toLowerCase().includes(role.toLowerCase()) && role.length <= 24) {
        return `${cleanName} (${role})`;
      }
      return cleanName;
    };

    const candidateLists = [activeBand?.members, activeBand?.band_members, activeBand?.lineup];
    for (const list of candidateLists) {
      if (Array.isArray(list)) {
        list.forEach((m) => pushUnique(formatMember(m)));
      }
    }

    if (resolvedBandId && typeof window !== 'undefined') {
      try {
        const saved = localStorage.getItem(`nexus_core_team_members_${resolvedBandId}`);
        if (saved) {
          const parsed = JSON.parse(saved);
          if (Array.isArray(parsed)) {
            parsed.forEach((m) => pushUnique(formatMember(m)));
          }
        }
      } catch {
        // ignore parse errors
      }
    }

    return names;
  }, [activeBand, resolvedBandId]);

  // Scope flights strictly to activeBand.id (and optional tourId)
  const bandScopedFlights = useMemo(() => {
    return (flights || []).filter((f) => {
      if (!f) return false;
      if (resolvedBandId && f.band_id && f.band_id !== resolvedBandId) {
        return false;
      }
      if (tourId && f.tour_id && f.tour_id !== tourId) {
        return false;
      }
      return true;
    });
  }, [flights, resolvedBandId, tourId]);

  // Persist flight creation or update via commitFlightMutation (no double-insert)
  const persistFlightChange = (flight: Flight, isInsert: boolean) => {
    const scopedFlight: Flight = {
      ...flight,
      band_id: flight.band_id || resolvedBandId,
      tour_id: flight.tour_id || tourId,
    };

    if (commitFlightMutation) {
      commitFlightMutation(scopedFlight);
    } else {
      setFlights((prev) => {
        if (isInsert) {
          return [scopedFlight, ...prev];
        }
        return prev.map((f) => (f.id === scopedFlight.id ? scopedFlight : f));
      });
    }
  };

  // Optional live flight lookup against /api/flights/search (no tour_flights_v1 insert, no random airport fabrication)
  const handleSyncLiveFlight = async () => {
    const cleanNo = newFlightNo.trim().toUpperCase();
    if (!cleanNo) {
      triggerNotification('Enter a flight number (e.g. UA542) to look up schedule details.');
      return;
    }

    setIsSyncingLiveFlight(true);
    try {
      const flightData = await fetchLiveFlightData(cleanNo, newDepDate);
      if (flightData.airline) setNewAirline(flightData.airline);
      if (flightData.departureAirport) setNewDepAirport(flightData.departureAirport);
      if (flightData.arrivalAirport) setNewArrAirport(flightData.arrivalAirport);
      if (flightData.departureTime) setNewDepTime(flightData.departureTime);
      if (flightData.arrivalTime) setNewArrTime(flightData.arrivalTime);
      if (flightData.arrivalTerminal || flightData.departureTerminal) {
        setNewTerminal(flightData.arrivalTerminal || flightData.departureTerminal);
      }
      if (flightData.arrivalGate || flightData.departureGate) {
        setNewGate(flightData.arrivalGate || flightData.departureGate);
      }

      const validStatuses: Flight['status'][] = [
        'Scheduled',
        'Boarding',
        'In Transit',
        'Landed',
        'Needs Pickup',
        'Picked up',
        'Delayed',
      ];
      if (validStatuses.includes(flightData.status as Flight['status'])) {
        setNewStatus(flightData.status as Flight['status']);
      }

      triggerNotification(`Populated live schedule for ${cleanNo}.`);
    } catch (error: any) {
      triggerNotification(
        error?.message || 'Live lookup unavailable — complete itinerary fields below.'
      );
    } finally {
      setIsSyncingLiveFlight(false);
    }
  };

  // Add Flight Itinerary (single insert via persistFlightChange)
  const handleAddFlight = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTraveler.trim() || !newFlightNo.trim()) {
      triggerNotification('Please enter both Traveler Name and Flight Number.');
      return;
    }

    const flightObj: Flight = {
      id: generateUUID(),
      band_id: resolvedBandId,
      tour_id: tourId,
      travelerName: newTraveler.trim(),
      airline: newAirline.trim() || 'Airline',
      flightNumber: newFlightNo.trim().toUpperCase(),
      departureAirport: (newDepAirport.trim() || 'TBD').toUpperCase(),
      arrivalAirport: (newArrAirport.trim() || 'TBD').toUpperCase(),
      departureTime: newDepTime.trim() || 'TBD',
      arrivalTime: newArrTime.trim() || 'TBD',
      departureDate: newDepDate || undefined,
      status: newStatus,
      terminal: newTerminal.trim() || undefined,
      gate: newGate.trim() || undefined,
      seat: newSeat.trim().toUpperCase() || undefined,
      notes: newNotes.trim() || undefined,
    };

    persistFlightChange(flightObj, true);
    addLog(
      `Saved flight itinerary: ${flightObj.travelerName} (${flightObj.airline} ${flightObj.flightNumber})`
    );
    triggerNotification(`Saved flight itinerary for ${flightObj.travelerName}.`);

    // Reset form fields
    setNewTraveler('');
    setNewAirline('');
    setNewFlightNo('');
    setNewDepAirport('');
    setNewArrAirport('');
    setNewDepTime('');
    setNewArrTime('');
    setNewStatus('Scheduled');
    setNewTerminal('');
    setNewGate('');
    setNewSeat('');
    setNewNotes('');
    setIsAdding(false);
  };

  const startEditing = (flight: Flight) => {
    setEditingId(flight.id);
    setEditTraveler(flight.travelerName || '');
    setEditAirline(flight.airline || '');
    setEditFlightNo(flight.flightNumber || '');
    setEditDepAirport(flight.departureAirport || '');
    setEditArrAirport(flight.arrivalAirport || '');
    setEditDepTime(flight.departureTime || '');
    setEditArrTime(flight.arrivalTime || '');
    setEditStatus(flight.status || 'Scheduled');
    setEditTerminal(flight.terminal || '');
    setEditGate(flight.gate || '');
    setEditSeat(flight.seat || '');
    setEditNotes(flight.notes || '');
  };

  const handleSaveEdit = (id: string) => {
    if (!editTraveler.trim() || !editFlightNo.trim()) {
      triggerNotification('Traveler name and Flight number are required.');
      return;
    }

    const existing = bandScopedFlights.find((f) => f.id === id);
    if (!existing) return;

    const updated: Flight = {
      ...existing,
      band_id: existing.band_id || resolvedBandId,
      travelerName: editTraveler.trim(),
      airline: editAirline.trim() || 'Airline',
      flightNumber: editFlightNo.trim().toUpperCase(),
      departureAirport: (editDepAirport.trim() || 'TBD').toUpperCase(),
      arrivalAirport: (editArrAirport.trim() || 'TBD').toUpperCase(),
      departureTime: editDepTime.trim() || 'TBD',
      arrivalTime: editArrTime.trim() || 'TBD',
      status: editStatus,
      terminal: editTerminal.trim() || undefined,
      gate: editGate.trim() || undefined,
      seat: editSeat.trim().toUpperCase() || undefined,
      notes: editNotes.trim() || undefined,
    };

    persistFlightChange(updated, false);
    addLog(
      `Updated flight for ${updated.travelerName}: ${updated.airline} ${updated.flightNumber} (${updated.status})`
    );
    triggerNotification('Flight itinerary updated.');
    setEditingId(null);
  };

  const handleQuickStatusToggle = (id: string, currentStatus: Flight['status']) => {
    const statusOrder: Flight['status'][] = [
      'Scheduled',
      'Reminder Set',
      'Boarding',
      'In Transit',
      'Landed',
      'Needs Pickup',
      'Picked up',
      'Delayed',
    ];
    const currentIndex = statusOrder.indexOf(currentStatus);
    const nextStatus = statusOrder[(currentIndex + 1) % statusOrder.length];

    const existing = bandScopedFlights.find((f) => f.id === id);
    if (!existing) return;

    const updated: Flight = {
      ...existing,
      band_id: existing.band_id || resolvedBandId,
      status: nextStatus,
    };
    persistFlightChange(updated, false);
    addLog(`Flight ${updated.flightNumber} status updated to ${nextStatus}`);
    triggerNotification(`${updated.flightNumber} status → ${nextStatus}`);
  };

  const formatFlightPassText = (f: Flight): string => {
    const lines = [
      `FLIGHT ITINERARY — ${f.travelerName.toUpperCase()}`,
      `Carrier / Flight: ${f.airline} ${f.flightNumber}`,
      `Route: ${f.departureAirport} (${f.departureTime}) → ${f.arrivalAirport} (${f.arrivalTime})`,
      `Status: ${f.status}`,
    ];
    const meta = [
      f.terminal ? `Terminal ${f.terminal}` : '',
      f.gate ? `Gate ${f.gate}` : '',
      f.seat ? `Seat ${f.seat}` : '',
    ]
      .filter(Boolean)
      .join(' · ');
    if (meta) lines.push(`Boarding: ${meta}`);
    if (f.notes) lines.push(`Notes: ${f.notes}`);
    return lines.join('\n');
  };

  const copyTextToClipboard = async (text: string, successToast: string) => {
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(text);
        triggerNotification(successToast);
        return;
      }
    } catch {
      // fallback below
    }
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      triggerNotification(successToast);
    } catch {
      triggerNotification('Unable to access clipboard in this browser.');
    }
  };

  const handleCardAction = (flight: Flight, action: 'pickup' | 'reminder' | 'export') => {
    if (action === 'pickup') {
      const updated: Flight = {
        ...flight,
        band_id: flight.band_id || resolvedBandId,
        status: 'Picked up',
      };
      persistFlightChange(updated, false);
      addLog(
        `[LOGISTICS] Ground pickup confirmed for ${flight.travelerName} (${flight.flightNumber}) at ${flight.arrivalAirport}`
      );
      triggerNotification(`${flight.travelerName} marked as Picked Up.`);
    } else if (action === 'reminder') {
      const updated: Flight = {
        ...flight,
        band_id: flight.band_id || resolvedBandId,
        status: flight.status === 'Scheduled' ? 'Reminder Set' : flight.status,
      };
      persistFlightChange(updated, false);
      addLog(`[ALERT] Arrival reminder set for ${flight.travelerName} (${flight.flightNumber} ETA ${flight.arrivalTime})`);
      triggerNotification(`Arrival alert set for ${flight.travelerName} (${flight.flightNumber}).`);
    } else if (action === 'export') {
      copyTextToClipboard(
        formatFlightPassText(flight),
        `Copied ${flight.travelerName}'s boarding pass to clipboard.`
      );
    }
  };

  const handleExportAllPasses = () => {
    if (filteredFlights.length === 0) {
      triggerNotification('No flights to export.');
      return;
    }
    const header = `TOUR FLIGHT MANIFEST (${activeBand?.name || 'Active Roster'} — ${
      filteredFlights.length
    } ${filteredFlights.length === 1 ? 'Flight' : 'Flights'})`;
    const body = filteredFlights.map((f) => formatFlightPassText(f)).join('\n\n---\n\n');
    copyTextToClipboard(
      `${header}\n\n${body}`,
      `Copied ${filteredFlights.length} flight ${
        filteredFlights.length === 1 ? 'itinerary' : 'itineraries'
      } to clipboard.`
    );
  };

  const handleRefreshFlightsFromDb = async () => {
    const supabase = getSupabase();
    if (!supabase || isOffline || !navigator.onLine || isEgressCircuitBreakerActive()) {
      triggerNotification('Offline mode active — displaying cached flight manifest.');
      return;
    }

    setIsRefreshingDb(true);
    try {
      const { data, error } = await runProjectedQuery(
        (cols) => {
          let q = supabase
            .from('flights')
            .select(cols)
            .order('departure_time', { ascending: false })
            .limit(40);
          if (resolvedBandId) {
            q = q.eq('band_id', resolvedBandId);
          }
          return q;
        },
        FLIGHT_LIST_COLUMNS,
        FLIGHT_LIST_CORE_COLUMNS
      );
      if (!error && Array.isArray(data)) {
        const mapped: Flight[] = data.map((f: any) => ({
          id: f.id,
          band_id: f.band_id || resolvedBandId,
          tour_id: f.tour_id || undefined,
          travelerName: f.traveler_name || f.travelerName || '',
          airline: f.airline || '',
          flightNumber: f.flight_number || f.flightNumber || '',
          departureAirport: f.origin || f.departure_airport || f.departureAirport || '',
          arrivalAirport: f.destination || f.arrival_airport || f.arrivalAirport || '',
          departureTime: f.departure_time || f.departureTime || '',
          arrivalTime: f.arrival_time || f.arrivalTime || '',
          status: f.status || 'Scheduled',
          terminal: f.terminal || '',
          gate: f.gate || '',
          seat: f.seat || '',
          notes: f.notes || '',
        }));
        setFlights((prev) => {
          const unsyncedLocal = (prev || []).filter(
            (item) =>
              item.is_synced === false &&
              (!resolvedBandId || !item.band_id || item.band_id === resolvedBandId) &&
              !mapped.some((m) => m.id === item.id)
          );
          const combined = [...unsyncedLocal, ...mapped];
          itinerariesStore
            .setItem('nexus_master_itineraries', JSON.stringify(combined))
            .catch(() => {});
          return combined;
        });
        triggerNotification(`Synchronized ${mapped.length} flight records.`);
      } else {
        triggerNotification('Flight manifest is up to date.');
      }
    } catch {
      triggerNotification('Flight manifest is up to date.');
    } finally {
      setIsRefreshingDb(false);
    }
  };

  // Delete flight entry (called after inline 2-tap Confirm inside FlightTicketCard)
  const handleDeleteFlight = async (id: string, travelerName: string) => {
    setFlights((prev) => {
      const next = prev.filter((f) => f.id !== id);
      itinerariesStore.setItem('nexus_master_itineraries', JSON.stringify(next)).catch(() => {});
      return next;
    });

    const supabase = getSupabase();
    if (supabase && !isOffline && navigator.onLine) {
      try {
        const res = await supabase.from('flights').delete().eq('id', id);
        if (res.error) {
          enqueuePendingMutation('flights', 'delete', null, [{ column: 'id', value: id }]);
        }
      } catch {
        enqueuePendingMutation('flights', 'delete', null, [{ column: 'id', value: id }]);
      }
    } else {
      enqueuePendingMutation('flights', 'delete', null, [{ column: 'id', value: id }]);
    }

    addLog(`Removed flight itinerary for ${travelerName}`);
    triggerNotification(`Removed ${travelerName}'s flight.`);
  };

  // Filtered flights by search & status
  const filteredFlights = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return bandScopedFlights.filter((flight) => {
      const matchSearch =
        !q ||
        (flight.travelerName || '').toLowerCase().includes(q) ||
        (flight.flightNumber || '').toLowerCase().includes(q) ||
        (flight.airline || '').toLowerCase().includes(q) ||
        (flight.departureAirport || '').toLowerCase().includes(q) ||
        (flight.arrivalAirport || '').toLowerCase().includes(q);

      const matchStatus = statusFilter === 'ALL' || flight.status === statusFilter;
      return matchSearch && matchStatus;
    });
  }, [bandScopedFlights, searchTerm, statusFilter]);

  // 4-Stat Summary Bar (TOTAL BOOKED, READY / IN AIR, DELAYED, NEEDS PICKUP)
  const stats = useMemo(() => {
    return {
      total: bandScopedFlights.length,
      readyOrInAir: bandScopedFlights.filter(
        (f) =>
          f.status === 'Scheduled' ||
          f.status === 'Reminder Set' ||
          f.status === 'Boarding' ||
          f.status === 'In Transit'
      ).length,
      delayed: bandScopedFlights.filter((f) => f.status === 'Delayed').length,
      needsPickup: bandScopedFlights.filter((f) => f.status === 'Needs Pickup').length,
    };
  }, [bandScopedFlights]);

  const activeHandbookTopic =
    HANDBOOK_TOPICS.find((t) => t.key === selectedTSATopic) || HANDBOOK_TOPICS[0];

  const cleanNewFlightCode = newFlightNo.trim().replace(/\s+/g, '').toUpperCase();

  return (
    <div className="w-full flex flex-col bg-[#08090d] text-zinc-100 font-sans">
      {/* SLEEK DARK-OBSIDIAN AVIATION HEADER */}
      <div className="px-4 sm:px-6 py-4 border-b border-zinc-900 bg-gradient-to-r from-zinc-950 via-[#0a0d14] to-zinc-950 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center shrink-0">
            <Plane className="w-4 h-4 text-emerald-400" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h3 className="text-xs sm:text-sm font-mono font-black text-white uppercase tracking-wider truncate">
                Crew Air Transit &amp; Boarding Passes
              </h3>
              {activeBand?.name && (
                <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-zinc-900 border border-zinc-800 text-emerald-400 font-bold truncate max-w-[140px]">
                  {activeBand.name}
                </span>
              )}
            </div>
            <p className="text-[11px] text-zinc-400 font-sans truncate">
              Track crew flight legs, terminal gates, and ground pickup handoffs.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setIsAdding(!isAdding)}
          className={`px-3.5 py-2 rounded-xl font-mono text-xs font-bold uppercase tracking-wider transition-colors flex items-center gap-1.5 cursor-pointer shrink-0 ${
            isAdding
              ? 'bg-zinc-900 hover:bg-zinc-800 text-zinc-300 border border-zinc-700'
              : 'bg-emerald-500 hover:bg-emerald-400 text-black font-black'
          }`}
        >
          {isAdding ? <X className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5 stroke-[2.5]" />}
          <span>{isAdding ? 'Close Form' : '+ Add Flight'}</span>
        </button>
      </div>

      {/* 4-STAT SUMMARY BAR (NO DUPLICATE TRAILING DOTS) */}
      <div className="grid grid-cols-2 sm:grid-cols-4 border-b border-zinc-900 bg-zinc-950/80 text-left">
        <div className="p-3 border-r border-b sm:border-b-0 border-zinc-900 flex flex-col justify-center">
          <span className="text-[9px] font-mono text-zinc-500 uppercase tracking-widest font-bold">
            Total Booked
          </span>
          <span className="text-lg font-mono font-black text-white mt-0.5 tabular-nums">
            {stats.total}
          </span>
        </div>

        <div className="p-3 sm:border-r border-b sm:border-b-0 border-zinc-900 flex flex-col justify-center">
          <span className="text-[9px] font-mono text-emerald-400 uppercase tracking-widest font-bold">
            Ready / In Air
          </span>
          <span className="text-lg font-mono font-black text-emerald-400 mt-0.5 tabular-nums">
            {stats.readyOrInAir}
          </span>
        </div>

        <div className="p-3 border-r border-zinc-900 flex flex-col justify-center">
          <span className="text-[9px] font-mono text-rose-400 uppercase tracking-widest font-bold">
            Delayed
          </span>
          <span className="text-lg font-mono font-black text-rose-400 mt-0.5 tabular-nums">
            {stats.delayed}
          </span>
        </div>

        <div className="p-3 flex flex-col justify-center">
          <span className="text-[9px] font-mono text-amber-400 uppercase tracking-widest font-bold">
            Needs Pickup
          </span>
          <span className="text-lg font-mono font-black text-amber-400 mt-0.5 tabular-nums">
            {stats.needsPickup}
          </span>
        </div>
      </div>

      {/* SEARCH & STATUS FILTER ROW */}
      <div className="p-4 bg-zinc-950/60 border-b border-zinc-900 flex flex-col sm:flex-row gap-2.5">
        <div className="relative flex-1 min-w-0">
          <Search className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Search traveler, flight #, carrier, or airport..."
            className="w-full bg-zinc-900/90 border border-zinc-800 focus:outline-none focus:border-emerald-500/60 text-xs pl-9 pr-3 py-2.5 rounded-xl text-white font-mono placeholder:text-zinc-500"
          />
        </div>

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="bg-zinc-900/90 border border-zinc-800 focus:outline-none focus:border-emerald-500/60 text-xs rounded-xl px-3.5 py-2.5 text-zinc-200 font-mono cursor-pointer shrink-0"
        >
          <option value="ALL">All Statuses</option>
          <option value="Scheduled">Booked / Ready</option>
          <option value="Reminder Set">Alert Set</option>
          <option value="Boarding">Now Boarding</option>
          <option value="In Transit">In Air / En Route</option>
          <option value="Landed">Landed</option>
          <option value="Needs Pickup">Needs Pickup</option>
          <option value="Picked up">Picked Up</option>
          <option value="Delayed">Delayed</option>
        </select>
      </div>

      {/* MAIN BODY */}
      <div className="p-4 sm:p-6 space-y-6">
        {/* ADD FLIGHT ITINERARY FORM (ALL FIELDS SHOWN BY DEFAULT) */}
        <AnimatePresence>
          {isAdding && (
            <motion.form
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              onSubmit={handleAddFlight}
              className="border border-emerald-500/30 bg-zinc-950/90 p-4 sm:p-5 rounded-2xl space-y-4 overflow-hidden text-left"
            >
              <div className="flex flex-wrap justify-between items-center gap-2 border-b border-zinc-900 pb-2.5">
                <span className="text-xs font-mono font-bold text-emerald-400 uppercase tracking-wider flex items-center gap-1.5">
                  <Plane className="w-3.5 h-3.5" />
                  <span>New Crew Flight Itinerary</span>
                </span>

                {/* Roster Quick-Fill Chips (populated strictly from active band roster; hidden if empty) */}
                {bandRosterMembers.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[9px] font-mono text-zinc-500 uppercase mr-1">
                      Roster:
                    </span>
                    {bandRosterMembers.slice(0, 6).map((member) => (
                      <button
                        key={member}
                        type="button"
                        onClick={() => setNewTraveler(member)}
                        className={`text-[10px] font-mono font-bold py-1 px-2 rounded-md border transition cursor-pointer ${
                          newTraveler === member
                            ? 'bg-emerald-500/20 border-emerald-500/50 text-emerald-300'
                            : 'bg-zinc-900 border-zinc-800 text-zinc-300 hover:border-zinc-700 hover:text-white'
                        }`}
                      >
                        + {member}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Row 1: Traveler Name, Flight Number + Optional Live Lookup, Departure Date */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="text-[9px] font-mono text-zinc-400 block uppercase font-bold mb-1">
                    Traveler Name *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="Crew or band member name"
                    value={newTraveler}
                    onChange={(e) => setNewTraveler(e.target.value)}
                    className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-emerald-500/60"
                  />
                </div>

                <div>
                  <label className="text-[9px] font-mono text-zinc-400 block uppercase font-bold mb-1">
                    Flight Number *
                  </label>
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      required
                      placeholder="e.g. UA542"
                      value={newFlightNo}
                      onChange={(e) => setNewFlightNo(e.target.value.toUpperCase())}
                      className="flex-1 min-w-0 bg-zinc-900 border border-zinc-800 rounded-lg px-3 py-2 text-xs text-white font-mono uppercase focus:outline-none focus:border-emerald-500/60"
                    />
                    <button
                      type="button"
                      onClick={handleSyncLiveFlight}
                      disabled={isSyncingLiveFlight}
                      className="px-2.5 py-2 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-emerald-300 font-mono text-[10px] font-bold uppercase tracking-wider cursor-pointer shrink-0 disabled:opacity-50"
                      title="Look up flight schedule by flight number"
                    >
                      {isSyncingLiveFlight ? 'Syncing...' : 'Sync Live'}
                    </button>
                  </div>
                </div>

                <div>
                  <label className="text-[9px] font-mono text-zinc-400 block uppercase font-bold mb-1">
                    Departure Date
                  </label>
                  <input
                    type="date"
                    value={newDepDate}
                    onChange={(e) => setNewDepDate(e.target.value)}
                    className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-3 py-2 text-xs text-white font-mono focus:outline-none focus:border-emerald-500/60"
                  />
                </div>
              </div>

              {/* Row 2: Carrier, Status, Origin (IATA), Destination (IATA) */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="col-span-2 sm:col-span-1">
                  <label className="text-[9px] font-mono text-zinc-400 block uppercase font-bold mb-1">
                    Carrier
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. Delta, United"
                    value={newAirline}
                    onChange={(e) => setNewAirline(e.target.value)}
                    className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-emerald-500/60"
                  />
                </div>

                <div className="col-span-2 sm:col-span-1">
                  <label className="text-[9px] font-mono text-zinc-400 block uppercase font-bold mb-1">
                    Status
                  </label>
                  <select
                    value={newStatus}
                    onChange={(e) => setNewStatus(e.target.value as Flight['status'])}
                    className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-3 py-2 text-xs text-white font-mono focus:outline-none focus:border-emerald-500/60"
                  >
                    <option value="Scheduled">Booked / Ready</option>
                    <option value="Reminder Set">Alert Set</option>
                    <option value="Boarding">Now Boarding</option>
                    <option value="In Transit">In Air / En Route</option>
                    <option value="Landed">Landed</option>
                    <option value="Needs Pickup">Needs Pickup</option>
                    <option value="Picked up">Picked Up</option>
                    <option value="Delayed">Delayed</option>
                  </select>
                </div>

                <div>
                  <label className="text-[9px] font-mono text-zinc-400 block uppercase font-bold mb-1">
                    Origin (IATA)
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. LAX"
                    value={newDepAirport}
                    onChange={(e) => setNewDepAirport(e.target.value.toUpperCase())}
                    className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-3 py-2 text-xs text-white font-mono uppercase focus:outline-none focus:border-emerald-500/60"
                  />
                </div>

                <div>
                  <label className="text-[9px] font-mono text-zinc-400 block uppercase font-bold mb-1">
                    Destination (IATA)
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. ORD"
                    value={newArrAirport}
                    onChange={(e) => setNewArrAirport(e.target.value.toUpperCase())}
                    className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-3 py-2 text-xs text-white font-mono uppercase focus:outline-none focus:border-emerald-500/60"
                  />
                </div>
              </div>

              {/* Row 3: Departure Time, Arrival Time, Terminal, Gate, Seat */}
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                <div>
                  <label className="text-[9px] font-mono text-zinc-400 block uppercase font-bold mb-1">
                    Departure Time
                  </label>
                  <input
                    type="text"
                    placeholder="08:15 AM"
                    value={newDepTime}
                    onChange={(e) => setNewDepTime(e.target.value)}
                    className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-3 py-2 text-xs text-white font-mono focus:outline-none focus:border-emerald-500/60"
                  />
                </div>

                <div>
                  <label className="text-[9px] font-mono text-zinc-400 block uppercase font-bold mb-1">
                    Arrival Time
                  </label>
                  <input
                    type="text"
                    placeholder="02:10 PM"
                    value={newArrTime}
                    onChange={(e) => setNewArrTime(e.target.value)}
                    className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-3 py-2 text-xs text-white font-mono focus:outline-none focus:border-emerald-500/60"
                  />
                </div>

                <div>
                  <label className="text-[9px] font-mono text-zinc-400 block uppercase font-bold mb-1">
                    Terminal
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. T2"
                    value={newTerminal}
                    onChange={(e) => setNewTerminal(e.target.value)}
                    className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-3 py-2 text-xs text-white font-mono focus:outline-none focus:border-emerald-500/60"
                  />
                </div>

                <div>
                  <label className="text-[9px] font-mono text-zinc-400 block uppercase font-bold mb-1">
                    Gate
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. B14"
                    value={newGate}
                    onChange={(e) => setNewGate(e.target.value)}
                    className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-3 py-2 text-xs text-white font-mono focus:outline-none focus:border-emerald-500/60"
                  />
                </div>

                <div className="col-span-2 sm:col-span-1">
                  <label className="text-[9px] font-mono text-zinc-400 block uppercase font-bold mb-1">
                    Seat
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. 14A"
                    value={newSeat}
                    onChange={(e) => setNewSeat(e.target.value.toUpperCase())}
                    className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-3 py-2 text-xs text-white font-mono uppercase focus:outline-none focus:border-emerald-500/60"
                  />
                </div>
              </div>

              {/* Row 4: Pickup / Gear Notes */}
              <div>
                <label className="text-[9px] font-mono text-zinc-400 block uppercase font-bold mb-1">
                  Pickup &amp; Gear Notes
                </label>
                <input
                  type="text"
                  placeholder="Curbside pickup zone, checked guitar vaults, or sprinter driver contact..."
                  value={newNotes}
                  onChange={(e) => setNewNotes(e.target.value)}
                  className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-emerald-500/60"
                />
              </div>

              {/* External Public Flight Radar Helper Links + Submit CTA */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-zinc-900">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[10px] font-mono text-zinc-500 mr-1">Verify schedule:</span>
                  <a
                    href={
                      cleanNewFlightCode
                        ? `https://www.flightaware.com/live/flight/${encodeURIComponent(cleanNewFlightCode)}`
                        : 'https://www.flightaware.com'
                    }
                    target="_blank"
                    rel="noopener noreferrer"
                    referrerPolicy="no-referrer"
                    className="text-[10px] font-mono px-2.5 py-1 rounded-md bg-zinc-900 border border-zinc-800 text-zinc-300 hover:text-white inline-flex items-center gap-1 no-underline"
                  >
                    <span>FlightAware</span>
                    <ExternalLink className="w-3 h-3 text-emerald-400" />
                  </a>
                  <a
                    href={
                      cleanNewFlightCode
                        ? `https://www.flightradar24.com/data/flights/${encodeURIComponent(
                            cleanNewFlightCode.toLowerCase()
                          )}`
                        : 'https://www.flightradar24.com'
                    }
                    target="_blank"
                    rel="noopener noreferrer"
                    referrerPolicy="no-referrer"
                    className="text-[10px] font-mono px-2.5 py-1 rounded-md bg-zinc-900 border border-zinc-800 text-zinc-300 hover:text-white inline-flex items-center gap-1 no-underline"
                  >
                    <span>FlightRadar24</span>
                    <ExternalLink className="w-3 h-3 text-amber-400" />
                  </a>
                  <a
                    href={
                      cleanNewFlightCode
                        ? `https://www.google.com/travel/flights?q=${encodeURIComponent(
                            `Flight ${cleanNewFlightCode} ${newDepDate || ''}`.trim()
                          )}`
                        : 'https://www.google.com/travel/flights'
                    }
                    target="_blank"
                    rel="noopener noreferrer"
                    referrerPolicy="no-referrer"
                    className="text-[10px] font-mono px-2.5 py-1 rounded-md bg-zinc-900 border border-zinc-800 text-zinc-300 hover:text-white inline-flex items-center gap-1 no-underline"
                  >
                    <span>Google Status</span>
                    <ExternalLink className="w-3 h-3 text-sky-400" />
                  </a>
                </div>

                <button
                  type="submit"
                  className="bg-emerald-500 hover:bg-emerald-400 text-black font-mono font-black uppercase tracking-wider text-xs px-5 py-2.5 rounded-xl transition-colors cursor-pointer shrink-0"
                >
                  Save Flight Itinerary
                </button>
              </div>
            </motion.form>
          )}
        </AnimatePresence>

        {/* SAVED BOARDING PASSES / EMPTY STATE (NO DUPLICATE LAUNCH FLIGHT CREATOR BUTTON) */}
        <div className="space-y-4">
          {filteredFlights.length === 0 ? (
            <div className="text-center py-10 px-4 border border-dashed border-zinc-800 rounded-2xl bg-zinc-950/40">
              <Plane className="w-8 h-8 text-zinc-600 mx-auto mb-2.5" />
              <h4 className="text-xs font-mono font-bold text-zinc-300 uppercase tracking-wider">
                {bandScopedFlights.length === 0
                  ? 'No Crew Flights Logged Yet'
                  : 'No Flights Match Current Filter'}
              </h4>
              <p className="text-xs text-zinc-500 font-sans mt-1 max-w-md mx-auto">
                {bandScopedFlights.length === 0
                  ? 'Use "+ Add Flight" above to log airline carriers, gate assignments, and airport ground pickups for this band.'
                  : 'Clear the search query or switch the status dropdown back to All Statuses.'}
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Manifest Toolbar: Refresh Flights & Export Pass */}
              <div className="grid grid-cols-2 gap-2.5 p-1.5 bg-zinc-950 border border-zinc-900 rounded-xl">
                <button
                  type="button"
                  onClick={handleRefreshFlightsFromDb}
                  disabled={isRefreshingDb}
                  className="font-mono text-[10px] font-bold uppercase py-2 rounded-lg bg-zinc-900/90 hover:bg-zinc-800 text-zinc-200 hover:text-white border border-zinc-800 transition flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 text-emerald-400 ${isRefreshingDb ? 'animate-spin' : ''}`}
                  />
                  <span>Refresh Flights</span>
                </button>
                <button
                  type="button"
                  onClick={handleExportAllPasses}
                  className="font-mono text-[10px] font-bold uppercase py-2 rounded-lg bg-zinc-900/90 hover:bg-zinc-800 text-zinc-200 hover:text-white border border-zinc-800 transition flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Export Pass</span>
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {filteredFlights.map((flight, idx) => (
                  <FlightTicketCard
                    key={`${flight.id}-${idx}`}
                    flight={flight}
                    isEditing={editingId === flight.id}
                    isOffline={isOffline}
                    onEdit={() => startEditing(flight)}
                    onCancelEdit={() => setEditingId(null)}
                    onDelete={() => handleDeleteFlight(flight.id, flight.travelerName)}
                    onSave={() => handleSaveEdit(flight.id)}
                    onQuickStatusToggle={() => handleQuickStatusToggle(flight.id, flight.status)}
                    onExecuteAction={(action) => handleCardAction(flight, action)}
                    editTraveler={editTraveler}
                    setEditTraveler={setEditTraveler}
                    editAirline={editAirline}
                    setEditAirline={setEditAirline}
                    editFlightNo={editFlightNo}
                    setEditFlightNo={setEditFlightNo}
                    editDepAirport={editDepAirport}
                    setEditDepAirport={setEditDepAirport}
                    editArrAirport={editArrAirport}
                    setEditArrAirport={setEditArrAirport}
                    editDepTime={editDepTime}
                    setEditDepTime={setEditDepTime}
                    editArrTime={editArrTime}
                    setEditArrTime={setEditArrTime}
                    editStatus={editStatus}
                    setEditStatus={setEditStatus}
                    editTerminal={editTerminal}
                    setEditTerminal={setEditTerminal}
                    editGate={editGate}
                    setEditGate={setEditGate}
                    editSeat={editSeat}
                    setEditSeat={setEditSeat}
                    editNotes={editNotes}
                    setEditNotes={setEditNotes}
                  />
                ))}
              </div>
            </div>
          )}
        </div>

        {/* TOURING TRANSIT HANDBOOK (4 TABS IN A MOBILE-SAFE 2x2 GRID) */}
        <div className="bg-zinc-950/90 border border-zinc-800/80 rounded-2xl p-4 space-y-3.5 text-left">
          <div className="flex items-center justify-between gap-2 border-b border-zinc-900 pb-2.5">
            <span className="text-[11px] font-mono font-bold text-zinc-200 uppercase tracking-wider flex items-center gap-1.5">
              <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0" />
              <span>Touring Transit Handbook</span>
            </span>
            <span className="text-[9px] text-amber-300 bg-amber-500/15 px-2 py-0.5 rounded border border-amber-500/30 font-bold uppercase font-mono shrink-0">
              TSA &amp; Air Cargo
            </span>
          </div>

          {/* 4 Tabs in a 2x2 Grid (grid-cols-2 gap-2) so nothing clips off-screen on mobile */}
          <div className="grid grid-cols-2 gap-2">
            {HANDBOOK_TOPICS.map((topic) => {
              const isSelected = selectedTSATopic === topic.key;
              return (
                <button
                  key={topic.key}
                  type="button"
                  onClick={() => setSelectedTSATopic(topic.key)}
                  className={`text-[10px] font-mono font-bold uppercase px-3 py-2 border rounded-lg tracking-wider transition-colors cursor-pointer text-left truncate ${
                    isSelected
                      ? 'bg-amber-500/15 text-amber-300 border-amber-500/45'
                      : 'bg-black/50 text-zinc-400 border-zinc-800 hover:bg-zinc-900 hover:text-zinc-200'
                  }`}
                >
                  {topic.label}
                </button>
              );
            })}
          </div>

          <div className="bg-black/50 border border-zinc-900 rounded-xl p-3.5 space-y-1.5">
            <div className="font-mono font-bold text-amber-300 text-[11px] uppercase flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              <span>{activeHandbookTopic.title}</span>
            </div>
            <p className="text-xs font-sans text-zinc-300 leading-relaxed">
              {activeHandbookTopic.body}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
