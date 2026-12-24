import React from 'react';
import { ExternalLink, Music, Send, X } from 'lucide-react';
import { SettingsWorkspaceAccent } from '../settings/SettingsShell';

export interface ExpandedThoughtItem {
  id?: string;
  name: string;
  handle?: string;
  avatar?: string;
  note: string;
  song?: string;
  roleBadge?: string;
  rawProfile?: any;
  isMine?: boolean;
}

interface InboxNoteCreationModalProps {
  isOpen: boolean;
  workspaceAccent: SettingsWorkspaceAccent;
  userProfile: any;
  newNoteText: string;
  setNewNoteText: (val: string) => void;
  onClose: () => void;
  onShareNote: (trimmed: string) => Promise<void> | void;
}

export const InboxNoteCreationModal: React.FC<InboxNoteCreationModalProps> = ({
  isOpen,
  workspaceAccent,
  userProfile,
  newNoteText,
  setNewNoteText,
  onClose,
  onShareNote,
}) => {
  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[10065] bg-black/88 backdrop-blur-md flex flex-col items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-sm bg-[#090a0f] border border-white/[0.1] rounded-2xl overflow-hidden shadow-2xl relative"
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="h-[2px] w-full"
          style={{
            background: `linear-gradient(90deg, transparent, ${workspaceAccent.hex}, transparent)`,
          }}
        />
        <div className="p-6 flex flex-col items-center gap-5">
          <div className="w-full flex items-center justify-between">
            <h2 className="text-base font-bold text-white">New Scene Note</h2>
            <button
              type="button"
              onClick={onClose}
              className="w-8 h-8 flex items-center justify-center text-zinc-400 hover:text-white rounded-xl hover:bg-white/[0.06] cursor-pointer"
              aria-label="Close note modal"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="relative mt-10 w-full flex justify-center">
            <div className="absolute -top-11 left-1/2 -translate-x-1/2 w-56 text-center z-20">
              <input
                type="text"
                autoFocus
                placeholder="Share a thought..."
                value={newNoteText}
                onChange={(e) => setNewNoteText(e.target.value.slice(0, 60))}
                className="bg-[#12151e] text-white text-sm px-4 py-2.5 rounded-2xl w-full text-center outline-none border border-white/[0.12] placeholder:text-zinc-500 shadow-xl"
                style={{ borderColor: newNoteText.trim() ? `${workspaceAccent.hex}66` : undefined }}
              />
            </div>

            <div
              className="w-24 h-24 rounded-full bg-zinc-800 border-2 overflow-hidden shadow-2xl relative z-10 mx-auto mt-6"
              style={{ borderColor: `${workspaceAccent.hex}88` }}
            >
              {userProfile?.avatar || userProfile?.avatar_url ? (
                <img
                  src={userProfile.avatar || userProfile.avatar_url}
                  alt="You"
                  className="w-full h-full object-cover"
                  referrerPolicy="no-referrer"
                />
              ) : (
                <div className="w-full h-full flex items-center justify-center text-2xl font-bold text-zinc-400">
                  {userProfile?.name?.substring(0, 2).toUpperCase() ||
                    userProfile?.full_name?.substring(0, 2).toUpperCase() ||
                    'YOU'}
                </div>
              )}
            </div>
          </div>

          <p className="text-xs text-zinc-400 text-center">
            Visible to scene contacts in the active notes strip ({newNoteText.length}/60).
          </p>

          <button
            type="button"
            onClick={() => {
              const trimmed = newNoteText.trim();
              if (!trimmed) return;
              void onShareNote(trimmed);
            }}
            disabled={!newNoteText.trim()}
            className={`w-full min-h-[44px] font-bold rounded-xl text-xs uppercase tracking-wider disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer transition-all ${workspaceAccent.buttonClass}`}
          >
            Share Note
          </button>
        </div>
      </div>
    </div>
  );
};

interface InboxExpandedThoughtModalProps {
  expandedThought: ExpandedThoughtItem | null;
  workspaceAccent: SettingsWorkspaceAccent;
  onClose: () => void;
  onClearMyNote: () => Promise<void> | void;
  onOpenUpdateMyNote: () => void;
  onMessageAuthor: (thought: ExpandedThoughtItem) => void;
  onViewProfile: (thought: ExpandedThoughtItem) => void;
}

