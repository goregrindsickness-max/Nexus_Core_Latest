import React, { useEffect, useMemo, useState } from 'react';
import {
  X,
  ClipboardCheck,
  CheckCircle2,
  Circle,
  Send,
  Copy,
  Plus,
  Trash2,
  Globe,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import { getSupabase, executeWithSchemaResilience, ensureUUID } from '../../../supabase';
import { invalidateSupabaseQueryCache } from '../../../lib/supabaseQueryCache';
import { Offer, UserProfile } from '../../../types';
import { useLocalePreferences, formatDateWithPreference } from '../../../utils/localePreferences';

export type AdvancingCheckKey =
  | 'stage_plot'
  | 'backline'
  | 'hospitality'
  | 'w9_payout'
  | 'load_in'
  | 'promo_assets';

export type InternationalAdvancingCheckKey =
  | 'work_permit_visa'
  | 'ata_carnet'
  | 'tax_treaty_waiver';

export const ADVANCING_CHECKLIST_ITEMS: Array<{ key: AdvancingCheckKey; label: string; shortLabel: string }> = [
  { key: 'stage_plot', label: 'Stage Plot & Input List', shortLabel: 'Stage Plot' },
  { key: 'backline', label: 'Backline & Tech Confirmed', shortLabel: 'Backline' },
  { key: 'hospitality', label: 'Hospitality / Buyout Confirmed', shortLabel: 'Hospitality' },
  { key: 'w9_payout', label: 'W-9 / Payout Info Collected', shortLabel: 'W-9 / Pay' },
  { key: 'load_in', label: 'Load-In & Set Time Confirmed', shortLabel: 'Load-In' },
  { key: 'promo_assets', label: 'Promo Assets & Flyer Approved', shortLabel: 'Promo Art' },
];

export const INTERNATIONAL_ADVANCING_ITEMS: Array<{
  key: InternationalAdvancingCheckKey;
  label: string;
  shortLabel: string;
}> = [
  { key: 'work_permit_visa', label: 'Work Permit / Visa Cleared', shortLabel: 'Work Permit / Visa' },
  { key: 'ata_carnet', label: 'ATA Carnet / Gear Customs', shortLabel: 'ATA Carnet' },
  { key: 'tax_treaty_waiver', label: 'Tax Treaty / Withholding Waiver', shortLabel: 'Tax Waiver' },
];

export interface BandAdvancingRow {
  id: string;
  band_id: string;
  band_name: string;
  tm_contact?: string;
  notes?: string;
  checks: Record<AdvancingCheckKey, boolean>;
  international_enabled?: boolean;
  international_checks?: Partial<Record<InternationalAdvancingCheckKey, boolean>>;
  last_reminded_at?: string;
}

export interface ShowAdvancingRecord {
  event_id: string;
  acts: BandAdvancingRow[];
  updated_at: string;
}

interface PromoterAdvancingModalProps {
  isOpen: boolean;
  onClose: () => void;
  eventData: any | null;
  userProfile: UserProfile;
  offers?: Offer[];
  bands?: any[];
  triggerNotification?: (msg: string) => void;
  onAdvancingSaved?: (eventId: string, record: ShowAdvancingRecord) => void;
}

const emptyChecks = (): Record<AdvancingCheckKey, boolean> => ({
  stage_plot: false,
  backline: false,
  hospitality: false,
  w9_payout: false,
  load_in: false,
  promo_assets: false,
});

export default function PromoterAdvancingModal({
  isOpen,
  onClose,
  eventData,
  userProfile,
  offers = [],
  bands = [],
  triggerNotification,
  onAdvancingSaved,
}: PromoterAdvancingModalProps) {
  const { prefs: localePrefs } = useLocalePreferences();
  const orig = eventData?.original || eventData || {};
  const eventId = String(eventData?.id || orig?.id || '');
  const eventName = eventData?.name || orig?.festival_name || orig?.name || 'Show Advancing';
  const eventDate = eventData?.dateString || orig?.date || '';
  const formattedEventDate = eventDate
    ? formatDateWithPreference(eventDate, localePrefs.dateFormat, 'numeric')
    : '';

  const [acts, setActs] = useState<BandAdvancingRow[]>([]);
  const [newActName, setNewActName] = useState('');
  const [remindingId, setRemindingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [expandedIntlIds, setExpandedIntlIds] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (!isOpen || !eventId) return;
    let cancelled = false;

    const hydrate = async () => {
      let saved: ShowAdvancingRecord | null = orig?.advancing_data || null;
      try {
        const localRaw = localStorage.getItem(`nexus_show_advancing_${eventId}`);
        if (localRaw) {
          const parsed = JSON.parse(localRaw) as ShowAdvancingRecord;
          if (!saved || (parsed.updated_at && parsed.updated_at >= (saved.updated_at || ''))) {
            saved = parsed;
          }
        }
      } catch {
        // ignore
      }

      const supabase = getSupabase();
      if (supabase) {
        try {
          const { data } = await supabase
            .from('shows')
            .select('advancing_data')
            .eq('id', ensureUUID(eventId))
            .maybeSingle();
          if (!cancelled && data?.advancing_data) {
            const cloud = data.advancing_data as ShowAdvancingRecord;
            if (!saved || (cloud.updated_at && cloud.updated_at >= (saved.updated_at || ''))) {
              saved = cloud;
            }
          }
        } catch {
          // ignore
        }
      }

      if (cancelled) return;

      // Merge saved acts with lineup & offers so newly added acts appear automatically
      const rowMap = new Map<string, BandAdvancingRow>();
      (saved?.acts || []).forEach((a) => {
        rowMap.set(String(a.band_id || a.band_name).toLowerCase(), {
          ...a,
          checks: { ...emptyChecks(), ...(a.checks || {}) },
        });
      });

      const rawLineup: any[] = Array.isArray(orig?.lineup) ? orig.lineup : [];
      rawLineup.forEach((act: any, idx: number) => {
        const bName = act.band_name || act.custom_name || act.name;
        if (!bName) return;
        const key = String(act.band_id || bName).toLowerCase();
        if (!rowMap.has(key)) {
          rowMap.set(key, {
            id: act.id || `adv-${idx}`,
            band_id: act.band_id || '',
            band_name: bName,
            tm_contact: act.contact_info || act.external_contact || '',
            notes: '',
            checks: emptyChecks(),
          });
        }
      });

      (offers || [])
        .filter((o) => o.event_id === eventId && o.status !== 'declined')
        .forEach((o) => {
          const key = String(o.band_id || o.band_name).toLowerCase();
          if (!rowMap.has(key)) {
            rowMap.set(key, {
              id: o.id,
              band_id: o.band_id || '',
              band_name: o.band_name,
              tm_contact: '',
              notes: '',
              checks: emptyChecks(),
            });
          }
        });

      const hydratedActs = Array.from(rowMap.values());
      setActs(hydratedActs);
      const initialExpanded: Record<string, boolean> = {};
      hydratedActs.forEach((a) => {
        const hasIntl =
          Boolean(a.international_enabled) ||
          INTERNATIONAL_ADVANCING_ITEMS.some((i) => Boolean(a.international_checks?.[i.key]));
        if (hasIntl) initialExpanded[a.id] = true;
      });
      setExpandedIntlIds(initialExpanded);
    };

    void hydrate();
    return () => {
      cancelled = true;
    };
  }, [isOpen, eventId]);

  const readiness = useMemo(() => {
    const totalPerAct = ADVANCING_CHECKLIST_ITEMS.length;
    const totalItems = acts.length * totalPerAct;
    const completedItems = acts.reduce(
      (sum, act) =>
        sum + ADVANCING_CHECKLIST_ITEMS.filter((item) => Boolean(act.checks[item.key])).length,
      0
    );
    const pct = totalItems > 0 ? Math.round((completedItems / totalItems) * 100) : 0;
    return { completedItems, totalItems, pct };
  }, [acts]);

  if (!isOpen || !eventData) return null;

  const persistAdvancing = async (nextActs: BandAdvancingRow[]) => {
    const record: ShowAdvancingRecord = {
      event_id: eventId,
      acts: nextActs,
      updated_at: new Date().toISOString(),
    };
    try {
      localStorage.setItem(`nexus_show_advancing_${eventId}`, JSON.stringify(record));
    } catch {
      // ignore
    }
    const supabase = getSupabase();
    if (supabase) {
      try {
        await executeWithSchemaResilience(
          (payload) => supabase.from('shows').update(payload).eq('id', ensureUUID(eventId)),
          { advancing_data: record }
        );
        invalidateSupabaseQueryCache('shows:');
      } catch (err) {
        console.warn('[Advancing] Supabase sync note:', err);
      }
    }
    onAdvancingSaved?.(eventId, record);
    return record;
  };

  const toggleCheck = async (actId: string, key: AdvancingCheckKey) => {
    const next = acts.map((a) =>
      a.id === actId ? { ...a, checks: { ...a.checks, [key]: !a.checks[key] } } : a
    );
    setActs(next);
    await persistAdvancing(next);
  };

  const toggleInternationalCheck = async (actId: string, key: InternationalAdvancingCheckKey) => {
    const next = acts.map((a) => {
      if (a.id !== actId) return a;
      const prevIntl = a.international_checks || {};
      const nextVal = !prevIntl[key];
      const nextIntl = { ...prevIntl, [key]: nextVal };
      return {
        ...a,
        international_enabled: true,
        international_checks: nextIntl,
      };
    });
    setActs(next);
    await persistAdvancing(next);
  };

  const toggleInternationalSection = async (act: BandAdvancingRow) => {
    const isCurrentlyOpen = Boolean(expandedIntlIds[act.id]);
    setExpandedIntlIds((prev) => ({ ...prev, [act.id]: !isCurrentlyOpen }));
    if (!isCurrentlyOpen && !act.international_enabled) {
      const next = acts.map((a) =>
        a.id === act.id ? { ...a, international_enabled: true } : a
      );
      setActs(next);
      await persistAdvancing(next);
    }
  };

  const updateActField = (actId: string, field: 'tm_contact' | 'notes', val: string) => {
    setActs((prev) => prev.map((a) => (a.id === actId ? { ...a, [field]: val } : a)));
  };

  const handleAddCustomAct = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newActName.trim();
    if (!clean) return;
    const next: BandAdvancingRow[] = [
      ...acts,
      {
        id: `adv-custom-${Date.now()}`,
        band_id: '',
        band_name: clean,
        tm_contact: '',
        notes: '',
        checks: emptyChecks(),
      },
    ];
    setActs(next);
    setNewActName('');
    await persistAdvancing(next);
  };

  const handleSendReminder = async (act: BandAdvancingRow) => {
    const coreMissing = ADVANCING_CHECKLIST_ITEMS.filter((item) => !act.checks[item.key]).map(
      (item) => item.label
    );
    const hasIntlActive =
      Boolean(act.international_enabled) ||
      INTERNATIONAL_ADVANCING_ITEMS.some((i) => Boolean(act.international_checks?.[i.key]));
    const intlMissing = hasIntlActive
      ? INTERNATIONAL_ADVANCING_ITEMS.filter((item) => !act.international_checks?.[item.key]).map(
          (item) => item.label
        )
      : [];
    const missing = [...coreMissing, ...intlMissing];
    if (missing.length === 0) {
      triggerNotification?.(`${act.band_name} is already 100% advanced!`);
      return;
    }

    setRemindingId(act.id);
    try {
      const nowIso = new Date().toISOString();
      const matchedBand = bands.find(
        (b) =>
          (act.band_id && String(b.id) === String(act.band_id)) ||
          (b.name && b.name.toLowerCase() === act.band_name.toLowerCase())
      );
      const recipientId = matchedBand?.user_id || matchedBand?.owner_id || act.band_id;
      const supabase = getSupabase();

      if (supabase && recipientId && !String(recipientId).startsWith('external_')) {
        await executeWithSchemaResilience(
          (payload) => supabase.from('nexus_notifications').insert([payload]),
          {
            id: ensureUUID(`adv-rem-${eventId}-${act.id}-${Date.now()}`),
            user_id: ensureUUID(String(recipientId)),
            recipient_id: ensureUUID(String(recipientId)),
            band_id: act.band_id ? ensureUUID(String(act.band_id)) : undefined,
            category: 'ADVANCING',
            type: 'advancing_reminder',
            title: `Advancing Needed: ${eventName}`,
            message: `${userProfile?.name || 'Promoter'} requested advancing items for ${eventName} (${formattedEventDate || 'TBA'}): ${missing.join(', ')}.`,
            reference_id: ensureUUID(eventId),
            is_read: false,
            requires_push: true,
            created_at: nowIso,
          }
        );
        triggerNotification?.(`Sent advancing reminder to ${act.band_name} (${missing.length} items pending).`);
      } else {
        const text = `Advancing request for ${act.band_name} — ${eventName} (${formattedEventDate || 'TBA'}):\nStill needed:\n- ${missing.join('\n- ')}`;
        await navigator.clipboard?.writeText(text);
        triggerNotification?.(`Copied advancing checklist message for ${act.band_name} to clipboard.`);
      }

      const nextActs = acts.map((a) =>
        a.id === act.id ? { ...a, last_reminded_at: nowIso } : a
      );
      setActs(nextActs);
      await persistAdvancing(nextActs);
    } finally {
      setRemindingId(null);
    }
  };

  const handleCopySummary = async () => {
    const lines = [
      `SHOW ADVANCING STATUS — ${eventName.toUpperCase()} (${formattedEventDate || 'TBA'})`,
      `Overall Readiness: ${readiness.completedItems}/${readiness.totalItems} (${readiness.pct}%)`,
      '',
      ...acts.map((act) => {
        const done = ADVANCING_CHECKLIST_ITEMS.filter((i) => act.checks[i.key]).length;
        const coreMissing = ADVANCING_CHECKLIST_ITEMS.filter((i) => !act.checks[i.key]).map(
          (i) => i.shortLabel
        );
        const hasIntlActive =
          Boolean(act.international_enabled) ||
          INTERNATIONAL_ADVANCING_ITEMS.some((i) => Boolean(act.international_checks?.[i.key]));
        const intlMissing = hasIntlActive
          ? INTERNATIONAL_ADVANCING_ITEMS.filter((i) => !act.international_checks?.[i.key]).map(
              (i) => i.shortLabel
            )
          : [];
        const allMissing = [...coreMissing, ...intlMissing];
        const intlDone = INTERNATIONAL_ADVANCING_ITEMS.filter((i) => Boolean(act.international_checks?.[i.key])).length;
        const intlTag = hasIntlActive ? ` · Intl ${intlDone}/${INTERNATIONAL_ADVANCING_ITEMS.length}` : '';
        return `• ${act.band_name} (${done}/${ADVANCING_CHECKLIST_ITEMS.length}${intlTag})${
          allMissing.length > 0 ? ` — Needed: ${allMissing.join(', ')}` : ' — FULLY ADVANCED'
        }${act.tm_contact ? ` | Contact: ${act.tm_contact}` : ''}`;
      }),
    ];
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      triggerNotification?.('Advancing status summary copied to clipboard.');
    } catch {
      triggerNotification?.('Unable to copy summary.');
    }
  };

  return (
    <div
      className="fixed inset-0 z-[140] bg-black/85 backdrop-blur-md flex items-center justify-center p-3 sm:p-5 font-mono"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-3xl bg-[#090a0f] border border-amber-500/40 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[92vh]"
      >
        <div className="h-1 bg-gradient-to-r from-amber-500 via-yellow-400 to-emerald-400" />

        {/* Header */}
        <div className="px-5 py-4 bg-[#0d1017] border-b border-zinc-800/80 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="p-2 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-400 shrink-0">
              <ClipboardCheck className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <span className="text-[9.5px] text-amber-400 uppercase tracking-widest font-black block">
                Show Advancing &amp; Rider Tracker
              </span>
              <h3 className="text-sm sm:text-base font-black text-white tracking-tight truncate">
                {eventName}{' '}
                {formattedEventDate && <span className="text-zinc-400 text-xs font-normal">· {formattedEventDate}</span>}
              </h3>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close advancing tracker"
            className="p-2 rounded-xl bg-zinc-900 border border-zinc-800 text-zinc-400 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-4 flex-1 text-left">
          {/* Overall Readiness Bar */}
          <div className="bg-[#0d1017] border border-zinc-800/90 rounded-xl p-4 space-y-2">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="text-zinc-400 uppercase font-bold text-[10px] tracking-wider">
                Show Readiness Score
              </span>
              <span
                className={`font-black tabular-nums ${
                  readiness.pct === 100
                    ? 'text-emerald-400'
                    : readiness.pct >= 50
                      ? 'text-amber-300'
                      : 'text-zinc-300'
                }`}
              >
                {readiness.completedItems} / {readiness.totalItems} Items · {readiness.pct}%
              </span>
            </div>
            <div className="w-full h-2 bg-black rounded-full overflow-hidden border border-zinc-800">
              <div
                className={`h-full transition-all ${
                  readiness.pct === 100 ? 'bg-emerald-400' : 'bg-amber-400'
                }`}
                style={{ width: `${readiness.pct}%` }}
              />
            </div>
          </div>

          {/* Add Unlisted Act to Advancing */}
          <form onSubmit={handleAddCustomAct} className="flex gap-2">
            <input
              type="text"
              value={newActName}
              onChange={(e) => setNewActName(e.target.value)}
              placeholder="Add another act or production vendor to advance..."
              className="flex-1 bg-black border border-zinc-800 focus:border-amber-400 rounded-xl px-3 py-2 text-xs text-white placeholder-zinc-500 focus:outline-none"
            />
            <button
              type="submit"
              disabled={!newActName.trim()}
              className="inline-flex items-center gap-1 px-3.5 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-amber-300 text-[10.5px] font-black uppercase tracking-wider cursor-pointer disabled:opacity-40 whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" /> Add Act
            </button>
          </form>

          {/* Per-Band Advancing Cards */}
          {acts.length === 0 ? (
            <div className="py-8 text-center text-xs text-zinc-500 border border-dashed border-zinc-800 rounded-xl">
              No acts on this bill yet. Add acts in Workspace Step 2 or add an act above to start advancing.
            </div>
          ) : (
            <div className="space-y-3">
              {acts.map((act) => {
                const doneCount = ADVANCING_CHECKLIST_ITEMS.filter((i) => act.checks[i.key]).length;
                const total = ADVANCING_CHECKLIST_ITEMS.length;
                const intlDoneCount = INTERNATIONAL_ADVANCING_ITEMS.filter((i) =>
                  Boolean(act.international_checks?.[i.key])
                ).length;
                const hasIntlActive = Boolean(act.international_enabled) || intlDoneCount > 0;
                const isIntlOpen = Boolean(expandedIntlIds[act.id]);
                const isComplete =
                  doneCount === total &&
                  (!hasIntlActive || intlDoneCount === INTERNATIONAL_ADVANCING_ITEMS.length);

                return (
                  <div
                    key={act.id}
                    className={`bg-[#0d1017] border rounded-xl p-4 space-y-3 ${
                      isComplete ? 'border-emerald-500/45' : 'border-zinc-800/90'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-xs sm:text-sm font-black text-white uppercase tracking-wide flex flex-wrap items-center gap-2">
                          <span className="truncate">{act.band_name}</span>
                          <span
                            className={`text-[10px] font-bold tabular-nums ${
                              doneCount === total ? 'text-emerald-400' : 'text-amber-300'
                            }`}
                          >
                            {doneCount}/{total} Advanced
                          </span>
                          {hasIntlActive && (
                            <span
                              className={`text-[9.5px] font-bold tabular-nums ${
                                intlDoneCount === INTERNATIONAL_ADVANCING_ITEMS.length
                                  ? 'text-emerald-400'
                                  : 'text-amber-300/90'
                              }`}
                            >
                              · Intl {intlDoneCount}/{INTERNATIONAL_ADVANCING_ITEMS.length}
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={remindingId === act.id || isComplete}
                          onClick={() => void handleSendReminder(act)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-400 hover:text-black border border-amber-500/40 text-amber-300 text-[9.5px] font-black uppercase tracking-wider cursor-pointer disabled:opacity-40 whitespace-nowrap transition-colors"
                        >
                          <Send className="w-3 h-3" />
                          {remindingId === act.id ? 'Sending...' : 'Request Missing'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const next = acts.filter((a) => a.id !== act.id);
                            setActs(next);
                            void persistAdvancing(next);
                          }}
                          aria-label="Remove act from advancing"
                          className="p-1.5 text-zinc-500 hover:text-rose-400 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* 6 Checkpoints Grid */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                      {ADVANCING_CHECKLIST_ITEMS.map((item) => {
                        const checked = Boolean(act.checks[item.key]);
                        return (
                          <button
                            key={item.key}
                            type="button"
                            onClick={() => void toggleCheck(act.id, item.key)}
                            className={`flex items-center gap-2 px-3 py-2 rounded-lg border text-left text-[11px] font-bold transition-all cursor-pointer ${
                              checked
                                ? 'bg-emerald-950/30 border-emerald-500/45 text-emerald-300'
                                : 'bg-black/70 border-zinc-800 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200'
                            }`}
                          >
                            {checked ? (
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                            ) : (
                              <Circle className="w-3.5 h-3.5 text-zinc-600 shrink-0" />
                            )}
                            <span className="truncate">{item.label}</span>
                          </button>
                        );
                      })}
                    </div>

                    {/* Optional International Advance Disclosure (Collapsed by Default for Domestic Shows) */}
                    <div className="border border-zinc-800/80 rounded-lg bg-black/40 overflow-hidden">
                      <button
                        type="button"
                        onClick={() => void toggleInternationalSection(act)}
                        className="w-full px-3 py-2 flex items-center justify-between gap-2 text-left hover:bg-zinc-900/40 transition-colors cursor-pointer"
                      >
                        <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-400 flex items-center gap-1.5">
                          <Globe className="w-3 h-3 text-amber-400/90 shrink-0" />
                          <span>International Advance (Optional)</span>
                        </span>
                        <span className="flex items-center gap-1.5 text-[9.5px] text-zinc-500 tabular-nums">
                          {hasIntlActive && (
                            <span className="text-amber-300 font-bold">
                              {intlDoneCount}/{INTERNATIONAL_ADVANCING_ITEMS.length}
                            </span>
                          )}
                          {isIntlOpen ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                        </span>
                      </button>
                      {isIntlOpen && (
                        <div className="p-2.5 pt-1.5 border-t border-zinc-800/70 grid grid-cols-1 sm:grid-cols-3 gap-2">
                          {INTERNATIONAL_ADVANCING_ITEMS.map((item) => {
                            const checked = Boolean(act.international_checks?.[item.key]);
                            return (
                              <button
                                key={item.key}
                                type="button"
                                onClick={() => void toggleInternationalCheck(act.id, item.key)}
                                className={`flex items-center gap-2 px-2.5 py-2 rounded-lg border text-left text-[10.5px] font-bold transition-all cursor-pointer ${
                                  checked
                                    ? 'bg-emerald-950/30 border-emerald-500/45 text-emerald-300'
                                    : 'bg-black/70 border-zinc-800 text-zinc-400 hover:border-amber-500/40 hover:text-zinc-200'
                                }`}
                              >
                                {checked ? (
                                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                                ) : (
                                  <Circle className="w-3.5 h-3.5 text-zinc-600 shrink-0" />
                                )}
                                <span className="truncate">{item.label}</span>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    {/* TM Contact & Advancing Notes */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2 border-t border-zinc-800/80">
                      <input
                        type="text"
                        value={act.tm_contact || ''}
                        onChange={(e) => updateActField(act.id, 'tm_contact', e.target.value)}
                        onBlur={() => void persistAdvancing(acts)}
                        placeholder="TM / Artist Contact (name, phone, or email)..."
                        className="bg-black border border-zinc-800 focus:border-amber-400 rounded-lg px-2.5 py-1.5 text-[11px] text-zinc-200 placeholder-zinc-600 focus:outline-none"
                      />
                      <input
                        type="text"
                        value={act.notes || ''}
                        onChange={(e) => updateActField(act.id, 'notes', e.target.value)}
                        onBlur={() => void persistAdvancing(acts)}
                        placeholder="Advancing notes (shared cab, dietary, parking)..."
                        className="bg-black border border-zinc-800 focus:border-amber-400 rounded-lg px-2.5 py-1.5 text-[11px] text-zinc-200 placeholder-zinc-600 focus:outline-none"
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 bg-[#0d1017] border-t border-zinc-800/80 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <button
            type="button"
            onClick={handleCopySummary}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 text-[10px] font-black uppercase cursor-pointer whitespace-nowrap"
          >
            <Copy className="w-3.5 h-3.5 text-amber-400" />
            Copy Status Summary
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={async () => {
              setSaving(true);
              try {
                await persistAdvancing(acts);
                triggerNotification?.(`Advancing progress saved for ${eventName}.`);
                onClose();
              } finally {
                setSaving(false);
              }
            }}
            className="px-4 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-black text-[10px] font-black uppercase tracking-widest cursor-pointer whitespace-nowrap"
          >
            {saving ? 'Saving...' : 'Save Advancing'}
          </button>
        </div>
      </div>
    </div>
  );
}
