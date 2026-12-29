import { useCallback, useEffect } from 'react';
import type { FeedItem } from '../../../data/socialFeedMockData';
import { getSupabase } from '../../../supabase';
import { syncPostToSupabase } from '../utils/postSyncUtils';
import { submitGlobalComment, generateValidUUID } from '../../../services/postInteractionsService';
import { pushManager } from '../../../lib/pushNotifications';
import { hasAuthenticatedSupabaseSession } from '../../../lib/supabaseQueryCache';
import { authFetch } from '../../../utils/apiConfig';
import { getYouTubeId } from '../../../utils/youtubeUtils';
export { getYouTubeId };

export interface UseSocialFeedActionsParams {
  feed: FeedItem[];
  setFeed: React.Dispatch<React.SetStateAction<FeedItem[]>>;
  userProfile?: any;
  activeBand?: any;
  portalRole?: string;
  bands?: any[];
  profileHandle?: string;
  profileAvatarUrl?: string;
  commentInputs: Record<string, string>;
  setCommentInputs: React.Dispatch<React.SetStateAction<Record<string, string>>>;
  replyInputs: Record<string, string>;
  setReplyInputs: React.Dispatch<React.SetStateAction<Record<string, string>>>;
  setActiveReplyCommentId: (id: string | null) => void;
  sharingPost: FeedItem | null;
  setSharingPost: (post: FeedItem | null) => void;
  triggerNotification?: (msg: string) => void;
  triggerPictureViewer?: (opts: any) => void;
  setForumThreads?: React.Dispatch<React.SetStateAction<any[]>>;
  setNotifications?: React.Dispatch<React.SetStateAction<any[]>>;
  newThreadTitle?: string;
  setNewThreadTitle?: (val: string) => void;
  newThreadContent?: string;
  setNewThreadContent?: (val: string) => void;
  newThreadCategory?: string;
  newThreadMicroGenre?: string;
  setNewThreadMicroGenre?: (val: string) => void;
  newThreadMediaUrl?: string;
  setNewThreadMediaUrl?: (val: string) => void;
  newThreadYoutubeUrl?: string;
  setNewThreadYoutubeUrl?: (val: string) => void;
  setNewThreadPrimaryGenre?: (val: string) => void;
  setShowCreateThread?: (show: boolean) => void;
  threadCommentInput?: string;
  setThreadCommentInput?: (val: string) => void;
  threadReplyInputs?: Record<string, string>;
  setThreadReplyInputs?: React.Dispatch<React.SetStateAction<Record<string, string>>>;
  activeThreadReplyCommentId?: string | null;
  setActiveThreadReplyCommentId?: (id: string | null) => void;
  isGooglePayConnected?: boolean;
  setIsGooglePayConnected?: (val: boolean) => void;
  isApplePayConnected?: boolean;
  setIsApplePayConnected?: (val: boolean) => void;
  isPaypalConnected?: boolean;
  setIsPaypalConnected?: (val: boolean) => void;
  setIsConnectingPayment?: (provider: string | null) => void;
  expandedComments?: Record<string, boolean>;
  setExpandedComments?: React.Dispatch<React.SetStateAction<Record<string, boolean>>>;
  handleFollowProfileParam?: (targetInput: any) => Promise<any>;
  likePostParam?: (postId: string, reactionType?: string) => void;
  bookmarkPostParam?: (postId: string) => void;
  setPreviewImage?: (url: string | null) => void;
  setZoomScale?: (scale: number) => void;
  setPan?: (pan: { x: number; y: number }) => void;
}

