import React, { useState, useRef, useEffect, useMemo } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  PlaySquare,
  X,
  Video,
  RefreshCw,
  Scissors,
  Zap,
  AlertCircle,
  Link2,
  Upload,
  ImagePlus,
  Plus,
  Trash2,
} from 'lucide-react';
import { uploadClipVideoFile, uploadClipThumbnailFile } from '../../../supabase';
import {
  saveClipMediaBlob,
  generateVideoThumbnailBlob,
  resolveValidClipUserId,
  generateClipUUID,
  resolveClipIdentityScope,
  syncClipMetadataToBackend,
} from '../utils/clipsPersistenceService';
import { ensureProfileRowExists } from '../utils/postSyncUtils';
import { pushManager } from '../../../lib/pushNotifications';
import { authFetch, getSupabaseAccessToken } from '../../../utils/apiConfig';
import {
  MAX_CLIP_VIDEO_SIZE_BYTES,
  MAX_UPLOAD_SIZE_BYTES,
  emitUploadErrorToast,
} from '../../../lib/uploadGuard';
import { invalidateSupabaseQueryCache } from '../../../lib/supabaseQueryCache';
import {
  MAX_CLIP_GENRE_TAGS,
  MAX_CLIP_TAG_LENGTH,
  PRESET_CLIP_GENRE_TAGS,
  addClipGenreTag,
  normalizeClipGenreTag,
  parseClipGenreTags,
  removeClipGenreTag,
  resolveCompactAuthorLabel,
  resolveUploadClipWorkspaceAccent,
  resolveUrlMediaPreview,
  serializeClipGenreTags,
  togglePresetClipGenreTag,
  type ClipMediaSourceMode,
} from './uploadClipHelpers';

export {
  MAX_CLIP_GENRE_TAGS,
  MAX_CLIP_TAG_LENGTH,
  PRESET_CLIP_GENRE_TAGS,
  addClipGenreTag,
  normalizeClipGenreTag,
  parseClipGenreTags,
  removeClipGenreTag,
  resolveCompactAuthorLabel,
  resolveUploadClipWorkspaceAccent,
  resolveUrlMediaPreview,
  serializeClipGenreTags,
  togglePresetClipGenreTag,
  type ClipMediaSourceMode,
};

export interface ClipPinnedAttachmentInput {
  type: 'show' | 'merch';
  id?: string;
  title: string;
  subtitle?: string;
  price?: string;
  ctaLabel?: string;
}

interface UploadClipModalProps {
  showUploadClipModal: boolean;
  setShowUploadClipModal: (val: boolean) => void;
  newClipVideoUrl: string;
  setNewClipVideoUrl: (val: string) => void;
  selectedClipFile: File | null;
  setSelectedClipFile: (file: File | null) => void;
  newClipCaption: string;
  setNewClipCaption: (val: string) => void;
  newClipTitle?: string;
  setNewClipTitle?: (val: string) => void;
  newClipSongTitle: string;
  setNewClipSongTitle: (val: string) => void;
  newClipBandName: string;
  setNewClipBandName: (val: string) => void;
  newClipTags: string;
  setNewClipTags: (val: string) => void;
  setClips: React.Dispatch<React.SetStateAction<any[]>>;
  userProfile?: any;
  activeBand?: any;
  portalRole?: string;
  triggerNotification?: (msg: string) => void;
  getSupabase?: () => any;
  initialMediaSourceMode?: ClipMediaSourceMode;
}

const ALLOWED_VIDEO_EXTENSIONS = /\.(mp4|mov|webm|m4v)$/i;
const ALLOWED_VIDEO_MIMES = new Set([
  'video/mp4',
  'video/quicktime',
  'video/webm',
  'video/x-m4v',
]);

const ALLOWED_COVER_EXTENSIONS = /\.(jpg|jpeg|png|webp)$/i;
const ALLOWED_COVER_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);

