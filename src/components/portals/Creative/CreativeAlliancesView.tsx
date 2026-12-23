import React, { useState, useEffect, useRef, useMemo } from 'react';
import { UserProfile } from '../../../types';
import { getSupabase, generateUUID, executeWithSchemaResilience } from '../../../supabase';
import { cachedSupabaseQuery, invalidateSupabaseQueryCache } from '../../../lib/supabaseQueryCache';
import {
  X,
  Send,
  Plus,
  MessageSquare,
  ChevronDown,
  ChevronUp,
  Users,
  CheckCircle2,
  AlertCircle,
  DollarSign,
  Search,
  Briefcase,
  RefreshCw,
  Trash2,
  Clock,
} from 'lucide-react';
import {
  useLocalePreferences,
  formatTimeWithPreference,
  formatCurrency,
  normalizeCurrencyCode,
} from '../../../utils/localePreferences';
import { readScopedStorageItem, writeScopedStorageItem } from '../../../utils/scopedStorage';

export interface ActiveCrewJobOption {
  id: string;
  source: 'proposal' | 'custom';
  title: string;
  clientName: string;
  budget: number;
  dueDate?: string;
}

interface CreativeAlliancesViewProps {
  userProfile: UserProfile;
  triggerNotification: (msg: string) => void;
  addLog?: (msg: string) => void;
  viewMode?: 'simple' | 'full';
  activeJobs?: ActiveCrewJobOption[];
  currency?: string;
}

interface CollaboratorSuggestion {
  id: string;
  handle: string;
  displayName: string;
  roleHint?: string;
  avatarUrl?: string | null;
  verifiedCreative?: boolean;
}

interface PartnerDraft {
  name: string;
  role: string;
  split: number;
  lookupStatus?: 'idle' | 'checking' | 'matched' | 'unmatched';
  resolvedUserId?: string | null;
  resolvedDisplayName?: string;
}

const ALLIANCE_COLUMNS =
  'id, project_name, band_id, total_budget, primary_creative_id, partner_creative_id, primary_payout_percentage, partner_payout_percentage, alliance_status, contract_specs';

const ALLIANCE_CACHE_BASE = 'nexus_core_creative_alliances';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Computes a collaborator's dollar payout for a given project budget and percentage split.
 */
export function calculateSplitPayoutAmount(budget: number, percent: number): number {
  if (!Number.isFinite(budget) || !Number.isFinite(percent) || budget <= 0 || percent <= 0) {
    return 0;
  }
  const clampedPct = Math.max(0, Math.min(100, percent));
  return Math.round(budget * (clampedPct / 100) * 100) / 100;
}

/**
 * Strips leading @ and PostgREST filter syntax characters so live @handle search queries stay safe.
 */
