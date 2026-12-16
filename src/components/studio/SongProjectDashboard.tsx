import React, { useState, useMemo, useEffect } from 'react';
import {
  Plus,
  Disc,
  ChevronRight,
  Layers,
  Trash2,
  Check,
  X,
  Sliders,
} from 'lucide-react';
import { SongProject, ProjectStatus } from '../../types/studio';
import { inferStemCategory } from '../../hooks/useSongProjects';
import { V2ExpandableCard } from '../V2ExpandableCard';
import { NewSongModal } from './NewSongModal';
import { AudioVaultRack } from './AudioVaultRack';
import { STAGE_LABELS } from './SongWorkspace';
import {
  buildSmoothEnvelopeFallback,
  getCachedWaveformPeaks,
  STEM_CATEGORY_STYLES,
} from './waveformDecoder';

interface SongProjectDashboardProps {
  bandId: string;
  bandName: string;
  activeBand?: any;
  userProfile?: any;
  bandViewMode?: 'simple' | 'full';
  activeClearanceLevel?: number;
  projects: SongProject[];
  loading: boolean;
  canManageProject: (project: SongProject) => boolean;
  onSelectProject: (projectId: string) => void;
  onCreateProject: (data: {
    title: string;
    bpm: number;
    musical_key: string;
    time_signature?: string;
    status: ProjectStatus;
    description?: string;
  }) => Promise<void> | void;
  onDeleteProject: (projectId: string) => Promise<boolean>;
  triggerNotification?: (msg: string) => void;
}

const formatRelativeDate = (iso?: string): string => {
  if (!iso) return 'Recently';
  const ts = new Date(iso).getTime();
  if (!Number.isFinite(ts)) return 'Recently';
  const diffMin = Math.floor((Date.now() - ts) / 60000);
  if (diffMin < 1) return 'Just now';
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHrs = Math.floor(diffMin / 60);
  if (diffHrs < 24) return `${diffHrs}h ago`;
  const diffDays = Math.floor(diffHrs / 24);
  if (diffDays < 30) return `${diffDays}d ago`;
  return new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
};

const MiniSessionWaveform: React.FC<{ project: SongProject }> = ({ project }) => {
  const stems = project.stems || [];
  const rows = useMemo(() => {
    if (stems.length === 0) {
      return [
        {
          id: `${project.id}-empty`,
          colorClass: 'bg-zinc-700',
          bars: buildSmoothEnvelopeFallback(project.id || project.title, 32),
        },
      ];
    }
    return stems.slice(0, 3).map((stem) => {
      const cat = stem.instrument_category || inferStemCategory(stem.title, stem.track_role);
      const st = STEM_CATEGORY_STYLES[cat] || STEM_CATEGORY_STYLES.other;
      const selVer =
        stem.versions?.find((v) => v.id === stem.selected_version_id) || stem.versions?.[0];
      const cached = selVer?.file_url ? getCachedWaveformPeaks(selVer.file_url, 32) : null;
      return {
        id: stem.id,
        colorClass: st.spineBg,
        bars: cached?.peaks || buildSmoothEnvelopeFallback(selVer?.file_url || stem.id, 32),
      };
    });
  }, [project.id, project.title, stems]);

  return (
    <div className="bg-[#07080d] border border-zinc-800/80 rounded-lg px-2.5 py-2 space-y-1">
      {rows.map((row) => (
        <div key={row.id} className="h-3 flex items-center gap-[2px]">
          {row.bars.map((pk, idx) => (
            <div
              key={`${row.id}-${idx}`}
              style={{ height: `${Math.max(20, Math.round(pk * 100))}%` }}
              className={`flex-1 rounded-[1px] ${row.colorClass} opacity-75`}
            />
          ))}
        </div>
      ))}
    </div>
  );
};

