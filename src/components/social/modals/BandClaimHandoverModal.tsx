import React, { useEffect, useMemo, useState } from 'react';
import {
  X,
  ShieldCheck,
  RefreshCw,
  CheckCircle2,
  ArrowRight,
  ArrowLeft,
  Copy,
  Check,
  Clock,
  Lock,
  Layers,
  AlertCircle,
  Mail,
  Link2,
  UserCheck,
  Users,
  Sparkles,
  XCircle,
} from 'lucide-react';
import { CommunityBandRecord, LineupMember, communityBandManager } from '../../../lib/communityBands';
import { resolveBandStatus, getBandStatusLabel, getBandStatusBadgeClass } from '../../../utils/bandProfileUtils';
import {
  generateBandClaimToken,
  isBandClaimPending,
  isBandVerified,
  isLineupMemberClaimed,
} from '../../../utils/bandClaimUtils';
import { authFetch } from '../../../utils/apiConfig';

interface BandClaimHandoverModalProps {
  isOpen: boolean;
  onClose: () => void;
  bandRecord: CommunityBandRecord;
  currentUserId: string;
  userProfile?: any;
  onClaimSuccess: (claimedBand: CommunityBandRecord) => void;
  triggerNotification?: (msg: string) => void;
  initialLineupSlotId?: string | null;
  initialLineupSlotIndex?: number | null;
  initialLineupSlotName?: string | null;
  isBandOwner?: boolean;
  pendingLineupClaims?: any[];
  onLineupClaimsUpdated?: () => void;
}

interface RosterSlotOption {
  id: string | null;
  index: number;
  name: string;
  role: string;
  claimed: boolean;
  stageName?: string | null;
}

const BAND_ROLE_OPTIONS = [
  'Vocals',
  'Guitar',
  'Bass',
  'Drums',
  'Manager',
  'Other Member',
];

