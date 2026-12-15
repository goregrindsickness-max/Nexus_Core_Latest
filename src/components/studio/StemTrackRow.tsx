import React, { useState, useRef, useEffect, useMemo } from 'react';
import {
  Volume2,
  VolumeX,
  MessageSquare,
  ChevronDown,
  Plus,
  Download,
  Trash2,
  Check,
  X,
  AlertCircle,
} from 'lucide-react';
import { StemCategory, StemTrack, StemVersion } from '../../types/studio';
import { inferStemCategory } from '../../hooks/useSongProjects';
import {
  decodeWaveformPeaks,
  getCachedWaveformPeaks,
  buildSmoothEnvelopeFallback,
  STEM_CATEGORY_STYLES,
  formatTimecode,
  volumePercentToDb,
} from './waveformDecoder';
import { triggerSafeRemoteFileDownload } from '../../utils/financeExport';

interface StemTrackRowProps {
  stem: StemTrack;
  projectId: string;
  isPlaying: boolean;
  globalTime: number;
  masterVolume: number;
  duration: number;
  anySoloActive: boolean;
  canManage: boolean;
  onUpdateStem: (stemId: string, updates: Partial<StemTrack>) => void;
  onAddComment: (stemId: string, timestamp_sec: number, comment: string) => void;
  onAddVersion: (stemId: string) => void;
  onDeleteStem: (stemId: string) => Promise<boolean> | void;
  onDeleteVersion: (stemId: string, versionId: string) => Promise<boolean> | void;
  onSeek: (time: number) => void;
  onDurationDetected: (stemId: string, durationSec: number) => void;
  onPlaybackBlocked?: () => void;
}

const WAVEFORM_BARS = 64;
const CATEGORY_ORDER: StemCategory[] = ['drums', 'guitars', 'bass', 'vocals', 'synths', 'other'];

