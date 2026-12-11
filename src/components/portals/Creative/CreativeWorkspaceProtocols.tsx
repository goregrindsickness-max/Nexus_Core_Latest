import React, { useState, useEffect } from 'react';
import {
  Check,
  Volume2,
  Camera,
  PenTool,
  Loader2,
  ShieldCheck,
} from 'lucide-react';

export interface CreativeWorkspaceProtocolsProps {
  workerCategory: 'visual' | 'audio' | 'media';
  activeProtocols?: Record<string, boolean>; // map of item.id -> isEnforced
  isEditableByBand?: boolean;
  onProtocolsChange?: (protocols: Record<string, boolean>) => void;
  onAllCompletedChange?: (completed: boolean) => void;
  onSubmitVerification?: () => void;
  verifiedProtocols?: Record<string, boolean>; // initial list of completed items
  onCompletedItemsChange?: (completed: Record<string, boolean>) => void; // call when check items are modified
  isReleasing?: boolean;
  releaseLabel?: string;
}

interface ProtocolItem {
  id: string;
  title: string;
  desc: string;
}

const PROTOCOL_DATABASE: Record<'visual' | 'audio' | 'media', ProtocolItem[]> = {
  visual: [
    {
      id: 'visual-1',
      title: 'High-Resolution Vector Export',
      desc: 'Export the final creative asset in a clean, high-resolution vector format.',
    },
    {
      id: 'visual-2',
      title: 'Layered Print-Ready Files',
      desc: 'Organize deliverables into clean, press-ready separated layers for production.',
    },
  ],
  audio: [
    {
      id: 'audio-1',
      title: 'Audio Volume & EQ Balance Check',
      desc: 'Verify playback levels are clean, balanced, and free of peak clipping.',
    },
    {
      id: 'audio-2',
      title: 'Master Audio Stem Archives',
      desc: 'Archive and verify all individual raw track stems in a lossless delivery bundle.',
    },
  ],
  media: [
    {
      id: 'media-1',
      title: 'Video Footage Quality Review',
      desc: 'Inspect final cuts to ensure crisp framing, color grade, and zero frame defects.',
    },
    {
      id: 'media-2',
      title: 'High-Res Video File Backups',
      desc: 'Deliver full-resolution masters with verified checksum and backup archives.',
    },
  ],
};

