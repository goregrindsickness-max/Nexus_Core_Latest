import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { FeedItem } from '../../../data/socialFeedMockData';
import { loadFeedCache, saveFeedCache, getDeletedPostIdsLocal, resolveWorkspaceEntityId, isBrokenOrDeletedPost, cleanBrokenPostsFromAllStores } from '../utils/feedCacheUtils';
import { getSupabase, subscribeToTable } from '../../../supabase';
import { extractYouTubeId } from '../utils/postSyncUtils';
import { mergePostWithReactions } from '../utils/reactionStore';
import { fetchGlobalInteractions } from '../../../services/postInteractionsService';
import {
  DEFAULT_PERSONAL_AVATAR,
  isPlaceholderAvatarUrl,
} from '../../../utils/bandProfileUtils';
import {
  resolvePersonalPortalAvatar,
  isExplicitWorkspaceAssetUrl,
  isExplicitPersonalAvatarUrl,
  isValidAvatarImageUrl,
} from '../navigation/SwipableWorkspaceEntityCard';
import { loadProfileIndexedDBCache } from '../utils/feedCacheUtils';
import { getCachedProfileImage, cacheProfileImage } from '../../../services/profileImageCacheService';
import {
  cachedSupabaseQuery,
  getCachedSupabaseValue,
  hasAuthenticatedSupabaseSession,
  NEXUS_POST_LIST_COLUMNS,
  POST_AUTHOR_PROFILE_COLUMNS,
  POST_AUTHOR_PROFILE_CORE_COLUMNS,
  selectProfilesSafe,
} from '../../../lib/supabaseQueryCache';

const FEED_PAGE_SIZE = 30;
const recoveredPersonalAvatarAttemptedUids = new Set<string>();

interface UseFeedLocalCacheOptions {
  portalRole: string;
  userProfile?: any;
  defaultFeed?: FeedItem[];
  activeBand?: any;
  activeBandId?: string;
  workspaceEntityId?: string;
}

