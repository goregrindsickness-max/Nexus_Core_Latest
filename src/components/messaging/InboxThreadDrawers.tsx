import React from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Link2,
  Palette,
  X,
} from 'lucide-react';
import { THREAD_THEMES, ThreadTheme } from './threadThemes';
import { SettingsWorkspaceAccent } from '../settings/SettingsShell';
import { sanitizeSafeExternalUrl } from '../../utils/groupMessagingUtils';

export interface SharedThreadLinkItem {
  msgId: string;
  url: string;
}

interface InboxThemePickerDrawerProps {
  isOpen: boolean;
  activeThreadTheme: ThreadTheme;
  onSelectTheme: (themeId: string) => void;
  onClose: () => void;
}

export const InboxThemePickerDrawer: React.FC<InboxThemePickerDrawerProps> = ({
  isOpen,
  activeThreadTheme,
  onSelectTheme,
  onClose,
}) => {
  if (!isOpen) return null;

  return (
    <div className="px-3 sm:px-4 py-2.5 bg-[#090a0f] border-b border-white/[0.08] shrink-0 z-10">
      <div className="flex items-center justify-between gap-2 mb-2">
        <div className="flex items-center gap-2 min-w-0">
          <Palette className={`w-3.5 h-3.5 shrink-0 ${activeThreadTheme.accentIconClass}`} />
          <span className="text-xs font-semibold text-white">Thread Theme &amp; Color</span>
          <span className="text-[11px] text-zinc-400 truncate hidden sm:inline">
            — {activeThreadTheme.name} ({activeThreadTheme.vibe})
          </span>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="w-7 h-7 rounded-lg hover:bg-white/[0.06] text-zinc-400 hover:text-white flex items-center justify-center cursor-pointer shrink-0"
          aria-label="Close theme picker"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
        {THREAD_THEMES.map((theme) => {
          const isSelected = activeThreadTheme.id === theme.id;
          return (
            <button
              key={theme.id}
              type="button"
              onClick={() => onSelectTheme(theme.id)}
              className={`px-2.5 py-1.5 rounded-xl border transition-all cursor-pointer flex items-center gap-2 shrink-0 ${
                isSelected
                  ? 'bg-white/[0.1] border-white/30 text-white shadow-sm'
                  : 'bg-[#12151e] hover:bg-white/[0.05] border-white/[0.07] text-zinc-300'
              }`}
            >
              <span
                className="w-5 h-5 rounded-full flex items-center justify-center border border-white/25 shrink-0"
                style={{ background: theme.swatchGradient }}
              >
                {isSelected && <Check className="w-2.5 h-2.5 text-white drop-shadow" />}
              </span>
              <div className="text-left">
                <p className="text-[11px] font-semibold leading-tight text-white">
                  {theme.name}
                </p>
                <p className="text-[9px] text-zinc-400 leading-tight">{theme.vibe}</p>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
};

interface InboxThreadSearchDrawerProps {
  isOpen: boolean;
  workspaceAccent: SettingsWorkspaceAccent;
  activeThreadTheme: ThreadTheme;
  threadSearchTab: 'messages' | 'links';
  setThreadSearchTab: (tab: 'messages' | 'links') => void;
  threadSearchQuery: string;
  setThreadSearchQuery: (q: string) => void;
  matchedThreadMsgIds: string[];
  activeMatchIdx: number;
  setActiveMatchIdx: (idx: number) => void;
  sharedThreadLinks: SharedThreadLinkItem[];
  onScrollToMessage: (msgId: string) => void;
  onOpenExternalUrl: (url: string) => void;
  onClose: () => void;
}

export const InboxThreadSearchDrawer: React.FC<InboxThreadSearchDrawerProps> = ({
  isOpen,
  workspaceAccent,
  activeThreadTheme,
  threadSearchTab,
  setThreadSearchTab,
  threadSearchQuery,
  setThreadSearchQuery,
  matchedThreadMsgIds,
  activeMatchIdx,
  setActiveMatchIdx,
  sharedThreadLinks,
  onScrollToMessage,
  onOpenExternalUrl,
  onClose,
}) => {
  if (!isOpen) return null;

  return (
    <div className="px-3 sm:px-4 py-2.5 bg-[#090a0f] border-b border-white/[0.08] space-y-2 shrink-0 z-10">
      <div className="flex items-center gap-2">
        <div className="flex items-center gap-1 bg-[#12151e] border border-white/[0.08] rounded-xl p-0.5 shrink-0">
          <button
            type="button"
            onClick={() => setThreadSearchTab('messages')}
            className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer ${
              threadSearchTab === 'messages'
                ? 'text-[#050608]'
                : 'text-zinc-400 hover:text-white'
            }`}
            style={
              threadSearchTab === 'messages'
                ? { backgroundColor: workspaceAccent.hex }
                : undefined
            }
          >
            Messages
          </button>
          <button
            type="button"
            onClick={() => setThreadSearchTab('links')}
            className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer flex items-center gap-1 ${
              threadSearchTab === 'links'
                ? 'text-[#050608]'
                : 'text-zinc-400 hover:text-white'
            }`}
            style={
              threadSearchTab === 'links'
                ? { backgroundColor: workspaceAccent.hex }
                : undefined
            }
          >
            <Link2 className="w-3 h-3" />
            <span>Links ({sharedThreadLinks.length})</span>
          </button>
        </div>

        {threadSearchTab === 'messages' && (
          <div className="flex-1 flex items-center gap-1.5 min-w-0">
            <div className="relative flex-1 min-w-0">
              <input
                type="text"
                value={threadSearchQuery}
                onChange={(e) => {
                  setThreadSearchQuery(e.target.value);
                  setActiveMatchIdx(0);
                }}
                placeholder="Search inside thread..."
                autoFocus
                className={`w-full bg-[#12151e] border border-white/[0.08] rounded-xl px-3 py-1.5 text-xs text-white placeholder:text-zinc-500 focus:outline-none ${activeThreadTheme.composerFocusClass}`}
              />
            </div>

            {threadSearchQuery.trim() && (
              <div className="flex items-center gap-1 shrink-0">
                <span className="text-[11px] text-zinc-400 tabular-nums px-1">
                  {matchedThreadMsgIds.length > 0
                    ? `${activeMatchIdx + 1}/${matchedThreadMsgIds.length}`
                    : '0/0'}
                </span>
                <button
                  type="button"
                  disabled={matchedThreadMsgIds.length === 0}
                  onClick={() => {
                    if (matchedThreadMsgIds.length === 0) return;
                    const nextIdx =
                      (activeMatchIdx - 1 + matchedThreadMsgIds.length) %
                      matchedThreadMsgIds.length;
                    setActiveMatchIdx(nextIdx);
                    onScrollToMessage(matchedThreadMsgIds[nextIdx]);
                  }}
                  className="w-8 h-8 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] disabled:opacity-40 text-zinc-200 flex items-center justify-center cursor-pointer"
                  aria-label="Previous match"
                >
                  <ChevronUp className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  disabled={matchedThreadMsgIds.length === 0}
                  onClick={() => {
                    if (matchedThreadMsgIds.length === 0) return;
                    const nextIdx = (activeMatchIdx + 1) % matchedThreadMsgIds.length;
                    setActiveMatchIdx(nextIdx);
                    onScrollToMessage(matchedThreadMsgIds[nextIdx]);
                  }}
                  className="w-8 h-8 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] disabled:opacity-40 text-zinc-200 flex items-center justify-center cursor-pointer"
                  aria-label="Next match"
                >
                  <ChevronDown className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>
        )}

        <button
          type="button"
          onClick={onClose}
          className="w-9 h-9 rounded-lg hover:bg-white/[0.06] text-zinc-400 hover:text-white flex items-center justify-center cursor-pointer shrink-0"
          aria-label="Close thread search"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {threadSearchTab === 'links' && (
        <div className="max-h-36 overflow-y-auto space-y-1.5 pr-1 no-scrollbar">
          {sharedThreadLinks.length === 0 ? (
            <p className="text-xs text-zinc-500 py-2">No links shared in this thread yet.</p>
          ) : (
            sharedThreadLinks.map((lnk, lIdx) => {
              const safeLinkUrl = sanitizeSafeExternalUrl(lnk.url);
              if (!safeLinkUrl) return null;
              return (
                <div
                  key={`${lnk.msgId}-${lIdx}`}
                  className="flex items-center justify-between gap-2 bg-[#12151e] border border-white/[0.07] rounded-xl px-3 py-2"
                >
                  <a
                    href={safeLinkUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={(e) => {
                      e.preventDefault();
                      onOpenExternalUrl(safeLinkUrl);
                    }}
                    className={`text-xs hover:underline truncate flex-1 ${activeThreadTheme.accentIconClass}`}
                  >
                    {safeLinkUrl}
                  </a>
                  <button
                    type="button"
                    onClick={() => onScrollToMessage(lnk.msgId)}
                    className="text-[11px] font-medium text-zinc-300 hover:text-white px-2 py-1 rounded-lg bg-white/[0.05] cursor-pointer shrink-0"
                  >
                    Jump
                  </button>
                </div>
              );
            })
          )}
        </div>
      )}
    </div>
  );
};
