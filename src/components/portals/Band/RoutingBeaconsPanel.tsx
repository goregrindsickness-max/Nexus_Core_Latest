import React, { useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  Radio,
  Mail,
  ChevronDown,
  ChevronUp,
  CheckCircle2,
  XCircle,
  Pause,
  Play,
  Trash2,
  ExternalLink,
  Plus,
  Send,
  Calendar,
  MapPin,
  Sparkles,
  History,
  AlertTriangle,
} from 'lucide-react';
import { Band, Offer } from '../../../types';
import {
  BandRoutingBeacon,
  buildCounterOfferUpdate,
  calculateOfferNetBreakdown,
  computeRoutingTelemetry,
  isBeaconExpired,
} from '../../../utils/routingOffersHelpers';
import {
  formatCurrency,
  formatDistanceWithUnit,
  getCurrencySymbol,
  useLocalePreferences,
} from '../../../utils/localePreferences';

interface RoutingBeaconsPanelProps {
  activeBand?: Band | null;
  activeBandName: string;
  beacons: BandRoutingBeacon[];
  offers: Offer[];
  beaconForm: {
    targetRegion: string;
    radius: string;
    startDate: string;
    endDate: string;
    contactLocal: string;
  };
  setBeaconForm: React.Dispatch<
    React.SetStateAction<{
      targetRegion: string;
      radius: string;
      startDate: string;
      endDate: string;
      contactLocal: string;
    }>
  >;
  onBroadcastBeacon: () => void | Promise<void>;
  onToggleBeaconStatus: (beaconId: string) => void | Promise<void>;
  onDeleteBeacon: (beaconId: string) => void | Promise<void>;
  onUpdateOffer?: (offer: Offer) => void;
  onViewVenueProfile: (offer: Offer) => void;
  triggerNotification: (msg: string) => void;
}

type OfferFilterKey = 'all' | 'pending' | 'renegotiating' | 'accepted';

