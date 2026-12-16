import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  Play,
  Pause,
  Upload,
  Download,
  Trash2,
  Disc,
  Volume2,
  FileAudio,
  Check,
  X,
} from 'lucide-react';
import { supabase } from '../../lib/supabaseClient';
import {
  cachedSupabaseQuery,
  invalidateSupabaseQueryCache,
  DEFAULT_QUERY_TTL_MS,
} from '../../lib/supabaseQueryCache';
import { deleteAudioVaultObject } from '../../lib/storageManager';
import { requestPauseSceneRadio } from '../social/utils/mediaPlaybackCoordinator';
import { V2ExpandableCard } from '../V2ExpandableCard';
import { MasterAudioUploaderModal } from '../portals/Band/MasterAudioUploaderModal';
import { canManageStudioEntity } from '../../hooks/useSongProjects';
import { AudioVaultTrack } from '../../types/studio';
import { formatTimecode } from './waveformDecoder';
import { triggerSafeRemoteFileDownload } from '../../utils/financeExport';

export const STUDIO_EXCLUSIVE_AUDIO_EVENT = 'nexus-studio-audio-exclusive';

interface AudioVaultRackProps {
  bandId: string;
  bandName: string;
  activeBand?: any;
  userProfile?: any;
  activeClearanceLevel?: number;
  defaultExpanded?: boolean;
  triggerNotification?: (msg: string) => void;
}

const getVaultLocalKey = (bandId: string) => `nexus_core_band_tracks_${bandId}`;

const isValidRemoteUrl = (url?: string | null): boolean => {
  if (!url || typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed || trimmed.startsWith('blob:') || trimmed.includes('cdn.freesound.org')) return false;
  return /^https?:\/\//i.test(trimmed);
};

