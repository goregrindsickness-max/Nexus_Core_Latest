import React from 'react';

export interface ShowsEmptyStateProps {
  mode: 'no_shows' | 'no_matches';
  selectedDate?: Date | null;
}

export const ShowsEmptyState: React.FC<ShowsEmptyStateProps> = ({
  mode,
  selectedDate,
}) => {
  if (mode === 'no_matches') {
    return (
      <div className="py-3 text-center text-xs text-zinc-500 bg-[#0e1014] border border-dashed border-zinc-850 rounded-2xl md:col-span-2">
        No matching shows found. Refine your search query.
      </div>
    );
  }

  return (
    <div className="p-5 text-left border border-dashed border-zinc-800 bg-[#0e1014] rounded-xl font-mono text-zinc-300 space-y-3 shadow-lg md:col-span-2">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-black text-emerald-400 uppercase tracking-wider">
          No Shows Scheduled Yet
        </p>
        {selectedDate && (
          <span className="text-[10px] font-mono text-zinc-500">
            Selected: {selectedDate.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}
          </span>
        )}
      </div>
      <p className="text-xs text-zinc-400 leading-relaxed font-sans">
        No shows scheduled for this date. Add your first tour stop or one-off gig above—or import dates from a flyer—to populate your calendar, map routing, and day-sheets.
      </p>
    </div>
  );
};
