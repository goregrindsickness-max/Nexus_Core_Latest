import React, { useState, useEffect, useCallback } from 'react';
import {
  CheckCircle2,
  Clock,
  ShieldCheck,
  Loader2,
  RefreshCw,
  Package,
  AlertTriangle,
} from 'lucide-react';
import { authFetch } from '../../utils/apiConfig';
import { formatMinorCurrency, useLocalePreferences } from '../../utils/localePreferences';

export interface ShopOrderLedgerItem {
  id: string;
  source_module: 'distro_shop' | 'CLOSET_P2P';
  order_id?: string;
  recipient_user_id: string;
  buyer_user_id?: string;
  caller_role: 'buyer' | 'seller' | 'both';
  gross_amount_cents: number;
  platform_fee_cents: number;
  net_payout_cents: number;
  shipping_credit_cents?: number;
  currency?: string | null;
  payout_status: string;
  buyer_confirmed_at?: string | null;
  recipient_confirmed_at?: string | null;
  confirmed_at?: string | null;
  unlocks_at?: string | null;
  stripe_transfer_id?: string | null;
  metadata?: Record<string, any>;
  created_at?: string;
}

interface ShopOrdersConfirmationPanelProps {
  isOpen: boolean;
  onClose: () => void;
  triggerNotification?: (msg: string) => void;
}

