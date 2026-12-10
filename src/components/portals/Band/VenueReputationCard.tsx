import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  MapPin,
  Users,
  Mail,
  Phone,
  Star,
  MessageSquare,
  Send,
  Plus,
  Edit2,
  ChevronLeft,
  ChevronRight,
  AlertOctagon,
  Trash2,
  Mic2,
  Music,
  Building2,
  ChevronDown,
  ChevronUp,
  Globe,
  ExternalLink,
  Ban,
  RotateCcw,
  Calendar,
  Wrench,
  Radio,
  KeyRound,
} from 'lucide-react';
import { UserReview } from '../../../types';
import TalentBuyerRow, { ResolvedBuyerRecord } from './TalentBuyerRow';

interface VenueReputationCardProps {
  key?: any;
  venue: any;
  userReviews: UserReview[];
  savedVenueIds: any;
  bookmarkMutating: any;
  toggleSavedVenue: (id: any) => any;
  handleOpenSuggestion: (venue: any) => any;
  handleGeneratePitch: (venue: any) => any;
  setIntelVenueId: (id: any) => any;
  activeIntelIndex: any;
  setActiveIntelIndex: any;
  onTouchStart: any;
  onTouchMove: any;
  onTouchEndHandler: any;
  triggerNotification?: any;
  onBuyerClick: (promoter: { id?: string; name: string; email: string; venue: string; avatar: string }) => void;
  resolvedBuyer?: ResolvedBuyerRecord | null;
  onEditVenue?: (venue: any) => void;
  onDeleteVenue?: (venueId: string, venueName: string, venueObj?: any) => void;
  onPlayShow?: (venue: any) => void;
  onRentRoom?: (venue: any) => void;
  onCrewRoster?: (venue: any) => void;
  onToggleStandby?: (venue: any, nextOpen: boolean) => void;
  onToggleBlacklist?: (venue: any, nextBlacklisted: boolean, reason?: string) => void;
  defaultExpanded?: boolean;
  isExpandedOverride?: boolean;
}

