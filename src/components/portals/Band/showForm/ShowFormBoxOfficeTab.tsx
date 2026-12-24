import React from 'react';
import { DollarSign, Link2, Sparkles } from 'lucide-react';
import { TicketTier } from '../../../../types';
import { EXTREME_METAL_GENRES } from '../../../../utils/eventDiscoveryUtils';
import { CustomTicketTiersBuilder } from '../../../shows/CustomTicketTiersBuilder';
import { CURRENCY_OPTIONS, ShowFormFieldError } from './showFormConstants';
import { getCurrencySymbol, normalizeCurrencyCode } from '../../../../utils/localePreferences';

interface ShowFormBoxOfficeTabProps {
  guaranteeAmount: number;
  setGuaranteeAmount: (val: number) => void;
  currency: string;
  setCurrency: (val: string) => void;
  taxRate: number;
  setTaxRate: (val: number) => void;
  taxInclusive?: boolean;
  setTaxInclusive?: (val: boolean) => void;
  isCashless?: boolean;
  setIsCashless?: (val: boolean) => void;
  venueCutPercentage: number;
  setVenueCutPercentage: (val: number) => void;
  merchSpaceFee: number;
  setMerchSpaceFee: (val: number) => void;
  sellerCost: number;
  setSellerCost: (val: number) => void;
  expectedAttendance: '+100' | '100-300' | '300-700' | '700+';
  setExpectedAttendance: (val: '+100' | '100-300' | '300-700' | '700+') => void;
  ticketPrice: string;
  setTicketPrice: (val: string) => void;
  presalePrice: string;
  setPresalePrice: (val: string) => void;
  externalTicketUrl: string;
  setExternalTicketUrl: (val: string) => void;
  ticketTiers: TicketTier[];
  setTicketTiers: (val: TicketTier[]) => void;
  genre: string;
  setGenre: (val: string) => void;
  tourGroupSlug: string;
  setTourGroupSlug: (val: string) => void;
  shareEarnEnabled: boolean;
  setShareEarnEnabled: (val: boolean) => void;
  shareEarnCommissionPct: number;
  setShareEarnCommissionPct: (val: number) => void;
  errorsByField: Record<string, ShowFormFieldError>;
  clearFieldError: (field: string) => void;
}

