import React, { useState, useEffect } from 'react';
import {
  X,
  Upload,
  Music,
  FileAudio,
  AlertCircle,
  Loader2,
  Link2,
} from 'lucide-react';
import { StemCategory } from '../../types/studio';
import { inferStemCategory } from '../../hooks/useSongProjects';
import {
  validateAudioFileFormat,
  MAX_AUDIO_UPLOAD_SIZE_BYTES,
} from '../../lib/uploadGuard';
import { STEM_CATEGORY_STYLES } from './waveformDecoder';

interface StemUploadModalProps {
  isOpen: boolean;
  onClose: () => void;
  onUpload: (data: {
    title: string;
    track_role?: string;
    instrument_category?: StemCategory;
    file: File | string;
    notes?: string;
    onProgress?: (pct: number) => void;
  }) => Promise<void> | void;
  targetStemId?: string | null;
  targetStemTitle?: string;
}

const CATEGORIES: StemCategory[] = ['drums', 'guitars', 'bass', 'vocals', 'synths', 'other'];
const MAX_MB = Math.round(MAX_AUDIO_UPLOAD_SIZE_BYTES / (1024 * 1024));

export const StemUploadModal: React.FC<StemUploadModalProps> = ({
  isOpen,
  onClose,
  onUpload,
  targetStemId,
  targetStemTitle,
}) => {
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<StemCategory>('other');
  const [categoryManuallySet, setCategoryManuallySet] = useState(false);
  const [notes, setNotes] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [fileUrlInput, setFileUrlInput] = useState('');
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setErrorMsg(null);
    setUploadProgress(0);
    setCategoryManuallySet(false);
  }, [isOpen, targetStemId]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !uploading) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, uploading, onClose]);

  if (!isOpen) return null;

  const handleTitleChange = (val: string) => {
    setTitle(val);
    if (!categoryManuallySet) {
      setCategory(inferStemCategory(val));
    }
  };

  const handleFileChange = (file: File | null) => {
    setErrorMsg(null);
    if (!file) {
      setSelectedFile(null);
      return;
    }
    const validation = validateAudioFileFormat(file);
    if (!validation.ok) {
      setSelectedFile(null);
      setErrorMsg(validation.errorMessage || 'Unsupported audio file format.');
      return;
    }
    if (file.size > MAX_AUDIO_UPLOAD_SIZE_BYTES) {
      setSelectedFile(null);
      setErrorMsg(
        `File is ${(file.size / 1024 / 1024).toFixed(1)} MB — exceeds the ${MAX_MB} MB Audio Vault limit.`
      );
      return;
    }
    setSelectedFile(file);
    setFileUrlInput('');
    if (!targetStemId && !title.trim()) {
      const cleanedName = file.name.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' ').trim();
      setTitle(cleanedName);
      if (!categoryManuallySet) {
        setCategory(inferStemCategory(cleanedName));
      }
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (uploading) return;
    setErrorMsg(null);

    if (!targetStemId && !title.trim()) {
      setErrorMsg('Enter a stem track title.');
      return;
    }

    if (!selectedFile && !fileUrlInput.trim()) {
      setErrorMsg('Select an audio stem file or paste an HTTPS audio URL.');
      return;
    }

    if (!selectedFile && fileUrlInput.trim()) {
      const trimmedUrl = fileUrlInput.trim();
      if (!/^https:\/\//i.test(trimmedUrl)) {
        setErrorMsg('External audio links must start with https://');
        return;
      }
    }

    if (selectedFile) {
      const validation = validateAudioFileFormat(selectedFile);
      if (!validation.ok) {
        setErrorMsg(validation.errorMessage || 'Unsupported audio file.');
        return;
      }
      if (selectedFile.size > MAX_AUDIO_UPLOAD_SIZE_BYTES) {
        setErrorMsg(`Audio file exceeds the ${MAX_MB} MB Audio Vault ceiling.`);
        return;
      }
    }

    setUploading(true);
    setUploadProgress(5);
    try {
      await onUpload({
        title: title.trim() || targetStemTitle || 'Audio Stem',
        instrument_category: category,
        track_role: STEM_CATEGORY_STYLES[category]?.label || 'Stem',
        file: selectedFile || fileUrlInput.trim(),
        notes: notes.trim(),
        onProgress: (pct) => setUploadProgress(Math.min(100, Math.max(0, Math.round(pct)))),
      });
      setTitle('');
      setNotes('');
      setSelectedFile(null);
      setFileUrlInput('');
      setCategory('other');
      setCategoryManuallySet(false);
      setUploadProgress(0);
      onClose();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Stem upload failed. Verify your connection and retry.');
      setUploadProgress(0);
    } finally {
      setUploading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[200] bg-black/85 backdrop-blur-md flex items-center justify-center p-4"
      onClick={() => {
        if (!uploading) onClose();
      }}
    >
      <div
        className="w-full max-w-lg bg-[#090a0f] border border-zinc-800 rounded-xl shadow-2xl relative overflow-hidden text-zinc-100 max-h-[92vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="h-0.5 bg-gradient-to-r from-emerald-500 via-violet-500 to-cyan-500" />

        <div className="p-5 sm:p-6">
          <div className="flex items-center justify-between pb-4 border-b border-zinc-800/80 mb-5">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-lg bg-[#0d1017] border border-emerald-500/30 flex items-center justify-center text-emerald-400 shrink-0">
                <Upload className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h3 className="text-sm font-black uppercase tracking-wider text-white font-mono truncate">
                  {targetStemId ? `New Take • ${targetStemTitle}` : 'Upload Stem Track'}
                </h3>
                <p className="text-[11px] text-zinc-400">
                  WAV, FLAC, MP3, M4A, AAC, OGG up to {MAX_MB} MB
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              disabled={uploading}
              aria-label="Close stem upload modal"
              className="w-9 h-9 rounded-lg bg-[#0d1017] hover:bg-zinc-900 text-zinc-400 hover:text-white border border-zinc-800 flex items-center justify-center transition-colors cursor-pointer shrink-0 disabled:opacity-50"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {errorMsg && (
            <div className="mb-4 px-3 py-2.5 rounded-lg bg-rose-950/40 border border-rose-500/40 text-rose-300 text-xs flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 text-rose-400 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {!targetStemId && (
              <>
                <div>
                  <label className="flex items-center justify-between text-[11px] font-mono font-bold uppercase tracking-wider text-zinc-300 mb-1.5">
                    <span>Stem Channel Name</span>
                    <span className="text-[9px] text-emerald-400">REQUIRED</span>
                  </label>
                  <div className="relative">
                    <Music className="w-4 h-4 text-zinc-500 absolute left-3 top-3" />
                    <input
                      type="text"
                      required
                      disabled={uploading}
                      placeholder="e.g. Rhythm Guitars L/R, Overhead Drums, Lead Vox"
                      value={title}
                      onChange={(e) => handleTitleChange(e.target.value)}
                      className="w-full bg-[#0d1017] border border-zinc-800 focus:border-emerald-500 rounded-lg pl-9 pr-3.5 py-2.5 text-xs text-white placeholder-zinc-600 outline-none font-mono disabled:opacity-50"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-mono font-bold uppercase tracking-wider text-zinc-300 mb-1.5">
                    Instrument Bus Color
                  </label>
                  <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5">
                    {CATEGORIES.map((cat) => {
                      const style = STEM_CATEGORY_STYLES[cat];
                      const active = category === cat;
                      return (
                        <button
                          key={cat}
                          type="button"
                          disabled={uploading}
                          onClick={() => {
                            setCategory(cat);
                            setCategoryManuallySet(true);
                          }}
                          className={`h-9 rounded-lg border text-[10px] font-mono font-bold uppercase tracking-wider transition-all flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 ${
                            active
                              ? `${style.badgeBorder} ${style.badgeText} bg-zinc-900`
                              : 'bg-[#0d1017] border-zinc-800 text-zinc-500 hover:text-zinc-300'
                          }`}
                        >
                          <span className={`w-2 h-2 rounded-full ${style.spineBg}`} />
                          <span>{style.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </>
            )}

            {/* File Input */}
            <div>
              <label className="block text-[11px] font-mono font-bold uppercase tracking-wider text-zinc-300 mb-1.5">
                Audio File (Audio Vault Storage)
              </label>
              <div
                className={`border border-dashed rounded-xl p-5 bg-[#0d1017] text-center transition-colors ${
                  selectedFile
                    ? 'border-emerald-500/60 bg-emerald-950/10'
                    : 'border-zinc-700 hover:border-emerald-500/50'
                }`}
              >
                <input
                  type="file"
                  accept=".wav,.flac,.mp3,.m4a,.aac,.ogg,audio/wav,audio/x-wav,audio/flac,audio/mpeg,audio/mp4,audio/aac,audio/ogg"
                  id="stem-file-upload"
                  disabled={uploading}
                  className="sr-only"
                  onChange={(e) => {
                    handleFileChange(e.target.files?.[0] || null);
                  }}
                />
                <label htmlFor="stem-file-upload" className="cursor-pointer block">
                  <FileAudio
                    className={`w-8 h-8 mx-auto mb-2 ${
                      selectedFile ? 'text-emerald-400' : 'text-zinc-500'
                    }`}
                  />
                  {selectedFile ? (
                    <div className="space-y-1">
                      <span className="text-xs font-mono font-bold text-emerald-300 block truncate px-2">
                        {selectedFile.name}
                      </span>
                      <span className="text-[10px] font-mono text-zinc-400 block tabular-nums">
                        {(selectedFile.size / 1024 / 1024).toFixed(2)} MB • Tap to replace
                      </span>
                    </div>
                  ) : (
                    <>
                      <span className="text-xs font-mono font-bold text-zinc-200 block mb-1">
                        Tap to choose stem audio file
                      </span>
                      <span className="text-[10px] font-mono text-zinc-500 block">
                        WAV / FLAC / MP3 / M4A / AAC / OGG • Max {MAX_MB} MB
                      </span>
                    </>
                  )}
                </label>
              </div>
            </div>

            {/* External HTTPS URL Option */}
            <div>
              <label className="flex items-center gap-1.5 text-[10px] font-mono font-bold uppercase tracking-wider text-zinc-500 mb-1">
                <Link2 className="w-3 h-3" />
                <span>Or External HTTPS Audio URL</span>
              </label>
              <input
                type="url"
                disabled={uploading}
                placeholder="https://cdn.example.com/stem.wav"
                value={fileUrlInput}
                onChange={(e) => {
                  setFileUrlInput(e.target.value);
                  if (e.target.value.trim()) setSelectedFile(null);
                  setErrorMsg(null);
                }}
                className="w-full bg-[#0d1017] border border-zinc-800 focus:border-violet-500 rounded-lg px-3 py-2 text-xs text-white placeholder-zinc-600 outline-none font-mono disabled:opacity-50"
              />
            </div>

            {/* Version / Mix Notes */}
            <div>
              <label className="block text-[11px] font-mono font-bold uppercase tracking-wider text-zinc-300 mb-1.5">
                Take / Mix Notes
              </label>
              <textarea
                rows={2}
                disabled={uploading}
                placeholder="e.g. HPF @ 85Hz, re-amped 5150 rhythm take 3..."
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="w-full bg-[#0d1017] border border-zinc-800 focus:border-emerald-500 rounded-lg p-3 text-xs text-white placeholder-zinc-600 outline-none resize-none disabled:opacity-50"
              />
            </div>

            {/* Real Upload Progress Bar */}
            {uploading && (
              <div className="space-y-1.5 pt-1">
                <div className="flex items-center justify-between text-[10px] font-mono">
                  <span className="text-emerald-400 uppercase tracking-wider flex items-center gap-1.5">
                    <Loader2 className="w-3 h-3 animate-spin" />
                    Uploading to Audio Vault...
                  </span>
                  <span className="text-zinc-300 tabular-nums">{uploadProgress}%</span>
                </div>
                <div className="h-1.5 w-full rounded-full bg-zinc-900 border border-zinc-800 overflow-hidden">
                  <div
                    className="h-full bg-emerald-500 transition-all duration-150"
                    style={{ width: `${Math.max(8, uploadProgress)}%` }}
                  />
                </div>
              </div>
            )}

            <div className="pt-3 border-t border-zinc-800/80 flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={onClose}
                disabled={uploading}
                className="px-4 h-10 rounded-lg bg-[#0d1017] hover:bg-zinc-900 text-zinc-300 border border-zinc-800 text-[11px] font-mono font-bold uppercase tracking-wider transition-colors cursor-pointer disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={uploading || (!selectedFile && !fileUrlInput.trim())}
                className="px-5 h-10 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-[#090a0f] text-[11px] font-mono font-black uppercase tracking-wider transition-colors flex items-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
              >
                {uploading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Uploading...</span>
                  </>
                ) : (
                  <>
                    <Upload className="w-4 h-4" />
                    <span>{targetStemId ? 'Upload Take' : 'Upload Stem'}</span>
                  </>
                )}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
};