function formatSec(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s < 10 ? '0' : ''}${s}`;
}

function isRemotePermanentVideoUrl(url?: string | null): boolean {
  if (!url || typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed || trimmed.startsWith('blob:') || trimmed.startsWith('data:')) return false;
  return (
    trimmed.startsWith('http://') ||
    trimmed.startsWith('https://') ||
    trimmed.startsWith('/uploads/')
  );
}

export const UploadClipModal: React.FC<UploadClipModalProps> = ({
  showUploadClipModal,
  setShowUploadClipModal,
  newClipVideoUrl,
  setNewClipVideoUrl,
  selectedClipFile,
  setSelectedClipFile,
  newClipCaption,
  setNewClipCaption,
  newClipTitle = '',
  setNewClipTitle,
  newClipSongTitle,
  setNewClipSongTitle,
  newClipBandName,
  setNewClipBandName,
  newClipTags,
  setNewClipTags,
  setClips,
  userProfile,
  activeBand,
  portalRole,
  triggerNotification,
  getSupabase,
  initialMediaSourceMode,
}) => {
  const [isUploadingClip, setIsUploadingClip] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadInBackground, setUploadInBackground] = useState(false);
  const [uploadStatusText, setUploadStatusText] = useState('');
  const [uploadErrorMsg, setUploadErrorMsg] = useState<string | null>(null);

  const [mediaSourceMode, setMediaSourceMode] = useState<ClipMediaSourceMode>(() => {
    if (initialMediaSourceMode) return initialMediaSourceMode;
    if (!selectedClipFile && isRemotePermanentVideoUrl(newClipVideoUrl)) return 'url';
    return 'file';
  });

  const [selectedCoverFile, setSelectedCoverFile] = useState<File | null>(null);
  const [customCoverPreviewUrl, setCustomCoverPreviewUrl] = useState<string>('');
  const [customTagDraft, setCustomTagDraft] = useState<string>('');
  const [tagLimitWarning, setTagLimitWarning] = useState<boolean>(false);

  const previewVideoRef = useRef<HTMLVideoElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const coverInputRef = useRef<HTMLInputElement | null>(null);
  const previewBlobUrlRef = useRef<string | null>(null);
  const coverBlobUrlRef = useRef<string | null>(null);

  const [videoDurationSec, setVideoDurationSec] = useState<number>(30);
  const [trimStartSec, setTrimStartSec] = useState<number>(0);
  const [trimEndSec, setTrimEndSec] = useState<number>(30);
  const [previewCurrentSec, setPreviewCurrentSec] = useState<number>(0);
  const [breakdownDropSec, setBreakdownDropSec] = useState<number | null>(null);

  const [pinMode, setPinMode] = useState<'none' | 'show' | 'merch'>('none');
  const [pinTitle, setPinTitle] = useState('');
  const [pinSubtitle, setPinSubtitle] = useState('');
  const [pinPrice, setPinPrice] = useState('$25');

  const identityScope = resolveClipIdentityScope(
    userProfile,
    activeBand,
    portalRole,
    newClipBandName
  );

  const workspaceAccent = useMemo(
    () => resolveUploadClipWorkspaceAccent(portalRole, userProfile?.active_workspace),
    [portalRole, userProfile?.active_workspace]
  );

  const compactAuthorLabel = useMemo(
    () => resolveCompactAuthorLabel(userProfile, identityScope),
    [userProfile, identityScope]
  );

  const activeTags = useMemo(() => parseClipGenreTags(newClipTags), [newClipTags]);
  const isAtTagLimit = activeTags.length >= MAX_CLIP_GENRE_TAGS;

  const urlPreview = useMemo(
    () => (mediaSourceMode === 'url' ? resolveUrlMediaPreview(newClipVideoUrl) : resolveUrlMediaPreview('')),
    [mediaSourceMode, newClipVideoUrl]
  );

  const revokePreviewBlobUrl = () => {
    if (previewBlobUrlRef.current) {
      try {
        URL.revokeObjectURL(previewBlobUrlRef.current);
      } catch (_) {}
      previewBlobUrlRef.current = null;
    }
  };

  const revokeCoverBlobUrl = () => {
    if (coverBlobUrlRef.current) {
      try {
        URL.revokeObjectURL(coverBlobUrlRef.current);
      } catch (_) {}
      coverBlobUrlRef.current = null;
    }
  };

  useEffect(() => {
    if (showUploadClipModal && portalRole === 'band' && activeBand?.name && !newClipBandName) {
      setNewClipBandName(activeBand.name);
    }
    if (!showUploadClipModal) {
      setUploadErrorMsg(null);
      setTagLimitWarning(false);
    }
  }, [showUploadClipModal, portalRole, activeBand?.name]);

  useEffect(() => {
    if (!newClipVideoUrl) {
      setVideoDurationSec(30);
      setTrimStartSec(0);
      setTrimEndSec(30);
      setBreakdownDropSec(null);
      setPreviewCurrentSec(0);
    }
  }, [newClipVideoUrl]);

  useEffect(() => {
    return () => {
      revokePreviewBlobUrl();
      revokeCoverBlobUrl();
    };
  }, []);

  const handleSelectMediaMode = (mode: ClipMediaSourceMode) => {
    if (mode === mediaSourceMode) return;
    setUploadErrorMsg(null);
    setMediaSourceMode(mode);
    if (mode === 'url' && newClipVideoUrl.startsWith('blob:')) {
      revokePreviewBlobUrl();
      setSelectedClipFile(null);
      setNewClipVideoUrl('');
    } else if (mode === 'file' && isRemotePermanentVideoUrl(newClipVideoUrl)) {
      setNewClipVideoUrl('');
    }
  };

  const handleVideoFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    setUploadErrorMsg(null);

    if (!file) return;

    const mime = (file.type || '').toLowerCase().split(';')[0].trim();
    const validType =
      (mime && ALLOWED_VIDEO_MIMES.has(mime)) || ALLOWED_VIDEO_EXTENSIONS.test(file.name || '');

    if (!validType) {
      const msg = 'Unsupported video format. Please select an MP4, MOV, or WEBM clip.';
      setUploadErrorMsg(msg);
      emitUploadErrorToast(msg);
      triggerNotification?.(msg);
      return;
    }

    if (file.size > MAX_CLIP_VIDEO_SIZE_BYTES) {
      const sizeMb = (file.size / (1024 * 1024)).toFixed(1);
      const msg = `Clip "${file.name}" is ${sizeMb} MB, exceeding the 50 MB upload limit.`;
      setUploadErrorMsg(msg);
      emitUploadErrorToast(msg);
      triggerNotification?.(msg);
      return;
    }

    revokePreviewBlobUrl();
    const previewUrl = URL.createObjectURL(file);
    previewBlobUrlRef.current = previewUrl;
    setSelectedClipFile(file);
    setNewClipVideoUrl(previewUrl);
    setMediaSourceMode('file');
  };

  const handleCoverFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    setUploadErrorMsg(null);

    if (!file) return;

    const mime = (file.type || '').toLowerCase().split(';')[0].trim();
    const validType =
      (mime && ALLOWED_COVER_MIMES.has(mime)) || ALLOWED_COVER_EXTENSIONS.test(file.name || '');

    if (!validType) {
      const msg = 'Unsupported cover format. Please choose a JPG, PNG, or WEBP image.';
      setUploadErrorMsg(msg);
      triggerNotification?.(msg);
      return;
    }

    if (file.size > MAX_UPLOAD_SIZE_BYTES) {
      const msg = 'Cover image exceeds the 5 MB limit.';
      setUploadErrorMsg(msg);
      triggerNotification?.(msg);
      return;
    }

    revokeCoverBlobUrl();
    const previewUrl = URL.createObjectURL(file);
    coverBlobUrlRef.current = previewUrl;
    setSelectedCoverFile(file);
    setCustomCoverPreviewUrl(previewUrl);
  };

  const handleClearCover = () => {
    revokeCoverBlobUrl();
    setSelectedCoverFile(null);
    setCustomCoverPreviewUrl('');
  };

  const commitCustomTagDraft = (rawValue: string = customTagDraft) => {
    if (!rawValue.trim()) {
      setCustomTagDraft('');
      return;
    }
    const { tags, limitReached } = addClipGenreTag(activeTags, rawValue);
    setNewClipTags(serializeClipGenreTags(tags));
    setCustomTagDraft('');
    setTagLimitWarning(limitReached);
  };

  const handleCustomTagKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault();
      commitCustomTagDraft(customTagDraft);
    } else if (e.key === 'Backspace' && !customTagDraft && activeTags.length > 0) {
      const lastTag = activeTags[activeTags.length - 1];
      setNewClipTags(serializeClipGenreTags(removeClipGenreTag(activeTags, lastTag)));
      setTagLimitWarning(false);
    }
  };

  const handleCustomTagChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value;
    if (val.includes(',')) {
      const parts = val.split(',');
      const trailing = parts.pop() || '';
      const completed = parts.join(',');
      if (completed.trim()) {
        const { tags, limitReached } = addClipGenreTag(activeTags, completed);
        setNewClipTags(serializeClipGenreTags(tags));
        setTagLimitWarning(limitReached);
      }
      setCustomTagDraft(trailing);
      return;
    }
    setCustomTagDraft(val.slice(0, MAX_CLIP_TAG_LENGTH + 2));
    if (tagLimitWarning && !isAtTagLimit) setTagLimitWarning(false);
  };

  const handleRemoveTag = (tag: string) => {
    setNewClipTags(serializeClipGenreTags(removeClipGenreTag(activeTags, tag)));
    setTagLimitWarning(false);
  };

  const handleTogglePresetTag = (preset: string) => {
    const { tags, limitReached } = togglePresetClipGenreTag(activeTags, preset);
    setNewClipTags(serializeClipGenreTags(tags));
    setTagLimitWarning(limitReached);
  };

  const handlePostClip = async () => {
    setUploadErrorMsg(null);

    if (!newClipVideoUrl && !selectedClipFile) {
      const msg = 'Please provide a video URL or select an MP4/MOV/WEBM clip file.';
      setUploadErrorMsg(msg);
      triggerNotification?.(msg);
      return;
    }

    if (selectedClipFile && selectedClipFile.size > MAX_CLIP_VIDEO_SIZE_BYTES) {
      const msg = 'Selected video exceeds the 50 MB upload limit.';
      setUploadErrorMsg(msg);
      triggerNotification?.(msg);
      return;
    }

    setIsUploadingClip(true);
    setUploadProgress(15);
    setUploadStatusText('Preparing clip media...');

    const supabaseClient = getSupabase ? getSupabase() : null;
    const validUserId = await resolveValidClipUserId(supabaseClient, userProfile);
    const clipId = generateClipUUID();

    if (selectedClipFile) {
      try {
        await saveClipMediaBlob(clipId, selectedClipFile);
      } catch (err) {
        console.warn('Failed to cache media blob locally:', err);
      }
    }

    const mergedTags = customTagDraft.trim()
      ? addClipGenreTag(activeTags, customTagDraft).tags
      : activeTags;
    const cleanTags = mergedTags.length > 0 ? mergedTags : ['SLAM', 'LIVE'];

    const resolvedScope = resolveClipIdentityScope(
      userProfile,
      activeBand,
      portalRole,
      newClipBandName
    );
    const username = resolvedScope.creatorName;
    const avatar = resolvedScope.avatarUrl;
    const bandName = resolvedScope.bandName;
    const songTitle = newClipSongTitle || 'Pit Anthem';
    const title = newClipTitle || newClipCaption || 'Live Clip';
    const caption = newClipCaption || title;
    const role = resolvedScope.roleBadge;

    const pinnedAttachment: ClipPinnedAttachmentInput | undefined =
      pinMode !== 'none' && pinTitle.trim()
        ? {
            type: pinMode,
            id: `pin_${Date.now()}`,
            title: pinTitle.trim(),
            subtitle:
              pinSubtitle.trim() ||
              (pinMode === 'show' ? 'Upcoming Live Show' : 'Limited Scene Merch Drop'),
            price: pinPrice.trim() || (pinMode === 'show' ? '$25' : '$35'),
            ctaLabel: pinMode === 'show' ? 'RSVP / Tickets' : 'Grab Merch',
          }
        : undefined;

    const effectiveTrimStart = Math.max(0, Math.min(trimStartSec, trimEndSec - 1));
    const effectiveTrimEnd = Math.max(effectiveTrimStart + 1, trimEndSec);
    const effectiveDuration = Math.max(1, Math.round(effectiveTrimEnd - effectiveTrimStart));

    const buildClipPayload = (activeUrl: string, uploadedThumbUrl: string) => ({
      id: clipId,
      user_id: validUserId,
      profile_id: validUserId,
      band_id: resolvedScope.bandId,
      workspace_type: resolvedScope.workspaceType,
      username,
      creator: username,
      author: username,
      avatar,
      role,
      video_url: activeUrl,
      videoUrl: activeUrl,
      thumbnail_url: uploadedThumbUrl,
      thumbnailUrl: uploadedThumbUrl,
      caption,
      title,
      song_title: songTitle,
      songTitle,
      band_name: bandName,
      bandName,
      audio: `${bandName} - ${songTitle}`,
      tags: cleanTags,
      trimStartSec: effectiveTrimStart > 0 ? effectiveTrimStart : undefined,
      trimEndSec: effectiveTrimEnd < videoDurationSec ? effectiveTrimEnd : undefined,
      breakdownDropSec: breakdownDropSec !== null ? breakdownDropSec : undefined,
      pinnedAttachment,
      duration: effectiveDuration,
      likes: 0,
      likes_count: 0,
      comments: 0,
      comments_count: 0,
      shares: 0,
      shares_count: 0,
      views: 1,
      views_count: 1,
      hasLiked: false,
      created_at: new Date().toISOString(),
    });

    const persistClipToSupabase = async (
      activeUrl: string,
      uploadedThumbUrl: string,
      clipObj: any
    ) => {
      if (!supabaseClient || !isRemotePermanentVideoUrl(activeUrl)) return null;
      try {
        const payload: any = {
          id: clipId,
          user_id: validUserId,
          profile_id: validUserId,
          video_url: activeUrl,
          caption,
          title,
          description: caption,
          song_title: songTitle,
          band_name: bandName,
          band_id: resolvedScope.bandId,
          workspace_type: resolvedScope.workspaceType,
          username,
          avatar,
          thumbnail_url: uploadedThumbUrl || null,
          duration: effectiveDuration,
          likes_count: 0,
          comments_count: 0,
          shares_count: 0,
          views_count: 1,
          tags: cleanTags,
          created_at: clipObj.created_at,
        };

        const { data, error: insErr } = await supabaseClient
          .from('clips')
          .upsert([payload], { onConflict: 'id' })
          .select();

        if (!insErr && data && data[0]) {
          return data[0];
        }

        if (insErr) {
          if (insErr.code === '23503') {
            try {
              await ensureProfileRowExists(supabaseClient, validUserId, userProfile);
              const { data: retryData, error: retryErr } = await supabaseClient
                .from('clips')
                .upsert([payload], { onConflict: 'id' })
                .select();
              if (!retryErr && retryData && retryData[0]) {
                return retryData[0];
              }
            } catch (_) {}
          }

          const corePayload = {
            id: clipId,
            user_id: payload.user_id || validUserId,
            video_url: activeUrl,
            caption,
            song_title: songTitle,
            band_name: bandName,
            created_at: clipObj.created_at,
          };
          const { data: coreData, error: coreErr } = await supabaseClient
            .from('clips')
            .upsert([corePayload], { onConflict: 'id' })
            .select();
          if (!coreErr && coreData && coreData[0]) {
            return coreData[0];
          }
        }
      } catch (dbErr) {
        console.error('[UploadClipModal] Database insert error:', dbErr);
      }
      return null;
    };

    const resetModalForm = () => {
      revokePreviewBlobUrl();
      revokeCoverBlobUrl();
      setNewClipCaption('');
      if (setNewClipTitle) setNewClipTitle('');
      setNewClipVideoUrl('');
      setSelectedClipFile(null);
      setSelectedCoverFile(null);
      setCustomCoverPreviewUrl('');
      setCustomTagDraft('');
      setTagLimitWarning(false);
      setPinMode('none');
      setPinTitle('');
      setPinSubtitle('');
      setBreakdownDropSec(null);
      setUploadErrorMsg(null);
      setShowUploadClipModal(false);
    };

    const coverFileForUpload = selectedCoverFile;
    const localCoverUrlSnapshot = customCoverPreviewUrl;

    if (uploadInBackground && selectedClipFile) {
      const localPreviewUrl = newClipVideoUrl || URL.createObjectURL(selectedClipFile);
      const localClipObj = buildClipPayload(localPreviewUrl, localCoverUrlSnapshot || '');
      const fileToUpload = selectedClipFile;

      setClips((prev) => {
        const updated = [localClipObj, ...prev.filter((c) => c.id !== clipId)];
        try {
          localStorage.setItem('nexus_saved_clips', JSON.stringify(updated));
        } catch (_) {}
        return updated;
      });

      resetModalForm();
      setIsUploadingClip(false);

      (async () => {
        try {
          const [remoteUrl, thumbSource] = await Promise.all([
            uploadClipVideoFile(fileToUpload, validUserId, 'clip'),
            coverFileForUpload
              ? Promise.resolve<Blob | null>(coverFileForUpload)
              : generateVideoThumbnailBlob(fileToUpload).catch(() => null),
          ]);

          if (!isRemotePermanentVideoUrl(remoteUrl)) {
            throw new Error('Could not upload clip video to storage.');
          }

          const remoteThumbUrl = thumbSource
            ? await uploadClipThumbnailFile(thumbSource, validUserId, `clip_${clipId}`)
            : '';

          const remoteClipObj = {
            ...localClipObj,
            video_url: remoteUrl,
            videoUrl: remoteUrl,
            thumbnail_url: remoteThumbUrl,
            thumbnailUrl: remoteThumbUrl,
          };

          await persistClipToSupabase(remoteUrl, remoteThumbUrl, remoteClipObj);
          await syncClipMetadataToBackend(clipId, remoteClipObj, supabaseClient);

          try {
            if (await getSupabaseAccessToken()) {
              await authFetch('/api/clips', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(remoteClipObj),
              });
            }
          } catch (_) {}

          invalidateSupabaseQueryCache('social_clips_');

          setClips((prev) => prev.map((c) => (c.id === clipId ? remoteClipObj : c)));

          try {
            const raw = localStorage.getItem('nexus_saved_clips');
            if (raw) {
              const list = JSON.parse(raw);
              if (Array.isArray(list)) {
                const updated = list.map((c: any) => (c.id === clipId ? remoteClipObj : c));
                localStorage.setItem('nexus_saved_clips', JSON.stringify(updated));
              }
            }
          } catch (_) {}

          pushManager
            .sendPushToServer({
              title: `New Clip Drop: ${bandName}`,
              body: `"${title || caption || 'New clip reel live now!'}"`,
              category: 'exclusive_content',
              priority: 'P1',
              targetTab: 'social',
              data: { clipId, bandName, type: 'clip_drop' },
            })
            .catch(() => {});
        } catch (bgErr: any) {
          const msg = bgErr?.message || 'Background clip upload failed. Please try again.';
          triggerNotification?.(msg);
          emitUploadErrorToast(msg);
        }
      })();

      return;
    }

    try {
      let remoteUrl = '';
      let uploadedThumbUrl = '';

      if (selectedClipFile) {
        setUploadProgress(35);
        setUploadStatusText('Uploading video to cloud storage...');

        const [uploadedVideoUrl, thumbSource] = await Promise.all([
          uploadClipVideoFile(selectedClipFile, validUserId, 'clip'),
          coverFileForUpload
            ? Promise.resolve<Blob | null>(coverFileForUpload)
            : generateVideoThumbnailBlob(selectedClipFile).catch(() => null),
        ]);

        if (!isRemotePermanentVideoUrl(uploadedVideoUrl)) {
          throw new Error('Video upload did not return a permanent cloud URL.');
        }

        remoteUrl = uploadedVideoUrl;
        setUploadProgress(70);

        if (thumbSource) {
          setUploadStatusText('Uploading clip thumbnail...');
          uploadedThumbUrl = await uploadClipThumbnailFile(
            thumbSource,
            validUserId,
            `clip_${clipId}`
          );
        }
        setUploadProgress(80);
      } else if (isRemotePermanentVideoUrl(newClipVideoUrl)) {
        remoteUrl = newClipVideoUrl.trim();
        setUploadProgress(60);
        if (coverFileForUpload) {
          setUploadStatusText('Uploading custom cover...');
          try {
            uploadedThumbUrl = await uploadClipThumbnailFile(
              coverFileForUpload,
              validUserId,
              `clip_${clipId}`
            );
          } catch {
            uploadedThumbUrl = localCoverUrlSnapshot || '';
          }
        } else {
          const previewMeta = resolveUrlMediaPreview(remoteUrl);
          if (previewMeta.thumbnailUrl) {
            uploadedThumbUrl = previewMeta.thumbnailUrl;
          }
        }
        setUploadProgress(75);
      } else {
        throw new Error(
          'Please enter a valid http/https video or YouTube URL, or select a video file.'
        );
      }

      const newClipObj = buildClipPayload(remoteUrl, uploadedThumbUrl);

      setUploadProgress(90);
      setUploadStatusText('Saving clip record to database...');

      await persistClipToSupabase(remoteUrl, uploadedThumbUrl, newClipObj);
      await syncClipMetadataToBackend(clipId, newClipObj, supabaseClient);

      try {
        if (await getSupabaseAccessToken()) {
          await authFetch('/api/clips', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(newClipObj),
          });
        }
      } catch (_) {}

      invalidateSupabaseQueryCache('social_clips_');

      setUploadProgress(100);
      setUploadStatusText('Complete!');

      setClips((prev) => {
        const updated = [newClipObj, ...prev.filter((c) => c.id !== clipId)];
        try {
          localStorage.setItem('nexus_saved_clips', JSON.stringify(updated));
        } catch (_) {}
        return updated;
      });

      resetModalForm();
      triggerNotification?.('Clip published to Nexus Core!');
    } catch (err: any) {
      console.error('Failed to upload clip:', err);
      const errMessage = err?.message || 'Clip upload failed. Please try again.';
      setUploadErrorMsg(errMessage);
      triggerNotification?.(errMessage);
    } finally {
      setIsUploadingClip(false);
      setUploadProgress(0);
      setUploadStatusText('');
    }
  };

  return (
    <AnimatePresence>
      {showUploadClipModal && (
        <motion.div
          key="modal-backdrop-uploadclipmodal-1"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 bg-black/85 backdrop-blur-md z-[10010] flex justify-center items-end sm:items-center overflow-y-auto p-0 sm:p-4"
        >
          <motion.div
            data-testid="upload-clip-modal"
            initial={{ scale: 0.96, opacity: 0, y: 14 }}
            animate={{ scale: 1, opacity: 1, y: 0 }}
            exit={{ scale: 0.96, opacity: 0, y: 14 }}
            className="bg-[#070709] border border-white/[0.08] rounded-t-2xl sm:rounded-2xl w-full max-w-md overflow-hidden shadow-2xl flex flex-col max-h-[92vh] sm:max-h-[88vh] my-auto"
          >
            {/* Compact Header: POST CLIP + Compact Author Pill + Close */}
            <div
              data-testid="upload-clip-header"
              className="flex items-center justify-between gap-2 px-4 py-3 border-b border-white/[0.08] bg-[#0a0a0d] shrink-0"
            >
              <div className="flex items-center gap-2 min-w-0">
                <PlaySquare className={`w-4 h-4 ${workspaceAccent.icon} shrink-0`} />
                <span className="text-xs font-black uppercase text-white tracking-wider font-display whitespace-nowrap shrink-0">
                  POST CLIP
                </span>
                <span
                  data-testid="upload-clip-author-pill"
                  className="inline-flex items-center gap-1.5 text-[11px] font-medium text-zinc-300 bg-[#111116] border border-white/[0.08] px-2 py-0.5 rounded-full min-w-0 max-w-[140px]"
                  title={compactAuthorLabel}
                >
                  {identityScope.avatarUrl ? (
                    <img
                      src={identityScope.avatarUrl}
                      alt=""
                      referrerPolicy="no-referrer"
                      className="w-3.5 h-3.5 rounded-full object-cover shrink-0"
                    />
                  ) : (
                    <span
                      aria-hidden="true"
                      className={`w-2 h-2 rounded-full shrink-0 ${workspaceAccent.dot}`}
                    />
                  )}
                  <span className="truncate">{compactAuthorLabel}</span>
                </span>
              </div>

              <button
                type="button"
                aria-label="Close Post Clip modal"
                onClick={() => {
                  revokePreviewBlobUrl();
                  revokeCoverBlobUrl();
                  setShowUploadClipModal(false);
                }}
                className="w-8 h-8 rounded-xl bg-[#111116] border border-white/[0.08] flex items-center justify-center text-zinc-400 hover:text-white hover:bg-[#191922] cursor-pointer transition-colors shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Scrollable Body */}
            <div className="p-4 flex flex-col space-y-3.5 overflow-y-auto flex-1 custom-scrollbar">
              {uploadErrorMsg && (
                <div className="p-3 rounded-xl bg-[#140a0c] border border-rose-500/40 text-rose-200 text-xs flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                  <span>{uploadErrorMsg}</span>
                </div>
              )}

              {/* Streamlined Media Source Switcher: Upload File | Paste URL */}
              <div className="space-y-2.5">
                <div
                  role="tablist"
                  aria-label="Clip media source"
                  data-testid="media-source-switcher"
                  className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[#0d0d11] border border-white/[0.08]"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={mediaSourceMode === 'file'}
                    onClick={() => handleSelectMediaMode('file')}
                    className={`flex items-center justify-center gap-1.5 py-1.5 px-2.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                      mediaSourceMode === 'file'
                        ? workspaceAccent.activeTab
                        : 'text-zinc-400 hover:text-zinc-200 border border-transparent'
                    }`}
                  >
                    <Upload className="w-3.5 h-3.5 shrink-0" />
                    <span>Upload File</span>
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={mediaSourceMode === 'url'}
                    onClick={() => handleSelectMediaMode('url')}
                    className={`flex items-center justify-center gap-1.5 py-1.5 px-2.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                      mediaSourceMode === 'url'
                        ? workspaceAccent.activeTab
                        : 'text-zinc-400 hover:text-zinc-200 border border-transparent'
                    }`}
                  >
                    <Link2 className="w-3.5 h-3.5 shrink-0" />
                    <span>Paste URL</span>
                  </button>
                </div>

                {mediaSourceMode === 'file' ? (
                  selectedClipFile && newClipVideoUrl ? (
                    <div className="space-y-3">
                      <div className="w-full h-[210px] relative rounded-xl overflow-hidden bg-black flex items-center justify-center border border-white/[0.08]">
                        <video
                          ref={previewVideoRef}
                          src={newClipVideoUrl}
                          poster={customCoverPreviewUrl || undefined}
                          className="w-full h-full object-contain"
                          controls
                          autoPlay
                          loop
                          playsInline
                          onLoadedMetadata={(e) => {
                            const dur = e.currentTarget.duration;
                            if (Number.isFinite(dur) && dur > 1) {
                              const rounded = Math.ceil(dur);
                              setVideoDurationSec(rounded);
                              setTrimStartSec(0);
                              setTrimEndSec(rounded);
                            }
                          }}
                          onTimeUpdate={(e) => {
                            const v = e.currentTarget;
                            setPreviewCurrentSec(Math.floor(v.currentTime));
                            if (v.currentTime < trimStartSec) {
                              v.currentTime = trimStartSec;
                            } else if (trimEndSec > trimStartSec && v.currentTime > trimEndSec) {
                              v.currentTime = trimStartSec;
                            }
                          }}
                        />
                        <button
                          type="button"
                          aria-label="Remove selected video"
                          onClick={() => {
                            revokePreviewBlobUrl();
                            setNewClipVideoUrl('');
                            setSelectedClipFile(null);
                            setUploadErrorMsg(null);
                          }}
                          className="absolute top-2 right-2 bg-[#070709]/85 border border-white/[0.1] p-1.5 rounded-full hover:bg-rose-600 transition-colors cursor-pointer"
                        >
                          <X className="w-4 h-4 text-white" />
                        </button>
                      </div>

                      <div className="bg-[#0d0d11] border border-white/[0.08] rounded-xl p-3 space-y-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-semibold text-white flex items-center gap-1.5 whitespace-nowrap">
                            <Scissors className={`w-3.5 h-3.5 ${workspaceAccent.icon}`} />
                            <span>Trim &amp; Breakdown</span>
                          </span>
                          <span className="text-[10px] font-mono tabular-nums text-zinc-300 bg-[#111116] border border-white/[0.08] px-2 py-0.5 rounded-md whitespace-nowrap">
                            {formatSec(trimStartSec)}–{formatSec(trimEndSec)} (
                            {Math.max(1, trimEndSec - trimStartSec)}s)
                          </span>
                        </div>

                        <div className="grid grid-cols-2 gap-3">
                          <div>
                            <div className="flex justify-between text-[10px] font-mono text-zinc-400 mb-1">
                              <span>Start</span>
                              <span className="text-white tabular-nums">{formatSec(trimStartSec)}</span>
                            </div>
                            <input
                              type="range"
                              min={0}
                              max={Math.max(1, trimEndSec - 1)}
                              step={1}
                              value={trimStartSec}
                              onChange={(e) => {
                                const next = Number(e.target.value);
                                setTrimStartSec(next);
                                if (previewVideoRef.current) {
                                  previewVideoRef.current.currentTime = next;
                                }
                              }}
                              className="w-full accent-zinc-200 cursor-pointer"
                            />
                          </div>

                          <div>
                            <div className="flex justify-between text-[10px] font-mono text-zinc-400 mb-1">
                              <span>End</span>
                              <span className="text-white tabular-nums">{formatSec(trimEndSec)}</span>
                            </div>
                            <input
                              type="range"
                              min={Math.min(videoDurationSec, trimStartSec + 1)}
                              max={Math.max(2, videoDurationSec)}
                              step={1}
                              value={trimEndSec}
                              onChange={(e) => setTrimEndSec(Number(e.target.value))}
                              className="w-full accent-zinc-200 cursor-pointer"
                            />
                          </div>
                        </div>

                        <div className="pt-2 border-t border-white/[0.06] flex flex-col gap-2">
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5">
                              <Zap className="w-3.5 h-3.5 text-amber-400" />
                              <span className="text-[11px] font-medium text-zinc-200">
                                Breakdown Drop
                              </span>
                            </div>
                            {breakdownDropSec !== null ? (
                              <div className="flex items-center gap-1.5">
                                <span className="inline-flex items-center gap-1 text-[10px] font-mono font-bold tabular-nums text-amber-300 bg-amber-500/15 border border-amber-500/35 px-2 py-0.5 rounded-md">
                                  <Zap className="w-3 h-3" />
                                  <span>{formatSec(breakdownDropSec)}</span>
                                </span>
                                <button
                                  type="button"
                                  onClick={() => setBreakdownDropSec(null)}
                                  className="text-[10px] text-zinc-400 hover:text-white cursor-pointer px-1"
                                >
                                  Clear
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() =>
                                  setBreakdownDropSec(
                                    Math.max(
                                      trimStartSec,
                                      Math.min(
                                        trimEndSec,
                                        previewCurrentSec ||
                                          Math.floor((trimStartSec + trimEndSec) / 2)
                                      )
                                    )
                                  )
                                }
                                className="px-2.5 py-1 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/35 text-amber-300 text-[10px] font-semibold font-mono tabular-nums flex items-center gap-1 cursor-pointer transition-colors whitespace-nowrap"
                              >
                                <Zap className="w-3 h-3" />
                                <span>Mark ({formatSec(previewCurrentSec)})</span>
                              </button>
                            )}
                          </div>

                          {breakdownDropSec !== null && (
                            <input
                              type="range"
                              min={trimStartSec}
                              max={trimEndSec}
                              step={1}
                              value={breakdownDropSec}
                              onChange={(e) => setBreakdownDropSec(Number(e.target.value))}
                              className="w-full accent-amber-400 cursor-pointer"
                            />
                          )}
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div
                      data-testid="upload-file-dropzone"
                      onClick={() => fileInputRef.current?.click()}
                      className="border border-dashed border-white/[0.14] hover:border-white/[0.28] rounded-xl py-5 px-4 text-center transition-colors bg-[#0d0d11] cursor-pointer"
                    >
                      <Video className={`w-7 h-7 ${workspaceAccent.icon} mx-auto mb-1.5`} />
                      <label className="text-xs font-semibold text-zinc-100 block cursor-pointer">
                        Select Video File
                        <input
                          ref={fileInputRef}
                          type="file"
                          accept="video/mp4,video/quicktime,video/webm,.mp4,.mov,.webm"
                          className="sr-only"
                          onChange={handleVideoFileChange}
                        />
                      </label>
                      <p className="text-[11px] text-zinc-400 mt-1">
                        MP4, MOV, or WEBM up to 50MB
                      </p>
                    </div>
                  )
                ) : (
                  <div className="space-y-2.5" data-testid="paste-url-panel">
                    <div className="relative">
                      <input
                        data-testid="paste-url-input"
                        type="url"
                        placeholder="Paste YouTube or direct video URL..."
                        value={newClipVideoUrl.startsWith('blob:') ? '' : newClipVideoUrl}
                        onChange={(e) => {
                          setUploadErrorMsg(null);
                          setSelectedClipFile(null);
                          setNewClipVideoUrl(e.target.value);
                        }}
                        className={`w-full bg-[#0d0d11] border border-white/[0.09] rounded-xl px-3 py-2.5 pr-8 text-xs text-white placeholder:text-zinc-500 focus:outline-none ${workspaceAccent.focusBorder}`}
                      />
                      {newClipVideoUrl && !newClipVideoUrl.startsWith('blob:') && (
                        <button
                          type="button"
                          aria-label="Clear pasted URL"
                          onClick={() => setNewClipVideoUrl('')}
                          className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded-full text-zinc-400 hover:text-white hover:bg-white/10 cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>

                    {urlPreview.isValid && (
                      <div
                        data-testid="url-thumbnail-preview"
                        className="relative rounded-xl overflow-hidden bg-black border border-white/[0.08] aspect-video"
                      >
                        {urlPreview.kind === 'youtube' && urlPreview.thumbnailUrl ? (
                          <>
                            <img
                              src={customCoverPreviewUrl || urlPreview.thumbnailUrl}
                              alt="Video link thumbnail preview"
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover"
                            />
                            <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-transparent to-black/30 pointer-events-none" />
                            <div className="absolute bottom-2 left-2.5 right-2.5 flex items-center justify-between gap-2">
                              <span className="text-[10px] font-mono font-semibold text-zinc-100 bg-[#070709]/85 border border-white/[0.1] px-2 py-0.5 rounded-md">
                                YouTube Preview
                              </span>
                              <span className="text-[10px] font-mono text-zinc-300 truncate">
                                {urlPreview.youtubeId}
                              </span>
                            </div>
                          </>
                        ) : (
                          <video
                            src={urlPreview.normalizedUrl}
                            poster={customCoverPreviewUrl || undefined}
                            className="w-full h-full object-contain"
                            controls
                            muted
                            playsInline
                          />
                        )}
                      </div>
                    )}
                  </div>
                )}

                {/* Lightweight Optional Custom Cover / Thumbnail Picker */}
                <div
                  data-testid="custom-cover-picker"
                  className="flex items-center justify-between gap-2.5 px-3 py-2 rounded-xl bg-[#0d0d11] border border-white/[0.08]"
                >
                  <input
                    ref={coverInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
                    className="sr-only"
                    onChange={handleCoverFileChange}
                  />

                  {customCoverPreviewUrl ? (
                    <>
                      <div className="flex items-center gap-2.5 min-w-0">
                        <img
                          data-testid="custom-cover-preview"
                          src={customCoverPreviewUrl}
                          alt="Custom clip cover preview"
                          referrerPolicy="no-referrer"
                          className="w-10 h-10 rounded-lg object-cover border border-white/[0.12] shrink-0"
                        />
                        <div className="min-w-0">
                          <p className="text-xs font-medium text-zinc-100 truncate">
                            {selectedCoverFile?.name || 'Custom cover'}
                          </p>
                          <p className="text-[10px] text-zinc-400">Used as Clips grid thumbnail</p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={handleClearCover}
                        aria-label="Remove custom cover"
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#111116] hover:bg-rose-500/15 border border-white/[0.08] hover:border-rose-500/40 text-[11px] font-medium text-zinc-300 hover:text-rose-200 transition-colors cursor-pointer shrink-0 whitespace-nowrap"
                      >
                        <Trash2 className="w-3 h-3" />
                        <span>Remove</span>
                      </button>
                    </>
                  ) : (
                    <>
                      <div className="min-w-0">
                        <p className="text-[11px] font-medium text-zinc-300 truncate">
                          Cover thumbnail
                        </p>
                        <p className="text-[10px] text-zinc-500 truncate">
                          Optional · custom grid poster
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => coverInputRef.current?.click()}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#111116] hover:bg-[#191922] border border-white/[0.09] text-[11px] font-semibold text-zinc-200 hover:text-white transition-colors cursor-pointer shrink-0 whitespace-nowrap"
                      >
                        <ImagePlus className={`w-3.5 h-3.5 ${workspaceAccent.icon}`} />
                        <span>Upload custom cover</span>
                      </button>
                    </>
                  )}
                </div>
              </div>

              {/* Caption, Song & Band Inputs */}
              <div className="space-y-3">
                <div>
                  <label className="text-[10px] font-mono font-bold text-zinc-400 uppercase block mb-1">
                    CAPTION &amp; PIT NOTES
                  </label>
                  <textarea
                    placeholder="Add a caption..."
                    value={newClipCaption}
                    onChange={(e) => setNewClipCaption(e.target.value)}
                    className={`w-full bg-[#0d0d11] border border-white/[0.09] rounded-xl p-2.5 text-xs text-white placeholder:text-zinc-500 focus:outline-none ${workspaceAccent.focusBorder} h-16 resize-none`}
                  />
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-[10px] font-mono font-bold text-zinc-400 uppercase block mb-1">
                      SONG TITLE
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. Slit Your Gut"
                      value={newClipSongTitle}
                      onChange={(e) => setNewClipSongTitle(e.target.value)}
                      className={`w-full bg-[#0d0d11] border border-white/[0.09] rounded-xl px-3 py-2 text-xs text-white placeholder:text-zinc-500 focus:outline-none ${workspaceAccent.focusBorder}`}
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-mono font-bold text-zinc-400 uppercase block mb-1">
                      BAND NAME
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. CRYPTOPSY"
                      value={newClipBandName}
                      onChange={(e) => setNewClipBandName(e.target.value)}
                      className={`w-full bg-[#0d0d11] border border-white/[0.09] rounded-xl px-3 py-2 text-xs text-white placeholder:text-zinc-500 focus:outline-none ${workspaceAccent.focusBorder}`}
                    />
                  </div>
                </div>

                {/* Pin to Clip (compact single-row label + toggle) */}
                <div className="bg-[#0d0d11] border border-white/[0.08] rounded-xl p-3 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-mono font-bold text-zinc-300 uppercase whitespace-nowrap shrink-0">
                      PIN TO CLIP
                    </span>
                    <div className="flex items-center gap-0.5 bg-[#070709] p-0.5 rounded-lg border border-white/[0.08] shrink-0">
                      {(
                        [
                          { id: 'none', label: 'None' },
                          { id: 'show', label: 'Show' },
                          { id: 'merch', label: 'Merch' },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          aria-pressed={pinMode === opt.id}
                          onClick={() => {
                            setPinMode(opt.id);
                            if (opt.id === 'show' && !pinTitle) {
                              setPinTitle(
                                `${newClipBandName || bandDisplayFallback(identityScope)} Live Show`
                              );
                              setPinSubtitle('The Regent · Doors 7:30 PM');
                              setPinPrice('$25');
                            } else if (opt.id === 'merch' && !pinTitle) {
                              setPinTitle(
                                `${newClipBandName || bandDisplayFallback(identityScope)} Limited Tour Tee`
                              );
                              setPinSubtitle('Heavyweight Black Cotton · S–2XL');
                              setPinPrice('$35');
                            }
                          }}
                          className={`px-2.5 py-1 rounded-md text-[10px] font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                            pinMode === opt.id
                              ? workspaceAccent.activeTab
                              : 'text-zinc-400 hover:text-white border border-transparent'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {pinMode !== 'none' && (
                    <div className="space-y-2 pt-0.5">
                      <input
                        type="text"
                        placeholder={
                          pinMode === 'show'
                            ? 'Show / Tour Title (e.g. Age of Terror Tour)'
                            : 'Merch Item Name (e.g. Heavyweight Tour Tee)'
                        }
                        value={pinTitle}
                        onChange={(e) => setPinTitle(e.target.value)}
                        className={`w-full bg-[#070709] border border-white/[0.09] rounded-lg px-2.5 py-1.5 text-xs text-white placeholder:text-zinc-500 focus:outline-none ${workspaceAccent.focusBorder}`}
                      />
                      <div className="grid grid-cols-3 gap-2">
                        <input
                          type="text"
                          placeholder={
                            pinMode === 'show'
                              ? 'Venue & Date (e.g. The Regent · Nov 22)'
                              : 'Details (e.g. Limited Drop · All Sizes)'
                          }
                          value={pinSubtitle}
                          onChange={(e) => setPinSubtitle(e.target.value)}
                          className={`col-span-2 bg-[#070709] border border-white/[0.09] rounded-lg px-2.5 py-1.5 text-xs text-white placeholder:text-zinc-500 focus:outline-none ${workspaceAccent.focusBorder}`}
                        />
                        <input
                          type="text"
                          placeholder="$25"
                          value={pinPrice}
                          onChange={(e) => setPinPrice(e.target.value)}
                          className={`bg-[#070709] border border-white/[0.09] rounded-lg px-2.5 py-1.5 text-xs font-mono tabular-nums text-white placeholder:text-zinc-500 focus:outline-none ${workspaceAccent.focusBorder}`}
                        />
                      </div>
                    </div>
                  )}
                </div>

                {/* Hybrid Custom Genre Tag Chip Input */}
                <div className="space-y-2" data-testid="genre-tag-chip-input">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <label
                        htmlFor="clip-custom-genre-input"
                        className="text-[10px] font-mono font-bold text-zinc-400 uppercase whitespace-nowrap shrink-0"
                      >
                        GENRE TAGS
                      </label>
                      <span
                        data-testid="genre-tag-counter"
                        className={`text-[10px] font-mono tabular-nums whitespace-nowrap shrink-0 ${
                          isAtTagLimit ? 'text-amber-300 font-semibold' : 'text-zinc-500'
                        }`}
                      >
                        {activeTags.length}/{MAX_CLIP_GENRE_TAGS}
                      </span>
                    </div>
                    <span className="text-[10px] text-zinc-500 font-mono whitespace-nowrap shrink-0">
                      Tap to toggle
                    </span>
                  </div>

                  {/* Active Tag Chips + Custom Input + Add Button */}
                  <div className="bg-[#0d0d11] border border-white/[0.09] rounded-xl p-2 space-y-2">
                    {activeTags.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {activeTags.map((tag) => (
                          <span
                            key={tag}
                            data-testid="active-genre-tag-chip"
                            className={`inline-flex items-center gap-1 pl-2 pr-1 py-0.5 rounded-full text-[10px] font-mono font-semibold border whitespace-nowrap ${workspaceAccent.activeChip}`}
                          >
                            <span>#{tag}</span>
                            <button
                              type="button"
                              onClick={() => handleRemoveTag(tag)}
                              aria-label={`Remove tag ${tag}`}
                              className="w-4 h-4 rounded-full hover:bg-white/15 flex items-center justify-center transition-colors cursor-pointer"
                            >
                              <X className="w-2.5 h-2.5" />
                            </button>
                          </span>
                        ))}
                      </div>
                    )}

                    <div className="flex items-center gap-1.5">
                      <input
                        id="clip-custom-genre-input"
                        data-testid="custom-genre-tag-input"
                        type="text"
                        disabled={isAtTagLimit}
                        placeholder={
                          isAtTagLimit
                            ? `Max ${MAX_CLIP_GENRE_TAGS} tags reached`
                            : 'Add custom tag (Enter or comma)...'
                        }
                        value={customTagDraft}
                        onChange={handleCustomTagChange}
                        onKeyDown={handleCustomTagKeyDown}
                        className="flex-1 min-w-0 bg-transparent px-1.5 py-1 text-xs text-white placeholder:text-zinc-500 focus:outline-none disabled:opacity-50"
                      />
                      <button
                        type="button"
                        data-testid="add-genre-tag-btn"
                        disabled={isAtTagLimit || !normalizeClipGenreTag(customTagDraft)}
                        onClick={() => commitCustomTagDraft(customTagDraft)}
                        aria-label="Add custom genre tag"
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#16161f] hover:bg-[#1e1e2a] border border-white/[0.09] text-[11px] font-semibold text-zinc-200 hover:text-white disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer whitespace-nowrap shrink-0"
                      >
                        <Plus className="w-3 h-3" />
                        <span>Add</span>
                      </button>
                    </div>
                  </div>

                  {(isAtTagLimit || tagLimitWarning) && (
                    <p
                      data-testid="genre-tag-limit-hint"
                      className="text-[10px] text-amber-300/90 font-mono"
                    >
                      Limit {MAX_CLIP_GENRE_TAGS} tags per clip — remove a tag to add another.
                    </p>
                  )}

                  {/* Quick-tap Preset Chips (single-row horizontal strip) */}
                  <div
                    data-testid="preset-genre-chips"
                    className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5"
                  >
                    {PRESET_CLIP_GENRE_TAGS.map((tag) => {
                      const isSelected = activeTags.includes(tag);
                      return (
                        <button
                          key={tag}
                          type="button"
                          aria-pressed={isSelected}
                          onClick={() => handleTogglePresetTag(tag)}
                          className={`text-[10px] font-mono font-semibold px-2.5 py-1 rounded-lg transition-colors cursor-pointer border whitespace-nowrap shrink-0 ${
                            isSelected
                              ? workspaceAccent.activeChip
                              : 'bg-[#0d0d11] border-white/[0.08] text-zinc-400 hover:text-white hover:border-white/[0.18]'
                          }`}
                        >
                          #{tag}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Sleek Obsidian Toggle Switch for Background Upload */}
              <div className="flex items-center justify-between gap-2 bg-[#0d0d11] border border-white/[0.08] rounded-xl px-3 py-2.5">
                <div className="flex items-center gap-2.5 min-w-0">
                  <button
                    type="button"
                    role="switch"
                    id="uploadInBackground"
                    data-testid="clip-bg-upload-toggle"
                    aria-checked={uploadInBackground}
                    aria-label="Upload in background (post instantly)"
                    onClick={() => setUploadInBackground((prev) => !prev)}
                    className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors cursor-pointer ${
                      uploadInBackground
                        ? `${workspaceAccent.switchTrackOn} border-transparent`
                        : 'bg-zinc-800 border-zinc-700'
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className={`inline-block h-3.5 w-3.5 rounded-full bg-white shadow transition-transform ${
                        uploadInBackground ? 'translate-x-4' : 'translate-x-0.5'
                      }`}
                    />
                  </button>
                  <label
                    htmlFor="uploadInBackground"
                    onClick={() => setUploadInBackground((prev) => !prev)}
                    className="text-xs text-zinc-200 font-medium cursor-pointer truncate"
                  >
                    Upload in background (post instantly)
                  </label>
                </div>
                <span className="text-[10px] text-zinc-400 font-mono whitespace-nowrap shrink-0">
                  Fast publish
                </span>
              </div>
            </div>

            {/* Clean Sticky Footer with Workspace-Accented Primary Action */}
            <div
              data-testid="upload-clip-sticky-footer"
              className="sticky bottom-0 shrink-0 border-t border-white/[0.08] bg-[#0a0a0d] px-4 py-3 space-y-2"
            >
              {isUploadingClip && !uploadInBackground && (
                <div className="space-y-1">
                  <div className="flex justify-between text-[11px] font-mono">
                    <span className="text-zinc-400 truncate">
                      {uploadStatusText || 'Uploading...'}
                    </span>
                    <span className={`${workspaceAccent.badgeText} font-bold tabular-nums`}>
                      {uploadProgress}%
                    </span>
                  </div>
                  <div className="w-full bg-[#111116] rounded-full h-1.5 overflow-hidden border border-white/[0.08]">
                    <div
                      className={`${workspaceAccent.progressBar} h-full transition-all duration-300 rounded-full`}
                      style={{ width: `${uploadProgress}%` }}
                    />
                  </div>
                </div>
              )}

              <button
                type="button"
                data-testid="post-reel-clip-btn"
                onClick={handlePostClip}
                disabled={isUploadingClip}
                className={`w-full ${workspaceAccent.ctaButton} font-black uppercase tracking-wider text-xs py-3 rounded-xl transition-colors flex items-center justify-center gap-2 cursor-pointer ${
                  isUploadingClip ? 'opacity-60 cursor-not-allowed' : ''
                }`}
              >
                {isUploadingClip ? (
                  <>
                    <RefreshCw className="w-4 h-4 animate-spin" />
                    <span>{uploadStatusText || 'Posting Clip...'}</span>
                  </>
                ) : (
                  <span>POST REEL CLIP</span>
                )}
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};

function bandDisplayFallback(scope: ReturnType<typeof resolveClipIdentityScope>): string {
  return scope.bandName || scope.creatorName || 'Scene';
}
