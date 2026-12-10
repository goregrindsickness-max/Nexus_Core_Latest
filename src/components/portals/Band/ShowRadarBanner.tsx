import React from 'react';
import { AlertTriangle, CheckCircle2, Clock, FileCheck, Radar, ChevronRight } from 'lucide-react';
import { ShowRadarEntry } from './showsPipelineUtils';

interface ShowRadarBannerProps {
  entries: ShowRadarEntry[];
  onOpenAdvanceSheet: (showId: string) => void;
  onSelectOfferStage: (stage: 'offers' | 'counter', offerId: string) => void;
  onOpenShowDay: (showId: string) => void;
}

export const ShowRadarBanner: React.FC<ShowRadarBannerProps> = ({
  entries,
  onOpenAdvanceSheet,
  onSelectOfferStage,
  onOpenShowDay,
}) => {
  const urgentGaps = entries.reduce((acc, item) => acc + item.missingCheckpoints.length, 0);
  const confirmedCount = entries.filter((e) => e.kind === 'show').length;
  const openOffersCount = entries.filter((e) => e.kind === 'offer').length;

  return (
    <section
      aria-label="10-Day Show Radar"
      className="bg-[#121216] border border-zinc-800 rounded-xl p-4 shadow-xl space-y-3"
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2.5 border-b border-zinc-800/90">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-[#18181b] border border-[#00ffcc]/40 flex items-center justify-center shrink-0">
            <Radar className="w-4 h-4 text-[#00ffcc]" />
          </div>
          <div>
            <h3 className="text-xs font-mono font-black uppercase tracking-widest text-white flex items-center gap-2">
              10-Day Show Radar
              <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-[#18181b] border border-zinc-700 text-[#00ffcc]">
                {confirmedCount} Active • {openOffersCount} Open Offers
              </span>
            </h3>
            <p className="text-[11px] text-zinc-400 font-sans">
              Next 10 days confirmed routing &amp; live advancing checkpoints before load-in
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {urgentGaps > 0 ? (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-[#E11D48]/15 border border-[#E11D48]/50 text-[#E11D48] text-[10px] font-mono font-bold uppercase tracking-wider">
              <AlertTriangle className="w-3.5 h-3.5" />
              {urgentGaps} Missing Advance {urgentGaps === 1 ? 'Checkpoint' : 'Checkpoints'}
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-emerald-500/10 border border-emerald-500/40 text-emerald-400 text-[10px] font-mono font-bold uppercase tracking-wider">
              <CheckCircle2 className="w-3.5 h-3.5" />
              All Near-Term Checkpoints Clear
            </span>
          )}
        </div>
      </div>

      {entries.length === 0 ? (
        <div className="bg-[#18181b] border border-zinc-800 rounded-lg p-3 text-xs text-zinc-400 font-mono flex items-center justify-between">
          <span>No shows inside the next 10-day window and no pending or countered offers.</span>
          <span className="text-[#00ffcc] uppercase text-[10px] font-bold">Radar Clear</span>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 max-h-[260px] overflow-y-auto pr-1">
          {entries.map((entry) => {
            const hasCritical = entry.missingCheckpoints.some((m) => m.severity === 'critical');
            const isShowToday = entry.kind === 'show' && entry.daysUntil === 0;
            return (
              <div
                key={`${entry.kind}-${entry.id}`}
                className={`bg-[#18181b] border rounded-lg p-3 flex flex-col justify-between gap-2.5 transition-colors ${
                  isShowToday
                    ? 'border-[#00ffcc]/60'
                    : hasCritical
                    ? 'border-[#E11D48]/50'
                    : entry.kind === 'offer'
                    ? 'border-[#A855F7]/40'
                    : 'border-zinc-800'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span
                        className={`text-[10px] font-mono font-black px-1.5 py-0.5 rounded uppercase ${
                          isShowToday
                            ? 'bg-[#00ffcc] text-black'
                            : entry.kind === 'offer'
                            ? 'bg-[#A855F7]/20 text-[#A855F7] border border-[#A855F7]/40'
                            : 'bg-zinc-900 text-zinc-200 border border-zinc-700'
                        }`}
                      >
                        {entry.statusLabel}
                      </span>
                      <span className="text-[11px] font-mono text-zinc-400">{entry.date || 'Date TBD'}</span>
                    </div>
                    <p className="text-xs font-bold text-white truncate mt-1">{entry.title}</p>
                    <p className="text-[11px] text-zinc-400 truncate">{entry.location}</p>
                  </div>

                  {entry.kind === 'show' && entry.show ? (
                    <div className="flex items-center gap-1.5 shrink-0">
                      {isShowToday && (
                        <button
                          type="button"
                          onClick={() => onOpenShowDay(entry.show!.id)}
                          className="px-2.5 py-1.5 rounded bg-[#00ffcc] text-black font-mono font-black text-[10px] uppercase tracking-wider hover:brightness-110 cursor-pointer"
                        >
                          Show Day
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onOpenAdvanceSheet(entry.show!.id)}
                        className="px-2.5 py-1.5 rounded bg-[#121216] hover:bg-zinc-900 border border-zinc-700 hover:border-[#00ffcc]/60 text-zinc-200 font-mono font-bold text-[10px] uppercase tracking-wider flex items-center gap-1 cursor-pointer"
                      >
                        <FileCheck className="w-3 h-3 text-[#00ffcc]" />
                        Advance
                      </button>
                    </div>
                  ) : (
                    entry.offer && (
                      <button
                        type="button"
                        onClick={() =>
                          onSelectOfferStage(
                            entry.offer!.status === 'renegotiating' ? 'counter' : 'offers',
                            entry.offer!.id
                          )
                        }
                        className="px-2.5 py-1.5 rounded bg-[#A855F7]/15 hover:bg-[#A855F7]/25 border border-[#A855F7]/50 text-[#A855F7] font-mono font-bold text-[10px] uppercase tracking-wider flex items-center gap-1 shrink-0 cursor-pointer"
                      >
                        Review
                        <ChevronRight className="w-3 h-3" />
                      </button>
                    )
                  )}
                </div>

                {entry.kind === 'show' && (
                  <div className="flex flex-wrap gap-1.5 pt-1 border-t border-zinc-800/80">
                    {entry.missingCheckpoints.length === 0 ? (
                      <span className="text-[10px] font-mono text-emerald-400 flex items-center gap-1">
                        <CheckCircle2 className="w-3 h-3" /> Advance Sheet Verified
                      </span>
                    ) : (
                      entry.missingCheckpoints.map((chk) => (
                        <span
                          key={chk.key}
                          className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded border flex items-center gap-1 ${
                            chk.severity === 'critical'
                              ? 'bg-[#E11D48]/15 border-[#E11D48]/50 text-[#E11D48]'
                              : 'bg-amber-500/15 border-amber-500/45 text-amber-300'
                          }`}
                        >
                          <Clock className="w-2.5 h-2.5" />
                          Missing: {chk.label}
                        </span>
                      ))
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
};

export default ShowRadarBanner;
