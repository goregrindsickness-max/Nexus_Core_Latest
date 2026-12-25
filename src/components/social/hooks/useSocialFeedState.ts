import { useState, useRef, useEffect } from 'react';
import type { FeedItem } from '../../../data/socialFeedMockData';
import { mockFeed } from '../../../data/socialFeedMockData';
import { getSupabase, uploadBase64ToStorage, createShopMerchItem } from '../../../supabase';
import { ensureUUID } from '../../../services/schemaResilienceService';
import { isAudioUrl, extractUUID, isBandcampUrl, resolveBandcampMetadata, formatBandcampEmbedDarkUrl } from '../../../utils/socialFeedUtils';
import { registerCommunityEvent } from '../../../utils/communityEventUtils';
import { generateDeterministicUUID } from '../follows/followService';
import { syncPostToSupabase } from '../utils/postSyncUtils';
import { resolveActivePersona, resolveReactionActor } from '../utils/personaResolution';
import { savePostReaction } from '../utils/reactionStore';
import { getCurrentCoordinates } from '../../../services/locationService';
import { submitGlobalReaction } from '../../../services/postInteractionsService';
import { pushManager } from '../../../lib/pushNotifications';
import { detectGroundedVenue } from '../../../services/venueGroundingService';
import {
  getEditionById,
  getEntityByIdOrSlug,
  getLineupForEdition,
} from '../../../services/networkEntitiesService';

import { getYouTubeId } from '../../../utils/youtubeUtils';
export { getYouTubeId };

export interface UseSocialFeedStateParams {
  feed: FeedItem[];
  setFeed: React.Dispatch<React.SetStateAction<FeedItem[]>>;
  userProfile?: any;
  portalRole: string;
  activeBand?: any;
  isEmbedded?: boolean;
  profileHandle?: string;
  profileAvatarUrl?: string;
  profileSceneRoles?: string[];
  profileFullLegalName?: string;
  activeClearanceLevel?: number;
  setActiveClearanceLevel?: (level: number) => void;
  triggerNotification?: (msg: string) => void;
  attachedSong?: any;
  setAttachedSong?: React.Dispatch<React.SetStateAction<any>>;
  setHypeAnimations?: React.Dispatch<React.SetStateAction<Record<string, boolean>>>;
  setReactionMenuOpenFor?: React.Dispatch<React.SetStateAction<string | null>>;
  longPressTimerRef?: React.MutableRefObject<any>;
  setNotifications?: React.Dispatch<React.SetStateAction<any[]>>;
  bands?: any[];
}

