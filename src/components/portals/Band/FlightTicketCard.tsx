import React, { useState } from 'react';
import { motion } from 'motion/react';
import {
  Bell,
  Check,
  Copy,
  Edit3,
  ExternalLink,
  Navigation,
  Plane,
  Save,
  Trash2,
  User,
  X,
} from 'lucide-react';
import { Flight } from '../../../types';

interface FlightTicketCardProps {
  flight: Flight;
  isEditing: boolean;
  isOffline: boolean;
  onEdit: () => void;
  onCancelEdit?: () => void;
  onDelete: () => void;
  onSave: () => void;
  onQuickStatusToggle: () => void;
  onExecuteAction: (action: 'pickup' | 'reminder' | 'export') => void;

  // Editing state inputs
  editTraveler: string;
  setEditTraveler: (v: string) => void;
  editAirline: string;
  setEditAirline: (v: string) => void;
  editFlightNo: string;
  setEditFlightNo: (v: string) => void;
  editDepAirport: string;
  setEditDepAirport: (v: string) => void;
  editArrAirport: string;
  setEditArrAirport: (v: string) => void;
  editDepTime: string;
  setEditDepTime: (v: string) => void;
  editArrTime: string;
  setEditArrTime: (v: string) => void;
  editStatus: Flight['status'];
  setEditStatus: (v: Flight['status']) => void;
  editTerminal: string;
  setEditTerminal: (v: string) => void;
  editGate: string;
  setEditGate: (v: string) => void;
  editSeat: string;
  setEditSeat: (v: string) => void;
  editNotes: string;
  setEditNotes: (v: string) => void;
}

