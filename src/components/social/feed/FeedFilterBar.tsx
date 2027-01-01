import React from 'react';
import {
  SCENE_CATEGORY_OPTIONS,
  getSceneCategoryLabel,
  getSceneCategoryShortLabel,
  normalizeSceneCategory,
  type FeedScope,
  type SceneCategoryId,
} from '../../../utils/sceneCategories';
import {
  normalizeObsidianWorkspaceKey,
  resolveObsidianWorkspaceTheme,
} from '../../../utils/obsidianWorkspaceTheme';
import { FeedCategoryDropdown } from './FeedCategoryDropdown';

export type FeedSortOption = 'latest' | 'hyped' | 'discussed';

export interface FeedFilterChip {
  id: string;
  label: string;
  emoji: string;
  count?: number;
}

export interface FeedFilterBarProps {
  portalRole?: string;
  activeWorkspace?: string;
  feedSearchQuery?: string;
  onSearchChange?: (value: string) => void;
  feedSortBy?: FeedSortOption;
  onSortChange?: (value: FeedSortOption) => void;
  activeCategoryFilter?: string;
  onCategoryChange?: (category: string) => void;
  feedScope?: FeedScope;
  onFeedScopeChange?: (scope: FeedScope) => void;
  userSceneCategory?: string | null;
  onQuickSelectScene?: (scene: SceneCategoryId) => void;
  onOpenSceneSettings?: () => void;
  savedCount: number;
  isFilterActive: boolean;
  filteredCount: number;
  onResetFilters: () => void;
}

export function getFeedFilterSelectedChipClass(
  portalRole?: string,
  activeWorkspace?: string
): string {
  const workspaceKey = normalizeObsidianWorkspaceKey(portalRole, activeWorkspace);
  if (workspaceKey === 'fan') {
    return 'bg-cyan-500/15 text-cyan-300 border border-cyan-400/50';
  }
  if (workspaceKey === 'promoter') {
    return 'bg-amber-500/15 text-amber-300 border border-amber-400/55';
  }
  if (workspaceKey === 'band') {
    return 'bg-[#39ff14]/15 text-[#39ff14] border border-[#39ff14]/55';
  }
  if (workspaceKey === 'label') {
    return 'bg-orange-500/15 text-orange-300 border border-orange-400/55';
  }
  if (workspaceKey === 'creative') {
    return 'bg-pink-500/15 text-pink-300 border border-pink-400/55';
  }
  return 'bg-purple-500/15 text-purple-300 border border-purple-400/55';
}

function getEmptyStateEmoji(activeCategoryFilter?: string, feedScope?: FeedScope): string {
  if (activeCategoryFilter === 'followed' || activeCategoryFilter === 'following' || feedScope === 'following') {
    return '⭐';
  }
  if (feedScope === 'my_scene' && (!activeCategoryFilter || activeCategoryFilter === 'all')) {
    return '🧭';
  }
  if (activeCategoryFilter === 'saved') return '🔖';
  if (activeCategoryFilter === 'tour') return '🎟️';
  if (activeCategoryFilter === 'merch') return '👕';
  if (activeCategoryFilter === 'audio') return '🎙️';
  if (activeCategoryFilter === 'photos') return '📸';
  if (activeCategoryFilter === 'bulletin') return '📌';
  return '';
}

export function getEmptyStateLabel(
  activeCategoryFilter?: string,
  feedScope?: FeedScope,
  userSceneLabel?: string | null
): string {
  if (
    feedScope === 'my_scene' &&
    userSceneLabel &&
    (!activeCategoryFilter || activeCategoryFilter === 'all')
  ) {
    return `${userSceneLabel} Posts`;
  }
  if (
    activeCategoryFilter === 'followed' ||
    activeCategoryFilter === 'following' ||
    (feedScope === 'following' && (!activeCategoryFilter || activeCategoryFilter === 'all'))
  ) {
    return 'Followed Posts';
  }
  if (activeCategoryFilter === 'saved') return 'Saved Posts';
  if (activeCategoryFilter === 'tour') return 'Tour Dates';
  if (activeCategoryFilter === 'merch') return 'Merch Drops';
  if (activeCategoryFilter === 'audio') return 'Demos & Tapes';
  if (activeCategoryFilter === 'bulletin') return 'Bulletin & Gear Notices';
  if (activeCategoryFilter === 'photos') return 'Photo Pit Snaps';
  return 'Matching Posts';
}

