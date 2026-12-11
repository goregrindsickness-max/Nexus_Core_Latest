import React, { useEffect } from 'react';
import { ArrowLeft } from 'lucide-react';
import { ChecklistItem, BankItem, Show } from '../../../types';
import CoreChecklistPanel from './CoreChecklistPanel';

interface TourChecklistViewProps {
  onBack: () => void;
  activeItems: ChecklistItem[];
  setActiveItems: React.Dispatch<React.SetStateAction<ChecklistItem[]>>;
  bankItems: BankItem[];
  setBankItems: React.Dispatch<React.SetStateAction<BankItem[]>>;
  triggerNotification: (msg: string) => void;
  addLog: (msg: string) => void;
  activeBandId?: string;
  activeBandName?: string;
  shows?: Show[];
  disableScrollToTop?: boolean;
}

export default function TourChecklistView({
  onBack,
  activeItems,
  setActiveItems,
  bankItems,
  setBankItems,
  triggerNotification,
  addLog,
  activeBandId,
  activeBandName = 'Artist',
  shows = [],
  disableScrollToTop = false,
}: TourChecklistViewProps) {
  useEffect(() => {
    if (disableScrollToTop) return;
    window.scrollTo({ top: 0, behavior: 'instant' });
    const scrollableDivs = document.querySelectorAll('.overflow-y-auto, .overflow-auto');
    scrollableDivs.forEach((div) => {
      div.scrollTop = 0;
    });
  }, [disableScrollToTop]);

  return (
    <div className={disableScrollToTop ? 'w-full' : 'min-h-screen bg-[#06070a]'}>
      {!disableScrollToTop && (
        <div className="max-w-4xl mx-auto px-3 sm:px-6 pt-4 pb-1 flex items-center justify-between">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-zinc-900/90 hover:bg-zinc-800 border border-zinc-800 text-xs font-mono font-bold text-zinc-300 hover:text-white transition cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back</span>
          </button>
          <span className="text-[11px] font-mono uppercase tracking-widest text-purple-300 font-bold">
            {activeBandName} · Core Checklist
          </span>
        </div>
      )}

      <CoreChecklistPanel
        activeItems={activeItems}
        setActiveItems={setActiveItems}
        bankItems={bankItems}
        setBankItems={setBankItems}
        triggerNotification={triggerNotification}
        addLog={addLog}
        activeBandId={activeBandId}
        activeBandName={activeBandName}
        shows={shows}
        embedded={disableScrollToTop}
        onBack={onBack}
      />
    </div>
  );
}
