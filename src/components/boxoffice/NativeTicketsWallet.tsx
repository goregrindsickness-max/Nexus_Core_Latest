import React, { useEffect, useState, useCallback, useMemo } from 'react';
import QRCode from 'react-qr-code';
import {
  Ticket,
  RefreshCw,
  ShieldCheck,
  Tag,
  AlertTriangle,
  CheckCircle2,
  X,
  ArrowRightLeft,
} from 'lucide-react';
import { authFetch } from '../../utils/apiConfig';
import { computeResaleBreakdownClient } from '../../utils/eventDiscoveryUtils';
import {
  formatCurrency,
  formatMinorCurrency,
  fromStripeMinorUnits,
  isZeroDecimalCurrency,
  normalizeCurrencyCode,
  useLocalePreferences,
} from '../../utils/localePreferences';

export interface NativeShowTicket {
  id: string;
  show_id: string;
  order_id?: string | null;
  owner_user_id: string;
  attendee_name?: string | null;
  tier_name: string;
  face_value_cents: number;
  resale_price_cents?: number | null;
  currency?: string | null;
  status: 'valid' | 'listed_for_resale' | 'checked_in' | 'transferred' | 'refunded';
  qr_secret?: string | null;
  resale_listed_at?: string | null;
  checked_in_at?: string | null;
  show_title?: string | null;
  show_date?: string | null;
  venue_name?: string | null;
  city?: string | null;
}

interface NativeTicketsWalletProps {
  currentUserId?: string;
  initialTab?: 'my_tickets' | 'resale_market';
  onNotify?: (msg: string) => void;
}