export const StemTrackRow: React.FC<StemTrackRowProps> = ({
  stem,
  isPlaying,
  globalTime,
  masterVolume,
  duration,
  anySoloActive,
  canManage,
  onUpdateStem,
  onAddComment,
  onAddVersion,
  onDeleteStem,
  onDeleteVersion,
  onSeek,
  onDurationDetected,
  onPlaybackBlocked,
}) => {
  const [showComments, setShowComments] = useState(false);
  const [newCommentText, setNewCommentText] = useState('');
  const [showVersionDropdown, setShowVersionDropdown] = useState(false);
  const [showCategoryMenu, setShowCategoryMenu] = useState(false);
  const [activeCommentPinId, setActiveCommentPinId] = useState<string | null>(null);
  const [confirmDeleteStem, setConfirmDeleteStem] = useState(false);
  const [confirmDeleteVerId, setConfirmDeleteVerId] = useState<string | null>(null);
  const [audioLoadError, setAudioLoadError] = useState<string | null>(null);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const versionMenuRef = useRef<HTMLDivElement | null>(null);
  const categoryMenuRef = useRef<HTMLDivElement | null>(null);
  const globalTimeRef = useRef(globalTime);
  globalTimeRef.current = globalTime;

  const selectedVersion: StemVersion | undefined =
    stem?.versions?.find((v) => v.id === stem.selected_version_id) ||
    stem?.versions?.[stem.versions.length - 1];

  const currentFileUrl = selectedVersion?.file_url?.trim() || '';
  const hasValidAudio = Boolean(currentFileUrl && /^https?:\/\//i.test(currentFileUrl));

  const category: StemCategory =
    stem.instrument_category || inferStemCategory(stem.title, stem.track_role || stem.track_type);
  const style = STEM_CATEGORY_STYLES[category] || STEM_CATEGORY_STYLES.other;

  const [peaks, setPeaks] = useState<number[]>(() => {
    const cached = currentFileUrl ? getCachedWaveformPeaks(currentFileUrl, WAVEFORM_BARS) : null;
    return cached?.peaks || buildSmoothEnvelopeFallback(stem.id || stem.title, WAVEFORM_BARS);
  });

  // Decode real Web Audio API waveform peaks for the active stem version URL
  useEffect(() => {
    let cancelled = false;
    if (!hasValidAudio) {
      setPeaks(buildSmoothEnvelopeFallback(stem.id || stem.title, WAVEFORM_BARS));
      return;
    }

    const cached = getCachedWaveformPeaks(currentFileUrl, WAVEFORM_BARS);
    if (cached) {
      setPeaks(cached.peaks);
      if (cached.durationSec && cached.durationSec > 0) {
        onDurationDetected(stem.id, cached.durationSec);
      }
      return;
    }

    decodeWaveformPeaks(currentFileUrl, WAVEFORM_BARS).then((res) => {
      if (cancelled) return;
      setPeaks(res.peaks);
      if (res.durationSec && res.durationSec > 0) {
        onDurationDetected(stem.id, res.durationSec);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [currentFileUrl, hasValidAudio, stem.id, stem.title, onDurationDetected]);

  // Close dropdown menus on outside tap or Escape
  useEffect(() => {
    if (!showVersionDropdown && !showCategoryMenu) return;
    const handlePointerDown = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node | null;
      if (showVersionDropdown && versionMenuRef.current && !versionMenuRef.current.contains(target)) {
        setShowVersionDropdown(false);
        setConfirmDeleteVerId(null);
      }
      if (showCategoryMenu && categoryMenuRef.current && !categoryMenuRef.current.contains(target)) {
        setShowCategoryMenu(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowVersionDropdown(false);
        setShowCategoryMenu(false);
        setConfirmDeleteVerId(null);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown, { passive: true });
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [showVersionDropdown, showCategoryMenu]);

  const effectiveMute = Boolean(stem?.muted || (anySoloActive && !stem?.solo));
  const stemVol = typeof stem?.volume === 'number' ? stem.volume : 85;
  const effectiveVolume = effectiveMute ? 0 : (stemVol / 100) * (masterVolume / 100);

  // Sync volume & mute to audio element
  useEffect(() => {
    if (!audioRef.current) return;
    audioRef.current.volume = Math.max(0, Math.min(1, effectiveVolume));
    audioRef.current.muted = effectiveMute || masterVolume <= 0;
  }, [effectiveVolume, effectiveMute, masterVolume]);

  // Seamless version switch during active playback
  useEffect(() => {
    const audio = audioRef.current;
    setAudioLoadError(null);
    if (!audio || !hasValidAudio) return;

    audio.load();
    const targetTime = globalTimeRef.current;

    const syncAndResume = () => {
      try {
        if (Number.isFinite(audio.duration) && audio.duration > 0) {
          onDurationDetected(stem.id, audio.duration);
          if (targetTime < audio.duration) {
            audio.currentTime = targetTime;
          }
        }
      } catch {}
      if (isPlaying && (!Number.isFinite(audio.duration) || targetTime < audio.duration)) {
        audio.play().catch(() => {
          onPlaybackBlocked?.();
        });
      }
    };

    audio.addEventListener('loadedmetadata', syncAndResume, { once: true });
    return () => audio.removeEventListener('loadedmetadata', syncAndResume);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentFileUrl, hasValidAudio]);

  // Sync play / pause with master transport
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio || !hasValidAudio) return;

    if (isPlaying) {
      const audioDur = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : null;
      if (audioDur !== null && globalTimeRef.current >= audioDur) {
        audio.pause();
        return;
      }
      if (Math.abs(audio.currentTime - globalTimeRef.current) > 0.25) {
        try {
          audio.currentTime = globalTimeRef.current;
        } catch {}
      }
      audio.play().catch(() => {
        onPlaybackBlocked?.();
      });
    } else {
      audio.pause();
    }
  }, [isPlaying, hasValidAudio, onPlaybackBlocked]);

  // Keep audio element locked to globalTime on scrub/seek
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio || !hasValidAudio) return;
    const audioDur = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : null;
    if (audioDur !== null && globalTime >= audioDur) {
      if (!audio.paused) audio.pause();
      return;
    }
    if (Math.abs(audio.currentTime - globalTime) > 0.35) {
      try {
        audio.currentTime = globalTime;
      } catch {}
    }
  }, [globalTime, hasValidAudio]);

  const safeDuration = duration > 0 ? duration : 1;
  const playheadRatio = Math.max(0, Math.min(1, globalTime / safeDuration));

  // Live signal activity meter derived from waveform peak at current playhead × effective channel gain
  const liveMeterLevel = useMemo(() => {
    if (!isPlaying || effectiveMute || !hasValidAudio) return 0;
    const idx = Math.min(peaks.length - 1, Math.max(0, Math.floor(playheadRatio * peaks.length)));
    const peak = peaks[idx] ?? 0.3;
    return Math.min(100, Math.round(peak * effectiveVolume * 112));
  }, [isPlaying, effectiveMute, hasValidAudio, peaks, playheadRatio, effectiveVolume]);

  const handleCommentSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCommentText.trim()) return;
    onAddComment(stem.id, globalTime, newCommentText.trim());
    setNewCommentText('');
  };

  return (
    <div
      className={`relative rounded-xl border bg-[#0e1018] transition-opacity duration-150 ${
        effectiveMute
          ? 'border-zinc-800/70 opacity-55'
          : stem.solo
            ? 'border-amber-500/50 shadow-[0_0_18px_rgba(245,158,11,0.12)]'
            : 'border-zinc-800/90 hover:border-zinc-700'
      }`}
    >
      {/* Hidden audio element synced to DAW transport (no forced loop) */}
      {hasValidAudio && (
        <audio
          ref={audioRef}
          src={currentFileUrl}
          preload="metadata"
          crossOrigin="anonymous"
          onLoadedMetadata={(e) => {
            const d = e.currentTarget.duration;
            if (Number.isFinite(d) && d > 0) {
              onDurationDetected(stem.id, d);
            }
          }}
          onError={() => {
            setAudioLoadError('Audio stream unavailable');
          }}
        />
      )}

      <div className="flex items-stretch">
        {/* Color-Coded Left Channel Spine */}
        <div className={`w-1.5 shrink-0 rounded-l-xl ${style.spineBg} ${effectiveMute ? 'opacity-40' : 'opacity-90'}`} />

        <div className="flex-1 min-w-0 p-3 space-y-2.5">
          {/* Top Channel Strip Row: Category Badge, Title, Version Dropdown, Download & Delete */}
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0 flex-1">
              {/* Instrument Category Badge Switcher */}
              <div className="relative shrink-0" ref={categoryMenuRef}>
                <button
                  type="button"
                  onClick={() => setShowCategoryMenu((prev) => !prev)}
                  title="Change instrument category"
                  className={`px-2 py-1 rounded border text-[10px] font-mono font-bold uppercase tracking-wider cursor-pointer transition-colors ${style.badgeBorder} ${style.badgeText}`}
                >
                  {style.shortLabel}
                </button>
                {showCategoryMenu && (
                  <div className="absolute left-0 top-full mt-1 z-40 w-36 rounded-lg bg-[#090a0f] border border-zinc-700 shadow-2xl p-1 space-y-0.5">
                    {CATEGORY_ORDER.map((cat) => {
                      const catStyle = STEM_CATEGORY_STYLES[cat];
                      return (
                        <button
                          key={cat}
                          type="button"
                          onClick={() => {
                            onUpdateStem(stem.id, { instrument_category: cat });
                            setShowCategoryMenu(false);
                          }}
                          className={`w-full px-2.5 py-1.5 rounded text-left text-[11px] font-mono flex items-center justify-between cursor-pointer ${
                            cat === category
                              ? 'bg-zinc-800 text-white font-bold'
                              : 'text-zinc-400 hover:bg-zinc-900 hover:text-zinc-100'
                          }`}
                        >
                          <span className="flex items-center gap-2">
                            <span className={`w-2 h-2 rounded-sm ${catStyle.spineBg}`} />
                            {catStyle.label}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="min-w-0 flex-1">
                <div className="text-xs font-mono font-bold text-zinc-100 truncate" title={stem.title}>
                  {stem.title || 'Audio Stem'}
                </div>
                <div className="text-[10px] font-mono text-zinc-500 truncate">
                  {selectedVersion?.uploaded_by || 'Band Member'}
                  {selectedVersion?.notes ? ` · ${selectedVersion.notes}` : ''}
                </div>
              </div>
            </div>

            {/* Right Utility Controls: Version Selector, Download, Inline Delete */}
            <div className="flex items-center gap-1.5 shrink-0">
              <div className="relative" ref={versionMenuRef}>
                <button
                  type="button"
                  onClick={() => {
                    setShowVersionDropdown((prev) => !prev);
                    setConfirmDeleteVerId(null);
                  }}
                  className="h-9 px-2.5 rounded-lg bg-[#141722] hover:bg-zinc-800 border border-zinc-700/80 text-[11px] font-mono font-bold text-zinc-200 inline-flex items-center gap-1 cursor-pointer tabular-nums"
                >
                  <span>v{selectedVersion?.version_number || 1}</span>
                  <ChevronDown className="w-3.5 h-3.5 text-zinc-400" />
                </button>

                {showVersionDropdown && (
                  <div className="absolute right-0 top-full mt-1.5 z-50 w-56 rounded-xl bg-[#090a0f] border border-zinc-700 shadow-2xl p-1.5 space-y-1">
                    <div className="px-2 py-1 text-[10px] font-mono font-bold uppercase tracking-wider text-zinc-500 flex items-center justify-between">
                      <span>Stem Takes</span>
                      <span className="tabular-nums">{stem.versions?.length || 0}</span>
                    </div>

                    <div className="max-h-44 overflow-y-auto space-y-0.5">
                      {(stem.versions || []).map((ver) => {
                        const isSelected = ver.id === selectedVersion?.id;
                        const isConfirmVer = confirmDeleteVerId === ver.id;
                        return (
                          <div
                            key={ver.id}
                            className={`rounded-lg flex items-center justify-between gap-1 px-2 py-1.5 text-[11px] font-mono ${
                              isSelected
                                ? 'bg-emerald-950/50 border border-emerald-500/40 text-emerald-200'
                                : 'text-zinc-300 hover:bg-zinc-900'
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => {
                                onUpdateStem(stem.id, { selected_version_id: ver.id });
                                setShowVersionDropdown(false);
                              }}
                              className="flex-1 min-w-0 text-left cursor-pointer"
                            >
                              <div className="flex items-center gap-1.5">
                                <span className="font-bold tabular-nums">v{ver.version_number}</span>
                                <span className="text-[10px] text-zinc-500 truncate">
                                  {ver.uploaded_by || 'Member'}
                                </span>
                              </div>
                              {ver.notes && (
                                <div className="text-[10px] text-zinc-400 truncate">{ver.notes}</div>
                              )}
                            </button>

                            {canManage &&
                              (isConfirmVer ? (
                                <div className="flex items-center gap-1 shrink-0">
                                  <button
                                    type="button"
                                    onClick={async () => {
                                      await onDeleteVersion(stem.id, ver.id);
                                      setConfirmDeleteVerId(null);
                                      setShowVersionDropdown(false);
                                    }}
                                    className="px-1.5 py-0.5 rounded bg-rose-600 text-white text-[9px] font-bold uppercase cursor-pointer"
                                  >
                                    Del
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteVerId(null)}
                                    className="p-0.5 text-zinc-400 hover:text-white cursor-pointer"
                                    aria-label="Cancel version delete"
                                  >
                                    <X className="w-3 h-3" />
                                  </button>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteVerId(ver.id)}
                                  className="p-1 text-zinc-500 hover:text-rose-400 cursor-pointer shrink-0"
                                  title="Delete this version"
                                  aria-label={`Delete version ${ver.version_number}`}
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              ))}
                          </div>
                        );
                      })}
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        setShowVersionDropdown(false);
                        onAddVersion(stem.id);
                      }}
                      className="w-full mt-1 pt-1.5 border-t border-zinc-800 px-2 py-1.5 rounded-lg text-left text-[11px] font-mono font-bold text-emerald-400 hover:bg-emerald-950/30 flex items-center gap-1.5 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Upload New Take</span>
                    </button>
                  </div>
                )}
              </div>

              {hasValidAudio && (
                <button
                  type="button"
                  onClick={() => {
                    void triggerSafeRemoteFileDownload({
                      url: currentFileUrl,
                      filename: selectedVersion?.file_name || `${stem.title.replace(/[^a-z0-9._-]+/gi, '_')}.wav`,
                      mimeType: 'audio/wav',
                    });
                  }}
                  aria-label={`Download ${stem.title}`}
                  title={`Download ${stem.title}`}
                  className="w-9 h-9 rounded-lg bg-[#141722] border border-zinc-800 hover:border-zinc-600 text-zinc-400 hover:text-white flex items-center justify-center transition-colors cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                </button>
              )}

              {canManage &&
                (confirmDeleteStem ? (
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={async () => {
                        await onDeleteStem(stem.id);
                        setConfirmDeleteStem(false);
                      }}
                      className="h-9 px-2.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-mono text-[10px] font-bold uppercase inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>Delete</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteStem(false)}
                      className="w-9 h-9 rounded-lg bg-zinc-900 border border-zinc-700 text-zinc-300 hover:text-white flex items-center justify-center cursor-pointer"
                      aria-label="Cancel stem delete"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteStem(true)}
                    aria-label={`Delete stem ${stem.title}`}
                    className="w-9 h-9 rounded-lg bg-[#141722] border border-zinc-800 hover:border-rose-500/50 text-zinc-500 hover:text-rose-400 flex items-center justify-center transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                ))}
            </div>
          </div>

          {/* Interactive Decoded Peak Waveform Bay */}
          <div className="relative bg-[#090a0f] border border-zinc-800/90 rounded-lg px-2.5 py-2">
            {!hasValidAudio || audioLoadError ? (
              <div className="h-12 flex items-center justify-center gap-2 text-[11px] font-mono text-zinc-500">
                <AlertCircle className="w-4 h-4 text-amber-400 shrink-0" />
                <span>{audioLoadError || 'No remote audio file attached — upload a take to enable playback.'}</span>
              </div>
            ) : (
              <div
                role="slider"
                tabIndex={0}
                aria-label={`${stem.title} waveform timeline`}
                aria-valuemin={0}
                aria-valuemax={Math.round(safeDuration)}
                aria-valuenow={Math.round(globalTime)}
                onClick={(e) => {
                  const rect = e.currentTarget.getBoundingClientRect();
                  const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
                  onSeek(ratio * safeDuration);
                  setActiveCommentPinId(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'ArrowRight') onSeek(Math.min(safeDuration, globalTime + 5));
                  if (e.key === 'ArrowLeft') onSeek(Math.max(0, globalTime - 5));
                }}
                className="relative w-full h-12 flex items-center gap-[2px] cursor-pointer select-none"
              >
                {peaks.map((peak, idx) => {
                  const barRatio = idx / peaks.length;
                  const isPlayed = barRatio <= playheadRatio;
                  return (
                    <div
                      key={`pk-${idx}`}
                      style={{ height: `${Math.round(peak * 100)}%` }}
                      className={`flex-1 rounded-[1.5px] transition-colors duration-75 ${
                        isPlayed ? style.wavePlayed : 'bg-zinc-800/90'
                      }`}
                    />
                  );
                })}

                {/* Synchronized Vertical Playhead Needle */}
                <div
                  style={{ left: `${playheadRatio * 100}%` }}
                  className="pointer-events-none absolute top-0 bottom-0 w-[2px] bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.9)] z-20"
                />

                {/* Tap-to-Inspect Clamped Comment Pins */}
                {(stem.comments || []).map((c) => {
                  const ratio = Math.max(0, Math.min(1, c.timestamp_sec / safeDuration));
                  const pct = ratio * 100;
                  const isInspected = activeCommentPinId === c.id;
                  const alignClass =
                    pct < 24
                      ? 'left-0 translate-x-0'
                      : pct > 76
                        ? 'right-0 translate-x-0'
                        : 'left-1/2 -translate-x-1/2';

                  return (
                    <div
                      key={c.id}
                      style={{ left: `${pct}%` }}
                      className="absolute top-0 bottom-0 z-30 flex items-start"
                    >
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onSeek(c.timestamp_sec);
                          setActiveCommentPinId(isInspected ? null : c.id);
                        }}
                        aria-label={`Jump to comment by ${c.user_name} at ${formatTimecode(c.timestamp_sec)}`}
                        className="w-3 -ml-1.5 h-full flex justify-center cursor-pointer group"
                      >
                        <span className="w-[3px] h-full bg-amber-400/90 group-hover:bg-amber-300 shadow-[0_0_6px_rgba(251,191,36,0.75)] rounded-full" />
                      </button>

                      {isInspected && (
                        <div
                          onClick={(e) => e.stopPropagation()}
                          className={`absolute bottom-full mb-1.5 ${alignClass} w-52 max-w-[70vw] rounded-lg bg-[#090a0f] border border-amber-500/70 p-2 shadow-2xl z-40 text-left`}
                        >
                          <div className="flex items-center justify-between gap-2 text-[10px] font-mono text-amber-300 mb-0.5">
                            <span className="font-bold truncate">{c.user_name}</span>
                            <span className="tabular-nums shrink-0">@ {formatTimecode(c.timestamp_sec)}</span>
                          </div>
                          <p className="text-[11px] text-zinc-200 leading-snug break-words">{c.comment}</p>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {/* Live Signal Activity / dB Level Meter */}
            <div className="mt-1.5 flex items-center gap-2">
              <span className="text-[9px] font-mono uppercase tracking-wider text-zinc-500 w-7 shrink-0">
                SIG
              </span>
              <div className="flex-1 h-1.5 bg-zinc-900 rounded-full overflow-hidden border border-zinc-800/80">
                <div
                  className={`h-full rounded-full transition-[width] duration-100 ${style.meterFill}`}
                  style={{ width: `${liveMeterLevel}%` }}
                />
              </div>
              <span className="text-[9px] font-mono text-zinc-400 tabular-nums w-12 text-right shrink-0">
                {effectiveMute ? 'MUTE' : volumePercentToDb(stemVol)}
              </span>
            </div>
          </div>

          {/* Hardware Tactile Channel Controls Row: 40x40 S / M Pushbuttons, Fader, Feedback Toggle */}
          <div className="flex items-center gap-2">
            {/* Backlit Solo Switch (40x40px) */}
            <button
              type="button"
              onClick={() => onUpdateStem(stem.id, { solo: !stem.solo })}
              aria-pressed={Boolean(stem.solo)}
              title="Solo channel"
              className={`w-10 h-10 rounded-lg font-mono text-xs font-black border transition-all cursor-pointer shrink-0 flex items-center justify-center ${
                stem.solo
                  ? 'bg-amber-400 border-amber-300 text-black shadow-[0_0_12px_rgba(251,191,36,0.55)]'
                  : 'bg-[#141722] border-zinc-700/80 text-zinc-400 hover:text-amber-300 hover:border-amber-500/50'
              }`}
            >
              S
            </button>

            {/* Backlit Mute Switch (40x40px) */}
            <button
              type="button"
              onClick={() => onUpdateStem(stem.id, { muted: !stem.muted })}
              aria-pressed={Boolean(stem.muted)}
              title="Mute channel"
              className={`w-10 h-10 rounded-lg font-mono text-xs font-black border transition-all cursor-pointer shrink-0 flex items-center justify-center ${
                stem.muted
                  ? 'bg-rose-600 border-rose-400 text-white shadow-[0_0_12px_rgba(225,29,72,0.55)]'
                  : 'bg-[#141722] border-zinc-700/80 text-zinc-400 hover:text-rose-300 hover:border-rose-500/50'
              }`}
            >
              M
            </button>

            {/* Horizontal Channel Fader */}
            <div className="flex-1 min-w-0 h-10 bg-[#090a0f] border border-zinc-800 rounded-lg px-2.5 flex items-center gap-2">
              {effectiveMute ? (
                <VolumeX className="w-4 h-4 text-rose-400 shrink-0" />
              ) : (
                <Volume2 className={`w-4 h-4 shrink-0 ${style.badgeText}`} />
              )}
              <input
                type="range"
                min={0}
                max={100}
                value={stemVol}
                onChange={(e) => onUpdateStem(stem.id, { volume: Number(e.target.value) })}
                aria-label={`${stem.title} volume fader`}
                className={`w-full h-1.5 bg-zinc-800 rounded-lg appearance-none cursor-pointer ${style.faderAccent}`}
              />
              <span className="text-[10px] font-mono text-zinc-400 tabular-nums w-8 text-right shrink-0">
                {stemVol}%
              </span>
            </div>

            {/* Timestamp Notes Drawer Toggle (40px height) */}
            <button
              type="button"
              onClick={() => setShowComments((prev) => !prev)}
              aria-expanded={showComments}
              title="Timestamped mix notes"
              className={`h-10 px-2.5 rounded-lg border font-mono text-[11px] font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer shrink-0 ${
                showComments || (stem.comments?.length || 0) > 0
                  ? 'bg-violet-950/60 border-violet-500/50 text-violet-300'
                  : 'bg-[#141722] border-zinc-800 text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <MessageSquare className="w-4 h-4" />
              <span className="tabular-nums">{stem.comments?.length || 0}</span>
            </button>
          </div>

          {/* Expandable Timestamped Feedback Notes Drawer */}
          {showComments && (
            <div className="pt-2.5 border-t border-zinc-800/80 space-y-2.5">
              <div className="flex items-center justify-between text-[11px] font-mono text-zinc-400">
                <span className="font-bold text-zinc-200">Timestamped Mix Notes</span>
                <span className="tabular-nums text-emerald-400">
                  Playhead @ {formatTimecode(globalTime)}
                </span>
              </div>

              <div className="space-y-1.5 max-h-40 overflow-y-auto pr-0.5">
                {!stem.comments || stem.comments.length === 0 ? (
                  <p className="text-xs text-zinc-500 py-1">
                    No mix notes yet. Drop a timestamped note at {formatTimecode(globalTime)}.
                  </p>
                ) : (
                  stem.comments.map((c) => (
                    <div
                      key={c.id}
                      className="bg-[#090a0f] border border-zinc-800/80 rounded-lg px-2.5 py-2 flex items-start justify-between gap-2"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex items-center gap-2 font-mono text-[11px]">
                          <span className="font-bold text-zinc-200 truncate">{c.user_name}</span>
                          <button
                            type="button"
                            onClick={() => onSeek(c.timestamp_sec)}
                            className="text-amber-400 hover:text-amber-300 font-bold tabular-nums cursor-pointer shrink-0"
                          >
                            @ {formatTimecode(c.timestamp_sec)}
                          </button>
                        </div>
                        <p className="text-xs text-zinc-300 break-words">{c.comment}</p>
                      </div>
                    </div>
                  ))
                )}
              </div>

              <form onSubmit={handleCommentSubmit} className="flex items-center gap-2">
                <input
                  type="text"
                  placeholder={`Note at ${formatTimecode(globalTime)}...`}
                  value={newCommentText}
                  onChange={(e) => setNewCommentText(e.target.value)}
                  className="flex-1 min-w-0 h-10 bg-[#090a0f] border border-zinc-800 focus:border-emerald-500/60 rounded-lg px-3 text-xs text-white placeholder-zinc-500 outline-none"
                />
                <button
                  type="submit"
                  disabled={!newCommentText.trim()}
                  className="h-10 px-4 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-black font-mono text-xs font-bold uppercase tracking-wider transition-colors disabled:opacity-40 cursor-pointer shrink-0"
                >
                  Post
                </button>
              </form>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
