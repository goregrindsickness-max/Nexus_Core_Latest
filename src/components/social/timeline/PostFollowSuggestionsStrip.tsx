import React from 'react';
import { motion } from 'motion/react';
import { Check, Sparkles, UserPlus, X } from 'lucide-react';
import {
  DiscoverySuggestionEntity,
  getEntityAccentMeta,
  getPrimaryGenreTag,
  normalizeEntityType,
} from '../../../utils/discoverySuggestions';
import { createMonogramPlaceholderSvg } from '../../../utils/imageFallbacks';

export interface PostFollowSuggestionsStripProps {
  followedEntity: DiscoverySuggestionEntity;
  suggestions: DiscoverySuggestionEntity[];
  isEntityFollowed: (entity: DiscoverySuggestionEntity) => boolean;
  onToggleFollow: (entity: DiscoverySuggestionEntity) => void;
  onOpenProfile?: (entity: DiscoverySuggestionEntity) => void;
  onDismiss: () => void;
  workspaceAccentHex?: string;
}

const resolveStripAvatar = (entity: DiscoverySuggestionEntity): string => {
  const candidates = [entity.logo_url, entity.avatar_url, entity.avatar, entity.image];
  for (const cand of candidates) {
    if (
      typeof cand === 'string' &&
      cand.trim() &&
      !cand.includes('undefined') &&
      !cand.includes('null') &&
      !cand.includes('ui-avatars.com')
    ) {
      return cand.trim();
    }
  }
  const type = normalizeEntityType(entity);
  return createMonogramPlaceholderSvg(
    entity.name || 'Nexus',
    type === 'band' ? 'band' : type === 'venue' || type === 'promoter' ? 'venue' : 'user'
  );
};

export const PostFollowSuggestionsStrip: React.FC<PostFollowSuggestionsStripProps> = ({
  followedEntity,
  suggestions,
  isEntityFollowed,
  onToggleFollow,
  onOpenProfile,
  onDismiss,
  workspaceAccentHex = '#a855f7',
}) => {
  if (!followedEntity || !Array.isArray(suggestions) || suggestions.length === 0) {
    return null;
  }

  return (
    <motion.div
      data-testid="post-follow-suggestions-strip"
      initial={{ opacity: 0, y: -6 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -6 }}
      transition={{ duration: 0.18, ease: 'easeOut' }}
      className="mt-3 rounded-xl bg-[#0d1017] border p-3 sm:p-3.5 shadow-[0_8px_24px_rgba(0,0,0,0.45)] relative overflow-hidden"
      style={{ borderColor: `${workspaceAccentHex}45` }}
    >
      {/* Subtle top accent line */}
      <div
        className="absolute inset-x-0 top-0 h-[1px] pointer-events-none"
        style={{
          background: `linear-gradient(90deg, transparent, ${workspaceAccentHex}80, transparent)`,
        }}
      />

      {/* Strip Header */}
      <div className="flex items-center justify-between gap-2 mb-2.5">
        <div className="flex items-center gap-2 min-w-0">
          <span
            className="w-6 h-6 rounded-lg flex items-center justify-center border shrink-0 bg-zinc-950/90"
            style={{
              borderColor: `${workspaceAccentHex}55`,
              color: workspaceAccentHex,
            }}
          >
            <Sparkles className="w-3.5 h-3.5" />
          </span>
          <div className="min-w-0 flex items-baseline gap-1.5 flex-wrap">
            <span className="text-xs font-bold text-zinc-100 tracking-tight">
              Also check out
            </span>
            <span className="text-[11px] text-zinc-400 truncate">
              related to <span className="text-zinc-200 font-medium">{followedEntity.name}</span>
            </span>
          </div>
        </div>

        <button
          type="button"
          data-testid="dismiss-post-follow-suggestions"
          onClick={(e) => {
            e.stopPropagation();
            onDismiss();
          }}
          aria-label="Dismiss Also check out suggestions"
          title="Dismiss"
          className="w-6 h-6 rounded-md bg-zinc-900/80 hover:bg-zinc-800 border border-zinc-800 text-zinc-400 hover:text-zinc-100 flex items-center justify-center transition-colors cursor-pointer shrink-0"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Compact Related Account Cards (up to 4) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
        {suggestions.slice(0, 4).map((item, idx) => {
          const accent = getEntityAccentMeta(item);
          const followed = isEntityFollowed(item);
          const genreTag = getPrimaryGenreTag(item);
          const avatarSrc = resolveStripAvatar(item);
          const fallbackSvg = createMonogramPlaceholderSvg(
            item.name || 'Nexus',
            accent.type === 'band'
              ? 'band'
              : accent.type === 'venue' || accent.type === 'promoter'
              ? 'venue'
              : 'user'
          );

          return (
            <div
              key={`also-check-${item.id || item.raw_id || idx}`}
              data-testid={`related-suggestion-card-${item.id || idx}`}
              className="flex items-center justify-between gap-2.5 p-2.5 rounded-xl bg-[#141720] hover:bg-[#181c27] border border-zinc-800/90 hover:border-zinc-700/80 transition-colors min-w-0"
            >
              <button
                type="button"
                onClick={() => onOpenProfile?.(item)}
                className="flex items-center gap-2.5 min-w-0 flex-1 text-left cursor-pointer group"
              >
                <img
                  src={avatarSrc}
                  alt={item.name}
                  loading="lazy"
                  decoding="async"
                  onError={(e) => {
                    e.currentTarget.src = fallbackSvg;
                  }}
                  className="w-9 h-9 rounded-lg object-cover bg-zinc-950 border border-zinc-800 shrink-0"
                />
                <div className="min-w-0 flex-1">
                  <div
                    className="text-xs font-bold text-zinc-100 group-hover:underline truncate leading-tight"
                    title={item.name}
                  >
                    {item.name}
                  </div>
                  <div className="flex items-center gap-1 mt-1 min-w-0">
                    <span
                      className={`text-[9.5px] font-semibold px-1.5 py-0.5 rounded border shrink-0 leading-none ${accent.badgeClass}`}
                    >
                      {accent.label}
                    </span>
                    {genreTag && (
                      <span
                        className="text-[10px] text-zinc-400 truncate leading-none"
                        title={genreTag}
                      >
                        {genreTag}
                      </span>
                    )}
                  </div>
                </div>
              </button>

              <button
                type="button"
                data-testid={`related-follow-btn-${item.id || idx}`}
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleFollow(item);
                }}
                className={`h-7 px-2.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 transition-all cursor-pointer shrink-0 active:scale-95 ${
                  followed
                    ? 'bg-zinc-800/90 text-emerald-400 border border-emerald-500/35 hover:bg-zinc-800'
                    : 'bg-zinc-900 hover:bg-zinc-800 text-zinc-100 border border-zinc-700/90 hover:border-zinc-500'
                }`}
              >
                {followed ? (
                  <>
                    <Check className="w-3 h-3 stroke-[2.5]" />
                    <span>Following</span>
                  </>
                ) : (
                  <>
                    <UserPlus className="w-3 h-3 stroke-[2.25]" />
                    <span>Follow</span>
                  </>
                )}
              </button>
            </div>
          );
        })}
      </div>
    </motion.div>
  );
};

export default PostFollowSuggestionsStrip;
