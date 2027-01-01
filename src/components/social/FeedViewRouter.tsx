import React, { useState, useEffect, useMemo, Suspense } from 'react';
import { TimelineFeed } from './TimelineFeed';
import { FeedFilterBar } from './feed/FeedFilterBar';
import {
  PostComposerTrigger,
  CompactComposerTriggerBar,
  ENABLE_COMPACT_COMPOSER_STRIP_AB_TEST,
  type CompactComposerTriggerBarProps,
  StoriesBar,
  WelcomeStarterCard,
} from '../feed';
import { lazyWithRetry } from '../../utils/lazyWithRetry';

const StorefrontView = lazyWithRetry(() =>
  import('./StorefrontView').then((m) => ({ default: m.StorefrontView }))
);
const InboxTerminal = lazyWithRetry(() =>
  import('../messaging/InboxTerminal').then((m) => ({ default: m.InboxTerminal }))
);
const CreatePostCard = lazyWithRetry(() =>
  import('./CreatePostCard').then((m) => ({ default: m.CreatePostCard }))
);
const PhotoPitView = lazyWithRetry(() =>
  import('./PhotoPitView').then((m) => ({ default: m.PhotoPitView }))
);
const ForumView = lazyWithRetry(() =>
  import('./ForumView').then((m) => ({ default: m.ForumView }))
);
const ClipsView = lazyWithRetry(() =>
  import('./ClipsView').then((m) => ({ default: m.ClipsView }))
);
const CreatePostModal = lazyWithRetry(() =>
  import('../feed/CreatePostModal').then((m) => ({ default: m.CreatePostModal }))
);

const LazyTabFallback = () => (
  <div className="py-12 flex items-center justify-center">
    <div className="w-6 h-6 border-2 border-purple-500 border-t-transparent rounded-full animate-spin" />
  </div>
);
import { formatPostTimestamp } from '../../utils/socialFeedUtils';
import { mergePostWithReactions } from './utils/reactionStore';
import {
  resolveCreativeLogo,
  resolveCreativeName,
  resolvePromoterLogo,
  resolvePromoterName,
  resolveBandLogo,
  resolveBandName,
  resolveLabelLogo,
  isLabelAvatarUrl,
  isPromoterAvatarUrl,
  isCreativeAvatarUrl,
  isPlaceholderAvatarUrl,
  DEFAULT_PERSONAL_AVATAR,
} from '../../utils/bandProfileUtils';
import { resolvePersonalPortalAvatar } from './navigation/SwipableWorkspaceEntityCard';
import { generateValidUUID } from '../../services/postInteractionsService';
import { isProfileFollowedGlobally } from '../../utils/followSyncService';
import { resolveConnectedTourForPost } from '../../utils/showDisplayUtils';
import { executeWithSchemaResilience } from '../../supabase';
import { useSessionStore } from '../../store/useSessionStore';
import {
  filterPostsByFeedScope,
  getSceneCategoryLabel,
  loadFeedScopeOffline,
  loadSceneCategoryOffline,
  normalizeSceneCategory,
  saveFeedScopeOffline,
  saveSceneCategoryOffline,
  type FeedScope,
  type SceneCategoryId,
} from '../../utils/sceneCategories';

/**
 * Reads the real stored workspace avatar columns/metadata on a hydrated public.profiles row
 * for non-self Creative, Promoter, or Label posts.
 */
export function resolveMatchedProfileWorkspaceAvatar(
  kind: 'creative' | 'promoter' | 'label',
  matchedProfile: any
): string | undefined {
  if (!matchedProfile || typeof matchedProfile !== 'object') return undefined;
  const candidates =
    kind === 'creative'
      ? [
          matchedProfile.creative_avatar,
          matchedProfile.creative_metadata?.avatar_url,
          matchedProfile.creative_metadata?.image,
          matchedProfile.creative_metadata?.logo_url,
          matchedProfile.creative_logo_url,
        ]
      : kind === 'promoter'
      ? [
          matchedProfile.promoter_logo,
          matchedProfile.promoter_metadata?.logo_url,
          matchedProfile.promoter_metadata?.avatar_url,
          matchedProfile.promoter_logo_url,
        ]
      : [
          matchedProfile.label_avatar,
          matchedProfile.label_logo,
          matchedProfile.label_metadata?.logo_url,
          matchedProfile.label_metadata?.avatar_url,
          matchedProfile.label_logo_url,
        ];
  return candidates.find(
    (cand): cand is string =>
      typeof cand === 'string' && cand.trim().length > 0 && !isPlaceholderAvatarUrl(cand)
  );
}

/**
 * Resolves the active workspace identity (Band, Promoter, Creative, Label, or Personal)
 * for reposts and comments so workspace personas never fall back to personal profile fields.
 */
export function resolveWorkspaceFeedActor(
  portalRole: string | undefined,
  activeBand: any,
  userProfile: any,
  liveUserAvatar?: string | null
): {
  actorName: string;
  actorAvatar: string;
  actorRole: string;
  workspaceType: string;
  bandId: string | null;
  isBand: boolean;
} {
  const role = String(portalRole || '').toLowerCase();
  if (role === 'band' && (activeBand?.id || userProfile?.band_id)) {
    const bandId = String(activeBand?.id || userProfile?.band_id);
    return {
      actorName: resolveBandName(activeBand, userProfile) || 'Band',
      actorAvatar:
        resolveBandLogo(activeBand, userProfile) ||
        activeBand?.logo_url ||
        activeBand?.avatar_url ||
        activeBand?.avatar ||
        DEFAULT_PERSONAL_AVATAR,
      actorRole: 'Band / Artist',
      workspaceType: 'band',
      bandId,
      isBand: true,
    };
  }
  if (role === 'promoter') {
    return {
      actorName: resolvePromoterName(userProfile) || 'Promoter',
      actorAvatar: resolvePromoterLogo(userProfile) || DEFAULT_PERSONAL_AVATAR,
      actorRole: 'Promoter / Venue',
      workspaceType: 'promoter',
      bandId: null,
      isBand: false,
    };
  }
  if (role === 'creative') {
    return {
      actorName: resolveCreativeName(userProfile) || 'Creative',
      actorAvatar: resolveCreativeLogo(userProfile) || DEFAULT_PERSONAL_AVATAR,
      actorRole: 'Creative Pro',
      workspaceType: 'creative',
      bandId: null,
      isBand: false,
    };
  }
  if (role === 'label') {
    const labelName = String(
      userProfile?.label_company_name ||
      userProfile?.label_metadata?.company_name ||
      userProfile?.label_metadata?.label_name ||
      userProfile?.label_name ||
      'Record Label'
    ).trim();
    return {
      actorName: labelName || 'Record Label',
      actorAvatar: resolveLabelLogo(userProfile) || DEFAULT_PERSONAL_AVATAR,
      actorRole: 'Record Label',
      workspaceType: 'label',
      bandId: null,
      isBand: false,
    };
  }
  return {
    actorName: userProfile?.full_name || userProfile?.name || 'Member',
    actorAvatar:
      liveUserAvatar ||
      userProfile?.avatar_url ||
      userProfile?.avatar ||
      DEFAULT_PERSONAL_AVATAR,
    actorRole: userProfile?.role || 'Member',
    workspaceType: portalRole || 'industry_pro',
    bandId: null,
    isBand: false,
  };
}

/**
 * Resolves the workspace-scoped scene_category entity target, offline storage key,
 * and current value so Band and Label accounts read/write their own tables instead of profiles.
 */
export function resolveWorkspaceSceneContext(
  portalRole: string | undefined,
  activeBand: any,
  userProfile: any
): {
  scopeKind: 'band' | 'label' | 'profile';
  entityId: string | null;
  offlineKey: string | null;
  currentScene: SceneCategoryId | null;
} {
  const role = String(portalRole || '').toLowerCase();
  if (role === 'band') {
    const bandId = String(activeBand?.id || userProfile?.band_id || '').trim() || null;
    const offlineKey = bandId ? `band:${bandId}` : null;
    const currentScene =
      normalizeSceneCategory(activeBand?.scene_category) ||
      loadSceneCategoryOffline(offlineKey);
    return { scopeKind: 'band', entityId: bandId, offlineKey, currentScene };
  }
  if (role === 'label') {
    const rawLabelId =
      userProfile?.label_id && String(userProfile.label_id) !== String(userProfile?.id || '')
        ? String(userProfile.label_id).trim()
        : '';
    const entityId = rawLabelId || (userProfile?.id ? String(userProfile.id).trim() : null);
    const offlineKey = entityId ? `label:${entityId}` : null;
    const currentScene =
      normalizeSceneCategory(
        userProfile?.label_metadata?.scene_category ||
        userProfile?.label_scene_category ||
        userProfile?.scene_category
      ) || loadSceneCategoryOffline(offlineKey);
    return { scopeKind: 'label', entityId, offlineKey, currentScene };
  }
  const profileId = userProfile?.id ? String(userProfile.id).trim() : null;
  const offlineKey = profileId ? `profile:${profileId}` : null;
  const currentScene =
    normalizeSceneCategory(userProfile?.scene_category) ||
    loadSceneCategoryOffline(offlineKey);
  return { scopeKind: 'profile', entityId: profileId, offlineKey, currentScene };
}

/**
 * Persists a workspace-scoped primary scene selection to public.bands, public.labels, or public.profiles.
 */
export async function persistWorkspaceSceneCategory(params: {
  portalRole: string | undefined;
  activeBand: any;
  userProfile: any;
  nextScene: SceneCategoryId;
  supabase?: any;
  setUserProfile?: React.Dispatch<React.SetStateAction<any>>;
}): Promise<{ scopeKind: 'band' | 'label' | 'profile'; offlineKey: string | null }> {
  const { portalRole, activeBand, userProfile, nextScene, supabase, setUserProfile } = params;
  const ctx = resolveWorkspaceSceneContext(portalRole, activeBand, userProfile);

  if (ctx.offlineKey) {
    saveSceneCategoryOffline(ctx.offlineKey, nextScene);
  }

  if (ctx.scopeKind === 'band') {
    if (supabase && ctx.entityId) {
      await executeWithSchemaResilience(
        async (payload) => supabase.from('bands').update(payload).eq('id', ctx.entityId),
        { scene_category: nextScene }
      );
    }
    if (ctx.entityId && typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('nexus_band_updated', {
          detail: { id: ctx.entityId, scene_category: nextScene },
        })
      );
    }
    return { scopeKind: ctx.scopeKind, offlineKey: ctx.offlineKey };
  }

  if (ctx.scopeKind === 'label') {
    const nextLabelMeta = {
      ...(userProfile?.label_metadata || {}),
      scene_category: nextScene,
    };
    setUserProfile?.((prev: any) =>
      prev ? { ...prev, label_scene_category: nextScene, label_metadata: nextLabelMeta } : prev
    );
    useSessionStore.getState().patchUserProfile({
      label_metadata: nextLabelMeta,
    } as any);
    if (supabase && userProfile?.id) {
      const explicitLabelId =
        userProfile?.label_id && String(userProfile.label_id) !== String(userProfile.id)
          ? String(userProfile.label_id)
          : '';
      if (explicitLabelId) {
        await executeWithSchemaResilience(
          async (payload) => supabase.from('labels').update(payload).eq('id', explicitLabelId),
          { scene_category: nextScene }
        );
      } else {
        await executeWithSchemaResilience(
          async (payload) => supabase.from('labels').update(payload).eq('owner_id', userProfile.id),
          { scene_category: nextScene }
        );
      }
      await executeWithSchemaResilience(
        async (payload) => supabase.from('profiles').update(payload).eq('id', userProfile.id),
        { label_metadata: nextLabelMeta }
      );
    }
    return { scopeKind: ctx.scopeKind, offlineKey: ctx.offlineKey };
  }

  setUserProfile?.((prev: any) => (prev ? { ...prev, scene_category: nextScene } : prev));
  useSessionStore.getState().patchUserProfile({ scene_category: nextScene });
  if (supabase && userProfile?.id) {
    await executeWithSchemaResilience(
      async (payload) => supabase.from('profiles').update(payload).eq('id', userProfile.id),
      { scene_category: nextScene }
    );
  }
  return { scopeKind: ctx.scopeKind, offlineKey: ctx.offlineKey };
}

