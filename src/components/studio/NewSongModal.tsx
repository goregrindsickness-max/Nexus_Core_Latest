import React, { useState, useEffect } from 'react';
import { X, Disc, Activity, Radio, Clock, Plus, AlertCircle } from 'lucide-react';
import { ProjectStatus } from '../../types/studio';
import { STAGE_LABELS } from './SongWorkspace';

interface NewSongModalProps {
  isOpen: boolean;
  onClose: () => void;
  onCreate: (data: {
    title: string;
    bpm: number;
    musical_key: string;
    time_signature?: string;
    status: ProjectStatus;
    description?: string;
  }) => Promise<void> | void;
}

const STATUS_OPTIONS: ProjectStatus[] = [
  'DRAFT',
  'IN_PROGRESS',
  'MIXING',
  'MASTERING',
  'COMPLETED',
];

const TIME_SIG_PRESETS = ['4/4', '3/4', '6/8', '5/4', '7/8'];

export const NewSongModal: React.FC<NewSongModalProps> = ({
  isOpen,
  onClose,
  onCreate,
}) => {
  const [title, setTitle] = useState('');
  const [bpm, setBpm] = useState(128);
  const [musicalKey, setMusicalKey] = useState('D Minor');
  const [timeSignature, setTimeSignature] = useState('4/4');
  const [status, setStatus] = useState<ProjectStatus>('IN_PROGRESS');
  const [description, setDescription] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, submitting, onClose]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || submitting) return;

    setSubmitting(true);
    setErrorMsg(null);
    try {
      await onCreate({
        title: title.trim(),
        bpm: Math.min(300, Math.max(30, Number(bpm) || 120)),
        musical_key: musicalKey.trim() || 'C Minor',
        time_signature: timeSignature.trim() || '4/4',
        status,
        description: description.trim(),
      });
      setTitle('');
      setDescription('');
      setTimeSignature('4/4');
      setStatus('IN_PROGRESS');
      onClose();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to initialize session. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[200] bg-black/85 backdrop-blur-md flex items-center justify-center p-4"
      onClick={() => {
        if (!submitting) onClose();
      }}
    >
      <div
        className="w-full max-w-md bg-[#090a0f] border border-zinc-800 rounded-xl shadow-2xl relative overflow-hidden text-zinc-100"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="h-0.5 bg-gradient-to-r from-emerald-500 via-violet-500 to-cyan-500" />

        <div className="p-5 sm:p-6">
          <div className="flex items-center justify-between pb-4 border-b border-zinc-800/80 mb-5">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-lg bg-[#0d1017] border border-emerald-500/30 flex items-center justify-center text-emerald-400">
                <Disc className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-black uppercase tracking-wider text-white font-mono">
                  New Studio Session
                </h3>
                <p className="text-[11px] text-zinc-400">
                  Create a multi-track session for stems & mix notes
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              aria-label="Close new session modal"
              className="w-9 h-9 rounded-lg bg-[#0d1017] hover:bg-zinc-900 text-zinc-400 hover:text-white border border-zinc-800 flex items-center justify-center transition-colors cursor-pointer disabled:opacity-50"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {errorMsg && (
            <div className="mb-4 px-3 py-2.5 rounded-lg bg-rose-950/40 border border-rose-500/40 text-rose-300 text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
              <span>{errorMsg}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {/* Title */}
            <div>
              <label className="flex items-center justify-between text-[11px] font-mono font-bold uppercase tracking-wider text-zinc-300 mb-1.5">
                <span>Track / Session Title</span>
                <span className="text-[9px] text-emerald-400">REQUIRED</span>
              </label>
              <input
                type="text"
                required
                placeholder="e.g. Necrotic Horizon"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full bg-[#0d1017] border border-zinc-800 focus:border-emerald-500 rounded-lg px-3.5 py-2.5 text-xs text-white placeholder-zinc-600 outline-none font-mono"
              />
            </div>

            {/* BPM, Key & Time Signature */}
            <div className="grid grid-cols-3 gap-2.5">
              <div>
                <label className="flex items-center gap-1 text-[10px] font-mono font-bold uppercase tracking-wider text-zinc-400 mb-1.5">
                  <Activity className="w-3 h-3 text-emerald-400" />
                  <span>BPM</span>
                </label>
                <input
                  type="number"
                  min={30}
                  max={300}
                  value={bpm}
                  onChange={(e) => setBpm(Number(e.target.value))}
                  className="w-full bg-[#0d1017] border border-zinc-800 focus:border-emerald-500 rounded-lg px-3 py-2.5 text-xs text-white outline-none font-mono tabular-nums"
                />
              </div>

              <div>
                <label className="flex items-center gap-1 text-[10px] font-mono font-bold uppercase tracking-wider text-zinc-400 mb-1.5">
                  <Radio className="w-3 h-3 text-violet-400" />
                  <span>Key</span>
                </label>
                <input
                  type="text"
                  placeholder="D Minor"
                  value={musicalKey}
                  onChange={(e) => setMusicalKey(e.target.value)}
                  className="w-full bg-[#0d1017] border border-zinc-800 focus:border-violet-500 rounded-lg px-3 py-2.5 text-xs text-white outline-none font-mono"
                />
              </div>

              <div>
                <label className="flex items-center gap-1 text-[10px] font-mono font-bold uppercase tracking-wider text-zinc-400 mb-1.5">
                  <Clock className="w-3 h-3 text-cyan-400" />
                  <span>Time Sig</span>
                </label>
                <input
                  type="text"
                  list="studio-time-sigs"
                  placeholder="4/4"
                  value={timeSignature}
                  onChange={(e) => setTimeSignature(e.target.value)}
                  className="w-full bg-[#0d1017] border border-zinc-800 focus:border-cyan-500 rounded-lg px-3 py-2.5 text-xs text-white outline-none font-mono tabular-nums"
                />
                <datalist id="studio-time-sigs">
                  {TIME_SIG_PRESETS.map((sig) => (
                    <option key={sig} value={sig} />
                  ))}
                </datalist>
              </div>
            </div>

            {/* Workflow Stage */}
            <div>
              <label className="block text-[11px] font-mono font-bold uppercase tracking-wider text-zinc-300 mb-1.5">
                Workflow Stage
              </label>
              <div className="grid grid-cols-5 gap-1.5">
                {STATUS_OPTIONS.map((st) => {
                  const active = status === st;
                  const meta = STAGE_LABELS[st];
                  return (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setStatus(st)}
                      className={`h-9 rounded-lg border text-[10px] font-mono font-bold uppercase tracking-wider transition-all cursor-pointer ${
                        active
                          ? meta.colorClass
                          : 'bg-[#0d1017] border-zinc-800 text-zinc-500 hover:text-zinc-300 hover:border-zinc-700'
                      }`}
                    >
                      {meta.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Description */}
            <div>
              <label className="block text-[11px] font-mono font-bold uppercase tracking-wider text-zinc-300 mb-1.5">
                Session Notes
              </label>
              <textarea
                rows={2}
                placeholder="Tuning, arrangement structure, reference mixes..."
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="w-full bg-[#0d1017] border border-zinc-800 focus:border-emerald-500 rounded-lg p-3 text-xs text-white placeholder-zinc-600 outline-none resize-none"
              />
            </div>

            {/* Actions */}
            <div className="pt-3 border-t border-zinc-800/80 flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={onClose}
                disabled={submitting}
                className="px-4 h-10 rounded-lg bg-[#0d1017] hover:bg-zinc-900 text-zinc-300 border border-zinc-800 text-[11px] font-mono font-bold uppercase tracking-wider transition-colors cursor-pointer disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting || !title.trim()}
                className="px-5 h-10 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-[#090a0f] text-[11px] font-mono font-black uppercase tracking-wider transition-colors flex items-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>{submitting ? 'Creating...' : 'Create Session'}</span>
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
};