export function useFeedLocalCache({
  portalRole,
  userProfile,
  defaultFeed = [],
  activeBand,
  activeBandId,
  workspaceEntityId
}: UseFeedLocalCacheOptions) {
  const [feed, _setFeed] = useState<FeedItem[]>([]);
  const [hasMoreFeed, setHasMoreFeed] = useState<boolean>(true);
  const [isLoadingMoreFeed, setIsLoadingMoreFeed] = useState<boolean>(false);
  const feedPageOffsetRef = React.useRef<number>(FEED_PAGE_SIZE);

  const resolvedEntityId = useMemo(() => {
    return workspaceEntityId || resolveWorkspaceEntityId(portalRole, activeBand, activeBandId, userProfile);
  }, [workspaceEntityId, portalRole, activeBand, activeBandId, userProfile]);

  const setFeed = useCallback((action: React.SetStateAction<FeedItem[]>) => {
    _setFeed(prev => {
      return typeof action === 'function' ? (action as Function)(prev) : action;
    });
  }, []);

  // Load feed posts from IndexedDB on mount / user change, then sync with Supabase
  useEffect(() => {
    let active = true;
    const loadFeed = async () => {
      try {
        // Asynchronously sweep and clean any stale broken posts across IndexedDB
        cleanBrokenPostsFromAllStores().catch(() => {});

        const storedFeed = await loadFeedCache(portalRole, userProfile?.id, resolvedEntityId);
        if (!active) return;
        const syncPersonalAvatar = resolvePersonalPortalAvatar(userProfile, undefined, activeBand);
        const currentLiveAvatar =
          syncPersonalAvatar && !isPlaceholderAvatarUrl(syncPersonalAvatar)
            ? syncPersonalAvatar
            : null;
        // Live-refresh the current user's personal post avatars strictly by ID match
        let finalFeed = (storedFeed || []).map(post => {
          const rawPost = post as any;
          const isPostSelf = Boolean(
            userProfile?.id &&
            (post.author?.id === userProfile.id ||
              rawPost.profile_id === userProfile.id ||
              rawPost.user_id === userProfile.id ||
              rawPost.author_id === userProfile.id ||
              rawPost.authorId === userProfile.id)
          );
          const postWorkspace = (rawPost.workspace_type || rawPost.workspaceType || post.author?.workspace_type || post.author?.workspaceType || '').toLowerCase();
          const isEntityPost = Boolean(
            rawPost.band_id ||
            (post.author as any)?.band_id ||
            postWorkspace === 'band' ||
            postWorkspace === 'creative' ||
            postWorkspace === 'promoter' ||
            postWorkspace === 'label' ||
            post.author?.role === 'Band / Artist' ||
            post.author?.role === 'Creative Pro' ||
            post.author?.role === 'Promoter / Venue' ||
            post.author?.role === 'Record Label' ||
            (post.author as any)?.isBand
          );
          if (isPostSelf && !isEntityPost && currentLiveAvatar) {
            return {
              ...post,
              authorAvatar: currentLiveAvatar,
              author: {
                ...post.author,
                avatar: currentLiveAvatar
              }
            };
          }
          return post;
        });

        // Fetch from Supabase (with data JSONB so embeds & author metadata always hydrate)
        const supabaseClient = getSupabase();
        if (supabaseClient) {
          try {
            const postsQueryResult = await cachedSupabaseQuery(
              `social_nexus_posts_v3_p1_${FEED_PAGE_SIZE}`,
              async () => {
                const initialRes = await supabaseClient
                  .from('nexus_posts')
                  .select(`${NEXUS_POST_LIST_COLUMNS}, profiles:profile_id(${POST_AUTHOR_PROFILE_COLUMNS})`)
                  .order('created_at', { ascending: false })
                  .limit(FEED_PAGE_SIZE);

                if (!initialRes.error) {
                  return { data: initialRes.data, error: null };
                }

                const coreProfileRes = await supabaseClient
                  .from('nexus_posts')
                  .select(`${NEXUS_POST_LIST_COLUMNS}, profiles:profile_id(${POST_AUTHOR_PROFILE_CORE_COLUMNS})`)
                  .order('created_at', { ascending: false })
                  .limit(FEED_PAGE_SIZE);

                if (!coreProfileRes.error) {
                  return { data: coreProfileRes.data, error: null };
                }

                const fallbackRes = await supabaseClient
                  .from('nexus_posts')
                  .select(NEXUS_POST_LIST_COLUMNS)
                  .order('created_at', { ascending: false })
                  .limit(FEED_PAGE_SIZE);
                if (!fallbackRes.error) {
                  return { data: fallbackRes.data, error: null };
                }

                const minimalRes = await supabaseClient
                  .from('nexus_posts')
                  .select('id, profile_id, content, media_url, reactions, created_at')
                  .order('created_at', { ascending: false })
                  .limit(FEED_PAGE_SIZE);
                return { data: minimalRes.data, error: minimalRes.error };
              },
              30_000
            );

            let data: any[] | null = postsQueryResult.data;
            let error = postsQueryResult.error;

            if (!error && data) {
              feedPageOffsetRef.current = data.length;
              setHasMoreFeed(data.length >= FEED_PAGE_SIZE);
              const deletedPosts = getDeletedPostIdsLocal(userProfile?.id);
              const filteredData = data.filter((item: any) => {
                if (deletedPosts.includes(item.id)) return false;
                if (isBrokenOrDeletedPost(item)) return false;
                try {
                  const postObj = typeof item.data === 'string' ? JSON.parse(item.data) : (item.data || {});
                  if (isBrokenOrDeletedPost(postObj)) return false;
                  if (postObj.visibility === 'private') return false;
                  if (postObj.announce_at) {
                    const releaseMs = Date.parse(postObj.announce_at);
                    if (Number.isFinite(releaseMs) && releaseMs > Date.now()) {
                      return false;
                    }
                  }
                } catch (e) {}
                return true;
              });

              if (filteredData.length > 0) {
                const remoteFeed = filteredData.map((item: any) => {
                  try {
                    const cachedFallback =
                      (storedFeed && storedFeed.find((s: any) => s && s.id === item.id)) ||
                      (defaultFeed && defaultFeed.find((d: any) => d && d.id === item.id)) ||
                      {};
                    const postObj = item.data
                      ? (typeof item.data === 'string' ? JSON.parse(item.data) : item.data)
                      : cachedFallback;

                    const isSelf = Boolean(
                      userProfile?.id &&
                      (userProfile.id === item.profiles?.id ||
                        userProfile.id === item.profile_id ||
                        userProfile.id === postObj.author?.id ||
                        userProfile.id === postObj.authorId ||
                        userProfile.id === postObj.profile_id)
                    );

                    const liveSelfAvatar = isSelf ? currentLiveAvatar : null;

                    const isCreativePost = postObj.workspace_type === 'creative' ||
                      postObj.workspaceType === 'creative' ||
                      postObj.authorRole === 'Creative Pro' ||
                      postObj.author?.role === 'Creative Pro' ||
                      postObj.persona_id?.includes('creative') ||
                      (item.profiles?.account_type === 'creative');

                    const resolvedBandId = item.band_id || postObj.band_id || postObj.bandId || postObj.author?.band_id || null;

                    const isBandPost = !isCreativePost && (
                      Boolean(resolvedBandId) ||
                      postObj.workspace_type === 'band' ||
                      postObj.workspaceType === 'band' ||
                      postObj.authorRole === 'Band / Artist' ||
                      postObj.author?.isBand ||
                      postObj.persona_id?.includes('band') ||
                      (item.profiles?.account_type === 'band')
                    );

                    const isLabelPost = !isCreativePost && !isBandPost && (
                      postObj.workspace_type === 'label' ||
                      postObj.workspaceType === 'label' ||
                      postObj.authorRole === 'Record Label' ||
                      postObj.persona_id?.includes('label') ||
                      (item.profiles?.account_type === 'label')
                    );

                    const isPromoterPost = !isCreativePost && !isBandPost && !isLabelPost && (
                      postObj.workspace_type === 'promoter' ||
                      postObj.workspaceType === 'promoter' ||
                      postObj.authorRole === 'Promoter / Venue' ||
                      postObj.authorRole === 'Promoter' ||
                      postObj.persona_id?.includes('promoter') ||
                      (item.profiles?.account_type === 'promoter')
                    );

                    const resolvedWorkspaceType = isCreativePost ? 'creative' :
                      isBandPost ? 'band' :
                      isLabelPost ? 'label' :
                      isPromoterPost ? 'promoter' :
                      (postObj.workspace_type || (item.profiles?.account_type === 'fan' ? 'fan_only' : 'industry_pro'));

                    const resolvedRole = isCreativePost ? 'Creative Pro' :
                      isBandPost ? 'Band / Artist' :
                      isLabelPost ? 'Record Label' :
                      isPromoterPost ? 'Promoter / Venue' :
                      (postObj.authorRole || postObj.author?.role || (item.profiles?.account_type === 'fan' ? 'FAN' : 'Industry Pro'));

                    const resolvedName = (isBandPost && (postObj.author?.name || postObj.authorName))
                      ? (postObj.author?.name || postObj.authorName)
                      : (isLabelPost && (postObj.author?.name || postObj.authorName))
                      ? (postObj.author?.name || postObj.authorName)
                      : (isCreativePost && (postObj.author?.name || postObj.authorName))
                      ? (postObj.author?.name || postObj.authorName)
                      : (item.profiles?.full_name || item.profiles?.console_handle || postObj.authorName || postObj.author?.name || 'Scene Member');

                    const isNonPersonalEntityPost = isBandPost || isCreativePost || isLabelPost || isPromoterPost;
                    const dedicatedAvatar = postObj.authorAvatar || postObj.author?.avatar;
                    const liveProfileAvatar = item.profiles?.avatar_url || item.profiles?.avatar || item.profiles?.profile_avatar || item.profiles?.profile_image || null;
                    const isCleanPersonal = (val?: string | null) =>
                      Boolean(val && !isPlaceholderAvatarUrl(val) && !isExplicitWorkspaceAssetUrl(val));

                    const resolvedAvatar = !isNonPersonalEntityPost
                      ? ((isCleanPersonal(liveSelfAvatar) ? liveSelfAvatar : null) ||
                        (isCleanPersonal(liveProfileAvatar) ? liveProfileAvatar : null) ||
                        (isCleanPersonal(dedicatedAvatar) ? dedicatedAvatar : undefined))
                      : ((!isPlaceholderAvatarUrl(dedicatedAvatar) ? dedicatedAvatar : null) ||
                        (!isPlaceholderAvatarUrl(liveProfileAvatar) ? liveProfileAvatar : undefined));

                    const cachedDirBands = getCachedSupabaseValue<any[]>('bands:dir:') || [];
                    const matchedDirBand = resolvedBandId
                      ? cachedDirBands.find((b: any) => b?.id && String(b.id) === String(resolvedBandId))
                      : undefined;
                    const profileHandle =
                      item.profiles?.console_handle ||
                      (item.profiles as any)?.username ||
                      (item.profiles as any)?.handle ||
                      postObj.author?.console_handle ||
                      postObj.author?.username ||
                      postObj.author?.handle ||
                      postObj.authorHandle ||
                      undefined;
                    const entitySlug = isBandPost
                      ? (matchedDirBand?.custom_slug ||
                          postObj.author?.custom_slug ||
                          postObj.custom_slug ||
                          item.profiles?.band_metadata?.custom_slug ||
                          undefined)
                      : isLabelPost
                      ? (postObj.author?.custom_slug ||
                          postObj.author?.label_url_slug ||
                          postObj.custom_slug ||
                          (item.profiles as any)?.label_url_slug ||
                          item.profiles?.label_metadata?.custom_slug ||
                          item.profiles?.label_metadata?.label_url_slug ||
                          item.profiles?.label_metadata?.slug ||
                          undefined)
                      : isCreativePost
                      ? (postObj.author?.creative_handle ||
                          item.profiles?.creative_metadata?.creative_handle ||
                          undefined)
                      : undefined;
                    const resolvedAuthorHandle = entitySlug || profileHandle || undefined;
                    const resolvedFullName =
                      item.profiles?.full_name ||
                      postObj.author?.full_name ||
                      postObj.author?.legalName ||
                      postObj.author?.realName ||
                      postObj.legalName ||
                      postObj.realName ||
                      undefined;

                    const author = {
                      ...(postObj.author || {}),
                      id: postObj.author?.id || item.profiles?.id || item.profile_id,
                      ...(resolvedBandId ? { band_id: resolvedBandId } : {}),
                      name: resolvedName,
                      ...(resolvedFullName ? { full_name: resolvedFullName } : {}),
                      ...(profileHandle ? { console_handle: profileHandle, username: (item.profiles as any)?.username || postObj.author?.username || profileHandle } : {}),
                      ...(resolvedAuthorHandle ? { handle: resolvedAuthorHandle } : {}),
                      ...(entitySlug ? { custom_slug: entitySlug } : {}),
                      avatar: resolvedAvatar,
                      role: resolvedRole,
                      workspace_type: resolvedWorkspaceType,
                      workspaceType: resolvedWorkspaceType,
                      isBand: isBandPost,
                      isYou: isSelf
                    };

                    const rxObj = typeof item.reactions === 'object' && item.reactions !== null && !Array.isArray(item.reactions)
                      ? item.reactions
                      : typeof postObj.reactions === 'object' && postObj.reactions !== null && !Array.isArray(postObj.reactions)
                        ? postObj.reactions
                        : { likes: 0, horns: 0, hype: 0, brutal: 0, respect: 0, crushed: 0 };

                    const normalizedReactions = {
                      likes: Number(rxObj.likes || rxObj.thumbs || rxObj.heart || 0),
                      horns: Number(rxObj.horns || 0),
                      hype: Number(rxObj.hype || rxObj.flame || 0),
                      brutal: Number(rxObj.brutal || rxObj.heavy || 0),
                      respect: Number(rxObj.respect || 0),
                      crushed: Number(rxObj.crushed || 0)
                    };

                    const contentText = item.content || postObj.content || postObj.text || '';
                    const rawMediaUrl = (item.media_url !== undefined && item.media_url !== null)
                      ? item.media_url
                      : (postObj.media_url || postObj.mediaUrl || postObj.image || (postObj.images && postObj.images[0]) || null);

                    const resolvedSongData = postObj.songData || postObj.song_data || postObj.attached_song || undefined;
                    const resolvedTapeData = postObj.tapeData || postObj.tape_data || undefined;
                    const resolvedAlbumData = postObj.albumData || postObj.album_data || undefined;
                    const resolvedPollData = postObj.pollData || postObj.poll_data || undefined;
                    const resolvedMerchData = postObj.merchData || postObj.merch_data || undefined;
                    const resolvedEventData = postObj.eventData || postObj.event_data || undefined;
                    const resolvedTourData = postObj.tourData || postObj.tour_data || undefined;
                    const resolvedTicketData = postObj.ticketData || postObj.ticket_data || undefined;
                    const resolvedClassifiedData = postObj.classifiedData || postObj.classified_data || undefined;
                    const resolvedFestivalData = postObj.festivalData || postObj.festival_data || undefined;

                    const ytId = postObj.youtubeId || postObj.youtube_id || extractYouTubeId(postObj.youtubeUrl || postObj.youtube_url || rawMediaUrl || contentText);
                    const ytUrl = postObj.youtubeUrl || postObj.youtube_url || (ytId ? `https://www.youtube.com/watch?v=${ytId}` : null);

                    const resolvedMediaUrl = rawMediaUrl || ytUrl || resolvedTapeData?.audioUrl || resolvedSongData?.audioUrl || null;
                    
                    let imagesArr: string[] = [];
                    if (Array.isArray(postObj.images)) {
                      imagesArr = postObj.images;
                    } else if (resolvedMediaUrl) {
                      imagesArr = [resolvedMediaUrl];
                    }
                    if (rawMediaUrl && !imagesArr.includes(rawMediaUrl)) {
                      imagesArr = [rawMediaUrl, ...imagesArr];
                    }

                    const resolvedBandcampData = postObj.bandcampData || postObj.bandcamp_data || null;
                    const resolvedBandcampUrl = postObj.bandcampUrl || postObj.bandcamp_url || (rawMediaUrl && rawMediaUrl.includes('bandcamp.com') ? rawMediaUrl : null);

                    const parsedPostItem = {
                      ...postObj,
                      id: item.id || postObj.id,
                      profile_id: item.profile_id || postObj.profile_id || postObj.author?.id,
                      ...(resolvedBandId ? { band_id: resolvedBandId } : {}),
                      ...(resolvedAuthorHandle ? { authorHandle: resolvedAuthorHandle } : {}),
                      ...(entitySlug ? { custom_slug: entitySlug } : {}),
                      ...(resolvedFullName ? { legalName: postObj.legalName || resolvedFullName } : {}),
                      workspace_type: resolvedWorkspaceType,
                      workspaceType: resolvedWorkspaceType,
                      timestamp: item.created_at || postObj.timestamp || postObj.created_at || new Date().toISOString(),
                      created_at: item.created_at || postObj.created_at || postObj.timestamp || new Date().toISOString(),
                      content: contentText,
                      image: resolvedMediaUrl,
                      mediaUrl: resolvedMediaUrl,
                      media_url: resolvedMediaUrl,
                      images: imagesArr,
                      youtubeId: ytId || postObj.youtubeId,
                      youtube_id: ytId || postObj.youtube_id,
                      youtubeUrl: ytUrl || postObj.youtubeUrl,
                      youtube_url: ytUrl || postObj.youtube_url,
                      bandcampData: resolvedBandcampData,
                      bandcamp_data: resolvedBandcampData,
                      bandcampUrl: resolvedBandcampUrl,
                      bandcamp_url: resolvedBandcampUrl,
                      tapeData: resolvedTapeData,
                      songData: resolvedSongData,
                      albumData: resolvedAlbumData,
                      pollData: resolvedPollData,
                      merchData: resolvedMerchData,
                      eventData: resolvedEventData,
                      tourData: resolvedTourData,
                      ticketData: resolvedTicketData,
                      classifiedData: resolvedClassifiedData,
                      festivalData: resolvedFestivalData,
                      is_pinned: Boolean(item.is_pinned ?? postObj.is_pinned),
                      reactions: normalizedReactions,
                      likes_count: normalizedReactions.likes,
                      author: author,
                      authorAvatar: resolvedAvatar,
                      type: postObj.type || (resolvedTapeData ? 'tape_share' : resolvedSongData ? 'song' : resolvedPollData ? 'poll' : resolvedMerchData ? 'merch_drop' : 'post')
                    };
                    return mergePostWithReactions(parsedPostItem, userProfile?.id);
                  } catch (err) {
                    console.warn("Failed to parse remote post JSON:", err);
                    return null;
                  }
                }).filter(Boolean) as FeedItem[];

                if (storedFeed && storedFeed.length > 0) {
                  const remoteMap = new Map(remoteFeed.map(p => [p.id, p]));
                  const merged: FeedItem[] = [];

                  remoteFeed.forEach(rp => {
                    const sp = storedFeed.find(s => s.id === rp.id);
                    if (sp) {
                      const combined = {
                        ...rp,
                        reactions: {
                          likes: Math.max(rp.reactions?.likes || 0, sp.reactions?.likes || 0),
                          horns: Math.max(rp.reactions?.horns || 0, sp.reactions?.horns || 0),
                          hype: Math.max(rp.reactions?.hype || 0, sp.reactions?.hype || 0),
                          brutal: Math.max(rp.reactions?.brutal || 0, sp.reactions?.brutal || 0),
                          respect: Math.max(rp.reactions?.respect || 0, sp.reactions?.respect || 0),
                          crushed: Math.max(rp.reactions?.crushed || 0, sp.reactions?.crushed || 0),
                        },
                        user_reactions: sp.user_reactions || rp.user_reactions,
                        user_liked: sp.user_liked ?? rp.user_liked,
                      };
                      combined.likes_count = combined.reactions.likes;
                      merged.push(mergePostWithReactions(combined, userProfile?.id));
                    } else {
                      merged.push(mergePostWithReactions(rp, userProfile?.id));
                    }
                  });

                  storedFeed.forEach(sp => {
                    const isDraftOrOptimistic = sp.id.startsWith('draft_') || sp.id.startsWith('local_') || (sp as any).isOptimistic;
                    if (isDraftOrOptimistic && !remoteMap.has(sp.id) && !deletedPosts.includes(sp.id) && !isBrokenOrDeletedPost(sp)) {
                      merged.push(mergePostWithReactions(sp, userProfile?.id));
                    }
                  });

                  finalFeed = merged.filter(p => !isBrokenOrDeletedPost(p));
                } else {
                  finalFeed = remoteFeed.filter(p => !isBrokenOrDeletedPost(p)).map(p => mergePostWithReactions(p, userProfile?.id));
                }

                // Query global comments and reactions from persistent backend (feed posts & comments already loaded from Supabase)
                try {
                  const globalInteractions = await fetchGlobalInteractions(false, {
                    skipSupabaseFallback: true,
                    activeUserId: userProfile?.id,
                  });
                  if (globalInteractions) {
                    const activeUserId = userProfile?.id || null;

                    finalFeed = finalFeed.map(p => {
                      const serverComments = globalInteractions.comments?.[p.id] || [];
                      const existingComments = Array.isArray(p.comments) ? p.comments : [];
                      const cMap = new Map();
                      existingComments.forEach((c: any) => { if (c?.id) cMap.set(c.id, c); });
                      serverComments.forEach((c: any) => {
                        if (c?.id) {
                          const prev = cMap.get(c.id);
                          if (!prev) {
                            cMap.set(c.id, c);
                          } else {
                            if (prev.edited && !c.edited) {
                              cMap.set(c.id, { ...c, ...prev, edited: true });
                            } else if (!prev.edited && c.edited) {
                              cMap.set(c.id, { ...prev, ...c });
                            } else {
                              cMap.set(c.id, { ...prev, ...c });
                            }
                          }
                        }
                      });
                      const mergedComments = Array.from(cMap.values());

                      const serverRx = globalInteractions.reactions?.[p.id];
                      const userReacts = (serverRx?.user_reactions && activeUserId ? serverRx.user_reactions[activeUserId] : null) || p.user_reactions || {};

                      return {
                        ...p,
                        comments: mergedComments.length > 0 ? mergedComments : p.comments || [],
                        reactions: serverRx?.reactions || p.reactions,
                        likes_count: serverRx?.likes_count ?? p.likes_count,
                        user_reactions: userReacts,
                        user_liked: Boolean(userReacts?.likes)
                      };
                    });
                  }
                } catch (gErr) {
                  console.warn("Notice querying global interactions in feed cache:", gErr);
                }

                // Best-effort query Supabase comments scoped strictly to visible feed post IDs
                try {
                  const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
                  const visiblePostIds = Array.from(
                    new Set(
                      finalFeed
                        .map((p) => String(p.id || '').replace(/^nexus_post_/, ''))
                        .filter((id) => uuidRegex.test(id))
                    )
                  ).slice(0, 50);

                  const commentsCacheKey = `social_post_comments_${visiblePostIds.slice(0, 10).join('_')}_${visiblePostIds.length}`;
                  const { data: commentsRows } = visiblePostIds.length > 0
                    ? await cachedSupabaseQuery(
                        commentsCacheKey,
                        async () =>
                          await supabaseClient
                            .from('nexus_post_comments')
                            .select('id, post_id, user_id, author_name, content, parent_comment_id, created_at')
                            .in('post_id', visiblePostIds)
                            .order('created_at', { ascending: false })
                            .limit(100),
                        45_000
                      )
                    : { data: [] };

                  if (commentsRows && commentsRows.length > 0) {
                    const commentsByPost: Record<string, any[]> = {};
                    commentsRows.forEach((c: any) => {
                      if (!c.post_id) return;
                      if (!commentsByPost[c.post_id]) commentsByPost[c.post_id] = [];
                      const isCurrentViewer = Boolean(userProfile?.id && c.user_id === userProfile.id);
                      const storedAuthor = typeof c.author_name === 'string' && c.author_name.trim() ? c.author_name.trim() : '';
                      const commAuthor = storedAuthor || (isCurrentViewer ? (userProfile?.full_name || userProfile?.name || 'You') : 'Member');
                      const commAvatar = isCurrentViewer ? (userProfile?.avatar_url || userProfile?.avatar || DEFAULT_PERSONAL_AVATAR) : DEFAULT_PERSONAL_AVATAR;
                      commentsByPost[c.post_id].push({
                        id: c.id,
                        post_id: c.post_id,
                        user_id: c.user_id,
                        parent_comment_id: c.parent_comment_id || null,
                        username: commAuthor,
                        author: commAuthor,
                        avatar: commAvatar,
                        userAvatar: commAvatar,
                        text: c.content,
                        content: c.content,
                        time: c.created_at ? new Date(c.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : 'Just now',
                        created_at: c.created_at
                      });
                    });

                    finalFeed = finalFeed.map(p => {
                      const sbComms = commentsByPost[p.id] || [];
                      if (sbComms.length === 0) return p;
                      const currentComms = Array.isArray(p.comments) ? p.comments : [];
                      const cMap = new Map();
                      currentComms.forEach((c: any) => { if (c?.id) cMap.set(c.id, c); });
                      sbComms.forEach((sbC: any) => {
                        if (sbC?.id) {
                          const existing = cMap.get(sbC.id);
                          if (!existing) {
                            cMap.set(sbC.id, sbC);
                          } else {
                            if (existing.edited) {
                              cMap.set(sbC.id, { ...sbC, ...existing, text: existing.text || existing.content, content: existing.text || existing.content });
                            } else {
                              cMap.set(sbC.id, { ...existing, ...sbC, text: sbC.text || existing.text, content: sbC.content || existing.content });
                            }
                          }
                        }
                      });
                      return { ...p, comments: Array.from(cMap.values()) };
                    });
                  }
                } catch (_) {}

                // Query polls scoped strictly to visible feed posts (including user_id for userVotedOptionIndex hydration)
                try {
                  const uuidRegexPolls = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
                  const visiblePollPostIds = Array.from(
                    new Set(
                      finalFeed
                        .map((p) => String(p.id || '').replace(/^nexus_post_/, ''))
                        .filter((id) => uuidRegexPolls.test(id))
                    )
                  ).slice(0, 50);

                  if (visiblePollPostIds.length > 0 && (await hasAuthenticatedSupabaseSession(supabaseClient))) {
                    const pollsCacheKey = `social_polls_scoped_${visiblePollPostIds.slice(0, 8).join('_')}_${visiblePollPostIds.length}`;
                    const { pollsRows, votesRows } = await cachedSupabaseQuery(
                      pollsCacheKey,
                      async () => {
                        const { data: pRows } = await supabaseClient
                          .from('nexus_polls')
                          .select('id, post_id, question, category, is_unbiased, expires_at, options')
                          .in('post_id', visiblePollPostIds)
                          .limit(100);
                        const pollIds = (pRows || []).map((r: any) => r.id).filter(Boolean);
                        let vRows: any[] = [];
                        if (pollIds.length > 0) {
                          const voteRes = await supabaseClient
                            .from('nexus_poll_votes')
                            .select('poll_id, selected_option_index, user_id')
                            .in('poll_id', pollIds)
                            .limit(500);
                          if (!voteRes.error && Array.isArray(voteRes.data)) {
                            vRows = voteRes.data;
                          } else {
                            const fallbackVoteRes = await supabaseClient
                              .from('nexus_poll_votes')
                              .select('poll_id, selected_option_index')
                              .in('poll_id', pollIds)
                              .limit(500);
                            vRows = fallbackVoteRes.data || [];
                          }
                        }
                        return { pollsRows: pRows || [], votesRows: vRows };
                      },
                      60_000
                    );

                    if (pollsRows && pollsRows.length > 0) {
                      const pollsByPost = pollsRows.reduce((acc: Record<string, any>, p: any) => {
                        acc[p.post_id] = p;
                        return acc;
                      }, {});
                      const votesByPoll = votesRows.reduce((acc: Record<string, any[]>, v: any) => {
                        if (!acc[v.poll_id]) acc[v.poll_id] = [];
                        acc[v.poll_id].push(v);
                        return acc;
                      }, {});

                      finalFeed = finalFeed.map(post => {
                        if (pollsByPost[post.id]) {
                          const p = pollsByPost[post.id];
                          const pollVotes = votesByPoll[p.id] || [];
                          const rawOptions = Array.isArray(p.options) ? p.options : [];
                          const optionsWithVotes = rawOptions.map((opt: any, idx: number) => {
                            const optionVotes = pollVotes.filter((v: any) => v.selected_option_index === idx).length;
                            return { ...opt, id: opt.id || `opt_${idx}`, votes: optionVotes };
                          });
                          const myVote = userProfile?.id
                            ? pollVotes.find((v: any) => String(v.user_id || '') === String(userProfile.id))
                            : null;
                          const userVotedOptionIndex = typeof myVote?.selected_option_index === 'number' ? myVote.selected_option_index : undefined;
                          const userVotedOptionId =
                            userVotedOptionIndex !== undefined && optionsWithVotes[userVotedOptionIndex]
                              ? optionsWithVotes[userVotedOptionIndex].id
                              : undefined;

                          return {
                            ...post,
                            type: 'poll',
                            pollData: {
                              pollId: p.id,
                              question: p.question,
                              variant: p.category,
                              isTimed: !p.is_unbiased,
                              expiresAt: p.expires_at,
                              options: optionsWithVotes,
                              totalVotes: pollVotes.length,
                              userVotedOptionIndex,
                              userVotedOptionId,
                            }
                          };
                        }
                        return post;
                      });
                    }
                  }
                } catch (pollErr) {
                  console.warn("Notice querying nexus_polls:", pollErr);
                }

                // Sort posts by descending timestamp
                finalFeed.sort((a: any, b: any) => {
                  const timeA = new Date(a.timestamp || 0).getTime();
                  const timeB = new Date(b.timestamp || 0).getTime();
                  return timeB - timeA;
                });
              } else {
                finalFeed = defaultFeed;
              }
            } else if (!error && !data) {
              finalFeed = defaultFeed;
            }
          } catch (e) {
            console.warn("Failed to sync feed from Supabase", e);
          }
        }

        if (finalFeed.length < 10 && defaultFeed.length > 0) {
          const existingIds = new Set(finalFeed.map((item: any) => item.id));
          const toAppend = defaultFeed
            .filter(item => !existingIds.has(item.id))
            .map(item => mergePostWithReactions(item, userProfile?.id));
          finalFeed = [...finalFeed, ...toAppend];
        }

        finalFeed = finalFeed.map(p => mergePostWithReactions(p, userProfile?.id));

        if (active) {
          _setFeed(finalFeed);
        }

        // One-time async personal avatar recovery (IndexedDB / Storage avatars bucket / Archived Profile Photo)
        // when the signed-in user's personal avatar isn't resolved synchronously yet (e.g., fresh device or mobile).
        const uid = String(userProfile?.id || '').trim();
        if (
          active &&
          uid &&
          uid !== 'guest' &&
          !currentLiveAvatar &&
          !recoveredPersonalAvatarAttemptedUids.has(uid)
        ) {
          recoveredPersonalAvatarAttemptedUids.add(uid);
          (async () => {
            const broadcastRecovered = (url?: string | null): boolean => {
              if (!active || !url) return false;
              const verified = resolvePersonalPortalAvatar(userProfile, url, activeBand);
              if (!verified || isPlaceholderAvatarUrl(verified)) return false;
              try {
                cacheProfileImage(`profile_avatar_${uid}`, verified).catch(() => {});
                if (typeof window !== 'undefined') {
                  localStorage.setItem('nexus_user_avatar', verified);
                  localStorage.setItem('nexus_avatar', verified);
                  window.dispatchEvent(
                    new CustomEvent('nexus_avatar_updated', {
                      detail: { id: uid, avatarUrl: verified, role: 'industry_pro' },
                    })
                  );
                }
              } catch {}
              return true;
            };

            try {
              const [indCache, fanCache, cachedImg] = await Promise.all([
                loadProfileIndexedDBCache('industry_pro', uid).catch(() => null),
                loadProfileIndexedDBCache('fan_only', uid).catch(() => null),
                getCachedProfileImage(`profile_avatar_${uid}`).catch(() => null),
              ]);
              if (broadcastRecovered(indCache?.profileAvatarUrl)) return;
              if (broadcastRecovered(fanCache?.profileAvatarUrl)) return;
              if (broadcastRecovered(cachedImg)) return;
            } catch {}

            const sb = getSupabase();
            if (!sb || !active) return;

            try {
              if (sb.storage?.from) {
                const { data: files } = await sb.storage
                  .from('avatars')
                  .list(uid, { limit: 50, sortBy: { column: 'created_at', order: 'desc' } });
                if (Array.isArray(files) && files.length > 0) {
                  const isImg = (name: string) => /\.(webp|png|jpe?g|gif)$/i.test(name);
                  const candidates = files
                    .filter((f: any) => f?.name && isImg(f.name) && !isExplicitWorkspaceAssetUrl(f.name))
                    .sort((a: any, b: any) => {
                      const aPers = isExplicitPersonalAvatarUrl(a.name) ? 1 : 0;
                      const bPers = isExplicitPersonalAvatarUrl(b.name) ? 1 : 0;
                      if (aPers !== bPers) return bPers - aPers;
                      return (Date.parse(b?.updated_at || b?.created_at || '0') || 0) - (Date.parse(a?.updated_at || a?.created_at || '0') || 0);
                    });
                  for (const file of candidates) {
                    const { data: pub } = sb.storage.from('avatars').getPublicUrl(`${uid}/${file.name}`);
                    if (isValidAvatarImageUrl(pub?.publicUrl) && broadcastRecovered(pub.publicUrl)) {
                      return;
                    }
                  }
                }
              }
            } catch {}

            try {
              const { data: archived } = await sb
                .from('nexus_posts')
                .select('content, media_url, data')
                .eq('profile_id', uid)
                .order('created_at', { ascending: false })
                .limit(25);
              if (Array.isArray(archived)) {
                for (const row of archived) {
                  if (String(row?.content || '').toLowerCase().trim() === 'archived profile photo') {
                    if (broadcastRecovered(row?.media_url)) return;
                  }
                }
                for (const row of archived) {
                  const d = typeof row?.data === 'string' ? (() => { try { return JSON.parse(row.data); } catch { return {}; } })() : (row?.data || {});
                  const ws = String(d?.workspace_type || d?.workspaceType || '').toLowerCase();
                  if (!ws || ws === 'fan' || ws === 'fan_only' || ws === 'industry_pro') {
                    if (broadcastRecovered(d?.author?.avatar || d?.authorAvatar)) return;
                  }
                }
              }
            } catch {}
          })();
        }
      } catch (e) {
        console.warn("Failed to load feed from IndexedDB:", e);
      }
    };

    loadFeed();
    return () => {
      active = false;
    };
  }, [portalRole, userProfile?.active_workspace, resolvedEntityId, userProfile?.id, defaultFeed]);

  // Real-time syncing for posts and comments
  useEffect(() => {
    let active = true;
    let pendingPostPayloads: any[] = [];
    let pendingCommentPayloads: any[] = [];
    let postDebounceTimer: ReturnType<typeof setTimeout> | null = null;
    let commentDebounceTimer: ReturnType<typeof setTimeout> | null = null;

    const flushPostBatch = async () => {
      postDebounceTimer = null;
      if (!active || pendingPostPayloads.length === 0) return;
      const batch = pendingPostPayloads;
      pendingPostPayloads = [];

      const deletedPosts = getDeletedPostIdsLocal(userProfile?.id);
      const upserts: any[] = [];
      const deletes = new Set<string>();

      // Batch-resolve any missing author profiles once per flush instead of N+1 .single() calls
      const profileById = new Map<string, any>();
      const cachedDirProfiles = getCachedSupabaseValue<any[]>('profiles:dir:') || [];
      cachedDirProfiles.forEach((p: any) => {
        if (p?.id) profileById.set(String(p.id), p);
      });

      const missingProfileIds = Array.from(
        new Set(
          batch
            .filter((p) => (p.eventType === 'INSERT' || p.eventType === 'UPDATE') && p.new && !p.new.profiles && p.new.profile_id)
            .map((p) => String(p.new.profile_id))
            .filter((id) => Boolean(id) && !profileById.has(id))
        )
      );

      if (missingProfileIds.length > 0) {
        const supabaseClient = getSupabase();
        if (supabaseClient && (await hasAuthenticatedSupabaseSession(supabaseClient))) {
          try {
            const batchKey = `profiles:batch_ids:${missingProfileIds.slice().sort().join(',')}`;
            const { data: profRows } = await cachedSupabaseQuery(
              batchKey,
              async () =>
                await selectProfilesSafe((cols) =>
                  supabaseClient
                    .from('profiles')
                    .select(cols)
                    .in('id', missingProfileIds)
                    .limit(missingProfileIds.length)
                ),
              60_000
            );
            if (Array.isArray(profRows)) {
              profRows.forEach((prof: any) => {
                if (prof?.id) profileById.set(String(prof.id), prof);
              });
            }
          } catch (_) {}
        }
      }

      for (const payload of batch) {
        if (!active) return;
        if (payload.eventType === 'INSERT' || payload.eventType === 'UPDATE') {
          try {
            const newItem = payload.new;
            if (!newItem) continue;
            let parsedPost = typeof newItem.data === 'string' ? JSON.parse(newItem.data) : (newItem.data || {});

            const profile = newItem.profiles || (newItem.profile_id ? profileById.get(String(newItem.profile_id)) : undefined);

            const isSelf = Boolean(
              userProfile?.id &&
              (userProfile.id === profile?.id ||
                userProfile.id === newItem.profile_id ||
                userProfile.id === parsedPost.author?.id ||
                userProfile.id === parsedPost.authorId ||
                userProfile.id === parsedPost.profile_id)
            );

            const liveSelfAvatar = isSelf
              ? (userProfile?.avatar_url || userProfile?.avatar || userProfile?.profile_avatar || null)
              : null;

            const isCreativePost = parsedPost.workspace_type === 'creative' ||
              parsedPost.workspaceType === 'creative' ||
              parsedPost.authorRole === 'Creative Pro' ||
              parsedPost.author?.role === 'Creative Pro' ||
              parsedPost.persona_id?.includes('creative') ||
              (profile?.account_type === 'creative');

            const isBandPost = !isCreativePost && (
              parsedPost.workspace_type === 'band' ||
              parsedPost.workspaceType === 'band' ||
              parsedPost.authorRole === 'Band / Artist' ||
              parsedPost.author?.isBand ||
              parsedPost.persona_id?.includes('band') ||
              (profile?.account_type === 'band')
            );

            const isLabelPost = !isCreativePost && !isBandPost && (
              parsedPost.workspace_type === 'label' ||
              parsedPost.workspaceType === 'label' ||
              parsedPost.authorRole === 'Record Label' ||
              parsedPost.persona_id?.includes('label') ||
              (profile?.account_type === 'label')
            );

            const isPromoterPost = !isCreativePost && !isBandPost && !isLabelPost && (
              parsedPost.workspace_type === 'promoter' ||
              parsedPost.workspaceType === 'promoter' ||
              parsedPost.authorRole === 'Promoter / Venue' ||
              parsedPost.authorRole === 'Promoter' ||
              parsedPost.persona_id?.includes('promoter') ||
              (profile?.account_type === 'promoter')
            );

            const resolvedWorkspaceType = isCreativePost ? 'creative' :
              isBandPost ? 'band' :
              isLabelPost ? 'label' :
              isPromoterPost ? 'promoter' :
              (parsedPost.workspace_type || (profile?.account_type === 'fan' ? 'fan_only' : 'industry_pro'));

            const resolvedRole = isCreativePost ? 'Creative Pro' :
              isBandPost ? 'Band / Artist' :
              isLabelPost ? 'Record Label' :
              isPromoterPost ? 'Promoter / Venue' :
              (parsedPost.authorRole || parsedPost.author?.role || (profile?.account_type === 'fan' ? 'FAN' : 'Industry Pro'));

            const resolvedName = (isBandPost && (parsedPost.author?.name || parsedPost.authorName))
              ? (parsedPost.author?.name || parsedPost.authorName)
              : (isLabelPost && (parsedPost.author?.name || parsedPost.authorName))
              ? (parsedPost.author?.name || parsedPost.authorName)
              : (isCreativePost && (parsedPost.author?.name || parsedPost.authorName))
              ? (parsedPost.author?.name || parsedPost.authorName)
              : (parsedPost.authorName || parsedPost.author?.name || profile?.console_handle || profile?.full_name || 'Anonymous');

            const dedicatedAvatar = parsedPost.authorAvatar || parsedPost.author?.avatar;
            const resolvedAvatar = (dedicatedAvatar && !dedicatedAvatar.includes('ui-avatars.com'))
              ? dedicatedAvatar
              : (isSelf
                ? (liveSelfAvatar || profile?.avatar_url || profile?.avatar || profile?.profile_avatar || profile?.profile_image || dedicatedAvatar || undefined)
                : (profile?.avatar_url || profile?.avatar || profile?.profile_avatar || profile?.profile_image || dedicatedAvatar || undefined));

            const rtProfileHandle =
              profile?.console_handle ||
              (profile as any)?.username ||
              (profile as any)?.handle ||
              parsedPost.author?.console_handle ||
              parsedPost.author?.username ||
              parsedPost.author?.handle ||
              parsedPost.authorHandle ||
              undefined;
            const rtEntitySlug = isBandPost
              ? (parsedPost.author?.custom_slug || parsedPost.custom_slug || profile?.band_metadata?.custom_slug || undefined)
              : isLabelPost
              ? (parsedPost.author?.custom_slug ||
                  parsedPost.author?.label_url_slug ||
                  parsedPost.custom_slug ||
                  (profile as any)?.label_url_slug ||
                  profile?.label_metadata?.custom_slug ||
                  profile?.label_metadata?.label_url_slug ||
                  undefined)
              : isCreativePost
              ? (parsedPost.author?.creative_handle || profile?.creative_metadata?.creative_handle || undefined)
              : undefined;
            const rtAuthorHandle = rtEntitySlug || rtProfileHandle || undefined;
            const rtFullName =
              profile?.full_name ||
              parsedPost.author?.full_name ||
              parsedPost.author?.legalName ||
              parsedPost.legalName ||
              undefined;

            const author = {
              ...(parsedPost.author || {}),
              id: parsedPost.author?.id || profile?.id || newItem.profile_id,
              name: resolvedName,
              ...(rtFullName ? { full_name: rtFullName } : {}),
              ...(rtProfileHandle ? { console_handle: rtProfileHandle, username: (profile as any)?.username || parsedPost.author?.username || rtProfileHandle } : {}),
              ...(rtAuthorHandle ? { handle: rtAuthorHandle } : {}),
              ...(rtEntitySlug ? { custom_slug: rtEntitySlug } : {}),
              avatar: resolvedAvatar,
              role: resolvedRole,
              workspace_type: resolvedWorkspaceType,
              workspaceType: resolvedWorkspaceType,
              isYou: isSelf
            };

            const contentText = newItem.content || parsedPost.content || parsedPost.text || '';
            const rawMediaUrl = (newItem.media_url !== undefined && newItem.media_url !== null)
              ? newItem.media_url
              : (parsedPost.media_url || parsedPost.mediaUrl || parsedPost.image || (parsedPost.images && parsedPost.images[0]) || null);

            const ytId = parsedPost.youtubeId || parsedPost.youtube_id || extractYouTubeId(parsedPost.youtubeUrl || parsedPost.youtube_url || rawMediaUrl || contentText);
            const ytUrl = parsedPost.youtubeUrl || parsedPost.youtube_url || (ytId ? `https://www.youtube.com/watch?v=${ytId}` : null);

            const resolvedMediaUrl = rawMediaUrl || ytUrl || parsedPost.tapeData?.audioUrl || parsedPost.songData?.audioUrl || null;

            let imagesArr: string[] = [];
            if (Array.isArray(parsedPost.images)) {
              imagesArr = parsedPost.images;
            } else if (resolvedMediaUrl) {
              imagesArr = [resolvedMediaUrl];
            }

            if (rawMediaUrl && !imagesArr.includes(rawMediaUrl)) {
              imagesArr = [rawMediaUrl, ...imagesArr];
            }

            parsedPost = {
              ...parsedPost,
              id: newItem.id || parsedPost.id,
              timestamp: newItem.created_at || parsedPost.timestamp || parsedPost.created_at || new Date().toISOString(),
              created_at: newItem.created_at || parsedPost.created_at || parsedPost.timestamp || new Date().toISOString(),
              content: contentText,
              message: contentText,
              text: contentText,
              image: resolvedMediaUrl,
              image_url: resolvedMediaUrl || undefined,
              mediaUrl: resolvedMediaUrl || undefined,
              media_url: resolvedMediaUrl || undefined,
              images: imagesArr,
              youtubeId: ytId || parsedPost.youtubeId,
              youtube_id: ytId || parsedPost.youtube_id,
              youtubeUrl: ytUrl || parsedPost.youtubeUrl,
              youtube_url: ytUrl || parsedPost.youtube_url,
              tapeData: parsedPost.tapeData,
              songData: parsedPost.songData,
              pollData: parsedPost.pollData,
              merchData: parsedPost.merchData,
              author: author,
              type: parsedPost.type || (parsedPost.tapeData ? 'tape_share' : parsedPost.songData ? 'song' : parsedPost.pollData ? 'poll' : parsedPost.merchData ? 'merch_drop' : 'post')
            };

            if (!deletedPosts.includes(parsedPost.id) && !isBrokenOrDeletedPost(parsedPost)) {
              upserts.push({ parsedPost, contentText, resolvedMediaUrl, imagesArr });
            }
          } catch (e) {}
        } else if (payload.eventType === 'DELETE') {
          const id = payload.old?.id;
          if (id) {
            const postId = String(id).startsWith('nexus_post_') ? String(id).replace('nexus_post_', '') : String(id);
            deletes.add(String(id));
            deletes.add(postId);
          }
        }
      }

      if (!active || (upserts.length === 0 && deletes.size === 0)) return;

      _setFeed(prev => {
        let nextPrev = prev;
        if (nextPrev.some(p => p.id.startsWith('mock_'))) {
          nextPrev = nextPrev.filter(p => !p.id.startsWith('mock_'));
        }
        if (deletes.size > 0) {
          nextPrev = nextPrev.filter(p => !deletes.has(p.id));
        }

        let updated = [...nextPrev];
        for (const { parsedPost, contentText, resolvedMediaUrl, imagesArr } of upserts) {
          let matchIdx = updated.findIndex(p => p.id === parsedPost.id || p.id === `nexus_post_${parsedPost.id}`);

          if (matchIdx === -1) {
            matchIdx = updated.findIndex(p => {
              const sameAuthor = p.author?.name === parsedPost.author?.name || p.author?.isYou;
              const sameContent = (p.content || '').trim() === (parsedPost.content || '').trim();
              const pImg = p.image || p.images?.[0];
              const newImg = parsedPost.image || parsedPost.images?.[0];
              const sameImage = pImg === newImg || !pImg || !newImg;
              const isRecent = p.timestamp === 'Just now' || Math.abs(new Date(p.timestamp || 0).getTime() - new Date(parsedPost.timestamp || 0).getTime()) < 30000;
              return sameAuthor && sameContent && sameImage && isRecent;
            });
          }

          if (matchIdx !== -1) {
            const mergedPost = mergePostWithReactions({
              ...updated[matchIdx],
              ...parsedPost,
              id: parsedPost.id,
              content: contentText,
              message: contentText,
              text: contentText,
              image: resolvedMediaUrl,
              image_url: resolvedMediaUrl || undefined,
              mediaUrl: resolvedMediaUrl || undefined,
              media_url: resolvedMediaUrl || undefined,
              images: imagesArr,
              user_reactions: updated[matchIdx].user_reactions || parsedPost.user_reactions,
              user_liked: updated[matchIdx].user_liked ?? parsedPost.user_liked,
            }, userProfile?.id);
            updated[matchIdx] = mergedPost;
          } else {
            const freshPost = mergePostWithReactions(parsedPost, userProfile?.id);
            updated = [freshPost, ...updated];
          }
        }

        return updated.sort((a: any, b: any) => new Date(b.timestamp || 0).getTime() - new Date(a.timestamp || 0).getTime());
      });
    };

    const flushCommentBatch = () => {
      commentDebounceTimer = null;
      if (!active || pendingCommentPayloads.length === 0) return;
      const batch = pendingCommentPayloads;
      pendingCommentPayloads = [];

      const inserts = batch.filter(p => p.eventType === 'INSERT' && p.new?.post_id).map(p => p.new);
      const deletedCommentIds = new Set(
        batch.filter(p => p.eventType === 'DELETE' && p.old?.id).map(p => p.old.id)
      );
      if (inserts.length === 0 && deletedCommentIds.size === 0) return;

      setFeed(prev => prev.map(post => {
        let nextComments = post.comments || [];
        let changed = false;

        if (deletedCommentIds.size > 0 && nextComments.length > 0) {
          const filtered = nextComments.filter((x: any) => !deletedCommentIds.has(x.id));
          if (filtered.length !== nextComments.length) {
            nextComments = filtered;
            changed = true;
          }
        }

        for (const c of inserts) {
          if (post.id === c.post_id || post.id === `nexus_post_${c.post_id}`) {
            if (nextComments.some((x: any) => x.id === c.id)) continue;
            const isCurrentViewer = Boolean(userProfile?.id && c.user_id === userProfile.id);
            const storedAuthor = typeof c.author_name === 'string' && c.author_name.trim() ? c.author_name.trim() : '';
            const commAuthor = storedAuthor || (isCurrentViewer ? (userProfile?.full_name || userProfile?.name || 'You') : 'Member');
            const commAvatar = isCurrentViewer ? (userProfile?.avatar_url || userProfile?.avatar || DEFAULT_PERSONAL_AVATAR) : DEFAULT_PERSONAL_AVATAR;
            const newComm = {
              id: c.id,
              post_id: c.post_id,
              user_id: c.user_id,
              parent_comment_id: c.parent_comment_id || null,
              username: commAuthor,
              author: commAuthor,
              avatar: commAvatar,
              userAvatar: commAvatar,
              text: c.content,
              content: c.content,
              time: c.created_at ? new Date(c.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : 'Just now',
              timeAgo: c.created_at ? new Date(c.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : 'Just now',
              created_at: c.created_at
            };
            nextComments = [...nextComments, newComm];
            changed = true;
          }
        }

        return changed ? { ...post, comments: nextComments } : post;
      }));
    };

    const unsub1 = subscribeToTable(
      'nexus_posts',
      (payload) => {
        if (!active) return;
        pendingPostPayloads.push(payload);
        if (postDebounceTimer) clearTimeout(postDebounceTimer);
        postDebounceTimer = setTimeout(flushPostBatch, 3000);
      },
      { events: ['INSERT', 'DELETE'] }
    );

    const unsubComments = subscribeToTable(
      'nexus_post_comments',
      (payload) => {
        if (!active) return;
        pendingCommentPayloads.push(payload);
        if (commentDebounceTimer) clearTimeout(commentDebounceTimer);
        commentDebounceTimer = setTimeout(flushCommentBatch, 3000);
      },
      { events: ['INSERT', 'DELETE'] }
    );

    const handlePostDeletedSync = (e: any) => {
      if (!active) return;
      const deletedId = e.detail?.id || e.detail;
      if (deletedId) {
        _setFeed(prev => prev.filter(p => p.id !== deletedId && p.id !== `nexus_post_${deletedId}`));
      }
    };
    window.addEventListener('nexus_post_deleted', handlePostDeletedSync as EventListener);

    const handleReactionSync = (e: any) => {
      if (!active) return;
      const detail = e.detail;
      if (!detail || !detail.postId) return;
      _setFeed(prev => {
        let matched = false;
        const next = prev.map(p => {
          if (p.id === detail.postId) {
            matched = true;
            return {
              ...p,
              reactions: detail.reactions,
              likes_count: detail.likes_count,
              user_liked: detail.user_liked,
              user_reactions: detail.user_reactions,
            };
          }
          return p;
        });
        return matched ? next : prev;
      });
    };

    const handleAvatarUpdateSync = (e: any) => {
      const detail = e.detail;
      const newUrl = detail?.avatarUrl || detail?.avatar_url || detail?.logo_url || detail?.avatar;
      if (!newUrl) return;

      const targetId = String(detail?.id || userProfile?.id || '').trim();
      const targetBandId = String(detail?.bandId || detail?.band_id || '').trim();
      const isBandUpdate = Boolean(targetBandId || detail?.authorRole?.toLowerCase().includes('band'));

      setFeed((prev: FeedItem[]) => prev.map(post => {
        const rawPost = post as any;
        const postAuthorId = String(rawPost.author_id || rawPost.authorId || rawPost.profile_id || rawPost.user_id || post.author?.id || '').trim();
        const postBandId = String(rawPost.band_id || (post.author as any)?.band_id || '').trim();
        const postWorkspace = (rawPost.workspace_type || rawPost.workspaceType || post.author?.workspace_type || post.author?.workspaceType || '').toLowerCase();
        const isBandPost = Boolean(postBandId || postWorkspace === 'band' || post.author?.role === 'Band / Artist' || (post.author as any)?.isBand);

        const isMatch = isBandUpdate
          ? Boolean(isBandPost && ((targetBandId && postBandId === targetBandId) || (targetId && postAuthorId === targetId)))
          : Boolean(!isBandPost && targetId && postAuthorId === targetId);

        if (isMatch) {
          return {
            ...post,
            authorAvatar: newUrl,
            avatar: newUrl,
            avatar_url: newUrl,
            author_avatar: newUrl,
            author: {
              ...(post.author || {}),
              name: post.author?.name || 'Scene Member',
              avatar: newUrl,
              avatar_url: newUrl
            }
          } as FeedItem;
        }
        return post;
      }));
    };

    window.addEventListener('nexus_reaction_updated', handleReactionSync as EventListener);
    window.addEventListener('nexus_avatar_updated', handleAvatarUpdateSync as EventListener);

    return () => {
      active = false;
      if (postDebounceTimer) {
        clearTimeout(postDebounceTimer);
        postDebounceTimer = null;
      }
      if (commentDebounceTimer) {
        clearTimeout(commentDebounceTimer);
        commentDebounceTimer = null;
      }
      if (unsub1) unsub1();
      if (unsubComments) unsubComments();
      window.removeEventListener('nexus_post_deleted', handlePostDeletedSync as EventListener);
      window.removeEventListener('nexus_reaction_updated', handleReactionSync as EventListener);
      window.removeEventListener('nexus_avatar_updated', handleAvatarUpdateSync as EventListener);
    };
  }, [userProfile?.id, setFeed]);

  // Debounced IndexedDB cache persistence (single authoritative writer keyed by resolvedEntityId)
  useEffect(() => {
    if (!feed || feed.length === 0) return;
    const timer = setTimeout(() => {
      saveFeedCache(portalRole, feed, userProfile?.id, resolvedEntityId);
    }, 500);
    return () => clearTimeout(timer);
  }, [feed, portalRole, resolvedEntityId, userProfile?.id]);

  const loadMoreFeedPosts = useCallback(async () => {
    if (isLoadingMoreFeed || !hasMoreFeed) return;
    const supabaseClient = getSupabase();
    if (!supabaseClient) return;

    setIsLoadingMoreFeed(true);
    try {
      const start = feedPageOffsetRef.current;
      const end = start + FEED_PAGE_SIZE - 1;
      const pageRes = await supabaseClient
        .from('nexus_posts')
        .select(`${NEXUS_POST_LIST_COLUMNS}, profiles:profile_id(${POST_AUTHOR_PROFILE_COLUMNS})`)
        .order('created_at', { ascending: false })
        .range(start, end);

      let data: any[] | null = pageRes.data;
      let error = pageRes.error;

      if (error) {
        const coreRes = await supabaseClient
          .from('nexus_posts')
          .select(`${NEXUS_POST_LIST_COLUMNS}, profiles:profile_id(${POST_AUTHOR_PROFILE_CORE_COLUMNS})`)
          .order('created_at', { ascending: false })
          .range(start, end);
        data = coreRes.data;
        error = coreRes.error;
      }

      if (error) {
        const fallbackRes = await supabaseClient
          .from('nexus_posts')
          .select(NEXUS_POST_LIST_COLUMNS)
          .order('created_at', { ascending: false })
          .range(start, end);
        data = fallbackRes.data;
        error = fallbackRes.error;
        if (error) {
          const minimalRes = await supabaseClient
            .from('nexus_posts')
            .select('id, profile_id, content, media_url, reactions, created_at')
            .order('created_at', { ascending: false })
            .range(start, end);
          data = minimalRes.data;
          error = minimalRes.error;
        }
      }

      if (!error && Array.isArray(data)) {
        feedPageOffsetRef.current = start + data.length;
        setHasMoreFeed(data.length >= FEED_PAGE_SIZE);
        const deletedPosts = getDeletedPostIdsLocal(userProfile?.id);

        const nextItems = data
          .filter((item: any) => {
            if (!item || deletedPosts.includes(item.id) || isBrokenOrDeletedPost(item)) return false;
            try {
              const postObj = typeof item.data === 'string' ? JSON.parse(item.data) : (item.data || {});
              if (isBrokenOrDeletedPost(postObj) || postObj.visibility === 'private') return false;
            } catch (_) {}
            return true;
          })
          .map((item: any) => {
            let postObj: any = {};
            try {
              postObj = item.data
                ? (typeof item.data === 'string' ? JSON.parse(item.data) : item.data)
                : {};
            } catch (_) {
              postObj = {};
            }

            const resolvedBandId = item.band_id || postObj.band_id || postObj.bandId || postObj.author?.band_id || null;
            const resolvedWorkspaceType =
              postObj.workspace_type ||
              postObj.workspaceType ||
              (resolvedBandId ? 'band' : (item.profiles?.account_type === 'fan' ? 'fan_only' : 'industry_pro'));
            const isBandPost = resolvedWorkspaceType === 'band' || Boolean(resolvedBandId) || postObj.author?.isBand;

            const contentText = item.content || postObj.content || postObj.text || '';
            const rawMediaUrl =
              item.media_url ??
              postObj.media_url ??
              postObj.mediaUrl ??
              postObj.image ??
              (Array.isArray(postObj.images) ? postObj.images[0] : null) ??
              null;

            const resolvedSongData = postObj.songData || postObj.song_data || postObj.attached_song || undefined;
            const resolvedTapeData = postObj.tapeData || postObj.tape_data || undefined;
            const resolvedAlbumData = postObj.albumData || postObj.album_data || undefined;
            const resolvedPollData = postObj.pollData || postObj.poll_data || undefined;
            const resolvedMerchData = postObj.merchData || postObj.merch_data || undefined;
            const resolvedEventData = postObj.eventData || postObj.event_data || undefined;
            const resolvedTourData = postObj.tourData || postObj.tour_data || undefined;
            const resolvedTicketData = postObj.ticketData || postObj.ticket_data || undefined;
            const resolvedBandcampData = postObj.bandcampData || postObj.bandcamp_data || null;
            const resolvedBandcampUrl = postObj.bandcampUrl || postObj.bandcamp_url || (rawMediaUrl && String(rawMediaUrl).includes('bandcamp.com') ? rawMediaUrl : null);

            const ytId = postObj.youtubeId || postObj.youtube_id || extractYouTubeId(postObj.youtubeUrl || postObj.youtube_url || rawMediaUrl || contentText);
            const ytUrl = postObj.youtubeUrl || postObj.youtube_url || (ytId ? `https://www.youtube.com/watch?v=${ytId}` : null);
            const resolvedMediaUrl = rawMediaUrl || ytUrl || resolvedTapeData?.audioUrl || resolvedSongData?.audioUrl || null;

            let imagesArr: string[] = Array.isArray(postObj.images) ? [...postObj.images] : (resolvedMediaUrl ? [resolvedMediaUrl] : []);
            if (rawMediaUrl && !imagesArr.includes(rawMediaUrl)) {
              imagesArr = [rawMediaUrl, ...imagesArr];
            }

            const rxObj =
              typeof item.reactions === 'object' && item.reactions !== null && !Array.isArray(item.reactions)
                ? item.reactions
                : typeof postObj.reactions === 'object' && postObj.reactions !== null && !Array.isArray(postObj.reactions)
                  ? postObj.reactions
                  : { likes: 0, horns: 0, hype: 0, brutal: 0, respect: 0, crushed: 0 };
            const normalizedReactions = {
              likes: Number(rxObj.likes || rxObj.thumbs || rxObj.heart || 0),
              horns: Number(rxObj.horns || 0),
              hype: Number(rxObj.hype || rxObj.flame || 0),
              brutal: Number(rxObj.brutal || rxObj.heavy || 0),
              respect: Number(rxObj.respect || 0),
              crushed: Number(rxObj.crushed || 0),
            };

            const isSelfItem = Boolean(
              userProfile?.id &&
              (String(item.profile_id || '') === String(userProfile.id) ||
                String(item.profiles?.id || '') === String(userProfile.id) ||
                String(postObj.author?.id || '') === String(userProfile.id))
            );
            const liveSelfAvatarPage = isSelfItem
              ? resolvePersonalPortalAvatar(userProfile, undefined, activeBand)
              : null;
            const liveProfileAvatar = item.profiles?.avatar_url || item.profiles?.avatar || item.profiles?.profile_avatar;
            const dedicatedAvatar = postObj.authorAvatar || postObj.author?.avatar;
            const isCleanPersonalPage = (val?: string | null) =>
              Boolean(val && !isPlaceholderAvatarUrl(val) && !isExplicitWorkspaceAssetUrl(val));
            const resolvedAvatar = isBandPost
              ? ((!isPlaceholderAvatarUrl(dedicatedAvatar) ? dedicatedAvatar : null) ||
                (!isPlaceholderAvatarUrl(liveProfileAvatar) ? liveProfileAvatar : undefined))
              : ((isCleanPersonalPage(liveSelfAvatarPage) ? liveSelfAvatarPage : null) ||
                (isCleanPersonalPage(liveProfileAvatar) ? liveProfileAvatar : null) ||
                (isCleanPersonalPage(dedicatedAvatar) ? dedicatedAvatar : undefined));

            const pageCachedBands = getCachedSupabaseValue<any[]>('bands:dir:') || [];
            const pageMatchedBand = resolvedBandId
              ? pageCachedBands.find((b: any) => b?.id && String(b.id) === String(resolvedBandId))
              : undefined;
            const pageProfileHandle =
              item.profiles?.console_handle ||
              (item.profiles as any)?.username ||
              (item.profiles as any)?.handle ||
              postObj.author?.console_handle ||
              postObj.author?.username ||
              postObj.author?.handle ||
              postObj.authorHandle ||
              undefined;
            const pageEntitySlug = isBandPost
              ? (pageMatchedBand?.custom_slug ||
                  postObj.author?.custom_slug ||
                  postObj.custom_slug ||
                  item.profiles?.band_metadata?.custom_slug ||
                  undefined)
              : resolvedWorkspaceType === 'label'
              ? (postObj.author?.custom_slug ||
                  postObj.author?.label_url_slug ||
                  postObj.custom_slug ||
                  (item.profiles as any)?.label_url_slug ||
                  item.profiles?.label_metadata?.custom_slug ||
                  item.profiles?.label_metadata?.label_url_slug ||
                  undefined)
              : undefined;
            const pageAuthorHandle = pageEntitySlug || pageProfileHandle || undefined;
            const pageFullName =
              item.profiles?.full_name ||
              postObj.author?.full_name ||
              postObj.author?.legalName ||
              postObj.legalName ||
              undefined;

            const parsedPostItem: any = {
              ...postObj,
              id: item.id,
              profile_id: item.profile_id || postObj.profile_id || postObj.author?.id,
              ...(resolvedBandId ? { band_id: resolvedBandId } : {}),
              ...(pageAuthorHandle ? { authorHandle: pageAuthorHandle } : {}),
              ...(pageEntitySlug ? { custom_slug: pageEntitySlug } : {}),
              ...(pageFullName ? { legalName: postObj.legalName || pageFullName } : {}),
              workspace_type: resolvedWorkspaceType,
              workspaceType: resolvedWorkspaceType,
              timestamp: item.created_at || postObj.timestamp || new Date().toISOString(),
              created_at: item.created_at || postObj.created_at || new Date().toISOString(),
              content: contentText,
              image: resolvedMediaUrl,
              mediaUrl: resolvedMediaUrl,
              media_url: resolvedMediaUrl,
              images: imagesArr,
              youtubeId: ytId || undefined,
              youtube_id: ytId || undefined,
              youtubeUrl: ytUrl || undefined,
              youtube_url: ytUrl || undefined,
              bandcampData: resolvedBandcampData,
              bandcamp_data: resolvedBandcampData,
              bandcampUrl: resolvedBandcampUrl,
              bandcamp_url: resolvedBandcampUrl,
              songData: resolvedSongData,
              tapeData: resolvedTapeData,
              albumData: resolvedAlbumData,
              pollData: resolvedPollData,
              merchData: resolvedMerchData,
              eventData: resolvedEventData,
              tourData: resolvedTourData,
              ticketData: resolvedTicketData,
              is_pinned: Boolean(item.is_pinned ?? postObj.is_pinned),
              reactions: normalizedReactions,
              likes_count: normalizedReactions.likes,
              authorAvatar: resolvedAvatar,
              author: {
                ...(postObj.author || {}),
                id: postObj.author?.id || item.profiles?.id || item.profile_id,
                ...(resolvedBandId ? { band_id: resolvedBandId } : {}),
                name: isBandPost
                  ? (postObj.author?.name || postObj.authorName || item.profiles?.full_name || 'Scene Band')
                  : (item.profiles?.full_name || item.profiles?.console_handle || postObj.author?.name || postObj.authorName || 'Scene Member'),
                ...(pageFullName ? { full_name: pageFullName } : {}),
                ...(pageProfileHandle ? { console_handle: pageProfileHandle, username: (item.profiles as any)?.username || postObj.author?.username || pageProfileHandle } : {}),
                ...(pageAuthorHandle ? { handle: pageAuthorHandle } : {}),
                ...(pageEntitySlug ? { custom_slug: pageEntitySlug } : {}),
                avatar: resolvedAvatar,
                role: postObj.author?.role || postObj.authorRole || (isBandPost ? 'Band / Artist' : (item.profiles?.account_type === 'fan' ? 'FAN' : 'Industry Pro')),
                workspace_type: resolvedWorkspaceType,
                workspaceType: resolvedWorkspaceType,
                isBand: isBandPost,
              },
              type: postObj.type || (resolvedTapeData ? 'tape_share' : resolvedSongData ? 'song' : resolvedPollData ? 'poll' : resolvedMerchData ? 'merch_drop' : 'post'),
            };
            return mergePostWithReactions(parsedPostItem, userProfile?.id);
          });

        if (nextItems.length > 0) {
          _setFeed((prev) => {
            const seen = new Set(prev.map((p) => p.id));
            const appended = nextItems.filter((item) => !seen.has(item.id));
            return [...prev, ...appended];
          });
        }
      }
    } catch (e) {
      console.warn('Error loading next page of feed posts:', e);
    } finally {
      setIsLoadingMoreFeed(false);
    }
  }, [hasMoreFeed, isLoadingMoreFeed, userProfile?.id]);

  return {
    feed,
    setFeed,
    _setFeed,
    loadMoreFeedPosts,
    hasMoreFeed,
    isLoadingMoreFeed,
  };
}