function getEmptyStateBody(
  activeCategoryFilter?: string,
  feedScope?: FeedScope,
  userSceneLabel?: string | null
): string {
  if (
    feedScope === 'my_scene' &&
    userSceneLabel &&
    (!activeCategoryFilter || activeCategoryFilter === 'all')
  ) {
    return `No posts tagged in ${userSceneLabel} right now. Switch to All Nexus to browse every scene.`;
  }
  if (activeCategoryFilter === 'saved') {
    return 'Tap the bookmark icon on any post in the feed to save it here for quick reference.';
  }
  if (
    activeCategoryFilter === 'followed' ||
    activeCategoryFilter === 'following' ||
    (feedScope === 'following' && (!activeCategoryFilter || activeCategoryFilter === 'all'))
  ) {
    return 'Follow more bands, venues, labels, and scene members to see their posts exclusively here.';
  }
  return 'There are currently no active posts in the stream tagged with this category.';
}

const FEED_SCOPE_ITEMS: readonly { id: FeedScope; label: string }[] = [
  { id: 'following', label: 'Following' },
  { id: 'my_scene', label: 'My Scene' },
  { id: 'all_nexus', label: 'All Nexus' },
] as const;

export function buildFeedCategoryOptions(savedCount: number): FeedFilterChip[] {
  return [
    { id: 'saved', label: 'Saved', emoji: '🔖', count: savedCount },
    { id: 'bulletin', label: 'Bulletin & Gear', emoji: '📌' },
    { id: 'tour', label: 'Tour Dates', emoji: '🎟️' },
    { id: 'merch', label: 'Merch Drops', emoji: '👕' },
    { id: 'audio', label: 'Demos & Tapes', emoji: '🎙️' },
    { id: 'photos', label: 'Photo Pit', emoji: '📸' },
  ];
}

