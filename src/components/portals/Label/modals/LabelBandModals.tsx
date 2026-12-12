import React, { useState, useEffect } from 'react';
import { useLocalePreferences, formatCurrency, getCurrencySymbol } from '../../../../utils/localePreferences';
import { motion, AnimatePresence } from 'motion/react';
import { X, Search, CheckCircle2, Mail, Disc, Building2, Loader2, UserPlus, FolderKanban, DollarSign, FileAudio, Image as ImageIcon, Factory, MessageSquare, Layers } from 'lucide-react';
import {
  searchNexusBandsForLabel,
  NexusBandSearchResult,
  LabelRosterBand,
  RELEASE_PIPELINE_STAGES,
  sanitizeSlug,
} from '../../../../services/labelService';

export interface OnboardBandContractPayload {
  isMatchedNexusBand: boolean;
  bandId?: string;
  ownerUserId?: string;
  avatarUrl?: string;
  city?: string;
  state?: string;
  genre?: string;
  bandName: string;
  handle: string;
  contactEmail?: string;
  imprint: string;
  dealScope: 'Album / EP Deal' | 'Distribution & Pressing Only' | 'Single Release' | 'Legacy Catalog Reissue';
  cycleStatus: 'STUDIO / WRITING' | 'PRE-RELEASE' | 'TOURING' | 'OFF-CYCLE';
  physicalSplit: number;
  digitalSplit: number;
  advanceAmount: number;
}

export interface OnboardBandDraft {
  sourceDemoId?: string;
  isMatchedNexusBand?: boolean;
  bandId?: string;
  ownerUserId?: string;
  avatarUrl?: string;
  city?: string;
  state?: string;
  genre?: string;
  bandName?: string;
  handle?: string;
  contactEmail?: string;
}

interface OnboardBandModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSubmitContract: (payload: OnboardBandContractPayload) => Promise<void> | void;
  parentLabelName: string;
  subImprints?: string[];
  defaultPhysicalSplit?: number;
  initialDraft?: OnboardBandDraft | null;
}

const DEAL_SCOPES: OnboardBandContractPayload['dealScope'][] = [
  'Album / EP Deal',
  'Distribution & Pressing Only',
  'Single Release',
  'Legacy Catalog Reissue',
];

const CYCLE_STATUSES: OnboardBandContractPayload['cycleStatus'][] = [
  'STUDIO / WRITING',
  'PRE-RELEASE',
  'TOURING',
  'OFF-CYCLE',
];

