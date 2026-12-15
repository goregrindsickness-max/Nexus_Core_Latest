import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import {
  Play,
  Pause,
  Square,
  Repeat,
  Volume2,
  VolumeX,
  Plus,
  UserPlus,
  ArrowLeft,
  Sliders,
  Users,
  Trash2,
  Check,
  X,
  FileText,
  Save,
  Disc,
} from 'lucide-react';
import {
  SongProject,
  StemTrack,
  CollaboratorRole,
  ProjectStatus,
  StemCategory,
} from '../../types/studio';
import { requestPauseSceneRadio } from '../social/utils/mediaPlaybackCoordinator';
import { V2ExpandableCard } from '../V2ExpandableCard';
import { StemTrackRow } from './StemTrackRow';
import { InviteCollaboratorModal } from './InviteCollaboratorModal';
import { StemUploadModal } from './StemUploadModal';
import { STUDIO_EXCLUSIVE_AUDIO_EVENT } from './AudioVaultRack';
import { formatTimecode } from './waveformDecoder';
import { registerBackHandler } from '../../utils/swipeBackRegistry';

export const STAGE_LABELS: Record<ProjectStatus, { label: string; colorClass: string }> = {
  DRAFT: { label: 'Demo', colorClass: 'text-zinc-300 border-zinc-700 bg-zinc-900/70' },
  IN_PROGRESS: { label: 'Tracking', colorClass: 'text-violet-300 border-violet-500/50 bg-violet-950/50' },
  MIXING: { label: 'Mixing', colorClass: 'text-cyan-300 border-cyan-500/50 bg-cyan-950/50' },
  MASTERING: { label: 'Mastering', colorClass: 'text-amber-300 border-amber-500/50 bg-amber-950/50' },
  COMPLETED: { label: 'Released', colorClass: 'text-emerald-300 border-emerald-500/50 bg-emerald-950/50' },
};

const STAGE_ORDER: ProjectStatus[] = ['DRAFT', 'IN_PROGRESS', 'MIXING', 'MASTERING', 'COMPLETED'];

interface SongWorkspaceProps {
  project: SongProject;
  bandName: string;
  bandViewMode?: 'simple' | 'full';
  canManageProject: boolean;
  onBack: () => void;
  onUpdateProject: (
    projectId: string,
    updates: Partial<
      Pick<
        SongProject,
        'title' | 'bpm' | 'musical_key' | 'time_signature' | 'status' | 'description' | 'liner_notes' | 'credits'
      >
    >
  ) => Promise<boolean>;
  onDeleteProject: (projectId: string) => Promise<boolean>;
  onInviteCollaborator: (
    projectId: string,
    collaborator: { handle_or_email: string; access_level: CollaboratorRole; track_role: string }
  ) => Promise<void>;
  onRemoveCollaborator: (projectId: string, collaboratorId: string) => Promise<boolean>;
  onUploadStem: (
    projectId: string,
    stemData: {
      title: string;
      track_role?: string;
      instrument_category?: StemCategory;
      file: File | string;
      notes?: string;
      onProgress?: (pct: number) => void;
    }
  ) => Promise<void>;
  onAddStemVersion: (
    projectId: string,
    stemId: string,
    file: File | string,
    notes?: string,
    onProgress?: (pct: number) => void
  ) => Promise<void>;
  onUpdateStemTrack: (projectId: string, stemId: string, updates: Partial<StemTrack>) => void;
  onDeleteStemTrack: (projectId: string, stemId: string) => Promise<boolean>;
  onDeleteStemVersion: (projectId: string, stemId: string, versionId: string) => Promise<boolean>;
  onAddTimestampComment: (projectId: string, stemId: string, timestamp_sec: number, comment: string) => void;
  triggerNotification?: (msg: string) => void;
}

