import React, { useEffect, useState, useCallback } from 'react';
import QRCode from 'react-qr-code';
import {
  X,
  Ticket,
  Calendar,
  MapPin,
  CheckCircle2,
  ShieldCheck,
  RefreshCw,
  Camera,
  Copy,
  Check,
} from 'lucide-react';
import { EventTicketPass, fetchTicketsForUser } from '../../services/ticketPassService';
import { useLocalePreferences, formatTimezoneShort } from '../../utils/localePreferences';

interface MyTicketsModalProps {
  isOpen: boolean;
  onClose: () => void;
  userProfile?: any;
}

export default function MyTicketsModal({ isOpen, onClose, userProfile }: MyTicketsModalProps) {
  const localePrefs = useLocalePreferences({ userProfile });
  const [tickets, setTickets] = useState<EventTicketPass[]>([]);
  const [loading, setLoading] = useState(false);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [filterMode, setFilterMode] = useState<'all' | 'valid' | 'checked_in'>('all');

  const loadTickets = useCallback(async () => {
    setLoading(true);
    try {
      const list = await fetchTicketsForUser(userProfile?.id);
      setTickets(list);
    } finally {
      setLoading(false);
    }
  }, [userProfile?.id]);

  useEffect(() => {
    if (!isOpen) return;
    loadTickets();
    const onUpdated = () => {
      loadTickets();
    };
    window.addEventListener('nexus_tickets_updated', onUpdated);
    return () => window.removeEventListener('nexus_tickets_updated', onUpdated);
  }, [isOpen, loadTickets]);

  if (!isOpen) return null;

  const filtered = tickets.filter((t) => {
    if (filterMode === 'valid') return t.status === 'valid';
    if (filterMode === 'checked_in') return t.status === 'checked_in';
    return true;
  });

  const handleCopyCode = (code: string) => {
    try {
      navigator.clipboard.writeText(code);
      setCopiedCode(code);
      setTimeout(() => setCopiedCode(null), 1800);
    } catch {
      // ignore
    }
  };

  const formatCheckedInTime = (iso?: string | null) => {
    if (!iso) return '';
    try {
      const formatted = new Date(iso).toLocaleTimeString(undefined, {
        hour: 'numeric',
        minute: '2-digit',
        hour12: localePrefs.timeFormat === '12h',
      });
      const tz = formatTimezoneShort(localePrefs.timezone);
      return tz ? `${formatted} ${tz}` : formatted;
    } catch {
      return '';
    }
  };

  return (
    <div
      className="fixed inset-0 z-[100000] bg-black/90 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg max-h-[90vh] bg-[#08090c] border border-amber-500/30 rounded-2xl shadow-[0_0_50px_rgba(0,0,0,0.95)] flex flex-col overflow-hidden text-left font-mono"
      >
        {/* Header */}
        <div className="px-4 py-3.5 bg-black border-b border-zinc-900 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-amber-500/15 border border-amber-500/40 flex items-center justify-center shrink-0">
              <Ticket className="w-4 h-4 text-amber-400" />
            </div>
            <div className="min-w-0">
              <h2 className="text-xs sm:text-sm font-black uppercase tracking-widest text-white truncate">
                MY TICKETS & QR PASSES
              </h2>
              <p className="text-[9px] text-zinc-500 uppercase tracking-wider truncate">
                {tickets.length} PASS{tickets.length === 1 ? '' : 'ES'} SYNCED TO DOOR GATE
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={loadTickets}
              disabled={loading}
              className="p-2 rounded-lg bg-zinc-950 border border-zinc-800 text-zinc-400 hover:text-amber-400 hover:border-amber-500/40 transition-colors cursor-pointer"
              title="Refresh Ticket Status"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-amber-400' : ''}`} />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-lg bg-zinc-950 border border-zinc-800 text-zinc-400 hover:text-white transition-colors cursor-pointer"
              aria-label="Close My Tickets"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Filter bar */}
        <div className="px-4 py-2.5 bg-zinc-950/80 border-b border-zinc-900 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-1.5">
            {([
              { id: 'all', label: `ALL (${tickets.length})` },
              { id: 'valid', label: `VALID (${tickets.filter((t) => t.status === 'valid').length})` },
              { id: 'checked_in', label: `SCANNED (${tickets.filter((t) => t.status === 'checked_in').length})` },
            ] as const).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilterMode(tab.id)}
                className={`px-2.5 py-1 rounded text-[9px] font-black uppercase tracking-wider border transition-all cursor-pointer ${
                  filterMode === tab.id
                    ? 'bg-amber-500 text-black border-amber-400'
                    : 'bg-black text-zinc-400 border-zinc-800 hover:text-zinc-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
          <span className="hidden sm:inline-flex items-center gap-1 text-[9px] text-zinc-500 uppercase">
            <Camera className="w-3 h-3 text-amber-400" />
            SCREENSHOT FOR OFFLINE ENTRY
          </span>
        </div>

        {/* Ticket List */}
        <div className="p-4 overflow-y-auto space-y-4 flex-1 bg-black">
          {loading && tickets.length === 0 ? (
            <div className="py-12 text-center text-zinc-500 text-xs uppercase tracking-widest">
              Loading your passes...
            </div>
          ) : filtered.length === 0 ? (
            <div className="py-12 px-4 text-center border border-dashed border-zinc-800 rounded-xl bg-zinc-950/60 space-y-2">
              <Ticket className="w-8 h-8 text-zinc-700 mx-auto" />
              <p className="text-xs font-black uppercase tracking-wider text-zinc-300">
                {tickets.length === 0 ? 'No Ticket Passes Yet' : 'No Passes Match This Filter'}
              </p>
              <p className="text-[10px] text-zinc-500 font-sans max-w-xs mx-auto leading-relaxed">
                When you purchase tickets to any Nexus Core show, your unique scannable QR door passes appear here automatically.
              </p>
            </div>
          ) : (
            filtered.map((pass) => {
              const isScanned = pass.status === 'checked_in';
              const isListedForResale = pass.status === 'listed_for_resale';
              return (
                <div
                  key={pass.id || pass.ticket_code}
                  className={`rounded-2xl border overflow-hidden transition-all ${
                    isScanned || isListedForResale
                      ? 'border-zinc-800 bg-zinc-950/70'
                      : 'border-amber-500/40 bg-[#0b0b0d] shadow-[0_0_24px_rgba(245,158,11,0.08)]'
                  }`}
                >
                  {/* Top Pass Strip */}
                  <div className="px-4 py-2.5 bg-zinc-950 border-b border-zinc-900 flex items-center justify-between gap-2">
                    <span className="px-2 py-0.5 rounded bg-amber-500/15 border border-amber-500/35 text-amber-300 text-[9px] font-black uppercase tracking-wider truncate">
                      {pass.tier_name}
                    </span>

                    {isScanned ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-zinc-800 border border-zinc-700 text-zinc-300 text-[9px] font-black uppercase tracking-wider shrink-0">
                        <CheckCircle2 className="w-3 h-3 text-emerald-400" />
                        SCANNED {pass.checked_in_at ? `• ${formatCheckedInTime(pass.checked_in_at)}` : ''}
                      </span>
                    ) : isListedForResale ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-500/15 border border-amber-500/40 text-amber-300 text-[9px] font-black uppercase tracking-wider shrink-0">
                        LISTED FOR RESALE
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/40 text-emerald-400 text-[9px] font-black uppercase tracking-wider shrink-0">
                        <ShieldCheck className="w-3 h-3" />
                        VALID
                      </span>
                    )}
                  </div>

                  {/* Pass Body */}
                  <div className="p-4 flex flex-col sm:flex-row items-center gap-4">
                    {/* Scannable QR Frame */}
                    {isListedForResale ? (
                      <div className="w-[156px] h-[156px] p-3 rounded-xl bg-zinc-950 shrink-0 border-2 border-dashed border-amber-500/40 flex flex-col items-center justify-center text-center gap-1.5">
                        <Ticket className="w-6 h-6 text-amber-400" />
                        <span className="text-[9px] font-black uppercase tracking-wider text-amber-300">
                          QR SUSPENDED
                        </span>
                        <span className="text-[8px] text-zinc-500 font-sans leading-tight">
                          Active while listed on the fan resale exchange.
                        </span>
                      </div>
                    ) : (
                      <div
                        className={`p-3 rounded-xl bg-white shrink-0 border-2 ${
                          isScanned ? 'border-zinc-700 opacity-65' : 'border-amber-400 shadow-lg'
                        }`}
                      >
                        <QRCode
                          value={pass.ticket_code}
                          size={132}
                          level="M"
                          bgColor="#FFFFFF"
                          fgColor="#000000"
                        />
                      </div>
                    )}

                    {/* Show & Holder Info */}
                    <div className="flex-1 min-w-0 w-full space-y-2 text-center sm:text-left">
                      <div>
                        <h3 className="text-sm font-black uppercase tracking-tight text-white leading-snug">
                          {pass.show_name}
                        </h3>
                        <div className="mt-1 flex flex-wrap items-center justify-center sm:justify-start gap-x-3 gap-y-1 text-[10px] text-zinc-400">
                          {pass.show_date && (
                            <span className="inline-flex items-center gap-1">
                              <Calendar className="w-3 h-3 text-amber-400" />
                              {pass.show_date}
                              {formatTimezoneShort((pass as any).timezone || localePrefs.timezone) ? (
                                <span className="text-[9px] text-zinc-500">
                                  ({formatTimezoneShort((pass as any).timezone || localePrefs.timezone)})
                                </span>
                              ) : null}
                            </span>
                          )}
                          {pass.venue_name && (
                            <span className="inline-flex items-center gap-1">
                              <MapPin className="w-3 h-3 text-amber-400" />
                              {pass.venue_name}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="pt-2 border-t border-zinc-900 space-y-1">
                        <div className="text-[10px] text-zinc-500 uppercase">
                          PASS HOLDER: <span className="text-zinc-200 font-bold">{pass.buyer_name}</span>
                        </div>
                        <div className="flex items-center justify-center sm:justify-start gap-1.5">
                          <code className="text-[10px] font-black tracking-wider text-amber-300 bg-black border border-zinc-800 px-2 py-1 rounded select-all">
                            {pass.ticket_code}
                          </code>
                          <button
                            type="button"
                            onClick={() => handleCopyCode(pass.ticket_code)}
                            className="p-1.5 rounded bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-400 hover:text-white transition-colors cursor-pointer"
                            title="Copy Ticket Code"
                          >
                            {copiedCode === pass.ticket_code ? (
                              <Check className="w-3 h-3 text-emerald-400" />
                            ) : (
                              <Copy className="w-3 h-3" />
                            )}
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
