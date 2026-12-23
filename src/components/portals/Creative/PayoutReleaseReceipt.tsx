import React from 'react';
import { PLATFORM_PAYOUT_FEE_RATE } from '../../../constants/fees';
import { useLocalePreferences, formatCurrency, normalizeCurrencyCode } from '../../../utils/localePreferences';

interface PayoutReleaseReceiptProps {
  grossAmount: number;
  currency?: string;
  jobTarget?: string;
  hiringReq?: string;
  dispatch?: string;
  onAuthorize: () => void | Promise<void>;
  onCancel: () => void;
  isProcessing?: boolean;
}

export default function PayoutReleaseReceipt({
  grossAmount,
  currency,
  jobTarget = 'Sound Engineering – Tour Contract Shift',
  hiringReq = 'Hiring Band Entity',
  dispatch = 'Independent Contractor',
  onAuthorize,
  onCancel,
  isProcessing = false,
}: PayoutReleaseReceiptProps) {
  const localePrefs = useLocalePreferences();
  const activeCurrency = normalizeCurrencyCode(currency || localePrefs.currency);
  const platformFee = Math.round(grossAmount * PLATFORM_PAYOUT_FEE_RATE * 100) / 100;
  const netPayout = Math.round((grossAmount - platformFee) * 100) / 100;

  return (
    <div
      id="payout-release-receipt"
      className="w-full px-3 sm:px-4 py-4 sm:py-6 sm:max-w-[560px] mx-auto font-mono text-zinc-300 select-none"
    >
      <div className="border border-zinc-800 bg-[#090a0f] p-4 sm:p-5 space-y-4 text-[11px] leading-relaxed rounded-2xl shadow-2xl">
        <div className="text-center border-y border-zinc-800 py-2.5">
          <div className="text-xs font-black text-white tracking-wider uppercase">
            Transaction Payout Release: Final Confirmation
          </div>
        </div>

        <div className="space-y-1.5">
          <div className="flex flex-wrap sm:flex-nowrap gap-x-2">
            <span className="text-zinc-500 uppercase w-24 shrink-0">Job Target</span>
            <span className="text-white font-bold break-words min-w-0 flex-1">{jobTarget}</span>
          </div>
          <div className="flex flex-wrap sm:flex-nowrap gap-x-2">
            <span className="text-zinc-500 uppercase w-24 shrink-0">Hiring Req</span>
            <span className="text-white font-bold break-words min-w-0 flex-1">{hiringReq}</span>
          </div>
          <div className="flex flex-wrap sm:flex-nowrap gap-x-2">
            <span className="text-zinc-500 uppercase w-24 shrink-0">Dispatch</span>
            <span className="text-white font-bold break-words min-w-0 flex-1">{dispatch}</span>
          </div>
        </div>

        <div className="border-y border-dashed border-zinc-800 py-2">
          <div className="text-zinc-300 font-extrabold uppercase tracking-wider text-[10px]">
            Payout Valuation Ledger
          </div>
        </div>

        <div className="space-y-2 font-mono tabular-nums">
          <div className="flex items-baseline justify-between gap-3">
            <span className="text-zinc-400">Gross Contract Total</span>
            <span className="flex-1 border-b border-dotted border-zinc-800 mx-1" aria-hidden="true" />
            <span className="text-white whitespace-nowrap shrink-0">
              {formatCurrency(grossAmount, activeCurrency)} {activeCurrency}
            </span>
          </div>
          <div className="flex items-baseline justify-between gap-3 text-rose-400">
            <span>All-In Platform Service Fee (7.77%)</span>
            <span className="flex-1 border-b border-dotted border-zinc-800 mx-1" aria-hidden="true" />
            <span className="whitespace-nowrap shrink-0">
              - {formatCurrency(platformFee, activeCurrency)} {activeCurrency}
            </span>
          </div>
          <div className="border-t border-dashed border-zinc-700 my-2" />
          <div className="flex items-baseline justify-between gap-3 text-emerald-400 font-black text-xs">
            <span>Net Creative Payout Amount</span>
            <span className="flex-1 border-b border-dotted border-emerald-500/30 mx-1" aria-hidden="true" />
            <span className="whitespace-nowrap shrink-0">
              {formatCurrency(netPayout, activeCurrency)} {activeCurrency}
            </span>
          </div>
        </div>

        <div className="border-t border-zinc-800 pt-3 space-y-2 text-[10px] leading-relaxed text-zinc-400">
          <div className="text-amber-400 font-black uppercase tracking-wider">
            Tax &amp; Legal Compliance Protocol
          </div>
          <p className="font-sans text-[11px] leading-relaxed">
            This transaction constitutes a B2B independent contractor settlement.
            No income withholding taxes have been deducted from this payout.
            Recipient assumes 100% statutory responsibility for all applicable
            self-employment tax, VAT/GST, and local tax reporting obligations in
            their jurisdiction.
          </p>
        </div>

        <div className="border-t border-zinc-800 flex flex-col gap-2.5 pt-4">
          <button
            type="button"
            onClick={onAuthorize}
            disabled={isProcessing}
            className="w-full h-11 bg-fuchsia-500 hover:bg-fuchsia-400 text-black font-black uppercase tracking-wider transition-all disabled:opacity-50 text-[11px] rounded-xl shadow-[0_0_18px_rgba(217,70,239,0.35)] cursor-pointer"
          >
            {isProcessing ? 'Processing Payout Dispatch...' : 'Authorize & Release Funds'}
          </button>

          <button
            type="button"
            onClick={onCancel}
            disabled={isProcessing}
            className="w-full py-3 text-zinc-400 hover:text-white font-black uppercase tracking-wider text-[11px] transition-all bg-zinc-900 hover:bg-zinc-800 text-center rounded-xl border border-zinc-800 cursor-pointer"
          >
            Cancel Transaction
          </button>
        </div>
      </div>
    </div>
  );
}
