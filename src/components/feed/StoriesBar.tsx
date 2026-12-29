import React from 'react';
import { resolveObsidianWorkspaceTheme } from '../../utils/obsidianWorkspaceTheme';

export interface StoryItem {
  id: string;
  name: string;
  avatar?: string;
  image?: string;
  video?: string;
  border?: string;
  textColor?: string;
  caption?: string;
  musicTrack?: string;
  textOverlay?: string;
  [key: string]: any;
}

export interface StoriesBarProps {
  stories: StoryItem[];
  portalRole?: string;
  activeWorkspace?: string;
  onAddStory: () => void;
  onSelectStory: (story: StoryItem) => void;
}

export const StoriesBar: React.FC<StoriesBarProps> = ({
  stories,
  portalRole,
  activeWorkspace,
  onAddStory,
  onSelectStory,
}) => {
  const wsTheme = resolveObsidianWorkspaceTheme(portalRole, activeWorkspace);
  const [viewedIds, setViewedIds] = React.useState<Set<string>>(() => {
    try {
      const raw = localStorage.getItem('nexus_viewed_stories_v1');
      const parsed = raw ? JSON.parse(raw) : [];
      return new Set(Array.isArray(parsed) ? parsed.map(String) : []);
    } catch {
      return new Set();
    }
  });

  React.useEffect(() => {
    const syncViewed = () => {
      try {
        const raw = localStorage.getItem('nexus_viewed_stories_v1');
        const parsed = raw ? JSON.parse(raw) : [];
        setViewedIds(new Set(Array.isArray(parsed) ? parsed.map(String) : []));
      } catch {}
    };
    window.addEventListener('nexus_story_viewed', syncViewed as EventListener);
    window.addEventListener('storage', syncViewed);
    return () => {
      window.removeEventListener('nexus_story_viewed', syncViewed as EventListener);
      window.removeEventListener('storage', syncViewed);
    };
  }, []);

  const orderedStories = React.useMemo(() => {
    return [...(stories || [])].sort((a, b) => {
      const aViewed = viewedIds.has(String(a?.id ?? ''));
      const bViewed = viewedIds.has(String(b?.id ?? ''));
      if (aViewed === bViewed) return 0;
      return aViewed ? 1 : -1;
    });
  }, [stories, viewedIds]);

  const unseenCount = React.useMemo(
    () => orderedStories.filter((s) => !viewedIds.has(String(s?.id ?? ''))).length,
    [orderedStories, viewedIds]
  );

  const isCompactMode = orderedStories.length < 3;

  return (
    <div className="max-w-2xl mx-auto pt-1 pb-1 px-4 sm:px-4">
      <h3 className="text-[10px] text-zinc-500 font-bold uppercase tracking-widest mb-2 flex items-center justify-between">
        <span className="flex items-center gap-2">
          <span>🔥 Stories from the Pit</span>
          {unseenCount > 0 && (
            <span className={`text-[9px] font-mono font-bold px-1.5 py-0.5 rounded border ${wsTheme.badge}`}>
              {unseenCount} New
            </span>
          )}
        </span>
        <span className="text-[9px] text-zinc-600 font-mono font-normal">24h Expires</span>
      </h3>

      {isCompactMode ? (
        <div
          className={`min-h-[68px] py-1.5 px-3 rounded-2xl bg-[#090a0f] border ${wsTheme.border} flex items-center gap-3 overflow-x-auto no-scrollbar select-none`}
        >
          {/* Compact + Add to Story Button */}
          <button
            type="button"
            onClick={onAddStory}
            className={`min-h-[44px] inline-flex items-center gap-2.5 pr-3.5 pl-1.5 py-1.5 rounded-full bg-zinc-900/90 border border-dashed border-zinc-700 ${wsTheme.hoverBorder} hover:bg-zinc-900 transition-all shrink-0 cursor-pointer group focus:outline-none focus:ring-2 ${wsTheme.ring}`}
          >
            <div
              className={`w-8 h-8 rounded-full bg-zinc-950 border ${wsTheme.border} ${wsTheme.text} flex items-center justify-center transition-colors`}
            >
              <span className="text-sm font-black leading-none">+</span>
            </div>
            <span className="text-[11px] font-bold text-zinc-200 group-hover:text-white whitespace-nowrap transition-colors">
              Add to Story
            </span>
          </button>

          {/* Compact Circular Avatar Rings with Unseen Glow vs Seen Muted Ring */}
          {orderedStories.length > 0 ? (
            <div className="flex items-center gap-3">
              {orderedStories.map((story, sIdx) => {
                const storyKey = story.id ? `story-compact-${story.id}-${sIdx}` : `story-compact-${sIdx}`;
                const isSeen = viewedIds.has(String(story?.id ?? ''));
                const hasAvatar =
                  story?.avatar &&
                  typeof story.avatar === 'string' &&
                  (story.avatar.startsWith('http') ||
                    story.avatar.startsWith('/') ||
                    story.avatar.startsWith('data:'));

                return (
                  <button
                    key={storyKey}
                    type="button"
                    onClick={() => onSelectStory(story)}
                    title={isSeen ? `${story.name} (Viewed)` : `${story.name} (New Story)`}
                    className="min-w-[44px] min-h-[44px] flex flex-col items-center justify-center shrink-0 cursor-pointer group focus:outline-none"
                  >
                    <div
                      className={`p-[2px] rounded-full transition-transform group-hover:scale-105 ${
                        isSeen ? 'bg-zinc-700 opacity-75' : 'shadow-sm'
                      }`}
                      style={
                        isSeen
                          ? undefined
                          : {
                              background: `linear-gradient(135deg, ${wsTheme.hex}, rgba(255,255,255,0.22))`,
                            }
                      }
                    >
                      <div className="w-9 h-9 rounded-full bg-zinc-950 p-[1.5px] overflow-hidden flex items-center justify-center">
                        {hasAvatar ? (
                          <img
                            src={story.avatar}
                            alt={story.name}
                            className="w-full h-full rounded-full object-cover"
                            referrerPolicy="no-referrer"
                          />
                        ) : (
                          <span className={`text-xs font-black ${wsTheme.text}`}>
                            {story?.name ? story.name.charAt(0).toUpperCase() : '?'}
                          </span>
                        )}
                      </div>
                    </div>
                    <span className={`text-[9.5px] font-bold max-w-[68px] truncate leading-none mt-1 ${isSeen ? 'text-zinc-500 group-hover:text-zinc-300' : 'text-zinc-200 group-hover:text-white'}`}>
                      {story.name}
                    </span>
                  </button>
                );
              })}
            </div>
          ) : (
            <span className="text-[10px] font-mono text-zinc-600 truncate ml-auto pr-1">
              Share a 24h clip or photo from the pit
            </span>
          )}
        </div>
      ) : (
        <div className="flex flex-row overflow-x-auto no-scrollbar gap-3 pb-1 select-none">
          {/* Add to Story Block */}
          <button
            type="button"
            onClick={onAddStory}
            className={`w-28 h-40 rounded-xl relative overflow-hidden flex-shrink-0 cursor-pointer bg-zinc-900 border border-dashed border-zinc-800 ${wsTheme.hoverBorder} flex flex-col items-center justify-center p-3 text-center transition-all duration-200 group hover:scale-[1.02] focus:outline-none focus:ring-2 ${wsTheme.ring}`}
          >
            <div
              className={`w-8 h-8 rounded-full border ${wsTheme.border} flex items-center justify-center bg-zinc-950 ${wsTheme.text} mb-2 transition-colors shadow-inner`}
            >
              <span className="text-sm font-black">+</span>
            </div>
            <span className="text-[10px] font-bold text-zinc-400 group-hover:text-white transition-colors">
              Add to Story
            </span>
          </button>

          {/* Stories List */}
          {orderedStories.map((story, sIdx) => {
            const storyKey = story.id ? `story-${story.id}-${sIdx}` : `story-${sIdx}`;
            const isSeen = viewedIds.has(String(story?.id ?? ''));
            const rawMedia = story.video || story.image || story.mediaUrl;
            const isVideo = Boolean(
              story.video ||
                (typeof rawMedia === 'string' &&
                  (rawMedia.endsWith('.mp4') || rawMedia.endsWith('.webm') || rawMedia.includes('video/mp4')))
            );

            return (
              <div
                key={storyKey}
                role="button"
                tabIndex={0}
                onClick={() => onSelectStory(story)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelectStory(story);
                  }
                }}
                className={`w-28 h-40 rounded-xl relative overflow-hidden flex-shrink-0 cursor-pointer group border transition-all duration-200 ${
                  isSeen
                    ? 'border-zinc-800 opacity-75 hover:opacity-100'
                    : (story.border && story.border !== 'none' ? story.border : wsTheme.borderStrong)
                } ${wsTheme.ring} hover:scale-[1.03] active:scale-[0.98] focus:outline-none focus:ring-2`}
              >
                {isVideo ? (
                  story.image && !/\.(mp4|webm|mov)(\?|$)/i.test(story.image) ? (
                    <img
                      src={story.image}
                      alt={story.name}
                      loading="lazy"
                      decoding="async"
                      className="absolute inset-0 w-full h-full object-cover opacity-70 group-hover:scale-105 transition-transform duration-500 pointer-events-none"
                      referrerPolicy="no-referrer"
                    />
                  ) : (
                    <video
                      src={story.video || rawMedia}
                      preload="none"
                      muted
                      playsInline
                      className="absolute inset-0 w-full h-full object-cover opacity-70 group-hover:scale-105 transition-transform duration-500 pointer-events-none"
                    />
                  )
                ) : (
                  <img
                    src={story.image || rawMedia || ''}
                    alt={story.name}
                    loading="lazy"
                    decoding="async"
                    className="absolute inset-0 w-full h-full object-cover opacity-70 group-hover:scale-105 transition-transform duration-500 pointer-events-none"
                    referrerPolicy="no-referrer"
                  />
                )}

                <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/20 to-transparent pointer-events-none" />

                <div
                  className={`absolute top-2 left-2 w-8 h-8 rounded-full border-2 ${
                    isSeen
                      ? 'border-zinc-600'
                      : (story.border && story.border !== 'none' ? story.border : wsTheme.borderStrong)
                  } flex items-center justify-center bg-zinc-900 font-black ${
                    story.textColor || wsTheme.text
                  } text-xs z-10 overflow-hidden shadow-md pointer-events-none`}
                >
                  {story?.avatar &&
                  typeof story?.avatar === 'string' &&
                  (story?.avatar.startsWith('http') ||
                    story?.avatar.startsWith('/') ||
                    story?.avatar.startsWith('data:')) ? (
                    <img
                      src={story?.avatar}
                      loading="lazy"
                      decoding="async"
                      className="w-full h-full object-cover"
                      alt=""
                      referrerPolicy="no-referrer"
                    />
                  ) : (
                    story?.avatar || (story?.name ? story.name.charAt(0) : '?')
                  )}
                </div>

                <div className="absolute bottom-0 left-0 right-0 p-2 pointer-events-none flex items-center justify-between gap-1">
                  <div className="text-[10px] font-bold text-white leading-tight truncate drop-shadow">
                    {story.name}
                  </div>
                  {isSeen && (
                    <span className="text-[8px] font-mono text-zinc-400 uppercase shrink-0">Seen</span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

// Alias for backward compatibility
export const StoriesCarouselSection = StoriesBar;
export type StoriesCarouselSectionProps = StoriesBarProps;

export default StoriesBar;
