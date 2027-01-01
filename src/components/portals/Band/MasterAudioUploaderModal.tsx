import React, { useState, useRef, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'motion/react';
import {
  Upload,
  Music,
  CheckCircle,
  AlertCircle,
  X,
  Play,
  Pause,
  Layers,
  Disc,
  Radio,
  HardDrive,
  Zap,
  ShieldCheck,
  Cpu,
  RotateCcw,
} from 'lucide-react';
import { uploadAudioVault } from '../../../lib/storage';
import {
  MAX_AUDIO_UPLOAD_SIZE_BYTES,
  validateAudioFileFormat,
} from '../../../lib/uploadGuard';
import { supabase } from '../../../lib/supabaseClient';
import {
  fetchReleasesFromDatabase,
  upsertReleaseToDatabase,
  type CatalogRelease,
} from '../../../services/releasesService';
import { ensureUUID } from '../../../services/schemaResilienceService';
import { requestPauseSceneRadio } from '../../social/utils/mediaPlaybackCoordinator';
import { transcodeAudioFileInBrowser } from '../../../utils/audioTranscoder';

export interface UploadItem {
  id: string;
  file: File;
  title: string;
  albumTitle: string;
  trackNumber: number;
  price: number;
  previewMode: 'FULL_STREAM' | '30_SEC_CLIP' | 'DOWNLOAD_ONLY';
  sizeMB: string;
  format: string;
  durationStr: string;
  durationSeconds: number;
  progress: number;
  status: 'QUEUED' | 'ANALYZING' | 'UPLOADING' | 'PROCESSING' | 'COMPLETED' | 'FAILED';
  statusLog: string;
  speedMBs?: string;
  uploadedMB?: string;
  totalMB?: string;
  publicUrl?: string;
  storagePath?: string;
  error?: string;
}

interface MasterAudioUploaderModalProps {
  isOpen: boolean;
  onClose: () => void;
  bandId?: string;
  bandName?: string;
  ownerId?: string;
  initialReleaseId?: string | null;
  onTrackUploaded?: (track: any) => void;
  triggerNotification?: (msg: string) => void;
}

const UPLOAD_CONCURRENCY = 2;

export const MasterAudioUploaderModal: React.FC<MasterAudioUploaderModalProps> = ({
  isOpen,
  onClose,
  bandId = '',
  bandName = 'Active Band',
  ownerId,
  initialReleaseId = null,
  onTrackUploaded,
  triggerNotification,
}) => {
  const [uploadQueue, setUploadQueue] = useState<UploadItem[]>([]);
  const [isDragOver, setIsDragOver] = useState(false);
  const [isBatchProcessing, setIsBatchProcessing] = useState(false);
  const [autoTranscode, setAutoTranscode] = useState(true);
  const [playingTrackId, setPlayingTrackId] = useState<string | null>(null);
  const audioPlayerRef = useRef<HTMLAudioElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Release linkage + bulk apply controls
  const [bandReleases, setBandReleases] = useState<CatalogRelease[]>([]);
  const [targetReleaseChoice, setTargetReleaseChoice] = useState<string>(initialReleaseId || '__new__');
  const [bulkAlbumTitle, setBulkAlbumTitle] = useState<string>(`${bandName} Master Discography`);
  const [bulkPrice, setBulkPrice] = useState<string>('1.00');
  const [bulkPreviewMode, setBulkPreviewMode] = useState<'FULL_STREAM' | '30_SEC_CLIP' | 'DOWNLOAD_ONLY'>('FULL_STREAM');

  useEffect(() => {
    setBulkAlbumTitle(`${bandName} Master Discography`);
  }, [bandName]);

  useEffect(() => {
    if (!isOpen) return;
    setTargetReleaseChoice(initialReleaseId || '__new__');
  }, [isOpen, initialReleaseId]);

  useEffect(() => {
    if (!isOpen || !bandId) return;
    let cancelled = false;
    fetchReleasesFromDatabase('band')
      .then((list) => {
        if (cancelled) return;
        const normBandId = String(bandId).toLowerCase().trim();
        const normBandName = String(bandName || '').toLowerCase().replace(/[^a-z0-9]/g, '');
        const clean = (Array.isArray(list) ? list : []).filter((rel: any) => {
          const rBandId = String(rel?.band_id || '').toLowerCase().trim();
          const rBandName = String(rel?.band_name || rel?.artist || rel?.band || '')
            .toLowerCase()
            .replace(/[^a-z0-9]/g, '');
          return (
            (normBandId && rBandId === normBandId) ||
            (normBandName.length > 2 && rBandName === normBandName)
          );
        });
        setBandReleases(clean);
        if (initialReleaseId) {
          const matched = clean.find((r) => String(r.id) === String(initialReleaseId));
          if (matched) {
            setTargetReleaseChoice(matched.id);
            if (matched.title) setBulkAlbumTitle(matched.title);
          }
        }
      })
      .catch(() => {
        if (!cancelled) setBandReleases([]);
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen, bandId, bandName, initialReleaseId]);

  const formatTrackTitleFromFilename = (fileName: string): string => {
    const nameWithoutExt = fileName.substring(0, fileName.lastIndexOf('.')) || fileName;
    return nameWithoutExt
      .replace(/^[0-9\s._-]+/, '')
      .replace(/[-_]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  };

  const inspectAudioFile = (
    file: File
  ): Promise<{ durationStr: string; durationSeconds: number; format: string }> => {
    return new Promise((resolve) => {
      const ext = file.name.split('.').pop()?.toUpperCase() || 'AUDIO';
      const formatStr = ext === 'WAV' ? '24-bit WAV PCM' : `${ext} Master`;

      try {
        const audio = new Audio();
        const objectUrl = URL.createObjectURL(file);
        audio.src = objectUrl;

        audio.onloadedmetadata = () => {
          const totalSecs = Math.floor(audio.duration || 0);
          const mins = Math.floor(totalSecs / 60);
          const secs = totalSecs % 60;
          const durationStr = `${mins}:${secs < 10 ? '0' : ''}${secs}`;
          URL.revokeObjectURL(objectUrl);
          resolve({ durationStr, durationSeconds: totalSecs, format: formatStr });
        };

        audio.onerror = () => {
          URL.revokeObjectURL(objectUrl);
          resolve({ durationStr: '3:45', durationSeconds: 225, format: formatStr });
        };
      } catch {
        resolve({ durationStr: '3:45', durationSeconds: 225, format: formatStr });
      }
    });
  };

  const updateQueueItem = (id: string, updates: Partial<UploadItem>) => {
    setUploadQueue((prev) => prev.map((item) => (item.id === id ? { ...item, ...updates } : item)));
  };

  const handleAddFiles = async (files: File[]) => {
    const validFiles: File[] = [];
    for (const f of files) {
      // Allow up to 150 MB locally when client-side MP3 compression is enabled; 50 MB check runs post-compression
      const check = validateAudioFileFormat(f, f.name, {
        allowPreTranscodeSize: autoTranscode,
      });
      if (!check.ok) {
        triggerNotification?.(
          check.errorMessage || 'Invalid audio format or file exceeds maximum size.'
        );
      } else {
        validFiles.push(f);
      }
    }
    if (validFiles.length === 0) return;

    const selectedRel = bandReleases.find((r) => r.id === targetReleaseChoice);
    const defaultAlbum = selectedRel?.title || bulkAlbumTitle.trim() || `${bandName} Master Discography`;
    const parsedPrice = Math.max(0, Number(bulkPrice) || 0);

    const newItems: UploadItem[] = [];
    for (let i = 0; i < validFiles.length; i++) {
      const file = validFiles[i];
      const metadata = await inspectAudioFile(file);
      const sizeInMB = (file.size / (1024 * 1024)).toFixed(1);

      newItems.push({
        id: `upload_${Date.now()}_${i}_${Math.random().toString(36).substring(2, 7)}`,
        file,
        title: formatTrackTitleFromFilename(file.name),
        albumTitle: defaultAlbum,
        trackNumber: uploadQueue.length + i + 1,
        price: parsedPrice,
        previewMode: bulkPreviewMode,
        sizeMB: `${sizeInMB} MB`,
        format: metadata.format,
        durationStr: metadata.durationStr,
        durationSeconds: metadata.durationSeconds,
        progress: 0,
        status: 'QUEUED',
        statusLog: 'Ready in batch queue · Click "Start Publishing Batch" below',
      });
    }

    setUploadQueue((prev) => [...prev, ...newItems]);
  };

  const handleApplyBulkMetadata = () => {
    const selectedRel = bandReleases.find((r) => r.id === targetReleaseChoice);
    const resolvedAlbum = selectedRel?.title || bulkAlbumTitle.trim() || `${bandName} Master Discography`;
    const parsedPrice = Math.max(0, Number(bulkPrice) || 0);

    setUploadQueue((prev) =>
      prev.map((item) =>
        item.status === 'COMPLETED'
          ? item
          : {
              ...item,
              albumTitle: resolvedAlbum,
              price: parsedPrice,
              previewMode: bulkPreviewMode,
            }
      )
    );
    triggerNotification?.(
      `Applied "${resolvedAlbum}" · $${parsedPrice.toFixed(2)} · ${bulkPreviewMode.replace(/_/g, ' ')} to queued tracks.`
    );
  };

  const processSingleItem = async (
    item: UploadItem,
    resolvedReleaseId: string | null,
    resolvedReleaseTitle: string
  ): Promise<{ ok: boolean; finalizedTrack?: any }> => {
    let fileToUpload = item.file;
    let effectiveFormat = item.format;

    // Stage 1: Real browser MP3 compression (192-256kbps) BEFORE 50 MB size validation
    if (autoTranscode) {
      updateQueueItem(item.id, {
        status: 'ANALYZING',
        progress: 10,
        error: undefined,
        statusLog: '[1/4] Encoding streaming-ready MP3 master (192–256 kbps)...',
      });

      const transResult = await transcodeAudioFileInBrowser(
        item.file,
        'COMPRESSED_STUDIO',
        (stageMsg, pct) => {
          updateQueueItem(item.id, {
            progress: 10 + Math.round((pct / 100) * 20),
            statusLog: `[1/4] ${stageMsg}`,
          });
        }
      );

      if (transResult.error) {
        updateQueueItem(item.id, {
          status: 'FAILED',
          progress: 0,
          error: transResult.error,
          statusLog: `[FAILED] ${transResult.error}`,
        });
        triggerNotification?.(transResult.error);
        return { ok: false };
      }

      fileToUpload = transResult.file;
      effectiveFormat = transResult.format;

      if (transResult.reductionPercent > 0) {
        updateQueueItem(item.id, {
          sizeMB: `${transResult.transcodedSizeMB} MB (-${transResult.reductionPercent}%)`,
          format: transResult.format,
          statusLog: `[1/4] Compressed ${transResult.originalSizeMB} MB → ${transResult.transcodedSizeMB} MB (${transResult.format})`,
        });
      }
    }

    // Post-compression 50 MB guard
    if (fileToUpload.size > MAX_AUDIO_UPLOAD_SIZE_BYTES) {
      const limitErr = `File "${fileToUpload.name}" is ${(fileToUpload.size / (1024 * 1024)).toFixed(1)} MB (exceeds 50 MB vault limit). Enable Auto-Transcode to compress to MP3.`;
      updateQueueItem(item.id, {
        status: 'FAILED',
        progress: 0,
        error: limitErr,
        statusLog: `[FAILED] ${limitErr}`,
      });
      triggerNotification?.(limitErr);
      return { ok: false };
    }

    // Stage 2: Clean bounded upload strictly to `audio-vault`
    updateQueueItem(item.id, {
      status: 'UPLOADING',
      progress: 35,
      statusLog: '[2/4] Uploading master to Supabase audio-vault...',
    });

    const startTime = Date.now();
    const uploadRes = await uploadAudioVault(
      fileToUpload,
      fileToUpload.name,
      (percent) => {
        const calculatedProgress = 35 + Math.round((percent / 100) * 50);
        const elapsedSecs = Math.max(0.05, (Date.now() - startTime) / 1000);
        const uploadedMBNum = (fileToUpload.size * (percent / 100)) / (1024 * 1024);
        const totalMBNum = fileToUpload.size / (1024 * 1024);
        const speed = (uploadedMBNum / elapsedSecs).toFixed(1);

        updateQueueItem(item.id, {
          progress: calculatedProgress,
          uploadedMB: `${uploadedMBNum.toFixed(1)} MB`,
          totalMB: `${totalMBNum.toFixed(1)} MB`,
          speedMBs: `${speed} MB/s`,
          statusLog: `[3/4] Uploading to audio-vault (${percent}% · ${speed} MB/s)...`,
        });
      },
      {
        bandId: bandId || undefined,
        folder: 'masters',
        releaseFolder: resolvedReleaseTitle || undefined,
      }
    );

    if (!uploadRes.url) {
      const errMsg =
        uploadRes.error || 'Upload to Supabase audio-vault failed. Check connection or permissions and retry.';
      updateQueueItem(item.id, {
        status: 'FAILED',
        progress: 0,
        error: errMsg,
        statusLog: `[FAILED] ${errMsg}`,
      });
      triggerNotification?.(errMsg);
      return { ok: false };
    }

    // Stage 3: Register track metadata in public.music_tracks and check { error } strictly
    updateQueueItem(item.id, {
      status: 'PROCESSING',
      progress: 90,
      statusLog: '[4/4] Saving track record to Supabase database...',
    });

    const trackId = `track_${Date.now()}_${item.trackNumber}_${Math.random().toString(36).slice(2, 6)}`;
    const createdAt = new Date().toISOString();

    const finalizedTrack = {
      id: trackId,
      title: item.title,
      albumTitle: item.albumTitle || resolvedReleaseTitle,
      release_id: resolvedReleaseId || undefined,
      track_number: item.trackNumber,
      duration: item.durationStr,
      url: uploadRes.url,
      audioUrl: uploadRes.url,
      storage_path: uploadRes.path,
      hasAudio: true,
      fileType: effectiveFormat || item.format,
      track_price: item.price,
      track_preview_mode: item.previewMode,
      band_id: bandId,
      band_name: bandName,
      owner_id: ownerId || undefined,
      created_at: createdAt,
    };

    if (bandId) {
      const baseRow: Record<string, any> = {
        id: trackId,
        title: finalizedTrack.title,
        url: uploadRes.url,
        duration: finalizedTrack.duration,
        fileType: finalizedTrack.fileType,
        band_id: bandId,
        owner_id: ownerId || null,
        track_preview_mode: finalizedTrack.track_preview_mode,
        track_price: finalizedTrack.track_price,
        track_visibility: true,
      };
      const extendedRow = {
        ...baseRow,
        ...(resolvedReleaseId ? { release_id: resolvedReleaseId } : {}),
        ...(finalizedTrack.albumTitle ? { album: finalizedTrack.albumTitle } : {}),
        ...(bandName ? { band_name: bandName } : {}),
      };

      let dbRes = await supabase.from('music_tracks').insert([extendedRow]);
      // Gracefully retry without optional migration columns if schema hasn't run migration yet
      if (dbRes.error && /column .* does not exist|schema cache/i.test(dbRes.error.message || '')) {
        dbRes = await supabase.from('music_tracks').insert([baseRow]);
      }

      if (dbRes.error) {
        const dbMsg = `Storage uploaded, but database insert failed: ${dbRes.error.message}`;
        console.warn('[MasterAudioUploaderModal] music_tracks insert error:', dbRes.error);
        updateQueueItem(item.id, {
          status: 'FAILED',
          progress: 0,
          publicUrl: uploadRes.url,
          storagePath: uploadRes.path || undefined,
          error: dbMsg,
          statusLog: `[DB ERROR] ${dbMsg}`,
        });
        triggerNotification?.(dbMsg);
        return { ok: false };
      }
    }

    updateQueueItem(item.id, {
      status: 'COMPLETED',
      progress: 100,
      publicUrl: uploadRes.url,
      storagePath: uploadRes.path || undefined,
      error: undefined,
      statusLog: '[SUCCESS] Master uploaded to audio-vault & saved to Supabase',
    });

    if (bandId) {
      try {
        const key = `nexus_core_band_tracks_${bandId}`;
        const existingRaw = localStorage.getItem(key);
        const existingList: any[] = existingRaw ? JSON.parse(existingRaw) : [];
        const updatedList = [
          finalizedTrack,
          ...(Array.isArray(existingList) ? existingList : []).filter((t) => t.id !== finalizedTrack.id),
        ];
        localStorage.setItem(key, JSON.stringify(updatedList));
        window.dispatchEvent(new CustomEvent('nexus_band_tracks_updated', { detail: finalizedTrack }));
      } catch {
        // ignore localStorage errors
      }
    }

    onTrackUploaded?.(finalizedTrack);
    return { ok: true, finalizedTrack };
  };

  const syncPublishedTracksToRelease = async (publishedTracks: any[], releaseId: string | null, releaseTitle: string) => {
    if (!bandId || publishedTracks.length === 0 || targetReleaseChoice === '__none__') return;

    const existing = releaseId ? bandReleases.find((r) => r.id === releaseId) : undefined;
    const targetId = existing?.id || releaseId || ensureUUID(`release_${bandId}_${releaseTitle}`);
    const existingTracks = Array.isArray(existing?.tracks) ? [...existing.tracks] : [];
    const existingDigital = Array.isArray(existing?.digital) ? [...existing.digital] : [];

    publishedTracks.forEach((pt, idx) => {
      const entry = {
        id: pt.id,
        num: String(existingTracks.length + idx + 1),
        title: pt.title,
        duration: pt.duration || '3:30',
        audioUrl: pt.url,
        url: pt.url,
      };
      if (!existingTracks.some((t: any) => t.id === entry.id || t.audioUrl === entry.audioUrl)) {
        existingTracks.push(entry);
      }
      if (!existingDigital.some((d: any) => d.id === entry.id || d.audioUrl === entry.audioUrl)) {
        existingDigital.push({
          id: `d_${pt.id}`,
          title: pt.title,
          duration: pt.duration || '3:30',
          audioUrl: pt.url,
          url: pt.url,
        });
      }
    });

    const parsedPrice = Math.max(0, Number(bulkPrice) || 0);
    const releasePayload: any = {
      ...(existing || {}),
      id: targetId,
      band_id: bandId,
      band: bandName,
      title: existing?.title || releaseTitle,
      type: existing?.type || (existingTracks.length <= 2 ? 'Single' : existingTracks.length <= 6 ? 'EP' : 'Album'),
      tracks: existingTracks,
      digital: existingDigital,
      audio_vault_path: `masters/${existing?.title || releaseTitle}`,
      formats: {
        ...(existing?.formats || {}),
        ...(parsedPrice > 0
          ? {
              digital: {
                ...(existing?.formats?.digital || {}),
                enabled: (existing?.formats?.digital as any)?.enabled === false ? false : true,
                price: parsedPrice,
                stock: null,
                shipping_class: 'digital',
              },
              meta: {
                ...((existing?.formats as any)?.meta || {}),
                retailPrice: (existing?.formats as any)?.meta?.retailPrice ?? parsedPrice,
              },
            }
          : {}),
      },
    };

    const res = await upsertReleaseToDatabase(releasePayload, bandId);
    if (!res.success || res.preservedLocally) {
      triggerNotification?.(
        `Tracks saved to Audio Vault, but release link "${releasePayload.title}" could not sync to cloud: ${res.error || 'check permissions'}.`
      );
    } else {
      window.dispatchEvent(new CustomEvent('nexus_band_discography_updated', { detail: { bandId, releaseId: targetId } }));
    }
  };

  const runBatchForItems = async (itemsToRun: UploadItem[]) => {
    if (isBatchProcessing || itemsToRun.length === 0) return;
    setIsBatchProcessing(true);

    const selectedRel = bandReleases.find((r) => r.id === targetReleaseChoice);
    const resolvedReleaseTitle =
      selectedRel?.title || itemsToRun[0]?.albumTitle || bulkAlbumTitle.trim() || `${bandName} Master Discography`;
    const resolvedReleaseId =
      targetReleaseChoice === '__none__'
        ? null
        : selectedRel?.id || ensureUUID(`release_${bandId || 'band'}_${resolvedReleaseTitle}`);

    const pending = [...itemsToRun];
    const publishedTracks: any[] = [];
    let failedCount = 0;

    const workerCount = Math.min(UPLOAD_CONCURRENCY, pending.length);
    const workers = Array.from({ length: workerCount }, async () => {
      while (pending.length > 0) {
        const nextItem = pending.shift();
        if (!nextItem) break;
        const result = await processSingleItem(nextItem, resolvedReleaseId, resolvedReleaseTitle);
        if (result.ok && result.finalizedTrack) {
          publishedTracks.push(result.finalizedTrack);
        } else {
          failedCount++;
        }
      }
    });

    await Promise.all(workers);

    if (publishedTracks.length > 0 && targetReleaseChoice !== '__none__') {
      await syncPublishedTracksToRelease(publishedTracks, resolvedReleaseId, resolvedReleaseTitle);
    }

    setIsBatchProcessing(false);

    if (failedCount > 0) {
      triggerNotification?.(
        `Batch finished with ${publishedTracks.length} published and ${failedCount} failed. Use Retry on failed rows.`
      );
    } else if (publishedTracks.length > 0) {
      triggerNotification?.(
        `Published ${publishedTracks.length} master track${publishedTracks.length === 1 ? '' : 's'} to Audio Vault & Supabase.`
      );
    }
  };

  const startUploadPipeline = async () => {
    const runnable = uploadQueue.filter((item) => item.status !== 'COMPLETED');
    await runBatchForItems(runnable);
  };

  const retrySingleItem = async (itemId: string) => {
    const target = uploadQueue.find((i) => i.id === itemId);
    if (!target) return;
    await runBatchForItems([target]);
  };

  const removeItem = (id: string) => {
    setUploadQueue((prev) => prev.filter((item) => item.id !== id));
  };

  const togglePreviewPlay = (item: UploadItem) => {
    if (!audioPlayerRef.current) return;

    if (playingTrackId === item.id) {
      audioPlayerRef.current.pause();
      setPlayingTrackId(null);
    } else {
      requestPauseSceneRadio('studio_master_preview');
      const src = item.publicUrl || URL.createObjectURL(item.file);
      audioPlayerRef.current.src = src;
      audioPlayerRef.current.play().catch((err) => console.warn('Preview error:', err));
      setPlayingTrackId(item.id);
    }
  };

  if (!isOpen || typeof window === 'undefined') return null;

  const failedCount = uploadQueue.filter((i) => i.status === 'FAILED').length;

  return createPortal(
    <AnimatePresence>
      <div className="fixed inset-0 z-[100000000] pointer-events-auto flex items-center justify-center p-3 sm:p-5 bg-black/85 backdrop-blur-md font-sans">
        <audio ref={audioPlayerRef} onEnded={() => setPlayingTrackId(null)} className="hidden" />

        <motion.div
          initial={{ opacity: 0, scale: 0.96, y: 10 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.96, y: 10 }}
          className="relative w-full max-w-3xl max-h-[90vh] bg-[#070709] border border-white/[0.1] rounded-2xl shadow-2xl flex flex-col overflow-hidden text-left"
        >
          {/* Header */}
          <div className="p-4 sm:p-5 border-b border-white/[0.08] bg-[#0a0a0d] flex items-center justify-between shrink-0">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-purple-950/60 border border-purple-500/40 flex items-center justify-center text-purple-300">
                <Music className="w-5 h-5" />
              </div>
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="text-sm sm:text-base font-black text-white uppercase tracking-wider font-mono">
                    Master Audio Studio Uploader
                  </h3>
                  <span className="px-2 py-0.5 rounded bg-purple-500/15 border border-purple-400/35 text-purple-200 text-[10px] font-mono font-bold uppercase">
                    AUDIO-VAULT · 256KBPS MP3
                  </span>
                </div>
                <p className="text-[11px] text-zinc-400 font-mono mt-0.5">
                  Publish full masters for <strong className="text-white">{bandName}</strong> directly to Nexus Radio &amp; Discography
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close Master Audio Uploader"
              className="w-9 h-9 rounded-lg bg-[#111116] border border-white/[0.08] text-zinc-400 hover:text-white flex items-center justify-center transition cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Body Content */}
          <div className="p-4 sm:p-5 space-y-4 overflow-y-auto flex-1 scrollbar-barely-visible">
            {/* Drag & Drop Dropzone */}
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragOver(true);
              }}
              onDragLeave={() => setIsDragOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDragOver(false);
                handleAddFiles(Array.from(e.dataTransfer.files));
              }}
              onClick={() => fileInputRef.current?.click()}
              className={`p-5 sm:p-7 rounded-2xl border-2 border-dashed transition-all cursor-pointer text-center ${
                isDragOver
                  ? 'border-purple-400 bg-purple-950/20'
                  : 'border-white/[0.12] hover:border-purple-400/60 bg-[#0d0d11]'
              }`}
            >
              <input
                type="file"
                ref={fileInputRef}
                accept=".mp3,.wav,.flac,.m4a,.aac,.ogg,audio/*"
                multiple
                className="sr-only"
                onChange={(e) => {
                  const files = Array.from(e.target.files || []);
                  if (files.length > 0) handleAddFiles(files);
                  if (e.target) e.target.value = '';
                }}
              />

              <div className="flex flex-col items-center gap-2.5">
                <div className="w-12 h-12 rounded-xl bg-[#111116] border border-white/[0.1] flex items-center justify-center text-purple-300">
                  <Upload className="w-6 h-6" />
                </div>

                <div>
                  <p className="text-sm font-bold text-white uppercase tracking-wider font-mono">
                    Drag &amp; Drop Audio Masters Here
                  </p>
                  <p className="text-xs text-zinc-400 font-mono mt-1">
                    Accepts WAV/FLAC up to <strong className="text-purple-300">150 MB</strong> locally (auto-compressed to 192–256 kbps MP3 under 50 MB) + MP3, M4A, AAC, OGG
                  </p>
                </div>

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    fileInputRef.current?.click();
                  }}
                  className="px-4 py-2 bg-purple-600 hover:bg-purple-500 text-white font-bold text-xs uppercase tracking-wider rounded-xl transition cursor-pointer flex items-center gap-2"
                >
                  <HardDrive className="w-3.5 h-3.5" /> Browse Audio Files
                </button>
              </div>
            </div>

            {/* Transcode & Compression Control Bar */}
            <div className="p-3 rounded-xl bg-[#0d0d11] border border-white/[0.08] flex flex-col sm:flex-row sm:items-center justify-between gap-3 font-mono text-xs">
              <div className="flex items-center gap-2.5 min-w-0">
                <Cpu className="w-4 h-4 text-purple-400 shrink-0" />
                <div className="min-w-0">
                  <span className="text-white font-bold block truncate">
                    Browser MP3 Master Compression (192–256 kbps)
                  </span>
                  <span className="text-[10px] text-zinc-400 block truncate">
                    Compresses heavy WAV/FLAC masters to streaming-ready MP3 before enforcing the 50 MB cloud cap
                  </span>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setAutoTranscode((prev) => !prev)}
                className={`px-3 py-1.5 rounded-lg font-bold text-[10px] uppercase tracking-wider transition cursor-pointer border shrink-0 flex items-center gap-1.5 ${
                  autoTranscode
                    ? 'bg-purple-500/20 border-purple-400/50 text-purple-200'
                    : 'bg-[#111116] border-white/[0.1] text-zinc-400'
                }`}
              >
                <Zap className={`w-3 h-3 ${autoTranscode ? 'text-purple-300' : 'text-zinc-500'}`} />
                {autoTranscode ? 'MP3 Compression On' : 'Raw Upload (<50 MB)'}
              </button>
            </div>

            {/* Bulk Apply Release / Price / Preview Mode Toolbar */}
            <div className="p-3.5 rounded-xl bg-[#0d0d11] border border-white/[0.08] space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-mono font-bold uppercase tracking-wider text-zinc-200">
                  Release Linkage &amp; Bulk Defaults
                </span>
                <button
                  type="button"
                  disabled={isBatchProcessing || uploadQueue.length === 0}
                  onClick={handleApplyBulkMetadata}
                  className="px-2.5 py-1 rounded-lg bg-purple-600/20 hover:bg-purple-600/35 border border-purple-400/40 text-[11px] font-mono font-semibold text-purple-200 disabled:opacity-40 cursor-pointer transition"
                >
                  Apply to All Queued
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                <select
                  aria-label="Target release"
                  value={targetReleaseChoice}
                  disabled={isBatchProcessing}
                  onChange={(e) => {
                    const val = e.target.value;
                    setTargetReleaseChoice(val);
                    const matched = bandReleases.find((r) => r.id === val);
                    if (matched?.title) setBulkAlbumTitle(matched.title);
                  }}
                  className="h-9 px-2.5 rounded-lg bg-[#111116] border border-white/[0.08] text-xs text-zinc-100 outline-none focus:border-purple-400/60"
                >
                  <option value="__new__">+ Create / Link Release</option>
                  <option value="__none__">Audio Vault Only (No Release)</option>
                  {bandReleases.map((rel) => (
                    <option key={rel.id} value={rel.id}>
                      Link: {rel.title}
                    </option>
                  ))}
                </select>

                <input
                  type="text"
                  value={bulkAlbumTitle}
                  disabled={isBatchProcessing || (targetReleaseChoice !== '__new__' && targetReleaseChoice !== '__none__')}
                  onChange={(e) => setBulkAlbumTitle(e.target.value)}
                  placeholder="Release / Album Title"
                  aria-label="Bulk release title"
                  className="h-9 px-2.5 rounded-lg bg-[#111116] border border-white/[0.08] text-xs text-zinc-100 outline-none focus:border-purple-400/60 disabled:opacity-60"
                />

                <input
                  type="number"
                  min="0"
                  step="0.5"
                  value={bulkPrice}
                  disabled={isBatchProcessing}
                  onChange={(e) => setBulkPrice(e.target.value)}
                  placeholder="Price ($)"
                  aria-label="Bulk track price"
                  className="h-9 px-2.5 rounded-lg bg-[#111116] border border-white/[0.08] text-xs text-zinc-100 font-mono outline-none focus:border-purple-400/60"
                />

                <select
                  aria-label="Bulk preview mode"
                  value={bulkPreviewMode}
                  disabled={isBatchProcessing}
                  onChange={(e) => setBulkPreviewMode(e.target.value as any)}
                  className="h-9 px-2.5 rounded-lg bg-[#111116] border border-white/[0.08] text-xs text-zinc-100 outline-none focus:border-purple-400/60"
                >
                  <option value="FULL_STREAM">Full Stream</option>
                  <option value="30_SEC_CLIP">30s Preview</option>
                  <option value="DOWNLOAD_ONLY">Download Only</option>
                </select>
              </div>
            </div>

            {/* Queue List Header */}
            {uploadQueue.length > 0 && (
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2 pb-2 border-b border-white/[0.08] flex-wrap">
                  <span className="text-xs font-mono font-bold text-white uppercase tracking-wider flex items-center gap-2">
                    <Disc className="w-4 h-4 text-purple-400" />
                    Master Catalog Queue ({uploadQueue.length})
                    {failedCount > 0 && (
                      <span className="text-rose-400">· {failedCount} failed</span>
                    )}
                  </span>

                  <div className="flex items-center gap-2">
                    {failedCount > 0 && !isBatchProcessing && (
                      <button
                        type="button"
                        onClick={() =>
                          runBatchForItems(uploadQueue.filter((i) => i.status === 'FAILED'))
                        }
                        className="px-3 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/40 text-rose-200 text-xs font-mono font-semibold flex items-center gap-1 cursor-pointer"
                      >
                        <RotateCcw className="w-3 h-3" /> Retry Failed ({failedCount})
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => setUploadQueue([])}
                      disabled={isBatchProcessing}
                      className="text-[11px] font-mono text-zinc-400 hover:text-zinc-200 uppercase cursor-pointer disabled:opacity-40"
                    >
                      Clear Queue
                    </button>

                    <button
                      type="button"
                      onClick={startUploadPipeline}
                      disabled={isBatchProcessing || uploadQueue.every((i) => i.status === 'COMPLETED')}
                      className="px-4 py-2 bg-purple-600 hover:bg-purple-500 text-white font-bold text-xs uppercase tracking-wider rounded-xl transition cursor-pointer flex items-center gap-2 disabled:opacity-50"
                    >
                      {isBatchProcessing ? (
                        <>
                          <Layers className="w-3.5 h-3.5 animate-spin" /> Publishing ({UPLOAD_CONCURRENCY}x)...
                        </>
                      ) : (
                        <>
                          <Zap className="w-3.5 h-3.5" /> Start Publishing Batch
                        </>
                      )}
                    </button>
                  </div>
                </div>

                {/* Queue Items */}
                <div className="space-y-2.5 max-h-[340px] overflow-y-auto pr-1 scrollbar-barely-visible">
                  {uploadQueue.map((item) => (
                    <div
                      key={item.id}
                      className={`p-3.5 rounded-xl border transition-all space-y-2.5 ${
                        item.status === 'COMPLETED'
                          ? 'bg-emerald-950/15 border-emerald-500/35'
                          : item.status === 'FAILED'
                            ? 'bg-rose-950/20 border-rose-500/45'
                            : item.status === 'UPLOADING' ||
                                item.status === 'ANALYZING' ||
                                item.status === 'PROCESSING'
                              ? 'bg-[#111116] border-purple-500/50'
                              : 'bg-[#0d0d11] border-white/[0.08]'
                      }`}
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <button
                            type="button"
                            onClick={() => togglePreviewPlay(item)}
                            className="w-9 h-9 rounded-lg bg-[#111116] border border-white/[0.1] hover:border-purple-400 text-purple-300 flex items-center justify-center shrink-0 cursor-pointer transition"
                            title="Preview audio file"
                          >
                            {playingTrackId === item.id ? (
                              <Pause className="w-4 h-4 fill-current" />
                            ) : (
                              <Play className="w-4 h-4 fill-current ml-0.5" />
                            )}
                          </button>

                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="text-xs font-bold font-mono text-white truncate">
                                {item.trackNumber}. {item.title}
                              </span>
                              <span className="px-1.5 py-0.5 rounded bg-[#111116] border border-white/[0.08] text-purple-300 text-[9px] font-mono font-bold uppercase">
                                {item.format}
                              </span>
                              <span className="text-[10px] text-zinc-500 font-mono">
                                {item.sizeMB} · {item.durationStr}
                              </span>
                            </div>

                            <p className="text-[10px] text-zinc-400 font-mono mt-0.5 truncate">
                              <span
                                className={
                                  item.status === 'COMPLETED'
                                    ? 'text-emerald-400 font-bold'
                                    : item.status === 'FAILED'
                                      ? 'text-rose-400 font-bold'
                                      : item.status === 'QUEUED'
                                        ? 'text-zinc-400'
                                        : 'text-purple-300 font-bold'
                                }
                              >
                                {item.statusLog}
                              </span>
                            </p>
                          </div>
                        </div>

                        {/* Inline Metadata + Retry / Remove */}
                        <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
                          <input
                            type="text"
                            value={item.title}
                            disabled={isBatchProcessing || item.status === 'COMPLETED'}
                            onChange={(e) => updateQueueItem(item.id, { title: e.target.value })}
                            placeholder="Track Title"
                            className="px-2 py-1 bg-[#070709] border border-white/[0.08] rounded-lg text-xs font-mono text-white w-28 focus:border-purple-400 focus:outline-none"
                          />

                          <input
                            type="number"
                            min="0"
                            step="0.5"
                            value={item.price}
                            disabled={isBatchProcessing || item.status === 'COMPLETED'}
                            onChange={(e) =>
                              updateQueueItem(item.id, { price: Math.max(0, Number(e.target.value) || 0) })
                            }
                            aria-label={`Price for ${item.title}`}
                            className="px-2 py-1 bg-[#070709] border border-white/[0.08] rounded-lg text-xs font-mono text-white w-16 focus:border-purple-400 focus:outline-none"
                          />

                          {item.status === 'FAILED' && !isBatchProcessing && (
                            <button
                              type="button"
                              onClick={() => retrySingleItem(item.id)}
                              className="px-2.5 py-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 border border-rose-400/40 text-[11px] font-mono font-semibold text-rose-100 flex items-center gap-1 cursor-pointer"
                            >
                              <RotateCcw className="w-3 h-3" /> Retry
                            </button>
                          )}

                          {!isBatchProcessing && item.status !== 'COMPLETED' && (
                            <button
                              type="button"
                              onClick={() => removeItem(item.id)}
                              className="p-1.5 text-zinc-500 hover:text-rose-400 rounded-lg transition cursor-pointer"
                              title="Remove track from queue"
                            >
                              <X className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Progress / Failure Bar */}
                      {(item.status === 'UPLOADING' ||
                        item.status === 'ANALYZING' ||
                        item.status === 'PROCESSING' ||
                        item.status === 'COMPLETED' ||
                        item.status === 'FAILED') && (
                        <div className="space-y-1.5 pt-1 border-t border-white/[0.06]">
                          <div className="flex items-center justify-between text-[10px] font-mono">
                            <span className="font-semibold flex items-center gap-1.5">
                              {item.status === 'COMPLETED' ? (
                                <span className="text-emerald-400 font-bold flex items-center gap-1">
                                  <CheckCircle className="w-3.5 h-3.5" /> PUBLISHED &amp; STREAMABLE
                                </span>
                              ) : item.status === 'FAILED' ? (
                                <span className="text-rose-400 font-bold flex items-center gap-1">
                                  <AlertCircle className="w-3.5 h-3.5" /> FAILED — RETRY REQUIRED
                                </span>
                              ) : (
                                <span className="text-purple-300 font-bold flex items-center gap-1">
                                  <Radio className="w-3.5 h-3.5 text-purple-400 animate-spin" /> PROCESSING ({item.progress}%)
                                </span>
                              )}
                            </span>

                            {item.speedMBs && item.uploadedMB && item.status !== 'FAILED' && (
                              <span className="text-zinc-400">
                                {item.uploadedMB} / {item.totalMB} ·{' '}
                                <strong className="text-purple-300">{item.speedMBs}</strong>
                              </span>
                            )}
                          </div>

                          <div className="w-full h-1.5 bg-zinc-900 rounded-full overflow-hidden">
                            <div
                              className={`h-full transition-all duration-300 rounded-full ${
                                item.status === 'COMPLETED'
                                  ? 'bg-emerald-500'
                                  : item.status === 'FAILED'
                                    ? 'bg-rose-500'
                                    : 'bg-purple-500'
                              }`}
                              style={{ width: `${item.status === 'FAILED' ? 100 : item.progress}%` }}
                            />
                          </div>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Explanatory Banner */}
            <div className="p-3.5 bg-[#0d0d11] border border-white/[0.08] rounded-xl flex items-start gap-3 text-xs text-zinc-400 font-mono">
              <ShieldCheck className="w-5 h-5 text-purple-400 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="text-white font-bold">
                  Audio Vault Direct Publishing &amp; Nexus Radio Indexing
                </p>
                <p className="text-[11px] leading-relaxed text-zinc-400">
                  Masters upload strictly to Supabase <code className="text-purple-300">audio-vault</code>, verify database persistence, and automatically link to your selected release for Nexus Radio streaming and storefront checkout.
                </p>
              </div>
            </div>
          </div>

          {/* Footer */}
          <div className="p-4 border-t border-white/[0.08] bg-[#0a0a0d] flex items-center justify-between shrink-0 font-mono text-xs">
            <span className="text-zinc-500 text-[10px] uppercase tracking-wider">
              {uploadQueue.length} {uploadQueue.length === 1 ? 'Track' : 'Tracks'} in Session Queue
            </span>

            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 bg-[#111116] hover:bg-zinc-800 text-zinc-200 font-bold text-xs uppercase tracking-wider rounded-xl transition cursor-pointer border border-white/[0.08]"
            >
              Close Uploader
            </button>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>,
    document.body
  );
};

export default MasterAudioUploaderModal;
