import React from 'react';
import { Image as ImageIcon, Music } from 'lucide-react';

// Reversible A/B test flag: set to false to immediately restore the inline composer card
export const ENABLE_COMPACT_COMPOSER_STRIP_AB_TEST = true;

export type ComposerWorkspaceKey =
  | 'band'
  | 'label'
  | 'promoter'
  | 'creative'
  | 'fan'
  | 'industry_pro';

export interface ComposerWorkspaceAccent {
  key: ComposerWorkspaceKey;
  avatarRing: string;
  badge: string;
  pill: string;
  icon: string;
  mediaButton: string;
}

const COMPOSER_WORKSPACE_ACCENTS: Record<ComposerWorkspaceKey, ComposerWorkspaceAccent> = {
  band: {
    key: 'band',
    avatarRing:
      'border-2 border-[#39ff14]/85 group-hover:border-[#39ff14] shadow-[0_0_10px_rgba(57,255,20,0.35)]',
    badge: 'bg-[#050d06] border border-[#39ff14]/70 text-[#39ff14]',
    pill:
      'bg-[#161922] hover:bg-[#1b1f2b] active:bg-[#1e2330] border border-[#39ff14]/50 hover:border-[#39ff14]/80 focus-visible:border-[#39ff14] shadow-sm hover:shadow-[0_0_16px_rgba(57,255,20,0.22)] active:shadow-[0_0_18px_rgba(57,255,20,0.28)] focus-visible:shadow-[0_0_18px_rgba(57,255,20,0.28)] focus-visible:ring-[#39ff14]/35',
    icon: 'text-[#39ff14]',
    mediaButton:
      'bg-[#39ff14]/12 hover:bg-[#39ff14]/20 active:bg-[#39ff14]/25 border border-[#39ff14]/60 hover:border-[#39ff14] text-[#39ff14] hover:text-white shadow-sm hover:shadow-[0_0_14px_rgba(57,255,20,0.24)] active:shadow-[0_0_16px_rgba(57,255,20,0.3)] focus-visible:ring-[#39ff14]/40',
  },
  label: {
    key: 'label',
    avatarRing:
      'border border-orange-500/60 group-hover:border-amber-400/85 shadow-[0_0_10px_rgba(249,115,22,0.24)]',
    badge: 'bg-[#120b05] border border-orange-500/55 text-amber-200',
    pill:
      'bg-[#161922] hover:bg-[#1b1f2b] active:bg-[#1e2330] border border-orange-500/50 hover:border-orange-400/80 focus-visible:border-orange-400 shadow-sm hover:shadow-[0_0_16px_rgba(249,115,22,0.22)] active:shadow-[0_0_18px_rgba(249,115,22,0.28)] focus-visible:shadow-[0_0_18px_rgba(249,115,22,0.28)] focus-visible:ring-orange-400/35',
    icon: 'text-orange-400',
    mediaButton:
      'bg-orange-500/15 hover:bg-orange-500/24 active:bg-orange-500/30 border border-orange-500/60 hover:border-amber-400 text-amber-300 hover:text-white shadow-sm hover:shadow-[0_0_14px_rgba(249,115,22,0.24)] active:shadow-[0_0_16px_rgba(249,115,22,0.3)] focus-visible:ring-orange-400/40',
  },
  promoter: {
    key: 'promoter',
    avatarRing:
      'border border-amber-500/65 group-hover:border-yellow-400 shadow-[0_0_10px_rgba(245,158,11,0.24)]',
    badge: 'bg-[#090a0f] border border-amber-500/60 text-amber-200',
    pill:
      'bg-[#161922] hover:bg-[#1b1f2b] active:bg-[#1e2330] border border-amber-500/50 hover:border-yellow-400/80 focus-visible:border-yellow-400 shadow-sm hover:shadow-[0_0_16px_rgba(245,158,11,0.22)] active:shadow-[0_0_18px_rgba(245,158,11,0.28)] focus-visible:shadow-[0_0_18px_rgba(245,158,11,0.28)] focus-visible:ring-amber-400/35',
    icon: 'text-amber-400',
    mediaButton:
      'bg-amber-500/15 hover:bg-amber-500/24 active:bg-amber-500/30 border border-amber-500/60 hover:border-yellow-400 text-amber-300 hover:text-white shadow-sm hover:shadow-[0_0_14px_rgba(245,158,11,0.24)] active:shadow-[0_0_16px_rgba(245,158,11,0.3)] focus-visible:ring-amber-400/40',
  },
  creative: {
    key: 'creative',
    avatarRing:
      'border border-pink-500/65 group-hover:border-fuchsia-400 shadow-[0_0_10px_rgba(236,72,153,0.26)]',
    badge: 'bg-[#090a0f] border border-pink-500/60 text-pink-200',
    pill:
      'bg-[#161922] hover:bg-[#1b1f2b] active:bg-[#1e2330] border border-pink-500/50 hover:border-fuchsia-400/80 focus-visible:border-fuchsia-400 shadow-sm hover:shadow-[0_0_16px_rgba(236,72,153,0.24)] active:shadow-[0_0_18px_rgba(236,72,153,0.3)] focus-visible:shadow-[0_0_18px_rgba(236,72,153,0.3)] focus-visible:ring-pink-400/35',
    icon: 'text-pink-400',
    mediaButton:
      'bg-pink-500/15 hover:bg-pink-500/24 active:bg-pink-500/30 border border-pink-500/60 hover:border-fuchsia-400 text-pink-300 hover:text-white shadow-sm hover:shadow-[0_0_14px_rgba(236,72,153,0.26)] active:shadow-[0_0_16px_rgba(236,72,153,0.32)] focus-visible:ring-pink-400/40',
  },
  fan: {
    key: 'fan',
    avatarRing:
      'border border-cyan-500/60 group-hover:border-cyan-400 shadow-[0_0_10px_rgba(6,182,212,0.24)]',
    badge: 'bg-[#060d12] border border-cyan-500/55 text-cyan-200',
    pill:
      'bg-[#161922] hover:bg-[#1b1f2b] active:bg-[#1e2330] border border-cyan-500/50 hover:border-cyan-400/80 focus-visible:border-cyan-400 shadow-sm hover:shadow-[0_0_16px_rgba(6,182,212,0.22)] active:shadow-[0_0_18px_rgba(6,182,212,0.28)] focus-visible:shadow-[0_0_18px_rgba(6,182,212,0.28)] focus-visible:ring-cyan-400/35',
    icon: 'text-cyan-400',
    mediaButton:
      'bg-cyan-500/15 hover:bg-cyan-500/24 active:bg-cyan-500/30 border border-cyan-500/60 hover:border-cyan-400 text-cyan-300 hover:text-white shadow-sm hover:shadow-[0_0_14px_rgba(6,182,212,0.24)] active:shadow-[0_0_16px_rgba(6,182,212,0.3)] focus-visible:ring-cyan-400/40',
  },
  industry_pro: {
    key: 'industry_pro',
    avatarRing:
      'border border-purple-500/55 group-hover:border-purple-400/85 shadow-[0_0_10px_rgba(168,85,247,0.22)]',
    badge: 'bg-[#09080f] border border-purple-500/55 text-purple-200',
    pill:
      'bg-[#161922] hover:bg-[#1b1f2b] active:bg-[#1e2330] border border-purple-500/50 hover:border-purple-400/80 focus-visible:border-purple-400 shadow-sm hover:shadow-[0_0_16px_rgba(168,85,247,0.24)] active:shadow-[0_0_18px_rgba(168,85,247,0.3)] focus-visible:shadow-[0_0_18px_rgba(168,85,247,0.3)] focus-visible:ring-purple-400/35',
    icon: 'text-purple-400',
    mediaButton:
      'bg-purple-500/15 hover:bg-purple-500/24 active:bg-purple-500/30 border border-purple-500/60 hover:border-purple-400 text-purple-300 hover:text-white shadow-sm hover:shadow-[0_0_14px_rgba(168,85,247,0.26)] active:shadow-[0_0_16px_rgba(168,85,247,0.32)] focus-visible:ring-purple-400/40',
  },
};

