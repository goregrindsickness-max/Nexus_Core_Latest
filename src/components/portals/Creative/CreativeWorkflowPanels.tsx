import React, { useState } from 'react';
import {
  Check,
  CheckCircle2,
  Clock,
  DollarSign,
  ExternalLink,
  FileCheck2,
  FileText,
  Layers,
  Lock,
  Package,
  RefreshCw,
  Send,
  ShieldCheck,
  Sparkles,
  Upload,
  X,
  AlertCircle,
} from 'lucide-react';
import { getSupabase } from '../../../services/clientService';
import { generateUUID } from '../../../services/schemaResilienceService';
import { compressImageViaCanvas } from '../../../lib/uploadGuard';
import {
  useLocalePreferences,
  formatCurrency,
  formatMinorCurrency,
  getCurrencySymbol,
  normalizeCurrencyCode,
  fromStripeMinorUnits,
} from '../../../utils/localePreferences';

// ============================================================================
// SHARED TYPES & HELPERS
// ============================================================================

export type TechSpecPresetKey =
  | 'vinyl_cd_print'
  | 'merch_screen_seps'
  | 'band_logo_vector'
  | 'mix_master_stems';

export interface TechSpecPreset {
  key: TechSpecPresetKey;
  title: string;
  shortLabel: string;
  summary: string;
  specs: string[];
}

export const TECH_SPEC_PRESETS: TechSpecPreset[] = [
  {
    key: 'vinyl_cd_print',
    title: 'Vinyl / CD Print Ready',
    shortLabel: 'Vinyl / CD Print',
    summary: 'Pressing-plant compliant CMYK layout with bleed & die-cut templates',
    specs: [
      'CMYK color profile (300 DPI minimum, Total Ink Coverage ≤ 300%)',
      '0.125" / 3mm full bleed + 0.25" safety margins verified',
      'All typography outlined / embedded in print-ready PDF/X-1a',
      'Jacket, gatefold spine, center labels & insert die-lines aligned',
    ],
  },
  {
    key: 'merch_screen_seps',
    title: 'Merch Screen Separations',
    shortLabel: 'Merch Screen Seps',
    summary: 'Print-shop ready spot color / halftone separations on transparent artboards',
    specs: [
      'Pantone spot-color channels labeled with flash underbase plate',
      '300 DPI at full garment print dimensions (max 14" x 18")',
      'Halftone LPI frequency specified (45–55 LPI standard plastisol)',
      'Layered PSD/AI + flattened garment placement mockup included',
    ],
  },
  {
    key: 'band_logo_vector',
    title: 'Band Logo Vector Pack',
    shortLabel: 'Band Logo Vector',
    summary: 'Scalable master vector suite for stage banners, merch, and press kits',
    specs: [
      'Master editable vector files (.AI, .EPS, .SVG) with expanded strokes',
      'High-res transparent PNG exports (White, Black & Full Color @ 4000px+)',
      'Inverted monochrome lockup verified for dark & light flyers',
      'Commercial usage & full rights transfer summary attached',
    ],
  },
  {
    key: 'mix_master_stems',
    title: '24-bit Mix / Master Stems',
    shortLabel: '24-bit Stems',
    summary: 'Distribution-grade masters, instrumental bounces, and aligned stems',
    specs: [
      '24-bit / 48kHz WAV Master (Streaming + Vinyl Pre-Master variants)',
      '16-bit / 44.1kHz dithered CD / Bandcamp WAV masters',
      'Time-aligned grouped stems (Drums, Bass, Guitars, Vox, FX)',
      'ISRC / DDP metadata & loudness sheet (-14 LUFS / -8 LUFS ref) verified',
    ],
  },
];

export type ProofRoundLabel = 'Round 1' | 'Round 2' | 'Final Master';

export interface ContractProofEntry {
  id: string;
  round: ProofRoundLabel;
  fileUrl: string;
  fileName: string;
  notes: string;
  submittedAt: string;
  status: 'in_review' | 'revision_requested' | 'approved';
  clientFeedback?: string;
  reviewedAt?: string;
}

export type ActiveJobPipelineStage =
  | 'awaiting_deposit'
  | 'in_progress'
  | 'proof_sent'
  | 'revisions'
  | 'final_delivered';

export interface ContractWorkflowState {
  currentRound: ProofRoundLabel;
  proofs: ContractProofEntry[];
  finalApproved: boolean;
  approvedAssetUrl?: string;
  approvedAt?: string;
  techPresets: TechSpecPresetKey[];
  techCheckedItems: Record<string, boolean>;
  pipelineStage?: ActiveJobPipelineStage;
  dueDate?: string;
  quickProofUrl?: string;
  revisionCount?: number;
  deliveredAt?: string;
}

export const DEFAULT_CONTRACT_WORKFLOW: ContractWorkflowState = {
  currentRound: 'Round 1',
  proofs: [],
  finalApproved: false,
  techPresets: [],
  techCheckedItems: {},
};

export interface CreativeQuotePayload {
  id: string;
  scopeTitle: string;
  deliverables: string;
  flatRate: number;
  currency?: string;
  depositPercent: number;
  depositAmount: number;
  dueDate: string;
  packageId?: string | null;
  status: 'sent' | 'accepted_funded';
  createdAt: string;
  clientName?: string;
  proposalId?: string;
}

export const QUOTE_MESSAGE_PREFIX = 'NXS_QUOTE_V1::';

export function encodeQuoteMessage(quote: CreativeQuotePayload): string {
  return `${QUOTE_MESSAGE_PREFIX}${JSON.stringify(quote)}`;
}

export function parseQuoteMessage(raw?: string | null): CreativeQuotePayload | null {
  if (!raw || typeof raw !== 'string') return null;
  if (!raw.startsWith(QUOTE_MESSAGE_PREFIX)) return null;
  try {
    const parsed = JSON.parse(raw.slice(QUOTE_MESSAGE_PREFIX.length));
    if (parsed && typeof parsed.scopeTitle === 'string' && typeof parsed.flatRate === 'number') {
      return parsed as CreativeQuotePayload;
    }
    return null;
  } catch {
    return null;
  }
}