export const SongProjectDashboard: React.FC<SongProjectDashboardProps> = ({
  bandId,
  bandName,
  activeBand,
  userProfile,
  bandViewMode = 'full',
  activeClearanceLevel,
  projects,
  loading,
  canManageProject,
  onSelectProject,
  onCreateProject,
  onDeleteProject,
  triggerNotification,
}) => {
  const [newSongModalOpen, setNewSongModalOpen] = useState(false);
  const [stageFilter, setStageFilter] = useState<'ALL' | ProjectStatus>('ALL');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const filteredProjects = useMemo(() => {
    if (stageFilter === 'ALL') return projects;
    return projects.filter((p) => p.status === stageFilter);
  }, [projects, stageFilter]);

  useEffect(() => {
    const handleQuickAction = (e: Event) => {
      const action = (e as CustomEvent)?.detail?.action;
      if (action === 'new-song') {
        setNewSongModalOpen(true);
      } else if (action === 'upload-stem') {
        if (projects.length > 0) {
          onSelectProject(projects[0].id);
          triggerNotification?.(`Opened "${projects[0].title}" — tap Add Stem to upload.`);
        } else {
          setNewSongModalOpen(true);
          triggerNotification?.('Create a song session first to attach stems.');
        }
      }
    };
    window.addEventListener('nexus_studio_quick_action', handleQuickAction);
    return () => window.removeEventListener('nexus_studio_quick_action', handleQuickAction);
  }, [projects, onSelectProject, triggerNotification]);

  return (
    <div className="w-full bg-[#090a0f] text-zinc-100 px-3 sm:px-4 pt-3 pb-6 space-y-4">
      {/* Compact Hardware Console Header */}
      <div className="rounded-xl bg-[#10121a] border border-zinc-800/90 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="text-[11px] font-mono text-emerald-400 uppercase tracking-wider">
            {bandName} · Studio Console
          </div>
          <h1 className="text-lg font-bold text-white tracking-tight mt-0.5">
            Sessions & Audio Vault
          </h1>
          <p className="text-xs text-zinc-400 mt-0.5">
            Multi-stem collaboration, timestamped mix notes, and band-scoped master bounces.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setNewSongModalOpen(true)}
          className="h-11 px-4 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-black font-mono font-bold text-xs uppercase tracking-wider inline-flex items-center justify-center gap-2 cursor-pointer shrink-0 shadow-[0_0_16px_rgba(16,185,129,0.28)] whitespace-nowrap"
        >
          <Plus className="w-4 h-4" />
          <span>New Session</span>
        </button>
      </div>

      {/* Multi-Track Sessions Accordion */}
      <V2ExpandableCard
        title={
          <span className="inline-flex items-center gap-2">
            <Sliders className="w-4 h-4 text-violet-400 shrink-0" />
            <span>Multi-Track Song Sessions</span>
            <span className="text-[11px] text-zinc-500 font-normal tabular-nums">
              · {projects.length}
            </span>
          </span>
        }
        defaultExpanded={true}
        theme="darkgrey"
      >
        <div className="bg-[#090a0f] p-3.5 space-y-3.5">
          {/* Interactive Stage Filter Control */}
          {projects.length > 0 && (
            <div className="flex items-center gap-1 overflow-x-auto pb-1 scrollbar-none">
              {(['ALL', 'DRAFT', 'IN_PROGRESS', 'MIXING', 'MASTERING', 'COMPLETED'] as const).map(
                (st) => {
                  const active = stageFilter === st;
                  const label = st === 'ALL' ? 'All' : STAGE_LABELS[st].label;
                  return (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setStageFilter(st)}
                      className={`h-8 px-3 rounded-md font-mono text-[11px] font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                        active
                          ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/50'
                          : 'bg-[#11131b] text-zinc-400 border border-zinc-800 hover:text-zinc-200'
                      }`}
                    >
                      {label}
                    </button>
                  );
                }
              )}
            </div>
          )}

          {loading ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {[1, 2].map((n) => (
                <div
                  key={`proj-skel-${n}`}
                  className="h-44 rounded-xl bg-[#10121a] border border-zinc-800/80 animate-pulse"
                />
              ))}
            </div>
          ) : filteredProjects.length === 0 ? (
            <div className="rounded-xl bg-[#0d0f17] border border-dashed border-zinc-800 p-8 text-center space-y-3">
              <Disc className="w-10 h-10 text-zinc-600 mx-auto" />
              <div className="space-y-1">
                <h3 className="text-sm font-mono font-bold text-white uppercase">
                  {projects.length === 0
                    ? `No Sessions Yet for ${bandName}`
                    : 'No Sessions in This Stage'}
                </h3>
                <p className="text-xs text-zinc-400 max-w-xs mx-auto">
                  {projects.length === 0
                    ? 'Create your first song session to upload multi-track stems and share timestamped mix notes.'
                    : 'Switch the stage filter above or start a new session.'}
                </p>
              </div>
              {projects.length === 0 && (
                <button
                  type="button"
                  onClick={() => setNewSongModalOpen(true)}
                  className="h-10 px-4 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-black font-mono text-xs font-bold uppercase tracking-wider inline-flex items-center gap-2 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>Create First Session</span>
                </button>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {filteredProjects.map((proj) => {
                const stemCount = proj.stems?.length || 0;
                const collabCount = proj.collaborators?.length || 0;
                const stageMeta = STAGE_LABELS[proj.status] || STAGE_LABELS.IN_PROGRESS;
                const isConfirmDelete = confirmDeleteId === proj.id;
                const manageable = canManageProject(proj);

                return (
                  <div
                    key={proj.id}
                    onClick={() => onSelectProject(proj.id)}
                    className="rounded-xl bg-[#10121a] hover:bg-[#141722] border border-zinc-800/90 hover:border-emerald-500/40 p-3.5 transition-all cursor-pointer group flex flex-col justify-between gap-3"
                  >
                    {/* Top: Session Title & Workflow Stage */}
                    <div className="space-y-1.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <h3 className="text-sm font-bold text-white group-hover:text-emerald-300 transition-colors truncate">
                            {proj.title}
                          </h3>
                          <div className="flex items-center gap-1.5 text-[11px] font-mono text-zinc-400 mt-0.5 tabular-nums">
                            <span className="text-zinc-200 font-semibold">{proj.bpm ?? 120} BPM</span>
                            <span aria-hidden="true">·</span>
                            <span className="truncate">{proj.musical_key || 'D Minor'}</span>
                            <span aria-hidden="true">·</span>
                            <span>{proj.time_signature || '4/4'}</span>
                          </div>
                        </div>

                        <span
                          className={`text-[10px] font-mono font-bold uppercase px-2 py-0.5 rounded border shrink-0 ${stageMeta.colorClass}`}
                        >
                          {stageMeta.label}
                        </span>
                      </div>

                      {proj.description && (
                        <p className="text-xs text-zinc-400 line-clamp-1">{proj.description}</p>
                      )}
                    </div>

                    {/* Mini Multi-Stem Waveform Preview Strip */}
                    <MiniSessionWaveform project={proj} />

                    {/* Footer: Collaborators, Stem Count, Updated Time & Inline Delete */}
                    <div className="pt-2 border-t border-zinc-800/80 flex items-center justify-between gap-2 text-[11px] font-mono text-zinc-400">
                      <div className="flex items-center gap-2.5 min-w-0">
                        {collabCount > 0 && (
                          <div className="flex items-center -space-x-1.5 shrink-0">
                            {(proj.collaborators || []).slice(0, 3).map((collab) => (
                              <div
                                key={collab.id}
                                className="w-6 h-6 rounded-full border border-[#10121a] bg-zinc-800 flex items-center justify-center text-[9px] font-bold text-zinc-200 overflow-hidden"
                              >
                                {collab.avatar_url ? (
                                  <img
                                    src={collab.avatar_url}
                                    alt={collab.name || 'Member'}
                                    referrerPolicy="no-referrer"
                                    className="w-full h-full object-cover"
                                  />
                                ) : (
                                  (collab.name || 'C').substring(0, 2).toUpperCase()
                                )}
                              </div>
                            ))}
                          </div>
                        )}

                        <span className="inline-flex items-center gap-1 tabular-nums shrink-0">
                          <Layers className="w-3.5 h-3.5 text-violet-400" />
                          {stemCount}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="truncate text-zinc-500">
                          {formatRelativeDate(proj.updated_at || proj.created_at)}
                        </span>
                      </div>

                      <div
                        className="flex items-center gap-1 shrink-0"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {manageable &&
                          (isConfirmDelete ? (
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={async () => {
                                  await onDeleteProject(proj.id);
                                  setConfirmDeleteId(null);
                                }}
                                className="px-2 h-8 rounded bg-rose-600 text-white text-[10px] font-bold uppercase inline-flex items-center gap-1 cursor-pointer"
                              >
                                <Check className="w-3 h-3" />
                                <span>Del</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="w-8 h-8 rounded bg-zinc-900 border border-zinc-700 text-zinc-300 flex items-center justify-center cursor-pointer"
                                aria-label="Cancel delete session"
                              >
                                <X className="w-3 h-3" />
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(proj.id)}
                              aria-label={`Delete ${proj.title}`}
                              className="w-8 h-8 rounded-lg bg-[#090a0f] border border-zinc-800 hover:border-rose-500/50 text-zinc-500 hover:text-rose-400 flex items-center justify-center cursor-pointer transition-colors"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          ))}

                        <button
                          type="button"
                          onClick={() => onSelectProject(proj.id)}
                          aria-label={`Open ${proj.title}`}
                          className="w-8 h-8 rounded-lg bg-emerald-500/10 group-hover:bg-emerald-500 text-emerald-400 group-hover:text-black flex items-center justify-center transition-colors cursor-pointer"
                        >
                          <ChevronRight className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </V2ExpandableCard>

      {/* Band-Scoped Audio Vault & Masters Rack Accordion */}
      <AudioVaultRack
        bandId={bandId}
        bandName={bandName}
        activeBand={activeBand}
        userProfile={userProfile}
        activeClearanceLevel={activeClearanceLevel}
        defaultExpanded={bandViewMode === 'full' || projects.length === 0}
        triggerNotification={triggerNotification}
      />

      <NewSongModal
        isOpen={newSongModalOpen}
        onClose={() => setNewSongModalOpen(false)}
        onCreate={onCreateProject}
      />
    </div>
  );
};
