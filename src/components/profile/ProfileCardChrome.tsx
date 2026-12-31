import React, { useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { ArrowLeft, X, Share2, Check, Copy, UserPlus, UserCheck, Disc, ArrowUpRight } from 'lucide-react';
import type { ProfileCardTheme } from '../../utils/profileCardTheme';

export async function copyProfileTextToClipboard(
  text: string,
  notificationMessage: string,
  triggerNotification?: (msg: string) => void
): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
    } else if (typeof document !== 'undefined') {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }
    triggerNotification?.(notificationMessage);
    return true;
  } catch {
    return false;
  }
}

interface ProfileStickyHeaderProps {
  visible: boolean;
  theme: ProfileCardTheme;
  displayName: string;
  avatarUrl?: string | null;
  fallbackInitials: string;
  isYou: boolean;
  isFollowed?: boolean;
  onFollowClick?: () => void;
  onBack: () => void;
  onClose: () => void;
  onShare: () => void;
  copied?: boolean;
}

export const ProfileStickyHeader: React.FC<ProfileStickyHeaderProps> = ({
  visible,
  theme,
  displayName,
  avatarUrl,
  fallbackInitials,
  isYou,
  isFollowed,
  onFollowClick,
  onBack,
  onClose,
  onShare,
  copied = false,
}) => {
  return (
    <div className="sticky top-0 z-40 h-0 overflow-visible pointer-events-none">
      <AnimatePresence>
        {visible && (
          <motion.div
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
            className="pointer-events-auto h-13 px-3 bg-[#090a0f]/94 backdrop-blur-xl border-b border-white/[0.08] shadow-[0_12px_28px_-10px_rgba(0,0,0,0.9)] flex items-center justify-between gap-2"
          >
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onBack();
              }}
              className="w-9 h-9 rounded-full bg-white/[0.04] hover:bg-white/[0.09] border border-white/[0.08] text-zinc-300 hover:text-white flex items-center justify-center shrink-0 transition-colors cursor-pointer"
              aria-label="Go back"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>

            <div
              className="w-8 h-8 rounded-full p-[1.5px] shrink-0"
              style={{ background: theme.hex }}
            >
              <div className="w-full h-full rounded-full bg-[#090a0f] overflow-hidden flex items-center justify-center text-[10px] font-bold text-white">
                {avatarUrl && (avatarUrl.startsWith('http') || avatarUrl.startsWith('data:image') || avatarUrl.startsWith('/')) ? (
                  <img src={avatarUrl} alt={displayName} className="w-full h-full object-cover" referrerPolicy="no-referrer" />
                ) : (
                  <span>{fallbackInitials}</span>
                )}
              </div>
            </div>

            <div className="min-w-0 flex-1">
              <div className="text-xs font-bold text-white truncate leading-tight">
                {displayName}
              </div>
              <div className={`text-[10px] font-mono leading-tight truncate ${theme.accentSoftTextClass}`}>
                {theme.roleLabel}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {!isYou && onFollowClick && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onFollowClick();
                }}
                className={`h-8 px-3 rounded-lg text-[11px] font-bold font-mono transition-colors flex items-center gap-1 whitespace-nowrap cursor-pointer ${
                  isFollowed ? theme.followedCtaClass : theme.primaryCtaClass
                }`}
              >
                {isFollowed ? (
                  <>
                    <UserCheck className="w-3.5 h-3.5" />
                    <span>Following</span>
                  </>
                ) : (
                  <>
                    <UserPlus className="w-3.5 h-3.5" />
                    <span>Follow</span>
                  </>
                )}
              </button>
            )}

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onShare();
              }}
              className="w-9 h-9 rounded-full bg-white/[0.04] hover:bg-white/[0.09] border border-white/[0.08] text-zinc-300 hover:text-white flex items-center justify-center shrink-0 transition-colors cursor-pointer"
              aria-label="Share profile"
              title="Copy profile link"
            >
              {copied ? <Check className={`w-3.5 h-3.5 ${theme.accentTextClass}`} /> : <Share2 className="w-3.5 h-3.5" />}
            </button>

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onClose();
              }}
              className="w-9 h-9 rounded-full bg-white/[0.04] hover:bg-white/[0.09] border border-white/[0.08] text-zinc-300 hover:text-white flex items-center justify-center shrink-0 transition-colors cursor-pointer"
              aria-label="Close profile"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

export interface ProfileStatItem {
  label: string;
  value: number | string;
  onClick?: () => void;
}

interface ProfileStatsStripProps {
  theme: ProfileCardTheme;
  items: ProfileStatItem[];
  className?: string;
}

