import React, { useState, useEffect, useMemo } from 'react';
import { UserProfile } from '../../../types';
import { getSupabase, generateUUID, executeWithSchemaResilience } from '../../../supabase';
import { cachedSupabaseQuery, invalidateSupabaseQueryCache } from '../../../lib/supabaseQueryCache';
import { X, Send, Plus, MessageSquare, ChevronDown, ChevronUp, Users } from 'lucide-react';
import { useLocalePreferences, formatTimeWithPreference } from '../../../utils/localePreferences';

interface CreativeAlliancesViewProps {
  userProfile: UserProfile;
  triggerNotification: (msg: string) => void;
  addLog?: (msg: string) => void;
  viewMode?: 'simple' | 'full';
}

const ALLIANCE_COLUMNS =
  'id, project_name, band_id, total_budget, primary_creative_id, partner_creative_id, primary_payout_percentage, partner_payout_percentage, alliance_status, contract_specs';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default function CreativeAlliancesView({
  userProfile,
  triggerNotification,
  addLog,
  viewMode = 'full',
}: CreativeAlliancesViewProps) {
  const localePrefs = useLocalePreferences();
  const userId = userProfile?.id || '';
  const storageKey = useMemo(
    () => (userId ? `nexus_core_creative_alliances_${userId}` : 'nexus_core_creative_alliances_anon'),
    [userId]
  );

  const [alliances, setAlliances] = useState<any[]>(() => {
    try {
      const saved = localStorage.getItem(storageKey);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch (_) {}
    return [];
  });

  const [isFormOpen, setIsFormOpen] = useState<boolean>(viewMode === 'full');
  const [newProjName, setNewProjName] = useState('');
  const [newPrimarySplit, setNewPrimarySplit] = useState<number | ''>(60);
  const [partners, setPartners] = useState([{ name: '', role: '', split: 40 }]);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [selectedAlliance, setSelectedAlliance] = useState<any | null>(null);
  const [newMessage, setNewMessage] = useState('');
  const [isSendingMsg, setIsSendingMsg] = useState(false);

  useEffect(() => {
    setIsFormOpen(viewMode === 'full');
  }, [viewMode]);

  useEffect(() => {
    try {
      const saved = localStorage.getItem(storageKey);
      if (saved) {
        const parsed = JSON.parse(saved);
        setAlliances(Array.isArray(parsed) ? parsed : []);
      } else {
        setAlliances([]);
      }
    } catch (_) {
      setAlliances([]);
    }
  }, [storageKey]);

  useEffect(() => {
    try {
      localStorage.setItem(storageKey, JSON.stringify(alliances));
    } catch (_) {}
  }, [alliances, storageKey]);

  useEffect(() => {
    if (!userId) return;
    let isMounted = true;

    const fetchSupabaseAlliances = async () => {
      try {
        const supabase = getSupabase();
        if (!supabase) return;

        const cacheKey = `creative_alliances:${userId}`;
        const rows = await cachedSupabaseQuery<any[]>(
          cacheKey,
          async () => {
            // Try creator_id + partner_creative_id filter first; fall back to primary_creative_id if creator_id doesn't exist in schema
            const primaryQuery = await supabase
              .from('creative_alliances')
              .select(ALLIANCE_COLUMNS)
              .or(`creator_id.eq.${userId},partner_creative_id.eq.${userId}`)
              .order('id', { ascending: false })
              .limit(50);

            if (!primaryQuery.error && Array.isArray(primaryQuery.data)) {
              return primaryQuery.data;
            }

            const fallbackQuery = await supabase
              .from('creative_alliances')
              .select(ALLIANCE_COLUMNS)
              .or(`primary_creative_id.eq.${userId},partner_creative_id.eq.${userId}`)
              .order('id', { ascending: false })
              .limit(50);

            if (!fallbackQuery.error && Array.isArray(fallbackQuery.data)) {
              return fallbackQuery.data;
            }
            return [];
          },
          45000
        );

        if (!isMounted || !Array.isArray(rows) || rows.length === 0) return;

        const mapped = rows.map((item: any) => {
          const specs = item.contract_specs && typeof item.contract_specs === 'object' ? item.contract_specs : {};
          const partnerList = Array.isArray(specs.partners) && specs.partners.length > 0
            ? specs.partners
            : [{
                name: specs.partner_name || (item.partner_creative_id ? `@${String(item.partner_creative_id).slice(0, 8)}` : 'Invited Partner'),
                role: specs.partner_role || 'Collaborator',
                split: Number(item.partner_payout_percentage || 0),
              }];
          return {
            id: item.id,
            project_name: item.project_name || 'Untitled Project',
            band_id: item.band_id || null,
            total_budget: Number(item.total_budget || 0),
            primary_creative_id: item.primary_creative_id || userId,
            partner_creative_id: item.partner_creative_id || null,
            partner_name: partnerList[0]?.name || specs.partner_name || 'Invited Partner',
            partner_role: partnerList[0]?.role || specs.partner_role || 'Collaborator',
            partners: partnerList,
            messages: Array.isArray(specs.messages) ? specs.messages : [],
            primary_payout_percentage: Number(item.primary_payout_percentage || 0),
            partner_payout_percentage: Number(item.partner_payout_percentage || 0),
            alliance_status: item.alliance_status || 'PROPOSED',
            contract_specs: specs,
          };
        });

        setAlliances((prev) => {
          const byId = new Map<string, any>();
          mapped.forEach((row) => byId.set(row.id, row));
          prev.forEach((localRow) => {
            if (!byId.has(localRow.id)) {
              byId.set(localRow.id, localRow);
            }
          });
          return Array.from(byId.values());
        });
      } catch (_) {}
    };

    fetchSupabaseAlliances();
    return () => {
      isMounted = false;
    };
  }, [userId]);

  const totalPartnerSplit = partners.reduce((sum, p) => sum + (Number(p.split) || 0), 0);
  const isFormValid =
    typeof newPrimarySplit === 'number' &&
    newPrimarySplit + totalPartnerSplit === 100 &&
    Boolean(newProjName.trim()) &&
    partners.every((p) => p.name.trim() && p.role.trim());

  const resolvePartnerProfile = async (rawHandle: string): Promise<{ id: string | null; displayName: string }> => {
    const clean = rawHandle.trim().replace(/^@+/, '');
    if (!clean) return { id: null, displayName: '' };
    const supabase = getSupabase();
    if (!supabase) return { id: null, displayName: `@${clean}` };

    try {
      // 1. Check profiles by username or creative_handle
      const { data: profData } = await supabase
        .from('profiles')
        .select('id, username, display_name')
        .or(`username.ilike.${clean},display_name.ilike.${clean}`)
        .limit(1)
        .maybeSingle();

      if (profData?.id && UUID_REGEX.test(profData.id)) {
        return {
          id: profData.id,
          displayName: profData.username ? `@${profData.username}` : profData.display_name || `@${clean}`,
        };
      }

      // 2. Fallback check creatives table by creative_handle or business_name
      const { data: crData } = await supabase
        .from('creatives')
        .select('user_id, id, business_name, creative_handle')
        .or(`creative_handle.ilike.${clean},business_name.ilike.${clean}`)
        .limit(1)
        .maybeSingle();

      const resolvedId = crData?.user_id || crData?.id || null;
      if (resolvedId && UUID_REGEX.test(resolvedId)) {
        return {
          id: resolvedId,
          displayName: crData?.creative_handle ? `@${crData.creative_handle}` : crData?.business_name || `@${clean}`,
        };
      }
    } catch (_) {}

    return { id: null, displayName: rawHandle.trim().startsWith('@') ? rawHandle.trim() : `@${clean}` };
  };

  const handleCreateAlliance = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isFormValid || isSubmitting) {
      if (!isFormValid) {
        triggerNotification('Splits must equal 100% and all fields must be filled.');
      }
      return;
    }

    setIsSubmitting(true);
    try {
      const allianceId = generateUUID();
      const leadId = UUID_REGEX.test(userId) ? userId : null;

      // Resolve each partner @username to a real profile UUID when available
      const resolvedPartners = await Promise.all(
        partners.map(async (p) => {
          const resolved = await resolvePartnerProfile(p.name);
          return {
            ...p,
            name: resolved.displayName || p.name.trim(),
            resolved_user_id: resolved.id,
          };
        })
      );

      const primaryPartnerId = resolvedPartners.find((p) => p.resolved_user_id)?.resolved_user_id || null;
      const contractSpecs = {
        partner_name: resolvedPartners[0]?.name || 'Team Partner',
        partner_role: resolvedPartners[0]?.role || 'Collaborator',
        partners: resolvedPartners,
        messages: [],
      };

      const newAllianceItem = {
        id: allianceId,
        project_name: newProjName.trim(),
        band_id: null,
        total_budget: 0,
        primary_creative_id: leadId || userId,
        partner_creative_id: primaryPartnerId,
        partner_name: resolvedPartners[0]?.name || 'Team Partner',
        partner_role: resolvedPartners[0]?.role || 'Collaborator',
        partners: resolvedPartners,
        messages: [],
        primary_payout_percentage: Number(newPrimarySplit),
        partner_payout_percentage: totalPartnerSplit,
        alliance_status: 'PROPOSED',
        contract_specs: contractSpecs,
      };

      const supabase = getSupabase();
      let persistedToCloud = false;

      if (supabase) {
        const insertPayload: Record<string, any> = {
          id: allianceId,
          project_name: newAllianceItem.project_name,
          band_id: null,
          total_budget: 0,
          creator_id: leadId,
          primary_creative_id: leadId,
          partner_creative_id: primaryPartnerId,
          primary_payout_percentage: newAllianceItem.primary_payout_percentage,
          partner_payout_percentage: newAllianceItem.partner_payout_percentage,
          alliance_status: 'PROPOSED',
          contract_specs: contractSpecs,
        };

        const { error } = await executeWithSchemaResilience(
          async (p) => supabase.from('creative_alliances').insert(p),
          insertPayload
        );

        if (!error) {
          persistedToCloud = true;
          invalidateSupabaseQueryCache(`creative_alliances:${userId}`);
        }

        // Send crew invite notification to every resolved partner UUID
        const notifiedIds = new Set<string>();
        const upAny = userProfile as any;
        for (const p of resolvedPartners) {
          if (p.resolved_user_id && p.resolved_user_id !== leadId && !notifiedIds.has(p.resolved_user_id)) {
            notifiedIds.add(p.resolved_user_id);
            const senderName =
              upAny?.creative_business_name ||
              userProfile?.creative_name ||
              userProfile?.name ||
              userProfile?.screen_name ||
              'A Creative Pro';
            try {
              await executeWithSchemaResilience(
                async (payload) => supabase.from('notifications').insert(payload),
                {
                  user_id: p.resolved_user_id,
                  type: 'crew_invite',
                  title: `Crew Split Invite: ${newAllianceItem.project_name}`,
                  message: `${senderName} invited you as ${p.role} (${p.split}% payout share).`,
                  is_read: false,
                  metadata: {
                    alliance_id: allianceId,
                    project_name: newAllianceItem.project_name,
                    split_percentage: p.split,
                    from_user_id: leadId,
                  },
                }
              );
            } catch (_) {}
          }
        }
      }

      setAlliances((prev) => [newAllianceItem, ...prev]);
      setNewProjName('');
      setNewPrimarySplit(60);
      setPartners([{ name: '', role: '', split: 40 }]);
      if (viewMode === 'simple') setIsFormOpen(false);

      triggerNotification(
        persistedToCloud
          ? 'Crew invite saved to cloud & partner notified.'
          : 'Crew invite created locally.'
      );
      if (addLog) addLog(`Formed crew "${newAllianceItem.project_name}" with ${resolvedPartners.length} partner(s).`);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSendLedgerMessage = async () => {
    const trimmed = newMessage.trim();
    if (!trimmed || !selectedAlliance || isSendingMsg) return;

    setIsSendingMsg(true);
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
      setAlliances((prev) => prev.map((a) => (a.id === selectedAlliance.id ? updatedAlliance : a)));
      setNewMessage('');

      const supabase = getSupabase();
      if (supabase && UUID_REGEX.test(String(selectedAlliance.id))) {
        await executeWithSchemaResilience(
          async (p) => supabase.from('creative_alliances').update(p).eq('id', selectedAlliance.id),
          { contract_specs: nextSpecs }
        );
        invalidateSupabaseQueryCache(`creative_alliances:${userId}`);
      }
    } finally {
      setIsSendingMsg(false);
    }
  };

  return (
    <div className="max-w-3xl mx-auto space-y-6 text-zinc-100 font-mono text-xs w-full pb-6">
      {/* 1. YOUR SHARED PROJECTS (Top priority in Simple View, paired with Form a Crew in Full Command) */}
      <div className="bg-[#000000] border border-[#262626] p-5 sm:p-6 rounded-none flex flex-col space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-[13px] font-black tracking-widest text-[#A855F7] uppercase flex items-center gap-2">
              <Users className="w-4 h-4" /> YOUR SHARED PROJECTS
            </h2>
            <p className="text-[10px] text-zinc-500 mt-1">
              Split payouts and coordinate deliverables with collaborators.
            </p>
          </div>
          {viewMode === 'simple' && (
            <button
              type="button"
              onClick={() => setIsFormOpen((prev) => !prev)}
              className="px-3.5 py-2 bg-[#A855F7]/15 hover:bg-[#A855F7] text-[#A855F7] hover:text-black border border-[#A855F7]/50 text-[10px] font-black uppercase tracking-widest transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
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

        <div className="space-y-0 border-t border-[#262626]">
          {alliances.map((alliance, idx) => (
            <div
              key={`${alliance.id}-${idx}`}
              className="border-b border-[#262626] py-4 last:border-0 hover:bg-[#050505] transition-colors flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 group"
            >
              <div className="space-y-1 min-w-0 flex-1">
                <span className="text-[12px] font-black text-white uppercase block truncate">
                  {alliance.project_name}
                </span>
                <span className="text-[10.5px] text-zinc-500 block font-mono">
                  Partner: <span className="text-zinc-300">{alliance.partner_name}</span> // Split:{' '}
                  {alliance.primary_payout_percentage}% / {alliance.partner_payout_percentage}%
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-3 sm:gap-5 shrink-0 mt-1 sm:mt-0">
                <span
                  className={`text-[10px] font-black uppercase tracking-widest whitespace-nowrap shrink-0 ${
                    alliance.alliance_status === 'ACTIVE' ? 'text-[#00ffcc]' : 'text-zinc-400'
                  }`}
                >
                  [ STATUS // {alliance.alliance_status === 'ACTIVE' ? 'AGREED' : 'PENDING'} ]
                </span>

                <button
                  type="button"
                  onClick={() => setSelectedAlliance(alliance)}
                  className="text-[10.5px] text-zinc-300 group-hover:text-[#A855F7] transition-colors cursor-pointer font-bold tracking-widest whitespace-nowrap shrink-0"
                >
                  [ VIEW LEDGER → ]
                </button>
              </div>
            </div>
          ))}
          {alliances.length === 0 && (
            <div className="py-10 text-center space-y-2">
              <p className="text-zinc-400 uppercase tracking-widest text-[10.5px] font-black">
                No active shared projects yet
              </p>
              <p className="text-zinc-600 text-[10px] max-w-md mx-auto">
                Invite another Nexus creative to split project revenue and track team comms in one ledger.
              </p>
            </div>
          )}
        </div>
      </div>

      {/* 2. FORM A CREW SPLIT MATRIX (Always open in Full Command, collapsible in Simple View) */}
      {(viewMode === 'full' || isFormOpen) && (
        <div className="bg-[#000000] border border-[#262626] p-5 sm:p-6 rounded-none flex flex-col space-y-5">
          <div className="flex items-center justify-between">
            <h2 className="text-[13px] font-black tracking-widest text-[#A855F7] uppercase">
              FORM A CREW
            </h2>
            {viewMode === 'simple' && (
              <button
                type="button"
                onClick={() => setIsFormOpen(false)}
                className="text-[10px] text-zinc-500 hover:text-white uppercase font-bold flex items-center gap-1 cursor-pointer"
              >
                <ChevronDown className="w-3.5 h-3.5 rotate-180" /> Hide
              </button>
            )}
          </div>

          <form onSubmit={handleCreateAlliance} className="space-y-5">
            <div className="space-y-1.5">
              <label className="block text-zinc-500 uppercase font-black tracking-widest text-[9.5px]">
                [ Project Name / Identifier... ]
              </label>
              <input
                type="text"
                required
                value={newProjName}
                onChange={(e) => setNewProjName(e.target.value)}
                placeholder="e.g. Album Packaging & Merch Run"
                className="w-full bg-[#000000] border border-[#262626] hover:border-[#A855F7]/50 focus:border-[#A855F7] p-3 text-white focus:outline-none transition-colors"
              />
            </div>

            <div className="space-y-4">
              <div className="flex justify-between items-center text-[10px] uppercase font-black tracking-widest text-[#A855F7] border-b border-[#262626] pb-2">
                <span>Partners [{partners.length}]</span>
                <button
                  type="button"
                  onClick={() => setPartners([...partners, { name: '', role: '', split: 0 }])}
                  className="flex items-center gap-1 hover:text-white transition-colors cursor-pointer"
                  title="Add Another Partner"
                >
                  <Plus className="w-3.5 h-3.5" /> ADD PARTNER
                </button>
              </div>
              {partners.map((partner, idx) => (
                <div
                  key={`creative-partner-row-${idx}`}
                  className="grid grid-cols-1 sm:grid-cols-3 gap-4 bg-[#0a0a0a] p-4 border border-[#262626] relative"
                >
                  {partners.length > 1 && (
                    <button
                      type="button"
                      onClick={() => {
                        const updated = [...partners];
                        updated.splice(idx, 1);
                        setPartners(updated);
                      }}
                      className="absolute top-1.5 right-1.5 text-zinc-600 hover:text-red-500 transition-colors cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                  <div className="space-y-1.5">
                    <label className="block text-zinc-500 uppercase font-black tracking-widest text-[9.5px]">
                      Partner #{idx + 1}
                    </label>
                    <input
                      type="text"
                      required
                      value={partner.name}
                      onChange={(e) => {
                        const updated = [...partners];
                        updated[idx].name = e.target.value;
                        setPartners(updated);
                      }}
                      placeholder="@username"
                      className="w-full bg-[#000000] border border-[#262626] hover:border-[#A855F7]/50 focus:border-[#A855F7] p-3 text-white focus:outline-none transition-colors"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="block text-zinc-500 uppercase font-black tracking-widest text-[9.5px]">
                      Specialty / Role
                    </label>
                    <input
                      type="text"
                      required
                      value={partner.role}
                      onChange={(e) => {
                        const updated = [...partners];
                        updated[idx].role = e.target.value;
                        setPartners(updated);
                      }}
                      placeholder="e.g. Mix Engineer"
                      className="w-full bg-[#000000] border border-[#262626] hover:border-[#A855F7]/50 focus:border-[#A855F7] p-3 text-white focus:outline-none transition-colors"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="block text-zinc-500 uppercase font-black tracking-widest text-[9.5px]">
                      Share [%]
                    </label>
                    <input
                      type="number"
                      required
                      min={0}
                      max={100}
                      value={partner.split}
                      onChange={(e) => {
                        const updated = [...partners];
                        updated[idx].split = e.target.value === '' ? 0 : Number(e.target.value);
                        setPartners(updated);
                      }}
                      className="w-full bg-[#000000] border border-[#262626] hover:border-[#A855F7]/50 focus:border-[#A855F7] p-3 text-white focus:outline-none transition-colors text-center font-bold"
                    />
                  </div>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-2 gap-4 border-t border-[#262626] pt-5">
              <div className="space-y-1.5">
                <label className="block text-zinc-500 uppercase font-black tracking-widest text-[9.5px]">
                  Your Share: [ % ]
                </label>
                <input
                  type="number"
                  required
                  min={0}
                  max={100}
                  value={newPrimarySplit}
                  onChange={(e) => setNewPrimarySplit(e.target.value === '' ? '' : Number(e.target.value))}
                  className="w-full bg-[#000000] border border-[#262626] hover:border-[#A855F7]/50 focus:border-[#A855F7] p-3 text-white focus:outline-none transition-colors text-center font-bold"
                />
              </div>
              <div className="space-y-1.5 flex flex-col justify-end pb-3 text-right">
                <span className="text-zinc-500 uppercase font-black tracking-widest text-[9.5px] block mb-2">
                  Total Partner Share
                </span>
                <span className="text-[14px] font-black">{totalPartnerSplit}%</span>
              </div>
            </div>

            <div className="pt-2 pb-1 text-[10px] font-black uppercase tracking-widest">
              {typeof newPrimarySplit === 'number' && newPrimarySplit + totalPartnerSplit === 100 ? (
                <span className="text-[#00ffcc]">[ ✓ ] SPLIT MATRIX CALIBRATED</span>
              ) : (
                <span className="text-red-500">[ ! ] TOTAL SPLIT MUST EQUAL 100%</span>
              )}
            </div>

            <button
              type="submit"
              disabled={!isFormValid || isSubmitting}
              className={`w-full py-4 mt-2 uppercase tracking-widest font-black text-[11px] transition-colors border select-none ${
                isFormValid && !isSubmitting
                  ? 'bg-[#A855F7] hover:bg-[#b97bf8] text-black border-[#A855F7] cursor-pointer'
                  : 'bg-transparent text-zinc-600 border-[#262626] cursor-not-allowed'
              }`}
            >
              {isSubmitting ? '[ DISPATCHING INVITE... ]' : '[ EXECUTE CREW INVITE ]'}
            </button>
          </form>
        </div>
      )}

      {/* 3. LEDGER & MSG CENTER MODAL */}
      {selectedAlliance && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/85 backdrop-blur-sm animate-fade-in font-mono">
          <div className="w-full max-w-2xl bg-[#090a0f] border border-[#A855F7]/40 rounded-none p-6 space-y-5 shadow-2xl relative flex flex-col max-h-[90vh]">
            <div className="absolute top-0 right-0 w-44 h-44 bg-[#A855F7]/10 blur-3xl pointer-events-none" />

            <div className="flex justify-between items-center border-b border-[#262626] pb-3 relative z-10 shrink-0 gap-3">
              <div className="space-y-1 min-w-0">
                <span className="text-[10.5px] uppercase font-black text-[#A855F7] tracking-wider block">
                  Project Ledger
                </span>
                <span className="text-sm font-black text-white block uppercase tracking-wide truncate">
                  {selectedAlliance.project_name}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setSelectedAlliance(null)}
                className="text-[9px] uppercase font-black text-zinc-400 hover:text-red-400 transition-colors cursor-pointer bg-[#000000] px-2.5 py-1.5 rounded-none border border-[#262626] whitespace-nowrap shrink-0"
              >
                [ Close ]
              </button>
            </div>

            <div className="overflow-y-auto space-y-6 pr-2 custom-scrollbar">
              {/* SPLITS INFO */}
              <div className="bg-[#050505] p-4 border border-[#262626] space-y-3">
                <div className="text-[9.5px] text-zinc-500 uppercase tracking-widest font-black border-b border-[#262626] pb-1.5">
                  Distribution Matrix
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-white text-xs">You (Lead)</span>
                  <span className="text-[#00ffcc] font-bold">
                    {selectedAlliance.primary_payout_percentage}%
                  </span>
                </div>
                {selectedAlliance.partners && selectedAlliance.partners.length > 0 ? (
                  selectedAlliance.partners.map((p: any, idx: number) => (
                    <div
                      key={`creative-alliance-row-${idx}`}
                      className="flex justify-between items-center text-zinc-400 text-xs"
                    >
                      <span>
                        {p.name} <span className="text-[9.5px] text-zinc-600 ml-1">({p.role})</span>
                      </span>
                      <span>{p.split}%</span>
                    </div>
                  ))
                ) : (
                  <div className="flex justify-between items-center text-zinc-400 text-xs">
                    <span>
                      {selectedAlliance.partner_name}{' '}
                      <span className="text-[9.5px] text-zinc-600 ml-1">
                        ({selectedAlliance.partner_role})
                      </span>
                    </span>
                    <span>{selectedAlliance.partner_payout_percentage}%</span>
                  </div>
                )}
              </div>

              {/* MESSAGE CENTER */}
              <div className="bg-[#050505] p-4 border border-[#262626] space-y-4 flex flex-col min-h-[280px]">
                <div className="text-[9.5px] text-zinc-500 uppercase tracking-widest font-black border-b border-[#262626] pb-1.5 flex items-center gap-1.5">
                  <MessageSquare className="w-3.5 h-3.5" /> Crew Comms Ledger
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
                          <span className="text-[8.5px] text-zinc-600 mb-0.5">
                            {msg.timestamp} // {msg.senderName}
                          </span>
                          <div
                            className={`px-3 py-2 text-xs max-w-[85%] ${
                              isMe
                                ? 'bg-[#A855F7]/20 border border-[#A855F7]/40 text-purple-100'
                                : 'bg-zinc-900 border border-zinc-800 text-zinc-200'
                            }`}
                          >
                            {msg.text}
                          </div>
                        </div>
                      );
                    })
                  ) : (
                    <div className="text-center text-zinc-600 text-[10px] uppercase font-black pt-10">
                      No messages in crew comm link yet
                    </div>
                  )}
                </div>
                <div className="flex gap-2 isolate pt-2 border-t border-[#262626]">
                  <input
                    type="text"
                    value={newMessage}
                    onChange={(e) => setNewMessage(e.target.value)}
                    placeholder="Transmit message to crew..."
                    className="flex-1 bg-black border border-[#262626] focus:border-[#A855F7] p-2 text-xs text-white outline-none"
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
                    className={`px-3 flex items-center justify-center transition-colors ${
                      newMessage.trim() && !isSendingMsg
                        ? 'bg-[#A855F7] hover:bg-[#b97bf8] text-black cursor-pointer'
                        : 'bg-black border border-[#262626] text-zinc-600 cursor-not-allowed'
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