export default function RoutingBeaconsPanel({
  activeBandName,
  beacons,
  offers,
  beaconForm,
  setBeaconForm,
  onBroadcastBeacon,
  onToggleBeaconStatus,
  onDeleteBeacon,
  onUpdateOffer,
  onViewVenueProfile,
  triggerNotification,
}: RoutingBeaconsPanelProps) {
  const { preferences: localePrefs } = useLocalePreferences();
  const isMetric = localePrefs.distanceUnit === 'km';
  const defaultCurrency = localePrefs.currency || 'USD';
  const radiusPresets = isMetric
    ? [
        { value: '25 MI', label: '40 KM' },
        { value: '50 MI', label: '80 KM' },
        { value: '100 MI', label: '160 KM' },
        { value: '250 MI', label: '400 KM' },
      ]
    : [
        { value: '25 MI', label: '25 MI' },
        { value: '50 MI', label: '50 MI' },
        { value: '100 MI', label: '100 MI' },
        { value: '250 MI', label: '250 MI' },
      ];

  const [isComposerOpen, setIsComposerOpen] = useState<boolean>(() => beacons.length === 0 && offers.length === 0);
  const [offerFilter, setOfferFilter] = useState<OfferFilterKey>('all');
  const [expandedOffers, setExpandedOffers] = useState<Record<string, boolean>>({});
  const [renegotiateOfferId, setRenegotiateOfferId] = useState<string | null>(null);
  const [counterGuarantee, setCounterGuarantee] = useState<string>('');
  const [counterBandSplit, setCounterBandSplit] = useState<string>('');
  const [counterNotes, setCounterNotes] = useState<string>('');
  const [reRequestPanel, setReRequestPanel] = useState<Record<string, boolean>>({});
  const [selectedAdvanceFlags, setSelectedAdvanceFlags] = useState<Record<string, string[]>>({});
  const [confirmCancelOfferId, setConfirmCancelOfferId] = useState<string | null>(null);
  const [confirmDeleteBeaconId, setConfirmDeleteBeaconId] = useState<string | null>(null);

  const telemetry = useMemo(() => computeRoutingTelemetry(beacons, offers), [beacons, offers]);

  const filterCounts = useMemo(
    () => ({
      all: offers.length,
      pending: offers.filter((o) => o.status === 'pending' || o.status === 'interested').length,
      renegotiating: offers.filter((o) => o.status === 'renegotiating').length,
      accepted: offers.filter((o) => o.status === 'accepted').length,
    }),
    [offers]
  );

  const visibleOffers = useMemo(() => {
    if (offerFilter === 'all') return offers;
    if (offerFilter === 'pending') {
      return offers.filter((o) => o.status === 'pending' || o.status === 'interested');
    }
    return offers.filter((o) => o.status === offerFilter);
  }, [offers, offerFilter]);

  const toggleExpandOffer = (offerId: string) => {
    setExpandedOffers((prev) => ({ ...prev, [offerId]: !prev[offerId] }));
  };

  const openRenegotiateDrawer = (offer: Offer) => {
    const offerCurrency = (offer as any)?.currency || defaultCurrency;
    const breakdown = calculateOfferNetBreakdown(offer, offerCurrency);
    setRenegotiateOfferId(offer.id);
    setCounterGuarantee(String(offer.guarantee_amount ?? 0));
    setCounterBandSplit(breakdown.bandSplitPct !== null ? String(breakdown.bandSplitPct) : '');
    setCounterNotes('');
  };

  const handleSubmitCounter = (offer: Offer) => {
    const offerCurrency = (offer as any)?.currency || defaultCurrency;
    const parsedGuarantee = parseFloat(counterGuarantee);
    if (!Number.isFinite(parsedGuarantee) || parsedGuarantee <= 0) {
      triggerNotification(`Enter a valid counter guarantee amount above ${formatCurrency(0, offerCurrency, { maximumFractionDigits: 0 })}.`);
      return;
    }
    const trimmedSplit = counterBandSplit.trim();
    const parsedSplit = trimmedSplit !== '' ? parseFloat(trimmedSplit) : null;
    if (parsedSplit !== null && (!Number.isFinite(parsedSplit) || parsedSplit < 0 || parsedSplit > 100)) {
      triggerNotification('Door split percentage must be between 0 and 100.');
      return;
    }

    const updated = buildCounterOfferUpdate(offer, {
      guaranteeAmount: parsedGuarantee,
      doorSplitBandPct: parsedSplit,
      notes: counterNotes,
      currency: offerCurrency,
    });
    onUpdateOffer?.(updated);
    setRenegotiateOfferId(null);
    setCounterGuarantee('');
    setCounterBandSplit('');
    setCounterNotes('');
    triggerNotification(`Counter-offer submitted to ${offer.promoter_name || 'promoter'}.`);
  };

  const toggleAdvanceFlag = (offerId: string, flag: string) => {
    setSelectedAdvanceFlags((prev) => {
      const current = prev[offerId] || [];
      const exists = current.includes(flag);
      return {
        ...prev,
        [offerId]: exists ? current.filter((item) => item !== flag) : [...current, flag],
      };
    });
  };

  return (
    <div className="space-y-5 p-4 sm:p-5 bg-[#07080d]">
      {/* Routing Pipeline HUD */}
      <div className="bg-[#0b0d14] border border-purple-500/25 rounded-2xl p-4 space-y-3.5 shadow-[0_0_24px_rgba(88,28,135,0.14)]">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="grid grid-cols-3 gap-2.5 flex-1">
            <div className="bg-[#080a10] border border-zinc-800/90 rounded-xl px-3 py-2.5 text-left">
              <span className="block text-[9.5px] font-mono uppercase tracking-wider text-zinc-400 truncate">
                Active Beacons
              </span>
              <span className="mt-1 block font-display text-lg sm:text-xl font-black text-cyan-300 tabular-nums">
                {telemetry.activeBeaconsCount}
              </span>
            </div>
            <div className="bg-[#080a10] border border-zinc-800/90 rounded-xl px-3 py-2.5 text-left">
              <span className="block text-[9.5px] font-mono uppercase tracking-wider text-zinc-400 truncate">
                Pending Offers
              </span>
              <span className="mt-1 block font-display text-lg sm:text-xl font-black text-purple-300 tabular-nums">
                {telemetry.pendingOffersCount}
              </span>
            </div>
            <div className="bg-[#080a10] border border-emerald-500/25 rounded-xl px-3 py-2.5 text-left">
              <span className="block text-[9.5px] font-mono uppercase tracking-wider text-zinc-400 truncate">
                Confirmed Guarantees
              </span>
              <span className="mt-1 block font-display text-lg sm:text-xl font-black text-emerald-300 tabular-nums">
                {formatCurrency(telemetry.confirmedGuaranteesTotal, defaultCurrency, { maximumFractionDigits: 0 })}
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setIsComposerOpen((prev) => !prev)}
            aria-expanded={isComposerOpen}
            className={`px-3.5 py-2.5 rounded-xl font-mono text-[11px] font-bold uppercase tracking-wider transition-all flex items-center justify-center gap-1.5 cursor-pointer shrink-0 whitespace-nowrap border ${
              isComposerOpen
                ? 'bg-purple-500/20 border-purple-400/60 text-purple-200'
                : 'bg-emerald-500/15 border-emerald-400/50 text-emerald-300 hover:bg-emerald-500/25'
            }`}
          >
            <Plus className={`w-3.5 h-3.5 transition-transform ${isComposerOpen ? 'rotate-45' : ''}`} />
            <span>Broadcast Open Dates</span>
          </button>
        </div>

        {/* Collapsible Broadcast Open Dates Drawer */}
        <AnimatePresence initial={false}>
          {isComposerOpen && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={{ duration: 0.18 }}
              className="overflow-hidden"
            >
              <div className="pt-3.5 mt-1 border-t border-zinc-800/80 space-y-4 text-left">
                <div className="flex items-start justify-between gap-3 bg-[#080a10] border border-cyan-500/20 rounded-xl px-3.5 py-2.5">
                  <div className="flex items-center gap-2 min-w-0">
                    <Radio className="w-4 h-4 text-cyan-400 shrink-0" />
                    <span className="text-[11px] font-mono text-zinc-300">
                      Broadcast open routing windows for{' '}
                      <strong className="text-white">{activeBandName || 'your band'}</strong> directly to regional talent buyers.
                    </span>
                  </div>
                </div>

                <div className="space-y-3.5 font-mono">
                  <div>
                    <label className="block text-[10px] uppercase text-cyan-300 mb-1.5 tracking-wider font-bold">
                      Target Location
                    </label>
                    <input
                      type="text"
                      value={beaconForm.targetRegion}
                      onChange={(e) => setBeaconForm((p) => ({ ...p, targetRegion: e.target.value }))}
                      placeholder="City, State/Province, or Region (e.g. Austin, TX)"
                      className="w-full bg-[#07080d] border border-zinc-800 rounded-xl px-3 py-2.5 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-cyan-400/60"
                    />
                  </div>

                  <div>
                    <label className="block text-[10px] uppercase text-cyan-300 mb-1.5 tracking-wider font-bold">
                      Search Radius
                    </label>
                    <div className="grid grid-cols-4 gap-2">
                      {radiusPresets.map((preset) => {
                        const isSelected = beaconForm.radius === preset.value || beaconForm.radius === preset.label;
                        return (
                          <button
                            key={preset.value}
                            type="button"
                            onClick={() => setBeaconForm((p) => ({ ...p, radius: preset.value }))}
                            className={`py-2 rounded-xl text-[10px] font-bold tracking-wider uppercase transition-all border cursor-pointer tabular-nums ${
                              isSelected
                                ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200 shadow-[0_0_12px_rgba(34,211,238,0.2)]'
                                : 'bg-[#07080d] border-zinc-800 text-zinc-400 hover:border-purple-400/40 hover:text-zinc-200'
                            }`}
                          >
                            {preset.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[10px] uppercase text-cyan-300 mb-1.5 tracking-wider font-bold">
                        Window Start
                      </label>
                      <input
                        type="date"
                        value={beaconForm.startDate}
                        onChange={(e) => setBeaconForm((p) => ({ ...p, startDate: e.target.value }))}
                        className="w-full bg-[#07080d] border border-zinc-800 rounded-xl px-3 py-2 text-xs focus:outline-none focus:border-cyan-400/60 text-zinc-200 min-h-[38px]"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] uppercase text-cyan-300 mb-1.5 tracking-wider font-bold">
                        Window End
                      </label>
                      <input
                        type="date"
                        value={beaconForm.endDate}
                        onChange={(e) => setBeaconForm((p) => ({ ...p, endDate: e.target.value }))}
                        className="w-full bg-[#07080d] border border-zinc-800 rounded-xl px-3 py-2 text-xs focus:outline-none focus:border-cyan-400/60 text-zinc-200 min-h-[38px]"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-[10px] uppercase text-cyan-300 mb-1.5 tracking-wider font-bold">
                      Direct Contact
                    </label>
                    <input
                      type="email"
                      value={beaconForm.contactLocal}
                      onChange={(e) => setBeaconForm((p) => ({ ...p, contactLocal: e.target.value }))}
                      placeholder="booking@yourband.com"
                      className="w-full bg-[#07080d] border border-zinc-800 rounded-xl px-3 py-2.5 text-xs focus:outline-none focus:border-cyan-400/60 text-white placeholder:text-zinc-500"
                    />
                  </div>
                </div>

                <button
                  type="button"
                  onClick={onBroadcastBeacon}
                  className="w-full bg-gradient-to-r from-purple-600/90 to-emerald-500/90 hover:from-purple-500 hover:to-emerald-400 text-white font-mono font-bold tracking-wider uppercase text-xs py-2.5 rounded-xl transition-all cursor-pointer flex items-center justify-center gap-2 shadow-[0_0_18px_rgba(168,85,247,0.22)]"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>Send Routing Beacon</span>
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Active Beacons Manager */}
      <div className="bg-[#0b0d14] border border-zinc-800/90 rounded-2xl p-4 space-y-3">
        <div className="flex items-center justify-between gap-2 border-b border-zinc-800/80 pb-2.5">
          <div className="flex items-center gap-2">
            <Radio className="w-4 h-4 text-cyan-400" />
            <h3 className="font-display font-bold text-xs sm:text-sm text-white uppercase tracking-wider">
              Active Beacons Manager
            </h3>
          </div>
          <span className="text-[10px] font-mono text-zinc-400 tabular-nums">
            {beacons.length} {beacons.length === 1 ? 'beacon' : 'beacons'}
          </span>
        </div>

        {beacons.length === 0 ? (
          <div className="rounded-xl border border-dashed border-zinc-800 bg-[#080a10] px-4 py-5 text-center space-y-1.5">
            <p className="text-xs font-mono text-zinc-300">
              No routing beacons published for {activeBandName || 'this band'} yet.
            </p>
            <p className="text-[11px] font-mono text-zinc-500">
              Open Broadcast Open Dates above to signal promoters along your tour corridor.
            </p>
          </div>
        ) : (
          <div className="space-y-2">
            {beacons.map((beacon) => {
              const expired = isBeaconExpired(beacon.end_date);
              const isPaused = beacon.is_active === false;
              const statusLabel = isPaused ? 'Paused' : expired ? 'Closed' : 'Active';
              const statusClasses = isPaused
                ? 'bg-amber-500/15 border-amber-400/40 text-amber-300'
                : expired
                  ? 'bg-zinc-800 border-zinc-700 text-zinc-400'
                  : 'bg-emerald-500/15 border-emerald-400/40 text-emerald-300';
              const isConfirmingDelete = confirmDeleteBeaconId === beacon.id;

              return (
                <div
                  key={beacon.id}
                  className={`rounded-xl border bg-[#080a10] px-3.5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors ${
                    isPaused || expired ? 'border-zinc-800/80 opacity-80' : 'border-cyan-500/25'
                  }`}
                >
                  <div className="min-w-0 text-left space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center gap-1.5 font-display font-bold text-xs sm:text-sm text-white">
                        <MapPin className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                        <span>{beacon.target_region}</span>
                      </span>
                      {beacon.radius_miles && (
                        <span className="px-2 py-0.5 rounded-md bg-purple-500/15 border border-purple-400/35 text-[10px] font-mono font-bold text-purple-200 uppercase tabular-nums">
                          {formatDistanceWithUnit(beacon.radius_miles, localePrefs.distanceUnit)}
                        </span>
                      )}
                      <span className={`px-2 py-0.5 rounded-md border text-[10px] font-mono font-bold uppercase ${statusClasses}`}>
                        {statusLabel}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-mono text-zinc-400 tabular-nums">
                      <span className="inline-flex items-center gap-1">
                        <Calendar className="w-3 h-3 text-zinc-500" />
                        {beacon.start_date} → {beacon.end_date}
                      </span>
                      {(beacon.contact_local || beacon.booking_email) && (
                        <span className="text-zinc-500 truncate max-w-[240px]">
                          {beacon.contact_local || beacon.booking_email}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {!expired && (
                      <button
                        type="button"
                        onClick={() => onToggleBeaconStatus(beacon.id)}
                        className={`px-2.5 py-1.5 rounded-lg border text-[10px] font-mono font-bold uppercase inline-flex items-center gap-1 cursor-pointer transition-colors whitespace-nowrap ${
                          isPaused
                            ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-300 hover:bg-emerald-500/25'
                            : 'bg-zinc-900 border-zinc-700 text-zinc-300 hover:border-amber-400/50 hover:text-amber-300'
                        }`}
                      >
                        {isPaused ? (
                          <>
                            <Play className="w-3 h-3" />
                            <span>Resume</span>
                          </>
                        ) : (
                          <>
                            <Pause className="w-3 h-3" />
                            <span>Pause</span>
                          </>
                        )}
                      </button>
                    )}

                    {isConfirmingDelete ? (
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setConfirmDeleteBeaconId(null);
                            onDeleteBeacon(beacon.id);
                          }}
                          className="px-2.5 py-1.5 rounded-lg bg-rose-500/20 border border-rose-400/50 text-rose-200 text-[10px] font-mono font-bold uppercase cursor-pointer hover:bg-rose-500/30"
                        >
                          Confirm
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteBeaconId(null)}
                          className="px-2 py-1.5 rounded-lg bg-zinc-900 border border-zinc-700 text-zinc-400 text-[10px] font-mono uppercase cursor-pointer hover:text-white"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteBeaconId(beacon.id)}
                        aria-label={`Delete beacon for ${beacon.target_region}`}
                        className="px-2.5 py-1.5 rounded-lg bg-zinc-900 border border-zinc-800 text-zinc-400 hover:border-rose-500/50 hover:text-rose-300 text-[10px] font-mono font-bold uppercase inline-flex items-center gap-1 cursor-pointer transition-colors whitespace-nowrap"
                      >
                        <Trash2 className="w-3 h-3" />
                        <span>Delete</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Incoming Promoter Offers Pipeline */}
      <div className="bg-[#0b0d14] border border-purple-500/25 rounded-2xl p-4 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-zinc-800/80 pb-3 text-left">
          <div className="flex items-center gap-2">
            <Mail className="w-4 h-4 text-purple-400" />
            <h3 className="font-display font-bold text-xs sm:text-sm text-white uppercase tracking-wider">
              Incoming Promoter Offers
            </h3>
          </div>
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0 hide-scrollbar">
            {(
              [
                { id: 'all', label: 'All', count: filterCounts.all },
                { id: 'pending', label: 'Pending', count: filterCounts.pending },
                { id: 'renegotiating', label: 'Countered', count: filterCounts.renegotiating },
                { id: 'accepted', label: 'Confirmed', count: filterCounts.accepted },
              ] as Array<{ id: OfferFilterKey; label: string; count: number }>
            ).map((tab) => {
              const isSelected = offerFilter === tab.id;
              return (
                <button
                  key={`offer-filter-${tab.id}`}
                  type="button"
                  onClick={() => setOfferFilter(tab.id)}
                  className={`px-2.5 py-1 rounded-lg text-[10px] font-mono font-bold tracking-wider uppercase transition-colors whitespace-nowrap inline-flex items-center gap-1.5 border cursor-pointer ${
                    isSelected
                      ? 'bg-purple-500/20 border-purple-400/60 text-purple-100'
                      : 'bg-[#080a10] border-zinc-800 text-zinc-400 hover:border-purple-500/40 hover:text-zinc-200'
                  }`}
                >
                  <span>{tab.label}</span>
                  <span
                    className={`px-1.5 py-0.2 rounded text-[9.5px] tabular-nums ${
                      isSelected ? 'bg-[#06070a] text-purple-200' : 'bg-zinc-900 text-zinc-500'
                    }`}
                  >
                    {tab.count}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {visibleOffers.length === 0 ? (
          <div className="rounded-xl border border-dashed border-zinc-800 bg-[#080a10] px-4 py-8 text-center space-y-2">
            <Sparkles className="w-5 h-5 text-purple-400/80 mx-auto" />
            <p className="text-xs font-mono font-bold text-zinc-200">
              {offers.length === 0
                ? `No incoming offers for ${activeBandName || 'this band'} yet`
                : 'No offers match this status filter'}
            </p>
            <p className="text-[11px] font-mono text-zinc-500 max-w-md mx-auto">
              {offers.length === 0
                ? 'Broadcast your open dates above or pitch venues directly in the Black Book Directory.'
                : 'Switch status filters above to view pending, countered, or confirmed deals.'}
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {visibleOffers.map((offer, idx) => {
              const isExpanded = expandedOffers[offer.id] ?? false;
              const isConfirmed = offer.status === 'accepted';
              const isDeclined = offer.status === 'declined';
              const isCountered = offer.status === 'renegotiating';
              const needsBandAction =
                offer.status === 'pending' ||
                offer.status === 'interested' ||
                (isCountered && offer.last_action_by === 'promoter');

              const offerCurrency = (offer as any)?.currency || defaultCurrency;
              const breakdown = calculateOfferNetBreakdown(offer, offerCurrency);
              const historyEntries = Array.isArray(offer.counter_history) ? offer.counter_history : [];

              let railClass = 'border-l-[3px] border-l-cyan-400';
              let badgeClass = 'bg-cyan-500/15 border-cyan-400/40 text-cyan-200';
              let badgeLabel = 'Pending';

              if (isConfirmed) {
                railClass = 'border-l-[3px] border-l-emerald-400';
                badgeClass = 'bg-emerald-500/15 border-emerald-400/40 text-emerald-300';
                badgeLabel = 'Confirmed';
              } else if (isCountered) {
                railClass = 'border-l-[3px] border-l-amber-400';
                badgeClass = 'bg-amber-500/15 border-amber-400/40 text-amber-300';
                badgeLabel = 'Countered';
              } else if (isDeclined) {
                railClass = 'border-l-[3px] border-l-rose-500';
                badgeClass = 'bg-rose-500/15 border-rose-400/40 text-rose-300';
                badgeLabel = 'Declined';
              }

              return (
                <div
                  key={`offer-card-${offer.id || idx}`}
                  className={`rounded-xl border border-zinc-800/90 bg-[#080a10] overflow-hidden transition-all ${railClass} ${
                    isDeclined ? 'opacity-65' : 'hover:border-zinc-700'
                  }`}
                >
                  {/* Summary Header */}
                  <div
                    onClick={() => toggleExpandOffer(offer.id)}
                    className="p-3.5 sm:p-4 cursor-pointer select-none space-y-3"
                  >
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="flex items-start gap-3 min-w-0 text-left">
                        <div className="px-2 py-1 rounded-lg bg-[#0d1018] border border-zinc-800 text-[10.5px] font-mono font-bold text-zinc-300 shrink-0 tabular-nums">
                          {offer.date || offer.show_date || 'TBD'}
                        </div>
                        <div className="min-w-0">
                          <h4 className="font-display text-sm sm:text-[15px] font-bold text-white truncate">
                            {offer.venue_name}
                          </h4>
                          <p className="text-[11px] font-mono text-zinc-400 mt-0.5 truncate">
                            {[offer.city, offer.state_province].filter(Boolean).join(', ') || 'Location TBD'} ·{' '}
                            <span className="text-zinc-300">{offer.promoter_name || 'Regional Promoter'}</span>
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center justify-between sm:justify-end gap-4 shrink-0 border-t border-zinc-800/60 sm:border-0 pt-2 sm:pt-0">
                        <div className="text-left sm:text-right">
                          <span className="block text-[9px] font-mono uppercase tracking-wider text-zinc-500">
                            Est. Net Payout
                          </span>
                          <span className="font-display text-sm font-black text-emerald-300 tabular-nums">
                            {formatCurrency(breakdown.estimatedNet, offerCurrency, { maximumFractionDigits: 0 })}
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className={`px-2 py-0.5 rounded-md border text-[10px] font-mono font-bold uppercase ${badgeClass}`}>
                            {badgeLabel}
                          </span>
                          <ChevronDown
                            className={`w-4 h-4 text-zinc-400 transition-transform duration-200 ${
                              isExpanded ? 'rotate-180' : ''
                            }`}
                          />
                        </div>
                      </div>
                    </div>

                    {/* Deal Terms Breakdown Strip */}
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2 border-t border-zinc-800/70 text-left font-mono">
                      <div className="bg-[#0b0d14] border border-zinc-800/70 rounded-lg px-2.5 py-1.5">
                        <span className="block text-[9px] uppercase text-zinc-500">Guarantee</span>
                        <span className="text-[11px] font-bold text-white tabular-nums">
                          {formatCurrency(breakdown.guarantee, offerCurrency, { maximumFractionDigits: 0 })}
                        </span>
                      </div>
                      <div className="bg-[#0b0d14] border border-zinc-800/70 rounded-lg px-2.5 py-1.5">
                        <span className="block text-[9px] uppercase text-zinc-500">Door Split</span>
                        <span className="text-[11px] font-bold text-cyan-300 tabular-nums">
                          {breakdown.doorSplitLabel}
                        </span>
                      </div>
                      <div className="bg-[#0b0d14] border border-zinc-800/70 rounded-lg px-2.5 py-1.5">
                        <span className="block text-[9px] uppercase text-zinc-500">Tax / Fees</span>
                        <span className="text-[11px] font-bold text-zinc-300 tabular-nums">
                          {breakdown.taxFeesLabel}
                        </span>
                      </div>
                      <div className="bg-[#0b0d14] border border-zinc-800/70 rounded-lg px-2.5 py-1.5">
                        <span className="block text-[9px] uppercase text-zinc-500">Merch Cut</span>
                        <span className="text-[11px] font-bold text-purple-300 tabular-nums">
                          {breakdown.merchCutLabel}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Expanded Drawer */}
                  {isExpanded && (
                    <div className="border-t border-zinc-800/80 bg-[#0b0d14] p-4 space-y-4 text-left">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`text-[10px] px-2 py-0.5 rounded-md font-mono font-bold uppercase border ${
                              offer.show_type === 'festival'
                                ? 'bg-cyan-500/15 border-cyan-400/40 text-cyan-200'
                                : 'bg-purple-500/15 border-purple-400/40 text-purple-200'
                            }`}
                          >
                            {offer.show_type === 'festival' ? 'Festival Slot' : 'Club / Venue Show'}
                          </span>
                          {breakdown.depositAmount > 0 && (
                            <span className="text-[10px] px-2 py-0.5 rounded-md font-mono font-bold uppercase border bg-emerald-500/10 border-emerald-500/30 text-emerald-300 tabular-nums">
                              Deposit: {formatCurrency(breakdown.depositAmount, offerCurrency, { maximumFractionDigits: 0 })}
                            </span>
                          )}
                        </div>

                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onViewVenueProfile(offer);
                          }}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-purple-500/15 hover:bg-purple-500/25 border border-purple-400/40 text-purple-200 font-mono font-bold text-[10px] uppercase tracking-wider cursor-pointer transition-colors"
                        >
                          <span>View Venue Profile</span>
                          <ExternalLink className="w-3 h-3" />
                        </button>
                      </div>

                      {offer.notes && (
                        <p className="text-xs font-mono bg-[#07080d] border border-zinc-800 rounded-xl p-3 text-zinc-300 leading-relaxed break-words">
                          "{offer.notes}"
                        </p>
                      )}

                      {isCountered && offer.renegotiation_notes && (
                        <div className="bg-amber-500/10 border border-amber-400/30 rounded-xl p-3 text-xs font-mono text-amber-200">
                          <span className="block text-[10px] font-bold uppercase tracking-wider text-amber-300 mb-1">
                            Active Counter Terms
                          </span>
                          "{offer.renegotiation_notes}"
                        </div>
                      )}

                      {/* Primary Decision Buttons */}
                      {!isConfirmed && !isDeclined && (
                        <div className="space-y-3">
                          {needsBandAction ? (
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onUpdateOffer?.({
                                    ...offer,
                                    status: 'accepted',
                                    last_action_by: 'band',
                                  });
                                }}
                                className="px-3 py-2 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/50 text-emerald-300 font-mono font-bold uppercase text-[11px] flex items-center justify-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                                <span>Accept & Book</span>
                              </button>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  if (renegotiateOfferId === offer.id) {
                                    setRenegotiateOfferId(null);
                                  } else {
                                    openRenegotiateDrawer(offer);
                                  }
                                }}
                                className="px-3 py-2 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-400/50 text-amber-300 font-mono font-bold uppercase text-[11px] flex items-center justify-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap"
                              >
                                <span>Re-negotiate</span>
                              </button>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onUpdateOffer?.({
                                    ...offer,
                                    status: 'declined',
                                    last_action_by: 'band',
                                  });
                                }}
                                className="px-3 py-2 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 border border-rose-400/40 text-rose-300 font-mono font-bold uppercase text-[11px] flex items-center justify-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap"
                              >
                                <XCircle className="w-3.5 h-3.5 shrink-0" />
                                <span>Decline</span>
                              </button>
                            </div>
                          ) : (
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-[#080a10] border border-purple-500/25 rounded-xl px-3.5 py-2.5">
                              <span className="text-[11px] font-mono text-purple-300">
                                Counter-proposal dispatched — awaiting promoter response.
                              </span>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  openRenegotiateDrawer(offer);
                                }}
                                className="text-[10px] font-mono font-bold uppercase text-amber-300 hover:text-amber-200 underline cursor-pointer self-start sm:self-auto"
                              >
                                Revise Counter
                              </button>
                            </div>
                          )}
                        </div>
                      )}

                      {/* Inline Re-negotiate Drawer */}
                      {renegotiateOfferId === offer.id && (
                        <div
                          onClick={(e) => e.stopPropagation()}
                          className="bg-[#07080d] border border-amber-400/40 rounded-xl p-4 space-y-3 font-mono"
                        >
                          <div className="flex items-center justify-between">
                            <span className="text-[11px] font-bold uppercase tracking-wider text-amber-300">
                              Counter-Offer Terms
                            </span>
                            <button
                              type="button"
                              onClick={() => setRenegotiateOfferId(null)}
                              className="text-zinc-500 hover:text-white text-[10px] uppercase cursor-pointer"
                            >
                              Close
                            </button>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div>
                              <label className="block text-[10px] text-zinc-400 uppercase mb-1">
                                Proposed Guarantee ({getCurrencySymbol(offerCurrency)})
                              </label>
                              <input
                                type="number"
                                min="0"
                                step="25"
                                value={counterGuarantee}
                                onChange={(e) => setCounterGuarantee(e.target.value)}
                                placeholder="e.g. 750"
                                className="w-full bg-[#0b0d14] border border-zinc-800 focus:border-amber-400/60 rounded-lg px-3 py-2 text-xs text-white font-bold tabular-nums focus:outline-none"
                              />
                            </div>
                            <div>
                              <label className="block text-[10px] text-zinc-400 uppercase mb-1">
                                Band Door Split (%)
                              </label>
                              <input
                                type="number"
                                min="0"
                                max="100"
                                value={counterBandSplit}
                                onChange={(e) => setCounterBandSplit(e.target.value)}
                                placeholder="e.g. 85 (optional)"
                                className="w-full bg-[#0b0d14] border border-zinc-800 focus:border-amber-400/60 rounded-lg px-3 py-2 text-xs text-white font-bold tabular-nums focus:outline-none"
                              />
                            </div>
                          </div>

                          <div>
                            <label className="block text-[10px] text-zinc-400 uppercase mb-1">
                              Counter-Note
                            </label>
                            <input
                              type="text"
                              value={counterNotes}
                              onChange={(e) => setCounterNotes(e.target.value)}
                              placeholder="Travel stipend, hospitality, backline, or door split terms..."
                              className="w-full bg-[#0b0d14] border border-zinc-800 focus:border-amber-400/60 rounded-lg px-3 py-2 text-xs text-zinc-200 focus:outline-none"
                            />
                          </div>

                          <div className="flex items-center justify-end gap-2 pt-1">
                            <button
                              type="button"
                              onClick={() => setRenegotiateOfferId(null)}
                              className="px-3 py-1.5 rounded-lg bg-zinc-900 border border-zinc-800 text-zinc-400 hover:text-white text-[10px] font-bold uppercase cursor-pointer"
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              onClick={() => handleSubmitCounter(offer)}
                              className="px-4 py-1.5 rounded-lg bg-amber-500/20 border border-amber-400/60 text-amber-200 hover:bg-amber-500/30 text-[10px] font-bold uppercase cursor-pointer"
                            >
                              Submit Counter
                            </button>
                          </div>
                        </div>
                      )}

                      {/* Confirmed Show Advance Controls */}
                      {isConfirmed && (
                        <div className="space-y-2.5 bg-[#080a10] border border-emerald-500/25 rounded-xl p-3.5">
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                triggerNotification(`Advance request dispatched to ${offer.promoter_name || 'promoter'}.`);
                              }}
                              className="px-3 py-2 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/45 text-emerald-300 font-mono font-bold uppercase text-[10px] tracking-wider cursor-pointer transition-colors"
                            >
                              Request Show Advance
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setReRequestPanel((p) => ({ ...p, [offer.id]: !p[offer.id] }));
                              }}
                              className="px-3 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-300 font-mono font-bold uppercase text-[10px] tracking-wider cursor-pointer transition-colors flex items-center justify-center gap-1"
                            >
                              <span>Flag Missing Specs</span>
                              {reRequestPanel[offer.id] ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                            </button>
                          </div>

                          {reRequestPanel[offer.id] && (
                            <div className="pt-2.5 border-t border-zinc-800 space-y-2.5" onClick={(e) => e.stopPropagation()}>
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[10px] font-mono">
                                {[
                                  'Wi-Fi details',
                                  'Parking & shore power',
                                  'Curfew & load-out times',
                                  'Green room access code',
                                ].map((flag) => {
                                  const checked = (selectedAdvanceFlags[offer.id] || []).includes(flag);
                                  return (
                                    <label
                                      key={flag}
                                      className="flex items-center gap-2 cursor-pointer text-zinc-300 hover:text-white"
                                    >
                                      <input
                                        type="checkbox"
                                        checked={checked}
                                        onChange={() => toggleAdvanceFlag(offer.id, flag)}
                                        className="accent-emerald-400 rounded bg-zinc-900 border-zinc-700"
                                      />
                                      <span>{flag}</span>
                                    </label>
                                  );
                                })}
                              </div>
                              <button
                                type="button"
                                onClick={() => {
                                  const flags = selectedAdvanceFlags[offer.id] || [];
                                  triggerNotification(
                                    flags.length > 0
                                      ? `Requested ${flags.join(', ')} from ${offer.promoter_name || 'promoter'}.`
                                      : `Requested updated venue specs from ${offer.promoter_name || 'promoter'}.`
                                  );
                                  setReRequestPanel((p) => ({ ...p, [offer.id]: false }));
                                }}
                                className="w-full py-2 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-400/40 text-amber-200 font-mono font-bold uppercase text-[10px] cursor-pointer"
                              >
                                Send Advance Specs Request
                              </button>
                            </div>
                          )}

                          {/* Inline Cancel Confirmed Show Confirmation (zero window.confirm) */}
                          {confirmCancelOfferId === offer.id ? (
                            <div
                              onClick={(e) => e.stopPropagation()}
                              className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-2 border-t border-rose-500/25"
                            >
                              <span className="text-[11px] font-mono text-rose-300 inline-flex items-center gap-1.5">
                                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                                Request cancellation for {offer.venue_name}?
                              </span>
                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setConfirmCancelOfferId(null);
                                    onUpdateOffer?.({ ...offer, status: 'declined', last_action_by: 'band' });
                                  }}
                                  className="px-3 py-1 rounded-lg bg-rose-500/25 border border-rose-400/60 text-rose-100 text-[10px] font-mono font-bold uppercase cursor-pointer hover:bg-rose-500/35"
                                >
                                  Confirm Cancel
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmCancelOfferId(null)}
                                  className="px-3 py-1 rounded-lg bg-zinc-900 border border-zinc-700 text-zinc-300 text-[10px] font-mono uppercase cursor-pointer"
                                >
                                  Keep Show
                                </button>
                              </div>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setConfirmCancelOfferId(offer.id);
                              }}
                              className="w-full py-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/30 text-rose-300 font-mono font-bold uppercase text-[10px] cursor-pointer transition-colors"
                            >
                              Cancel Confirmed Show
                            </button>
                          )}
                        </div>
                      )}

                      {/* Counter-Offer Timeline History */}
                      {historyEntries.length > 0 && (
                        <div className="bg-[#080a10] border border-zinc-800/80 rounded-xl p-3 space-y-2">
                          <div className="flex items-center gap-1.5 text-[10px] font-mono font-bold uppercase tracking-wider text-zinc-400">
                            <History className="w-3.5 h-3.5 text-purple-400" />
                            <span>Negotiation Timeline</span>
                          </div>
                          <div className="space-y-1.5">
                            {historyEntries.map((entry, hIdx) => (
                              <div
                                key={entry.id || `hist-${hIdx}`}
                                className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-[11px] font-mono bg-[#0b0d14] border border-zinc-800/70 rounded-lg px-2.5 py-1.5"
                              >
                                <div className="flex items-center gap-2 min-w-0">
                                  <span
                                    className={`px-1.5 py-0.5 rounded text-[9px] font-bold uppercase shrink-0 ${
                                      entry.actor === 'band'
                                        ? 'bg-purple-500/20 text-purple-200'
                                        : 'bg-cyan-500/20 text-cyan-200'
                                    }`}
                                  >
                                    {entry.actor === 'band' ? 'Band' : 'Promoter'}
                                  </span>
                                  <span className="text-zinc-300 truncate">{entry.notes}</span>
                                </div>
                                <span className="font-bold text-emerald-300 tabular-nums shrink-0">
                                  {formatCurrency(Number(entry.guarantee_amount || 0), offerCurrency, { maximumFractionDigits: 0 })}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