export const ProfileStatsStrip: React.FC<ProfileStatsStripProps> = ({
  theme,
  items,
  className = '',
}) => {
  if (!items.length) return null;

  return (
    <div
      className={`mt-4 rounded-xl bg-[#0e1017] border border-white/[0.08] overflow-hidden grid divide-x divide-white/[0.07] shadow-[inset_0_1px_0_rgba(255,255,255,0.04)] ${
        items.length === 3 ? 'grid-cols-3' : 'grid-cols-2'
      } ${className}`}
    >
      {items.map((item) => {
        const formatted =
          typeof item.value === 'number' ? item.value.toLocaleString() : item.value;
        const isInteractive = typeof item.onClick === 'function';

        if (isInteractive) {
          return (
            <button
              key={item.label}
              type="button"
              onClick={item.onClick}
              className={`min-h-[54px] px-3 py-2.5 flex flex-col items-center justify-center transition-colors cursor-pointer group/stat focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white/30 ${theme.statHoverClass}`}
            >
              <span
                className={`text-base font-black text-white font-mono tabular-nums leading-none transition-colors ${theme.statValueHoverClass}`}
              >
                {formatted}
              </span>
              <span className="mt-1.5 text-[10px] font-medium text-zinc-400 group-hover/stat:text-zinc-200 transition-colors tracking-wide whitespace-nowrap">
                {item.label}
              </span>
            </button>
          );
        }

        return (
          <div
            key={item.label}
            className="min-h-[54px] px-3 py-2.5 flex flex-col items-center justify-center"
          >
            <span className="text-base font-black text-white font-mono tabular-nums leading-none">
              {formatted}
            </span>
            <span className="mt-1.5 text-[10px] font-medium text-zinc-400 tracking-wide whitespace-nowrap">
              {item.label}
            </span>
          </div>
        );
      })}
    </div>
  );
};

type ProfileMetaItem =
  | string
  | { label: string; onClick?: () => void; title?: string }
  | null
  | undefined;

interface ProfileHandleAndMetaProps {
  theme: ProfileCardTheme;
  handle: string;
  metaItems: ProfileMetaItem[];
  triggerNotification?: (msg: string) => void;
}

export const ProfileHandleAndMeta: React.FC<ProfileHandleAndMetaProps> = ({
  theme,
  handle,
  metaItems,
  triggerNotification,
}) => {
  const [copied, setCopied] = useState(false);
  const formattedHandle = handle ? `@${handle.replace(/^@+/, '')}` : '@user';
  const cleanMeta: Array<{ label: string; onClick?: () => void; title?: string }> = [];
  for (const m of metaItems) {
    if (typeof m === 'string') {
      const trimmed = m.trim();
      if (trimmed) cleanMeta.push({ label: trimmed });
    } else if (m && typeof m === 'object' && typeof m.label === 'string' && m.label.trim()) {
      cleanMeta.push({ label: m.label.trim(), onClick: m.onClick, title: m.title });
    }
  }

  const handleCopy = async (e: React.MouseEvent) => {
    e.stopPropagation();
    const ok = await copyProfileTextToClipboard(
      formattedHandle,
      `Copied ${formattedHandle}`,
      triggerNotification
    );
    if (ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    }
  };

  return (
    <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
      <button
        type="button"
        onClick={handleCopy}
        className={`inline-flex items-center gap-1 font-mono font-semibold transition-opacity hover:opacity-85 cursor-pointer ${theme.handleTextClass}`}
        title={`Copy ${formattedHandle}`}
      >
        <span>{formattedHandle}</span>
        {copied ? (
          <Check className="w-3 h-3 shrink-0" />
        ) : (
          <Copy className="w-3 h-3 opacity-55 shrink-0" />
        )}
      </button>

      {cleanMeta.map((item, idx) => (
        <React.Fragment key={`${item.label}-${idx}`}>
          <span aria-hidden="true" className="text-zinc-600 select-none">·</span>
          {item.onClick ? (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                item.onClick?.();
              }}
              title={item.title || `Open ${item.label}`}
              className="text-zinc-300 hover:text-purple-300 underline decoration-zinc-600 hover:decoration-purple-400 underline-offset-2 font-medium truncate max-w-[220px] transition-colors cursor-pointer"
            >
              {item.label}
            </button>
          ) : (
            <span className="text-zinc-400 font-medium truncate max-w-[220px]">{item.label}</span>
          )}
        </React.Fragment>
      ))}
    </div>
  );
};

