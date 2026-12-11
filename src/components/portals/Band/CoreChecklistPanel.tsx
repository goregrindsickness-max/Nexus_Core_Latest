import React, { useState, useMemo, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  Check,
  Plus,
  Trash2,
  Edit3,
  RotateCcw,
  Search,
  ListTodo,
  BookmarkPlus,
  AlertTriangle,
  ChevronUp,
  ChevronDown,
  Zap,
  FolderOpen,
  X,
  Eraser,
  Save,
  Calendar,
  Bell,
  BellOff,
  Send,
} from 'lucide-react';
import { ChecklistItem, BankItem, ChecklistPhase, Show } from '../../../types';
import {
  BandReadinessPreferences,
  READINESS_TIMING_OPTIONS,
  ReadinessTimingKey,
  clearAllWebReadinessTimers,
  computeUrgentReadinessBanner,
  formatTimeRemainingLabel,
  loadBandReadinessPrefs,
  requestReadinessNotificationPermission,
  saveBandReadinessPrefs,
  syncBandReadinessReminders,
  triggerTestReadinessAlert,
} from '../../../utils/showReadinessReminders';

export const CHECKLIST_PHASES: ChecklistPhase[] = [
  'GENERAL',
  'TRANSIT',
  'LOAD-IN',
  'SOUNDCHECK',
  'MERCH / SHOW',
  'LOAD-OUT',
];

export interface ShowTemplatePack {
  id: string;
  name: string;
  phase: ChecklistPhase;
  description: string;
  items: Array<{
    text: string;
    priority: 'HIGH' | 'MED' | 'LOW';
    phase: ChecklistPhase;
  }>;
}

export const SHOW_TEMPLATE_PACKS: ShowTemplatePack[] = [
  {
    id: 'van-load-departure',
    name: 'Van Load & Departure',
    phase: 'TRANSIT',
    description: 'Vehicle safety, trailer deadbolts, and departure readiness.',
    items: [
      { text: 'Verify tour vehicle fluids, tire pressure, and wipers', priority: 'HIGH', phase: 'TRANSIT' },
      { text: 'Secure trailer cargo with ratchet straps & verify double deadbolts', priority: 'HIGH', phase: 'TRANSIT' },
      { text: 'Confirm fuel card, registration, insurance, and spare keys', priority: 'MED', phase: 'TRANSIT' },
      { text: 'Pack starting cash box ($250 small bills) and backup cables', priority: 'HIGH', phase: 'TRANSIT' },
      { text: 'Confirm load-in ETA and parking coordinates with venue rep', priority: 'MED', phase: 'TRANSIT' },
    ],
  },
  {
    id: 'venue-load-in-backline',
    name: 'Venue Load-In & Backline',
    phase: 'LOAD-IN',
    description: 'Doors access, stage drops, hospitality, and guest list check.',
    items: [
      { text: 'Verify load-in entry, elevator/ramp access, and parking permit', priority: 'HIGH', phase: 'LOAD-IN' },
      { text: 'Confirm shore power amperage specs with house electrician', priority: 'HIGH', phase: 'LOAD-IN' },
      { text: 'Cross-check guest list additions with box office & security', priority: 'MED', phase: 'LOAD-IN' },
      { text: 'Verify green room hospitality rider supplies & clean towels', priority: 'LOW', phase: 'LOAD-IN' },
      { text: 'Stage backline cases cleanly out of support band lanes', priority: 'MED', phase: 'LOAD-IN' },
    ],
  },
  {
    id: 'stage-soundcheck-cue',
    name: 'Stage & Soundcheck Cue',
    phase: 'SOUNDCHECK',
    description: 'FOH input patch, IEM frequencies, setlists, and LD cues.',
    items: [
      { text: 'Hand updated Stage Plot & Input List to FOH engineer', priority: 'HIGH', phase: 'SOUNDCHECK' },
      { text: 'Sync wireless IEM monitor frequencies and scan RF interference', priority: 'HIGH', phase: 'SOUNDCHECK' },
      { text: 'Tape printed setlists (x5 copies) across stage wedge positions', priority: 'MED', phase: 'SOUNDCHECK' },
      { text: 'Confirm lighting director strobe cues and blackout markers', priority: 'LOW', phase: 'SOUNDCHECK' },
      { text: 'Check backup guitar vault tuning and fresh battery swap', priority: 'MED', phase: 'SOUNDCHECK' },
    ],
  },
  {
    id: 'merch-booth-setup',
    name: 'Merch Booth Setup',
    phase: 'MERCH / SHOW',
    description: 'Count-in stock, POS battery readiness, and tax signage.',
    items: [
      { text: 'Complete apparel, vinyl, and CD count-in with venue rep', priority: 'HIGH', phase: 'MERCH / SHOW' },
      { text: 'Charge Square POS reader, backup battery bank, and Wi-Fi tether', priority: 'HIGH', phase: 'MERCH / SHOW' },
      { text: 'Hang merch grid walls, size labels, and clear price cards', priority: 'MED', phase: 'MERCH / SHOW' },
      { text: 'Verify merch printer paper roll reserve and cash drawer float', priority: 'MED', phase: 'MERCH / SHOW' },
      { text: 'Confirm venue merch cut % and settlement contact before doors', priority: 'LOW', phase: 'MERCH / SHOW' },
    ],
  },
  {
    id: 'nightly-settlement-loadout',
    name: 'Nightly Settlement & Load-Out',
    phase: 'LOAD-OUT',
    description: 'Count-out, promoter payout, gear sweep, and trailer lockup.',
    items: [
      { text: 'Complete merch count-out and reconcile POS vs cash drawer', priority: 'HIGH', phase: 'LOAD-OUT' },
      { text: 'Collect promoter settlement payout and signed deal sheet', priority: 'HIGH', phase: 'LOAD-OUT' },
      { text: 'Sweep green room and stage wings for cables, pedals, and phones', priority: 'MED', phase: 'LOAD-OUT' },
      { text: 'Wipe down instruments and latch guitar/drum flight cases', priority: 'LOW', phase: 'LOAD-OUT' },
      { text: 'Verify trailer padlock & master deadbolts before roll-out', priority: 'HIGH', phase: 'LOAD-OUT' },
    ],
  },
];

export interface SavedChecklistSnapshot {
  id: string;
  name: string;
  created_at: string;
  items: Array<{
    text: string;
    priority: 'HIGH' | 'MED' | 'LOW';
    phase: ChecklistPhase;
  }>;
}

export function getSavedListsStorageKey(activeBandId?: string): string {
  const clean = String(activeBandId || '').trim();
  return clean
    ? `nexus_core_band_${clean}_checklist_saved_lists`
    : 'nexus_core_default_checklist_saved_lists';
}

export function normalizeChecklistPriority(p?: string): 'HIGH' | 'MED' | 'LOW' {
  if (p === 'HIGH' || p === 'LOW' || p === 'MED') return p;
  return 'MED';
}

export function normalizeChecklistPhase(phase?: string): ChecklistPhase {
  if (CHECKLIST_PHASES.includes(phase as ChecklistPhase)) {
    return phase as ChecklistPhase;
  }
  return 'GENERAL';
}

const VENUE_INTEL_RULES: Record<string, { name: string; intel: string[] }> = {
  'the echo': {
    name: 'The Echo',
    intel: ['Hard cut off at 11:30PM. Load-in through back alley.', 'Top-tier audio. Bring earplugs.'],
  },
  'chain reaction': {
    name: 'Chain Reaction',
    intel: ['Front door load-in only. Merch area moves high volume.', 'Connect with Jon before 5PM for street parking.'],
  },
  'bottom of the hill': {
    name: 'Bottom of the Hill',
    intel: ['Steep stairs for load-in. Request drink tickets early.'],
  },
  neumos: {
    name: 'Neumos',
    intel: ['Side ramp load-in. Merch stand has dedicated power strip.'],
  },
  'the subterranean club': {
    name: 'The Subterranean Club',
    intel: ['Basement merch spot gets warm. Check stage power grounding.'],
  },
  'saint vitus bar': {
    name: 'Saint Vitus Bar',
    intel: ['Main street load-in. Finalize settlement right after set.'],
  },
  'red rocks': {
    name: 'Red Rocks Amphitheatre',
    intel: ['Altitude differential: hydrate. Backstage tunnel is wide but steep.'],
  },
};

