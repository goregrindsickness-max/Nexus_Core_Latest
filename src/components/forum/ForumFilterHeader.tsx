import React from 'react';
import {
  Bell,
  ChevronDown,
  Flame,
  HelpCircle,
  Plus,
  Search,
  Sparkles,
  Trophy,
  X,
} from 'lucide-react';
import { FirstTimeTooltip } from '../common/FirstTimeTooltip';

export interface ForumFilterHeaderProps {
  activeCircleLabel: string;
  onOpenCircleSheet: () => void;
  showInlineSearch: boolean;
  onToggleInlineSearch: () => void;
  forumSearch: string;
  onSearchChange: (value: string) => void;
  showCreateThread: boolean;
  onToggleCreateThread: () => void;
  expandedThreadId: string | null;
  subscribedSpacesCount: number;
  isTopicTabActive: (tabId: string) => boolean;
  onSelectTopicTab: (tabId: string) => void;
  workspaceRole?: string;
}

export const FORUM_WORKSPACE_ACCENT_HEX = {
  band: '#39ff14',
  promoter: '#facc15',
  label: '#f97316',
  creative: '#ec4899',
  fan_only: '#22d3ee',
  industry_pro: '#a855f7',
} as const;

export function getForumAccentClasses(workspaceRole?: string): {
  accentHex: string;
  dotBg: string;
  searchButtonActive: string;
  tabActive: string;
  tabActiveIcon: string;
  postButton: string;
} {
  switch (workspaceRole) {
    case 'band':
      return {
        accentHex: FORUM_WORKSPACE_ACCENT_HEX.band,
        dotBg: 'bg-[#39ff14]',
        searchButtonActive: 'bg-[#39ff14]/15 border-[#39ff14]/50 text-[#39ff14]',
        tabActive: 'bg-[#39ff14]/15 text-[#39ff14] border border-[#39ff14]/50',
        tabActiveIcon: 'text-[#39ff14]',
        postButton: 'bg-[#39ff14] hover:bg-[#39ff14]/90 text-[#090a0f]',
      };
    case 'promoter':
      return {
        accentHex: FORUM_WORKSPACE_ACCENT_HEX.promoter,
        dotBg: 'bg-[#facc15]',
        searchButtonActive: 'bg-[#facc15]/15 border-[#facc15]/50 text-[#facc15]',
        tabActive: 'bg-[#facc15]/15 text-[#facc15] border border-[#facc15]/50',
        tabActiveIcon: 'text-[#facc15]',
        postButton: 'bg-[#facc15] hover:bg-[#facc15]/90 text-[#090a0f]',
      };
    case 'label':
      return {
        accentHex: FORUM_WORKSPACE_ACCENT_HEX.label,
        dotBg: 'bg-[#f97316]',
        searchButtonActive: 'bg-[#f97316]/15 border-[#f97316]/50 text-[#f97316]',
        tabActive: 'bg-[#f97316]/15 text-[#f97316] border border-[#f97316]/50',
        tabActiveIcon: 'text-[#f97316]',
        postButton: 'bg-[#f97316] hover:bg-[#f97316]/90 text-[#090a0f]',
      };
    case 'creative':
      return {
        accentHex: FORUM_WORKSPACE_ACCENT_HEX.creative,
        dotBg: 'bg-[#ec4899]',
        searchButtonActive: 'bg-[#ec4899]/15 border-[#ec4899]/50 text-[#ec4899]',
        tabActive: 'bg-[#ec4899]/15 text-[#ec4899] border border-[#ec4899]/50',
        tabActiveIcon: 'text-[#ec4899]',
        postButton: 'bg-[#ec4899] hover:bg-[#ec4899]/90 text-[#090a0f]',
      };
    case 'fan_only':
      return {
        accentHex: FORUM_WORKSPACE_ACCENT_HEX.fan_only,
        dotBg: 'bg-[#22d3ee]',
        searchButtonActive: 'bg-[#22d3ee]/15 border-[#22d3ee]/50 text-[#22d3ee]',
        tabActive: 'bg-[#22d3ee]/15 text-[#22d3ee] border border-[#22d3ee]/50',
        tabActiveIcon: 'text-[#22d3ee]',
        postButton: 'bg-[#22d3ee] hover:bg-[#22d3ee]/90 text-[#090a0f]',
      };
    case 'industry_pro':
      return {
        accentHex: FORUM_WORKSPACE_ACCENT_HEX.industry_pro,
        dotBg: 'bg-[#a855f7]',
        searchButtonActive: 'bg-[#a855f7]/15 border-[#a855f7]/50 text-[#a855f7]',
        tabActive: 'bg-[#a855f7]/15 text-[#a855f7] border border-[#a855f7]/50',
        tabActiveIcon: 'text-[#a855f7]',
        postButton: 'bg-[#a855f7] hover:bg-[#a855f7]/90 text-white',
      };
    default:
      return {
        accentHex: '#00ffcc',
        dotBg: 'bg-[#00ffcc]',
        searchButtonActive: 'bg-[#00ffcc]/15 border-[#00ffcc]/50 text-[#00ffcc]',
        tabActive: 'bg-[#00ffcc]/15 text-[#00ffcc] border border-[#00ffcc]/50',
        tabActiveIcon: 'text-[#00ffcc]',
        postButton: 'bg-[#00ffcc] hover:bg-[#00ffcc]/90 text-[#090a0f]',
      };
  }
}