export function resolveComposerWorkspaceAccent(
  portalRole?: string,
  activeWorkspace?: string
): ComposerWorkspaceAccent {
  const roleLower = (portalRole || '').toLowerCase().trim();
  const effective =
    roleLower && roleLower !== 'industry_pro'
      ? roleLower
      : (activeWorkspace || roleLower || 'industry_pro').toLowerCase().trim();

  if (effective === 'band') return COMPOSER_WORKSPACE_ACCENTS.band;
  if (effective === 'label') return COMPOSER_WORKSPACE_ACCENTS.label;
  if (effective === 'promoter') return COMPOSER_WORKSPACE_ACCENTS.promoter;
  if (effective === 'creative') return COMPOSER_WORKSPACE_ACCENTS.creative;
  if (effective === 'fan' || effective === 'fan_only') return COMPOSER_WORKSPACE_ACCENTS.fan;
  return COMPOSER_WORKSPACE_ACCENTS.industry_pro;
}

export interface PostComposerTriggerProps {
  avatarUrl?: string;
  personaName: string;
  postingLabel: string;
  portalRole?: string;
  activeWorkspace?: string;
  onOpenComposer: () => void;
}

export const PostComposerTrigger: React.FC<PostComposerTriggerProps> = ({
  avatarUrl,
  personaName,
  postingLabel,
  portalRole,
  activeWorkspace,
  onOpenComposer,
}) => {
  const accent = resolveComposerWorkspaceAccent(portalRole, activeWorkspace);

  return (
    <div className="max-w-2xl mx-auto px-4 pt-2 pb-1.5 sm:px-4">
      <div className="w-full flex items-center gap-2 sm:gap-2.5 select-none">
        {/* Left: Active user/entity avatar with small badge & tooltip */}
        <button
          type="button"
          onClick={onOpenComposer}
          title={`Posting as ${postingLabel}`}
          aria-label={`Posting as ${postingLabel}. Open post composer`}
          className="flex flex-col items-center shrink-0 cursor-pointer group focus:outline-none"
        >
          <div
            className={`w-9 h-9 rounded-full overflow-hidden bg-zinc-900 flex items-center justify-center transition-colors ${accent.avatarRing}`}
          >
            {avatarUrl ? (
              <img
                src={avatarUrl}
                alt={personaName}
                className="w-full h-full object-cover"
                referrerPolicy="no-referrer"
              />
            ) : (
              <span className="text-xs font-black text-zinc-300">
                {(postingLabel || personaName || 'U').charAt(0).toUpperCase()}
              </span>
            )}
          </div>
          <span
            className={`-mt-2 relative z-10 px-1.5 py-[2px] rounded-full text-[8px] font-mono font-bold leading-none max-w-[60px] truncate shadow-sm ${accent.badge}`}
          >
            {postingLabel}
          </span>
        </button>

        {/* Center: Lifted dark interactive composer pill with static workspace-accent border & interactive glow */}
        <button
          type="button"
          onClick={onOpenComposer}
          data-composer-workspace={accent.key}
          className={`flex-1 min-w-0 rounded-full px-3.5 sm:px-4 py-2.5 text-left transition-all duration-200 cursor-pointer group focus:outline-none focus-visible:ring-2 ${accent.pill}`}
        >
          <span className="flex items-center gap-1.5 min-w-0 text-[12px] sm:text-[13px] font-medium text-zinc-200 group-hover:text-white transition-colors">
            <span className="truncate">Drop an update, flyer or share</span>
            <Music
              className={`w-3.5 h-3.5 shrink-0 ${accent.icon}`}
              aria-hidden="true"
            />
          </span>
        </button>

        {/* Right: Matching photo/flyer media button */}
        <button
          type="button"
          onClick={onOpenComposer}
          aria-label="Open composer with photo or media"
          title="Add photo or media"
          className={`w-9 h-9 sm:w-10 sm:h-10 rounded-full flex items-center justify-center shrink-0 transition-all duration-200 cursor-pointer hover:scale-105 active:scale-95 focus:outline-none focus-visible:ring-2 ${accent.mediaButton}`}
        >
          <ImageIcon className="w-[17px] h-[17px] sm:w-[18px] sm:h-[18px]" />
        </button>
      </div>
    </div>
  );
};

// Alias for backward compatibility
export const CompactComposerTriggerBar = PostComposerTrigger;
export type CompactComposerTriggerBarProps = PostComposerTriggerProps;

export default PostComposerTrigger;
