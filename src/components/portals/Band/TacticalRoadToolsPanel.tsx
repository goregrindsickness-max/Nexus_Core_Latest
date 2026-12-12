import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  AlertOctagon,
  Check,
  Copy,
  CreditCard,
  DollarSign,
  Loader2,
  MapPin,
  PhoneCall,
  Plus,
  RefreshCw,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react';
import type { Band, Sale, Show } from '../../../types';
import {
  EMERGENCY_PRESET_CHIPS,
  TacticalEmergencyContact,
  VenueCutBasis,
  calculateMerchSettlement,
  formatGpsClipboardPayload,
  formatMerchSettlementSummary,
  loadBandEmergencyContacts,
  saveBandEmergencyContacts,
  summarizeTodaysPosSales,
} from '../../../utils/tacticalRoadToolsHelpers';
import {
  useLocalePreferences,
  formatCurrency,
  getCurrencySymbol,
} from '../../../utils/localePreferences';

export interface TacticalRoadToolsPanelProps {
  activeBandId?: string;
  activeBand?: Band | null;
  shows?: Show[];
  sales?: Sale[];
  currentCoords?: { lat: number; lng: number } | null;
  triggerNotification: (msg: string) => void;
  addLog: (msg: string) => void;
}

const EMERGENCY_GUIDES = [
  {
    id: 'breakdown',
    label: 'Breakdown',
    title: 'Van Highway Mechanical Failure',
    steps: [
      'Pull cleanly onto the right shoulder with hazard flashers active and set safety triangles.',
      'Capture and copy your exact GPS coordinates below before calling roadside dispatch.',
      'Confirm trailer hitch clearance and load security before any flatbed or tow hookup.',
    ],
  },
  {
    id: 'canceled',
    label: 'Canceled Show',
    title: 'Promoter Cancellation / Force Majeure',
    steps: [
      'Save written confirmation (email/SMS) of cancellation and verify deposit or kill-fee terms.',
      'Check Routing Beacons & Black Book standby venues for same-night fill-in stages nearby.',
      'Notify ticket buyers and street team immediately if the show is moving to a backup room.',
    ],
  },
  {
    id: 'dispute',
    label: 'Payment Dispute',
    title: 'Guarantee or Merch Split Dispute',
    steps: [
      'Keep merch count-in/count-out sheets and tonight’s POS summary open before leaving the booth.',
      'Verify agreed Venue Cut Basis (Net of Tax & CC Fees vs. Gross) against your deal memo.',
      'Request an itemized settlement sign-off before handing over any cash payout.',
    ],
  },
];

