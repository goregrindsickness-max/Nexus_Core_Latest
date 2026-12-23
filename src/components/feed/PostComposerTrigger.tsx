import React from 'react';
import { Image as ImageIcon, Music } from 'lucide-react';

// Reversible A/B test flag: set to false to immediately restore the inline composer card
export const ENABLE_COMPACT_COMPOSER_STRIP_AB_TEST = true;

export interface PostComposerTriggerProps {
  avatarUrl?: string;
  personaName: string;
  postingLabel: string;
  portalRole?: string;
  onOpenComposer: () => void;
}

export const PostComposerTrigger: React.FC<PostComposerTriggerProps> = ({
  avatarUrl,
  personaName,
  postingLabel,
  portalRole,
  onOpenComposer,
}) => {
  const normalizedRole = (portalRole || '').toLowerCase();
  const isLabel = normalizedRole === 'label';
  const isBand = normalizedRole === 'band';
  const isPromoter = normalizedRole === 'promoter';
  const isCreative = normalizedRole === 'creative';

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
          <div className={`w-9 h-9 rounded-full overflow-hidden bg-zinc-900 flex items-center justify-center transition-colors ${
            isLabel
              ? 'border border-orange-500/60 group-hover:border-amber-400/85 shadow-[0_0_12px_rgba(249,115,22,0.28)]'
              : isPromoter
              ? 'border border-amber-500/65 group-hover:border-yellow-400 shadow-[0_0_12px_rgba(245,158,11,0.3)]'
              : isBand
              ? 'border-2 border-[#39ff14] group-hover:border-[#39ff14] shadow-[0_0_12px_rgba(57,255,20,0.6)]'
              : isCreative
              ? 'border border-pink-500/65 group-hover:border-fuchsia-400 shadow-[0_0_12px_rgba(236,72,153,0.35)]'
              : 'border border-purple-500/45 group-hover:border-teal-400/70 shadow-[0_0_10px_rgba(168,85,247,0.2)]'
          }`}>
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
          <span className={`-mt-2 relative z-10 px-1.5 py-[2px] rounded-full text-[8px] font-mono font-bold leading-none max-w-[60px] truncate shadow-sm ${
            isLabel
              ? 'bg-[#120b05] border border-orange-500/55 text-amber-200'
              : isPromoter
              ? 'bg-[#090a0f] border border-amber-500/60 text-amber-200'
              : isBand
              ? 'bg-[#050d06] border border-[#39ff14]/70 text-[#39ff14]'
              : isCreative
              ? 'bg-[#090a0f] border border-pink-500/60 text-pink-200'
              : 'bg-[#09080f] border border-purple-500/50 text-purple-200'
          }`}>
            {postingLabel}
          </span>
        </button>

        {/* Center: Recessed dark rounded pill input affordance with role-matching glow */}
        <button
          type="button"
          onClick={onOpenComposer}
          className={`flex-1 min-w-0 rounded-full px-3.5 sm:px-4 py-2.5 text-left transition-all cursor-pointer group focus:outline-none focus:ring-2 ${
            isLabel
              ? 'bg-zinc-900/90 border border-orange-500/50 hover:border-amber-400 hover:bg-zinc-900 shadow-[0_0_14px_rgba(249,115,22,0.24),0_0_10px_rgba(245,158,11,0.16)] focus:ring-orange-400/40'
              : isPromoter
              ? 'bg-zinc-900/90 border border-amber-500/50 hover:border-yellow-400 hover:bg-zinc-900 shadow-[0_0_14px_rgba(245,158,11,0.22),0_0_8px_rgba(234,179,8,0.14)] focus:ring-amber-400/40'
              : isBand
              ? 'bg-zinc-900/90 border border-[#39ff14]/60 hover:border-[#39ff14] hover:bg-zinc-900 shadow-[0_0_14px_rgba(57,255,20,0.24),0_0_10px_rgba(16,185,129,0.16)] focus:ring-[#39ff14]/40'
              : isCreative
              ? 'bg-[#090a0f]/95 border border-pink-500/55 hover:border-fuchsia-400 hover:bg-zinc-900 shadow-[0_0_14px_rgba(236,72,153,0.26),0_0_10px_rgba(217,70,239,0.18)] focus:ring-pink-400/45'
              : 'bg-zinc-900/90 border border-teal-400/50 hover:border-teal-300 hover:bg-zinc-900 shadow-[0_0_14px_rgba(20,184,166,0.26),0_0_10px_rgba(168,85,247,0.22)] focus:ring-teal-400/40'
          }`}
        >
          <span className="flex items-center gap-1.5 min-w-0 text-[11.5px] sm:text-[13px] text-zinc-300 group-hover:text-white transition-colors">
            <span className="truncate">Drop an update, flyer or share</span>
            <Music className={`w-3.5 h-3.5 shrink-0 ${isLabel || isPromoter ? 'text-amber-400' : isBand ? 'text-[#39ff14]' : isCreative ? 'text-pink-400' : 'text-teal-300'}`} aria-hidden="true" />
          </span>
        </button>

        {/* Right: Photo/Media icon button */}
        <button
          type="button"
          onClick={onOpenComposer}
          aria-label="Open composer with photo or media"
          title="Add photo or media"
          className={`w-9 h-9 sm:w-10 sm:h-10 rounded-full flex items-center justify-center shrink-0 transition-all cursor-pointer hover:scale-105 active:scale-95 focus:outline-none focus:ring-2 ${
            isLabel
              ? 'bg-gradient-to-br from-orange-600/30 via-amber-500/20 to-orange-500/30 border border-orange-500/55 hover:border-amber-400 text-amber-300 hover:text-white shadow-[0_0_14px_rgba(249,115,22,0.26),0_0_10px_rgba(245,158,11,0.18)] focus:ring-orange-400/40'
              : isPromoter
              ? 'bg-gradient-to-br from-amber-500/25 via-yellow-500/15 to-amber-600/25 border border-amber-500/60 hover:border-yellow-400 text-amber-300 hover:text-white shadow-[0_0_14px_rgba(245,158,11,0.26),0_0_10px_rgba(234,179,8,0.18)] focus:ring-amber-400/40'
              : isBand
              ? 'bg-gradient-to-br from-[#39ff14]/25 via-emerald-500/15 to-[#39ff14]/20 border border-[#39ff14]/60 hover:border-[#39ff14] text-[#39ff14] hover:text-white shadow-[0_0_14px_rgba(57,255,20,0.26),0_0_10px_rgba(16,185,129,0.18)] focus:ring-[#39ff14]/40'
              : isCreative
              ? 'bg-gradient-to-br from-pink-600/35 via-fuchsia-500/25 to-pink-500/30 border border-pink-500/60 hover:border-fuchsia-400 text-pink-300 hover:text-white shadow-[0_0_14px_rgba(236,72,153,0.28),0_0_10px_rgba(217,70,239,0.2)] focus:ring-pink-400/45'
              : 'bg-gradient-to-br from-purple-600/30 via-fuchsia-500/20 to-teal-500/30 border border-teal-400/50 hover:border-teal-300 text-teal-300 hover:text-white shadow-[0_0_14px_rgba(20,184,166,0.26),0_0_10px_rgba(168,85,247,0.22)] focus:ring-teal-400/40'
          }`}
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