export const ForumFilterHeader: React.FC<ForumFilterHeaderProps> = ({
  activeCircleLabel,
  onOpenCircleSheet,
  showInlineSearch,
  onToggleInlineSearch,
  forumSearch,
  onSearchChange,
  showCreateThread,
  onToggleCreateThread,
  expandedThreadId,
  subscribedSpacesCount,
  isTopicTabActive,
  onSelectTopicTab,
  workspaceRole,
}) => {
  const accent = getForumAccentClasses(workspaceRole);
  const tabs = [
    { id: 'Hot', label: 'Hot', icon: Flame },
    { id: 'New', label: 'New', icon: Sparkles },
    { id: 'Top', label: 'Top', icon: Trophy },
    { id: 'Unanswered', label: 'Unanswered', icon: HelpCircle },
    { id: 'My Subscriptions', label: `Subscriptions (${subscribedSpacesCount})`, icon: Bell },
    { id: 'Album Art', label: 'Album Art', icon: null },
    { id: 'Album Reviews', label: 'Album Reviews', icon: null },
    { id: 'Show & Fest', label: 'Show & Fest', icon: null },
    { id: 'Gear & Rig', label: 'Gear & Rig', icon: null },
    { id: 'Recommendations', label: 'Recommendations', icon: null },
  ];

  return (
    <div className="sticky top-0 z-20 bg-[#090a0f]/95 backdrop-blur-xl border-b border-zinc-800/80 px-4 sm:px-6 pt-2.5 pb-2">
      <div className="flex items-center justify-between gap-2 min-h-[42px]">
        <button
          type="button"
          onClick={onOpenCircleSheet}
          className="min-w-0 max-w-[66%] inline-flex items-center gap-1.5 bg-zinc-900/90 hover:bg-zinc-800/90 border border-zinc-800 hover:border-[#00ffcc]/50 rounded-xl px-3 py-1.5 text-xs font-bold text-white transition-all cursor-pointer"
          title="Switch Circle or Manage Subscriptions"
        >
          <span className={`w-2 h-2 rounded-full ${accent.dotBg} shrink-0`} />
          <span className="truncate">{activeCircleLabel}</span>
          <ChevronDown className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
        </button>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onToggleInlineSearch}
            aria-label="Search forum discussions"
            className={`min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-xl border transition-colors cursor-pointer ${
              showInlineSearch || forumSearch.trim()
                ? accent.searchButtonActive
                : 'bg-zinc-900/80 border-zinc-800 text-zinc-400 hover:text-white hover:border-zinc-700'
            }`}
            title="Search discussions"
          >
            <Search className="w-4 h-4" />
          </button>

          <FirstTimeTooltip
            id="forum_new_discussion"
            title="Start a Discussion"
            tip="Post recommendations, gig reviews, album debates, or gear questions on forum boards."
            position="bottom"
            accentColor="emerald"
            triggerOn="hover"
          >
            <button
              type="button"
              onClick={onToggleCreateThread}
              className={`min-h-[36px] px-3.5 py-1.5 ${accent.postButton} text-xs font-black uppercase tracking-wider rounded-xl transition-all duration-150 shadow-md shadow-[#00ffcc]/15 cursor-pointer inline-flex items-center gap-1 active:scale-95 whitespace-nowrap`}
            >
              {showCreateThread ? (
                <>
                  <X className="w-3.5 h-3.5" />
                  <span>Close</span>
                </>
              ) : (
                <>
                  <Plus className="w-3.5 h-3.5" />
                  <span>Post</span>
                </>
              )}
            </button>
          </FirstTimeTooltip>
        </div>
      </div>

      {(showInlineSearch || forumSearch.trim().length > 0) && !showCreateThread && !expandedThreadId && (
        <div className="mt-2 relative animate-in fade-in duration-150">
          <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500 pointer-events-none" />
          <input
            type="text"
            placeholder={`Search in ${activeCircleLabel} (titles, categories, genres, replies)...`}
            value={forumSearch}
            onChange={(e) => onSearchChange(e.target.value)}
            className="w-full bg-zinc-900/90 border border-zinc-800 focus:border-[#00ffcc]/50 rounded-xl py-2 pl-9 pr-8 text-xs text-white placeholder:text-zinc-500 focus:outline-none transition-colors"
          />
          {forumSearch && (
            <button
              type="button"
              onClick={() => onSearchChange('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-white cursor-pointer"
              aria-label="Clear search"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      )}

      {!showCreateThread && !expandedThreadId && (
        <div className="mt-2 flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
          {tabs.map((tab) => {
            const active = isTopicTabActive(tab.id);
            const Icon = tab.icon;
            return (
              <button
                key={`forum-tab-${tab.id}`}
                type="button"
                onClick={() => onSelectTopicTab(tab.id)}
                className={`shrink-0 inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-[11px] font-bold tracking-wide transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? accent.tabActive
                    : 'bg-zinc-900/70 text-zinc-400 border border-zinc-800/80 hover:text-zinc-200 hover:border-zinc-700'
                }`}
              >
                {Icon && <Icon className={`w-3 h-3 ${active ? accent.tabActiveIcon : 'text-zinc-500'}`} />}
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