export function getTodayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

export function isItemEmbargoed(item: { embargo_until?: string | null } | null | undefined): boolean {
  if (!item?.embargo_until) return false;
  const clean = String(item.embargo_until).trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(clean)) return false;
  return clean > getTodayIsoDate();
}

async function uploadProofToStorage(file: File, userId: string): Promise<string> {
  const MAX_BYTES = 10 * 1024 * 1024;
  if (file.size > MAX_BYTES) {
    throw new Error('File exceeds 10 MB limit. Upload a compressed proof or link an external master.');
  }
  const supabase = getSupabase();
  if (!supabase) {
    throw new Error('Cloud storage client unavailable. Provide an external proof link instead.');
  }
  const prepared = await compressImageViaCanvas(file, {
    maxDimension: 1600,
    quality: 0.82,
    bucketName: 'flyers',
    pathOrToken: 'proof',
  });
  const uploadPayload: Blob = prepared instanceof Blob ? prepared : file;
  const contentType = uploadPayload.type || file.type || 'application/octet-stream';
  const rawName =
    uploadPayload instanceof File && uploadPayload.name ? uploadPayload.name : file.name;
  const safeName = rawName.replace(/[^a-zA-Z0-9._-]/g, '_');
  const storagePath = `portfolio/proofs/${userId || 'creative'}/${Date.now()}-${safeName}`;
  const { error: uploadError } = await supabase.storage
    .from('flyers')
    .upload(storagePath, uploadPayload, {
      upsert: true,
      cacheControl: '31536000',
      contentType,
    });
  if (uploadError) {
    throw new Error(uploadError.message || 'Storage upload failed.');
  }
  const { data } = supabase.storage.from('flyers').getPublicUrl(storagePath);
  if (!data?.publicUrl) {
    throw new Error('Could not resolve public URL for uploaded proof.');
  }
  return data.publicUrl;
}

// ============================================================================
// 1. CLIENT PROOFING, REVISION ROUNDS & APPROVAL GATE PANEL
// ============================================================================

interface ContractProofingPanelProps {
  contractId: string;
  clientName: string;
  projectTitle: string;
  userId: string;
  workflow: ContractWorkflowState;
  isEscrowReleased: boolean;
  isEscrowFunded?: boolean;
  viewerRole?: 'creative' | 'client';
  canReleaseEscrow?: boolean;
  onUpdateWorkflow: (next: ContractWorkflowState) => void;
  onTriggerEscrowRelease?: () => void;
  onPublishToPortfolio?: (prefill: { title: string; client: string; mediaUrl: string; orderId: string }) => void;
  triggerNotification: (msg: string) => void;
}