interface ProfileAnthemHeaderProps {
  theme: ProfileCardTheme;
  label: string;
  trackTitle?: string;
  songUrl?: string;
  isActive?: boolean;
}

export const ProfileAnthemHeader: React.FC<ProfileAnthemHeaderProps> = ({
  theme,
  label,
  trackTitle,
  songUrl,
  isActive = true,
}) => {
  return (
    <div
      className={`mb-2 px-3 py-2.5 rounded-xl bg-[#0e1017] border transition-colors ${theme.anthemBorderClass}`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <div className="w-6 h-6 rounded-lg bg-white/[0.04] border border-white/[0.08] flex items-center justify-center shrink-0">
            <Disc className={`w-3.5 h-3.5 ${theme.accentIconClass} ${isActive ? 'animate-spin-slow' : ''}`} />
          </div>
          <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
            <span className={`text-[9.5px] sm:text-[10px] font-mono font-bold tracking-[0.08em] uppercase leading-tight ${theme.anthemBadgeClass}`}>
              {label}
            </span>
            {isActive && (
              <span className="inline-flex items-end gap-[2px] h-2.5 shrink-0" aria-hidden="true">
                <span className={`w-[2px] h-1.5 rounded-full ${theme.eqBarClass} animate-pulse`} />
                <span className={`w-[2px] h-2.5 rounded-full ${theme.eqBarClass} animate-pulse [animation-delay:150ms]`} />
                <span className={`w-[2px] h-1 rounded-full ${theme.eqBarClass} animate-pulse [animation-delay:300ms]`} />
              </span>
            )}
          </div>
        </div>

        {songUrl && (
          <a
            href={songUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="h-6 px-2 rounded-lg bg-white/[0.04] hover:bg-white/[0.09] border border-white/[0.08] text-[10px] font-mono font-semibold text-zinc-300 hover:text-white transition-colors inline-flex items-center gap-1 shrink-0 whitespace-nowrap"
          >
            <span>Open</span>
            <ArrowUpRight className="w-3 h-3" />
          </a>
        )}
      </div>

      {trackTitle && (
        <div className="mt-1.5 pt-1.5 border-t border-white/[0.06] text-xs font-semibold text-white leading-snug line-clamp-2 break-words">
          {trackTitle}
        </div>
      )}
    </div>
  );
};

export interface ProfileTabItem {
  id: string;
  label: string;
  icon: React.ReactNode;
}

interface ProfileTabBarProps {
  theme: ProfileCardTheme;
  tabs: ProfileTabItem[];
  activeTab: string;
  onSelectTab: (tabId: string) => void;
  layoutGroupId: string;
  tabBarRef?: React.RefObject<HTMLDivElement | null>;
  fullBleed?: boolean;
}

export const ProfileTabBar: React.FC<ProfileTabBarProps> = ({
  theme,
  tabs,
  activeTab,
  onSelectTab,
  layoutGroupId,
  tabBarRef,
  fullBleed = false,
}) => {
  return (
    <div
      ref={tabBarRef}
      className={
        fullBleed
          ? 'flex flex-nowrap overflow-x-auto hide-scrollbar items-center border-y border-white/[0.08] bg-[#0e1017]/90 rounded-none px-1 w-full gap-0'
          : 'mt-5 flex flex-nowrap overflow-x-auto hide-scrollbar items-center border-b border-white/[0.08] bg-[#0e1017]/80 rounded-t-xl px-1 w-full gap-0.5'
      }
    >
      {tabs.map((tab) => {
        const isActive = activeTab === tab.id;
        return (
          <button
            key={tab.id}
            type="button"
            onClick={() => onSelectTab(tab.id)}
            className={`relative min-h-[44px] py-2.5 flex items-center justify-center font-semibold tracking-wide transition-colors whitespace-nowrap cursor-pointer ${
              fullBleed
                ? tabs.length > 4
                  ? 'shrink-0 px-2.5 gap-1 text-[10.5px] sm:text-[11px] sm:flex-1'
                  : 'flex-1 min-w-0 px-2 gap-1 text-[10.5px] sm:text-[11px]'
                : 'px-3 gap-1.5 text-[11px] sm:flex-1 shrink-0'
            } ${
              isActive ? theme.tabActiveTextClass : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            {tab.icon}
            <span className="whitespace-nowrap">{tab.label}</span>
            {isActive && (
              <motion.span
                layoutId={layoutGroupId}
                transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                className={`absolute bottom-0 left-2 right-2 h-[2px] rounded-full ${theme.tabIndicatorClass}`}
              />
            )}
          </button>
        );
      })}
    </div>
  );
};