export const LabelOnboardBandModal: React.FC<OnboardBandModalProps> = ({
  isOpen,
  onClose,
  onSubmitContract,
  parentLabelName,
  subImprints = [],
  defaultPhysicalSplit = 50,
  initialDraft = null,
}) => {
  const safeParentName = parentLabelName?.trim() || 'Record Label';

  // Band lookup vs off-platform manual toggle
  const [isManualMode, setIsManualMode] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<NexusBandSearchResult[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [selectedBand, setSelectedBand] = useState<NexusBandSearchResult | null>(null);

  // Manual off-platform inputs
  const [manualBandName, setManualBandName] = useState('');
  const [manualEmail, setManualEmail] = useState('');
  const [manualSlug, setManualSlug] = useState('');
  const [slugManuallyEdited, setSlugManuallyEdited] = useState(false);

  // Real label deal terms
  const [selectedImprintMode, setSelectedImprintMode] = useState<string>(safeParentName);
  const [customImprintName, setCustomImprintName] = useState('');
  const [dealScope, setDealScope] = useState<OnboardBandContractPayload['dealScope']>('Album / EP Deal');
  const [cycleStatus, setCycleStatus] = useState<OnboardBandContractPayload['cycleStatus']>('PRE-RELEASE');
  const [physicalSplit, setPhysicalSplit] = useState<number>(defaultPhysicalSplit);
  const [digitalSplit, setDigitalSplit] = useState<number>(70);
  const [advanceAmount, setAdvanceAmount] = useState<string>('0');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formError, setFormError] = useState('');

  // Reset or pre-fill form when opened (supports A&R demo conversion pre-fill)
  useEffect(() => {
    if (isOpen) {
      const hasMatchedBand = Boolean(initialDraft?.bandId && initialDraft?.bandName);
      const hasManualDraft = Boolean(!hasMatchedBand && initialDraft?.bandName);

      setIsManualMode(hasManualDraft);
      setSearchQuery('');
      setSearchResults([]);
      setSelectedBand(
        hasMatchedBand
          ? {
              id: initialDraft!.bandId!,
              band_name: initialDraft!.bandName!,
              custom_slug: initialDraft!.handle || sanitizeSlug(initialDraft!.bandName!),
              logo_url: initialDraft!.avatarUrl,
              city: initialDraft!.city,
              state_province: initialDraft!.state,
              genre: initialDraft!.genre,
              owner_user_id: initialDraft!.ownerUserId,
            }
          : null
      );
      setManualBandName(hasManualDraft ? initialDraft?.bandName || '' : '');
      setManualEmail(initialDraft?.contactEmail || '');
      setManualSlug(
        hasManualDraft
          ? initialDraft?.handle || sanitizeSlug(initialDraft?.bandName || '')
          : ''
      );
      setSlugManuallyEdited(false);
      setSelectedImprintMode(safeParentName);
      setCustomImprintName('');
      setDealScope('Album / EP Deal');
      setCycleStatus('PRE-RELEASE');
      setPhysicalSplit(defaultPhysicalSplit);
      setDigitalSplit(70);
      setAdvanceAmount('0');
      setFormError('');
      setIsSubmitting(false);
    }
  }, [isOpen, safeParentName, defaultPhysicalSplit, initialDraft]);

  // Debounced Nexus Core band autocomplete search
  useEffect(() => {
    if (!isOpen || isManualMode || selectedBand) return;
    const trimmed = searchQuery.trim();
    if (trimmed.length < 2) {
      setSearchResults([]);
      setIsSearching(false);
      return;
    }

    let cancelled = false;
    setIsSearching(true);
    const timer = setTimeout(async () => {
      try {
        const matches = await searchNexusBandsForLabel(trimmed);
        if (!cancelled) {
          setSearchResults(matches);
        }
      } finally {
        if (!cancelled) setIsSearching(false);
      }
    }, 260);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [searchQuery, isOpen, isManualMode, selectedBand]);

  const imprintOptions = Array.from(
    new Set([safeParentName, ...subImprints.map((s) => s.trim()).filter(Boolean)])
  );

  const resolvedImprint =
    selectedImprintMode === '__custom__'
      ? customImprintName.trim() || safeParentName
      : selectedImprintMode || safeParentName;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');

    if (!isManualMode) {
      if (!selectedBand) {
        setFormError('Search and select a Nexus Core band, or switch to manual off-platform entry.');
        return;
      }
    } else {
      if (!manualBandName.trim()) {
        setFormError('Enter the band name.');
        return;
      }
      if (!manualEmail.trim() || !manualEmail.includes('@')) {
        setFormError('Enter a valid primary contact email for the invite.');
        return;
      }
    }

    const cleanPhys = Math.max(0, Math.min(100, Number(physicalSplit) || 0));
    const cleanDig = Math.max(0, Math.min(100, Number(digitalSplit) || 0));
    const cleanAdvance = Math.max(0, Number(advanceAmount) || 0);

    const payload: OnboardBandContractPayload = isManualMode
      ? {
          isMatchedNexusBand: false,
          bandName: manualBandName.trim(),
          handle: sanitizeSlug(manualSlug || manualBandName),
          contactEmail: manualEmail.trim(),
          imprint: resolvedImprint,
          dealScope,
          cycleStatus,
          physicalSplit: cleanPhys,
          digitalSplit: cleanDig,
          advanceAmount: cleanAdvance,
        }
      : {
          isMatchedNexusBand: true,
          bandId: selectedBand!.id,
          ownerUserId: selectedBand!.owner_user_id,
          avatarUrl: selectedBand!.logo_url,
          city: selectedBand!.city,
          state: selectedBand!.state_province,
          genre: selectedBand!.genre,
          bandName: selectedBand!.band_name,
          handle: selectedBand!.custom_slug || sanitizeSlug(selectedBand!.band_name),
          imprint: resolvedImprint,
          dealScope,
          cycleStatus,
          physicalSplit: cleanPhys,
          digitalSplit: cleanDig,
          advanceAmount: cleanAdvance,
        };

    setIsSubmitting(true);
    try {
      await onSubmitContract(payload);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/85 backdrop-blur-sm overflow-y-auto"
        >
          <motion.div
            initial={{ scale: 0.96, opacity: 0, y: 10 }}
            animate={{ scale: 1, opacity: 1, y: 0 }}
            exit={{ scale: 0.96, opacity: 0, y: 10 }}
            className="bg-[#090b0e] border border-[#FF9900]/35 rounded-2xl w-full max-w-lg relative shadow-2xl overflow-hidden text-white my-auto max-h-[92vh] flex flex-col"
          >
            {/* Header */}
            <div className="px-5 py-4 border-b border-zinc-900 bg-black flex items-center justify-between gap-3 shrink-0">
              <div className="min-w-0">
                <h3 className="text-sm sm:text-base font-black tracking-widest text-[#FF9900] uppercase font-mono truncate">
                  // ONBOARD NEW BAND CONTRACT
                </h3>
                <p className="text-[10px] font-mono text-zinc-500 mt-0.5">
                  Send a roster contract offer or sign an off-platform artist
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="p-2 bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 rounded-lg text-zinc-400 hover:text-white transition cursor-pointer shrink-0"
                aria-label="Close modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="p-5 space-y-4 font-mono text-xs overflow-y-auto flex-1">
              {/* STEP 1: BAND SELECTION (LIVE SEARCH OR OFF-PLATFORM MANUAL) */}
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
                  <label className="text-[10px] text-zinc-400 uppercase font-bold tracking-wider">
                    {isManualMode ? 'Off-Platform Artist Details' : 'Search Nexus Core Band *'}
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setIsManualMode((prev) => !prev);
                      setFormError('');
                    }}
                    className="text-[10px] text-[#FF9900] hover:text-white underline underline-offset-2 cursor-pointer transition-colors text-left"
                  >
                    {isManualMode
                      ? '← Search Nexus Core instead'
                      : 'Not on Nexus Core? Add manually + invite'}
                  </button>
                </div>

                {!isManualMode ? (
                  selectedBand ? (
                    <div className="bg-black border border-[#FF9900]/50 rounded-xl p-3 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-11 h-11 rounded-lg bg-zinc-900 border border-zinc-800 overflow-hidden flex items-center justify-center shrink-0">
                          {selectedBand.logo_url ? (
                            <img
                              src={selectedBand.logo_url}
                              alt={selectedBand.band_name}
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <Disc className="w-5 h-5 text-[#FF9900]" />
                          )}
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="text-xs font-black text-white uppercase truncate">
                              {selectedBand.band_name}
                            </span>
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                          </div>
                          <div className="text-[10px] text-zinc-400 truncate">
                            @{selectedBand.custom_slug}
                            {(selectedBand.city || selectedBand.state_province) && (
                              <> · {[selectedBand.city, selectedBand.state_province].filter(Boolean).join(', ')}</>
                            )}
                            {selectedBand.genre && <> · {selectedBand.genre}</>}
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedBand(null);
                          setSearchQuery('');
                          setSearchResults([]);
                        }}
                        className="px-2.5 py-1.5 bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 rounded-lg text-[10px] text-zinc-300 hover:text-white uppercase cursor-pointer shrink-0 whitespace-nowrap"
                      >
                        Change
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      <div className="relative">
                        <Search className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          type="text"
                          value={searchQuery}
                          onChange={(e) => {
                            setSearchQuery(e.target.value);
                            if (formError) setFormError('');
                          }}
                          placeholder="Search by band name or @slug..."
                          className="w-full bg-black border border-zinc-800 rounded-xl pl-9 pr-9 py-2.5 text-xs text-white placeholder-zinc-600 focus:outline-none focus:border-[#FF9900]"
                        />
                        {isSearching && (
                          <Loader2 className="w-4 h-4 text-[#FF9900] animate-spin absolute right-3 top-1/2 -translate-y-1/2" />
                        )}
                      </div>

                      {searchQuery.trim().length >= 2 && !isSearching && (
                        <div className="bg-black border border-zinc-800 rounded-xl overflow-hidden max-h-52 overflow-y-auto divide-y divide-zinc-900">
                          {searchResults.length === 0 ? (
                            <div className="p-3.5 text-center space-y-2">
                              <div className="text-[11px] text-zinc-400">
                                No Nexus Core band matched "{searchQuery.trim()}".
                              </div>
                              <button
                                type="button"
                                onClick={() => {
                                  setIsManualMode(true);
                                  setManualBandName(searchQuery.trim());
                                  setManualSlug(sanitizeSlug(searchQuery.trim()));
                                }}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#FF9900]/15 hover:bg-[#FF9900]/25 border border-[#FF9900]/40 text-[#FF9900] text-[10px] font-bold uppercase cursor-pointer whitespace-nowrap"
                              >
                                <UserPlus className="w-3.5 h-3.5" /> Add "{searchQuery.trim()}" Manually + Invite
                              </button>
                            </div>
                          ) : (
                            searchResults.map((band) => {
                              const loc = [band.city, band.state_province].filter(Boolean).join(', ');
                              return (
                                <button
                                  key={band.id}
                                  type="button"
                                  onClick={() => {
                                    setSelectedBand(band);
                                    setFormError('');
                                  }}
                                  className="w-full p-2.5 flex items-center justify-between gap-3 hover:bg-zinc-900/70 transition-colors text-left cursor-pointer"
                                >
                                  <div className="flex items-center gap-2.5 min-w-0">
                                    <div className="w-9 h-9 rounded-lg bg-zinc-900 border border-zinc-800 overflow-hidden flex items-center justify-center shrink-0">
                                      {band.logo_url ? (
                                        <img
                                          src={band.logo_url}
                                          alt={band.band_name}
                                          referrerPolicy="no-referrer"
                                          className="w-full h-full object-cover"
                                        />
                                      ) : (
                                        <Disc className="w-4 h-4 text-[#FF9900]" />
                                      )}
                                    </div>
                                    <div className="min-w-0">
                                      <div className="text-xs font-black text-white uppercase truncate">
                                        {band.band_name}
                                      </div>
                                      <div className="text-[10px] text-zinc-500 truncate">
                                        @{band.custom_slug}
                                        {loc ? ` · ${loc}` : ''}
                                        {band.genre ? ` · ${band.genre}` : ''}
                                      </div>
                                    </div>
                                  </div>
                                  <span className="text-[9.5px] font-black uppercase text-[#FF9900] px-2 py-1 rounded bg-[#FF9900]/10 border border-[#FF9900]/30 shrink-0 whitespace-nowrap">
                                    SELECT
                                  </span>
                                </button>
                              );
                            })
                          )}
                        </div>
                      )}
                    </div>
                  )
                ) : (
                  <div className="bg-black border border-zinc-800 rounded-xl p-3.5 space-y-3">
                    <div>
                      <label className="block text-[10px] text-zinc-400 uppercase mb-1">Band Name *</label>
                      <input
                        type="text"
                        required
                        placeholder="e.g. Disgorge"
                        value={manualBandName}
                        onChange={(e) => {
                          const v = e.target.value;
                          setManualBandName(v);
                          if (!slugManuallyEdited) {
                            setManualSlug(sanitizeSlug(v));
                          }
                        }}
                        className="w-full bg-[#090b0e] border border-zinc-800 rounded-lg px-3 py-2 text-white focus:outline-none focus:border-[#FF9900]"
                      />
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[10px] text-zinc-400 uppercase mb-1">
                          Primary Contact Email *
                        </label>
                        <div className="relative">
                          <Mail className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                          <input
                            type="email"
                            required
                            placeholder="band@domain.com"
                            value={manualEmail}
                            onChange={(e) => setManualEmail(e.target.value)}
                            className="w-full bg-[#090b0e] border border-zinc-800 rounded-lg pl-8 pr-2.5 py-2 text-white focus:outline-none focus:border-[#FF9900]"
                          />
                        </div>
                      </div>
                      <div>
                        <label className="block text-[10px] text-zinc-400 uppercase mb-1">Auto URL Slug</label>
                        <input
                          type="text"
                          placeholder="auto-generated"
                          value={manualSlug}
                          onChange={(e) => {
                            setSlugManuallyEdited(true);
                            setManualSlug(sanitizeSlug(e.target.value));
                          }}
                          className="w-full bg-[#090b0e] border border-zinc-800 rounded-lg px-3 py-2 text-zinc-300 focus:outline-none focus:border-[#FF9900]"
                        />
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* STEP 2: REAL DEAL TERMS */}
              <div className="pt-2 border-t border-zinc-900 space-y-3">
                <div className="flex items-center gap-1.5 text-[10px] font-black uppercase tracking-widest text-[#FF9900]">
                  <Building2 className="w-3.5 h-3.5" />
                  <span>Deal Terms &amp; Royalty Splits</span>
                </div>

                {/* Imprint / Division */}
                <div className="space-y-2">
                  <label className="block text-[10px] text-zinc-400 uppercase">Imprint / Division</label>
                  <select
                    value={selectedImprintMode}
                    onChange={(e) => setSelectedImprintMode(e.target.value)}
                    className="w-full bg-black border border-zinc-800 rounded-lg px-3 py-2 text-white focus:outline-none focus:border-[#FF9900] cursor-pointer"
                  >
                    {imprintOptions.map((imp) => (
                      <option key={imp} value={imp}>
                        {imp === safeParentName ? `${imp} (Parent Label)` : imp}
                      </option>
                    ))}
                    <option value="__custom__">+ Custom Sub-Imprint...</option>
                  </select>
                  {selectedImprintMode === '__custom__' && (
                    <input
                      type="text"
                      placeholder="e.g. United Guttural Records / Unmatched Brutality Records"
                      value={customImprintName}
                      onChange={(e) => setCustomImprintName(e.target.value)}
                      className="w-full bg-black border border-[#FF9900]/40 rounded-lg px-3 py-2 text-white focus:outline-none focus:border-[#FF9900]"
                    />
                  )}
                </div>

                {/* Deal Scope & Cycle Status */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[10px] text-zinc-400 uppercase mb-1">Deal Scope</label>
                    <select
                      value={dealScope}
                      onChange={(e) => setDealScope(e.target.value as OnboardBandContractPayload['dealScope'])}
                      className="w-full bg-black border border-zinc-800 rounded-lg px-3 py-2 text-white focus:outline-none focus:border-[#FF9900] cursor-pointer"
                    >
                      {DEAL_SCOPES.map((scope) => (
                        <option key={scope} value={scope}>
                          {scope}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[10px] text-zinc-400 uppercase mb-1">Cycle Status</label>
                    <select
                      value={cycleStatus}
                      onChange={(e) => setCycleStatus(e.target.value as OnboardBandContractPayload['cycleStatus'])}
                      className="w-full bg-black border border-zinc-800 rounded-lg px-3 py-2 text-white focus:outline-none focus:border-[#FF9900] cursor-pointer"
                    >
                      {CYCLE_STATUSES.map((st) => (
                        <option key={st} value={st}>
                          {st}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Physical Split & Digital Split */}
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-[10px] text-zinc-400 uppercase">Physical Split (%)</label>
                      <span className="text-[9.5px] text-zinc-500 tabular-nums">
                        Label {Math.max(0, 100 - physicalSplit)}%
                      </span>
                    </div>
                    <input
                      type="number"
                      min="0"
                      max="100"
                      value={physicalSplit}
                      onChange={(e) => setPhysicalSplit(Number(e.target.value))}
                      className="w-full bg-black border border-[#FF9900]/30 rounded-lg px-3 py-2 text-white tabular-nums focus:outline-none focus:border-[#FF9900]"
                    />
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-[10px] text-zinc-400 uppercase">Digital Split (%)</label>
                      <span className="text-[9.5px] text-zinc-500 tabular-nums">
                        Label {Math.max(0, 100 - digitalSplit)}%
                      </span>
                    </div>
                    <input
                      type="number"
                      min="0"
                      max="100"
                      value={digitalSplit}
                      onChange={(e) => setDigitalSplit(Number(e.target.value))}
                      className="w-full bg-black border border-zinc-800 rounded-lg px-3 py-2 text-white tabular-nums focus:outline-none focus:border-[#FF9900]"
                    />
                  </div>
                </div>

                {/* Recording / Pressing Advance ($) */}
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-[10px] text-zinc-400 uppercase">
                      Recording / Pressing Advance ($)
                    </label>
                    <span className="text-[9px] text-zinc-500">Optional · Syncs to Finance</span>
                  </div>
                  <input
                    type="number"
                    min="0"
                    step="50"
                    placeholder="0"
                    value={advanceAmount}
                    onChange={(e) => setAdvanceAmount(e.target.value)}
                    className="w-full bg-black border border-zinc-800 rounded-lg px-3 py-2 text-white tabular-nums focus:outline-none focus:border-[#FF9900]"
                  />
                </div>
              </div>

              {formError && (
                <div className="p-2.5 rounded-lg bg-rose-950/40 border border-rose-500/40 text-rose-300 text-[11px]">
                  {formError}
                </div>
              )}

              <button
                type="submit"
                disabled={isSubmitting}
                className="w-full mt-2 bg-[#FF9900] hover:bg-[#ffaa22] disabled:opacity-60 text-black font-black uppercase tracking-wider py-3 px-4 rounded-xl transition cursor-pointer whitespace-nowrap"
              >
                {isSubmitting
                  ? 'SUBMITTING CONTRACT...'
                  : isManualMode
                  ? 'ONBOARD BAND & SEND INVITE'
                  : 'SEND ROSTER OFFER / ONBOARD BAND'}
              </button>
            </form>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};

interface PingBandModalProps {
  activePingBand: any;
  onClose: () => void;
  onSubmit: (e: React.FormEvent) => void;
  pingMessage: string;
  setPingMessage: (val: string) => void;
}

export const LabelPingBandModal: React.FC<PingBandModalProps> = ({
  activePingBand,
  onClose,
  onSubmit,
  pingMessage,
  setPingMessage
}) => {
  return (
    <AnimatePresence>
      {activePingBand && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm"
        >
          <motion.div
            initial={{ scale: 0.95, opacity: 0, y: 10 }}
            animate={{ scale: 1, opacity: 1, y: 0 }}
            exit={{ scale: 0.95, opacity: 0, y: 10 }}
            className="bg-[#0e1015] border border-zinc-850 rounded-3xl p-6 w-full max-w-sm relative shadow-2xl text-white"
          >
            <button
              onClick={onClose}
              className="absolute top-4 right-4 p-2 bg-zinc-900/80 hover:bg-zinc-800 rounded-full text-zinc-400 hover:text-white transition cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>

            <h3 className="text-base font-black tracking-widest text-[#FF9900] uppercase mb-4">
              // PING BAND: {activePingBand.name}
            </h3>

            <form onSubmit={onSubmit} className="space-y-4 font-mono text-xs">
              <p className="text-zinc-400 leading-relaxed">
                Broadcast an encrypted notification and operational command to the band's mobile portal.
              </p>

              <div>
                <label className="block text-zinc-400 uppercase mb-1">Message Directive</label>
                <textarea
                  rows={3}
                  required
                  placeholder="e.g. Load-in delayed by 45 minutes. Guard the physical road stock."
                  value={pingMessage}
                  onChange={e => setPingMessage(e.target.value)}
                  className="w-full bg-[#05080c] border border-zinc-850 rounded-lg p-2.5 text-white focus:outline-none focus:border-[#FF9900] resize-none"
                />
              </div>

              <button
                type="submit"
                className="w-full mt-2 bg-[#FF9900] hover:bg-[#ffaa22] text-black font-black uppercase tracking-wider py-2.5 rounded-xl transition cursor-pointer"
              >
                BROADCAST SIGNAL
              </button>
            </form>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};

interface ShipRoadStockModalProps {
  activeShipRoadStockBand: any;
  onClose: () => void;
  onSubmit: (e: React.FormEvent) => void;
  shipRoadStockType: string;
  setShipRoadStockType: (val: string) => void;
  shipRoadStockQty: number;
  setShipRoadStockQty: (val: number) => void;
}

export const LabelShipRoadStockModal: React.FC<ShipRoadStockModalProps> = ({
  activeShipRoadStockBand,
  onClose,
  onSubmit,
  shipRoadStockType,
  setShipRoadStockType,
  shipRoadStockQty,
  setShipRoadStockQty
}) => {
  return (
    <AnimatePresence>
      {activeShipRoadStockBand && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm"
        >
          <motion.div
            initial={{ scale: 0.95, opacity: 0, y: 10 }}
            animate={{ scale: 1, opacity: 1, y: 0 }}
            exit={{ scale: 0.95, opacity: 0, y: 10 }}
            className="bg-[#0e1015] border border-zinc-850 rounded-3xl p-6 w-full max-w-sm relative shadow-2xl text-white"
          >
            <button
              onClick={onClose}
              className="absolute top-4 right-4 p-2 bg-zinc-900/80 hover:bg-zinc-800 rounded-full text-zinc-400 hover:text-white transition cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>

            <h3 className="text-base font-black tracking-widest text-[#00ffcc] uppercase mb-4">
              // EXPEDITE ROAD STOCK
            </h3>

            <form onSubmit={onSubmit} className="space-y-4 font-mono text-xs">
              <p className="text-zinc-400 leading-relaxed">
                Ship physical catalog items to <strong className="text-white">{activeShipRoadStockBand.name}</strong>'s touring transit vehicle.
              </p>

              <div>
                <label className="block text-zinc-400 uppercase mb-1">Format Type</label>
                <select
                  value={shipRoadStockType}
                  onChange={e => setShipRoadStockType(e.target.value)}
                  className="w-full bg-[#05080c] border border-zinc-850 rounded-lg px-3 py-2 text-white focus:outline-none focus:border-[#00ffcc]"
                >
                  <option value="vinyl">VINYL LP</option>
                  <option value="cd">DIGIPAK CD</option>
                  <option value="cassette">LIMITED CASSETTE</option>
                </select>
              </div>

              <div>
                <label className="block text-zinc-400 uppercase mb-1">Shipment Quantity (Units)</label>
                <input
                  type="number"
                  required
                  min="1"
                  max="250"
                  value={shipRoadStockQty}
                  onChange={e => setShipRoadStockQty(Number(e.target.value))}
                  className="w-full bg-[#05080c] border border-zinc-850 rounded-lg px-3 py-2 text-white focus:outline-none focus:border-[#00ffcc]"
                />
              </div>

              <button
                type="submit"
                className="w-full mt-2 bg-[#00ffcc] hover:bg-[#12e0b5] text-black font-black uppercase tracking-wider py-2.5 rounded-xl transition cursor-pointer"
              >
                DISPATCH ROAD EXPEDITION
              </button>
            </form>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};

interface ReAuditSplitModalProps {
  activeReAuditBand: any;
  onClose: () => void;
  onSubmit: (e: React.FormEvent) => void;
  newPhysicalSplit: number;
  setNewPhysicalSplit: (val: number) => void;
  newDigitalSplit: number;
  setNewDigitalSplit: (val: number) => void;
}

export const LabelReAuditSplitModal: React.FC<ReAuditSplitModalProps> = ({
  activeReAuditBand,
  onClose,
  onSubmit,
  newPhysicalSplit,
  setNewPhysicalSplit,
  newDigitalSplit,
  setNewDigitalSplit
}) => {
  return (
    <AnimatePresence>
      {activeReAuditBand && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm"
        >
          <motion.div
            initial={{ scale: 0.95, opacity: 0, y: 10 }}
            animate={{ scale: 1, opacity: 1, y: 0 }}
            exit={{ scale: 0.95, opacity: 0, y: 10 }}
            className="bg-[#0e1015] border border-zinc-850 rounded-3xl p-6 w-full max-w-sm relative shadow-2xl text-white"
          >
            <button
              onClick={onClose}
              className="absolute top-4 right-4 p-2 bg-zinc-900/80 hover:bg-zinc-800 rounded-full text-zinc-400 hover:text-white transition cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>

            <h3 className="text-base font-black tracking-widest text-[#a855f7] uppercase mb-4">
              // RE-AUDIT SPLIT PERCENT
            </h3>

            <form onSubmit={onSubmit} className="space-y-4 font-mono text-xs">
              <p className="text-zinc-400 leading-relaxed">
                Calibrate contract revenue sharing parameters for <strong className="text-white">{activeReAuditBand.name}</strong>.
              </p>

              <div>
                <label className="block text-zinc-400 uppercase mb-1">Physical Split Percentage (%)</label>
                <div className="flex items-center gap-3">
                  <input
                    type="range"
                    min="0"
                    max="100"
                    value={newPhysicalSplit}
                    onChange={e => setNewPhysicalSplit(Number(e.target.value))}
                    className="flex-1 accent-[#a855f7]"
                  />
                  <span className="text-white font-bold w-12 text-right">{newPhysicalSplit}%</span>
                </div>
                <div className="text-[10px] text-zinc-500 mt-1">Artist Split: {newPhysicalSplit}%. Label Split: {100 - newPhysicalSplit}%.</div>
              </div>

              <div>
                <label className="block text-zinc-400 uppercase mb-1">Digital Split Percentage (%)</label>
                <div className="flex items-center gap-3">
                  <input
                    type="range"
                    min="0"
                    max="100"
                    value={newDigitalSplit}
                    onChange={e => setNewDigitalSplit(Number(e.target.value))}
                    className="flex-1 accent-[#a855f7]"
                  />
                  <span className="text-white font-bold w-12 text-right">{newDigitalSplit}%</span>
                </div>
                <div className="text-[10px] text-zinc-500 mt-1">Artist Split: {newDigitalSplit}%. Label Split: {100 - newDigitalSplit}%. (Direct-To-Fan)</div>
              </div>

              <button
                type="submit"
                className="w-full mt-2 bg-[#a855f7] hover:bg-[#9333ea] text-white font-black uppercase tracking-wider py-2.5 rounded-xl transition cursor-pointer"
              >
                CALIBRATE CONTRACT MATRIX
              </button>
            </form>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};

interface WarehouseRestockModalProps {
  activeRestockBand: any;
  onClose: () => void;
  onSubmit: (e: React.FormEvent) => void;
  selectedRestockItemId: string;
  setSelectedRestockItemId: (val: string) => void;
  selectedRestockFormat: string;
  setSelectedRestockFormat: (val: string) => void;
  restockQty: number;
  setRestockQty: (val: number) => void;
  catalogReleases: any;
  catalogApparel: any;
}

export const LabelWarehouseRestockModal: React.FC<WarehouseRestockModalProps> = ({
  activeRestockBand,
  onClose,
  onSubmit,
  selectedRestockItemId,
  setSelectedRestockItemId,
  selectedRestockFormat,
  setSelectedRestockFormat,
  restockQty,
  setRestockQty,
  catalogReleases,
  catalogApparel
}) => {
  return (
    <AnimatePresence>
      {activeRestockBand && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm"
        >
          <motion.div
            initial={{ scale: 0.95, opacity: 0, y: 10 }}
            animate={{ scale: 1, opacity: 1, y: 0 }}
            exit={{ scale: 0.95, opacity: 0, y: 10 }}
            className="bg-[#0e1015] border border-zinc-850 rounded-3xl p-6 w-full max-w-md relative shadow-2xl text-white"
          >
            <button
              onClick={onClose}
              className="absolute top-4 right-4 p-2 bg-zinc-900/80 hover:bg-zinc-800 rounded-full text-zinc-400 hover:text-white transition cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>

            <h3 className="text-base font-black tracking-widest text-[#FF9900] uppercase mb-4">
              // SHIP WAREHOUSE RESTOCK
            </h3>

            <form onSubmit={onSubmit} className="space-y-4 font-mono text-xs">
              <p className="text-zinc-400 leading-relaxed">
                Transfer central record label warehouse stock directly to <strong className="text-white">{activeRestockBand.name}</strong>'s touring van.
              </p>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-zinc-400 uppercase mb-1">Select Catalog Item</label>
                  <select
                    value={selectedRestockItemId}
                    onChange={e => {
                      const val = e.target.value;
                      setSelectedRestockItemId(val);
                      const isApparel = (catalogApparel[activeRestockBand.id] || []).some((a: any) => a.id === val);
                      if (isApparel) {
                        setSelectedRestockFormat('apparel');
                      } else {
                        setSelectedRestockFormat('vinyl');
                      }
                    }}
                    className="w-full bg-[#05080c] border border-zinc-850 rounded-lg px-3 py-2 text-white focus:outline-none focus:border-[#FF9900]"
                  >
                    <optgroup label="RELEASES">
                      {(catalogReleases[activeRestockBand.id] || []).map((r: any, rIdx) => (
                        <option key={`${r.id}-${rIdx}`} value={r.id}>{r.title} ({r.catalogId})</option>
                      ))}
                    </optgroup>
                    <optgroup label="APPAREL">
                      {(catalogApparel[activeRestockBand.id] || []).map((a: any, aIdx) => (
                        <option key={`${a.id}-${aIdx}`} value={a.id}>{a.title}</option>
                      ))}
                    </optgroup>
                  </select>
                </div>

                {selectedRestockFormat !== 'apparel' && (
                  <div>
                    <label className="block text-zinc-400 uppercase mb-1">Format</label>
                    <select
                      value={selectedRestockFormat}
                      onChange={e => setSelectedRestockFormat(e.target.value)}
                      className="w-full bg-[#05080c] border border-zinc-850 rounded-lg px-3 py-2 text-white focus:outline-none focus:border-[#FF9900]"
                    >
                      <option value="vinyl">VINYL LP</option>
                      <option value="cd">DIGIPAK CD</option>
                      <option value="cassette">CASSETTE</option>
                    </select>
                  </div>
                )}
              </div>

              {/* Display Current Warehouse Quantity */}
              <div className="bg-[#05080c] p-3 rounded-lg border border-zinc-850">
                <span className="text-zinc-500 uppercase">Available Label Warehouse Quantity: </span>
                <span className="text-[#00ffcc] font-black">
                  {(() => {
                    if (selectedRestockFormat === 'apparel') {
                      const item = (catalogApparel[activeRestockBand.id] || []).find((a: any) => a.id === selectedRestockItemId);
                      return item ? `${item.warehouse_qty || 0} units` : '0 units';
                    } else {
                      const item = (catalogReleases[activeRestockBand.id] || []).find((r: any) => r.id === selectedRestockItemId);
                      const fmt = selectedRestockFormat as 'vinyl' | 'cd' | 'cassette';
                      const safeFormats = item?.formats || { vinyl: { warehouse_qty: 0 }, cd: { warehouse_qty: 0 }, cassette: { warehouse_qty: 0 } };
                      return item ? `${safeFormats[fmt]?.warehouse_qty || 0} units` : '0 units';
                    }
                  })()}
                </span>
              </div>

              <div>
                <label className="block text-zinc-400 uppercase mb-1">Restock Quantity (Units)</label>
                <input
                  type="number"
                  required
                  min="1"
                  max="200"
                  value={restockQty}
                  onChange={e => setRestockQty(Number(e.target.value))}
                  className="w-full bg-[#05080c] border border-zinc-850 rounded-lg px-3 py-2 text-white focus:outline-none focus:border-[#FF9900]"
                />
              </div>

              <button
                type="submit"
                className="w-full mt-2 bg-[#FF9900] hover:bg-[#ffaa22] text-black font-black uppercase tracking-wider py-2.5 rounded-xl transition cursor-pointer"
              >
                EXECUTE WAREHOUSE TRANSFER
              </button>
            </form>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};

interface BandAssetVaultModalProps {
  band: LabelRosterBand | null;
  parentLabelName: string;
  subImprints?: string[];
  initialTab?: 'deal' | 'vault';
  onClose: () => void;
  onSave: (updatedBand: LabelRosterBand) => Promise<void> | void;
  onOpenCatalog?: (band: LabelRosterBand) => void;
  onOpenThread?: (band: LabelRosterBand) => void;
}

export const LabelBandAssetVaultModal: React.FC<BandAssetVaultModalProps> = ({
  band,
  parentLabelName,
  subImprints = [],
  initialTab = 'deal',
  onClose,
  onSave,
  onOpenCatalog,
  onOpenThread,
}) => {
  const localePrefs = useLocalePreferences();
  const currencySymbol = getCurrencySymbol(localePrefs.currency);
  const safeParentName = parentLabelName?.trim() || 'Record Label';
  const [drawerTab, setDrawerTab] = useState<'deal' | 'vault'>(initialTab);
  const [physicalSplit, setPhysicalSplit] = useState<number>(50);
  const [digitalSplit, setDigitalSplit] = useState<number>(70);
  const [advanceAmount, setAdvanceAmount] = useState<string>('0');
  const [recoupedAmount, setRecoupedAmount] = useState<string>('0');
  const [imprint, setImprint] = useState<string>(safeParentName);
  const [dealScope, setDealScope] = useState<string>('Album / EP Deal');
  const [pipelineStage, setPipelineStage] = useState<number>(0);
  const [masterFilesUrl, setMasterFilesUrl] = useState<string>('');
  const [artworkFilesUrl, setArtworkFilesUrl] = useState<string>('');
  const [pressingPlant, setPressingPlant] = useState<string>('');
  const [vaultNotes, setVaultNotes] = useState<string>('');
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (band) {
      setDrawerTab(initialTab);
      setPhysicalSplit(band.revenue_split ?? 50);
      setDigitalSplit(band.digital_split ?? 70);
      const totalAdv = Math.max(
        Number(band.advance_amount || 0),
        Number(band.recouped_amount || 0) + Number(band.unrecouped_balance || 0)
      );
      setAdvanceAmount(String(totalAdv));
      setRecoupedAmount(String(Number(band.recouped_amount || 0)));
      setImprint(band.imprint || safeParentName);
      setDealScope(band.deal_scope || 'Album / EP Deal');
      setPipelineStage(Math.max(0, Math.min(4, Number(band.release_pipeline_stage ?? 0))));
      setMasterFilesUrl(band.master_files_url || '');
      setArtworkFilesUrl(band.artwork_files_url || '');
      setPressingPlant(band.pressing_plant || '');
      setVaultNotes(band.vault_notes || '');
      setIsSaving(false);
    }
  }, [band, initialTab, safeParentName]);

  const imprintOptions = Array.from(
    new Set([safeParentName, ...subImprints.map((s) => s.trim()).filter(Boolean), ...(imprint ? [imprint] : [])])
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!band) return;
    setIsSaving(true);
    try {
      const cleanAdv = Math.max(0, Number(advanceAmount) || 0);
      const cleanRec = Math.max(0, Math.min(cleanAdv, Number(recoupedAmount) || 0));
      const cleanUnrec = Math.max(0, Number((cleanAdv - cleanRec).toFixed(2)));
      await onSave({
        ...band,
        imprint: imprint || safeParentName,
        deal_scope: dealScope,
        revenue_split: Math.max(0, Math.min(100, Number(physicalSplit) || 0)),
        digital_split: Math.max(0, Math.min(100, Number(digitalSplit) || 0)),
        advance_amount: cleanAdv,
        recouped_amount: cleanRec,
        unrecouped_balance: cleanUnrec,
        release_pipeline_stage: pipelineStage,
        master_files_url: masterFilesUrl.trim(),
        artwork_files_url: artworkFilesUrl.trim(),
        pressing_plant: pressingPlant.trim(),
        vault_notes: vaultNotes.trim(),
      });
      onClose();
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <AnimatePresence>
      {band && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/85 backdrop-blur-sm"
        >
          <motion.div
            initial={{ scale: 0.96, opacity: 0, y: 10 }}
            animate={{ scale: 1, opacity: 1, y: 0 }}
            exit={{ scale: 0.96, opacity: 0, y: 10 }}
            className="bg-[#090b0e] border border-[#FF9900]/35 rounded-2xl w-full max-w-lg shadow-2xl overflow-hidden text-white max-h-[92vh] flex flex-col"
          >
            {/* Header */}
            <div className="px-5 py-4 border-b border-zinc-900 bg-black flex items-center justify-between gap-3 shrink-0">
              <div className="min-w-0">
                <div className="text-[9.5px] font-mono font-bold uppercase tracking-widest text-zinc-500">
                  // BAND DEAL &amp; ASSET VAULT
                </div>
                <h3 className="text-sm sm:text-base font-black tracking-wider text-[#FF9900] uppercase font-mono truncate">
                  {band.name}
                </h3>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="p-2 bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 rounded-lg text-zinc-400 hover:text-white transition cursor-pointer shrink-0"
                aria-label="Close drawer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Sub-tabs */}
            <div className="px-5 pt-3 pb-2 border-b border-zinc-900 bg-black/60 flex items-center justify-between gap-2 shrink-0 flex-wrap">
              <div className="inline-flex items-center p-0.5 rounded-lg bg-zinc-950 border border-zinc-800 font-mono text-[10px] font-black uppercase tracking-wider">
                <button
                  type="button"
                  onClick={() => setDrawerTab('deal')}
                  className={`px-3 py-1.5 rounded-md transition-all cursor-pointer flex items-center gap-1.5 whitespace-nowrap ${
                    drawerTab === 'deal'
                      ? 'bg-[#FF9900] text-black'
                      : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  <DollarSign className="w-3 h-3" /> DEAL TERMS
                </button>
                <button
                  type="button"
                  onClick={() => setDrawerTab('vault')}
                  className={`px-3 py-1.5 rounded-md transition-all cursor-pointer flex items-center gap-1.5 whitespace-nowrap ${
                    drawerTab === 'vault'
                      ? 'bg-[#FF9900] text-black'
                      : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  <FolderKanban className="w-3 h-3" /> ASSET VAULT
                </button>
              </div>

              <div className="flex items-center gap-1.5">
                {onOpenCatalog && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenCatalog(band);
                    }}
                    className="px-2.5 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-[9.5px] font-mono font-bold text-amber-300 uppercase cursor-pointer whitespace-nowrap flex items-center gap-1"
                  >
                    <Layers className="w-3 h-3" /> Catalog
                  </button>
                )}
                {onOpenThread && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenThread(band);
                    }}
                    className="px-2.5 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-[9.5px] font-mono font-bold text-emerald-300 uppercase cursor-pointer whitespace-nowrap flex items-center gap-1"
                  >
                    <MessageSquare className="w-3 h-3" /> Thread
                  </button>
                )}
              </div>
            </div>

            <form onSubmit={handleSubmit} className="p-5 space-y-4 font-mono text-xs overflow-y-auto flex-1">
              {drawerTab === 'deal' ? (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[10px] text-zinc-400 uppercase mb-1">Imprint / Division</label>
                      <select
                        value={imprint}
                        onChange={(e) => setImprint(e.target.value)}
                        className="w-full bg-black border border-zinc-800 rounded-lg px-3 py-2 text-white focus:outline-none focus:border-[#FF9900] cursor-pointer"
                      >
                        {imprintOptions.map((imp) => (
                          <option key={imp} value={imp}>
                            {imp}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[10px] text-zinc-400 uppercase mb-1">Deal Scope</label>
                      <select
                        value={dealScope}
                        onChange={(e) => setDealScope(e.target.value)}
                        className="w-full bg-black border border-zinc-800 rounded-lg px-3 py-2 text-white focus:outline-none focus:border-[#FF9900] cursor-pointer"
                      >
                        {DEAL_SCOPES.map((sc) => (
                          <option key={sc} value={sc}>
                            {sc}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className="text-[10px] text-zinc-400 uppercase">Physical Split (%)</label>
                        <span className="text-[9.5px] text-zinc-500 tabular-nums">Label {Math.max(0, 100 - physicalSplit)}%</span>
                      </div>
                      <input
                        type="number"
                        min="0"
                        max="100"
                        value={physicalSplit}
                        onChange={(e) => setPhysicalSplit(Number(e.target.value))}
                        className="w-full bg-black border border-[#FF9900]/30 rounded-lg px-3 py-2 text-white tabular-nums focus:outline-none focus:border-[#FF9900]"
                      />
                    </div>
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className="text-[10px] text-zinc-400 uppercase">Digital Split (%)</label>
                        <span className="text-[9.5px] text-zinc-500 tabular-nums">Label {Math.max(0, 100 - digitalSplit)}%</span>
                      </div>
                      <input
                        type="number"
                        min="0"
                        max="100"
                        value={digitalSplit}
                        onChange={(e) => setDigitalSplit(Number(e.target.value))}
                        className="w-full bg-black border border-zinc-800 rounded-lg px-3 py-2 text-white tabular-nums focus:outline-none focus:border-[#FF9900]"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[10px] text-zinc-400 uppercase mb-1">Total Advance ({currencySymbol})</label>
                      <input
                        type="number"
                        min="0"
                        step="50"
                        value={advanceAmount}
                        onChange={(e) => setAdvanceAmount(e.target.value)}
                        className="w-full bg-black border border-zinc-800 rounded-lg px-3 py-2 text-white tabular-nums focus:outline-none focus:border-[#FF9900]"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] text-zinc-400 uppercase mb-1">Recouped to Date ({currencySymbol})</label>
                      <input
                        type="number"
                        min="0"
                        step="25"
                        value={recoupedAmount}
                        onChange={(e) => setRecoupedAmount(e.target.value)}
                        className="w-full bg-black border border-zinc-800 rounded-lg px-3 py-2 text-emerald-300 tabular-nums focus:outline-none focus:border-[#FF9900]"
                      />
                    </div>
                  </div>

                  <div className="bg-black border border-zinc-800 rounded-xl p-3 flex items-center justify-between text-[10.5px]">
                    <span className="text-zinc-400 uppercase">Remaining Unrecouped Balance</span>
                    <span className="text-[#FF9900] font-black tabular-nums">
                      {formatCurrency(Math.max(0, (Number(advanceAmount) || 0) - (Number(recoupedAmount) || 0)), localePrefs.currency)}
                    </span>
                  </div>
                </div>
              ) : (
                <div className="space-y-4">
                  <div>
                    <label className="block text-[10px] text-zinc-400 uppercase mb-1.5">Release Pipeline Milestone</label>
                    <div className="grid grid-cols-5 gap-1">
                      {RELEASE_PIPELINE_STAGES.map((stageName, sIdx) => {
                        const isDone = sIdx <= pipelineStage;
                        return (
                          <button
                            key={stageName}
                            type="button"
                            onClick={() => setPipelineStage(sIdx)}
                            className={`py-2 px-1 rounded-lg border text-[8.5px] font-black uppercase tracking-tight transition-all cursor-pointer text-center ${
                              isDone
                                ? 'bg-[#FF9900]/20 border-[#FF9900] text-[#FF9900]'
                                : 'bg-black border-zinc-800 text-zinc-500 hover:text-zinc-300'
                            }`}
                          >
                            {stageName}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div>
                    <label className="flex items-center gap-1.5 text-[10px] text-zinc-400 uppercase mb-1">
                      <FileAudio className="w-3.5 h-3.5 text-[#FF9900]" /> Master Audio Vault URL (24-bit WAV / DDP)
                    </label>
                    <input
                      type="url"
                      placeholder="https://drive.google.com/... or Supabase Vault URL"
                      value={masterFilesUrl}
                      onChange={(e) => setMasterFilesUrl(e.target.value)}
                      className="w-full bg-black border border-zinc-800 rounded-lg px-3 py-2 text-white focus:outline-none focus:border-[#FF9900]"
                    />
                  </div>

                  <div>
                    <label className="flex items-center gap-1.5 text-[10px] text-zinc-400 uppercase mb-1">
                      <ImageIcon className="w-3.5 h-3.5 text-amber-400" /> Print Jacket &amp; Insert Artwork URL
                    </label>
                    <input
                      type="url"
                      placeholder="https://... (CMYK 300dpi templates)"
                      value={artworkFilesUrl}
                      onChange={(e) => setArtworkFilesUrl(e.target.value)}
                      className="w-full bg-black border border-zinc-800 rounded-lg px-3 py-2 text-white focus:outline-none focus:border-[#FF9900]"
                    />
                  </div>

                  <div>
                    <label className="flex items-center gap-1.5 text-[10px] text-zinc-400 uppercase mb-1">
                      <Factory className="w-3.5 h-3.5 text-emerald-400" /> Pressing Plant / Job Reference
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. GZ Media · Job #GZ-88412"
                      value={pressingPlant}
                      onChange={(e) => setPressingPlant(e.target.value)}
                      className="w-full bg-black border border-zinc-800 rounded-lg px-3 py-2 text-white focus:outline-none focus:border-[#FF9900]"
                    />
                  </div>

                  <div>
                    <label className="block text-[10px] text-zinc-400 uppercase mb-1">Production &amp; Vault Notes</label>
                    <textarea
                      rows={2}
                      placeholder="Test press approval notes, vinyl color split, street date embargo..."
                      value={vaultNotes}
                      onChange={(e) => setVaultNotes(e.target.value)}
                      className="w-full bg-black border border-zinc-800 rounded-lg px-3 py-2 text-white focus:outline-none focus:border-[#FF9900] resize-none"
                    />
                  </div>
                </div>
              )}

              <button
                type="submit"
                disabled={isSaving}
                className="w-full bg-[#FF9900] hover:bg-[#ffaa22] disabled:opacity-60 text-black font-black uppercase tracking-wider py-3 px-4 rounded-xl transition cursor-pointer whitespace-nowrap"
              >
                {isSaving ? 'SAVING TO SUPABASE...' : 'SAVE DEAL & ASSET VAULT'}
              </button>
            </form>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};

