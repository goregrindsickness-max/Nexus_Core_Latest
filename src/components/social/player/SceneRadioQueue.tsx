import React from 'react';
import { Disc, RefreshCw, Search, X } from 'lucide-react';
import {
  filterQueueTracks,
  type RadioTrack,
  type RoleAccentTheme,
} from './useSceneRadioPlayer';

export interface SceneRadioQueueProps {
  tracks: RadioTrack[];
  currentVideoIndex: number;
  isPlaying: boolean;
  isLoading: boolean;
  searchQuery: string;
  onSearchChange: (val: string) => void;
  onSelectTrack: (track: RadioTrack & { originalIndex: number }) => void;
  theme: RoleAccentTheme;
}

export const SceneRadioQueue: React.FC<SceneRadioQueueProps> = ({
  tracks,
  currentVideoIndex,
  isPlaying,
  isLoading,
  searchQuery,
  onSearchChange,
  onSelectTrack,
  theme,
}) => {
  const filteredTracks = filterQueueTracks(tracks, searchQuery);

  return (
    <div className="flex flex-1 flex-col min-h-0 bg-[#090a0f] border-t border-zinc-800/80">
      {/* Queue header + dedicated full-width search row */}
      <div className="px-4 pt-3 pb-2.5 space-y-2 shrink-0 border-b border-zinc-800/70">
        <div className="flex items-center justify-between">
          <h4 className="text-xs font-semibold tracking-wide text-zinc-200">
            Up Next &amp; Queue
          </h4>
          <span className="text-[11px] font-mono tabular-nums text-zinc-400">
            {tracks.length > 0 ? `${currentVideoIndex + 1} / ${tracks.length}` : '0 / 0'}
          </span>
        </div>

        <div className="relative w-full">
          <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Filter queue by song or artist..."
            aria-label="Filter queue by song or artist"
            className="w-full h-9 pl-8 pr-8 rounded-xl bg-zinc-900/90 border border-zinc-800 text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-pink-500/60 transition-colors"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => onSearchChange('')}
              aria-label="Clear queue search"
              className="absolute right-1.5 top-1/2 -translate-y-1/2 w-7 h-7 rounded-lg flex items-center justify-center text-zinc-400 hover:text-white cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Scrollable track list */}
      <div className="flex-1 min-h-[180px] overflow-y-auto px-2 py-2 space-y-1 custom-scrollbar">
        {isLoading ? (
          <div className="flex flex-col items-center justify-center py-8 gap-2 text-zinc-400 text-xs">
            <RefreshCw className={`w-4 h-4 animate-spin ${theme.text}`} />
            <span>Loading station tracks...</span>
          </div>
        ) : filteredTracks.length === 0 ? (
          <div className="text-center py-8 text-zinc-500 text-xs">
            {searchQuery ? 'No matching songs or artists in this station.' : 'No tracks available.'}
          </div>
        ) : (
          filteredTracks.map((video, vIdx) => {
            const isCurrent = video.originalIndex === currentVideoIndex;
            const thumb =
              video.thumbnailUrl ||
              (video.videoId ? `https://i.ytimg.com/vi/${video.videoId}/hqdefault.jpg` : '');

            return (
              <button
                key={`radio-queue-${video.videoId || 'track'}-${video.originalIndex}-${vIdx}`}
                type="button"
                onClick={() => onSelectTrack(video)}
                className={`w-full min-h-[52px] flex items-center gap-3 px-2.5 py-2 rounded-xl text-left transition-colors cursor-pointer border ${
                  isCurrent
                    ? 'bg-pink-500/12 border-pink-500/35 text-white'
                    : 'bg-transparent hover:bg-zinc-900/80 border-transparent text-zinc-300'
                }`}
              >
                {/* Index / playing indicator */}
                <div className="w-5 text-center shrink-0">
                  {isCurrent && isPlaying ? (
                    <span
                      aria-label="Currently playing"
                      className="inline-block w-2 h-2 rounded-full bg-emerald-500"
                    />
                  ) : (
                    <span className="text-[11px] font-mono tabular-nums text-zinc-500">
                      {video.originalIndex + 1}
                    </span>
                  )}
                </div>

                {/* Artwork */}
                <div className="w-9 h-9 rounded-lg bg-zinc-900 border border-zinc-800 overflow-hidden shrink-0 flex items-center justify-center">
                  {thumb ? (
                    <img
                      referrerPolicy="no-referrer"
                      src={thumb}
                      alt={video.title || 'Track artwork'}
                      className="w-full h-full object-cover"
                      loading="lazy"
                    />
                  ) : (
                    <Disc className="w-4 h-4 text-zinc-500" />
                  )}
                </div>

                {/* Title & Author */}
                <div className="flex-1 min-w-0">
                  <p
                    className={`text-xs font-semibold truncate ${
                      isCurrent ? 'text-white' : 'text-zinc-200'
                    }`}
                  >
                    {video.title || `Track ${video.originalIndex + 1}`}
                  </p>
                  <p className="text-[11px] text-zinc-400 truncate mt-0.5">
                    {video.author || 'Scene Artist'}
                  </p>
                </div>
              </button>
            );
          })
        )}
      </div>
    </div>
  );
};