export default function VenueReputationCard({
  venue,
  userReviews,
  savedVenueIds,
  bookmarkMutating,
  toggleSavedVenue,
  handleOpenSuggestion,
  handleGeneratePitch,
  setIntelVenueId,
  activeIntelIndex,
  setActiveIntelIndex,
  onTouchStart,
  onTouchMove,
  onTouchEndHandler,
  triggerNotification,
  onBuyerClick,
  resolvedBuyer = null,
  onEditVenue,
  onDeleteVenue,
  onPlayShow,
  onRentRoom,
  onCrewRoster,
  onToggleStandby,
  onToggleBlacklist,
  defaultExpanded = false,
  isExpandedOverride,
}: VenueReputationCardProps) {
  const [isExpanded, setIsExpanded] = useState<boolean>(defaultExpanded);
  const [showBlacklistForm, setShowBlacklistForm] = useState(false);
  const [blacklistReasonDraft, setBlacklistReasonDraft] = useState(venue.blacklist_reason || '');

  useEffect(() => {
    if (isExpandedOverride !== undefined) {
      setIsExpanded(isExpandedOverride);
    }
  }, [isExpandedOverride]);

  const [pitchStatus, setPitchStatus] = useState<'none' | 'pending' | 'offered' | 'declined'>(() => {
    const saved = localStorage.getItem(`nexus_pitch_status_${venue.id}`);
    if (saved) return saved as any;
    return 'none';
  });

  const [pitchDate, setPitchDate] = useState<string>(() => {
    const saved = localStorage.getItem(`nexus_pitch_date_${venue.id}`);
    if (saved) return saved;
    return new Date().toLocaleDateString(undefined, { month: '2-digit', day: '2-digit' });
  });

  const updatePitchStatus = (status: 'none' | 'pending' | 'offered' | 'declined') => {
    setPitchStatus(status);
    localStorage.setItem(`nexus_pitch_status_${venue.id}`, status);
    const today = new Date().toLocaleDateString(undefined, { month: '2-digit', day: '2-digit' });
    setPitchDate(today);
    localStorage.setItem(`nexus_pitch_date_${venue.id}`, today);
  };

  // Aggregate reported infractions live from userReviews
  const associatedReviews = userReviews.filter((r: any) => {
    const groupMatch = r.group?.toLowerCase() === venue.name?.toLowerCase();
    const venueIdMatch = r.venue_id === venue.id;
    const buyerName = venue.talent_buyer || venue.buyers || '';
    const buyerEmail = venue.booking_email || venue.email || '';
    const promoterMatch =
      (buyerName && r.target_promoter_id?.toLowerCase() === buyerName.toLowerCase()) ||
      (buyerEmail && r.target_promoter_id?.toLowerCase() === buyerEmail.toLowerCase());
    return groupMatch || venueIdMatch || promoterMatch;
  });

  const paymentDefaultsCount = associatedReviews.filter((r: any) => {
    const isShorter =
      r.infraction_type === 'SHORTED_PAYMENT' ||
      r.text?.includes('GUARANTEE_SHORTED') ||
      r.text?.includes('SHORTED_PAYMENT');
    const isContractDefault =
      r.infraction_type === 'CONTRACT_DEFAULT' ||
      r.text?.includes('CONTRACT_DEFAULT') ||
      r.text?.includes('BACKLINE_DEFAULT') ||
      r.text?.includes('HOSPITALITY_DEFAULT') ||
      r.text?.includes('UNSAFE_ENVIRONMENT');
    return isShorter || isContractDefault;
  }).length;

  const metaProfile = resolvedBuyer?.creative_metadata || resolvedBuyer?.promoter_metadata || {};
  const hasDbFlag =
    metaProfile?.CRITICAL_SETTLEMENT_DISPUTE === true ||
    resolvedBuyer?.creative_metadata?.CRITICAL_SETTLEMENT_DISPUTE === true ||
    resolvedBuyer?.promoter_metadata?.CRITICAL_SETTLEMENT_DISPUTE === true ||
    venue.creative_metadata?.CRITICAL_SETTLEMENT_DISPUTE === true;

  const isCriticalReputation = hasDbFlag || paymentDefaultsCount >= 2;
  const isBlacklisted = Boolean(venue.is_blacklisted);
  const isStandbyOpen = Boolean(venue.is_standby_open);

  const entries =
    venue.intelEntries && venue.intelEntries.length > 0
      ? venue.intelEntries
      : ['No intel yet. Be the first to contribute!'];

  const activeIdx =
    activeIntelIndex[venue.id] !== undefined
      ? Math.max(0, Math.min(activeIntelIndex[venue.id], entries.length - 1))
      : 0;

  const displayBuyerName =
    venue.talent_buyer ||
    venue.buyers ||
    (venue.place_type === 'studio' ? 'Studio Manager' : 'Booking Dept.');
  const displayEmail = venue.booking_email || venue.email || '';
  const displayState = venue.state || venue.state_province || '';
  const displayAddress = venue.address || venue.fullAddress || '';

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      className={`relative max-w-[680px] mx-auto bg-[#121216] rounded-xl overflow-hidden border transition-all ${
        isBlacklisted || isCriticalReputation
          ? 'border-[#E11D48]/70 shadow-[0_0_20px_rgba(225,29,72,0.18)]'
          : isStandbyOpen
            ? 'border-[#00ffcc]/50 shadow-[0_0_18px_rgba(0,255,204,0.14)]'
            : isExpanded
              ? 'border-[#A855F7]/60 shadow-[0_0_18px_rgba(168,85,247,0.28)]'
              : 'border-zinc-800 hover:border-[#A855F7]/50'
      }`}
    >
      {/* 1. PERSISTENT CRIMSON WARNING BANNERS (MANUAL BLACKLIST OR SETTLEMENT DISPUTE) */}
      {isBlacklisted && (
        <div className="bg-[#E11D48]/15 border-b border-[#E11D48]/50 px-3.5 py-2 flex items-center justify-between gap-2 select-none">
          <div className="flex items-center gap-2 text-[#E11D48] font-mono font-bold text-[10px] tracking-wider uppercase min-w-0">
            <Ban className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">
              BLACKLISTED VENUE{venue.blacklist_reason ? `: ${venue.blacklist_reason}` : ''}
            </span>
          </div>
          {onToggleBlacklist && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onToggleBlacklist(venue, false, '');
              }}
              className="px-2 py-0.5 rounded border border-zinc-700 bg-[#18181b] hover:border-[#00ffcc]/60 text-zinc-200 hover:text-[#00ffcc] font-mono text-[10px] font-bold uppercase whitespace-nowrap shrink-0 cursor-pointer flex items-center gap-1"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Restore</span>
            </button>
          )}
        </div>
      )}

      {isCriticalReputation && (
        <div className="bg-[#E11D48]/15 border-b border-[#E11D48]/40 px-3 py-1.5 text-center select-none">
          <div className="flex items-center justify-center gap-1.5 text-[#E11D48] font-mono font-black text-[10px] tracking-widest uppercase">
            <AlertOctagon className="w-3.5 h-3.5 text-[#E11D48] stroke-[2.5] shrink-0" />
            <span>WARNING: REPEATED SETTLEMENT DISPUTES RECORDED</span>
          </div>
        </div>
      )}

      {/* Venue Header / Collapsed Summary Bar */}
      <div
        onClick={() => setIsExpanded((prev) => !prev)}
        className="p-3.5 sm:p-4 flex items-start justify-between cursor-pointer select-none hover:bg-[#18181b]/70 transition-colors group/header"
      >
        <div className="text-left flex-1 min-w-0 pr-2">
          {/* Top Row: Name + Category + Standby + Rating */}
          <div className="flex items-center gap-2 flex-wrap">
            <h3 className="text-base sm:text-lg font-bold font-display text-zinc-100 truncate group-hover/header:text-[#A855F7] transition-colors">
              {venue.name}
            </h3>

            {isStandbyOpen && (
              <span className="inline-flex items-center gap-1 bg-[#00ffcc]/15 border border-[#00ffcc]/60 text-[#00ffcc] px-1.5 py-0.5 rounded text-[9px] font-mono font-black uppercase tracking-wider shrink-0 select-none">
                <Radio className="w-2.5 h-2.5" />
                OPEN / STAND BY
              </span>
            )}

            {venue.place_type === 'studio' ? (
              <span className="inline-flex items-center gap-1 bg-[#A855F7]/15 border border-[#A855F7]/40 text-purple-300 px-1.5 py-0.5 rounded text-[9px] font-mono font-bold uppercase tracking-wider shrink-0 select-none">
                <Mic2 className="w-2.5 h-2.5 text-[#A855F7]" /> Studio
              </span>
            ) : venue.place_type === 'rehearsal' ? (
              <span className="inline-flex items-center gap-1 bg-zinc-900 border border-zinc-700 text-zinc-300 px-1.5 py-0.5 rounded text-[9px] font-mono font-bold uppercase tracking-wider shrink-0 select-none">
                <Music className="w-2.5 h-2.5 text-[#00ffcc]" /> Rehearsal
              </span>
            ) : venue.place_type === 'other' ? (
              <span className="inline-flex items-center gap-1 bg-zinc-900 border border-zinc-700 text-zinc-400 px-1.5 py-0.5 rounded text-[9px] font-mono font-bold uppercase tracking-wider shrink-0 select-none">
                <Building2 className="w-2.5 h-2.5 text-zinc-400" /> Landmark
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 bg-[#A855F7]/15 border border-[#A855F7]/35 text-purple-300 px-1.5 py-0.5 rounded text-[9px] font-mono font-bold uppercase tracking-wider shrink-0 select-none">
                Live Stage
              </span>
            )}

            {(() => {
              const hasPayout = venue.payoutRating && venue.payoutRating > 0;
              const hasLoadIn = venue.loadInRating && venue.loadInRating > 0;
              if (hasPayout || hasLoadIn) {
                const avg =
                  hasPayout && hasLoadIn
                    ? (venue.payoutRating + venue.loadInRating) / 2
                    : venue.payoutRating || venue.loadInRating;
                return (
                  <span className="inline-flex items-center gap-1 bg-amber-950/40 border border-amber-500/30 text-amber-400 px-1.5 py-0.5 rounded text-[10px] font-mono font-bold tabular-nums shrink-0 select-none">
                    <Star className="w-3 h-3 fill-amber-400 text-amber-400" />
                    {Number(avg).toFixed(1)}
                  </span>
                );
              }
              return null;
            })()}
          </div>

          {/* Details Row: Location • Capacity • Distance • GPS */}
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 mt-1.5 text-[11px] text-zinc-400 font-mono tabular-nums">
            <span className="flex items-center gap-1">
              <MapPin className="w-3 h-3 text-zinc-500 shrink-0" />
              {displayAddress ? `${displayAddress}, ` : ''}
              {venue.city}
              {displayState ? `, ${displayState}` : ''}
              {venue.country ? `, ${venue.country}` : ''}
            </span>
            {venue.capacity > 0 && (
              <span className="text-zinc-300 flex items-center gap-1">
                <span className="text-zinc-600">•</span>
                <Users className="w-3 h-3 text-zinc-500 shrink-0" />
                {venue.capacity} CAP
              </span>
            )}
            {typeof venue.distanceMiles === 'number' && (
              <span className="text-[#00ffcc] font-bold">
                <span className="text-zinc-600 mr-1.5">•</span>
                {venue.distanceMiles.toFixed(0)} mi
              </span>
            )}
            {venue.lat && venue.lng && (
              <span className="text-[10px] text-zinc-500">
                <span className="text-zinc-700 mr-1.5">•</span>
                {typeof venue.lat === 'number' ? venue.lat.toFixed(2) : venue.lat},{' '}
                {typeof venue.lng === 'number' ? venue.lng.toFixed(2) : venue.lng}
              </span>
            )}
          </div>
        </div>

        {/* Genre Fit & Header Actions */}
        <div className="flex flex-col items-end shrink-0 ml-2 sm:ml-4 gap-2 select-none">
          <div className="flex flex-col items-end">
            <div className="text-[9px] font-mono text-zinc-500 uppercase mb-0.5 tracking-wider">
              Genre Fit
            </div>
            <div
              className={`px-2 py-0.5 rounded text-xs font-bold font-mono tabular-nums tracking-wider border ${
                venue.genreFit > 90
                  ? 'bg-[#A855F7]/20 text-purple-200 border-[#A855F7]/40'
                  : venue.genreFit > 80
                    ? 'bg-zinc-900 text-zinc-200 border-zinc-700'
                    : 'bg-[#09090b] text-zinc-400 border-zinc-800'
              }`}
            >
              {venue.genreFit}%
            </div>
          </div>

          <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
            {onToggleBlacklist && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  if (isBlacklisted) {
                    onToggleBlacklist(venue, false, '');
                  } else {
                    setIsExpanded(true);
                    setShowBlacklistForm((prev) => !prev);
                  }
                }}
                className={`h-7 px-2 rounded border font-mono text-[10px] font-bold uppercase flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap ${
                  isBlacklisted
                    ? 'border-[#00ffcc]/50 bg-[#09090b] text-[#00ffcc] hover:bg-[#00ffcc]/10'
                    : 'border-[#E11D48]/40 bg-[#09090b] text-[#E11D48] hover:bg-[#E11D48]/15'
                }`}
                title={isBlacklisted ? 'Restore Venue' : 'Block / Blacklist Venue'}
              >
                {isBlacklisted ? (
                  <>
                    <RotateCcw className="w-3 h-3" />
                    <span className="hidden sm:inline">Restore</span>
                  </>
                ) : (
                  <>
                    <Ban className="w-3 h-3" />
                    <span className="hidden sm:inline">Block</span>
                  </>
                )}
              </button>
            )}

            {onEditVenue && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onEditVenue(venue);
                }}
                className="h-7 w-7 rounded border border-zinc-800 bg-[#09090b] hover:bg-[#18181b] hover:border-zinc-600 text-zinc-400 hover:text-zinc-100 flex items-center justify-center transition-colors cursor-pointer"
                title="Edit Place Details"
              >
                <Edit2 className="w-3.5 h-3.5" />
              </button>
            )}

            {onDeleteVenue && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onDeleteVenue(venue.id, venue.name, venue);
                }}
                className="h-7 w-7 rounded border border-[#E11D48]/30 bg-[#09090b] hover:bg-[#E11D48]/15 hover:border-[#E11D48]/60 text-[#E11D48]/80 hover:text-[#E11D48] flex items-center justify-center transition-colors cursor-pointer"
                title="Remove from Black Book"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                toggleSavedVenue(venue.id);
              }}
              disabled={bookmarkMutating === venue.id}
              className={`h-7 w-7 rounded border flex items-center justify-center transition-colors cursor-pointer ${
                savedVenueIds.includes(venue.id)
                  ? 'bg-amber-500/20 border-amber-500/70 text-amber-400'
                  : 'bg-[#09090b] border-zinc-800 text-zinc-500 hover:text-zinc-200 hover:border-zinc-700'
              }`}
              title={savedVenueIds.includes(venue.id) ? 'Remove Bookmark' : 'Bookmark to Profile'}
            >
              <Star
                className={`w-3.5 h-3.5 ${
                  savedVenueIds.includes(venue.id) ? 'fill-amber-400 text-amber-400' : 'text-zinc-500'
                }`}
              />
            </button>

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setIsExpanded((prev) => !prev);
              }}
              className={`h-7 w-7 rounded border flex items-center justify-center transition-colors cursor-pointer ${
                isExpanded
                  ? 'bg-[#A855F7]/20 border-[#A855F7]/60 text-purple-200'
                  : 'bg-[#09090b] border-zinc-800 text-zinc-400 hover:text-zinc-200 hover:border-zinc-700'
              }`}
              title={isExpanded ? 'Collapse Card' : 'Expand Card Details'}
            >
              {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            </button>
          </div>
        </div>
      </div>

      {/* Accordion Expandable Content Section */}
      <AnimatePresence initial={false}>
        {isExpanded && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.2, ease: 'easeInOut' }}
            className="overflow-hidden border-t border-zinc-800"
          >
            {/* Inline Crimson Blacklist Reason Form */}
            {showBlacklistForm && onToggleBlacklist && !isBlacklisted && (
              <div
                className="px-4 py-3 bg-[#E11D48]/10 border-b border-[#E11D48]/40 space-y-2 text-left"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="flex items-center justify-between text-[10px] font-mono font-bold uppercase tracking-wider text-[#E11D48]">
                  <span>Flag & Blacklist Venue</span>
                  <button
                    type="button"
                    onClick={() => setShowBlacklistForm(false)}
                    className="text-zinc-400 hover:text-zinc-200 cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    value={blacklistReasonDraft}
                    onChange={(e) => setBlacklistReasonDraft(e.target.value)}
                    placeholder="Reason (e.g., unpaid guarantee, unsafe PA, gear theft)..."
                    className="flex-1 bg-[#09090b] border border-[#E11D48]/40 rounded px-2.5 py-1.5 text-xs font-mono text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-[#E11D48]"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      onToggleBlacklist(
                        venue,
                        true,
                        blacklistReasonDraft.trim() || 'Flagged as do-not-book in Black Book'
                      );
                      setShowBlacklistForm(false);
                    }}
                    className="px-3 py-1.5 rounded bg-[#E11D48] hover:bg-rose-500 text-white font-mono text-[10px] font-bold uppercase tracking-wider whitespace-nowrap cursor-pointer"
                  >
                    Confirm Block
                  </button>
                </div>
              </div>
            )}

            {/* Standby Notes Callout */}
            {isStandbyOpen && venue.standby_notes && (
              <div className="px-4 py-2 bg-[#00ffcc]/10 border-b border-[#00ffcc]/25 text-left text-[11px] font-mono text-[#00ffcc]">
                STANDBY WINDOW: {venue.standby_notes}
              </div>
            )}

            {/* Talent Buyer & Contact Row */}
            <div className="px-4 py-3 bg-[#09090b] border-b border-zinc-800/70">
              <div className="font-mono text-xs flex flex-col gap-1 text-left bg-[#18181b] p-2.5 rounded-lg border border-zinc-800">
                <div className="text-zinc-500 text-[10px] uppercase tracking-wider flex items-center justify-between gap-1.5">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span>{venue.place_type === 'studio' ? 'Studio Contact:' : 'Talent Buyer:'}</span>
                    <TalentBuyerRow
                      buyerName={displayBuyerName}
                      venueEmail={displayEmail}
                      venueName={venue.name}
                      verifiedBuyer={resolvedBuyer}
                      onBuyerClick={onBuyerClick}
                      triggerNotification={triggerNotification}
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => handleOpenSuggestion(venue)}
                    className="text-zinc-500 hover:text-[#00ffcc] transition-colors cursor-pointer p-1"
                    title="Suggest Contact Correction"
                  >
                    <Edit2 className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-zinc-400 pt-1.5 border-t border-zinc-800 mt-1">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <Mail className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                    <span className="select-all block truncate text-[11px] text-zinc-200 font-mono">
                      {displayEmail || <span className="text-zinc-500 italic">Inquire on advance</span>}
                    </span>
                  </div>

                  {venue.phone && (
                    <div className="flex items-center gap-1.5 min-w-0">
                      <Phone className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                      <span className="select-all text-[11px] text-zinc-300 font-mono tabular-nums">
                        {venue.phone}
                      </span>
                    </div>
                  )}

                  {venue.website && (
                    <div className="flex items-center gap-1.5 min-w-0">
                      <Globe className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                      <a
                        href={venue.website.startsWith('http') ? venue.website : `https://${venue.website}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={(e) => e.stopPropagation()}
                        className="text-[11px] text-[#00ffcc] hover:underline flex items-center gap-1 font-mono truncate"
                        title={venue.website}
                      >
                        <span className="truncate">
                          {venue.website.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')}
                        </span>
                        <ExternalLink className="w-2.5 h-2.5 shrink-0 opacity-75" />
                      </a>
                    </div>
                  )}
                </div>

                {(venue.sound_specs || venue.load_in_notes) && (
                  <div className="pt-1.5 mt-1 border-t border-zinc-800/80 grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[10px] text-zinc-400 font-mono">
                    {venue.sound_specs && (
                      <div className="truncate">
                        <span className="text-zinc-500 uppercase">PA/Specs:</span> {venue.sound_specs}
                      </div>
                    )}
                    {venue.load_in_notes && (
                      <div className="truncate">
                        <span className="text-zinc-500 uppercase">Load-in:</span> {venue.load_in_notes}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {paymentDefaultsCount > 0 && (
                <div className="mt-2.5 p-2 bg-[#E11D48]/10 border border-[#E11D48]/30 rounded font-mono text-[10px] text-[#E11D48] flex items-center justify-between gap-2">
                  <span className="font-extrabold uppercase tracking-wide flex items-center gap-1">
                    <AlertOctagon className="w-3.5 h-3.5 stroke-[2]" />
                    REPORTED PAYMENT DEFAULTS LEDGER
                  </span>
                  <span className="bg-[#E11D48]/20 text-rose-200 px-2 py-0.5 rounded font-black border border-[#E11D48]/40 tabular-nums">
                    {paymentDefaultsCount} DEFAULTS
                  </span>
                </div>
              )}
            </div>

            {/* Crew Intel Card */}
            <div className="p-4 bg-[#121216]">
              <div className="flex items-center justify-between mb-3 select-none">
                <div className="text-xs font-mono text-zinc-400 uppercase tracking-widest flex items-center gap-1.5">
                  <Star className="w-3.5 h-3.5 text-amber-500" /> Crew Intel
                </div>
                <div className="flex items-center gap-3 text-xs font-mono tabular-nums">
                  <div className="hidden sm:flex items-center gap-1">
                    <span className="text-zinc-500">Payout:</span>
                    <span className={venue.payoutRating >= 4.5 ? 'text-[#00ffcc]' : 'text-amber-400'}>
                      {venue.payoutRating > 0 ? Number(venue.payoutRating).toFixed(1) : 'N/A'}
                    </span>
                  </div>
                  <div className="hidden sm:flex items-center gap-1">
                    <span className="text-zinc-500">Load-in:</span>
                    <span
                      className={
                        venue.loadInRating >= 4.0
                          ? 'text-[#00ffcc]'
                          : venue.loadInRating <= 3.0
                            ? 'text-[#E11D48]'
                            : 'text-amber-400'
                      }
                    >
                      {venue.loadInRating > 0 ? Number(venue.loadInRating).toFixed(1) : 'N/A'}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setIntelVenueId(venue.id)}
                    className="bg-amber-500/10 text-amber-400 border border-amber-500/30 px-2.5 py-1 rounded text-[10px] hover:bg-amber-500/20 transition-colors uppercase cursor-pointer flex items-center gap-1 font-bold font-mono whitespace-nowrap"
                  >
                    <Plus className="w-3 h-3" /> Add Intel
                  </button>
                </div>
              </div>

              <div
                data-no-swipe-back={entries.length > 1 ? 'true' : undefined}
                className="relative p-3 bg-[#18181b] rounded-lg border border-[#00ffcc]/40 flex flex-col gap-2 min-h-[72px] text-left touch-pan-y"
                onTouchStart={onTouchStart}
                onTouchMove={onTouchMove}
                onTouchEnd={() => onTouchEndHandler(venue.id, entries.length)}
              >
                <div className="flex gap-2 text-xs text-zinc-100 font-mono">
                  <MessageSquare className="w-4 h-4 text-[#00ffcc] shrink-0 mt-0.5" />
                  <p className="leading-relaxed text-zinc-200 font-semibold text-[11px] select-text whitespace-pre-wrap flex-grow pr-14">
                    {entries[activeIdx]}
                  </p>
                </div>

                {entries.length > 1 && (
                  <div className="absolute right-2 bottom-2 flex items-center gap-1 bg-[#09090b] border border-zinc-800 rounded px-1.5 py-0.5 text-[10px] font-mono tabular-nums select-none">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        e.preventDefault();
                        const newIdx = (activeIdx - 1 + entries.length) % entries.length;
                        setActiveIntelIndex((prev: any) => ({ ...prev, [venue.id]: newIdx }));
                      }}
                      className="text-zinc-400 hover:text-zinc-100 cursor-pointer px-0.5"
                      title="Previous Intel Note"
                    >
                      <ChevronLeft className="w-3 h-3" />
                    </button>
                    <span className="text-zinc-300 font-bold text-[9px]">
                      {activeIdx + 1}/{entries.length}
                    </span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        e.preventDefault();
                        const newIdx = (activeIdx + 1) % entries.length;
                        setActiveIntelIndex((prev: any) => ({ ...prev, [venue.id]: newIdx }));
                      }}
                      className="text-zinc-400 hover:text-zinc-100 cursor-pointer px-0.5"
                      title="Next Intel Note"
                    >
                      <ChevronRight className="w-3 h-3" />
                    </button>
                  </div>
                )}
              </div>

              <div className="mt-2.5 text-center">
                <span className="text-[9px] font-mono text-zinc-500 uppercase tracking-widest">
                  LOGGED BY: {venue.created_by || 'SYSTEM'} • LAST EDIT: {venue.updated_by || 'SYSTEM'}
                </span>
              </div>
            </div>

            {/* 4-Button Role Action Strip + Pitch Progression */}
            <div className="p-4 bg-[#09090b] border-t border-zinc-800 space-y-2.5">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    if (onPlayShow) {
                      onPlayShow(venue);
                    } else {
                      handleGeneratePitch(venue);
                    }
                    if (pitchStatus === 'none') updatePitchStatus('pending');
                  }}
                  className="px-3 py-2.5 rounded-lg bg-[#A855F7]/20 hover:bg-[#A855F7]/30 border border-[#A855F7]/60 text-purple-200 font-mono font-bold text-[10px] uppercase tracking-wider flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Send className="w-3.5 h-3.5 text-[#A855F7] shrink-0" />
                  <span>Play a Show</span>
                </button>

                <button
                  type="button"
                  onClick={() => onRentRoom && onRentRoom(venue)}
                  className="px-3 py-2.5 rounded-lg bg-[#18181b] hover:bg-zinc-800 border border-zinc-700 text-zinc-200 font-mono font-bold text-[10px] uppercase tracking-wider flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <KeyRound className="w-3.5 h-3.5 text-[#00ffcc] shrink-0" />
                  <span>Rent Room</span>
                </button>

                <button
                  type="button"
                  onClick={() => onCrewRoster && onCrewRoster(venue)}
                  className="px-3 py-2.5 rounded-lg bg-[#18181b] hover:bg-zinc-800 border border-zinc-700 text-zinc-200 font-mono font-bold text-[10px] uppercase tracking-wider flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Wrench className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                  <span>Crew Roster</span>
                </button>

                <button
                  type="button"
                  onClick={() => onToggleStandby && onToggleStandby(venue, !isStandbyOpen)}
                  className={`px-3 py-2.5 rounded-lg border font-mono font-bold text-[10px] uppercase tracking-wider flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                    isStandbyOpen
                      ? 'bg-[#00ffcc]/20 border-[#00ffcc] text-[#00ffcc]'
                      : 'bg-[#18181b] hover:bg-zinc-800 border-zinc-700 text-zinc-300 hover:border-[#00ffcc]/50'
                  }`}
                >
                  <Calendar className="w-3.5 h-3.5 shrink-0" />
                  <span>{isStandbyOpen ? 'Standby Open' : 'Stand By'}</span>
                </button>
              </div>

              {pitchStatus !== 'none' && (
                <button
                  type="button"
                  onClick={() => {
                    const nextState =
                      pitchStatus === 'pending'
                        ? 'offered'
                        : pitchStatus === 'offered'
                          ? 'declined'
                          : 'none';
                    updatePitchStatus(nextState);
                    if (triggerNotification) {
                      triggerNotification(`Pitch progression: ${nextState.toUpperCase()}`);
                    }
                  }}
                  className={
                    pitchStatus === 'pending'
                      ? 'w-full flex items-center justify-center bg-[#18181b] text-zinc-300 border border-zinc-700 py-2 rounded-lg font-mono font-bold tracking-widest uppercase text-[10px] cursor-pointer'
                      : pitchStatus === 'offered'
                        ? 'w-full flex items-center justify-center bg-[#00ffcc]/15 text-[#00ffcc] border border-[#00ffcc]/40 py-2 rounded-lg font-mono font-bold tracking-widest uppercase text-[10px] cursor-pointer'
                        : 'w-full flex items-center justify-center bg-[#E11D48]/10 text-[#E11D48] border border-[#E11D48]/30 py-2 rounded-lg font-mono font-bold tracking-widest uppercase text-[10px] cursor-pointer'
                  }
                >
                  {pitchStatus === 'pending' && `Pitch Sent (${pitchDate}) — Tap to Advance`}
                  {pitchStatus === 'offered' && 'Date Offered — Tap to Advance'}
                  {pitchStatus === 'declined' && 'Passed — Tap to Reset'}
                </button>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}
