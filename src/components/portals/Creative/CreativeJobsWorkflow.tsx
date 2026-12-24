import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Briefcase,
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  ExternalLink,
  Link2,
  Plus,
  RefreshCw,
  Send,
  Shield,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  ActiveJobPipelineStage,
  ContractWorkflowState,
  DEFAULT_CONTRACT_WORKFLOW,
  ContractProofingPanel,
  TechDeliverySpecPanel,
  PublishPortfolioSubmission,
} from './CreativeWorkflowPanels';
import {
  formatCurrency,
  getCurrencySymbol,
  normalizeCurrencyCode,
} from '../../../utils/localePreferences';
import { generateUUID } from '../../../supabase';

// ============================================================================
// TYPES & CONSTANTS
// ============================================================================

export type JobsSubView = 'open' | 'pitches' | 'active';

export type PitchStatus = 'sent' | 'viewed' | 'shortlisted' | 'declined';

export interface CustomCreativeJob {
  id: string;
  clientName: string;
  projectTitle: string;
  fee: number;
  currency: string;
  dueDate: string; // YYYY-MM-DD
  stage: ActiveJobPipelineStage;
  proofLink: string;
  revisionCount: number;
  notes: string;
  clientContact?: string;
  createdAt: string;
  updatedAt: string;
  deliveredAt?: string | null;
  source: 'custom_job';
}

export interface SentPitchRecord {
  id: string;
  gigId: string;
  gigTitle: string;
  clientName: string;
  clientCreatorId?: string | null;
  budget: string;
  category: string;
  pitchLetter: string;
  status: PitchStatus;
  submittedAt: string;
  lastFollowUpAt?: string | null;
  followUpCount: number;
}

export const ACTIVE_JOB_PIPELINE_STAGES: Array<{
  key: ActiveJobPipelineStage;
  label: string;
  shortLabel: string;
}> = [
  { key: 'awaiting_deposit', label: 'Awaiting Deposit', shortLabel: 'Deposit' },
  { key: 'in_progress', label: 'In Progress', shortLabel: 'In Progress' },
  { key: 'proof_sent', label: 'Proof Sent', shortLabel: 'Proof Sent' },
  { key: 'revisions', label: 'Revisions', shortLabel: 'Revisions' },
  { key: 'final_delivered', label: 'Final Delivered', shortLabel: 'Delivered' },
];

export const PITCH_STATUS_OPTIONS: Array<{
  key: PitchStatus;
  label: string;
}> = [
  { key: 'sent', label: 'Sent' },
  { key: 'viewed', label: 'Viewed' },
  { key: 'shortlisted', label: 'Shortlisted' },
  { key: 'declined', label: 'Declined' },
];

// ============================================================================
// PURE HELPERS (TESTABLE)
// ============================================================================

/**
 * Parses turnaround text like "3-5 Days", "2 Weeks", "48 Hours" into a default day count.
 */
export function parseTurnaroundDays(turnaroundEstimate?: string | null): number {
  const raw = String(turnaroundEstimate || '').trim().toLowerCase();
  if (!raw) return 7;

  const numbers = raw.match(/\d+(?:\.\d+)?/g)?.map(Number).filter((n) => Number.isFinite(n) && n > 0) || [];
  const primaryNumber = numbers.length > 0 ? numbers[numbers.length - 1] : 7;

  if (raw.includes('hour') || raw.includes('hr')) {
    return Math.max(1, Math.ceil(primaryNumber / 24));
  }
  if (raw.includes('week') || raw.includes('wk')) {
    return Math.max(1, Math.round(primaryNumber * 7));
  }
  if (raw.includes('month') || raw.includes('mo')) {
    return Math.max(7, Math.round(primaryNumber * 30));
  }
  return Math.max(1, Math.min(90, Math.round(primaryNumber)));
}

/**
 * Computes an ISO YYYY-MM-DD due date offset by the creative's turnaround window.
 */