export function computeCrewRadarAlerts(shows: Show[] = [], activeBandId?: string) {
  const scopedShows = (shows || []).filter(
    (s) => !activeBandId || !s.band_id || String(s.band_id) === String(activeBandId)
  );
  const alerts: Array<{ showId: string; showName: string; date: string; intelText: string }> = [];

  scopedShows.forEach((show) => {
    const venueRaw = String(show.venue_name || show.show_name || '').toLowerCase();
    if (!venueRaw) return;
    const matchedKey = Object.keys(VENUE_INTEL_RULES).find((k) => venueRaw.includes(k));
    if (matchedKey) {
      const rule = VENUE_INTEL_RULES[matchedKey];
      rule.intel.forEach((intelText) => {
        alerts.push({
          showId: show.id,
          showName: show.venue_name || rule.name,
          date: show.date,
          intelText,
        });
      });
    }
    if (show.load_in_time || show.curfew_time) {
      const parts: string[] = [];
      if (show.load_in_time) parts.push(`Load-In ${show.load_in_time}`);
      if (show.curfew_time) parts.push(`Curfew ${show.curfew_time}`);
      if (show.parking_arrangements) parts.push(`Parking: ${show.parking_arrangements}`);
      if (parts.length > 0) {
        alerts.push({
          showId: show.id,
          showName: show.venue_name || show.city || 'Upcoming Stop',
          date: show.date,
          intelText: parts.join(' · '),
        });
      }
    }
  });

  return alerts;
}

export interface CoreChecklistPanelProps {
  activeItems: ChecklistItem[];
  setActiveItems: React.Dispatch<React.SetStateAction<ChecklistItem[]>>;
  bankItems: BankItem[];
  setBankItems: React.Dispatch<React.SetStateAction<BankItem[]>>;
  triggerNotification: (msg: string) => void;
  addLog: (msg: string) => void;
  activeBandId?: string;
  activeBandName?: string;
  shows?: Show[];
  embedded?: boolean;
  onBack?: () => void;
}

const PRIORITY_STYLES: Record<
  'HIGH' | 'MED' | 'LOW',
  {
    rail: string;
    badge: string;
    pillActive: string;
    pillIdle: string;
    accentHex: string;
  }
> = {
  HIGH: {
    rail: 'border-l-[3px] border-l-[#f43f5e]',
    badge: 'bg-rose-950/70 text-rose-300 border border-rose-500/40',
    pillActive: 'bg-rose-500/20 text-rose-300 border-rose-500/70 shadow-[0_0_12px_rgba(244,63,94,0.25)]',
    pillIdle: 'bg-black/50 text-zinc-400 border-zinc-800 hover:border-rose-500/40 hover:text-rose-300',
    accentHex: '#f43f5e',
  },
  MED: {
    rail: 'border-l-[3px] border-l-[#06b6d4]',
    badge: 'bg-cyan-950/70 text-cyan-300 border border-cyan-500/40',
    pillActive: 'bg-cyan-500/20 text-cyan-300 border-cyan-500/70 shadow-[0_0_12px_rgba(6,182,212,0.25)]',
    pillIdle: 'bg-black/50 text-zinc-400 border-zinc-800 hover:border-cyan-500/40 hover:text-cyan-300',
    accentHex: '#06b6d4',
  },
  LOW: {
    rail: 'border-l-[3px] border-l-[#a855f7]',
    badge: 'bg-purple-950/70 text-purple-300 border border-purple-500/40',
    pillActive: 'bg-purple-500/20 text-purple-300 border-purple-500/70 shadow-[0_0_12px_rgba(168,85,247,0.25)]',
    pillIdle: 'bg-black/50 text-zinc-400 border-zinc-800 hover:border-purple-500/40 hover:text-purple-300',
    accentHex: '#a855f7',
  },
};