export {
  PostComposerTrigger,
  CompactComposerTriggerBar,
  ENABLE_COMPACT_COMPOSER_STRIP_AB_TEST,
  type CompactComposerTriggerBarProps,
};

export const FeedViewRouter: React.FC<any> = (props) => {
  const [internalComposerModalOpen, setInternalComposerModalOpen] = useState(false);
  const isComposerModalOpen =
    props.isComposerModalOpen !== undefined ? Boolean(props.isComposerModalOpen) : internalComposerModalOpen;
  const setIsComposerModalOpen = props.setIsComposerModalOpen || setInternalComposerModalOpen;

  const {
    activeBand,
    activeTab,
    setActiveTab,
    userProfile,
    setUserProfile,
    postIdentity,
    setPostIdentity,
    newPostText,
    setNewPostText,
    mediaUrl,
    setMediaUrl,
    selectedMediaFiles,
    setSelectedMediaFiles,
    handleMediaUpload,
    newPostTag,
    setNewPostTag,
    handleCreatePost,
    youtubeUrl,
    setYoutubeUrl,
    taggedVenue,
    setTaggedVenue,
    setShowPollModal,
    pollQuestion,
    setPollQuestion,
    pollVariant,
    setPollVariant,
    pollOptions,
    setPollOptions,
    pollIsTimed,
    setPollIsTimed,
    pollTimerDays,
    setPollTimerDays,
    pollTimerHours,
    setPollTimerHours,
    setShowMerchDropModal,
    merchDropName,
    setMerchDropName,
    merchDropPrice,
    setMerchDropPrice,
    setShowSongModal,
    attachedSong,
    setAttachedSong,
    taggedBands,
    setTaggedBands,
    tapeTitle,
    setTapeTitle,
    tapeBand,
    setTapeBand,
    tapeDate,
    setTapeDate,
    tapeDuration,
    setTapeDuration,
    tapeAudioUrl,
    setTapeAudioUrl,
    tapeAudioFileName,
    isUploadingTapeAudio,
    handleTapeAudioUpload,
    tapeFileInputRef,
    triggerNotification,
    stories,
    setShowUploadStoryModal,
    setActiveStory,
    filterHideTicketPresales,
    filterShowFollowedOnly,
    filterShowMerchDropsOnlyFromFollowed,
    discoverProfiles,
    profileFullLegalName,
    feed,
    setFeed,
    labelPosts,
    setLabelPosts,
    handleReaction,
    handleAddComment,
    setEditingPostId,
    setEditingPostText,
    editingPostImages,
    setEditingPostImages,
    handleSaveEdit,
    handleDeletePost,
    setCheckoutItem,
    setSelectedUserProfile,
    setActiveEventData,
    setIsEventModeActive,
    setBottomSheetOpen,
    handleVotePoll,
    shopBrandFilter,
    setShopBrandFilter,
    portalRole,
    shopSearchQuery,
    setShopSearchQuery,
    shopCategory,
    setShopCategory,
    shopItems,
    setShopItems,
    selectedMerch,
    setSelectedMerch,
    selectedMerchSize,
    setSelectedMerchSize,
    selectedMerchQty,
    setSelectedMerchQty,
    isCheckoutModalOpen,
    setIsCheckoutModalOpen,
    checkoutSuccess,
    setCheckoutSuccess,
    getSupabase,
    profileAvatarUrl,
    allProfiles,
    syncPostToSupabase,
    uploadBase64ToStorage,
    compressImageInSocialFeed,
    triggerPictureViewer,
    clips,
    setClips,
    deleteClip,
    getProfileForUser,
    getPostAuthorDisplayName,
  } = props;

  const rawTab = String(activeTab || '').trim().toLowerCase();
  const effectiveTab =
    rawTab === 'shop' || rawTab === 'forum' || rawTab === 'messages'
      ? rawTab
      : rawTab === 'gallery' || rawTab === 'photopit'
      ? 'gallery'
      : rawTab === 'reels' || rawTab === 'clips'
      ? 'clips'
      : 'feed';

  useEffect(() => {
    if (typeof window === 'undefined') return;
    window.dispatchEvent(
      new CustomEvent('nexus_social_subtab_changed', {
        detail: {
          subTab: effectiveTab,
          ...(effectiveTab !== 'messages' ? { activeThreadId: null } : {}),
        },
      })
    );
  }, [effectiveTab]);

  const [selectedForumThreadId, setSelectedForumThreadId] = useState<string | null>(() => {
    try {
      const sp = new URLSearchParams(window.location.search);
      const t = String(sp.get('thread') || '').trim();
      return t || null;
    } catch {
      return null;
    }
  });
  const [feedSearchQuery, setFeedSearchQuery] = useState<string>('');
  const userScopeKey = String(userProfile?.id || 'guest').trim() || 'guest';
  const bookmarksStorageKey = `nexus_bookmarked_feed_posts_v1_${userScopeKey}`;
  const hiddenPostsStorageKey = `nexus_hidden_posts_v1_${userScopeKey}`;
  const mutedAuthorsStorageKey = `nexus_muted_authors_v1_${userScopeKey}`;

  const [bookmarkedPostIds, setBookmarkedPostIds] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(bookmarksStorageKey);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed.map(String) : [];
    } catch {
      return [];
    }
  });

  const [hiddenPostIds, setHiddenPostIds] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(hiddenPostsStorageKey);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed.map(String) : [];
    } catch {
      return [];
    }
  });

  const [mutedAuthorIds, setMutedAuthorIds] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(mutedAuthorsStorageKey);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed.map(String) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    const syncBookmarks = () => {
      try {
        const raw = localStorage.getItem(bookmarksStorageKey);
        const parsed = raw ? JSON.parse(raw) : [];
        setBookmarkedPostIds(Array.isArray(parsed) ? parsed.map(String) : []);
      } catch {
        setBookmarkedPostIds([]);
      }
    };
    const syncModerationLists = () => {
      try {
        const rawHidden = localStorage.getItem(hiddenPostsStorageKey);
        const parsedHidden = rawHidden ? JSON.parse(rawHidden) : [];
        setHiddenPostIds(Array.isArray(parsedHidden) ? parsedHidden.map(String) : []);
      } catch {
        setHiddenPostIds([]);
      }
      try {
        const rawMuted = localStorage.getItem(mutedAuthorsStorageKey);
        const parsedMuted = rawMuted ? JSON.parse(rawMuted) : [];
        setMutedAuthorIds(Array.isArray(parsedMuted) ? parsedMuted.map(String) : []);
      } catch {
        setMutedAuthorIds([]);
      }
    };
    syncBookmarks();
    syncModerationLists();
    window.addEventListener('nexus_feed_bookmarks_updated', syncBookmarks as EventListener);
    window.addEventListener('storage', syncBookmarks);
    window.addEventListener('storage', syncModerationLists);
    return () => {
      window.removeEventListener('nexus_feed_bookmarks_updated', syncBookmarks as EventListener);
      window.removeEventListener('storage', syncBookmarks);
      window.removeEventListener('storage', syncModerationLists);
    };
  }, [bookmarksStorageKey, hiddenPostsStorageKey, mutedAuthorsStorageKey]);

  const handleToggleFeedBookmark = (postId: string) => {
    const idStr = String(postId || '').trim();
    if (!idStr) return;
    setBookmarkedPostIds((prev) => {
      const exists = prev.includes(idStr);
      const next = exists ? prev.filter((id) => id !== idStr) : [idStr, ...prev];
      try {
        localStorage.setItem(bookmarksStorageKey, JSON.stringify(next));
        window.dispatchEvent(new CustomEvent('nexus_feed_bookmarks_updated', { detail: next }));
      } catch {}
      triggerNotification?.(!exists ? '🔖 Post saved to Saved filter!' : 'Removed post from Saved.');
      return next;
    });
  };

  const handleHidePost = (postId: string) => {
    const idStr = String(postId || '').trim();
    if (!idStr) return;
    setHiddenPostIds((prev) => {
      const next = prev.includes(idStr) ? prev : [idStr, ...prev];
      try {
        localStorage.setItem(hiddenPostsStorageKey, JSON.stringify(next));
      } catch {}
      return next;
    });
    triggerNotification?.('Post hidden from your feed.');
  };

  const handleMuteAuthor = (authorId: string, authorName: string) => {
    const idStr = String(authorId || '').trim();
    if (!idStr) return;
    setMutedAuthorIds((prev) => {
      const next = prev.includes(idStr) ? prev : [idStr, ...prev];
      try {
        localStorage.setItem(mutedAuthorsStorageKey, JSON.stringify(next));
      } catch {}
      return next;
    });
    triggerNotification?.(`Muted posts from ${authorName || 'this author'}.`);
  };

  const handleComposerSubmit = async (e: React.FormEvent) => {
    const offTopicRegex = /(politics|election|vote|candidate|government|president|congress|democrat|republican)/i;
    const pendingFest =
      typeof window !== 'undefined' ? localStorage.getItem('nexus_pending_festival_edition_id') : null;
    const hasComposerPayload = Boolean(
      String(newPostText || '').trim() ||
      (Array.isArray(selectedMediaFiles) && selectedMediaFiles.length > 0) ||
      String(mediaUrl || '').trim() ||
      String(youtubeUrl || '').trim() ||
      attachedSong ||
      String(pollQuestion || '').trim() ||
      String(tapeTitle || '').trim() ||
      String(tapeAudioUrl || '').trim() ||
      String(merchDropName || '').trim() ||
      String(props.eventTitle || '').trim() ||
      String(props.classifiedTitle || '').trim() ||
      pendingFest
    );
    const shouldClose = hasComposerPayload && !offTopicRegex.test(String(newPostText || ''));
    await handleCreatePost(e);
    if (ENABLE_COMPACT_COMPOSER_STRIP_AB_TEST && shouldClose) {
      setIsComposerModalOpen(false);
    }
  };

  const composerProps = {
    roleTheme: props.roleTheme || props.portalRole,
    portalRole: props.portalRole,
    activeBand: props.activeBand,
    bands: props.bands,
    allProfiles,
    discoverProfiles,
    profileFullLegalName: props.profileFullLegalName,
    profileHandle: props.profileHandle,
    profileAvatarUrl: props.profileAvatarUrl,
    userProfile,
    setUserProfile,
    postIdentity,
    setPostIdentity,
    newPostText,
    setNewPostText,
    newPostImageUrl: mediaUrl,
    setNewPostImageUrl: setMediaUrl,
    selectedMediaFiles,
    setSelectedMediaFiles,
    handleMediaUpload,
    newPostCategory: newPostTag,
    setNewPostCategory: setNewPostTag,
    handleCreatePost: handleComposerSubmit,
    availableIdentities: userProfile?.bands || [],
    youtubeUrl,
    setYoutubeUrl,
    taggedVenue,
    setTaggedVenue,
    setShowPollModal,
    pollQuestion,
    setPollQuestion,
    pollVariant,
    setPollVariant,
    pollOptions,
    setPollOptions,
    pollIsTimed,
    setPollIsTimed,
    pollTimerDays,
    setPollTimerDays,
    pollTimerHours,
    setPollTimerHours,
    setShowMerchDropModal,
    merchDropName,
    setMerchDropName,
    merchDropPrice,
    setMerchDropPrice,
    setShowSongModal,
    attachedSong,
    setAttachedSong,
    taggedBands,
    setTaggedBands,
    tapeTitle,
    setTapeTitle,
    tapeBand,
    setTapeBand,
    tapeDate,
    setTapeDate,
    tapeDuration,
    setTapeDuration,
    tapeAudioUrl,
    setTapeAudioUrl,
    tapeAudioFileName,
    isUploadingTapeAudio,
    handleTapeAudioUpload,
    tapeFileInputRef,
    triggerNotification,
    setShowEventModal: props.setShowEventModal,
    eventTitle: props.eventTitle,
    setEventTitle: props.setEventTitle,
    eventType: props.eventType,
    setEventType: props.setEventType,
    eventDate: props.eventDate,
    setEventDate: props.setEventDate,
    eventTime: props.eventTime,
    setEventTime: props.setEventTime,
    eventLocationName: props.eventLocationName,
    setEventLocationName: props.setEventLocationName,
    eventAddress: props.eventAddress,
    setEventAddress: props.setEventAddress,
    eventIsSecret: props.eventIsSecret,
    setEventIsSecret: props.setEventIsSecret,
    eventLineup: props.eventLineup,
    setEventLineup: props.setEventLineup,
    eventFlyerUrl: props.eventFlyerUrl,
    setEventFlyerUrl: props.setEventFlyerUrl,
    eventDescription: props.eventDescription,
    setEventDescription: props.setEventDescription,
    eventCost: props.eventCost,
    setEventCost: props.setEventCost,
    eventTicketUrl: props.eventTicketUrl,
    setEventTicketUrl: props.setEventTicketUrl,
    eventData: props.eventData,
    setEventData: props.setEventData,
    classifiedType: props.classifiedType,
    setClassifiedType: props.setClassifiedType,
    classifiedTitle: props.classifiedTitle,
    setClassifiedTitle: props.setClassifiedTitle,
    classifiedPrice: props.classifiedPrice,
    setClassifiedPrice: props.setClassifiedPrice,
    classifiedCondition: props.classifiedCondition,
    setClassifiedCondition: props.setClassifiedCondition,
    classifiedBrand: props.classifiedBrand,
    setClassifiedBrand: props.setClassifiedBrand,
    classifiedYear: props.classifiedYear,
    setClassifiedYear: props.setClassifiedYear,
    classifiedLocation: props.classifiedLocation,
    setClassifiedLocation: props.setClassifiedLocation,
    classifiedDescription: props.classifiedDescription,
    setClassifiedDescription: props.setClassifiedDescription,
  };

  const [recoveredPersonalAvatar, setRecoveredPersonalAvatar] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onAvatarUpdated = (e: Event) => {
      const detail = (e as CustomEvent)?.detail;
      if (!detail) return;
      const roleLower = String(detail.authorRole || detail.role || '').toLowerCase();
      if (['band', 'promoter', 'creative', 'label'].includes(roleLower)) return;
      if (detail.id && userProfile?.id && String(detail.id) !== String(userProfile.id)) return;
      const candidate = detail.avatarUrl || detail.avatar_url || detail.avatar;
      if (candidate && !isPlaceholderAvatarUrl(candidate)) {
        const verified = resolvePersonalPortalAvatar(userProfile, candidate, activeBand, props.bands);
        if (verified && !isPlaceholderAvatarUrl(verified)) {
          setRecoveredPersonalAvatar(verified);
        }
      }
    };
    window.addEventListener('nexus_avatar_updated', onAvatarUpdated);
    return () => window.removeEventListener('nexus_avatar_updated', onAvatarUpdated);
  }, [userProfile, activeBand, props.bands]);

  const liveUserAvatar = useMemo(() => {
    const isPersonalRole =
      portalRole !== 'label' &&
      portalRole !== 'promoter' &&
      portalRole !== 'creative' &&
      portalRole !== 'band';
    const resolvedFromPortal = resolvePersonalPortalAvatar(
      userProfile,
      recoveredPersonalAvatar || (isPersonalRole ? profileAvatarUrl : null),
      activeBand,
      props.bands
    );
    if (resolvedFromPortal && !isPlaceholderAvatarUrl(resolvedFromPortal)) {
      return resolvedFromPortal;
    }
    const personalAvatarCandidates = [
      recoveredPersonalAvatar,
      isPersonalRole ? profileAvatarUrl : null,
      userProfile?.personal_avatar_url,
      userProfile?.profile_avatar,
      userProfile?.user_avatar,
      userProfile?.avatar_url,
      userProfile?.avatar,
      typeof window !== 'undefined' ? (localStorage.getItem('nexus_user_avatar') || localStorage.getItem('nexus_avatar')) : null,
    ];
    return personalAvatarCandidates.find(
      (cand) =>
        typeof cand === 'string' &&
        cand.trim() &&
        !isPlaceholderAvatarUrl(cand) &&
        !isLabelAvatarUrl(cand, userProfile) &&
        !isPromoterAvatarUrl(cand, userProfile) &&
        !isCreativeAvatarUrl(cand, userProfile)
    );
  }, [portalRole, profileAvatarUrl, recoveredPersonalAvatar, userProfile, activeBand, props.bands]);

  const ownedBandIds = useMemo(() => {
    const ids = new Set<string>();
    const addBand = (b: any) => {
      if (b?.id) ids.add(String(b.id));
    };
    if (activeBand?.id) ids.add(String(activeBand.id));
    (props.bands || []).forEach((b: any) => {
      if (
        userProfile?.id &&
        (String(b?.owner_id || '') === String(userProfile.id) ||
          String(b?.user_id || '') === String(userProfile.id) ||
          String(b?.created_by || '') === String(userProfile.id))
      ) {
        addBand(b);
      }
    });
    if (Array.isArray(userProfile?.bands)) {
      userProfile.bands.forEach(addBand);
    }
    return ids;
  }, [activeBand, props.bands, userProfile]);

  const profilesById = useMemo(() => {
    const map = new Map<string, any>();
    [...(allProfiles || []), ...(discoverProfiles || [])].forEach((p: any) => {
      if (p?.id) map.set(String(p.id), p);
    });
    if (userProfile?.id) {
      map.set(String(userProfile.id), userProfile);
    }
    return map;
  }, [allProfiles, discoverProfiles, userProfile]);

  const bandsById = useMemo(() => {
    const map = new Map<string, any>();
    (props.bands || []).forEach((b: any) => {
      if (b?.id) map.set(String(b.id), b);
    });
    if (activeBand?.id) {
      map.set(String(activeBand.id), activeBand);
    }
    return map;
  }, [props.bands, activeBand]);

  const [feedScope, setFeedScopeState] = useState<FeedScope>(() =>
    loadFeedScopeOffline(userProfile?.id)
  );

  useEffect(() => {
    setFeedScopeState(loadFeedScopeOffline(userProfile?.id));
  }, [userProfile?.id]);

  const [workspaceSceneOverrides, setWorkspaceSceneOverrides] = useState<
    Record<string, SceneCategoryId>
  >({});

  const workspaceSceneContext = useMemo(
    () => resolveWorkspaceSceneContext(portalRole, activeBand, userProfile),
    [
      portalRole,
      activeBand?.id,
      activeBand?.scene_category,
      userProfile?.id,
      userProfile?.band_id,
      userProfile?.label_id,
      userProfile?.scene_category,
      userProfile?.label_scene_category,
      userProfile?.label_metadata?.scene_category,
    ]
  );

  const effectiveUserSceneCategory = useMemo(() => {
    if (
      workspaceSceneContext.offlineKey &&
      workspaceSceneOverrides[workspaceSceneContext.offlineKey]
    ) {
      return workspaceSceneOverrides[workspaceSceneContext.offlineKey];
    }
    return workspaceSceneContext.currentScene;
  }, [workspaceSceneContext, workspaceSceneOverrides]);

  const handleFeedScopeChange = (nextScope: FeedScope) => {
    setFeedScopeState(nextScope);
    saveFeedScopeOffline(userProfile?.id, nextScope);
    if (
      nextScope !== 'following' &&
      (props.activeFeedCategoryFilter === 'followed' || props.activeFeedCategoryFilter === 'following')
    ) {
      props.setActiveFeedCategoryFilter?.('all');
    }
  };

  const handleCategoryFilterChange = (category: string) => {
    props.setActiveFeedCategoryFilter?.(category);
  };

  const handleQuickSelectScene = async (nextScene: SceneCategoryId) => {
    if (workspaceSceneContext.offlineKey) {
      setWorkspaceSceneOverrides((prev) => ({
        ...prev,
        [workspaceSceneContext.offlineKey as string]: nextScene,
      }));
    }
    try {
      await persistWorkspaceSceneCategory({
        portalRole,
        activeBand,
        userProfile,
        nextScene,
        supabase: props.getSupabase?.(),
        setUserProfile,
      });
      const label = getSceneCategoryLabel(nextScene);
      triggerNotification?.(label ? `Primary scene set to ${label}.` : 'Primary scene updated.');
    } catch {
      triggerNotification?.('Primary scene saved locally.');
    }
  };

  const isFilterActive = Boolean(
    (props.activeFeedCategoryFilter && props.activeFeedCategoryFilter !== 'all') ||
    feedScope === 'following' ||
    (feedScope === 'my_scene' && Boolean(effectiveUserSceneCategory)) ||
    feedSearchQuery.trim().length > 0
  );

  const filteredFeed = useMemo(() => {
    const hiddenSet = new Set(hiddenPostIds.map(String));
    const mutedSet = new Set(mutedAuthorIds.map(String));

    const isPostFollowedOrSelf = (post: any): boolean => {
      const rawData =
        typeof post?.data === 'string'
          ? (() => { try { return JSON.parse(post.data); } catch { return {}; } })()
          : (post?.data || {});
      const authorName = String(post?.author?.name || post?.profile?.name || post?.author_name || post?.authorName || '').toLowerCase().trim();
      const authorId = post?.author?.id || post?.author_id || post?.authorId || post?.profile_id || post?.user_id || post?.band_id || rawData.band_id;
      const authorHandle = String(post?.author?.handle || post?.handle || post?.console_handle || '').toLowerCase().trim().replace(/^@/, '');

      const isSelf = Boolean(
        (userProfile?.id && (
          String(post.author?.id || '') === String(userProfile.id) ||
          String(post.profile_id || '') === String(userProfile.id) ||
          String(post.user_id || '') === String(userProfile.id) ||
          String(post.author_id || '') === String(userProfile.id) ||
          String(post.authorId || '') === String(userProfile.id)
        )) ||
        (post.band_id && ownedBandIds.has(String(post.band_id))) ||
        (rawData.band_id && ownedBandIds.has(String(rawData.band_id)))
      );
      if (isSelf) return true;

      const isLocallyFollowed = isProfileFollowedGlobally(
        {
          id: authorId,
          band_id: post?.band_id || rawData.band_id,
          name: authorName,
          band_name: (post?.band_id || rawData.band_id) ? authorName : undefined,
          handle: authorHandle,
          type: (post?.band_id || rawData.band_id) ? 'band' : undefined,
          isBandProfile: Boolean(post?.band_id || rawData.band_id),
        },
        undefined,
        userProfile?.id
      );
      if (isLocallyFollowed) return true;

      const isDiscoverFollowed = (discoverProfiles || []).some((p: any) => {
        if (!p?.followed) return false;
        const pName = String(p?.name || p?.band_name || '').toLowerCase().trim();
        const pHandle = String(p?.handle || '').toLowerCase().trim().replace(/^@/, '');
        const pId = p?.id;
        return (
          (authorId && pId && String(pId) === String(authorId)) ||
          (authorName && pName === authorName) ||
          (authorHandle && pHandle && pHandle === authorHandle)
        );
      });
      if (isDiscoverFollowed) return true;

      const isAllProfilesFollowed = (allProfiles || []).some((p: any) => {
        if (!p?.followed && !p?.is_followed) return false;
        const pName = String(p?.name || p?.full_name || p?.band_name || '').toLowerCase().trim();
        const pId = p?.id;
        return (
          (authorId && pId && String(pId) === String(authorId)) ||
          (authorName && pName === authorName)
        );
      });
      if (isAllProfilesFollowed) return true;

      return Boolean(
        (authorId && (
          userProfile?.following?.includes(authorId) ||
          userProfile?.followed_artists?.includes(authorId) ||
          userProfile?.saved_bands?.includes(authorId)
        )) ||
        (authorName && userProfile?.following?.some((f: any) => typeof f === 'string' && f.toLowerCase() === authorName))
      );
    };

    const scopeResult = filterPostsByFeedScope({
      posts: feed || [],
      feedScope,
      userSceneCategory: effectiveUserSceneCategory,
      isFollowedOrSelf: isPostFollowedOrSelf,
      lookup: {
        bands: props.bands,
        allProfiles,
        discoverProfiles,
        userProfile,
        activeBand,
      },
    });

    return scopeResult.posts.filter((post: any) => {
      if (!post) return false;
      const postIdStr = String(post.id || '');
      if (hiddenSet.has(postIdStr)) return false;

      const rawData =
        typeof post.data === 'string'
          ? (() => { try { return JSON.parse(post.data); } catch { return {}; } })()
          : (post.data || {});

      const candidateAuthorIds = [
        post.author?.id,
        post.authorId,
        post.author_id,
        post.profile_id,
        post.user_id,
        post.band_id,
        rawData.band_id,
      ]
        .filter(Boolean)
        .map(String);
      if (candidateAuthorIds.some((id) => mutedSet.has(id))) return false;

      // Hide quiet vault uploads / gallery-only items from the public feed
      if (
        post.is_gallery_only === true ||
        post.post_to_feed === false ||
        post.hidden_from_feed === true ||
        post.gallery_only === true ||
        post.is_archived_asset === true ||
        post.content === 'Archived Profile Photo' ||
        post.content === 'Archived Cover Photo' ||
        String(post.content || '').startsWith('Archived ')
      ) {
        return false;
      }

      const resolvedSong = post.songData || post.song_data || post.attached_song || rawData.songData || rawData.song_data || rawData.attached_song;
      const resolvedTape = post.tapeData || post.tape_data || rawData.tapeData || rawData.tape_data;
      const resolvedAlbum = post.albumData || post.album_data || rawData.albumData || rawData.album_data;
      const resolvedEvent = post.eventData || post.event_data || rawData.eventData || rawData.event_data;
      const resolvedTour = post.tourData || post.tour_data || post.tourDates || post.tour_dates || rawData.tourData || rawData.tour_data;
      const resolvedTicket = post.ticketData || post.ticket_data || rawData.ticketData || rawData.ticket_data;
      const resolvedMerch = post.merchData || post.merch_data || post.merchDrop || post.merch_drop || rawData.merchData || rawData.merch_data;
      const resolvedClassified = post.classifiedData || post.classified_data || rawData.classifiedData || rawData.classified_data;

      if (filterHideTicketPresales) {
        const isTicket =
          post.tag?.toLowerCase().includes('ticket') ||
          post.tag?.toLowerCase().includes('presale') ||
          post.content?.toLowerCase().includes('ticket presale') ||
          post.content?.toLowerCase().includes('presale');
        if (isTicket) return false;
      }

      const checkIsFollowedOrSelf = () => {
        const authorName = String(post?.author?.name || post?.profile?.name || post?.author_name || post?.authorName || '').toLowerCase().trim();
        const authorId = post?.author?.id || post?.author_id || post?.authorId || post?.profile_id || post?.user_id || post?.band_id || rawData.band_id;
        const authorHandle = String(post?.author?.handle || post?.handle || post?.console_handle || '').toLowerCase().trim().replace(/^@/, '');

        const isSelf = Boolean(
          (userProfile?.id && (
            String(post.author?.id || '') === String(userProfile.id) ||
            String(post.profile_id || '') === String(userProfile.id) ||
            String(post.user_id || '') === String(userProfile.id) ||
            String(post.author_id || '') === String(userProfile.id) ||
            String(post.authorId || '') === String(userProfile.id)
          )) ||
          (post.band_id && ownedBandIds.has(String(post.band_id))) ||
          (rawData.band_id && ownedBandIds.has(String(rawData.band_id)))
        );
        if (isSelf) return true;

        const isLocallyFollowed = isProfileFollowedGlobally(
          {
            id: authorId,
            band_id: post?.band_id || rawData.band_id,
            name: authorName,
            band_name: (post?.band_id || rawData.band_id) ? authorName : undefined,
            handle: authorHandle,
            type: (post?.band_id || rawData.band_id) ? 'band' : undefined,
            isBandProfile: Boolean(post?.band_id || rawData.band_id),
          },
          undefined,
          userProfile?.id
        );
        if (isLocallyFollowed) return true;

        const isDiscoverFollowed = (discoverProfiles || []).some((p: any) => {
          if (!p?.followed) return false;
          const pName = String(p?.name || p?.band_name || '').toLowerCase().trim();
          const pHandle = String(p?.handle || '').toLowerCase().trim().replace(/^@/, '');
          const pId = p?.id;
          return (
            (authorId && pId && String(pId) === String(authorId)) ||
            (authorName && pName === authorName) ||
            (authorHandle && pHandle && pHandle === authorHandle)
          );
        });
        if (isDiscoverFollowed) return true;

        const isAllProfilesFollowed = (allProfiles || []).some((p: any) => {
          if (!p?.followed && !p?.is_followed) return false;
          const pName = String(p?.name || p?.full_name || p?.band_name || '').toLowerCase().trim();
          const pId = p?.id;
          return (
            (authorId && pId && String(pId) === String(authorId)) ||
            (authorName && pName === authorName)
          );
        });
        if (isAllProfilesFollowed) return true;

        return Boolean(
          (authorId && (
            userProfile?.following?.includes(authorId) ||
            userProfile?.followed_artists?.includes(authorId) ||
            userProfile?.saved_bands?.includes(authorId)
          )) ||
          (authorName && userProfile?.following?.some((f: any) => typeof f === 'string' && f.toLowerCase() === authorName))
        );
      };

      if (filterShowFollowedOnly && !checkIsFollowedOrSelf()) {
        return false;
      }

      if (filterShowMerchDropsOnlyFromFollowed) {
        const isMerch =
          post.tag?.toLowerCase().includes('merch') ||
          post.content?.toLowerCase().includes('merch drop') ||
          post.content?.toLowerCase().includes('merch alert') ||
          Boolean(resolvedMerch) ||
          Boolean(resolvedSong);
        if (isMerch && !checkIsFollowedOrSelf()) {
          return false;
        }
      }

      // 1-Tap Category Filter Chips Logic
      if (props.activeFeedCategoryFilter && props.activeFeedCategoryFilter !== 'all') {
        const filter = props.activeFeedCategoryFilter;
        if (filter === 'tour') {
          const isTour =
            Boolean(resolvedEvent || resolvedTour || resolvedTicket) ||
            ['TOUR DATES', 'GIG', 'EVENT', 'TOUR ANNOUNCEMENT', 'TICKETS', 'PRESALE', 'LIVE EVENT', 'CONCERT'].includes(post.tag?.toUpperCase() || '') ||
            post.tag?.toLowerCase().includes('tour') ||
            post.tag?.toLowerCase().includes('ticket') ||
            post.tag?.toLowerCase().includes('presale') ||
            post.tag?.toLowerCase().includes('show') ||
            post.tag?.toLowerCase().includes('gig') ||
            post.content?.toLowerCase().includes('tour') ||
            post.content?.toLowerCase().includes('ticket') ||
            post.content?.toLowerCase().includes('presale') ||
            post.content?.toLowerCase().includes('live at') ||
            post.type === 'tour' ||
            post.type === 'event';
          if (!isTour) return false;
        } else if (filter === 'merch') {
          const isMerch =
            Boolean(resolvedMerch) ||
            ['MERCH DROP', 'MERCH', 'MERCH ALERT', 'STORE', 'VINYL DROP', 'APPAREL'].includes(post.tag?.toUpperCase() || '') ||
            post.tag?.toLowerCase().includes('merch') ||
            post.tag?.toLowerCase().includes('vinyl') ||
            post.tag?.toLowerCase().includes('cassette') ||
            post.tag?.toLowerCase().includes('shirt') ||
            post.tag?.toLowerCase().includes('hoodie') ||
            post.content?.toLowerCase().includes('merch drop') ||
            post.content?.toLowerCase().includes('merch alert') ||
            post.content?.toLowerCase().includes('merch') ||
            post.content?.toLowerCase().includes('pre-order') ||
            post.type === 'merch';
          if (!isMerch) return false;
        } else if (filter === 'audio') {
          const isAudio =
            Boolean(resolvedSong || resolvedTape || resolvedAlbum || post.audio_url || post.audioUrl) ||
            ['DEMO', 'SONG SHARE', 'LIVE BOOTLEG', 'ALBUM RELEASE', 'AUDIO', 'TRACK', 'CASSETTE', 'SOUNDCHECK'].includes(post.tag?.toUpperCase() || '') ||
            post.tag?.toLowerCase().includes('demo') ||
            post.tag?.toLowerCase().includes('tape') ||
            post.tag?.toLowerCase().includes('audio') ||
            post.tag?.toLowerCase().includes('track') ||
            post.tag?.toLowerCase().includes('bootleg') ||
            post.tag?.toLowerCase().includes('album') ||
            post.tag?.toLowerCase().includes('song') ||
            post.content?.toLowerCase().includes('new single') ||
            post.content?.toLowerCase().includes('demo') ||
            post.content?.toLowerCase().includes('track') ||
            post.content?.toLowerCase().includes('song') ||
            post.content?.toLowerCase().includes('soundboard') ||
            post.type === 'music' ||
            post.type === 'song' ||
            post.type === 'audio';
          if (!isAudio) return false;
        } else if (filter === 'photos') {
          const isPhoto =
            (Array.isArray(post.images) && post.images.length > 0) ||
            (Array.isArray(post.media_urls) && post.media_urls.length > 0) ||
            Boolean(post.image_url || post.imageUrl || post.mediaUrl || post.media_url || post.photo_pit) ||
            ['PHOTO PIT', 'GALLERY', 'PIT SNAP', 'CONCERT PHOTOS', 'PHOTO'].includes(post.tag?.toUpperCase() || '') ||
            post.tag?.toLowerCase().includes('photo') ||
            post.tag?.toLowerCase().includes('gallery') ||
            post.type === 'photo';
          if (!isPhoto) return false;
        } else if (filter === 'bulletin' || filter === 'gear' || filter === 'classifieds') {
          const isBulletin =
            Boolean(resolvedClassified) ||
            post.category === 'gear' ||
            post.category === 'classifieds' ||
            post.type === 'gear' ||
            post.type === 'classifieds' ||
            ['GEAR SWAP', 'CLASSIFIED', 'CLASSIFIEDS', 'BULLETIN', 'GEAR'].includes(post.tag?.toUpperCase() || '');
          if (!isBulletin) return false;
        } else if (filter === 'followed' || filter === 'following') {
          if (!checkIsFollowedOrSelf()) return false;
        } else if (filter === 'saved') {
          if (!bookmarkedPostIds.includes(postIdStr)) return false;
        }
      }

      if (feedSearchQuery.trim()) {
        const q = feedSearchQuery.trim().toLowerCase();
        const haystack = [
          post.content,
          post.message,
          post.author?.name,
          post.authorName,
          post.tag,
          post.location,
          post.venue,
          post.taggedVenue,
          resolvedSong?.title,
          resolvedSong?.band,
          resolvedTape?.title,
          resolvedTape?.band,
          resolvedAlbum?.albumName,
          resolvedAlbum?.band,
          resolvedMerch?.name,
          resolvedEvent?.eventTitle,
          resolvedEvent?.venue,
          resolvedTour?.tourName,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }

      return true;
    }).map((post: any) => {
      const isBoostActive = !!post.is_boosted && !!post.boost_expires_at && new Date(post.boost_expires_at).getTime() > Date.now();
      return { ...post, effective_boost: isBoostActive };
    }).sort((a: any, b: any) => {
      if (a.effective_boost && !b.effective_boost) return -1;
      if (!a.effective_boost && b.effective_boost) return 1;
      return 0;
    });
  }, [
    feed,
    feedScope,
    effectiveUserSceneCategory,
    props.bands,
    activeBand,
    hiddenPostIds,
    mutedAuthorIds,
    filterHideTicketPresales,
    filterShowFollowedOnly,
    filterShowMerchDropsOnlyFromFollowed,
    props.activeFeedCategoryFilter,
    feedSearchQuery,
    bookmarkedPostIds,
    discoverProfiles,
    allProfiles,
    userProfile,
    ownedBandIds,
  ]);

  const postsToPass = useMemo(() => {
    if (filteredFeed.length === 0) {
      if (isFilterActive) return [];
      return (labelPosts || []).map((p: any) =>
        resolveConnectedTourForPost(
          mergePostWithReactions(p, userProfile?.id),
          props.liveEvents,
          userProfile
        )
      );
    }

    return filteredFeed.map((p: any) => {
      const rawData =
        typeof p.data === 'string'
          ? (() => { try { return JSON.parse(p.data); } catch { return {}; } })()
          : (p.data || {});

      const resolvedBandId = p.band_id || p.bandId || rawData.band_id || rawData.bandId || p.author?.band_id || null;
      const resolvedAuthorId = p.author?.id || p.author_id || p.authorId || p.profile_id || p.user_id || rawData.author?.id || rawData.authorId;
      const isIdMatch = Boolean(
        userProfile?.id && (
          String(p.author?.id || '') === String(userProfile.id) ||
          String(p.profile_id || '') === String(userProfile.id) ||
          String(p.user_id || '') === String(userProfile.id) ||
          String(p.authorId || '') === String(userProfile.id) ||
          String(p.author_id || '') === String(userProfile.id)
        )
      );
      const isOwnedBandPost = Boolean(resolvedBandId && ownedBandIds.has(String(resolvedBandId)));
      const isSelf = isIdMatch || isOwnedBandPost;

      const postWorkspace = String(
        p.workspace_type || p.workspaceType || rawData.workspace_type || rawData.workspaceType || p.author?.workspace_type || p.author?.workspaceType || ''
      ).toLowerCase();
      const pAuthorRole = String(p.authorRole || p.author?.role || rawData.authorRole || '').toLowerCase();

      const isBandPost = Boolean(resolvedBandId) || postWorkspace === 'band' || pAuthorRole.includes('artist') || pAuthorRole.includes('band') || Boolean(p.author?.isBand);
      const isLabelPost = !isBandPost && (postWorkspace === 'label' || pAuthorRole.includes('label') || p.author?.type === 'label');
      const isCreativePost = !isBandPost && !isLabelPost && (postWorkspace === 'creative' || pAuthorRole.includes('creative') || pAuthorRole.includes('photographer') || pAuthorRole.includes('media'));
      const isPromoterPost = !isBandPost && !isLabelPost && !isCreativePost && (postWorkspace === 'promoter' || pAuthorRole.includes('promoter') || pAuthorRole.includes('venue'));
      const isExplicitPersonalPost =
        !isBandPost &&
        !isLabelPost &&
        !isCreativePost &&
        !isPromoterPost &&
        (
          postWorkspace === 'industry_pro' ||
          postWorkspace === 'pro' ||
          postWorkspace === 'fan_only' ||
          postWorkspace === 'fan' ||
          postWorkspace === 'user' ||
          pAuthorRole.includes('industry') ||
          pAuthorRole === 'fan' ||
          pAuthorRole === 'fan listener' ||
          pAuthorRole === 'fan supporter' ||
          pAuthorRole === 'member'
        );

      const rawAvatar =
        (typeof p.author?.avatar === 'string' && !isPlaceholderAvatarUrl(p.author.avatar) && p.author.avatar) ||
        (typeof p.authorAvatar === 'string' && !isPlaceholderAvatarUrl(p.authorAvatar) && p.authorAvatar) ||
        (typeof rawData.author?.avatar === 'string' && !isPlaceholderAvatarUrl(rawData.author.avatar) && rawData.author.avatar) ||
        (typeof rawData.authorAvatar === 'string' && !isPlaceholderAvatarUrl(rawData.authorAvatar) && rawData.authorAvatar) ||
        undefined;
      const isGenericUiAvatar = Boolean(!rawAvatar || isPlaceholderAvatarUrl(rawAvatar));

      const matchedProfile = resolvedAuthorId ? profilesById.get(String(resolvedAuthorId)) : undefined;
      const matchedBand = resolvedBandId ? bandsById.get(String(resolvedBandId)) : undefined;

      const liveMatchedProfileAvatar = [
        matchedProfile?.personal_avatar_url,
        matchedProfile?.profile_avatar,
        matchedProfile?.avatar_url,
        matchedProfile?.avatar,
        matchedProfile?.user_avatar,
      ].find(
        (cand) =>
          typeof cand === 'string' &&
          cand.trim() &&
          !isPlaceholderAvatarUrl(cand) &&
          !isLabelAvatarUrl(cand, matchedProfile) &&
          !isPromoterAvatarUrl(cand, matchedProfile) &&
          !isCreativeAvatarUrl(cand, matchedProfile)
      );
      const liveMatchedBandAvatar = [
        matchedBand?.logo_url,
        matchedBand?.avatar_url,
        matchedBand?.avatar,
        matchedBand?.image_url,
      ].find((cand) => typeof cand === 'string' && cand.trim() && !isPlaceholderAvatarUrl(cand));

      let resolvedAuthorAvatar: string | undefined;
      if (isBandPost) {
        resolvedAuthorAvatar =
          liveMatchedBandAvatar ||
          (isOwnedBandPost ? resolveBandLogo(matchedBand || activeBand, userProfile, rawAvatar) : undefined) ||
          (!isGenericUiAvatar ? rawAvatar : undefined) ||
          resolveBandLogo(p, null, rawAvatar) ||
          DEFAULT_PERSONAL_AVATAR;
      } else if (isCreativePost) {
        resolvedAuthorAvatar = isSelf
          ? resolveCreativeLogo(userProfile, rawAvatar)
          : (resolveMatchedProfileWorkspaceAvatar('creative', matchedProfile) || liveMatchedProfileAvatar || (!isGenericUiAvatar ? rawAvatar : undefined) || DEFAULT_PERSONAL_AVATAR);
      } else if (isPromoterPost) {
        resolvedAuthorAvatar = isSelf
          ? resolvePromoterLogo(userProfile, rawAvatar)
          : (resolveMatchedProfileWorkspaceAvatar('promoter', matchedProfile) || liveMatchedProfileAvatar || (!isGenericUiAvatar ? rawAvatar : undefined) || DEFAULT_PERSONAL_AVATAR);
      } else if (isLabelPost) {
        resolvedAuthorAvatar = isSelf
          ? (resolveLabelLogo(userProfile, rawAvatar) || rawAvatar || DEFAULT_PERSONAL_AVATAR)
          : (resolveMatchedProfileWorkspaceAvatar('label', matchedProfile) || liveMatchedProfileAvatar || (!isGenericUiAvatar ? rawAvatar : undefined) || DEFAULT_PERSONAL_AVATAR);
      } else {
        const cleanRawPersonal =
          rawAvatar &&
          !isGenericUiAvatar &&
          !isLabelAvatarUrl(rawAvatar, userProfile) &&
          !isPromoterAvatarUrl(rawAvatar, userProfile) &&
          !isCreativeAvatarUrl(rawAvatar, userProfile)
            ? rawAvatar
            : undefined;
        resolvedAuthorAvatar =
          (isIdMatch && liveUserAvatar) ||
          liveMatchedProfileAvatar ||
          cleanRawPersonal ||
          DEFAULT_PERSONAL_AVATAR;
      }

      const resolvedSongData =
        p.songData || p.song_data || p.attached_song || rawData.songData || rawData.song_data || rawData.attached_song;
      const resolvedAlbumData =
        p.albumData || p.album_data || rawData.albumData || rawData.album_data;
      const resolvedPollData =
        p.pollData || p.poll_data || rawData.pollData || rawData.poll_data;
      const resolvedTapeData =
        p.tapeData || p.tape_data || rawData.tapeData || rawData.tape_data;
      const resolvedTourData =
        p.tourData || p.tour_data || rawData.tourData || rawData.tour_data;
      const resolvedMerchData =
        p.merchData || p.merch_data || rawData.merchData || rawData.merch_data;
      const resolvedTicketData =
        p.ticketData || p.ticket_data || rawData.ticketData || rawData.ticket_data;
      const resolvedEventData =
        p.eventData || p.event_data || rawData.eventData || rawData.event_data;
      const resolvedClassifiedData =
        p.classifiedData || p.classified_data || rawData.classifiedData || rawData.classified_data;
      const resolvedBandcampUrl =
        p.bandcampUrl || p.bandcamp_url || rawData.bandcampUrl || rawData.bandcamp_url;
      const resolvedBandcampData =
        p.bandcampData || p.bandcamp_data || rawData.bandcampData || rawData.bandcamp_data;
      const resolvedYoutubeId =
        p.youtubeId || p.youtube_id || rawData.youtubeId || rawData.youtube_id;
      const resolvedImages =
        (Array.isArray(p.images) && p.images.length > 0 ? p.images : undefined) ||
        (Array.isArray(rawData.images) && rawData.images.length > 0 ? rawData.images : undefined) ||
        (p.image ? [p.image] : p.image_url ? [p.image_url] : rawData.image_url ? [rawData.image_url] : undefined);
      const resolvedImageUrl =
        p.image || p.image_url || rawData.image_url || rawData.image || (resolvedImages && resolvedImages[0]);

      const resolvedCustomSlug = isBandPost
        ? (matchedBand?.custom_slug ||
            (isOwnedBandPost ? activeBand?.custom_slug : undefined) ||
            p.author?.custom_slug ||
            p.custom_slug ||
            rawData.custom_slug ||
            undefined)
        : isLabelPost
        ? (p.author?.custom_slug ||
            p.author?.label_url_slug ||
            p.custom_slug ||
            rawData.custom_slug ||
            matchedProfile?.label_url_slug ||
            matchedProfile?.label_metadata?.custom_slug ||
            matchedProfile?.label_metadata?.label_url_slug ||
            matchedProfile?.label_metadata?.slug ||
            (isSelf ? userProfile?.label_url_slug : undefined) ||
            undefined)
        : undefined;

      const resolvedProfileHandle =
        p.author?.console_handle ||
        p.author?.username ||
        p.author?.handle ||
        p.authorHandle ||
        rawData.authorHandle ||
        matchedProfile?.console_handle ||
        matchedProfile?.username ||
        matchedProfile?.handle ||
        (isIdMatch ? (userProfile?.console_handle || (userProfile as any)?.username || (userProfile as any)?.handle) : undefined) ||
        undefined;

      const resolvedAuthorHandle = resolvedCustomSlug || resolvedProfileHandle || undefined;
      const resolvedLegalOrFullName =
        p.legalName ||
        p.realName ||
        p.author?.full_name ||
        p.author?.legalName ||
        p.author?.realName ||
        matchedProfile?.full_name ||
        (isIdMatch ? userProfile?.full_name : undefined);

      const parsedPost = {
        id: p.id,
        type: p.type || (resolvedSongData ? 'song' : 'post'),
        timestamp: p.timestamp || p.created_at || (p.timeAgo && p.timeAgo !== 'Just now' ? p.timeAgo : undefined) || new Date().toISOString(),
        created_at: p.created_at || p.timestamp || new Date().toISOString(),
        timeAgo: p.timeAgo,
        band_id: resolvedBandId,
        authorId: resolvedAuthorId || (isSelf ? (userProfile?.id || 'current_user') : (p.id ? `author_${p.id}` : 'author_unknown')),
        authorName:
          (isBandPost && (matchedBand?.band_name || matchedBand?.name)) ||
          getPostAuthorDisplayName(p.author || { name: p.authorName || rawData.authorName, legalName: p.legalName || p.realName }),
        authorHandle: resolvedAuthorHandle,
        custom_slug: resolvedCustomSlug,
        legalName: resolvedLegalOrFullName,
        authorAvatar: resolvedAuthorAvatar,
        workspace_type: postWorkspace || (isBandPost ? 'band' : isExplicitPersonalPost ? 'industry_pro' : undefined),
        workspaceType: postWorkspace || (isBandPost ? 'band' : isExplicitPersonalPost ? 'industry_pro' : undefined),
        author: p.author
          ? {
              ...p.author,
              id: p.author.id || resolvedAuthorId,
              band_id: resolvedBandId,
              ...(resolvedLegalOrFullName ? { full_name: p.author.full_name || resolvedLegalOrFullName } : {}),
              ...(resolvedProfileHandle ? { console_handle: p.author.console_handle || resolvedProfileHandle, username: p.author.username || matchedProfile?.username || resolvedProfileHandle } : {}),
              ...(resolvedAuthorHandle ? { handle: p.author.handle || resolvedAuthorHandle } : {}),
              ...(resolvedCustomSlug ? { custom_slug: p.author.custom_slug || resolvedCustomSlug } : {}),
              avatar: resolvedAuthorAvatar || p.author?.avatar,
            }
          : {
              id: resolvedAuthorId,
              band_id: resolvedBandId,
              name: p.authorName || rawData.authorName || 'Member',
              ...(resolvedLegalOrFullName ? { full_name: resolvedLegalOrFullName } : {}),
              ...(resolvedProfileHandle ? { console_handle: resolvedProfileHandle, username: matchedProfile?.username || resolvedProfileHandle } : {}),
              ...(resolvedAuthorHandle ? { handle: resolvedAuthorHandle } : {}),
              ...(resolvedCustomSlug ? { custom_slug: resolvedCustomSlug } : {}),
              avatar: resolvedAuthorAvatar,
            },
        authorRole: p.authorRole || p.author?.role || rawData.authorRole || (
          p.author?.account_type === 'industry pro' || p.author?.account_type === 'industry_pro'
            ? 'Industry Pro'
            : (isBandPost || resolvedAlbumData || p.tag === 'ALBUM RELEASE' ? 'ARTIST' : 'FAN')
        ),
        location: p.location || p.venue || p.scraped_location || p.tagged_venue || rawData.location || p.author?.location || p.author_location,
        taggedVenue: p.taggedVenue || p.tagged_venue || p.venue || resolvedEventData?.venue || resolvedEventData?.locationName || p.festivalData?.venueName || p.festival_data?.venueName || rawData.taggedVenue || '',
        tagged_venue: p.tagged_venue || p.taggedVenue || p.venue || '',
        venue: p.venue || rawData.venue,
        groundedVenue: p.groundedVenue || p.grounded_venue || rawData.groundedVenue,
        grounded_venue: p.grounded_venue || p.groundedVenue || rawData.groundedVenue,
        message: p.content || p.message || rawData.content || rawData.message || '',
        image_url: resolvedImageUrl,
        images: resolvedImages,
        mediaUrl: p.mediaUrl || p.media_url || rawData.mediaUrl || rawData.media_url,
        media_url: p.media_url || p.mediaUrl || rawData.media_url || rawData.mediaUrl,
        youtubeId: resolvedYoutubeId,
        bandcampUrl: resolvedBandcampUrl,
        bandcampData: resolvedBandcampData,
        tag: p.tag || rawData.tag || (resolvedSongData ? 'SONG SHARE' : resolvedAlbumData ? 'ALBUM RELEASE' : resolvedPollData ? 'SLAM DISCUSSION' : resolvedTapeData ? 'LIVE BOOTLEG' : undefined),
        songData: resolvedSongData,
        albumData: resolvedAlbumData,
        pollData: resolvedPollData,
        tapeData: resolvedTapeData,
        tourData: resolvedTourData,
        merchData: resolvedMerchData,
        ticketData: resolvedTicketData,
        eventData: resolvedEventData,
        classifiedData: resolvedClassifiedData,
        classified_data: resolvedClassifiedData,
        festivalData: p.festivalData || p.festival_data || rawData.festivalData || rawData.festival_data,
        category: p.category || rawData.category || resolvedClassifiedData?.listingType,
        isVipExclusive: p.isVipExclusive || p.is_vip_exclusive || rawData.isVipExclusive,
        requiredTier: p.requiredTier || p.required_tier || rawData.requiredTier,
        vipDiscountPct: p.vipDiscountPct || p.vip_discount_pct || rawData.vipDiscountPct,
        likes_count: p.likes || p.likes_count || (Array.isArray(p.reactions) ? p.reactions.reduce((acc: number, r: any) => acc + (r.count || 0), 0) : 0),
        user_liked: p.liked || p.user_liked || false,
        reactions: {
          likes: Array.isArray(p.reactions) ? p.reactions.find((r: any) => ['likes', 'heart', 'thumbs'].includes(r.type))?.count || 0 : p.reactions?.likes || p.reactions?.heart || p.reactions?.thumbs || 0,
          horns: Array.isArray(p.reactions) ? p.reactions.find((r: any) => r.type === 'horns')?.count || 0 : p.reactions?.horns || 0,
          hype: Array.isArray(p.reactions) ? p.reactions.find((r: any) => ['hype', 'flame', 'rocket'].includes(r.type))?.count || 0 : p.reactions?.hype || p.reactions?.flame || p.reactions?.rocket || 0,
          brutal: Array.isArray(p.reactions) ? p.reactions.find((r: any) => ['brutal', 'heavy', 'skull', 'grim'].includes(r.type))?.count || 0 : p.reactions?.brutal || p.reactions?.heavy || p.reactions?.skull || p.reactions?.grim || 0,
          respect: Array.isArray(p.reactions) ? p.reactions.find((r: any) => r.type === 'respect')?.count || 0 : p.reactions?.respect || 0,
          crushed: Array.isArray(p.reactions) ? p.reactions.find((r: any) => r.type === 'crushed')?.count || 0 : p.reactions?.crushed || 0,
        },
        user_reactions: Array.isArray(p.reactions) ? p.reactions.reduce((acc: Record<string, boolean>, r: any) => {
          if (r.active) acc[r.type] = true;
          return acc;
        }, {}) : (p.user_reactions || {}),
        comments: (p.comments || rawData.comments || []).map((c: any) => {
          const cUserId = c.user_id || c.userId || undefined;
          const cBandId = c.band_id || c.bandId || undefined;
          const cBand = cBandId ? bandsById.get(String(cBandId)) : undefined;
          const cProfile = cUserId ? profilesById.get(String(cUserId)) : undefined;
          const isCommentSelf = Boolean(userProfile?.id && cUserId && String(cUserId) === String(userProfile.id));
          const resolvedCommentName =
            (cBand?.name) ||
            (typeof c.author === 'object' ? c.author?.name : undefined) ||
            c.username ||
            c.author ||
            c.author_name ||
            c.name ||
            cProfile?.full_name ||
            cProfile?.name ||
            'Member';
          const resolvedCommentAvatar =
            [
              cBand?.logo_url,
              cBand?.avatar_url,
              cBand?.avatar,
              isCommentSelf && !cBandId ? liveUserAvatar : null,
              cProfile?.personal_avatar_url,
              cProfile?.profile_avatar,
              cProfile?.avatar_url,
              cProfile?.avatar,
              c.avatar,
              c.user_avatar,
              c.author_avatar,
              c.avatar_url,
              c.userAvatar,
            ].find((cand) => typeof cand === 'string' && cand.trim() && !isPlaceholderAvatarUrl(cand)) ||
            DEFAULT_PERSONAL_AVATAR;

          return {
            ...c,
            id: c.id,
            user_id: cUserId,
            userId: cUserId,
            band_id: cBandId || null,
            workspace_type: c.workspace_type || (cBandId ? 'band' : null),
            author: resolvedCommentName,
            author_name: resolvedCommentName,
            username: resolvedCommentName,
            avatar: resolvedCommentAvatar,
            user_avatar: resolvedCommentAvatar,
            userAvatar: resolvedCommentAvatar,
            text: c.content || c.text || '',
            time: c.created_at ? formatPostTimestamp(c.created_at) : (c.time && c.time !== 'Just now' ? c.time : (c.timeAgo && c.timeAgo !== 'Just now' ? c.timeAgo : 'Recently')),
            created_at: c.created_at,
            parent_comment_id: c.parent_comment_id || c.parentCommentId || null,
          };
        }),
        is_pinned: Boolean(p.is_pinned || rawData.is_pinned),
      };

      return resolveConnectedTourForPost(
        mergePostWithReactions(parsedPost, userProfile?.id),
        props.liveEvents,
        userProfile
      );
    });
  }, [
    filteredFeed,
    isFilterActive,
    labelPosts,
    userProfile,
    ownedBandIds,
    profilesById,
    bandsById,
    activeBand,
    liveUserAvatar,
    getPostAuthorDisplayName,
    props.liveEvents,
  ]);

  return (
    <>
          {effectiveTab === 'feed' && (
            <>
              {/* Scene Creator Box (A/B Test: Trigger bar rendered above Upcoming Shows; modal renders full-screen edge-to-edge CreatePostModal) */}
              {ENABLE_COMPACT_COMPOSER_STRIP_AB_TEST ? (
                isComposerModalOpen ? (
                  <Suspense fallback={null}>
                    <CreatePostModal
                      isOpen={isComposerModalOpen}
                      onClose={() => setIsComposerModalOpen(false)}
                      composerProps={composerProps}
                    />
                  </Suspense>
                ) : null
              ) : (
                <div className="max-w-2xl mx-auto px-4 pt-3 pb-0 sm:px-4">
                  <Suspense fallback={<LazyTabFallback />}>
                    <CreatePostCard
                      isFullScreenModal={false}
                      onCloseModal={() => setIsComposerModalOpen(false)}
                      {...(composerProps as any)}
                    />
                  </Suspense>
                </div>
              )}

      {/* Stories Bar */}
      <StoriesBar
        stories={stories}
        portalRole={portalRole}
        activeWorkspace={userProfile?.active_workspace}
        onAddStory={() => setShowUploadStoryModal(true)}
        onSelectStory={(story) => setActiveStory(story)}
      />

      {/* Dynamic Filtered Feed */}
          <div className="max-w-2xl mx-auto pt-2 pb-40 sm:pb-32 px-4">
            <WelcomeStarterCard
              userProfile={userProfile}
              setUserProfile={setUserProfile}
              portalRole={portalRole}
              activeBand={activeBand}
              bands={props.bands}
              feed={feed}
              clips={clips}
              shopItems={shopItems}
              liveEvents={props.liveEvents}
              discoverProfiles={discoverProfiles}
              profileAvatarUrl={profileAvatarUrl}
              profileCoverUrl={props.profileCoverUrl}
              profileBlurb={props.profileBlurb}
              prefPushNotifications={props.prefPushNotifications}
              setPrefPushNotifications={props.setPrefPushNotifications}
              triggerNotification={triggerNotification}
              onFollowBandsAction={() => {
                if (typeof document !== 'undefined') {
                  const searchInput = document.querySelector<HTMLInputElement>(
                    'input[placeholder*="Bands, Venues"]'
                  );
                  if (searchInput) {
                    searchInput.focus();
                    searchInput.scrollIntoView({ behavior: 'smooth', block: 'center' });
                    return;
                  }
                }
                if (props.setLeftDrawerOpen && props.setDrawerCurrentView) {
                  props.setDrawerCurrentView('following');
                  props.setLeftDrawerOpen(true);
                }
              }}
              onCustomizeProfileAction={() => {
                if (props.setLeftDrawerOpen && props.setDrawerCurrentView) {
                  props.setDrawerCurrentView('profile');
                  props.setLeftDrawerOpen(true);
                }
              }}
              onOpenProfileSettingsAction={(section?: string) => {
                if (props.setLeftDrawerOpen && props.setDrawerCurrentView) {
                  props.setDrawerCurrentView('profile');
                  props.setLeftDrawerOpen(true);
                }
                if (typeof window !== 'undefined') {
                  window.dispatchEvent(
                    new CustomEvent('nexus:open-profile-settings', {
                      detail: { section: section || 'birthday' },
                    })
                  );
                }
              }}
              onSelectCirclesAction={() => {
                setActiveTab?.('forum');
                setTimeout(() => {
                  if (typeof window !== 'undefined') {
                    window.dispatchEvent(new CustomEvent('nexus:open-circle-selector'));
                  }
                }, 120);
              }}
              onDropPostAction={() => setIsComposerModalOpen(true)}
              onRsvpShowAction={() => {
                if (props.setShowMapModal) {
                  props.setShowMapModal(true);
                } else if (typeof window !== 'undefined') {
                  window.dispatchEvent(new CustomEvent('nexus:open-events-directory'));
                }
              }}
              onClaimEntityAction={() => {
                if (props.setLeftDrawerOpen && props.setDrawerCurrentView) {
                  props.setDrawerCurrentView('public_entities');
                  props.setLeftDrawerOpen(true);
                }
              }}
              onPublishReleaseAction={() => setIsComposerModalOpen(true)}
            />

            <FeedFilterBar
              portalRole={portalRole}
              activeWorkspace={userProfile?.active_workspace}
              feedSearchQuery={feedSearchQuery}
              onSearchChange={setFeedSearchQuery}
              activeCategoryFilter={props.activeFeedCategoryFilter}
              onCategoryChange={handleCategoryFilterChange}
              feedScope={feedScope}
              onFeedScopeChange={handleFeedScopeChange}
              userSceneCategory={effectiveUserSceneCategory}
              onQuickSelectScene={handleQuickSelectScene}
              onOpenSceneSettings={() => {
                if (props.setLeftDrawerOpen && props.setDrawerCurrentView) {
                  props.setDrawerCurrentView('profile');
                  props.setLeftDrawerOpen(true);
                }
              }}
              savedCount={bookmarkedPostIds.length}
              isFilterActive={isFilterActive}
              filteredCount={filteredFeed.length}
              onResetFilters={() => {
                handleFeedScopeChange('all_nexus');
                props.setActiveFeedCategoryFilter?.('all');
                setFeedSearchQuery('');
              }}
            />

            <TimelineFeed
              posts={postsToPass}
              currentUserId={userProfile?.id}
              currentUserName={userProfile?.name}
              userProfile={userProfile}
              activeBand={activeBand}
              portalRole={portalRole}
              allProfiles={allProfiles}
              bands={props.bands}
              bookmarkedPostIds={bookmarkedPostIds}
              onToggleBookmark={handleToggleFeedBookmark}
              loadMoreFeedPosts={props.loadMoreFeedPosts}
              hasMoreFeed={props.hasMoreFeed}
              isLoadingMoreFeed={props.isLoadingMoreFeed}
              highlightedPostId={props.highlightedPostId}
              onHidePost={handleHidePost}
              onMuteAuthor={handleMuteAuthor}
              onReportPost={(post, reason) => {
                props.handleReportSubmit?.({
                  targetType: 'feed_post',
                  targetId: String(post?.id || ''),
                  targetAuthor: String(post?.authorName || 'Member'),
                  reason,
                  snippet: String(post?.message || '').slice(0, 140),
                });
                triggerNotification?.('🚩 Post reported to scene moderators.');
              }}
              onReportThread={(thread, reason) => {
                props.handleReportSubmit?.({
                  targetType: 'forum_thread',
                  targetId: String(thread?.id || ''),
                  targetAuthor: String(thread?.author || 'User'),
                  reason,
                  snippet: String(thread?.title || thread?.content || '').slice(0, 140),
                });
                triggerNotification?.('🚩 Thread reported to scene moderators.');
              }}
              onShareToTimeline={(sharedPost) => {
                const actor = resolveWorkspaceFeedActor(portalRole, activeBand, userProfile, liveUserAvatar);
                const mintedId = generateValidUUID();
                const repostText = `Reposted from @${sharedPost.authorName}: "${sharedPost.message || ''}"`;
                const newPost: any = {
                  id: mintedId,
                  type: sharedPost.songData ? 'song' : 'post',
                  authorId: userProfile?.id || 'user',
                  author_id: userProfile?.id || 'user',
                  band_id: actor.bandId,
                  workspace_type: actor.workspaceType,
                  authorName: actor.actorName,
                  authorAvatar: actor.actorAvatar,
                  author: {
                    id: userProfile?.id || 'user',
                    band_id: actor.bandId,
                    name: actor.actorName,
                    avatar: actor.actorAvatar,
                    role: actor.actorRole,
                    isBand: actor.isBand,
                    workspace_type: actor.workspaceType,
                  },
                  legal_name: userProfile?.name,
                  timestamp: new Date().toISOString(),
                  created_at: new Date().toISOString(),
                  content: repostText,
                  message: repostText,
                  tag: sharedPost.tag || 'REPOST',
                  images: sharedPost.images,
                  image_url: sharedPost.image_url,
                  image: sharedPost.image_url || sharedPost.image,
                  mediaUrl: sharedPost.mediaUrl,
                  youtubeId: sharedPost.youtubeId,
                  songData: sharedPost.songData,
                  albumData: sharedPost.albumData,
                  merchData: sharedPost.merchData,
                  eventData: sharedPost.eventData,
                  tourData: sharedPost.tourData,
                  ticketData: sharedPost.ticketData,
                  bandcampUrl: sharedPost.bandcampUrl,
                  bandcampData: sharedPost.bandcampData,
                  tapeData: sharedPost.tapeData,
                  pollData: sharedPost.pollData,
                  likes_count: 0,
                  comments: [],
                };
                if (portalRole === 'label') {
                  setLabelPosts((prev: any[]) => [newPost, ...prev]);
                }
                setFeed((prev: any[]) => [newPost, ...prev.filter((item) => item.id !== mintedId)]);
                syncPostToSupabase?.(newPost);
              }}
              onToggleLike={(postId) => {
                handleReaction(postId, 'likes');
                if (portalRole === 'label') {
                  setLabelPosts((prev: any[]) => prev.map(p => p.id === postId ? { ...p, user_liked: !p.user_liked, likes_count: p.user_liked ? Math.max(0, p.likes_count - 1) : p.likes_count + 1 } : p));
                }
              }}
              onEmojiReact={(postId, type) => {
                handleReaction(postId, type);
                if (portalRole === 'label') {
                  setLabelPosts((prev: any[]) => prev.map(p => {
                    if (p.id !== postId) return p;
                    const newReacts = { ...p.user_reactions };
                    Object.keys(newReacts).forEach(k => newReacts[k] = false);
                    newReacts[type] = !p.user_reactions?.[type];
                    return { ...p, user_reactions: newReacts };
                  }));
                }
              }}
              onAddComment={(postId, text, parentCommentId, mediaUrl) => {
                handleAddComment(postId, text, parentCommentId, mediaUrl);
                if (portalRole === 'label') {
                  const actor = resolveWorkspaceFeedActor(portalRole, activeBand, userProfile, liveUserAvatar);
                  setLabelPosts((prev: any[]) => prev.map(p => p.id === postId ? {
                    ...p,
                    comments: [
                      ...(p.comments || []),
                      {
                        id: generateValidUUID(),
                        post_id: postId,
                        user_id: userProfile?.id,
                        parent_comment_id: parentCommentId || null,
                        username: actor.actorName,
                        author: actor.actorName,
                        avatar: actor.actorAvatar,
                        user_avatar: actor.actorAvatar,
                        workspace_type: actor.workspaceType,
                        text,
                        mediaUrl: mediaUrl || null,
                        media_url: mediaUrl || null,
                        time: 'Just now'
                      }
                    ]
                  } : p));
                }
              }}
              onTogglePin={async (postId) => {
                const targetPost = (feed || []).find((p: any) => p.id === postId) || (labelPosts || []).find((p: any) => p.id === postId);
                if (!targetPost) return;
                const targetAuthorId = targetPost.author?.id || targetPost.author_id || targetPost.authorId || targetPost.profile_id || targetPost.user_id;
                const targetBandId = targetPost.band_id || targetPost.bandId || targetPost.data?.band_id;
                const isAdmin = Boolean(
                  userProfile?.is_admin === true ||
                  String(userProfile?.role || '').toLowerCase() === 'admin' ||
                  String(userProfile?.account_type || '').toLowerCase() === 'admin'
                );
                const canPin = Boolean(
                  isAdmin ||
                  (userProfile?.id && targetAuthorId && String(targetAuthorId) === String(userProfile.id)) ||
                  (targetBandId && ownedBandIds.has(String(targetBandId)))
                );
                if (!canPin) {
                  triggerNotification?.('Only the post owner can pin or unpin this transmission.');
                  return;
                }
                const nextPinned = !Boolean(targetPost.is_pinned || targetPost.data?.is_pinned);
                setFeed((prev: any[]) => prev.map(p => p.id === postId ? { ...p, is_pinned: nextPinned } : p));
                if (portalRole === 'label') {
                  setLabelPosts((prev: any[]) => prev.map(p => p.id === postId ? { ...p, is_pinned: nextPinned } : p));
                }
                try {
                  const supabase = getSupabase?.();
                  if (supabase) {
                    const { error } = await supabase
                      .from('nexus_posts')
                      .update({ is_pinned: nextPinned })
                      .eq('id', postId);
                    if (error) {
                      const existingData =
                        typeof targetPost.data === 'string'
                          ? (() => { try { return JSON.parse(targetPost.data); } catch { return {}; } })()
                          : (targetPost.data || {});
                      await supabase
                        .from('nexus_posts')
                        .update({ data: { ...existingData, is_pinned: nextPinned } })
                        .eq('id', postId);
                    }
                  }
                } catch (err) {
                  console.warn('[FeedViewRouter] Failed to persist pin state:', err);
                }
                triggerNotification?.(nextPinned ? '📌 Post pinned to top of feed.' : 'Post unpinned.');
              }}
              onEditPost={(postId, newText, newImages) => {
                setEditingPostId(postId);
                setEditingPostText(newText);
                const resolvedImages = newImages || [];
                const primaryMedia = resolvedImages.length > 0 ? resolvedImages[0] : null;
                if (setEditingPostImages) {
                  setEditingPostImages(resolvedImages);
                }
                handleSaveEdit(postId, newText, resolvedImages);
                setFeed(prev => prev.map(p => p.id === postId ? {
                  ...p,
                  content: newText,
                  message: newText,
                  text: newText,
                  images: resolvedImages,
                  image: primaryMedia,
                  image_url: primaryMedia || undefined,
                  mediaUrl: primaryMedia || undefined,
                  media_url: primaryMedia || undefined
                } : p));
                setLabelPosts(prev => prev.map(p => p.id === postId ? {
                  ...p,
                  content: newText,
                  message: newText,
                  text: newText,
                  images: resolvedImages,
                  image: primaryMedia,
                  image_url: primaryMedia || undefined,
                  mediaUrl: primaryMedia || undefined,
                  media_url: primaryMedia || undefined
                } : p));
              }}
              onDeletePost={(postId) => {
                handleDeletePost(postId, true);
                setFeed(prev => prev.filter(p => p.id !== postId));
                setLabelPosts(prev => prev.filter(p => p.id !== postId));
              }}
              onAddToCart={(item) => {
                setCheckoutItem({
                  type: 'music',
                  data: [{
                    id: `release_${Date.now()}`,
                    title: item.title,
                    bandName: item.bandName,
                    price: item.price,
                    type: item.format,
                    image: (item as any).image || (item as any).coverUrl || 'https://images.unsplash.com/photo-1614613535308-eb5fbd3d2c17?w=400&q=80'
                  }]
                });
              }}
              onOpenProfile={(authorId, authorName) => {
                if (typeof authorId === 'object' && authorId !== null) {
                  setSelectedUserProfile(getProfileForUser(authorId));
                } else if (typeof authorName === 'object' && authorName !== null) {
                  setSelectedUserProfile(getProfileForUser(authorName));
                } else {
                  setSelectedUserProfile(getProfileForUser({
                    id: authorId,
                    name: authorName
                  }));
                }
              }}
              onOpenTicketModal={(ticketData) => {
                setActiveEventData({
                  ...ticketData,
                  id: ticketData.id || `ticket_${Date.now()}`,
                  venue: ticketData.venue || 'Live Venue',
                  city: ticketData.city || 'Tour Stop',
                  headliner: ticketData.headliner || 'Live Event',
                  date: ticketData.date || ticketData.rawDate || 'Upcoming',
                  rawDate: ticketData.rawDate || ticketData.show_date || ticketData.date,
                  time: ticketData.time || (ticketData.doorTime ? `Doors ${ticketData.doorTime}` : '7:00 PM'),
                  price: ticketData.price || ticketData.priceRange || '$25',
                  flyer_url: ticketData.flyer_url || ticketData.flyerUrl,
                  lineup: ticketData.lineup,
                  support_bands: ticketData.support_bands,
                  external_ticket_url: ticketData.external_ticket_url || ticketData.ticketUrl,
                  ticket_url: ticketData.ticket_url || ticketData.ticketUrl,
                });
                setIsEventModeActive(true);
              }}
              onOpenMerchModal={(merchData) => {
                setCheckoutItem({ type: 'merch', data: merchData });
                setBottomSheetOpen(true);
              }}
              onVotePoll={handleVotePoll}
              discoverProfiles={discoverProfiles}
              onFollowProfile={props.handleFollowProfile}
              onTriggerNotification={triggerNotification}
              onNavigateToForum={(threadId) => {
                if (threadId) {
                  setSelectedForumThreadId(threadId);
                }
                setActiveTab('forum');
              }}
            />
          </div>
      </>
      )}

      {/* SHOP VIEW */}
      {effectiveTab === 'shop' && (
        <Suspense fallback={<LazyTabFallback />}>
          <StorefrontView
            activeTab={effectiveTab}
            shopBrandFilter={shopBrandFilter}
            setShopBrandFilter={setShopBrandFilter}
            portalRole={portalRole}
            shopSearchQuery={shopSearchQuery}
            setShopSearchQuery={setShopSearchQuery}
            shopCategory={shopCategory}
            setShopCategory={setShopCategory}
            shopItems={shopItems}
            setShopItems={setShopItems}
            selectedMerch={selectedMerch}
            setSelectedMerch={setSelectedMerch}
            selectedMerchSize={selectedMerchSize}
            setSelectedMerchSize={setSelectedMerchSize}
            selectedMerchQty={selectedMerchQty}
            setSelectedMerchQty={setSelectedMerchQty}
            isCheckoutModalOpen={isCheckoutModalOpen}
            setIsCheckoutModalOpen={setIsCheckoutModalOpen}
            checkoutSuccess={checkoutSuccess}
            setCheckoutSuccess={setCheckoutSuccess}
            userProfile={userProfile}
            triggerNotification={triggerNotification}
            getSupabase={getSupabase}
            openCheckout={props.openCheckout}
            addToCart={props.addToCart}
            cartItems={props.cartItems}
            setCartItems={props.setCartItems}
            isCartOpen={props.isCartOpen}
            setIsCartOpen={props.setIsCartOpen}
            chats={props.chats}
            setChats={props.setChats}
            allProfiles={allProfiles}
            liveEvents={props.liveEvents}
            inAppSongsList={props.inAppSongsList}
            bands={props.bands}
            feed={props.feed}
            setFeed={setFeed}
            setLabelPosts={setLabelPosts}
            onAddFeedPost={(p: any) => {
              setFeed((prev: any[]) => [p, ...prev]);
              setLabelPosts((prev: any[]) => [p, ...prev]);
            }}
          />
        </Suspense>
      )}

      {/* FORUM VIEW */}
      {effectiveTab === 'forum' && (
        <Suspense fallback={<LazyTabFallback />}>
          <ForumView
            userProfile={userProfile}
            activeBand={activeBand}
            portalRole={portalRole}
            profileHandle={props.profileHandle}
            triggerNotification={triggerNotification}
            handleReportSubmit={props.handleReportSubmit}
            profileAvatarUrl={profileAvatarUrl}
            discoverProfiles={discoverProfiles}
            allProfiles={allProfiles}
            initialThreadId={selectedForumThreadId}
            onClearInitialThread={() => setSelectedForumThreadId(null)}
          />
        </Suspense>
      )}

      {/* MESSENGER INBOX VIEW */}
      {effectiveTab === 'messages' && (
        <div className="w-full flex-1 min-h-0 animate-in fade-in duration-300 flex flex-col overflow-hidden">
          <Suspense fallback={<LazyTabFallback />}>
            <InboxTerminal
              onBack={() => {
                props.setSelectedChatId?.(null);
                window.dispatchEvent(
                  new CustomEvent('nexus_social_subtab_changed', {
                    detail: { subTab: 'feed', activeThreadId: null },
                  })
                );
                setActiveTab('feed');
              }}
              userProfile={userProfile}
              activeBand={activeBand}
              portalRole={portalRole}
              allProfiles={allProfiles}
              discoverProfiles={discoverProfiles}
              onSelectProfile={setSelectedUserProfile}
              handleReportSubmit={props.handleReportSubmit}
              triggerNotification={triggerNotification}
              onActiveThreadChange={(threadId: string | null) => {
                props.setSelectedChatId?.(threadId);
                window.dispatchEvent(
                  new CustomEvent('nexus_social_subtab_changed', {
                    detail: { subTab: 'messages', activeThreadId: threadId },
                  })
                );
              }}
            />
          </Suspense>
        </div>
      )}

      {/* MEDIA GALLERY / PHOTO PIT VIEW */}
      {effectiveTab === 'gallery' && (
        <Suspense fallback={<LazyTabFallback />}>
          <PhotoPitView
            userProfile={userProfile}
            setUserProfile={setUserProfile}
            activeBand={activeBand}
            bands={props.bands}
            liveEvents={props.liveEvents}
            feed={feed}
            setFeed={setFeed}
            triggerNotification={triggerNotification}
            profileFullLegalName={profileFullLegalName}
            profileAvatarUrl={profileAvatarUrl}
            portalRole={portalRole}
            syncPostToSupabase={syncPostToSupabase}
            uploadBase64ToStorage={uploadBase64ToStorage}
            compressImageInSocialFeed={compressImageInSocialFeed}
            triggerPictureViewer={triggerPictureViewer}
            handleReaction={handleReaction}
            handleReportSubmit={props.handleReportSubmit}
            setActiveTab={setActiveTab}
          />
        </Suspense>
      )}

      {/* REELS / CLIPS VIEW */}
      {effectiveTab === 'clips' && (
        <Suspense fallback={<LazyTabFallback />}>
          <ClipsView
            userProfile={userProfile}
            activeBand={activeBand}
            clips={clips}
            setClips={setClips}
            triggerNotification={triggerNotification}
            setActiveTab={setActiveTab}
            portalRole={portalRole}
            deleteClip={deleteClip}
            getSupabase={getSupabase}
            allProfiles={allProfiles}
            discoverProfiles={discoverProfiles}
            onSelectProfile={(userPayload) => setSelectedUserProfile(getProfileForUser(userPayload))}
            onOpenCheckout={(type, itemData) => {
              if (setCheckoutItem && setBottomSheetOpen) {
                setCheckoutItem({ type, data: itemData });
                setBottomSheetOpen(true);
              }
            }}
          />
        </Suspense>
      )}
      </>
  );
};
