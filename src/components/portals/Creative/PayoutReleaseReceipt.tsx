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
      className="w-full px-4 py-6 sm:max-w-[620px] mx-auto font-mono text-zinc-300 select-none"
    >
      <div className="border border-zinc-700 bg-[#09090b] p-5 space-y-4 text-[11px] leading-relaxed rounded-xl shadow-2xl">
        <div className="text-center font-black text-zinc-400">
          ======================================================================
          <div className="py-1 text-xs text-white tracking-widest uppercase">
            [ // TRANSACTION PAYOUT RELEASE: FINAL CONFIRMATION ]
          </div>
          ----------------------------------------------------------------------
        </div>

        <div className="space-y-1">
          <div>
            <span className="text-zinc-500 inline-block w-24">JOB TARGET</span>:{' '}
            <span className="text-white font-bold">{jobTarget}</span>
          </div>
          <div>
            <span className="text-zinc-500 inline-block w-24">HIRING REQ</span>:{' '}
            <span className="text-white font-bold">{hiringReq}</span>
          </div>
          <div>
            <span className="text-zinc-500 inline-block w-24">DISPATCH</span>:{' '}
            <span className="text-white font-bold">{dispatch}</span>
          </div>
        </div>

        <div className="font-black text-zinc-400">
          ----------------------------------------------------------------------
          <div className="py-1 text-zinc-300 font-extrabold uppercase">
            PAYOUT VALUATION LEDGER:
          </div>
          ----------------------------------------------------------------------
        </div>

        <div className="space-y-1.5 font-mono tabular-nums">
          <div className="flex justify-between">
            <span>GROSS CONTRACT TOTAL ......................</span>
            <span className="text-white">
              {formatCurrency(grossAmount, activeCurrency)} {activeCurrency}
            </span>
          </div>
          <div className="flex justify-between text-[#E11D48]">
            <span>ALL-IN PLATFORM SERVICE FEE (7.77%) .......</span>
            <span>
              - {formatCurrency(platformFee, activeCurrency)} {activeCurrency}
            </span>
          </div>
          <div className="border-t border-dashed border-zinc-700 my-2" />
          <div className="flex justify-between text-[#00ffcc] font-black text-xs">
            <span>NET CREATIVE PAYOUT AMOUNT ................</span>
            <span>
              {formatCurrency(netPayout, activeCurrency)} {activeCurrency}
            </span>
          </div>
        </div>

        <div className="font-black text-zinc-400">
          ----------------------------------------------------------------------
        </div>

        <div className="space-y-2 text-[10px] leading-relaxed text-zinc-400">
          <div className="text-amber-400 font-black uppercase tracking-wider flex items-center gap-1.5">
            [!] TAX &amp; LEGAL COMPLIANCE PROTOCOL:
          </div>
          <p>
            This transaction constitutes a B2B independent contractor settlement.
            No income withholding taxes have been deducted from this payout.
            Recipient assumes 100% statutory responsibility for all applicable
            self-employment tax, VAT/GST, and local tax reporting obligations in
            their jurisdiction.
          </p>
        </div>

        <div className="font-black text-zinc-400 pt-2">
          ----------------------------------------------------------------------
        </div>

        <div className="flex flex-col gap-2.5 pt-1">
          <button
            type="button"
            onClick={onAuthorize}
            disabled={isProcessing}
            className="w-full h-11 bg-[#00ffcc] hover:bg-[#00e6b8] text-black font-black uppercase tracking-widest transition-all disabled:opacity-50 text-[11px] rounded-lg cursor-pointer"
          >
            {isProcessing ? 'PROCESSING PAYOUT DISPATCH...' : '[ ACTION: AUTHORIZE & RELEASE FUNDS ]'}
          </button>

          <button
            type="button"
            onClick={onCancel}
            disabled={isProcessing}
            className="w-full py-3 text-zinc-400 hover:text-white font-black uppercase tracking-widest text-[11px] transition-all bg-[#18181b] hover:bg-zinc-800 text-center rounded-lg border border-zinc-800 cursor-pointer"
          >
            [ ACTION: CANCEL TRANSACTION ]
          </button>
        </div>
      </div>
    </div>
  );
}
