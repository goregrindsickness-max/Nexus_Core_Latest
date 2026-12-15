import React, { useState, useRef, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  PlaySquare,
  X,
  Video,
  RefreshCw,
  Scissors,
  Zap,
  AlertCircle,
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
import { MAX_CLIP_VIDEO_SIZE_BYTES, emitUploadErrorToast } from '../../../lib/uploadGuard';
import { invalidateSupabaseQueryCache } from '../../../lib/supabaseQueryCache';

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
}

const ALLOWED_VIDEO_EXTENSIONS = /\.(mp4|mov|webm|m4v)$/i;
const ALLOWED_VIDEO_MIMES = new Set([
  'video/mp4',
  'video/quicktime',
  'video/webm',
  'video/x-m4v',
]);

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
  return trimmed.startsWith('http://') || trimmed.startsWith('https://') || trimmed.startsWith('/uploads/');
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
}) => {
  const [isUploadingClip, setIsUploadingClip] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadInBackground, setUploadInBackground] = useState(false);
  const [uploadStatusText, setUploadStatusText] = useState('');
  const [uploadErrorMsg, setUploadErrorMsg] = useState<string | null>(null);

  const previewVideoRef = useRef<HTMLVideoElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const previewBlobUrlRef = useRef<string | null>(null);

  const [videoDurationSec, setVideoDurationSec] = useState<number>(30);
  const [trimStartSec, setTrimStartSec] = useState<number>(0);
  const [trimEndSec, setTrimEndSec] = useState<number>(30);
  const [previewCurrentSec, setPreviewCurrentSec] = useState<number>(0);
  const [breakdownDropSec, setBreakdownDropSec] = useState<number | null>(null);

  const [pinMode, setPinMode] = useState<'none' | 'show' | 'merch'>('none');
  const [pinTitle, setPinTitle] = useState('');
  const [pinSubtitle, setPinSubtitle] = useState('');
  const [pinPrice, setPinPrice] = useState('$25');

  const identityScope = resolveClipIdentityScope(userProfile, activeBand, portalRole, newClipBandName);

  const revokePreviewBlobUrl = () => {
    if (previewBlobUrlRef.current) {
      try {
        URL.revokeObjectURL(previewBlobUrlRef.current);
      } catch (_) {}
      previewBlobUrlRef.current = null;
    }
  };

  useEffect(() => {
    if (showUploadClipModal && portalRole === 'band' && activeBand?.name && !newClipBandName) {
      setNewClipBandName(activeBand.name);
    }
    if (!showUploadClipModal) {
      setUploadErrorMsg(null);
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
    };
  }, []);

  const handleVideoFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    setUploadErrorMsg(null);

    if (!file) return;

    const mime = (file.type || '').toLowerCase().split(';')[0].trim();
    const validType =
      (mime && ALLOWED_VIDEO_MIMES.has(mime)) ||
      ALLOWED_VIDEO_EXTENSIONS.test(file.name || '');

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

    const cleanTags = newClipTags
      ? newClipTags
          .split(',')
          .map((t: string) => t.trim())
          .filter(Boolean)
      : ['SLAM', 'LIVE'];

    const resolvedScope = resolveClipIdentityScope(userProfile, activeBand, portalRole, newClipBandName);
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

    const persistClipToSupabase = async (activeUrl: string, uploadedThumbUrl: string, clipObj: any) => {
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
      setNewClipCaption('');
      if (setNewClipTitle) setNewClipTitle('');
      setNewClipVideoUrl('');
      setSelectedClipFile(null);
      setPinMode('none');
      setPinTitle('');
      setPinSubtitle('');
      setBreakdownDropSec(null);
      setUploadErrorMsg(null);
      setShowUploadClipModal(false);
    };

    if (uploadInBackground && selectedClipFile) {
      const localPreviewUrl = newClipVideoUrl || URL.createObjectURL(selectedClipFile);
      const localClipObj = buildClipPayload(localPreviewUrl, '');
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
          const [remoteUrl, thumbBlob] = await Promise.all([
            uploadClipVideoFile(fileToUpload, validUserId, 'clip'),
            generateVideoThumbnailBlob(fileToUpload).catch(() => null),
          ]);

          if (!isRemotePermanentVideoUrl(remoteUrl)) {
            throw new Error('Could not upload clip video to storage.');
          }

          const remoteThumbUrl = thumbBlob
            ? await uploadClipThumbnailFile(thumbBlob, validUserId, `clip_${clipId}`)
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

          setClips((prev) =>
            prev.map((c) => (c.id === clipId ? remoteClipObj : c))
          );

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

        const [uploadedVideoUrl, thumbBlob] = await Promise.all([
          uploadClipVideoFile(selectedClipFile, validUserId, 'clip'),
          generateVideoThumbnailBlob(selectedClipFile).catch(() => null),
        ]);

        if (!isRemotePermanentVideoUrl(uploadedVideoUrl)) {
          throw new Error('Video upload did not return a permanent cloud URL.');
        }

        remoteUrl = uploadedVideoUrl;
        setUploadProgress(70);

        if (thumbBlob) {
          setUploadStatusText('Uploading clip thumbnail...');
          uploadedThumbUrl = await uploadClipThumbnailFile(thumbBlob, validUserId, `clip_${clipId}`);
        }
        setUploadProgress(80);
      } else if (isRemotePermanentVideoUrl(newClipVideoUrl)) {
        remoteUrl = newClipVideoUrl.trim();
        setUploadProgress(75);
      } else {
        throw new Error('Please enter a valid http/https video or YouTube URL, or select a video file.');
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
          className="fixed inset-0 bg-black/85 backdrop-blur-md z-[10010] flex justify-center items-start md:items-center overflow-y-auto p-4 py-8"
        >
          <motion.div
            initial={{ scale: 0.95, opacity: 0, y: 10 }}
            animate={{ scale: 1, opacity: 1, y: 0 }}
            exit={{ scale: 0.95, opacity: 0, y: 10 }}
            className="bg-[#090a0f] border border-[#00ffcc]/30 rounded-2xl w-full max-w-md overflow-hidden shadow-[0_0_40px_rgba(0,255,204,0.14)] flex flex-col max-h-[88vh] my-auto"
          >
            <div className="flex items-center justify-between px-4 py-3 border-b border-zinc-800/80 bg-[#0d0f17] shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <PlaySquare className="w-4 h-4 text-[#00ffcc] shrink-0" />
                <span className="text-xs font-black uppercase text-[#00ffcc] tracking-wider font-display truncate">
                  New Reel Clip Studio
                </span>
                <span className="text-[10px] font-mono text-purple-300 bg-purple-500/15 border border-purple-500/35 px-2 py-0.5 rounded-md truncate">
                  {identityScope.isBandWorkspace ? `Band: ${identityScope.bandName}` : identityScope.creatorName}
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  revokePreviewBlobUrl();
                  setShowUploadClipModal(false);
                }}
                className="text-zinc-400 hover:text-white p-1 rounded-lg hover:bg-zinc-900/70 cursor-pointer transition-all"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 flex flex-col space-y-4 overflow-y-auto flex-1 custom-scrollbar">
              {uploadErrorMsg && (
                <div className="p-3 rounded-xl bg-rose-950/50 border border-rose-500/45 text-rose-200 text-xs flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                  <span>{uploadErrorMsg}</span>
                </div>
              )}

              <div className="w-full flex flex-col gap-3.5">
                {newClipVideoUrl ? (
                  <div className="space-y-3">
                    <div
                      className="w-full relative rounded-xl overflow-hidden bg-black flex items-center justify-center border border-zinc-800"
                      style={{ height: '220px' }}
                    >
                      <video
                        ref={previewVideoRef}
                        src={newClipVideoUrl}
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
                        onClick={() => {
                          revokePreviewBlobUrl();
                          setNewClipVideoUrl('');
                          setSelectedClipFile(null);
                          setUploadErrorMsg(null);
                        }}
                        className="absolute top-2 right-2 bg-black/75 p-1.5 rounded-full hover:bg-rose-500/80 transition-colors cursor-pointer"
                      >
                        <X className="w-4 h-4 text-white" />
                      </button>
                    </div>

                    <div className="bg-[#0d0f17] border border-zinc-800/90 rounded-xl p-3.5 space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-bold text-white flex items-center gap-1.5">
                          <Scissors className="w-3.5 h-3.5 text-[#00ffcc]" />
                          <span>Clip Trimmer &amp; Breakdown Marker</span>
                        </span>
                        <span className="text-[10px] font-mono text-[#00ffcc] bg-[#00ffcc]/10 border border-[#00ffcc]/30 px-2 py-0.5 rounded-md">
                          Cut: {formatSec(trimStartSec)} – {formatSec(trimEndSec)} (
                          {Math.max(1, trimEndSec - trimStartSec)}s)
                        </span>
                      </div>

                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <div className="flex justify-between text-[10px] font-mono text-zinc-400 mb-1">
                            <span>Start</span>
                            <span className="text-white">{formatSec(trimStartSec)}</span>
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
                            className="w-full accent-[#00ffcc] cursor-pointer"
                          />
                        </div>

                        <div>
                          <div className="flex justify-between text-[10px] font-mono text-zinc-400 mb-1">
                            <span>End</span>
                            <span className="text-white">{formatSec(trimEndSec)}</span>
                          </div>
                          <input
                            type="range"
                            min={Math.min(videoDurationSec, trimStartSec + 1)}
                            max={Math.max(2, videoDurationSec)}
                            step={1}
                            value={trimEndSec}
                            onChange={(e) => {
                              const next = Number(e.target.value);
                              setTrimEndSec(next);
                            }}
                            className="w-full accent-[#00ffcc] cursor-pointer"
                          />
                        </div>
                      </div>

                      <div className="pt-2 border-t border-zinc-800/80 flex flex-col gap-2">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5">
                            <Zap className="w-3.5 h-3.5 text-amber-400" />
                            <span className="text-[11px] font-semibold text-zinc-200">
                              Breakdown Drop Marker
                            </span>
                          </div>
                          {breakdownDropSec !== null ? (
                            <div className="flex items-center gap-1.5">
                              <span className="text-[10px] font-mono font-bold text-amber-300 bg-amber-500/15 border border-amber-500/35 px-2 py-0.5 rounded-md">
                                ⚡ Drop @ {formatSec(breakdownDropSec)}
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
                                      previewCurrentSec || Math.floor((trimStartSec + trimEndSec) / 2)
                                    )
                                  )
                                )
                              }
                              className="px-2.5 py-1 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/35 text-amber-300 text-[10px] font-bold flex items-center gap-1 cursor-pointer transition-colors"
                            >
                              <Zap className="w-3 h-3" />
                              <span>Mark Drop ({formatSec(previewCurrentSec)})</span>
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
                  <div className="space-y-3">
                    <div
                      onClick={() => fileInputRef.current?.click()}
                      className="border-2 border-dashed border-zinc-800 rounded-xl p-6 text-center hover:border-[#00ffcc]/60 transition-colors bg-[#0d0f17] cursor-pointer"
                    >
                      <Video className="w-8 h-8 text-[#00ffcc] mx-auto mb-2" />
                      <label className="text-xs font-bold text-zinc-200 block cursor-pointer">
                        Select Video File
                        <input
                          ref={fileInputRef}
                          type="file"
                          accept="video/mp4,video/quicktime,video/webm,.mp4,.mov,.webm"
                          className="sr-only"
                          onChange={handleVideoFileChange}
                        />
                      </label>
                      <p className="text-[10px] text-zinc-400 font-mono mt-1">
                        MP4, MOV, or WEBM up to 50MB
                      </p>
                    </div>

                    <div className="relative">
                      <input
                        type="text"
                        placeholder="Or paste video / YouTube URL..."
                        value={newClipVideoUrl}
                        onChange={(e) => {
                          setUploadErrorMsg(null);
                          setNewClipVideoUrl(e.target.value);
                        }}
                        className="w-full bg-zinc-900 border border-zinc-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-[#00ffcc]"
                      />
                    </div>
                  </div>
                )}

                <div className="space-y-3 pt-1">
                  <div>
                    <label className="text-[10px] font-mono font-bold text-zinc-400 uppercase block mb-1">
                      CAPTION &amp; PIT NOTES
                    </label>
                    <textarea
                      placeholder="Add a caption..."
                      value={newClipCaption}
                      onChange={(e) => setNewClipCaption(e.target.value)}
                      className="w-full bg-zinc-900 border border-zinc-800 rounded-xl p-3 text-xs text-white focus:outline-none focus:border-[#00ffcc] h-16 resize-none"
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
                        className="w-full bg-zinc-900 border border-zinc-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-[#00ffcc]"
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
                        className="w-full bg-zinc-900 border border-zinc-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-[#00ffcc]"
                      />
                    </div>
                  </div>

                  <div className="bg-[#0d0f17] border border-zinc-800/90 rounded-xl p-3 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-mono font-bold text-zinc-300 uppercase">
                        PIN SHOW OR MERCH TO CLIP
                      </span>
                      <div className="flex items-center gap-1 bg-zinc-900 p-0.5 rounded-lg border border-zinc-800">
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
                            onClick={() => {
                              setPinMode(opt.id);
                              if (opt.id === 'show' && !pinTitle) {
                                setPinTitle(`${newClipBandName || bandDisplayFallback(identityScope)} Live Show`);
                                setPinSubtitle('The Regent • Doors 7:30 PM');
                                setPinPrice('$25');
                              } else if (opt.id === 'merch' && !pinTitle) {
                                setPinTitle(`${newClipBandName || bandDisplayFallback(identityScope)} Limited Tour Tee`);
                                setPinSubtitle('Heavyweight Black Cotton • S–2XL');
                                setPinPrice('$35');
                              }
                            }}
                            className={`px-2 py-1 rounded-md text-[10px] font-bold transition-colors cursor-pointer ${
                              pinMode === opt.id
                                ? 'bg-purple-600 text-white'
                                : 'text-zinc-400 hover:text-white'
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    {pinMode !== 'none' && (
                      <div className="space-y-2 pt-1">
                        <input
                          type="text"
                          placeholder={
                            pinMode === 'show'
                              ? 'Show / Tour Title (e.g. Age of Terror Tour)'
                              : 'Merch Item Name (e.g. Heavyweight Tour Tee)'
                          }
                          value={pinTitle}
                          onChange={(e) => setPinTitle(e.target.value)}
                          className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-[#00ffcc]"
                        />
                        <div className="grid grid-cols-3 gap-2">
                          <input
                            type="text"
                            placeholder={
                              pinMode === 'show'
                                ? 'Venue & Date (e.g. The Regent • Nov 22)'
                                : 'Details (e.g. Limited Drop • All Sizes)'
                            }
                            value={pinSubtitle}
                            onChange={(e) => setPinSubtitle(e.target.value)}
                            className="col-span-2 bg-zinc-900 border border-zinc-800 rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-[#00ffcc]"
                          />
                          <input
                            type="text"
                            placeholder="$25"
                            value={pinPrice}
                            onChange={(e) => setPinPrice(e.target.value)}
                            className="bg-zinc-900 border border-zinc-800 rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-[#00ffcc]"
                          />
                        </div>
                      </div>
                    )}
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-[10px] font-mono font-bold text-zinc-400 uppercase">
                        GENRE TAGS (COMMA SEPARATED)
                      </label>
                      <span className="text-[10px] text-zinc-500 font-mono">
                        Tap tags below to toggle
                      </span>
                    </div>
                    <input
                      type="text"
                      placeholder="SLAM, TECHNICAL DEATH, LIVE"
                      value={newClipTags}
                      onChange={(e) => setNewClipTags(e.target.value)}
                      className="w-full bg-zinc-900 border border-zinc-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-[#00ffcc]"
                    />
                    <div className="flex flex-wrap gap-1.5 mt-2">
                      {[
                        'SLAM',
                        'GOREGRIND',
                        'DEATHCORE',
                        'BRUTAL DEATH',
                        'HARDCORE',
                        'BEATDOWN',
                        'TECH DEATH',
                        'BLACK METAL',
                        'BREAKDOWN',
                        'LIVE',
                      ].map((tag) => {
                        const activeTags = newClipTags
                          .split(',')
                          .map((t: string) => t.trim().toUpperCase());
                        const isSelected = activeTags.includes(tag);
                        return (
                          <button
                            key={tag}
                            type="button"
                            onClick={() => {
                              if (isSelected) {
                                const filtered = activeTags.filter(
                                  (t: string) => t !== tag && t.length > 0
                                );
                                setNewClipTags(filtered.join(', '));
                              } else {
                                const existing = activeTags.filter((t: string) => t.length > 0);
                                setNewClipTags([...existing, tag].join(', '));
                              }
                            }}
                            className={`text-[10px] font-mono font-bold px-2.5 py-1 rounded-lg transition-all cursor-pointer border ${
                              isSelected
                                ? 'bg-purple-600 border-purple-400 text-white shadow-[0_0_8px_rgba(168,85,247,0.45)]'
                                : 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-white hover:border-zinc-700'
                            }`}
                          >
                            #{tag}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-between bg-zinc-900/60 border border-zinc-800 rounded-xl px-3 py-2.5 mt-1">
                  <div className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      id="uploadInBackground"
                      checked={uploadInBackground}
                      onChange={(e) => setUploadInBackground(e.target.checked)}
                      className="rounded border-zinc-700 bg-zinc-800 text-[#00ffcc] focus:ring-0 cursor-pointer w-4 h-4"
                    />
                    <label
                      htmlFor="uploadInBackground"
                      className="text-xs text-zinc-300 font-medium cursor-pointer"
                    >
                      Upload in background (post instantly)
                    </label>
                  </div>
                  <span className="text-[10px] text-zinc-500 font-mono">Fast publish</span>
                </div>

                {isUploadingClip && !uploadInBackground && (
                  <div className="space-y-1.5 mt-2">
                    <div className="flex justify-between text-[11px] font-mono">
                      <span className="text-zinc-400">{uploadStatusText || 'Uploading...'}</span>
                      <span className="text-[#00ffcc] font-bold">{uploadProgress}%</span>
                    </div>
                    <div className="w-full bg-zinc-900 rounded-full h-2 overflow-hidden border border-zinc-800">
                      <div
                        className="bg-gradient-to-r from-[#00ffcc] to-purple-500 h-full transition-all duration-300 rounded-full"
                        style={{ width: `${uploadProgress}%` }}
                      />
                    </div>
                  </div>
                )}

                <button
                  type="button"
                  onClick={handlePostClip}
                  disabled={isUploadingClip}
                  className={`w-full bg-gradient-to-r from-[#00ffcc] to-purple-600 hover:brightness-110 text-black font-black uppercase tracking-wider text-xs py-3 rounded-xl transition-all mt-2 shadow-[0_0_18px_rgba(0,255,204,0.3)] flex items-center justify-center gap-2 cursor-pointer ${
                    isUploadingClip ? 'opacity-60 cursor-not-allowed' : ''
                  }`}
                >
                  {isUploadingClip ? (
                    <>
                      <RefreshCw className="w-4 h-4 animate-spin" />
                      <span>{uploadStatusText || 'Posting Clip...'}</span>
                    </>
                  ) : (
                    <span>Post Reel Clip</span>
                  )}
                </button>
              </div>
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