export function sanitizeHandleSearchToken(raw: string): string {
  return String(raw || '')
    .trim()
    .replace(/^@+/, '')
    .replace(/[,%*()\\'"`]/g, '')
    .trim()
    .slice(0, 60);
}

/**
 * Parses a numeric budget amount from formatted fee strings like "$450" or "$1,250.50".
 */
export function parseBudgetAmount(raw?: string | number | null): number {
  if (typeof raw === 'number') return Number.isFinite(raw) && raw > 0 ? raw : 0;
  const cleaned = String(raw || '').replace(/[^0-9.]/g, '');
  const val = Number(cleaned);
  return Number.isFinite(val) && val > 0 ? val : 0;
}

function mapAllianceRow(item: any, fallbackUserId: string) {
  const specs =
    item.contract_specs && typeof item.contract_specs === 'object' ? item.contract_specs : {};
  const partnerList =
    Array.isArray(specs.partners) && specs.partners.length > 0
      ? specs.partners
      : [
          {
            name:
              specs.partner_name ||
              (item.partner_creative_id
                ? `@${String(item.partner_creative_id).slice(0, 8)}`
                : 'Invited Partner'),
            role: specs.partner_role || 'Collaborator',
            split: Number(item.partner_payout_percentage || 0),
            resolved_user_id: item.partner_creative_id || null,
          },
        ];
  const resolvedBudget = Number(item.total_budget || specs.total_budget || 0);
  return {
    id: item.id,
    project_name: item.project_name || 'Untitled Project',
    band_id: item.band_id || null,
    total_budget: Number.isFinite(resolvedBudget) && resolvedBudget > 0 ? resolvedBudget : 0,
    primary_creative_id: item.primary_creative_id || fallbackUserId,
    partner_creative_id: item.partner_creative_id || null,
    partner_name: partnerList[0]?.name || specs.partner_name || 'Invited Partner',
    partner_role: partnerList[0]?.role || specs.partner_role || 'Collaborator',
    partners: partnerList,
    messages: Array.isArray(specs.messages) ? specs.messages : [],
    primary_payout_percentage: Number(item.primary_payout_percentage || 0),
    partner_payout_percentage: Number(item.partner_payout_percentage || 0),
    alliance_status: item.alliance_status || 'PROPOSED',
    contract_specs: specs,
    linked_job_id: specs.linked_job_id || null,
    linked_job_title: specs.linked_job_title || null,
    linked_job_client: specs.linked_job_client || null,
    last_resent_at: specs.last_resent_at || null,
  };
}

export default function CreativeAlliancesView({
  userProfile,
  triggerNotification,
  addLog,
  viewMode = 'full',
  activeJobs = [],
  currency,
}: CreativeAlliancesViewProps) {
  const localePrefs = useLocalePreferences();
  const displayCurrency = normalizeCurrencyCode(currency || localePrefs.currency, 'USD');
  const userId = userProfile?.id || '';

  const [alliances, setAlliances] = useState<any[]>(() => {
    try {
      const saved = readScopedStorageItem(ALLIANCE_CACHE_BASE, userId);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch (_) {}
    return [];
  });

  const [isLoadingAlliances, setIsLoadingAlliances] = useState(false);
  const [isFormOpen, setIsFormOpen] = useState<boolean>(viewMode === 'full');
  const [newProjName, setNewProjName] = useState('');
  const [projectBudgetInput, setProjectBudgetInput] = useState('');
  const [linkedJobId, setLinkedJobId] = useState('');
  const [newPrimarySplit, setNewPrimarySplit] = useState<number | ''>(60);
  const [partners, setPartners] = useState<PartnerDraft[]>([
    { name: '', role: '', split: 40, lookupStatus: 'idle' },
  ]);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Live @handle autocomplete state
  const [activeSearchIdx, setActiveSearchIdx] = useState<number | null>(null);
  const [suggestions, setSuggestions] = useState<CollaboratorSuggestion[]>([]);
  const [isSearchingHandles, setIsSearchingHandles] = useState(false);
  const searchTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const blurCloseTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [selectedAlliance, setSelectedAlliance] = useState<any | null>(null);
  const [newMessage, setNewMessage] = useState('');
  const [isSendingMsg, setIsSendingMsg] = useState(false);
  const [isAcceptingId, setIsAcceptingId] = useState<string | null>(null);
  const [busyInviteId, setBusyInviteId] = useState<string | null>(null);

  useEffect(() => {
    setIsFormOpen(viewMode === 'full');
  }, [viewMode]);

  useEffect(() => {
    return () => {
      if (searchTimeoutRef.current) clearTimeout(searchTimeoutRef.current);
      if (blurCloseTimeoutRef.current) clearTimeout(blurCloseTimeoutRef.current);
    };
  }, []);

  // Hydrate strictly from Supabase (using scopedStorage only as read-through offline cache)
  useEffect(() => {
    if (!userId) {
      setAlliances([]);
      return;
    }

    try {
      const cached = readScopedStorageItem(ALLIANCE_CACHE_BASE, userId);
      if (cached) {
        const parsed = JSON.parse(cached);
        setAlliances(Array.isArray(parsed) ? parsed : []);
      } else {
        setAlliances([]);
      }
    } catch (_) {
      setAlliances([]);
    }

    let isMounted = true;
    const fetchSupabaseAlliances = async () => {
      const supabase = getSupabase();
      if (!supabase) return;

      setIsLoadingAlliances(true);
      try {
        const cacheKey = `creative_alliances:${userId}`;
        const result = await cachedSupabaseQuery<{ ok: boolean; rows: any[] }>(
          cacheKey,
          async () => {
            const primaryQuery = await supabase
              .from('creative_alliances')
              .select(ALLIANCE_COLUMNS)
              .or(`creator_id.eq.${userId},partner_creative_id.eq.${userId}`)
              .order('id', { ascending: false })
              .limit(50);

            if (!primaryQuery.error && Array.isArray(primaryQuery.data)) {
              return { ok: true, rows: primaryQuery.data };
            }

            const fallbackQuery = await supabase
              .from('creative_alliances')
              .select(ALLIANCE_COLUMNS)
              .or(`primary_creative_id.eq.${userId},partner_creative_id.eq.${userId}`)
              .order('id', { ascending: false })
              .limit(50);

            if (!fallbackQuery.error && Array.isArray(fallbackQuery.data)) {
              return { ok: true, rows: fallbackQuery.data };
            }
            return { ok: false, rows: [] };
          },
          45000
        );

        if (!isMounted || !result?.ok) return;

        const mapped = result.rows.map((item: any) => mapAllianceRow(item, userId));
        setAlliances(mapped);
        writeScopedStorageItem(ALLIANCE_CACHE_BASE, userId, JSON.stringify(mapped));
      } catch (_) {
        // Keep scoped cache only when Supabase is unreachable
      } finally {
        if (isMounted) setIsLoadingAlliances(false);
      }
    };

    fetchSupabaseAlliances();
    return () => {
      isMounted = false;
    };
  }, [userId]);

  // Partition alliances into Shared Projects (Agreed + Incoming invites for me) vs Pending Outgoing Invites
  const { sharedProjects, pendingOutgoingInvites } = useMemo(() => {
    const shared: any[] = [];
    const outgoingPending: any[] = [];
    alliances.forEach((a) => {
      const isOutgoingPending =
        a.alliance_status !== 'ACTIVE' &&
        String(a.primary_creative_id || '') === String(userId) &&
        String(a.partner_creative_id || '') !== String(userId);
      if (isOutgoingPending) {
        outgoingPending.push(a);
      } else {
        shared.push(a);
      }
    });
    return { sharedProjects: shared, pendingOutgoingInvites: outgoingPending };
  }, [alliances, userId]);

  const parsedBudget = useMemo(() => parseBudgetAmount(projectBudgetInput), [projectBudgetInput]);
  const primarySplitNum = typeof newPrimarySplit === 'number' ? newPrimarySplit : 0;
  const totalPartnerSplit = partners.reduce((sum, p) => sum + (Number(p.split) || 0), 0);
  const splitsAreInBounds =
    typeof newPrimarySplit === 'number' &&
    Number.isFinite(newPrimarySplit) &&
    newPrimarySplit >= 0 &&
    newPrimarySplit <= 100 &&
    partners.every(
      (p) => Number.isFinite(Number(p.split)) && Number(p.split) >= 0 && Number(p.split) <= 100
    );
  const splitSum = primarySplitNum + totalPartnerSplit;
  const isSplitValid = splitsAreInBounds && splitSum === 100;
  const isFormValid =
    isSplitValid &&
    Boolean(newProjName.trim()) &&
    partners.length > 0 &&
    partners.every((p) => p.name.trim().length > 0 && p.role.trim().length > 0);

  const runLiveHandleSearch = (idx: number, rawInput: string) => {
    if (searchTimeoutRef.current) clearTimeout(searchTimeoutRef.current);
    const token = sanitizeHandleSearchToken(rawInput);
    setActiveSearchIdx(idx);

    if (token.length < 2) {
      setSuggestions([]);
      setIsSearchingHandles(false);
      return;
    }

    setIsSearchingHandles(true);
    searchTimeoutRef.current = setTimeout(async () => {
      const supabase = getSupabase();
      if (!supabase) {
        setSuggestions([]);
        setIsSearchingHandles(false);
        return;
      }

      try {
        const pattern = `%${token}%`;
        const [profRes, crRes] = await Promise.all([
          supabase
            .from('profiles')
            .select('id, username, console_handle, display_name, full_name, avatar_url, account_type')
            .or(
              `username.ilike.${pattern},console_handle.ilike.${pattern},display_name.ilike.${pattern},full_name.ilike.${pattern}`
            )
            .limit(6),
          supabase
            .from('creatives')
            .select('id, user_id, creator_id, business_name, creative_handle, primary_category, avatar_url')
            .or(`creative_handle.ilike.${pattern},business_name.ilike.${pattern}`)
            .limit(6),
        ]);

        const byId = new Map<string, CollaboratorSuggestion>();

        // Creatives first so specialty/verifiedCreative metadata takes priority
        if (Array.isArray(crRes.data)) {
          crRes.data.forEach((cr: any) => {
            const resolvedId = cr.user_id || cr.creator_id || cr.id;
            if (!resolvedId || !UUID_REGEX.test(String(resolvedId)) || String(resolvedId) === userId) {
              return;
            }
            const rawH = cr.creative_handle || cr.business_name || '';
            const cleanH = String(rawH).trim().replace(/^@+/, '');
            if (!cleanH) return;
            byId.set(String(resolvedId), {
              id: String(resolvedId),
              handle: `@${cleanH}`,
              displayName: cr.business_name || `@${cleanH}`,
              roleHint: cr.primary_category ? String(cr.primary_category) : undefined,
              avatarUrl: cr.avatar_url || null,
              verifiedCreative: true,
            });
          });
        }

        if (Array.isArray(profRes.data)) {
          profRes.data.forEach((prof: any) => {
            if (!prof?.id || !UUID_REGEX.test(String(prof.id)) || String(prof.id) === userId) {
              return;
            }
            const rawH = prof.username || prof.console_handle || prof.display_name || prof.full_name || '';
            const cleanH = String(rawH).trim().replace(/^@+/, '');
            if (!cleanH) return;
            const existing = byId.get(String(prof.id));
            if (existing) {
              if (!existing.avatarUrl && prof.avatar_url) existing.avatarUrl = prof.avatar_url;
              return;
            }
            byId.set(String(prof.id), {
              id: String(prof.id),
              handle: `@${cleanH}`,
              displayName: prof.display_name || prof.full_name || `@${cleanH}`,
              roleHint: String(prof.account_type || '').toLowerCase() === 'creative' ? 'Creative Pro' : undefined,
              avatarUrl: prof.avatar_url || null,
              verifiedCreative: String(prof.account_type || '').toLowerCase() === 'creative',
            });
          });
        }

        setSuggestions(Array.from(byId.values()).slice(0, 6));
      } catch (_) {
        setSuggestions([]);
      } finally {
        setIsSearchingHandles(false);
      }
    }, 220);
  };

  const handleSelectSuggestion = (idx: number, suggestion: CollaboratorSuggestion) => {
    if (blurCloseTimeoutRef.current) clearTimeout(blurCloseTimeoutRef.current);
    setPartners((prev) =>
      prev.map((row, i) =>
        i === idx
          ? {
              ...row,
              name: suggestion.handle,
              role: row.role.trim() ? row.role : suggestion.roleHint || '',
              lookupStatus: 'matched',
              resolvedUserId: suggestion.id,
              resolvedDisplayName: suggestion.handle,
            }
          : row
      )
    );
    setSuggestions([]);
    setActiveSearchIdx(null);
  };

  const resolvePartnerProfile = async (
    rawHandle: string
  ): Promise<{ id: string | null; displayName: string }> => {
    const clean = sanitizeHandleSearchToken(rawHandle);
    if (!clean) return { id: null, displayName: '' };
    const supabase = getSupabase();
    if (!supabase) return { id: null, displayName: `@${clean}` };

    try {
      const { data: profData } = await supabase
        .from('profiles')
        .select('id, username, console_handle, display_name, full_name')
        .or(
          `username.ilike.${clean},console_handle.ilike.${clean},display_name.ilike.${clean},full_name.ilike.${clean}`
        )
        .limit(1)
        .maybeSingle();

      if (profData?.id && UUID_REGEX.test(profData.id)) {
        const handleLabel = profData.username || profData.console_handle;
        return {
          id: profData.id,
          displayName: handleLabel
            ? `@${String(handleLabel).replace(/^@+/, '')}`
            : profData.display_name || profData.full_name || `@${clean}`,
        };
      }

      const { data: crData } = await supabase
        .from('creatives')
        .select('user_id, creator_id, id, business_name, creative_handle')
        .or(`creative_handle.ilike.${clean},business_name.ilike.${clean}`)
        .limit(1)
        .maybeSingle();

      const resolvedId = crData?.user_id || crData?.creator_id || crData?.id || null;
      if (resolvedId && UUID_REGEX.test(resolvedId)) {
        return {
          id: resolvedId,
          displayName: crData?.creative_handle
            ? `@${String(crData.creative_handle).replace(/^@+/, '')}`
            : crData?.business_name || `@${clean}`,
        };
      }
    } catch (_) {}

    return {
      id: null,
      displayName: rawHandle.trim().startsWith('@') ? rawHandle.trim() : `@${clean}`,
    };
  };

  const handleVerifyPartnerHandle = async (idx: number) => {
    const target = partners[idx];
    if (!target || !target.name.trim() || target.lookupStatus === 'matched') return;
    setPartners((prev) =>
      prev.map((row, i) => (i === idx ? { ...row, lookupStatus: 'checking' } : row))
    );
    const resolved = await resolvePartnerProfile(target.name);
    setPartners((prev) =>
      prev.map((row, i) =>
        i === idx
          ? {
              ...row,
              lookupStatus: resolved.id ? 'matched' : 'unmatched',
              resolvedUserId: resolved.id,
              resolvedDisplayName: resolved.displayName,
            }
          : row
      )
    );
  };

  const handleLinkActiveJobChange = (nextJobId: string) => {
    setLinkedJobId(nextJobId);
    if (!nextJobId) return;
    const match = activeJobs.find((j) => j.id === nextJobId);
    if (!match) return;
    if (!newProjName.trim()) {
      setNewProjName(`${match.title}${match.clientName ? ` — ${match.clientName}` : ''}`.slice(0, 120));
    }
    if (!projectBudgetInput.trim() && match.budget > 0) {
      setProjectBudgetInput(String(match.budget));
    }
  };

  const dispatchCrewNotifications = async (
    allianceId: string,
    projectName: string,
    resolvedPartners: Array<{ name: string; role: string; split: number; resolved_user_id?: string | null }>,
    budgetAmount: number
  ): Promise<number> => {
    const supabase = getSupabase();
    if (!supabase || !UUID_REGEX.test(userId)) return 0;

    const notifiedIds = new Set<string>();
    const upAny = userProfile as any;
    const senderName =
      upAny?.creative_business_name ||
      userProfile?.creative_name ||
      userProfile?.name ||
      userProfile?.screen_name ||
      'A Creative Pro';

    for (const p of resolvedPartners) {
      const targetUid = p.resolved_user_id;
      if (targetUid && targetUid !== userId && !notifiedIds.has(targetUid)) {
        notifiedIds.add(targetUid);
        const estPayout = calculateSplitPayoutAmount(budgetAmount, p.split);
        const payoutText =
          estPayout > 0 ? ` (~${formatCurrency(estPayout, displayCurrency)})` : '';
        try {
          await executeWithSchemaResilience(
            async (payload) => supabase.from('notifications').insert(payload),
            {
              user_id: targetUid,
              type: 'crew_invite',
              title: `Crew Split Invite: ${projectName}`,
              message: `${senderName} invited you as ${p.role} (${p.split}% payout share${payoutText}).`,
              is_read: false,
              metadata: {
                alliance_id: allianceId,
                project_name: projectName,
                split_percentage: p.split,
                total_budget: budgetAmount,
                from_user_id: userId,
              },
            }
          );
        } catch (_) {}
      }
    }

    return notifiedIds.size;
  };

  const handleCreateAlliance = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isFormValid || isSubmitting) {
      if (!isFormValid) {
        triggerNotification('Splits must equal 100% and all required fields must be filled.');
      }
      return;
    }

    const supabase = getSupabase();
    if (!supabase) {
      triggerNotification('Cloud connection required to create a shared crew project.');
      return;
    }

    const leadId = UUID_REGEX.test(userId) ? userId : null;
    if (!leadId) {
      triggerNotification('Sign in with a verified account to create a crew split.');
      return;
    }

    setIsSubmitting(true);
    try {
      const allianceId = generateUUID();

      // Resolve every partner @handle against live Supabase profiles / creatives
      const resolvedPartners = await Promise.all(
        partners.map(async (p) => {
          if (p.resolvedUserId && UUID_REGEX.test(p.resolvedUserId)) {
            return {
              name: p.resolvedDisplayName || p.name.trim(),
              role: p.role.trim(),
              split: Number(p.split) || 0,
              resolved_user_id: p.resolvedUserId,
            };
          }
          const resolved = await resolvePartnerProfile(p.name);
          return {
            name: resolved.displayName || p.name.trim(),
            role: p.role.trim(),
            split: Number(p.split) || 0,
            resolved_user_id: resolved.id,
          };
        })
      );

      const primaryPartnerId =
        resolvedPartners.find((p) => p.resolved_user_id)?.resolved_user_id || null;
      const linkedJob = linkedJobId ? activeJobs.find((j) => j.id === linkedJobId) : null;
      const contractSpecs: Record<string, any> = {
        partner_name: resolvedPartners[0]?.name || 'Team Partner',
        partner_role: resolvedPartners[0]?.role || 'Collaborator',
        partners: resolvedPartners,
        messages: [],
        total_budget: parsedBudget,
        ...(linkedJob
          ? {
              linked_job_id: linkedJob.id,
              linked_job_source: linkedJob.source,
              linked_job_title: linkedJob.title,
              linked_job_client: linkedJob.clientName,
            }
          : {}),
      };

      const insertPayload: Record<string, any> = {
        id: allianceId,
        project_name: newProjName.trim(),
        band_id: null,
        total_budget: parsedBudget,
        creator_id: leadId,
        primary_creative_id: leadId,
        partner_creative_id: primaryPartnerId,
        primary_payout_percentage: Number(newPrimarySplit),
        partner_payout_percentage: totalPartnerSplit,
        alliance_status: 'PROPOSED',
        contract_specs: contractSpecs,
      };

      const { error } = await executeWithSchemaResilience(
        async (p) => supabase.from('creative_alliances').insert(p),
        insertPayload
      );

      if (error) {
        console.error('[CreativeAlliancesView] Failed to persist alliance:', error);
        triggerNotification('Could not save crew project to Supabase. Please try again.');
        return;
      }

      invalidateSupabaseQueryCache(`creative_alliances:${userId}`);

      const notifiedCount = await dispatchCrewNotifications(
        allianceId,
        insertPayload.project_name,
        resolvedPartners,
        parsedBudget
      );

      const persistedAlliance = mapAllianceRow(insertPayload, userId);
      setAlliances((prev) => {
        const next = [persistedAlliance, ...prev];
        writeScopedStorageItem(ALLIANCE_CACHE_BASE, userId, JSON.stringify(next));
        return next;
      });
      setNewProjName('');
      setProjectBudgetInput('');
      setLinkedJobId('');
      setNewPrimarySplit(60);
      setPartners([{ name: '', role: '', split: 40, lookupStatus: 'idle' }]);
      setSuggestions([]);
      setActiveSearchIdx(null);
      if (viewMode === 'simple') setIsFormOpen(false);

      triggerNotification(
        notifiedCount > 0
          ? `Crew invite sent & ${notifiedCount} collaborator${notifiedCount === 1 ? '' : 's'} notified.`
          : 'Crew invite saved to Pending Invites (no registered Nexus handle matched for push alert).'
      );
      addLog?.(
        `Formed crew "${persistedAlliance.project_name}" with ${resolvedPartners.length} partner(s).`
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleResendInvite = async (alliance: any) => {
    const supabase = getSupabase();
    if (!supabase || !UUID_REGEX.test(String(alliance?.id))) return;
    setBusyInviteId(alliance.id);
    try {
      const partnerList = Array.isArray(alliance.partners) ? alliance.partners : [];
      const hydratedPartners = await Promise.all(
        partnerList.map(async (p: any) => {
          if (p.resolved_user_id && UUID_REGEX.test(String(p.resolved_user_id))) {
            return p;
          }
          const resolved = await resolvePartnerProfile(p.name || '');
          return { ...p, resolved_user_id: resolved.id || alliance.partner_creative_id || null };
        })
      );

      const notifiedCount = await dispatchCrewNotifications(
        alliance.id,
        alliance.project_name,
        hydratedPartners,
        Number(alliance.total_budget || 0)
      );

      const nowIso = new Date().toISOString();
      const nextSpecs = {
        ...(alliance.contract_specs || {}),
        partners: hydratedPartners,
        last_resent_at: nowIso,
      };
      await executeWithSchemaResilience(
        async (p) => supabase.from('creative_alliances').update(p).eq('id', alliance.id),
        { contract_specs: nextSpecs }
      );
      invalidateSupabaseQueryCache(`creative_alliances:${userId}`);

      setAlliances((prev) => {
        const next = prev.map((a) =>
          a.id === alliance.id
            ? { ...a, partners: hydratedPartners, contract_specs: nextSpecs, last_resent_at: nowIso }
            : a
        );
        writeScopedStorageItem(ALLIANCE_CACHE_BASE, userId, JSON.stringify(next));
        return next;
      });

      triggerNotification(
        notifiedCount > 0
          ? `✓ Resent crew invite for "${alliance.project_name}" to ${notifiedCount} collaborator${notifiedCount === 1 ? '' : 's'}.`
          : `✓ Invite refreshed for "${alliance.project_name}".`
      );
    } finally {
      setBusyInviteId(null);
    }
  };

  const handleCancelInvite = async (alliance: any) => {
    const supabase = getSupabase();
    if (!supabase || !UUID_REGEX.test(String(alliance?.id))) return;
    setBusyInviteId(alliance.id);
    try {
      const { error } = await supabase
        .from('creative_alliances')
        .delete()
        .eq('id', alliance.id);

      if (error) {
        triggerNotification('Could not cancel crew invite. Please try again.');
        return;
      }

      invalidateSupabaseQueryCache(`creative_alliances:${userId}`);
      setAlliances((prev) => {
        const next = prev.filter((a) => a.id !== alliance.id);
        writeScopedStorageItem(ALLIANCE_CACHE_BASE, userId, JSON.stringify(next));
        return next;
      });
      if (selectedAlliance?.id === alliance.id) {
        setSelectedAlliance(null);
      }
      triggerNotification(`Cancelled pending invite for "${alliance.project_name}".`);
    } finally {
      setBusyInviteId(null);
    }
  };

  const handleAcceptAlliance = async (alliance: any) => {
    const supabase = getSupabase();
    if (!supabase || !UUID_REGEX.test(String(alliance?.id))) return;
    setIsAcceptingId(alliance.id);
    try {
      const { error } = await executeWithSchemaResilience(
        async (p) => supabase.from('creative_alliances').update(p).eq('id', alliance.id),
        { alliance_status: 'ACTIVE' }
      );
      if (error) {
        triggerNotification('Could not confirm crew agreement. Please try again.');
        return;
      }
      invalidateSupabaseQueryCache(`creative_alliances:${userId}`);
      setAlliances((prev) => {
        const next = prev.map((a) =>
          a.id === alliance.id ? { ...a, alliance_status: 'ACTIVE' } : a
        );
        writeScopedStorageItem(ALLIANCE_CACHE_BASE, userId, JSON.stringify(next));
        return next;
      });
      setSelectedAlliance((prev: any) =>
        prev?.id === alliance.id ? { ...prev, alliance_status: 'ACTIVE' } : prev
      );
      triggerNotification(`Crew split confirmed for "${alliance.project_name}".`);
    } finally {
      setIsAcceptingId(null);
    }
  };

  const handleSendLedgerMessage = async () => {
    const trimmed = newMessage.trim();
    if (!trimmed || !selectedAlliance || isSendingMsg) return;

    const supabase = getSupabase();
    if (!supabase || !UUID_REGEX.test(String(selectedAlliance.id))) {
      triggerNotification('Cloud connection required to send crew comms.');
      return;
    }

    setIsSendingMsg(true);
    const previousAlliance = selectedAlliance;
    try {
      const upAny = userProfile as any;
      const msg = {
        id: generateUUID(),
        text: trimmed,
        sender: userId || 'self',
        senderName:
          upAny?.creative_business_name ||
          userProfile?.creative_name ||
          userProfile?.name ||
          'You',
        timestamp: formatTimeWithPreference(new Date(), localePrefs.timeFormat),
      };

      const nextMessages = [...(selectedAlliance.messages || []), msg];
      const nextSpecs = {
        ...(selectedAlliance.contract_specs || {}),
        partners: selectedAlliance.partners || selectedAlliance.contract_specs?.partners || [],
        messages: nextMessages,
      };
      const updatedAlliance = {
        ...selectedAlliance,
        messages: nextMessages,
        contract_specs: nextSpecs,
      };

      setSelectedAlliance(updatedAlliance);
      setAlliances((prev) =>
        prev.map((a) => (a.id === selectedAlliance.id ? updatedAlliance : a))
      );
      setNewMessage('');

      const { error } = await executeWithSchemaResilience(
        async (p) =>
          supabase.from('creative_alliances').update(p).eq('id', selectedAlliance.id),
        { contract_specs: nextSpecs }
      );

      if (error) {
        setSelectedAlliance(previousAlliance);
        setAlliances((prev) =>
          prev.map((a) => (a.id === previousAlliance.id ? previousAlliance : a))
        );
        setNewMessage(trimmed);
        triggerNotification('Failed to sync message to crew ledger. Please try again.');
        return;
      }

      invalidateSupabaseQueryCache(`creative_alliances:${userId}`);
      setAlliances((prev) => {
        writeScopedStorageItem(ALLIANCE_CACHE_BASE, userId, JSON.stringify(prev));
        return prev;
      });
    } finally {
      setIsSendingMsg(false);
    }
  };

  return (
    <div className="max-w-5xl mx-auto space-y-3.5 sm:space-y-4 text-zinc-100 font-mono text-xs w-full pb-6 overflow-x-hidden">
      {/* 1. YOUR SHARED PROJECTS */}
      <div className="bg-[#090a0f] border border-zinc-800/90 p-3.5 sm:p-5 rounded-2xl flex flex-col space-y-3 shadow-lg">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="min-w-0 flex-1">
            <h2 className="text-xs sm:text-[13px] font-black tracking-widest text-pink-400 uppercase flex items-center gap-2">
              <Users className="w-4 h-4 shrink-0" />
              <span>YOUR SHARED PROJECTS</span>
              {sharedProjects.length > 0 && (
                <span className="px-1.5 py-0.5 rounded-md text-[10px] bg-pink-950/60 border border-pink-500/35 text-pink-200 tabular-nums">
                  {sharedProjects.length}
                </span>
              )}
            </h2>
            <p className="text-[11px] text-zinc-400 font-sans mt-0.5">
              Split payouts and coordinate deliverables with collaborators.
            </p>
          </div>
          {viewMode === 'simple' && (
            <button
              type="button"
              onClick={() => setIsFormOpen((prev) => !prev)}
              className="px-3 py-1.5 rounded-xl bg-pink-500/15 hover:bg-pink-500 text-pink-200 hover:text-white border border-pink-500/45 shadow-[0_0_12px_rgba(236,72,153,0.2)] text-[10px] font-black uppercase tracking-wider transition-all flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
            >
              {isFormOpen ? (
                <>
                  <ChevronUp className="w-3.5 h-3.5" /> Close Builder
                </>
              ) : (
                <>
                  <Plus className="w-3.5 h-3.5" /> Form a Crew
                </>
              )}
            </button>
          )}
        </div>

        <div className="space-y-0 border-t border-zinc-800/80">
          {sharedProjects.map((alliance, idx) => {
            const canAccept =
              alliance.partner_creative_id === userId && alliance.alliance_status !== 'ACTIVE';
            const hasBudget = Number(alliance.total_budget || 0) > 0;
            return (
              <div
                key={`${alliance.id}-${idx}`}
                className="border-b border-zinc-800/70 py-3 last:border-0 hover:bg-zinc-900/35 px-2 -mx-2 rounded-xl transition-colors flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2.5"
              >
                <div className="space-y-1 min-w-0 flex-1 w-full">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-xs font-black text-white uppercase truncate">
                      {alliance.project_name}
                    </span>
                    {hasBudget && (
                      <span className="text-[10px] font-bold text-emerald-400 bg-emerald-950/40 border border-emerald-500/30 px-1.5 py-0.5 rounded-md tabular-nums">
                        {formatCurrency(alliance.total_budget, displayCurrency)}
                      </span>
                    )}
                    {alliance.linked_job_title && (
                      <span className="text-[9.5px] font-bold text-pink-300 bg-pink-950/40 border border-pink-500/30 px-1.5 py-0.5 rounded-md inline-flex items-center gap-1 truncate max-w-[200px]">
                        <Briefcase className="w-2.5 h-2.5 shrink-0" />
                        {alliance.linked_job_title}
                      </span>
                    )}
                  </div>
                  <span className="text-[10.5px] text-zinc-400 block font-mono tabular-nums break-words">
                    Partner: <span className="text-zinc-200">{alliance.partner_name}</span> · Split:{' '}
                    {alliance.primary_payout_percentage}% / {alliance.partner_payout_percentage}%
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0 w-full sm:w-auto justify-between sm:justify-end">
                  <span
                    className={`inline-flex items-center gap-1.5 text-[10px] font-black uppercase tracking-wider whitespace-nowrap shrink-0 ${
                      alliance.alliance_status === 'ACTIVE' ? 'text-emerald-400' : 'text-amber-300'
                    }`}
                  >
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${
                        alliance.alliance_status === 'ACTIVE' ? 'bg-emerald-400' : 'bg-amber-400'
                      }`}
                    />
                    {alliance.alliance_status === 'ACTIVE' ? 'Agreed' : 'Invite Received'}
                  </span>

                  <div className="flex items-center gap-1.5">
                    {canAccept && (
                      <button
                        type="button"
                        disabled={isAcceptingId === alliance.id}
                        onClick={() => handleAcceptAlliance(alliance)}
                        className="px-2.5 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-[10px] text-emerald-300 font-black uppercase tracking-wider transition-colors cursor-pointer whitespace-nowrap shrink-0"
                      >
                        {isAcceptingId === alliance.id ? 'Confirming...' : 'Accept Split'}
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => setSelectedAlliance(alliance)}
                      className="px-2.5 py-1.5 rounded-lg bg-zinc-900/80 hover:bg-pink-500/15 border border-zinc-800 hover:border-pink-500/40 text-[10px] text-zinc-200 hover:text-pink-200 transition-colors cursor-pointer font-bold uppercase tracking-wider whitespace-nowrap shrink-0"
                    >
                      View Ledger →
                    </button>
                  </div>
                </div>
              </div>
            );
          })}

          {sharedProjects.length === 0 && (
            <div className="mt-3 p-4 sm:p-5 text-center bg-zinc-950/70 border border-dashed border-zinc-800 rounded-xl space-y-2">
              <p className="text-zinc-300 uppercase tracking-wider text-xs font-black">
                {isLoadingAlliances ? 'Loading shared projects...' : 'No active shared projects yet'}
              </p>
              <p className="text-zinc-500 text-[11px] font-sans max-w-md mx-auto leading-relaxed">
                Invite another Nexus creative to split project revenue and track team comms in one ledger.
              </p>
              {viewMode === 'simple' && !isFormOpen && (
                <div className="pt-1">
                  <button
                    type="button"
                    onClick={() => setIsFormOpen(true)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gradient-to-r from-pink-600 to-fuchsia-600 hover:from-pink-500 hover:to-fuchsia-500 text-white text-[10px] font-black uppercase tracking-wider shadow-[0_0_16px_rgba(236,72,153,0.3)] transition-all cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" /> Form a Crew
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* 1B. COMPACT PENDING INVITES (AWAITING ACCEPTANCE) */}
      {pendingOutgoingInvites.length > 0 && (
        <div className="bg-[#090a0f] border border-amber-500/25 p-3.5 sm:p-4 rounded-2xl space-y-2.5 shadow-lg">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-[11px] font-black tracking-widest text-amber-300 uppercase flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 shrink-0" />
              <span>PENDING INVITES · AWAITING ACCEPTANCE</span>
            </h3>
            <span className="px-2 py-0.5 rounded-md text-[10px] font-bold tabular-nums bg-amber-950/60 border border-amber-500/35 text-amber-200">
              {pendingOutgoingInvites.length}
            </span>
          </div>

          <div className="divide-y divide-zinc-800/70">
            {pendingOutgoingInvites.map((invite, idx) => {
              const isBusy = busyInviteId === invite.id;
              const partnerSummary = Array.isArray(invite.partners) && invite.partners.length > 0
                ? invite.partners.map((p: any) => `${p.name} (${p.split}%)`).join(', ')
                : `${invite.partner_name} (${invite.partner_payout_percentage}%)`;
              const hasBudget = Number(invite.total_budget || 0) > 0;

              return (
                <div
                  key={`pending-invite-${invite.id}-${idx}`}
                  className="py-2.5 first:pt-1 last:pb-0 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                >
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-xs font-black text-white uppercase truncate">
                        {invite.project_name}
                      </span>
                      {hasBudget && (
                        <span className="text-[10px] font-bold text-emerald-400 tabular-nums">
                          {formatCurrency(invite.total_budget, displayCurrency)}
                        </span>
                      )}
                      {invite.linked_job_title && (
                        <span className="text-[9.5px] font-bold text-pink-300 bg-pink-950/40 border border-pink-500/30 px-1.5 py-0.5 rounded-md inline-flex items-center gap-1 truncate max-w-[180px]">
                          <Briefcase className="w-2.5 h-2.5 shrink-0" />
                          {invite.linked_job_title}
                        </span>
                      )}
                    </div>
                    <p className="text-[10.5px] text-zinc-400 truncate">
                      Invited: <span className="text-zinc-200">{partnerSummary}</span> · You:{' '}
                      <span className="text-zinc-200 tabular-nums">{invite.primary_payout_percentage}%</span>
                    </p>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleResendInvite(invite)}
                      className="px-2.5 py-1.5 rounded-lg bg-zinc-900 hover:bg-pink-950/50 border border-zinc-800 hover:border-pink-500/45 text-[10px] text-zinc-200 hover:text-pink-200 font-bold uppercase tracking-wider inline-flex items-center gap-1 cursor-pointer transition-colors"
                    >
                      <RefreshCw className={`w-3 h-3 ${isBusy ? 'animate-spin' : ''}`} />
                      Resend
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleCancelInvite(invite)}
                      className="px-2.5 py-1.5 rounded-lg bg-zinc-900 hover:bg-rose-950/60 border border-zinc-800 hover:border-rose-500/40 text-[10px] text-rose-400 font-bold uppercase tracking-wider inline-flex items-center gap-1 cursor-pointer transition-colors"
                    >
                      <Trash2 className="w-3 h-3" />
                      Cancel
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* 2. FORM A CREW SPLIT MATRIX */}
      {(viewMode === 'full' || isFormOpen) && (
        <div className="bg-[#090a0f] border border-pink-500/25 p-3.5 sm:p-5 rounded-2xl flex flex-col space-y-4 shadow-lg">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-xs sm:text-[13px] font-black tracking-widest text-pink-400 uppercase">
              FORM A CREW
            </h2>
            {viewMode === 'simple' && (
              <button
                type="button"
                onClick={() => setIsFormOpen(false)}
                className="text-[10px] text-zinc-400 hover:text-white uppercase font-bold flex items-center gap-1 cursor-pointer"
              >
                <ChevronDown className="w-3.5 h-3.5 rotate-180" /> Hide
              </button>
            )}
          </div>

          <form onSubmit={handleCreateAlliance} className="space-y-3.5">
            {/* Project Name + Optional Active Job Link & Budget */}
            <div className="space-y-3">
              <div className="space-y-1">
                <label className="block text-zinc-400 uppercase font-black tracking-wider text-[9.5px]">
                  Project Name / Identifier *
                </label>
                <input
                  type="text"
                  required
                  value={newProjName}
                  onChange={(e) => setNewProjName(e.target.value)}
                  placeholder="e.g. Album Packaging & Merch Run"
                  className="w-full min-w-0 bg-zinc-950 border border-zinc-800 hover:border-pink-500/40 focus:border-pink-500 rounded-xl px-3 py-2.5 text-white focus:outline-none transition-colors"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div className="space-y-1 min-w-0">
                  <label className="text-zinc-400 uppercase font-black tracking-wider text-[9.5px] flex items-center gap-1">
                    <DollarSign className="w-3 h-3 text-emerald-400" />
                    Project Budget <span className="text-zinc-600 font-normal">(Optional)</span>
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={projectBudgetInput}
                    onChange={(e) => setProjectBudgetInput(e.target.value)}
                    placeholder="e.g. 500"
                    className="w-full min-w-0 bg-zinc-950 border border-zinc-800 hover:border-emerald-500/40 focus:border-emerald-500 rounded-xl px-3 py-2 text-white font-bold tabular-nums placeholder:text-zinc-600 placeholder:font-normal focus:outline-none transition-colors"
                  />
                </div>

                <div className="space-y-1 min-w-0">
                  <label className="text-zinc-400 uppercase font-black tracking-wider text-[9.5px] flex items-center gap-1">
                    <Briefcase className="w-3 h-3 text-pink-400" />
                    Link Active Job <span className="text-zinc-600 font-normal">(Optional)</span>
                  </label>
                  <select
                    value={linkedJobId}
                    onChange={(e) => handleLinkActiveJobChange(e.target.value)}
                    className="w-full min-w-0 bg-zinc-950 border border-zinc-800 hover:border-pink-500/40 focus:border-pink-500 rounded-xl px-3 py-2 text-white text-xs focus:outline-none transition-colors"
                  >
                    <option value="">
                      {activeJobs.length > 0
                        ? `None — standalone crew (${activeJobs.length} active available)`
                        : 'No active jobs in queue yet'}
                    </option>
                    {activeJobs.map((job) => (
                      <option key={`${job.source}-${job.id}`} value={job.id}>
                        {job.title}
                        {job.clientName ? ` — ${job.clientName}` : ''}
                        {job.budget > 0 ? ` (${formatCurrency(job.budget, displayCurrency)})` : ''}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>

            {/* Compact Partner Rows (@handle full width + compact Role & Share % row) */}
            <div className="space-y-2.5">
              <div className="flex justify-between items-center gap-2 text-[10px] uppercase font-black tracking-wider text-pink-400 border-b border-zinc-800/90 pb-1.5">
                <span>Partners ({partners.length})</span>
                <button
                  type="button"
                  onClick={() =>
                    setPartners([...partners, { name: '', role: '', split: 0, lookupStatus: 'idle' }])
                  }
                  className="flex items-center gap-1 hover:text-white transition-colors cursor-pointer shrink-0"
                  title="Add Another Partner"
                >
                  <Plus className="w-3.5 h-3.5" /> Add Partner
                </button>
              </div>

              {partners.map((partner, idx) => {
                const partnerPayout = calculateSplitPayoutAmount(parsedBudget, Number(partner.split) || 0);
                const showDropdown = activeSearchIdx === idx && (isSearchingHandles || suggestions.length > 0);

                return (
                  <div
                    key={`creative-partner-row-${idx}`}
                    className="bg-zinc-950/85 p-2.5 sm:p-3 rounded-xl border border-zinc-800/85 space-y-2 relative"
                  >
                    {/* Top: @handle full width with live autocomplete */}
                    <div className="space-y-1 relative">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <label className="text-zinc-400 uppercase font-black tracking-wider text-[9.5px]">
                            Partner #{idx + 1} Handle *
                          </label>
                          {partner.lookupStatus === 'matched' && (
                            <span className="inline-flex items-center gap-1 text-[9px] font-bold text-emerald-400 uppercase">
                              <CheckCircle2 className="w-2.5 h-2.5" /> Verified
                            </span>
                          )}
                          {partner.lookupStatus === 'unmatched' && (
                            <span className="inline-flex items-center gap-1 text-[9px] font-bold text-amber-400 uppercase">
                              <AlertCircle className="w-2.5 h-2.5" /> Unlinked
                            </span>
                          )}
                        </div>
                        {partners.length > 1 && (
                          <button
                            type="button"
                            onClick={() => {
                              const updated = [...partners];
                              updated.splice(idx, 1);
                              setPartners(updated);
                              if (activeSearchIdx === idx) {
                                setActiveSearchIdx(null);
                                setSuggestions([]);
                              }
                            }}
                            className="text-zinc-500 hover:text-rose-400 transition-colors cursor-pointer p-0.5"
                            aria-label={`Remove partner ${idx + 1}`}
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>

                      <div className="relative">
                        <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          type="text"
                          required
                          autoComplete="off"
                          value={partner.name}
                          onFocus={() => {
                            if (sanitizeHandleSearchToken(partner.name).length >= 2) {
                              runLiveHandleSearch(idx, partner.name);
                            }
                          }}
                          onChange={(e) => {
                            const val = e.target.value;
                            setPartners((prev) =>
                              prev.map((row, i) =>
                                i === idx
                                  ? { ...row, name: val, lookupStatus: 'idle', resolvedUserId: null }
                                  : row
                              )
                            );
                            runLiveHandleSearch(idx, val);
                          }}
                          onBlur={() => {
                            blurCloseTimeoutRef.current = setTimeout(() => {
                              setActiveSearchIdx((curr) => (curr === idx ? null : curr));
                              handleVerifyPartnerHandle(idx);
                            }, 160);
                          }}
                          placeholder="Search @handle or studio name..."
                          className="w-full min-w-0 bg-[#090a0f] border border-zinc-800 hover:border-pink-500/40 focus:border-pink-500 rounded-xl pl-8 pr-3 py-2 text-white focus:outline-none transition-colors"
                        />

                        {showDropdown && (
                          <div className="absolute left-0 right-0 top-full mt-1 z-30 bg-[#0c0d14] border border-pink-500/40 rounded-xl shadow-2xl overflow-hidden max-h-48 overflow-y-auto">
                            {isSearchingHandles && suggestions.length === 0 ? (
                              <div className="px-3 py-2.5 text-[10.5px] text-zinc-400">
                                Searching Nexus collaborators...
                              </div>
                            ) : (
                              suggestions.map((sug) => (
                                <button
                                  key={sug.id}
                                  type="button"
                                  onMouseDown={(e) => {
                                    e.preventDefault();
                                    handleSelectSuggestion(idx, sug);
                                  }}
                                  className="w-full px-3 py-2 text-left hover:bg-pink-950/40 border-b border-zinc-800/70 last:border-0 flex items-center justify-between gap-2 cursor-pointer transition-colors"
                                >
                                  <div className="flex items-center gap-2 min-w-0">
                                    {sug.avatarUrl ? (
                                      <img
                                        src={sug.avatarUrl}
                                        alt={sug.displayName}
                                        referrerPolicy="no-referrer"
                                        className="w-6 h-6 rounded-full object-cover border border-zinc-700 shrink-0"
                                      />
                                    ) : (
                                      <div className="w-6 h-6 rounded-full bg-pink-950/60 border border-pink-500/40 text-pink-200 flex items-center justify-center text-[10px] font-black uppercase shrink-0">
                                        {sug.displayName.slice(0, 1)}
                                      </div>
                                    )}
                                    <div className="min-w-0">
                                      <div className="text-[11px] font-bold text-white truncate">
                                        {sug.handle}
                                      </div>
                                      <div className="text-[10px] text-zinc-400 font-sans truncate">
                                        {sug.displayName}
                                        {sug.roleHint ? ` · ${sug.roleHint}` : ''}
                                      </div>
                                    </div>
                                  </div>
                                  {sug.verifiedCreative && (
                                    <span className="text-[9px] font-bold uppercase text-emerald-400 bg-emerald-950/50 border border-emerald-500/30 px-1.5 py-0.5 rounded shrink-0">
                                      Creative
                                    </span>
                                  )}
                                </button>
                              ))
                            )}
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Bottom: Compact Role + Share % (+ live $ payout) */}
                    <div className="grid grid-cols-12 gap-2 items-end">
                      <div className="col-span-8 space-y-1 min-w-0">
                        <label className="block text-zinc-400 uppercase font-black tracking-wider text-[9px]">
                          Role / Specialty *
                        </label>
                        <input
                          type="text"
                          required
                          value={partner.role}
                          onChange={(e) => {
                            const val = e.target.value;
                            setPartners((prev) =>
                              prev.map((row, i) => (i === idx ? { ...row, role: val } : row))
                            );
                          }}
                          placeholder="e.g. Mix Engineer, Layout"
                          className="w-full min-w-0 bg-[#090a0f] border border-zinc-800 hover:border-pink-500/40 focus:border-pink-500 rounded-xl px-2.5 py-2 text-white focus:outline-none transition-colors"
                        />
                      </div>

                      <div className="col-span-4 space-y-1 min-w-0">
                        <div className="flex items-center justify-between gap-1">
                          <label className="block text-zinc-400 uppercase font-black tracking-wider text-[9px]">
                            Share %
                          </label>
                          {parsedBudget > 0 && (
                            <span className="text-[9.5px] font-bold text-emerald-400 tabular-nums truncate">
                              {formatCurrency(partnerPayout, displayCurrency)}
                            </span>
                          )}
                        </div>
                        <input
                          type="number"
                          required
                          min={0}
                          max={100}
                          value={partner.split}
                          onChange={(e) => {
                            const nextVal = e.target.value === '' ? 0 : Number(e.target.value);
                            setPartners((prev) =>
                              prev.map((row, i) => (i === idx ? { ...row, split: nextVal } : row))
                            );
                          }}
                          className="w-full min-w-0 bg-[#090a0f] border border-zinc-800 hover:border-pink-500/40 focus:border-pink-500 rounded-xl px-2 py-2 text-white focus:outline-none transition-colors text-center font-bold tabular-nums"
                        />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Your Share % + Partner Share Summary (+ Live Dollar Payouts) */}
            <div className="grid grid-cols-2 gap-3 border-t border-zinc-800/90 pt-3">
              <div className="space-y-1 min-w-0">
                <div className="flex items-center justify-between gap-1">
                  <label className="block text-zinc-400 uppercase font-black tracking-wider text-[9.5px]">
                    Your Share (%)
                  </label>
                  {parsedBudget > 0 && (
                    <span className="text-[10px] font-bold text-emerald-400 tabular-nums">
                      {formatCurrency(
                        calculateSplitPayoutAmount(parsedBudget, primarySplitNum),
                        displayCurrency
                      )}
                    </span>
                  )}
                </div>
                <input
                  type="number"
                  required
                  min={0}
                  max={100}
                  value={newPrimarySplit}
                  onChange={(e) =>
                    setNewPrimarySplit(e.target.value === '' ? '' : Number(e.target.value))
                  }
                  className="w-full min-w-0 bg-zinc-950 border border-zinc-800 hover:border-pink-500/40 focus:border-pink-500 rounded-xl p-2 text-white focus:outline-none transition-colors text-center font-bold tabular-nums"
                />
              </div>

              <div className="flex flex-col justify-end pb-1 text-right min-w-0">
                <span className="text-zinc-400 uppercase font-black tracking-wider text-[9.5px] block mb-0.5">
                  Partner Total
                </span>
                <div className="flex items-baseline justify-end gap-2">
                  <span className="text-sm font-black tabular-nums text-white">
                    {totalPartnerSplit}%
                  </span>
                  {parsedBudget > 0 && (
                    <span className="text-xs font-bold tabular-nums text-emerald-400">
                      {formatCurrency(
                        calculateSplitPayoutAmount(parsedBudget, totalPartnerSplit),
                        displayCurrency
                      )}
                    </span>
                  )}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] font-black uppercase tracking-wider">
              {isSplitValid ? (
                <span className="text-emerald-400 inline-flex items-center gap-1.5">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                  Split Matrix Calibrated (100%)
                </span>
              ) : (
                <span className="text-rose-400">
                  Total split must equal 100% (currently {splitSum}%)
                </span>
              )}
              {parsedBudget > 0 && (
                <span className="text-zinc-400 tabular-nums">
                  Budget: <strong className="text-emerald-400">{formatCurrency(parsedBudget, displayCurrency)}</strong>
                </span>
              )}
            </div>

            <button
              type="submit"
              disabled={!isFormValid || isSubmitting}
              className={`w-full py-3 rounded-xl uppercase tracking-wider font-black text-[11px] transition-all border select-none ${
                isFormValid && !isSubmitting
                  ? 'bg-gradient-to-r from-pink-600 to-fuchsia-600 hover:from-pink-500 hover:to-fuchsia-500 text-white border-pink-400/50 shadow-[0_0_18px_rgba(236,72,153,0.38)] cursor-pointer active:scale-[0.99]'
                  : 'bg-zinc-950 text-zinc-600 border-zinc-800 cursor-not-allowed'
              }`}
            >
              {isSubmitting ? 'Dispatching Crew Invite...' : 'Send Crew Invite'}
            </button>
          </form>
        </div>
      )}

      {/* 3. PROJECT LEDGER & CREW COMMS MODAL */}
      {selectedAlliance && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center p-2.5 sm:p-4 bg-black/85 backdrop-blur-sm animate-fade-in font-mono"
          onClick={() => setSelectedAlliance(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-2xl bg-[#090a0f] border border-pink-500/35 rounded-2xl p-4 sm:p-6 space-y-4 shadow-2xl relative flex flex-col max-h-[90vh] overflow-hidden"
          >
            <div className="flex justify-between items-center border-b border-zinc-800 pb-3 relative z-10 shrink-0 gap-3">
              <div className="space-y-0.5 min-w-0 flex-1">
                <span className="text-[10px] uppercase font-black text-pink-400 tracking-wider block">
                  Project Ledger
                </span>
                <span className="text-sm font-black text-white block uppercase tracking-wide truncate">
                  {selectedAlliance.project_name}
                </span>
                {selectedAlliance.linked_job_title && (
                  <span className="text-[10px] text-pink-300 inline-flex items-center gap-1">
                    <Briefcase className="w-3 h-3" />
                    Linked Active Job: {selectedAlliance.linked_job_title}
                    {selectedAlliance.linked_job_client ? ` (${selectedAlliance.linked_job_client})` : ''}
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={() => setSelectedAlliance(null)}
                className="text-[10px] uppercase font-black text-zinc-400 hover:text-white transition-colors cursor-pointer bg-zinc-900 hover:bg-zinc-800 px-3 py-1.5 rounded-xl border border-zinc-800 whitespace-nowrap shrink-0"
              >
                Close
              </button>
            </div>

            <div className="overflow-y-auto space-y-4 pr-0.5 custom-scrollbar">
              {/* SPLITS MATRIX */}
              <div className="bg-zinc-950/90 p-3.5 sm:p-4 rounded-xl border border-zinc-800 space-y-2.5 tabular-nums">
                <div className="flex items-center justify-between gap-2 border-b border-zinc-800 pb-1.5">
                  <span className="text-[9.5px] text-zinc-500 uppercase tracking-widest font-black">
                    Distribution Matrix
                    {Number(selectedAlliance.total_budget || 0) > 0
                      ? ` · ${formatCurrency(selectedAlliance.total_budget, displayCurrency)}`
                      : ''}
                  </span>
                  <span
                    className={`text-[9px] font-black uppercase ${
                      selectedAlliance.alliance_status === 'ACTIVE'
                        ? 'text-emerald-400'
                        : 'text-amber-300'
                    }`}
                  >
                    {selectedAlliance.alliance_status === 'ACTIVE' ? 'Agreed' : 'Pending'}
                  </span>
                </div>
                <div className="flex justify-between items-center gap-2">
                  <span className="text-white text-xs truncate">Lead Creative</span>
                  <span className="text-emerald-400 font-bold shrink-0">
                    {selectedAlliance.primary_payout_percentage}%
                    {Number(selectedAlliance.total_budget || 0) > 0 && (
                      <span className="text-zinc-300 ml-1.5">
                        (
                        {formatCurrency(
                          calculateSplitPayoutAmount(
                            selectedAlliance.total_budget,
                            selectedAlliance.primary_payout_percentage
                          ),
                          displayCurrency
                        )}
                        )
                      </span>
                    )}
                  </span>
                </div>
                {selectedAlliance.partners && selectedAlliance.partners.length > 0 ? (
                  selectedAlliance.partners.map((p: any, idx: number) => (
                    <div
                      key={`creative-alliance-row-${idx}`}
                      className="flex justify-between items-center gap-2 text-zinc-400 text-xs"
                    >
                      <span className="min-w-0 truncate">
                        {p.name}{' '}
                        <span className="text-[9.5px] text-zinc-500 ml-1">({p.role})</span>
                      </span>
                      <span className="shrink-0">
                        {p.split}%
                        {Number(selectedAlliance.total_budget || 0) > 0 && (
                          <span className="text-emerald-400 ml-1.5 font-bold">
                            (
                            {formatCurrency(
                              calculateSplitPayoutAmount(selectedAlliance.total_budget, Number(p.split || 0)),
                              displayCurrency
                            )}
                            )
                          </span>
                        )}
                      </span>
                    </div>
                  ))
                ) : (
                  <div className="flex justify-between items-center gap-2 text-zinc-400 text-xs">
                    <span className="min-w-0 truncate">
                      {selectedAlliance.partner_name}{' '}
                      <span className="text-[9.5px] text-zinc-500 ml-1">
                        ({selectedAlliance.partner_role})
                      </span>
                    </span>
                    <span className="shrink-0">{selectedAlliance.partner_payout_percentage}%</span>
                  </div>
                )}
              </div>

              {/* CREW COMMS LEDGER */}
              <div className="bg-zinc-950/90 p-3.5 sm:p-4 rounded-xl border border-zinc-800 space-y-4 flex flex-col min-h-[240px]">
                <div className="text-[9.5px] text-zinc-400 uppercase tracking-widest font-black border-b border-zinc-800 pb-1.5 flex items-center gap-1.5">
                  <MessageSquare className="w-3.5 h-3.5 text-pink-400 shrink-0" /> Crew Comms Ledger
                </div>
                <div className="flex-1 space-y-3 overflow-y-auto">
                  {selectedAlliance.messages && selectedAlliance.messages.length > 0 ? (
                    selectedAlliance.messages.map((msg: any, i: number) => {
                      const isMe = msg.sender === userId || msg.sender === 'self';
                      return (
                        <div
                          key={`alliance-msg-${msg.id || i}-${i}`}
                          className={`flex flex-col ${isMe ? 'items-end' : 'items-start'}`}
                        >
                          <span className="text-[8.5px] text-zinc-500 mb-0.5">
                            {msg.timestamp} · {msg.senderName}
                          </span>
                          <div
                            className={`px-3 py-2 rounded-xl text-xs max-w-[85%] break-words ${
                              isMe
                                ? 'bg-pink-500/20 border border-pink-500/40 text-pink-100'
                                : 'bg-zinc-900 border border-zinc-800 text-zinc-200'
                            }`}
                          >
                            {msg.text}
                          </div>
                        </div>
                      );
                    })
                  ) : (
                    <div className="text-center text-zinc-500 text-[10px] uppercase font-black pt-10">
                      No messages in crew comm link yet
                    </div>
                  )}
                </div>
                <div className="flex gap-2 isolate pt-2 border-t border-zinc-800">
                  <input
                    type="text"
                    value={newMessage}
                    onChange={(e) => setNewMessage(e.target.value)}
                    placeholder="Message crew..."
                    className="flex-1 min-w-0 bg-[#090a0f] border border-zinc-800 focus:border-pink-500 rounded-xl px-3 py-2 text-xs text-white outline-none"
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && newMessage.trim()) {
                        e.preventDefault();
                        handleSendLedgerMessage();
                      }
                    }}
                  />
                  <button
                    type="button"
                    disabled={!newMessage.trim() || isSendingMsg}
                    onClick={handleSendLedgerMessage}
                    className={`px-3.5 rounded-xl flex items-center justify-center transition-colors shrink-0 ${
                      newMessage.trim() && !isSendingMsg
                        ? 'bg-gradient-to-r from-pink-600 to-fuchsia-600 hover:from-pink-500 hover:to-fuchsia-500 text-white cursor-pointer'
                        : 'bg-zinc-900 border border-zinc-800 text-zinc-600 cursor-not-allowed'
                    }`}
                  >
                    <Send className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