export default function CreativeWorkspaceProtocols({
  workerCategory,
  activeProtocols = {},
  isEditableByBand = false,
  onProtocolsChange,
  onAllCompletedChange,
  onSubmitVerification,
  verifiedProtocols = {},
  onCompletedItemsChange,
  isReleasing = false,
  releaseLabel,
}: CreativeWorkspaceProtocolsProps) {
  const visibleItems = PROTOCOL_DATABASE[workerCategory] || PROTOCOL_DATABASE.visual;

  const [localActive, setLocalActive] = useState<Record<string, boolean>>(() => {
    const initial: Record<string, boolean> = {};
    visibleItems.forEach((item) => {
      initial[item.id] = activeProtocols[item.id] !== undefined ? activeProtocols[item.id] : true;
    });
    return initial;
  });

  const [completedItems, setCompletedItems] = useState<Record<string, boolean>>(
    () => verifiedProtocols || {}
  );

  const activeKey = JSON.stringify(activeProtocols);
  const verifiedKey = JSON.stringify(verifiedProtocols);

  useEffect(() => {
    const updated: Record<string, boolean> = {};
    visibleItems.forEach((item) => {
      updated[item.id] = activeProtocols[item.id] !== undefined ? activeProtocols[item.id] : true;
    });
    setLocalActive(updated);
    setCompletedItems(verifiedProtocols || {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workerCategory, activeKey, verifiedKey]);

  const handleToggleBandProtocol = (id: string) => {
    const nextState = {
      ...localActive,
      [id]: !localActive[id],
    };
    setLocalActive(nextState);
    onProtocolsChange?.(nextState);
  };

  const handleToggleFreelancerCheck = (id: string) => {
    const nextCompleted = {
      ...completedItems,
      [id]: !completedItems[id],
    };
    setCompletedItems(nextCompleted);
    onCompletedItemsChange?.(nextCompleted);
  };

  const enforcedItems = visibleItems.filter((item) => localActive[item.id] === true);
  const activeEnforcedCount = enforcedItems.length;

  const allActiveChecked =
    activeEnforcedCount > 0 &&
    enforcedItems.every((item) => completedItems[item.id] === true);

  useEffect(() => {
    onAllCompletedChange?.(allActiveChecked);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allActiveChecked]);

  const getCategoryIcon = () => {
    switch (workerCategory) {
      case 'visual':
        return <PenTool className="text-violet-400 w-4 h-4 shrink-0" />;
      case 'audio':
        return <Volume2 className="text-emerald-400 w-4 h-4 shrink-0" />;
      case 'media':
        return <Camera className="text-cyan-400 w-4 h-4 shrink-0" />;
    }
  };

  return (
    <div className="bg-[#090a0f] border border-zinc-800/80 hover:border-violet-500/30 transition-colors p-4 sm:p-5 rounded-xl space-y-4 select-none">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-zinc-800/80">
        <div className="flex items-center gap-2">
          {getCategoryIcon()}
          <span className="text-xs font-bold text-white tracking-wider uppercase">
            Production Quality Checklist
          </span>
        </div>
        {!isEditableByBand && activeEnforcedCount > 0 && (
          <span className="text-[11px] font-mono tabular-nums text-zinc-400">
            {enforcedItems.filter((item) => completedItems[item.id] === true).length} of {activeEnforcedCount} verified
          </span>
        )}
      </div>

      <p className="text-xs text-zinc-400 leading-relaxed">
        {isEditableByBand
          ? 'Choose the quality checks required before payout release is authorized.'
          : 'Check off every required quality step below before authorizing final payout release.'}
      </p>

      {isEditableByBand ? (
        <div className="space-y-2.5 w-full">
          {visibleItems.map((item, idx) => {
            const isEnforced = localActive[item.id] === true;
            return (
              <button
                type="button"
                key={`${item.id}-${idx}`}
                onClick={() => handleToggleBandProtocol(item.id)}
                className={`w-full p-3.5 border rounded-xl transition-all flex items-center justify-between text-left gap-4 cursor-pointer ${
                  isEnforced
                    ? 'bg-violet-500/10 border-violet-500/40 text-white'
                    : 'bg-black/40 border-zinc-800/80 text-zinc-400 hover:border-zinc-700'
                }`}
              >
                <div className="flex-1 min-w-0 space-y-0.5">
                  <span className="text-white text-xs font-semibold block">
                    {item.title}
                  </span>
                  <span className="text-[11px] text-zinc-400 block leading-snug">
                    {item.desc}
                  </span>
                </div>

                <div className="flex items-center gap-2.5 shrink-0">
                  <span
                    className={`text-[10px] font-mono font-bold uppercase tracking-wider ${
                      isEnforced ? 'text-violet-300' : 'text-zinc-500'
                    }`}
                  >
                    {isEnforced ? 'Required' : 'Optional'}
                  </span>
                  <div
                    className={`w-9 h-5 border p-0.5 transition-colors flex items-center rounded-full ${
                      isEnforced
                        ? 'border-violet-500 bg-violet-600/30 justify-end'
                        : 'border-zinc-700 bg-zinc-900 justify-start'
                    }`}
                  >
                    <div
                      className={`w-3.5 h-3.5 rounded-full transition-colors ${
                        isEnforced ? 'bg-violet-400' : 'bg-zinc-600'
                      }`}
                    />
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      ) : (
        <div className="space-y-3.5 w-full">
          {activeEnforcedCount === 0 ? (
            <div className="p-4 border border-dashed border-zinc-800 rounded-xl text-center bg-black/40">
              <span className="text-zinc-400 text-xs">
                No quality checks required for this tier.
              </span>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="space-y-2 w-full">
                {enforcedItems.map((item, idx) => {
                  const isChecked = completedItems[item.id] === true;
                  return (
                    <button
                      type="button"
                      key={`${item.id}-${idx}`}
                      onClick={() => handleToggleFreelancerCheck(item.id)}
                      className={`w-full py-3 px-3.5 border rounded-xl transition-all flex items-center text-left gap-3 cursor-pointer ${
                        isChecked
                          ? 'bg-emerald-500/10 border-emerald-500/40 text-emerald-200'
                          : 'bg-black/40 border-zinc-800 text-zinc-300 hover:border-zinc-700'
                      }`}
                    >
                      <span
                        className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 transition-colors ${
                          isChecked
                            ? 'bg-emerald-500 border-emerald-400 text-black'
                            : 'bg-zinc-900 border-zinc-700 text-transparent'
                        }`}
                      >
                        <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                      </span>

                      <div className="min-w-0 flex-1">
                        <span
                          className={`text-xs font-semibold block ${
                            isChecked ? 'text-white' : 'text-zinc-300'
                          }`}
                        >
                          {item.title}
                        </span>
                        <span className="text-[11px] text-zinc-400 block leading-snug">
                          {item.desc}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>

              <div className="pt-1 w-full">
                <button
                  type="button"
                  disabled={!allActiveChecked || isReleasing}
                  onClick={() => {
                    if (allActiveChecked && !isReleasing && onSubmitVerification) {
                      onSubmitVerification();
                    }
                  }}
                  className={`w-full text-xs font-bold uppercase tracking-wider py-3.5 px-4 rounded-xl transition-all flex items-center justify-center gap-2 ${
                    allActiveChecked && !isReleasing
                      ? 'bg-emerald-500 hover:bg-emerald-400 text-black cursor-pointer shadow-[0_0_20px_rgba(16,185,129,0.2)] active:scale-[0.99]'
                      : 'bg-zinc-900 border border-zinc-800 text-zinc-500 cursor-not-allowed'
                  }`}
                >
                  {isReleasing ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Releasing Payout...</span>
                    </>
                  ) : (
                    <>
                      <ShieldCheck className="w-4 h-4" />
                      <span>{releaseLabel || 'Complete Work & Release Payout'}</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