export default function ShowFormBoxOfficeTab({
  guaranteeAmount,
  setGuaranteeAmount,
  currency,
  setCurrency,
  taxRate,
  setTaxRate,
  taxInclusive = false,
  setTaxInclusive,
  isCashless = false,
  setIsCashless,
  venueCutPercentage,
  setVenueCutPercentage,
  merchSpaceFee,
  setMerchSpaceFee,
  sellerCost,
  setSellerCost,
  expectedAttendance,
  setExpectedAttendance,
  ticketPrice,
  setTicketPrice,
  presalePrice,
  setPresalePrice,
  externalTicketUrl,
  setExternalTicketUrl,
  ticketTiers,
  setTicketTiers,
  genre,
  setGenre,
  tourGroupSlug,
  setTourGroupSlug,
  shareEarnEnabled,
  setShareEarnEnabled,
  shareEarnCommissionPct,
  setShareEarnCommissionPct,
  errorsByField,
  clearFieldError,
}: ShowFormBoxOfficeTabProps) {
  const urlError = errorsByField.externalTicketUrl;
  const canonicalCurrency = normalizeCurrencyCode(currency, 'USD');
  const currencySymbol = getCurrencySymbol(canonicalCurrency);

  return (
    <div className="space-y-5">
      {/* Guarantee & Settlement Currency / Tax / Venue Cut */}
      <div className="bg-[#0e1017] border border-zinc-800 rounded-xl p-3.5 space-y-3.5">
        <div className="flex items-center gap-2 border-b border-zinc-800/80 pb-2">
          <DollarSign className="w-4 h-4 text-emerald-400" />
          <span className="text-[11px] font-mono font-bold uppercase tracking-wider text-white">
            Deal Terms & Merch Settlement
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label
              htmlFor="field-guarantee"
              className="block text-[10px] font-mono font-bold text-zinc-400 mb-1.5 uppercase tracking-wider"
            >
              Guarantee
            </label>
            <input
              id="field-guarantee"
              type="number"
              min={0}
              step="1"
              value={guaranteeAmount}
              onChange={(e) => setGuaranteeAmount(Math.max(0, parseFloat(e.target.value) || 0))}
              className="w-full min-h-[42px] bg-[#090a0f] border border-zinc-800 focus:border-emerald-400 rounded-lg px-3 py-2 text-xs text-white font-mono tabular-nums focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="field-currency"
              className="block text-[10px] font-mono font-bold text-zinc-400 mb-1.5 uppercase tracking-wider"
            >
              Currency
            </label>
            <select
              id="field-currency"
              value={canonicalCurrency}
              onChange={(e) => setCurrency(e.target.value)}
              className="w-full min-h-[42px] bg-[#090a0f] border border-zinc-800 focus:border-[#8B5CF6] rounded-lg px-3 py-2 text-xs text-white font-mono [color-scheme:dark] focus:outline-none cursor-pointer"
            >
              {CURRENCY_OPTIONS.map((cur) => (
                <option key={cur.code} value={cur.code}>
                  {cur.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="field-tax-rate"
              className="block text-[10px] font-mono font-bold text-zinc-400 mb-1.5 uppercase tracking-wider"
            >
              Tax / VAT Rate (%)
            </label>
            <input
              id="field-tax-rate"
              type="number"
              min={0}
              max={100}
              step="0.1"
              value={taxRate}
              onChange={(e) => setTaxRate(Math.max(0, parseFloat(e.target.value) || 0))}
              className="w-full min-h-[42px] bg-[#090a0f] border border-zinc-800 focus:border-[#8B5CF6] rounded-lg px-3 py-2 text-xs text-white font-mono tabular-nums focus:outline-none"
            />
          </div>
        </div>

        {setTaxInclusive && (
          <div className="flex items-center justify-between gap-3 bg-[#090a0f] border border-zinc-800/90 rounded-lg px-3 py-2">
            <div>
              <div className="text-[11px] font-mono font-bold text-zinc-200 uppercase tracking-wider">
                Tax-Inclusive Pricing (VAT / GST Included)
              </div>
              <p className="text-[10px] font-mono text-zinc-400">
                Enable for EU / UK / AU / JP shows where listed prices already include VAT or GST.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={taxInclusive}
              onClick={() => setTaxInclusive(!taxInclusive)}
              className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors ${
                taxInclusive ? 'bg-emerald-500' : 'bg-zinc-700'
              }`}
            >
              <span
                className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow transition ${
                  taxInclusive ? 'translate-x-5' : 'translate-x-0'
                }`}
              />
            </button>
          </div>
        )}

        {setIsCashless && (
          <div className="flex items-center justify-between gap-3 bg-[#090a0f] border border-zinc-800/90 rounded-lg px-3 py-2">
            <div>
              <div className="text-[11px] font-mono font-bold text-zinc-200 uppercase tracking-wider">
                Cashless Venue (Card / Digital Only)
              </div>
              <p className="text-[10px] font-mono text-zinc-400">
                Hides Cash on the merch register and defaults checkout straight to Card for this show.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={isCashless}
              onClick={() => setIsCashless(!isCashless)}
              className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors ${
                isCashless ? 'bg-fuchsia-500' : 'bg-zinc-700'
              }`}
            >
              <span
                className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow transition ${
                  isCashless ? 'translate-x-5' : 'translate-x-0'
                }`}
              />
            </button>
          </div>
        )}

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div>
            <label
              htmlFor="field-venue-cut"
              className="block text-[10px] font-mono font-bold text-zinc-400 mb-1.5 uppercase tracking-wider"
            >
              Venue Cut (%)
            </label>
            <input
              id="field-venue-cut"
              type="number"
              min={0}
              max={100}
              step="0.5"
              value={venueCutPercentage}
              onChange={(e) => setVenueCutPercentage(Math.max(0, parseFloat(e.target.value) || 0))}
              className="w-full min-h-[42px] bg-[#090a0f] border border-zinc-800 focus:border-emerald-400 rounded-lg px-3 py-2 text-xs text-white font-mono tabular-nums focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="field-merch-fee"
              className="block text-[10px] font-mono font-bold text-zinc-400 mb-1.5 uppercase tracking-wider"
            >
              Merch Fee
            </label>
            <input
              id="field-merch-fee"
              type="number"
              min={0}
              step="1"
              value={merchSpaceFee}
              onChange={(e) => setMerchSpaceFee(Math.max(0, parseFloat(e.target.value) || 0))}
              className="w-full min-h-[42px] bg-[#090a0f] border border-zinc-800 focus:border-emerald-400 rounded-lg px-3 py-2 text-xs text-white font-mono tabular-nums focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="field-seller-cost"
              className="block text-[10px] font-mono font-bold text-zinc-400 mb-1.5 uppercase tracking-wider"
            >
              Seller Cost
            </label>
            <input
              id="field-seller-cost"
              type="number"
              min={0}
              step="1"
              value={sellerCost}
              onChange={(e) => setSellerCost(Math.max(0, parseFloat(e.target.value) || 0))}
              className="w-full min-h-[42px] bg-[#090a0f] border border-zinc-800 focus:border-emerald-400 rounded-lg px-3 py-2 text-xs text-white font-mono tabular-nums focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="field-expected-attendance"
              className="block text-[10px] font-mono font-bold text-zinc-400 mb-1.5 uppercase tracking-wider"
            >
              Est. Draw
            </label>
            <select
              id="field-expected-attendance"
              value={expectedAttendance}
              onChange={(e) => setExpectedAttendance(e.target.value as '+100' | '100-300' | '300-700' | '700+')}
              className="w-full min-h-[42px] bg-[#090a0f] border border-zinc-800 focus:border-[#8B5CF6] rounded-lg px-2.5 py-2 text-xs text-white font-mono [color-scheme:dark] focus:outline-none cursor-pointer"
            >
              <option value="+100">+100</option>
              <option value="100-300">100-300</option>
              <option value="300-700">300-700</option>
              <option value="700+">700+</option>
            </select>
          </div>
        </div>
      </div>

      {/* Box Office Pricing & Ticket Tiers */}
      <div className="bg-[#0e1017] border border-zinc-800 rounded-xl p-3.5 space-y-3.5">
        <div className="flex items-center gap-2 border-b border-zinc-800/80 pb-2">
          <Link2 className="w-4 h-4 text-[#8B5CF6]" />
          <span className="text-[11px] font-mono font-bold uppercase tracking-wider text-white">
            Ticketing & Admission Pricing
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label
              htmlFor="field-door-price"
              className="block text-[10px] font-mono font-bold text-zinc-400 mb-1.5 uppercase tracking-wider"
            >
              Standard / Door Price
            </label>
            <input
              id="field-door-price"
              type="text"
              value={ticketPrice}
              onChange={(e) => setTicketPrice(e.target.value)}
              placeholder={`e.g. ${currencySymbol}20, Free, ${currencySymbol}25 door`}
              className="w-full min-h-[42px] bg-[#090a0f] border border-zinc-800 focus:border-emerald-400 rounded-lg px-3 py-2 text-xs text-white font-mono focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="field-presale-price"
              className="block text-[10px] font-mono font-bold text-zinc-400 mb-1.5 uppercase tracking-wider"
            >
              Advance / Presale Price
            </label>
            <input
              id="field-presale-price"
              type="text"
              value={presalePrice}
              onChange={(e) => setPresalePrice(e.target.value)}
              placeholder={`e.g. ${currencySymbol}15`}
              className="w-full min-h-[42px] bg-[#090a0f] border border-zinc-800 focus:border-emerald-400 rounded-lg px-3 py-2 text-xs text-white font-mono focus:outline-none"
            />
          </div>
        </div>

        <div>
          <label
            htmlFor="field-external-ticket-url"
            className="block text-[10px] font-mono font-bold text-zinc-400 mb-1.5 uppercase tracking-wider"
          >
            External 3rd-Party Ticket URL (Optional)
          </label>
          <input
            id="field-external-ticket-url"
            type="url"
            value={externalTicketUrl}
            onChange={(e) => {
              clearFieldError('externalTicketUrl');
              setExternalTicketUrl(e.target.value);
            }}
            placeholder="https://dice.fm/event/... or https://ticketmaster.com/..."
            aria-invalid={Boolean(urlError)}
            className={`w-full min-h-[42px] bg-[#090a0f] border rounded-lg px-3 py-2 text-xs text-emerald-300 font-mono focus:outline-none ${
              urlError
                ? 'border-rose-500 focus:border-rose-400'
                : 'border-zinc-800 focus:border-emerald-400'
            }`}
          />
          {urlError && (
            <p className="mt-1 text-[11px] font-mono text-rose-400">{urlError.message}</p>
          )}
          {externalTicketUrl.trim() && !urlError && (
            <p className="mt-2 text-[10px] font-mono text-amber-300/90 leading-snug bg-amber-950/30 border border-amber-500/30 rounded-lg p-2.5">
              External ticket links direct fans to the third-party vendor and will not generate an
              in-app scannable QR entry pass.
            </p>
          )}
        </div>

        <CustomTicketTiersBuilder
          tiers={ticketTiers}
          onChange={setTicketTiers}
          hasExternalUrl={Boolean(externalTicketUrl.trim())}
          accentColor="teal"
          currency={canonicalCurrency}
        />
      </div>

      {/* Discovery & Fan Share & Earn */}
      <div className="bg-[#0e1017] border border-zinc-800 rounded-xl p-3.5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-[#8B5CF6]" />
            <span className="text-[11px] font-mono font-bold uppercase tracking-wider text-white">
              Discovery & Fan Share &amp; Earn
            </span>
          </div>
          {shareEarnEnabled && (
            <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 tabular-nums">
              {shareEarnCommissionPct}% Active
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label
              htmlFor="field-genre"
              className="block text-[10px] font-mono font-bold text-zinc-400 mb-1.5 uppercase tracking-wider"
            >
              Subgenre
            </label>
            <select
              id="field-genre"
              value={genre}
              onChange={(e) => setGenre(e.target.value)}
              className="w-full min-h-[42px] bg-[#090a0f] border border-zinc-800 focus:border-[#8B5CF6] rounded-lg px-3 py-2 text-xs text-white font-mono [color-scheme:dark] focus:outline-none cursor-pointer"
            >
              {EXTREME_METAL_GENRES.map((g) => (
                <option key={g} value={g}>
                  {g}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="field-tour-slug"
              className="block text-[10px] font-mono font-bold text-zinc-400 mb-1.5 uppercase tracking-wider"
            >
              Tour Group Slug (Optional)
            </label>
            <input
              id="field-tour-slug"
              type="text"
              value={tourGroupSlug}
              onChange={(e) => setTourGroupSlug(e.target.value)}
              placeholder="Auto-grouped by tour / headliner"
              className="w-full min-h-[42px] bg-[#090a0f] border border-zinc-800 focus:border-[#8B5CF6] rounded-lg px-3 py-2 text-xs text-white font-mono focus:outline-none"
            />
          </div>
        </div>

        <div className="pt-2 border-t border-zinc-800/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <label className="flex items-start gap-2.5 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={shareEarnEnabled}
              onChange={(e) => setShareEarnEnabled(e.target.checked)}
              className="mt-0.5 w-4 h-4 accent-emerald-400 rounded cursor-pointer"
            />
            <div>
              <div className="text-xs font-bold text-white">Enable Fan Share &amp; Earn</div>
              <div className="text-[10px] font-mono text-zinc-400">
                Street team and fans earn commission on referred ticket sales
              </div>
            </div>
          </label>

          {shareEarnEnabled && (
            <div className="flex items-center gap-2 shrink-0">
              <label
                htmlFor="field-share-earn-pct"
                className="text-[10px] font-mono uppercase text-zinc-400"
              >
                Cut %
              </label>
              <input
                id="field-share-earn-pct"
                type="number"
                min={1}
                max={30}
                step={0.5}
                value={shareEarnCommissionPct}
                onChange={(e) => setShareEarnCommissionPct(Number(e.target.value) || 5)}
                className="w-20 min-h-[38px] bg-[#090a0f] border border-[#8B5CF6]/60 focus:border-emerald-400 rounded-lg px-2.5 py-1.5 text-xs font-mono font-bold text-emerald-300 text-right tabular-nums focus:outline-none"
              />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
