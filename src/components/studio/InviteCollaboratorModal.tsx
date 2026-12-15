import React, { useState, useEffect } from 'react';
import {
  X,
  UserPlus,
  Shield,
  Music,
  Mail,
  AtSign,
  Check,
  AlertCircle,
  Loader2,
} from 'lucide-react';
import { CollaboratorRole } from '../../types/studio';

interface InviteCollaboratorModalProps {
  isOpen: boolean;
  onClose: () => void;
  onInvite: (data: {
    handle_or_email: string;
    access_level: CollaboratorRole;
    track_role: string;
  }) => Promise<void> | void;
  songTitle?: string;
}

const ACCESS_ROLES: {
  level: CollaboratorRole;
  label: string;
  desc: string;
  activeClass: string;
}[] = [
  {
    level: 'BAND_MEMBER',
    label: 'Band Member',
    desc: 'Full session editing, stem uploads & take management.',
    activeClass: 'border-emerald-500/60 bg-emerald-950/25 text-emerald-300',
  },
  {
    level: 'SESSION_ARTIST',
    label: 'Session Artist',
    desc: 'Upload stems, record new takes & pin timestamp notes.',
    activeClass: 'border-cyan-500/60 bg-cyan-950/25 text-cyan-300',
  },
  {
    level: 'ENGINEER',
    label: 'Mix / Master Engineer',
    desc: 'Mix leveling, revision uploads & timestamped feedback.',
    activeClass: 'border-amber-500/60 bg-amber-950/25 text-amber-300',
  },
  {
    level: 'GUEST_FEATURE',
    label: 'Guest Feature',
    desc: 'Scoped access for guest solos, vocals, or synth layers.',
    activeClass: 'border-violet-500/60 bg-violet-950/25 text-violet-300',
  },
];

export const InviteCollaboratorModal: React.FC<InviteCollaboratorModalProps> = ({
  isOpen,
  onClose,
  onInvite,
  songTitle,
}) => {
  const [handleOrEmail, setHandleOrEmail] = useState('');
  const [accessLevel, setAccessLevel] = useState<CollaboratorRole>('SESSION_ARTIST');
  const [trackRole, setTrackRole] = useState('');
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
    if (!handleOrEmail.trim() || submitting) return;

    setSubmitting(true);
    setErrorMsg(null);
    try {
      await onInvite({
        handle_or_email: handleOrEmail.trim(),
        access_level: accessLevel,
        track_role: trackRole.trim() || 'Collaborator',
      });
      setHandleOrEmail('');
      setTrackRole('');
      onClose();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to add collaborator. Please retry.');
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
        className="w-full max-w-lg bg-[#090a0f] border border-zinc-800 rounded-xl shadow-2xl relative overflow-hidden text-zinc-100 max-h-[92vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="h-0.5 bg-gradient-to-r from-emerald-500 via-violet-500 to-cyan-500" />

        <div className="p-5 sm:p-6">
          <div className="flex items-center justify-between pb-4 border-b border-zinc-800/80 mb-5">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-lg bg-[#0d1017] border border-violet-500/30 flex items-center justify-center text-violet-400 shrink-0">
                <UserPlus className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h3 className="text-sm font-black uppercase tracking-wider text-white font-mono">
                  Invite Session Collaborator
                </h3>
                <p className="text-[11px] text-zinc-400 truncate">
                  {songTitle ? `Session: ${songTitle}` : 'Multi-track studio collaboration'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              aria-label="Close invite modal"
              className="w-9 h-9 rounded-lg bg-[#0d1017] hover:bg-zinc-900 text-zinc-400 hover:text-white border border-zinc-800 flex items-center justify-center transition-colors cursor-pointer shrink-0 disabled:opacity-50"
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
            {/* Handle or Email */}
            <div>
              <label className="flex items-center justify-between text-[11px] font-mono font-bold uppercase tracking-wider text-zinc-300 mb-1.5">
                <span>Handle or Email</span>
                <span className="text-[9px] text-emerald-400">REQUIRED</span>
              </label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-zinc-500">
                  {handleOrEmail.includes('@') && handleOrEmail.indexOf('@') > 0 ? (
                    <Mail className="w-4 h-4" />
                  ) : (
                    <AtSign className="w-4 h-4" />
                  )}
                </div>
                <input
                  type="text"
                  required
                  disabled={submitting}
                  placeholder="e.g. @vance_drums or engineer@studio.io"
                  value={handleOrEmail}
                  onChange={(e) => setHandleOrEmail(e.target.value)}
                  className="w-full bg-[#0d1017] border border-zinc-800 focus:border-emerald-500 rounded-lg pl-9 pr-3.5 py-2.5 text-xs text-white placeholder-zinc-600 outline-none font-mono disabled:opacity-50"
                />
              </div>
            </div>

            {/* Access Level */}
            <div>
              <label className="flex items-center gap-1.5 text-[11px] font-mono font-bold uppercase tracking-wider text-zinc-300 mb-1.5">
                <Shield className="w-3.5 h-3.5 text-violet-400" />
                <span>Access Role</span>
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {ACCESS_ROLES.map((role) => {
                  const isSelected = accessLevel === role.level;
                  return (
                    <button
                      key={role.level}
                      type="button"
                      disabled={submitting}
                      onClick={() => setAccessLevel(role.level)}
                      className={`p-3 rounded-lg border text-left transition-all cursor-pointer disabled:opacity-50 ${
                        isSelected
                          ? role.activeClass
                          : 'bg-[#0d1017] border-zinc-800 hover:border-zinc-700 text-zinc-400'
                      }`}
                    >
                      <div className="flex items-center justify-between mb-1">
                        <span className="text-xs font-bold font-mono text-white">{role.label}</span>
                        {isSelected && <Check className="w-3.5 h-3.5 shrink-0" />}
                      </div>
                      <p className="text-[10px] text-zinc-400 leading-snug">{role.desc}</p>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Track Role */}
            <div>
              <label className="flex items-center gap-1.5 text-[11px] font-mono font-bold uppercase tracking-wider text-zinc-300 mb-1.5">
                <Music className="w-3.5 h-3.5 text-cyan-400" />
                <span>Instrument / Credit Role</span>
              </label>
              <input
                type="text"
                disabled={submitting}
                placeholder="e.g. Session Drums, Lead Guitar, Mix Engineer"
                value={trackRole}
                onChange={(e) => setTrackRole(e.target.value)}
                className="w-full bg-[#0d1017] border border-zinc-800 focus:border-cyan-500 rounded-lg px-3.5 py-2.5 text-xs text-white placeholder-zinc-600 outline-none font-mono disabled:opacity-50"
              />
            </div>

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
                disabled={submitting || !handleOrEmail.trim()}
                className="px-5 h-10 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-[11px] font-mono font-black uppercase tracking-wider transition-colors flex items-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
              >
                {submitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Sending...</span>
                  </>
                ) : (
                  <>
                    <UserPlus className="w-4 h-4" />
                    <span>Send Invite</span>
                  </>
                )}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
};