export const SongWorkspace: React.FC<SongWorkspaceProps> = ({
  project,
  bandName,
  bandViewMode = 'full',
  canManageProject,
  onBack,
  onUpdateProject,
  onDeleteProject,
  onInviteCollaborator,
  onRemoveCollaborator,
  onUploadStem,
  onAddStemVersion,
  onUpdateStemTrack,
  onDeleteStemTrack,
  onDeleteStemVersion,
  onAddTimestampComment,
  triggerNotification,
}) => {
  const [isPlaying, setIsPlaying] = useState(false);
  const [isLooping, setIsLooping] = useState(false);
  const [globalTime, setGlobalTime] = useState(0);
  const [masterVolume, setMasterVolume] = useState(90);
  const [isMuted, setIsMuted] = useState(false);
  const [stemDurations, setStemDurations] = useState<Record<string, number>>({});

  const [inviteModalOpen, setInviteModalOpen] = useState(false);
  const [stemUploadModalOpen, setStemUploadModalOpen] = useState(false);
  const [targetStemForVersion, setTargetStemForVersion] = useState<{ id: string; title: string } | null>(null);
  const [confirmDeleteSession, setConfirmDeleteSession] = useState(false);
  const [confirmRemoveCollabId, setConfirmRemoveCollabId] = useState<string | null>(null);

  // Inline editable hardware metadata (BPM, Key, Time Sig)
  const [editingSpec, setEditingSpec] = useState<'bpm' | 'key' | 'sig' | null>(null);
  const [draftBpm, setDraftBpm] = useState<string>(String(project.bpm ?? 120));
  const [draftKey, setDraftKey] = useState<string>(project.musical_key || 'D Minor');
  const [draftSig, setDraftSig] = useState<string>(project.time_signature || '4/4');

  // Liner Notes & Credits
  const [linerNotes, setLinerNotes] = useState<string>(project.liner_notes || '');
  const [credits, setCredits] = useState<string>(project.credits || '');
  const [savingNotes, setSavingNotes] = useState(false);

  const animationFrameRef = useRef<number | null>(null);
  const lastTimeRef = useRef<number | null>(null);
  const autoplayToastShownRef = useRef<boolean>(false);

  // Sync draft state when project changes
  useEffect(() => {
    setIsPlaying(false);
    setGlobalTime(0);
    setStemDurations({});
    setDraftBpm(String(project.bpm ?? 120));
    setDraftKey(project.musical_key || 'D Minor');
    setDraftSig(project.time_signature || '4/4');
    setLinerNotes(project.liner_notes || '');
    setCredits(project.credits || '');
    setConfirmDeleteSession(false);
    setEditingSpec(null);
  }, [project.id]);

  // Dismiss open Studio modals/inline editors before exiting the song workspace on Android hardware Back
  useEffect(() => {
    const hasOpenOverlay =
      stemUploadModalOpen || inviteModalOpen || Boolean(editingSpec) || confirmDeleteSession;
    if (!hasOpenOverlay) return;
    return registerBackHandler('song-workspace-modals', {
      priority: 25,
      canGoBack: () => true,
      goBack: () => {
        if (stemUploadModalOpen) {
          setStemUploadModalOpen(false);
          setTargetStemForVersion(null);
          return;
        }
        if (inviteModalOpen) {
          setInviteModalOpen(false);
          return;
        }
        if (editingSpec) {
          setEditingSpec(null);
          return;
        }
        if (confirmDeleteSession) {
          setConfirmDeleteSession(false);
        }
      },
    });
  }, [stemUploadModalOpen, inviteModalOpen, editingSpec, confirmDeleteSession]);

  // Listen for exclusive audio events from Audio Vault so DAW pauses cleanly
  useEffect(() => {
    const handleExclusive = (e: Event) => {
      const detail = (e as CustomEvent)?.detail;
      if (detail?.source !== 'daw_transport') {
        setIsPlaying(false);
      }
    };
    window.addEventListener(STUDIO_EXCLUSIVE_AUDIO_EVENT, handleExclusive);
    return () => window.removeEventListener(STUDIO_EXCLUSIVE_AUDIO_EVENT, handleExclusive);
  }, []);

  const handleDurationDetected = useCallback((stemId: string, durationSec: number) => {
    if (!Number.isFinite(durationSec) || durationSec <= 0) return;
    setStemDurations((prev) => {
      if (prev[stemId] && Math.abs(prev[stemId] - durationSec) < 0.25) return prev;
      return { ...prev, [stemId]: durationSec };
    });
  }, []);

  // Compute dynamic project duration across all loaded stems
  const duration = useMemo(() => {
    const activeStemIds = new Set((project.stems || []).map((s) => s.id));
    let maxDur = 0;
    Object.entries(stemDurations).forEach(([id, dur]) => {
      if (activeStemIds.has(id) && dur > maxDur) maxDur = dur;
    });
    if (maxDur > 0) return maxDur;
    // Fallback to persisted version duration_sec if present
    (project.stems || []).forEach((s) => {
      const sel = s.versions?.find((v) => v.id === s.selected_version_id) || s.versions?.[0];
      if (sel?.duration_sec && sel.duration_sec > maxDur) maxDur = sel.duration_sec;
    });
    return maxDur;
  }, [project.stems, stemDurations]);

  const effectiveTimelineMax = duration > 0 ? duration : 1;

  // Synchronized Master Transport Playhead Loop
  useEffect(() => {
    if (!isPlaying) {
      if (animationFrameRef.current) cancelAnimationFrame(animationFrameRef.current);
      lastTimeRef.current = null;
      return;
    }

    const updatePlayhead = (now: number) => {
      if (lastTimeRef.current !== null) {
        const delta = (now - lastTimeRef.current) / 1000;
        setGlobalTime((prev) => {
          const nextTime = prev + delta;
          if (duration > 0 && nextTime >= duration) {
            if (isLooping) {
              return 0;
            }
            setIsPlaying(false);
            return 0;
          }
          return nextTime;
        });
      }
      lastTimeRef.current = now;
      animationFrameRef.current = requestAnimationFrame(updatePlayhead);
    };

    animationFrameRef.current = requestAnimationFrame(updatePlayhead);

    return () => {
      if (animationFrameRef.current) cancelAnimationFrame(animationFrameRef.current);
    };
  }, [isPlaying, duration, isLooping]);

  const hasPlayableStems = (project.stems || []).some((s) =>
    (s.versions || []).some((v) => /^https?:\/\//i.test(v.file_url || ''))
  );

  const togglePlay = () => {
    if (!hasPlayableStems) {
      triggerNotification?.('Upload at least one audio stem to start transport playback.');
      return;
    }
    if (!isPlaying) {
      autoplayToastShownRef.current = false;
      requestPauseSceneRadio('studio_daw_transport');
      window.dispatchEvent(
        new CustomEvent(STUDIO_EXCLUSIVE_AUDIO_EVENT, { detail: { source: 'daw_transport', projectId: project.id } })
      );
    }
    setIsPlaying((prev) => !prev);
  };

  const stopPlayback = () => {
    setIsPlaying(false);
    setGlobalTime(0);
  };

  const handleSeek = useCallback(
    (newTimeSec: number) => {
      const cap = duration > 0 ? duration : Math.max(1, newTimeSec);
      setGlobalTime(Math.max(0, Math.min(cap, newTimeSec)));
    },
    [duration]
  );

  const handlePlaybackBlocked = useCallback(() => {
    if (autoplayToastShownRef.current) return;
    autoplayToastShownRef.current = true;
    setIsPlaying(false);
    triggerNotification?.('Mobile audio playback paused by browser — tap Play again to start stems.');
  }, [triggerNotification]);

  const commitSpecEdit = async () => {
    if (!editingSpec) return;
    if (editingSpec === 'bpm') {
      const parsed = Math.max(40, Math.min(300, Number(draftBpm) || project.bpm || 120));
      setDraftBpm(String(parsed));
      await onUpdateProject(project.id, { bpm: parsed });
    } else if (editingSpec === 'key') {
      const clean = draftKey.trim() || 'D Minor';
      setDraftKey(clean);
      await onUpdateProject(project.id, { musical_key: clean });
    } else if (editingSpec === 'sig') {
      const clean = draftSig.trim() || '4/4';
      setDraftSig(clean);
      await onUpdateProject(project.id, { time_signature: clean });
    }
    setEditingSpec(null);
  };

  const handleSaveLinerNotes = async () => {
    setSavingNotes(true);
    await onUpdateProject(project.id, {
      liner_notes: linerNotes.trim(),
      credits: credits.trim(),
    });
    setSavingNotes(false);
    triggerNotification?.('Session liner notes and credits saved.');
  };

  // Aggregate comment markers across all stems for the Master Timeline Ruler
  const masterMarkers = useMemo(() => {
    const markers: Array<{ id: string; timestamp_sec: number; label: string }> = [];
    (project.stems || []).forEach((stem) => {
      (stem.comments || []).forEach((c) => {
        markers.push({
          id: `${stem.id}-${c.id}`,
          timestamp_sec: c.timestamp_sec,
          label: `${stem.title} — ${c.user_name}: ${c.comment}`,
        });
      });
    });
    return markers;
  }, [project.stems]);

  // Ruler tick marks (5 evenly distributed ticks)
  const rulerTicks = useMemo(() => {
    const count = 4;
    return Array.from({ length: count + 1 }, (_, i) => ({
      ratio: i / count,
      time: (i / count) * (duration > 0 ? duration : 0),
    }));
  }, [duration]);

  const anySoloActive = (project.stems || []).some((s) => s.solo);
  const playheadPct = duration > 0 ? Math.max(0, Math.min(100, (globalTime / duration) * 100)) : 0;
  const stageMeta = STAGE_LABELS[project.status] || STAGE_LABELS.IN_PROGRESS;

  return (
    <div className="w-full bg-[#090a0f] text-zinc-100 px-3 sm:px-4 pt-3 pb-6 space-y-4">
      {/* Compact Console Session Bar (flows cleanly beneath HomeV2DashboardView sticky nav) */}
      <div className="rounded-xl bg-[#10121a] border border-zinc-800/90 p-3 space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <button
              type="button"
              onClick={onBack}
              aria-label="Back to Studio sessions"
              className="w-10 h-10 rounded-lg bg-[#090a0f] hover:bg-zinc-900 border border-zinc-800 text-zinc-300 hover:text-white flex items-center justify-center shrink-0 cursor-pointer transition-colors"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>

            <div className="min-w-0 flex-1">
              <div className="text-[10px] font-mono text-zinc-500 uppercase tracking-wider truncate">
                {bandName} · Studio Session
              </div>
              <h1 className="text-base font-bold text-white truncate">
                {project.title || 'Untitled Session'}
              </h1>
            </div>
          </div>

          {/* Workflow Stage Selector + Delete Session */}
          <div className="flex items-center gap-1.5 shrink-0">
            <select
              aria-label="Workflow stage"
              value={project.status}
              onChange={(e) => onUpdateProject(project.id, { status: e.target.value as ProjectStatus })}
              className={`h-9 px-2.5 rounded-lg border font-mono text-[11px] font-bold uppercase tracking-wider outline-none cursor-pointer ${stageMeta.colorClass}`}
            >
              {STAGE_ORDER.map((st) => (
                <option key={st} value={st} className="bg-[#090a0f] text-zinc-100">
                  {STAGE_LABELS[st].label}
                </option>
              ))}
            </select>

            {canManageProject &&
              (confirmDeleteSession ? (
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={async () => {
                      const ok = await onDeleteProject(project.id);
                      if (ok) onBack();
                    }}
                    className="h-9 px-2.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-mono text-[10px] font-bold uppercase inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>Delete</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteSession(false)}
                    className="w-9 h-9 rounded-lg bg-zinc-900 border border-zinc-700 text-zinc-300 hover:text-white flex items-center justify-center cursor-pointer"
                    aria-label="Cancel session delete"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmDeleteSession(true)}
                  aria-label="Delete session"
                  className="w-9 h-9 rounded-lg bg-[#090a0f] border border-zinc-800 hover:border-rose-500/50 text-zinc-500 hover:text-rose-400 flex items-center justify-center cursor-pointer transition-colors"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              ))}
          </div>
        </div>

        {/* Action Strip: Invite + Add Stem */}
        <div className="flex items-center justify-between gap-2 pt-2 border-t border-zinc-800/80">
          <div className="flex items-center gap-2 text-xs font-mono text-zinc-400 min-w-0">
            <span className="tabular-nums">{(project.stems || []).length} stems</span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">{(project.collaborators || []).length} members</span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setInviteModalOpen(true)}
              className="h-10 px-3 rounded-lg bg-[#141722] hover:bg-zinc-800 border border-zinc-700/80 text-zinc-200 font-mono text-[11px] font-bold uppercase tracking-wider inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <UserPlus className="w-3.5 h-3.5 text-violet-400" />
              <span>Invite</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setTargetStemForVersion(null);
                setStemUploadModalOpen(true);
              }}
              className="h-10 px-3.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-black font-mono text-[11px] font-bold uppercase tracking-wider inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shadow-[0_0_16px_rgba(16,185,129,0.28)]"
            >
              <Plus className="w-4 h-4" />
              <span>Add Stem</span>
            </button>
          </div>
        </div>
      </div>

      {/* DAW Master Transport Deck */}
      <section className="rounded-xl bg-[#10121a] border border-zinc-800/90 p-3.5 space-y-3.5 shadow-xl">
        {/* Top Row: Transport Switches + Recessed LED Timecode Display */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            {/* Play / Pause Switch */}
            <button
              type="button"
              onClick={togglePlay}
              aria-label={isPlaying ? 'Pause transport' : 'Play transport'}
              className={`w-11 h-11 rounded-xl border flex items-center justify-center transition-all cursor-pointer ${
                isPlaying
                  ? 'bg-emerald-400 border-emerald-300 text-black shadow-[0_0_20px_rgba(52,211,153,0.55)]'
                  : 'bg-emerald-500/15 hover:bg-emerald-500/25 border-emerald-500/50 text-emerald-400'
              }`}
            >
              {isPlaying ? (
                <Pause className="w-5 h-5 fill-current" />
              ) : (
                <Play className="w-5 h-5 fill-current ml-0.5" />
              )}
            </button>

            {/* Stop / Return to Zero Switch */}
            <button
              type="button"
              onClick={stopPlayback}
              aria-label="Stop and return to zero"
              className="w-10 h-10 rounded-lg bg-[#090a0f] hover:bg-zinc-900 border border-zinc-800 text-zinc-300 hover:text-white flex items-center justify-center transition-colors cursor-pointer"
            >
              <Square className="w-4 h-4 fill-current" />
            </button>

            {/* Loop Toggle Switch */}
            <button
              type="button"
              onClick={() => setIsLooping((prev) => !prev)}
              aria-pressed={isLooping}
              aria-label="Toggle loop playback"
              className={`w-10 h-10 rounded-lg border flex items-center justify-center transition-all cursor-pointer ${
                isLooping
                  ? 'bg-violet-500/25 border-violet-400 text-violet-300 shadow-[0_0_12px_rgba(139,92,246,0.35)]'
                  : 'bg-[#090a0f] border-zinc-800 text-zinc-500 hover:text-zinc-200'
              }`}
            >
              <Repeat className="w-4 h-4" />
            </button>
          </div>

          {/* High-Contrast Recessed LED Timecode Display */}
          <div className="bg-[#06070b] border border-zinc-800 rounded-lg px-3.5 py-2 shadow-inner flex items-baseline gap-2 font-mono tabular-nums">
            <span className="text-lg font-black text-emerald-400 tracking-wider">
              {formatTimecode(globalTime, true)}
            </span>
            <span className="text-xs text-zinc-500">
              / {duration > 0 ? formatTimecode(duration) : '--:--'}
            </span>
          </div>
        </div>

        {/* Inline Hardware Parameter Bar: BPM / Key / Time Signature + Master Gain */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {/* Tap-to-edit Hardware Specs */}
          <div className="grid grid-cols-3 gap-1.5 bg-[#090a0f] border border-zinc-800/90 rounded-lg p-1.5 font-mono">
            {/* BPM */}
            {editingSpec === 'bpm' ? (
              <input
                type="number"
                min={40}
                max={300}
                autoFocus
                value={draftBpm}
                onChange={(e) => setDraftBpm(e.target.value)}
                onBlur={commitSpecEdit}
                onKeyDown={(e) => e.key === 'Enter' && commitSpecEdit()}
                className="w-full h-9 bg-zinc-900 border border-emerald-500 rounded px-2 text-xs text-white text-center outline-none tabular-nums"
              />
            ) : (
              <button
                type="button"
                onClick={() => setEditingSpec('bpm')}
                className="h-9 rounded bg-[#121520] hover:bg-zinc-800/90 border border-zinc-800 px-1.5 flex flex-col items-center justify-center cursor-pointer"
                title="Tap to edit BPM"
              >
                <span className="text-[8px] uppercase text-zinc-500 leading-none">BPM</span>
                <span className="text-xs font-bold text-white tabular-nums leading-tight mt-0.5">
                  {project.bpm ?? 120}
                </span>
              </button>
            )}

            {/* Musical Key */}
            {editingSpec === 'key' ? (
              <input
                type="text"
                autoFocus
                value={draftKey}
                onChange={(e) => setDraftKey(e.target.value)}
                onBlur={commitSpecEdit}
                onKeyDown={(e) => e.key === 'Enter' && commitSpecEdit()}
                className="w-full h-9 bg-zinc-900 border border-violet-500 rounded px-2 text-xs text-white text-center outline-none"
              />
            ) : (
              <button
                type="button"
                onClick={() => setEditingSpec('key')}
                className="h-9 rounded bg-[#121520] hover:bg-zinc-800/90 border border-zinc-800 px-1.5 flex flex-col items-center justify-center cursor-pointer min-w-0"
                title="Tap to edit musical key"
              >
                <span className="text-[8px] uppercase text-zinc-500 leading-none">KEY</span>
                <span className="text-xs font-bold text-violet-300 truncate max-w-full leading-tight mt-0.5">
                  {project.musical_key || 'D Minor'}
                </span>
              </button>
            )}

            {/* Time Signature */}
            {editingSpec === 'sig' ? (
              <input
                type="text"
                autoFocus
                value={draftSig}
                onChange={(e) => setDraftSig(e.target.value)}
                onBlur={commitSpecEdit}
                onKeyDown={(e) => e.key === 'Enter' && commitSpecEdit()}
                className="w-full h-9 bg-zinc-900 border border-cyan-500 rounded px-2 text-xs text-white text-center outline-none"
              />
            ) : (
              <button
                type="button"
                onClick={() => setEditingSpec('sig')}
                className="h-9 rounded bg-[#121520] hover:bg-zinc-800/90 border border-zinc-800 px-1.5 flex flex-col items-center justify-center cursor-pointer"
                title="Tap to edit time signature"
              >
                <span className="text-[8px] uppercase text-zinc-500 leading-none">SIG</span>
                <span className="text-xs font-bold text-cyan-300 tabular-nums leading-tight mt-0.5">
                  {project.time_signature || '4/4'}
                </span>
              </button>
            )}
          </div>

          {/* Master Output Volume Fader */}
          <div className="bg-[#090a0f] border border-zinc-800/90 rounded-lg px-3 py-1.5 flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setIsMuted((prev) => !prev)}
              aria-label={isMuted ? 'Unmute master output' : 'Mute master output'}
              className="w-8 h-8 rounded-md bg-[#121520] border border-zinc-800 flex items-center justify-center cursor-pointer shrink-0"
            >
              {isMuted || masterVolume === 0 ? (
                <VolumeX className="w-4 h-4 text-rose-400" />
              ) : (
                <Volume2 className="w-4 h-4 text-emerald-400" />
              )}
            </button>
            <div className="flex-1 min-w-0">
              <div className="flex items-center justify-between text-[9px] font-mono uppercase text-zinc-500 mb-1">
                <span>Master Out</span>
                <span className="text-zinc-300 tabular-nums">{isMuted ? 0 : masterVolume}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                value={isMuted ? 0 : masterVolume}
                onChange={(e) => {
                  setIsMuted(false);
                  setMasterVolume(Number(e.target.value));
                }}
                aria-label="Master output volume"
                className="w-full h-1.5 bg-zinc-800 rounded-lg appearance-none cursor-pointer accent-emerald-400"
              />
            </div>
          </div>
        </div>

        {/* Full-Width Master Timeline Ruler with Clickable Timestamp Markers */}
        <div className="bg-[#06070b] border border-zinc-800/90 rounded-lg px-3 py-2 space-y-1.5">
          <div className="flex items-center justify-between text-[10px] font-mono text-zinc-500 tabular-nums">
            {rulerTicks.map((tick, idx) => (
              <span key={`rtick-${idx}`}>{formatTimecode(tick.time)}</span>
            ))}
          </div>

          <div
            role="slider"
            tabIndex={0}
            aria-label="Master timeline ruler"
            aria-valuemin={0}
            aria-valuemax={Math.round(effectiveTimelineMax)}
            aria-valuenow={Math.round(globalTime)}
            onClick={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
              handleSeek(ratio * effectiveTimelineMax);
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowRight') handleSeek(globalTime + 5);
              if (e.key === 'ArrowLeft') handleSeek(globalTime - 5);
            }}
            className="relative h-6 bg-[#0d0f17] rounded border border-zinc-800/80 cursor-pointer overflow-hidden"
          >
            {/* Played progress fill */}
            <div
              style={{ width: `${playheadPct}%` }}
              className="absolute inset-y-0 left-0 bg-emerald-500/15 border-r-2 border-emerald-400"
            />

            {/* Clickable Marker Pins */}
            {masterMarkers.map((m) => {
              const leftPct = Math.max(0, Math.min(100, (m.timestamp_sec / effectiveTimelineMax) * 100));
              return (
                <button
                  key={m.id}
                  type="button"
                  title={m.label}
                  onClick={(e) => {
                    e.stopPropagation();
                    handleSeek(m.timestamp_sec);
                  }}
                  style={{ left: `${leftPct}%` }}
                  className="absolute top-0.5 bottom-0.5 w-1.5 -ml-[3px] rounded-full bg-amber-400/90 hover:bg-amber-300 z-10 cursor-pointer"
                />
              );
            })}
          </div>
        </div>
      </section>

      {/* Multi-Track Stem Channel Rack */}
      <section className="space-y-2.5">
        <div className="flex items-center justify-between px-1">
          <div className="flex items-center gap-2 text-xs font-mono font-bold uppercase tracking-wider text-zinc-300">
            <Sliders className="w-4 h-4 text-emerald-400" />
            <span>Channel Rack ({(project.stems || []).length})</span>
          </div>
          <span className="text-[11px] font-mono text-zinc-500">
            {anySoloActive ? 'Solo Bus Active' : 'Synced Multi-Track Bus'}
          </span>
        </div>

        {!project.stems || project.stems.length === 0 ? (
          <div className="rounded-xl bg-[#0e1018] border border-dashed border-zinc-800 p-8 text-center space-y-3">
            <Disc className="w-10 h-10 text-zinc-600 mx-auto" />
            <div className="space-y-1">
              <h3 className="text-sm font-mono font-bold text-white uppercase">
                Channel Rack Empty
              </h3>
              <p className="text-xs text-zinc-400 max-w-xs mx-auto">
                Upload multi-track stems (WAV, FLAC, MP3 up to 50 MB) to mix, solo, and leave timestamped feedback.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setTargetStemForVersion(null);
                setStemUploadModalOpen(true);
              }}
              className="h-11 px-5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-black font-mono text-xs font-bold uppercase tracking-wider inline-flex items-center gap-2 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Upload First Stem</span>
            </button>
          </div>
        ) : (
          <div className="space-y-2.5">
            {project.stems.map((stem) => (
              <StemTrackRow
                key={stem.id}
                stem={stem}
                projectId={project.id}
                isPlaying={isPlaying}
                globalTime={globalTime}
                masterVolume={isMuted ? 0 : masterVolume}
                duration={duration}
                anySoloActive={anySoloActive}
                canManage={canManageProject}
                onUpdateStem={(stemId, updates) => onUpdateStemTrack(project.id, stemId, updates)}
                onAddComment={(stemId, sec, comment) =>
                  onAddTimestampComment(project.id, stemId, sec, comment)
                }
                onAddVersion={(stemId) => {
                  setTargetStemForVersion({ id: stemId, title: stem.title });
                  setStemUploadModalOpen(true);
                }}
                onDeleteStem={(stemId) => onDeleteStemTrack(project.id, stemId)}
                onDeleteVersion={(stemId, versionId) =>
                  onDeleteStemVersion(project.id, stemId, versionId)
                }
                onSeek={handleSeek}
                onDurationDetected={handleDurationDetected}
                onPlaybackBlocked={handlePlaybackBlocked}
              />
            ))}
          </div>
        )}
      </section>

      {/* Liner Notes & Production Credits Accordion */}
      <V2ExpandableCard
        title={
          <span className="inline-flex items-center gap-2">
            <FileText className="w-4 h-4 text-violet-400 shrink-0" />
            <span>Liner Notes & Credits</span>
          </span>
        }
        defaultExpanded={bandViewMode === 'full' && Boolean(project.liner_notes || project.credits)}
        theme="darkgrey"
      >
        <div className="bg-[#090a0f] p-4 space-y-3">
          <div>
            <label className="block text-[11px] font-mono font-bold uppercase tracking-wider text-zinc-400 mb-1.5">
              Mix / Tracking Notes
            </label>
            <textarea
              rows={3}
              value={linerNotes}
              onChange={(e) => setLinerNotes(e.target.value)}
              placeholder="Amp settings, mic placement, tempo changes, mix revision targets..."
              className="w-full rounded-lg bg-[#10121a] border border-zinc-800 focus:border-emerald-500/60 p-3 text-xs text-zinc-100 placeholder-zinc-600 outline-none"
            />
          </div>
          <div>
            <label className="block text-[11px] font-mono font-bold uppercase tracking-wider text-zinc-400 mb-1.5">
              Session Credits
            </label>
            <textarea
              rows={2}
              value={credits}
              onChange={(e) => setCredits(e.target.value)}
              placeholder="Producer, mix/master engineer, guest vocalists, studio location..."
              className="w-full rounded-lg bg-[#10121a] border border-zinc-800 focus:border-emerald-500/60 p-3 text-xs text-zinc-100 placeholder-zinc-600 outline-none"
            />
          </div>
          <div className="flex justify-end">
            <button
              type="button"
              disabled={savingNotes}
              onClick={handleSaveLinerNotes}
              className="h-10 px-4 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-emerald-300 font-mono text-xs font-bold uppercase tracking-wider inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{savingNotes ? 'Saving...' : 'Save Notes'}</span>
            </button>
          </div>
        </div>
      </V2ExpandableCard>

      {/* Project Collaborators & Track Roles Accordion */}
      <V2ExpandableCard
        title={
          <span className="inline-flex items-center gap-2">
            <Users className="w-4 h-4 text-cyan-400 shrink-0" />
            <span>Session Collaborators</span>
            <span className="text-[11px] text-zinc-500 font-normal tabular-nums">
              · {(project.collaborators || []).length}
            </span>
          </span>
        }
        defaultExpanded={bandViewMode === 'full'}
        theme="darkgrey"
        headerActions={
          <button
            type="button"
            onClick={() => setInviteModalOpen(true)}
            className="px-2.5 py-1.5 rounded-md bg-violet-500/15 hover:bg-violet-500/25 border border-violet-500/40 text-violet-300 font-mono text-[10px] font-bold uppercase tracking-wider inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
          >
            <UserPlus className="w-3.5 h-3.5" />
            <span>Invite</span>
          </button>
        }
      >
        <div className="bg-[#090a0f] p-4">
          {!project.collaborators || project.collaborators.length === 0 ? (
            <p className="text-xs text-zinc-500">
              No collaborators invited yet. Invite bandmates, session musicians, or mix engineers.
            </p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {project.collaborators.map((collab) => {
                const isConfirmRemove = confirmRemoveCollabId === collab.id;
                return (
                  <div
                    key={collab.id}
                    className="rounded-lg bg-[#10121a] border border-zinc-800/90 p-2.5 flex items-center justify-between gap-2"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-9 h-9 rounded-lg bg-zinc-900 border border-zinc-700 flex items-center justify-center text-xs font-mono font-bold text-zinc-300 overflow-hidden shrink-0">
                        {collab.avatar_url ? (
                          <img
                            src={collab.avatar_url}
                            alt={collab.name || 'Collaborator'}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          (collab.name || 'C').substring(0, 2).toUpperCase()
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-white truncate">
                          {collab.name || collab.handle}
                        </div>
                        <div className="text-[11px] font-mono text-zinc-400 truncate">
                          {collab.track_role} · {collab.access_level.replace('_', ' ')}
                        </div>
                      </div>
                    </div>

                    {canManageProject &&
                      (isConfirmRemove ? (
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={async () => {
                              await onRemoveCollaborator(project.id, collab.id);
                              setConfirmRemoveCollabId(null);
                            }}
                            className="px-2 h-8 rounded bg-rose-600 text-white font-mono text-[10px] font-bold uppercase cursor-pointer"
                          >
                            Remove
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmRemoveCollabId(null)}
                            className="w-8 h-8 rounded bg-zinc-900 border border-zinc-700 text-zinc-400 flex items-center justify-center cursor-pointer"
                            aria-label="Cancel remove collaborator"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmRemoveCollabId(collab.id)}
                          aria-label={`Remove ${collab.name || collab.handle}`}
                          className="w-8 h-8 rounded-lg bg-[#090a0f] border border-zinc-800 hover:border-rose-500/50 text-zinc-500 hover:text-rose-400 flex items-center justify-center cursor-pointer shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      ))}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </V2ExpandableCard>

      <InviteCollaboratorModal
        isOpen={inviteModalOpen}
        onClose={() => setInviteModalOpen(false)}
        songTitle={project.title}
        onInvite={(data) => onInviteCollaborator(project.id, data)}
      />

      <StemUploadModal
        isOpen={stemUploadModalOpen}
        onClose={() => setStemUploadModalOpen(false)}
        targetStemId={targetStemForVersion?.id}
        targetStemTitle={targetStemForVersion?.title}
        onUpload={async (data) => {
          if (targetStemForVersion?.id) {
            await onAddStemVersion(
              project.id,
              targetStemForVersion.id,
              data.file,
              data.notes,
              data.onProgress
            );
          } else {
            await onUploadStem(project.id, data);
          }
        }}
      />
    </div>
  );
};
