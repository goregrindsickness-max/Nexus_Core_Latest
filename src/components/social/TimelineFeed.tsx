import React, { useState, useEffect, useRef } from 'react';
import { ShoppingBag, Loader2 } from 'lucide-react';
import { StripeCheckoutModal } from './StripeCheckoutModal';
import { requestPauseSceneRadio } from './utils/mediaPlaybackCoordinator';
import { tapeAudioEngine } from './utils/tapeAudioEngine';
import { isAudioUrl } from '../../utils/socialFeedUtils';
import { isBrokenOrDeletedPost } from './utils/feedCacheUtils';
import {
  FeedComment,
  SongEmbedData,
  AlbumEmbedTrack,
  AlbumEmbedData,
  PollOption,
  PollEmbedData,
  TapeEmbedData,
  TourEmbedData,
  FeedPost,
  TimelineFeedProps,
  REACTION_PALETTE,
  ANALEPSY_QUIESCENCE_TRACKS,
  renderPostMessage,
  HeaderMarqueeText,
  MerchCountdownTimer,
  formatFullSizeName,
  MarqueeText,
  RealAudioWaveform,
  PostCard,
  BoostPostModal,
  FullAlbumModal,
  SharePostModal,
  TicketPurchaseModal,
  FeedMediaLightboxModal,
  MerchLightboxModal,
  DiscoveryZone,
  PeopleYouMayKnow,
} from './timeline';
import { FeedPostCard } from '../feed/FeedPostCard';
import { InlineReactionsModal } from './modals/InlineReactionsModal';
import { ForumHighlightCard } from './ForumHighlightCard';
import {
  getCuratedForumHighlights,
  syncForumHighlightsFromSupabase,
  isUserForumThread,
  ForumHighlightThread,
} from '../../services/forumHighlightService';

export type {
  FeedComment,
  SongEmbedData,
  AlbumEmbedTrack,
  AlbumEmbedData,
  PollOption,
  PollEmbedData,
  TapeEmbedData,
  TourEmbedData,
  FeedPost,
  TimelineFeedProps,
};

export {
  REACTION_PALETTE,
  ANALEPSY_QUIESCENCE_TRACKS,
  renderPostMessage,
  HeaderMarqueeText,
  MerchCountdownTimer,
  formatFullSizeName,
  MarqueeText,
  RealAudioWaveform,
};