export function computeDefaultDueDate(
  turnaroundEstimate?: string | null,
  fromDate: Date = new Date()
): string {
  const days = parseTurnaroundDays(turnaroundEstimate);
  const target = new Date(fromDate.getFullYear(), fromDate.getMonth(), fromDate.getDate() + days);
  const y = target.getFullYear();
  const m = String(target.getMonth() + 1).padStart(2, '0');
  const d = String(target.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Parses a YYYY-MM-DD or freeform deadline string into a valid YYYY-MM-DD date if possible.
 */
export function normalizeDueDateInput(raw?: string | null): string {
  if (!raw) return '';
  const trimmed = String(raw).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  const parsed = new Date(trimmed);
  if (!Number.isNaN(parsed.getTime()) && parsed.getFullYear() >= 2020) {
    const y = parsed.getFullYear();
    const m = String(parsed.getMonth() + 1).padStart(2, '0');
    const d = String(parsed.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  return '';
}

/**
 * Expands a YYYY-MM-DD start date and optional end date into an inclusive list of YYYY-MM-DD strings.
 * Safely caps multi-day lockouts (default 60 days) and falls back to [startIso] if endIso is empty or earlier.
 */
export function expandDateRangeIso(
  startIso: string,
  endIso?: string | null,
  maxDays = 60
): string[] {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startIso)) return [];
  const [sy, sm, sd] = startIso.split('-').map(Number);
  const start = new Date(sy, sm - 1, sd);
  if (Number.isNaN(start.getTime())) return [];

  const cleanEnd = endIso && /^\d{4}-\d{2}-\d{2}$/.test(endIso.trim()) ? endIso.trim() : '';
  if (!cleanEnd || cleanEnd <= startIso) return [startIso];

  const [ey, em, ed] = cleanEnd.split('-').map(Number);
  const end = new Date(ey, em - 1, ed);
  if (Number.isNaN(end.getTime()) || end < start) return [startIso];

  const dates: string[] = [];
  const limit = Math.max(1, Math.min(365, maxDays));
  const cursor = new Date(start.getFullYear(), start.getMonth(), start.getDate());
  while (cursor <= end && dates.length < limit) {
    const y = cursor.getFullYear();
    const m = String(cursor.getMonth() + 1).padStart(2, '0');
    const d = String(cursor.getDate()).padStart(2, '0');
    dates.push(`${y}-${m}-${d}`);
    cursor.setDate(cursor.getDate() + 1);
  }
  return dates;
}

export interface DeadlineUrgency {
  label: string;
  isDueSoon: boolean;
  isOverdue: boolean;
  hoursRemaining: number | null;
}

/**
 * Evaluates due-date countdown and flags items due within 48 hours (or overdue).
 */
export function getDeadlineUrgency(
  dueDateIso?: string | null,
  isDelivered = false,
  now: Date = new Date()
): DeadlineUrgency {
  if (!dueDateIso || !/^\d{4}-\d{2}-\d{2}$/.test(dueDateIso)) {
    return { label: 'No due date', isDueSoon: false, isOverdue: false, hoursRemaining: null };
  }
  if (isDelivered) {
    return { label: `Delivered (${dueDateIso})`, isDueSoon: false, isOverdue: false, hoursRemaining: null };
  }

  const [y, m, d] = dueDateIso.split('-').map(Number);
  // Treat due date as end-of-day local time (23:59) so "due today" doesn't show overdue at noon
  const dueEnd = new Date(y, m - 1, d, 23, 59, 59, 999);
  const diffMs = dueEnd.getTime() - now.getTime();
  const hoursRemaining = Math.round(diffMs / (1000 * 60 * 60));

  if (diffMs < 0) {
    const overdueDays = Math.max(1, Math.ceil(Math.abs(diffMs) / (1000 * 60 * 60 * 24)));
    return {
      label: `Overdue ${overdueDays}d`,
      isDueSoon: true,
      isOverdue: true,
      hoursRemaining,
    };
  }

  if (hoursRemaining <= 24) {
    return {
      label: hoursRemaining <= 12 ? 'Due Today (<12h)' : 'Due Today',
      isDueSoon: true,
      isOverdue: false,
      hoursRemaining,
    };
  }

  if (hoursRemaining <= 48) {
    return {
      label: 'Due Tomorrow (<48h)',
      isDueSoon: true,
      isOverdue: false,
      hoursRemaining,
    };
  }

  const daysRemaining = Math.ceil(diffMs / (1000 * 60 * 60 * 24));
  return {
    label: `Due in ${daysRemaining}d`,
    isDueSoon: false,
    isOverdue: false,
    hoursRemaining,
  };
}

/**
 * Derives the active pipeline stage for a platform proposal/contract.
 */
export function deriveContractPipelineStage(
  workflow: ContractWorkflowState | undefined,
  isEscrowFunded: boolean,
  isEscrowReleased: boolean
): ActiveJobPipelineStage {
  if (isEscrowReleased || workflow?.finalApproved) return 'final_delivered';
  if (workflow?.pipelineStage) return workflow.pipelineStage;
  const latestProof = workflow?.proofs?.[0];
  if (latestProof?.status === 'revision_requested') return 'revisions';
  if (latestProof) return 'proof_sent';
  if (isEscrowFunded) return 'in_progress';
  return 'awaiting_deposit';
}

export function mapDbPitchStatus(rawStatus?: string | null): PitchStatus {
  const s = String(rawStatus || '').toLowerCase().trim();
  if (s === 'viewed' || s === 'seen' || s === 'read') return 'viewed';
  if (s === 'shortlisted' || s === 'accepted' || s === 'interview') return 'shortlisted';
  if (s === 'declined' || s === 'rejected' || s === 'closed') return 'declined';
  return 'sent';
}

function formatShortDate(iso?: string | null): string {
  if (!iso) return 'Recently';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Recently';
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

// ============================================================================
// ACTIVE WORK QUEUE PANEL
// ============================================================================

export interface ActiveProposalItem {
  id: string;
  bandName: string;
  bandId?: string | null;
  clientId?: string | null;
  payerId?: string | null;
  creativeId?: string | null;
  projectType: string;
  deadline: string;
  description: string;
  proposedFee: string;
  status: 'pending' | 'accepted' | 'declined';
  source?: string;
  paymentIntentId?: string | null;
  payoutFundedAmount?: number;
}

interface ActiveWorkQueuePanelProps {
  acceptedProposals: ActiveProposalItem[];
  customJobs: CustomCreativeJob[];
  contractWorkflows: Record<string, ContractWorkflowState>;
  releasedEscrowProjIds: string[];
  turnaroundEstimate: string;
  creativeCurrency: string;
  creativeViewMode: 'simple' | 'full';
  userId: string;
  isProposalEscrowFunded: (prop: ActiveProposalItem) => boolean;
  canCurrentUserReleaseProposal: (prop: ActiveProposalItem) => boolean;
  onUpdateContractWorkflow: (contractId: string, nextState: ContractWorkflowState) => Promise<void> | void;
  onUpdateCustomJob: (jobId: string, patch: Partial<CustomCreativeJob>) => Promise<void> | void;
  onDeleteCustomJob: (jobId: string) => Promise<void> | void;
  onTriggerEscrowRelease: (prop: ActiveProposalItem) => void;
  onPublishToPortfolio: (prefill: { title: string; client: string; mediaUrl: string; orderId?: string }) => void;
  onOpenCustomJobModal: () => void;
  triggerNotification: (msg: string) => void;
}

export const ActiveWorkQueuePanel: React.FC<ActiveWorkQueuePanelProps> = ({
  acceptedProposals,
  customJobs,
  contractWorkflows,
  releasedEscrowProjIds,
  turnaroundEstimate,
  creativeCurrency,
  creativeViewMode,
  userId,
  isProposalEscrowFunded,
  canCurrentUserReleaseProposal,
  onUpdateContractWorkflow,
  onUpdateCustomJob,
  onDeleteCustomJob,
  onTriggerEscrowRelease,
  onPublishToPortfolio,
  onOpenCustomJobModal,
  triggerNotification,
}) => {
  const [proofLinkDrafts, setProofLinkDrafts] = useState<Record<string, string>>({});
  const [expandedAdvancedId, setExpandedAdvancedId] = useState<string | null>(null);
  const [showCompleted, setShowCompleted] = useState(false);

  const defaultDueDate = useMemo(
    () => computeDefaultDueDate(turnaroundEstimate),
    [turnaroundEstimate]
  );

  // Unified list of platform contracts + custom jobs
  const unifiedItems = useMemo(() => {
    const platformEntries = acceptedProposals.map((prop) => {
      const wf = contractWorkflows[prop.id] || DEFAULT_CONTRACT_WORKFLOW;
      const isReleased = releasedEscrowProjIds.includes(prop.id);
      const isFunded = isProposalEscrowFunded(prop);
      const stage = deriveContractPipelineStage(wf, isFunded, isReleased);
      const dueDate = wf.dueDate || normalizeDueDateInput(prop.deadline) || defaultDueDate;
      const isDelivered = stage === 'final_delivered' || isReleased;
      const urgency = getDeadlineUrgency(dueDate, isDelivered);
      const proofLink =
        wf.quickProofUrl || wf.approvedAssetUrl || wf.proofs?.[0]?.fileUrl || '';
      const revisionCount =
        typeof wf.revisionCount === 'number'
          ? wf.revisionCount
          : wf.proofs.filter((p) => p.status === 'revision_requested').length;

      return {
        kind: 'proposal' as const,
        id: prop.id,
        clientName: prop.bandName,
        projectTitle: prop.projectType,
        notes: prop.description,
        feeLabel: prop.proposedFee,
        stage,
        dueDate,
        urgency,
        proofLink,
        revisionCount,
        isDelivered,
        isReleased,
        isFunded,
        workflow: wf,
        proposal: prop,
      };
    });

    const customEntries = customJobs.map((job) => {
      const dueDate = job.dueDate || defaultDueDate;
      const isDelivered = job.stage === 'final_delivered';
      const urgency = getDeadlineUrgency(dueDate, isDelivered);
      const feeLabel = `${formatCurrency(Number(job.fee || 0), job.currency || creativeCurrency)} ${normalizeCurrencyCode(job.currency || creativeCurrency)}`;
      return {
        kind: 'custom' as const,
        id: job.id,
        clientName: job.clientName,
        projectTitle: job.projectTitle,
        notes: job.notes,
        feeLabel,
        stage: job.stage,
        dueDate,
        urgency,
        proofLink: job.proofLink || '',
        revisionCount: Number(job.revisionCount || 0),
        isDelivered,
        isReleased: isDelivered,
        isFunded: job.stage !== 'awaiting_deposit',
        customJob: job,
      };
    });

    return [...customEntries, ...platformEntries].sort((a, b) => {
      if (a.isDelivered !== b.isDelivered) return a.isDelivered ? 1 : -1;
      if (a.urgency.isDueSoon !== b.urgency.isDueSoon) return a.urgency.isDueSoon ? -1 : 1;
      return (a.dueDate || '9999-99-99').localeCompare(b.dueDate || '9999-99-99');
    });
  }, [
    acceptedProposals,
    customJobs,
    contractWorkflows,
    releasedEscrowProjIds,
    isProposalEscrowFunded,
    defaultDueDate,
    creativeCurrency,
  ]);

  const activeItems = unifiedItems.filter((item) => !item.isDelivered);
  const completedItems = unifiedItems.filter((item) => item.isDelivered);
  const visibleItems = showCompleted ? unifiedItems : activeItems;

  const getDraftProofUrl = (id: string, fallback: string) =>
    proofLinkDrafts[id] !== undefined ? proofLinkDrafts[id] : fallback;

  const handleStageSelect = async (
    item: (typeof unifiedItems)[number],
    nextStage: ActiveJobPipelineStage
  ) => {
    if (item.kind === 'custom') {
      await onUpdateCustomJob(item.id, {
        stage: nextStage,
        deliveredAt: nextStage === 'final_delivered' ? new Date().toISOString() : null,
      });
      triggerNotification(`✓ Updated "${item.projectTitle}" → ${ACTIVE_JOB_PIPELINE_STAGES.find((s) => s.key === nextStage)?.label}`);
      return;
    }

    const wf = item.workflow;
    await onUpdateContractWorkflow(item.id, {
      ...wf,
      pipelineStage: nextStage,
      deliveredAt: nextStage === 'final_delivered' ? new Date().toISOString() : wf.deliveredAt,
    });
    triggerNotification(`✓ Stage updated → ${ACTIVE_JOB_PIPELINE_STAGES.find((s) => s.key === nextStage)?.label}`);
  };

  const handleDueDateChange = async (
    item: (typeof unifiedItems)[number],
    nextDueDate: string
  ) => {
    if (item.kind === 'custom') {
      await onUpdateCustomJob(item.id, { dueDate: nextDueDate });
      triggerNotification(`✓ Due date updated to ${nextDueDate || 'TBD'}.`);
      return;
    }

    await onUpdateContractWorkflow(item.id, {
      ...item.workflow,
      dueDate: nextDueDate,
    });
    triggerNotification(`✓ Due date synced to ${nextDueDate || 'TBD'}.`);
  };

  const handleSendProof = async (item: (typeof unifiedItems)[number]) => {
    const rawUrl = getDraftProofUrl(item.id, item.proofLink).trim();
    if (!rawUrl) {
      triggerNotification('Paste a proof or deliverable link (Drive, Dropbox, Figma, Frame.io, etc.) first.');
      return;
    }
    const normalizedUrl = /^https?:\/\//i.test(rawUrl) ? rawUrl : `https://${rawUrl}`;

    if (item.kind === 'custom') {
      await onUpdateCustomJob(item.id, {
        proofLink: normalizedUrl,
        stage: 'proof_sent',
      });
      setProofLinkDrafts((prev) => ({ ...prev, [item.id]: normalizedUrl }));
      triggerNotification(`✓ Proof link saved for "${item.projectTitle}" — status set to Proof Sent.`);
      return;
    }

    const wf = item.workflow;
    const nextRound = wf.proofs.length === 0 ? 'Round 1' : wf.proofs.length === 1 ? 'Round 2' : 'Final Master';
    const newProof = {
      id: generateUUID(),
      round: nextRound as 'Round 1' | 'Round 2' | 'Final Master',
      fileUrl: normalizedUrl,
      fileName: `${item.projectTitle} — ${nextRound} Proof`,
      notes: 'Deliverable proof submitted from Active Work queue.',
      submittedAt: new Date().toISOString(),
      status: 'in_review' as const,
    };
    await onUpdateContractWorkflow(item.id, {
      ...wf,
      currentRound: nextRound as 'Round 1' | 'Round 2' | 'Final Master',
      pipelineStage: 'proof_sent',
      quickProofUrl: normalizedUrl,
      proofs: [newProof, ...wf.proofs],
    });
    setProofLinkDrafts((prev) => ({ ...prev, [item.id]: normalizedUrl }));
    triggerNotification(`✓ ${nextRound} proof logged for ${item.clientName} and synced to cloud.`);
  };

  const handleLogRevision = async (item: (typeof unifiedItems)[number]) => {
    const nextRevCount = item.revisionCount + 1;
    if (item.kind === 'custom') {
      await onUpdateCustomJob(item.id, {
        stage: 'revisions',
        revisionCount: nextRevCount,
      });
      triggerNotification(`↻ Revision #${nextRevCount} logged for "${item.projectTitle}".`);
      return;
    }

    const wf = item.workflow;
    await onUpdateContractWorkflow(item.id, {
      ...wf,
      currentRound: nextRevCount >= 2 ? 'Round 2' : wf.currentRound,
      pipelineStage: 'revisions',
      revisionCount: nextRevCount,
    });
    triggerNotification(`↻ Revision #${nextRevCount} logged — status moved to Revisions.`);
  };

  const handleMarkDeliveredOrRelease = async (item: (typeof unifiedItems)[number]) => {
    const rawUrl = getDraftProofUrl(item.id, item.proofLink).trim();
    const normalizedUrl = rawUrl
      ? /^https?:\/\//i.test(rawUrl)
        ? rawUrl
        : `https://${rawUrl}`
      : item.proofLink;

    if (item.kind === 'custom') {
      await onUpdateCustomJob(item.id, {
        stage: 'final_delivered',
        proofLink: normalizedUrl,
        deliveredAt: new Date().toISOString(),
      });
      triggerNotification(`✓ "${item.projectTitle}" marked Final Delivered — active slot freed!`);
      return;
    }

    const prop = item.proposal;
    const wf = item.workflow;
    const canRelease = canCurrentUserReleaseProposal(prop);
    if (item.isFunded && wf.finalApproved && canRelease) {
      onTriggerEscrowRelease(prop);
      return;
    }

    await onUpdateContractWorkflow(item.id, {
      ...wf,
      currentRound: 'Final Master',
      pipelineStage: 'final_delivered',
      quickProofUrl: normalizedUrl || wf.quickProofUrl,
      approvedAssetUrl: normalizedUrl || wf.approvedAssetUrl,
      deliveredAt: new Date().toISOString(),
    });

    if (!item.isFunded) {
      triggerNotification('✓ Marked Final Delivered. Awaiting client Stripe funding to release payout.');
    } else if (!wf.finalApproved || !canRelease) {
      triggerNotification('✓ Marked Final Delivered — client notified to approve Final Master & release protected payout.');
    }
  };

  if (unifiedItems.length === 0) {
    return (
      <div className="p-7 text-center bg-[#090a0f] border border-dashed border-zinc-800 rounded-2xl space-y-3">
        <Briefcase className="w-7 h-7 text-zinc-600 mx-auto" />
        <div className="space-y-1">
          <p className="text-xs font-mono font-black uppercase tracking-wider text-white">
            No Active Commissions Yet
          </p>
          <p className="text-[11px] text-zinc-400 font-sans max-w-md mx-auto leading-relaxed">
            Accepted bookings appear here automatically, or log a DM / off-platform commission to track deadlines, proofs, and open slots.
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenCustomJobModal}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gradient-to-r from-pink-600 to-fuchsia-600 hover:from-pink-500 hover:to-fuchsia-500 text-white text-[10px] font-mono font-black uppercase tracking-wider cursor-pointer shadow-[0_0_16px_rgba(236,72,153,0.3)] transition-all"
        >
          <Plus className="w-3.5 h-3.5" />
          Log Custom Job / Quote
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-3.5">
      {/* Queue Summary Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-1">
        <div className="flex flex-wrap items-center gap-2 text-[10px] font-mono text-zinc-400">
          <span className="text-white font-bold tabular-nums">{activeItems.length} In Queue</span>
          <span aria-hidden="true" className="text-zinc-700">·</span>
          <span className="text-emerald-400 font-bold tabular-nums">{completedItems.length} Delivered</span>
          {activeItems.filter((i) => i.urgency.isDueSoon).length > 0 && (
            <>
              <span aria-hidden="true" className="text-zinc-700">·</span>
              <span className="text-amber-400 font-bold tabular-nums">
                {activeItems.filter((i) => i.urgency.isDueSoon).length} Due ≤ 48h
              </span>
            </>
          )}
        </div>

        {completedItems.length > 0 && (
          <button
            type="button"
            onClick={() => setShowCompleted((prev) => !prev)}
            className="text-[10px] font-mono font-bold uppercase tracking-wider text-zinc-400 hover:text-pink-300 cursor-pointer transition-colors"
          >
            {showCompleted ? 'Hide Delivered' : `Show Delivered (${completedItems.length})`}
          </button>
        )}
      </div>

      {visibleItems.length === 0 && completedItems.length > 0 && (
        <div className="p-6 text-center bg-[#090a0f] border border-dashed border-emerald-500/30 rounded-2xl space-y-2.5">
          <CheckCircle2 className="w-6 h-6 text-emerald-400 mx-auto" />
          <p className="text-xs font-mono font-bold text-white uppercase tracking-wider">
            All Commissions Delivered
          </p>
          <div className="flex flex-wrap justify-center gap-2">
            <button
              type="button"
              onClick={() => setShowCompleted(true)}
              className="px-3 py-1.5 rounded-lg bg-zinc-950 border border-zinc-800 hover:border-zinc-700 text-zinc-300 text-[10px] font-mono font-bold uppercase cursor-pointer"
            >
              View {completedItems.length} Delivered
            </button>
            <button
              type="button"
              onClick={onOpenCustomJobModal}
              className="px-3 py-1.5 rounded-lg bg-pink-600 hover:bg-pink-500 text-white text-[10px] font-mono font-black uppercase cursor-pointer"
            >
              + Custom Job
            </button>
          </div>
        </div>
      )}

      {/* Flat Single-Elevation Job Cards */}
      <div className="space-y-3">
        {visibleItems.map((item) => {
          const isUrgent = item.urgency.isDueSoon && !item.isDelivered;
          const draftUrl = getDraftProofUrl(item.id, item.proofLink);
          const isAdvancedOpen = expandedAdvancedId === item.id;

          return (
            <div
              key={`active-job-${item.kind}-${item.id}`}
              className={`rounded-2xl bg-[#090a0f] border p-4 space-y-3.5 transition-colors ${
                isUrgent
                  ? 'border-amber-500/50 shadow-[0_0_18px_rgba(245,158,11,0.08)]'
                  : item.isDelivered
                  ? 'border-emerald-500/30'
                  : 'border-zinc-800/90 hover:border-pink-500/35'
              }`}
            >
              {/* Row 1: Client, Title, Fee, Source */}
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2.5">
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[10px] font-mono">
                    <span className="text-pink-400 font-black uppercase tracking-wider">
                      {item.clientName}
                    </span>
                    <span aria-hidden="true" className="text-zinc-700">·</span>
                    <span className="text-zinc-400">
                      {item.kind === 'custom' ? 'Custom / DM Commission' : item.isFunded ? 'Payout Protected' : 'Payout Pending'}
                    </span>
                    {item.revisionCount > 0 && (
                      <>
                        <span aria-hidden="true" className="text-zinc-700">·</span>
                        <span className="text-amber-300 font-bold tabular-nums">
                          {item.revisionCount} {item.revisionCount === 1 ? 'Revision' : 'Revisions'}
                        </span>
                      </>
                    )}
                  </div>
                  <h4 className="text-sm font-black text-white font-mono uppercase tracking-tight leading-snug break-words">
                    {item.projectTitle}
                  </h4>
                  {item.notes && (
                    <p className="text-[11px] text-zinc-400 font-sans line-clamp-2 leading-relaxed">
                      {item.notes}
                    </p>
                  )}
                </div>

                <div className="flex sm:flex-col items-center sm:items-end justify-between gap-1.5 shrink-0">
                  <span className="text-sm font-black font-mono text-emerald-400 tabular-nums">
                    {item.feeLabel}
                  </span>
                  {item.kind === 'custom' && (
                    <button
                      type="button"
                      onClick={() => onDeleteCustomJob(item.id)}
                      className="text-[9.5px] font-mono text-zinc-500 hover:text-red-400 inline-flex items-center gap-1 cursor-pointer transition-colors"
                      title="Remove custom job"
                    >
                      <Trash2 className="w-3 h-3" />
                      Remove
                    </button>
                  )}
                </div>
              </div>

              {/* Row 2: Compact 5-Stage Pipeline Selector */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[9px] font-mono uppercase tracking-wider text-zinc-500">
                  <span>Workflow Stage</span>
                  <span className={item.isDelivered ? 'text-emerald-400 font-bold' : 'text-fuchsia-300 font-bold'}>
                    {ACTIVE_JOB_PIPELINE_STAGES.find((s) => s.key === item.stage)?.label}
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5">
                  {ACTIVE_JOB_PIPELINE_STAGES.map((stageOpt, idx) => {
                    const currentIdx = ACTIVE_JOB_PIPELINE_STAGES.findIndex((s) => s.key === item.stage);
                    const isActive = item.stage === stageOpt.key;
                    const isPast = idx < currentIdx;

                    return (
                      <button
                        key={stageOpt.key}
                        type="button"
                        onClick={() => handleStageSelect(item, stageOpt.key)}
                        className={`px-2 py-2 rounded-lg text-[9.5px] font-mono font-bold uppercase tracking-wide border transition-all cursor-pointer text-center whitespace-nowrap truncate ${
                          isActive
                            ? stageOpt.key === 'final_delivered'
                              ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200 shadow-[0_0_10px_rgba(16,185,129,0.2)]'
                              : stageOpt.key === 'revisions'
                              ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                              : 'bg-gradient-to-r from-pink-600/90 to-fuchsia-600/90 border-pink-400/70 text-white shadow-[0_0_12px_rgba(236,72,153,0.28)]'
                            : isPast
                            ? 'bg-zinc-900/70 border-zinc-800 text-zinc-300 hover:border-pink-500/40'
                            : 'bg-zinc-950 border-zinc-900 text-zinc-500 hover:text-zinc-200 hover:border-zinc-700'
                        }`}
                      >
                        {stageOpt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Row 3: Editable Due Date + 48h Countdown Warning */}
              <div
                className={`flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 rounded-xl px-3 py-2.5 border ${
                  isUrgent
                    ? 'bg-amber-950/25 border-amber-500/40'
                    : 'bg-zinc-950/70 border-zinc-900'
                }`}
              >
                <div className="flex items-center gap-2 text-[10.5px] font-mono">
                  {isUrgent ? (
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                  ) : (
                    <Clock className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                  )}
                  <span className={isUrgent ? 'text-amber-300 font-black uppercase' : item.isDelivered ? 'text-emerald-400 font-bold uppercase' : 'text-zinc-300 font-bold uppercase'}>
                    {item.urgency.label}
                  </span>
                </div>

                <label className="flex items-center gap-2 text-[10px] font-mono text-zinc-400">
                  <Calendar className="w-3.5 h-3.5 text-pink-400 shrink-0" />
                  <span className="uppercase tracking-wider shrink-0">Due Date</span>
                  <input
                    type="date"
                    value={item.dueDate}
                    onChange={(e) => handleDueDateChange(item, e.target.value)}
                    className="bg-black border border-zinc-800 focus:border-pink-500 rounded-lg px-2 py-1 text-[10.5px] text-white font-mono focus:outline-none tabular-nums"
                  />
                </label>
              </div>

              {/* Row 4: Quick Deliverable / Proof Handoff */}
              <div className="space-y-2 pt-0.5">
                <div className="flex flex-col sm:flex-row gap-2">
                  <div className="relative flex-1 min-w-0">
                    <Link2 className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="url"
                      value={draftUrl}
                      onChange={(e) =>
                        setProofLinkDrafts((prev) => ({ ...prev, [item.id]: e.target.value }))
                      }
                      placeholder="Proof / Deliverable link (Drive, Dropbox, Figma, Frame.io...)"
                      className="w-full bg-zinc-950 border border-zinc-800 focus:border-pink-500 rounded-xl pl-8 pr-8 py-2 text-xs text-white font-mono placeholder:text-zinc-600 focus:outline-none transition-colors"
                    />
                    {draftUrl && /^https?:\/\//i.test(draftUrl) && (
                      <a
                        href={draftUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-pink-300"
                        title="Open proof link"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleSendProof(item)}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-pink-600/20 hover:bg-pink-600/35 border border-pink-500/45 text-pink-200 text-[10px] font-mono font-black uppercase tracking-wider cursor-pointer transition-all whitespace-nowrap"
                    >
                      <Send className="w-3 h-3" />
                      Send Proof
                    </button>

                    <button
                      type="button"
                      onClick={() => handleLogRevision(item)}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-zinc-950 hover:bg-amber-950/40 border border-zinc-800 hover:border-amber-500/45 text-zinc-300 hover:text-amber-200 text-[10px] font-mono font-bold uppercase tracking-wider cursor-pointer transition-all whitespace-nowrap"
                    >
                      <RefreshCw className="w-3 h-3" />
                      Log Revision
                    </button>

                    {!item.isDelivered ? (
                      <button
                        type="button"
                        onClick={() => handleMarkDeliveredOrRelease(item)}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-600/20 hover:bg-emerald-600/35 border border-emerald-500/45 text-emerald-300 hover:text-emerald-200 text-[10px] font-mono font-black uppercase tracking-wider cursor-pointer transition-all whitespace-nowrap"
                      >
                        <Check className="w-3.5 h-3.5" />
                        {item.kind === 'proposal' && item.isFunded
                          ? 'Mark Delivered / Release Payout'
                          : 'Mark Delivered'}
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() =>
                          onPublishToPortfolio({
                            title: item.projectTitle,
                            client: item.clientName,
                            mediaUrl: item.proofLink || '',
                            orderId: item.id,
                          })
                        }
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-fuchsia-600 hover:bg-fuchsia-500 text-white text-[10px] font-mono font-black uppercase tracking-wider cursor-pointer transition-all whitespace-nowrap"
                      >
                        <Sparkles className="w-3 h-3" />
                        Publish to Portfolio
                      </button>
                    )}
                  </div>

                  {item.kind === 'proposal' && (
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedAdvancedId(isAdvancedOpen ? null : item.id)
                      }
                      className="inline-flex items-center gap-1 text-[9.5px] font-mono font-bold uppercase tracking-wider text-zinc-400 hover:text-fuchsia-300 cursor-pointer whitespace-nowrap"
                    >
                      <Shield className="w-3 h-3" />
                      {isAdvancedOpen ? 'Hide Proofing Gate' : 'Proofing & Specs'}
                      {isAdvancedOpen ? (
                        <ChevronUp className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5" />
                      )}
                    </button>
                  )}
                </div>
              </div>

              {/* Optional Expanded Full Proofing & Technical Delivery Specs for Platform Contracts */}
              {item.kind === 'proposal' && isAdvancedOpen && (
                <div className="pt-3.5 border-t border-zinc-900 space-y-4">
                  <ContractProofingPanel
                    contractId={item.proposal.id}
                    clientName={item.proposal.bandName}
                    projectTitle={item.proposal.projectType}
                    userId={userId}
                    workflow={item.workflow}
                    isEscrowReleased={item.isReleased}
                    isEscrowFunded={item.isFunded}
                    viewerRole="creative"
                    canReleaseEscrow={canCurrentUserReleaseProposal(item.proposal)}
                    onUpdateWorkflow={(nextWf) => onUpdateContractWorkflow(item.proposal.id, nextWf)}
                    onTriggerEscrowRelease={() => onTriggerEscrowRelease(item.proposal)}
                    onPublishToPortfolio={onPublishToPortfolio}
                    triggerNotification={triggerNotification}
                  />
                  {creativeViewMode === 'full' && (
                    <TechDeliverySpecPanel
                      workflow={item.workflow}
                      onUpdateWorkflow={(nextWf) => onUpdateContractWorkflow(item.proposal.id, nextWf)}
                    />
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};

// ============================================================================
// SENT PITCHES TRACKER PANEL
// ============================================================================

interface SentPitchesPanelProps {
  pitches: SentPitchRecord[];
  onFollowUpPitch: (pitch: SentPitchRecord) => Promise<void> | void;
  onUpdatePitchStatus: (pitchId: string, nextStatus: PitchStatus) => Promise<void> | void;
  onSwitchToOpenLeads: () => void;
}

export const SentPitchesPanel: React.FC<SentPitchesPanelProps> = ({
  pitches,
  onFollowUpPitch,
  onUpdatePitchStatus,
  onSwitchToOpenLeads,
}) => {
  const [bumpingId, setBumpingId] = useState<string | null>(null);

  if (pitches.length === 0) {
    return (
      <div className="p-7 text-center bg-[#090a0f] border border-dashed border-zinc-800 rounded-2xl space-y-3">
        <Send className="w-6 h-6 text-zinc-600 mx-auto" />
        <div className="space-y-1">
          <p className="text-xs font-mono font-black uppercase tracking-wider text-white">
            No Sent Pitches Yet
          </p>
          <p className="text-[11px] text-zinc-400 font-sans max-w-md mx-auto leading-relaxed">
            When you pitch an open gig lead, it will be tracked here with status updates and one-tap follow-up bumps.
          </p>
        </div>
        <button
          type="button"
          onClick={onSwitchToOpenLeads}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-zinc-950 hover:bg-pink-500/15 border border-pink-500/40 text-pink-300 text-[10px] font-mono font-black uppercase tracking-wider cursor-pointer transition-all"
        >
          Browse Open Leads
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {pitches.map((pitch) => {
        const isDeclined = pitch.status === 'declined';
        const isShortlisted = pitch.status === 'shortlisted';
        const isViewed = pitch.status === 'viewed';
        const isBumping = bumpingId === pitch.id;

        return (
          <div
            key={`sent-pitch-${pitch.id}`}
            className="rounded-2xl bg-[#090a0f] border border-zinc-800/90 hover:border-pink-500/35 p-4 space-y-3 transition-colors"
          >
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2.5">
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] font-mono text-zinc-400">
                  <span className="text-pink-400 font-black uppercase tracking-wider">
                    {pitch.clientName}
                  </span>
                  <span aria-hidden="true" className="text-zinc-700">·</span>
                  <span>{pitch.budget}</span>
                  <span aria-hidden="true" className="text-zinc-700">·</span>
                  <span>Pitched {formatShortDate(pitch.submittedAt)}</span>
                  {pitch.followUpCount > 0 && (
                    <>
                      <span aria-hidden="true" className="text-zinc-700">·</span>
                      <span className="text-fuchsia-300 tabular-nums">
                        Followed up {pitch.followUpCount}x
                        {pitch.lastFollowUpAt ? ` (${formatShortDate(pitch.lastFollowUpAt)})` : ''}
                      </span>
                    </>
                  )}
                </div>

                <h4 className="text-sm font-black font-mono uppercase tracking-tight text-white leading-snug break-words">
                  {pitch.gigTitle}
                </h4>

                {pitch.pitchLetter && (
                  <p className="text-[11px] text-zinc-400 font-sans italic line-clamp-2 leading-relaxed">
                    "{pitch.pitchLetter}"
                  </p>
                )}
              </div>

              <div className="flex flex-wrap sm:flex-col items-center sm:items-end gap-2 shrink-0">
                <select
                  aria-label={`Pitch status for ${pitch.gigTitle}`}
                  value={pitch.status}
                  onChange={(e) => onUpdatePitchStatus(pitch.id, e.target.value as PitchStatus)}
                  className={`px-2.5 py-1.5 rounded-lg border text-[10px] font-mono font-black uppercase tracking-wider cursor-pointer focus:outline-none ${
                    isShortlisted
                      ? 'bg-emerald-950/40 border-emerald-500/45 text-emerald-300'
                      : isViewed
                      ? 'bg-fuchsia-950/40 border-fuchsia-500/45 text-fuchsia-300'
                      : isDeclined
                      ? 'bg-zinc-950 border-zinc-800 text-zinc-500'
                      : 'bg-pink-950/35 border-pink-500/40 text-pink-300'
                  }`}
                >
                  {PITCH_STATUS_OPTIONS.map((opt) => (
                    <option key={opt.key} value={opt.key} className="bg-zinc-950 text-white">
                      {opt.label}
                    </option>
                  ))}
                </select>

                {!isDeclined && (
                  <button
                    type="button"
                    disabled={isBumping}
                    onClick={async () => {
                      setBumpingId(pitch.id);
                      try {
                        await onFollowUpPitch(pitch);
                      } finally {
                        setBumpingId(null);
                      }
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-pink-500/15 hover:bg-pink-500/25 disabled:opacity-50 border border-pink-500/40 text-pink-200 text-[10px] font-mono font-black uppercase tracking-wider cursor-pointer transition-all whitespace-nowrap"
                  >
                    <Send className="w-3 h-3" />
                    {isBumping ? 'Bumping...' : 'Follow Up'}
                  </button>
                )}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
};

// ============================================================================
// + CUSTOM JOB / QUOTE MODAL
// ============================================================================

interface CustomJobModalProps {
  isOpen: boolean;
  creativeCurrency: string;
  turnaroundEstimate: string;
  openSlotsCount: number;
  maxActiveSlots: number;
  onClose: () => void;
  onCreateCustomJob: (job: CustomCreativeJob) => Promise<void> | void;
}

export const CustomJobModal: React.FC<CustomJobModalProps> = ({
  isOpen,
  creativeCurrency,
  turnaroundEstimate,
  openSlotsCount,
  maxActiveSlots,
  onClose,
  onCreateCustomJob,
}) => {
  const [clientName, setClientName] = useState('');
  const [projectTitle, setProjectTitle] = useState('');
  const [fee, setFee] = useState('');
  const [dueDate, setDueDate] = useState(() => computeDefaultDueDate(turnaroundEstimate));
  const [stage, setStage] = useState<ActiveJobPipelineStage>('awaiting_deposit');
  const [proofLink, setProofLink] = useState('');
  const [notes, setNotes] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  if (!isOpen) return null;

  const currencyCode = normalizeCurrencyCode(creativeCurrency);
  const currencySymbol = getCurrencySymbol(currencyCode);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!clientName.trim() || !projectTitle.trim() || isSubmitting) return;
    setIsSubmitting(true);
    try {
      const nowIso = new Date().toISOString();
      const parsedFee = Math.max(0, Number(String(fee).replace(/[^0-9.]/g, '')) || 0);
      const rawLink = proofLink.trim();
      const normalizedLink = rawLink
        ? /^https?:\/\//i.test(rawLink)
          ? rawLink
          : `https://${rawLink}`
        : '';

      const newJob: CustomCreativeJob = {
        id: generateUUID(),
        clientName: clientName.trim(),
        projectTitle: projectTitle.trim(),
        fee: parsedFee,
        currency: currencyCode,
        dueDate: dueDate || computeDefaultDueDate(turnaroundEstimate),
        stage,
        proofLink: normalizedLink,
        revisionCount: 0,
        notes: notes.trim(),
        createdAt: nowIso,
        updatedAt: nowIso,
        deliveredAt: stage === 'final_delivered' ? nowIso : null,
        source: 'custom_job',
      };

      await onCreateCustomJob(newJob);
      setClientName('');
      setProjectTitle('');
      setFee('');
      setDueDate(computeDefaultDueDate(turnaroundEstimate));
      setStage('awaiting_deposit');
      setProofLink('');
      setNotes('');
      onClose();
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[90] bg-black/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-2xl bg-[#090a0f] border border-pink-500/40 shadow-[0_20px_60px_rgba(0,0,0,0.85)] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-zinc-900 flex items-center justify-between gap-3">
          <div>
            <span className="text-[9.5px] font-mono font-black uppercase tracking-widest text-pink-400 block">
              Log Off-Platform / DM Commission
            </span>
            <h3 className="text-sm font-black font-mono uppercase text-white mt-0.5">
              New Custom Job / Quote
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg bg-zinc-950 border border-zinc-800 text-zinc-400 hover:text-white cursor-pointer"
            aria-label="Close Custom Job modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4 font-mono">
          {/* Live Slot Capacity Notice */}
          <div className="flex items-center justify-between px-3 py-2 rounded-xl bg-zinc-950 border border-zinc-900 text-[10px]">
            <span className="text-zinc-400 uppercase tracking-wider">Active Slot Capacity</span>
            <span className={openSlotsCount <= 0 ? 'text-amber-300 font-black tabular-nums' : 'text-emerald-400 font-black tabular-nums'}>
              {openSlotsCount} / {maxActiveSlots} SLOTS OPEN
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[9px] uppercase font-bold text-zinc-400 mb-1 tracking-wider">
                Client / Band Name *
              </label>
              <input
                type="text"
                required
                value={clientName}
                onChange={(e) => setClientName(e.target.value)}
                placeholder="e.g. Corpse Rot / Promo DM"
                className="w-full bg-zinc-950 border border-zinc-800 focus:border-pink-500 rounded-xl p-2.5 text-xs text-white focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-[9px] uppercase font-bold text-zinc-400 mb-1 tracking-wider">
                Project Title *
              </label>
              <input
                type="text"
                required
                value={projectTitle}
                onChange={(e) => setProjectTitle(e.target.value)}
                placeholder="e.g. Band Logo Revamp + Merch Pack"
                className="w-full bg-zinc-950 border border-zinc-800 focus:border-pink-500 rounded-xl p-2.5 text-xs text-white focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[9px] uppercase font-bold text-zinc-400 mb-1 tracking-wider">
                Agreed Fee ({currencyCode}) *
              </label>
              <div className="relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs text-emerald-400 font-bold">
                  {currencySymbol}
                </span>
                <input
                  type="number"
                  min="0"
                  step="any"
                  required
                  value={fee}
                  onChange={(e) => setFee(e.target.value)}
                  placeholder="350"
                  className="w-full bg-zinc-950 border border-zinc-800 focus:border-pink-500 rounded-xl pl-7 pr-3 py-2.5 text-xs text-white tabular-nums focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label className="block text-[9px] uppercase font-bold text-zinc-400 mb-1 tracking-wider">
                Due Date (Default: {turnaroundEstimate})
              </label>
              <input
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="w-full bg-zinc-950 border border-zinc-800 focus:border-pink-500 rounded-xl p-2.5 text-xs text-white tabular-nums focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[9px] uppercase font-bold text-zinc-400 mb-1 tracking-wider">
                Starting Stage
              </label>
              <select
                value={stage}
                onChange={(e) => setStage(e.target.value as ActiveJobPipelineStage)}
                className="w-full bg-zinc-950 border border-zinc-800 focus:border-pink-500 rounded-xl p-2.5 text-xs text-white cursor-pointer focus:outline-none"
              >
                {ACTIVE_JOB_PIPELINE_STAGES.map((opt) => (
                  <option key={opt.key} value={opt.key}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[9px] uppercase font-bold text-zinc-400 mb-1 tracking-wider">
                Proof / Folder Link (Optional)
              </label>
              <input
                type="url"
                value={proofLink}
                onChange={(e) => setProofLink(e.target.value)}
                placeholder="https://drive.google.com/..."
                className="w-full bg-zinc-950 border border-zinc-800 focus:border-pink-500 rounded-xl p-2.5 text-xs text-white focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="block text-[9px] uppercase font-bold text-zinc-400 mb-1 tracking-wider">
              Deliverables / Scope Notes (Optional)
            </label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g. Vector AI/SVG + inverted PNGs, 2 revision rounds included."
              className="w-full bg-zinc-950 border border-zinc-800 focus:border-pink-500 rounded-xl p-2.5 text-xs text-white font-sans focus:outline-none"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-zinc-900">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl bg-zinc-950 border border-zinc-800 hover:border-zinc-700 text-zinc-400 hover:text-white text-[10px] font-bold uppercase tracking-wider cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting || !clientName.trim() || !projectTitle.trim()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gradient-to-r from-pink-600 to-fuchsia-600 hover:from-pink-500 hover:to-fuchsia-500 disabled:opacity-50 text-white text-[10px] font-black uppercase tracking-wider cursor-pointer shadow-[0_0_16px_rgba(236,72,153,0.35)]"
            >
              <Plus className="w-3.5 h-3.5" />
              {isSubmitting ? 'Saving...' : 'Add to Active Work'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