export const AudioVaultRack: React.FC<AudioVaultRackProps> = ({
  bandId,
  bandName,
  activeBand,
  userProfile,
  activeClearanceLevel,
  defaultExpanded = false,
  triggerNotification,
}) => {
  const [tracks, setTracks] = useState<AudioVaultTrack[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [uploaderOpen, setUploaderOpen] = useState(false);

  const [playingTrackId, setPlayingTrackId] = useState<string | null>(null);
  const [currentTime, setCurrentTime] = useState<number>(0);
  const [duration, setDuration] = useState<number>(0);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const bandIdRef = useRef(bandId);
  bandIdRef.current = bandId;

  const canManage = canManageStudioEntity({
    entityCreatedBy: activeBand?.creator_id || userProfile?.id,
    userProfile,
    activeBand,
    activeClearanceLevel,
  });

  const readLocalTracks = useCallback((targetBandId: string): AudioVaultTrack[] => {
    if (!targetBandId || typeof window === 'undefined') return [];
    try {
      const raw = localStorage.getItem(getVaultLocalKey(targetBandId));
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      return parsed
        .filter((t: any) => t && isValidRemoteUrl(t.url))
        .filter((t: any) => !t.band_id || String(t.band_id) === targetBandId)
        .map((t: any) => ({
          id: String(t.id),
          band_id: targetBandId,
          title: t.title || 'Master Track',
          album_title: t.albumTitle || t.album_title || undefined,
          url: String(t.url).trim(),
          duration: t.duration || undefined,
          file_type: t.fileType || t.file_type || undefined,
          track_preview_mode: t.track_preview_mode || 'FULL_STREAM',
          track_price: typeof t.track_price === 'number' ? t.track_price : undefined,
          track_visibility: t.track_visibility !== false,
          owner_id: t.owner_id,
          created_at: t.created_at,
        }));
    } catch {
      return [];
    }
  }, []);

  const fetchVaultTracks = useCallback(
    async (forceRefresh = false) => {
      if (!bandId) {
        setTracks([]);
        setLoading(false);
        return;
      }

      setLoading(true);
      const cacheKey = `studio:audio_vault:${bandId}`;
      if (forceRefresh) invalidateSupabaseQueryCache(cacheKey);

      const localTracks = readLocalTracks(bandId);

      try {
        const dbRows = await cachedSupabaseQuery<any[] | null>(
          cacheKey,
          async () => {
            const { data, error } = await supabase
              .from('music_tracks')
              .select('id, created_at, title, url, duration, fileType, band_id, owner_id, track_preview_mode, track_price, track_visibility')
              .eq('band_id', bandId)
              .order('created_at', { ascending: false })
              .limit(100);
            if (error) {
              console.warn('[AudioVaultRack] music_tracks query notice:', error.message);
              return null;
            }
            return Array.isArray(data) ? data : [];
          },
          DEFAULT_QUERY_TTL_MS,
          (rows) => Array.isArray(rows)
        );

        if (bandIdRef.current !== bandId) return;

        if (Array.isArray(dbRows)) {
          const normalizedDb: AudioVaultTrack[] = dbRows
            .filter((row: any) => row && isValidRemoteUrl(row.url))
            .map((row: any) => ({
              id: String(row.id),
              band_id: String(row.band_id || bandId),
              title: row.title || 'Master Track',
              url: String(row.url).trim(),
              duration: row.duration || undefined,
              file_type: row.fileType || row.file_type || undefined,
              track_preview_mode: row.track_preview_mode || 'FULL_STREAM',
              track_price: typeof row.track_price === 'number' ? row.track_price : undefined,
              track_visibility: row.track_visibility !== false,
              owner_id: row.owner_id,
              created_at: row.created_at,
            }));

          const dbIds = new Set(normalizedDb.map((t) => t.id));
          const merged = [
            ...normalizedDb,
            ...localTracks.filter((lt) => !dbIds.has(lt.id) && lt.band_id === bandId),
          ];
          setTracks(merged);
          try {
            localStorage.setItem(getVaultLocalKey(bandId), JSON.stringify(merged));
          } catch {}
        } else {
          setTracks(localTracks);
        }
      } catch {
        if (bandIdRef.current === bandId) {
          setTracks(localTracks);
        }
      } finally {
        if (bandIdRef.current === bandId) {
          setLoading(false);
        }
      }
    },
    [bandId, readLocalTracks]
  );

  // Reset playback and reload whenever activeBand changes
  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.removeAttribute('src');
    }
    setPlayingTrackId(null);
    setCurrentTime(0);
    setDuration(0);
    setConfirmDeleteId(null);
    fetchVaultTracks();
  }, [bandId, fetchVaultTracks]);

  // Listen for external audio start (e.g. DAW transport) to pause vault preview cleanly
  useEffect(() => {
    const handleExclusive = (e: Event) => {
      const detail = (e as CustomEvent)?.detail;
      if (detail?.source !== 'audio_vault' && audioRef.current && !audioRef.current.paused) {
        audioRef.current.pause();
        setPlayingTrackId(null);
      }
    };
    const handleStudioQuickAction = (e: Event) => {
      const action = (e as CustomEvent)?.detail?.action;
      if (action === 'upload-master') {
        setUploaderOpen(true);
      }
    };
    window.addEventListener(STUDIO_EXCLUSIVE_AUDIO_EVENT, handleExclusive);
    window.addEventListener('nexus_studio_quick_action', handleStudioQuickAction);
    return () => {
      window.removeEventListener(STUDIO_EXCLUSIVE_AUDIO_EVENT, handleExclusive);
      window.removeEventListener('nexus_studio_quick_action', handleStudioQuickAction);
    };
  }, []);

  const togglePlayTrack = (track: AudioVaultTrack) => {
    const audio = audioRef.current;
    if (!audio) return;

    if (playingTrackId === track.id) {
      audio.pause();
      setPlayingTrackId(null);
      return;
    }

    requestPauseSceneRadio('studio_audio_vault_play');
    window.dispatchEvent(
      new CustomEvent(STUDIO_EXCLUSIVE_AUDIO_EVENT, { detail: { source: 'audio_vault', trackId: track.id } })
    );

    audio.src = track.url;
    audio.currentTime = 0;
    setCurrentTime(0);
    setDuration(0);
    setPlayingTrackId(track.id);

    audio.play().catch(() => {
      setPlayingTrackId(null);
      triggerNotification?.('Playback blocked by browser — tap play again to unlock audio.');
    });
  };

  const handleSeekTrack = (nextSec: number) => {
    if (!audioRef.current) return;
    audioRef.current.currentTime = nextSec;
    setCurrentTime(nextSec);
  };

  const handleDeleteTrack = async (track: AudioVaultTrack) => {
    const allowed = canManageStudioEntity({
      entityCreatedBy: track.owner_id,
      userProfile,
      activeBand,
      activeClearanceLevel,
    });
    if (!allowed) {
      triggerNotification?.('Only the uploader or band owner/admin can delete vault masters.');
      setConfirmDeleteId(null);
      return;
    }

    setDeletingId(track.id);
    if (playingTrackId === track.id && audioRef.current) {
      audioRef.current.pause();
      setPlayingTrackId(null);
    }

    try {
      await deleteAudioVaultObject(track.url);
      await supabase.from('music_tracks').delete().eq('id', track.id).eq('band_id', bandId);
    } catch (e) {
      console.warn('[AudioVaultRack] Delete track notice:', e);
    }

    setTracks((prev) => {
      const next = prev.filter((t) => t.id !== track.id);
      try {
        localStorage.setItem(getVaultLocalKey(bandId), JSON.stringify(next));
      } catch {}
      return next;
    });
    invalidateSupabaseQueryCache(`studio:audio_vault:${bandId}`);
    setDeletingId(null);
    setConfirmDeleteId(null);
    triggerNotification?.(`Deleted "${track.title}" from Audio Vault.`);
  };

  return (
    <>
      <audio
        ref={audioRef}
        preload="metadata"
        onLoadedMetadata={(e) => {
          const d = e.currentTarget.duration;
          if (Number.isFinite(d) && d > 0) setDuration(d);
        }}
        onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime || 0)}
        onEnded={() => {
          setPlayingTrackId(null);
          setCurrentTime(0);
        }}
        className="hidden"
      />

      <V2ExpandableCard
        title={
          <span className="inline-flex items-center gap-2">
            <Disc className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>Audio Vault & Masters Rack</span>
            <span className="text-[11px] text-zinc-500 font-normal tabular-nums">
              · {tracks.length} {tracks.length === 1 ? 'master' : 'masters'}
            </span>
          </span>
        }
        defaultExpanded={defaultExpanded}
        theme="green"
        headerActions={
          <button
            type="button"
            onClick={() => setUploaderOpen(true)}
            className="px-3 py-1.5 min-h-[34px] rounded-md bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-emerald-300 font-mono text-[10px] font-bold uppercase tracking-wider inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>Upload Master</span>
          </button>
        }
      >
        <div className="bg-[#090a0f] p-4 space-y-3">
          {loading ? (
            <div className="space-y-2">
              {[1, 2].map((i) => (
                <div
                  key={`vault-skel-${i}`}
                  className="h-14 rounded-lg bg-[#11131b] border border-zinc-800/80 animate-pulse"
                />
              ))}
            </div>
          ) : tracks.length === 0 ? (
            <div className="bg-[#0d0f17] border border-dashed border-zinc-800 rounded-xl p-6 text-center space-y-3">
              <FileAudio className="w-8 h-8 text-emerald-400/60 mx-auto" />
              <div className="space-y-1">
                <p className="text-xs font-mono font-bold text-zinc-200 uppercase tracking-wider">
                  No Masters Archived for {bandName}
                </p>
                <p className="text-xs text-zinc-500 max-w-sm mx-auto">
                  Upload finished bounces, reference mixes, or release masters (WAV, FLAC, MP3 up to 50 MB) isolated to this band.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setUploaderOpen(true)}
                className="px-4 py-2.5 min-h-[42px] rounded-lg bg-emerald-500 hover:bg-emerald-400 text-black font-mono text-xs font-bold uppercase tracking-wider inline-flex items-center gap-2 transition-colors cursor-pointer"
              >
                <Upload className="w-4 h-4" />
                <span>Upload First Master</span>
              </button>
            </div>
          ) : (
            <div className="divide-y divide-zinc-800/70 border border-zinc-800/80 rounded-xl bg-[#0d0f17] overflow-hidden">
              {tracks.map((track) => {
                const isActive = playingTrackId === track.id;
                const isConfirming = confirmDeleteId === track.id;
                const progressPct =
                  isActive && duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;

                return (
                  <div
                    key={track.id}
                    className={`p-3 transition-colors ${
                      isActive ? 'bg-emerald-950/20' : 'hover:bg-zinc-900/50'
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={() => togglePlayTrack(track)}
                        aria-label={isActive ? `Pause ${track.title}` : `Play ${track.title}`}
                        className={`w-10 h-10 rounded-lg border flex items-center justify-center shrink-0 transition-all cursor-pointer ${
                          isActive
                            ? 'bg-emerald-500 border-emerald-400 text-black shadow-[0_0_14px_rgba(16,185,129,0.45)]'
                            : 'bg-[#141722] border-zinc-700/80 text-emerald-400 hover:border-emerald-500/60'
                        }`}
                      >
                        {isActive ? (
                          <Pause className="w-4 h-4 fill-current" />
                        ) : (
                          <Play className="w-4 h-4 fill-current ml-0.5" />
                        )}
                      </button>

                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-mono font-bold text-zinc-100 truncate">
                            {track.title}
                          </span>
                          <span className="text-[11px] font-mono text-zinc-400 tabular-nums shrink-0">
                            {isActive
                              ? `${formatTimecode(currentTime)} / ${formatTimecode(duration)}`
                              : track.duration || 'Audio'}
                          </span>
                        </div>

                        <div className="flex items-center gap-2 text-[11px] text-zinc-500 font-mono mt-0.5 truncate">
                          {track.file_type && <span>{track.file_type}</span>}
                          {track.file_type && track.album_title && <span aria-hidden="true">·</span>}
                          {track.album_title && <span className="truncate">{track.album_title}</span>}
                          {!track.file_type && !track.album_title && <span>Audio Vault Master</span>}
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            const ext = (track.file_type || 'wav').toLowerCase().replace(/[^a-z0-9]/g, '') || 'wav';
                            const safeTitle = String(track.title || 'master').replace(/[^a-z0-9._-]+/gi, '_');
                            const filename = safeTitle.toLowerCase().endsWith(`.${ext}`)
                              ? safeTitle
                              : `${safeTitle}.${ext}`;
                            void triggerSafeRemoteFileDownload({
                              url: track.url,
                              filename,
                              mimeType: ext === 'mp3' ? 'audio/mpeg' : ext === 'flac' ? 'audio/flac' : 'audio/wav',
                              triggerNotification,
                            });
                          }}
                          aria-label={`Download ${track.title}`}
                          title={`Download ${track.title}`}
                          className="w-9 h-9 rounded-lg bg-[#141722] border border-zinc-800 hover:border-zinc-600 text-zinc-400 hover:text-white flex items-center justify-center transition-colors cursor-pointer"
                        >
                          <Download className="w-4 h-4" />
                        </button>

                        {canManage &&
                          (isConfirming ? (
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                disabled={deletingId === track.id}
                                onClick={() => handleDeleteTrack(track)}
                                className="px-2.5 h-9 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-mono text-[10px] font-bold uppercase inline-flex items-center gap-1 cursor-pointer"
                              >
                                <Check className="w-3.5 h-3.5" />
                                <span>Delete</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="w-9 h-9 rounded-lg bg-zinc-900 border border-zinc-700 text-zinc-300 hover:text-white flex items-center justify-center cursor-pointer"
                                aria-label="Cancel delete"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(track.id)}
                              aria-label={`Delete ${track.title}`}
                              className="w-9 h-9 rounded-lg bg-[#141722] border border-zinc-800 hover:border-rose-500/50 text-zinc-500 hover:text-rose-400 flex items-center justify-center transition-colors cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          ))}
                      </div>
                    </div>

                    {isActive && (
                      <div className="mt-2.5 flex items-center gap-2.5">
                        <Volume2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                        <div className="relative flex-1 h-5 flex items-center">
                          <div className="w-full h-1.5 bg-zinc-800 rounded-full overflow-hidden">
                            <div
                              className="h-full bg-emerald-400 rounded-full"
                              style={{ width: `${progressPct}%` }}
                            />
                          </div>
                          <input
                            type="range"
                            min={0}
                            max={duration || 1}
                            step={0.1}
                            value={currentTime}
                            onChange={(e) => handleSeekTrack(Number(e.target.value))}
                            aria-label="Seek master track"
                            className="absolute inset-0 w-full opacity-0 cursor-pointer"
                          />
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </V2ExpandableCard>

      <MasterAudioUploaderModal
        isOpen={uploaderOpen}
        onClose={() => setUploaderOpen(false)}
        bandId={bandId}
        bandName={bandName}
        ownerId={userProfile?.id}
        triggerNotification={triggerNotification}
        onTrackUploaded={(newTrack) => {
          if (!newTrack?.url || String(newTrack.url).startsWith('blob:')) return;
          const mapped: AudioVaultTrack = {
            id: String(newTrack.id),
            band_id: bandId,
            title: newTrack.title || 'Master Track',
            album_title: newTrack.albumTitle,
            url: newTrack.url,
            duration: newTrack.duration,
            file_type: newTrack.fileType,
            track_preview_mode: newTrack.track_preview_mode,
            track_price: newTrack.track_price,
            owner_id: userProfile?.id,
            created_at: newTrack.created_at,
          };
          setTracks((prev) => [mapped, ...prev.filter((t) => t.id !== mapped.id)]);
          invalidateSupabaseQueryCache(`studio:audio_vault:${bandId}`);
        }}
      />
    </>
  );
};