export default function FlightTicketCard({
  flight,
  isEditing,
  onEdit,
  onCancelEdit,
  onDelete,
  onSave,
  onQuickStatusToggle,
  onExecuteAction,
  editTraveler,
  setEditTraveler,
  editAirline,
  setEditAirline,
  editFlightNo,
  setEditFlightNo,
  editDepAirport,
  setEditDepAirport,
  editArrAirport,
  setEditArrAirport,
  editDepTime,
  setEditDepTime,
  editArrTime,
  setEditArrTime,
  editStatus,
  setEditStatus,
  editTerminal,
  setEditTerminal,
  editGate,
  setEditGate,
  editSeat,
  setEditSeat,
  editNotes,
  setEditNotes,
}: FlightTicketCardProps) {
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  // Route progress percentage for sliding airplane indicator
  let routeProgress = 10;
  if (flight.status === 'Scheduled') routeProgress = 10;
  else if (flight.status === 'Reminder Set') routeProgress = 22;
  else if (flight.status === 'Boarding') routeProgress = 38;
  else if (flight.status === 'In Transit') routeProgress = 68;
  else if (flight.status === 'Delayed') routeProgress = 42;
  else if (
    flight.status === 'Landed' ||
    flight.status === 'Needs Pickup' ||
    flight.status === 'Picked up'
  ) {
    routeProgress = 100;
  }

  // Distinct status labels: 'Scheduled' -> BOOKED / READY, 'In Transit' -> IN AIR / EN ROUTE
  const getStatusLabel = (status: Flight['status']) => {
    switch (status) {
      case 'Scheduled':
        return 'BOOKED / READY';
      case 'In Transit':
        return 'IN AIR / EN ROUTE';
      case 'Boarding':
        return 'NOW BOARDING';
      case 'Delayed':
        return 'DELAYED';
      case 'Landed':
        return 'LANDED';
      case 'Needs Pickup':
        return 'NEEDS PICKUP';
      case 'Picked up':
        return 'PICKED UP';
      case 'Reminder Set':
        return 'ALERT SET';
      default:
        return status;
    }
  };

  // Subtle pulse ONLY on active 'In Transit' or 'Delayed' status badges
  const getStatusBadgeClasses = (status: Flight['status']) => {
    switch (status) {
      case 'Scheduled':
      case 'Landed':
      case 'Picked up':
        return 'text-emerald-300 bg-emerald-500/15 border-emerald-500/35';
      case 'In Transit':
        return 'text-sky-300 bg-sky-500/15 border-sky-500/40 animate-pulse';
      case 'Boarding':
        return 'text-violet-300 bg-violet-500/15 border-violet-500/35';
      case 'Delayed':
        return 'text-rose-300 bg-rose-500/15 border-rose-500/40 animate-pulse';
      case 'Needs Pickup':
        return 'text-amber-300 bg-amber-500/15 border-amber-500/40';
      case 'Reminder Set':
        return 'text-indigo-300 bg-indigo-500/15 border-indigo-500/35';
      default:
        return 'text-zinc-300 bg-zinc-900 border-zinc-800';
    }
  };

  // Static card border styling (no continuous outer container animate-pulse)
  const getCardBorderClasses = (status: Flight['status']) => {
    if (status === 'Delayed') {
      return 'border-rose-500/30 shadow-[0_0_18px_rgba(244,63,94,0.08)]';
    }
    if (status === 'Needs Pickup') {
      return 'border-amber-500/30 shadow-[0_0_18px_rgba(245,158,11,0.08)]';
    }
    if (status === 'In Transit') {
      return 'border-sky-500/30 shadow-[0_0_18px_rgba(56,189,248,0.08)]';
    }
    return 'border-zinc-800/80 hover:border-zinc-700/80';
  };

  const cleanFlightCode = (flight.flightNumber || '').replace(/\s+/g, '').toUpperCase();
  const googleStatusUrl = cleanFlightCode
    ? `https://www.google.com/travel/flights?q=${encodeURIComponent(
        `Flight ${cleanFlightCode} ${flight.departureDate || ''}`.trim()
      )}`
    : 'https://www.google.com/travel/flights';
  const flightAwareUrl = cleanFlightCode
    ? `https://www.flightaware.com/live/flight/${encodeURIComponent(cleanFlightCode)}`
    : 'https://www.flightaware.com';
  const flightRadar24Url = cleanFlightCode
    ? `https://www.flightradar24.com/data/flights/${encodeURIComponent(
        cleanFlightCode.toLowerCase()
      )}`
    : 'https://www.flightradar24.com';

  const confCodeDisplay =
    flight.confirmationCode ||
    (flight.id ? flight.id.replace(/[^a-zA-Z0-9]/g, '').slice(0, 6).toUpperCase() : 'CONF');

  return (
    <motion.div
      layout
      className={`bg-gradient-to-br from-zinc-950 via-[#0b0d13] to-zinc-900/90 border rounded-xl relative overflow-hidden p-4 flex flex-col justify-between text-left transition-colors duration-200 ${getCardBorderClasses(
        flight.status
      )}`}
    >
      {/* Top Header Row: Traveler, Carrier + Flight #, Status Badge */}
      <div className="flex justify-between items-start gap-2.5 mb-3">
        <div className="flex items-start gap-2.5 min-w-0 flex-1">
          <div className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0 border bg-zinc-900/90 border-zinc-800 mt-0.5">
            <User className="w-4 h-4 text-emerald-400" />
          </div>
          <div className="min-w-0 flex-1 space-y-1">
            {isEditing ? (
              <div className="space-y-1.5">
                <input
                  type="text"
                  value={editTraveler}
                  onChange={(e) => setEditTraveler(e.target.value)}
                  placeholder="Traveler name"
                  className="bg-zinc-900 text-xs text-white px-2.5 py-1.5 rounded-lg focus:outline-none focus:border-emerald-500/60 border border-zinc-800 w-full font-mono"
                />
                <div className="grid grid-cols-2 gap-1.5">
                  <input
                    type="text"
                    value={editAirline}
                    onChange={(e) => setEditAirline(e.target.value)}
                    placeholder="Carrier (e.g. United)"
                    className="bg-zinc-900 text-[11px] text-white px-2 py-1 rounded-lg focus:outline-none focus:border-emerald-500/60 border border-zinc-800 w-full font-mono"
                  />
                  <input
                    type="text"
                    value={editFlightNo}
                    onChange={(e) => setEditFlightNo(e.target.value.toUpperCase())}
                    placeholder="Flight # (e.g. UA542)"
                    className="bg-zinc-900 text-[11px] text-emerald-300 font-bold uppercase px-2 py-1 rounded-lg focus:outline-none focus:border-emerald-500/60 border border-zinc-800 w-full font-mono"
                  />
                </div>
              </div>
            ) : (
              <>
                <p className="text-sm font-mono font-black text-white uppercase tracking-wide truncate">
                  {flight.travelerName}
                </p>
                <p className="text-[11px] font-mono text-zinc-400 truncate">
                  {flight.airline || 'Carrier'} •{' '}
                  <span className="text-emerald-300 font-bold">{flight.flightNumber}</span>
                </p>
              </>
            )}
          </div>
        </div>

        {/* Status Selector or Interactive Status Pill */}
        {isEditing ? (
          <select
            value={editStatus}
            onChange={(e) => setEditStatus(e.target.value as Flight['status'])}
            className="bg-zinc-900 text-[10px] text-white px-2 py-1.5 rounded-lg font-mono border border-zinc-800 font-bold focus:outline-none focus:border-emerald-500/60 shrink-0"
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
        ) : (
          <button
            type="button"
            onClick={onQuickStatusToggle}
            title="Tap to advance flight status"
            className={`px-2.5 py-1 rounded-md text-[10px] font-mono font-black select-none cursor-pointer flex items-center gap-1.5 transition-colors border shrink-0 ${getStatusBadgeClasses(
              flight.status
            )}`}
          >
            <span>{getStatusLabel(flight.status)}</span>
          </button>
        )}
      </div>

      {/* Origin -> Sliding Airplane Progress -> Destination Bar */}
      <div className="flex items-center justify-between gap-2 my-1.5 bg-black/55 border border-zinc-800/70 rounded-xl p-3">
        <div className="text-left min-w-[68px]">
          <span className="text-[9px] font-mono block tracking-wider uppercase text-zinc-500 font-bold">
            Origin
          </span>
          {isEditing ? (
            <input
              type="text"
              value={editDepAirport}
              onChange={(e) => setEditDepAirport(e.target.value.toUpperCase())}
              placeholder="LAX"
              className="bg-zinc-900 text-xs font-mono font-bold text-white w-16 px-2 py-1 mt-1 uppercase border border-zinc-800 rounded focus:outline-none focus:border-emerald-500/60"
            />
          ) : (
            <div className="text-xl font-mono tracking-wider font-black text-white tabular-nums">
              {flight.departureAirport || 'TBD'}
            </div>
          )}
          {!isEditing && (
            <div className="text-[10px] font-mono text-zinc-400 tabular-nums mt-0.5">
              {flight.departureTime || 'TBD'}
            </div>
          )}
        </div>

        {/* Flight Path Track */}
        <div className="flex-1 px-2 sm:px-4 flex flex-col items-center justify-center relative min-w-0">
          <div className="w-full h-[2px] rounded-full relative overflow-visible bg-zinc-800">
            <div
              className="h-full rounded-full absolute left-0 top-0 transition-all duration-500 bg-gradient-to-r from-emerald-500 to-sky-400"
              style={{ width: `${routeProgress}%` }}
            />
            <div
              className="absolute -top-1.5 -translate-x-1/2 transition-all duration-500 flex flex-col items-center z-10"
              style={{ left: `${Math.min(94, Math.max(6, routeProgress))}%` }}
            >
              <Plane className="w-3.5 h-3.5 rotate-90 text-emerald-400" />
            </div>
          </div>
          <span className="text-[10px] font-mono text-zinc-400 mt-1.5 uppercase tracking-widest font-bold truncate max-w-full">
            {isEditing ? editFlightNo || flight.flightNumber : flight.flightNumber}
          </span>
        </div>

        <div className="text-right min-w-[68px]">
          <span className="text-[9px] font-mono block tracking-wider uppercase text-zinc-500 font-bold">
            Dest
          </span>
          {isEditing ? (
            <input
              type="text"
              value={editArrAirport}
              onChange={(e) => setEditArrAirport(e.target.value.toUpperCase())}
              placeholder="ORD"
              className="bg-zinc-900 text-xs font-mono font-bold text-white w-16 px-2 py-1 mt-1 uppercase border border-zinc-800 rounded focus:outline-none focus:border-emerald-500/60 text-right ml-auto block"
            />
          ) : (
            <div className="text-xl font-mono tracking-wider font-black text-emerald-400 tabular-nums">
              {flight.arrivalAirport || 'TBD'}
            </div>
          )}
          {!isEditing && (
            <div className="text-[10px] font-mono text-zinc-400 text-right tabular-nums mt-0.5">
              {flight.arrivalTime || 'TBD'}
            </div>
          )}
        </div>
      </div>

      {/* Inline Departure / Arrival Time Edit Inputs */}
      {isEditing && (
        <div className="grid grid-cols-2 gap-2 my-1.5 text-xs">
          <div>
            <label className="text-[9px] font-mono text-zinc-500 uppercase font-bold block mb-1">
              Departure Time
            </label>
            <input
              type="text"
              value={editDepTime}
              onChange={(e) => setEditDepTime(e.target.value)}
              placeholder="08:15 AM"
              className="bg-zinc-900 text-xs text-white px-2.5 py-1.5 rounded-lg border border-zinc-800 w-full font-mono focus:outline-none focus:border-emerald-500/60"
            />
          </div>
          <div>
            <label className="text-[9px] font-mono text-zinc-500 uppercase font-bold block mb-1">
              Arrival Time
            </label>
            <input
              type="text"
              value={editArrTime}
              onChange={(e) => setEditArrTime(e.target.value)}
              placeholder="12:45 PM"
              className="bg-zinc-900 text-xs text-white px-2.5 py-1.5 rounded-lg border border-zinc-800 w-full font-mono focus:outline-none focus:border-emerald-500/60"
            />
          </div>
        </div>
      )}

      {/* Real Boarding-Pass Metadata Grid: 2x2 on mobile (grid-cols-2 sm:grid-cols-4) */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 my-2">
        <div className="bg-zinc-900/60 border border-zinc-800/70 rounded-lg px-2.5 py-1.5 font-mono flex flex-col">
          <span className="text-[9px] text-zinc-500 uppercase font-bold leading-none mb-1">
            Terminal
          </span>
          {isEditing ? (
            <input
              type="text"
              value={editTerminal}
              onChange={(e) => setEditTerminal(e.target.value)}
              placeholder="e.g. T2"
              className="bg-zinc-950 text-xs w-full text-white border border-zinc-800 rounded px-1.5 py-0.5 focus:outline-none focus:border-emerald-500/60"
            />
          ) : (
            <span className="text-xs font-bold text-zinc-200 truncate">
              {flight.terminal || '—'}
            </span>
          )}
        </div>

        <div className="bg-zinc-900/60 border border-zinc-800/70 rounded-lg px-2.5 py-1.5 font-mono flex flex-col">
          <span className="text-[9px] text-zinc-500 uppercase font-bold leading-none mb-1">
            Gate
          </span>
          {isEditing ? (
            <input
              type="text"
              value={editGate}
              onChange={(e) => setEditGate(e.target.value)}
              placeholder="e.g. B14"
              className="bg-zinc-950 text-xs w-full text-white border border-zinc-800 rounded px-1.5 py-0.5 focus:outline-none focus:border-emerald-500/60"
            />
          ) : (
            <span className="text-xs font-bold text-zinc-200 truncate">
              {flight.gate || 'TBD'}
            </span>
          )}
        </div>

        <div className="bg-zinc-900/60 border border-zinc-800/70 rounded-lg px-2.5 py-1.5 font-mono flex flex-col">
          <span className="text-[9px] text-zinc-500 uppercase font-bold leading-none mb-1">
            Seat
          </span>
          {isEditing ? (
            <input
              type="text"
              value={editSeat}
              onChange={(e) => setEditSeat(e.target.value.toUpperCase())}
              placeholder="e.g. 14A"
              className="bg-zinc-950 text-xs w-full text-white border border-zinc-800 rounded px-1.5 py-0.5 focus:outline-none focus:border-emerald-500/60"
            />
          ) : (
            <span className="text-xs font-bold text-zinc-200 truncate">
              {flight.seat || '—'}
            </span>
          )}
        </div>

        <div className="bg-zinc-900/60 border border-zinc-800/70 rounded-lg px-2.5 py-1.5 font-mono flex flex-col">
          <span className="text-[9px] text-zinc-500 uppercase font-bold leading-none mb-1">
            Ref / Carrier
          </span>
          <span className="text-xs font-bold text-zinc-300 truncate" title={flight.airline}>
            {confCodeDisplay}
          </span>
        </div>
      </div>

      {/* Pickup / Ground Notes */}
      {isEditing ? (
        <div className="space-y-1 mt-1">
          <label className="text-[9px] font-mono text-zinc-500 block uppercase font-bold">
            Pickup &amp; Gear Notes
          </label>
          <input
            type="text"
            value={editNotes}
            onChange={(e) => setEditNotes(e.target.value)}
            className="w-full bg-zinc-900 text-xs text-white px-2.5 py-1.5 border border-zinc-800 rounded-lg focus:outline-none focus:border-emerald-500/60"
            placeholder="Baggage claim door, gear cases, pickup contact..."
          />
        </div>
      ) : (
        flight.notes && (
          <div className="p-2.5 mt-1 rounded-lg bg-zinc-900/50 border border-zinc-800/60 text-xs font-sans text-zinc-300 leading-relaxed">
            <span className="font-bold font-mono text-[10px] uppercase tracking-wider mr-1.5 text-zinc-500">
              Notes:
            </span>
            <span className="break-words">{flight.notes}</span>
          </div>
        )
      )}

      {/* Pre-filled 1-Tap External Flight Tracking Links */}
      {!isEditing && (
        <div className="flex flex-wrap items-center gap-1.5 mt-3 pt-2.5 border-t border-zinc-900/80">
          <a
            href={flightAwareUrl}
            target="_blank"
            rel="noopener noreferrer"
            referrerPolicy="no-referrer"
            className="flex-1 min-w-[92px] text-[10px] font-mono font-bold px-2.5 py-1.5 rounded-lg bg-zinc-900/90 hover:bg-zinc-800 border border-zinc-800 text-zinc-300 hover:text-white transition-colors flex items-center justify-center gap-1 no-underline"
          >
            <span>FlightAware</span>
            <ExternalLink className="w-3 h-3 text-emerald-400 shrink-0" />
          </a>
          <a
            href={flightRadar24Url}
            target="_blank"
            rel="noopener noreferrer"
            referrerPolicy="no-referrer"
            className="flex-1 min-w-[96px] text-[10px] font-mono font-bold px-2.5 py-1.5 rounded-lg bg-zinc-900/90 hover:bg-zinc-800 border border-zinc-800 text-zinc-300 hover:text-white transition-colors flex items-center justify-center gap-1 no-underline"
          >
            <span>FlightRadar24</span>
            <ExternalLink className="w-3 h-3 text-amber-400 shrink-0" />
          </a>
          <a
            href={googleStatusUrl}
            target="_blank"
            rel="noopener noreferrer"
            referrerPolicy="no-referrer"
            className="flex-1 min-w-[92px] text-[10px] font-mono font-bold px-2.5 py-1.5 rounded-lg bg-zinc-900/90 hover:bg-zinc-800 border border-zinc-800 text-zinc-300 hover:text-white transition-colors flex items-center justify-center gap-1 no-underline"
          >
            <span>Google Status</span>
            <ExternalLink className="w-3 h-3 text-sky-400 shrink-0" />
          </a>
        </div>
      )}

      {/* Perforated Boarding-Pass Stub Divider */}
      <div className="w-full my-3.5 border-t-2 border-dashed border-zinc-800/70 relative">
        <div className="w-4 h-4 bg-[#08090d] rounded-full border border-zinc-800/70 absolute -top-2 -left-[22px] z-10" />
        <div className="w-4 h-4 bg-[#08090d] rounded-full border border-zinc-800/70 absolute -top-2 -right-[22px] z-10" />
      </div>

      {/* Ticket Stub Footer / Actions */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {flight.status !== 'Picked up' && (
            <button
              type="button"
              onClick={() => onExecuteAction('pickup')}
              className="font-mono text-[10px] font-bold uppercase tracking-wider px-2.5 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-emerald-300 transition-colors flex items-center gap-1.5 cursor-pointer"
              title="Mark crew member picked up at arrival terminal"
            >
              <Navigation className="w-3 h-3 shrink-0" />
              <span>{flight.status === 'Needs Pickup' || flight.status === 'Landed' ? 'Confirm Pickup' : 'Mark Picked Up'}</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => onExecuteAction('export')}
            className="font-mono text-[10px] font-bold uppercase tracking-wider px-2.5 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-300 hover:text-white transition-colors flex items-center gap-1.5 cursor-pointer"
            title="Copy formatted boarding pass itinerary"
          >
            <Copy className="w-3 h-3 text-emerald-400 shrink-0" />
            <span>Copy Pass</span>
          </button>

          <button
            type="button"
            onClick={() => onExecuteAction('reminder')}
            className="font-mono text-[10px] font-bold uppercase tracking-wider px-2.5 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-400 hover:text-white transition-colors flex items-center gap-1 cursor-pointer"
            title="Set arrival alert reminder"
          >
            <Bell className="w-3 h-3 text-sky-400 shrink-0" />
            <span>Alert</span>
          </button>
        </div>

        {/* Edit / Save / Inline 2-Tap Delete Controls */}
        <div className="flex items-center gap-1.5 shrink-0 ml-auto">
          {isEditing ? (
            <>
              <button
                type="button"
                onClick={onSave}
                className="px-2.5 py-1.5 rounded-lg cursor-pointer flex items-center gap-1 bg-emerald-500/20 text-emerald-300 hover:bg-emerald-500/30 border border-emerald-500/40 text-[10px] font-mono font-bold uppercase"
                title="Save Flight Changes"
              >
                <Save className="w-3.5 h-3.5" />
                <span>Save</span>
              </button>
              {onCancelEdit && (
                <button
                  type="button"
                  onClick={onCancelEdit}
                  className="p-1.5 rounded-lg text-zinc-400 hover:text-white bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 cursor-pointer flex items-center justify-center"
                  title="Cancel editing"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </>
          ) : (
            <button
              type="button"
              onClick={onEdit}
              className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 border border-transparent hover:border-zinc-700 transition cursor-pointer flex items-center justify-center"
              title="Edit flight details"
            >
              <Edit3 className="w-3.5 h-3.5" />
            </button>
          )}

          {confirmingDelete ? (
            <div className="inline-flex items-center gap-1 bg-rose-950/60 border border-rose-500/40 rounded-lg px-1.5 py-1">
              <button
                type="button"
                onClick={() => {
                  setConfirmingDelete(false);
                  onDelete();
                }}
                className="text-[10px] font-mono font-bold uppercase text-rose-300 hover:text-white px-1.5 py-0.5 rounded bg-rose-500/25 hover:bg-rose-500/40 cursor-pointer flex items-center gap-1"
              >
                <Check className="w-3 h-3" />
                <span>Confirm</span>
              </button>
              <button
                type="button"
                onClick={() => setConfirmingDelete(false)}
                className="text-zinc-400 hover:text-zinc-200 p-0.5 cursor-pointer"
                title="Cancel delete"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmingDelete(true)}
              className="p-1.5 rounded-lg text-zinc-500 hover:text-rose-400 hover:bg-zinc-800 transition cursor-pointer flex items-center justify-center"
              title="Remove flight"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>
    </motion.div>
  );
}