export const ContractProofingPanel: React.FC<ContractProofingPanelProps> = ({
  contractId,
  clientName,
  projectTitle,
  userId,
  workflow,
  isEscrowReleased,
  isEscrowFunded = false,
  viewerRole = 'creative',
  canReleaseEscrow = false,
  onUpdateWorkflow,
  onTriggerEscrowRelease,
  onPublishToPortfolio,
  triggerNotification,
}) => {
  const canReviewProofs = viewerRole === 'client';
  const [selectedRound, setSelectedRound] = useState<ProofRoundLabel>(workflow.currentRound || 'Round 1');
  const [proofUrlInput, setProofUrlInput] = useState('');
  const [proofNotes, setProofNotes] = useState('');
  const [isUploading, setIsUploading] = useState(false);
  const [revisionNoteForId, setRevisionNoteForId] = useState<string | null>(null);
  const [revisionFeedbackText, setRevisionFeedbackText] = useState('');

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsUploading(true);
    try {
      const publicUrl = await uploadProofToStorage(file, userId);
      const entry: ContractProofEntry = {
        id: generateUUID(),
        round: selectedRound,
        fileUrl: publicUrl,
        fileName: file.name,
        notes: proofNotes.trim() || `${selectedRound} deliverable uploaded for client proofing.`,
        submittedAt: new Date().toISOString(),
        status: 'in_review',
      };
      onUpdateWorkflow({
        ...workflow,
        currentRound: selectedRound,
        proofs: [entry, ...(workflow.proofs || [])],
      });
      setProofNotes('');
      triggerNotification(`✓ ${selectedRound} proof uploaded and queued for client review.`);
    } catch (err: any) {
      triggerNotification(`⚠️ Proof upload failed: ${err?.message || 'Unable to upload file.'}`);
    } finally {
      setIsUploading(false);
      e.target.value = '';
    }
  };

  const handleSubmitUrlProof = () => {
    const cleanUrl = proofUrlInput.trim();
    if (!cleanUrl || !/^https?:\/\//i.test(cleanUrl)) {
      triggerNotification('⚠️ Enter a valid https:// proof or deliverable link.');
      return;
    }
    const entry: ContractProofEntry = {
      id: generateUUID(),
      round: selectedRound,
      fileUrl: cleanUrl,
      fileName: cleanUrl.split('/').pop() || `${selectedRound} Master Link`,
      notes: proofNotes.trim() || `${selectedRound} proof submitted via verified cloud link.`,
      submittedAt: new Date().toISOString(),
      status: 'in_review',
    };
    onUpdateWorkflow({
      ...workflow,
      currentRound: selectedRound,
      proofs: [entry, ...(workflow.proofs || [])],
    });
    setProofUrlInput('');
    setProofNotes('');
    triggerNotification(`✓ ${selectedRound} deliverable submitted for approval.`);
  };

  const handleRequestRevision = (proofId: string) => {
    if (!canReviewProofs) {
      triggerNotification('⚠️ Only the hiring client can request revisions on submitted proofs.');
      return;
    }
    const feedback = revisionFeedbackText.trim();
    if (!feedback) {
      triggerNotification('⚠️ Add revision notes before requesting a new round.');
      return;
    }
    const nextRound: ProofRoundLabel =
      workflow.currentRound === 'Round 1' ? 'Round 2' : 'Final Master';
    const nextProofs = (workflow.proofs || []).map((p) =>
      p.id === proofId
        ? {
            ...p,
            status: 'revision_requested' as const,
            clientFeedback: feedback,
            reviewedAt: new Date().toISOString(),
          }
        : p
    );
    onUpdateWorkflow({
      ...workflow,
      currentRound: nextRound,
      finalApproved: false,
      proofs: nextProofs,
    });
    setSelectedRound(nextRound);
    setRevisionNoteForId(null);
    setRevisionFeedbackText('');
    triggerNotification(`🔄 Revision requested — advanced proofing gate to ${nextRound}.`);
  };

  const handleApproveFinalMaster = (proof: ContractProofEntry) => {
    if (!canReviewProofs) {
      triggerNotification('⚠️ Only the hiring client can approve the Final Master proof.');
      return;
    }
    const nextProofs = (workflow.proofs || []).map((p) =>
      p.id === proof.id
        ? { ...p, status: 'approved' as const, reviewedAt: new Date().toISOString() }
        : p
    );
    onUpdateWorkflow({
      ...workflow,
      currentRound: 'Final Master',
      finalApproved: true,
      approvedAssetUrl: proof.fileUrl,
      approvedAt: new Date().toISOString(),
      proofs: nextProofs,
    });
    triggerNotification('✓ Final Master approved! Asset unlocked and Payout Release enabled.');
  };

  return (
    <div className="bg-[#090b0e] border border-fuchsia-500/30 rounded-xl p-4 space-y-4 font-mono text-left">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-zinc-900 pb-3">
        <div>
          <span className="text-[9px] uppercase tracking-widest text-fuchsia-400 font-black flex items-center gap-1.5">
            <FileCheck2 className="w-3.5 h-3.5" />
            Client Proofing, Revision Rounds &amp; Approval Gate
          </span>
          <p className="text-[10px] text-zinc-500 mt-0.5 font-sans">
            Upload revision proofs, log client revision notes, and unlock Payout Protection release upon Final Master approval.
          </p>
        </div>
        <span
          className={`self-start sm:self-auto px-2.5 py-1 rounded-lg border text-[9px] font-black uppercase tracking-wider shrink-0 ${
            workflow.finalApproved
              ? 'bg-emerald-950/50 border-emerald-500/40 text-emerald-300'
              : 'bg-fuchsia-950/40 border-fuchsia-500/40 text-fuchsia-300'
          }`}
        >
          {workflow.finalApproved ? '✓ FINAL MASTER APPROVED' : `STAGE: ${workflow.currentRound.toUpperCase()}`}
        </span>
      </div>

      {/* Submit Proof / Deliverable Form */}
      {!isEscrowReleased && (
        <div className="bg-black/70 border border-zinc-900 rounded-xl p-3.5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[9.5px] font-black uppercase text-white tracking-wider">
              Submit Proof / Deliverable
            </span>
            <div className="flex items-center gap-1">
              {(['Round 1', 'Round 2', 'Final Master'] as ProofRoundLabel[]).map((rnd) => (
                <button
                  key={rnd}
                  type="button"
                  onClick={() => setSelectedRound(rnd)}
                  className={`px-2 py-1 rounded text-[9px] font-black uppercase border transition-all cursor-pointer ${
                    selectedRound === rnd
                      ? 'bg-fuchsia-600/25 border-fuchsia-500 text-fuchsia-200'
                      : 'bg-zinc-950 border-zinc-800 text-zinc-500 hover:text-zinc-300'
                  }`}
                >
                  {rnd}
                </button>
              ))}
            </div>
          </div>

          <input
            type="text"
            value={proofNotes}
            onChange={(e) => setProofNotes(e.target.value)}
            placeholder="Delivery notes (e.g. Updated bleed margins & metallic ink pass)..."
            className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-[11px] text-white font-sans focus:outline-none focus:border-fuchsia-500"
          />

          <div className="flex flex-col sm:flex-row gap-2">
            <label className="flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg bg-fuchsia-600 hover:bg-fuchsia-500 text-white text-[10px] font-black uppercase tracking-wider cursor-pointer transition-all shrink-0">
              <Upload className="w-3.5 h-3.5" />
              {isUploading ? 'Uploading...' : `Upload ${selectedRound}`}
              <input
                type="file"
                accept="image/*,application/pdf,audio/*,video/*"
                disabled={isUploading}
                onChange={handleFileChange}
                className="sr-only"
              />
            </label>
            <div className="flex flex-1 gap-1.5">
              <input
                type="url"
                value={proofUrlInput}
                onChange={(e) => setProofUrlInput(e.target.value)}
                placeholder="Or paste cloud proof link (https://...)..."
                className="flex-1 bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-[11px] text-white font-mono focus:outline-none focus:border-fuchsia-500"
              />
              <button
                type="button"
                onClick={handleSubmitUrlProof}
                className="px-3 py-2 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-fuchsia-500/30 text-fuchsia-300 text-[10px] font-black uppercase cursor-pointer shrink-0"
              >
                Attach Link
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Proofing History & Client Review Controls */}
      <div className="space-y-2.5">
        {workflow.proofs.length === 0 ? (
          <div className="p-4 text-center bg-black/40 border border-dashed border-zinc-800 rounded-xl">
            <p className="text-[10px] text-zinc-500 uppercase font-bold">
              No proofs submitted yet — upload Round 1 to start client approval tracking.
            </p>
          </div>
        ) : (
          workflow.proofs.map((proof) => {
            const isImage = /\.(png|jpe?g|webp|gif)(\?|$)/i.test(proof.fileUrl);
            return (
              <div
                key={proof.id}
                className={`p-3 rounded-xl border space-y-2.5 ${
                  proof.status === 'approved'
                    ? 'bg-emerald-950/15 border-emerald-500/35'
                    : proof.status === 'revision_requested'
                    ? 'bg-amber-950/15 border-amber-500/35'
                    : 'bg-zinc-950/80 border-zinc-800'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="px-2 py-0.5 rounded bg-fuchsia-950/60 border border-fuchsia-500/30 text-fuchsia-300 text-[9px] font-black uppercase">
                      {proof.round}
                    </span>
                    <a
                      href={proof.fileUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="text-[11px] font-bold text-white hover:text-fuchsia-300 truncate flex items-center gap-1"
                    >
                      {proof.fileName}
                      <ExternalLink className="w-3 h-3 shrink-0" />
                    </a>
                  </div>
                  <span
                    className={`text-[9px] font-black uppercase px-2 py-0.5 rounded border ${
                      proof.status === 'approved'
                        ? 'text-emerald-300 bg-emerald-950/50 border-emerald-500/40'
                        : proof.status === 'revision_requested'
                        ? 'text-amber-300 bg-amber-950/50 border-amber-500/40'
                        : 'text-sky-300 bg-sky-950/50 border-sky-500/40'
                    }`}
                  >
                    {proof.status === 'approved'
                      ? 'APPROVED MASTER'
                      : proof.status === 'revision_requested'
                      ? 'REVISION REQUESTED'
                      : 'AWAITING APPROVAL'}
                  </span>
                </div>

                {isImage && (
                  <div className="rounded-lg overflow-hidden border border-zinc-900 bg-black max-h-40 flex items-center justify-center">
                    <img
                      src={proof.fileUrl}
                      alt={proof.fileName}
                      className="max-h-40 w-auto object-contain"
                      referrerPolicy="no-referrer"
                    />
                  </div>
                )}

                <p className="text-[11px] text-zinc-400 font-sans">{proof.notes}</p>

                {proof.clientFeedback && (
                  <div className="p-2.5 rounded-lg bg-amber-950/25 border border-amber-500/30 text-[10.5px] text-amber-200 font-sans">
                    <span className="font-mono text-[9px] uppercase font-black text-amber-400 block mb-0.5">
                      Client Revision Feedback:
                    </span>
                    {proof.clientFeedback}
                  </div>
                )}

                {proof.status === 'in_review' && !workflow.finalApproved && !isEscrowReleased && (
                  canReviewProofs ? (
                    <div className="pt-1 space-y-2">
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => handleApproveFinalMaster(proof)}
                          className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-black text-[9.5px] font-black uppercase tracking-wider flex items-center gap-1 cursor-pointer"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Approve Final Master
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setRevisionNoteForId(revisionNoteForId === proof.id ? null : proof.id)
                          }
                          className="px-3 py-1.5 rounded-lg bg-amber-950/40 hover:bg-amber-900/50 border border-amber-500/40 text-amber-300 text-[9.5px] font-black uppercase tracking-wider flex items-center gap-1 cursor-pointer"
                        >
                          <RefreshCw className="w-3 h-3" />
                          Request Revision
                        </button>
                      </div>

                      {revisionNoteForId === proof.id && (
                        <div className="flex flex-col sm:flex-row gap-2 pt-1">
                          <input
                            type="text"
                            value={revisionFeedbackText}
                            onChange={(e) => setRevisionFeedbackText(e.target.value)}
                            placeholder="Enter client revision notes..."
                            className="flex-1 bg-black border border-amber-500/40 rounded-lg px-2.5 py-1.5 text-[11px] text-white font-sans focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => handleRequestRevision(proof.id)}
                            className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-black text-[9.5px] font-black uppercase cursor-pointer"
                          >
                            Save Feedback &amp; Next Round
                          </button>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="pt-1 flex items-center gap-1.5 text-[10px] text-sky-300/90 font-sans">
                      <AlertCircle className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                      <span>Submitted to {clientName} — awaiting client review &amp; Final Master approval.</span>
                    </div>
                  )
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Approval Gate Footer Actions */}
      <div className="pt-2 border-t border-zinc-900 flex flex-wrap items-center justify-between gap-2">
        {workflow.finalApproved ? (
          <>
            <div className="flex items-center gap-2 text-[10px] text-emerald-300">
              <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>
                {isEscrowFunded
                  ? 'Final Master approved by client — protected payout eligible for release.'
                  : 'Final Master approved — awaiting client Stripe funding before payout release.'}
              </span>
            </div>
            <div className="flex flex-wrap gap-2">
              {!isEscrowReleased && isEscrowFunded && canReleaseEscrow && onTriggerEscrowRelease && (
                <button
                  type="button"
                  onClick={onTriggerEscrowRelease}
                  className="px-3.5 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-black text-[10px] font-black uppercase tracking-wider cursor-pointer flex items-center gap-1 shadow-[0_0_15px_rgba(16,185,129,0.3)]"
                >
                  <DollarSign className="w-3.5 h-3.5" />
                  Release Payout
                </button>
              )}
              {isEscrowReleased && onPublishToPortfolio && (
                <button
                  type="button"
                  onClick={() =>
                    onPublishToPortfolio({
                      title: projectTitle,
                      client: clientName,
                      mediaUrl: workflow.approvedAssetUrl || workflow.proofs?.[0]?.fileUrl || '',
                      orderId: contractId,
                    })
                  }
                  className="px-3.5 py-1.5 rounded-lg bg-fuchsia-600 hover:bg-fuchsia-500 text-white text-[10px] font-black uppercase tracking-wider cursor-pointer flex items-center gap-1"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  Publish to Verified Portfolio
                </button>
              )}
            </div>
          </>
        ) : (
          <div className="flex items-center gap-2 text-[10px] text-zinc-500">
            <AlertCircle className="w-3.5 h-3.5 text-fuchsia-400 shrink-0" />
            <span>
              {canReviewProofs
                ? 'Approve a Final Master proof above to unlock final asset & payout release.'
                : 'Awaiting hiring client Final Master approval before protected payout can be authorized.'}
            </span>
          </div>
        )}
      </div>
    </div>
  );
};

// ============================================================================
// 2. ATTACHABLE TECHNICAL DELIVERY SPEC PRESETS (FULL COMMAND)
// ============================================================================

interface TechDeliverySpecPanelProps {
  workflow: ContractWorkflowState;
  onUpdateWorkflow: (next: ContractWorkflowState) => void;
}

export const TechDeliverySpecPanel: React.FC<TechDeliverySpecPanelProps> = ({
  workflow,
  onUpdateWorkflow,
}) => {
  const activePresets = workflow.techPresets || [];
  const checked = workflow.techCheckedItems || {};

  const togglePreset = (key: TechSpecPresetKey) => {
    const exists = activePresets.includes(key);
    const nextPresets = exists
      ? activePresets.filter((k) => k !== key)
      : [...activePresets, key];
    onUpdateWorkflow({ ...workflow, techPresets: nextPresets });
  };

  const toggleSpecItem = (specId: string) => {
    onUpdateWorkflow({
      ...workflow,
      techCheckedItems: { ...checked, [specId]: !checked[specId] },
    });
  };

  return (
    <div className="bg-[#090b0e] border border-purple-500/30 rounded-xl p-4 space-y-3.5 font-mono text-left">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-900 pb-2.5">
        <div>
          <span className="text-[9px] uppercase tracking-widest text-purple-300 font-black flex items-center gap-1.5">
            <Layers className="w-3.5 h-3.5 text-fuchsia-400" />
            Attachable Technical Delivery Spec Presets
          </span>
          <p className="text-[10px] text-zinc-500 font-sans mt-0.5">
            Attach print, merch, vector, or audio master technical specs to track deliverables cleanly.
          </p>
        </div>
        <span className="text-[9px] px-2 py-0.5 rounded bg-purple-950/50 border border-purple-500/30 text-purple-300 uppercase font-bold">
          {activePresets.length} Attached
        </span>
      </div>

      {/* Preset Selector Chips */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        {TECH_SPEC_PRESETS.map((preset) => {
          const isAttached = activePresets.includes(preset.key);
          return (
            <button
              key={preset.key}
              type="button"
              onClick={() => togglePreset(preset.key)}
              className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer flex items-start justify-between gap-2 ${
                isAttached
                  ? 'bg-fuchsia-950/30 border-fuchsia-500/60 text-white'
                  : 'bg-black/60 border-zinc-900 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200'
              }`}
            >
              <div>
                <span className="block text-[10px] font-black uppercase tracking-wider">
                  {preset.title}
                </span>
                <span className="block text-[9.5px] text-zinc-500 font-sans mt-0.5">
                  {preset.summary}
                </span>
              </div>
              <span
                className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 mt-0.5 ${
                  isAttached
                    ? 'bg-fuchsia-500 border-fuchsia-400 text-black'
                    : 'bg-zinc-950 border-zinc-800 text-zinc-600'
                }`}
              >
                {isAttached ? <Check className="w-3 h-3" /> : '+'}
              </span>
            </button>
          );
        })}
      </div>

      {/* Attached Technical Checklist Specs */}
      {activePresets.length > 0 && (
        <div className="space-y-3 pt-1">
          {TECH_SPEC_PRESETS.filter((p) => activePresets.includes(p.key)).map((preset) => {
            const doneCount = preset.specs.filter(
              (_, i) => checked[`${preset.key}:${i}`]
            ).length;
            return (
              <div
                key={preset.key}
                className="bg-black/70 border border-zinc-900 rounded-xl p-3 space-y-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-black uppercase text-fuchsia-300">
                    {preset.title}
                  </span>
                  <span className="text-[9px] text-zinc-400">
                    {doneCount}/{preset.specs.length} Verified
                  </span>
                </div>
                <div className="space-y-1.5">
                  {preset.specs.map((spec, idx) => {
                    const specId = `${preset.key}:${idx}`;
                    const isChecked = !!checked[specId];
                    return (
                      <button
                        key={specId}
                        type="button"
                        onClick={() => toggleSpecItem(specId)}
                        className={`w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg border text-left transition-all cursor-pointer ${
                          isChecked
                            ? 'bg-emerald-950/20 border-emerald-500/35 text-emerald-200'
                            : 'bg-zinc-950/80 border-zinc-900 text-zinc-300 hover:border-zinc-700'
                        }`}
                      >
                        <span
                          className={`w-4 h-4 rounded flex items-center justify-center border shrink-0 ${
                            isChecked
                              ? 'bg-emerald-500 border-emerald-400 text-black'
                              : 'bg-black border-zinc-700'
                          }`}
                        >
                          {isChecked && <Check className="w-2.5 h-2.5" />}
                        </span>
                        <span className="text-[10.5px] font-sans leading-snug">{spec}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

// ============================================================================
// 3. ONE-TAP CUSTOM QUOTE BUILDER MODAL & ACTIONABLE QUOTE CARD
// ============================================================================

export interface SavedCreativePackageOption {
  id: string;
  title: string;
  category?: string;
  description?: string;
  price_cents: number;
  currency?: string;
  turnaround_days?: number;
}

interface CustomQuoteModalProps {
  isOpen: boolean;
  clientName: string;
  initialScope?: string;
  initialDeliverables?: string;
  packages: SavedCreativePackageOption[];
  isSending?: boolean;
  onClose: () => void;
  onSubmitQuote: (quote: CreativeQuotePayload) => Promise<void> | void;
}

export const CustomQuoteModal: React.FC<CustomQuoteModalProps> = ({
  isOpen,
  clientName,
  initialScope = '',
  initialDeliverables = '',
  packages,
  isSending = false,
  onClose,
  onSubmitQuote,
}) => {
  const localePrefs = useLocalePreferences();
  const [selectedPackageId, setSelectedPackageId] = useState<string>('');
  const [scopeTitle, setScopeTitle] = useState(initialScope);
  const [deliverables, setDeliverables] = useState(initialDeliverables);
  const [flatRateStr, setFlatRateStr] = useState('450');
  const [depositPercent, setDepositPercent] = useState<number>(50);
  const [dueDate, setDueDate] = useState<string>(() => {
    const d = new Date(Date.now() + 7 * 86400_000);
    return d.toISOString().slice(0, 10);
  });

  if (!isOpen) return null;

  const selectedPkg = packages.find((p) => p.id === selectedPackageId);
  const quoteCurrency = normalizeCurrencyCode(selectedPkg?.currency || localePrefs.currency);
  const flatRate = Math.max(0, Number(flatRateStr) || 0);
  const depositAmount = Math.round((flatRate * depositPercent) / 100);

  const handleSelectPackage = (pkgId: string) => {
    setSelectedPackageId(pkgId);
    const pkg = packages.find((p) => p.id === pkgId);
    if (!pkg) return;
    setScopeTitle(pkg.title);
    setDeliverables(pkg.description || `${pkg.title} deliverables package`);
    const pkgCurrency = normalizeCurrencyCode(pkg.currency || localePrefs.currency);
    setFlatRateStr(String(Math.round(fromStripeMinorUnits(pkg.price_cents || 0, pkgCurrency))));
    if (pkg.turnaround_days && pkg.turnaround_days > 0) {
      const target = new Date(Date.now() + pkg.turnaround_days * 86400_000);
      setDueDate(target.toISOString().slice(0, 10));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!scopeTitle.trim() || flatRate <= 0) return;
    const payload: CreativeQuotePayload = {
      id: generateUUID(),
      scopeTitle: scopeTitle.trim(),
      deliverables: deliverables.trim() || 'Custom creative scope & verified final master delivery.',
      flatRate,
      currency: quoteCurrency,
      depositPercent,
      depositAmount,
      dueDate,
      packageId: selectedPackageId || null,
      status: 'sent',
      createdAt: new Date().toISOString(),
      clientName,
    };
    await onSubmitQuote(payload);
  };

  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/85 backdrop-blur-sm" onClick={onClose} />
      <div className="relative z-10 w-full max-w-lg bg-[#090b0e] border border-fuchsia-500/40 rounded-2xl overflow-hidden shadow-2xl font-mono">
        <div className="px-5 py-4 bg-black border-b border-zinc-900 flex items-center justify-between">
          <div>
            <h3 className="text-xs font-black uppercase tracking-widest text-fuchsia-300 flex items-center gap-2">
              <FileText className="w-4 h-4 text-fuchsia-400" />
              One-Tap Custom Quote Builder
            </h3>
            <p className="text-[10px] text-zinc-500 uppercase mt-0.5">
              Client: <span className="text-white font-bold">{clientName}</span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg bg-zinc-950 border border-zinc-800 text-zinc-400 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          {/* Pre-fill from Saved Service Packages */}
          {packages.length > 0 && (
            <div className="space-y-1.5">
              <label className="text-[9px] uppercase tracking-widest text-fuchsia-400 font-black flex items-center gap-1">
                <Package className="w-3 h-3" />
                Pre-Fill from Saved Service Package
              </label>
              <select
                value={selectedPackageId}
                onChange={(e) => handleSelectPackage(e.target.value)}
                className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-fuchsia-500"
              >
                <option value="">-- Custom Scope (Manual Entry) --</option>
                {packages.map((pkg) => (
                  <option key={pkg.id} value={pkg.id}>
                    {pkg.title} — {formatMinorCurrency(pkg.price_cents || 0, pkg.currency || localePrefs.currency)}
                    {pkg.turnaround_days ? ` (${pkg.turnaround_days}d)` : ''}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="space-y-1">
            <label className="text-[9px] uppercase tracking-widest text-zinc-400 font-bold">
              Scope Title
            </label>
            <input
              type="text"
              required
              value={scopeTitle}
              onChange={(e) => setScopeTitle(e.target.value)}
              placeholder="e.g. Gatefold Vinyl Art + 2 Tour Tee Separations"
              className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-fuchsia-500"
            />
          </div>

          <div className="space-y-1">
            <label className="text-[9px] uppercase tracking-widest text-zinc-400 font-bold">
              Deliverables &amp; Revision Terms
            </label>
            <textarea
              rows={3}
              value={deliverables}
              onChange={(e) => setDeliverables(e.target.value)}
              placeholder="Specify print-ready files, revision rounds included, and usage rights..."
              className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-2 text-xs text-white font-sans focus:outline-none focus:border-fuchsia-500"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="space-y-1">
              <label className="text-[9px] uppercase tracking-widest text-zinc-400 font-bold">
                Flat Rate ({getCurrencySymbol(quoteCurrency)} {quoteCurrency})
              </label>
              <input
                type="number"
                min={1}
                step={1}
                required
                value={flatRateStr}
                onChange={(e) => setFlatRateStr(e.target.value)}
                className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-2 text-xs text-emerald-400 font-bold focus:outline-none focus:border-fuchsia-500"
              />
            </div>

            <div className="space-y-1">
              <label className="text-[9px] uppercase tracking-widest text-zinc-400 font-bold">
                Deposit %
              </label>
              <select
                value={depositPercent}
                onChange={(e) => setDepositPercent(Number(e.target.value))}
                className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-fuchsia-500"
              >
                <option value={25}>25% Deposit</option>
                <option value={50}>50% Deposit</option>
                <option value={75}>75% Deposit</option>
                <option value={100}>100% Upfront</option>
              </select>
            </div>

            <div className="space-y-1">
              <label className="text-[9px] uppercase tracking-widest text-zinc-400 font-bold">
                Target Due Date
              </label>
              <input
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-fuchsia-500"
              />
            </div>
          </div>

          {/* Live Deposit Breakdown */}
          <div className="bg-fuchsia-950/20 border border-fuchsia-500/30 rounded-xl p-3 flex items-center justify-between text-[10px]">
            <div>
              <span className="text-zinc-400 uppercase block">Due on Acceptance ({depositPercent}%)</span>
              <span className="text-emerald-400 font-black text-sm">
                {formatCurrency(depositAmount, quoteCurrency)} {quoteCurrency}
              </span>
            </div>
            <div className="text-right">
              <span className="text-zinc-400 uppercase block">Balance on Final Master</span>
              <span className="text-white font-black text-sm">
                {formatCurrency(Math.max(0, flatRate - depositAmount), quoteCurrency)} {quoteCurrency}
              </span>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-zinc-900">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl bg-zinc-950 border border-zinc-800 text-zinc-400 hover:text-white text-[10px] font-black uppercase cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSending || !scopeTitle.trim() || flatRate <= 0}
              className="px-4 py-2 rounded-xl bg-fuchsia-600 hover:bg-fuchsia-500 disabled:opacity-40 text-white text-[10px] font-black uppercase tracking-wider cursor-pointer flex items-center gap-1.5"
            >
              <Send className="w-3.5 h-3.5" />
              {isSending ? 'Sending Quote...' : 'Insert Actionable Quote Card'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

interface QuoteMessageCardProps {
  quote: CreativeQuotePayload;
  isAccepted?: boolean;
  isFunded?: boolean;
  viewerRole?: 'creative' | 'client';
  onAcceptAndFund?: (quote: CreativeQuotePayload) => void;
}

export const QuoteMessageCard: React.FC<QuoteMessageCardProps> = ({
  quote,
  isAccepted,
  isFunded = false,
  viewerRole = 'creative',
  onAcceptAndFund,
}) => {
  const localePrefs = useLocalePreferences();
  const quoteCurrency = normalizeCurrencyCode(quote.currency || localePrefs.currency);
  const funded = Boolean(isFunded);
  const accepted = Boolean(isAccepted || funded);
  return (
    <div className="w-full max-w-sm bg-[#0b0d12] border border-fuchsia-500/45 rounded-xl p-3.5 space-y-2.5 font-mono shadow-lg text-left">
      <div className="flex items-center justify-between gap-2 border-b border-zinc-900 pb-2">
        <span className="text-[9px] font-black uppercase tracking-widest text-fuchsia-400 flex items-center gap-1">
          <FileText className="w-3 h-3" />
          CUSTOM QUOTE CARD
        </span>
        <span
          className={`px-2 py-0.5 rounded text-[8.5px] font-black uppercase border ${
            funded
              ? 'bg-emerald-950/60 border-emerald-500/40 text-emerald-300'
              : accepted
              ? 'bg-sky-950/50 border-sky-500/35 text-sky-300'
              : 'bg-amber-950/50 border-amber-500/35 text-amber-300'
          }`}
        >
          {funded ? 'STRIPE FUNDED' : accepted ? 'ACCEPTED • UNFUNDED' : 'AWAITING CLIENT FUNDING'}
        </span>
      </div>

      <div>
        <h4 className="text-xs font-black text-white uppercase tracking-wide">{quote.scopeTitle}</h4>
        <p className="text-[11px] text-zinc-400 font-sans mt-1 leading-relaxed">
          {quote.deliverables}
        </p>
      </div>

      <div className="grid grid-cols-3 gap-2 bg-black/70 border border-zinc-900 rounded-lg p-2 text-[9.5px]">
        <div>
          <span className="text-zinc-500 uppercase block text-[8px]">Flat Rate</span>
          <span className="text-white font-black">{formatCurrency(quote.flatRate, quoteCurrency)}</span>
        </div>
        <div>
          <span className="text-zinc-500 uppercase block text-[8px]">Deposit ({quote.depositPercent}%)</span>
          <span className="text-emerald-400 font-black">{formatCurrency(quote.depositAmount, quoteCurrency)}</span>
        </div>
        <div>
          <span className="text-zinc-500 uppercase block text-[8px]">Due Date</span>
          <span className="text-fuchsia-300 font-bold">{quote.dueDate || 'Flexible'}</span>
        </div>
      </div>

      {!funded && viewerRole === 'client' && onAcceptAndFund && (
        <button
          type="button"
          onClick={() => onAcceptAndFund(quote)}
          className="w-full py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-black text-[10px] font-black uppercase tracking-wider cursor-pointer flex items-center justify-center gap-1.5 transition-all"
        >
          <ShieldCheck className="w-3.5 h-3.5" />
          Checkout &amp; Fund Deposit ({formatCurrency(quote.depositAmount, quoteCurrency)})
        </button>
      )}
      {!funded && viewerRole === 'creative' && (
        <div className="w-full py-1.5 px-2.5 rounded-lg bg-zinc-950 border border-zinc-800 text-zinc-400 text-[9.5px] font-sans text-center">
          Quote sent — client must complete Stripe checkout before deposit is funded.
        </div>
      )}
    </div>
  );
};

// ============================================================================
// 4. EMBARGO-AWARE "PUBLISH TO VERIFIED PORTFOLIO" MODAL
// ============================================================================

export interface PublishPortfolioSubmission {
  title: string;
  client: string;
  mediaUrl: string;
  embargoUntil: string | null;
  verifiedOrderId?: string;
}

interface EmbargoPortfolioModalProps {
  isOpen: boolean;
  userId: string;
  initialTitle: string;
  initialClient: string;
  initialMediaUrl: string;
  verifiedOrderId?: string;
  onClose: () => void;
  onPublish: (data: PublishPortfolioSubmission) => Promise<void> | void;
  triggerNotification: (msg: string) => void;
}

export const EmbargoPortfolioModal: React.FC<EmbargoPortfolioModalProps> = ({
  isOpen,
  userId,
  initialTitle,
  initialClient,
  initialMediaUrl,
  verifiedOrderId,
  onClose,
  onPublish,
  triggerNotification,
}) => {
  const [title, setTitle] = useState(initialTitle);
  const [client, setClient] = useState(initialClient);
  const [mediaUrl, setMediaUrl] = useState(initialMediaUrl);
  const [embargoUntil, setEmbargoUntil] = useState('');
  const [isUploading, setIsUploading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  React.useEffect(() => {
    if (isOpen) {
      setTitle(initialTitle);
      setClient(initialClient);
      setMediaUrl(initialMediaUrl);
      setEmbargoUntil('');
    }
  }, [isOpen, initialTitle, initialClient, initialMediaUrl]);

  if (!isOpen) return null;

  const handleUploadAsset = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsUploading(true);
    try {
      const publicUrl = await uploadProofToStorage(file, userId);
      setMediaUrl(publicUrl);
      triggerNotification('✓ Showcase media uploaded to cloud storage.');
    } catch (err: any) {
      triggerNotification(`⚠️ Upload failed: ${err?.message || 'Could not upload file.'}`);
    } finally {
      setIsUploading(false);
      e.target.value = '';
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    if (!mediaUrl.trim() || !/^https?:\/\//i.test(mediaUrl.trim())) {
      triggerNotification('⚠️ Upload an artwork file or provide a valid https:// media URL.');
      return;
    }
    setIsSaving(true);
    try {
      await onPublish({
        title: title.trim(),
        client: client.trim() || 'Verified Client',
        mediaUrl: mediaUrl.trim(),
        embargoUntil: embargoUntil.trim() || null,
        verifiedOrderId,
      });
      onClose();
    } finally {
      setIsSaving(false);
    }
  };

  const isFutureEmbargo = Boolean(embargoUntil && embargoUntil > getTodayIsoDate());

  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/85 backdrop-blur-sm" onClick={onClose} />
      <div className="relative z-10 w-full max-w-md bg-[#090b0e] border border-fuchsia-500/40 rounded-2xl overflow-hidden shadow-2xl font-mono">
        <div className="px-5 py-4 bg-black border-b border-zinc-900 flex items-center justify-between">
          <div>
            <h3 className="text-xs font-black uppercase tracking-widest text-fuchsia-300 flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-fuchsia-400" />
              Publish to Verified Portfolio
            </h3>
            <p className="text-[10px] text-zinc-500 uppercase mt-0.5">
              Completed Commission Showcase + Release Embargo
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg bg-zinc-950 border border-zinc-800 text-zinc-400 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          <div className="space-y-1">
            <label className="text-[9px] uppercase tracking-widest text-zinc-400 font-bold">
              Portfolio Piece Title
            </label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-fuchsia-500"
            />
          </div>

          <div className="space-y-1">
            <label className="text-[9px] uppercase tracking-widest text-zinc-400 font-bold">
              Verified Client / Band / Label
            </label>
            <input
              type="text"
              value={client}
              onChange={(e) => setClient(e.target.value)}
              className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-fuchsia-500"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-[9px] uppercase tracking-widest text-zinc-400 font-bold">
              Final Master Media URL or Upload
            </label>
            <div className="flex gap-2">
              <input
                type="url"
                value={mediaUrl}
                onChange={(e) => setMediaUrl(e.target.value)}
                placeholder="https://..."
                className="flex-1 bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-fuchsia-500"
              />
              <label className="px-3 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-fuchsia-500/35 text-fuchsia-300 text-[10px] font-black uppercase cursor-pointer flex items-center gap-1 shrink-0">
                <Upload className="w-3.5 h-3.5" />
                {isUploading ? '...' : 'Upload'}
                <input
                  type="file"
                  accept="image/*,video/*,audio/*"
                  disabled={isUploading}
                  onChange={handleUploadAsset}
                  className="sr-only"
                />
              </label>
            </div>
          </div>

          {/* Embargo Until Release Date Picker */}
          <div className="bg-amber-950/15 border border-amber-500/30 rounded-xl p-3.5 space-y-2">
            <label className="text-[9.5px] uppercase tracking-widest text-amber-300 font-black flex items-center gap-1.5">
              <Lock className="w-3.5 h-3.5" />
              Embargo Until Release Date (Optional)
            </label>
            <input
              type="date"
              min={getTodayIsoDate()}
              value={embargoUntil}
              onChange={(e) => setEmbargoUntil(e.target.value)}
              className="w-full bg-black border border-amber-500/35 rounded-lg px-3 py-2 text-xs text-amber-200 focus:outline-none focus:border-amber-400"
            />
            <p className="text-[10px] text-zinc-400 font-sans leading-relaxed">
              {isFutureEmbargo
                ? `🔒 Hidden from your public Profile Card and Lookbook until ${embargoUntil}. Only visible privately in your Creative Workspace.`
                : 'Leave blank to publish immediately to your public Verified Portfolio.'}
            </p>
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-zinc-900">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl bg-zinc-950 border border-zinc-800 text-zinc-400 hover:text-white text-[10px] font-black uppercase cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSaving || isUploading}
              className="px-4 py-2 rounded-xl bg-fuchsia-600 hover:bg-fuchsia-500 disabled:opacity-40 text-white text-[10px] font-black uppercase tracking-wider cursor-pointer flex items-center gap-1.5"
            >
              {isFutureEmbargo ? <Lock className="w-3.5 h-3.5" /> : <Sparkles className="w-3.5 h-3.5" />}
              {isSaving
                ? 'Publishing...'
                : isFutureEmbargo
                ? 'Save Under Embargo'
                : 'Publish Verified Piece'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