export const BandClaimHandoverModal: React.FC<BandClaimHandoverModalProps> = ({
  isOpen,
  onClose,
  bandRecord,
  currentUserId,
  userProfile,
  onClaimSuccess,
  triggerNotification,
  initialLineupSlotId = null,
  initialLineupSlotIndex = null,
  initialLineupSlotName = null,
  isBandOwner = false,
  pendingLineupClaims = [],
  onLineupClaimsUpdated,
}) => {
  const [step, setStep] = useState<1 | 2>(1);
  const [selectionMode, setSelectionMode] = useState<'slot' | 'not_listed'>('not_listed');
  const [selectedSlotIndex, setSelectedSlotIndex] = useState<number | null>(null);
  const [stageName, setStageName] = useState<string>('');
  const [keepExistingLineupName, setKeepExistingLineupName] = useState<boolean>(true);

  const [bandRole, setBandRole] = useState<string>('Vocals');
  const [customRole, setCustomRole] = useState<string>('');
  const [contactEmail, setContactEmail] = useState<string>('');
  const [bandcampUrl, setBandcampUrl] = useState<string>('');
  const [instagramUrl, setInstagramUrl] = useState<string>('');
  const [facebookUrl, setFacebookUrl] = useState<string>('');
  const [metalArchivesUrl, setMetalArchivesUrl] = useState<string>('');
  const [proofNotes, setProofNotes] = useState<string>('');
  const [claimToken, setClaimToken] = useState<string>(() => generateBandClaimToken());
  const [copiedToken, setCopiedToken] = useState<boolean>(false);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [submittedRecord, setSubmittedRecord] = useState<CommunityBandRecord | null>(null);
  const [submittedClaimType, setSubmittedClaimType] = useState<'band_ownership' | 'lineup_member'>('band_ownership');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Band owner inline review state for pending bandmate lineup claims
  const [ownerPendingClaims, setOwnerPendingClaims] = useState<any[]>([]);
  const [ownerKeepNameMap, setOwnerKeepNameMap] = useState<Record<string, boolean>>({});
  const [ownerBusyClaimId, setOwnerBusyClaimId] = useState<string | null>(null);

  const resolvedUserId = useMemo(() => {
    const raw = String(userProfile?.id || currentUserId || '').trim();
    if (!raw || raw === 'guest' || raw === 'official_claimant') return '';
    return raw;
  }, [userProfile?.id, currentUserId]);

  const accountDisplayName = useMemo(() => {
    return (
      String(
        userProfile?.full_name ||
          userProfile?.name ||
          userProfile?.display_name ||
          userProfile?.username ||
          ''
      ).trim() || 'Your Account Name'
    );
  }, [userProfile]);

  const alreadyVerified = useMemo(() => isBandVerified(bandRecord), [bandRecord]);
  const alreadyPending = useMemo(() => isBandClaimPending(bandRecord), [bandRecord]);

  const rosterSlots: RosterSlotOption[] = useMemo(() => {
    const raw = Array.isArray(bandRecord?.lineup) ? (bandRecord.lineup as LineupMember[]) : [];
    return raw
      .map((member, idx) => ({
        id: member?.id ? String(member.id) : null,
        index: idx,
        name: String(member?.name || '').trim(),
        role: String(member?.role || 'Musician').trim() || 'Musician',
        claimed: isLineupMemberClaimed(member),
        stageName: member?.stage_name || member?.alias || null,
      }))
      .filter((slot) => Boolean(slot.name));
  }, [bandRecord?.lineup]);

  const unclaimedSlots = useMemo(
    () => rosterSlots.filter((slot) => !slot.claimed),
    [rosterSlots]
  );

  const selectedSlot = useMemo(() => {
    if (selectionMode !== 'slot' || selectedSlotIndex === null) return null;
    return rosterSlots.find((s) => s.index === selectedSlotIndex) || null;
  }, [selectionMode, selectedSlotIndex, rosterSlots]);

  const mergedPendingLineupClaims = useMemo(() => {
    const map = new Map<string, any>();
    const combined = [
      ...(Array.isArray(pendingLineupClaims) ? pendingLineupClaims : []),
      ...(Array.isArray(bandRecord?.pending_lineup_claims) ? bandRecord.pending_lineup_claims : []),
    ];
    for (const c of combined) {
      if (!c) continue;
      if (c.verification_status && c.verification_status !== 'pending_verification') continue;
      const key = String(
        c.claim_id || `${c.claimed_by_user_id || ''}:${c.lineup_slot_id || (c.lineup_slot_index ?? c.lineup_slot_name) || ''}`
      );
      if (!map.has(key)) map.set(key, c);
    }
    return Array.from(map.values());
  }, [pendingLineupClaims, bandRecord?.pending_lineup_claims]);

  useEffect(() => {
    if (!isOpen) return;
    setStep(1);
    setErrorMsg(null);
    setSubmittedRecord(null);
    setCopiedToken(false);
    setClaimToken(generateBandClaimToken());
    setContactEmail(String(userProfile?.email || '').trim());
    setBandcampUrl(String(bandRecord?.bandcamp_url || bandRecord?.bandcamp || '').trim());
    setInstagramUrl(String((bandRecord as any)?.instagram || '').trim());
    setFacebookUrl(String((bandRecord as any)?.facebook_url || (bandRecord as any)?.facebook || '').trim());
    setMetalArchivesUrl(String(bandRecord?.metal_archives_url || bandRecord?.metal_archives || '').trim());
    setProofNotes('');
    setStageName('');
    setKeepExistingLineupName(true);

    // Sync pending bandmate claims for owner inline review
    setOwnerPendingClaims(mergedPendingLineupClaims);
    const nextKeepMap: Record<string, boolean> = {};
    for (const c of mergedPendingLineupClaims) {
      const k = String(c.claim_id || `${c.claimed_by_user_id || ''}:${c.lineup_slot_name || ''}`);
      nextKeepMap[k] = c.keep_existing_lineup_name !== false;
    }
    setOwnerKeepNameMap(nextKeepMap);

    // Pre-select matching roster slot if opened from a specific lineup member click
    let matchedSlot: RosterSlotOption | null = null;
    if (initialLineupSlotId) {
      matchedSlot = unclaimedSlots.find((s) => s.id && s.id === initialLineupSlotId) || null;
    }
    if (!matchedSlot && typeof initialLineupSlotIndex === 'number' && initialLineupSlotIndex >= 0) {
      matchedSlot = unclaimedSlots.find((s) => s.index === initialLineupSlotIndex) || null;
    }
    if (!matchedSlot && initialLineupSlotName) {
      const needle = initialLineupSlotName.trim().toLowerCase();
      matchedSlot = unclaimedSlots.find((s) => s.name.toLowerCase() === needle) || null;
    }

    if (matchedSlot) {
      setSelectionMode('slot');
      setSelectedSlotIndex(matchedSlot.index);
      const standardRole = BAND_ROLE_OPTIONS.find(
        (opt) => opt.toLowerCase() === matchedSlot!.role.toLowerCase()
      );
      if (standardRole) {
        setBandRole(standardRole);
        setCustomRole('');
      } else {
        setBandRole('Other Member');
        setCustomRole(matchedSlot.role);
      }
    } else if (unclaimedSlots.length > 0 && alreadyVerified) {
      setSelectionMode('slot');
      setSelectedSlotIndex(unclaimedSlots[0].index);
      const firstRole = unclaimedSlots[0].role;
      const standardRole = BAND_ROLE_OPTIONS.find(
        (opt) => opt.toLowerCase() === firstRole.toLowerCase()
      );
      if (standardRole) {
        setBandRole(standardRole);
        setCustomRole('');
      } else {
        setBandRole('Other Member');
        setCustomRole(firstRole);
      }
    } else {
      setSelectionMode('not_listed');
      setSelectedSlotIndex(null);
      setBandRole('Vocals');
      setCustomRole('');
    }
  }, [
    isOpen,
    bandRecord?.id,
    initialLineupSlotId,
    initialLineupSlotIndex,
    initialLineupSlotName,
    alreadyVerified,
  ]);

  if (!isOpen) return null;

  const effectiveRole =
    selectionMode === 'slot' && selectedSlot
      ? selectedSlot.role
      : bandRole === 'Other Member'
        ? customRole.trim()
        : bandRole;

  const activeClaimType: 'band_ownership' | 'lineup_member' = alreadyVerified
    ? 'lineup_member'
    : 'band_ownership';

  const handleSelectRosterSlot = (slot: RosterSlotOption) => {
    setSelectionMode('slot');
    setSelectedSlotIndex(slot.index);
    setKeepExistingLineupName(true);
    setErrorMsg(null);
    const standardRole = BAND_ROLE_OPTIONS.find(
      (opt) => opt.toLowerCase() === slot.role.toLowerCase()
    );
    if (standardRole) {
      setBandRole(standardRole);
      setCustomRole('');
    } else {
      setBandRole('Other Member');
      setCustomRole(slot.role);
    }
  };

  const handleSelectNotListed = () => {
    setSelectionMode('not_listed');
    setSelectedSlotIndex(null);
    setErrorMsg(null);
  };

  const validateStep1 = (): string | null => {
    if (selectionMode === 'slot' && !selectedSlot) {
      return 'Select your name from the lineup or choose "I\'m not listed yet".';
    }
    if (!effectiveRole) {
      return 'Please select or enter your role in the band.';
    }
    return null;
  };

  const validateStep2 = (): string | null => {
    const cleanEmail = contactEmail.trim();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return 'Please enter a valid contact email.';
    }
    const hasLink = Boolean(
      bandcampUrl.trim() ||
        instagramUrl.trim() ||
        facebookUrl.trim() ||
        metalArchivesUrl.trim()
    );
    const hasProofNote = proofNotes.trim().length >= 6;
    if (!hasLink && !hasProofNote) {
      return 'Provide at least one link/handle OR a short verification note (6+ characters).';
    }
    return null;
  };

  const handleContinueStep2 = () => {
    const err = validateStep1();
    if (err) {
      setErrorMsg(err);
      return;
    }
    setErrorMsg(null);
    setStep(2);
  };

  const handleCopyToken = async () => {
    try {
      await navigator.clipboard.writeText(claimToken);
      setCopiedToken(true);
      setTimeout(() => setCopiedToken(false), 2000);
    } catch {
      setCopiedToken(false);
    }
  };

  const handleSubmitClaim = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resolvedUserId) {
      setErrorMsg('Please sign in to submit a claim.');
      return;
    }
    const step1Err = validateStep1();
    if (step1Err) {
      setErrorMsg(step1Err);
      setStep(1);
      return;
    }
    const step2Err = validateStep2();
    if (step2Err) {
      setErrorMsg(step2Err);
      return;
    }
    if (!alreadyVerified && alreadyPending) {
      setErrorMsg('An ownership verification claim is already pending for this band page.');
      return;
    }

    setSubmitting(true);
    setErrorMsg(null);

    const submittedAt = new Date().toISOString();
    let finalToken = claimToken;
    let finalClaimId: string | undefined;

    const cleanStageName = stageName.trim() || null;
    const slotId = selectedSlot ? selectedSlot.id : null;
    const slotIdx = selectedSlot ? selectedSlot.index : null;
    const slotName = selectedSlot ? selectedSlot.name : null;

    try {
      const response = await authFetch(`/api/bands/${encodeURIComponent(bandRecord.id)}/claim`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          band_name: bandRecord.name || bandRecord.band_name,
          claim_type: activeClaimType,
          band_role: effectiveRole,
          lineup_slot_id: slotId,
          lineup_slot_index: slotIdx,
          lineup_slot_name: slotName,
          stage_name: cleanStageName,
          keep_existing_lineup_name: keepExistingLineupName,
          contact_email: contactEmail.trim(),
          bandcamp_url: bandcampUrl.trim(),
          instagram_url: instagramUrl.trim(),
          facebook_url: facebookUrl.trim(),
          metal_archives_url: metalArchivesUrl.trim(),
          proof_notes: proofNotes.trim(),
          claim_token: claimToken,
        }),
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data?.error || 'Unable to submit verification claim.');
      }
      if (data?.claim?.claim_token) {
        finalToken = data.claim.claim_token;
        setClaimToken(finalToken);
      }
      if (data?.claim?.claim_id) {
        finalClaimId = data.claim.claim_id;
      }

      const updatedLocal = communityBandManager.submitBandClaim(bandRecord.id, resolvedUserId, {
        claim_id: finalClaimId,
        claim_type: activeClaimType,
        claim_token: finalToken,
        claim_submitted_at: data?.claim?.claim_submitted_at || submittedAt,
        band_role: effectiveRole,
        lineup_slot_id: slotId,
        lineup_slot_index: slotIdx,
        lineup_slot_name: slotName,
        stage_name: cleanStageName,
        keep_existing_lineup_name: keepExistingLineupName,
        contact_email: contactEmail.trim(),
        bandcamp_url: bandcampUrl.trim(),
        instagram_url: instagramUrl.trim(),
        facebook_url: facebookUrl.trim(),
        metal_archives_url: metalArchivesUrl.trim(),
        proof_notes: proofNotes.trim(),
        claimant_name: accountDisplayName,
      });

      setSubmittedClaimType(activeClaimType);
      setSubmittedRecord(updatedLocal);
      onClaimSuccess(updatedLocal);
      onLineupClaimsUpdated?.();
      triggerNotification?.(
        activeClaimType === 'lineup_member'
          ? `Lineup claim submitted for ${slotName || cleanStageName || effectiveRole} in "${bandRecord.name}".`
          : `Claim submitted for "${bandRecord.name}". Status is now Verification Pending.`
      );
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to submit verification claim.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleOwnerApproveLineupClaim = async (claim: any) => {
    const claimKey = String(claim.claim_id || `${claim.claimed_by_user_id || ''}:${claim.lineup_slot_name || ''}`);
    const keepName = ownerKeepNameMap[claimKey] ?? claim.keep_existing_lineup_name !== false;
    setOwnerBusyClaimId(claimKey);
    setErrorMsg(null);
    try {
      const res = await authFetch(`/api/bands/${encodeURIComponent(bandRecord.id)}/claim/approve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          claim_id: claim.claim_id || undefined,
          keep_existing_lineup_name: keepName,
          lineup_slot_id: claim.lineup_slot_id ?? null,
          lineup_slot_index: claim.lineup_slot_index ?? null,
          lineup_slot_name: claim.lineup_slot_name ?? null,
          stage_name: claim.stage_name ?? null,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.error || 'Failed to approve lineup claim.');
      }

      const updatedLocal = communityBandManager.approveBandClaim(
        bandRecord.id,
        claim.claimed_by_user_id,
        {
          claimId: claim.claim_id,
          claimType: 'lineup_member',
          keepExistingLineupName: keepName,
          lineupSlotId: claim.lineup_slot_id ?? null,
          lineupSlotIndex: claim.lineup_slot_index ?? null,
          lineupSlotName: claim.lineup_slot_name ?? null,
          stageName: claim.stage_name ?? null,
          accountName: claim.claimant_name || null,
          bandRole: claim.band_role || null,
        }
      );

      setOwnerPendingClaims((prev) =>
        prev.filter(
          (c) =>
            String(c.claim_id || `${c.claimed_by_user_id || ''}:${c.lineup_slot_name || ''}`) !==
            claimKey
        )
      );
      if (updatedLocal) {
        onClaimSuccess(updatedLocal);
      }
      onLineupClaimsUpdated?.();
      triggerNotification?.(
        `Approved ${claim.lineup_slot_name || claim.stage_name || claim.claimant_name || 'bandmate'} on "${bandRecord.name}".`
      );
    } catch (err: any) {
      setErrorMsg(err?.message || 'Unable to approve bandmate claim.');
    } finally {
      setOwnerBusyClaimId(null);
    }
  };

  const handleOwnerRejectLineupClaim = async (claim: any) => {
    const claimKey = String(claim.claim_id || `${claim.claimed_by_user_id || ''}:${claim.lineup_slot_name || ''}`);
    setOwnerBusyClaimId(claimKey);
    setErrorMsg(null);
    try {
      const res = await authFetch(`/api/bands/${encodeURIComponent(bandRecord.id)}/claim/reject`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          claim_id: claim.claim_id || undefined,
          reason: 'Rejected by Band Owner',
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.error || 'Failed to reject lineup claim.');
      }

      const updatedLocal = communityBandManager.rejectBandClaim(bandRecord.id, claim.claim_id);
      setOwnerPendingClaims((prev) =>
        prev.filter(
          (c) =>
            String(c.claim_id || `${c.claimed_by_user_id || ''}:${c.lineup_slot_name || ''}`) !==
            claimKey
        )
      );
      if (updatedLocal) {
        onClaimSuccess(updatedLocal);
      }
      onLineupClaimsUpdated?.();
      triggerNotification?.(`Declined lineup claim for "${bandRecord.name}".`);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Unable to decline bandmate claim.');
    } finally {
      setOwnerBusyClaimId(null);
    }
  };

  const showPendingOwnershipLock = !alreadyVerified && alreadyPending && !submittedRecord;
  const showSubmittedConfirmation = Boolean(submittedRecord);

  return (
    <div className="fixed inset-0 z-[1000005] bg-black/85 backdrop-blur-md flex items-center justify-center p-4 animate-in fade-in duration-200">
      <div className="w-full max-w-2xl bg-[#090a0f] border border-zinc-800 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[92dvh]">
        {/* Header */}
        <div className="px-5 py-4 border-b border-zinc-800/80 bg-[#0d1017] flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center text-emerald-400 shrink-0">
              {alreadyVerified ? <UserCheck className="w-5 h-5" /> : <ShieldCheck className="w-5 h-5" />}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-sm sm:text-base font-black text-white uppercase tracking-wide truncate">
                  {alreadyVerified ? 'Claim Roster Slot' : 'Claim Band Page'}
                </h3>
                {!showPendingOwnershipLock && !showSubmittedConfirmation && resolvedUserId && (
                  <span className="text-[10px] font-mono uppercase tracking-wider px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                    Step {step} of 2
                  </span>
                )}
              </div>
              <p className="text-xs text-zinc-400 truncate">
                {alreadyVerified
                  ? `Link your account to an existing roster slot in ${bandRecord.name}`
                  : `Ownership & lineup handover for ${bandRecord.name}`}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-zinc-400 hover:text-white transition-colors cursor-pointer border border-zinc-800 shrink-0"
            aria-label="Close claim modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4 overflow-y-auto">
          {/* Band Foundation Summary */}
          <div className="p-3.5 rounded-xl border border-zinc-800 bg-[#0d1017] flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <img
                src={
                  bandRecord.avatar_url ||
                  bandRecord.logo_url ||
                  'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?auto=format&fit=crop&q=80&w=200'
                }
                alt={bandRecord.name}
                className="w-12 h-12 rounded-xl object-cover border border-zinc-800 shrink-0"
              />
              <div className="min-w-0">
                <h4 className="text-sm font-bold text-white truncate">{bandRecord.name}</h4>
                <p className="text-xs text-zinc-400 font-mono flex items-center gap-1.5 flex-wrap">
                  <span>{bandRecord.genre} • {bandRecord.city || bandRecord.country || 'Global'}</span>
                  <span
                    className={`text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded border ${getBandStatusBadgeClass(resolveBandStatus(bandRecord))}`}
                  >
                    {getBandStatusLabel(resolveBandStatus(bandRecord))}
                  </span>
                </p>
              </div>
            </div>

            <div className="flex items-center gap-4 text-right shrink-0">
              <div>
                <span className="text-sm font-black text-white font-mono block tabular-nums">
                  {rosterSlots.length}
                </span>
                <span className="text-[9px] font-mono text-zinc-400 uppercase">Roster</span>
              </div>
              <div className="border-l border-zinc-800 pl-4">
                <span className="text-sm font-black text-white font-mono block tabular-nums">
                  {bandRecord.discography?.length || 0}
                </span>
                <span className="text-[9px] font-mono text-zinc-400 uppercase">Releases</span>
              </div>
            </div>
          </div>

          {/* Band Owner Inline Review Queue for Pending Bandmate Lineup Claims */}
          {alreadyVerified && isBandOwner && ownerPendingClaims.length > 0 && (
            <div className="p-4 rounded-xl border border-emerald-500/35 bg-emerald-950/15 space-y-3">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2 text-emerald-300 font-mono text-xs font-bold uppercase">
                  <Users className="w-4 h-4 text-emerald-400" />
                  <span>Pending Bandmate Claims ({ownerPendingClaims.length})</span>
                </div>
                <span className="text-[10px] font-mono text-zinc-400">
                  Band Owner Review
                </span>
              </div>
              <div className="space-y-2.5">
                {ownerPendingClaims.map((claim) => {
                  const claimKey = String(
                    claim.claim_id || `${claim.claimed_by_user_id || ''}:${claim.lineup_slot_name || ''}`
                  );
                  const keepName = ownerKeepNameMap[claimKey] ?? claim.keep_existing_lineup_name !== false;
                  const busy = ownerBusyClaimId === claimKey;
                  const slotLabel = claim.lineup_slot_name || 'New Roster Slot';
                  const acctLabel = claim.claimant_name || 'Claimant Account';
                  return (
                    <div
                      key={claimKey}
                      className="p-3 rounded-xl bg-[#090a0f] border border-zinc-800 space-y-2.5"
                    >
                      <div className="flex items-start justify-between gap-2 flex-wrap">
                        <div className="space-y-0.5 min-w-0">
                          <div className="text-xs font-bold text-white flex items-center gap-1.5 flex-wrap">
                            <span>{acctLabel}</span>
                            <span className="text-zinc-500">→</span>
                            <span className="text-emerald-400">{slotLabel}</span>
                            {claim.stage_name && (
                              <span className="text-[10px] font-mono text-zinc-400">
                                (Alias: {claim.stage_name})
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] font-mono text-zinc-400 flex flex-wrap gap-x-3 gap-y-0.5">
                            <span>Role: {claim.band_role || 'Member'}</span>
                            {claim.contact_email && <span>{claim.contact_email}</span>}
                          </div>
                        </div>
                      </div>

                      {claim.proof_notes && (
                        <p className="text-[11px] text-zinc-300 bg-zinc-950 border border-zinc-800/80 rounded-lg px-2.5 py-2">
                          {claim.proof_notes}
                        </p>
                      )}

                      {claim.lineup_slot_name && (
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              setOwnerKeepNameMap((prev) => ({ ...prev, [claimKey]: true }))
                            }
                            className={`px-2.5 py-1.5 rounded-lg text-[11px] font-mono border cursor-pointer transition-colors ${
                              keepName
                                ? 'bg-emerald-500/15 border-emerald-500/60 text-emerald-300 font-bold'
                                : 'bg-zinc-950 border-zinc-800 text-zinc-400 hover:text-zinc-200'
                            }`}
                          >
                            Keep lineup name as &ldquo;{claim.lineup_slot_name}&rdquo;
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setOwnerKeepNameMap((prev) => ({ ...prev, [claimKey]: false }))
                            }
                            className={`px-2.5 py-1.5 rounded-lg text-[11px] font-mono border cursor-pointer transition-colors ${
                              !keepName
                                ? 'bg-emerald-500/15 border-emerald-500/60 text-emerald-300 font-bold'
                                : 'bg-zinc-950 border-zinc-800 text-zinc-400 hover:text-zinc-200'
                            }`}
                          >
                            Update to &ldquo;{acctLabel}&rdquo;
                          </button>
                        </div>
                      )}

                      <div className="flex items-center justify-end gap-2 pt-1">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleOwnerRejectLineupClaim(claim)}
                          className="px-3 py-1.5 rounded-lg bg-zinc-900 hover:bg-red-950/40 border border-red-500/35 text-red-300 text-[11px] font-mono font-bold uppercase flex items-center gap-1 cursor-pointer disabled:opacity-50"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          <span>Decline</span>
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleOwnerApproveLineupClaim(claim)}
                          className="px-3.5 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-black text-[11px] font-mono font-black uppercase flex items-center gap-1 cursor-pointer disabled:opacity-50"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>{busy ? 'Saving...' : 'Approve Slot'}</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Confirmation / Locked / Signed-Out States */}
          {showSubmittedConfirmation ? (
            <div className="p-4 rounded-xl border border-emerald-500/35 bg-emerald-950/15 space-y-3">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2 text-emerald-300 font-mono text-xs font-bold uppercase">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                  <span>
                    {submittedClaimType === 'lineup_member'
                      ? 'Lineup Slot Claim Submitted'
                      : 'Verification Pending'}
                  </span>
                </div>
                <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-zinc-900 border border-zinc-700 text-zinc-300">
                  {submittedClaimType === 'lineup_member' ? 'Sent to Band Admin & Mods' : 'Queued for Review'}
                </span>
              </div>
              <p className="text-xs text-zinc-300 leading-relaxed">
                {submittedClaimType === 'lineup_member'
                  ? `Your request to bind your account${selectedSlot ? ` to "${selectedSlot.name}"` : ''} on ${bandRecord.name} has been sent to the Band Owner and moderators. Once approved, your profile will link directly to the existing roster slot with no duplicate entry.`
                  : `Your ownership claim for ${bandRecord.name}${selectedSlot ? ` (linked to "${selectedSlot.name}")` : ''} is queued for review. Your 14-day Touring Pro Trial starts as soon as your claim is approved.`}
              </p>
              {claimToken && (
                <div className="p-3 rounded-lg bg-black/50 border border-zinc-800 flex items-center justify-between gap-3">
                  <div>
                    <span className="text-[10px] font-mono text-zinc-400 uppercase block">
                      Verification Code
                    </span>
                    <span className="text-sm font-mono font-bold text-emerald-400 tracking-wider">
                      {claimToken}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={handleCopyToken}
                    className="px-3 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-xs font-mono text-zinc-200 flex items-center gap-1.5 cursor-pointer"
                  >
                    {copiedToken ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedToken ? 'Copied' : 'Copy'}</span>
                  </button>
                </div>
              )}
              <div className="pt-2 flex justify-end">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-black text-xs font-mono font-black uppercase cursor-pointer"
                >
                  Done
                </button>
              </div>
            </div>
          ) : showPendingOwnershipLock ? (
            <div className="p-4 rounded-xl border border-violet-500/35 bg-violet-950/15 space-y-3">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2 text-violet-300 font-mono text-xs font-bold uppercase">
                  <Clock className="w-4 h-4 text-violet-400" />
                  <span>Verification Pending</span>
                </div>
                <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-zinc-900 border border-zinc-700 text-zinc-300">
                  Anti-Hijack Lock Active
                </span>
              </div>
              <p className="text-xs text-zinc-300 leading-relaxed">
                An ownership claim for this band page is already under review. Additional ownership requests remain paused until moderation finishes.
              </p>
              {bandRecord.claim_token && (
                <div className="p-3 rounded-lg bg-black/50 border border-zinc-800 flex items-center justify-between gap-3">
                  <div>
                    <span className="text-[10px] font-mono text-zinc-400 uppercase block">
                      Verification Code
                    </span>
                    <span className="text-sm font-mono font-bold text-emerald-400 tracking-wider">
                      {bandRecord.claim_token}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={handleCopyToken}
                    className="px-3 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-xs font-mono text-zinc-200 flex items-center gap-1.5 cursor-pointer"
                  >
                    {copiedToken ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedToken ? 'Copied' : 'Copy'}</span>
                  </button>
                </div>
              )}
              <div className="pt-2 flex justify-end">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-zinc-200 text-xs font-mono font-bold uppercase border border-zinc-800 cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>
          ) : !resolvedUserId ? (
            <div className="p-4 rounded-xl border border-amber-500/30 bg-amber-950/15 space-y-2">
              <div className="flex items-center gap-2 text-amber-300 font-mono text-xs font-bold uppercase">
                <Lock className="w-4 h-4" />
                <span>Sign In Required</span>
              </div>
              <p className="text-xs text-zinc-300 leading-relaxed">
                Sign in to your Nexus account to claim your band page or link your roster slot.
              </p>
              <div className="pt-2 flex justify-end">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-zinc-200 text-xs font-mono font-bold uppercase border border-zinc-800 cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmitClaim} className="space-y-4">
              {alreadyVerified && (
                <div className="p-3 rounded-xl border border-emerald-500/25 bg-emerald-950/15 flex items-start gap-2.5">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                  <p className="text-xs text-zinc-300 leading-relaxed">
                    <strong className="text-emerald-300">Official Band Page:</strong> Select your unclaimed roster slot below to link your profile as a verified bandmate. Your claim goes to the Band Owner &amp; Moderators.
                  </p>
                </div>
              )}

              {errorMsg && (
                <div className="p-3 rounded-xl border border-red-500/40 bg-red-950/25 text-xs text-red-200 flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                  <span>{errorMsg}</span>
                </div>
              )}

              {step === 1 ? (
                <div className="space-y-4">
                  {/* Step 1: Roster Slot Picker */}
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <label className="text-[11px] font-mono font-bold uppercase tracking-wider text-zinc-200">
                        1. Which member in this lineup are you?
                      </label>
                      <span className="text-[10px] font-mono text-emerald-400/90 flex items-center gap-1">
                        <Sparkles className="w-3 h-3" />
                        <span>Stage names &amp; aliases supported</span>
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {unclaimedSlots.map((slot) => {
                        const isSelected = selectionMode === 'slot' && selectedSlotIndex === slot.index;
                        return (
                          <button
                            key={slot.id || `slot-${slot.index}`}
                            type="button"
                            onClick={() => handleSelectRosterSlot(slot)}
                            className={`p-3 rounded-xl border text-left transition-all cursor-pointer flex items-center justify-between gap-2 ${
                              isSelected
                                ? 'bg-emerald-500/15 border-emerald-500/70 shadow-[0_0_16px_rgba(16,185,129,0.12)]'
                                : 'bg-zinc-950 border-zinc-800 hover:border-zinc-700 hover:bg-zinc-900/60'
                            }`}
                          >
                            <div className="min-w-0">
                              <div className={`text-xs font-bold truncate ${isSelected ? 'text-emerald-200' : 'text-white'}`}>
                                {slot.name}
                              </div>
                              <div className="text-[11px] font-mono text-zinc-400 truncate">
                                {slot.role}
                              </div>
                            </div>
                            <span
                              className={`text-[9px] font-mono uppercase px-1.5 py-0.5 rounded border shrink-0 ${
                                isSelected
                                  ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-300 font-bold'
                                  : 'bg-zinc-900 border-zinc-800 text-zinc-400'
                              }`}
                            >
                              {isSelected ? 'Selected' : 'Unclaimed'}
                            </span>
                          </button>
                        );
                      })}

                      {/* Fallback option: Not listed yet / Claiming on behalf of the band */}
                      <button
                        type="button"
                        onClick={handleSelectNotListed}
                        className={`p-3 rounded-xl border text-left transition-all cursor-pointer flex items-center justify-between gap-2 ${
                          unclaimedSlots.length % 2 === 0 ? 'sm:col-span-2' : ''
                        } ${
                          selectionMode === 'not_listed'
                            ? 'bg-emerald-500/15 border-emerald-500/70'
                            : 'bg-zinc-950 border-zinc-800 hover:border-zinc-700 hover:bg-zinc-900/60'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className={`text-xs font-bold ${selectionMode === 'not_listed' ? 'text-emerald-200' : 'text-zinc-200'}`}>
                            I&apos;m not listed yet / Claiming on behalf of the band
                          </div>
                          <div className="text-[11px] font-mono text-zinc-400">
                            {alreadyVerified
                              ? 'Request a new roster slot or bandmate link'
                              : 'Band manager, new member, or claiming full band ownership'}
                          </div>
                        </div>
                        <span
                          className={`text-[9px] font-mono uppercase px-1.5 py-0.5 rounded border shrink-0 ${
                            selectionMode === 'not_listed'
                              ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-300 font-bold'
                              : 'bg-zinc-900 border-zinc-800 text-zinc-500'
                          }`}
                        >
                          {selectionMode === 'not_listed' ? 'Selected' : 'Other'}
                        </span>
                      </button>
                    </div>

                    {rosterSlots.some((s) => s.claimed) && (
                      <p className="text-[11px] text-zinc-500 font-mono">
                        Already claimed slots ({rosterSlots.filter((s) => s.claimed).map((s) => s.name).join(', ')}) are hidden above.
                      </p>
                    )}
                  </div>

                  {/* Role selector when "Not listed yet" is selected */}
                  {selectionMode === 'not_listed' && (
                    <div className="space-y-2 p-3.5 rounded-xl border border-zinc-800 bg-zinc-950/60">
                      <label className="text-[11px] font-mono font-bold uppercase tracking-wider text-zinc-300 block">
                        Your Role in the Band
                      </label>
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                        {BAND_ROLE_OPTIONS.map((roleOpt) => {
                          const selected = bandRole === roleOpt;
                          return (
                            <button
                              key={roleOpt}
                              type="button"
                              onClick={() => setBandRole(roleOpt)}
                              className={`px-3 py-2 rounded-lg text-xs font-mono font-bold border text-left transition-colors cursor-pointer ${
                                selected
                                  ? 'bg-emerald-500/15 border-emerald-500/60 text-emerald-300'
                                  : 'bg-[#090a0f] border-zinc-800 text-zinc-400 hover:text-zinc-200 hover:border-zinc-700'
                              }`}
                            >
                              {roleOpt}
                            </button>
                          );
                        })}
                      </div>
                      {bandRole === 'Other Member' && (
                        <input
                          type="text"
                          value={customRole}
                          onChange={(e) => setCustomRole(e.target.value)}
                          placeholder="Specify your role (e.g. Synth, Lead Guitar, Booking)"
                          className="w-full bg-[#090a0f] border border-zinc-800 rounded-lg px-3 py-2 text-xs font-mono text-white focus:border-emerald-500 outline-none"
                        />
                      )}
                    </div>
                  )}

                  {/* Stage Name / Alias & Billing Name Preference */}
                  <div className="space-y-3 p-3.5 rounded-xl border border-zinc-800 bg-[#0d1017]">
                    <div className="space-y-1.5">
                      <label className="text-[11px] font-mono font-bold uppercase tracking-wider text-zinc-300 block">
                        2. Stage Name / Alias <span className="text-zinc-500 font-normal">(Optional)</span>
                      </label>
                      <input
                        type="text"
                        value={stageName}
                        onChange={(e) => setStageName(e.target.value)}
                        placeholder={
                          selectedSlot
                            ? `Leave blank to keep "${selectedSlot.name}" or enter your stage alias`
                            : 'e.g. Corpsegrinder, Necrobutcher, or your moniker'
                        }
                        className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-xs font-mono text-white focus:border-emerald-500 outline-none placeholder-zinc-600"
                      />
                      <p className="text-[11px] text-zinc-400 leading-relaxed">
                        Your personal account (<span className="text-zinc-200">{accountDisplayName}</span>) does <strong className="text-zinc-200">not</strong> need to match the roster name—stage names and mononyms bind cleanly by account ID.
                      </p>
                    </div>

                    {selectedSlot && (
                      <div className="pt-2 border-t border-zinc-800/80 space-y-1.5">
                        <span className="text-[10px] font-mono uppercase tracking-wider text-zinc-400 block">
                          Lineup Display Preference on Approval
                        </span>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={() => setKeepExistingLineupName(true)}
                            className={`px-3 py-2 rounded-lg text-xs font-mono border text-left cursor-pointer transition-colors ${
                              keepExistingLineupName
                                ? 'bg-emerald-500/15 border-emerald-500/60 text-emerald-300 font-bold'
                                : 'bg-zinc-950 border-zinc-800 text-zinc-400 hover:text-zinc-200'
                            }`}
                          >
                            Keep lineup name as &ldquo;{selectedSlot.name}&rdquo;
                          </button>
                          <button
                            type="button"
                            onClick={() => setKeepExistingLineupName(false)}
                            className={`px-3 py-2 rounded-lg text-xs font-mono border text-left cursor-pointer transition-colors ${
                              !keepExistingLineupName
                                ? 'bg-emerald-500/15 border-emerald-500/60 text-emerald-300 font-bold'
                                : 'bg-zinc-950 border-zinc-800 text-zinc-400 hover:text-zinc-200'
                            }`}
                          >
                            Update to &ldquo;{stageName.trim() || accountDisplayName}&rdquo;
                          </button>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Seamless Handover Guarantee */}
                  <div className="p-3.5 rounded-xl border border-emerald-500/20 bg-emerald-950/10 flex items-start gap-2.5">
                    <Layers className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                    <p className="text-[11px] text-zinc-300 leading-relaxed">
                      {alreadyVerified
                        ? 'Approving your claim binds your account directly to the existing roster slot—no duplicate musician rows are ever created.'
                        : 'All existing discography, lineup history, and followers stay intact. Your 14-day Touring Pro Trial starts automatically on approval.'}
                    </p>
                  </div>

                  <div className="pt-2 flex items-center justify-end gap-3 border-t border-zinc-800/80">
                    <button
                      type="button"
                      onClick={onClose}
                      className="px-4 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 text-zinc-400 hover:text-white text-xs font-mono font-bold uppercase cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={handleContinueStep2}
                      className="px-5 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-black font-mono font-black text-xs uppercase tracking-wider flex items-center gap-2 cursor-pointer transition-colors"
                    >
                      <span>Continue to Proof</span>
                      <ArrowRight className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-4">
                  {/* Selection Recap Pill */}
                  <div className="p-3 rounded-xl border border-zinc-800 bg-[#0d1017] flex items-center justify-between gap-2 flex-wrap text-xs font-mono">
                    <div className="text-zinc-300">
                      {selectedSlot ? (
                        <>
                          Claiming Slot: <strong className="text-emerald-400">{selectedSlot.name}</strong> ({selectedSlot.role})
                        </>
                      ) : (
                        <>
                          Role: <strong className="text-emerald-400">{effectiveRole}</strong> (Not listed yet)
                        </>
                      )}
                      {stageName.trim() && (
                        <span className="text-zinc-400"> • Alias: <strong className="text-white">{stageName.trim()}</strong></span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => setStep(1)}
                      className="text-[11px] text-emerald-400 hover:text-emerald-300 underline cursor-pointer"
                    >
                      Change
                    </button>
                  </div>

                  {/* Contact Email */}
                  <div className="space-y-1.5">
                    <label className="text-[11px] font-mono font-bold uppercase tracking-wider text-zinc-300 flex items-center gap-1.5">
                      <Mail className="w-3.5 h-3.5 text-emerald-400" />
                      <span>1. Contact Email (Required)</span>
                    </label>
                    <input
                      type="email"
                      required
                      value={contactEmail}
                      onChange={(e) => setContactEmail(e.target.value)}
                      placeholder="you@yourband.com"
                      className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2.5 text-xs font-mono text-white focus:border-emerald-500 outline-none placeholder-zinc-600"
                    />
                  </div>

                  {/* Lightweight Verification Links */}
                  <div className="space-y-2">
                    <label className="text-[11px] font-mono font-bold uppercase tracking-wider text-zinc-300 flex items-center gap-1.5">
                      <Link2 className="w-3.5 h-3.5 text-emerald-400" />
                      <span>2. Band or Social Links (provide a link OR note below)</span>
                    </label>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <input
                        type="text"
                        value={bandcampUrl}
                        onChange={(e) => setBandcampUrl(e.target.value)}
                        placeholder="Bandcamp URL (e.g. https://band.bandcamp.com)"
                        className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-xs font-mono text-zinc-100 focus:border-emerald-500 outline-none placeholder-zinc-600"
                      />
                      <input
                        type="text"
                        value={instagramUrl}
                        onChange={(e) => setInstagramUrl(e.target.value)}
                        placeholder="Instagram URL or @handle"
                        className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-xs font-mono text-zinc-100 focus:border-emerald-500 outline-none placeholder-zinc-600"
                      />
                      <input
                        type="text"
                        value={facebookUrl}
                        onChange={(e) => setFacebookUrl(e.target.value)}
                        placeholder="Facebook Page URL"
                        className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-xs font-mono text-zinc-100 focus:border-emerald-500 outline-none placeholder-zinc-600"
                      />
                      <input
                        type="text"
                        value={metalArchivesUrl}
                        onChange={(e) => setMetalArchivesUrl(e.target.value)}
                        placeholder="Metal Archives / Linktree URL"
                        className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-xs font-mono text-zinc-100 focus:border-emerald-500 outline-none placeholder-zinc-600"
                      />
                    </div>
                  </div>

                  {/* Verification Note */}
                  <div className="space-y-1.5">
                    <label className="text-[11px] font-mono font-bold uppercase tracking-wider text-zinc-300 block">
                      3. Verification Note (or quick proof)
                    </label>
                    <textarea
                      rows={3}
                      value={proofNotes}
                      onChange={(e) => setProofNotes(e.target.value)}
                      placeholder="e.g. Messaging from our official IG @bandhandle, added NX-CLAIM token to Bandcamp bio, or ask our drummer to confirm..."
                      className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-2.5 text-xs font-mono text-zinc-100 focus:border-emerald-500 outline-none placeholder-zinc-600 resize-none"
                    />
                  </div>

                  {/* Optional Fast-Track Verification Code */}
                  <div className="p-3.5 rounded-xl border border-zinc-800 bg-[#0d1017] flex items-center justify-between gap-3 flex-wrap">
                    <div className="min-w-0">
                      <span className="text-[10px] font-mono uppercase tracking-wider text-zinc-400 font-bold block">
                        Optional Fast-Track Code (Paste in Bandcamp/IG Bio)
                      </span>
                      <span className="text-sm font-mono font-black text-emerald-400 tracking-widest">
                        {claimToken}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={handleCopyToken}
                      className="px-3 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-xs font-mono font-bold text-white flex items-center gap-1.5 cursor-pointer transition-colors shrink-0"
                    >
                      {copiedToken ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-emerald-400" />
                          <span className="text-emerald-400">Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          <span>Copy Code</span>
                        </>
                      )}
                    </button>
                  </div>

                  <div className="pt-2 flex items-center justify-between gap-3 border-t border-zinc-800/80">
                    <button
                      type="button"
                      onClick={() => setStep(1)}
                      disabled={submitting}
                      className="px-4 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 text-zinc-300 text-xs font-mono font-bold uppercase flex items-center gap-1.5 cursor-pointer border border-zinc-800"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" />
                      <span>Back</span>
                    </button>

                    <button
                      type="submit"
                      disabled={submitting}
                      className="px-5 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-60 text-black font-mono font-black text-xs uppercase tracking-wider flex items-center gap-2 cursor-pointer transition-colors"
                    >
                      {submitting ? (
                        <>
                          <RefreshCw className="w-4 h-4 animate-spin" />
                          <span>Submitting Claim...</span>
                        </>
                      ) : (
                        <>
                          <ShieldCheck className="w-4 h-4" />
                          <span>
                            {alreadyVerified ? 'Submit Roster Claim' : 'Submit Verification Claim'}
                          </span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              )}
            </form>
          )}
        </div>
      </div>
    </div>
  );
};

export default BandClaimHandoverModal;
