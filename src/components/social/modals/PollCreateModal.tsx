import React from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { X, Vote, Music, Sparkles, Plus, Trash2 } from 'lucide-react';
import ObsidianToggleSwitch from '../../ui/ObsidianToggleSwitch';

interface PollCreateModalProps {
  isOpen: boolean;
  onClose: () => void;
  pollVariant: 'standard' | 'encore_setlist' | 'promoter_lineup';
  setPollVariant: (val: 'standard' | 'encore_setlist' | 'promoter_lineup') => void;
  pollQuestion: string;
  setPollQuestion: (val: string) => void;
  pollOptions: string[];
  setPollOptions: React.Dispatch<React.SetStateAction<string[]>>;
  pollIsTimed: boolean;
  setPollIsTimed: (val: boolean) => void;
  pollTimerDays: string;
  setPollTimerDays: (val: string) => void;
  pollTimerHours: string;
  setPollTimerHours: (val: string) => void;
  triggerNotification?: (msg: string) => void;
}

export const PollCreateModal: React.FC<PollCreateModalProps> = ({
  isOpen,
  onClose,
  pollVariant,
  setPollVariant,
  pollQuestion,
  setPollQuestion,
  pollOptions,
  setPollOptions,
  pollIsTimed,
  setPollIsTimed,
  pollTimerDays,
  setPollTimerDays,
  pollTimerHours,
  setPollTimerHours,
  triggerNotification,
}) => {
  return (
    <AnimatePresence>
      {isOpen && (
        <div className="fixed inset-0 z-[120] bg-black/85 flex items-center justify-center p-4 backdrop-blur-sm animate-in fade-in duration-200">
          <motion.div 
            initial={{ scale: 0.95, opacity: 0, y: 10 }}
            animate={{ scale: 1, opacity: 1, y: 0 }}
            exit={{ scale: 0.95, opacity: 0, y: 10 }}
            className="bg-[#090a0f] border border-white/10 rounded-2xl w-full max-w-md max-h-[90vh] flex flex-col overflow-hidden shadow-2xl relative"
          >
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-white/10 bg-[#0d0f17] shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <Vote className="w-4 h-4 text-purple-400 shrink-0" />
                <h3 className="text-sm font-black text-white uppercase tracking-wider font-display truncate">Create Poll</h3>
              </div>
              <button 
                type="button"
                onClick={onClose}
                aria-label="Close poll modal"
                className="bg-white/[0.04] hover:bg-white/[0.1] text-zinc-400 hover:text-white p-1.5 rounded-full border border-white/10 transition-colors cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 overflow-y-auto flex-1">
              {/* Poll type selector */}
              <div>
                <label className="block text-[10px] font-black uppercase text-zinc-500 tracking-wide mb-1.5">Poll Purpose</label>
                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => setPollVariant('standard')}
                    className={`flex flex-col items-center justify-center p-2 rounded-xl border text-center transition-all cursor-pointer ${
                      pollVariant === 'standard'
                        ? 'bg-purple-950/40 border-purple-500/70 text-purple-400 shadow-[0_0_10px_rgba(168,85,247,0.2)]'
                        : 'bg-zinc-950 border-zinc-900 text-zinc-500 hover:border-zinc-800 hover:text-zinc-400'
                    }`}
                  >
                    <Vote className="w-4 h-4 mb-1" />
                    <span className="text-[9px] font-black uppercase tracking-wider">General</span>
                    <span className="text-[7px] text-zinc-500 mt-0.5 leading-tight">Standard Poll</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setPollVariant('encore_setlist')}
                    className={`flex flex-col items-center justify-center p-2 rounded-xl border text-center transition-all cursor-pointer ${
                      pollVariant === 'encore_setlist'
                        ? 'bg-emerald-950/40 border-[#39ff14]/70 text-[#39ff14] shadow-[0_0_10px_rgba(57,255,20,0.2)]'
                        : 'bg-zinc-950 border-zinc-900 text-zinc-500 hover:border-zinc-800 hover:text-zinc-400'
                    }`}
                  >
                    <Music className="w-4 h-4 mb-1" />
                    <span className="text-[9px] font-black uppercase tracking-wider">Encore Song</span>
                    <span className="text-[7px] text-zinc-500 mt-0.5 leading-tight">Band Setlist Request</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setPollVariant('promoter_lineup')}
                    className={`flex flex-col items-center justify-center p-2 rounded-xl border text-center transition-all cursor-pointer ${
                      pollVariant === 'promoter_lineup'
                        ? 'bg-yellow-950/40 border-[#f3ff00]/70 text-[#f3ff00] shadow-[0_0_10px_rgba(243,255,0,0.2)]'
                        : 'bg-zinc-950 border-zinc-900 text-zinc-500 hover:border-zinc-800 hover:text-zinc-400'
                    }`}
                  >
                    <Sparkles className="w-4 h-4 mb-1" />
                    <span className="text-[9px] font-black uppercase tracking-wider">Lineup</span>
                    <span className="text-[7px] text-zinc-500 mt-0.5 leading-tight">Promoter Wishlist</span>
                  </button>
                </div>
              </div>

              {/* Question */}
              <div>
                <label className="block text-[10px] font-black uppercase text-zinc-500 tracking-wide mb-1.5">Question / Prompt</label>
                <input 
                  type="text"
                  value={pollQuestion}
                  onChange={(e) => setPollQuestion(e.target.value)}
                  placeholder={
                    pollVariant === 'encore_setlist'
                      ? "Which song should we play as tonight's final encore?"
                      : pollVariant === 'promoter_lineup'
                      ? "Who do you want to see most on our next showcase / fest?"
                      : "e.g., Best death metal release of 2026?"
                  }
                  className={`w-full bg-zinc-950 border border-zinc-900 rounded-xl px-3 py-2 text-xs text-white placeholder-zinc-600 focus:outline-none transition-all ${
                    pollVariant === 'encore_setlist'
                      ? 'focus:border-emerald-900/50'
                      : pollVariant === 'promoter_lineup'
                      ? 'focus:border-yellow-900/50'
                      : 'focus:border-purple-900/50'
                  }`}
                />
              </div>

              {/* Options */}
              <div className="space-y-2">
                <label className="block text-[10px] font-black uppercase text-zinc-500 tracking-wide mb-1">Answers</label>
                <div className="max-h-42 overflow-y-auto space-y-2 pr-1 no-scrollbar">
                  {pollOptions.map((option, idx) => (
                    <div key={`poll-create-opt-${idx}`} className="flex gap-2 items-center">
                      <span className="text-[10px] font-mono text-zinc-600 w-4 shrink-0">{idx + 1}.</span>
                      <input 
                        type="text"
                        value={option}
                        onChange={(e) => {
                          const updated = [...pollOptions];
                          updated[idx] = e.target.value;
                          setPollOptions(updated);
                        }}
                        placeholder={
                          pollVariant === 'encore_setlist'
                            ? `Encore Song Option ${idx + 1}`
                            : pollVariant === 'promoter_lineup'
                            ? `Band Option ${idx + 1}`
                            : `Option ${idx + 1}`
                        }
                        className={`flex-1 bg-zinc-950 border border-zinc-900 rounded-xl px-3 py-1.5 text-xs text-white placeholder-zinc-700 focus:outline-none transition-all ${
                          pollVariant === 'encore_setlist'
                            ? 'focus:border-emerald-900/50'
                            : pollVariant === 'promoter_lineup'
                            ? 'focus:border-yellow-900/50'
                            : 'focus:border-purple-900/50'
                        }`}
                      />
                      {pollOptions.length > 2 && (
                        <button 
                          onClick={() => {
                            setPollOptions(pollOptions.filter((_, i) => i !== idx));
                          }}
                          className="text-zinc-600 hover:text-rose-400 p-1.5 rounded hover:bg-zinc-900 transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>

                <button 
                  onClick={() => setPollOptions([...pollOptions, ''])}
                  className={`text-[10px] font-black uppercase tracking-wider flex items-center gap-1 mt-2 cursor-pointer ${
                    pollVariant === 'encore_setlist'
                      ? 'text-emerald-400 hover:text-emerald-300'
                      : pollVariant === 'promoter_lineup'
                      ? 'text-yellow-400 hover:text-yellow-300'
                      : 'text-purple-400 hover:text-purple-300'
                  }`}
                >
                  <Plus className="w-3 h-3" /> Add Answer Option
                </button>
              </div>

              {/* Timed Poll */}
              <div className="pt-3 border-t border-white/10 space-y-2.5">
                <ObsidianToggleSwitch
                  checked={pollIsTimed}
                  onChange={setPollIsTimed}
                  label="Timed poll deadline"
                  description="Auto-close voting after a countdown window"
                  badge={
                    pollIsTimed
                      ? `${parseInt(pollTimerDays || '0') > 0 ? `${pollTimerDays}d ` : ''}${pollTimerHours}h limit`
                      : undefined
                  }
                  trackOnClassName="bg-amber-600"
                />

                {pollIsTimed && (
                  <div className="p-3 bg-zinc-950 rounded-xl border border-amber-500/30 space-y-2.5 animate-in fade-in duration-200">
                    <div className="text-[10px] font-mono text-zinc-400 uppercase font-bold">Voting Closes In:</div>
                    <div className="grid grid-cols-4 gap-1.5">
                      {[
                        { label: '1 HOUR', days: '0', hours: '1' },
                        { label: '24 HOURS', days: '1', hours: '0' },
                        { label: '3 DAYS', days: '3', hours: '0' },
                        { label: '7 DAYS', days: '7', hours: '0' },
                      ].map((preset, prIdx) => (
                        <button
                          key={`poll-preset-${preset.label}-${prIdx}`}
                          type="button"
                          onClick={() => {
                            setPollTimerDays(preset.days);
                            setPollTimerHours(preset.hours);
                          }}
                          className={`py-1.5 px-1 rounded text-[8px] font-mono font-bold uppercase border transition-all cursor-pointer ${
                            pollTimerDays === preset.days && pollTimerHours === preset.hours
                              ? 'bg-amber-950/80 border-amber-500 text-amber-300 shadow-[0_0_8px_rgba(245,158,11,0.3)]'
                              : 'bg-zinc-900 border-zinc-800 text-zinc-500 hover:text-zinc-300'
                          }`}
                        >
                          {preset.label}
                        </button>
                      ))}
                    </div>
                    <div className="flex items-center gap-2 pt-1">
                      <span className="text-[10px] font-mono text-zinc-400 font-bold shrink-0">Days:</span>
                      <input
                        type="number"
                        min="0"
                        max="30"
                        value={pollTimerDays}
                        onChange={(e) => setPollTimerDays(e.target.value)}
                        className="w-16 bg-zinc-900 border border-zinc-800 rounded px-2 py-1 text-xs font-mono text-white focus:outline-none focus:border-amber-500"
                      />
                      <span className="text-[10px] font-mono text-zinc-400 font-bold shrink-0">Hours:</span>
                      <input
                        type="number"
                        min="0"
                        max="23"
                        value={pollTimerHours}
                        onChange={(e) => setPollTimerHours(e.target.value)}
                        className="w-16 bg-zinc-900 border border-zinc-800 rounded px-2 py-1 text-xs font-mono text-white focus:outline-none focus:border-amber-500"
                      />
                    </div>
                  </div>
                )}
              </div>
            </div>

            <div className="flex gap-3 px-5 py-3.5 border-t border-white/10 bg-[#0d0f17] shrink-0">
              <button 
                type="button"
                onClick={onClose}
                className="flex-1 bg-white/[0.04] hover:bg-white/[0.09] text-zinc-300 hover:text-white font-black text-xs uppercase tracking-widest py-2.5 rounded-xl border border-white/10 transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button 
                type="button"
                onClick={() => {
                  if (!pollQuestion.trim()) {
                    triggerNotification?.("Please enter a question.");
                    return;
                  }
                  if (pollOptions.filter(o => o.trim()).length < 2) {
                    triggerNotification?.("Please provide at least 2 non-empty answers.");
                    return;
                  }
                  onClose();
                }}
                className={`flex-1 font-black text-xs uppercase tracking-widest py-2.5 rounded-xl shadow-lg transition-colors cursor-pointer ${
                  pollVariant === 'encore_setlist'
                    ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                    : pollVariant === 'promoter_lineup'
                    ? 'bg-amber-600 hover:bg-amber-500 text-black'
                    : 'bg-purple-700 hover:bg-purple-600 text-white'
                }`}
              >
                Attach Poll
              </button>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
