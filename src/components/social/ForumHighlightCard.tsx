import React, { useState, useEffect } from 'react';
import { useSessionStore } from '../../store/useSessionStore';
import {
  MessageSquare,
  ArrowBigUp,
  ArrowBigDown,
  Flame,
  CornerDownRight,
  ExternalLink,
  Send,
  X,
  Skull,
  Share2,
  Check,
  Flag,
} from 'lucide-react';
import {
  ForumHighlightThread,
  voteForumHighlight,
  addQuickCommentToThread,
  getForumUserVotesMap,
  isUserForumThread,
} from '../../services/forumHighlightService';
import { KNOWN_USER_AVATARS } from '../../utils/bandProfileUtils';
import { BirthdayShoutoutBadge } from './BirthdayShoutoutBadge';
import { buildBirthdayHornsMessage, isMutualConnection } from '../../utils/birthdayUtils';
import { isProfileFollowedGlobally } from '../../utils/followSyncService';

export interface ForumHighlightCardProps {
  thread: ForumHighlightThread;
  userProfile?: any;
  activeBand?: any;
  portalRole?: string;
  allProfiles?: any[];
  discoverProfiles?: any[];
  currentUserName?: string;
  currentUserAvatar?: string;
  isUserPost?: boolean;
  onOpenThread: (threadId: string) => void;
  onDismiss?: (threadId: string) => void;
  onReportThread?: (thread: ForumHighlightThread, reason: string) => void;
  onTriggerNotification?: (msg: string) => void;
}