export const InboxExpandedThoughtModal: React.FC<InboxExpandedThoughtModalProps> = ({
  expandedThought,
  workspaceAccent,
  onClose,
  onClearMyNote,
  onOpenUpdateMyNote,
  onMessageAuthor,
  onViewProfile,
}) => {
  if (!expandedThought) return null;

  return (
    <div
      className="fixed inset-0 z-[10070] bg-black/80 backdrop-blur-md flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="bg-[#090a0f] border border-white/[0.1] rounded-2xl max-w-xs w-full shadow-2xl relative overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="h-[2px] w-full"
          style={{
            background: `linear-gradient(90deg, transparent, ${workspaceAccent.hex}, transparent)`,
          }}
        />
        <div className="p-5 flex flex-col items-center text-center relative">
          <button
            type="button"
            onClick={onClose}
            className="absolute top-3 right-3 w-9 h-9 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] text-zinc-400 hover:text-white flex items-center justify-center cursor-pointer"
            title="Close"
            aria-label="Close note preview"
          >
            <X className="w-4 h-4" />
          </button>

          <div
            className="w-16 h-16 rounded-full bg-zinc-800 border-2 overflow-hidden mb-3"
            style={{ borderColor: `${workspaceAccent.hex}aa` }}
          >
            {expandedThought.avatar ? (
              <img
                src={expandedThought.avatar}
                alt={expandedThought.name}
                className="w-full h-full object-cover"
                referrerPolicy="no-referrer"
              />
            ) : (
              <div className="w-full h-full flex items-center justify-center font-bold text-zinc-200 text-lg">
                {expandedThought.name.substring(0, 2).toUpperCase()}
              </div>
            )}
          </div>

          <h3 className="text-sm font-bold text-white">{expandedThought.name}</h3>
          {expandedThought.handle && (
            <span className="text-xs text-zinc-400 mt-0.5">{expandedThought.handle}</span>
          )}
          <span
            className="text-[11px] font-semibold mt-1 mb-3"
            style={{ color: workspaceAccent.hex }}
          >
            {expandedThought.isMine ? 'Your Note' : `${expandedThought.roleBadge || 'Member'}`}
          </span>

          <div className="w-full bg-[#12151e] border border-white/[0.07] rounded-xl p-3.5 text-xs text-zinc-100 leading-relaxed text-left">
            &ldquo;{expandedThought.note}&rdquo;
          </div>

          {expandedThought.song && (
            <div className="w-full flex items-center justify-center gap-2 bg-white/[0.04] border border-white/[0.07] p-2 rounded-xl text-xs text-zinc-300 mt-2.5">
              <Music className="w-3.5 h-3.5 shrink-0" style={{ color: workspaceAccent.hex }} />
              <span className="truncate">{expandedThought.song}</span>
            </div>
          )}

          <div className="w-full flex flex-col gap-2 mt-4">
            {expandedThought.isMine ? (
              <div className="w-full flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void onClearMyNote()}
                  className="flex-1 min-h-[42px] px-3 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 border border-rose-500/30 text-xs font-semibold transition-colors cursor-pointer"
                >
                  Clear Note
                </button>
                <button
                  type="button"
                  onClick={onOpenUpdateMyNote}
                  className="flex-1 min-h-[42px] px-3 rounded-xl bg-white/[0.08] hover:bg-white/[0.12] text-white text-xs font-semibold transition-colors cursor-pointer"
                >
                  Update
                </button>
              </div>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => onMessageAuthor(expandedThought)}
                  className={`w-full min-h-[42px] px-4 rounded-xl font-bold text-xs transition-all flex items-center justify-center gap-2 cursor-pointer ${workspaceAccent.buttonClass}`}
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>Message {expandedThought.name.split(' ')[0]}</span>
                </button>
                {expandedThought.rawProfile && (
                  <button
                    type="button"
                    onClick={() => onViewProfile(expandedThought)}
                    className="w-full min-h-[42px] px-3 rounded-xl bg-white/[0.06] hover:bg-white/[0.1] text-zinc-200 text-xs font-medium flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>View Profile</span>
                  </button>
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
