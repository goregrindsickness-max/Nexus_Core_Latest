import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  ArrowLeft,
  Save,
  Plus,
  Trash2,
  Edit2,
  ChevronUp,
  ChevronDown,
  Music,
  Copy,
  Clock,
  Check,
  X,
  ListMusic,
  Search,
  Flame,
  Zap,
  Printer,
  Maximize2,
  Sun,
  Moon,
  Layers,
} from 'lucide-react';
import { Show } from '../../../types';
import { getSupabase } from '../../../supabase';
import { motion, AnimatePresence } from 'motion/react';
import StagePlotBuilder from './StagePlotBuilder';
import {
  computeStagePacingSummary,
  formatDurationMMSS,
  formatSetlistForClipboard,
  getScopedRehearsalStorageKey,
  getScopedSetlistsStorageKey,
  getScopedSongBankStorageKey,
  readScopedMasterSongs,
  readScopedSetlistsMap,
  resolveSetlistBandScopeKey,
} from '../../../utils/setlistHelpers';

export interface SetlistSong {
  id: string;
  name: string;
  minutes: number;
  seconds: number;
  vibe?: string;
  tuningBpm?: string;
  stageNotes?: string;
  guestTag?: string;
}

export interface Setlist {
  showId: string;
  band_id?: string;
  allottedMinutes: number;
  allottedSeconds: number;
  songs: SetlistSong[];
  client_id?: string;
  is_synced?: boolean;
}

export type VibeType =
  | 'opener'
  | 'heavy'
  | 'groove'
  | 'atmospheric'
  | 'anthem'
  | 'closer'
  | 'instrumental'
  | 'interlude'
  | 'mid-pace'
  | 'break';

export const VIBE_KEYS = [
  'opener',
  'heavy',
  'groove',
  'atmospheric',
  'anthem',
  'closer',
  'instrumental',
  'interlude',
  'mid-pace',
] as const;

export type SelectableVibeKey = (typeof VIBE_KEYS)[number];

const VIBE_META: Record<
  SelectableVibeKey,
  {
    label: string;
    icon: string;
    textClass: string;
    bgClass: string;
    borderClass: string;
    activeButtonClass: string;
  }
> = {
  opener: {
    label: 'OPENER',
    icon: '🔥',
    textClass: 'text-rose-300',
    bgClass: 'bg-rose-950/30',
    borderClass: 'border-rose-500/35',
    activeButtonClass: 'bg-rose-500/20 text-rose-200 border-rose-500/60',
  },
  heavy: {
    label: 'BRUTAL',
    icon: '💀',
    textClass: 'text-purple-300',
    bgClass: 'bg-purple-950/30',
    borderClass: 'border-purple-500/35',
    activeButtonClass: 'bg-purple-500/20 text-purple-200 border-purple-500/60',
  },
  groove: {
    label: 'GROOVE',
    icon: '⚡',
    textClass: 'text-amber-300',
    bgClass: 'bg-amber-950/30',
    borderClass: 'border-amber-500/35',
    activeButtonClass: 'bg-amber-500/20 text-amber-200 border-amber-500/60',
  },
  atmospheric: {
    label: 'SYNTH',
    icon: '🌌',
    textClass: 'text-cyan-300',
    bgClass: 'bg-cyan-950/30',
    borderClass: 'border-cyan-500/35',
    activeButtonClass: 'bg-cyan-500/20 text-cyan-200 border-cyan-500/60',
  },
  anthem: {
    label: 'ANTHEM',
    icon: '👑',
    textClass: 'text-emerald-300',
    bgClass: 'bg-emerald-950/30',
    borderClass: 'border-emerald-500/35',
    activeButtonClass: 'bg-emerald-500/20 text-emerald-200 border-emerald-500/60',
  },
  closer: {
    label: 'CLOSER',
    icon: '🔒',
    textClass: 'text-indigo-300',
    bgClass: 'bg-indigo-950/30',
    borderClass: 'border-indigo-500/35',
    activeButtonClass: 'bg-indigo-500/20 text-indigo-200 border-indigo-500/60',
  },
  instrumental: {
    label: 'INST',
    icon: '🎻',
    textClass: 'text-violet-300',
    bgClass: 'bg-violet-950/30',
    borderClass: 'border-violet-500/35',
    activeButtonClass: 'bg-violet-500/20 text-violet-200 border-violet-500/60',
  },
  interlude: {
    label: 'INTER',
    icon: '⏳',
    textClass: 'text-pink-300',
    bgClass: 'bg-pink-950/30',
    borderClass: 'border-pink-500/35',
    activeButtonClass: 'bg-pink-500/20 text-pink-200 border-pink-500/60',
  },
  'mid-pace': {
    label: 'MID',
    icon: '🥁',
    textClass: 'text-sky-300',
    bgClass: 'bg-sky-950/30',
    borderClass: 'border-sky-500/35',
    activeButtonClass: 'bg-sky-500/20 text-sky-200 border-sky-500/60',
  },
};

function getVibeMeta(vibe?: string) {
  if (!vibe) return null;
  const key = vibe as SelectableVibeKey;
  return VIBE_META[key] || VIBE_META.heavy;
}

export interface RehearsalSetlistTemplate {
  id: string;
  name: string;
  defaultMinutes: number;
}

const DEFAULT_REHEARSAL_TEMPLATES: RehearsalSetlistTemplate[] = [
  { id: 'rehearsal_30m_support', name: '30-Min Support Set', defaultMinutes: 30 },
];