export const ShopOrdersConfirmationPanel: React.FC<ShopOrdersConfirmationPanelProps> = ({
  isOpen,
  onClose,
  triggerNotification,
}) => {
  const { preferences: localePrefs } = useLocalePreferences();
  const [orders, setOrders] = useState<ShopOrderLedgerItem[]>([]);
  const [loading, setLoading] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [confirmingId, setConfirmingId] = useState<string | null>(null);

  const loadOrders = useCallback(async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const res = await authFetch('/api/shop/orders');
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.error || 'Could not load your Shop & Closet orders.');
      }
      setOrders(Array.isArray(data?.orders) ? data.orders : []);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Unable to load orders.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isOpen) {
      loadOrders();
    }
  }, [isOpen, loadOrders]);

  if (!isOpen) return null;

  const handleConfirmDelivery = async (order: ShopOrderLedgerItem) => {
    setConfirmingId(order.id);
    setErrorMsg('');
    try {
      const res = await authFetch(`/api/shop/orders/${encodeURIComponent(order.id)}/confirm-delivery`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.error || 'Failed to record delivery confirmation.');
      }
      if (data?.bothConfirmed) {
        triggerNotification?.('Both Buyer & Seller confirmed — 92.23% net payout released!');
      } else {
        triggerNotification?.('Confirmation recorded. Waiting on the other party (or 7-day auto-release).');
      }
      await loadOrders();
    } catch (err: any) {
      const msg = err?.message || 'Confirmation failed.';
      setErrorMsg(msg);
      triggerNotification?.(msg);
    } finally {
      setConfirmingId(null);
    }
  };

  return (
    <div className="mb-6 bg-[#121216] border border-zinc-800 rounded-2xl p-4 sm:p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800 pb-3">
        <div>
          <div className="text-[10px] font-mono uppercase tracking-[0.2em] text-[#00ffcc] flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5" />
            Protected Payout · Two-Sided Confirmation
          </div>
          <h3 className="text-sm sm:text-base font-black text-white uppercase tracking-wide mt-0.5">
            My Shop &amp; Closet Orders
          </h3>
          <p className="text-[11px] text-zinc-400">
            Funds release (92.23% seller net) once both Buyer &amp; Seller confirm delivery/pickup, or automatically after 7 undisputed days.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={loadOrders}
            disabled={loading}
            className="px-3 py-1.5 rounded-lg bg-[#18181b] hover:bg-zinc-800 border border-zinc-800 text-xs font-mono text-zinc-300 flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 rounded-lg bg-[#09090b] hover:bg-zinc-900 border border-zinc-800 text-xs font-mono text-zinc-400 hover:text-white cursor-pointer"
          >
            Hide
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="p-3 rounded-xl bg-[#E11D48]/15 border border-[#E11D48]/40 text-xs text-rose-200 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-[#E11D48] shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {loading ? (
        <div className="py-8 flex items-center justify-center gap-2 text-xs font-mono text-zinc-400">
          <Loader2 className="w-4 h-4 animate-spin text-[#A855F7]" />
          Loading orders &amp; payout status...
        </div>
      ) : orders.length === 0 ? (
        <div className="py-8 text-center bg-[#09090b] border border-zinc-800/80 rounded-xl">
          <Package className="w-7 h-7 text-zinc-600 mx-auto mb-2" />
          <p className="text-xs font-mono uppercase tracking-wider text-zinc-400">
            No Shop or Closet Orders Yet
          </p>
          <p className="text-[11px] text-zinc-500 mt-1">
            Completed purchases and sales appear here for two-sided delivery confirmation.
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {orders.map((ord) => {
            const isCloset = ord.source_module === 'CLOSET_P2P';
            const ordCurrency = ord.currency || ord.metadata?.currency || localePrefs.currency;
            const gross = formatMinorCurrency(Number(ord.gross_amount_cents || 0), ordCurrency);
            const net = formatMinorCurrency(Number(ord.net_payout_cents || 0), ordCurrency);
            const buyerConfirmed = Boolean(ord.buyer_confirmed_at);
            const sellerConfirmed = Boolean(ord.recipient_confirmed_at);
            const callerAlreadyConfirmed =
              (ord.caller_role === 'buyer' && buyerConfirmed) ||
              (ord.caller_role === 'seller' && sellerConfirmed) ||
              (ord.caller_role === 'both' && buyerConfirmed && sellerConfirmed);
            const isSettled = ['paid', 'ready_for_payout', 'refunded'].includes(ord.payout_status);
            const canConfirm =
              !isSettled &&
              ord.payout_status !== 'disputed' &&
              !callerAlreadyConfirmed;
            const itemSummary =
              Array.isArray(ord.metadata?.items) && ord.metadata.items.length > 0
                ? ord.metadata.items.map((it: any) => it.name).filter(Boolean).join(', ')
                : ord.metadata?.sellerName || 'Nexus Order';

            return (
              <div
                key={ord.id}
                className="p-3.5 rounded-xl bg-[#18181b] border border-zinc-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span
                      className={`text-[9px] font-mono font-black uppercase px-2 py-0.5 rounded border ${
                        isCloset
                          ? 'bg-purple-500/15 text-purple-300 border-[#A855F7]/40'
                          : 'bg-[#00ffcc]/10 text-[#00ffcc] border-[#00ffcc]/30'
                      }`}
                    >
                      {isCloset ? 'CLOSET / P2P' : 'OFFICIAL'}
                    </span>
                    <span className="text-[10px] font-mono uppercase px-2 py-0.5 rounded bg-[#09090b] border border-zinc-800 text-zinc-400">
                      {ord.caller_role === 'buyer' ? 'You Bought' : 'You Sold'}
                    </span>
                    <span
                      className={`text-[10px] font-mono uppercase font-bold px-2 py-0.5 rounded border ${
                        ord.payout_status === 'paid'
                          ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40'
                          : ord.payout_status === 'ready_for_payout'
                            ? 'bg-[#00ffcc]/15 text-[#00ffcc] border-[#00ffcc]/40'
                            : ord.payout_status === 'disputed'
                              ? 'bg-[#E11D48]/15 text-rose-300 border-[#E11D48]/40'
                              : 'bg-amber-500/15 text-amber-300 border-amber-500/40'
                      }`}
                    >
                      {ord.payout_status.replace(/_/g, ' ')}
                    </span>
                  </div>

                  <div className="text-xs font-bold text-white truncate">{itemSummary}</div>

                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-mono text-zinc-400">
                    <span>Gross: {gross}</span>
                    <span className="text-[#00ffcc]">Seller Net (92.23%): {net}</span>
                    <span className={buyerConfirmed ? 'text-emerald-400' : 'text-zinc-500'}>
                      {buyerConfirmed ? '✓ Buyer Confirmed' : '○ Buyer Pending'}
                    </span>
                    <span className={sellerConfirmed ? 'text-emerald-400' : 'text-zinc-500'}>
                      {sellerConfirmed ? '✓ Seller Confirmed' : '○ Seller Pending'}
                    </span>
                  </div>
                </div>

                <div className="shrink-0 flex items-center gap-2">
                  {canConfirm ? (
                    <button
                      type="button"
                      disabled={confirmingId === ord.id}
                      onClick={() => handleConfirmDelivery(ord)}
                      className="px-3.5 py-2 rounded-lg bg-purple-600 hover:bg-purple-500 disabled:opacity-50 text-white text-[11px] font-black uppercase tracking-wider flex items-center gap-1.5 border border-purple-400/30 cursor-pointer"
                    >
                      {confirmingId === ord.id ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <CheckCircle2 className="w-3.5 h-3.5 text-[#00ffcc]" />
                      )}
                      Confirm Delivery / Pickup
                    </button>
                  ) : ord.payout_status === 'paid' ? (
                    <span className="text-[11px] font-mono text-emerald-400 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-950/30 border border-emerald-500/30">
                      <CheckCircle2 className="w-3.5 h-3.5" /> Payout Released
                    </span>
                  ) : (
                    <span className="text-[11px] font-mono text-zinc-400 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#09090b] border border-zinc-800">
                      <Clock className="w-3.5 h-3.5 text-[#A855F7]" />
                      {callerAlreadyConfirmed ? 'Confirmed · Awaiting Counterparty' : 'Processing Payout'}
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