export const NativeTicketsWallet: React.FC<NativeTicketsWalletProps> = ({
  currentUserId,
  initialTab = 'my_tickets',
  onNotify,
}) => {
  const { preferences: localePrefs } = useLocalePreferences();
  const resolveTicketCurrency = useCallback(
    (t?: NativeShowTicket | null) => normalizeCurrencyCode(t?.currency || localePrefs.currency, 'USD'),
    [localePrefs.currency]
  );
  const [activeSubTab, setActiveSubTab] = useState<'my_tickets' | 'resale_market'>(initialTab);
  const [myTickets, setMyTickets] = useState<NativeShowTicket[]>([]);
  const [resaleListings, setResaleListings] = useState<NativeShowTicket[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyTicketId, setBusyTicketId] = useState<string | null>(null);

  // List for resale modal state
  const [listingTarget, setListingTarget] = useState<NativeShowTicket | null>(null);
  const [resalePriceInput, setResalePriceInput] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);

  const fetchAll = useCallback(async () => {
    setLoading(true);
    try {
      const [myRes, marketRes] = await Promise.all([
        authFetch('/api/tickets/my'),
        authFetch('/api/tickets/resale-marketplace'),
      ]);
      if (myRes.ok) {
        const myJson = await myRes.json();
        setMyTickets(Array.isArray(myJson.tickets) ? myJson.tickets : []);
      }
      if (marketRes.ok) {
        const mJson = await marketRes.json();
        setResaleListings(Array.isArray(mJson.listings) ? mJson.listings : []);
      }
    } catch (err) {
      console.warn('[TICKET WALLET LOAD WARN]:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchAll();
  }, [fetchAll]);

  const previewBreakdown = useMemo(() => {
    if (!listingTarget) return null;
    const priceNum = Number(resalePriceInput);
    if (!Number.isFinite(priceNum) || priceNum <= 0) return null;
    return computeResaleBreakdownClient(listingTarget.face_value_cents, priceNum);
  }, [listingTarget, resalePriceInput]);

  const handleConfirmListResale = async () => {
    if (!listingTarget) return;
    const priceNum = Number(resalePriceInput);
    const targetCurrency = resolveTicketCurrency(listingTarget);
    if (!Number.isFinite(priceNum) || priceNum < 1) {
      setActionError(`Enter a valid resale price (${formatCurrency(1, targetCurrency)} minimum).`);
      return;
    }
    setBusyTicketId(listingTarget.id);
    setActionError(null);
    try {
      const res = await authFetch(`/api/tickets/${encodeURIComponent(listingTarget.id)}/list-resale`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ resalePrice: priceNum, currency: targetCurrency.toLowerCase() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setActionError(data.error || 'Failed to list ticket for resale.');
        return;
      }
      onNotify?.('Ticket listed for resale. Original QR code has been immediately invalidated.');
      setListingTarget(null);
      setResalePriceInput('');
      await fetchAll();
    } catch (err: any) {
      setActionError(err?.message || 'Unable to list ticket.');
    } finally {
      setBusyTicketId(null);
    }
  };

  const handleCancelResale = async (ticketId: string) => {
    setBusyTicketId(ticketId);
    try {
      const res = await authFetch(`/api/tickets/${encodeURIComponent(ticketId)}/cancel-resale`, {
        method: 'POST',
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        onNotify?.(data.error || 'Could not cancel resale listing.');
        return;
      }
      onNotify?.('Resale cancelled. A brand-new active QR code has been restored to your wallet.');
      await fetchAll();
    } finally {
      setBusyTicketId(null);
    }
  };

  const handleBuyResaleTicket = async (ticket: NativeShowTicket) => {
    setBusyTicketId(ticket.id);
    try {
      const ticketCurrency = resolveTicketCurrency(ticket);
      const res = await authFetch('/api/payments/create-resale-checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ticketId: ticket.id, currency: ticketCurrency.toLowerCase() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.url) {
        onNotify?.(data.error || 'Unable to start resale checkout.');
        return;
      }
      window.location.href = data.url;
    } catch (err: any) {
      onNotify?.(err?.message || 'Checkout initialization failed.');
    } finally {
      setBusyTicketId(null);
    }
  };

  return (
    <div className="space-y-4">
      {/* Sub-Navigation */}
      <div className="flex items-center justify-between gap-2 bg-[#121216] border border-zinc-800 p-1.5 rounded-xl">
        <div className="grid grid-cols-2 gap-1.5 flex-1">
          <button
            type="button"
            onClick={() => setActiveSubTab('my_tickets')}
            className={`py-2 px-3 rounded-lg text-xs font-mono font-bold uppercase tracking-wider flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
              activeSubTab === 'my_tickets'
                ? 'bg-[#18181b] text-[#00ffcc] border border-[#00ffcc]/40'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <Ticket className="w-3.5 h-3.5" />
            <span>My Tickets ({myTickets.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveSubTab('resale_market')}
            className={`py-2 px-3 rounded-lg text-xs font-mono font-bold uppercase tracking-wider flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
              activeSubTab === 'resale_market'
                ? 'bg-[#18181b] text-[#A855F7] border border-[#A855F7]/50'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <ArrowRightLeft className="w-3.5 h-3.5" />
            <span>Resell Tickets ({resaleListings.length})</span>
          </button>
        </div>
        <button
          type="button"
          onClick={fetchAll}
          className="p-2 rounded-lg bg-[#18181b] border border-zinc-800 text-zinc-400 hover:text-[#00ffcc] cursor-pointer"
          title="Refresh Tickets"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
        </button>
      </div>

      {loading ? (
        <div className="bg-[#121216] border border-zinc-800 rounded-xl p-8 text-center text-xs font-mono uppercase text-zinc-500">
          Loading Box Office Passes...
        </div>
      ) : activeSubTab === 'my_tickets' ? (
        myTickets.length === 0 ? (
          <div className="bg-[#121216] border border-zinc-800 rounded-xl p-6 text-center space-y-2">
            <Ticket className="w-8 h-8 text-zinc-600 mx-auto" />
            <div className="text-xs font-mono uppercase tracking-wider text-zinc-400">
              No native show passes in your wallet yet.
            </div>
            <p className="text-[11px] text-zinc-500">
              Passes purchased through Nexus Box Office or Verified Resale appear here with anti-scalp QR codes.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {myTickets.map((ticket) => {
              const isValid = ticket.status === 'valid';
              const isListed = ticket.status === 'listed_for_resale';
              const isCheckedIn = ticket.status === 'checked_in';
              return (
                <div
                  key={ticket.id}
                  className="bg-[#18181b] border border-zinc-800 rounded-xl p-4 space-y-3"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-sm font-black text-white truncate">
                        {ticket.show_title || 'Live Underground Show'}
                      </div>
                      <div className="text-[11px] font-mono text-zinc-400 mt-0.5">
                        {ticket.venue_name || 'Venue TBA'}
                        {ticket.city ? ` • ${ticket.city}` : ''}
                      </div>
                      <div className="text-[11px] font-mono text-[#A855F7] mt-0.5">
                        {ticket.show_date || 'Upcoming'} • {ticket.tier_name} • Face {formatMinorCurrency(ticket.face_value_cents, resolveTicketCurrency(ticket))}
                      </div>
                    </div>
                    <span
                      className={`shrink-0 px-2 py-1 rounded text-[10px] font-mono font-bold uppercase border ${
                        isValid
                          ? 'bg-[#00ffcc]/10 text-[#00ffcc] border-[#00ffcc]/40'
                          : isListed
                          ? 'bg-[#A855F7]/15 text-purple-300 border-[#A855F7]/50'
                          : isCheckedIn
                          ? 'bg-zinc-800 text-zinc-300 border-zinc-700'
                          : 'bg-[#E11D48]/15 text-rose-300 border-[#E11D48]/40'
                      }`}
                    >
                      {isListed ? 'Listed Resale' : ticket.status.replace(/_/g, ' ')}
                    </span>
                  </div>

                  {/* Scannable Anti-Scalp QR Code (Dark Industrial Surface) */}
                  {isValid && ticket.qr_secret && (
                    <div className="bg-[#09090b] border border-[#00ffcc]/35 rounded-xl p-4 flex flex-col items-center gap-2.5">
                      <QRCode
                        value={ticket.qr_secret}
                        size={148}
                        bgColor="#09090b"
                        fgColor="#00ffcc"
                        level="M"
                      />
                      <div className="text-[10px] font-mono text-zinc-400 tracking-wider uppercase flex items-center gap-1.5">
                        <ShieldCheck className="w-3.5 h-3.5 text-[#00ffcc]" />
                        <span>Active Door Pass • Single-Use QR</span>
                      </div>
                    </div>
                  )}

                  {isListed && (
                    <div className="bg-[#121216] border border-[#E11D48]/40 rounded-xl p-3 flex items-start gap-2.5">
                      <AlertTriangle className="w-4 h-4 text-[#E11D48] shrink-0 mt-0.5" />
                      <div className="text-[11px] text-zinc-300 leading-relaxed">
                        <span className="font-bold text-white">QR Suspended While Listed</span> at{' '}
                        <span className="font-mono text-[#00ffcc] font-bold">
                          {formatMinorCurrency(ticket.resale_price_cents || 0, resolveTicketCurrency(ticket))}
                        </span>
                        . Cancel listing anytime before sale to restore a fresh door QR.
                      </div>
                    </div>
                  )}

                  {isCheckedIn && (
                    <div className="bg-[#121216] border border-zinc-800 rounded-xl p-3 flex items-center gap-2 text-xs font-mono text-zinc-400">
                      <CheckCircle2 className="w-4 h-4 text-[#00ffcc]" />
                      <span>
                        Checked in{ticket.checked_in_at ? ` at ${new Date(ticket.checked_in_at).toLocaleString(undefined, { hour12: localePrefs.timeFormat === '12h' })}` : ''}
                      </span>
                    </div>
                  )}

                  {/* Actions */}
                  <div className="flex gap-2">
                    {isValid && (
                      <button
                        type="button"
                        onClick={() => {
                          const ticketCurr = resolveTicketCurrency(ticket);
                          const majorVal = fromStripeMinorUnits(ticket.face_value_cents, ticketCurr);
                          setListingTarget(ticket);
                          setResalePriceInput(isZeroDecimalCurrency(ticketCurr) ? String(Math.round(majorVal)) : majorVal.toFixed(2));
                          setActionError(null);
                        }}
                        className="flex-1 py-2.5 rounded-lg bg-[#121216] hover:bg-zinc-900 border border-[#A855F7]/50 text-purple-300 text-xs font-mono font-bold uppercase tracking-wider flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <Tag className="w-3.5 h-3.5" /> List for Resale
                      </button>
                    )}
                    {isListed && (
                      <button
                        type="button"
                        disabled={busyTicketId === ticket.id}
                        onClick={() => handleCancelResale(ticket.id)}
                        className="flex-1 py-2.5 rounded-lg bg-[#E11D48]/15 hover:bg-[#E11D48]/25 border border-[#E11D48]/50 text-rose-300 text-xs font-mono font-bold uppercase tracking-wider cursor-pointer disabled:opacity-50"
                      >
                        {busyTicketId === ticket.id ? 'Restoring QR...' : 'Cancel Listing & Restore QR'}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )
      ) : resaleListings.length === 0 ? (
        <div className="bg-[#121216] border border-zinc-800 rounded-xl p-6 text-center space-y-2">
          <ArrowRightLeft className="w-8 h-8 text-zinc-600 mx-auto" />
          <div className="text-xs font-mono uppercase tracking-wider text-zinc-400">
            No fan resale passes listed right now.
          </div>
          <p className="text-[11px] text-zinc-500">
            Every verified resale pass rotates the cryptographic QR on transfer and shares above-face markup with the artist and promoter.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {resaleListings.map((listing) => {
            const isOwn = Boolean(currentUserId && listing.owner_user_id === currentUserId);
            const resaleCents = Number(listing.resale_price_cents) || 0;
            const faceCents = Number(listing.face_value_cents) || 0;
            const aboveFace = resaleCents > faceCents;
            return (
              <div
                key={listing.id}
                className="bg-[#18181b] border border-zinc-800 rounded-xl p-4 space-y-3"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-sm font-black text-white truncate">
                      {listing.show_title || 'Verified Underground Show'}
                    </div>
                    <div className="text-[11px] font-mono text-zinc-400 mt-0.5">
                      {listing.venue_name || 'Venue'}
                      {listing.city ? ` • ${listing.city}` : ''} • {listing.show_date || 'Upcoming'}
                    </div>
                    <div className="text-[11px] font-mono text-zinc-500 mt-0.5">
                      {listing.tier_name} • Face {formatMinorCurrency(faceCents, resolveTicketCurrency(listing))}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-lg font-black font-mono tabular-nums text-[#00ffcc]">
                      {formatMinorCurrency(resaleCents, resolveTicketCurrency(listing))}
                    </div>
                    <div className="text-[10px] font-mono uppercase text-[#A855F7]">
                      {aboveFace ? 'Artist + Promoter Split' : 'Face Value or Less'}
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 pt-2 border-t border-zinc-800/80">
                  <span className="text-[10px] font-mono text-zinc-400 flex items-center gap-1">
                    <ShieldCheck className="w-3.5 h-3.5 text-[#00ffcc]" />
                    Fresh QR Issued on Checkout
                  </span>
                  {isOwn ? (
                    <button
                      type="button"
                      disabled={busyTicketId === listing.id}
                      onClick={() => handleCancelResale(listing.id)}
                      className="px-3 py-2 rounded-lg bg-[#E11D48]/15 border border-[#E11D48]/50 text-rose-300 text-[11px] font-mono font-bold uppercase cursor-pointer"
                    >
                      Cancel My Listing
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={busyTicketId === listing.id}
                      onClick={() => handleBuyResaleTicket(listing)}
                      className="px-4 py-2 rounded-lg bg-[#A855F7] hover:bg-purple-500 text-white text-[11px] font-mono font-bold uppercase tracking-wider cursor-pointer disabled:opacity-50"
                    >
                      {busyTicketId === listing.id ? 'Opening Stripe...' : 'Buy Verified Pass'}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* List for Resale Modal */}
      {listingTarget && (
        <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-[#121216] border border-[#A855F7]/50 rounded-2xl overflow-hidden shadow-2xl">
            <div className="p-4 border-b border-zinc-800 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Tag className="w-4 h-4 text-[#A855F7]" />
                <h3 className="text-xs font-mono font-black uppercase tracking-widest text-white">
                  List Ticket for Verified Resale
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setListingTarget(null)}
                className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 space-y-4">
              <div>
                <div className="text-sm font-bold text-white">{listingTarget.show_title}</div>
                <div className="text-xs font-mono text-zinc-400">
                  {listingTarget.tier_name} • Original Face Value:{' '}
                  {formatMinorCurrency(listingTarget.face_value_cents, resolveTicketCurrency(listingTarget))}
                </div>
              </div>

              <div className="bg-[#E11D48]/10 border border-[#E11D48]/40 rounded-xl p-3 flex items-start gap-2.5 text-xs text-rose-200">
                <AlertTriangle className="w-4 h-4 text-[#E11D48] shrink-0 mt-0.5" />
                <span>
                  Listing immediately invalidates your current QR code at the door to prevent double-scanning. You can cancel anytime before purchase to restore a fresh QR.
                </span>
              </div>

              <div>
                <label className="block text-[10px] font-mono uppercase tracking-wider text-zinc-400 mb-1.5">
                  Resale Price ({resolveTicketCurrency(listingTarget)})
                </label>
                <input
                  type="number"
                  min="1"
                  max={isZeroDecimalCurrency(resolveTicketCurrency(listingTarget)) ? '500000' : '5000'}
                  step={isZeroDecimalCurrency(resolveTicketCurrency(listingTarget)) ? '100' : '0.50'}
                  value={resalePriceInput}
                  onChange={(e) => setResalePriceInput(e.target.value)}
                  className="w-full bg-[#18181b] border border-zinc-700 focus:border-[#00ffcc] rounded-xl px-3.5 py-2.5 text-base font-mono font-bold text-white focus:outline-none"
                />
              </div>

              {previewBreakdown && (
                <div className="bg-[#09090b] border border-zinc-800 rounded-xl p-3 space-y-1.5 text-xs font-mono tabular-nums">
                  <div className="flex justify-between text-zinc-400">
                    <span>Platform Fee (7.77%)</span>
                    <span>-{formatMinorCurrency(previewBreakdown.platformFeeCents, resolveTicketCurrency(listingTarget))}</span>
                  </div>
                  {previewBreakdown.markupCents > 0 && (
                    <>
                      <div className="flex justify-between text-[#A855F7]">
                        <span>Artist Fair-Share (3% of markup)</span>
                        <span>-{formatMinorCurrency(previewBreakdown.artistCutCents, resolveTicketCurrency(listingTarget))}</span>
                      </div>
                      <div className="flex justify-between text-[#A855F7]">
                        <span>Promoter Fair-Share (2% of markup)</span>
                        <span>-{formatMinorCurrency(previewBreakdown.promoterCutCents, resolveTicketCurrency(listingTarget))}</span>
                      </div>
                    </>
                  )}
                  <div className="flex justify-between text-[#00ffcc] font-bold pt-1.5 border-t border-zinc-800">
                    <span>Estimated Seller Payout</span>
                    <span>{formatMinorCurrency(previewBreakdown.sellerNetCents, resolveTicketCurrency(listingTarget))}</span>
                  </div>
                </div>
              )}

              {actionError && (
                <div className="text-xs font-mono text-[#E11D48]">{actionError}</div>
              )}

              <div className="flex gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setListingTarget(null)}
                  className="flex-1 py-2.5 rounded-xl bg-[#18181b] border border-zinc-700 text-zinc-300 text-xs font-mono font-bold uppercase cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={busyTicketId === listingTarget.id}
                  onClick={handleConfirmListResale}
                  className="flex-1 py-2.5 rounded-xl bg-[#00ffcc] hover:bg-[#33ffd6] text-black text-xs font-mono font-extrabold uppercase tracking-wider cursor-pointer disabled:opacity-50"
                >
                  {busyTicketId === listingTarget.id ? 'Invalidating QR...' : 'Confirm Listing'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default NativeTicketsWallet;