function readScopedRehearsalTemplates(activeBandId?: string): RehearsalSetlistTemplate[] {
  const key = getScopedRehearsalStorageKey(activeBandId);
  try {
    const saved = localStorage.getItem(key);
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch (_) {}
  return DEFAULT_REHEARSAL_TEMPLATES;
}

export interface MasterSong {
  id: string;
  band_id?: string;
  name: string;
  minutes: number;
  seconds: number;
  vibe?: string;
  tuningBpm?: string;
}

interface SetlistsViewProps {
  shows: Show[];
  onBack: () => void;
  triggerNotification: (msg: string) => void;
  addLog: (msg: string) => void;
  bandName?: string;
  activeBandId?: string;
  embedded?: boolean;
}

export default function SetlistsView({
  shows,
  onBack,
  triggerNotification,
  addLog,
  bandName = 'Artist',
  activeBandId = '',
  embedded = false,
}: SetlistsViewProps) {
  const bandScopeKey = resolveSetlistBandScopeKey(activeBandId);
  const loadedScopeRef = useRef<string>(bandScopeKey);

  // Filter out community shows unless the band created them or was explicitly added to them
  const [activeSubTab, setActiveSubTab] = useState<'setlist' | 'stage_plot'>('setlist');

  const eligibleShows = useMemo(() => {
    const currentBandName = (bandName || '').trim().toLowerCase();
    const currentBandId = (activeBandId || '').trim();

    return (shows || []).filter((show) => {
      if (currentBandId && show.band_id === currentBandId) {
        return true;
      }

      const isBandAddedToShow = (() => {
        if (
          currentBandId &&
          Array.isArray(show.collaborator_ids) &&
          show.collaborator_ids.includes(currentBandId)
        ) {
          return true;
        }
        if (!currentBandName) return false;
        const title = (show.name || '').toLowerCase();
        const festival = (show.festival_name || '').toLowerCase();
        if (title.includes(currentBandName) || festival.includes(currentBandName)) {
          return true;
        }
        if (
          typeof show.support_bands === 'string' &&
          show.support_bands.toLowerCase().includes(currentBandName)
        ) {
          return true;
        }
        if (Array.isArray(show.support_lineup)) {
          const matchInSupport = show.support_lineup.some((item: any) => {
            if (typeof item === 'string') return item.toLowerCase().includes(currentBandName);
            if (item && typeof item === 'object') {
              const nameStr = (item.name || item.band_name || item.act || '').toLowerCase();
              return nameStr.includes(currentBandName);
            }
            return false;
          });
          if (matchInSupport) return true;
        }
        const anyShow = show as any;
        if (Array.isArray(anyShow.acts)) {
          const matchActs = anyShow.acts.some((act: any) => {
            if (typeof act === 'string') return act.toLowerCase().includes(currentBandName);
            if (act && typeof act === 'object') {
              const nameStr = (act.name || act.band_name || act.title || '').toLowerCase();
              return nameStr.includes(currentBandName);
            }
            return false;
          });
          if (matchActs) return true;
        }
        if (
          typeof anyShow.lineup === 'string' &&
          anyShow.lineup.toLowerCase().includes(currentBandName)
        ) {
          return true;
        }
        if (
          typeof anyShow.headliner === 'string' &&
          anyShow.headliner.toLowerCase().includes(currentBandName)
        ) {
          return true;
        }
        return false;
      })();

      if (isBandAddedToShow) return true;

      const isCommunityOnly =
        show.is_community_submitted === true ||
        (typeof show.id === 'string' && show.id.startsWith('sh_comm_')) ||
        (show.band_id &&
          (show.band_id === 'community_hub' || show.band_id.startsWith('community')));

      if (isCommunityOnly) return false;

      return !show.band_id || show.band_id === currentBandId;
    });
  }, [shows, bandName, activeBandId]);

  const [rehearsalTemplates, setRehearsalTemplates] = useState<RehearsalSetlistTemplate[]>(() =>
    readScopedRehearsalTemplates(activeBandId)
  );
  const [isCreatingRehearsal, setIsCreatingRehearsal] = useState(false);
  const [newRehearsalName, setNewRehearsalName] = useState('');
  const [newRehearsalMinutes, setNewRehearsalMinutes] = useState(30);
  const [bindTargetShowId, setBindTargetShowId] = useState('');

  const [selectedShowId, setSelectedShowId] = useState<string>(() => {
    const initialTpls = readScopedRehearsalTemplates(activeBandId);
    return initialTpls[0]?.id || DEFAULT_REHEARSAL_TEMPLATES[0].id;
  });

  // Strictly band-scoped Master Song Bank & Setlists
  const [masterSongs, setMasterSongs] = useState<MasterSong[]>(() =>
    readScopedMasterSongs(activeBandId)
  );
  const [setlists, setSetlists] = useState<Record<string, Setlist>>(() =>
    readScopedSetlistsMap(activeBandId)
  );

  // UI states
  const [isSongBankCollapsed, setIsSongBankCollapsed] = useState(false);
  const [isAddTrackOpen, setIsAddTrackOpen] = useState<boolean>(
    () => readScopedMasterSongs(activeBandId).length === 0
  );
  const [isTimelineCollapsed, setIsTimelineCollapsed] = useState(true);
  const [isStageViewOpen, setIsStageViewOpen] = useState(false);
  const [stageViewTheme, setStageViewTheme] = useState<'dark' | 'print'>('dark');
  const [justCopied, setJustCopied] = useState(false);

  // Inline editing state for Master Song Bank
  const [editingMasterId, setEditingMasterId] = useState<string | null>(null);
  const [editMasterName, setEditMasterName] = useState('');
  const [editMasterMin, setEditMasterMin] = useState(4);
  const [editMasterSec, setEditMasterSec] = useState(0);
  const [editMasterVibe, setEditMasterVibe] = useState<VibeType | undefined>(undefined);
  const [editMasterTuningBpm, setEditMasterTuningBpm] = useState('');

  // Drag and drop tracking
  const [draggingIndex, setDraggingIndex] = useState<number | null>(null);

  // New Master track form
  const [newMasterName, setNewMasterName] = useState('');
  const [newMasterMin, setNewMasterMin] = useState(4);
  const [newMasterSec, setNewMasterSec] = useState(0);
  const [newMasterVibe, setNewMasterVibe] = useState<VibeType | undefined>(undefined);
  const [newMasterTuningBpm, setNewMasterTuningBpm] = useState('');

  // Search filter for master song bank
  const [searchQuery, setSearchQuery] = useState('');

  // Inline editing inside active setlist
  const [editingSongInSetId, setEditingSongInSetId] = useState<string | null>(null);
  const [editSongName, setEditSongName] = useState('');
  const [editSongMin, setEditSongMin] = useState(0);
  const [editSongSec, setEditSongSec] = useState(0);
  const [editSongTuningBpm, setEditSongTuningBpm] = useState('');
  const [editSongStageNotes, setEditSongStageNotes] = useState('');
  const [editSongGuestTag, setEditSongGuestTag] = useState('');

  // Swap band state immediately when activeBandId switches (strict band isolation)
  useEffect(() => {
    if (loadedScopeRef.current !== bandScopeKey) {
      loadedScopeRef.current = bandScopeKey;
      const nextSongs = readScopedMasterSongs(activeBandId);
      const nextTemplates = readScopedRehearsalTemplates(activeBandId);
      setRehearsalTemplates(nextTemplates);
      setMasterSongs(nextSongs);
      setSetlists(readScopedSetlistsMap(activeBandId));
      setSelectedShowId(nextTemplates[0]?.id || DEFAULT_REHEARSAL_TEMPLATES[0].id);
      setIsAddTrackOpen(nextSongs.length === 0);
      setIsCreatingRehearsal(false);
      setEditingMasterId(null);
      setEditingSongInSetId(null);
      setIsStageViewOpen(false);
      setSearchQuery('');
      setBindTargetShowId('');
    }
  }, [bandScopeKey, activeBandId]);

  // Persist per-band rehearsal templates
  useEffect(() => {
    if (loadedScopeRef.current !== bandScopeKey) return;
    try {
      localStorage.setItem(getScopedRehearsalStorageKey(activeBandId), JSON.stringify(rehearsalTemplates));
    } catch (_) {}
  }, [rehearsalTemplates, bandScopeKey, activeBandId]);

  // Persist per-band master song bank
  useEffect(() => {
    if (loadedScopeRef.current !== bandScopeKey) return;
    try {
      const scoped = activeBandId
        ? masterSongs.map((m) => ({ ...m, band_id: m.band_id || activeBandId }))
        : masterSongs;
      localStorage.setItem(getScopedSongBankStorageKey(activeBandId), JSON.stringify(scoped));
    } catch (_) {}
  }, [masterSongs, bandScopeKey, activeBandId]);

  // Persist per-band setlists map
  useEffect(() => {
    if (loadedScopeRef.current !== bandScopeKey) return;
    try {
      localStorage.setItem(getScopedSetlistsStorageKey(activeBandId), JSON.stringify(setlists));
    } catch (_) {}
  }, [setlists, bandScopeKey, activeBandId]);

  // Pre-select first eligible show or standalone rehearsal template
  useEffect(() => {
    const isSelectedRehearsal = rehearsalTemplates.some((r) => r.id === selectedShowId);
    const isSelectedEligibleShow = eligibleShows.some((s) => s.id === selectedShowId);
    if (isSelectedRehearsal || isSelectedEligibleShow) return;

    if (eligibleShows && eligibleShows.length > 0) {
      const today = new Date().toISOString().split('T')[0];
      const nextShow = eligibleShows.find((s) => s.date >= today) || eligibleShows[0];
      setSelectedShowId(nextShow.id);
    } else if (rehearsalTemplates.length > 0) {
      setSelectedShowId(rehearsalTemplates[0].id);
    }
  }, [eligibleShows, rehearsalTemplates, selectedShowId]);

  // Band-scoped Supabase sync
  useEffect(() => {
    const syncWithSupabase = async () => {
      const supabase = getSupabase();
      if (!supabase || !navigator.onLine || !activeBandId) return;

      try {
        const { data: repData, error: repErr } = await supabase
          .from('repertoire_songs')
          .select('id, name, minutes, seconds, band_id')
          .eq('band_id', activeBandId)
          .order('name', { ascending: true })
          .limit(100);

        if (!repErr && repData && repData.length > 0) {
          setMasterSongs((prev) => {
            const localMetaById = new Map(prev.map((p) => [p.id, p]));
            return repData.map((d: any) => {
              const existing = localMetaById.get(d.id);
              return {
                id: d.id,
                band_id: d.band_id || activeBandId,
                name: d.name,
                minutes: d.minutes,
                seconds: d.seconds,
                vibe: existing?.vibe,
                tuningBpm: existing?.tuningBpm,
              };
            });
          });
          addLog(`Synchronized ${repData.length} repertoire tracks for active band.`);
        }

        const { data: setlistsData, error: setlistsErr } = await supabase
          .from('setlists')
          .select('id, show_id, allotted_minutes, allotted_seconds, songs, band_id')
          .eq('band_id', activeBandId)
          .limit(60);

        if (!setlistsErr && setlistsData && setlistsData.length > 0) {
          const mappedLists: Record<string, Setlist> = {};
          setlistsData.forEach((d: any) => {
            mappedLists[d.show_id] = {
              showId: d.show_id,
              band_id: d.band_id || activeBandId,
              allottedMinutes: d.allotted_minutes,
              allottedSeconds: d.allotted_seconds,
              songs: d.songs || [],
              is_synced: true,
            };
          });
          setSetlists((prev) => ({
            ...prev,
            ...mappedLists,
          }));
        }
      } catch (err) {
        console.error('Supabase band-scoped setlist sync error:', err);
      }
    };

    void syncWithSupabase();
  }, [activeBandId]);

  // Tactile Audio Feedback
  const playSetlistSynthSound = (
    type: 'add' | 'click' | 'delete' | 'success' | 'reorder' | 'edit'
  ) => {
    try {
      const ctx = new (window.AudioContext || (window as any).webkitAudioContext)();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.connect(gain);
      gain.connect(ctx.destination);

      if (type === 'click') {
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(440, ctx.currentTime);
        osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.07);
        gain.gain.setValueAtTime(0.05, ctx.currentTime);
        gain.gain.linearRampToValueAtTime(0.001, ctx.currentTime + 0.09);
        osc.start();
        osc.stop(ctx.currentTime + 0.09);
      } else if (type === 'edit') {
        osc.type = 'sine';
        osc.frequency.setValueAtTime(554.37, ctx.currentTime);
        osc.frequency.setValueAtTime(659.25, ctx.currentTime + 0.05);
        gain.gain.setValueAtTime(0.05, ctx.currentTime);
        gain.gain.linearRampToValueAtTime(0.001, ctx.currentTime + 0.11);
        osc.start();
        osc.stop(ctx.currentTime + 0.11);
      } else if (type === 'reorder') {
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(587.33, ctx.currentTime);
        osc.frequency.exponentialRampToValueAtTime(392.0, ctx.currentTime + 0.09);
        gain.gain.setValueAtTime(0.06, ctx.currentTime);
        gain.gain.linearRampToValueAtTime(0.001, ctx.currentTime + 0.11);
        osc.start();
        osc.stop(ctx.currentTime + 0.11);
      } else if (type === 'add') {
        osc.type = 'sine';
        osc.frequency.setValueAtTime(523.25, ctx.currentTime);
        osc.frequency.setValueAtTime(783.99, ctx.currentTime + 0.1);
        gain.gain.setValueAtTime(0.07, ctx.currentTime);
        gain.gain.linearRampToValueAtTime(0.001, ctx.currentTime + 0.22);
        osc.start();
        osc.stop(ctx.currentTime + 0.22);
      } else if (type === 'delete') {
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(349.23, ctx.currentTime);
        osc.frequency.linearRampToValueAtTime(174.61, ctx.currentTime + 0.15);
        gain.gain.setValueAtTime(0.03, ctx.currentTime);
        gain.gain.linearRampToValueAtTime(0.001, ctx.currentTime + 0.17);
        osc.start();
        osc.stop(ctx.currentTime + 0.17);
      } else if (type === 'success') {
        osc.type = 'sine';
        osc.frequency.setValueAtTime(587.33, ctx.currentTime);
        osc.frequency.setValueAtTime(880.0, ctx.currentTime + 0.12);
        gain.gain.setValueAtTime(0.07, ctx.currentTime);
        gain.gain.linearRampToValueAtTime(0.001, ctx.currentTime + 0.26);
        osc.start();
        osc.stop(ctx.currentTime + 0.26);
      }
    } catch (_) {}
  };

  const activeRehearsalTemplate =
    rehearsalTemplates.find((r) => r.id === selectedShowId) || null;
  const isRehearsalSetlist = Boolean(
    activeRehearsalTemplate || selectedShowId.startsWith('rehearsal_')
  );

  const activeSetlist: Setlist = setlists[selectedShowId] || {
    showId: selectedShowId,
    ...(activeBandId ? { band_id: activeBandId } : {}),
    allottedMinutes: activeRehearsalTemplate?.defaultMinutes ?? 60,
    allottedSeconds: 0,
    songs: [],
    is_synced: true,
  };

  const selectedShow = eligibleShows.find((s) => s.id === selectedShowId);
  const activeSetlistTitle = isRehearsalSetlist
    ? activeRehearsalTemplate?.name || 'REHEARSAL SETLIST'
    : selectedShow?.festival_name || selectedShow?.name || "TODAY'S SETLIST";

  // Drag and drop handlers
  const handleDragStart = (e: React.DragEvent, index: number) => {
    e.dataTransfer.setData('text/plain', index.toString());
    e.dataTransfer.effectAllowed = 'move';
    setDraggingIndex(index);
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
  };

  const handleDrop = (e: React.DragEvent, targetIndex: number) => {
    e.preventDefault();
    const sourceIndexStr = e.dataTransfer.getData('text/plain');
    if (sourceIndexStr === '') return;
    const sourceIndex = parseInt(sourceIndexStr, 10);
    if (sourceIndex === targetIndex) return;

    const list = [...activeSetlist.songs];
    const draggedItem = list[sourceIndex];
    list.splice(sourceIndex, 1);
    list.splice(targetIndex, 0, draggedItem);

    updateActiveSetlist({ songs: list });
    playSetlistSynthSound('reorder');
    addLog(`Setlist reordered: moved slot ${sourceIndex + 1} to ${targetIndex + 1}`);
  };

  const handleCreateRehearsalSetlist = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newRehearsalName.trim();
    if (!trimmed) return;
    const id = `rehearsal_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    const mins = Math.max(5, Math.min(300, Number(newRehearsalMinutes) || 30));
    const nextTpl: RehearsalSetlistTemplate = { id, name: trimmed, defaultMinutes: mins };
    setRehearsalTemplates((prev) => [...prev, nextTpl]);
    setSetlists((prev) => ({
      ...prev,
      [id]: {
        showId: id,
        ...(activeBandId ? { band_id: activeBandId } : {}),
        allottedMinutes: mins,
        allottedSeconds: 0,
        songs: [],
        is_synced: true,
      },
    }));
    setSelectedShowId(id);
    setNewRehearsalName('');
    setNewRehearsalMinutes(30);
    setIsCreatingRehearsal(false);
    playSetlistSynthSound('success');
    triggerNotification(`Created rehearsal setlist "${trimmed}" (${mins}:00).`);
  };

  const handleDeleteRehearsalSetlist = (templateId: string) => {
    if (rehearsalTemplates.length <= 1) {
      triggerNotification('Keep at least one rehearsal setlist template.');
      return;
    }
    const remaining = rehearsalTemplates.filter((r) => r.id !== templateId);
    setRehearsalTemplates(remaining);
    setSetlists((prev) => {
      const next = { ...prev };
      delete next[templateId];
      return next;
    });
    if (selectedShowId === templateId) {
      setSelectedShowId(remaining[0]?.id || eligibleShows[0]?.id || '');
    }
    playSetlistSynthSound('delete');
    triggerNotification('Removed rehearsal setlist.');
  };

  const handleBindRehearsalToShow = (targetShowId: string) => {
    if (!targetShowId) return;
    const targetShow = eligibleShows.find((s) => s.id === targetShowId);
    if (!targetShow) return;

    const copiedSongs = activeSetlist.songs.map((s) => ({
      ...s,
      id: 'ss_' + Math.random().toString(36).substring(2, 9),
    }));

    const boundSetlist: Setlist = {
      showId: targetShowId,
      ...(activeBandId ? { band_id: activeBandId } : {}),
      allottedMinutes: activeSetlist.allottedMinutes,
      allottedSeconds: activeSetlist.allottedSeconds,
      songs: copiedSongs,
      is_synced: true,
    };

    setSetlists((prev) => ({
      ...prev,
      [targetShowId]: boundSetlist,
    }));

    const supabase = getSupabase();
    if (supabase && navigator.onLine) {
      supabase
        .from('setlists')
        .upsert({
          show_id: targetShowId,
          ...(activeBandId ? { band_id: activeBandId } : {}),
          allotted_minutes: boundSetlist.allottedMinutes,
          allotted_seconds: boundSetlist.allottedSeconds,
          songs: boundSetlist.songs,
        })
        .then(({ error }) => {
          if (error) console.error('Supabase bind setlist upsert error:', error);
        });
    }

    setBindTargetShowId('');
    setSelectedShowId(targetShowId);
    playSetlistSynthSound('success');
    triggerNotification(
      `Bound "${activeRehearsalTemplate?.name || 'Rehearsal Setlist'}" to ${
        targetShow.festival_name || targetShow.name
      }.`
    );
  };

  const updateActiveSetlist = (updatedFields: Partial<Setlist>) => {
    const effectiveId = selectedShowId || rehearsalTemplates[0]?.id;
    if (!effectiveId) return;
    setSetlists((prev) => {
      const current = prev[effectiveId] || {
        showId: effectiveId,
        ...(activeBandId ? { band_id: activeBandId } : {}),
        allottedMinutes: activeRehearsalTemplate?.defaultMinutes ?? 60,
        allottedSeconds: 0,
        songs: [],
      };
      const updated: Setlist = {
        ...current,
        ...updatedFields,
        ...(activeBandId ? { band_id: activeBandId } : {}),
        is_synced: navigator.onLine,
      };

      const supabase = getSupabase();
      if (supabase && navigator.onLine && !effectiveId.startsWith('rehearsal_')) {
        supabase
          .from('setlists')
          .upsert({
            show_id: effectiveId,
            ...(activeBandId ? { band_id: activeBandId } : {}),
            allotted_minutes: updated.allottedMinutes,
            allotted_seconds: updated.allottedSeconds,
            songs: updated.songs,
          })
          .then(({ error }) => {
            if (error) console.error('Supabase setlist upsert error:', error);
          });
      }

      return {
        ...prev,
        [effectiveId]: updated,
      };
    });
  };

  const handleAddMasterToSetlist = (mSong: MasterSong) => {
    if (!selectedShowId && rehearsalTemplates[0]?.id) {
      setSelectedShowId(rehearsalTemplates[0].id);
    }
    const newSong: SetlistSong = {
      id: 'ss_' + Math.random().toString(36).substring(2, 9),
      name: mSong.name,
      minutes: mSong.minutes,
      seconds: mSong.seconds,
      vibe: mSong.vibe || 'heavy',
      ...(mSong.tuningBpm ? { tuningBpm: mSong.tuningBpm } : {}),
    };
    updateActiveSetlist({
      songs: [...activeSetlist.songs, newSong],
    });
    playSetlistSynthSound('add');
    addLog(`Added "${mSong.name}" to active setlist.`);
  };

  const handleAddBreak = () => {
    if (!selectedShowId && rehearsalTemplates[0]?.id) {
      setSelectedShowId(rehearsalTemplates[0].id);
    }
    const newBreak: SetlistSong = {
      id: 'ss_break_' + Math.random().toString(36).substring(2, 9),
      name: 'BREAK / INTERMISSION',
      minutes: 2,
      seconds: 0,
      vibe: 'break',
    };
    updateActiveSetlist({
      songs: [...activeSetlist.songs, newBreak],
    });
    playSetlistSynthSound('add');
  };

  const handleCreateMasterSong = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = newMasterName.trim();
    if (!trimmedName) return;

    if (masterSongs.some((m) => m.name.toLowerCase() === trimmedName.toLowerCase())) {
      triggerNotification('Song Bank already contains this track.');
      return;
    }

    const newM: MasterSong = {
      id: 'm_' + Math.random().toString(36).substring(2, 9),
      ...(activeBandId ? { band_id: activeBandId } : {}),
      name: trimmedName,
      minutes: Math.max(0, Number(newMasterMin) || 0),
      seconds: Math.max(0, Math.min(59, Number(newMasterSec) || 0)),
      vibe: newMasterVibe,
      ...(newMasterTuningBpm.trim() ? { tuningBpm: newMasterTuningBpm.trim() } : {}),
    };

    const supabase = getSupabase();
    if (supabase && navigator.onLine) {
      try {
        await supabase.from('repertoire_songs').insert({
          id: newM.id,
          ...(activeBandId ? { band_id: activeBandId } : {}),
          name: newM.name,
          minutes: newM.minutes,
          seconds: newM.seconds,
        });
      } catch (err) {
        console.error('Supabase repertoire write error:', err);
      }
    }

    setMasterSongs((prev) => [newM, ...prev]);
    setNewMasterName('');
    setNewMasterMin(4);
    setNewMasterSec(0);
    setNewMasterVibe(undefined);
    setNewMasterTuningBpm('');
    setIsAddTrackOpen(false);
    playSetlistSynthSound('success');
    triggerNotification(`Registered "${newM.name}" in Song Bank.`);
  };

  const handleDeleteMasterSong = async (id: string, name: string) => {
    const supabase = getSupabase();
    if (supabase && navigator.onLine) {
      try {
        await supabase.from('repertoire_songs').delete().eq('id', id);
      } catch (err) {
        console.error('Supabase repertoire delete error:', err);
      }
    }
    setMasterSongs((prev) => prev.filter((m) => m.id !== id));
    playSetlistSynthSound('delete');
    addLog(`Removed "${name}" from Song Bank.`);
  };

  const handleDeleteFromSetlist = (songId: string) => {
    updateActiveSetlist({
      songs: activeSetlist.songs.filter((s) => s.id !== songId),
    });
    playSetlistSynthSound('delete');
  };

  const handleMoveSong = (index: number, direction: 'up' | 'down') => {
    const list = [...activeSetlist.songs];
    if (direction === 'up' && index > 0) {
      const temp = list[index];
      list[index] = list[index - 1];
      list[index - 1] = temp;
    } else if (direction === 'down' && index < list.length - 1) {
      const temp = list[index];
      list[index] = list[index + 1];
      list[index + 1] = temp;
    }
    updateActiveSetlist({ songs: list });
    playSetlistSynthSound('reorder');
  };

  const handleCopySetlistFromShow = (fromShowId: string) => {
    const source = setlists[fromShowId];
    if (!source || source.songs.length === 0) {
      triggerNotification('The selected source show has an empty setlist.');
      return;
    }
    const copiedSongs = source.songs.map((s) => ({
      ...s,
      id: 'ss_' + Math.random().toString(36).substring(2, 9),
    }));
    updateActiveSetlist({
      allottedMinutes: source.allottedMinutes,
      allottedSeconds: source.allottedSeconds,
      songs: copiedSongs,
    });
    playSetlistSynthSound('success');
    triggerNotification('Cloned setlist sequence.');
  };

  const handleEditMasterSong = (song: MasterSong) => {
    setEditingMasterId(song.id);
    setEditMasterName(song.name);
    setEditMasterMin(song.minutes);
    setEditMasterSec(song.seconds);
    setEditMasterVibe((song.vibe as any) || undefined);
    setEditMasterTuningBpm(song.tuningBpm || '');
  };

  const saveEditingMasterSong = () => {
    if (!editingMasterId) return;
    const originalM = masterSongs.find((m) => m.id === editingMasterId);
    const trimmedTuning = editMasterTuningBpm.trim();

    const updatedSongs = masterSongs.map((m) => {
      if (m.id === editingMasterId) {
        return {
          ...m,
          name: editMasterName.trim() || m.name,
          minutes: Math.max(0, editMasterMin),
          seconds: Math.max(0, Math.min(59, editMasterSec)),
          vibe: editMasterVibe,
          tuningBpm: trimmedTuning || undefined,
        };
      }
      return m;
    });

    const updatedActiveSongs = activeSetlist.songs.map((s) => {
      if (originalM && s.name.toLowerCase() === originalM.name.toLowerCase()) {
        return {
          ...s,
          name: editMasterName.trim() || s.name,
          minutes: Math.max(0, editMasterMin),
          seconds: Math.max(0, Math.min(59, editMasterSec)),
          vibe: editMasterVibe,
          tuningBpm: trimmedTuning || undefined,
        };
      }
      return s;
    });

    setMasterSongs(updatedSongs);
    updateActiveSetlist({ songs: updatedActiveSongs });
    setEditingMasterId(null);
    playSetlistSynthSound('success');
  };

  const startEditingSetlistSong = (song: SetlistSong) => {
    setEditingSongInSetId(song.id);
    setEditSongName(song.name);
    setEditSongMin(song.minutes);
    setEditSongSec(song.seconds);
    setEditSongTuningBpm(song.tuningBpm || '');
    setEditSongStageNotes(song.stageNotes || '');
    setEditSongGuestTag(song.guestTag || '');
    playSetlistSynthSound('edit');
  };

  const saveEditingSetlistSong = () => {
    if (!editingSongInSetId) return;
    const trimmedTuning = editSongTuningBpm.trim();
    const trimmedStageNotes = editSongStageNotes.trim();
    const trimmedGuestTag = editSongGuestTag.trim();
    const list = activeSetlist.songs.map((s) => {
      if (s.id === editingSongInSetId) {
        return {
          ...s,
          name: editSongName.trim() || s.name,
          minutes: Math.max(0, editSongMin),
          seconds: Math.max(0, Math.min(59, editSongSec)),
          tuningBpm: trimmedTuning || undefined,
          stageNotes: trimmedStageNotes || undefined,
          guestTag: trimmedGuestTag || undefined,
        };
      }
      return s;
    });
    updateActiveSetlist({ songs: list });
    setEditingSongInSetId(null);
    playSetlistSynthSound('success');
  };

  // Calculations
  const totalSeconds = activeSetlist.songs.reduce(
    (acc, s) => acc + s.minutes * 60 + s.seconds,
    0
  );
  const allottedSecondsTotal =
    activeSetlist.allottedMinutes * 60 + activeSetlist.allottedSeconds;
  const remainingSecondsTotal = allottedSecondsTotal - totalSeconds;
  const pacing = computeStagePacingSummary(totalSeconds, allottedSecondsTotal);

  const filteredMasterSongs = masterSongs.filter((m) => {
    const isAlreadySlotted = (activeSetlist.songs || []).some(
      (s) => s.name.toLowerCase() === m.name.toLowerCase()
    );
    const matchesSearch =
      m.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (m.tuningBpm || '').toLowerCase().includes(searchQuery.toLowerCase());
    return !isAlreadySlotted && matchesSearch;
  });

  const handleCopySetlistText = async () => {
    if (activeSetlist.songs.length === 0) {
      triggerNotification('Add at least one track before copying.');
      return;
    }
    const text = formatSetlistForClipboard({
      bandName,
      setlistTitle: activeSetlistTitle,
      dateLabel: selectedShow
        ? `${selectedShow.date}${selectedShow.city ? ` • ${selectedShow.city}` : ''}`
        : 'REHEARSAL SET',
      songs: activeSetlist.songs,
      totalSeconds,
      allottedSecondsTotal,
    });

    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      }
      setJustCopied(true);
      playSetlistSynthSound('success');
      triggerNotification('Setlist copied to clipboard.');
      setTimeout(() => setJustCopied(false), 2000);
    } catch (_) {
      triggerNotification('Could not access clipboard.');
    }
  };

  return (
    <div
      className={`${
        embedded ? 'bg-[#06070a] rounded-2xl' : 'min-h-screen bg-[#06070a]'
      } text-white pb-6 relative overflow-hidden`}
      id="setlists-scheduler-page-container"
    >
      {/* Subtle cyberpunk ambient accents */}
      <div className="absolute -top-16 -left-16 w-72 h-72 bg-purple-600/10 rounded-full blur-[120px] pointer-events-none" />
      <div className="absolute -bottom-16 -right-16 w-72 h-72 bg-emerald-500/8 rounded-full blur-[130px] pointer-events-none" />

      {/* Standalone header only when not embedded inside the Setlist Manager accordion */}
      {!embedded && (
        <div className="border-b border-zinc-900 bg-[#0b0d14]/90 backdrop-blur-md sticky top-0 z-30 px-4 py-3 flex items-center justify-between max-w-2xl mx-auto">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-xs font-mono font-bold text-zinc-300 hover:text-white transition cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back</span>
          </button>
          <span className="text-xs font-mono font-black uppercase tracking-widest text-emerald-300">
            {bandName} · Setlist Manager
          </span>
        </div>
      )}

      <div className={`px-3 sm:px-4 py-4 ${activeSubTab === 'stage_plot' ? 'max-w-4xl' : 'max-w-xl'} mx-auto space-y-4 relative z-10`}>
        {/* Segmented Tab Switch: Setlist | Stage Plot & Inputs */}
        <div
          role="tablist"
          aria-label="Setlist Manager Views"
          className="grid grid-cols-2 gap-1.5 p-1 bg-[#090a0f] border border-zinc-800/90 rounded-xl"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeSubTab === 'setlist'}
            onClick={() => setActiveSubTab('setlist')}
            className={`inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg text-[11px] font-mono font-bold uppercase tracking-wider whitespace-nowrap transition-colors cursor-pointer ${
              activeSubTab === 'setlist'
                ? 'bg-emerald-500/20 border border-emerald-500/50 text-emerald-200'
                : 'border border-transparent text-zinc-400 hover:text-white'
            }`}
          >
            <ListMusic className="w-3.5 h-3.5 shrink-0" />
            <span>Setlist</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeSubTab === 'stage_plot'}
            onClick={() => setActiveSubTab('stage_plot')}
            className={`inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg text-[11px] font-mono font-bold uppercase tracking-wider whitespace-nowrap transition-colors cursor-pointer ${
              activeSubTab === 'stage_plot'
                ? 'bg-violet-500/20 border border-violet-500/55 text-violet-100'
                : 'border border-transparent text-zinc-400 hover:text-white'
            }`}
          >
            <Layers className="w-3.5 h-3.5 shrink-0" />
            <span>Stage Plot &amp; Inputs</span>
          </button>
        </div>

        {activeSubTab === 'stage_plot' ? (
          <StagePlotBuilder
            activeBandId={activeBandId}
            bandName={bandName}
            show={eligibleShows.find((s) => s.id === selectedShowId) || null}
            triggerNotification={triggerNotification}
            addLog={addLog}
          />
        ) : (
        <>
        {/* 1. SETLIST SELECTOR & STANDALONE REHEARSAL CREATOR */}
        <div className="space-y-2.5 bg-[#0b0d14] border border-purple-500/25 rounded-2xl p-3.5 shadow-[0_0_24px_rgba(168,85,247,0.08)]">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] font-mono font-bold text-zinc-400 uppercase tracking-widest">
              Setlist For
            </span>
            <div className="flex items-center gap-1.5">
              {isRehearsalSetlist && rehearsalTemplates.length > 1 && (
                <button
                  type="button"
                  onClick={() => handleDeleteRehearsalSetlist(selectedShowId)}
                  className="px-2 py-1 rounded-lg border border-zinc-800 hover:border-rose-500/50 text-zinc-400 hover:text-rose-300 text-[10px] font-mono font-bold uppercase tracking-wider cursor-pointer transition-colors"
                  title="Delete rehearsal setlist"
                >
                  Delete
                </button>
              )}
              <button
                type="button"
                onClick={() => setIsCreatingRehearsal((prev) => !prev)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-emerald-300 text-[10px] font-mono font-black uppercase tracking-wider cursor-pointer transition-colors"
              >
                <Plus className="w-3 h-3" />
                {isCreatingRehearsal ? 'Close' : 'New Rehearsal Set'}
              </button>
            </div>
          </div>

          {isCreatingRehearsal && (
            <form
              onSubmit={handleCreateRehearsalSetlist}
              className="p-3 rounded-xl bg-black/70 border border-emerald-500/35 space-y-2.5"
            >
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <input
                  type="text"
                  required
                  placeholder="e.g. 45-Min Headline Set"
                  value={newRehearsalName}
                  onChange={(e) => setNewRehearsalName(e.target.value)}
                  className="sm:col-span-2 bg-[#0b0d14] border border-zinc-800 focus:border-emerald-500 rounded-lg px-2.5 py-2 text-xs text-white placeholder:text-zinc-500 font-mono focus:outline-none"
                />
                <div className="relative">
                  <input
                    type="number"
                    min="5"
                    max="300"
                    placeholder="30"
                    value={newRehearsalMinutes}
                    onChange={(e) =>
                      setNewRehearsalMinutes(Math.max(5, parseInt(e.target.value, 10) || 30))
                    }
                    className="w-full bg-[#0b0d14] border border-zinc-800 focus:border-emerald-500 rounded-lg px-2.5 py-2 pr-10 text-xs text-white font-mono text-center focus:outline-none"
                  />
                  <span className="absolute right-2.5 top-2.5 text-[9px] font-mono text-zinc-500 uppercase pointer-events-none">
                    min
                  </span>
                </div>
              </div>
              <button
                type="submit"
                disabled={!newRehearsalName.trim()}
                className="w-full py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-black font-mono font-black text-[10px] uppercase tracking-wider cursor-pointer disabled:opacity-40 transition-colors"
              >
                Create Reusable Setlist
              </button>
            </form>
          )}

          {/* Truncation-safe Setlist Selector */}
          <div className="relative w-full min-w-0">
            <select
              aria-label="Setlist For"
              value={selectedShowId}
              onChange={(e) => {
                setSelectedShowId(e.target.value);
                setEditingSongInSetId(null);
              }}
              className="w-full min-w-0 bg-black/80 border border-emerald-500/40 hover:border-emerald-400/70 rounded-xl py-2.5 pl-3 pr-8 text-xs uppercase font-mono tracking-wide text-white focus:outline-none focus:border-emerald-400 cursor-pointer appearance-none transition-colors truncate"
            >
              <optgroup label="Rehearsal & Reusable Setlists">
                {rehearsalTemplates.map((tpl) => {
                  const songCount = setlists[tpl.id]?.songs?.length || 0;
                  return (
                    <option key={tpl.id} value={tpl.id}>
                      REHEARSAL: {tpl.name} ({songCount} {songCount === 1 ? 'track' : 'tracks'})
                    </option>
                  );
                })}
              </optgroup>
              {eligibleShows.length > 0 && (
                <optgroup label="Scheduled Shows">
                  {eligibleShows.map((s, sIdx) => (
                    <option key={`${s.id}-${sIdx}`} value={s.id}>
                      SHOW: {s.festival_name || s.name} ({s.date}) {s.city ? `• ${s.city}` : ''}
                    </option>
                  ))}
                </optgroup>
              )}
            </select>
            <ChevronDown className="w-4 h-4 text-emerald-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          </div>

          {isRehearsalSetlist && (
            <div className="p-2.5 rounded-xl bg-black/60 border border-zinc-800/90 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-left">
              {eligibleShows.length > 0 ? (
                <>
                  <span className="text-[10px] font-mono text-zinc-400 uppercase tracking-wider shrink-0">
                    Bind to Show:
                  </span>
                  <div className="flex items-center gap-1.5 flex-1 min-w-0">
                    <select
                      value={bindTargetShowId}
                      onChange={(e) => setBindTargetShowId(e.target.value)}
                      className="flex-1 min-w-0 bg-[#0b0d14] border border-zinc-800 focus:border-emerald-500 rounded-lg px-2 py-1.5 text-[10px] font-mono text-zinc-200 focus:outline-none cursor-pointer truncate pr-6"
                    >
                      <option value="">Select upcoming show...</option>
                      {eligibleShows.map((s, idx) => (
                        <option key={`bind-${s.id}-${idx}`} value={s.id}>
                          {s.festival_name || s.name} ({s.date})
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      disabled={!bindTargetShowId}
                      onClick={() => handleBindRehearsalToShow(bindTargetShowId)}
                      className="px-2.5 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500 text-emerald-300 hover:text-black border border-emerald-500/40 font-mono font-black text-[10px] uppercase tracking-wider cursor-pointer disabled:opacity-40 transition-colors shrink-0"
                    >
                      Bind
                    </button>
                  </div>
                </>
              ) : (
                <span className="text-[10px] font-mono text-zinc-400 leading-relaxed">
                  <strong className="text-emerald-400">Standalone Rehearsal Mode:</strong> Build &amp; time your set now — bind it to any upcoming show once booked.
                </span>
              )}
            </div>
          )}
        </div>

        {/* CLONE PANEL */}
        {eligibleShows.length > 1 && (
          <div className="p-3 border border-purple-500/25 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between text-left gap-2.5 bg-[#0b0d14]">
            <div className="space-y-0.5 min-w-0">
              <span className="text-[10px] font-mono text-purple-300 font-bold uppercase tracking-wider block">
                Clone From Previous Stop
              </span>
              <p className="text-[10px] text-zinc-400">
                Copy track sequence &amp; allotted stage time
              </p>
            </div>
            <select
              onChange={(e) => {
                if (e.target.value) {
                  handleCopySetlistFromShow(e.target.value);
                  e.target.value = '';
                }
              }}
              defaultValue=""
              className="bg-black/80 border border-purple-500/35 hover:border-purple-400 text-[10px] font-mono rounded-lg p-2 pr-6 focus:outline-none focus:border-purple-400 text-purple-200 cursor-pointer w-full sm:w-auto sm:max-w-[200px] truncate"
            >
              <option value="" disabled>
                Clone from...
              </option>
              {eligibleShows
                .filter((s) => s.id !== selectedShowId)
                .map((s, sIdx) => (
                  <option key={`${s.id}-${sIdx}`} value={s.id}>
                    {s.festival_name || s.name} ({s.date})
                  </option>
                ))}
            </select>
          </div>
        )}

        {/* 2. ALLOTTED STAGE TIME & LIVE PACING GAUGE */}
        {selectedShowId && (
          <div className="p-3.5 bg-[#0b0d14] border border-zinc-800/90 rounded-2xl space-y-3 text-left">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-[10px] font-mono font-bold tracking-widest uppercase text-cyan-300 flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-cyan-400" /> Allotted Stage Time
              </h3>
              {activeSetlist.is_synced === false ? (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500/15 border border-amber-400/40 text-amber-300 text-[10px] font-mono font-bold">
                  ▰ CACHED
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-400/40 text-emerald-300 text-[10px] font-mono font-bold">
                  ✓ SYNCED
                </span>
              )}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[9px] font-mono text-zinc-500 uppercase mb-1">
                  Minutes
                </label>
                <input
                  type="number"
                  min="0"
                  max="300"
                  value={activeSetlist.allottedMinutes}
                  onChange={(e) =>
                    updateActiveSetlist({
                      allottedMinutes: Math.max(0, parseInt(e.target.value, 10) || 0),
                    })
                  }
                  className="w-full bg-black/80 border border-zinc-800 rounded-xl p-2 text-xs text-white text-center font-mono tabular-nums focus:outline-none focus:border-cyan-400"
                />
              </div>
              <div>
                <label className="block text-[9px] font-mono text-zinc-500 uppercase mb-1">
                  Seconds
                </label>
                <input
                  type="number"
                  min="0"
                  max="59"
                  value={activeSetlist.allottedSeconds}
                  onChange={(e) =>
                    updateActiveSetlist({
                      allottedSeconds: Math.max(0, Math.min(59, parseInt(e.target.value, 10) || 0)),
                    })
                  }
                  className="w-full bg-black/80 border border-zinc-800 rounded-xl p-2 text-xs text-white text-center font-mono tabular-nums focus:outline-none focus:border-cyan-400"
                />
              </div>
            </div>

            {/* Stats Dock: Total Set / Allotted / Remaining */}
            <div className="grid grid-cols-3 gap-2">
              <div className="bg-black/60 border border-zinc-800/90 p-2 rounded-xl flex flex-col items-center">
                <span className="text-[9px] font-mono text-zinc-500 uppercase tracking-wider mb-0.5">
                  Total Set
                </span>
                <span className="text-xs font-mono font-black text-purple-300 tabular-nums">
                  {formatDurationMMSS(totalSeconds)}
                </span>
              </div>

              <div className="bg-black/60 border border-zinc-800/90 p-2 rounded-xl flex flex-col items-center">
                <span className="text-[9px] font-mono text-zinc-500 uppercase tracking-wider mb-0.5">
                  Allotted
                </span>
                <span className="text-xs font-mono font-bold text-zinc-200 tabular-nums">
                  {formatDurationMMSS(allottedSecondsTotal)}
                </span>
              </div>

              <div
                className={`border p-2 rounded-xl flex flex-col items-center transition-colors ${
                  pacing.state === 'over'
                    ? 'bg-rose-950/30 border-rose-500/45 text-rose-300'
                    : pacing.state === 'warning'
                    ? 'bg-amber-950/30 border-amber-500/45 text-amber-300'
                    : 'bg-emerald-950/25 border-emerald-500/35 text-emerald-300'
                }`}
              >
                <span className="text-[9px] font-mono text-zinc-400 uppercase tracking-wider mb-0.5">
                  Remaining
                </span>
                <span className="text-xs font-mono font-black tabular-nums">
                  {formatDurationMMSS(remainingSecondsTotal)}
                </span>
              </div>
            </div>

            {/* Live Segmented Stage-Time Pacing Bar (Emerald -> Amber -> Crimson) */}
            <div className="space-y-1.5 pt-0.5">
              <div className="flex items-center justify-between text-[10px] font-mono">
                <span className="text-zinc-400 uppercase tracking-wider">Stage Pacing</span>
                <span
                  className={`font-black tabular-nums ${
                    pacing.state === 'over'
                      ? 'text-rose-400'
                      : pacing.state === 'warning'
                      ? 'text-amber-300'
                      : 'text-emerald-300'
                  }`}
                >
                  {pacing.statusLabel}
                </span>
              </div>
              <div className="relative w-full h-2.5 bg-black/90 rounded-full border border-zinc-800 overflow-hidden shadow-inner">
                <motion.div
                  className={`h-full transition-colors duration-300 ${
                    pacing.state === 'over'
                      ? 'bg-gradient-to-r from-rose-600 via-rose-500 to-red-400 shadow-[0_0_14px_rgba(244,63,94,0.65)]'
                      : pacing.state === 'warning'
                      ? 'bg-gradient-to-r from-amber-500 via-yellow-400 to-amber-300 shadow-[0_0_12px_rgba(245,158,11,0.5)]'
                      : 'bg-gradient-to-r from-purple-500 via-cyan-400 to-emerald-400 shadow-[0_0_12px_rgba(16,185,129,0.45)]'
                  }`}
                  initial={{ width: 0 }}
                  animate={{ width: `${pacing.percentUsed}%` }}
                  transition={{ duration: 0.3, ease: 'easeOut' }}
                />
                <div className="absolute inset-0 grid grid-cols-12 pointer-events-none">
                  {Array.from({ length: 12 }).map((_, idx) => (
                    <div
                      key={idx}
                      className={idx < 11 ? 'border-r border-[#06070a]/75 h-full' : 'h-full'}
                    />
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* 3. ACTIVE SETLIST CARD + QUICK ACTIONS (COPY SETLIST / STAGE VIEW) */}
        {selectedShowId && (
          <div className="p-3.5 sm:p-4 border border-purple-500/30 rounded-2xl space-y-3.5 text-left shadow-[0_0_24px_rgba(168,85,247,0.08)] bg-[#0b0d14]">
            <div className="border-b border-zinc-800/80 pb-3 flex flex-col gap-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <h3 className="text-sm sm:text-base font-display font-black tracking-wider text-white flex items-center gap-2 uppercase truncate">
                    <ListMusic className="w-4 h-4 text-emerald-400 shrink-0" />
                    <span className="truncate">{activeSetlistTitle}</span>
                  </h3>
                  <p className="text-[10px] font-mono text-zinc-400 uppercase tracking-widest mt-0.5 tabular-nums">
                    {activeSetlist.songs.filter((s) => s.vibe !== 'break').length} SONG
                    {activeSetlist.songs.filter((s) => s.vibe !== 'break').length !== 1 ? 'S' : ''} ·{' '}
                    {formatDurationMMSS(totalSeconds)} RUNTIME
                  </p>
                </div>

                {pacing.state === 'over' ? (
                  <span className="text-[10px] font-mono text-rose-300 font-black uppercase tracking-wider px-2 py-0.5 bg-rose-950/40 border border-rose-500/45 rounded-full tabular-nums">
                    +{formatDurationMMSS(pacing.overSeconds)} OVER
                  </span>
                ) : (
                  <span className="text-[10px] font-mono text-emerald-300 font-bold uppercase tracking-wider px-2 py-0.5 bg-emerald-950/35 border border-emerald-500/35 rounded-full">
                    TIME STABLE
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleAddBreak}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[10px] font-mono font-bold uppercase tracking-wider text-amber-300 border border-amber-500/35 hover:border-amber-400 rounded-lg bg-amber-500/10 hover:bg-amber-500/20 transition cursor-pointer"
                >
                  <Clock className="w-3 h-3" /> + ADD BREAK
                </button>

                <button
                  type="button"
                  onClick={() => void handleCopySetlistText()}
                  disabled={activeSetlist.songs.length === 0}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[10px] font-mono font-bold uppercase tracking-wider text-cyan-200 border border-cyan-500/40 hover:border-cyan-400 rounded-lg bg-cyan-500/10 hover:bg-cyan-500/20 transition cursor-pointer disabled:opacity-40"
                >
                  {justCopied ? (
                    <>
                      <Check className="w-3 h-3 text-emerald-400" /> COPIED
                    </>
                  ) : (
                    <>
                      <Copy className="w-3 h-3" /> COPY SETLIST
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    playSetlistSynthSound('click');
                    setIsStageViewOpen(true);
                  }}
                  disabled={activeSetlist.songs.length === 0}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[10px] font-mono font-bold uppercase tracking-wider text-emerald-300 border border-emerald-500/45 hover:border-emerald-400 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 transition cursor-pointer disabled:opacity-40"
                >
                  <Maximize2 className="w-3 h-3" /> STAGE VIEW
                </button>
              </div>
            </div>

            {activeSetlist.songs.length === 0 ? (
              <div className="py-7 px-4 flex flex-col items-center justify-center text-center space-y-2 bg-black/60 rounded-xl border border-dashed border-purple-500/30">
                <Music className="w-7 h-7 text-purple-400/60 stroke-[1.5]" />
                <p className="text-xs text-zinc-200 font-bold">No tracks slotted yet</p>
                <p className="text-[11px] text-zinc-400 font-mono max-w-[280px] leading-relaxed">
                  Tap <strong className="text-emerald-400">+ ADD</strong> on any track in{' '}
                  <strong className="text-purple-300">YOUR SONG BANK</strong> below to build &amp;
                  time this setlist.
                </p>
              </div>
            ) : (
              <div className="space-y-2 select-none">
                <AnimatePresence initial={false}>
                  {activeSetlist.songs.map((song, idx) => {
                    const renderVibeBadge = (vibe?: string) => {
                      const config = getVibeMeta(vibe);
                      if (!config) return null;
                      return (
                        <span
                          className={`text-[9px] font-mono font-bold uppercase tracking-wider px-1.5 py-0.5 rounded border ${config.bgClass} ${config.textClass} ${config.borderClass}`}
                        >
                          {config.icon} {config.label}
                        </span>
                      );
                    };

                    const isBreak =
                      song.vibe === 'break' || song.name.toLowerCase().includes('break');

                    if (isBreak) {
                      return (
                        <motion.div
                          layout
                          initial={{ opacity: 0, y: 8 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, scale: 0.96 }}
                          transition={{ duration: 0.16 }}
                          key={`setlist-song-${song.id || 'song'}-${idx}`}
                          draggable
                          onDragStart={(e: any) => handleDragStart(e, idx)}
                          onDragOver={(e: any) => handleDragOver(e)}
                          onDrop={(e: any) => handleDrop(e, idx)}
                          onDragEnd={() => setDraggingIndex(null)}
                          className={`p-2.5 rounded-xl border border-dashed text-left flex justify-between items-start gap-2 transition-all cursor-grab active:cursor-grabbing ${
                            draggingIndex === idx
                              ? 'border-amber-500 bg-amber-950/25 opacity-50'
                              : 'border-amber-500/40 bg-amber-950/10 hover:border-amber-400/60'
                          }`}
                        >
                          <div className="flex items-start gap-2.5 min-w-0 flex-1">
                            <span className="text-amber-500/50 font-mono text-xs select-none mt-0.5">
                              ⋮⋮
                            </span>
                            <div className="space-y-1 min-w-0 flex-1">
                              <div className="flex items-center gap-1.5">
                                <span className="text-[10px] font-mono text-amber-400 font-bold tabular-nums">
                                  {String(idx + 1).padStart(2, '0')}.
                                </span>
                                <span className="text-xs font-black text-amber-300 tracking-wider">
                                  ⚡ BREAK / INTERMISSION
                                </span>
                              </div>
                              <div className="flex items-center gap-1.5 flex-wrap text-[10px]">
                                <span className="text-[9px] font-mono text-zinc-400 uppercase mr-1">
                                  Duration:
                                </span>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    const newMin = Math.max(0, song.minutes - 1);
                                    const updatedSongs = activeSetlist.songs.map((s, i) =>
                                      i === idx ? { ...s, minutes: newMin } : s
                                    );
                                    updateActiveSetlist({ songs: updatedSongs });
                                  }}
                                  className="px-1.5 py-0.5 rounded bg-zinc-900 border border-zinc-800 text-zinc-300 hover:text-white font-bold cursor-pointer"
                                >
                                  -1m
                                </button>
                                <span className="font-mono text-[10px] text-white font-bold tabular-nums">
                                  {song.minutes}:{song.seconds.toString().padStart(2, '0')}
                                </span>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    const updatedSongs = activeSetlist.songs.map((s, i) =>
                                      i === idx ? { ...s, minutes: s.minutes + 1 } : s
                                    );
                                    updateActiveSetlist({ songs: updatedSongs });
                                  }}
                                  className="px-1.5 py-0.5 rounded bg-zinc-900 border border-zinc-800 text-zinc-300 hover:text-white font-bold cursor-pointer"
                                >
                                  +1m
                                </button>
                              </div>
                            </div>
                          </div>

                          <button
                            type="button"
                            onClick={() => handleDeleteFromSetlist(song.id)}
                            className="p-1.5 text-zinc-400 hover:text-rose-400 bg-zinc-900 border border-zinc-800 rounded-lg transition cursor-pointer"
                            title="Remove break"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </motion.div>
                      );
                    }

                    if (editingSongInSetId === song.id) {
                      return (
                        <div
                          key={`setlist-edit-${song.id}-${idx}`}
                          className="p-3 rounded-xl border border-cyan-500/50 bg-[#08090f] space-y-2"
                        >
                          <div className="flex flex-col sm:flex-row gap-2">
                            <input
                              type="text"
                              value={editSongName}
                              onChange={(e) => setEditSongName(e.target.value)}
                              className="flex-1 bg-black border border-zinc-800 focus:border-cyan-400 rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none"
                            />
                            <input
                              type="text"
                              value={editSongTuningBpm}
                              onChange={(e) => setEditSongTuningBpm(e.target.value)}
                              placeholder="Tuning / BPM"
                              className="sm:w-36 bg-black border border-zinc-800 focus:border-cyan-400 rounded-lg px-2.5 py-1.5 text-xs text-cyan-200 placeholder:text-zinc-500 font-mono focus:outline-none"
                            />
                          </div>
                          <div className="flex flex-col sm:flex-row gap-2">
                            <input
                              type="text"
                              value={editSongStageNotes}
                              onChange={(e) => setEditSongStageNotes(e.target.value)}
                              placeholder="Stage / FOH cue (e.g. strobe blackout, drop mic, sample cue)"
                              className="flex-1 bg-black border border-zinc-800 focus:border-amber-400 rounded-lg px-2.5 py-1.5 text-xs text-amber-200 placeholder:text-zinc-500 font-mono focus:outline-none"
                            />
                            <input
                              type="text"
                              value={editSongGuestTag}
                              onChange={(e) => setEditSongGuestTag(e.target.value)}
                              placeholder="Guest tag (e.g. feat. Alex)"
                              className="sm:w-44 bg-black border border-zinc-800 focus:border-fuchsia-400 rounded-lg px-2.5 py-1.5 text-xs text-fuchsia-200 placeholder:text-zinc-500 font-mono focus:outline-none"
                            />
                          </div>
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5">
                              <input
                                type="number"
                                min="0"
                                value={editSongMin}
                                onChange={(e) =>
                                  setEditSongMin(Math.max(0, parseInt(e.target.value, 10) || 0))
                                }
                                className="w-14 bg-black border border-zinc-800 rounded-lg px-2 py-1 text-center text-xs font-mono text-white"
                              />
                              <span className="text-zinc-500 font-mono">:</span>
                              <input
                                type="number"
                                min="0"
                                max="59"
                                value={editSongSec}
                                onChange={(e) =>
                                  setEditSongSec(
                                    Math.max(0, Math.min(59, parseInt(e.target.value, 10) || 0))
                                  )
                                }
                                className="w-14 bg-black border border-zinc-800 rounded-lg px-2 py-1 text-center text-xs font-mono text-white"
                              />
                            </div>
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => setEditingSongInSetId(null)}
                                className="px-2.5 py-1 rounded-lg bg-zinc-900 border border-zinc-800 text-[10px] font-mono text-zinc-300 cursor-pointer"
                              >
                                Cancel
                              </button>
                              <button
                                type="button"
                                onClick={saveEditingSetlistSong}
                                className="px-2.5 py-1 rounded-lg bg-emerald-500 text-black text-[10px] font-mono font-black cursor-pointer"
                              >
                                Save
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    }

                    return (
                      <motion.div
                        layout
                        initial={{ opacity: 0, y: 8 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, scale: 0.96 }}
                        transition={{ duration: 0.16 }}
                        key={`setlist-draggable-${song.id || 's'}-${idx}`}
                        draggable
                        onDragStart={(e: any) => handleDragStart(e, idx)}
                        onDragOver={(e: any) => handleDragOver(e)}
                        onDrop={(e: any) => handleDrop(e, idx)}
                        onDragEnd={() => setDraggingIndex(null)}
                        className={`p-2.5 rounded-xl border text-left flex justify-between items-center gap-2 transition-all cursor-grab active:cursor-grabbing ${
                          draggingIndex === idx
                            ? 'border-purple-500 bg-purple-950/25 opacity-50'
                            : 'border-zinc-800/90 bg-black/65 hover:border-purple-500/40'
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0 flex-1">
                          <span className="text-zinc-600 font-mono text-xs select-none shrink-0">
                            ⋮⋮
                          </span>
                          <div className="space-y-1 min-w-0 flex-1">
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="text-[11px] font-mono text-purple-400 font-bold tabular-nums shrink-0">
                                {String(idx + 1).padStart(2, '0')}.
                              </span>
                              <span className="text-xs font-semibold text-white tracking-wide truncate">
                                {song.name}
                              </span>
                            </div>
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-[10px] font-mono text-zinc-400 tabular-nums">
                                {song.minutes}:{song.seconds.toString().padStart(2, '0')}
                              </span>
                              {song.tuningBpm && (
                                <span className="text-[9px] font-mono font-bold px-1.5 py-0.5 rounded bg-cyan-950/50 border border-cyan-500/35 text-cyan-300">
                                  {song.tuningBpm}
                                </span>
                              )}
                              {song.guestTag && (
                                <span className="text-[9px] font-mono font-bold px-1.5 py-0.5 rounded bg-fuchsia-950/50 border border-fuchsia-500/40 text-fuchsia-300">
                                  GUEST: {song.guestTag}
                                </span>
                              )}
                              {renderVibeBadge(song.vibe)}
                            </div>
                            {song.stageNotes && (
                              <p className="text-[10px] font-mono text-amber-300/90 leading-snug truncate">
                                FOH/Stage: {song.stageNotes}
                              </p>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => handleMoveSong(idx, 'up')}
                            className="p-1 text-zinc-400 hover:text-emerald-300 bg-zinc-900 border border-zinc-800 rounded-lg transition-colors cursor-pointer disabled:opacity-30"
                            title="Move track up"
                          >
                            <ChevronUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === activeSetlist.songs.length - 1}
                            onClick={() => handleMoveSong(idx, 'down')}
                            className="p-1 text-zinc-400 hover:text-emerald-300 bg-zinc-900 border border-zinc-800 rounded-lg transition-colors cursor-pointer disabled:opacity-30"
                            title="Move track down"
                          >
                            <ChevronDown className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => startEditingSetlistSong(song)}
                            className="p-1 text-zinc-400 hover:text-cyan-300 bg-zinc-900 border border-zinc-800 rounded-lg transition-colors cursor-pointer"
                            title="Edit slot"
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteFromSetlist(song.id)}
                            className="p-1 text-zinc-400 hover:text-rose-400 bg-zinc-900 border border-zinc-800 hover:border-rose-500/40 rounded-lg transition-colors cursor-pointer"
                            title="Remove song from setlist"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </motion.div>
                    );
                  })}
                </AnimatePresence>
              </div>
            )}
          </div>
        )}

        {/* COLLAPSIBLE PACING TIMELINE CARD */}
        {selectedShowId && activeSetlist.songs.length > 0 && (
          <div className="p-3.5 border border-zinc-800/90 rounded-2xl space-y-3 text-left bg-[#0b0d14]">
            <div
              onClick={() => {
                playSetlistSynthSound('click');
                setIsTimelineCollapsed(!isTimelineCollapsed);
              }}
              className="flex justify-between items-center cursor-pointer select-none"
            >
              <h3 className="text-[10px] font-mono font-bold tracking-widest uppercase text-cyan-300 flex items-center gap-1.5">
                <Flame className="w-3.5 h-3.5 text-purple-400" /> Touring Pacing Timeline
              </h3>
              <span className="text-[10px] font-mono text-zinc-400">
                {isTimelineCollapsed ? 'Show ▼' : 'Hide ▲'}
              </span>
            </div>

            {!isTimelineCollapsed && (
              <motion.div
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                className="space-y-3 pt-2 border-t border-zinc-800/70"
              >
                <div className="w-full h-3.5 rounded-full bg-black p-0.5 border border-zinc-800 flex overflow-hidden shadow-inner select-none">
                  {activeSetlist.songs.map((song, idx) => {
                    const songSecs = song.minutes * 60 + song.seconds;
                    const pct = totalSeconds > 0 ? (songSecs / totalSeconds) * 100 : 0;
                    let bgGradient = 'from-zinc-600 to-zinc-500';
                    if (song.vibe === 'break' || song.name.toLowerCase().includes('break')) {
                      bgGradient = 'from-amber-500 to-yellow-400';
                    } else if (song.vibe === 'opener') {
                      bgGradient = 'from-rose-500 to-pink-500';
                    } else if (song.vibe === 'heavy') {
                      bgGradient = 'from-purple-600 to-violet-500';
                    } else if (song.vibe === 'groove') {
                      bgGradient = 'from-amber-500 to-orange-400';
                    } else if (song.vibe === 'atmospheric') {
                      bgGradient = 'from-cyan-500 to-blue-500';
                    } else if (song.vibe === 'anthem') {
                      bgGradient = 'from-emerald-500 to-teal-400';
                    }
                    return (
                      <div
                        key={`timeline-seg-${song.id}-${idx}`}
                        title={`${idx + 1}. ${song.name} (${song.minutes}:${song.seconds
                          .toString()
                          .padStart(2, '0')})`}
                        style={{ width: `${pct}%` }}
                        className={`h-full bg-gradient-to-r ${bgGradient} border-r border-black/40 first:rounded-l-full last:rounded-r-full`}
                      />
                    );
                  })}
                </div>

                {remainingSecondsTotal > 0 && (
                  <div className="pt-1 flex items-center justify-between gap-2 text-[10px] font-mono">
                    <span className="text-zinc-400 flex items-center gap-1">
                      <Zap className="w-3 h-3 text-emerald-400" /> Fit up to{' '}
                      <span className="text-emerald-300 font-bold tabular-nums">
                        {formatDurationMMSS(remainingSecondsTotal)}
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        const candidate = filteredMasterSongs.find(
                          (m) => m.minutes * 60 + m.seconds <= remainingSecondsTotal
                        );
                        if (candidate) {
                          handleAddMasterToSetlist(candidate);
                        } else {
                          triggerNotification('No bank track fits within remaining stage cap.');
                        }
                      }}
                      className="px-2.5 py-1 rounded-lg bg-emerald-500/15 border border-emerald-500/40 hover:bg-emerald-500 hover:text-black font-bold text-[10px] text-emerald-300 cursor-pointer transition uppercase"
                    >
                      Fit Suggestion
                    </button>
                  </div>
                )}
              </motion.div>
            )}
          </div>
        )}

        {/* 4. YOUR SONG BANK (OBSIDIAN + NEON-VIOLET/EMERALD PALETTE) */}
        <div className="p-3.5 sm:p-4 bg-[#090a0f] border border-purple-500/30 rounded-2xl space-y-3.5 text-left shadow-[0_0_24px_rgba(168,85,247,0.08)]">
          <div className="border-b border-zinc-800/80 pb-3 flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => {
                playSetlistSynthSound('click');
                setIsSongBankCollapsed((prev) => !prev);
              }}
              className="text-left cursor-pointer group"
            >
              <h3 className="text-sm sm:text-base font-display font-black tracking-wider text-white uppercase flex items-center gap-2">
                <Music className="w-4 h-4 text-purple-400" />
                <span>YOUR SONG BANK</span>
              </h3>
              <p className="text-[10px] font-mono text-zinc-400 uppercase tracking-widest mt-0.5 tabular-nums">
                {masterSongs.length} TRACK{masterSongs.length !== 1 ? 'S' : ''} REGISTERED ·{' '}
                {isSongBankCollapsed ? 'Tap to expand' : 'Tap to collapse'}
              </p>
            </button>

            <button
              type="button"
              onClick={() => {
                setIsSongBankCollapsed(false);
                setIsAddTrackOpen((prev) => !prev);
                playSetlistSynthSound('click');
              }}
              className={`px-3 py-1.5 rounded-xl text-[11px] font-mono font-black uppercase tracking-wider transition cursor-pointer flex items-center gap-1 border ${
                isAddTrackOpen
                  ? 'bg-zinc-900 border-zinc-700 text-zinc-300'
                  : 'bg-emerald-500/15 hover:bg-emerald-500/25 border-emerald-500/45 text-emerald-300 shadow-[0_0_12px_rgba(16,185,129,0.2)]'
              }`}
            >
              {isAddTrackOpen ? (
                <>
                  <X className="w-3.5 h-3.5" /> Close Form
                </>
              ) : (
                <>
                  <Plus className="w-3.5 h-3.5" /> NEW TRACK
                </>
              )}
            </button>
          </div>

          {!isSongBankCollapsed && (
            <div className="space-y-3.5">
              {/* Collapsible Add Track Form */}
              <AnimatePresence>
                {isAddTrackOpen && (
                  <motion.form
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: 'auto' }}
                    exit={{ opacity: 0, height: 0 }}
                    onSubmit={handleCreateMasterSong}
                    className="overflow-hidden"
                  >
                    <div className="p-3 bg-[#06070a] border border-purple-500/35 rounded-xl space-y-3">
                      <span className="text-[10px] font-mono font-bold text-purple-300 uppercase tracking-widest block">
                        Add Track to Repertoire
                      </span>

                      <div className="space-y-2.5">
                        <input
                          type="text"
                          required
                          placeholder="Song title..."
                          value={newMasterName}
                          onChange={(e) => setNewMasterName(e.target.value)}
                          className="w-full min-w-0 bg-[#0b0d14] border border-zinc-800 focus:border-emerald-400 rounded-xl p-2.5 text-xs text-white focus:outline-none placeholder:text-zinc-500 font-mono"
                        />

                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                          <input
                            type="text"
                            placeholder="Tuning / BPM (e.g. Drop A · 190 BPM)"
                            value={newMasterTuningBpm}
                            onChange={(e) => setNewMasterTuningBpm(e.target.value)}
                            className="sm:col-span-1 bg-[#0b0d14] border border-zinc-800 focus:border-cyan-400 rounded-xl p-2.5 text-xs text-cyan-200 placeholder:text-zinc-500 font-mono focus:outline-none"
                          />
                          <div className="grid grid-cols-2 gap-2 sm:col-span-2">
                            <div className="relative">
                              <input
                                type="number"
                                min="0"
                                placeholder="4"
                                value={newMasterMin === 0 ? '' : newMasterMin}
                                onChange={(e) =>
                                  setNewMasterMin(Math.max(0, parseInt(e.target.value, 10) || 0))
                                }
                                className="w-full bg-[#0b0d14] border border-zinc-800 rounded-xl p-2.5 pr-10 focus:outline-none focus:border-emerald-400 text-center font-mono text-xs text-white"
                              />
                              <span className="absolute right-2.5 top-2.5 text-[9px] font-mono text-zinc-500 uppercase pointer-events-none">
                                min
                              </span>
                            </div>
                            <div className="relative">
                              <input
                                type="number"
                                min="0"
                                max="59"
                                placeholder="00"
                                value={newMasterSec === 0 ? '' : newMasterSec}
                                onChange={(e) =>
                                  setNewMasterSec(
                                    Math.max(0, Math.min(59, parseInt(e.target.value, 10) || 0))
                                  )
                                }
                                className="w-full bg-[#0b0d14] border border-zinc-800 rounded-xl p-2.5 pr-10 focus:outline-none focus:border-emerald-400 text-center font-mono text-xs text-white"
                              />
                              <span className="absolute right-2.5 top-2.5 text-[9px] font-mono text-zinc-500 uppercase pointer-events-none">
                                sec
                              </span>
                            </div>
                          </div>
                        </div>

                        <div className="space-y-1.5">
                          <span className="text-[9px] font-mono text-zinc-400 uppercase tracking-wide block">
                            Performance Vibe
                          </span>
                          <div className="grid grid-cols-3 sm:grid-cols-5 gap-1.5 text-[9px] font-mono font-bold uppercase select-none">
                            {VIBE_KEYS.map((v, vIdx) => {
                              const meta = VIBE_META[v];
                              return (
                                <button
                                  key={`${v}-${vIdx}`}
                                  type="button"
                                  onClick={() => {
                                    setNewMasterVibe((prev) => (prev === v ? undefined : v));
                                    playSetlistSynthSound('click');
                                  }}
                                  className={`py-1.5 px-1 rounded-lg border text-center transition-all cursor-pointer ${
                                    newMasterVibe === v
                                      ? meta.activeButtonClass
                                      : 'border-zinc-800 text-zinc-400 hover:border-zinc-600 hover:text-zinc-200 bg-black/60'
                                  }`}
                                >
                                  {meta.label}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      </div>

                      <button
                        type="submit"
                        disabled={!newMasterName.trim()}
                        className="w-full py-2 flex items-center justify-center gap-1.5 border border-emerald-500/50 bg-emerald-500/15 hover:bg-emerald-500 hover:text-black text-emerald-300 font-mono font-black text-xs uppercase tracking-wider rounded-xl transition-all cursor-pointer disabled:opacity-40"
                      >
                        <Plus className="w-4 h-4" /> Save Track to Bank
                      </button>
                    </div>
                  </motion.form>
                )}
              </AnimatePresence>

              {/* Search Bar */}
              <div className="relative">
                <Search className="absolute left-3 top-2.5 w-3.5 h-3.5 text-zinc-500" />
                <input
                  type="text"
                  placeholder="Search song bank or tuning..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full bg-black/75 border border-zinc-800 focus:border-purple-500/60 rounded-xl py-2 pl-9 pr-3 text-xs text-white placeholder:text-zinc-500 focus:outline-none font-mono"
                />
              </div>

              {/* Master Bank Tracks List */}
              <div className="space-y-1.5 max-h-[320px] overflow-y-auto pr-1">
                {filteredMasterSongs.length === 0 ? (
                  <p className="text-[11px] text-zinc-500 font-mono text-center py-5">
                    {masterSongs.length === 0
                      ? `No tracks registered for ${bandName} yet. Add your first song above.`
                      : 'All matching tracks are already slotted or filtered out.'}
                  </p>
                ) : (
                  filteredMasterSongs.map((m, mIdx) => {
                    const renderMasterVibeBadge = (vibe?: string) => {
                      const config = getVibeMeta(vibe);
                      if (!config) return null;
                      return (
                        <span
                          className={`text-[9px] font-mono font-bold uppercase tracking-wider px-1.5 py-0.5 rounded border ${config.bgClass} ${config.textClass} ${config.borderClass}`}
                        >
                          {config.icon} {config.label}
                        </span>
                      );
                    };

                    if (editingMasterId === m.id) {
                      return (
                        <motion.div
                          key={`master-edit-${m.id}-${mIdx}`}
                          layout
                          className="p-3 bg-[#06070a] border border-emerald-500/45 rounded-xl space-y-2.5 text-left"
                        >
                          <div className="flex justify-between items-center pb-1.5 border-b border-zinc-800">
                            <span className="text-[10px] font-mono font-bold text-emerald-300 uppercase tracking-wider">
                              Edit Track Specs
                            </span>
                            <button
                              type="button"
                              onClick={() => setEditingMasterId(null)}
                              className="text-zinc-400 hover:text-white cursor-pointer"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            <input
                              type="text"
                              value={editMasterName}
                              onChange={(e) => setEditMasterName(e.target.value)}
                              placeholder="Song title..."
                              className="bg-[#0b0d14] border border-zinc-800 rounded-lg p-2 text-xs text-white focus:outline-none focus:border-emerald-400 font-mono"
                            />
                            <input
                              type="text"
                              value={editMasterTuningBpm}
                              onChange={(e) => setEditMasterTuningBpm(e.target.value)}
                              placeholder="Tuning / BPM (e.g. Drop A · 190 BPM)"
                              className="bg-[#0b0d14] border border-zinc-800 rounded-lg p-2 text-xs text-cyan-200 placeholder:text-zinc-500 focus:outline-none focus:border-cyan-400 font-mono"
                            />
                          </div>

                          <div className="grid grid-cols-2 gap-2">
                            <input
                              type="number"
                              min="0"
                              value={editMasterMin}
                              onChange={(e) =>
                                setEditMasterMin(Math.max(0, parseInt(e.target.value, 10) || 0))
                              }
                              className="bg-[#0b0d14] border border-zinc-800 rounded-lg p-2 text-center text-xs text-white font-mono"
                            />
                            <input
                              type="number"
                              min="0"
                              max="59"
                              value={editMasterSec}
                              onChange={(e) =>
                                setEditMasterSec(
                                  Math.max(0, Math.min(59, parseInt(e.target.value, 10) || 0))
                                )
                              }
                              className="bg-[#0b0d14] border border-zinc-800 rounded-lg p-2 text-center text-xs text-white font-mono"
                            />
                          </div>

                          <div className="grid grid-cols-3 sm:grid-cols-5 gap-1 text-[9px] font-mono font-bold uppercase">
                            {VIBE_KEYS.map((v, vIdx) => {
                              const meta = VIBE_META[v];
                              return (
                                <button
                                  key={`${v}-${vIdx}`}
                                  type="button"
                                  onClick={() =>
                                    setEditMasterVibe((prev) => (prev === v ? undefined : v))
                                  }
                                  className={`py-1 rounded border text-center cursor-pointer ${
                                    editMasterVibe === v
                                      ? meta.activeButtonClass
                                      : 'border-zinc-800 text-zinc-400 bg-black/60'
                                  }`}
                                >
                                  {meta.label}
                                </button>
                              );
                            })}
                          </div>

                          <div className="flex justify-end gap-1.5 pt-1">
                            <button
                              type="button"
                              onClick={() => setEditingMasterId(null)}
                              className="px-2.5 py-1 bg-zinc-900 border border-zinc-800 text-[10px] font-mono font-bold rounded-lg text-zinc-300 cursor-pointer"
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              onClick={saveEditingMasterSong}
                              className="px-3 py-1 bg-emerald-500 hover:bg-emerald-400 text-black text-[10px] font-mono font-black rounded-lg cursor-pointer flex items-center gap-1"
                            >
                              <Save className="w-3 h-3" /> Save
                            </button>
                          </div>
                        </motion.div>
                      );
                    }

                    return (
                      <motion.div
                        layout
                        key={`${m.id}-${mIdx}`}
                        className="p-2.5 bg-[#0c0e15] border border-zinc-800/90 hover:border-purple-500/40 rounded-xl flex justify-between items-center gap-2 transition"
                      >
                        <div className="text-left space-y-1 min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-xs font-semibold text-zinc-100 truncate">
                              {m.name}
                            </span>
                            {renderMasterVibeBadge(m.vibe)}
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-[10px] font-mono text-zinc-400 tabular-nums">
                              {m.minutes}:{m.seconds.toString().padStart(2, '0')}
                            </span>
                            {m.tuningBpm && (
                              <span className="text-[9px] font-mono font-bold px-1.5 py-0.5 rounded bg-purple-950/50 border border-purple-500/35 text-purple-200">
                                {m.tuningBpm}
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleAddMasterToSetlist(m)}
                            className="px-2.5 py-1.5 bg-emerald-500/15 border border-emerald-500/45 hover:bg-emerald-500 hover:text-black font-mono text-[10px] tracking-wider font-black uppercase rounded-lg text-emerald-300 transition cursor-pointer flex items-center gap-1"
                          >
                            <Plus className="w-3.5 h-3.5" /> Add
                          </button>

                          <button
                            type="button"
                            onClick={() => handleEditMasterSong(m)}
                            className="p-1.5 text-zinc-400 hover:text-cyan-300 bg-zinc-900 border border-zinc-800 hover:border-cyan-500/40 rounded-lg transition cursor-pointer"
                            title="Edit track parameters"
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                          </button>

                          <button
                            type="button"
                            onClick={() => void handleDeleteMasterSong(m.id, m.name)}
                            className="p-1.5 text-zinc-500 hover:text-rose-400 bg-zinc-900 border border-zinc-800 hover:border-rose-500/40 rounded-lg transition cursor-pointer"
                            title="Delete track from bank"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </motion.div>
                    );
                  })
                )}
              </div>
            </div>
          )}
        </div>
        </>
        )}
      </div>

      {/* STAGE VIEW / HIGH-CONTRAST EXPORT SHEET MODAL */}
      <AnimatePresence>
        {isStageViewOpen && (
          <div className="fixed inset-0 bg-black/90 backdrop-blur-md z-50 flex items-center justify-center p-3 sm:p-5">
            <motion.div
              initial={{ scale: 0.96, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.96, opacity: 0 }}
              className={`w-full max-w-2xl rounded-2xl border shadow-2xl overflow-hidden flex flex-col max-h-[90vh] ${
                stageViewTheme === 'dark'
                  ? 'bg-[#050608] border-purple-500/45 text-white'
                  : 'bg-[#fcfaf5] border-zinc-900 text-zinc-900'
              }`}
            >
              {/* Modal Controls Header */}
              <div
                className={`px-4 py-3 border-b flex flex-wrap items-center justify-between gap-2 shrink-0 ${
                  stageViewTheme === 'dark'
                    ? 'border-zinc-800 bg-[#0b0d14]'
                    : 'border-zinc-300 bg-zinc-100'
                }`}
              >
                <div className="flex items-center gap-2">
                  <span
                    className={`text-[10px] font-mono font-black uppercase px-2 py-0.5 rounded ${
                      stageViewTheme === 'dark'
                        ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                        : 'bg-zinc-900 text-white'
                    }`}
                  >
                    STAGE SHEET
                  </span>
                  <span className="text-xs font-mono font-bold uppercase truncate max-w-[200px] sm:max-w-xs">
                    {bandName}
                  </span>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      setStageViewTheme((prev) => (prev === 'dark' ? 'print' : 'dark'))
                    }
                    className={`px-2.5 py-1 rounded-lg border text-[10px] font-mono font-bold uppercase flex items-center gap-1 cursor-pointer ${
                      stageViewTheme === 'dark'
                        ? 'bg-zinc-900 border-zinc-700 text-zinc-200 hover:text-white'
                        : 'bg-white border-zinc-400 text-zinc-800 hover:bg-zinc-200'
                    }`}
                  >
                    {stageViewTheme === 'dark' ? (
                      <>
                        <Sun className="w-3 h-3" /> Print Contrast
                      </>
                    ) : (
                      <>
                        <Moon className="w-3 h-3" /> Stage Dark
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleCopySetlistText()}
                    className={`px-2.5 py-1 rounded-lg border text-[10px] font-mono font-bold uppercase flex items-center gap-1 cursor-pointer ${
                      stageViewTheme === 'dark'
                        ? 'bg-cyan-500/15 border-cyan-500/45 text-cyan-200 hover:bg-cyan-500/25'
                        : 'bg-zinc-900 border-zinc-900 text-white'
                    }`}
                  >
                    {justCopied ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                    <span>{justCopied ? 'Copied' : 'Copy'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="px-2.5 py-1 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-black text-[10px] font-mono font-black uppercase flex items-center gap-1 cursor-pointer"
                  >
                    <Printer className="w-3 h-3" /> Print
                  </button>

                  <button
                    type="button"
                    onClick={() => setIsStageViewOpen(false)}
                    aria-label="Close stage view"
                    className={`p-1.5 rounded-lg cursor-pointer ${
                      stageViewTheme === 'dark'
                        ? 'text-zinc-400 hover:text-white hover:bg-zinc-800'
                        : 'text-zinc-600 hover:text-black hover:bg-zinc-200'
                    }`}
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* High-Legibility Stage Sheet Body */}
              <div className="p-5 sm:p-7 overflow-y-auto flex-1 space-y-5">
                <div
                  className={`border-b-2 pb-4 text-center space-y-1 ${
                    stageViewTheme === 'dark' ? 'border-purple-500/40' : 'border-zinc-900'
                  }`}
                >
                  <p className="text-2xl sm:text-3xl font-display font-black uppercase tracking-wider">
                    {activeSetlistTitle}
                  </p>
                  <p
                    className={`text-xs font-mono uppercase tracking-widest ${
                      stageViewTheme === 'dark' ? 'text-zinc-400' : 'text-zinc-600'
                    }`}
                  >
                    {selectedShow
                      ? `${selectedShow.date}${selectedShow.city ? ` · ${selectedShow.city}` : ''}`
                      : `${bandName} · REHEARSAL SET`}
                  </p>
                  <p
                    className={`text-xs font-mono font-bold tabular-nums pt-1 ${
                      stageViewTheme === 'dark' ? 'text-emerald-300' : 'text-zinc-800'
                    }`}
                  >
                    RUNTIME: {formatDurationMMSS(totalSeconds)} / ALLOTTED:{' '}
                    {formatDurationMMSS(allottedSecondsTotal)}
                    {pacing.state === 'over' && ` (+${formatDurationMMSS(pacing.overSeconds)} OVER)`}
                  </p>
                </div>

                <div className="space-y-3">
                  {activeSetlist.songs.map((song, i) => {
                    const isBreak =
                      song.vibe === 'break' || song.name.toLowerCase().includes('break');
                    return (
                      <div
                        key={`stage-sheet-${song.id}-${i}`}
                        className={`flex items-baseline justify-between gap-4 pb-2.5 border-b ${
                          isBreak
                            ? stageViewTheme === 'dark'
                              ? 'border-amber-500/40 border-dashed text-amber-300'
                              : 'border-amber-600 border-dashed text-amber-800'
                            : stageViewTheme === 'dark'
                            ? 'border-zinc-800 text-white'
                            : 'border-zinc-300 text-zinc-900'
                        }`}
                      >
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-baseline gap-2.5 min-w-0">
                            <span
                              className={`font-mono font-black text-base sm:text-lg tabular-nums ${
                                stageViewTheme === 'dark' ? 'text-purple-400' : 'text-zinc-500'
                              }`}
                            >
                              {String(i + 1).padStart(2, '0')}.
                            </span>
                            <span
                              className={`font-black tracking-wide uppercase ${
                                isBreak
                                  ? 'text-base sm:text-lg italic'
                                  : 'text-xl sm:text-2xl leading-tight'
                              }`}
                            >
                              {isBreak ? '⚡ BREAK / INTERMISSION' : song.name}
                            </span>
                            {song.tuningBpm && !isBreak && (
                              <span
                                className={`text-xs font-mono font-bold px-2 py-0.5 rounded border ${
                                  stageViewTheme === 'dark'
                                    ? 'bg-cyan-950/60 border-cyan-500/45 text-cyan-200'
                                    : 'bg-zinc-200 border-zinc-400 text-zinc-800'
                                }`}
                              >
                                {song.tuningBpm}
                              </span>
                            )}
                            {song.guestTag && !isBreak && (
                              <span
                                className={`text-xs font-mono font-bold px-2 py-0.5 rounded border uppercase ${
                                  stageViewTheme === 'dark'
                                    ? 'bg-fuchsia-950/70 border-fuchsia-500/55 text-fuchsia-200'
                                    : 'bg-zinc-900 border-zinc-900 text-white'
                                }`}
                              >
                                GUEST: {song.guestTag}
                              </span>
                            )}
                          </div>
                          {song.stageNotes && !isBreak && (
                            <p
                              className={`pl-8 text-xs sm:text-sm font-mono font-semibold leading-snug ${
                                stageViewTheme === 'dark' ? 'text-amber-300' : 'text-zinc-700'
                              }`}
                            >
                              FOH / STAGE: {song.stageNotes}
                            </p>
                          )}
                        </div>
                        <span
                          className={`font-mono font-extrabold text-sm sm:text-base tabular-nums shrink-0 ${
                            stageViewTheme === 'dark' ? 'text-zinc-300' : 'text-zinc-700'
                          }`}
                        >
                          [{song.minutes}:{song.seconds.toString().padStart(2, '0')}]
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
