import React, { useState, useEffect, useMemo } from 'react';
import { 
  X, Trash, Copy, Activity, DollarSign, ArrowUp, ArrowDown, GripVertical, AlertTriangle, Clock, FileText, Receipt
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import PromoterFinancials from './PromoterFinancials';
import {
  useLocalePreferences,
  formatCurrency,
  getCurrencySymbol,
  normalizeCurrencyCode,
} from '../../../utils/localePreferences';

export interface WorkspaceSubmitPayload {
  sessionDate: string;
  doorsOpen: string;
  showStart: string;
  curfewTime: string;
  manualCapacity: number;
  ticketPrice: number;
  proposedBudget: number;
  selectedVenueIndex: number;
  status: 'draft' | 'active';
}

interface EventWorkspaceViewProps {
  userProfile: any;
  calendarSelectedDate: Date;
  selectedVenueIndex: number;
  setSelectedVenueIndex: (idx: number) => void;
  activeAllVenues: any[];
  plannerShowType: 'standard' | 'festival';
  setPlannerShowType: (type: 'standard' | 'festival') => void;
  plannerEventName: string;
  setPlannerEventName: (name: string) => void;
  plannerNotes: string;
  setPlannerNotes: (notes: string) => void;
  plannerLineup: any[];
  setPlannerLineup: React.Dispatch<React.SetStateAction<any[]>>;
  bands: any[];
  onClose: () => void;
  triggerNotification?: (msg: string) => void;
  playLocalBeep: (freq?: number, type?: OscillatorType, duration?: number) => void;
  handleCalendarPlannerSubmit: (e: React.FormEvent, payload?: WorkspaceSubmitPayload) => void;
  plannerCostLedger: any[];
  setPlannerCostLedger: React.Dispatch<React.SetStateAction<any[]>>;
  festivalDuration: number;
  setFestivalDuration: (duration: number) => void;
  onNavigateToTab?: (tab: 'routing' | 'workspace' | 'offers' | 'sales') => void;
  promoterViewMode?: 'simple' | 'full';
  initialVenueIndex?: number;
  initialDoorsOpen?: string;
  initialShowStart?: string;
  initialCurfew?: string;
  initialCapacity?: number;
  initialTicketPrice?: number;
  initialBudget?: number;
  editingEventId?: string | null;
  onOpenDaySheet?: (snapshot: {
    sessionDate: string;
    doorsOpen: string;
    showStart: string;
    curfewTime: string;
    capacity: number;
    selectedVenueIndex: number;
  }) => void;
  onOpenSettlement?: (snapshot: {
    sessionDate: string;
    doorsOpen: string;
    showStart: string;
    curfewTime: string;
    capacity: number;
    ticketPrice: number;
    proposedBudget: number;
    selectedVenueIndex: number;
  }) => void;
}

export default function EventWorkspaceView({
  userProfile,
  calendarSelectedDate,
  selectedVenueIndex,
  setSelectedVenueIndex,
  activeAllVenues,
  plannerShowType,
  setPlannerShowType,
  plannerEventName,
  setPlannerEventName,
  plannerLineup,
  setPlannerLineup,
  bands,
  onClose,
  triggerNotification,
  playLocalBeep,
  handleCalendarPlannerSubmit,
  plannerCostLedger,
  setPlannerCostLedger,
  festivalDuration,
  setFestivalDuration,
  promoterViewMode = 'full',
  initialVenueIndex = -1,
  initialDoorsOpen = '19:00',
  initialShowStart = '20:00',
  initialCurfew = '23:30',
  initialCapacity = 0,
  initialTicketPrice = 25,
  initialBudget = 0,
  editingEventId = null,
  onOpenDaySheet,
  onOpenSettlement,
}: EventWorkspaceViewProps) {
  const { prefs: localePrefs } = useLocalePreferences();
  const activeCurrency = normalizeCurrencyCode(localePrefs.currency);
  const currencySymbol = getCurrencySymbol(activeCurrency);
  const [activeStep, setActiveStep] = useState<1 | 2 | 3>(1);
  const [use24Hour, setUse24Hour] = useState<boolean>(() => localePrefs.timeFormat === '24h');
  const [workspaceVenueIndex, setWorkspaceVenueIndex] = useState<number>(() => {
    if (typeof initialVenueIndex === 'number' && initialVenueIndex >= 0 && activeAllVenues[initialVenueIndex] && !activeAllVenues[initialVenueIndex].isFallback) {
      return initialVenueIndex;
    }
    return -1;
  });
  const [manualCapacity, setManualCapacity] = useState<number>(initialCapacity || 0);
  
  const [ticketPrice, setTicketPrice] = useState<number>(initialTicketPrice || 25);
  const [proposedBudget, setProposedBudget] = useState<number>(initialBudget || 0);

  useEffect(() => {
    if (typeof initialVenueIndex === 'number' && initialVenueIndex >= 0 && activeAllVenues[initialVenueIndex] && !activeAllVenues[initialVenueIndex].isFallback) {
      setWorkspaceVenueIndex(initialVenueIndex);
    } else if (initialVenueIndex === -1 && !editingEventId) {
      setWorkspaceVenueIndex(-1);
    }
  }, [initialVenueIndex, editingEventId, activeAllVenues]);

  useEffect(() => {
    if (initialCapacity) setManualCapacity(initialCapacity);
  }, [initialCapacity]);

  useEffect(() => {
    if (initialTicketPrice) setTicketPrice(initialTicketPrice);
  }, [initialTicketPrice]);

  useEffect(() => {
    if (initialBudget) setProposedBudget(initialBudget);
  }, [initialBudget]);

  const formatSingleTimeStr = (singleTimeStr: string) => {
    const match = singleTimeStr.trim().match(/^(\d{1,2}):(\d{2})/);
    if (!match) return singleTimeStr;
    
    let hours = parseInt(match[1], 10);
    const minutes = match[2];
    const ampm = hours >= 12 ? 'PM' : 'AM';
    hours = hours % 12;
    hours = hours ? hours : 12;
    return `${hours}:${minutes} ${ampm}`;
  };

  const formatTimeStr = (timeStr: string) => {
    if (!timeStr) return 'TBA';
    if (use24Hour) return timeStr;
    
    if (timeStr.includes('-')) {
      const parts = timeStr.split('-').map(p => p.trim());
      return parts.map(part => formatSingleTimeStr(part)).join(' - ');
    }
    
    return formatSingleTimeStr(timeStr);
  };
  
  // Step 1 local states
  const [sessionDate, setSessionDate] = useState(() => {
    const d = calendarSelectedDate || new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  });
  const [doorsOpen, setDoorsOpen] = useState(initialDoorsOpen || '19:00');
  const [showStart, setShowStart] = useState(initialShowStart || '20:00');
  const [curfewTime, setCurfewTime] = useState(initialCurfew || '23:30');

  useEffect(() => {
    if (calendarSelectedDate instanceof Date && !isNaN(calendarSelectedDate.getTime())) {
      const nextIso = `${calendarSelectedDate.getFullYear()}-${String(calendarSelectedDate.getMonth() + 1).padStart(2, '0')}-${String(calendarSelectedDate.getDate()).padStart(2, '0')}`;
      setSessionDate(nextIso);
    }
  }, [calendarSelectedDate]);

  useEffect(() => {
    if (initialDoorsOpen) setDoorsOpen(initialDoorsOpen);
  }, [initialDoorsOpen]);

  useEffect(() => {
    if (initialShowStart) setShowStart(initialShowStart);
  }, [initialShowStart]);

  useEffect(() => {
    if (initialCurfew) setCurfewTime(initialCurfew);
  }, [initialCurfew]);

  // Step 2 local states
  const [addBandId, setAddBandId] = useState('');
  const [addGuarantee, setAddGuarantee] = useState('');
  const [addDealType, setAddDealType] = useState<'flat_guarantee' | 'door_split' | 'guarantee_vs_split'>('flat_guarantee');
  const [addSplitPct, setAddSplitPct] = useState('70');
  const [addStage, setAddStage] = useState('Main Stage');
  const [addSetStart, setAddSetStart] = useState('21:00');
  const [addSetEnd, setAddSetEnd] = useState('22:00');
  const [addLoadIn, setAddLoadIn] = useState('18:00');
  const [addContractState, setAddContractState] = useState('Pending');
  const [addContactMethod, setAddContactMethod] = useState('Email');
  const [addAutoContract, setAddAutoContract] = useState(true);
  const [activeDayFilter, setActiveDayFilter] = useState('All Days');

  // Reverse set-time calculator controls
  const [changeoverMins, setChangeoverMins] = useState<number>(15);
  const [headlinerMins, setHeadlinerMins] = useState<number>(45);
  const [supportMins, setSupportMins] = useState<number>(30);
  const [openerMins, setOpenerMins] = useState<number>(25);
  const [autoRecalcReverse, setAutoRecalcReverse] = useState<boolean>(true);
  const [draggedActId, setDraggedActId] = useState<string | null>(null);

  // Step 3 local states
  const [newCostName, setNewCostName] = useState('');
  const [newCostAmount, setNewCostAmount] = useState('');
  const [newCostCategory, setNewCostCategory] = useState('Sound/Audio');

  const activeVenue = workspaceVenueIndex >= 0 ? (activeAllVenues[workspaceVenueIndex] || null) : null;
  const venueCapacity = activeVenue ? (parseInt(activeVenue?.capacity || '0', 10) || 0) : manualCapacity;

  const availableStages = useMemo(() => {
    const base = ['Main Stage'];
    if (Array.isArray(activeVenue?.stages) && activeVenue.stages.length > 0) {
      activeVenue.stages.forEach((st: any) => {
        const nm = typeof st === 'string' ? st : st?.name;
        if (nm && !base.includes(nm)) base.push(nm);
      });
    } else if (plannerShowType === 'festival') {
      base.push('Stage B', 'Acoustic / Side Stage');
    } else {
      base.push('Second Room / Side Stage');
    }
    return base;
  }, [activeVenue, plannerShowType]);

  // Time parsing utilities for Reverse Set-Time Calculator & Overlap Detection
  const parseTimeToMinutes = (raw?: string): number | null => {
    if (!raw) return null;
    const trimmed = String(raw).trim();
    const ampmMatch = trimmed.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
    if (ampmMatch) {
      let h = parseInt(ampmMatch[1], 10);
      const m = parseInt(ampmMatch[2], 10);
      const period = ampmMatch[3].toUpperCase();
      if (period === 'PM' && h < 12) h += 12;
      if (period === 'AM' && h === 12) h = 0;
      return h * 60 + m;
    }
    const hhmm = trimmed.match(/^(\d{1,2}):(\d{2})/);
    if (!hhmm) return null;
    const h = parseInt(hhmm[1], 10);
    const m = parseInt(hhmm[2], 10);
    if (Number.isNaN(h) || Number.isNaN(m)) return null;
    return h * 60 + m;
  };

  const minutesToHHMM = (mins: number): string => {
    const normalized = ((Math.round(mins) % 1440) + 1440) % 1440;
    const h = Math.floor(normalized / 60);
    const m = normalized % 60;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  };

  const parseSetRangeMinutes = (rangeStr?: string, anchorStartMins?: number | null): { start: number; end: number } | null => {
    if (!rangeStr || !String(rangeStr).includes('-')) return null;
    const parts = String(rangeStr).split('-').map((p) => p.trim());
    if (parts.length < 2) return null;
    let s = parseTimeToMinutes(parts[0]);
    let e = parseTimeToMinutes(parts[1]);
    if (s === null || e === null) return null;
    const anchor = anchorStartMins ?? 12 * 60;
    // Normalize post-midnight sets (e.g. 00:15 - 01:00) relative to evening show anchor
    if (s < anchor - 360) s += 1440;
    if (e <= s) e += 1440;
    return { start: s, end: e };
  };

  const computeReverseSchedule = (list: any[]): any[] => {
    if (!Array.isArray(list) || list.length === 0) return list;
    const anchorStart = parseTimeToMinutes(showStart) ?? parseTimeToMinutes(doorsOpen) ?? 20 * 60;
    let curfewMins = parseTimeToMinutes(curfewTime) ?? (23 * 60 + 30);
    if (curfewMins <= anchorStart) curfewMins += 1440;

    // Group indices by day + stage so multi-stage bills calculate independently per stage
    const groups = new Map<string, number[]>();
    list.forEach((act, idx) => {
      const key = `${act.day || 1}::${(act.stage || 'Main Stage').trim()}`;
      const arr = groups.get(key) || [];
      arr.push(idx);
      groups.set(key, arr);
    });

    const next = list.map((act) => ({ ...act }));
    groups.forEach((indices) => {
      let cursorEnd = curfewMins;
      // Walk backward: last index in group is Headliner, second-to-last is Direct Support, earlier are Openers
      for (let gPos = indices.length - 1; gPos >= 0; gPos--) {
        const listIdx = indices[gPos];
        const distFromHeadliner = indices.length - 1 - gPos;
        const duration =
          distFromHeadliner === 0
            ? Math.max(15, headlinerMins)
            : distFromHeadliner === 1
              ? Math.max(15, supportMins)
              : Math.max(15, openerMins);
        const startMins = cursorEnd - duration;
        const endMins = cursorEnd;
        const roleLabel =
          distFromHeadliner === 0
            ? 'Headliner'
            : distFromHeadliner === 1
              ? 'Direct Support'
              : `Opener ${gPos + 1}`;
        next[listIdx] = {
          ...next[listIdx],
          set_time: `${minutesToHHMM(startMins)} - ${minutesToHHMM(endMins)}`,
          set_duration_mins: duration,
          slot_role: roleLabel,
          stage: next[listIdx].stage || 'Main Stage',
        };
        cursorEnd = startMins - Math.max(0, changeoverMins);
      }
    });
    return next;
  };

  const handleRunReverseCalculator = () => {
    if (plannerLineup.length === 0) {
      triggerNotification?.('Add at least one act first to calculate reverse set times.');
      return;
    }
    const scheduled = computeReverseSchedule(plannerLineup);
    setPlannerLineup(scheduled);
    playLocalBeep(880, 'sine', 0.04);
    triggerNotification?.(`⏱️ Reverse set times calculated from ${formatTimeStr(curfewTime)} curfew (${changeoverMins}m changeovers).`);
  };

  const handleMoveBand = (actId: string, direction: -1 | 1) => {
    setPlannerLineup((prev) => {
      const idx = prev.findIndex((a) => a.id === actId);
      if (idx < 0) return prev;
      const targetIdx = idx + direction;
      if (targetIdx < 0 || targetIdx >= prev.length) return prev;
      const copy = [...prev];
      const [moved] = copy.splice(idx, 1);
      copy.splice(targetIdx, 0, moved);
      return autoRecalcReverse ? computeReverseSchedule(copy) : copy;
    });
    playLocalBeep(640, 'sine', 0.02);
  };

  const handleDropBand = (targetActId: string) => {
    if (!draggedActId || draggedActId === targetActId) {
      setDraggedActId(null);
      return;
    }
    setPlannerLineup((prev) => {
      const fromIdx = prev.findIndex((a) => a.id === draggedActId);
      const toIdx = prev.findIndex((a) => a.id === targetActId);
      if (fromIdx < 0 || toIdx < 0) return prev;
      const copy = [...prev];
      const [moved] = copy.splice(fromIdx, 1);
      copy.splice(toIdx, 0, moved);
      return autoRecalcReverse ? computeReverseSchedule(copy) : copy;
    });
    setDraggedActId(null);
    playLocalBeep(720, 'sine', 0.02);
  };

  const handleUpdateActSetTime = (actId: string, nextSetTime: string) => {
    setPlannerLineup((prev) =>
      prev.map((a) => (a.id === actId ? { ...a, set_time: nextSetTime } : a))
    );
  };

  const handleUpdateActStage = (actId: string, nextStage: string) => {
    setPlannerLineup((prev) => {
      const updated = prev.map((a) => (a.id === actId ? { ...a, stage: nextStage } : a));
      return autoRecalcReverse ? computeReverseSchedule(updated) : updated;
    });
  };

  // Same-stage overlap conflict & curfew analysis
  const scheduleAudit = useMemo(() => {
    const anchorStart = parseTimeToMinutes(showStart) ?? parseTimeToMinutes(doorsOpen) ?? 20 * 60;
    const doorsMins = parseTimeToMinutes(doorsOpen) ?? 19 * 60;
    let curfewMins = parseTimeToMinutes(curfewTime) ?? (23 * 60 + 30);
    if (curfewMins <= anchorStart) curfewMins += 1440;

    const conflictsByActId: Record<string, string[]> = {};
    const conflictPairs: Array<{ a: string; b: string; stage: string }> = [];
    let totalMusicMins = 0;
    let curfewExceededActs: string[] = [];
    let preShowStartActs: string[] = [];

    const parsed = plannerLineup.map((act) => ({
      act,
      name: act.band_name || act.custom_name || 'TBA Artist',
      stage: (act.stage || 'Main Stage').trim(),
      day: act.day || 1,
      range: parseSetRangeMinutes(act.set_time, anchorStart),
    }));

    parsed.forEach((item) => {
      if (item.range) {
        totalMusicMins += Math.max(0, item.range.end - item.range.start);
        if (item.range.end > curfewMins) {
          curfewExceededActs.push(item.name);
        }
        if (item.range.start < doorsMins) {
          preShowStartActs.push(item.name);
        }
      }
    });

    for (let i = 0; i < parsed.length; i++) {
      for (let j = i + 1; j < parsed.length; j++) {
        const pA = parsed[i];
        const pB = parsed[j];
        if (!pA.range || !pB.range) continue;
        if (pA.day !== pB.day) continue;
        if (pA.stage.toLowerCase() !== pB.stage.toLowerCase()) continue;
        if (pA.range.start < pB.range.end && pB.range.start < pA.range.end) {
          conflictsByActId[pA.act.id] = [...(conflictsByActId[pA.act.id] || []), pB.name];
          conflictsByActId[pB.act.id] = [...(conflictsByActId[pB.act.id] || []), pA.name];
          conflictPairs.push({ a: pA.name, b: pB.name, stage: pA.stage });
        }
      }
    }

    const totalChangeoverMins = Math.max(0, plannerLineup.length - 1) * Math.max(0, changeoverMins);
    return {
      conflictsByActId,
      conflictPairs,
      curfewExceededActs,
      preShowStartActs,
      totalRuntimeMins: totalMusicMins > 0 ? totalMusicMins + totalChangeoverMins : plannerLineup.length * 45,
    };
  }, [plannerLineup, showStart, doorsOpen, curfewTime, changeoverMins]);
  
  // Calculations
  const breakEvenTix = ticketPrice > 0 ? Math.ceil(proposedBudget / ticketPrice) : 0;
  const breakEvenPercent = venueCapacity > 0 ? Math.min(100, Math.round((breakEvenTix / venueCapacity) * 100)) : 0;
  
  const actualSpent = plannerCostLedger.reduce((sum, item) => sum + (parseFloat(item.amount ?? item.estimated_cost) || 0), 0) + 
                      plannerLineup.reduce((sum, item) => sum + (parseFloat(item.guarantee_amount ?? item.guarantee) || 0), 0);
  const remainingReserve = proposedBudget - actualSpent;

  const handleAddBand = () => {
    if (!addBandId && !addGuarantee) return;
    const band = bands.find(b => b.id === addBandId);
    const bandDisplayName = band ? band.name : 'TBA Artist';
    const numericGuarantee = parseFloat(addGuarantee) || 0;
    const numericSplit = Math.min(100, Math.max(0, parseFloat(addSplitPct) || 70));
    const normalizedStatus: 'pending' | 'accepted' | 'renegotiating' =
      addContractState === 'Signed'
        ? 'accepted'
        : addContractState === 'Issued'
          ? 'renegotiating'
          : 'pending';
    const normalizedContact: 'email' | 'text' | 'phone' =
      addContactMethod === 'SMS'
        ? 'text'
        : addContactMethod === 'Agent'
          ? 'phone'
          : 'email';
    const activeDayNum = activeDayFilter.startsWith('Day ')
      ? parseInt(activeDayFilter.replace('Day ', ''), 10) || 1
      : 1;

    const newAct = {
      id: Date.now().toString(),
      band_id: addBandId || `external_${Date.now()}`,
      band_name: bandDisplayName,
      custom_name: bandDisplayName,
      guarantee: addGuarantee,
      guarantee_amount: numericGuarantee,
      deal_type: addDealType,
      door_split_percentage: addDealType === 'flat_guarantee' ? 0 : numericSplit,
      stage: addStage || 'Main Stage',
      set_time: `${addSetStart} - ${addSetEnd}`,
      load_in: addLoadIn,
      load_in_time: addLoadIn,
      day: activeDayNum,
      status: normalizedStatus,
      contract_state: addContractState,
      primary_contact_method: normalizedContact,
      contact_method: addContactMethod,
      auto_contract: addAutoContract,
      contact_details: '',
      travel: '',
      rider: '',
      notes: '',
    };

    const nextList = [...plannerLineup, newAct];
    setPlannerLineup(autoRecalcReverse ? computeReverseSchedule(nextList) : nextList);
    setAddBandId('');
    setAddGuarantee('');
    setAddSetStart('21:00');
    setAddSetEnd('22:00');
    setAddLoadIn('18:00');
    playLocalBeep(800, 'sine', 0.02);
  };

  const handleRemoveBand = (id: string) => {
    const remaining = plannerLineup.filter(b => b.id !== id);
    setPlannerLineup(autoRecalcReverse ? computeReverseSchedule(remaining) : remaining);
    playLocalBeep(300, 'square', 0.05);
  };

  const handleAddCost = () => {
    if (!newCostName || !newCostAmount) return;
    setPlannerCostLedger([...plannerCostLedger, {
      id: Date.now().toString(),
      name: newCostName,
      amount: newCostAmount,
      type: 'expense',
      category: newCostCategory
    }]);
    setNewCostName('');
    setNewCostAmount('');
    playLocalBeep(700, 'sine', 0.02);
  };

  const handleRemoveCost = (id: string) => {
    setPlannerCostLedger(plannerCostLedger.filter(c => c.id !== id));
    playLocalBeep(300, 'square', 0.05);
  };

  const copyRunningOrder = () => {
    const text = plannerLineup.map((b, i) => {
      const setTime = formatTimeStr(b.set_time);
      const loadIn = (b.load_in || b.load_in_time) ? ` (Load-In: ${formatTimeStr(b.load_in || b.load_in_time)})` : '';
      const stageTag = b.stage ? ` [${b.stage}]` : '';
      return `${i+1}. ${b.band_name || b.custom_name || 'TBA Artist'}${stageTag} - Set: ${setTime}${loadIn} (Status: ${b.status})`;
    }).join('\n');
    navigator.clipboard.writeText(`RUNNING ORDER (Doors ${formatTimeStr(doorsOpen)} | Curfew ${formatTimeStr(curfewTime)}):\n${text}`);
    playLocalBeep(900, 'sine', 0.05);
    triggerNotification?.('📋 Running order copied to clipboard.');
  };

  const formattedSessionHeaderDate = (() => {
    if (sessionDate) {
      const parsed = new Date(`${sessionDate}T00:00:00`);
      if (!isNaN(parsed.getTime())) {
        return parsed.toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric', year: 'numeric' });
      }
    }
    return calendarSelectedDate.toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric', year: 'numeric' });
  })();

  const filteredRosterLineup = plannerLineup.filter((act) => {
    if (plannerShowType !== 'festival' || activeDayFilter === 'All Days') return true;
    const targetDay = parseInt(activeDayFilter.replace('Day ', ''), 10);
    return !targetDay || (act.day || 1) === targetDay;
  });

  const buildWorkspacePayload = (status: 'draft' | 'active'): WorkspaceSubmitPayload => ({
    sessionDate,
    doorsOpen,
    showStart,
    curfewTime,
    manualCapacity,
    ticketPrice,
    proposedBudget,
    selectedVenueIndex: workspaceVenueIndex,
    status,
  });

  return (
    <div className="w-full min-h-0 flex-1 bg-neutral-950 flex flex-col p-4 pb-2 font-sans text-yellow-400 border border-zinc-900 rounded-xl overflow-hidden relative">
      <div className="absolute inset-0 bg-[radial-gradient(#eab30805_1px,transparent_1px)] [background-size:16px_16px] pointer-events-none" />
      
      {/* Top Header */}
      <div className="flex justify-between items-center mb-6 relative z-10">
        <button onClick={onClose} className="text-zinc-500 hover:text-yellow-400 transition-colors">
          <X className="w-6 h-6" />
        </button>
        <div className="text-center flex-1">
          <h2 className="text-3xl font-mono uppercase tracking-widest font-black text-center text-yellow-400 mb-1">
            {plannerEventName || 'UNTITLED GIG'}
          </h2>
          <p className="text-xs text-zinc-500 font-mono tracking-widest uppercase">
            {formattedSessionHeaderDate}
          </p>
        </div>
        {promoterViewMode !== 'simple' ? (
          <button
            onClick={() => {
              setUse24Hour(!use24Hour);
              playLocalBeep(600, 'sine', 0.02);
            }}
            className="px-2.5 py-1 bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 rounded-lg text-zinc-400 hover:text-yellow-400 transition-all text-[10px] font-mono font-bold tracking-wider"
            title="Toggle Time Format (12h/24h)"
          >
            {use24Hour ? '24HR' : '12HR'}
          </button>
        ) : (
          <div className="w-10" />
        )}
      </div>

      {/* Wizard Navigation Anchor Bar */}
      <div className="flex w-full border-b border-zinc-900 bg-zinc-950 text-xs mb-6 relative z-10 rounded shadow-lg overflow-hidden">
        {[
          { step: 1, label: 'Gig Basics' },
          { step: 2, label: 'Lineup & Running Order' },
          { step: 3, label: 'Financial Runway' }
        ].map((s, sIdx) => (
          <button
            key={`${s.step}-${sIdx}`}
            onClick={() => { setActiveStep(s.step as 1|2|3); playLocalBeep(400 + s.step * 100, 'sine', 0.02); }}
            className={`flex-1 py-3 px-2 text-center transition-all duration-300 font-bold uppercase tracking-widest ${
              activeStep === s.step 
                ? 'bg-yellow-500/10 text-yellow-400 border-b-2 border-yellow-400' 
                : 'text-zinc-600 hover:text-yellow-500 hover:bg-yellow-950/20'
            }`}
          >
            Step {s.step}: {s.label}
          </button>
        ))}
      </div>

      <div className="flex-1 overflow-y-auto relative z-10 custom-scrollbar pb-6">
        <AnimatePresence mode="wait">
          {activeStep === 1 && (
            <motion.div 
              key="step1"
              initial={{ opacity: 0, x: -10 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 10 }}
              className="space-y-4 max-w-3xl mx-auto"
            >
              <div className="space-y-3">
                <div className="bg-zinc-950 p-4 border border-zinc-900 rounded-lg shadow-inner">
                  <label className="block text-[10px] text-zinc-500 uppercase tracking-widest mb-1.5 font-bold">Event Name</label>
                  <input
                    type="text"
                    value={plannerEventName}
                    onChange={(e) => setPlannerEventName(e.target.value)}
                    placeholder="Enter event name..."
                    className="w-full bg-black border border-zinc-800 rounded px-3 py-2 text-yellow-400 focus:outline-none focus:border-yellow-500/50 text-sm font-mono"
                  />
                </div>

                <div className="bg-zinc-900/20 border border-zinc-900/80 rounded-xl p-4 my-3">
                  <div className="text-[10px] font-mono tracking-widest text-zinc-500 uppercase mb-2">⚡ CORE LOGISTICS FRAME</div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3">
                    <div>
                      <label className="block text-[9px] text-zinc-500 uppercase tracking-widest mb-1 font-bold">Session Date</label>
                      <input 
                        type="date"
                        value={sessionDate}
                        onChange={(e) => setSessionDate(e.target.value)}
                        className="w-full bg-black border border-zinc-800 rounded px-3 py-2 text-yellow-400 focus:outline-none focus:border-yellow-500/50 text-xs font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-[9px] text-zinc-500 uppercase tracking-widest mb-1 font-bold">Doors Open</label>
                      <input 
                        type="time"
                        value={doorsOpen}
                        onChange={(e) => setDoorsOpen(e.target.value)}
                        className="w-full bg-black border border-zinc-800 rounded px-3 py-2 text-yellow-400 focus:outline-none focus:border-yellow-500/50 text-xs font-mono text-center"
                      />
                      <div className="text-[9px] text-zinc-500 font-mono mt-1 text-center">
                        Active: <span className="text-yellow-500/80">{formatTimeStr(doorsOpen)}</span>
                      </div>
                    </div>
                    <div>
                      <label className="block text-[9px] text-zinc-500 uppercase tracking-widest mb-1 font-bold">Show Start</label>
                      <input 
                        type="time"
                        value={showStart}
                        onChange={(e) => setShowStart(e.target.value)}
                        className="w-full bg-black border border-zinc-800 rounded px-3 py-2 text-yellow-400 focus:outline-none focus:border-yellow-500/50 text-xs font-mono text-center"
                      />
                      <div className="text-[9px] text-zinc-500 font-mono mt-1 text-center">
                        Active: <span className="text-yellow-500/80">{formatTimeStr(showStart)}</span>
                      </div>
                    </div>
                    <div>
                      <label className="block text-[9px] text-amber-500 uppercase tracking-widest mb-1 font-bold">Venue Curfew</label>
                      <input 
                        type="time"
                        value={curfewTime}
                        onChange={(e) => setCurfewTime(e.target.value)}
                        className="w-full bg-black border border-amber-500/40 rounded px-3 py-2 text-amber-300 focus:outline-none focus:border-amber-400 text-xs font-mono text-center"
                      />
                      <div className="text-[9px] text-zinc-500 font-mono mt-1 text-center">
                        Hard Stop: <span className="text-amber-400">{formatTimeStr(curfewTime)}</span>
                      </div>
                    </div>
                  </div>
                </div>

                {promoterViewMode !== 'simple' && (
                  <div className="bg-zinc-950 p-4 border border-zinc-900 rounded-lg shadow-inner">
                    <label className="block text-[10px] text-zinc-500 uppercase tracking-widest mb-2 font-bold">Format Select</label>
                    <div className="flex gap-2">
                      <button
                        onClick={() => setPlannerShowType('standard')}
                        className={`flex-1 py-2 text-xs uppercase font-bold tracking-widest rounded border transition-all ${
                          plannerShowType === 'standard' ? 'bg-yellow-500 text-black border-yellow-500' : 'bg-black text-zinc-500 border-zinc-800 hover:border-zinc-700'
                        }`}
                      >
                        Club Show
                      </button>
                      <button
                        onClick={() => setPlannerShowType('festival')}
                        className={`flex-1 py-2 text-xs uppercase font-bold tracking-widest rounded border transition-all ${
                          plannerShowType === 'festival' ? 'bg-yellow-500 text-black border-yellow-500' : 'bg-black text-zinc-500 border-zinc-800 hover:border-zinc-700'
                        }`}
                      >
                        Festival
                      </button>
                    </div>
                    
                    {plannerShowType === 'festival' && (
                      <div className="mt-4 pt-4 border-t border-zinc-800/50">
                        <label className="block text-[10px] text-zinc-500 uppercase tracking-widest mb-1.5 font-bold">Festival Duration (Days)</label>
                        <input
                          type="number"
                          min="1"
                          value={festivalDuration}
                          onChange={(e) => setFestivalDuration(Number(e.target.value))}
                          className="w-full bg-black border border-zinc-800 rounded px-3 py-2 text-yellow-400 focus:outline-none focus:border-yellow-500/50 text-sm font-mono"
                        />
                      </div>
                    )}
                  </div>
                )}

                <div className="bg-zinc-950 p-4 border border-zinc-900 rounded-lg shadow-inner space-y-3">
                  <div>
                    <label className="block text-[10px] text-zinc-500 uppercase tracking-widest mb-1.5 font-bold">Venue Anchor</label>
                    <select
                      value={workspaceVenueIndex}
                      onChange={(e) => {
                        const idx = Number(e.target.value);
                        setWorkspaceVenueIndex(idx);
                        if (idx >= 0) {
                          setSelectedVenueIndex(idx);
                        }
                      }}
                      className="w-full bg-black border border-zinc-800 rounded px-3 py-2 text-yellow-400 focus:outline-none focus:border-yellow-500/50 text-sm font-mono appearance-none"
                    >
                      <option value={-1}>Select Venue or Enter Capacity...</option>
                      {activeAllVenues
                        .map((v, i) => ({ v, i }))
                        .filter(({ v }) => !v?.isFallback)
                        .map(({ v, i }) => (
                          <option key={`venue-opt-${v.id || i}-${i}`} value={i}>{v.name} (Cap: {v.capacity || 0})</option>
                        ))}
                    </select>
                  </div>
                  {workspaceVenueIndex < 0 && (
                    <div>
                      <label className="block text-[10px] text-zinc-500 uppercase tracking-widest mb-1 font-bold">Room Capacity (Optional)</label>
                      <input
                        type="number"
                        min={0}
                        value={manualCapacity || ''}
                        onChange={(e) => setManualCapacity(Math.max(0, parseInt(e.target.value, 10) || 0))}
                        placeholder="0"
                        className="w-full bg-black border border-zinc-800 rounded px-3 py-2 text-yellow-400 placeholder-zinc-600 focus:outline-none focus:border-yellow-500/50 text-sm font-mono"
                      />
                    </div>
                  )}
                </div>

                {/* Break-Even Estimation Inline Capsule */}
                <div className="bg-zinc-950/40 border border-zinc-900 p-4 rounded-lg relative overflow-hidden">
                  <div className="absolute top-0 right-0 p-3 opacity-20"><Activity className="w-12 h-12 text-yellow-400" /></div>
                  <label className="block text-[10px] text-yellow-600 uppercase tracking-widest mb-3 font-bold flex items-center gap-2">
                    <DollarSign className="w-3 h-3" /> Break-Even Tix Projection
                  </label>
                  
                  <div className="flex flex-col sm:flex-row gap-6 mb-4 relative z-10">
                    <div className="flex-1">
                      <label className="block text-[10px] text-zinc-500 uppercase tracking-widest mb-1">Door Price ({currencySymbol})</label>
                      <input
                        type="range"
                        min="5" max="150" step="5"
                        value={ticketPrice}
                        onChange={(e) => setTicketPrice(Number(e.target.value))}
                        className="w-full accent-yellow-500 h-1 bg-zinc-800 rounded-lg appearance-none cursor-pointer mt-2"
                      />
                      <div className="text-right text-xs text-yellow-400 font-mono mt-1 font-bold">{formatCurrency(ticketPrice, activeCurrency)}</div>
                    </div>
                    <div className="flex-1">
                      <label className="block text-[10px] text-zinc-500 uppercase tracking-widest mb-1">Proposed Budget ({currencySymbol})</label>
                      <input
                        type="number"
                        min={0}
                        value={proposedBudget || ''}
                        onChange={(e) => setProposedBudget(Math.max(0, Number(e.target.value) || 0))}
                        placeholder="0"
                        className="w-full bg-black border border-zinc-800 rounded px-3 py-1.5 text-yellow-400 placeholder-zinc-600 focus:outline-none focus:border-yellow-500/50 text-sm font-mono"
                      />
                    </div>
                  </div>

                  <div className="w-full bg-black rounded-full h-2.5 mt-2 overflow-hidden border border-zinc-800">
                    <div 
                      className={`h-2.5 rounded-full transition-all duration-500 ${breakEvenPercent > 100 ? 'bg-red-500' : 'bg-yellow-400'}`} 
                      style={{ width: `${Math.min(100, breakEvenPercent)}%` }}
                    />
                  </div>
                  <div className="flex justify-between text-[10px] font-mono mt-2 text-zinc-400">
                    <span>{breakEvenTix} Tix to Breakeven</span>
                    <span className={breakEvenPercent > 100 ? 'text-red-400 font-bold' : ''}>
                      {breakEvenPercent}% of Cap ({venueCapacity})
                    </span>
                  </div>
                </div>
              </div>
            </motion.div>
          )}

          {activeStep === 2 && (
            <motion.div 
              key="step2"
              initial={{ opacity: 0, x: -10 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 10 }}
              className="space-y-4 max-w-4xl mx-auto"
            >
              {plannerShowType === 'festival' && (
                <div className="mb-4">
                  <div className="grid grid-cols-4 gap-2 mb-2">
                    <div className="bg-zinc-900 p-2 rounded text-center border border-zinc-800">
                      <div className="text-[9px] text-zinc-500 uppercase">Roster Slots</div>
                      <div className="text-yellow-400 font-mono text-sm">{plannerLineup.length}</div>
                    </div>
                    <div className="bg-zinc-900 p-2 rounded text-center border border-zinc-800">
                      <div className="text-[9px] text-zinc-500 uppercase">Avg Guarantee</div>
                      <div className="text-yellow-400 font-mono text-sm">
                        ${plannerLineup.length > 0 ? Math.round(plannerLineup.reduce((sum, item) => sum + (parseFloat(item.guarantee_amount ?? item.guarantee) || 0), 0) / plannerLineup.length) : 0}
                      </div>
                    </div>
                    <div className="bg-zinc-900 p-2 rounded text-center border border-zinc-800">
                      <div className="text-[9px] text-zinc-500 uppercase">Contracts OK</div>
                      <div className="text-emerald-400 font-mono text-sm">
                        {plannerLineup.filter(a => a.status === 'accepted').length}
                      </div>
                    </div>
                    <div className="bg-zinc-900 p-2 rounded text-center border border-zinc-800">
                      <div className="text-[9px] text-zinc-500 uppercase">Capital Gap</div>
                      <div className={`font-mono text-sm ${remainingReserve < 0 ? 'text-red-400' : 'text-zinc-300'}`}>
                        ${remainingReserve}
                      </div>
                    </div>
                  </div>
                  <div className="flex gap-1 overflow-x-auto custom-scrollbar pb-1">
                    <button 
                      onClick={() => setActiveDayFilter('All Days')}
                      className={`px-3 py-1.5 text-[10px] uppercase font-bold tracking-widest rounded border transition-all whitespace-nowrap ${
                        activeDayFilter === 'All Days' ? 'bg-yellow-500 text-black border-yellow-500' : 'bg-black text-zinc-500 border-zinc-800 hover:border-zinc-700'
                      }`}
                    >
                      All Days
                    </button>
                    {Array.from({length: festivalDuration}).map((_, i) => (
                      <button 
                        key={`fest-day-btn-${i}`} 
                        onClick={() => setActiveDayFilter(`Day ${i + 1}`)}
                        className={`px-3 py-1.5 text-[10px] uppercase font-bold tracking-widest rounded border transition-all whitespace-nowrap ${
                          activeDayFilter === `Day ${i + 1}` ? 'bg-yellow-500 text-black border-yellow-500' : 'bg-black text-zinc-500 border-zinc-800 hover:border-zinc-700'
                        }`}
                      >
                        Day {i + 1}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Reverse Set-Time Calculator Control Bar */}
              <div className="bg-zinc-950 border border-amber-500/30 rounded-xl p-4 shadow-inner space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-zinc-800/80 pb-2.5">
                  <div>
                    <div className="text-[10px] font-mono uppercase tracking-widest text-amber-400 font-black flex items-center gap-1.5">
                      <Clock className="w-3.5 h-3.5" /> REVERSE SET-TIME CALCULATOR
                    </div>
                    <div className="text-[10px] text-zinc-500 font-mono mt-0.5">
                      Anchored to Doors {formatTimeStr(doorsOpen)} • Show {formatTimeStr(showStart)} • Curfew {formatTimeStr(curfewTime)} (last act = Headliner)
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleRunReverseCalculator}
                    className="px-3.5 py-2 bg-amber-500 hover:bg-amber-400 text-black font-mono font-black text-[10px] uppercase tracking-widest rounded-lg transition-all shadow-[0_0_15px_rgba(245,158,11,0.2)] cursor-pointer shrink-0"
                  >
                    ⚡ Calculate Reverse Set Times
                  </button>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 items-end">
                  <div>
                    <label className="block text-[9px] text-zinc-500 uppercase tracking-widest mb-1 font-mono font-bold">Curfew</label>
                    <input
                      type="time"
                      value={curfewTime}
                      onChange={(e) => setCurfewTime(e.target.value)}
                      className="w-full bg-black border border-zinc-800 rounded px-2 py-1.5 text-amber-300 text-xs font-mono text-center"
                    />
                  </div>
                  <div>
                    <label className="block text-[9px] text-zinc-500 uppercase tracking-widest mb-1 font-mono font-bold">Headliner (m)</label>
                    <input
                      type="number"
                      min={15}
                      max={180}
                      value={headlinerMins}
                      onChange={(e) => setHeadlinerMins(Math.max(15, Number(e.target.value) || 45))}
                      className="w-full bg-black border border-zinc-800 rounded px-2 py-1.5 text-yellow-400 text-xs font-mono text-center"
                    />
                  </div>
                  <div>
                    <label className="block text-[9px] text-zinc-500 uppercase tracking-widest mb-1 font-mono font-bold">Support (m)</label>
                    <input
                      type="number"
                      min={15}
                      max={120}
                      value={supportMins}
                      onChange={(e) => setSupportMins(Math.max(15, Number(e.target.value) || 30))}
                      className="w-full bg-black border border-zinc-800 rounded px-2 py-1.5 text-yellow-400 text-xs font-mono text-center"
                    />
                  </div>
                  <div>
                    <label className="block text-[9px] text-zinc-500 uppercase tracking-widest mb-1 font-mono font-bold">Opener (m)</label>
                    <input
                      type="number"
                      min={15}
                      max={90}
                      value={openerMins}
                      onChange={(e) => setOpenerMins(Math.max(15, Number(e.target.value) || 25))}
                      className="w-full bg-black border border-zinc-800 rounded px-2 py-1.5 text-yellow-400 text-xs font-mono text-center"
                    />
                  </div>
                  <div className="col-span-2 sm:col-span-1">
                    <label className="block text-[9px] text-zinc-500 uppercase tracking-widest mb-1 font-mono font-bold">Changeover (m)</label>
                    <input
                      type="number"
                      min={0}
                      max={60}
                      value={changeoverMins}
                      onChange={(e) => setChangeoverMins(Math.max(0, Number(e.target.value) || 0))}
                      className="w-full bg-black border border-zinc-800 rounded px-2 py-1.5 text-yellow-400 text-xs font-mono text-center"
                    />
                  </div>
                </div>

                <label className="flex items-center gap-2 text-[10px] font-mono text-zinc-400 cursor-pointer select-none pt-1">
                  <input
                    type="checkbox"
                    checked={autoRecalcReverse}
                    onChange={(e) => setAutoRecalcReverse(e.target.checked)}
                    className="w-3.5 h-3.5 accent-amber-500 rounded"
                  />
                  Auto-recalculate reverse set times whenever bands are added or reordered
                </label>
              </div>

              {/* Compress Artist Intake */}
              <div className="bg-zinc-950 border border-zinc-900 p-4 rounded-xl mb-4 space-y-3 shadow-inner">
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                  <div className="sm:col-span-5">
                    <label className="block text-[9px] text-zinc-500 uppercase tracking-widest mb-1 font-bold">Artist</label>
                    <select
                      value={addBandId}
                      onChange={(e) => setAddBandId(e.target.value)}
                      className="w-full bg-black border border-zinc-800 rounded px-2 py-1.5 text-yellow-400 focus:outline-none text-xs font-mono"
                    >
                      <option value="">Select Band...</option>
                      {bands.map((b, bIdx) => (
                        <option key={`${b.id}-${bIdx}`} value={b.id}>{b.name}</option>
                      ))}
                    </select>
                  </div>
                  <div className="sm:col-span-3">
                    <label className="block text-[9px] text-zinc-500 uppercase tracking-widest mb-1 font-bold">Stage</label>
                    <select
                      value={addStage}
                      onChange={(e) => setAddStage(e.target.value)}
                      className="w-full bg-black border border-zinc-800 rounded px-2 py-1.5 text-zinc-300 focus:outline-none text-xs font-mono"
                    >
                      {availableStages.map((st) => (
                        <option key={st} value={st}>{st}</option>
                      ))}
                    </select>
                  </div>
                  <div className="sm:col-span-4">
                    <label className="block text-[9px] text-zinc-500 uppercase tracking-widest mb-1 font-bold">Guarantee ($)</label>
                    <input
                      type="number"
                      value={addGuarantee}
                      onChange={(e) => setAddGuarantee(e.target.value)}
                      placeholder="e.g. 1000"
                      className="w-full bg-black border border-zinc-800 rounded px-2 py-1.5 text-yellow-400 focus:outline-none text-xs font-mono"
                    />
                  </div>
                </div>

                {promoterViewMode !== 'simple' && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[9px] text-zinc-500 uppercase tracking-widest mb-1 font-bold">Deal Structure</label>
                      <select
                        value={addDealType}
                        onChange={(e) => setAddDealType(e.target.value as any)}
                        className="w-full bg-black border border-zinc-800 rounded px-2 py-1.5 text-zinc-300 focus:outline-none text-xs font-mono"
                      >
                        <option value="flat_guarantee">Flat Guarantee</option>
                        <option value="door_split">Door Split %</option>
                        <option value="guarantee_vs_split">Guarantee vs. % Net Door</option>
                      </select>
                    </div>
                    {addDealType !== 'flat_guarantee' && (
                      <div>
                        <label className="block text-[9px] text-zinc-500 uppercase tracking-widest mb-1 font-bold">Door Split (%)</label>
                        <input
                          type="number"
                          min={0}
                          max={100}
                          value={addSplitPct}
                          onChange={(e) => setAddSplitPct(e.target.value)}
                          placeholder="70"
                          className="w-full bg-black border border-zinc-800 rounded px-2 py-1.5 text-amber-300 focus:outline-none text-xs font-mono"
                        />
                      </div>
                    )}
                  </div>
                )}

                <div className="space-y-4">
                  <div>
                    <label className="block text-[10px] text-zinc-500 uppercase tracking-widest mb-1.5 font-bold">Set Window (Start & End Times)</label>
                    <div className="flex gap-2 items-center">
                      <div className="flex-1">
                        <input
                          type="time"
                          value={addSetStart}
                          onChange={(e) => setAddSetStart(e.target.value)}
                          className="w-full bg-black border border-zinc-800 rounded px-3 py-2 text-yellow-400 focus:outline-none focus:border-yellow-500/50 text-xs font-mono text-center"
                        />
                        <div className="text-[8px] text-zinc-500 text-center mt-1 uppercase tracking-wider">Start</div>
                      </div>
                      <span className="text-zinc-600 font-bold font-mono self-start pt-2">-</span>
                      <div className="flex-1">
                        <input
                          type="time"
                          value={addSetEnd}
                          onChange={(e) => setAddSetEnd(e.target.value)}
                          className="w-full bg-black border border-zinc-800 rounded px-3 py-2 text-yellow-400 focus:outline-none focus:border-yellow-500/50 text-xs font-mono text-center"
                        />
                        <div className="text-[8px] text-zinc-500 text-center mt-1 uppercase tracking-wider">End</div>
                      </div>
                    </div>
                    <div className="text-[10px] text-zinc-400 font-mono mt-1.5 text-center bg-zinc-950 border border-zinc-900/60 py-1 rounded">
                      Selected Set: <span className="text-yellow-400 font-bold">{formatTimeStr(`${addSetStart} - ${addSetEnd}`)}</span>
                    </div>
                  </div>

                  <div>
                    <label className="block text-[10px] text-zinc-500 uppercase tracking-widest mb-1.5 font-bold">Load-In Time</label>
                    <input
                      type="time"
                      value={addLoadIn}
                      onChange={(e) => setAddLoadIn(e.target.value)}
                      className="w-full bg-black border border-zinc-800 rounded px-3 py-2 text-yellow-400 focus:outline-none focus:border-yellow-500/50 text-xs font-mono text-center"
                    />
                    <div className="text-[10px] text-zinc-400 font-mono mt-1.5 text-center bg-zinc-950 border border-zinc-900/60 py-1 rounded">
                      Selected Load-In: <span className="text-yellow-400 font-bold">{formatTimeStr(addLoadIn)}</span>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3 pt-2 items-center justify-center text-center">
                  <div className="flex flex-col items-center">
                    <label className="block text-[9px] text-zinc-500 uppercase tracking-widest mb-1 font-bold">Contract State</label>
                    <select
                      value={addContractState}
                      onChange={(e) => setAddContractState(e.target.value)}
                      className="w-full max-w-[200px] bg-black border border-zinc-800 rounded px-3 py-1.5 text-zinc-400 focus:outline-none text-xs font-mono text-center"
                    >
                      <option value="Pending">Contract: Pending</option>
                      <option value="Issued">Contract: Issued</option>
                      <option value="Signed">Contract: Signed</option>
                    </select>
                  </div>
                  <div className="flex flex-col items-center">
                    <label className="block text-[9px] text-zinc-500 uppercase tracking-widest mb-1 font-bold">Contact Method</label>
                    <select
                      value={addContactMethod}
                      onChange={(e) => setAddContactMethod(e.target.value)}
                      className="w-full max-w-[200px] bg-black border border-zinc-800 rounded px-3 py-1.5 text-zinc-400 focus:outline-none text-xs font-mono text-center"
                    >
                      <option value="Email">Contact via Email</option>
                      <option value="SMS">Contact via SMS</option>
                      <option value="Agent">Contact via Agent</option>
                    </select>
                  </div>
                  <div className="flex flex-col sm:col-span-2 md:col-span-1 items-center justify-center pt-2 sm:pt-0">
                    <label className="text-[9px] text-zinc-500 uppercase tracking-widest font-bold mb-1">Auto-Contract</label>
                    <div className="flex items-center gap-2 bg-black/40 px-3 py-1.5 rounded-lg border border-zinc-900">
                      <input
                        type="checkbox"
                        id="autoContractChk"
                        checked={addAutoContract}
                        onChange={(e) => setAddAutoContract(e.target.checked)}
                        className="w-4 h-4 accent-yellow-500 bg-zinc-800 border-zinc-700 rounded cursor-pointer"
                      />
                      <label htmlFor="autoContractChk" className="text-[10px] text-zinc-400 font-mono cursor-pointer select-none">
                        Enabled
                      </label>
                    </div>
                  </div>
                </div>
                
                <button
                  type="button"
                  onClick={handleAddBand}
                  disabled={!addBandId && !addGuarantee}
                  className="w-full bg-yellow-500/10 hover:bg-yellow-500/20 text-yellow-400 border border-yellow-500/30 rounded py-2 mt-2 text-xs font-bold uppercase tracking-widest transition-all disabled:opacity-50"
                >
                  + ADD ACT
                </button>
              </div>

              {/* Roster List Matrix (Reorderable + Conflict Highlighted) */}
              <div className="space-y-2 mt-4">
                {filteredRosterLineup.length === 0 ? (
                  <div className="text-center py-8 text-zinc-600 text-xs font-mono border border-zinc-900 border-dashed rounded bg-zinc-950/50">
                    No acts added to roster yet.
                  </div>
                ) : (
                  filteredRosterLineup.map((act, index) => {
                    const actConflicts = scheduleAudit.conflictsByActId[act.id] || [];
                    const hasConflict = actConflicts.length > 0;
                    const isHeadliner = index === filteredRosterLineup.length - 1;
                    const isDirectSupport = filteredRosterLineup.length >= 2 && index === filteredRosterLineup.length - 2;
                    return (
                      <div
                        key={`${act.id}-${index}`}
                        draggable
                        onDragStart={() => setDraggedActId(act.id)}
                        onDragOver={(e) => e.preventDefault()}
                        onDrop={() => handleDropBand(act.id)}
                        onDragEnd={() => setDraggedActId(null)}
                        className={`flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-black border rounded-lg p-3 transition-colors group ${
                          hasConflict
                            ? 'border-amber-500/80 bg-amber-950/15 shadow-[0_0_16px_rgba(245,158,11,0.12)]'
                            : draggedActId === act.id
                              ? 'border-yellow-400 opacity-60'
                              : 'border-zinc-800 hover:border-yellow-900/50'
                        }`}
                      >
                        <div className="flex items-start gap-2.5 min-w-0">
                          <div className="flex flex-col items-center gap-0.5 pt-0.5 shrink-0">
                            <GripVertical className="w-3.5 h-3.5 text-zinc-600 cursor-grab active:cursor-grabbing" />
                            <button
                              type="button"
                              onClick={() => handleMoveBand(act.id, -1)}
                              disabled={index === 0}
                              className="p-0.5 text-zinc-500 hover:text-yellow-400 disabled:opacity-25 cursor-pointer"
                              title="Move Earlier"
                            >
                              <ArrowUp className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleMoveBand(act.id, 1)}
                              disabled={index === filteredRosterLineup.length - 1}
                              className="p-0.5 text-zinc-500 hover:text-yellow-400 disabled:opacity-25 cursor-pointer"
                              title="Move Later (Toward Headliner)"
                            >
                              <ArrowDown className="w-3 h-3" />
                            </button>
                          </div>
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-zinc-600 font-mono text-xs font-black">{index + 1}.</span>
                              <span className="text-yellow-100 font-bold text-sm truncate">
                                {act.band_name || act.custom_name || 'TBA Artist'}
                              </span>
                              <span className={`px-1.5 py-0.5 rounded text-[9px] font-mono uppercase tracking-wider border ${
                                isHeadliner
                                  ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                                  : isDirectSupport
                                    ? 'bg-yellow-500/10 text-yellow-400 border-yellow-500/30'
                                    : 'bg-zinc-900 text-zinc-400 border-zinc-800'
                              }`}>
                                {isHeadliner ? 'HEADLINER' : isDirectSupport ? 'DIRECT SUPPORT' : `OPENER ${index + 1}`}
                              </span>
                              {hasConflict && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-500/20 border border-amber-500 text-amber-300 text-[9px] font-mono font-black uppercase tracking-wider">
                                  <AlertTriangle className="w-3 h-3" />
                                  OVERLAP: {actConflicts.join(', ')}
                                </span>
                              )}
                            </div>
                            <div className="flex flex-wrap items-center gap-2.5 mt-1.5">
                              <div className="flex items-center gap-1">
                                <span className="text-[10px] text-zinc-500 font-mono">⌚</span>
                                <input
                                  type="text"
                                  value={act.set_time || ''}
                                  onChange={(e) => handleUpdateActSetTime(act.id, e.target.value)}
                                  className="w-28 bg-zinc-950 border border-zinc-800 rounded px-1.5 py-0.5 text-[10px] font-mono text-yellow-300 focus:outline-none focus:border-amber-500"
                                  title="Edit set window (HH:MM - HH:MM)"
                                />
                                <span className="text-[9px] text-zinc-500 font-mono">({formatTimeStr(act.set_time)})</span>
                              </div>
                              <select
                                value={act.stage || 'Main Stage'}
                                onChange={(e) => handleUpdateActStage(act.id, e.target.value)}
                                className="bg-zinc-950 border border-zinc-800 rounded px-1.5 py-0.5 text-[10px] font-mono text-zinc-300 focus:outline-none"
                              >
                                {availableStages.map((st) => (
                                  <option key={st} value={st}>{st}</option>
                                ))}
                              </select>
                              {(act.load_in || act.load_in_time) && (
                                <span className="text-[10px] text-zinc-500 font-mono">📥 Load-in: {formatTimeStr(act.load_in || act.load_in_time)}</span>
                              )}
                              <span className="text-[10px] text-zinc-500 font-mono">
                                💰 {formatCurrency(Number(act.guarantee_amount ?? act.guarantee ?? 0) || 0, activeCurrency)}
                                {act.deal_type && act.deal_type !== 'flat_guarantee' && (
                                  <span className="text-amber-400/80">
                                    {' '}• {act.deal_type === 'door_split' ? `${act.door_split_percentage || 70}% Door` : `vs ${act.door_split_percentage || 70}% Net`}
                                  </span>
                                )}
                              </span>
                            </div>
                          </div>
                        </div>
                        <div className="flex items-center gap-3 self-end sm:self-center shrink-0">
                          <div className="bg-zinc-900 px-2 py-1 rounded text-[9px] font-mono tracking-wider flex items-center gap-1.5 border border-zinc-800">
                            {act.status === 'accepted' ? (
                              <><span className="text-emerald-400 animate-pulse">🟢</span><span className="text-emerald-400">CONTRACT OK</span></>
                            ) : (
                              <><span className="text-yellow-500">🟡</span><span className="text-yellow-500/70">PENDING SIGNATURE</span></>
                            )}
                          </div>
                          <button type="button" onClick={() => handleRemoveBand(act.id)} className="text-zinc-600 hover:text-red-400 transition-colors cursor-pointer">
                            <Trash className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              {/* Utility Asset */}
              <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
                {onOpenDaySheet && (
                  <button
                    type="button"
                    onClick={() =>
                      onOpenDaySheet({
                        sessionDate,
                        doorsOpen,
                        showStart,
                        curfewTime,
                        capacity: venueCapacity,
                        selectedVenueIndex: workspaceVenueIndex,
                      })
                    }
                    className="text-[10px] text-amber-300 hover:text-black hover:bg-amber-400 flex items-center gap-1.5 uppercase font-mono font-bold tracking-widest border border-amber-500/40 bg-amber-500/10 px-3 py-1.5 rounded transition-all cursor-pointer"
                  >
                    <FileText className="w-3 h-3" />
                    Generate &amp; Push Day Sheet
                  </button>
                )}
                <button 
                  type="button"
                  onClick={copyRunningOrder}
                  className="text-[10px] text-zinc-400 hover:text-yellow-400 flex items-center gap-1.5 uppercase font-mono tracking-widest border border-transparent hover:border-yellow-900/50 bg-zinc-950 px-3 py-1.5 rounded transition-all ml-auto"
                >
                  <Copy className="w-3 h-3" />
                  📋 Copy Running Order to Clipboard
                </button>
              </div>

              {/* Lower Summary Blocks */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-4">
                <div className="bg-zinc-950 border border-zinc-900 p-4 rounded-xl">
                  <div className="text-[10px] text-zinc-500 uppercase tracking-widest font-bold mb-3 border-b border-zinc-800 pb-2">📋 SCHEDULE SUMMARY</div>
                  <div className="flex justify-between text-xs font-mono mb-2">
                    <span className="text-zinc-400">Total Booked Acts</span>
                    <span className="text-yellow-400">{plannerLineup.length}</span>
                  </div>
                  <div className="flex justify-between text-xs font-mono mb-2">
                    <span className="text-zinc-400">Est. Total Runtime (incl. changeovers)</span>
                    <span className="text-yellow-400">{scheduleAudit.totalRuntimeMins} mins</span>
                  </div>
                  <div className="flex justify-between text-xs font-mono">
                    <span className="text-zinc-400">Same-Stage Overlaps</span>
                    <span className={scheduleAudit.conflictPairs.length > 0 ? 'text-amber-400 font-bold' : 'text-emerald-400'}>
                      {scheduleAudit.conflictPairs.length}
                    </span>
                  </div>
                </div>
                <div className={`bg-zinc-950 border p-4 rounded-xl ${
                  scheduleAudit.conflictPairs.length > 0 || scheduleAudit.curfewExceededActs.length > 0
                    ? 'border-amber-500/60 bg-amber-950/10'
                    : 'border-zinc-900'
                }`}>
                  <div className="text-[10px] text-zinc-500 uppercase tracking-widest font-bold mb-3 border-b border-zinc-800 pb-2">⚠️ PRODUCTION CURFEW &amp; CONFLICT ALERTS</div>
                  <div className="text-xs text-zinc-400 font-mono space-y-1.5">
                    <div>Curfew Limit: <span className="text-amber-300 font-bold">{formatTimeStr(curfewTime)}</span></div>
                    {scheduleAudit.conflictPairs.length > 0 && (
                      <div className="text-amber-400 font-bold">
                        ⚠️ {scheduleAudit.conflictPairs.length} stage overlap{scheduleAudit.conflictPairs.length > 1 ? 's' : ''}: {scheduleAudit.conflictPairs.map((c) => `${c.a} / ${c.b} (${c.stage})`).join('; ')}
                      </div>
                    )}
                    {scheduleAudit.curfewExceededActs.length > 0 && (
                      <div className="text-rose-400 font-bold">
                        🚨 Curfew exceeded by: {scheduleAudit.curfewExceededActs.join(', ')}
                      </div>
                    )}
                    {scheduleAudit.preShowStartActs.length > 0 && (
                      <div className="text-amber-300">
                        ⏱️ Starts before doors ({formatTimeStr(doorsOpen)}): {scheduleAudit.preShowStartActs.join(', ')}
                      </div>
                    )}
                    {scheduleAudit.conflictPairs.length === 0 && scheduleAudit.curfewExceededActs.length === 0 && scheduleAudit.preShowStartActs.length === 0 && (
                      <div className="text-emerald-400 font-bold">✅ Zero stage overlaps — schedule is within curfew limits.</div>
                    )}
                  </div>
                </div>
              </div>
            </motion.div>
          )}

          {activeStep === 3 && (
            <motion.div 
              key="step3"
              initial={{ opacity: 0, x: -10 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 10 }}
              className="space-y-6 max-w-4xl mx-auto"
            >
              {/* Financial Data Header Matrix */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div className="bg-zinc-950 border border-zinc-800 p-4 rounded text-center shadow-inner">
                  <div className="text-[10px] text-zinc-500 uppercase tracking-widest mb-1 font-bold">Proposed Budget</div>
                  <div className="text-xl font-mono text-zinc-300">{formatCurrency(proposedBudget, activeCurrency)}</div>
                </div>
                <div className="bg-zinc-950 border border-zinc-800 p-4 rounded text-center shadow-inner">
                  <div className="text-[10px] text-zinc-500 uppercase tracking-widest mb-1 font-bold">Actual Spent</div>
                  <div className="text-xl font-mono text-yellow-500">{formatCurrency(actualSpent, activeCurrency)}</div>
                </div>
                <div className="bg-zinc-950 border border-zinc-800 p-4 rounded text-center shadow-inner">
                  <div className="text-[10px] text-zinc-500 uppercase tracking-widest mb-1 font-bold">Remaining Allocation Reserve</div>
                  <div className={`text-xl font-mono ${remainingReserve < 0 ? 'text-red-500' : 'text-emerald-400'}`}>
                    {formatCurrency(remainingReserve, activeCurrency)}
                  </div>
                </div>
              </div>

              {/* Production Ledger List */}
              <div className="bg-zinc-950 border border-zinc-900 rounded-lg p-4">
                <h3 className="text-xs font-bold uppercase tracking-widest text-yellow-600 mb-4 flex items-center gap-2 border-b border-zinc-800 pb-2">
                  <DollarSign className="w-3.5 h-3.5" /> Production Ledger
                </h3>
                
                <div className="flex flex-wrap md:flex-nowrap gap-2 mb-4">
                   <input
                      type="text"
                      value={newCostName}
                      onChange={(e) => setNewCostName(e.target.value)}
                      placeholder="Expense Name"
                      className="w-full md:w-[50%] bg-black border border-zinc-800 rounded px-3 py-1.5 text-yellow-400 focus:outline-none text-xs font-mono"
                    />
                    <select
                      value={newCostCategory}
                      onChange={(e) => setNewCostCategory(e.target.value)}
                      className="w-full md:w-[30%] bg-black border border-zinc-800 rounded px-3 py-1.5 text-zinc-400 focus:outline-none text-xs font-mono"
                    >
                      <option value="Sound/Audio">Sound/Audio</option>
                      <option value="Marketing">Marketing</option>
                      <option value="Security">Security</option>
                      <option value="Hospitality">Hospitality</option>
                      <option value="Other">Other</option>
                    </select>
                    <input
                      type="number"
                      value={newCostAmount}
                      onChange={(e) => setNewCostAmount(e.target.value)}
                      placeholder={`Amount (${currencySymbol})`}
                      className="w-full md:w-[20%] bg-black border border-zinc-800 rounded px-3 py-1.5 text-yellow-400 focus:outline-none text-xs font-mono"
                    />
                    <button
                      onClick={handleAddCost}
                      disabled={!newCostName || !newCostAmount}
                      className="w-full md:w-auto bg-zinc-800 hover:bg-zinc-700 text-white rounded px-4 py-1.5 text-xs font-bold uppercase tracking-widest transition-all disabled:opacity-50"
                    >
                      ADD
                    </button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-6">
                  {/* Left Side: EXPENSE ALLOCATIONS */}
                  <div className="bg-black/40 border border-zinc-800/50 rounded-lg p-3">
                    <div className="text-[10px] font-mono tracking-widest text-zinc-500 uppercase mb-3 border-b border-zinc-800 pb-2">EXPENSE ALLOCATIONS</div>
                    <div className="space-y-3">
                      {['Sound/Audio', 'Marketing', 'Security', 'Hospitality'].map((cat, idx) => {
                        const catTotal = plannerCostLedger.filter(c => c.category === cat).reduce((sum, c) => sum + parseFloat(c.amount || '0'), 0);
                        const pct = proposedBudget > 0 ? (catTotal / proposedBudget) * 100 : 0;
                        return (
                          <div key={`${cat}-${idx}`}>
                            <div className="flex justify-between text-[10px] font-mono text-zinc-400 mb-1">
                              <span>{cat}</span>
                              <span className="text-yellow-500/80">{formatCurrency(catTotal, activeCurrency)}</span>
                            </div>
                            <div className="w-full bg-zinc-900 rounded-full h-1.5 overflow-hidden">
                              <div className="bg-yellow-500/50 h-1.5 rounded-full" style={{ width: `${Math.min(100, pct)}%` }} />
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  </div>

                  {/* Right Side: SETTLEMENT CHECKLIST */}
                  <PromoterFinancials 
                    items={plannerCostLedger} 
                    plannerLineup={plannerLineup} 
                    handleRemoveCost={handleRemoveCost}
                    currency={activeCurrency}
                  />
                </div>

                {/* Production Day Sheet & Night-of-Show Settlement Drawer Actions */}
                {(onOpenDaySheet || onOpenSettlement) && (
                  <div className="mt-5 pt-4 border-t border-zinc-800 flex flex-wrap items-center justify-between gap-2">
                    <div className="text-[10px] font-mono uppercase tracking-widest text-zinc-500">
                      SHOW OPS PACKETS &amp; SETTLEMENT
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {onOpenDaySheet && (
                        <button
                          type="button"
                          onClick={() =>
                            onOpenDaySheet({
                              sessionDate,
                              doorsOpen,
                              showStart,
                              curfewTime,
                              capacity: venueCapacity,
                              selectedVenueIndex: workspaceVenueIndex,
                            })
                          }
                          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-amber-500/15 hover:bg-amber-500 hover:text-black border border-amber-500/40 text-amber-300 font-mono text-[10px] font-black uppercase tracking-widest transition-all cursor-pointer"
                        >
                          <FileText className="w-3.5 h-3.5" />
                          Generate &amp; Push Day Sheet
                        </button>
                      )}
                      {onOpenSettlement && (
                        <button
                          type="button"
                          onClick={() =>
                            onOpenSettlement({
                              sessionDate,
                              doorsOpen,
                              showStart,
                              curfewTime,
                              capacity: venueCapacity,
                              ticketPrice,
                              proposedBudget,
                              selectedVenueIndex: workspaceVenueIndex,
                            })
                          }
                          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-500/15 hover:bg-emerald-500 hover:text-black border border-emerald-500/40 text-emerald-300 font-mono text-[10px] font-black uppercase tracking-widest transition-all cursor-pointer"
                        >
                          <Receipt className="w-3.5 h-3.5" />
                          Night-of-Show Settlement
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Execution Finalizer */}
      <div className="pt-4 border-t border-zinc-900 flex flex-col sm:flex-row gap-3 relative z-10 bg-neutral-950 shrink-0">
        <button
          type="button"
          onClick={(e) => handleCalendarPlannerSubmit(e, buildWorkspacePayload('draft'))}
          className="flex-1 bg-zinc-900/40 border border-zinc-800 text-zinc-400 hover:text-yellow-300 text-xs font-mono px-4 py-3 rounded-lg hover:bg-zinc-800 transition-colors uppercase tracking-widest cursor-pointer"
        >
          💾 SAVE AS A DRAFT
        </button>
        <button
          type="button"
          onClick={(e) => handleCalendarPlannerSubmit(e, buildWorkspacePayload('active'))}
          className="flex-[2] bg-yellow-500 hover:bg-yellow-400 text-neutral-950 font-bold font-mono text-xs py-3 px-6 rounded-lg uppercase tracking-widest transition-all shadow-[0_0_20px_rgba(234,179,8,0.15)] hover:shadow-[0_0_30px_rgba(234,179,8,0.3)] cursor-pointer"
        >
          ⚡ CONFIRM EVENT AND SEND CONTRACTS
        </button>
      </div>
    </div>
  );
}
