import React, { useState, useEffect, useMemo } from 'react';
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
  Navigation,
  ShieldCheck,
  Clock,
  Flag,
  BadgeCheck,
  FileText,
  Lock,
} from 'lucide-react';
import { Band, UserReview } from '../../../types';
import TalentBuyerRow, { ResolvedBuyerRecord } from './TalentBuyerRow';
import {
  buildVenueContactAction,
  buildVenueGoogleMapsUrl,
  canUserEditBlackBookVenue,
  computeVenueGenreFit,
  extractVenueSocialLinks,
  formatVenueAgePolicy,
  getVenueContactFreshness,
  isVenueClaimedOrLocked,
  getVenueDistanceMiles,
  getVenueOperationalStatus,
  normalizeSafeExternalUrl,
} from '../../../utils/blackBookHelpers';
import {
  normalizeScopeId,
  readScopedStorageItem,
  removeScopedStorageItem,
  resolveActiveAuthScopeId,
  writeScopedStorageItem,
} from '../../../utils/scopedStorage';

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
  activeBand?: Pick<Band, 'id' | 'name' | 'genre' | 'micro_genres'> | null;
  distanceAnchor?: { lat: number; lng: number } | null;
  onEditVenue?: (venue: any) => void;
  onDeleteVenue?: (venueId: string, venueName: string, venueObj?: any) => void;
  onPlayShow?: (venue: any) => void;
  onRentRoom?: (venue: any) => void;
  onCrewRoster?: (venue: any) => void;
  onToggleStandby?: (venue: any, nextOpen: boolean) => void;
  onToggleBlacklist?: (venue: any, nextBlacklisted: boolean, reason?: string) => void;
  onReportClosed?: (venue: any) => void;
  onClaimVenue?: (venue: any) => void;
  closureReportPending?: boolean;
  claimPending?: boolean;
  defaultExpanded?: boolean;
  isExpandedOverride?: boolean;
  userId?: string | null;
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
  activeBand = null,
  distanceAnchor = null,
  onEditVenue,
  onDeleteVenue,
  onPlayShow,
  onRentRoom,
  onCrewRoster,
  onToggleStandby,
  onToggleBlacklist,
  onReportClosed,
  onClaimVenue,
  closureReportPending = false,
  claimPending = false,
  defaultExpanded = false,
  isExpandedOverride,
  userId = null,
}: VenueReputationCardProps) {
  const [isExpanded, setIsExpanded] = useState<boolean>(defaultExpanded);
  const [showBlacklistForm, setShowBlacklistForm] = useState(false);
  const [blacklistReasonDraft, setBlacklistReasonDraft] = useState(venue.blacklist_reason || '');

  useEffect(() => {
    if (isExpandedOverride !== undefined) {
      setIsExpanded(isExpandedOverride);
    }
  }, [isExpandedOverride]);

  const pitchScopeId =
    userId !== undefined ? normalizeScopeId(userId) : resolveActiveAuthScopeId();

  const [pitchStatus, setPitchStatus] = useState<'none' | 'pending' | 'offered' | 'declined'>(() => {
    const saved = pitchScopeId
      ? readScopedStorageItem(`nexus_pitch_status_${venue.id}`, pitchScopeId)
      : null;
    if (saved) return saved as any;
    return 'none';
  });

  const [pitchDate, setPitchDate] = useState<string>(() => {
    const saved = pitchScopeId
      ? readScopedStorageItem(`nexus_pitch_date_${venue.id}`, pitchScopeId)
      : null;
    return saved || '';
  });

  useEffect(() => {
    if (!pitchScopeId) {
      setPitchStatus('none');
      setPitchDate('');
      return;
    }
    const savedStatus = readScopedStorageItem(`nexus_pitch_status_${venue.id}`, pitchScopeId);
    const savedDate = readScopedStorageItem(`nexus_pitch_date_${venue.id}`, pitchScopeId);
    setPitchStatus((savedStatus as 'none' | 'pending' | 'offered' | 'declined') || 'none');
    setPitchDate(savedDate || '');
  }, [pitchScopeId, venue.id]);

  const updatePitchStatus = (status: 'none' | 'pending' | 'offered' | 'declined') => {
    setPitchStatus(status);
    const activeScope =
      userId !== undefined ? normalizeScopeId(userId) : resolveActiveAuthScopeId();
    if (activeScope) {
      writeScopedStorageItem(`nexus_pitch_status_${venue.id}`, activeScope, status);
    }
    if (status === 'none') {
      setPitchDate('');
      if (activeScope) {
        removeScopedStorageItem(`nexus_pitch_date_${venue.id}`, activeScope);
      }
      return;
    }
    const today = new Date().toLocaleDateString(undefined, { month: '2-digit', day: '2-digit' });
    setPitchDate(today);
    if (activeScope) {
      writeScopedStorageItem(`nexus_pitch_date_${venue.id}`, activeScope, today);
    }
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
  const isClaimedLocked = isVenueClaimedOrLocked(venue);
  const editPermission = useMemo(
    () => canUserEditBlackBookVenue(venue, { userId: userId ?? null }),
    [venue, userId]
  );
  const canEditThisVenue = editPermission.allowed;
  const isCommunityStub = Boolean(
    !isClaimedLocked &&
      (venue.status === 'unclaimed' ||
        venue.status === 'unverified-stub' ||
        venue.source === 'auto_show_entry' ||
        venue.source === 'community_show_seed' ||
        venue.needs_enrichment === true)
  );

  const entries =
    venue.intelEntries && venue.intelEntries.length > 0
      ? venue.intelEntries
      : ['No intel yet. Be the first to contribute!'];

  const activeIdx =
    activeIntelIndex[venue.id] !== undefined
      ? Math.max(0, Math.min(activeIntelIndex[venue.id], entries.length - 1))
      : 0;

  const displayBuyerName = venue.talent_buyer || venue.buyers || '';
  const displayEmail = venue.booking_email || venue.email || resolvedBuyer?.email || '';
  const displayState = venue.state || venue.state_province || '';
  const displayAddress = venue.address || venue.fullAddress || venue.full_address || '';

  const operationalStatus = useMemo(
    () => getVenueOperationalStatus(venue),
    [venue.operational_status, venue.last_show_at]
  );

  const agePolicyLabel = useMemo(
    () => formatVenueAgePolicy(venue.age_policy),
    [venue.age_policy]
  );

  const contactFreshness = useMemo(
    () => getVenueContactFreshness(venue, Date.now(), Boolean(resolvedBuyer?.email)),
    [venue, resolvedBuyer?.email]
  );

  const bookingFormUrl = useMemo(
    () => normalizeSafeExternalUrl(venue.booking_form_url),
    [venue.booking_form_url]
  );

  const socialLinks = useMemo(
    () => extractVenueSocialLinks(venue.social_links).slice(0, 4),
    [venue.social_links]
  );

  const normalizedClaimStatus = String(venue.claim_status ?? '').trim().toLowerCase();
  const isClaimPending = claimPending || normalizedClaimStatus === 'pending';
  const isClaimVerified =
    isClaimedLocked || normalizedClaimStatus === 'claimed' || normalizedClaimStatus === 'verified';
  const showUpkeepBar =
    !isClaimedLocked &&
    (isCommunityStub || normalizedClaimStatus === 'unclaimed' || closureReportPending || isClaimPending);

  const genreFitResult = useMemo(
    () => computeVenueGenreFit(venue, activeBand),
    [venue, activeBand]
  );

  const distanceMiles = useMemo(
    () => getVenueDistanceMiles(venue, distanceAnchor),
    [venue, distanceAnchor]
  );

  const googleMapsUrl = useMemo(() => buildVenueGoogleMapsUrl(venue), [venue]);
  const contactAction = useMemo(
    () => buildVenueContactAction(venue, resolvedBuyer),
    [venue, resolvedBuyer]
  );

  const leftRailClass =
    isBlacklisted || isCriticalReputation
      ? 'bg-rose-500 shadow-[0_0_10px_rgba(244,63,94,0.45)]'
      : venue.place_type === 'studio'
        ? 'bg-purple-500 shadow-[0_0_10px_rgba(168,85,247,0.45)]'
        : venue.place_type === 'rehearsal'
          ? 'bg-sky-400 shadow-[0_0_10px_rgba(56,189,248,0.45)]'
          : 'bg-gradient-to-b from-emerald-400 to-cyan-400 shadow-[0_0_10px_rgba(16,185,129,0.4)]';

  const genreBadgeClasses =
    genreFitResult.tier === 'high'
      ? 'bg-emerald-500/15 border-emerald-400/45 text-emerald-300'
      : genreFitResult.tier === 'medium'
        ? 'bg-purple-500/15 border-purple-400/45 text-purple-200'
        : genreFitResult.tier === 'low'
          ? 'bg-cyan-500/15 border-cyan-400/40 text-cyan-200'
          : 'bg-zinc-900/90 border-zinc-700/80 text-zinc-300';

  const ratingAvg = useMemo(() => {
    const hasPayout = venue.payoutRating && venue.payoutRating > 0;
    const hasLoadIn = venue.loadInRating && venue.loadInRating > 0;
    if (!hasPayout && !hasLoadIn) return null;
    return hasPayout && hasLoadIn
      ? (venue.payoutRating + venue.loadInRating) / 2
      : venue.payoutRating || venue.loadInRating;
  }, [venue.payoutRating, venue.loadInRating]);

  const isSaved = savedVenueIds.includes(venue.id);

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.16 }}
      className={`relative max-w-[760px] mx-auto bg-[#090a0f] rounded-xl overflow-hidden border transition-colors ${
        isBlacklisted || isCriticalReputation || operationalStatus.key === 'closed'
          ? 'border-rose-500/60 shadow-[0_0_20px_rgba(244,63,94,0.14)]'
          : isStandbyOpen
            ? 'border-[#39ff14]/45 shadow-[0_0_18px_rgba(57,255,20,0.1)]'
            : isExpanded
              ? 'border-purple-500/60 shadow-[0_0_20px_rgba(168,85,247,0.2)]'
              : 'border-zinc-800/90 hover:border-[#39ff14]/40'
      }`}
    >
      {/* 3px Category-Colored Neon Left Rail */}
      <div
        aria-hidden="true"
        className={`absolute inset-y-0 left-0 w-[3px] z-10 ${leftRailClass}`}
      />

      {/* 1. Persistent Crimson Warning Banners (Manual Blacklist or Settlement Dispute) */}
      {isBlacklisted && (
        <div className="bg-rose-950/50 border-b border-rose-500/40 pl-4 pr-3.5 py-2 flex items-center justify-between gap-2 select-none">
          <div className="flex items-center gap-2 text-rose-400 font-mono font-bold text-[10px] tracking-wider uppercase min-w-0">
            <Ban className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">
              Blacklisted{venue.blacklist_reason ? `: ${venue.blacklist_reason}` : ''}
            </span>
          </div>
          {onToggleBlacklist && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onToggleBlacklist(venue, false, '');
              }}
              className="px-2 py-0.5 rounded border border-zinc-700 bg-[#090b11] hover:border-emerald-400/60 text-zinc-200 hover:text-emerald-300 font-mono text-[10px] font-bold uppercase whitespace-nowrap shrink-0 cursor-pointer flex items-center gap-1"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Restore</span>
            </button>
          )}
        </div>
      )}

      {isCriticalReputation && (
        <div className="bg-rose-950/45 border-b border-rose-500/35 pl-4 pr-3 py-1.5 text-center select-none">
          <div className="flex items-center justify-center gap-1.5 text-rose-400 font-mono font-bold text-[10px] tracking-wider uppercase">
            <AlertOctagon className="w-3.5 h-3.5 text-rose-400 shrink-0" />
            <span>Warning: Repeated Settlement Disputes Recorded</span>
          </div>
        </div>
      )}

      {/* Collapsed Card Face */}
      <div
        onClick={() => setIsExpanded((prev) => !prev)}
        className="pl-4 pr-3.5 sm:pl-5 sm:pr-4 py-3.5 cursor-pointer select-none hover:bg-[#111420]/70 transition-colors group/header space-y-2.5"
      >
        {/* Row 1: Full-Width Title + Safe Top-Right Bookmark & Expand Controls */}
        <div className="flex items-start justify-between gap-3">
          <h3 className="flex-1 min-w-0 text-left text-[15px] sm:text-[17px] font-bold font-display text-zinc-100 leading-snug break-words group-hover/header:text-purple-300 transition-colors">
            {venue.name}
          </h3>

          <div className="flex items-center gap-1.5 shrink-0" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                toggleSavedVenue(venue.id);
              }}
              disabled={bookmarkMutating === venue.id}
              aria-label={isSaved ? 'Remove Bookmark' : 'Bookmark Venue'}
              title={isSaved ? 'Remove Bookmark' : 'Bookmark to Profile'}
              className={`h-8 w-8 rounded-lg border flex items-center justify-center transition-colors cursor-pointer ${
                isSaved
                  ? 'bg-amber-500/20 border-amber-400/60 text-amber-300'
                  : 'bg-[#090b11] border-zinc-800 text-zinc-400 hover:text-amber-300 hover:border-zinc-700'
              }`}
            >
              <Star
                className={`w-3.5 h-3.5 ${isSaved ? 'fill-amber-400 text-amber-400' : ''}`}
              />
            </button>

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setIsExpanded((prev) => !prev);
              }}
              aria-label={isExpanded ? 'Collapse Card Details' : 'Expand Card Details'}
              title={isExpanded ? 'Collapse Card' : 'Expand Card Details'}
              className={`h-8 px-2.5 rounded-lg border flex items-center justify-center gap-1 font-mono text-[10px] font-bold uppercase tracking-wider transition-colors cursor-pointer whitespace-nowrap ${
                isExpanded
                  ? 'bg-purple-500/20 border-purple-400/60 text-purple-200'
                  : 'bg-[#090b11] border-zinc-800 text-zinc-300 hover:text-white hover:border-purple-500/50'
              }`}
            >
              <span className="hidden sm:inline">{isExpanded ? 'Less' : 'Expand'}</span>
              {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </button>
          </div>
        </div>

        {/* Row 2: Operational Trust, Age Policy, Freshness, Pitch Status, Category & Rating */}
        <div className="flex flex-wrap items-center gap-1.5 text-left">
          <span
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[10px] font-mono font-bold uppercase tracking-wider shrink-0 ${
              operationalStatus.key === 'active'
                ? 'bg-[#39ff14]/10 border-[#39ff14]/45 text-[#39ff14]'
                : operationalStatus.key === 'temp_closed'
                  ? 'bg-amber-500/15 border-amber-400/50 text-amber-300'
                  : operationalStatus.key === 'closed'
                    ? 'bg-rose-950/55 border-rose-500/50 text-rose-300'
                    : 'bg-zinc-900/90 border-zinc-700/80 text-zinc-400'
            }`}
          >
            <span
              className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                operationalStatus.key === 'active'
                  ? 'bg-[#39ff14]'
                  : operationalStatus.key === 'temp_closed'
                    ? 'bg-amber-400'
                    : operationalStatus.key === 'closed'
                      ? 'bg-rose-400'
                      : 'bg-zinc-500'
              }`}
            />
            <span>{operationalStatus.label}</span>
          </span>

          {agePolicyLabel && (
            <span className="inline-flex items-center px-2 py-0.5 rounded border border-zinc-700/80 bg-zinc-900/90 text-zinc-200 text-[10px] font-mono font-bold uppercase tracking-wider shrink-0">
              {agePolicyLabel}
            </span>
          )}

          {contactFreshness && (
            <span
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[10px] font-mono font-semibold uppercase tracking-wider shrink-0 ${
                contactFreshness.status === 'fresh'
                  ? 'bg-emerald-500/10 border-emerald-500/35 text-emerald-300'
                  : contactFreshness.status === 'stale'
                    ? 'bg-amber-500/15 border-amber-400/50 text-amber-300'
                    : 'bg-zinc-900/90 border-zinc-700/80 text-zinc-400'
              }`}
            >
              {contactFreshness.status === 'fresh' ? (
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0" />
              ) : contactFreshness.status === 'stale' ? (
                <Clock className="w-3 h-3 text-amber-300 shrink-0" />
              ) : null}
              <span>
                {contactFreshness.status === 'fresh' ? 'Verified Contact' : contactFreshness.label}
              </span>
            </span>
          )}

          {pitchStatus !== 'none' && (
            <span
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[10px] font-mono font-bold uppercase tracking-wider tabular-nums shrink-0 ${
                pitchStatus === 'offered'
                  ? 'bg-[#39ff14]/12 border-[#39ff14]/45 text-[#39ff14]'
                  : pitchStatus === 'declined'
                    ? 'bg-rose-950/45 border-rose-500/40 text-rose-300'
                    : 'bg-zinc-900 border-zinc-600/80 text-zinc-200'
              }`}
            >
              {pitchStatus === 'pending' && `Pitched${pitchDate ? ` · ${pitchDate}` : ''}`}
              {pitchStatus === 'offered' && `Offered${pitchDate ? ` · ${pitchDate}` : ''}`}
              {pitchStatus === 'declined' && `Passed${pitchDate ? ` · ${pitchDate}` : ''}`}
            </span>
          )}

          {isClaimVerified && (
            <span className="inline-flex items-center gap-1 bg-[#39ff14]/10 border border-[#39ff14]/40 text-[#39ff14] px-2 py-0.5 rounded text-[10px] font-mono font-bold uppercase tracking-wider shrink-0">
              <BadgeCheck className="w-3 h-3 shrink-0" />
              Verified Owner
            </span>
          )}

          {(!isCommunityStub || genreFitResult.hasMetadata) && (
            <span
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[10px] font-mono font-bold uppercase tracking-wider shrink-0 ${genreBadgeClasses}`}
            >
              {genreFitResult.tier === 'verified' ? (
                <ShieldCheck className="w-3 h-3 text-cyan-400 shrink-0" />
              ) : null}
              <span className="tabular-nums">{genreFitResult.label}</span>
            </span>
          )}

          {isCommunityStub && (
            <span className="inline-flex items-center gap-1 bg-amber-500/15 border border-amber-400/50 text-amber-300 px-2 py-0.5 rounded text-[10px] font-mono font-bold uppercase tracking-wider shrink-0">
              Unclaimed · Needs Details
            </span>
          )}

          {venue.place_type === 'studio' ? (
            <span className="inline-flex items-center gap-1 bg-purple-500/12 border border-purple-500/35 text-purple-300 px-2 py-0.5 rounded text-[10px] font-mono font-semibold uppercase tracking-wider shrink-0">
              <Mic2 className="w-3 h-3 text-purple-400" />
              Studio
            </span>
          ) : venue.place_type === 'rehearsal' ? (
            <span className="inline-flex items-center gap-1 bg-sky-500/12 border border-sky-400/35 text-sky-300 px-2 py-0.5 rounded text-[10px] font-mono font-semibold uppercase tracking-wider shrink-0">
              <Music className="w-3 h-3 text-sky-400" />
              Rehearsal
            </span>
          ) : venue.place_type === 'other' ? (
            <span className="inline-flex items-center gap-1 bg-zinc-900 border border-zinc-700 text-zinc-300 px-2 py-0.5 rounded text-[10px] font-mono font-semibold uppercase tracking-wider shrink-0">
              <Building2 className="w-3 h-3 text-zinc-400" />
              Landmark
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 bg-emerald-500/10 border border-emerald-400/30 text-emerald-300 px-2 py-0.5 rounded text-[10px] font-mono font-semibold uppercase tracking-wider shrink-0">
              Live Stage
            </span>
          )}

          {isStandbyOpen && (
            <span className="inline-flex items-center gap-1 bg-cyan-500/15 border border-cyan-400/50 text-cyan-300 px-2 py-0.5 rounded text-[10px] font-mono font-bold uppercase tracking-wider shrink-0">
              <Radio className="w-3 h-3" />
              Stand By Open
            </span>
          )}

          {ratingAvg !== null && (
            <span className="inline-flex items-center gap-1 bg-zinc-900/90 border border-zinc-700/80 text-amber-300 px-2 py-0.5 rounded text-[10px] font-mono font-bold tabular-nums shrink-0">
              <Star className="w-3 h-3 fill-amber-400 text-amber-400" />
              {Number(ratingAvg).toFixed(1)}
            </span>
          )}
        </div>

        {/* Row 3: Location • Distance • Capacity Metadata */}
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-zinc-400 font-mono tabular-nums text-left">
          <span className="inline-flex items-center gap-1.5 min-w-0">
            <MapPin className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
            <span className="text-zinc-300">
              {venue.city || 'Unknown City'}
              {displayState ? `, ${displayState}` : ''}
              {venue.country && venue.country !== 'USA' ? `, ${venue.country}` : ''}
            </span>
          </span>

          {displayAddress && (
            <span className="text-zinc-500 truncate max-w-[260px]">
              · {displayAddress}
            </span>
          )}

          {distanceMiles !== null && (
            <span className="text-cyan-300 font-semibold">
              · {distanceMiles < 10 ? distanceMiles.toFixed(1) : distanceMiles.toFixed(0)} mi
            </span>
          )}

          {venue.capacity > 0 && (
            <span className="inline-flex items-center gap-1 text-zinc-300">
              <span className="text-zinc-600">·</span>
              <Users className="w-3 h-3 text-zinc-500 shrink-0" />
              {venue.capacity} CAP
            </span>
          )}
        </div>

        {/* Row 4: 1-Tap Field Action Chips (Map, Contact, Booking Form, Socials, Stage Hold) */}
        <div
          className="flex flex-wrap items-center gap-2 pt-1"
          onClick={(e) => e.stopPropagation()}
        >
          {googleMapsUrl && (
            <a
              href={googleMapsUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="px-2.5 py-1.5 rounded-lg bg-[#090b11] hover:bg-cyan-500/10 border border-zinc-800 hover:border-cyan-400/50 text-cyan-300 font-mono text-[10px] font-bold uppercase tracking-wider inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
            >
              <Navigation className="w-3 h-3 shrink-0" />
              <span>Map</span>
            </a>
          )}

          {contactAction && (
            <a
              href={contactAction.href}
              title={contactAction.value}
              className="px-2.5 py-1.5 rounded-lg bg-[#090b11] hover:bg-purple-500/10 border border-zinc-800 hover:border-purple-400/50 text-zinc-200 hover:text-purple-200 font-mono text-[10px] font-bold uppercase tracking-wider inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
            >
              {contactAction.type === 'email' ? (
                <Mail className="w-3 h-3 text-purple-400 shrink-0" />
              ) : (
                <Phone className="w-3 h-3 text-emerald-400 shrink-0" />
              )}
              <span>{contactAction.label}</span>
            </a>
          )}

          {bookingFormUrl && (
            <a
              href={bookingFormUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="px-2.5 py-1.5 rounded-lg bg-[#090b11] hover:bg-[#39ff14]/10 border border-[#39ff14]/40 text-[#39ff14] font-mono text-[10px] font-bold uppercase tracking-wider inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
            >
              <FileText className="w-3 h-3 shrink-0" />
              <span>Booking Form</span>
              <ExternalLink className="w-2.5 h-2.5 opacity-80 shrink-0" />
            </a>
          )}

          {socialLinks.map((social) => (
            <a
              key={`${social.platform}-${social.url}`}
              href={social.url}
              target="_blank"
              rel="noopener noreferrer"
              title={social.url}
              className="px-2 py-1.5 rounded-lg bg-[#090b11] hover:bg-zinc-800 border border-zinc-800 hover:border-zinc-600 text-zinc-300 hover:text-white font-mono text-[10px] font-bold uppercase tracking-wider inline-flex items-center gap-1 transition-colors whitespace-nowrap shrink-0"
            >
              <Globe className="w-3 h-3 text-zinc-400 shrink-0" />
              <span>{social.label}</span>
            </a>
          ))}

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
            className="px-3 py-1.5 rounded-lg bg-[#39ff14]/12 hover:bg-[#39ff14]/20 border border-[#39ff14]/45 text-[#39ff14] font-mono text-[10px] font-bold uppercase tracking-wider inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <Send className="w-3 h-3 shrink-0" />
            <span>Stage Hold / Inquire</span>
          </button>
        </div>

        {/* Compact Community Upkeep Row on Unclaimed / Community Stub / Pending Flags */}
        {showUpkeepBar && (
          <div
            className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-zinc-800/80"
            onClick={(e) => e.stopPropagation()}
          >
            <span className="text-[10px] font-mono uppercase tracking-wider text-zinc-400">
              {closureReportPending
                ? 'Closure report queued for review'
                : isClaimPending
                  ? 'Ownership claim under review'
                  : 'Unclaimed · Community Upkeep'}
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => handleOpenSuggestion(venue)}
                className="px-2 py-1 rounded-md bg-[#111420] hover:bg-zinc-800 border border-zinc-700 hover:border-amber-400/50 text-zinc-200 hover:text-amber-300 font-mono text-[10px] font-bold uppercase tracking-wider inline-flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Edit2 className="w-2.5 h-2.5 shrink-0" />
                <span>Fix Contact</span>
              </button>

              {closureReportPending ? (
                <span className="px-2 py-1 rounded-md bg-rose-950/45 border border-rose-500/40 text-rose-300 font-mono text-[10px] font-bold uppercase tracking-wider inline-flex items-center gap-1 whitespace-nowrap">
                  <Flag className="w-2.5 h-2.5 shrink-0" />
                  <span>Closure Pending</span>
                </span>
              ) : onReportClosed ? (
                <button
                  type="button"
                  onClick={() => onReportClosed(venue)}
                  className="px-2 py-1 rounded-md bg-[#111420] hover:bg-rose-950/45 border border-zinc-700 hover:border-rose-500/50 text-zinc-300 hover:text-rose-300 font-mono text-[10px] font-bold uppercase tracking-wider inline-flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Flag className="w-2.5 h-2.5 shrink-0" />
                  <span>Report Closed</span>
                </button>
              ) : null}

              {isClaimPending ? (
                <span className="px-2 py-1 rounded-md bg-amber-500/15 border border-amber-400/45 text-amber-300 font-mono text-[10px] font-bold uppercase tracking-wider inline-flex items-center gap-1 whitespace-nowrap">
                  <BadgeCheck className="w-2.5 h-2.5 shrink-0" />
                  <span>Claim Pending</span>
                </span>
              ) : !isClaimVerified && onClaimVenue ? (
                <button
                  type="button"
                  onClick={() => onClaimVenue(venue)}
                  className="px-2 py-1 rounded-md bg-[#111420] hover:bg-[#39ff14]/15 border border-zinc-700 hover:border-[#39ff14]/50 text-zinc-200 hover:text-[#39ff14] font-mono text-[10px] font-bold uppercase tracking-wider inline-flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <BadgeCheck className="w-2.5 h-2.5 shrink-0" />
                  <span>Claim Venue</span>
                </button>
              ) : null}
            </div>
          </div>
        )}
      </div>

      {/* Accordion Expandable Details Drawer */}
      <AnimatePresence initial={false}>
        {isExpanded && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.2, ease: 'easeInOut' }}
            className="overflow-hidden border-t border-zinc-800/90"
          >
            {/* Inline Crimson Blacklist Reason Form */}
            {showBlacklistForm && onToggleBlacklist && !isBlacklisted && (
              <div
                className="pl-5 pr-4 py-3 bg-rose-950/35 border-b border-rose-500/35 space-y-2 text-left"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="flex items-center justify-between text-[10px] font-mono font-bold uppercase tracking-wider text-rose-400">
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
                    className="flex-1 bg-[#090b11] border border-rose-500/40 rounded-lg px-2.5 py-1.5 text-xs font-mono text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-rose-400"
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
                    className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-mono text-[10px] font-bold uppercase tracking-wider whitespace-nowrap cursor-pointer"
                  >
                    Confirm Block
                  </button>
                </div>
              </div>
            )}

            {/* Auto-Stub Completion Prompt */}
            {isCommunityStub && onEditVenue && (
              <div
                className="pl-5 pr-4 py-2.5 bg-amber-500/10 border-b border-amber-400/30 flex flex-wrap items-center justify-between gap-2 text-left"
                onClick={(e) => e.stopPropagation()}
              >
                <span className="text-[11px] font-mono text-amber-200">
                  Stub auto-added from Community Shows — missing contact, capacity, or specs.
                </span>
                <button
                  type="button"
                  onClick={() => onEditVenue(venue)}
                  className="px-2.5 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/60 text-amber-200 font-mono text-[10px] font-bold uppercase tracking-wider inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Edit2 className="w-3 h-3 shrink-0" />
                  <span>Complete Venue Info</span>
                </button>
              </div>
            )}

            {/* Standby Notes Callout */}
            {isStandbyOpen && venue.standby_notes && (
              <div className="pl-5 pr-4 py-2 bg-cyan-500/10 border-b border-cyan-400/25 text-left text-[11px] font-mono text-cyan-300">
                STANDBY WINDOW: {venue.standby_notes}
              </div>
            )}

            {/* Talent Buyer & Contact Row */}
            <div className="pl-5 pr-4 py-3 bg-[#090b11] border-b border-zinc-800/70">
              <div className="font-mono text-xs flex flex-col gap-1 text-left bg-[#111420] p-2.5 rounded-lg border border-zinc-800">
                <div className="text-zinc-500 text-[10px] uppercase tracking-wider flex items-center justify-between gap-1.5">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span>{venue.place_type === 'studio' ? 'Studio Contact:' : 'Talent Buyer:'}</span>
                    {displayBuyerName || displayEmail || resolvedBuyer ? (
                      <TalentBuyerRow
                        buyerName={displayBuyerName}
                        venueEmail={displayEmail}
                        venueName={venue.name}
                        verifiedBuyer={resolvedBuyer}
                        onBuyerClick={onBuyerClick}
                        triggerNotification={triggerNotification}
                      />
                    ) : (
                      <span className="text-zinc-500 italic normal-case">No contact listed</span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => handleOpenSuggestion(venue)}
                    className="text-zinc-500 hover:text-cyan-300 transition-colors cursor-pointer p-1"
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
                        className="text-[11px] text-cyan-300 hover:underline flex items-center gap-1 font-mono truncate"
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
                <div className="mt-2.5 p-2 bg-rose-950/35 border border-rose-500/35 rounded font-mono text-[10px] text-rose-300 flex items-center justify-between gap-2">
                  <span className="font-bold uppercase tracking-wide flex items-center gap-1">
                    <AlertOctagon className="w-3.5 h-3.5" />
                    Reported Payment Defaults Ledger
                  </span>
                  <span className="bg-rose-500/20 text-rose-200 px-2 py-0.5 rounded font-bold border border-rose-500/40 tabular-nums">
                    {paymentDefaultsCount} Defaults
                  </span>
                </div>
              )}
            </div>

            {/* Crew Intel Card */}
            <div className="pl-5 pr-4 py-4 bg-[#0b0d14]">
              <div className="flex items-center justify-between mb-3 select-none">
                <div className="text-xs font-mono text-zinc-400 uppercase tracking-widest flex items-center gap-1.5">
                  <Star className="w-3.5 h-3.5 text-amber-400" /> Crew Intel
                </div>
                <div className="flex items-center gap-3 text-xs font-mono tabular-nums">
                  <div className="hidden sm:flex items-center gap-1">
                    <span className="text-zinc-500">Payout:</span>
                    <span
                      className={
                        typeof venue.payoutRating === 'number' && venue.payoutRating >= 4.5
                          ? 'text-emerald-300'
                          : typeof venue.payoutRating === 'number' && venue.payoutRating > 0
                            ? 'text-amber-300'
                            : 'text-zinc-500'
                      }
                    >
                      {typeof venue.payoutRating === 'number' && venue.payoutRating > 0
                        ? Number(venue.payoutRating).toFixed(1)
                        : 'N/A'}
                    </span>
                  </div>
                  <div className="hidden sm:flex items-center gap-1">
                    <span className="text-zinc-500">Load-in:</span>
                    <span
                      className={
                        typeof venue.loadInRating === 'number' && venue.loadInRating >= 4.0
                          ? 'text-emerald-300'
                          : typeof venue.loadInRating === 'number' && venue.loadInRating > 0 && venue.loadInRating <= 3.0
                            ? 'text-rose-400'
                            : typeof venue.loadInRating === 'number' && venue.loadInRating > 0
                              ? 'text-amber-300'
                              : 'text-zinc-500'
                      }
                    >
                      {typeof venue.loadInRating === 'number' && venue.loadInRating > 0
                        ? Number(venue.loadInRating).toFixed(1)
                        : 'N/A'}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setIntelVenueId(venue.id)}
                    className="bg-amber-500/10 text-amber-300 border border-amber-500/35 px-2.5 py-1 rounded text-[10px] hover:bg-amber-500/20 transition-colors uppercase cursor-pointer flex items-center gap-1 font-bold font-mono whitespace-nowrap"
                  >
                    <Plus className="w-3 h-3" /> Add Intel
                  </button>
                </div>
              </div>

              <div
                data-no-swipe-back={entries.length > 1 ? 'true' : undefined}
                className="relative p-3 bg-[#111420] rounded-lg border border-cyan-500/30 flex flex-col gap-2 min-h-[72px] text-left touch-pan-y"
                onTouchStart={onTouchStart}
                onTouchMove={onTouchMove}
                onTouchEnd={() => onTouchEndHandler(venue.id, entries.length)}
              >
                <div className="flex gap-2 text-xs text-zinc-100 font-mono">
                  <MessageSquare className="w-4 h-4 text-cyan-400 shrink-0 mt-0.5" />
                  <p className="leading-relaxed text-zinc-200 font-semibold text-[11px] select-text whitespace-pre-wrap flex-grow pr-14">
                    {entries[activeIdx]}
                  </p>
                </div>

                {entries.length > 1 && (
                  <div className="absolute right-2 bottom-2 flex items-center gap-1 bg-[#090b11] border border-zinc-800 rounded px-1.5 py-0.5 text-[10px] font-mono tabular-nums select-none">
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
                  Logged by {venue.created_by || 'SYSTEM'} · Last edit {venue.updated_by || 'SYSTEM'}
                </span>
              </div>
            </div>

            {/* 4-Button Action Strip + Pitch Progression + Safe Management Controls */}
            <div className="pl-5 pr-4 py-4 bg-[#090b11] border-t border-zinc-800/80 space-y-3">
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
                  className="px-3 py-2.5 rounded-lg bg-purple-500/20 hover:bg-purple-500/30 border border-purple-400/60 text-purple-100 font-mono font-bold text-[10px] uppercase tracking-wider flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Send className="w-3.5 h-3.5 text-purple-300 shrink-0" />
                  <span>Play a Show</span>
                </button>

                <button
                  type="button"
                  onClick={() => onRentRoom && onRentRoom(venue)}
                  className="px-3 py-2.5 rounded-lg bg-[#111420] hover:bg-zinc-800 border border-zinc-700 text-zinc-200 font-mono font-bold text-[10px] uppercase tracking-wider flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <KeyRound className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                  <span>Rent Room</span>
                </button>

                <button
                  type="button"
                  onClick={() => onCrewRoster && onCrewRoster(venue)}
                  className="px-3 py-2.5 rounded-lg bg-[#111420] hover:bg-zinc-800 border border-zinc-700 text-zinc-200 font-mono font-bold text-[10px] uppercase tracking-wider flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Wrench className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                  <span>Crew Roster</span>
                </button>

                <button
                  type="button"
                  onClick={() => onToggleStandby && onToggleStandby(venue, !isStandbyOpen)}
                  className={`px-3 py-2.5 rounded-lg border font-mono font-bold text-[10px] uppercase tracking-wider flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                    isStandbyOpen
                      ? 'bg-emerald-500/20 border-emerald-400 text-emerald-300'
                      : 'bg-[#111420] hover:bg-zinc-800 border-zinc-700 text-zinc-300 hover:border-cyan-400/50'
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
                      ? 'w-full flex items-center justify-center bg-[#111420] text-zinc-300 border border-zinc-700 py-2 rounded-lg font-mono font-bold tracking-widest uppercase text-[10px] cursor-pointer'
                      : pitchStatus === 'offered'
                        ? 'w-full flex items-center justify-center bg-emerald-500/15 text-emerald-300 border border-emerald-400/40 py-2 rounded-lg font-mono font-bold tracking-widest uppercase text-[10px] cursor-pointer'
                        : 'w-full flex items-center justify-center bg-rose-950/35 text-rose-300 border border-rose-500/35 py-2 rounded-lg font-mono font-bold tracking-widest uppercase text-[10px] cursor-pointer'
                  }
                >
                  {pitchStatus === 'pending' && `Pitch Sent (${pitchDate}) — Tap to Advance`}
                  {pitchStatus === 'offered' && 'Date Offered — Tap to Advance'}
                  {pitchStatus === 'declined' && 'Passed — Tap to Reset'}
                </button>
              )}

              {/* Edit, Flag / Blacklist, and Move to Trash safely housed inside Expanded Drawer */}
              {(onEditVenue || onToggleBlacklist || onDeleteVenue) && (
                <div className="pt-2.5 border-t border-zinc-800/80 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[10px] font-mono uppercase tracking-wider text-zinc-500">
                    Directory Controls
                  </span>
                  <div className="flex flex-wrap items-center gap-2">
                    {onEditVenue && canEditThisVenue && (
                      <button
                        type="button"
                        onClick={() => onEditVenue(venue)}
                        className="px-2.5 py-1.5 rounded-lg border border-zinc-700 bg-[#111420] hover:border-purple-400/60 text-zinc-200 hover:text-white font-mono text-[10px] font-bold uppercase tracking-wider flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <Edit2 className="w-3 h-3 text-purple-300" />
                        <span>Edit Place</span>
                      </button>
                    )}

                    {isClaimedLocked && !canEditThisVenue && (
                      <span
                        title="Claimed and locked by verified venue owner — use Suggest Correction to propose updates."
                        className="px-2.5 py-1.5 rounded-lg border border-amber-500/30 bg-amber-500/10 text-amber-300 font-mono text-[10px] font-bold uppercase tracking-wider flex items-center gap-1.5 whitespace-nowrap"
                      >
                        <Lock className="w-3 h-3" />
                        <span>Claimed · Locked</span>
                      </span>
                    )}

                    {onToggleBlacklist && (
                      <button
                        type="button"
                        onClick={() => {
                          if (isBlacklisted) {
                            onToggleBlacklist(venue, false, '');
                          } else {
                            setShowBlacklistForm((prev) => !prev);
                          }
                        }}
                        className={`px-2.5 py-1.5 rounded-lg border font-mono text-[10px] font-bold uppercase tracking-wider flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                          isBlacklisted
                            ? 'border-emerald-400/50 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20'
                            : 'border-rose-500/40 bg-[#111420] text-rose-300 hover:bg-rose-500/15 hover:border-rose-400'
                        }`}
                      >
                        {isBlacklisted ? (
                          <>
                            <RotateCcw className="w-3 h-3" />
                            <span>Restore</span>
                          </>
                        ) : (
                          <>
                            <Ban className="w-3 h-3" />
                            <span>Flag / Blacklist</span>
                          </>
                        )}
                      </button>
                    )}

                    {onDeleteVenue && canEditThisVenue && (
                      <button
                        type="button"
                        onClick={() => onDeleteVenue(venue.id, venue.name, venue)}
                        className="px-2.5 py-1.5 rounded-lg border border-rose-500/35 bg-[#111420] hover:bg-rose-500/15 hover:border-rose-400 text-rose-300 font-mono text-[10px] font-bold uppercase tracking-wider flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <Trash2 className="w-3 h-3" />
                        <span>Move to Trash</span>
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}