export const ForumHighlightCard: React.FC<ForumHighlightCardProps> = ({
  thread,
  userProfile,
  activeBand,
  portalRole,
  allProfiles = [],
  discoverProfiles = [],
  currentUserName = '',
  currentUserAvatar = '',
  isUserPost = false,
  onOpenThread,
  onDismiss,
  onReportThread,
  onTriggerNotification,
}) => {
  const [votes, setVotes] = useState<number>(thread.votes || 0);
  const [userVote, setUserVote] = useState<'up' | 'down' | null>(() => {
    const map = getForumUserVotesMap(userProfile?.id);
    return map[String(thread.id)] || thread.userVote || null;
  });
  const [comments, setComments] = useState(thread.comments || []);
  const [isQuickReplyOpen, setIsQuickReplyOpen] = useState(false);
  const [quickReplyText, setQuickReplyText] = useState('');
  const [isSubmittingReply, setIsSubmittingReply] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [showReportMenu, setShowReportMenu] = useState(false);

  useEffect(() => {
    setVotes(thread.votes || 0);
    setComments(thread.comments || []);
    const map = getForumUserVotesMap(userProfile?.id);
    setUserVote(map[String(thread.id)] || thread.userVote || null);
  }, [thread.id, thread.votes, thread.comments, thread.userVote, userProfile?.id]);

  // Top comment preview (first comment with text)
  const topComment = comments && comments.length > 0 ? comments[0] : null;

  const handleVote = (type: 'up' | 'down', e: React.MouseEvent) => {
    e.stopPropagation();
    const result = voteForumHighlight(thread.id, type, userProfile?.id);
    if (result) {
      setVotes(result.updatedVotes);
      setUserVote(result.newUserVote);
    }
  };

  const handleQuickReplySubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickReplyText.trim() || isSubmittingReply) return;

    const isBandWorkspace = portalRole === 'band' && Boolean(activeBand?.id);
    const replyAuthor = isBandWorkspace
      ? String(activeBand.name || 'Scene Band').trim()
      : String(userProfile?.console_handle || currentUserName || userProfile?.name || 'Scene Member').trim();
    const replyAvatar = isBandWorkspace
      ? String(activeBand.avatar_url || activeBand.logo_url || '').trim()
      : String(currentUserAvatar || userProfile?.avatar_url || userProfile?.avatar || '').trim();

    setIsSubmittingReply(true);
    const newComment = addQuickCommentToThread(
      thread.id,
      quickReplyText.trim(),
      replyAuthor,
      replyAvatar,
      userProfile?.id,
      isBandWorkspace ? String(activeBand.id) : null,
      isBandWorkspace ? 'band' : portalRole || null
    );

    if (newComment) {
      setComments((prev) => [newComment, ...prev]);
      setQuickReplyText('');
      setIsQuickReplyOpen(false);
      useSessionStore.getState().notifyOnboardingChecklistUpdated({ source: 'forum_highlight_reply' });
      onTriggerNotification?.('Reply posted to forum thread.');
    }
    setIsSubmittingReply(false);
  };

  const handleShare = (e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      const url = `${window.location.origin}${window.location.pathname}?tab=forum&thread=${encodeURIComponent(String(thread.id))}`;
      if (navigator?.clipboard?.writeText) {
        navigator.clipboard.writeText(url).catch(() => {});
      }
      onTriggerNotification?.('Forum thread link copied to clipboard.');
    } catch (_) {}
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2000);
  };

  const handleReportReason = (reason: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setShowReportMenu(false);
    if (onReportThread) {
      onReportThread(thread, reason);
    } else {
      onTriggerNotification?.(`Violation report submitted (${reason}). Our moderators will review it.`);
    }
  };

  return (
    <div
      className={`relative overflow-hidden rounded-2xl bg-[#090a0f] shadow-2xl transition-all duration-200 ${
        isUserPost
          ? 'border border-[#00ffcc]/50 hover:border-[#00ffcc]/80 shadow-[0_8px_28px_rgba(0,255,204,0.12)]'
          : 'border border-zinc-800/90 hover:border-[#A855F7]/60 shadow-black/80'
      }`}
    >
      {/* Obsidian + Neon Emerald/Violet Accent Bar */}
      <div
        className={`h-1 w-full ${
          isUserPost
            ? 'bg-gradient-to-r from-[#00ffcc]/30 via-[#00ffcc] to-[#A855F7]/70'
            : 'bg-gradient-to-r from-zinc-900 via-[#A855F7]/80 to-[#00ffcc]/50'
        }`}
      />

      <div className="p-4 sm:p-5 space-y-3.5">
        {/* Top Header: Badge, Category & Actions */}
        <div className="flex items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 flex-wrap min-w-0">
            {isUserPost ? (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-[#00ffcc]/10 border border-[#00ffcc]/40 text-[10px] font-mono font-black tracking-wider text-[#00ffcc] uppercase">
                <Skull className="w-3 h-3 text-[#00ffcc]" />
                <span>HIGHLIGHTED // YOUR THREAD</span>
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-[#A855F7]/15 border border-[#A855F7]/40 text-[10px] font-mono font-black tracking-wider text-purple-300 uppercase">
                <Flame className="w-3 h-3 text-[#A855F7]" />
                <span>PIT HIGHLIGHT</span>
              </span>
            )}

            {thread.category && (
              <span className="px-2 py-0.5 rounded-md bg-zinc-950 border border-zinc-800 text-[10px] font-mono text-zinc-300 font-semibold">
                #{thread.category}
              </span>
            )}

            {thread.genre && (
              <span className="px-2 py-0.5 rounded-md bg-zinc-950 border border-zinc-800/90 text-[10px] font-mono text-zinc-300 font-semibold">
                {thread.genre}
              </span>
            )}
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={handleShare}
              title="Copy share link"
              aria-label="Copy forum thread link"
              className="p-1.5 rounded-md text-zinc-400 hover:text-[#00ffcc] hover:bg-zinc-900 transition-colors cursor-pointer"
            >
              {copiedLink ? <Check className="w-3.5 h-3.5 text-[#00ffcc]" /> : <Share2 className="w-3.5 h-3.5" />}
            </button>

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setShowReportMenu((prev) => !prev);
              }}
              title="Report thread"
              aria-label="Report forum thread"
              className={`p-1.5 rounded-md transition-colors cursor-pointer ${
                showReportMenu ? 'text-rose-400 bg-rose-950/50' : 'text-zinc-400 hover:text-rose-400 hover:bg-zinc-900'
              }`}
            >
              <Flag className="w-3.5 h-3.5" />
            </button>

            {onDismiss && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onDismiss(thread.id);
                }}
                title="Dismiss highlight from feed"
                aria-label="Dismiss highlight"
                className="p-1.5 rounded-md text-zinc-400 hover:text-white hover:bg-zinc-900 transition-colors cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {showReportMenu && (
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-zinc-950 border border-rose-500/35 text-[11px]"
          >
            <span className="font-mono font-bold text-rose-300 uppercase">Report Reason:</span>
            <div className="flex items-center gap-1.5 flex-wrap">
              {['Spam / Bot', 'Harassment', 'Off-Topic'].map((reason) => (
                <button
                  key={reason}
                  type="button"
                  onClick={(e) => handleReportReason(reason, e)}
                  className="px-2 py-1 rounded-lg bg-rose-950/60 hover:bg-rose-900/70 border border-rose-500/40 text-rose-200 font-bold cursor-pointer transition-colors"
                >
                  {reason}
                </button>
              ))}
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setShowReportMenu(false);
                }}
                className="px-2 py-1 rounded-lg bg-zinc-900 text-zinc-400 hover:text-white cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        {/* Author Info */}
        {(() => {
          const isValidImgUrl = (url?: string) =>
            typeof url === 'string' &&
            url.length > 5 &&
            !url.includes('ui-avatars.com') &&
            !url.includes('undefined') &&
            !url.includes('null') &&
            (url.startsWith('http://') ||
              url.startsWith('https://') ||
              url.startsWith('data:') ||
              url.startsWith('/') ||
              url.startsWith('blob:'));

          const cleanAuthor = (thread.author || '').toLowerCase().replace(/[@"']/g, '').trim();
          const isUserAuthor = Boolean(
            isUserPost ||
              isUserForumThread(thread, userProfile, currentUserName, userProfile?.id, activeBand, portalRole)
          );

          let resolvedAvatar: string | undefined = undefined;
          if (isUserAuthor) {
            if (isValidImgUrl(currentUserAvatar)) {
              resolvedAvatar = currentUserAvatar;
            } else if (isValidImgUrl(thread.authorAvatar)) {
              resolvedAvatar = thread.authorAvatar;
            }
          } else {
            if (isValidImgUrl(thread.authorAvatar)) {
              resolvedAvatar = thread.authorAvatar;
            } else if (KNOWN_USER_AVATARS[cleanAuthor]) {
              resolvedAvatar = KNOWN_USER_AVATARS[cleanAuthor];
            }
          }

          const initials =
            (thread.author || 'SM')
              .replace(/@/g, '')
              .split(/[\s_]+/)
              .map((n: string) => n[0])
              .filter(Boolean)
              .join('')
              .substring(0, 2)
              .toUpperCase() || 'SM';

          const displayAuthor =
            thread.workspace_type === 'band' && thread.band_id
              ? thread.author
              : thread.author?.startsWith('@')
                ? thread.author
                : `@${thread.author || 'scene_member'}`;

          return (
            <div className="flex items-center gap-2.5">
              <div
                className={`w-7 h-7 rounded-full flex items-center justify-center font-mono font-bold text-xs shrink-0 overflow-hidden ${
                  isUserPost
                    ? 'bg-zinc-900 border border-[#00ffcc]/60 text-[#00ffcc]'
                    : 'bg-zinc-900 border border-[#A855F7]/50 text-purple-300'
                }`}
              >
                {resolvedAvatar ? (
                  <img
                    src={resolvedAvatar}
                    alt={thread.author}
                    className="w-full h-full object-cover"
                    referrerPolicy="no-referrer"
                    onError={(e) => {
                      const target = e.currentTarget as HTMLImageElement;
                      target.style.display = 'none';
                      const parent = target.parentElement;
                      if (parent && !parent.querySelector('.fallback-initials')) {
                        const span = document.createElement('span');
                        span.className = 'text-[10px] font-black text-[#00ffcc] font-mono fallback-initials';
                        span.textContent = initials;
                        parent.appendChild(span);
                      }
                    }}
                  />
                ) : (
                  <span className="text-[10px] font-black font-mono">{initials}</span>
                )}
              </div>
              <div className="flex items-center gap-1.5 text-xs font-mono flex-wrap">
                <span className={`font-bold ${isUserPost ? 'text-[#00ffcc]' : 'text-zinc-200'}`}>
                  {isUserPost ? `You (${displayAuthor})` : displayAuthor}
                </span>
                {(() => {
                  const pool = [...(allProfiles || []), ...(discoverProfiles || [])];
                  const matchedProfile = isUserAuthor
                    ? userProfile
                    : pool.find((p: any) => {
                        if (!p) return false;
                        const pName = String(p.name || p.username || '').toLowerCase().replace(/^@/, '').trim();
                        const pHandle = String(p.console_handle || p.handle || '')
                          .toLowerCase()
                          .replace(/^@/, '')
                          .trim();
                        return cleanAuthor && (pName === cleanAuthor || pHandle === cleanAuthor);
                      });
                  const authorBirthdayProfile = {
                    ...(thread as any),
                    ...(matchedProfile || {}),
                    ...(isUserAuthor && userProfile ? userProfile : {}),
                  };
                  const isMutual =
                    !isUserAuthor &&
                    Boolean(
                      isMutualConnection(authorBirthdayProfile, userProfile) ||
                        isProfileFollowedGlobally(authorBirthdayProfile)
                    );
                  return (
                    <BirthdayShoutoutBadge
                      profile={authorBirthdayProfile}
                      isOwnProfile={isUserAuthor}
                      isMutual={isMutual}
                      compact
                      onSendBirthdayHorns={() => {
                        const hornsMsg = buildBirthdayHornsMessage(thread.author || 'Friend');
                        const newComment = addQuickCommentToThread(
                          thread.id,
                          hornsMsg,
                          currentUserName || userProfile?.name || 'Scene Member',
                          currentUserAvatar,
                          userProfile?.id
                        );
                        if (newComment) {
                          setComments((prev) => [newComment, ...prev]);
                        }
                        onTriggerNotification?.(`🤘 Sent Birthday Horns to ${thread.author || 'thread'}!`);
                      }}
                    />
                  );
                })()}
                {isUserPost && (
                  <span className="px-1.5 py-0.5 rounded bg-[#00ffcc]/15 border border-[#00ffcc]/40 text-[9px] text-[#00ffcc] font-mono font-bold uppercase tracking-wider">
                    OP
                  </span>
                )}
                <span className="text-zinc-600">•</span>
                <span className="text-[11px] text-zinc-500">{thread.timeAgo || 'Active discussion'}</span>
              </div>
            </div>
          );
        })()}

        {/* Thread Title & Content */}
        <div onClick={() => onOpenThread(thread.id)} className="cursor-pointer group space-y-1.5">
          <h3 className="text-base sm:text-lg font-black text-zinc-100 group-hover:text-[#00ffcc] transition-colors leading-snug tracking-tight">
            {thread.title}
          </h3>

          <p className="text-xs sm:text-sm text-zinc-400 line-clamp-3 leading-relaxed font-sans">
            {thread.content}
          </p>
        </div>

        {/* Attached Image Preview if available */}
        {thread.image && (
          <div
            onClick={() => onOpenThread(thread.id)}
            className="cursor-pointer rounded-xl overflow-hidden border border-zinc-800/80 bg-zinc-950 relative max-h-64 sm:max-h-80 group"
          >
            <img
              src={thread.image}
              alt={thread.title}
              className="w-full h-full object-cover group-hover:scale-[1.01] transition-transform duration-300"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-transparent to-transparent opacity-0 group-hover:opacity-100 transition-opacity flex items-end p-3">
              <span className="inline-flex items-center gap-1 text-[11px] font-mono text-[#00ffcc] font-semibold bg-black/85 border border-[#00ffcc]/40 px-2.5 py-1 rounded-md backdrop-blur-sm">
                <ExternalLink className="w-3 h-3" /> View full discussion
              </span>
            </div>
          </div>
        )}

        {/* Top Reply Preview */}
        {topComment && (
          <div className="rounded-xl bg-zinc-950/90 border border-zinc-800/90 p-3 space-y-1 text-xs">
            <div className="flex items-center gap-1.5 text-zinc-500 font-mono text-[10px] uppercase font-bold tracking-wider">
              <CornerDownRight className="w-3 h-3 text-[#00ffcc]" />
              <span>Top Pit Reply</span>
              <span className="text-zinc-600">•</span>
              <span className="text-zinc-400 normal-case font-medium">
                {topComment.author?.startsWith('@') ? topComment.author : `@${topComment.author}`}
              </span>
            </div>
            <p className="text-zinc-300 italic text-xs leading-relaxed line-clamp-2 pl-4 border-l-2 border-[#00ffcc]/50">
              "{topComment.text}"
            </p>
          </div>
        )}

        {/* Footer Actions: Votes, Comments & Join Discussion */}
        <div className="pt-1 flex items-center justify-between gap-2 flex-wrap border-t border-zinc-800/70">
          {/* Vote Controls */}
          <div className="flex items-center bg-zinc-950 border border-zinc-800 rounded-xl p-0.5">
            <button
              type="button"
              onClick={(e) => handleVote('up', e)}
              className={`p-1.5 rounded-lg flex items-center gap-1 text-xs font-mono font-bold transition-all cursor-pointer ${
                userVote === 'up'
                  ? 'bg-[#00ffcc]/15 text-[#00ffcc] border border-[#00ffcc]/45'
                  : 'text-zinc-400 hover:text-[#00ffcc] hover:bg-zinc-900'
              }`}
              title="Upvote thread"
            >
              <ArrowBigUp className={`w-4 h-4 ${userVote === 'up' ? 'fill-current' : ''}`} />
              <span>{votes}</span>
            </button>

            <div className="w-[1px] h-3 bg-zinc-800 mx-0.5" />

            <button
              type="button"
              onClick={(e) => handleVote('down', e)}
              className={`p-1.5 rounded-lg text-xs transition-all cursor-pointer ${
                userVote === 'down'
                  ? 'bg-[#A855F7]/20 text-purple-300 border border-[#A855F7]/50'
                  : 'text-zinc-500 hover:text-purple-300 hover:bg-zinc-900'
              }`}
              title="Downvote thread"
            >
              <ArrowBigDown className={`w-4 h-4 ${userVote === 'down' ? 'fill-current' : ''}`} />
            </button>
          </div>

          <div className="flex items-center gap-2">
            {/* Quick Comment Toggle */}
            <button
              type="button"
              onClick={() => setIsQuickReplyOpen(!isQuickReplyOpen)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-mono transition-colors cursor-pointer ${
                isQuickReplyOpen
                  ? 'bg-[#00ffcc]/15 text-[#00ffcc] border border-[#00ffcc]/45'
                  : 'bg-zinc-950 hover:bg-zinc-900 text-zinc-400 hover:text-zinc-200 border border-zinc-800'
              }`}
            >
              <MessageSquare className="w-3.5 h-3.5" />
              <span>{comments.length}</span>
              <span className="hidden sm:inline">replies</span>
            </button>

            {/* Direct Jump to Discussion */}
            <button
              type="button"
              onClick={() => onOpenThread(thread.id)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-mono font-bold shadow-sm transition-all cursor-pointer ${
                isUserPost
                  ? 'bg-[#00ffcc]/15 hover:bg-[#00ffcc]/25 text-[#00ffcc] border border-[#00ffcc]/50'
                  : 'bg-zinc-950 hover:bg-[#A855F7]/20 text-purple-300 hover:text-purple-200 border border-[#A855F7]/50'
              }`}
            >
              <span>{isUserPost ? 'Open Your Thread' : 'Enter Pit Thread'}</span>
              <ExternalLink className="w-3 h-3" />
            </button>
          </div>
        </div>

        {/* Inline Quick Reply Drawer */}
        {isQuickReplyOpen && (
          <form onSubmit={handleQuickReplySubmit} className="pt-2 flex items-center gap-2 animate-in fade-in duration-150">
            <input
              type="text"
              placeholder={`Reply to ${thread.author || 'thread'}...`}
              value={quickReplyText}
              onChange={(e) => setQuickReplyText(e.target.value)}
              autoFocus
              className="flex-1 min-w-0 bg-zinc-950 text-xs text-white placeholder:text-zinc-600 border border-zinc-800 rounded-xl px-3 py-2 font-mono focus:outline-none focus:border-[#00ffcc]/70 transition-colors"
            />
            <button
              type="submit"
              disabled={!quickReplyText.trim() || isSubmittingReply}
              className="px-3 py-2 bg-[#00ffcc] hover:bg-[#00ffcc]/90 disabled:opacity-40 disabled:cursor-not-allowed text-[#090a0f] font-black text-xs font-mono rounded-xl flex items-center gap-1 transition-colors shrink-0 cursor-pointer"
            >
              <Send className="w-3.5 h-3.5" />
              <span>Reply</span>
            </button>
          </form>
        )}
      </div>
    </div>
  );
};

export default ForumHighlightCard;
