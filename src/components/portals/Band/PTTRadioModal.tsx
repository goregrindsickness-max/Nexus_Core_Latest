import React, { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { X, Mic, Radio, Play, Send, Volume2, Loader2 } from 'lucide-react';
import { UserProfile } from '../../../types';
import { usePttStore } from '../../../store/usePttStore';
import { PTT_MAX_DURATION_MS, PttTransmissionLog } from '../../../services/pttRadioService';

interface PTTRadioModalProps {
  isOpen: boolean;
  onClose: () => void;
  userProfile?: UserProfile | null;
  triggerNotification?: (msg: string) => void;
  activeBand?: any;
  activeBandId?: string;
  playPttSound?: (type: 'beep-on' | 'beep-off' | 'static') => void;
}

const getDeterministicBarHeights = (seed: string, count: number = 6): number[] => {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) | 0;
  }
  const heights: number[] = [];
  for (let i = 0; i < count; i++) {
    const val = Math.abs((hash >> (i * 3)) % 70);
    heights.push(28 + val);
  }
  return heights;
};

export const PTTRadioModal: React.FC<PTTRadioModalProps> = ({
  isOpen,
  onClose,
  activeBand,
}) => {
  const [pttText, setPttText] = useState('');
  const activePointerIdRef = useRef<number | null>(null);

  const {
    activeBandName,
    isRecording,
    isUploading,
    recordingElapsedMs,
    playingLogId,
    channelConnected,
    logs,
    actions,
  } = usePttStore();

  const resolvedBandName = String(
    activeBand?.name || activeBand?.band_name || activeBandName || 'Band Channel'
  ).trim();

  const remainingSec = Math.max(
    0,
    Math.ceil((PTT_MAX_DURATION_MS - recordingElapsedMs) / 1000)
  );
  const progressPct = Math.min(
    100,
    Math.max(0, (recordingElapsedMs / PTT_MAX_DURATION_MS) * 100)
  );

  useEffect(() => {
    if (!isOpen) return;
    actions.resetUnread();
  }, [isOpen, actions]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        actions.stopRecording();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose, actions]);

  const handlePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.preventDefault();
    activePointerIdRef.current = e.pointerId;
    try {
      e.currentTarget.setPointerCapture?.(e.pointerId);
    } catch {}
    actions.startRecording();
  };

  const handlePointerEnd = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (
      activePointerIdRef.current !== null &&
      e.pointerId !== activePointerIdRef.current
    ) {
      return;
    }
    if (e.type === 'pointerleave') {
      try {
        if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
          return;
        }
      } catch {}
    }
    activePointerIdRef.current = null;
    try {
      if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {}
    actions.stopRecording();
  };

  const handleSendText = async () => {
    if (!pttText.trim()) return;
    const msg = pttText.trim();
    setPttText('');
    await actions.sendText(msg);
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="ptt-radio-title"
          className="fixed inset-0 z-[70] flex items-center justify-center p-4"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 0.78 }}
            exit={{ opacity: 0 }}
            onClick={() => {
              actions.stopRecording();
              onClose();
            }}
            className="absolute inset-0 bg-black/85 backdrop-blur-sm cursor-pointer"
          />

          <motion.div
            initial={{ opacity: 0, scale: 0.94, y: 24 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.94, y: 24 }}
            transition={{ type: 'spring', damping: 26, stiffness: 220 }}
            className="relative w-full max-w-sm bg-[#090a0f] border border-emerald-400/25 rounded-3xl p-5 shadow-2xl z-[70] overflow-hidden text-left"
          >
            <div className="absolute top-0 inset-x-0 h-[2px] bg-gradient-to-r from-transparent via-emerald-400/70 to-transparent" />

            <div className="flex justify-between items-center pb-3 border-b border-white/10 mb-3.5">
              <div className="min-w-0">
                <h3
                  id="ptt-radio-title"
                  className="font-bold text-sm text-white flex items-center gap-2 truncate"
                >
                  <Radio className="w-4 h-4 text-emerald-400 shrink-0" />
                  <span className="truncate">Crew Radio · {resolvedBandName}</span>
                </h3>
                <p className="text-[11px] font-mono text-zinc-400 mt-0.5 tabular-nums">
                  {channelConnected ? 'Band Channel Live' : 'Band Channel Standby'} · 15s Max Clip
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  actions.stopRecording();
                  onClose();
                }}
                aria-label="Close Crew Radio"
                className="p-2 hover:bg-white/5 rounded-xl text-zinc-400 hover:text-white transition-colors cursor-pointer min-h-[40px] min-w-[40px] flex items-center justify-center shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2 mb-4">
              <div className="flex justify-between items-center">
                <span className="text-[11px] font-medium text-zinc-400">
                  Band Transmissions
                </span>
                <button
                  type="button"
                  onClick={() => actions.clearLogs()}
                  className="text-[11px] font-medium text-zinc-500 hover:text-rose-400 transition-colors cursor-pointer px-1.5 py-0.5"
                >
                  Clear Feed
                </button>
              </div>

              <div className="h-48 overflow-y-auto space-y-2.5 bg-[#0c0e15] p-3 rounded-2xl border border-white/10 scrollbar-thin text-xs">
                {logs.length === 0 ? (
                  <div className="h-full flex flex-col items-center justify-center text-center p-4 space-y-2 text-zinc-500">
                    <Radio className="w-6 h-6 stroke-[1.5] text-zinc-600" />
                    <span className="text-xs text-zinc-400">
                      No transmissions yet for {resolvedBandName}.
                    </span>
                  </div>
                ) : (
                  logs.map((log: PttTransmissionLog, idx: number) => {
                    const isPlaying = playingLogId === log.id;
                    const barHeights = getDeterministicBarHeights(log.id);
                    const durSec = Math.max(1, Math.round((log.duration_ms || 1000) / 1000));

                    return (
                      <div
                        key={`${log.id}-${idx}`}
                        className="space-y-1.5 bg-[#111420] border border-white/10 p-2.5 rounded-xl text-xs"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 min-w-0">
                            {log.sender_avatar ? (
                              <img
                                src={log.sender_avatar}
                                referrerPolicy="no-referrer"
                                className="w-4 h-4 rounded-full object-cover border border-white/15 shrink-0"
                                alt={log.sender_name}
                              />
                            ) : (
                              <div className="w-4 h-4 rounded-full bg-zinc-800 flex items-center justify-center shrink-0 font-mono text-[9px] font-bold uppercase text-zinc-300">
                                {log.sender_name ? log.sender_name[0] : '?'}
                              </div>
                            )}
                            <span className="font-semibold text-zinc-100 truncate">
                              {log.sender_name}
                            </span>
                            <span className="text-[11px] text-zinc-500 truncate">
                              · {log.sender_role}
                            </span>
                          </div>
                          <span className="text-[10px] font-mono text-zinc-500 shrink-0 tabular-nums">
                            {new Date(log.created_at).toLocaleTimeString([], {
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </span>
                        </div>

                        {log.type === 'voice' ? (
                          <div className="flex items-center justify-between gap-2 bg-emerald-400/10 border border-emerald-400/20 p-2 rounded-xl">
                            <button
                              type="button"
                              onClick={() => actions.playLog(log)}
                              className="flex items-center gap-2 min-w-0 text-left cursor-pointer group flex-1"
                            >
                              <div className="w-7 h-7 rounded-full bg-emerald-400 group-hover:bg-emerald-300 text-[#090a0f] flex items-center justify-center shrink-0 transition-colors">
                                {isPlaying ? (
                                  <Volume2 className="w-3.5 h-3.5" />
                                ) : (
                                  <Play className="w-3.5 h-3.5 fill-current" />
                                )}
                              </div>
                              <div className="min-w-0">
                                <span className="font-mono text-[11px] text-emerald-300 font-semibold block tabular-nums">
                                  {log.autoplayBlocked
                                    ? 'Tap to Play'
                                    : isPlaying
                                      ? 'Playing Clip...'
                                      : `Voice Clip · ${durSec}s`}
                                </span>
                                <span className="text-[11px] text-zinc-400 truncate block">
                                  {log.audio_url ? 'Audio Vault PTT' : 'Clip unavailable'}
                                </span>
                              </div>
                            </button>

                            <div className="flex items-end gap-0.5 h-4 shrink-0 opacity-70 pl-1">
                              {barHeights.map((pct, i) => (
                                <div
                                  key={`${log.id}-bar-${i}`}
                                  className="w-[3px] bg-emerald-400 rounded-full"
                                  style={{ height: `${pct}%` }}
                                />
                              ))}
                            </div>
                          </div>
                        ) : (
                          <div className="text-zinc-200 leading-relaxed pl-1">
                            {log.text}
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            <div className="bg-[#0d1018] border border-white/10 rounded-2xl p-4 flex flex-col items-center justify-center text-center relative overflow-hidden mb-3.5">
              {isRecording && (
                <div
                  className="absolute bottom-0 left-0 h-1 bg-rose-500 transition-all duration-100"
                  style={{ width: `${progressPct}%` }}
                />
              )}

              <button
                type="button"
                disabled={isUploading}
                onPointerDown={handlePointerDown}
                onPointerUp={handlePointerEnd}
                onPointerCancel={handlePointerEnd}
                onPointerLeave={handlePointerEnd}
                onContextMenu={(e) => e.preventDefault()}
                style={{ touchAction: isRecording ? 'none' : 'manipulation' }}
                className={`pointer-events-auto w-20 h-20 rounded-full flex flex-col items-center justify-center transition-transform duration-150 shadow-xl select-none cursor-pointer border-4 ${
                  isRecording
                    ? 'bg-rose-500 border-[#090a0f] text-white scale-95 ring-4 ring-rose-500/30'
                    : isUploading
                      ? 'bg-violet-500/80 border-[#090a0f] text-white cursor-wait'
                      : 'bg-emerald-400 hover:bg-emerald-300 border-[#090a0f] text-[#090a0f] active:scale-95'
                }`}
              >
                {isUploading ? (
                  <Loader2 className="w-7 h-7 animate-spin" />
                ) : (
                  <Mic className="w-7 h-7" />
                )}
              </button>

              <div className="mt-3 space-y-0.5">
                <span className="block text-xs font-mono font-bold tracking-wider uppercase text-white tabular-nums">
                  {isRecording
                    ? `LIVE TX · ${remainingSec}s`
                    : isUploading
                      ? 'Sending Clip...'
                      : 'Hold to Talk'}
                </span>
                <span className="block text-[11px] text-zinc-400">
                  {resolvedBandName} Private Channel
                </span>
              </div>
            </div>

            <div className="relative">
              <input
                type="text"
                value={pttText}
                onChange={(e) => setPttText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && pttText.trim()) {
                    handleSendText();
                  }
                }}
                placeholder="Type backstage dispatch..."
                className="w-full bg-[#0d1018] border border-white/10 focus:border-emerald-400/60 focus:outline-none rounded-xl py-2.5 pl-3.5 pr-11 text-xs text-zinc-100 placeholder-zinc-500"
              />
              <button
                type="button"
                onClick={handleSendText}
                aria-label="Send backstage dispatch"
                className="absolute right-1.5 top-1/2 -translate-y-1/2 p-2 text-emerald-400 hover:text-emerald-300 transition-colors cursor-pointer"
              >
                <Send className="w-4 h-4" />
              </button>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
