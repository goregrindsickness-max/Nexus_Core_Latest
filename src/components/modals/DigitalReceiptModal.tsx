import React, { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { X, Package, Copy, Printer, RotateCcw, Check } from 'lucide-react';
import AlbumArt from '../AlbumArt';
import { Sale } from '../../types';
import { useLocalePreferences, formatCurrency } from '../../utils/localePreferences';

interface DigitalReceiptModalProps {
  selectedSaleReceipt: Sale | null;
  onClose: () => void;
  triggerNotification: (msg: string) => void;
  activeBandName?: string;
  onRefundSale?: (sale: Sale) => void;
}

export const DigitalReceiptModal: React.FC<DigitalReceiptModalProps> = ({
  selectedSaleReceipt,
  onClose,
  triggerNotification,
  activeBandName,
  onRefundSale,
}) => {
  const { preferences: localePrefs } = useLocalePreferences();
  const receiptCurrency = selectedSaleReceipt?.currency || localePrefs.currency;
  const [confirmingRefund, setConfirmingRefund] = useState(false);
  const [copiedReceipt, setCopiedReceipt] = useState(false);

  useEffect(() => {
    setConfirmingRefund(false);
    setCopiedReceipt(false);
  }, [selectedSaleReceipt?.id]);

  const handleCopyReceipt = async () => {
    if (!selectedSaleReceipt) return;
    const itemLines =
      selectedSaleReceipt.cart_items && selectedSaleReceipt.cart_items.length > 0
        ? selectedSaleReceipt.cart_items.map(
            (i) =>
              `- ${i.quantity}x ${i.name}${i.variantName ? ` (${i.variantName})` : ''}: ${formatCurrency(
                (i.price ?? 0) * i.quantity,
                receiptCurrency
              )}`
          )
        : [
            `- ${selectedSaleReceipt.quantity || 1}x ${selectedSaleReceipt.item_name}: ${formatCurrency(
              selectedSaleReceipt.amount ?? 0,
              receiptCurrency
            )}`,
          ];

    const lines = [
      `${(activeBandName || 'MERCH BOOTH').toUpperCase()} — DIGITAL RECEIPT`,
      `Transaction: #${selectedSaleReceipt.id.toUpperCase()}`,
      `Date: ${new Date(selectedSaleReceipt.created_at).toLocaleString()}`,
      `Payment: ${selectedSaleReceipt.payment_method}${selectedSaleReceipt.refunded ? ' (REFUNDED)' : ''}`,
      '--------------------------------',
      ...itemLines,
      '--------------------------------',
      `TOTAL: ${formatCurrency(selectedSaleReceipt.amount ?? 0, receiptCurrency)}`,
    ];

    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopiedReceipt(true);
      triggerNotification('Receipt copied to clipboard');
      setTimeout(() => setCopiedReceipt(false), 1800);
    } catch {
      triggerNotification('Could not copy receipt text');
    }
  };

  const handlePrintReceipt = () => {
    try {
      window.print();
    } catch {
      triggerNotification('Print dialog unavailable in this view');
    }
  };

  const handleConfirmRefund = () => {
    if (!selectedSaleReceipt) return;
    if (onRefundSale) {
      onRefundSale(selectedSaleReceipt);
      setConfirmingRefund(false);
    } else {
      triggerNotification('Refund handler is not connected for this view.');
      setConfirmingRefund(false);
    }
  };

  return (
    <AnimatePresence>
      {selectedSaleReceipt && (
        <motion.div 
          key="receipt-modal-wrapper" 
          initial={{ opacity: 0 }} 
          animate={{ opacity: 1 }} 
          exit={{ opacity: 0 }} 
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-md"
        >
          <motion.div 
            initial={{ scale: 0.94, opacity: 1, y: 20 }}
            animate={{ scale: 1, opacity: 1, y: 0 }}
            exit={{ scale: 0.94, opacity: 1, y: 20 }}
            className="bg-[#0e1015] w-full max-w-sm rounded-[24px] overflow-hidden shadow-2xl border border-zinc-800 shadow-teal-500/10 flex flex-col relative"
          >
            <div className="p-6 pb-4 border-b border-zinc-900 flex justify-between items-start">
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="font-display font-semibold text-lg text-white uppercase tracking-widest">
                    Digital Receipt
                  </h3>
                  {selectedSaleReceipt.refunded && (
                    <span className="px-2 py-0.5 rounded bg-rose-500/15 border border-rose-500/40 text-rose-400 text-[9px] font-mono font-bold uppercase tracking-wider">
                      Refunded
                    </span>
                  )}
                </div>
                {activeBandName && (
                  <p className="text-[10px] font-mono uppercase tracking-widest text-[#00ffcc] mt-0.5">
                    {activeBandName}
                  </p>
                )}
                <p className="text-[10px] text-zinc-500 font-mono mt-1">
                  {new Date(selectedSaleReceipt.created_at).toLocaleString()}
                </p>
              </div>
              <button 
                type="button"
                onClick={onClose}
                className="bg-zinc-900/50 hover:bg-zinc-800 p-2 rounded-full text-zinc-400 hover:text-white transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            
            <div className="p-6 space-y-5 overflow-y-auto max-h-[60vh] scrollbar-barely-visible bg-[#0a0c10]">
              {/* Sale Overview Banner */}
              <div className="flex bg-[#13161d] p-3 rounded-xl border border-zinc-800/60 items-center justify-between gap-2">
                <div className="flex flex-col min-w-0">
                  <span className="text-[10px] font-mono text-zinc-500 uppercase tracking-widest">Transaction ID</span>
                  <span className="text-xs font-mono text-zinc-300 truncate">#{selectedSaleReceipt.id.toUpperCase()}</span>
                </div>
                <div className="flex flex-col items-end shrink-0">
                  <span className="text-[10px] font-mono text-zinc-500 uppercase tracking-widest">Payment</span>
                  <span className={`text-[11px] font-bold uppercase ${
                    Number(selectedSaleReceipt.amount ?? 0) <= 0
                      ? 'text-violet-400'
                      : selectedSaleReceipt.payment_method === 'CASH'
                        ? 'text-emerald-400'
                        : 'text-blue-400'
                  }`}>
                    {Number(selectedSaleReceipt.amount ?? 0) <= 0 ? 'COMP' : selectedSaleReceipt.payment_method}
                  </span>
                </div>
              </div>

              <div className="space-y-4">
                <h4 className="text-[10px] uppercase font-mono text-zinc-500 font-bold tracking-widest px-1 border-b border-zinc-800/60 pb-2">Purchased Items</h4>
                
                {selectedSaleReceipt.cart_items && selectedSaleReceipt.cart_items.length > 0 ? (
                  <div className="space-y-3">
                    {selectedSaleReceipt.cart_items.map((item, idx) => (
                      <div key={`receipt-item-${idx}`} className="flex justify-between items-start gap-3">
                        <div className="flex gap-3 overflow-hidden w-full">
                          {item.image_url ? (
                            <img src={item.image_url} alt={item?.name} className="w-12 h-12 object-cover rounded-lg border border-zinc-800 bg-zinc-900 shrink-0" referrerPolicy="no-referrer" />
                          ) : (
                            <div className="w-12 h-12 bg-zinc-900 border border-zinc-800 flex items-center justify-center rounded-lg shrink-0">
                              <Package className="w-5 h-5 text-zinc-600" />
                            </div>
                          )}
                          <div className="flex flex-col min-w-0 pr-2">
                            <span className="text-xs font-bold text-white truncate font-display">{item?.name}</span>
                            <span className="text-[10px] text-zinc-400 font-mono mt-0.5">{item.variantName}</span>
                            <span className="text-[10px] font-mono text-[#00ffcc] mt-1">x{item.quantity}</span>
                          </div>
                        </div>
                        <span className="text-xs font-mono text-zinc-300 shrink-0 font-bold text-right">
                          {formatCurrency((item.price ?? 0) * item.quantity, receiptCurrency)}
                        </span>
                      </div>
                    ))}
                  </div>
                ) : (
                  /* Fallback for older sales that don't have cart_items */
                  <div className="flex justify-between items-start gap-4">
                    <div className="flex gap-3 overflow-hidden w-full">
                      {selectedSaleReceipt.image_url ? (
                        <img src={selectedSaleReceipt.image_url} alt="" className="w-12 h-12 object-cover rounded-lg border border-zinc-800 bg-zinc-900 shrink-0" referrerPolicy="no-referrer" />
                      ) : (
                        <div className="w-12 h-12 bg-zinc-900 border border-zinc-800 flex items-center justify-center rounded-lg shrink-0">
                          <AlbumArt type="dark" size="sm" />
                        </div>
                      )}
                      <div className="flex flex-col min-w-0 pr-2">
                        <span className="text-xs font-bold text-white leading-tight font-display">{selectedSaleReceipt.item_name}</span>
                        <span className="text-[10px] text-zinc-400 font-mono mt-1">{selectedSaleReceipt.item_type}</span>
                        <span className="text-[10px] font-mono text-[#00ffcc] mt-1">x{selectedSaleReceipt.quantity}</span>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              <div className="pt-4 border-t border-zinc-800/80 mt-4 flex items-center justify-between">
                <span className="text-xs font-mono text-zinc-400 tracking-widest uppercase">
                  {selectedSaleReceipt.refunded ? 'Original Total' : 'Total Paid'}
                </span>
                <span className={`text-xl font-bold font-mono ${selectedSaleReceipt.refunded ? 'text-zinc-500 line-through' : 'text-white'}`}>
                  {formatCurrency(selectedSaleReceipt.amount ?? 0, receiptCurrency)}
                </span>
              </div>
            </div>
            
            <div className="p-4 bg-[#0a0c10] border-t border-zinc-900 space-y-2.5">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={handleCopyReceipt}
                  className="py-2.5 px-3 text-[10px] font-bold font-mono uppercase tracking-widest text-zinc-200 hover:text-[#00ffcc] bg-zinc-900/80 hover:bg-zinc-900 border border-zinc-800 hover:border-[#00ffcc]/40 rounded-xl transition-all flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  {copiedReceipt ? <Check className="w-3.5 h-3.5 text-[#00ffcc]" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedReceipt ? 'Copied' : 'Copy Receipt'}
                </button>
                <button
                  type="button"
                  onClick={handlePrintReceipt}
                  className="py-2.5 px-3 text-[10px] font-bold font-mono uppercase tracking-widest text-zinc-200 hover:text-white bg-zinc-900/80 hover:bg-zinc-900 border border-zinc-800 hover:border-zinc-600 rounded-xl transition-all flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  Print
                </button>
              </div>

              {selectedSaleReceipt.refunded ? (
                <div className="w-full py-2.5 text-center text-[10px] font-bold font-mono uppercase tracking-widest text-rose-400/90 bg-rose-950/20 border border-rose-500/30 rounded-xl">
                  {Number(selectedSaleReceipt.amount ?? 0) <= 0 ? 'Sale Voided' : 'Voided / Refund Issued'}
                </div>
              ) : confirmingRefund ? (
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setConfirmingRefund(false)}
                    className="py-2.5 text-[10px] font-bold font-mono uppercase tracking-widest text-zinc-300 bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 rounded-xl transition-all cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleConfirmRefund}
                    className="py-2.5 text-[10px] font-bold font-mono uppercase tracking-widest text-white bg-rose-600 hover:bg-rose-500 border border-rose-400/40 rounded-xl transition-all cursor-pointer"
                  >
                    Confirm Void / Refund
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmingRefund(true)}
                  className="w-full py-2.5 text-[10px] font-bold font-mono uppercase tracking-widest text-rose-400 hover:text-rose-300 bg-rose-950/15 hover:bg-rose-950/30 border border-rose-900/40 hover:border-rose-500/50 rounded-xl transition-all flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Void / Issue Refund
                </button>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};

export default DigitalReceiptModal;
