import React from 'react';

export const FeedLoadingSkeleton: React.FC = () => (
  <div className="max-w-2xl mx-auto px-4 pt-6 pb-2 sm:px-4 space-y-8 animate-pulse">
    {/* Scene Creator Box Skeleton */}
    <div className="bg-zinc-900/50 border border-zinc-800/50 rounded-xl p-4 h-32" />

    {/* Stories Skeleton */}
    <div className="space-y-3">
      <div className="h-3 w-32 bg-zinc-800/50 rounded" />
      <div className="flex gap-3 overflow-hidden">
        {[1, 2, 3, 4].map((i) => (
          <div key={`story-skel-${i}`} className="w-28 h-40 rounded-xl bg-zinc-900/50 border border-zinc-800/50 shrink-0 flex items-center justify-center">
            <div className="w-8 h-8 rounded-full bg-zinc-800/80" />
          </div>
        ))}
      </div>
    </div>

    {/* Edge-to-edge card shells */}
    {[1, 2].map((i) => (
      <div key={`card-skel-${i}`} className="-mx-4 sm:mx-0 bg-[#121214]/50 border-y sm:border border-zinc-900/50 sm:rounded-2xl p-4 space-y-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-full bg-zinc-800/50 shrink-0" />
          <div className="space-y-2 flex-1">
            <div className="h-3 w-24 bg-zinc-800/50 rounded" />
            <div className="h-2 w-16 bg-zinc-900/50 rounded" />
          </div>
        </div>
        <div className="space-y-2">
          <div className="h-3 w-full bg-zinc-800/50 rounded" />
          <div className="h-3 w-5/6 bg-zinc-800/50 rounded" />
        </div>
        <div className="w-full h-48 bg-zinc-900/50 rounded-lg" />
        <div className="flex justify-between items-center pt-2">
          <div className="w-16 h-4 bg-zinc-800/50 rounded" />
          <div className="w-16 h-4 bg-zinc-800/50 rounded" />
          <div className="w-16 h-4 bg-zinc-800/50 rounded" />
        </div>
      </div>
    ))}
  </div>
);