export default function CoreChecklistPanel({
  activeItems,
  setActiveItems,
  bankItems,
  setBankItems,
  triggerNotification,
  addLog,
  activeBandId,
  activeBandName = 'Artist',
  shows = [],
  embedded = true,
}: CoreChecklistPanelProps) {
  const [selectedShowId, setSelectedShowId] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'completed'>('all');
  const [phaseFilter, setPhaseFilter] = useState<'ALL' | ChecklistPhase>('ALL');
  const [openDrawer, setOpenDrawer] = useState<'none' | 'templates' | 'saved_lists'>('none');

  // Composer states
  const [newItemText, setNewItemText] = useState('');
  const [newItemPriority, setNewItemPriority] = useState<'HIGH' | 'MED' | 'LOW'>('MED');
  const [newItemPhase, setNewItemPhase] = useState<ChecklistPhase>('GENERAL');

  // Inline row states
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [editingItemText, setEditingItemText] = useState('');
  const [editingItemPriority, setEditingItemPriority] = useState<'HIGH' | 'MED' | 'LOW'>('MED');
  const [editingItemPhase, setEditingItemPhase] = useState<ChecklistPhase>('GENERAL');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Crew intel radar collapsible
  const [isRadarIntelExpanded, setIsRadarIntelExpanded] = useState(false);

  // Per-band Show Readiness Reminder preferences & banner dismissal state
  const [readinessPrefs, setReadinessPrefs] = useState<BandReadinessPreferences>(() =>
    loadBandReadinessPrefs(activeBandId)
  );
  const [dismissedBannerShowIds, setDismissedBannerShowIds] = useState<Record<string, boolean>>({});
  const [isTestingAlert, setIsTestingAlert] = useState(false);

  // Saved Lists drawer state (strictly band-scoped)
  const [savedLists, setSavedLists] = useState<SavedChecklistSnapshot[]>(() => {
    try {
      const raw = localStorage.getItem(getSavedListsStorageKey(activeBandId));
      return raw ? JSON.parse(raw) : [];
    } catch (_) {
      return [];
    }
  });
  const [newSnapshotName, setNewSnapshotName] = useState('');
  const [confirmDeleteListId, setConfirmDeleteListId] = useState<string | null>(null);
  const [confirmDeleteBankId, setConfirmDeleteBankId] = useState<string | null>(null);
  const [bankSearch, setBankSearch] = useState('');
  const [newBankText, setNewBankText] = useState('');

  // Reset per-band view state & load band-scoped saved lists / reminder prefs when activeBandId changes
  useEffect(() => {
    setSelectedShowId('ALL');
    setEditingItemId(null);
    setConfirmDeleteId(null);
    setConfirmDeleteListId(null);
    setConfirmDeleteBankId(null);
    setDismissedBannerShowIds({});
    setReadinessPrefs(loadBandReadinessPrefs(activeBandId));
    try {
      const raw = localStorage.getItem(getSavedListsStorageKey(activeBandId));
      setSavedLists(raw ? JSON.parse(raw) : []);
    } catch (_) {
      setSavedLists([]);
    }
  }, [activeBandId]);

  // Persist band-scoped saved snapshots
  useEffect(() => {
    try {
      localStorage.setItem(getSavedListsStorageKey(activeBandId), JSON.stringify(savedLists));
    } catch (_) {}
  }, [savedLists, activeBandId]);

  // Persist band-scoped readiness reminder preferences
  useEffect(() => {
    saveBandReadinessPrefs(activeBandId, readinessPrefs);
  }, [readinessPrefs, activeBandId]);

  const scopedShows = useMemo(() => {
    return (shows || [])
      .filter((s) => !activeBandId || !s.band_id || String(s.band_id) === String(activeBandId))
      .slice()
      .sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));
  }, [shows, activeBandId]);

  const scopedBankItems = useMemo(() => {
    return (bankItems || []).filter(
      (b) => !activeBandId || !b.band_id || String(b.band_id) === String(activeBandId)
    );
  }, [bankItems, activeBandId]);

  const filteredBankItems = useMemo(() => {
    const q = bankSearch.trim().toLowerCase();
    if (!q) return scopedBankItems;
    return scopedBankItems.filter((item) => item.text.toLowerCase().includes(q));
  }, [scopedBankItems, bankSearch]);

  // Band + optional Show scoping
  const scopedItems = useMemo(() => {
    return (activeItems || []).filter((item) => {
      const matchesBand =
        !activeBandId || !item.band_id || String(item.band_id) === String(activeBandId);
      if (!matchesBand) return false;
      if (selectedShowId !== 'ALL') {
        return String(item.show_id || '') === String(selectedShowId);
      }
      return true;
    });
  }, [activeItems, activeBandId, selectedShowId]);

  // Telemetry metrics
  const totalCount = scopedItems.length;
  const completedCount = scopedItems.filter((i) => i.completed).length;
  const pendingCount = totalCount - completedCount;
  const progressPercent = totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0;
  const isStageReady = totalCount > 0 && completedCount === totalCount;
  const urgentPendingCount = scopedItems.filter(
    (i) => !i.completed && normalizeChecklistPriority(i.priority) === 'HIGH'
  ).length;

  // Phase counts for the phase filter strip
  const phaseCounts = useMemo(() => {
    const counts: Record<ChecklistPhase, number> = {
      GENERAL: 0,
      TRANSIT: 0,
      'LOAD-IN': 0,
      SOUNDCHECK: 0,
      'MERCH / SHOW': 0,
      'LOAD-OUT': 0,
    };
    scopedItems.forEach((item) => {
      const p = normalizeChecklistPhase(item.phase);
      counts[p] += 1;
    });
    return counts;
  }, [scopedItems]);

  // Preserves manual array order so Up/Down reordering is immediate and reliable
  const filteredItems = useMemo(() => {
    return scopedItems.filter((item) => {
      if (statusFilter === 'pending' && item.completed) return false;
      if (statusFilter === 'completed' && !item.completed) return false;
      if (phaseFilter !== 'ALL' && normalizeChecklistPhase(item.phase) !== phaseFilter) {
        return false;
      }
      return true;
    });
  }, [scopedItems, statusFilter, phaseFilter]);

  const radarAlerts = useMemo(
    () => computeCrewRadarAlerts(scopedShows, activeBandId),
    [scopedShows, activeBandId]
  );

  // Urgent in-app readiness fallback banner (< 48h until show & checklist < 100% cleared)
  const urgentReadinessBanner = useMemo(
    () =>
      computeUrgentReadinessBanner({
        shows: scopedShows,
        checklistItems: activeItems,
        activeBandId,
      }),
    [scopedShows, activeItems, activeBandId]
  );

  // Sync device/browser readiness reminders & auto-cancel upon hitting 100% STAGE READY
  useEffect(() => {
    void syncBandReadinessReminders({
      shows: scopedShows,
      checklistItems: activeItems,
      activeBandId,
      bandName: activeBandName,
      prefs: readinessPrefs,
    });
    return () => {
      clearAllWebReadinessTimers();
    };
  }, [scopedShows, activeItems, activeBandId, activeBandName, readinessPrefs]);

  const handleToggleReadinessAlerts = async () => {
    const nextEnabled = !readinessPrefs.enabled;
    setReadinessPrefs((prev) => ({ ...prev, enabled: nextEnabled }));
    if (nextEnabled) {
      const perm = await requestReadinessNotificationPermission();
      if (perm === 'granted') {
        triggerNotification(`Show Readiness Alerts enabled for ${activeBandName}.`);
        addLog(`[Checklist] Enabled Show Readiness Alerts for ${activeBandName}`);
      } else {
        triggerNotification(
          'Alerts enabled — device notifications unavailable, using in-app readiness banner fallback.'
        );
        addLog(`[Checklist] Show Readiness Alerts enabled (in-app fallback mode)`);
      }
    } else {
      triggerNotification(`Show Readiness Alerts paused for ${activeBandName}.`);
      addLog(`[Checklist] Paused Show Readiness Alerts for ${activeBandName}`);
    }
  };

  const handleToggleTimingPill = (timingKey: ReadinessTimingKey) => {
    setReadinessPrefs((prev) => {
      const exists = prev.timings.includes(timingKey);
      let nextTimings: ReadinessTimingKey[];
      if (exists) {
        nextTimings =
          prev.timings.length > 1
            ? prev.timings.filter((t) => t !== timingKey)
            : prev.timings;
      } else {
        nextTimings = [...prev.timings, timingKey];
      }
      return {
        ...prev,
        enabled: true,
        timings: nextTimings,
      };
    });
  };

  const handleTestReadinessAlert = async () => {
    if (isTestingAlert) return;
    setIsTestingAlert(true);
    try {
      const result = await triggerTestReadinessAlert({
        shows: scopedShows,
        checklistItems: activeItems,
        activeBandId,
        bandName: activeBandName,
      });
      triggerNotification(`${result.title} — ${result.body}`);
      addLog(`[Checklist] Previewed Show Readiness Alert via ${result.deliveredVia}`);
    } finally {
      setIsTestingAlert(false);
    }
  };

  const matchesCurrentScope = (item: ChecklistItem) => {
    const matchesBand =
      !activeBandId || !item.band_id || String(item.band_id) === String(activeBandId);
    if (!matchesBand) return false;
    if (selectedShowId !== 'ALL') {
      return String(item.show_id || '') === String(selectedShowId);
    }
    return true;
  };

  // Add new task
  const handleAddNewTask = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const trimmed = newItemText.trim();
    if (!trimmed) {
      triggerNotification('Enter a day-of-show task description.');
      return;
    }
    const newItem: ChecklistItem = {
      id: `chk_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      text: trimmed,
      completed: false,
      created_at: new Date().toISOString(),
      priority: newItemPriority,
      phase: newItemPhase,
      ...(activeBandId ? { band_id: activeBandId } : {}),
      ...(selectedShowId !== 'ALL' ? { show_id: selectedShowId } : {}),
    };
    setActiveItems((prev) => [...prev, newItem]);
    setNewItemText('');
    addLog(`[Checklist] Added ${newItemPriority}/${newItemPhase} task: "${trimmed}"`);
  };

  // Toggle completed
  const handleToggleTask = (id: string) => {
    setActiveItems((prev) =>
      prev.map((item) => {
        if (item.id === id) {
          const next = !item.completed;
          addLog(`[Checklist] "${item.text}" -> ${next ? 'CLEARED' : 'PENDING'}`);
          return { ...item, completed: next };
        }
        return item;
      })
    );
  };

  // Bulk Reset Checks (unchecks all scoped tasks without deleting)
  const handleResetChecks = () => {
    setActiveItems((prev) =>
      prev.map((item) => (matchesCurrentScope(item) ? { ...item, completed: false } : item))
    );
    addLog(`[Checklist] Reset all checks for ${activeBandName}`);
    triggerNotification('All checklist checks reset for next show.');
  };

  // Bulk Clear Done (removes completed tasks in current scope)
  const handleClearDone = () => {
    if (completedCount === 0) return;
    setActiveItems((prev) =>
      prev.filter((item) => !(matchesCurrentScope(item) && item.completed))
    );
    addLog(`[Checklist] Cleared ${completedCount} completed task(s)`);
    triggerNotification(`Cleared ${completedCount} completed task(s).`);
  };

  // Manual Up/Down reordering within visible filteredItems -> maps back to indices in activeItems
  const handleMoveItem = (itemId: string, direction: 'up' | 'down') => {
    const visibleIdx = filteredItems.findIndex((item) => item.id === itemId);
    if (visibleIdx === -1) return;
    const neighborVisibleIdx = direction === 'up' ? visibleIdx - 1 : visibleIdx + 1;
    if (neighborVisibleIdx < 0 || neighborVisibleIdx >= filteredItems.length) return;

    const neighborId = filteredItems[neighborVisibleIdx].id;
    setActiveItems((prev) => {
      const idxA = prev.findIndex((i) => i.id === itemId);
      const idxB = prev.findIndex((i) => i.id === neighborId);
      if (idxA === -1 || idxB === -1) return prev;
      const copy = [...prev];
      const temp = copy[idxA];
      copy[idxA] = copy[idxB];
      copy[idxB] = temp;
      return copy;
    });
  };

  // Inline edit
  const startEditingItem = (item: ChecklistItem) => {
    setEditingItemId(item.id);
    setEditingItemText(item.text);
    setEditingItemPriority(normalizeChecklistPriority(item.priority));
    setEditingItemPhase(normalizeChecklistPhase(item.phase));
    setConfirmDeleteId(null);
  };

  const handleSaveEdit = (id: string) => {
    const trimmed = editingItemText.trim();
    if (!trimmed) {
      triggerNotification('Task description cannot be empty.');
      return;
    }
    setActiveItems((prev) =>
      prev.map((item) =>
        item.id === id
          ? {
              ...item,
              text: trimmed,
              priority: editingItemPriority,
              phase: editingItemPhase,
            }
          : item
      )
    );
    setEditingItemId(null);
    setEditingItemText('');
  };

  // 2-tap delete
  const handleDeleteTap = (item: ChecklistItem) => {
    if (confirmDeleteId === item.id) {
      setActiveItems((prev) => prev.filter((i) => i.id !== item.id));
      setConfirmDeleteId(null);
      addLog(`[Checklist] Deleted task: "${item.text}"`);
    } else {
      setConfirmDeleteId(item.id);
    }
  };

  // Save single task to reusable template bank
  const handleSaveToBank = (item: ChecklistItem) => {
    const trimmed = item.text.trim();
    if (scopedBankItems.some((b) => b.text.toLowerCase() === trimmed.toLowerCase())) {
      triggerNotification('Task is already in your Saved Lists bank.');
      return;
    }
    const nextBankItem: BankItem = {
      id: `bank_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      text: trimmed,
      priority: normalizeChecklistPriority(item.priority),
      phase: normalizeChecklistPhase(item.phase),
      ...(activeBandId ? { band_id: activeBandId } : {}),
    };
    setBankItems((prev) => [...prev, nextBankItem]);
    triggerNotification('Saved to reusable task bank.');
  };

  // Apply template pack or saved snapshot (+ Append or Replace)
  const applyTaskBatch = (
    tasks: Array<{ text: string; priority?: 'HIGH' | 'MED' | 'LOW'; phase?: ChecklistPhase }>,
    mode: 'append' | 'replace',
    sourceLabel: string
  ) => {
    const now = Date.now();
    const mappedNew: ChecklistItem[] = tasks.map((t, idx) => ({
      id: `tpl_${now}_${idx}_${Math.random().toString(36).slice(2, 5)}`,
      text: t.text,
      completed: false,
      created_at: new Date().toISOString(),
      priority: normalizeChecklistPriority(t.priority),
      phase: normalizeChecklistPhase(t.phase),
      ...(activeBandId ? { band_id: activeBandId } : {}),
      ...(selectedShowId !== 'ALL' ? { show_id: selectedShowId } : {}),
    }));

    if (mode === 'replace') {
      setActiveItems((prev) => {
        const untouchedOtherScopes = prev.filter((item) => !matchesCurrentScope(item));
        return [...untouchedOtherScopes, ...mappedNew];
      });
      triggerNotification(`Replaced checklist with "${sourceLabel}" (${mappedNew.length} tasks).`);
      addLog(`[Checklist] Replaced checklist with template "${sourceLabel}"`);
      return;
    }

    // Append mode (skip exact duplicates in current scope)
    const existingLower = new Set(scopedItems.map((i) => i.text.trim().toLowerCase()));
    const toAppend = mappedNew.filter((n) => !existingLower.has(n.text.trim().toLowerCase()));
    if (toAppend.length === 0) {
      triggerNotification(`All tasks from "${sourceLabel}" are already in this checklist.`);
      return;
    }
    setActiveItems((prev) => [...prev, ...toAppend]);
    triggerNotification(`Appended ${toAppend.length} task(s) from "${sourceLabel}".`);
    addLog(`[Checklist] Appended ${toAppend.length} task(s) from "${sourceLabel}"`);
  };

  // Save current scoped items as a named snapshot
  const handleSaveSnapshot = (e: React.FormEvent) => {
    e.preventDefault();
    const name = newSnapshotName.trim();
    if (!name) {
      triggerNotification('Enter a name for this saved checklist.');
      return;
    }
    if (scopedItems.length === 0) {
      triggerNotification('Add at least one task before saving a list.');
      return;
    }
    const snapshot: SavedChecklistSnapshot = {
      id: `snap_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      name,
      created_at: new Date().toISOString(),
      items: scopedItems.map((item) => ({
        text: item.text,
        priority: normalizeChecklistPriority(item.priority),
        phase: normalizeChecklistPhase(item.phase),
      })),
    };
    setSavedLists((prev) => [snapshot, ...prev]);
    setNewSnapshotName('');
    triggerNotification(`Saved checklist "${name}".`);
  };

  // Add direct to bank
  const handleAddDirectToBank = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newBankText.trim();
    if (!trimmed) return;
    if (scopedBankItems.some((b) => b.text.toLowerCase() === trimmed.toLowerCase())) {
      triggerNotification('Already exists in Saved Tasks.');
      return;
    }
    setBankItems((prev) => [
      ...prev,
      {
        id: `bank_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
        text: trimmed,
        priority: newItemPriority,
        phase: newItemPhase,
        ...(activeBandId ? { band_id: activeBandId } : {}),
      },
    ]);
    setNewBankText('');
  };

  const getShowLabel = (showId?: string) => {
    if (!showId) return null;
    const match = scopedShows.find((s) => String(s.id) === String(showId));
    if (!match) return null;
    return match.venue_name || match.city || match.date;
  };

  return (
    <div
      className={`${
        embedded ? 'rounded-2xl p-3 sm:p-4' : 'min-h-screen p-3 sm:p-6'
      } bg-[#06070a] text-white font-sans relative overflow-hidden`}
    >
      {/* Subtle obsidian cyberpunk ambient lighting */}
      <div className="absolute -top-16 -left-16 w-72 h-72 bg-purple-600/12 rounded-full blur-[120px] pointer-events-none" />
      <div className="absolute -bottom-16 -right-16 w-72 h-72 bg-emerald-500/8 rounded-full blur-[130px] pointer-events-none" />

      <div className="max-w-4xl mx-auto space-y-3 relative z-10">
        {/* IN-APP READINESS FALLBACK BANNER (< 48h & < 100% cleared) */}
        <AnimatePresence>
          {urgentReadinessBanner && !dismissedBannerShowIds[urgentReadinessBanner.show.id] && (
            <motion.div
              initial={{ opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              className="bg-gradient-to-r from-amber-950/60 via-[#140e1f] to-purple-950/55 border border-amber-500/45 rounded-2xl px-3.5 py-2.5 flex items-start sm:items-center justify-between gap-3 shadow-[0_0_20px_rgba(245,158,11,0.14)]"
            >
              <div className="flex items-start sm:items-center gap-2.5 min-w-0">
                <div className="w-7 h-7 rounded-lg bg-amber-500/15 border border-amber-400/40 flex items-center justify-center shrink-0 mt-0.5 sm:mt-0">
                  <Bell className="w-3.5 h-3.5 text-amber-300" />
                </div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <span className="text-xs font-mono font-black uppercase tracking-wide text-amber-300">
                      Show Readiness Alert
                    </span>
                    <span className="text-xs font-bold text-white truncate">
                      {urgentReadinessBanner.show.venue_name || urgentReadinessBanner.locationLabel}
                    </span>
                    <span className="text-[11px] font-mono font-bold text-purple-200 bg-purple-500/20 border border-purple-400/40 px-1.5 py-0.5 rounded tabular-nums">
                      {formatTimeRemainingLabel(urgentReadinessBanner.msUntilShow)}
                    </span>
                  </div>
                  <p className="text-[11px] text-zinc-300 mt-0.5 tabular-nums">
                    {urgentReadinessBanner.totalTasks === 0
                      ? 'No Core Checklist tasks added yet before load-in.'
                      : `${urgentReadinessBanner.uncheckedTasks} unchecked ${
                          urgentReadinessBanner.uncheckedTasks === 1 ? 'task' : 'tasks'
                        } left before load-in (${urgentReadinessBanner.completionPct}% cleared).`}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() =>
                  setDismissedBannerShowIds((prev) => ({
                    ...prev,
                    [urgentReadinessBanner.show.id]: true,
                  }))
                }
                aria-label="Dismiss readiness alert"
                className="p-1.5 rounded-lg bg-black/40 hover:bg-black/70 border border-amber-500/30 text-amber-200/80 hover:text-white transition cursor-pointer shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </motion.div>
          )}
        </AnimatePresence>

        {/* CREW INTEL RADAR (strictly derived from real band shows) */}
        {radarAlerts.length > 0 && (
          <div className="w-full">
            <button
              type="button"
              onClick={() => setIsRadarIntelExpanded((prev) => !prev)}
              className={`w-full flex items-center justify-between px-3.5 py-2 rounded-xl border transition-all text-xs font-mono cursor-pointer ${
                isRadarIntelExpanded
                  ? 'bg-amber-950/40 border-amber-500/50 text-amber-300'
                  : 'bg-amber-950/20 hover:bg-amber-950/30 border-amber-600/30 text-amber-400 hover:border-amber-500/50'
              }`}
            >
              <div className="flex items-center gap-2 truncate">
                <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                <span className="font-bold tracking-wider uppercase text-[11px]">Crew Intel Radar:</span>
                <span className="text-zinc-300 truncate text-[11px]">
                  {radarAlerts.length} Show Logistics Note{radarAlerts.length === 1 ? '' : 's'}
                </span>
              </div>
              <span className="text-[10px] bg-amber-500/20 text-amber-300 px-2 py-0.5 rounded border border-amber-500/30 shrink-0">
                {isRadarIntelExpanded ? 'Hide ▲' : 'View ▼'}
              </span>
            </button>

            <AnimatePresence>
              {isRadarIntelExpanded && (
                <motion.div
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: 'auto', opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  className="overflow-hidden mt-2"
                >
                  <div className="bg-[#0e0b05] border border-amber-500/30 rounded-xl p-3 space-y-2 max-h-52 overflow-y-auto">
                    {radarAlerts.map((alert, index) => (
                      <div
                        key={`radar-alert-${alert.showId}-${index}`}
                        className="bg-black/60 border border-amber-500/20 rounded-lg p-2.5 text-xs text-zinc-300"
                      >
                        <div className="flex items-center justify-between mb-1 gap-2">
                          <span className="font-bold text-amber-300 text-[11px] truncate">
                            {alert.showName}
                          </span>
                          <span className="text-[10px] font-mono text-zinc-500 shrink-0 tabular-nums">
                            {alert.date}
                          </span>
                        </div>
                        <p className="text-zinc-300 text-[11px] leading-relaxed">{alert.intelText}</p>
                      </div>
                    ))}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        )}

        {/* 1. CYBERPUNK READINESS HUD & STAGE READY TELEMETRY */}
        <div
          className={`bg-[#0b0d14] border rounded-2xl p-3.5 sm:p-4 transition-all duration-300 space-y-3 ${
            isStageReady
              ? 'border-emerald-500/50 shadow-[0_0_26px_rgba(16,185,129,0.2)]'
              : 'border-purple-500/25 shadow-[0_0_24px_rgba(168,85,247,0.08)]'
          }`}
        >
          {/* Top Telemetry Row */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-mono font-bold tracking-widest uppercase text-zinc-400">
                Readiness
              </span>
              <span
                className={`text-xs sm:text-sm font-mono font-black tabular-nums tracking-tight ${
                  isStageReady ? 'text-emerald-400' : 'text-white'
                }`}
              >
                {completedCount} / {totalCount} CLEARED · {progressPercent}%
              </span>

              {isStageReady && (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-[11px] font-mono font-black uppercase tracking-wider bg-emerald-500/15 text-emerald-300 border border-emerald-400/50 shadow-[0_0_14px_rgba(16,185,129,0.4)]">
                  ⚡ STAGE READY
                </span>
              )}

              {!isStageReady && urgentPendingCount > 0 && (
                <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[10px] font-mono font-bold uppercase bg-rose-950/60 border border-rose-500/40 text-rose-300 tabular-nums">
                  <span className="w-1.5 h-1.5 rounded-full bg-rose-500 animate-pulse" />
                  {urgentPendingCount} High Priority
                </span>
              )}
            </div>

            {/* Bulk Controls & Optional Show Scope */}
            <div className="flex flex-wrap items-center gap-1.5">
              {scopedShows.length > 0 && (
                <div className="relative flex items-center">
                  <Calendar className="w-3 h-3 text-cyan-400 absolute left-2 pointer-events-none" />
                  <select
                    aria-label="Checklist Show Scope"
                    value={selectedShowId}
                    onChange={(e) => setSelectedShowId(e.target.value)}
                    className="bg-black/70 border border-zinc-800 hover:border-cyan-500/40 text-zinc-200 text-[11px] font-mono pl-6 pr-2 py-1 rounded-lg focus:outline-none focus:border-cyan-500 cursor-pointer max-w-[170px]"
                  >
                    <option value="ALL">All {activeBandName} Tasks</option>
                    {scopedShows.map((show) => (
                      <option key={show.id} value={show.id}>
                        {show.date} · {show.venue_name || show.city || 'Show'}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {totalCount > 0 && (
                <>
                  <button
                    type="button"
                    onClick={handleResetChecks}
                    className="px-2.5 py-1 rounded-lg bg-zinc-900/90 hover:bg-zinc-800 border border-zinc-700/80 text-zinc-300 hover:text-cyan-300 text-[11px] font-mono font-bold transition flex items-center gap-1 cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" />
                    Reset Checks
                  </button>
                  <button
                    type="button"
                    onClick={handleClearDone}
                    disabled={completedCount === 0}
                    className={`px-2.5 py-1 rounded-lg border text-[11px] font-mono font-bold transition flex items-center gap-1 ${
                      completedCount > 0
                        ? 'bg-rose-950/40 hover:bg-rose-900/50 border-rose-500/40 text-rose-300 cursor-pointer'
                        : 'bg-zinc-950/50 border-zinc-800/60 text-zinc-600 cursor-not-allowed'
                    }`}
                  >
                    <Eraser className="w-3 h-3" />
                    Clear Done
                  </button>
                </>
              )}
            </div>
          </div>

          {/* Segmented Glowing Neon Progress Bar */}
          <div className="relative w-full h-3 bg-black/90 rounded-full border border-zinc-800/90 overflow-hidden shadow-inner">
            <motion.div
              className={`h-full bg-gradient-to-r from-purple-500 via-cyan-400 to-emerald-400 ${
                isStageReady
                  ? 'shadow-[0_0_16px_rgba(16,185,129,0.8)]'
                  : 'shadow-[0_0_12px_rgba(6,182,212,0.55)]'
              }`}
              initial={{ width: 0 }}
              animate={{ width: `${progressPercent}%` }}
              transition={{ duration: 0.35, ease: 'easeOut' }}
            />
            {/* Segmented tick overlay */}
            <div className="absolute inset-0 grid grid-cols-10 pointer-events-none">
              {Array.from({ length: 10 }).map((_, idx) => (
                <div
                  key={idx}
                  className={idx < 9 ? 'border-r border-[#06070a]/80 h-full' : 'h-full'}
                />
              ))}
            </div>
          </div>

          {/* Compact Show Readiness Alerts Control Bar (per-band opt-in) */}
          <div className="bg-black/55 border border-purple-500/20 rounded-xl px-3 py-2 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void handleToggleReadinessAlerts()}
                aria-pressed={readinessPrefs.enabled}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-mono font-bold transition flex items-center gap-1.5 cursor-pointer border ${
                  readinessPrefs.enabled
                    ? 'bg-purple-500/20 border-purple-400/60 text-purple-200 shadow-[0_0_12px_rgba(168,85,247,0.22)]'
                    : 'bg-zinc-900/90 hover:bg-zinc-800 border-zinc-800 text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {readinessPrefs.enabled ? (
                  <Bell className="w-3.5 h-3.5 text-emerald-400" />
                ) : (
                  <BellOff className="w-3.5 h-3.5 text-zinc-500" />
                )}
                <span>Show Readiness Alerts</span>
                <span
                  className={`text-[9px] px-1.5 py-0.5 rounded uppercase ${
                    readinessPrefs.enabled
                      ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/40'
                      : 'bg-zinc-800 text-zinc-400'
                  }`}
                >
                  {readinessPrefs.enabled ? 'ON' : 'OFF'}
                </span>
              </button>

              <div className="flex flex-wrap items-center gap-1">
                {READINESS_TIMING_OPTIONS.map((opt) => {
                  const isSelected = readinessPrefs.timings.includes(opt.key);
                  return (
                    <button
                      key={opt.key}
                      type="button"
                      onClick={() => handleToggleTimingPill(opt.key)}
                      aria-pressed={isSelected}
                      className={`px-2 py-1 rounded-lg text-[10px] font-mono font-bold transition cursor-pointer border ${
                        isSelected && readinessPrefs.enabled
                          ? 'bg-cyan-500/20 border-cyan-400/60 text-cyan-200 shadow-[0_0_10px_rgba(6,182,212,0.2)]'
                          : isSelected
                          ? 'bg-zinc-800/80 border-zinc-700 text-zinc-300'
                          : 'bg-black/50 border-zinc-800/80 text-zinc-500 hover:text-zinc-300 hover:border-zinc-700'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <button
              type="button"
              onClick={() => void handleTestReadinessAlert()}
              disabled={isTestingAlert}
              className="px-2.5 py-1 rounded-lg bg-cyan-950/50 hover:bg-cyan-900/60 border border-cyan-500/40 text-cyan-200 text-[11px] font-mono font-bold transition flex items-center gap-1.5 cursor-pointer shrink-0"
            >
              <Send className="w-3 h-3" />
              <span>Test Alert</span>
            </button>
          </div>

          {/* Filter Pills & Labeled Drawer Triggers */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
            <div className="flex items-center gap-1 bg-black/70 border border-zinc-800/90 p-1 rounded-xl">
              <button
                type="button"
                onClick={() => setStatusFilter('all')}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-mono font-bold uppercase transition flex items-center gap-1.5 cursor-pointer ${
                  statusFilter === 'all'
                    ? 'bg-purple-500/20 text-purple-200 border border-purple-500/50'
                    : 'text-zinc-400 hover:text-white border border-transparent'
                }`}
              >
                ALL
                <span className="text-[10px] tabular-nums opacity-80">{totalCount}</span>
              </button>
              <button
                type="button"
                onClick={() => setStatusFilter('pending')}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-mono font-bold uppercase transition flex items-center gap-1.5 cursor-pointer ${
                  statusFilter === 'pending'
                    ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-500/50'
                    : 'text-zinc-400 hover:text-white border border-transparent'
                }`}
              >
                PENDING
                <span className="text-[10px] tabular-nums opacity-80">{pendingCount}</span>
              </button>
              <button
                type="button"
                onClick={() => setStatusFilter('completed')}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-mono font-bold uppercase transition flex items-center gap-1.5 cursor-pointer ${
                  statusFilter === 'completed'
                    ? 'bg-emerald-500/20 text-emerald-200 border border-emerald-500/50'
                    : 'text-zinc-400 hover:text-white border border-transparent'
                }`}
              >
                DONE
                <span className="text-[10px] tabular-nums opacity-80">{completedCount}</span>
              </button>
            </div>

            {/* Labeled Drawer Triggers */}
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  setOpenDrawer((prev) => (prev === 'saved_lists' ? 'none' : 'saved_lists'))
                }
                className={`px-3 py-1.5 rounded-xl text-xs font-mono font-bold transition flex items-center gap-1.5 cursor-pointer border ${
                  openDrawer === 'saved_lists'
                    ? 'bg-purple-500/25 border-purple-400 text-purple-200 shadow-[0_0_12px_rgba(168,85,247,0.3)]'
                    : 'bg-zinc-900/90 hover:bg-zinc-800 border-purple-500/35 text-zinc-200 hover:text-purple-200'
                }`}
              >
                <FolderOpen className="w-3.5 h-3.5 text-purple-400" />
                <span>Saved Lists</span>
                <span className="text-[10px] text-purple-300/80 tabular-nums">
                  ({savedLists.length + scopedBankItems.length})
                </span>
              </button>

              <button
                type="button"
                onClick={() =>
                  setOpenDrawer((prev) => (prev === 'templates' ? 'none' : 'templates'))
                }
                className={`px-3 py-1.5 rounded-xl text-xs font-mono font-bold transition flex items-center gap-1.5 cursor-pointer border ${
                  openDrawer === 'templates'
                    ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200 shadow-[0_0_12px_rgba(16,185,129,0.3)]'
                    : 'bg-purple-950/35 hover:bg-purple-900/45 border-purple-500/45 text-purple-200'
                }`}
              >
                <span>⚡ Show Templates ({SHOW_TEMPLATE_PACKS.length})</span>
              </button>
            </div>
          </div>

          {/* Horizontal Show-Phase Filter Strip */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
            <button
              type="button"
              onClick={() => setPhaseFilter('ALL')}
              className={`px-2.5 py-1 rounded-lg text-[10px] font-mono font-bold uppercase whitespace-nowrap transition cursor-pointer border shrink-0 ${
                phaseFilter === 'ALL'
                  ? 'bg-zinc-800 text-white border-zinc-600'
                  : 'bg-black/40 text-zinc-400 border-zinc-800/80 hover:text-zinc-200'
              }`}
            >
              ALL PHASES
            </button>
            {CHECKLIST_PHASES.map((phase) => {
              const isActive = phaseFilter === phase;
              const count = phaseCounts[phase];
              return (
                <button
                  key={phase}
                  type="button"
                  onClick={() => setPhaseFilter(phase)}
                  className={`px-2.5 py-1 rounded-lg text-[10px] font-mono font-bold uppercase whitespace-nowrap transition cursor-pointer border shrink-0 flex items-center gap-1 ${
                    isActive
                      ? 'bg-cyan-500/20 text-cyan-200 border-cyan-400/60 shadow-[0_0_10px_rgba(6,182,212,0.2)]'
                      : 'bg-black/40 text-zinc-400 border-zinc-800/80 hover:text-zinc-200 hover:border-zinc-700'
                  }`}
                >
                  <span>{phase}</span>
                  {count > 0 && (
                    <span className="text-[9px] text-zinc-400 tabular-nums">({count})</span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* 2. INLINE PURPLE-BORDERED DRAWERS (SHOW TEMPLATES & SAVED LISTS) */}
        <AnimatePresence>
          {openDrawer === 'templates' && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              className="overflow-hidden"
            >
              <div className="bg-[#08090f] border border-purple-500/40 rounded-2xl p-3.5 sm:p-4 space-y-3 shadow-[0_0_24px_rgba(168,85,247,0.12)]">
                <div className="flex items-center justify-between gap-2 border-b border-purple-500/20 pb-2.5">
                  <div>
                    <h4 className="text-xs font-mono font-black uppercase tracking-widest text-purple-300 flex items-center gap-1.5">
                      <Zap className="w-3.5 h-3.5 text-emerald-400" />
                      Show Template Packs (5)
                    </h4>
                    <p className="text-[11px] text-zinc-400 mt-0.5">
                      Append tasks to your current list or replace the scoped checklist in one tap.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setOpenDrawer('none')}
                    className="p-1.5 rounded-lg bg-zinc-900 border border-zinc-800 text-zinc-400 hover:text-white cursor-pointer"
                    aria-label="Close templates drawer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                  {SHOW_TEMPLATE_PACKS.map((pack) => (
                    <div
                      key={pack.id}
                      className="bg-[#0c0d14] border border-zinc-800 hover:border-purple-500/40 rounded-xl p-3 flex flex-col justify-between gap-2.5 transition"
                    >
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold text-white">{pack.name}</span>
                          <span className="text-[10px] font-mono font-bold uppercase px-1.5 py-0.5 rounded bg-purple-950/60 text-purple-300 border border-purple-500/30 shrink-0">
                            {pack.phase}
                          </span>
                        </div>
                        <p className="text-[11px] text-zinc-400 leading-snug">{pack.description}</p>
                        <ul className="space-y-1 pt-1">
                          {pack.items.slice(0, 3).map((t, i) => (
                            <li
                              key={i}
                              className="text-[11px] text-zinc-300/90 flex items-start gap-1.5 leading-tight"
                            >
                              <span className="text-cyan-400 mt-0.5">•</span>
                              <span className="line-clamp-1">{t.text}</span>
                            </li>
                          ))}
                          {pack.items.length > 3 && (
                            <li className="text-[10px] font-mono text-zinc-500">
                              +{pack.items.length - 3} more tasks
                            </li>
                          )}
                        </ul>
                      </div>

                      <div className="flex items-center gap-2 pt-1 border-t border-zinc-800/70">
                        <button
                          type="button"
                          onClick={() => applyTaskBatch(pack.items, 'append', pack.name)}
                          className="flex-1 py-1.5 px-2.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/45 text-emerald-300 text-[11px] font-mono font-bold transition cursor-pointer"
                        >
                          + Append
                        </button>
                        <button
                          type="button"
                          onClick={() => applyTaskBatch(pack.items, 'replace', pack.name)}
                          className="flex-1 py-1.5 px-2.5 rounded-lg bg-purple-500/15 hover:bg-purple-500/25 border border-purple-500/45 text-purple-200 text-[11px] font-mono font-bold transition cursor-pointer"
                        >
                          Replace
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </motion.div>
          )}

          {openDrawer === 'saved_lists' && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              className="overflow-hidden"
            >
              <div className="bg-[#08090f] border border-purple-500/40 rounded-2xl p-3.5 sm:p-4 space-y-4 shadow-[0_0_24px_rgba(168,85,247,0.12)]">
                <div className="flex items-center justify-between gap-2 border-b border-purple-500/20 pb-2.5">
                  <div>
                    <h4 className="text-xs font-mono font-black uppercase tracking-widest text-purple-300 flex items-center gap-1.5">
                      <FolderOpen className="w-3.5 h-3.5 text-purple-400" />
                      Saved Lists & Task Bank ({activeBandName})
                    </h4>
                    <p className="text-[11px] text-zinc-400 mt-0.5">
                      Snapshot full checklists or reuse saved individual tasks strictly for this band.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setOpenDrawer('none')}
                    className="p-1.5 rounded-lg bg-zinc-900 border border-zinc-800 text-zinc-400 hover:text-white cursor-pointer"
                    aria-label="Close saved lists drawer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {/* Snapshot Current Checklist */}
                <div className="space-y-2.5">
                  <form onSubmit={handleSaveSnapshot} className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="text"
                      value={newSnapshotName}
                      onChange={(e) => setNewSnapshotName(e.target.value)}
                      placeholder={`Save current ${scopedItems.length} task(s) as named list...`}
                      className="flex-1 bg-black/80 border border-zinc-800 focus:border-purple-500 rounded-xl px-3 py-2 text-xs text-white placeholder:text-zinc-500 focus:outline-none"
                    />
                    <button
                      type="submit"
                      className="px-3.5 py-2 rounded-xl bg-purple-600 hover:bg-purple-500 text-white text-xs font-mono font-bold transition cursor-pointer shrink-0 flex items-center justify-center gap-1.5"
                    >
                      <Save className="w-3.5 h-3.5" />
                      Save List
                    </button>
                  </form>

                  {savedLists.length > 0 && (
                    <div className="space-y-2">
                      {savedLists.map((snap) => (
                        <div
                          key={snap.id}
                          className="bg-[#0c0d14] border border-zinc-800 rounded-xl p-2.5 flex flex-wrap items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-white truncate">{snap.name}</p>
                            <p className="text-[10px] font-mono text-zinc-400 tabular-nums">
                              {snap.items.length} task{snap.items.length === 1 ? '' : 's'}
                            </p>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => applyTaskBatch(snap.items, 'append', snap.name)}
                              className="px-2.5 py-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-emerald-300 text-[11px] font-mono font-bold cursor-pointer"
                            >
                              + Append
                            </button>
                            <button
                              type="button"
                              onClick={() => applyTaskBatch(snap.items, 'replace', snap.name)}
                              className="px-2.5 py-1 rounded-lg bg-purple-500/15 hover:bg-purple-500/25 border border-purple-500/40 text-purple-200 text-[11px] font-mono font-bold cursor-pointer"
                            >
                              Replace
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                if (confirmDeleteListId === snap.id) {
                                  setSavedLists((prev) => prev.filter((l) => l.id !== snap.id));
                                  setConfirmDeleteListId(null);
                                } else {
                                  setConfirmDeleteListId(snap.id);
                                }
                              }}
                              className={`px-2 py-1 rounded-lg border text-[11px] font-mono font-bold transition cursor-pointer flex items-center gap-1 ${
                                confirmDeleteListId === snap.id
                                  ? 'bg-rose-600 text-white border-rose-500'
                                  : 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-rose-400'
                              }`}
                            >
                              <Trash2 className="w-3 h-3" />
                              {confirmDeleteListId === snap.id && <span>Confirm</span>}
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Individual Saved Task Templates */}
                <div className="space-y-2 border-t border-zinc-800/80 pt-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] font-mono font-bold uppercase tracking-wider text-cyan-300">
                      Reusable Saved Tasks ({scopedBankItems.length})
                    </span>
                    <div className="relative w-full sm:w-52">
                      <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 top-2" />
                      <input
                        type="text"
                        value={bankSearch}
                        onChange={(e) => setBankSearch(e.target.value)}
                        placeholder="Search saved tasks..."
                        className="w-full bg-black/80 border border-zinc-800 rounded-lg pl-8 pr-2.5 py-1.5 text-[11px] text-white placeholder:text-zinc-500 focus:outline-none focus:border-cyan-500"
                      />
                    </div>
                  </div>

                  <form onSubmit={handleAddDirectToBank} className="flex gap-2">
                    <input
                      type="text"
                      value={newBankText}
                      onChange={(e) => setNewBankText(e.target.value)}
                      placeholder="Add new reusable task to bank..."
                      className="flex-1 bg-black/80 border border-zinc-800 focus:border-cyan-500 rounded-xl px-3 py-1.5 text-xs text-white placeholder:text-zinc-500 focus:outline-none"
                    />
                    <button
                      type="submit"
                      className="px-3 py-1.5 rounded-xl bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-500/40 text-cyan-200 text-xs font-mono font-bold cursor-pointer shrink-0"
                    >
                      + Save Task
                    </button>
                  </form>

                  <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
                    {filteredBankItems.length === 0 ? (
                      <p className="text-center py-4 text-[11px] font-mono text-zinc-500">
                        No saved tasks match your filter.
                      </p>
                    ) : (
                      filteredBankItems.map((bankItem) => (
                        <div
                          key={bankItem.id}
                          className="flex items-center justify-between gap-2 p-2 rounded-xl bg-[#0c0d14] border border-zinc-800/90"
                        >
                          <div className="min-w-0 flex items-center gap-2">
                            <span
                              className={`text-[9px] font-mono font-bold px-1.5 py-0.5 rounded uppercase shrink-0 ${
                                PRIORITY_STYLES[normalizeChecklistPriority(bankItem.priority)].badge
                              }`}
                            >
                              {normalizeChecklistPriority(bankItem.priority)}
                            </span>
                            <span className="text-xs text-zinc-200 truncate">{bankItem.text}</span>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() =>
                                applyTaskBatch(
                                  [
                                    {
                                      text: bankItem.text,
                                      priority: normalizeChecklistPriority(bankItem.priority),
                                      phase: normalizeChecklistPhase(bankItem.phase),
                                    },
                                  ],
                                  'append',
                                  'Saved Task'
                                )
                              }
                              className="px-2.5 py-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-emerald-300 text-[11px] font-mono font-bold cursor-pointer"
                            >
                              + Add
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                if (confirmDeleteBankId === bankItem.id) {
                                  setBankItems((prev) => prev.filter((b) => b.id !== bankItem.id));
                                  setConfirmDeleteBankId(null);
                                } else {
                                  setConfirmDeleteBankId(bankItem.id);
                                }
                              }}
                              className={`px-2 py-1 rounded-lg border text-[11px] font-mono font-bold transition cursor-pointer flex items-center gap-1 ${
                                confirmDeleteBankId === bankItem.id
                                  ? 'bg-rose-600 text-white border-rose-500'
                                  : 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-rose-400'
                              }`}
                            >
                              <Trash2 className="w-3 h-3" />
                              {confirmDeleteBankId === bankItem.id && <span>Confirm</span>}
                            </button>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* 3. MOBILE-FIRST TWO-ROW TASK COMPOSER */}
        <form
          onSubmit={handleAddNewTask}
          className="bg-[#0b0d14] border border-zinc-800 focus-within:border-purple-500/60 rounded-2xl p-3 space-y-2.5 shadow-lg transition-colors"
        >
          {/* Row 1: Full-width input + glowing emerald + ADD button */}
          <div className="flex items-center gap-2 w-full">
            <input
              type="text"
              value={newItemText}
              onChange={(e) => setNewItemText(e.target.value)}
              placeholder="Add day-of-show task..."
              className="flex-1 min-w-0 bg-black/80 border border-zinc-800 focus:border-emerald-400/70 rounded-xl px-3.5 py-2.5 text-sm text-white placeholder:text-zinc-500 focus:outline-none"
            />
            <button
              type="submit"
              className="bg-emerald-500 hover:bg-emerald-400 active:scale-95 text-black font-black font-mono text-xs px-4 py-2.5 rounded-xl flex items-center justify-center gap-1.5 transition shadow-[0_0_16px_rgba(16,185,129,0.4)] cursor-pointer shrink-0 whitespace-nowrap"
            >
              <Plus className="w-4 h-4 stroke-[3]" />
              <span>ADD</span>
            </button>
          </div>

          {/* Row 2: Tappable Priority & Show Phase Selector Pills */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            {/* Priority Pills */}
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-[10px] font-mono font-bold uppercase text-zinc-500 mr-0.5">
                Priority:
              </span>
              {(['HIGH', 'MED', 'LOW'] as const).map((prio) => {
                const isSelected = newItemPriority === prio;
                return (
                  <button
                    key={prio}
                    type="button"
                    onClick={() => setNewItemPriority(prio)}
                    className={`px-2.5 py-1 rounded-lg text-[10px] font-mono font-bold uppercase border transition cursor-pointer ${
                      isSelected ? PRIORITY_STYLES[prio].pillActive : PRIORITY_STYLES[prio].pillIdle
                    }`}
                  >
                    {prio}
                  </button>
                );
              })}
            </div>

            {/* Phase Pills */}
            <div className="flex items-center gap-1 flex-wrap">
              <span className="text-[10px] font-mono font-bold uppercase text-zinc-500 mr-0.5">
                Phase:
              </span>
              {CHECKLIST_PHASES.map((phase) => {
                const isSelected = newItemPhase === phase;
                return (
                  <button
                    key={phase}
                    type="button"
                    onClick={() => setNewItemPhase(phase)}
                    className={`px-2 py-1 rounded-lg text-[10px] font-mono font-bold uppercase border transition cursor-pointer ${
                      isSelected
                        ? 'bg-purple-500/20 text-purple-200 border-purple-400/70 shadow-[0_0_10px_rgba(168,85,247,0.25)]'
                        : 'bg-black/50 text-zinc-400 border-zinc-800 hover:border-purple-500/40 hover:text-purple-200'
                    }`}
                  >
                    {phase}
                  </button>
                );
              })}
            </div>
          </div>
        </form>

        {/* 4. NEON LEFT-RAIL TASK CARDS LIST */}
        <div className="space-y-2">
          {filteredItems.length === 0 ? (
            <div className="text-center py-10 px-5 border border-dashed border-purple-500/30 rounded-2xl bg-[#0b0d14]/60 space-y-2.5">
              <ListTodo className="w-9 h-9 text-purple-400/60 mx-auto" />
              <p className="text-xs font-mono font-bold uppercase tracking-wider text-zinc-300">
                {totalCount === 0
                  ? `No tasks scheduled for ${activeBandName}`
                  : 'No tasks match the active filter'}
              </p>
              <p className="text-[11px] text-zinc-400 max-w-md mx-auto">
                Add a day-of-show task above or load one of the 5 curated packs from{' '}
                <button
                  type="button"
                  onClick={() => setOpenDrawer('templates')}
                  className="text-emerald-400 hover:underline font-mono font-bold cursor-pointer"
                >
                  ⚡ Show Templates (5)
                </button>
                .
              </p>
            </div>
          ) : (
            <AnimatePresence mode="popLayout">
              {filteredItems.map((item, visibleIdx) => {
                const priority = normalizeChecklistPriority(item.priority);
                const phase = normalizeChecklistPhase(item.phase);
                const pStyle = PRIORITY_STYLES[priority];
                const isEditing = editingItemId === item.id;
                const isConfirmingDelete = confirmDeleteId === item.id;
                const showLabel = selectedShowId === 'ALL' ? getShowLabel(item.show_id) : null;

                return (
                  <motion.div
                    key={item.id}
                    layout
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, scale: 0.97 }}
                    transition={{ duration: 0.16 }}
                    className={`rounded-xl border border-zinc-800/90 ${pStyle.rail} p-3 transition-all duration-200 ${
                      item.completed
                        ? 'bg-[#080a0d] opacity-70 border-zinc-900'
                        : 'bg-[#0c0d14] hover:border-zinc-700 shadow-md'
                    }`}
                  >
                    {isEditing ? (
                      <div className="space-y-2.5">
                        <div className="flex flex-col sm:flex-row gap-2">
                          <input
                            type="text"
                            value={editingItemText}
                            onChange={(e) => setEditingItemText(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') handleSaveEdit(item.id);
                              if (e.key === 'Escape') setEditingItemId(null);
                            }}
                            autoFocus
                            className="flex-1 bg-black border border-cyan-500/70 rounded-lg px-3 py-1.5 text-sm text-white focus:outline-none"
                          />
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => handleSaveEdit(item.id)}
                              className="px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-black text-xs font-mono font-black cursor-pointer"
                            >
                              Save
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingItemId(null)}
                              className="px-3 py-1.5 rounded-lg bg-zinc-900 border border-zinc-700 text-zinc-300 text-xs font-mono font-bold cursor-pointer"
                            >
                              Cancel
                            </button>
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <div className="flex items-center gap-1">
                            {(['HIGH', 'MED', 'LOW'] as const).map((p) => (
                              <button
                                key={p}
                                type="button"
                                onClick={() => setEditingItemPriority(p)}
                                className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold uppercase border cursor-pointer ${
                                  editingItemPriority === p
                                    ? PRIORITY_STYLES[p].pillActive
                                    : PRIORITY_STYLES[p].pillIdle
                                }`}
                              >
                                {p}
                              </button>
                            ))}
                          </div>
                          <select
                            aria-label="Edit task phase"
                            value={editingItemPhase}
                            onChange={(e) => setEditingItemPhase(e.target.value as ChecklistPhase)}
                            className="bg-black border border-zinc-800 rounded-lg px-2 py-0.5 text-[10px] font-mono font-bold text-purple-200 focus:outline-none"
                          >
                            {CHECKLIST_PHASES.map((ph) => (
                              <option key={ph} value={ph}>
                                {ph}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>
                    ) : (
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                        {/* Left: Checkbox + Task Copy + Badges */}
                        <div className="flex items-start gap-3 min-w-0 flex-1">
                          <button
                            type="button"
                            onClick={() => handleToggleTask(item.id)}
                            aria-label={
                              item.completed ? `Mark "${item.text}" incomplete` : `Complete "${item.text}"`
                            }
                            className={`mt-0.5 w-6 h-6 rounded-lg border flex items-center justify-center shrink-0 transition-all duration-200 cursor-pointer ${
                              item.completed
                                ? 'bg-emerald-500 border-emerald-400 text-black shadow-[0_0_12px_rgba(16,185,129,0.55)] scale-100'
                                : 'bg-black/80 border-zinc-700 hover:border-emerald-400/70 text-transparent'
                            }`}
                          >
                            <Check
                              className={`w-4 h-4 stroke-[3] transition-opacity duration-150 ${
                                item.completed ? 'opacity-100' : 'opacity-0'
                              }`}
                            />
                          </button>

                          <div className="min-w-0 flex-1 space-y-1">
                            <p
                              onClick={() => handleToggleTask(item.id)}
                              className={`text-xs sm:text-sm leading-snug cursor-pointer select-none transition-all duration-200 ${
                                item.completed
                                  ? 'line-through text-zinc-500'
                                  : 'text-zinc-100 font-medium'
                              }`}
                            >
                              {item.text}
                            </p>

                            <div className="flex flex-wrap items-center gap-1.5">
                              <span
                                className={`text-[10px] font-mono font-bold px-1.5 py-0.5 rounded uppercase ${pStyle.badge}`}
                              >
                                {priority}
                              </span>
                              <span className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded uppercase bg-zinc-900/90 text-zinc-300 border border-zinc-800">
                                {phase}
                              </span>
                              {showLabel && (
                                <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-cyan-950/40 text-cyan-300 border border-cyan-500/30">
                                  @ {showLabel}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>

                        {/* Right: Direct Row Controls (Reorder Up/Down, Bank, Edit, 2-Tap Delete) */}
                        <div className="flex items-center gap-1 shrink-0 self-end sm:self-center">
                          <button
                            type="button"
                            onClick={() => handleMoveItem(item.id, 'up')}
                            disabled={visibleIdx === 0}
                            aria-label="Move task up"
                            title="Move up"
                            className={`p-1.5 rounded-lg border transition ${
                              visibleIdx === 0
                                ? 'bg-zinc-950/40 border-zinc-900 text-zinc-700 cursor-not-allowed'
                                : 'bg-zinc-900/80 border-zinc-800 text-zinc-400 hover:text-cyan-300 hover:border-cyan-500/40 cursor-pointer'
                            }`}
                          >
                            <ChevronUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleMoveItem(item.id, 'down')}
                            disabled={visibleIdx === filteredItems.length - 1}
                            aria-label="Move task down"
                            title="Move down"
                            className={`p-1.5 rounded-lg border transition ${
                              visibleIdx === filteredItems.length - 1
                                ? 'bg-zinc-950/40 border-zinc-900 text-zinc-700 cursor-not-allowed'
                                : 'bg-zinc-900/80 border-zinc-800 text-zinc-400 hover:text-cyan-300 hover:border-cyan-500/40 cursor-pointer'
                            }`}
                          >
                            <ChevronDown className="w-3.5 h-3.5" />
                          </button>

                          <button
                            type="button"
                            onClick={() => handleSaveToBank(item)}
                            aria-label="Save task to bank"
                            title="Save to reusable task bank"
                            className="p-1.5 rounded-lg bg-zinc-900/80 border border-zinc-800 text-zinc-400 hover:text-purple-300 hover:border-purple-500/40 transition cursor-pointer"
                          >
                            <BookmarkPlus className="w-3.5 h-3.5" />
                          </button>

                          <button
                            type="button"
                            onClick={() => startEditingItem(item)}
                            aria-label="Edit task"
                            title="Edit task"
                            className="p-1.5 rounded-lg bg-zinc-900/80 border border-zinc-800 text-zinc-400 hover:text-emerald-300 hover:border-emerald-500/40 transition cursor-pointer"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>

                          <button
                            type="button"
                            onClick={() => handleDeleteTap(item)}
                            aria-label={isConfirmingDelete ? 'Confirm delete task' : 'Delete task'}
                            title={isConfirmingDelete ? 'Click again to confirm deletion' : 'Delete task'}
                            className={`px-2 py-1.5 rounded-lg border text-[10px] font-mono font-bold uppercase transition cursor-pointer flex items-center gap-1 ${
                              isConfirmingDelete
                                ? 'bg-rose-600 hover:bg-rose-500 border-rose-400 text-white shadow-[0_0_12px_rgba(244,63,94,0.4)]'
                                : 'bg-zinc-900/80 border-zinc-800 text-zinc-400 hover:text-rose-400 hover:border-rose-500/40'
                            }`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            {isConfirmingDelete && <span>Confirm</span>}
                          </button>
                        </div>
                      </div>
                    )}
                  </motion.div>
                );
              })}
            </AnimatePresence>
          )}
        </div>
      </div>
    </div>
  );
}