export const FeedFilterBar: React.FC<FeedFilterBarProps> = ({
  portalRole,
  activeWorkspace,
  feedSearchQuery = '',
  activeCategoryFilter,
  onCategoryChange,
  feedScope = 'all_nexus',
  onFeedScopeChange,
  userSceneCategory = null,
  onQuickSelectScene,
  onOpenSceneSettings,
  savedCount,
  isFilterActive,
  filteredCount,
  onResetFilters,
}) => {
  const categoryOptions = buildFeedCategoryOptions(savedCount);

  const obsidianTheme = resolveObsidianWorkspaceTheme(portalRole, activeWorkspace);
  const selectedChipClass = getFeedFilterSelectedChipClass(portalRole, activeWorkspace);
  const trimmedSearch = feedSearchQuery.trim();
  const normalizedUserScene = normalizeSceneCategory(userSceneCategory);
  const userSceneLabel = getSceneCategoryLabel(normalizedUserScene);
  const userSceneShortLabel = getSceneCategoryShortLabel(normalizedUserScene);
  const showUnsetScenePrompt = feedScope === 'my_scene' && !normalizedUserScene;

  return (
    <>
      <div className="max-w-2xl mx-auto w-full pt-1.5 pb-1 text-left space-y-2">
        {/* Single-Bar Scope Toggle + Category Filter Dropdown */}
        <div
          data-feed-single-bar="true"
          className="flex items-center justify-between gap-2 flex-nowrap"
        >
          <div
            role="tablist"
            aria-label="Feed scope"
            data-feed-scope-toggle="true"
            className="inline-flex items-center p-0.5 rounded-xl bg-[#0d0d11] border border-white/[0.08] min-w-0"
          >
            {FEED_SCOPE_ITEMS.map((item) => {
              const isActive = feedScope === item.id;
              return (
                <button
                  key={`feed-scope-${item.id}`}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  data-feed-scope={item.id}
                  onClick={() => onFeedScopeChange?.(item.id)}
                  className={`min-h-[30px] px-2 sm:px-3 py-1 rounded-lg text-[11px] font-bold tracking-tight whitespace-nowrap transition-all cursor-pointer flex items-center gap-1.5 ${
                    isActive
                      ? `${obsidianTheme.bgTint} ${obsidianTheme.text} border ${obsidianTheme.borderStrong} shadow-sm`
                      : 'text-zinc-400 hover:text-zinc-200 border border-transparent'
                  }`}
                >
                  <span>{item.label}</span>
                  {item.id === 'my_scene' && userSceneShortLabel && (
                    <span
                      className={`hidden sm:inline-flex text-[9px] font-mono px-1.5 py-0.2 rounded ${
                        isActive
                          ? 'bg-black/40 text-white border border-white/15'
                          : 'bg-zinc-900 text-zinc-400 border border-zinc-800'
                      }`}
                    >
                      {userSceneShortLabel}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <FeedCategoryDropdown
              options={categoryOptions}
              activeCategory={activeCategoryFilter}
              onSelect={(category) => onCategoryChange?.(category)}
              selectedClass={selectedChipClass}
              accentTextClass={obsidianTheme.text}
              isFilterActive={isFilterActive}
              onResetFilters={onResetFilters}
            />

            {isFilterActive && (
              <button
                type="button"
                onClick={onResetFilters}
                className="hidden sm:inline-flex items-center min-h-[34px] px-2.5 rounded-xl bg-amber-950/50 border border-amber-500/40 text-[10px] font-mono font-bold text-amber-300 hover:text-amber-200 uppercase tracking-wider shrink-0 whitespace-nowrap cursor-pointer"
              >
                Reset
              </button>
            )}
          </div>
        </div>

        {feedScope === 'my_scene' && userSceneLabel && onOpenSceneSettings && (
          <div className="flex items-center justify-end">
            <button
              type="button"
              onClick={onOpenSceneSettings}
              className="text-[10px] font-mono text-zinc-400 hover:text-zinc-200 underline underline-offset-2 cursor-pointer"
            >
              Change scene ({userSceneLabel})
            </button>
          </div>
        )}

        {/* Subtle inline Obsidian 2.0 prompt when My Scene is selected but user scene_category is unset */}
        {showUnsetScenePrompt && (
          <div
            data-unset-scene-prompt="true"
            className="bg-[#0d0d11] border border-white/[0.08] rounded-xl p-3 space-y-2"
          >
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <p className="text-[11px] text-zinc-300 leading-snug">
                <span className={`font-semibold ${obsidianTheme.text}`}>No primary scene set yet</span>
                {' — showing '}
                <span className="font-semibold text-white">All Nexus</span>
                {'. Pick your scene to scope this feed:'}
              </p>
              {onOpenSceneSettings && (
                <button
                  type="button"
                  onClick={onOpenSceneSettings}
                  className={`text-[10px] font-mono font-bold uppercase tracking-wider ${obsidianTheme.text} hover:underline cursor-pointer`}
                >
                  Scene Settings
                </button>
              )}
            </div>

            {onQuickSelectScene && (
              <div className="flex items-center gap-1.5 flex-wrap">
                {SCENE_CATEGORY_OPTIONS.map((option) => (
                  <button
                    key={`quick-scene-${option.id}`}
                    type="button"
                    data-quick-scene-option={option.id}
                    onClick={() => onQuickSelectScene(option.id)}
                    className={`px-2.5 py-1 rounded-lg text-[10px] font-semibold bg-[#070709] border border-zinc-800 text-zinc-300 hover:text-white ${obsidianTheme.hoverBorder} transition cursor-pointer`}
                  >
                    {option.shortLabel}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Empty state for active category filter, scope, or search */}
      {isFilterActive && filteredCount === 0 && (
        <div className="bg-[#0d0d11] border border-white/[0.08] rounded-2xl p-8 text-center my-4 space-y-3 animate-in fade-in duration-200">
          <div className="w-12 h-12 mx-auto rounded-full bg-[#111116] border border-white/[0.08] flex items-center justify-center text-xl">
            {trimmedSearch ? '🔍' : getEmptyStateEmoji(activeCategoryFilter, feedScope)}
          </div>
          <div>
            <h3 className="text-sm font-black text-white uppercase tracking-wider">
              {trimmedSearch
                ? `No Results for "${trimmedSearch}"`
                : `No ${getEmptyStateLabel(activeCategoryFilter, feedScope, userSceneLabel)} Yet`}
            </h3>
            <p className="text-xs text-zinc-400 mt-1 max-w-sm mx-auto">
              {trimmedSearch
                ? 'Try another band name, venue, or keyword.'
                : getEmptyStateBody(activeCategoryFilter, feedScope, userSceneLabel)}
            </p>
          </div>
          <button
            type="button"
            onClick={onResetFilters}
            className="inline-flex items-center gap-1.5 min-h-[40px] px-4 py-1.5 rounded-full text-xs font-bold bg-[#111116] hover:bg-white/[0.08] text-white border border-white/[0.12] transition-colors cursor-pointer"
          >
            🔥 Show All Stream
          </button>
        </div>
      )}
    </>
  );
};