export function useSocialFeedState({
  feed,
  setFeed,
  userProfile,
  portalRole,
  activeBand,
  isEmbedded = false,
  profileHandle = '',
  profileAvatarUrl = '',
  profileSceneRoles = [],
  profileFullLegalName = '',
  activeClearanceLevel,
  setActiveClearanceLevel,
  triggerNotification,
  attachedSong,
  setAttachedSong,
  setHypeAnimations,
  setReactionMenuOpenFor,
  longPressTimerRef,
  setNotifications,
  bands = [],
}: UseSocialFeedStateParams) {
  // Pro / Label Dashboard Custom Settings & Identity Clearance
  const [localClearance, setLocalClearance] = useState<number>(() => {
    const saved = localStorage.getItem('activeClearanceLevel');
    return saved ? Number(saved) : 5;
  });
  const currentClearance = setActiveClearanceLevel ? activeClearanceLevel : localClearance;
  const updateClearance = setActiveClearanceLevel || setLocalClearance;
  const proClearanceLevel = currentClearance === 5 ? 'owner' : 'staff';

  // Composer & Post state
  const [postIdentity, setPostIdentity] = useState('default');

  useEffect(() => {
    setPostIdentity('default');
  }, [portalRole, activeBand?.id, userProfile?.active_workspace]);
  const [newPostText, setNewPostText] = useState('');
  const [editingPostId, setEditingPostId] = useState<string | null>(null);
  const [editingPostText, setEditingPostText] = useState('');
  const [editingPostImages, setEditingPostImages] = useState<string[]>([]);
  const [deleteConfirmPostId, setDeleteConfirmPostId] = useState<string | null>(null);
  const [mentionQuery, setMentionQuery] = useState<string | null>(null);
  const [newPostTag, setNewPostTag] = useState('');
  const [showTagWarning, setShowTagWarning] = useState(false);
  const [showContentWarning, setShowContentWarning] = useState(false);
  const [expandedComments, setExpandedComments] = useState<Record<string, boolean>>({});

  const [mediaUrl, setMediaUrl] = useState('');
  const [selectedMediaFiles, setSelectedMediaFiles] = useState<{ url: string; type: 'image' | 'video'; file?: File }[]>([]);
  const [isSubmittingPost, setIsSubmittingPost] = useState(false);
  const [isDetectingLocation, setIsDetectingLocation] = useState(false);
  const [youtubeUrl, setYoutubeUrl] = useState('');
  const [taggedVenue, setTaggedVenue] = useState('');
  const [taggedBands, setTaggedBands] = useState<string[]>([]);
  const [showMediaInput, setShowMediaInput] = useState(false);
  const [showYoutubeInput, setShowYoutubeInput] = useState(false);
  const [showVenueInput, setShowVenueInput] = useState(false);
  const [showPollModal, setShowPollModal] = useState(false);
  const [showMerchDropModal, setShowMerchDropModal] = useState(false);
  const [pollQuestion, setPollQuestion] = useState('');
  const [pollVariant, setPollVariant] = useState<'standard' | 'encore_setlist' | 'promoter_lineup'>('standard');
  const [pollOptions, setPollOptions] = useState<string[]>(['', '']);
  const [pollIsTimed, setPollIsTimed] = useState(false);
  const [pollTimerDays, setPollTimerDays] = useState('1');
  const [pollTimerHours, setPollTimerHours] = useState('0');
  const [merchDropName, setMerchDropName] = useState('');
  const [merchDropPrice, setMerchDropPrice] = useState('25');
  const [merchDropThumbnail, setMerchDropThumbnail] = useState('https://images.unsplash.com/photo-1572913017567-02f06497f1f9?w=500');
  const [merchDropImages, setMerchDropImages] = useState<string[]>(['https://images.unsplash.com/photo-1572913017567-02f06497f1f9?w=500']);
  const [merchDropCategory, setMerchDropCategory] = useState('Apparel');
  const [merchDropDescription, setMerchDropDescription] = useState('');
  const [merchDropVariants, setMerchDropVariants] = useState<string[]>(['S', 'M', 'L', 'XL', '2XL']);
  const [merchDropStock, setMerchDropStock] = useState('50');
  const [merchDropIsUnlimited, setMerchDropIsUnlimited] = useState(false);
  const [merchDropAllowNegotiation, setMerchDropAllowNegotiation] = useState(true);
  const [merchDropIsTimed, setMerchDropIsTimed] = useState(false);
  const [merchDropTimerHours, setMerchDropTimerHours] = useState('24');
  const [merchDropTimerMinutes, setMerchDropTimerMinutes] = useState('0');
  const [merchDropBandId, setMerchDropBandId] = useState('');
  const [merchDropBandName, setMerchDropBandName] = useState('');
  const [merchDropInventoryId, setMerchDropInventoryId] = useState('');
  const [commentInputs, setCommentInputs] = useState<Record<string, string>>({});

  // Tape Creator states
  const [showTapeInput, setShowTapeInput] = useState(false);
  const [tapeTitle, setTapeTitle] = useState('');
  const [tapeBand, setTapeBand] = useState('');
  const [tapeDate, setTapeDate] = useState('');
  const [tapeDuration, setTapeDuration] = useState('');
  const [tapeAudioUrl, setTapeAudioUrl] = useState('');
  const [tapeAudioFileName, setTapeAudioFileName] = useState('');
  const [isUploadingTapeAudio, setIsUploadingTapeAudio] = useState(false);
  const tapeFileInputRef = useRef<HTMLInputElement>(null);

  // DIY Event Creator states
  const [showEventModal, setShowEventModal] = useState(false);
  const [eventTitle, setEventTitle] = useState('');
  const [eventType, setEventType] = useState('DIY Show');
  const [eventDate, setEventDate] = useState('');
  const [eventTime, setEventTime] = useState('8:00 PM');
  const [eventLocationName, setEventLocationName] = useState('');
  const [eventAddress, setEventAddress] = useState('');
  const [eventIsSecret, setEventIsSecret] = useState(false);
  const [eventLineup, setEventLineup] = useState('');
  const [eventFlyerUrl, setEventFlyerUrl] = useState('');
  const [eventDescription, setEventDescription] = useState('');
  const [eventCost, setEventCost] = useState('Free / Donation');
  const [eventTicketUrl, setEventTicketUrl] = useState('');

  // Classifieds & Gear Swap Notice states
  const [classifiedType, setClassifiedType] = useState<'gear' | 'classifieds'>('gear');
  const [classifiedTitle, setClassifiedTitle] = useState('');
  const [classifiedPrice, setClassifiedPrice] = useState('150');
  const [classifiedCondition, setClassifiedCondition] = useState('Good');
  const [classifiedBrand, setClassifiedBrand] = useState('');
  const [classifiedYear, setClassifiedYear] = useState('');
  const [classifiedLocation, setClassifiedLocation] = useState('');
  const [classifiedDescription, setClassifiedDescription] = useState('');

  // Shop & Category Filter states
  const [shopCategory, setShopCategory] = useState<string>('all');
  const [shopBrandFilter, setShopBrandFilter] = useState<string | null>(null);
  const [communityCategory, setCommunityCategory] = useState<string>('all');
  const [shopSearchQuery, setShopSearchQuery] = useState('');

  // Forum state
  const [forumSearch, setForumSearch] = useState('');
  const [forumCategory, setForumCategory] = useState('All');
  const [forumPrimaryGenre, setForumPrimaryGenre] = useState('All');
  const [forumMicroGenre, setForumMicroGenre] = useState('All');

  // Media helper methods
  const compressImage = (file: File): Promise<string> => {
    return new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = (e) => {
        if (!e.target?.result) {
          resolve('');
          return;
        }
        const img = document.createElement('img');
        img.onload = () => {
          const canvas = document.createElement('canvas');
          let width = img.width;
          let height = img.height;
          const MAX_SIZE = 1920;
          if (width > height) {
            if (width > MAX_SIZE) {
              height *= MAX_SIZE / width;
              width = MAX_SIZE;
            }
          } else {
            if (height > MAX_SIZE) {
              width *= MAX_SIZE / height;
              height = MAX_SIZE;
            }
          }
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.imageSmoothingEnabled = true;
            ctx.imageSmoothingQuality = 'high';
            ctx.drawImage(img, 0, 0, width, height);
            resolve(canvas.toDataURL('image/jpeg', 0.92));
          } else {
            resolve(e.target!.result as string);
          }
        };
        img.onerror = () => {
          resolve(e.target!.result as string);
        };
        img.src = e.target.result as string;
      };
      reader.onerror = () => resolve('');
      reader.readAsDataURL(file);
    });
  };

  const uploadPostAttachment = async (file: File): Promise<string | null> => {
    const userProfileId = userProfile?.id || 'profile_anonymous';
    try {
      // Bypass image compression for video attachments — upload binary File directly to Storage
      if (file.type && file.type.startsWith('video/')) {
        const supabaseClient = getSupabase();
        if (!supabaseClient) {
          triggerNotification?.('⚠️ Video upload requires an active connection. Please retry.');
          return null;
        }
        const ext = (file.name.split('.').pop() || 'mp4').replace(/[^a-z0-9]/gi, '').toLowerCase() || 'mp4';
        const filePath = `${userProfileId}/feed-video-${Date.now()}.${ext}`;
        const { data, error } = await supabaseClient.storage.from('assets').upload(filePath, file, {
          contentType: file.type || 'video/mp4',
          cacheControl: '31536000',
          upsert: true,
        });
        if (error || !data) {
          console.warn('[useSocialFeedState] Direct video upload failed:', error);
          triggerNotification?.('⚠️ Video upload failed. Please try again.');
          return null;
        }
        const { data: pub } = supabaseClient.storage.from('assets').getPublicUrl(filePath);
        if (pub?.publicUrl && /^https?:\/\//i.test(pub.publicUrl)) {
          return pub.publicUrl;
        }
        triggerNotification?.('⚠️ Video upload failed. Please try again.');
        return null;
      }

      const compressed = await compressImage(file);
      if (!compressed) {
        triggerNotification?.('⚠️ Media upload failed. Please try again.');
        return null;
      }
      const publicUrl = await uploadBase64ToStorage(compressed, 'assets', userProfileId, `feed-post-${Date.now()}`);
      if (publicUrl && !publicUrl.startsWith('data:')) {
        return publicUrl;
      }
      triggerNotification?.('⚠️ Image upload failed. Please try again.');
      return null;
    } catch (e) {
      console.warn('[useSocialFeedState] Media upload failed (base64 fallback disabled):', e);
      triggerNotification?.('⚠️ Media upload failed. Please try again.');
      return null;
    }
  };

  const handleDetectLocation = async () => {
    setIsDetectingLocation(true);

    const coords = await getCurrentCoordinates({ enableHighAccuracy: true, timeout: 10000 });
    if (!coords) {
      setIsDetectingLocation(false);
      return;
    }

    const { latitude, longitude } = coords;
    try {
      const response = await fetch(
        `https://nominatim.openstreetmap.org/reverse?format=json&lat=${latitude}&lon=${longitude}&zoom=10&addressdetails=1`
      );
      if (response.ok) {
        const data = await response.json();
        const address = data.address;
        const city = address?.city || address?.town || address?.village || address?.suburb || '';
        const state = address?.state || '';
        const country = address?.country || '';

        if (city && state) {
          setTaggedVenue(`${city}, ${state}`);
        } else if (city) {
          setTaggedVenue(`${city}, ${country}`);
        } else {
          setTaggedVenue(`${latitude.toFixed(4)}, ${longitude.toFixed(4)}`);
        }
      } else {
        setTaggedVenue(`${latitude.toFixed(4)}, ${longitude.toFixed(4)}`);
      }
    } catch (err) {
      console.warn("Reverse geocoding failed, using coordinates:", err);
      setTaggedVenue(`${latitude.toFixed(4)}, ${longitude.toFixed(4)}`);
    } finally {
      setIsDetectingLocation(false);
    }
  };

  const handleMediaUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files) return;
    const newFiles: { url: string; type: 'image' | 'video'; file: File }[] = [];
    Array.from(files).forEach((file) => {
      const type = file.type.startsWith('video/') ? 'video' : 'image';
      const url = URL.createObjectURL(file);
      newFiles.push({ url, type, file });
    });
    setSelectedMediaFiles((prev) => [...prev, ...newFiles]);
    e.target.value = '';
  };

  const removeMediaFile = (index: number) => {
    setSelectedMediaFiles((prev) => {
      const newFiles = [...prev];
      URL.revokeObjectURL(newFiles[index].url);
      newFiles.splice(index, 1);
      return newFiles;
    });
  };

  const handleReaction = async (postId: string, reactionType: string) => {
    if (longPressTimerRef?.current) clearTimeout(longPressTimerRef.current);

    const keyMap: Record<string, string> = {
      like: 'likes',
      likes: 'likes',
      thumbs: 'likes',
      heart: 'likes',
      flame: 'hype',
      hype: 'hype',
      heavy: 'brutal',
      brutal: 'brutal',
      horns: 'horns',
      respect: 'respect',
      crushed: 'crushed',
      skull: 'brutal',
      grim: 'brutal',
      rocket: 'hype',
    };

    const reactionKey = keyMap[reactionType] || (['likes', 'horns', 'hype', 'brutal', 'respect', 'crushed'].includes(reactionType) ? reactionType : 'likes');

    if (reactionKey === 'hype' && setHypeAnimations) {
      setHypeAnimations((prev) => ({ ...prev, [postId]: true }));
      setTimeout(() => setHypeAnimations((prev) => ({ ...prev, [postId]: false })), 600);
    }
    if (setReactionMenuOpenFor) {
      setReactionMenuOpenFor(null);
    }

    const targetPost = feed.find((p) => p.id === postId);
    const userReacts = targetPost?.user_reactions || {};
    const wasActive = Boolean(userReacts[reactionKey] || (reactionKey === 'likes' && targetPost?.user_liked));

    const rx = targetPost?.reactions;
    const currObj: any =
      typeof rx === 'object' && rx !== null && !Array.isArray(rx)
        ? { ...rx }
        : Array.isArray(rx)
        ? rx.reduce(
            (acc: any, r: any) => {
              const mapped = keyMap[r.type] || r.type;
              if (acc[mapped] !== undefined) acc[mapped] += r.count || 1;
              return acc;
            },
            { likes: 0, horns: 0, hype: 0, brutal: 0, respect: 0, crushed: 0 }
          )
        : { likes: 0, horns: 0, hype: 0, brutal: 0, respect: 0, crushed: 0 };

    const fullCurr = {
      likes: Number(currObj.likes || currObj.thumbs || currObj.heart || 0),
      horns: Number(currObj.horns || 0),
      hype: Number(currObj.hype || currObj.flame || 0),
      brutal: Number(currObj.brutal || currObj.heavy || 0),
      respect: Number(currObj.respect || 0),
      crushed: Number(currObj.crushed || 0),
    };

    const nextUserReacts = { ...userReacts };

    if (!wasActive) {
      Object.keys(nextUserReacts).forEach((k) => {
        if (k !== reactionKey && nextUserReacts[k]) {
          nextUserReacts[k] = false;
          const prevTargetKey = k as 'likes' | 'horns' | 'hype' | 'brutal' | 'respect' | 'crushed';
          if (fullCurr[prevTargetKey] > 0) {
            fullCurr[prevTargetKey] -= 1;
          }
        }
      });
      nextUserReacts[reactionKey] = true;
      fullCurr[reactionKey as keyof typeof fullCurr] += 1;
    } else {
      nextUserReacts[reactionKey] = false;
      if (fullCurr[reactionKey as keyof typeof fullCurr] > 0) {
        fullCurr[reactionKey as keyof typeof fullCurr] -= 1;
      }
    }

    // 1. Optimistically update local feed state
    setFeed((prev) =>
      prev.map((post) => {
        if (post.id === postId) {
          return {
            ...post,
            reactions: fullCurr,
            likes_count: fullCurr.likes,
            user_liked: Boolean(nextUserReacts.likes),
            user_reactions: nextUserReacts,
          };
        }
        return post;
      })
    );

    // 2. Resolve active persona actor for multi-profile support (personal Industry Pro, band, promoter, creative, label)
    const actor = resolveReactionActor({
      portalRole,
      userProfile,
      activeBand,
      fallbackUserId: userProfile?.id
    });
    let activeUserId = actor.id;

    savePostReaction(postId, fullCurr, nextUserReacts, actor.id);

    // 3. Persist globally across all sessions and devices via backend interaction service with distinct persona identity
    try {
      submitGlobalReaction(postId, actor.id, reactionKey, {
        userName: actor.name,
        userAvatar: actor.avatar,
        userRole: actor.role
      });
    } catch (rxErr) {
      console.warn('Failed to submit global reaction:', rxErr);
    }

    // 4. Resolve activeUserId for recipient notification (persistence already handled by submitGlobalReaction above)
    const supabase = getSupabase();
    if (supabase) {
      try {
        if (!activeUserId || activeUserId === 'guest') {
          const {
            data: { session },
          } = await supabase.auth.getSession();
          if (session?.user?.id) {
            activeUserId = session.user.id;
          }
        }

        // Notifications:
        // When reacting to someone else's content, ONLY send notification to the author.
        // The reacting user does NOT receive any notification toast or notification entry.
        if (!wasActive && targetPost) {
          const myIds = new Set(
            [
              activeUserId,
              userProfile?.id,
              userProfile?.band_id,
              userProfile?.promoter_id,
              userProfile?.label_id,
              userProfile?.email,
              userProfile?.username,
              userProfile?.name,
              userProfile?.band_name,
              profileHandle,
            ]
              .filter(Boolean)
              .map((x) => String(x).toLowerCase().trim())
          );

          const targetAuthorRaw =
            (targetPost as any).authorId ||
            (targetPost as any).profile_id ||
            (targetPost as any).user_id ||
            (targetPost.author as any)?.id ||
            (targetPost.author as any)?.email ||
            (targetPost.author as any)?.name ||
            (targetPost as any).authorName ||
            '';

          const rawUUIDMatch = extractUUID(targetAuthorRaw);
          const validReceiverUUID =
            rawUUIDMatch ||
            (typeof targetAuthorRaw === 'string' && targetAuthorRaw.trim()
              ? generateDeterministicUUID(targetAuthorRaw.trim())
              : null);

          const rawActorUUID = extractUUID(activeUserId) || extractUUID(userProfile?.id);
          const currentActorId =
            rawActorUUID || (activeUserId ? generateDeterministicUUID(String(activeUserId)) : null);
          const currentActorEmail = userProfile?.email || null;

          const isSelfPost = Boolean(
            (targetPost.author as any)?.isYou ||
              !validReceiverUUID ||
              validReceiverUUID === currentActorId ||
              myIds.has(String(targetAuthorRaw).toLowerCase().trim()) ||
              myIds.has(String(validReceiverUUID).toLowerCase().trim())
          );

          if (!isSelfPost && validReceiverUUID) {
            const actorName =
              userProfile?.name || userProfile?.console_handle || profileHandle || 'A user';
            const postSnippet = (
              targetPost.content ||
              (targetPost as any).message ||
              (targetPost as any).text ||
              'transmission'
            ).substring(0, 50);
            const notifId = generateDeterministicUUID(
              `notif_rx_${postId}_${activeUserId}_${reactionKey}`
            );

            const notifItem = {
              id: notifId,
              user_id: validReceiverUUID,
              actor_id: currentActorId,
              actor_email: currentActorEmail,
              title: `🔥 NEW REACTION`,
              message: `${actorName} reacted (${reactionKey.toUpperCase()}) to transmission: "${postSnippet}"`,
              content: `${actorName} reacted (${reactionKey.toUpperCase()}) to transmission: "${postSnippet}"`,
              category: 'REACTION',
              highlight: 'New Reaction',
              timeAgo: 'Just now',
              timestamp: new Date().toISOString(),
              created_at: new Date().toISOString(),
              read: false,
              is_read: false,
              type: 'post_reaction',
              postId: postId,
              linkTab: 'feed',
            };

            // Persist to Supabase database for the recipient author
            await supabase.from('nexus_notifications').upsert(
              [
                {
                  id: ensureUUID(notifItem.id),
                  user_id: validReceiverUUID,
                  actor_id: currentActorId,
                  title: notifItem.title,
                  message: notifItem.message,
                  type: 'post_reaction',
                  is_read: false,
                  data: {
                    ...notifItem,
                    category: 'REACTION',
                    actor_id: currentActorId,
                    actor_email: currentActorEmail,
                  },
                  created_at: new Date().toISOString(),
                },
              ],
              { onConflict: 'id' }
            );

            pushManager
              .sendPushToServer({
                userId: validReceiverUUID,
                excludeUserId: currentActorId,
                excludeUserEmail: currentActorEmail,
                title: '🔥 New Reaction on Your Post',
                body: notifItem.message,
                category: 'artist_interactions',
                targetTab: 'social',
                priority: 'P1',
                data: { postId, type: 'post_reaction', actorId: currentActorId },
              })
              .catch(() => {});
          }
        }
      } catch (e) {
        console.warn('Notice: Syncing reaction note:', e);
      }
    }
  };

  const handleEditPost = (postId: string, currentText: string, currentImages?: string[]) => {
    setEditingPostId(postId);
    setEditingPostText(currentText);
    setEditingPostImages(currentImages || []);
  };

  const handleSaveEdit = async (postId: string, customText?: string, customImages?: string[]) => {
    const updatedText = (customText !== undefined ? customText : editingPostText).trim();
    const updatedImages = (customImages !== undefined ? customImages : editingPostImages).filter(Boolean);
    const primaryMediaUrl = updatedImages.length > 0 ? updatedImages[0] : null;

    setFeed((prev) =>
      prev.map((post) =>
        post.id === postId
          ? {
              ...post,
              content: updatedText,
              message: updatedText,
              text: updatedText,
              images: updatedImages,
              image: primaryMediaUrl,
              image_url: primaryMediaUrl || undefined,
              mediaUrl: primaryMediaUrl || undefined,
              media_url: primaryMediaUrl || undefined,
            }
          : post
      )
    );
    setEditingPostId(null);
    setEditingPostText('');
    setEditingPostImages([]);

    const supabase = getSupabase();
    if (supabase) {
      try {
        const cleanPostId = postId.replace(/^nexus_post_/, '');
        const isUUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(cleanPostId);
        const targetUUID = extractUUID(cleanPostId) || (isUUID ? cleanPostId : null);

        let existing: any[] | null = null;
        if (targetUUID) {
          const { data } = await supabase
            .from('nexus_posts')
            .select('id, data')
            .eq('id', targetUUID)
            .limit(1);
          existing = data;
        }

        const existingRow = existing && existing[0];
        const postObj = existingRow
          ? (typeof existingRow.data === 'string' ? JSON.parse(existingRow.data) : (existingRow.data || {}))
          : {};

        const fullPostData = {
          ...postObj,
          content: updatedText,
          message: updatedText,
          text: updatedText,
          images: updatedImages,
          image: primaryMediaUrl,
          image_url: primaryMediaUrl,
          media_url: primaryMediaUrl,
          mediaUrl: primaryMediaUrl,
        };

        if (existingRow) {
          await supabase
            .from('nexus_posts')
            .update({
              media_url: primaryMediaUrl,
              content: updatedText,
              data: fullPostData,
            })
            .eq('id', existingRow.id);
        } else {
          let activeUserId = userProfile?.id;
          if (!activeUserId) {
            activeUserId = localStorage.getItem('nexus_active_profile_id') || localStorage.getItem('nexus_user_profile_id') || '00000000-0000-0000-0000-000000000000';
          }
          await supabase
            .from('nexus_posts')
            .upsert([{
              id: postId,
              profile_id: activeUserId,
              content: updatedText,
              media_url: primaryMediaUrl,
              data: fullPostData,
              created_at: new Date().toISOString()
            }], { onConflict: 'id' });
        }
      } catch (e) {
        console.warn('Failed to sync edit to Supabase:', e);
      }
    }
  };

  const handleDeletePost = async (postId: string, _skipConfirm = true) => {
    if (!postId) return false;

    const targetPost = feed.find((p) => p.id === postId) as any;
    const ownedBandIds = new Set(
      [activeBand?.id, ...(Array.isArray(bands) ? bands.map((b: any) => b?.id) : [])]
        .filter(Boolean)
        .map((id) => String(id))
    );
    const isAdminUser = Boolean(
      userProfile?.is_admin ||
      String(userProfile?.role || '').toLowerCase() === 'admin'
    );
    if (targetPost && userProfile?.id && !isAdminUser) {
      const targetOwnerIds = [
        targetPost.profile_id,
        targetPost.authorId,
        targetPost.author_id,
        targetPost.user_id,
        targetPost.author?.id,
      ]
        .filter(Boolean)
        .map((id) => String(id));
      const targetBandId = String(targetPost.band_id || targetPost.author?.band_id || '').trim();
      const ownsPost =
        targetOwnerIds.includes(String(userProfile.id)) ||
        (targetBandId && ownedBandIds.has(targetBandId));
      if (targetOwnerIds.length > 0 && !ownsPost) {
        triggerNotification?.('⚠️ You can only delete your own transmissions.');
        return false;
      }
    }

    try {
      const supabase = getSupabase();
      let activeUserId = userProfile?.id;
      if (!activeUserId && supabase) {
        const {
          data: { session },
        } = await supabase.auth.getSession();
        activeUserId = session?.user?.id;
      }
      if (!activeUserId) {
        activeUserId = localStorage.getItem('nexus_active_profile_id') || localStorage.getItem('nexus_user_profile_id') || null;
      }

      let success = false;
      let errorMsg = '';

      if (supabase) {
        const { data, error } = await supabase.rpc('delete_post_direct', {
          p_post_id: postId,
          p_profile_id: activeUserId || null,
        });

        if (error) {
          console.error('[DELETE POST FAILED]:', error.message);
          errorMsg = error.message;
        } else if (data === true) {
          success = true;
        } else {
          const { error: delErr } = await supabase.from('nexus_posts').delete().eq('id', postId);
          if (!delErr) {
            success = true;
          } else {
            console.warn('[DELETE POST]: Database returned false (0 rows deleted).');
            errorMsg = 'Post not found or permission denied.';
          }
        }
      } else {
        success = true;
      }

      // Scoped per-user deleted post tracking
      try {
        const delKey = activeUserId ? `nexus_deleted_posts_${activeUserId}` : 'nexus_deleted_posts';
        const saved = localStorage.getItem(delKey);
        const deletedPosts = saved ? JSON.parse(saved) : [];
        if (!deletedPosts.includes(postId)) {
          deletedPosts.push(postId);
          localStorage.setItem(delKey, JSON.stringify(deletedPosts));
        }
      } catch (e) {}

      setFeed((prev) => {
        const next = prev.filter((post) => post.id !== postId);
        return next.length === 0 ? mockFeed : next;
      });

      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('nexus_post_deleted', { detail: { id: postId } }));
      }

      if (!success) {
        console.warn(`Could not delete post from DB: ${errorMsg}. Post was removed from local view instead.`);
      }

      return true;
    } catch (err) {
      console.error('[DELETE POST EXCEPTION]:', err);
      return false;
    }
  };

  const handleCreatePost = async (e?: React.FormEvent) => {
    if (e && e.preventDefault) e.preventDefault();
    if (isSubmittingPost) return;
    setShowTagWarning(false);
    setShowContentWarning(false);

    const offTopicRegex = /(politics|election|vote|candidate|government|president|congress|democrat|republican)/i;
    if (offTopicRegex.test(newPostText)) {
      setShowContentWarning(true);
      return;
    }

    const pendingFestivalEditionId =
      typeof window !== 'undefined'
        ? localStorage.getItem('nexus_pending_festival_edition_id')
        : null;

    const hasPollAttachment = Boolean(pollQuestion.trim() && pollOptions.filter((o) => o.trim()).length >= 2);
    const hasTapeAttachment = Boolean(tapeTitle.trim() || tapeBand.trim() || tapeAudioUrl.trim() || tapeAudioFileName.trim());
    const hasAnyRichPayload = Boolean(
      newPostText.trim() ||
      pendingFestivalEditionId ||
      selectedMediaFiles.length > 0 ||
      mediaUrl.trim() ||
      youtubeUrl.trim() ||
      attachedSong ||
      hasPollAttachment ||
      hasTapeAttachment ||
      merchDropName.trim() ||
      eventTitle.trim() ||
      classifiedTitle.trim()
    );

    if (!hasAnyRichPayload) return;

    setIsSubmittingPost(true);

    try {
      let uploadedUrls: string[] = [];
      for (const mediaFile of selectedMediaFiles) {
        if (mediaFile.file) {
          const uploadedUrl = await uploadPostAttachment(mediaFile.file);
          if (!uploadedUrl || uploadedUrl.startsWith('data:')) {
            setIsSubmittingPost(false);
            return;
          }
          uploadedUrls.push(uploadedUrl);
        } else if (mediaFile.url && !mediaFile.url.startsWith('data:')) {
          uploadedUrls.push(mediaFile.url);
        }
      }

      const isBandcampMedia = Boolean(mediaUrl && isBandcampUrl(mediaUrl));
      const finalImage = uploadedUrls.length > 0 
        ? uploadedUrls.find((u) => !isAudioUrl(u) && !u.startsWith('data:audio/')) 
        : (!isBandcampMedia && mediaUrl && !isAudioUrl(mediaUrl) ? mediaUrl : undefined);
      const finalImages = uploadedUrls.length > 0 
        ? uploadedUrls.filter((u) => !isAudioUrl(u) && !u.startsWith('data:audio/')) 
        : (mediaUrl && !isBandcampMedia && !isAudioUrl(mediaUrl) ? [mediaUrl] : undefined);

      // Deterministically resolve the active publishing persona
      const resolvedPersona = resolveActivePersona({
        postIdentity,
        portalRole,
        userProfile,
        activeBand,
        bands,
        profileFullLegalName,
        profileHandle,
        profileAvatarUrl,
      });

      const activeAuthorId = userProfile?.id || (userProfile as any)?.profile_id;
      const authorName = resolvedPersona.name;
      const authorAvatar = resolvedPersona.avatarUrl;
      const authorRole = resolvedPersona.roleBadge;
      const authorRealName = resolvedPersona.realName || authorName;
      const isBandRole = resolvedPersona.type === 'band';
      const activeWorkspace = resolvedPersona.type;
      const postedByValue = isBandRole
        ? (profileFullLegalName?.split(' ')[0] || userProfile?.name?.split(' ')[0])
        : undefined;

      const totalPollMs = (parseInt(pollTimerDays || '0') * 86400 + parseInt(pollTimerHours || '0') * 3600) * 1000;
      const pollExpiresAtValue = pollIsTimed && totalPollMs > 0 ? new Date(Date.now() + totalPollMs).toISOString() : undefined;

      const pollDataValue =
        pollQuestion.trim() && pollOptions.filter((o) => o.trim()).length >= 2
          ? {
              question: pollQuestion,
              variant: pollVariant,
              options: pollOptions
                .filter((o) => o.trim())
                .map((optText, idx) => ({
                  id: `opt_${Date.now()}_${idx}`,
                  text: optText,
                  votes: 0,
                })),
              totalVotes: 0,
              isTimed: pollIsTimed,
              expiresAt: pollExpiresAtValue,
            }
          : undefined;

      const resolvedTapeAudio = tapeAudioUrl || (mediaUrl && isAudioUrl(mediaUrl) ? mediaUrl : undefined) || (finalImage && isAudioUrl(finalImage) ? finalImage : undefined);
      const hasTapeData = Boolean(tapeTitle.trim() || tapeBand.trim() || resolvedTapeAudio || tapeAudioFileName.trim());

      const tapeDataValue = hasTapeData
        ? {
            title: tapeTitle.trim() || (tapeAudioFileName ? tapeAudioFileName.replace(/\.[^/.]+$/, "").replace(/[-_]/g, " ") : 'LIVE DEMO / SOUNDBOARD REEL'),
            band: (tapeBand.trim() || authorName || 'UNDERGROUND DEMO').toUpperCase(),
            date: tapeDate.trim() || new Date().toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }),
            duration: tapeDuration.trim() || '03:45',
            audioUrl: resolvedTapeAudio || tapeAudioUrl || mediaUrl || (finalImage && isAudioUrl(finalImage) ? finalImage : undefined),
          }
        : undefined;

      const timerHoursNum = Math.max(0, parseInt(merchDropTimerHours) || 0);
      const timerMinsNum = Math.max(0, Math.min(59, parseInt(merchDropTimerMinutes) || 0));
      const totalMs = (timerHoursNum * 3600 + timerMinsNum * 60) * 1000;
      const expiresAtValue = merchDropIsTimed && totalMs > 0 ? new Date(Date.now() + totalMs).toISOString() : undefined;

      const parsedStock = merchDropIsUnlimited ? undefined : (Math.max(1, parseInt(merchDropStock) || 50));
      const resolvedSizes = merchDropVariants && merchDropVariants.length > 0 ? merchDropVariants : ['Standard'];

      const resolvedImages = (merchDropImages && merchDropImages.length > 0 ? merchDropImages : [merchDropThumbnail])
        .filter(Boolean)
        .slice(0, 3);
      const primaryThumb = resolvedImages[0] || merchDropThumbnail.trim() || 'https://images.unsplash.com/photo-1572913017567-02f06497f1f9?w=500';

      const generatedDropId = merchDropName.trim()
        ? `merch_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`
        : undefined;
      const resolvedDropBandName = merchDropBandName.trim() || (isBandRole ? authorName : '') || undefined;
      const resolvedDropBandId = merchDropBandId.trim() || (isBandRole ? (activeBand?.id || resolvedPersona.id) : '') || undefined;
      const resolvedInventoryId = merchDropInventoryId.trim() || undefined;

      const merchDataValue = merchDropName.trim()
        ? {
            dropId: generatedDropId,
            name: merchDropName.trim(),
            price: Number(merchDropPrice.trim()) || 25,
            thumbnail: primaryThumb,
            images: resolvedImages.length > 0 ? resolvedImages : [primaryThumb],
            sizes: resolvedSizes,
            isTimed: Boolean(merchDropIsTimed),
            durationHours: merchDropIsTimed ? (timerHoursNum + timerMinsNum / 60) : undefined,
            expiresAt: expiresAtValue,
            stock: parsedStock,
            totalStock: parsedStock,
            isUnlimited: Boolean(merchDropIsUnlimited),
            category: merchDropCategory || 'Apparel',
            description: merchDropDescription.trim() || undefined,
            allowNegotiation: merchDropAllowNegotiation,
            bandId: resolvedDropBandId,
            bandName: resolvedDropBandName,
            inventoryId: resolvedInventoryId,
          }
        : undefined;

      if (merchDataValue) {
        const sellerId = isBandRole ? (activeBand?.id || resolvedPersona.id || activeAuthorId) : (resolvedPersona.id || activeAuthorId);
        createShopMerchItem({
          id: generatedDropId,
          name: merchDataValue.name,
          price: merchDataValue.price,
          thumbnail: merchDataValue.thumbnail,
          images: merchDataValue.images,
          sizes: merchDataValue.sizes,
          is_timed: merchDataValue.isTimed,
          expires_at: merchDataValue.expiresAt,
          duration_hours: merchDataValue.durationHours,
          seller_name: authorName,
          band_id: resolvedDropBandId,
          band_name: resolvedDropBandName,
          inventory_id: resolvedInventoryId,
          category: merchDataValue.category,
          description: merchDataValue.description,
          stock: merchDataValue.stock,
          allow_negotiation: merchDataValue.allowNegotiation,
        }, sellerId)
          .then(() => {
            window.dispatchEvent(new CustomEvent('nexus_merch_drop_created'));
          })
          .catch(() => {});
      }

      // Deduplicated & Persistent Event Page Integration (Completely Optional)
      let resolvedEventRecord: any = null;
      if (eventTitle.trim()) {
        try {
          const registered = registerCommunityEvent({
            title: eventTitle.trim(),
            category: eventType || 'DIY Show',
            date: eventDate.trim() || new Date().toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }),
            time: eventTime.trim() || '8:00 PM',
            venue: eventLocationName.trim() || 'DIY Venue Spot',
            address: eventAddress.trim() || undefined,
            isSecretLocation: eventIsSecret,
            lineup: eventLineup ? eventLineup.split(',').map((s) => s.trim()).filter(Boolean) : [],
            flyerUrl: eventFlyerUrl.trim() || finalImage || undefined,
            description: eventDescription.trim() || undefined,
            cost: eventCost.trim() || 'Free / Donation',
            ticketUrl: eventTicketUrl.trim() || undefined,
          }, authorName);

          resolvedEventRecord = registered.event;
          if (!registered.isNew && registered.matchedEvent) {
            console.log(`[Scene Deduplication] Linked post to existing event page: ${registered.matchedEvent.name} (${registered.matchedEvent.id})`);
          }
        } catch (err) {
          console.error('Error registering community event:', err);
        }
      }

      const eventDataValue = resolvedEventRecord
        ? {
            id: resolvedEventRecord.id,
            title: resolvedEventRecord.name,
            category: resolvedEventRecord.category || eventType || 'DIY Show',
            date: resolvedEventRecord.date,
            time: resolvedEventRecord.time,
            locationName: resolvedEventRecord.venue_name,
            city: resolvedEventRecord.city || (resolvedEventRecord.venue_address?.includes(',') ? resolvedEventRecord.venue_address.split(',')[0].trim() : resolvedEventRecord.venue_name),
            address: resolvedEventRecord.venue_address,
            isSecretLocation: resolvedEventRecord.is_secret_location,
            lineup: Array.isArray(resolvedEventRecord.lineup) ? resolvedEventRecord.lineup : [],
            flyerUrl: resolvedEventRecord.flyer_url || eventFlyerUrl.trim() || finalImage || undefined,
            description: resolvedEventRecord.description,
            cost: resolvedEventRecord.price || resolvedEventRecord.cost || eventCost.trim(),
            ticketUrl: resolvedEventRecord.external_ticket_url || resolvedEventRecord.ticketUrl || eventTicketUrl.trim() || undefined,
            rsvpsCount: resolvedEventRecord.rsvps_count || 1,
            attendees: resolvedEventRecord.attendees || [authorName],
          }
        : undefined;

      const ticketDataValue = eventDataValue && (eventTicketUrl.trim() || eventDataValue.ticketUrl)
        ? {
            headliner: eventDataValue.title,
            venue: eventDataValue.locationName,
            date: eventDataValue.date,
            doorTime: eventDataValue.time || '8:00 PM',
            priceRange: eventDataValue.cost || 'Free / Donation',
            ticketUrl: eventDataValue.ticketUrl,
            external_ticket_url: eventDataValue.ticketUrl,
            lineup: eventDataValue.lineup,
            city: eventDataValue.city || eventDataValue.locationName,
          }
        : undefined;

      const postUuid = typeof crypto !== 'undefined' && crypto.randomUUID
        ? crypto.randomUUID()
        : 'f' + Date.now().toString(16) + '-4000-8000-8000-' + Math.floor(Math.random() * 1e12).toString(16).padStart(12, '0');

      const ytId = youtubeUrl ? getYouTubeId(youtubeUrl) : undefined;
      const ytUrl = youtubeUrl || (ytId ? `https://www.youtube.com/watch?v=${ytId}` : undefined);
      const mediaUrlToUse = mediaUrl || ytUrl || tapeDataValue?.audioUrl || tapeAudioUrl || finalImage || undefined;

      const classifiedDataValue = classifiedTitle.trim()
        ? {
            listingType: classifiedType,
            title: classifiedTitle.trim(),
            price: classifiedType === 'gear' ? (parseFloat(classifiedPrice) || 0) : 0,
            condition: classifiedCondition || 'Good',
            brand: classifiedBrand.trim() || undefined,
            year: classifiedYear.trim() || undefined,
            location: classifiedLocation.trim() || taggedVenue || 'Local Community',
            description: classifiedDescription.trim() || newPostText.trim(),
            image: finalImage || undefined,
            seller: authorName
          }
        : undefined;

      if (classifiedDataValue) {
        try {
          const sb = getSupabase();
          if (sb) {
            await sb.from('nexus_shop_items').insert([{
              id: `comm_${Date.now()}`,
              profile_id: userProfile?.id,
              name: classifiedDataValue.title,
              price: classifiedDataValue.price,
              category: classifiedDataValue.listingType,
              condition: classifiedDataValue.condition,
              brand_name: classifiedDataValue.brand,
              description: classifiedDataValue.description,
              fallback_thumbnail: classifiedDataValue.image || 'https://images.unsplash.com/photo-1598514982205-f36b96d1e8d4?w=600',
              seller: authorName,
              is_user_listed: true,
              created_at: new Date().toISOString()
            }]);
          }
        } catch (shopErr) {
          console.warn('Could not insert classified shop item:', shopErr);
        }
      }

      let resolvedBandcampData: any = undefined;
      if (isBandcampMedia && mediaUrlToUse) {
        try {
          const res = await resolveBandcampMetadata(mediaUrlToUse);
          if (res && res.success && res.embedUrl) {
            resolvedBandcampData = {
              embedUrl: formatBandcampEmbedDarkUrl(res.embedUrl),
              pageUrl: res.pageUrl || mediaUrlToUse,
              itemType: res.itemType || (mediaUrlToUse.includes('album=') ? 'album' : 'track'),
              title: res.title,
              artist: res.artist,
              artwork: res.artwork,
              trackId: res.trackId,
              albumId: res.albumId,
            };
          }
        } catch (e) {
          console.warn('Bandcamp resolve in handleCreatePost error:', e);
        }

        if (!resolvedBandcampData) {
          const darkEmbed = mediaUrlToUse.includes('EmbeddedPlayer') ? formatBandcampEmbedDarkUrl(mediaUrlToUse) : null;
          resolvedBandcampData = {
            embedUrl: darkEmbed,
            pageUrl: mediaUrlToUse,
            itemType: mediaUrlToUse.includes('album=') ? 'album' : 'track'
          };
        }
      }

      // Auto-Ground Venue via Google Maps API before publishing only when a venue is explicitly tagged
      let resolvedGroundedVenue: any = undefined;
      const explicitVenueToGround = (
        taggedVenue ||
        eventDataValue?.locationName ||
        ''
      ).trim();

      if (explicitVenueToGround) {
        try {
          const groundingQuery = [explicitVenueToGround, eventDataValue?.address, newPostText].filter(Boolean).join(' ');
          const groundedRes = await detectGroundedVenue(groundingQuery);
          if (groundedRes && groundedRes.hasVenue) {
            resolvedGroundedVenue = groundedRes;
          }
        } catch (gErr) {
          console.warn('Auto-grounding venue error in handleCreatePost:', gErr);
        }
      }

      let festivalDataValue: any = undefined;
      if (pendingFestivalEditionId) {
        const festEd = getEditionById(pendingFestivalEditionId);
        if (festEd) {
          const festEntity = getEntityByIdOrSlug(festEd.entity_id);
          const festLineup = getLineupForEdition(festEd.id);
          festivalDataValue = {
            editionId: festEd.id,
            entityId: festEd.entity_id,
            editionName: festEd.edition_name,
            entityName: festEntity?.display_name || authorName,
            entitySlug: festEntity?.slug || '',
            startDate: festEd.start_date,
            endDate: festEd.end_date,
            venueName: festEd.venue_name,
            city: festEd.city,
            state: festEd.state,
            ticketUrl: festEd.ticket_url,
            flyerUrl: festEd.flyer_url,
            status: festEd.status,
            lineup: festLineup,
          };
        }
        try {
          localStorage.removeItem('nexus_pending_festival_edition_id');
        } catch {}
      }

      const resolvedBandIdForPost = isBandRole
        ? (activeBand?.id || resolvedPersona.entityId || undefined)
        : undefined;

      const newPost: any = {
        id: postUuid,
        profile_id: activeAuthorId,
        ...(resolvedBandIdForPost ? { band_id: resolvedBandIdForPost } : {}),
        type: festivalDataValue ? 'festival_lineup' : classifiedDataValue ? classifiedType : merchDataValue ? 'merch_drop' : tapeDataValue ? 'tape_share' : attachedSong ? 'song' : pollDataValue ? 'poll' : eventDataValue ? 'event' : 'post',
        category: classifiedDataValue ? classifiedType : undefined,
        workspace_type: activeWorkspace,
        workspaceType: activeWorkspace,
        persona_id: resolvedPersona.id,
        authorRole: authorRole,
        authorName: authorName,
        authorAvatar: authorAvatar,
        author: {
          id: resolvedPersona.entityId ? resolvedPersona.entityId : (isBandRole ? (activeBand?.id || activeAuthorId) : activeAuthorId),
          ...(resolvedBandIdForPost ? { band_id: resolvedBandIdForPost } : {}),
          personaId: resolvedPersona.id,
          entityId: resolvedPersona.entityId,
          entitySlug: resolvedPersona.entitySlug,
          name: authorName,
          realName: authorRealName,
          avatar: authorAvatar,
          role: authorRole,
          portalRole: portalRole,
          postedBy: postedByValue,
          workspace_type: activeWorkspace,
          workspaceType: activeWorkspace,
          isBand: isBandRole,
          band_name: isBandRole ? authorName : undefined,
        } as any,
        timeAgo: 'Just now',
        timestamp: new Date().toISOString(),
        created_at: new Date().toISOString(),
        content: newPostText || (festivalDataValue ? `🎪 Official Lineup Billing for ${festivalDataValue.editionName}` : ''),
        tag: festivalDataValue ? 'FESTIVAL LINEUP' : classifiedDataValue ? (classifiedType === 'gear' ? 'GEAR SWAP' : 'CLASSIFIED') : newPostTag,
        image: finalImage,
        mediaUrl: mediaUrlToUse,
        media_url: mediaUrlToUse,
        images: finalImages && finalImages.length > 0 ? finalImages : [],
        bandcampUrl: isBandcampMedia ? mediaUrlToUse : undefined,
        bandcamp_url: isBandcampMedia ? mediaUrlToUse : undefined,
        bandcampData: resolvedBandcampData,
        bandcamp_data: resolvedBandcampData,
        youtubeId: ytId,
        youtube_id: ytId,
        youtubeUrl: ytUrl,
        youtube_url: ytUrl,
        location: taggedVenue || (eventDataValue ? eventDataValue.locationName : (festivalDataValue ? `${festivalDataValue.city}${festivalDataValue.state ? `, ${festivalDataValue.state}` : ''}` : undefined)),
        taggedVenue: taggedVenue.trim() || undefined,
        tagged_venue: taggedVenue.trim() || undefined,
        groundedVenue: resolvedGroundedVenue,
        grounded_venue: resolvedGroundedVenue,
        reactions: [{ type: 'flame', count: 0, active: false }],
        comments: [],
        topComment: undefined,
        songData: attachedSong
          ? {
              band: attachedSong.band,
              title: attachedSong.title,
              album: attachedSong.album,
              duration: attachedSong.duration,
              audioUrl: (attachedSong as any).audioUrl || (attachedSong as any).url || (attachedSong as any).audio_url,
              coverArt: (attachedSong as any).coverArt || (attachedSong as any).image,
              audioSourceType: (attachedSong as any).audioSourceType || undefined,
              isPreview: Boolean((attachedSong as any).isPreview),
              releaseYear: (attachedSong as any).releaseYear || undefined,
              tracks: Array.isArray((attachedSong as any).tracks) && (attachedSong as any).tracks.length > 0
                ? (attachedSong as any).tracks.map((tr: any) => ({
                    title: tr?.title || 'Untitled Track',
                    duration: tr?.duration || '3:30',
                  }))
                : undefined,
            }
          : undefined,
        pollData: pollDataValue,
        merchData: merchDataValue,
        tapeData: tapeDataValue,
        eventData: eventDataValue,
        festivalData: festivalDataValue,
        festival_data: festivalDataValue,
        classifiedData: classifiedDataValue,
        classified_data: classifiedDataValue,
      };

      await syncPostToSupabase(newPost, activeAuthorId);
      setFeed((prev) => [newPost, ...prev]);

      // Dispatch real-time push notification based on content category
      if (eventDataValue) {
        pushManager.sendPushToServer({
          title: `🤘 Band En Route: ${authorName}`,
          body: `${authorName} published show date in ${eventDataValue.city || eventDataValue.locationName || 'your area'}: "${eventDataValue.title}"!`,
          category: 'tour_proximity',
          priority: 'P0',
          targetTab: 'social',
          data: { bandName: authorName, city: eventDataValue.city || eventDataValue.locationName, type: 'tour_proximity' }
        }).catch(() => {});
      } else if (tapeDataValue) {
        pushManager.sendPushToServer({
          title: `🔥 Soundboard Tape Premiere: ${authorName}`,
          body: `New live tape dropped: "${tapeDataValue.title}"!`,
          category: 'exclusive_content',
          priority: 'P1',
          targetTab: 'social',
          data: { bandName: authorName, tapeTitle: tapeDataValue.title, type: 'tape_premiere' }
        }).catch(() => {});
      } else if (merchDataValue) {
        pushManager.sendPushToServer({
          title: `⚡ Merch Drop Launch: ${merchDataValue.name}`,
          body: `Limited merch drop by ${authorName} is live now!`,
          category: 'scarcity_merch_drop',
          priority: 'P0',
          targetTab: 'merch',
          data: { bandName: authorName, merchName: merchDataValue.name, type: 'merch_drop' }
        }).catch(() => {});
      }

      setNewPostText('');
      setNewPostTag('');
      setMediaUrl('');
      setSelectedMediaFiles([]);
      setYoutubeUrl('');
      setTaggedVenue('');
      if (setAttachedSong) setAttachedSong(null);
      setPollQuestion('');
      setPollOptions(['', '']);
      setMerchDropName('');
      setMerchDropPrice('25');
      setMerchDropThumbnail('https://images.unsplash.com/photo-1572913017567-02f06497f1f9?w=500');
      setMerchDropImages(['https://images.unsplash.com/photo-1572913017567-02f06497f1f9?w=500']);
      setMerchDropCategory('Apparel');
      setMerchDropDescription('');
      setMerchDropVariants(['S', 'M', 'L', 'XL', '2XL']);
      setMerchDropStock('50');
      setMerchDropIsUnlimited(false);
      setMerchDropAllowNegotiation(true);
      setMerchDropIsTimed(false);
      setMerchDropTimerHours('24');
      setMerchDropTimerMinutes('0');
      setMerchDropBandId('');
      setMerchDropBandName('');
      setMerchDropInventoryId('');
      setTapeTitle('');
      setTapeBand('');
      setTapeDate('');
      setTapeDuration('');
      setTapeAudioUrl('');
      setTapeAudioFileName('');

      // Reset Event states
      setEventTitle('');
      setEventType('DIY Show');
      setEventDate('');
      setEventTime('8:00 PM');
      setEventLocationName('');
      setEventAddress('');
      setEventIsSecret(false);
      setEventLineup('');
      setEventFlyerUrl('');
      setEventDescription('');
      setEventCost('Free / Donation');
      setEventTicketUrl('');
      setClassifiedTitle('');
      setClassifiedPrice('150');
      setClassifiedCondition('Good');
      setClassifiedBrand('');
      setClassifiedYear('');
      setClassifiedLocation('');
      setClassifiedDescription('');
      setShowTapeInput(false);
      setShowMediaInput(false);
      setShowYoutubeInput(false);
      setShowVenueInput(false);
    } catch (err) {
      console.error('Failed to create post:', err);
      triggerNotification?.('⚠️ Failed to publish post.');
    } finally {
      setIsSubmittingPost(false);
    }
  };

  return {
    // Clearance
    localClearance,
    setLocalClearance,
    currentClearance,
    updateClearance,
    proClearanceLevel,

    // Composer & Post state
    postIdentity,
    setPostIdentity,
    newPostText,
    setNewPostText,
    editingPostId,
    setEditingPostId,
    editingPostText,
    setEditingPostText,
    editingPostImages,
    setEditingPostImages,
    deleteConfirmPostId,
    setDeleteConfirmPostId,
    mentionQuery,
    setMentionQuery,
    newPostTag,
    setNewPostTag,
    showTagWarning,
    setShowTagWarning,
    showContentWarning,
    setShowContentWarning,
    expandedComments,
    setExpandedComments,
    mediaUrl,
    setMediaUrl,
    selectedMediaFiles,
    setSelectedMediaFiles,
    isSubmittingPost,
    setIsSubmittingPost,
    isDetectingLocation,
    setIsDetectingLocation,
    youtubeUrl,
    setYoutubeUrl,
    taggedVenue,
    setTaggedVenue,
    taggedBands,
    setTaggedBands,
    showMediaInput,
    setShowMediaInput,
    showYoutubeInput,
    setShowYoutubeInput,
    showVenueInput,
    setShowVenueInput,
    showPollModal,
    setShowPollModal,
    showMerchDropModal,
    setShowMerchDropModal,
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
    merchDropName,
    setMerchDropName,
    merchDropPrice,
    setMerchDropPrice,
    merchDropThumbnail,
    setMerchDropThumbnail,
    merchDropImages,
    setMerchDropImages,
    merchDropCategory,
    setMerchDropCategory,
    merchDropDescription,
    setMerchDropDescription,
    merchDropVariants,
    setMerchDropVariants,
    merchDropStock,
    setMerchDropStock,
    merchDropIsUnlimited,
    setMerchDropIsUnlimited,
    merchDropAllowNegotiation,
    setMerchDropAllowNegotiation,
    merchDropIsTimed,
    setMerchDropIsTimed,
    merchDropTimerHours,
    setMerchDropTimerHours,
    merchDropTimerMinutes,
    setMerchDropTimerMinutes,
    merchDropBandId,
    setMerchDropBandId,
    merchDropBandName,
    setMerchDropBandName,
    merchDropInventoryId,
    setMerchDropInventoryId,
    commentInputs,
    setCommentInputs,

    // Tape state
    showTapeInput,
    setShowTapeInput,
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
    setTapeAudioFileName,
    isUploadingTapeAudio,
    setIsUploadingTapeAudio,
    tapeFileInputRef,

    // DIY Event states
    showEventModal,
    setShowEventModal,
    eventTitle,
    setEventTitle,
    eventType,
    setEventType,
    eventDate,
    setEventDate,
    eventTime,
    setEventTime,
    eventLocationName,
    setEventLocationName,
    eventAddress,
    setEventAddress,
    eventIsSecret,
    setEventIsSecret,
    eventLineup,
    setEventLineup,
    eventFlyerUrl,
    setEventFlyerUrl,
    eventDescription,
    setEventDescription,
    eventCost,
    setEventCost,
    eventTicketUrl,
    setEventTicketUrl,

    // Classifieds & Gear Swap
    classifiedType,
    setClassifiedType,
    classifiedTitle,
    setClassifiedTitle,
    classifiedPrice,
    setClassifiedPrice,
    classifiedCondition,
    setClassifiedCondition,
    classifiedBrand,
    setClassifiedBrand,
    classifiedYear,
    setClassifiedYear,
    classifiedLocation,
    setClassifiedLocation,
    classifiedDescription,
    setClassifiedDescription,

    // Filters
    shopCategory,
    setShopCategory,
    shopBrandFilter,
    setShopBrandFilter,
    communityCategory,
    setCommunityCategory,
    shopSearchQuery,
    setShopSearchQuery,
    forumSearch,
    setForumSearch,
    forumCategory,
    setForumCategory,
    forumPrimaryGenre,
    setForumPrimaryGenre,
    forumMicroGenre,
    setForumMicroGenre,

    // Handlers
    handleDetectLocation,
    handleMediaUpload,
    removeMediaFile,
    handleReaction,
    handleEditPost,
    handleSaveEdit,
    handleDeletePost,
    handleCreatePost,
  };
}