export const TimelineFeed: React.FC<TimelineFeedProps> = ({
  posts,
  currentUserId,
  currentUserName,
  userProfile,
  activeBand,
  portalRole,
  onToggleLike,
  onEmojiReact,
  onAddComment,
  onTogglePin,
  onEditPost,
  onDeletePost,
  onOpenProfile,
  onPlaySong,
  onAddToCart,
  onShareToTimeline,
  onVotePoll,
  onOpenTicketModal,
  onOpenMerchModal,
  onTriggerNotification,
  discoverProfiles = [],
  allProfiles = [],
  bands = [],
  onFollowProfile,
  onNavigateToForum,
  onReportThread,
  onReportPost,
  onHidePost,
  onMuteAuthor,
  bookmarkedPostIds,
  onToggleBookmark,
  loadMoreFeedPosts,
  hasMoreFeed = false,
  isLoadingMoreFeed = false,
  highlightedPostId = null,
}) => {
  const userScopeKey = String(currentUserId || userProfile?.id || 'guest').trim() || 'guest';
  const loadMoreSentinelRef = useRef<HTMLDivElement | null>(null);
  const [commentDrafts, setCommentDrafts] = useState<Record<string, string>>({});
  const [expandedComments, setExpandedComments] = useState<Record<string, boolean>>({});
  const [expandedTourDates, setExpandedTourDates] = useState<Record<string, boolean>>({});
  const [viewingReactionsPost, setViewingReactionsPost] = useState<any | null>(null);

  // Curated Forum Highlights in Feed (user's post + max 2 Brutal Death Metal highlights)
  const [forumHighlights, setForumHighlights] = useState<ForumHighlightThread[]>(() =>
    getCuratedForumHighlights(3, userProfile, currentUserName, currentUserId, activeBand, portalRole)
  );
  const [dismissedHighlightIds, setDismissedHighlightIds] = useState<Set<string>>(() => new Set());

  const forumContextRef = useRef({ userProfile, currentUserName, currentUserId, activeBand, portalRole });
  forumContextRef.current = { userProfile, currentUserName, currentUserId, activeBand, portalRole };

  const syncForumHighlightsState = React.useCallback(() => {
    const ctx = forumContextRef.current;
    const next = getCuratedForumHighlights(
      3,
      ctx.userProfile,
      ctx.currentUserName,
      ctx.currentUserId,
      ctx.activeBand,
      ctx.portalRole
    );
    setForumHighlights((prev) => {
      if (prev.length === next.length) {
        const same = prev.every(
          (item, idx) =>
            item.id === next[idx]?.id &&
            item.votes === next[idx]?.votes &&
            (item.comments?.length || 0) === (next[idx]?.comments?.length || 0) &&
            item.userVote === next[idx]?.userVote
        );
        if (same) return prev;
      }
      return next;
    });
  }, []);

  const forumUserIdKey = String(userProfile?.id || currentUserId || '');
  const forumUserNameKey = String(userProfile?.name || userProfile?.full_name || currentUserName || '');
  const forumBandIdKey = String(activeBand?.id || '');
  const forumBandNameKey = String(activeBand?.name || '');

  useEffect(() => {
    let active = true;
    syncForumHighlightsState();

    syncForumHighlightsFromSupabase(forumUserIdKey).then(() => {
      if (active) syncForumHighlightsState();
    });

    const handleForumCacheUpdated = () => {
      if (active) syncForumHighlightsState();
    };
    window.addEventListener('nexus_forum_cache_updated' as any, handleForumCacheUpdated);
    return () => {
      active = false;
      window.removeEventListener('nexus_forum_cache_updated' as any, handleForumCacheUpdated);
    };
  }, [forumUserIdKey, forumUserNameKey, forumBandIdKey, forumBandNameKey, portalRole, syncForumHighlightsState]);
  
  // Ticket purchase modal state
  const [selectedTicketShow, setSelectedTicketShow] = useState<{ post: FeedPost; date: any } | null>(null);
  const [lightbox, setLightbox] = useState<{ images: string[]; index: number } | null>(null);

  // Tape & Song playback state powered by unified tapeAudioEngine
  const [playingTapeId, setPlayingTapeId] = useState<string | null>(() => {
    const st = tapeAudioEngine.getState();
    return st.isPlaying && st.playingTapeId && !st.playingTapeId.startsWith('song:') ? st.playingTapeId : null;
  });
  const [tapeProgress, setTapeProgress] = useState<Record<string, number>>({});
  const [playingSongId, setPlayingSongId] = useState<string | null>(() => {
    const st = tapeAudioEngine.getState();
    return st.isPlaying && st.playingTapeId?.startsWith('song:') ? st.playingTapeId.slice(5) : null;
  });
  const [songProgress, setSongProgress] = useState<Record<string, number>>({});
  const [songVolumeMuted, setSongVolumeMuted] = useState<Record<string, boolean>>({});
  const [songPlaybackSpeed, setSongPlaybackSpeed] = useState<Record<string, number>>({});

  useEffect(() => {
    const unsubscribe = tapeAudioEngine.subscribe((state) => {
      const rawId = state.playingTapeId;
      if (rawId && rawId.startsWith('song:')) {
        const songPostId = rawId.slice(5);
        setPlayingTapeId(null);
        setPlayingSongId(state.isPlaying ? songPostId : null);
        setSongProgress((prev) => ({
          ...prev,
          [songPostId]: state.progress,
        }));
      } else {
        setPlayingSongId(null);
        setPlayingTapeId(state.isPlaying ? rawId : null);
        if (rawId) {
          setTapeProgress((prev) => ({
            ...prev,
            [rawId]: state.progress,
          }));
        }
      }
    });
    return unsubscribe;
  }, []);
  
  // Inline post edit state
  const [editingPostId, setEditingPostId] = useState<string | null>(null);
  const [editingText, setEditingText] = useState<string>('');
  const [editingImages, setEditingImages] = useState<string[]>([]);

  // Poll votes local tracking (hydrated from server pollData + scoped per user)
  const [pollVotes, setPollVotes] = useState<Record<string, { optionId: string; totalVotes: number; options: PollOption[] }>>({});

  useEffect(() => {
    setPollVotes((prev) => {
      const next: Record<string, { optionId: string; totalVotes: number; options: PollOption[] }> = {};
      for (const p of posts) {
        const pd = p.pollData;
        if (!pd || !Array.isArray(pd.options)) continue;
        let votedId = pd.userVotedOptionId;
        if (!votedId && typeof pd.userVotedOptionIndex === 'number' && pd.options[pd.userVotedOptionIndex]) {
          votedId = pd.options[pd.userVotedOptionIndex].id;
        }
        if (votedId) {
          next[p.id] = {
            optionId: votedId,
            totalVotes: pd.totalVotes || pd.options.reduce((sum, opt) => sum + (opt.votes || 0), 0),
            options: pd.options,
          };
        } else if (prev[p.id]) {
          next[p.id] = prev[p.id];
        }
      }
      const prevKeys = Object.keys(prev);
      const nextKeys = Object.keys(next);
      if (
        prevKeys.length === nextKeys.length &&
        nextKeys.every(
          (k) =>
            prev[k] &&
            prev[k].optionId === next[k].optionId &&
            prev[k].totalVotes === next[k].totalVotes &&
            prev[k].options === next[k].options
        )
      ) {
        return prev;
      }
      return next;
    });
  }, [posts]);

  useEffect(() => {
    setPollVotes((prev) => (Object.keys(prev).length === 0 ? prev : {}));
  }, [userScopeKey]);

  // Share feedback toast and modal
  const [shareToastPostId, setShareToastPostId] = useState<string | null>(null);
  const [activeSharePost, setActiveSharePost] = useState<FeedPost | null>(null);
  const [openPostMenuId, setOpenPostMenuId] = useState<string | null>(null);
  const [activeBoostPostId, setActiveBoostPostId] = useState<string | null>(null);
  const [boostedPosts, setBoostedPosts] = useState<Record<string, { isBoosted: boolean; boostGlowColor: 'blue' | 'purple'; boostType: string; boostedAt: string }>>({});
  const [monthlyBoostUsed, setMonthlyBoostUsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(`metal_monthly_boost_used_${userScopeKey}`) === 'true';
    } catch (e) {
      return false;
    }
  });

  useEffect(() => {
    try {
      setMonthlyBoostUsed(localStorage.getItem(`metal_monthly_boost_used_${userScopeKey}`) === 'true');
    } catch {
      setMonthlyBoostUsed(false);
    }
  }, [userScopeKey]);

  // Active album modal state
  const [activeAlbumModal, setActiveAlbumModal] = useState<AlbumEmbedData | null>(null);

  // DIY Event RSVP persistent tracking (scoped per user)
  const [rsvpedEvents, setRsvpedEvents] = useState<Record<string, boolean>>(() => {
    try {
      const raw = localStorage.getItem(`nexus_rsvped_events_v1_${userScopeKey}`);
      const parsed = raw ? JSON.parse(raw) : [];
      if (Array.isArray(parsed)) {
        return parsed.reduce((acc: Record<string, boolean>, id: any) => {
          acc[String(id)] = true;
          return acc;
        }, {});
      }
    } catch {}
    return {};
  });

  useEffect(() => {
    try {
      const raw = localStorage.getItem(`nexus_rsvped_events_v1_${userScopeKey}`);
      const parsed = raw ? JSON.parse(raw) : [];
      if (Array.isArray(parsed)) {
        setRsvpedEvents(
          parsed.reduce((acc: Record<string, boolean>, id: any) => {
            acc[String(id)] = true;
            return acc;
          }, {})
        );
      } else {
        setRsvpedEvents({});
      }
    } catch {
      setRsvpedEvents({});
    }
  }, [userScopeKey]);

  useEffect(() => {
    if (!hasMoreFeed || isLoadingMoreFeed || !loadMoreFeedPosts) return;
    const node = loadMoreSentinelRef.current;
    if (!node || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          loadMoreFeedPosts();
        }
      },
      { rootMargin: '260px 0px' }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [hasMoreFeed, isLoadingMoreFeed, loadMoreFeedPosts]);

  const [rsvpCounts, setRsvpCounts] = useState<Record<string, number>>({});

  const handleToggleRsvp = (postId: string) => {
    setRsvpedEvents((prev) => {
      const isCurrentlyRsvped = !!prev[postId];
      const nextRsvped = !isCurrentlyRsvped;
      const updated = {
        ...prev,
        [postId]: nextRsvped,
      };

      try {
        const ids = Object.keys(updated).filter((k) => updated[k]);
        localStorage.setItem(`nexus_rsvped_events_v1_${userScopeKey}`, JSON.stringify(ids));
        window.dispatchEvent(new CustomEvent('nexus_rsvp_updated', { detail: ids }));
      } catch {}

      setRsvpCounts((prevCounts) => {
        const targetPost = posts.find((p) => p.id === postId);
        const baseCount = prevCounts[postId] ?? targetPost?.eventData?.rsvpCount ?? 42;
        return {
          ...prevCounts,
          [postId]: nextRsvped ? baseCount + 1 : Math.max(0, baseCount - 1),
        };
      });

      if (onTriggerNotification) {
        onTriggerNotification(
          nextRsvped ? "🔥 RSVP Confirmed! You're on the list for this show." : "RSVP cancelled."
        );
      }

      return updated;
    });
  };

  // Added to cart feedback
  const [cartNotice, setCartNotice] = useState<string | null>(null);

  // Marketplace & VIP Exclusive States
  const [unlockedVipPosts, setUnlockedVipPosts] = useState<Record<string, boolean>>({});
  const [activeNegotiationPostId, setActiveNegotiationPostId] = useState<string | null>(null);
  const [offerValues, setOfferValues] = useState<Record<string, string>>({});
  const [offerStatusMap, setOfferStatusMap] = useState<Record<string, { status: 'submitted' | 'counter' | 'accepted'; amount: number; counterAmount?: number; message: string }>>({});
  const [selectedSizesMap, setSelectedSizesMap] = useState<Record<string, string>>({});
  const [checkoutModal, setCheckoutModal] = useState<{ post: FeedPost; size: string; price: number; isNegotiated?: boolean } | null>(null);

  // Merch Lightbox Zoom & Gallery State
  const [activeMerchLightbox, setActiveMerchLightbox] = useState<{
    post: FeedPost;
    images: string[];
    activeIndex: number;
  } | null>(null);

  const openMerchLightbox = (post: FeedPost, initialIndex = 0) => {
    if (!post.merchData) return;
    const primary = post.merchData.thumbnail;
    const merchImages = post.merchData.images && post.merchData.images.length > 0
      ? post.merchData.images
      : (post.images && post.images.length > 0 ? post.images : [primary]);
    const uniqueImages = Array.from(new Set(merchImages.filter(Boolean))).slice(0, 3);
    const imagesToUse = uniqueImages.length > 0 ? uniqueImages : [primary];
    setActiveMerchLightbox({
      post,
      images: imagesToUse,
      activeIndex: Math.min(initialIndex, Math.max(0, imagesToUse.length - 1))
    });
  };

  // Active Reaction Picker popover post ID
  const [reactionMenuPostId, setReactionMenuPostId] = useState<string | null>(null);
  
  // Hype Fire Animation State
  const [hypeAnimations, setHypeAnimations] = useState<Record<string, boolean>>({});

  // Replying to comment parent state per post
  const [replyingToCommentId, setReplyingToCommentId] = useState<Record<string, { commentId: string; username: string } | null>>({});

  const triggerEmojiReact = (postId: string, type: string) => {
    if (type === 'hype' || type === 'flame') {
      setHypeAnimations(prev => ({ ...prev, [postId]: true }));
      setTimeout(() => setHypeAnimations(prev => ({ ...prev, [postId]: false })), 600);
    }
    onEmojiReact(postId, type);
  };

  const openAlbumModalForSong = (song: SongEmbedData) => {
    const isAnalepsyQuiescence = 
      (song.band && song.band.toLowerCase().includes('analepsy')) ||
      (song.album && song.album.toLowerCase().includes('quiescence'));

    const resolvedTracks =
      Array.isArray(song.tracks) && song.tracks.length > 0
        ? song.tracks.map((tr) => ({
            title: tr.title,
            duration: tr.duration || '3:30',
          }))
        : isAnalepsyQuiescence
          ? ANALEPSY_QUIESCENCE_TRACKS
          : [{ title: song.title, duration: song.duration || '3:45' }];

    setActiveAlbumModal({
      band: song.band || 'Independent Artist',
      albumName: song.album || 'Release',
      releaseYear: song.releaseYear || '2026',
      coverUrl: song.coverArt || 'https://cyjnpuneruonskfzpmqo.supabase.co/storage/v1/object/public/public-assets/Analepsy%20-%20Quinscence.jpg',
      tracks: resolvedTracks,
      purchaseLinks: [
        { format: 'Digital', price: '$9.99' },
        { format: 'CD', price: '$14.99' },
        { format: 'Vinyl', price: '$24.99' }
      ]
    });
  };

  const openAlbumModalForAlbum = (album: AlbumEmbedData) => {
    const isAnalepsyQuiescence = 
      (album.band && album.band.toLowerCase().includes('analepsy')) ||
      (album.albumName && album.albumName.toLowerCase().includes('quiescence'));

    setActiveAlbumModal({
      ...album,
      tracks: (album.tracks && album.tracks.length > 0) 
        ? album.tracks 
        : (isAnalepsyQuiescence ? ANALEPSY_QUIESCENCE_TRACKS : [
            { title: 'Locus of Dawning', duration: '3:45' },
            { title: 'Impending Subversion', duration: '4:12' },
            { title: 'Elapsing Permanence (feat. Wilson Ng)', duration: '3:58' },
            { title: 'Quiescence', duration: '4:40' }
          ]),
      purchaseLinks: [
        { format: 'Digital', price: '$9.99' },
        { format: 'CD', price: '$14.99' },
        { format: 'Vinyl', price: '$24.99' }
      ]
    });
  };

  const handleCommentSubmit = (postId: string, e: React.FormEvent, mediaUrl?: string) => {
    e.preventDefault();
    const draft = commentDrafts[postId];
    if ((draft && draft.trim()) || mediaUrl) {
      const parentInfo = replyingToCommentId[postId];
      onAddComment(postId, (draft || '').trim(), parentInfo?.commentId, mediaUrl);
      setCommentDrafts((prev) => ({ ...prev, [postId]: '' }));
      setReplyingToCommentId((prev) => ({ ...prev, [postId]: null }));
    }
  };

  const toggleComments = (postId: string) => {
    setExpandedComments((prev) => ({ ...prev, [postId]: !prev[postId] }));
  };

  const startEditing = (post: FeedPost) => {
    setEditingPostId(post.id);
    setEditingText(post.message || (post as any).content || '');
    const currentImgs = (post.images && post.images.length > 0)
      ? post.images
      : (post.image_url ? [post.image_url] : (post.image ? [post.image] : (post.mediaUrl ? [post.mediaUrl] : (post.media_url ? [post.media_url] : []))));
    setEditingImages(currentImgs.filter(Boolean));
  };

  const cancelEditing = () => {
    setEditingPostId(null);
    setEditingText('');
    setEditingImages([]);
  };

  const saveEditing = (postId: string, newText: string, newImages?: string[]) => {
    const imagesToSave = newImages !== undefined ? newImages : editingImages;
    if (!newText.trim() && imagesToSave.length === 0) return;
    if (onEditPost) {
      onEditPost(postId, newText.trim(), imagesToSave);
    }
    setEditingPostId(null);
    setEditingText('');
    setEditingImages([]);
  };

  const handleShare = (postId: string) => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText(`${window.location.origin}/post/${postId}`);
    }
    setShareToastPostId(postId);
    setTimeout(() => setShareToastPostId(null), 2500);
  };

  const handleVotePoll = (postId: string, optionId: string, currentPoll: PollEmbedData) => {
    const existing = pollVotes[postId];
    if (existing) return;

    if (onVotePoll) {
      onVotePoll(postId, optionId);
    }

    const updatedOptions = currentPoll.options.map(opt => 
      opt.id === optionId ? { ...opt, votes: opt.votes + 1 } : opt
    );
    const updatedTotal = (currentPoll.totalVotes || currentPoll.options.reduce((a, b) => a + b.votes, 0)) + 1;

    setPollVotes(prev => ({
      ...prev,
      [postId]: {
        optionId,
        totalVotes: updatedTotal,
        options: updatedOptions,
      }
    }));
  };

  const handleBuyFormat = (format: string, priceStr: string, bandName: string, albumName: string) => {
    const numericPrice = parseFloat(priceStr.replace(/[^0-9.]/g, '')) || 12.99;
    if (onAddToCart) {
      onAddToCart({ title: `${albumName} (${format})`, bandName, price: numericPrice, format });
    }
    setCartNotice(`Added ${bandName} - ${albumName} [${format}] to cart!`);
    setTimeout(() => setCartNotice(null), 2000);
  };

  return (
    <div className="w-full space-y-3.5">
      {cartNotice && (
        <div className="fixed bottom-24 sm:bottom-8 right-4 sm:right-5 z-[10020] bg-[#090a0f]/95 border border-emerald-500/70 text-emerald-300 font-mono text-xs px-4 py-3 rounded-xl shadow-2xl backdrop-blur-md flex items-center gap-2 animate-in fade-in slide-in-from-bottom-2">
          <ShoppingBag className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{cartNotice}</span>
        </div>
      )}

      {(() => {
        const processedPosts = [...posts].filter(p => !isBrokenOrDeletedPost(p)).map(p => {
          const override = boostedPosts[p.id];
          if (override) {
            return {
              ...p,
              isBoosted: true,
              boostGlowColor: override.boostGlowColor,
              boostType: override.boostType
            };
          }
          return p;
        }).sort((a, b) => {
          if (a.is_pinned && !b.is_pinned) return -1;
          if (!a.is_pinned && b.is_pinned) return 1;
          if (a.isBoosted && !b.isBoosted) return -1;
          if (!a.isBoosted && b.isBoosted) return 1;
          return 0;
        });

        if (processedPosts.length === 0) {
          return (
            <div className="bg-[#0f1013] border border-zinc-800/80 rounded-2xl p-8 text-center text-zinc-500 font-mono text-xs shadow-xl">
              No network signals found in timeline feed.
            </div>
          );
        }

        const activeHighlights = forumHighlights
          .filter((h) => !dismissedHighlightIds.has(h.id))
          .slice(0, 3);

        return (
          <React.Fragment>
            {processedPosts.map((post, index) => {
              const showSuggestionsAfterThis = (index === 3) || (processedPosts.length < 4 && index === processedPosts.length - 1);

              // Curated Forum Highlight interleaving (user post + max 2 brutal death metal others, never repeating)
              let highlightToRender: ForumHighlightThread | null = null;
              if (activeHighlights.length > 0) {
                const hasUserPost = isUserForumThread(activeHighlights[0], userProfile, currentUserName, currentUserId);
                // When the user has a real forum post, spotlight it after post #3 (index 2) so it's directly visible
                const firstSlotIndex = hasUserPost ? (processedPosts.length > 2 ? 2 : 0) : (processedPosts.length >= 6 ? 5 : (processedPosts.length >= 2 ? 1 : 0));

                if (index === firstSlotIndex) {
                  highlightToRender = activeHighlights[0];
                } else if (index > firstSlotIndex && (index - firstSlotIndex) % 8 === 0) {
                  const slot = Math.floor((index - firstSlotIndex) / 8);
                  if (slot > 0 && slot < activeHighlights.length) {
                    highlightToRender = activeHighlights[slot];
                  }
                }
              }

              return (
                <React.Fragment key={post.id ? `feed-post-${post.id}` : `feed-post-${index}`}>
                  <FeedPostCard
                    post={post}
                    currentUserId={currentUserId}
                    currentUserName={currentUserName}
                    userProfile={userProfile}
                    activeBand={activeBand}
                    portalRole={portalRole}
                    allProfiles={allProfiles}
                    bands={bands}
                    discoverProfiles={discoverProfiles}
                    isHighlighted={Boolean(highlightedPostId && highlightedPostId === post.id)}
                    onReportPost={onReportPost}
                    onHidePost={onHidePost}
                    onMuteAuthor={onMuteAuthor}
                    onAddComment={onAddComment}
                    onTriggerNotification={onTriggerNotification}
                    boostData={boostedPosts[post.id]}
                    isCommentsOpen={!!expandedComments[post.id]}
                    commentDraft={commentDrafts[post.id] || ''}
                    replyingTo={replyingToCommentId[post.id] || null}
                    isEditing={editingPostId === post.id}
                    editingText={editingText}
                    editingImages={editingImages}
                    isPostMenuOpen={openPostMenuId === post.id}
                    isReactionMenuOpen={reactionMenuPostId === post.id}
                    isHypeAnimated={!!hypeAnimations[post.id]}
                    playingSongId={playingSongId}
                    songProgress={songProgress[post.id] || 0}
                    songVolumeMuted={songVolumeMuted[post.id] || false}
                    pollVote={pollVotes[post.id]}
                    playingTapeId={playingTapeId}
                    tapeProgress={tapeProgress[post.id] || 0}
                    isTourExpanded={Boolean(expandedTourDates[post.id])}
                    isRsvped={Boolean(rsvpedEvents[post.id])}
                    rsvpCount={rsvpCounts[post.id] || 0}
                    unlockedVipPosts={unlockedVipPosts}
                    selectedSizesMap={selectedSizesMap}
                    offerStatusMap={offerStatusMap}
                    activeNegotiationPostId={activeNegotiationPostId}
                    offerValues={offerValues}
                    shareToastActive={shareToastPostId === post.id}
                    onOpenProfile={onOpenProfile}
                    onTogglePostMenu={() => setOpenPostMenuId(openPostMenuId === post.id ? null : post.id)}
                    onClosePostMenu={() => setOpenPostMenuId(null)}
                    onTogglePin={onTogglePin}
                    onStartEditing={() => startEditing(post)}
                    onCancelEditing={cancelEditing}
                    onSaveEditing={(txt, imgs) => saveEditing(post.id, txt, imgs)}
                    onSetEditingText={setEditingText}
                    onSetEditingImages={setEditingImages}
                    onDeletePost={onDeletePost}
                    onShareClick={() => handleShare(post.id)}
                    onOpenBoostModal={() => setActiveBoostPostId(post.id)}
                    onPlaySong={onPlaySong}
                    onTogglePlaySong={(song) => {
                      const trackKey = `song:${post.id}`;
                      const streamUrl =
                        song?.audioUrl ||
                        song?.previewUrl ||
                        song?.streamUrl ||
                        (post as any)?.audioUrl ||
                        (post as any)?.audio_url ||
                        (post.mediaUrl && isAudioUrl(post.mediaUrl) ? post.mediaUrl : undefined) ||
                        ((post as any)?.media_url && isAudioUrl((post as any).media_url) ? (post as any).media_url : undefined);
                      const isCurrentlyPlaying = playingSongId === post.id;
                      if (!isCurrentlyPlaying) {
                        requestPauseSceneRadio('song_embed_play');
                        tapeAudioEngine.setMuted(Boolean(songVolumeMuted[post.id]));
                        tapeAudioEngine.setPlaybackRate(songPlaybackSpeed[post.id] || 1);
                      }
                      tapeAudioEngine.togglePlay(trackKey, streamUrl);
                      if (onPlaySong && song && !isCurrentlyPlaying) onPlaySong(song);
                    }}
                    onSeekSong={(pct) => {
                      const trackKey = `song:${post.id}`;
                      const streamUrl =
                        post.songData?.audioUrl ||
                        post.songData?.previewUrl ||
                        post.songData?.streamUrl ||
                        (post as any)?.audioUrl ||
                        (post as any)?.audio_url;
                      requestPauseSceneRadio('song_embed_seek');
                      if (tapeAudioEngine.getState().playingTapeId !== trackKey) {
                        tapeAudioEngine.setMuted(Boolean(songVolumeMuted[post.id]));
                        tapeAudioEngine.setPlaybackRate(songPlaybackSpeed[post.id] || 1);
                        tapeAudioEngine.play(trackKey, streamUrl);
                      }
                      tapeAudioEngine.seek(pct);
                      setSongProgress(prev => ({ ...prev, [post.id]: pct }));
                    }}
                    onToggleMuteSong={() => {
                      const nextMuted = !songVolumeMuted[post.id];
                      setSongVolumeMuted(prev => ({ ...prev, [post.id]: nextMuted }));
                      if (tapeAudioEngine.getState().playingTapeId === `song:${post.id}`) {
                        tapeAudioEngine.setMuted(nextMuted);
                      }
                    }}
                    isBookmarked={Array.isArray(bookmarkedPostIds) ? bookmarkedPostIds.includes(post.id) : undefined}
                    onToggleBookmark={onToggleBookmark}
                    onOpenAlbumModalForSong={openAlbumModalForSong}
                    onOpenAlbumModalForAlbum={openAlbumModalForAlbum}
                    onBuyFormat={handleBuyFormat}
                    onVotePoll={(optId, poll) => handleVotePoll(post.id, optId, poll)}
                    onTogglePlayTape={() => {
                      const audioUrl = post.tapeData?.audioUrl || 
                        post.tapeData?.audio_url || 
                        post.tapeData?.audio ||
                        ((post as any)?.media_url && isAudioUrl((post as any).media_url) ? (post as any).media_url : undefined) ||
                        (post.mediaUrl && isAudioUrl(post.mediaUrl) ? post.mediaUrl : undefined);
                      tapeAudioEngine.togglePlay(post.id, audioUrl);
                    }}
                    onSeekTape={(progress) => {
                      setTapeProgress(prev => ({ ...prev, [post.id]: progress }));
                      if (playingTapeId === post.id) {
                        tapeAudioEngine.seek(progress);
                      }
                    }}
                    onStopTape={() => {
                      tapeAudioEngine.stop(post.id);
                      setTapeProgress(prev => ({ ...prev, [post.id]: 0 }));
                    }}
                    onOpenLightbox={(images, index) => setLightbox({ images, index })}
                    onToggleTourExpand={() => setExpandedTourDates(prev => ({ ...prev, [post.id]: !prev[post.id] }))}
                    onSelectTicketShow={(date) => {
                      setSelectedTicketShow({ post, date });
                    }}
                    onOpenTicketModal={onOpenTicketModal}
                    onToggleRsvp={handleToggleRsvp}
                    setSelectedSizesMap={setSelectedSizesMap}
                    setOfferStatusMap={setOfferStatusMap}
                    setActiveNegotiationPostId={setActiveNegotiationPostId}
                    setOfferValues={setOfferValues}
                    openMerchLightbox={openMerchLightbox}
                    onCheckoutMerch={(p, size, price, isNegotiated) => {
                      setCheckoutModal({ post: p, size, price, isNegotiated });
                    }}
                    onAddToCart={onAddToCart}
                    setCartNotice={setCartNotice}
                    onToggleComments={() => toggleComments(post.id)}
                    onCommentDraftChange={(txt) => setCommentDrafts(prev => ({ ...prev, [post.id]: txt }))}
                    onCommentSubmit={(e: any, mediaUrl?: string) => handleCommentSubmit(post.id, e, mediaUrl)}
                    onSetReplyingTo={(info) => setReplyingToCommentId(prev => ({ ...prev, [post.id]: info }))}
                    onTriggerEmojiReact={(type) => triggerEmojiReact(post.id, type)}
                    onOpenReactionMenu={() => setReactionMenuPostId(post.id)}
                    onCloseReactionMenu={() => setReactionMenuPostId(null)}
                    onOpenShareModal={() => setActiveSharePost(post)}
                    onOpenReactionsModal={() => setViewingReactionsPost(post)}
                  />
                  {showSuggestionsAfterThis && (
                    <DiscoveryZone
                      key={`discovery-zone-after-${post.id || index}`}
                      discoverProfiles={discoverProfiles}
                      currentUserId={currentUserId}
                      currentUserName={currentUserName}
                      portalRole={portalRole}
                      activeWorkspace={userProfile?.active_workspace}
                      onOpenProfile={onOpenProfile}
                      onFollowProfile={onFollowProfile}
                      onTriggerNotification={onTriggerNotification}
                    />
                  )}
                  {highlightToRender && (
                    <div
                      key={`forum-highlight-slot-${highlightToRender.id}-${index}`}
                      className="my-3 animate-in fade-in duration-200"
                    >
                      <ForumHighlightCard
                        thread={highlightToRender}
                        userProfile={userProfile}
                        activeBand={activeBand}
                        portalRole={portalRole}
                        allProfiles={allProfiles}
                        discoverProfiles={discoverProfiles}
                        currentUserName={userProfile?.name || currentUserName || ''}
                        currentUserAvatar={
                          userProfile?.avatar_url ||
                          userProfile?.avatar ||
                          userProfile?.profile_avatar ||
                          (userProfile as any)?.avatarUrl ||
                          ''
                        }
                        isUserPost={isUserForumThread(highlightToRender, userProfile, currentUserName, currentUserId, activeBand, portalRole)}
                        onOpenThread={(threadId) => {
                          if (onNavigateToForum) {
                            onNavigateToForum(threadId);
                          } else {
                            window.dispatchEvent(
                              new CustomEvent('nexus_open_forum_thread', { detail: { threadId } })
                            );
                          }
                        }}
                        onDismiss={(threadId) => {
                          setDismissedHighlightIds((prev) => new Set(prev).add(threadId));
                          onTriggerNotification?.('Forum highlight hidden from feed.');
                        }}
                        onReportThread={onReportThread}
                        onTriggerNotification={onTriggerNotification}
                      />
                    </div>
                  )}
                </React.Fragment>
              );
            })}

        {/* Pagination / End of Feed indicator */}
        {hasMoreFeed && loadMoreFeedPosts ? (
          <div className="pt-3 pb-2 flex flex-col items-center justify-center gap-2">
            <div ref={loadMoreSentinelRef} className="h-1 w-full" aria-hidden="true" />
            <button
              type="button"
              disabled={isLoadingMoreFeed}
              onClick={() => loadMoreFeedPosts()}
              className="px-5 py-2.5 rounded-xl bg-[#090a0f] hover:bg-zinc-900 border border-emerald-500/40 hover:border-emerald-400/70 text-emerald-300 font-mono text-xs font-bold uppercase tracking-wider shadow-[0_0_18px_rgba(16,185,129,0.14)] flex items-center gap-2 transition-all cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
            >
              {isLoadingMoreFeed ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-400" />
                  <span>Loading Transmissions...</span>
                </>
              ) : (
                <span>Load More Transmissions</span>
              )}
            </button>
          </div>
        ) : (
          <div className="pt-2 pb-1 flex items-center justify-center gap-3 select-none">
            <div className="h-px bg-gradient-to-r from-transparent via-zinc-800 to-zinc-800 flex-1 max-w-[80px]" />
            <div className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-[#0d0e11] border border-zinc-800/80 shadow-sm">
              <span className="w-1.5 h-1.5 rounded-full bg-rose-500/80 inline-block" />
              <span className="text-[10px] font-mono font-bold tracking-widest text-zinc-500 uppercase">
                End of Feed
              </span>
            </div>
            <div className="h-px bg-gradient-to-l from-transparent via-zinc-800 to-zinc-800 flex-1 max-w-[80px]" />
          </div>
        )}
      </React.Fragment>
    );
  })()}

      {/* Boost Post Modal */}
      {activeBoostPostId && (() => {
        const targetPost = posts.find(p => p.id === activeBoostPostId);
        if (!targetPost) return null;

        return (
          <BoostPostModal
            post={targetPost}
            monthlyBoostUsed={monthlyBoostUsed}
            onClose={() => setActiveBoostPostId(null)}
            onConfirmBoost={(postId, plan, auraColor) => {
              const isFree = plan === 'free';
              if (isFree) {
                setMonthlyBoostUsed(true);
                try { localStorage.setItem(`metal_monthly_boost_used_${userScopeKey}`, 'true'); } catch (e) {}
              }
              
              setBoostedPosts(prev => ({
                ...prev,
                [postId]: {
                  isBoosted: true,
                  boostGlowColor: auraColor,
                  boostType: plan,
                  boostedAt: new Date().toISOString()
                }
              }));

              setCartNotice(
                isFree 
                  ? '⚡ Free Monthly Boost Activated! Post moved to top of feed with glowing aura.' 
                  : `⚡ $${plan === 'paid_24h' ? '1.00' : '2.50'} Boost Activated! Post is now highlighted at the top.`
              );
              setTimeout(() => setCartNotice(null), 4500);

              setActiveBoostPostId(null);
            }}
          />
        );
      })()}

      {/* FULL ALBUM DETAILS & TRACKLIST MODAL */}
      {activeAlbumModal && (
        <FullAlbumModal
          album={activeAlbumModal}
          onClose={() => setActiveAlbumModal(null)}
          onPlaySong={onPlaySong}
          onBuyFormat={handleBuyFormat}
        />
      )}

      {/* SHARE POST OPTIONS MODAL */}
      {activeSharePost && (
        <SharePostModal
          post={activeSharePost}
          onClose={() => setActiveSharePost(null)}
          onShareToTimeline={onShareToTimeline}
          onNotify={(msg) => {
            setCartNotice(msg);
            setTimeout(() => setCartNotice(null), 2000);
          }}
        />
      )}

      {/* Ticket Purchase Modal */}
      {selectedTicketShow && (
        <TicketPurchaseModal
          selectedTicketShow={selectedTicketShow}
          onClose={() => setSelectedTicketShow(null)}
        />
      )}

      {/* Media Lightbox Modal */}
      {lightbox && (
        <FeedMediaLightboxModal
          lightbox={lightbox}
          onClose={() => setLightbox(null)}
          onSetIndex={(index) => setLightbox(prev => prev ? { ...prev, index } : null)}
        />
      )}

      {/* Merch Product Design Lightbox Modal with Pinch-To-Zoom & Angle Gallery */}
      {activeMerchLightbox && (
        <MerchLightboxModal
          activeMerchLightbox={activeMerchLightbox}
          unlockedVipPosts={unlockedVipPosts}
          selectedSizesMap={selectedSizesMap}
          onClose={() => setActiveMerchLightbox(null)}
          onSelectIndex={(index) => setActiveMerchLightbox(prev => prev ? { ...prev, activeIndex: index } : null)}
          onBuyNow={(p, sz, baseP) => {
            setActiveMerchLightbox(null);
            setCheckoutModal({ post: p, size: sz, price: baseP });
          }}
        />
      )}

      {/* 1-Click Instant Checkout Modal */}
      {checkoutModal && (
        <StripeCheckoutModal
          post={checkoutModal.post}
          size={checkoutModal.size}
          price={checkoutModal.price}
          isNegotiated={checkoutModal.isNegotiated}
          userProfile={userProfile}
          onClose={() => setCheckoutModal(null)}
        />
      )}

      {/* Global Reaction Details Popover Modal */}
      {viewingReactionsPost && (
        <InlineReactionsModal
          viewingReactionsPost={viewingReactionsPost}
          setViewingReactionsPost={setViewingReactionsPost}
          allProfiles={discoverProfiles}
          userProfile={userProfile}
        />
      )}
    </div>
  );
};

export default TimelineFeed;
