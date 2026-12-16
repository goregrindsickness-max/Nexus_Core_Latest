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
} from 'lucide-react';
import { CommunityBandRecord, communityBandManager } from '../../../lib/communityBands';
import { resolveBandStatus, getBandStatusLabel, getBandStatusBadgeClass } from '../../../utils/bandProfileUtils';
import {
  generateBandClaimToken,
  isBandClaimPending,
  isBandVerified,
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
}) => {
  const [step, setStep] = useState<1 | 2>(1);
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
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const resolvedUserId = useMemo(() => {
    const raw = String(userProfile?.id || currentUserId || '').trim();
    if (!raw || raw === 'guest' || raw === 'official_claimant') return '';
    return raw;
  }, [userProfile?.id, currentUserId]);

  const alreadyVerified = useMemo(() => isBandVerified(bandRecord), [bandRecord]);
  const alreadyPending = useMemo(() => isBandClaimPending(bandRecord), [bandRecord]);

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
  }, [isOpen, bandRecord?.id]);

  if (!isOpen) return null;

  const effectiveRole = bandRole === 'Other Member' ? customRole.trim() : bandRole;

  const validateStep1 = (): string | null => {
    if (!effectiveRole) {
      return 'Please select or enter your role in the band.';
    }
    const cleanEmail = contactEmail.trim();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return 'Please enter a valid official contact email.';
    }
    const hasLink = Boolean(
      bandcampUrl.trim() ||
        instagramUrl.trim() ||
        facebookUrl.trim() ||
        metalArchivesUrl.trim()
    );
    if (!hasLink) {
      return 'Provide at least one official Bandcamp, Instagram, Facebook, or Metal Archives URL.';
    }
    return null;
  };

  const handleContinueStep2 = () => {
    const validationError = validateStep1();
    if (validationError) {
      setErrorMsg(validationError);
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
      setErrorMsg('Please sign in to submit an official band verification claim.');
      return;
    }
    const validationError = validateStep1();
    if (validationError) {
      setErrorMsg(validationError);
      setStep(1);
      return;
    }
    if (alreadyVerified || alreadyPending) {
      setErrorMsg('Public claims are locked for this band page.');
      return;
    }

    setSubmitting(true);
    setErrorMsg(null);

    const submittedAt = new Date().toISOString();
    let finalToken = claimToken;

    try {
      const response = await authFetch(`/api/bands/${encodeURIComponent(bandRecord.id)}/claim`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          band_name: bandRecord.name || bandRecord.band_name,
          band_role: effectiveRole,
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

      const updatedLocal = communityBandManager.submitBandClaim(bandRecord.id, resolvedUserId, {
        claim_token: finalToken,
        claim_submitted_at: data?.claim?.claim_submitted_at || submittedAt,
        band_role: effectiveRole,
        contact_email: contactEmail.trim(),
        bandcamp_url: bandcampUrl.trim(),
        instagram_url: instagramUrl.trim(),
        facebook_url: facebookUrl.trim(),
        metal_archives_url: metalArchivesUrl.trim(),
        proof_notes: proofNotes.trim(),
        claimant_name: userProfile?.full_name || userProfile?.name || '',
      });

      setSubmittedRecord(updatedLocal);
      onClaimSuccess(updatedLocal);
      triggerNotification?.(
        `Claim submitted for "${bandRecord.name}". Status is now Verification Pending.`
      );
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to submit verification claim.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[1000005] bg-black/85 backdrop-blur-md flex items-center justify-center p-4 animate-in fade-in duration-200">
      <div className="w-full max-w-2xl bg-[#090a0f] border border-zinc-800 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[92dvh]">
        {/* Header */}
        <div className="px-5 py-4 border-b border-zinc-800/80 bg-[#0d1017] flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center text-emerald-400 shrink-0">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-sm sm:text-base font-black text-white uppercase tracking-wide truncate">
                  Claim Band Page
                </h3>
                {!alreadyPending && !alreadyVerified && !submittedRecord && (
                  <span className="text-[10px] font-mono uppercase tracking-wider px-2 py-0.5 rounded bg-violet-500/15 text-violet-300 border border-violet-500/30">
                    Step {step} of 2
                  </span>
                )}
              </div>
              <p className="text-xs text-zinc-400 truncate">
                Verification handover for <strong className="text-white">{bandRecord.name}</strong>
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
                  {bandRecord.followers_count || 120}
                </span>
                <span className="text-[9px] font-mono text-zinc-400 uppercase">Followers</span>
              </div>
              <div className="border-l border-zinc-800 pl-4">
                <span className="text-sm font-black text-white font-mono block tabular-nums">
                  {bandRecord.discography?.length || 0}
                </span>
                <span className="text-[9px] font-mono text-zinc-400 uppercase">Releases</span>
              </div>
            </div>
          </div>

          {/* Locked States: Already Verified, Already Pending, Submitted, or Signed Out */}
          {alreadyVerified ? (
            <div className="p-4 rounded-xl border border-emerald-500/30 bg-emerald-950/20 space-y-2">
              <div className="flex items-center gap-2 text-emerald-400 font-mono text-xs font-bold uppercase">
                <CheckCircle2 className="w-4 h-4" />
                <span>Verified Official Band Page</span>
              </div>
              <p className="text-xs text-zinc-300 leading-relaxed">
                This band page already has a verified owner and cannot be claimed again.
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
          ) : alreadyPending || submittedRecord ? (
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
                {submittedRecord
                  ? `Your ownership claim for ${bandRecord.name} is now queued for admin review. Editing remains locked until verification is approved, and your 14-day Touring Pro Trial will start as soon as your claim is approved.`
                  : 'A verification claim for this band page is already under review. Additional claim requests and workspace edits are locked until moderation finishes.'}
              </p>
              {(submittedRecord?.claim_token || bandRecord.claim_token) && (
                <div className="p-3 rounded-lg bg-black/50 border border-zinc-800 flex items-center justify-between gap-3">
                  <div>
                    <span className="text-[10px] font-mono text-zinc-400 uppercase block">
                      Verification Code
                    </span>
                    <span className="text-sm font-mono font-bold text-emerald-400 tracking-wider">
                      {submittedRecord?.claim_token || bandRecord.claim_token}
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
          ) : !resolvedUserId ? (
            <div className="p-4 rounded-xl border border-amber-500/30 bg-amber-950/15 space-y-2">
              <div className="flex items-center gap-2 text-amber-300 font-mono text-xs font-bold uppercase">
                <Lock className="w-4 h-4" />
                <span>Sign In Required</span>
              </div>
              <p className="text-xs text-zinc-300 leading-relaxed">
                Sign in to your Nexus account to submit a verified band ownership claim.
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
              {errorMsg && (
                <div className="p-3 rounded-xl border border-red-500/40 bg-red-950/25 text-xs text-red-200 flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                  <span>{errorMsg}</span>
                </div>
              )}

              {step === 1 ? (
                <div className="space-y-4">
                  {/* Step 1: Band Role */}
                  <div className="space-y-2">
                    <label className="text-[11px] font-mono font-bold uppercase tracking-wider text-zinc-300 block">
                      1. Your Role in the Band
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
                                : 'bg-zinc-950 border-zinc-800 text-zinc-400 hover:text-zinc-200 hover:border-zinc-700'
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
                        placeholder="Specify your role (e.g. Synth, Booking Agent)"
                        className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-xs font-mono text-white focus:border-emerald-500 outline-none"
                      />
                    )}
                  </div>

                  {/* Step 1: Official Contact Email */}
                  <div className="space-y-1.5">
                    <label className="text-[11px] font-mono font-bold uppercase tracking-wider text-zinc-300 flex items-center gap-1.5">
                      <Mail className="w-3.5 h-3.5 text-emerald-400" />
                      <span>2. Official Contact Email</span>
                    </label>
                    <input
                      type="email"
                      required
                      value={contactEmail}
                      onChange={(e) => setContactEmail(e.target.value)}
                      placeholder="booking@yourband.com"
                      className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2.5 text-xs font-mono text-white focus:border-emerald-500 outline-none placeholder-zinc-600"
                    />
                  </div>

                  {/* Step 1: Official Band Links */}
                  <div className="space-y-2">
                    <label className="text-[11px] font-mono font-bold uppercase tracking-wider text-zinc-300 flex items-center gap-1.5">
                      <Link2 className="w-3.5 h-3.5 text-violet-400" />
                      <span>3. Official Band Links (at least one required)</span>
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
                        placeholder="Metal Archives URL"
                        className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-xs font-mono text-zinc-100 focus:border-emerald-500 outline-none placeholder-zinc-600"
                      />
                    </div>
                  </div>

                  {/* Seamless Handover Guarantee */}
                  <div className="p-3.5 rounded-xl border border-emerald-500/25 bg-emerald-950/15 flex items-start gap-2.5">
                    <Layers className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                    <p className="text-[11px] text-zinc-300 leading-relaxed">
                      All existing discography, tracklists, lineup history, and followers stay intact. Edit permissions unlock after verification, and your 14-day Touring Pro Trial starts on approval.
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
                  {/* Step 2: Verification Code */}
                  <div className="p-4 rounded-xl border border-violet-500/35 bg-[#0e1018] space-y-3">
                    <div className="flex items-center justify-between gap-3 flex-wrap">
                      <div>
                        <span className="text-[10px] font-mono uppercase tracking-wider text-violet-300 font-bold block">
                          Unique Verification Code
                        </span>
                        <span className="text-lg font-mono font-black text-emerald-400 tracking-widest">
                          {claimToken}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={handleCopyToken}
                        className="px-3.5 py-2 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-xs font-mono font-bold text-white flex items-center gap-1.5 cursor-pointer transition-colors"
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
                    <p className="text-xs text-zinc-300 leading-relaxed">
                      Paste <strong className="text-white font-mono">{claimToken}</strong> temporarily into your official Bandcamp bio, Instagram bio, or Facebook About section—or explain below how our team can verify your role ({effectiveRole}).
                    </p>
                  </div>

                  {/* Proof Notes */}
                  <div className="space-y-1.5">
                    <label className="text-[11px] font-mono font-bold uppercase tracking-wider text-zinc-300 block">
                      Verification Proof Notes (Optional)
                    </label>
                    <textarea
                      rows={3}
                      value={proofNotes}
                      onChange={(e) => setProofNotes(e.target.value)}
                      placeholder="e.g. Added NX-CLAIM code to our Bandcamp bio / messaging from official band Instagram..."
                      className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-2.5 text-xs font-mono text-zinc-100 focus:border-emerald-500 outline-none placeholder-zinc-600 resize-none"
                    />
                  </div>

                  <div className="p-3 rounded-xl border border-zinc-800 bg-zinc-950/60 text-[11px] text-zinc-400 flex items-center gap-2">
                    <Lock className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                    <span>
                      Page editing and deletion remain locked until a moderator verifies your claim.
                    </span>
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
                          <span>Submit Verification Claim</span>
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