async function copyTextSafe(text: string): Promise<boolean> {
  try {
    if (navigator?.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to execCommand fallback
  }
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.left = '-9999px';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

export default function TacticalRoadToolsPanel({
  activeBandId,
  activeBand,
  shows = [],
  sales = [],
  currentCoords = null,
  triggerNotification,
  addLog,
}: TacticalRoadToolsPanelProps) {
  const { preferences: localePrefs } = useLocalePreferences();
  const resolvedBandId = String(activeBandId || activeBand?.id || '').trim();
  const resolvedBandName = activeBand?.name || 'Artist';

  const activeShowForSettlement = useMemo(() => {
    if (!Array.isArray(shows) || shows.length === 0) return null;
    const todayIso = new Date().toISOString().split('T')[0];
    return (
      shows.find((s) => String(s?.date || '').slice(0, 10) === todayIso) ||
      shows.find((s) => s?.status === 'Active') ||
      shows[0] ||
      null
    );
  }, [shows]);

  const activeCurrency =
    activeShowForSettlement?.settlement_currency ||
    activeShowForSettlement?.currency ||
    activeBand?.default_currency ||
    localePrefs.currency ||
    'USD';
  const currencySymbol = getCurrencySymbol(activeCurrency);
  const fmtMoney = (val: number, opts?: Intl.NumberFormatOptions) => formatCurrency(val, activeCurrency, opts);

  const [activeTab, setActiveTab] = useState<'merch' | 'emergency'>('merch');

  // 1. Merch Split Settlement State
  const [merchGross, setMerchGross] = useState<number>(1250);
  const [cardMixPct, setCardMixPct] = useState<number>(65);
  const [venueSplitPct, setVenueSplitPct] = useState<number>(
    typeof activeShowForSettlement?.venue_cut_percentage === 'number'
      ? activeShowForSettlement.venue_cut_percentage
      : 20
  );
  const [localTaxRate, setLocalTaxRate] = useState<number>(
    typeof activeShowForSettlement?.tax_rate === 'number'
      ? activeShowForSettlement.tax_rate
      : 0
  );
  const [cardProcessingPct, setCardProcessingPct] = useState<number>(2.9);
  const [venueCutBasis, setVenueCutBasis] = useState<VenueCutBasis>('net');
  const [copiedSettlement, setCopiedSettlement] = useState(false);

  const merchResult = useMemo(
    () =>
      calculateMerchSettlement({
        merchGross,
        cardMixPct,
        venueSplitPct,
        localTaxRate,
        cardProcessingPct,
        venueCutBasis,
      }),
    [merchGross, cardMixPct, venueSplitPct, localTaxRate, cardProcessingPct, venueCutBasis]
  );

  const handleSyncTodaysPos = () => {
    const summary = summarizeTodaysPosSales(sales, resolvedBandId);
    if (summary.salesCount === 0 || summary.totalGross <= 0) {
      triggerNotification('No Merch POS sales logged for today yet.');
      return;
    }
    setMerchGross(summary.totalGross);
    setCardMixPct(summary.cardMixPct);
    addLog(
      `[Merch Split] Synced ${fmtMoney(summary.totalGross)} from ${summary.salesCount} today POS sales (${summary.cardMixPct}% Card)`
    );
    triggerNotification(
      `Synced ${fmtMoney(summary.totalGross)} from ${summary.salesCount} tonight POS ${
        summary.salesCount === 1 ? 'sale' : 'sales'
      }`
    );
  };

  const handleCopySettlement = async () => {
    const text = formatMerchSettlementSummary({
      bandName: resolvedBandName,
      currency: activeCurrency,
      input: {
        merchGross,
        cardMixPct,
        venueSplitPct,
        localTaxRate,
        cardProcessingPct,
        venueCutBasis,
      },
      result: merchResult,
    });
    const ok = await copyTextSafe(text);
    if (ok) {
      setCopiedSettlement(true);
      window.setTimeout(() => setCopiedSettlement(false), 2000);
      triggerNotification('Settlement summary copied to clipboard.');
    } else {
      triggerNotification('Could not access clipboard.');
    }
  };

  // 2. Emergency Response & Per-Band Contacts State
  const [activeGuideIdx, setActiveGuideIdx] = useState<number>(0);
  const [contacts, setContacts] = useState<TacticalEmergencyContact[]>(() =>
    loadBandEmergencyContacts(resolvedBandId, activeBand, shows)
  );
  const [newContactName, setNewContactName] = useState('');
  const [newContactPhone, setNewContactPhone] = useState('');
  const [newContactType, setNewContactType] = useState('RIG TOWING');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const phoneInputRef = useRef<HTMLInputElement | null>(null);

  // GPS capture feedback for Breakdown guide
  const [gpsStatus, setGpsStatus] = useState<'idle' | 'locating' | 'copied'>('idle');
  const [lastCopiedCoords, setLastCopiedCoords] = useState<string | null>(null);

  // Re-scope contacts cleanly whenever activeBandId or band profile changes
  useEffect(() => {
    setContacts(loadBandEmergencyContacts(resolvedBandId, activeBand, shows));
    setConfirmDeleteId(null);
  }, [resolvedBandId, activeBand?.executive_contact_phone, activeBand?.booking_phone]);

  const persistContacts = (next: TacticalEmergencyContact[]) => {
    setContacts(next);
    saveBandEmergencyContacts(resolvedBandId, next);
  };

  const handleApplyPreset = (preset: (typeof EMERGENCY_PRESET_CHIPS)[number]) => {
    setNewContactType(preset.type);
    setNewContactName(preset.defaultName);
    window.setTimeout(() => {
      phoneInputRef.current?.focus();
    }, 20);
  };

  const handleAddContact = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = newContactName.trim();
    const cleanPhone = newContactPhone.trim();
    if (!cleanName || !cleanPhone) {
      triggerNotification('Enter both a contact name and phone number.');
      return;
    }

    const entry: TacticalEmergencyContact = {
      id: `emg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      name: cleanName,
      phone: cleanPhone,
      type: newContactType,
    };

    const next = [...contacts, entry];
    persistContacts(next);
    setNewContactName('');
    setNewContactPhone('');
    addLog(`[Tactical Road Tools] Saved emergency contact "${entry.name}" (${entry.type})`);
    triggerNotification(`Saved "${entry.name}" for ${resolvedBandName}.`);
  };

  const handleConfirmDelete = (id: string) => {
    const next = contacts.filter((c) => c.id !== id);
    persistContacts(next);
    setConfirmDeleteId(null);
    triggerNotification('Emergency contact removed.');
  };

  const handleCopyGpsCoordinates = async () => {
    if (
      currentCoords &&
      typeof currentCoords.lat === 'number' &&
      typeof currentCoords.lng === 'number' &&
      Number.isFinite(currentCoords.lat) &&
      Number.isFinite(currentCoords.lng)
    ) {
      const payload = formatGpsClipboardPayload(currentCoords.lat, currentCoords.lng);
      await copyTextSafe(payload);
      setLastCopiedCoords(`${currentCoords.lat.toFixed(5)}, ${currentCoords.lng.toFixed(5)}`);
      setGpsStatus('copied');
      window.setTimeout(() => setGpsStatus('idle'), 2500);
      triggerNotification('GPS coordinates copied for roadside dispatch.');
      return;
    }

    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      triggerNotification('GPS location services unavailable on this device.');
      return;
    }

    setGpsStatus('locating');
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const lat = pos.coords.latitude;
        const lng = pos.coords.longitude;
        const payload = formatGpsClipboardPayload(lat, lng);
        await copyTextSafe(payload);
        setLastCopiedCoords(`${lat.toFixed(5)}, ${lng.toFixed(5)}`);
        setGpsStatus('copied');
        window.setTimeout(() => setGpsStatus('idle'), 2500);
        triggerNotification('Live GPS coordinates copied to clipboard.');
      },
      () => {
        setGpsStatus('idle');
        triggerNotification('Unable to read GPS coordinates — check browser location permissions.');
      },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  };

  const currentGuide = EMERGENCY_GUIDES[activeGuideIdx] || EMERGENCY_GUIDES[0];

  return (
    <div className="w-full bg-[#090a0f] text-zinc-100 border border-zinc-800/80 rounded-xl overflow-hidden">
      {/* Top Segmented Tabs directly below the main accordion header */}
      <div className="grid grid-cols-2 border-b border-zinc-800/80 bg-[#0d0f17] p-1.5 gap-1.5">
        <button
          type="button"
          onClick={() => setActiveTab('merch')}
          className={`py-2.5 px-3 rounded-lg font-mono text-[11px] font-bold uppercase tracking-wider flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap ${
            activeTab === 'merch'
              ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/40'
              : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-900/60 border border-transparent'
          }`}
        >
          <DollarSign className="w-3.5 h-3.5 shrink-0" />
          <span>Merch Split</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('emergency')}
          className={`py-2.5 px-3 rounded-lg font-mono text-[11px] font-bold uppercase tracking-wider flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap ${
            activeTab === 'emergency'
              ? 'bg-rose-500/15 text-rose-300 border border-rose-500/40'
              : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-900/60 border border-transparent'
          }`}
        >
          <AlertOctagon className="w-3.5 h-3.5 shrink-0" />
          <span>Emergency</span>
        </button>
      </div>

      <div className="p-3.5 sm:p-4">
        <AnimatePresence mode="wait">
          {activeTab === 'merch' ? (
            <motion.div
              key="merch-tab"
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.16 }}
              className="space-y-4 text-left"
            >
              {/* Action Strip: POS Sync + Copy Settlement */}
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-zinc-800/70">
                <div className="text-xs text-zinc-400">
                  Merch booth payout calculator for{' '}
                  <span className="text-zinc-200 font-semibold">{resolvedBandName}</span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleSyncTodaysPos}
                    className="px-3 py-1.5 rounded-lg bg-violet-500/15 hover:bg-violet-500/25 border border-violet-500/40 text-violet-200 font-mono text-[10.5px] font-bold uppercase tracking-wider flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <RefreshCw className="w-3.5 h-3.5 shrink-0" />
                    <span>Sync Tonight&apos;s POS</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleCopySettlement}
                    className={`px-3 py-1.5 rounded-lg font-mono text-[10.5px] font-bold uppercase tracking-wider flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0 border ${
                      copiedSettlement
                        ? 'bg-emerald-500/20 border-emerald-400/60 text-emerald-200'
                        : 'bg-zinc-900 hover:bg-zinc-800 border-zinc-700/80 text-zinc-200'
                    }`}
                  >
                    {copiedSettlement ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                        <span>Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5 shrink-0" />
                        <span>Copy Settlement</span>
                      </>
                    )}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {/* Left Column: Settlement Inputs */}
                <div className="bg-[#0d0f17] border border-zinc-800/80 rounded-xl p-4 space-y-4">
                  {/* Gross Merch Sales */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <label className="font-mono text-[10.5px] uppercase tracking-wider text-zinc-400 font-bold">
                        Gross Merch Sales
                      </label>
                      <span className="font-mono font-bold text-white tabular-nums">
                        {fmtMoney(merchGross)}
                      </span>
                    </div>
                    <input
                      type="range"
                      min="0"
                      max="10000"
                      step="25"
                      value={Math.min(10000, merchGross)}
                      onChange={(e) => setMerchGross(Math.max(0, Number(e.target.value) || 0))}
                      className="w-full accent-emerald-400 cursor-pointer"
                    />
                    <div className="flex items-center gap-2 bg-[#090a0f] border border-zinc-800 rounded-lg px-2.5 py-1.5">
                      <span className="text-zinc-500 font-mono text-xs font-bold">{currencySymbol}</span>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={merchGross}
                        onChange={(e) => setMerchGross(Math.max(0, parseFloat(e.target.value) || 0))}
                        aria-label="Gross Merch Sales"
                        className="w-full bg-transparent text-white text-xs font-mono font-bold tabular-nums focus:outline-none"
                      />
                    </div>
                  </div>

                  {/* Card vs Cash % Mix Slider */}
                  <div className="space-y-1.5 pt-2 border-t border-zinc-800/60">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-mono text-[10.5px] uppercase tracking-wider text-zinc-400 font-bold flex items-center gap-1.5">
                        <CreditCard className="w-3.5 h-3.5 text-violet-400 shrink-0" />
                        <span>Card vs. Cash Mix</span>
                      </span>
                      <span className="font-mono text-[11px] font-bold text-violet-300 tabular-nums">
                        {merchResult.cardMixPct}% Card / {merchResult.cashMixPct}% Cash
                      </span>
                    </div>
                    <input
                      type="range"
                      min="0"
                      max="100"
                      step="1"
                      value={cardMixPct}
                      onChange={(e) => setCardMixPct(Math.max(0, Math.min(100, Number(e.target.value) || 0)))}
                      aria-label="Card vs Cash Mix Percentage"
                      className="w-full accent-violet-400 cursor-pointer"
                    />
                    <div className="flex justify-between text-[11px] font-mono text-zinc-400 tabular-nums">
                      <span>Card: {fmtMoney(merchResult.cardVolume)}</span>
                      <span>Cash: {fmtMoney(merchResult.cashVolume)}</span>
                    </div>
                  </div>

                  {/* Rate Inputs */}
                  <div className="grid grid-cols-3 gap-2.5 pt-2 border-t border-zinc-800/60">
                    <div className="space-y-1">
                      <label className="block font-mono text-[10px] uppercase tracking-wider text-zinc-400 font-bold">
                        Venue Cut %
                      </label>
                      <input
                        type="number"
                        min="0"
                        max="100"
                        step="0.5"
                        value={venueSplitPct}
                        onChange={(e) => setVenueSplitPct(Math.max(0, Math.min(100, parseFloat(e.target.value) || 0)))}
                        className="w-full bg-[#090a0f] border border-zinc-800 focus:border-violet-400/60 rounded-lg px-2.5 py-1.5 text-xs font-mono text-white tabular-nums focus:outline-none"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="block font-mono text-[10px] uppercase tracking-wider text-zinc-400 font-bold">
                        Tax / VAT %
                      </label>
                      <input
                        type="number"
                        min="0"
                        max="30"
                        step="0.25"
                        value={localTaxRate}
                        onChange={(e) => setLocalTaxRate(Math.max(0, parseFloat(e.target.value) || 0))}
                        className="w-full bg-[#090a0f] border border-zinc-800 focus:border-violet-400/60 rounded-lg px-2.5 py-1.5 text-xs font-mono text-white tabular-nums focus:outline-none"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="block font-mono text-[10px] uppercase tracking-wider text-zinc-400 font-bold">
                        CC Fee %
                      </label>
                      <input
                        type="number"
                        min="0"
                        max="15"
                        step="0.1"
                        value={cardProcessingPct}
                        onChange={(e) => setCardProcessingPct(Math.max(0, parseFloat(e.target.value) || 0))}
                        className="w-full bg-[#090a0f] border border-zinc-800 focus:border-violet-400/60 rounded-lg px-2.5 py-1.5 text-xs font-mono text-white tabular-nums focus:outline-none"
                      />
                    </div>
                  </div>

                  {/* Venue Cut Basis Toggle */}
                  <div className="space-y-1.5 pt-2 border-t border-zinc-800/60">
                    <span className="block font-mono text-[10px] uppercase tracking-wider text-zinc-400 font-bold">
                      Venue Cut Basis
                    </span>
                    <div className="grid grid-cols-2 gap-1.5 p-1 bg-[#090a0f] border border-zinc-800 rounded-lg">
                      <button
                        type="button"
                        onClick={() => setVenueCutBasis('net')}
                        className={`py-1.5 px-2.5 rounded-md font-mono text-[10.5px] font-bold uppercase tracking-wider transition-colors cursor-pointer whitespace-nowrap ${
                          venueCutBasis === 'net'
                            ? 'bg-violet-500/20 text-violet-200 border border-violet-500/40'
                            : 'text-zinc-400 hover:text-zinc-200 border border-transparent'
                        }`}
                      >
                        Net of Tax &amp; Fees
                      </button>
                      <button
                        type="button"
                        onClick={() => setVenueCutBasis('gross')}
                        className={`py-1.5 px-2.5 rounded-md font-mono text-[10.5px] font-bold uppercase tracking-wider transition-colors cursor-pointer whitespace-nowrap ${
                          venueCutBasis === 'gross'
                            ? 'bg-amber-500/20 text-amber-200 border border-amber-500/40'
                            : 'text-zinc-400 hover:text-zinc-200 border border-transparent'
                        }`}
                      >
                        Gross
                      </button>
                    </div>
                    <p className="text-[11px] text-zinc-400 leading-relaxed">
                      CC processing applies strictly to card volume ({fmtMoney(merchResult.cardVolume)}), leaving cash sales fee-free.
                    </p>
                  </div>
                </div>

                {/* Right Column: Settlement Sheet Breakdown */}
                <div className="bg-[#0d0f17] border border-zinc-800/80 rounded-xl p-4 flex flex-col justify-between">
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between pb-2.5 border-b border-zinc-800/80">
                      <span className="font-mono text-[11px] font-bold uppercase tracking-wider text-zinc-200">
                        Payout Breakdown ({activeCurrency})
                      </span>
                      <span className="font-mono text-[10.5px] text-zinc-400 tabular-nums">
                        {venueCutBasis === 'gross' ? 'Gross Split' : 'Net Split'}
                      </span>
                    </div>

                    <div className="space-y-2 text-xs">
                      <div className="flex justify-between text-zinc-300">
                        <span>Gross Merch Sales</span>
                        <span className="font-mono tabular-nums">{fmtMoney(merchGross)}</span>
                      </div>
                      <div className="flex justify-between text-zinc-400 text-[11px]">
                        <span>
                          Mix ({merchResult.cardMixPct}% Card / {merchResult.cashMixPct}% Cash)
                        </span>
                        <span className="font-mono tabular-nums">
                          {fmtMoney(merchResult.cardVolume)} / {fmtMoney(merchResult.cashVolume)}
                        </span>
                      </div>
                      <div className="flex justify-between text-zinc-400">
                        <span>Tax / VAT ({localTaxRate}% incl.)</span>
                        <span className="font-mono text-rose-400 tabular-nums">
                          -{fmtMoney(merchResult.taxAmount)}
                        </span>
                      </div>
                      <div className="flex justify-between text-zinc-400">
                        <span>
                          CC Processing ({cardProcessingPct}% on {fmtMoney(merchResult.cardVolume, { maximumFractionDigits: 0 })})
                        </span>
                        <span className="font-mono text-rose-400 tabular-nums">
                          -{fmtMoney(merchResult.creditCardDeduction)}
                        </span>
                      </div>
                      <div className="flex justify-between text-zinc-200 pt-2 border-t border-zinc-800/70">
                        <span className="font-medium">Adjusted Net Pool</span>
                        <span className="font-mono font-semibold tabular-nums">
                          {fmtMoney(merchResult.adjustedPool)}
                        </span>
                      </div>
                      <div className="flex justify-between text-zinc-400">
                        <span>
                          Venue Cut ({venueSplitPct}% of {venueCutBasis === 'gross' ? 'Gross' : 'Net'})
                        </span>
                        <span className="font-mono text-rose-400 tabular-nums">
                          -{fmtMoney(merchResult.venueShare)}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="mt-5 pt-3.5 border-t border-dashed border-zinc-800 space-y-1">
                    <div className="flex items-baseline justify-between">
                      <span className="font-semibold text-sm text-emerald-400">Artist Take-Home</span>
                      <span className="font-mono text-2xl font-bold text-emerald-400 tabular-nums select-all">
                        {fmtMoney(merchResult.artistPayoutShare)}
                      </span>
                    </div>
                    <div className="text-right font-mono text-[11px] text-zinc-400 tabular-nums">
                      Net retention: {merchResult.retentionPct}% of retail gross
                    </div>
                  </div>
                </div>
              </div>
            </motion.div>
          ) : (
            <motion.div
              key="emergency-tab"
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.16 }}
              className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-left"
            >
              {/* Left Column: Emergency Guides + 1-Tap GPS Copy */}
              <div className="bg-[#0d0f17] border border-zinc-800/80 rounded-xl p-4 space-y-3.5">
                <div className="flex items-center gap-2 text-rose-400 font-mono text-[11px] font-bold uppercase tracking-wider">
                  <ShieldAlert className="w-4 h-4 shrink-0" />
                  <span>Emergency Guides</span>
                </div>

                {/* Guide Selector Tabs */}
                <div className="flex flex-wrap gap-1.5">
                  {EMERGENCY_GUIDES.map((guide, idx) => {
                    const isSelected = activeGuideIdx === idx;
                    return (
                      <button
                        key={guide.id}
                        type="button"
                        onClick={() => setActiveGuideIdx(idx)}
                        className={`px-3 py-1.5 rounded-lg font-mono text-[10.5px] font-bold uppercase tracking-wider transition-colors cursor-pointer whitespace-nowrap border ${
                          isSelected
                            ? 'bg-rose-500/15 border-rose-500/50 text-rose-200'
                            : 'bg-[#090a0f] border-zinc-800 text-zinc-400 hover:text-zinc-200'
                        }`}
                      >
                        {guide.label}
                      </button>
                    );
                  })}
                </div>

                {/* Selected Guide Body */}
                <div className="bg-[#090a0f] border border-zinc-800/80 rounded-xl p-3.5 space-y-2.5">
                  <h4 className="font-mono text-xs font-bold uppercase tracking-wide text-zinc-100">
                    {currentGuide.title}
                  </h4>
                  <ol className="space-y-1.5 text-xs text-zinc-300 leading-relaxed list-decimal list-inside">
                    {currentGuide.steps.map((step, sIdx) => (
                      <li key={sIdx}>{step}</li>
                    ))}
                  </ol>

                  {currentGuide.id === 'breakdown' && (
                    <div className="pt-2 border-t border-zinc-800/70 flex flex-wrap items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={handleCopyGpsCoordinates}
                        disabled={gpsStatus === 'locating'}
                        className={`px-3 py-1.5 rounded-lg font-mono text-[10.5px] font-bold uppercase tracking-wider flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap border ${
                          gpsStatus === 'copied'
                            ? 'bg-emerald-500/20 border-emerald-400/60 text-emerald-200'
                            : 'bg-violet-500/15 hover:bg-violet-500/25 border-violet-500/40 text-violet-200'
                        }`}
                      >
                        {gpsStatus === 'locating' ? (
                          <>
                            <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                            <span>Locating GPS...</span>
                          </>
                        ) : gpsStatus === 'copied' ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                            <span>GPS Copied</span>
                          </>
                        ) : (
                          <>
                            <MapPin className="w-3.5 h-3.5 shrink-0" />
                            <span>Copy GPS Coordinates</span>
                          </>
                        )}
                      </button>

                      {lastCopiedCoords && (
                        <span className="font-mono text-[11px] text-emerald-400 tabular-nums">
                          {lastCopiedCoords}
                        </span>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {/* Right Column: Band-Scoped Real Emergency Contacts */}
              <div className="bg-[#0d0f17] border border-zinc-800/80 rounded-xl p-4 space-y-3.5 flex flex-col justify-between">
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[11px] font-bold uppercase tracking-wider text-rose-400">
                      Road Contacts
                    </span>
                    <span className="font-mono text-[10.5px] text-zinc-400 truncate">
                      {resolvedBandName}
                    </span>
                  </div>

                  {contacts.length > 0 ? (
                    <div className="max-h-52 overflow-y-auto space-y-2 pr-0.5 scrollbar-thin">
                      {contacts.map((contact) => {
                        const isConfirming = confirmDeleteId === contact.id;
                        const sanitizedTel = contact.phone.replace(/[^+\d]/g, '') || contact.phone;
                        return (
                          <div
                            key={contact.id}
                            className="bg-[#090a0f] border border-zinc-800/90 rounded-xl px-3 py-2.5 flex items-center justify-between gap-2.5"
                          >
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 text-[10.5px] font-mono text-zinc-400">
                                <span className="text-violet-300 font-bold uppercase tracking-wider">
                                  {contact.type}
                                </span>
                                <span aria-hidden="true">·</span>
                                <span className="tabular-nums text-zinc-300 truncate">
                                  {contact.phone}
                                </span>
                              </div>
                              <div className="text-xs font-semibold text-zinc-100 truncate mt-0.5">
                                {contact.name}
                              </div>
                            </div>

                            <div className="flex items-center gap-1.5 shrink-0">
                              <a
                                href={`tel:${sanitizedTel}`}
                                onClick={() =>
                                  triggerNotification(`Calling ${contact.name} (${contact.phone})`)
                                }
                                className="px-3 py-1 rounded-full bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-emerald-300 font-mono text-[10px] font-bold uppercase tracking-wider flex items-center gap-1 transition-colors whitespace-nowrap"
                              >
                                <PhoneCall className="w-3 h-3 shrink-0" />
                                <span>Call</span>
                              </a>

                              {isConfirming ? (
                                <div className="flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => handleConfirmDelete(contact.id)}
                                    className="px-2 py-1 rounded-md bg-rose-600 hover:bg-rose-500 text-white font-mono text-[10px] font-bold uppercase cursor-pointer whitespace-nowrap"
                                  >
                                    Confirm
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteId(null)}
                                    aria-label="Cancel delete"
                                    className="p-1 rounded-md bg-zinc-800 text-zinc-300 hover:text-white cursor-pointer"
                                  >
                                    <X className="w-3 h-3" />
                                  </button>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(contact.id)}
                                  aria-label={`Remove ${contact.name}`}
                                  className="p-1.5 rounded-lg text-zinc-500 hover:text-rose-400 hover:bg-rose-500/10 transition-colors cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="bg-[#090a0f] border border-dashed border-zinc-800 rounded-xl p-4 text-center space-y-1">
                      <p className="text-xs font-medium text-zinc-300">
                        No road emergency contacts saved for {resolvedBandName} yet.
                      </p>
                      <p className="text-[11px] text-zinc-400">
                        Tap a preset below to add your real roadside tow, van insurance, or tour manager number.
                      </p>
                    </div>
                  )}
                </div>

                {/* Preset Chips + Add Real Contact Form */}
                <form onSubmit={handleAddContact} className="space-y-2.5 pt-3 border-t border-zinc-800/70">
                  <div className="flex flex-wrap gap-1.5">
                    {EMERGENCY_PRESET_CHIPS.map((preset) => (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() => handleApplyPreset(preset)}
                        className="px-2.5 py-1 rounded-lg bg-[#090a0f] hover:bg-violet-500/15 border border-zinc-800 hover:border-violet-500/40 text-zinc-300 hover:text-violet-200 font-mono text-[10px] font-semibold transition-colors cursor-pointer whitespace-nowrap"
                      >
                        + {preset.label}
                      </button>
                    ))}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <input
                      type="text"
                      value={newContactName}
                      onChange={(e) => setNewContactName(e.target.value)}
                      placeholder="Name (e.g. Roadside Tow)"
                      className="w-full bg-[#090a0f] border border-zinc-800 focus:border-violet-400/60 text-white rounded-lg px-2.5 py-2 text-xs placeholder:text-zinc-500 focus:outline-none"
                    />
                    <input
                      ref={phoneInputRef}
                      type="tel"
                      value={newContactPhone}
                      onChange={(e) => setNewContactPhone(e.target.value)}
                      placeholder="Phone number"
                      className="w-full bg-[#090a0f] border border-zinc-800 focus:border-violet-400/60 text-white rounded-lg px-2.5 py-2 text-xs font-mono tabular-nums placeholder:text-zinc-500 focus:outline-none"
                    />
                  </div>

                  <div className="flex items-center gap-2">
                    <select
                      value={newContactType}
                      onChange={(e) => setNewContactType(e.target.value)}
                      aria-label="Contact Category"
                      className="grow bg-[#090a0f] border border-zinc-800 focus:border-violet-400/60 text-zinc-200 text-[11px] font-mono uppercase rounded-lg px-2.5 py-2 cursor-pointer focus:outline-none"
                    >
                      <option value="RIG TOWING">RIG TOWING</option>
                      <option value="INSURANCE">INSURANCE</option>
                      <option value="TOUR MANAGER">TOUR MANAGER</option>
                      <option value="VENUE ADVANCE">VENUE ADVANCE</option>
                      <option value="ROAD REPAIR">ROAD REPAIR</option>
                      <option value="BOOKING DIRECT">BOOKING DIRECT</option>
                    </select>
                    <button
                      type="submit"
                      className="px-3.5 py-2 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/50 text-rose-200 font-mono text-[10.5px] font-bold uppercase tracking-wider flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <Plus className="w-3.5 h-3.5 shrink-0" />
                      <span>Save Contact</span>
                    </button>
                  </div>
                </form>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
