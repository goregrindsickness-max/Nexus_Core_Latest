import React, { useState } from 'react';
import { Disc, RefreshCw, Search, X } from 'lucide-react';
import {
  getCanonicalYoutubeThumb,
  isMatchingYoutubeThumb,
} from '../../../services/sceneRadioMetadataService';
import {
  extractBandNameFromTrack,
  filterQueueTracks,
  type RadioTrack,
  type RoleAccentTheme,
} from './useSceneRadioPlayer';
import { stripLeadingArtistPrefix } from './nexusRadioTypes';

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
  const [failedThumbIds, setFailedThumbIds] = useState<Record<string, boolean>>({});

  return (
    <div className="flex flex-1 flex-col min-h-0 bg-[#090a0f] border-t border-white/[0.08]">
      {/* Queue header + compact full-width search row */}
      <div className="px-3.5 pt-2.5 pb-2 space-y-2 shrink-0 border-b border-white/[0.06] bg-[#0a0a0d]">
        <div className="flex items-center justify-between">
          <h4 className="text-[11px] font-semibold tracking-wide text-zinc-200 uppercase">
            Up Next &amp; Queue
          </h4>
          <span className="text-[10px] font-mono tabular-nums text-zinc-400">
            {tracks.length > 0 ? `${currentVideoIndex + 1} / ${tracks.length}` : '0 / 0'}
          </span>
        </div>

        <div className="relative w-full">
          <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Filter queue by song or artist..."
            aria-label="Filter queue by song or artist"
            className={`w-full h-9 pl-8 pr-7 rounded-lg bg-[#111116] border border-white/[0.08] text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none ${theme.focusBorder} transition-colors`}
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => onSearchChange('')}
              aria-label="Clear queue search"
              className="absolute right-1 top-1/2 -translate-y-1/2 w-6 h-6 rounded-md flex items-center justify-center text-zinc-400 hover:text-white cursor-pointer"
            >
              <X className="w-3 h-3" />
            </button>
          )}
        </div>
      </div>

      {/* Scrollable track list */}
      <div className="flex-1 min-h-[160px] overflow-y-auto px-2 py-1.5 space-y-0.5 custom-scrollbar">
        {isLoading ? (
          <div className="flex flex-col items-center justify-center py-6 gap-2 text-zinc-400 text-xs">
            <RefreshCw className={`w-4 h-4 animate-spin ${theme.text}`} />
            <span>Loading station tracks...</span>
          </div>
        ) : filteredTracks.length === 0 ? (
          <div className="text-center py-6 text-zinc-500 text-xs">
            {searchQuery ? 'No matching songs or artists in this station.' : 'No tracks available.'}
          </div>
        ) : (
          filteredTracks.map((video, vIdx) => {
            const isCurrent = video.originalIndex === currentVideoIndex;
            const hasMatchingThumb = isMatchingYoutubeThumb(video.thumbnailUrl, video.videoId);
            const thumb = video.videoId
              ? (video.thumbnailUrl && hasMatchingThumb
                  ? video.thumbnailUrl
                  : getCanonicalYoutubeThumb(video.videoId))
              : video.thumbnailUrl || '';
            const thumbKey = video.videoId || thumb;
            const showThumb = Boolean(thumb) && !failedThumbIds[thumbKey];

            const resolvedArtist = extractBandNameFromTrack(video) || video.author || 'Scene Artist';
            const cleanedTitle =
              stripLeadingArtistPrefix(video.title, resolvedArtist) ||
              video.title ||
              `Track ${video.originalIndex + 1}`;

            return (
              <button
                key={`radio-queue-${video.videoId || 'track'}-${video.originalIndex}-${vIdx}`}
                type="button"
                onClick={() => onSelectTrack(video)}
                className={`w-full min-h-[46px] flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-left transition-colors cursor-pointer border ${
                  isCurrent
                    ? `${theme.subtleBg} text-white`
                    : 'bg-transparent hover:bg-[#111116] border-transparent text-zinc-300'
                }`}
              >
                {/* Index / playing indicator */}
                <div className="w-5 text-center shrink-0">
                  {isCurrent && isPlaying ? (
                    <span
                      aria-label="Currently playing"
                      className={`inline-block w-1.5 h-1.5 rounded-full ${theme.dotBg}`}
                    />
                  ) : (
                    <span className="text-[10px] font-mono tabular-nums text-zinc-500">
                      {video.originalIndex + 1}
                    </span>
                  )}
                </div>

                {/* Artwork */}
                <div className="w-8 h-8 rounded-md bg-[#111116] border border-white/[0.08] overflow-hidden shrink-0 flex items-center justify-center">
                  {showThumb ? (
                    <img
                      referrerPolicy="no-referrer"
                      src={thumb}
                      alt={cleanedTitle}
                      className="w-full h-full object-cover"
                      loading="lazy"
                      decoding="async"
                      onError={() =>
                        setFailedThumbIds((prev) =>
                          prev[thumbKey] ? prev : { ...prev, [thumbKey]: true }
                        )
                      }
                    />
                  ) : (
                    <Disc className="w-3.5 h-3.5 text-zinc-500" />
                  )}
                </div>

                {/* Title & Author */}
                <div className="flex-1 min-w-0">
                  <p
                    className={`text-xs font-semibold truncate leading-tight ${
                      isCurrent ? 'text-white' : 'text-zinc-200'
                    }`}
                  >
                    {cleanedTitle}
                  </p>
                  <p className="text-[11px] text-zinc-400 truncate leading-tight mt-0.5">
                    {resolvedArtist}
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