export function useSocialFeedActions({
  feed,
  setFeed,
  userProfile,
  activeBand,
  portalRole,
  bands,
  profileHandle = '',
  profileAvatarUrl = '',
  commentInputs,
  setCommentInputs,
  replyInputs,
  setReplyInputs,
  setActiveReplyCommentId,
  sharingPost,
  setSharingPost,
  triggerNotification,
  triggerPictureViewer,
  setForumThreads,
  setNotifications,
  newThreadTitle = '',
  setNewThreadTitle,
  newThreadContent = '',
  setNewThreadContent,
  newThreadCategory = 'Discussion',
  newThreadMicroGenre = 'Death Metal',
  setNewThreadMicroGenre,
  newThreadMediaUrl = '',
  setNewThreadMediaUrl,
  newThreadYoutubeUrl = '',
  setNewThreadYoutubeUrl,
  setNewThreadPrimaryGenre,
  setShowCreateThread,
  threadCommentInput = '',
  setThreadCommentInput,
  threadReplyInputs = {},
  setThreadReplyInputs,
  setActiveThreadReplyCommentId,
  isGooglePayConnected = false,
  setIsGooglePayConnected,
  isApplePayConnected = false,
  setIsApplePayConnected,
  isPaypalConnected = false,
  setIsPaypalConnected,
  setIsConnectingPayment,
  expandedComments = {},
  setExpandedComments,
  handleFollowProfileParam,
  likePostParam,
  bookmarkPostParam,
  setPreviewImage,
  setZoomScale,
  setPan
}: UseSocialFeedActionsParams) {

  // Like / React to Post
  const handleLikePost = useCallback((postId: string, reactionType: string = 'flame') => {
    if (likePostParam) {
      likePostParam(postId, reactionType);
      return;
    }
    setFeed(prev => prev.map(post => {
      if (post.id === postId) {
        const reactions = post.reactions || [];
        const existingReaction = reactions.find(r => r.type === reactionType);
        let newReactions;
        if (existingReaction) {
          newReactions = reactions.map(r => r.type === reactionType ? { ...r, count: r.active ? r.count - 1 : r.count + 1, active: !r.active } : r);
        } else {
          newReactions = [...reactions, { type: reactionType as any, count: 1, active: true }];
        }
        return { ...post, reactions: newReactions };
      }
      return post;
    }));
  }, [likePostParam, setFeed]);

  // Bookmark Post
  const handleBookmarkPost = useCallback((postId: string) => {
    if (bookmarkPostParam) {
      bookmarkPostParam(postId);
      return;
    }
    setFeed(prev => prev.map(post => {
      if (post.id === postId) {
        const isBookmarked = !post.bookmarked;
        return { ...post, bookmarked: isBookmarked };
      }
      return post;
    }));
  }, [bookmarkPostParam, setFeed, triggerNotification]);

  // Share Post Modal Opener / Setter
  const handleSharePost = useCallback((post: FeedItem) => {
    setSharingPost(post);
  }, [setSharingPost]);

  // Resolve active actor identity (band persona when in Band Portal, personal otherwise)
  const resolveActiveActor = useCallback(() => {
    const isBandPortal =
      String(portalRole || '').toLowerCase() === 'band' &&
      Boolean(activeBand?.id || activeBand?.name);
    const userId =
      userProfile?.id ||
      (typeof window !== 'undefined'
        ? localStorage.getItem('nexus_active_profile_id') ||
          localStorage.getItem('nexus_user_profile_id')
        : null) ||
      '';
    if (isBandPortal) {
      const bandName = activeBand?.name || activeBand?.band_name || 'Scene Band';
      const rawBandAvatar =
        activeBand?.logo_url ||
        activeBand?.logo ||
        activeBand?.avatar_url ||
        activeBand?.avatar ||
        '';
      const safeAvatar =
        typeof rawBandAvatar === 'string' && !rawBandAvatar.startsWith('data:')
          ? rawBandAvatar
          : '';
      return {
        userId,
        bandId: activeBand?.id ? String(activeBand.id) : null,
        workspaceType: 'band',
        authorName: bandName,
        avatar: safeAvatar,
        role: 'Band / Artist',
        isBand: true,
      };
    }
    const authorName =
      userProfile?.full_name ||
      userProfile?.name ||
      userProfile?.console_handle ||
      profileHandle ||
      (typeof window !== 'undefined'
        ? localStorage.getItem('nexus_user_name') || localStorage.getItem('nexus_username')
        : null) ||
      'Member';
    const rawAvatar =
      profileAvatarUrl ||
      userProfile?.avatar_url ||
      userProfile?.avatar ||
      userProfile?.profile_avatar ||
      (typeof window !== 'undefined'
        ? localStorage.getItem('nexus_user_avatar') || localStorage.getItem('nexus_avatar')
        : null) ||
      '';
    const safeAvatar =
      typeof rawAvatar === 'string' && !rawAvatar.startsWith('data:')
        ? rawAvatar
        : '';
    return {
      userId,
      bandId: null as string | null,
      workspaceType: portalRole || 'personal',
      authorName,
      avatar: safeAvatar,
      role: userProfile?.role || 'Scene Member',
      isBand: false,
    };
  }, [portalRole, activeBand, userProfile, profileHandle, profileAvatarUrl]);

  // Vote on Poll (persists to nexus_poll_votes and updates local feed state)
  const handleVotePoll = useCallback(async (postId: string, optionId: string) => {
    const supabase = getSupabase();
    const post = feed.find(p => p.id === postId) as any;
    if (!post || !post.pollData) return;

    const options = Array.isArray(post.pollData.options) ? post.pollData.options : [];
    const optionIndex = options.findIndex((opt: any) => opt.id === optionId);
    if (optionIndex === -1) return;

    const userId =
      userProfile?.id ||
      (typeof window !== 'undefined'
        ? localStorage.getItem('nexus_active_profile_id') ||
          localStorage.getItem('nexus_user_profile_id')
        : null) ||
      '';

    // Optimistically update feed state so vote persists across re-renders immediately
    setFeed(prev => prev.map(p => {
      if (p.id !== postId || !p.pollData) return p;
      const alreadyVotedIdx = (p.pollData as any).userVotedOptionIndex;
      const nextOptions = (p.pollData.options || []).map((opt: any, idx: number) => {
        let votes = Number(opt.votes || 0);
        if (idx === optionIndex && alreadyVotedIdx !== optionIndex) votes += 1;
        if (alreadyVotedIdx !== undefined && idx === alreadyVotedIdx && alreadyVotedIdx !== optionIndex) {
          votes = Math.max(0, votes - 1);
        }
        return { ...opt, votes };
      });
      const totalVotes = nextOptions.reduce((sum: number, o: any) => sum + Number(o.votes || 0), 0);
      return {
        ...p,
        pollData: {
          ...p.pollData,
          options: nextOptions,
          totalVotes,
          userVotedOptionIndex: optionIndex,
          userVotedOptionId: optionId,
        } as any,
      };
    }));

    if (!supabase || !userId) return;

    try {
      if (!(await hasAuthenticatedSupabaseSession(supabase))) return;

      let pollId = post.pollData.pollId;
      if (!pollId) {
        const { data: foundPoll } = await supabase
          .from('nexus_polls')
          .select('id')
          .eq('post_id', postId)
          .maybeSingle();
        if (foundPoll?.id) {
          pollId = foundPoll.id;
        } else {
          const { data: createdPoll } = await supabase
            .from('nexus_polls')
            .insert({
              post_id: postId,
              question: post.pollData.question,
              options: post.pollData.options,
              category: post.pollData.variant || 'standard',
              is_unbiased: !post.pollData.isTimed,
              expires_at: post.pollData.expiresAt || null,
            })
            .select('id')
            .maybeSingle();
          pollId = createdPoll?.id;
        }
      }

      if (!pollId) return;

      const { error: voteErr } = await supabase.from('nexus_poll_votes').upsert(
        {
          poll_id: pollId,
          user_id: userId,
          selected_option_index: optionIndex,
        },
        { onConflict: 'poll_id,user_id' }
      );

      if (voteErr) {
        const { error: insertErr } = await supabase.from('nexus_poll_votes').insert({
          poll_id: pollId,
          user_id: userId,
          selected_option_index: optionIndex,
        });
        if (insertErr) {
          console.warn('Notice: Failed to log poll vote in db:', insertErr);
          triggerNotification?.('⚠️ Could not sync poll vote to server. Saved locally.');
        }
      }
    } catch (err) {
      console.warn('Notice: Failed to log poll vote in db:', err);
      triggerNotification?.('⚠️ Could not sync poll vote right now.');
    }
  }, [feed, userProfile?.id, setFeed, triggerNotification]);

  // Add comment
  const handleAddComment = useCallback(async (postId: string, textOverride?: string, parentCommentId?: string | null, mediaUrl?: string | null) => {
    const text = (textOverride || commentInputs[postId] || '').trim();
    if (!text && !mediaUrl) return;

    const commentId = generateValidUUID();
    const actor = resolveActiveActor();
    const { userId, bandId, workspaceType, authorName, avatar: activeAvatar } = actor;

    const newCommentObj = {
      id: commentId,
      post_id: postId,
      user_id: userId,
      band_id: bandId,
      workspace_type: workspaceType,
      parent_comment_id: parentCommentId || null,
      username: authorName,
      author: authorName,
      avatar: activeAvatar,
      userAvatar: activeAvatar,
      text: text,
      content: text,
      mediaUrl: mediaUrl || null,
      media_url: mediaUrl || null,
      time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      timeAgo: 'Just now',
      timestamp: new Date().toISOString(),
      created_at: new Date().toISOString()
    };

    setFeed(prev => prev.map(post => {
      if (post.id === postId) {
        const updatedComments = post.comments ? [...post.comments, newCommentObj] : [newCommentObj];
        return {
          ...post,
          comments: updatedComments,
          topComment: newCommentObj
        };
      }
      return post;
    }));

    setCommentInputs(prev => ({ ...prev, [postId]: '' }));

    try {
      await submitGlobalComment(postId, {
        id: commentId,
        userId,
        bandId,
        workspaceType,
        username: authorName,
        avatar: activeAvatar,
        text,
        mediaUrl: mediaUrl || null,
        parentCommentId: parentCommentId || null
      });
    } catch (err) {
      console.warn('Failed to submit global comment:', err);
    }

    // Send push notification to post author
    const targetPost = feed.find(p => p.id === postId) as any;
    const postAuthorId = targetPost?.author_id || targetPost?.user_id || targetPost?.author?.id || targetPost?.profile_id;
    if (postAuthorId && postAuthorId !== userId) {
      pushManager.sendPushToServer({
        userId: postAuthorId,
        title: 'New Comment on Your Post 💬',
        body: text ? `${authorName}: "${text.slice(0, 80)}"` : `${authorName} shared an image`,
        category: 'artist_interactions',
        targetTab: 'social',
        data: { postId, commentId, type: 'comment' }
      }).catch(() => {});
    }
  }, [commentInputs, feed, resolveActiveActor, setFeed, setCommentInputs]);

  // Vote comment
  const handleVoteComment = useCallback((postId: string, commentId: string, type: 'up' | 'down') => {
    setFeed(prev => prev.map(post => {
      if (post.id === postId && post.comments) {
        return {
          ...post,
          comments: post.comments.map(c => {
            if (c.id === commentId) {
              const currentVote = c.myVote;
              let newVote = currentVote === type ? undefined : type;
              let scoreChange = 0;
              if (currentVote === 'up') scoreChange -= 1;
              if (currentVote === 'down') scoreChange += 1;
              if (newVote === 'up') scoreChange += 1;
              if (newVote === 'down') scoreChange -= 1;
              return {
                ...c,
                myVote: newVote,
                likes: (c.likes || 0) + scoreChange
              };
            }
            return c;
          })
        };
      }
      return post;
    }));
  }, [setFeed]);

  // Vote comment reply
  const handleVoteReply = useCallback((postId: string, commentId: string, replyId: string, type: 'up' | 'down') => {
    setFeed(prev => prev.map(post => {
      if (post.id === postId && post.comments) {
        return {
          ...post,
          comments: post.comments.map(c => {
            if (c.id === commentId && c.replies) {
              return {
                ...c,
                replies: c.replies.map(r => {
                  if (r.id === replyId) {
                    const currentVote = r.myVote;
                    let newVote = currentVote === type ? undefined : type;
                    let scoreChange = 0;
                    if (currentVote === 'up') scoreChange -= 1;
                    if (currentVote === 'down') scoreChange += 1;
                    if (newVote === 'up') scoreChange += 1;
                    if (newVote === 'down') scoreChange -= 1;
                    return {
                      ...r,
                      myVote: newVote,
                      likes: (r.likes || 0) + scoreChange
                    };
                  }
                  return r;
                })
              };
            }
            return c;
          })
        };
      }
      return post;
    }));
  }, [setFeed]);

  // Add threaded reply (persists to public.nexus_post_comments with parent_comment_id & band scoping)
  const handleAddReply = useCallback(async (postId: string, commentId: string) => {
    const rawText = replyInputs[commentId];
    const text = (rawText || '').trim();
    if (!text) return;

    const replyId = generateValidUUID();
    const actor = resolveActiveActor();
    const { userId, bandId, workspaceType, authorName, avatar: activeAvatar } = actor;
    const nowIso = new Date().toISOString();

    const newReply = {
      id: replyId,
      post_id: postId,
      user_id: userId,
      band_id: bandId,
      workspace_type: workspaceType,
      parent_comment_id: commentId,
      username: authorName,
      author: authorName,
      avatar: activeAvatar,
      userAvatar: activeAvatar,
      text,
      content: text,
      timeAgo: 'Just now',
      created_at: nowIso,
    };

    setFeed(prev => prev.map(post => {
      if (post.id === postId && post.comments) {
        const updatedComments = post.comments.map(c => {
          if (c.id === commentId) {
            return {
              ...c,
              replies: c.replies ? [...c.replies, newReply] : [newReply]
            };
          }
          return c;
        });
        return {
          ...post,
          comments: updatedComments
        };
      }
      return post;
    }));

    setReplyInputs(prev => ({ ...prev, [commentId]: '' }));
    setActiveReplyCommentId(null);

    try {
      await submitGlobalComment(postId, {
        id: replyId,
        userId,
        bandId,
        workspaceType,
        username: authorName,
        avatar: activeAvatar,
        text,
        parentCommentId: commentId,
      });
    } catch (err) {
      console.warn('Failed to persist threaded reply:', err);
    }
  }, [replyInputs, resolveActiveActor, setFeed, setReplyInputs, setActiveReplyCommentId]);

  // Toggle comments
  const toggleComments = useCallback((postId: string) => {
    if (setExpandedComments) {
      setExpandedComments(prev => ({
        ...prev,
        [postId]: !prev[postId]
      }));
    }
  }, [setExpandedComments]);

  // Share post to timeline (mints stable UUID and attributes to active band or personal identity)
  const handleShareToTimeline = useCallback(() => {
    if (!sharingPost) return;

    const actor = resolveActiveActor();
    const repostId = generateValidUUID();
    const nowIso = new Date().toISOString();

    const newSharedItem: any = {
      id: repostId,
      profile_id: actor.userId,
      ...(actor.bandId ? { band_id: actor.bandId } : {}),
      workspace_type: actor.workspaceType,
      workspaceType: actor.workspaceType,
      type: 'post',
      author: {
        id: actor.bandId || actor.userId,
        ...(actor.bandId ? { band_id: actor.bandId } : {}),
        name: actor.authorName,
        avatar: actor.avatar,
        role: actor.role,
        isBand: actor.isBand,
        workspace_type: actor.workspaceType,
        workspaceType: actor.workspaceType,
      },
      timeAgo: 'Just now',
      timestamp: nowIso,
      created_at: nowIso,
      content: `Shared a post from ${sharingPost?.author?.name || 'Scene Member'}: \n\n"${sharingPost.content}"`,
      tag: 'Repost',
      images: sharingPost.images,
      youtubeId: sharingPost.youtubeId,
      reactions: { likes: 0, horns: 0, hype: 0, brutal: 0, respect: 0, crushed: 0 },
      likes_count: 0,
      comments: []
    };

    syncPostToSupabase(newSharedItem, actor.userId);
    setFeed(prev => [newSharedItem, ...prev]);
    setSharingPost(null);
    triggerNotification?.('Reposted to your timeline.');
  }, [sharingPost, resolveActiveActor, setFeed, setSharingPost, triggerNotification]);

  // External Share (deep-linkable /post/:id URL)
  const handleShareExternal = useCallback(async () => {
    if (!sharingPost) return;

    const shareText = `Check out this post from ${sharingPost?.author?.name || 'Scene Member'} on Nexus Core: "${sharingPost.content}"`;
    const shareUrl =
      typeof window !== 'undefined'
        ? `${window.location.origin}/post/${encodeURIComponent(sharingPost.id)}`
        : '';

    if (navigator.share) {
      try {
        await navigator.share({
          title: 'Nexus Core',
          text: shareText,
          url: shareUrl
        });
        setSharingPost(null);
        return;
      } catch (err) {
        console.warn("Error sharing:", err);
      }
    }

    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(shareUrl);
      } else {
        const tempInput = document.createElement("input");
        tempInput.value = shareUrl;
        document.body.appendChild(tempInput);
        tempInput.select();
        document.execCommand("copy");
        document.body.removeChild(tempInput);
      }
      triggerNotification?.('Direct post link copied to clipboard.');
    } catch (err) {
      triggerNotification?.("Failed to copy link.");
    }
    setSharingPost(null);
  }, [sharingPost, setSharingPost, triggerNotification]);

  // Feed Image Click Viewer
  const handleImageClickInFeed = useCallback((imgUrl: string, authorName?: string, caption?: string, postId?: string) => {
    triggerPictureViewer?.({
      photoId: postId ? `post_${postId}` : `img_${encodeURIComponent(imgUrl.slice(-30))}`,
      username: authorName || 'Scene Member',
      imageUrl: imgUrl,
      title: 'Uploaded Photo Attachment',
      description: caption || 'Nexus Feed Media',
      timeAgo: 'Recently uploaded',
      timestamp: new Date().toISOString(),
      likesCount: 12,
      commentsCount: 2
    });
    if (setPreviewImage) setPreviewImage(imgUrl);
    if (setZoomScale) setZoomScale(1);
    if (setPan) setPan({ x: 0, y: 0 });
  }, [triggerPictureViewer, setPreviewImage, setZoomScale, setPan]);

  // Connect payment handler
  const handleConnectPayment = useCallback((provider: 'google' | 'apple' | 'paypal') => {
    setIsConnectingPayment?.(provider);
    setTimeout(() => {
      setIsConnectingPayment?.(null);
      if (provider === 'google') {
        const next = !isGooglePayConnected;
        setIsGooglePayConnected?.(next);
        triggerNotification?.(next ? "Successfully linked Google Pay account!" : "Disconnected Google Pay account.");
      } else if (provider === 'apple') {
        const next = !isApplePayConnected;
        setIsApplePayConnected?.(next);
        triggerNotification?.(next ? "Successfully linked Apple Pay account!" : "Disconnected Apple Pay account.");
      } else if (provider === 'paypal') {
        const next = !isPaypalConnected;
        setIsPaypalConnected?.(next);
        triggerNotification?.(next ? "Successfully linked PayPal account!" : "Disconnected PayPal account.");
      }
    }, 1200);
  }, [
    isGooglePayConnected, isApplePayConnected, isPaypalConnected,
    setIsGooglePayConnected, setIsApplePayConnected, setIsPaypalConnected,
    setIsConnectingPayment, triggerNotification
  ]);

  // Forum: Create Thread
  const handleCreateThread = useCallback(() => {
    if (!newThreadTitle.trim() || !newThreadContent.trim()) return;
    const newThread = {
      id: `t_${Date.now()}`,
      title: newThreadTitle,
      content: newThreadContent,
      category: newThreadCategory,
      genre: newThreadMicroGenre,
      author: userProfile?.name || 'Fan',
      authorAvatar: profileAvatarUrl || (userProfile?.name?.charAt(0).toUpperCase() || 'F'),
      image: newThreadMediaUrl || undefined,
      youtubeId: newThreadYoutubeUrl ? getYouTubeId(newThreadYoutubeUrl) : undefined,
      timeAgo: 'Just now',
      timestamp: new Date().toISOString(),
      votes: 1,
      userVote: 'up',
      comments: []
    };
    if (setForumThreads) {
      setForumThreads(prev => [newThread, ...prev]);
    }

    const newNotif = {
      id: `n_thread_${Date.now()}`,
      title: `📣 FORUM • Thread Created (${newThreadMicroGenre})`,
      message: `You started the thread: "${newThreadTitle.substring(0, 30)}${newThreadTitle.length > 30 ? '...' : ''}"`,
      highlight: 'View in Forum',
      timeAgo: 'Just now',
      timestamp: new Date().toISOString(),
      read: false,
      type: 'forum',
      linkTab: 'forum'
    };
    if (setNotifications) {
      setNotifications(prev => [newNotif, ...prev]);
    }

    setNewThreadTitle?.('');
    setNewThreadContent?.('');
    setNewThreadMediaUrl?.('');
    setNewThreadYoutubeUrl?.('');
    setNewThreadPrimaryGenre?.('Extreme Metal');
    setNewThreadMicroGenre?.('Death Metal');
    setShowCreateThread?.(false);
  }, [
    newThreadTitle, newThreadContent, newThreadCategory, newThreadMicroGenre,
    userProfile?.name, profileAvatarUrl, newThreadMediaUrl, newThreadYoutubeUrl,
    setForumThreads, setNotifications, setNewThreadTitle, setNewThreadContent,
    setNewThreadMediaUrl, setNewThreadYoutubeUrl, setNewThreadPrimaryGenre,
    setNewThreadMicroGenre, setShowCreateThread
  ]);

  // Forum: Vote Thread
  const handleVote = useCallback((threadId: string, type: 'up' | 'down') => {
    if (setForumThreads) {
      setForumThreads(prev => prev.map(t => {
        if (t.id === threadId) {
          let diff = 0;
          let newVote: 'up' | 'down' | null = type;
          if (t.userVote === type) {
            diff = type === 'up' ? -1 : 1;
            newVote = null;
          } else if (t.userVote === null) {
            diff = type === 'up' ? 1 : -1;
          } else {
            diff = type === 'up' ? 2 : -2;
          }
          return {
            ...t,
            votes: t.votes + diff,
            userVote: newVote
          };
        }
        return t;
      }));
    }
  }, [setForumThreads]);

  // Forum: Add Thread Comment
  const handleAddThreadComment = useCallback((threadId: string) => {
    if (!threadCommentInput.trim()) return;
    if (setForumThreads) {
      setForumThreads(prev => prev.map(t => {
        if (t.id === threadId) {
          const newComment = {
            id: `fc_${Date.now()}`,
            author: userProfile?.name || 'Fan',
            text: threadCommentInput,
            timeAgo: 'Just now',
            timestamp: new Date().toISOString(),
            replies: []
          };
          return {
            ...t,
            comments: [...t.comments, newComment]
          };
        }
        return t;
      }));
    }
    setThreadCommentInput?.('');
  }, [threadCommentInput, userProfile?.name, setForumThreads, setThreadCommentInput]);

  // Forum: Vote Thread Comment
  const handleVoteThreadComment = useCallback((threadId: string, commentId: string, type: 'up' | 'down') => {
    if (setForumThreads) {
      setForumThreads(prev => prev.map(t => {
        if (t.id === threadId) {
          return {
            ...t,
            comments: t.comments.map(c => {
              if (c.id === commentId) {
                const currentVote = c.myVote;
                let newVote = currentVote === type ? undefined : type;
                let scoreChange = 0;
                if (currentVote === 'up') scoreChange -= 1;
                if (currentVote === 'down') scoreChange += 1;
                if (newVote === 'up') scoreChange += 1;
                if (newVote === 'down') scoreChange -= 1;
                return { ...c, myVote: newVote, likes: (c.likes || 0) + scoreChange };
              }
              return c;
            })
          };
        }
        return t;
      }));
    }
  }, [setForumThreads]);

  // Forum: Vote Thread Reply
  const handleVoteThreadReply = useCallback((threadId: string, commentId: string, replyId: string, type: 'up' | 'down') => {
    if (setForumThreads) {
      setForumThreads(prev => prev.map(t => {
        if (t.id === threadId) {
          return {
            ...t,
            comments: t.comments.map(c => {
              if (c.id === commentId && c.replies) {
                return {
                  ...c,
                  replies: c.replies.map(r => {
                    if (r.id === replyId) {
                      const currentVote = r.myVote;
                      let newVote = currentVote === type ? undefined : type;
                      let scoreChange = 0;
                      if (currentVote === 'up') scoreChange -= 1;
                      if (currentVote === 'down') scoreChange += 1;
                      if (newVote === 'up') scoreChange += 1;
                      if (newVote === 'down') scoreChange -= 1;
                      return { ...r, myVote: newVote, likes: (r.likes || 0) + scoreChange };
                    }
                    return r;
                  })
                };
              }
              return c;
            })
          };
        }
        return t;
      }));
    }
  }, [setForumThreads]);

  // Forum: Add Thread Reply
  const handleAddThreadReply = useCallback((threadId: string, commentId: string) => {
    const text = threadReplyInputs[commentId];
    if (!text || !text.trim()) return;
    if (setForumThreads) {
      setForumThreads(prev => prev.map(t => {
        if (t.id === threadId) {
          return {
            ...t,
            comments: t.comments.map(c => {
              if (c.id === commentId) {
                const newReply = {
                  id: `fr_${Date.now()}`,
                  author: userProfile?.name || 'Fan',
                  text: text,
                  timeAgo: 'Just now',
                  timestamp: new Date().toISOString(),
                  created_at: new Date().toISOString()
                };
                return {
                  ...c,
                  replies: c.replies ? [...c.replies, newReply] : [newReply]
                };
              }
              return c;
            })
          };
        }
        return t;
      }));
    }
    if (setThreadReplyInputs) {
      setThreadReplyInputs(prev => ({ ...prev, [commentId]: '' }));
    }
    if (setActiveThreadReplyCommentId) {
      setActiveThreadReplyCommentId(null);
    }
  }, [threadReplyInputs, userProfile?.name, setForumThreads, setThreadReplyInputs, setActiveThreadReplyCommentId]);

  // Follow profile pass-through or wrapper
  const handleFollowProfile = useCallback(async (targetInput: any) => {
    if (handleFollowProfileParam) {
      return await handleFollowProfileParam(targetInput);
    }
  }, [handleFollowProfileParam]);

  // EPK Submission
  const handleEpkSubmit = useCallback((epkData: any, setEpkSubmissions?: React.Dispatch<React.SetStateAction<any[]>>, setShowSubmitEpkModal?: (show: boolean) => void) => {
    const newSubmission = {
      id: `epk_${Date.now()}`,
      submittedAt: new Date().toISOString(),
      ...epkData
    };
    if (setEpkSubmissions) {
      setEpkSubmissions(prev => [newSubmission, ...prev]);
    }
    if (setShowSubmitEpkModal) {
      setShowSubmitEpkModal(false);
    }
    triggerNotification?.("EPK submission submitted successfully!");
    return newSubmission;
  }, [triggerNotification]);

  // Report Submission (persists to Supabase + local scoped audit fallback)
  const handleReportSubmit = useCallback((reportData: any, setReports?: React.Dispatch<React.SetStateAction<any[]>>, setShowReportModal?: (show: boolean) => void) => {
    const reportId = generateValidUUID();
    const reporterId = userProfile?.id || 'anonymous';
    const submittedAt = new Date().toISOString();
    const newReport = {
      id: reportId,
      reporter_id: reporterId,
      submittedAt,
      ...reportData
    };
    if (setReports) {
      setReports(prev => [newReport, ...prev]);
    }
    if (setShowReportModal) {
      setShowReportModal(false);
    }

    // Best-effort persist to Supabase (nexus_reports / content_reports) + per-user backup
    (async () => {
      try {
        const supabase = getSupabase();
        if (supabase && (await hasAuthenticatedSupabaseSession(supabase))) {
          const payload = {
            id: reportId,
            reporter_id: reporterId,
            target_type: reportData?.targetType || 'post',
            target_id: reportData?.postId || reportData?.targetId || '',
            reason: reportData?.reason || 'Inappropriate content',
            details: reportData?.details || '',
            status: 'pending',
            created_at: submittedAt,
          };
          const { error: rErr } = await supabase.from('nexus_reports').insert(payload);
          if (rErr) {
            await supabase.from('content_reports').insert(payload);
          }
        }
      } catch (_) {}
      try {
        await authFetch('/api/moderation/reports', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            id: reportId,
            reportedProfileId: reportData?.reportedProfileId || reportData?.targetId || reportData?.postId || '',
            reportedProfileName: reportData?.reportedProfileName || reportData?.targetName || 'Reported Account',
            targetType: reportData?.targetType || 'handle',
            targetValue: reportData?.targetValue || reportData?.reportedProfileName || '',
            reason: reportData?.reason || 'Inappropriate content',
            details: reportData?.details || '',
          }),
        });
      } catch (_) {}
      try {
        const key = `nexus_user_reports_${reporterId}`;
        const existing = JSON.parse(localStorage.getItem(key) || '[]');
        localStorage.setItem(key, JSON.stringify([newReport, ...existing].slice(0, 50)));
      } catch (_) {}
    })();

    triggerNotification?.("Violation report submitted. Our moderators will review it.");
    return newReport;
  }, [userProfile?.id, triggerNotification]);

  // Verify Admin PIN (no hardcoded fallback PINs)
  const handleVerifyAdminPIN = useCallback((pin: string, adminPIN: string, setIsAdminMode?: (admin: boolean) => void, setShowAdminPINModal?: (show: boolean) => void) => {
    const configuredPin = String(adminPIN || '').trim();
    if (configuredPin.length >= 4 && pin === configuredPin) {
      if (setIsAdminMode) setIsAdminMode(true);
      if (setShowAdminPINModal) setShowAdminPINModal(false);
      triggerNotification?.("Admin Clearance Verified! Master controls enabled.");
      return true;
    } else {
      triggerNotification?.("Invalid Security PIN code.");
      return false;
    }
  }, [triggerNotification]);

  // Share Song
  const handleShareSong = useCallback((song: any, setAttachedSong?: React.Dispatch<React.SetStateAction<any>>, setShowSongShareModal?: (show: boolean) => void) => {
    if (setAttachedSong) {
      setAttachedSong(song);
    }
    if (setShowSongShareModal) {
      setShowSongShareModal(false);
    }
  }, []);

  // Sync global comment edits across active feed items
  useEffect(() => {
    const handleCommentUpdateSync = (e: any) => {
      const detail = e.detail;
      if (!detail?.postId || !detail?.commentId || !detail?.text) return;
      setFeed(prev => prev.map(p => {
        if (p.id === detail.postId && Array.isArray(p.comments)) {
          return {
            ...p,
            comments: p.comments.map(c => c.id === detail.commentId ? { ...c, text: detail.text, content: detail.text, edited: true, updated_at: new Date().toISOString() } : c)
          };
        }
        return p;
      }));
    };

    if (typeof window !== 'undefined') {
      window.addEventListener('nexus_comment_updated', handleCommentUpdateSync as EventListener);
      return () => {
        window.removeEventListener('nexus_comment_updated', handleCommentUpdateSync as EventListener);
      };
    }
  }, [setFeed]);

  return {
    handleLikePost,
    handleBookmarkPost,
    handleSharePost,
    handleVotePoll,
    handleAddComment,
    handleVoteComment,
    handleVoteReply,
    handleAddReply,
    toggleComments,
    handleShareToTimeline,
    handleShareExternal,
    handleImageClickInFeed,
    handleConnectPayment,
    handleCreateThread,
    handleVote,
    handleAddThreadComment,
    handleVoteThreadComment,
    handleVoteThreadReply,
    handleAddThreadReply,
    handleFollowProfile,
    handleEpkSubmit,
    handleReportSubmit,
    handleVerifyAdminPIN,
    handleShareSong
  };
}
