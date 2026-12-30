/**
 * Client-Side Audio Transcoder & Compression Utility
 * Encodes heavy uncompressed 24-bit WAV / FLAC files (up to ~150 MB locally) into
 * streaming-ready 192-256 kbps stereo MP3 masters directly in the browser via
 * @breezystack/lamejs before enforcing the 50 MB cloud upload limit.
 */

import { Mp3Encoder } from '@breezystack/lamejs';
import { MAX_AUDIO_UPLOAD_SIZE_BYTES } from '../lib/uploadGuard';

export interface TranscodeResult {
  file: File;
  originalSizeMB: number;
  transcodedSizeMB: number;
  reductionPercent: number;
  format: string;
  bitrateKbps?: number;
  compressed: boolean;
  error?: string;
}

const ALREADY_COMPRESSED_EXT_RE = /\.(mp3|m4a|aac|ogg|opus)$/i;

function float32ToInt16(channel: Float32Array): Int16Array {
  const out = new Int16Array(channel.length);
  for (let i = 0; i < channel.length; i++) {
    const clamped = Math.max(-1, Math.min(1, channel[i]));
    out[i] = clamped < 0 ? Math.round(clamped * 0x8000) : Math.round(clamped * 0x7fff);
  }
  return out;
}

/**
 * Pure PCM -> MP3 encoder (stereo or mono) using @breezystack/lamejs.
 * Exported directly for deterministic unit testing in Node/Vitest and browser use.
 */
export function encodePcmChannelsToMp3(
  channels: Float32Array[],
  sampleRate: number,
  bitrateKbps: 192 | 256 = 256,
  onChunkProgress?: (pct: number) => void
): Uint8Array[] {
  const numChannels = channels.length >= 2 ? 2 : 1;
  const validRate =
    sampleRate === 48000 || sampleRate === 44100 || sampleRate === 32000 || sampleRate === 22050
      ? sampleRate
      : 44100;

  const encoder = new Mp3Encoder(numChannels, validRate, bitrateKbps);
  const leftPcm = float32ToInt16(channels[0]);
  const rightPcm = numChannels === 2 ? float32ToInt16(channels[1]) : undefined;

  const blockSize = 1152;
  const mp3Chunks: Uint8Array[] = [];
  const totalSamples = leftPcm.length;
  let lastReportedPct = -1;

  for (let i = 0; i < totalSamples; i += blockSize) {
    const leftSlice = leftPcm.subarray(i, i + blockSize);
    const encoded: Uint8Array =
      numChannels === 2 && rightPcm
        ? encoder.encodeBuffer(leftSlice, rightPcm.subarray(i, i + blockSize))
        : encoder.encodeBuffer(leftSlice);

    if (encoded && encoded.length > 0) {
      mp3Chunks.push(new Uint8Array(encoded));
    }

    if (onChunkProgress && totalSamples > 0) {
      const pct = Math.min(98, Math.round((i / totalSamples) * 100));
      if (pct >= lastReportedPct + 5) {
        lastReportedPct = pct;
        onChunkProgress(pct);
      }
    }
  }

  const flushed: Uint8Array = encoder.flush();
  if (flushed && flushed.length > 0) {
    mp3Chunks.push(new Uint8Array(flushed));
  }

  onChunkProgress?.(100);
  return mp3Chunks;
}

async function resampleIfNeeded(audioBuffer: AudioBuffer): Promise<AudioBuffer> {
  const sr = audioBuffer.sampleRate;
  if (sr === 44100 || sr === 48000) return audioBuffer;
  const targetRate = 44100;
  const OfflineCtx =
    (typeof window !== 'undefined' &&
      ((window as any).OfflineAudioContext || (window as any).webkitOfflineAudioContext)) ||
    null;
  if (!OfflineCtx) return audioBuffer;

  const numChannels = Math.min(2, Math.max(1, audioBuffer.numberOfChannels));
  const targetLength = Math.max(1, Math.ceil(audioBuffer.duration * targetRate));
  const offline = new OfflineCtx(numChannels, targetLength, targetRate);
  const src = offline.createBufferSource();
  src.buffer = audioBuffer;
  src.connect(offline.destination);
  src.start(0);
  return await offline.startRendering();
}

/**
 * Compresses uncompressed WAV / FLAC / AIFF audio files (up to ~150 MB locally) into
 * 256 kbps (or 192 kbps for long tracks) stereo MP3 directly inside the browser.
 * Enforces the 50 MB upload size limit AFTER compression.
 */
export async function transcodeAudioFileInBrowser(
  file: File,
  targetFormat: 'COMPRESSED_STUDIO' | 'LOSSLESS_PCM' = 'COMPRESSED_STUDIO',
  onProgress?: (stage: string, percent: number) => void
): Promise<TranscodeResult> {
  const originalSizeMB = file.size / (1024 * 1024);
  const isAlreadyCompressed =
    ALREADY_COMPRESSED_EXT_RE.test(file.name) ||
    /audio\/(mpeg|mp3|mp4|aac|ogg|opus)/i.test(file.type || '');

  // Keep already-compressed MP3/M4A/AAC/OGG files that fit under 50 MB untouched
  if (isAlreadyCompressed && file.size <= MAX_AUDIO_UPLOAD_SIZE_BYTES) {
    const ext = (file.name.split('.').pop() || 'MP3').toUpperCase();
    return {
      file,
      originalSizeMB: parseFloat(originalSizeMB.toFixed(2)),
      transcodedSizeMB: parseFloat(originalSizeMB.toFixed(2)),
      reductionPercent: 0,
      format: ext === 'MP3' ? 'MP3 Master' : `${ext} Master`,
      compressed: false,
    };
  }

  // Allow explicit raw passthrough ONLY if the file already fits within 50 MB
  if (targetFormat === 'LOSSLESS_PCM' && file.size <= MAX_AUDIO_UPLOAD_SIZE_BYTES) {
    return {
      file,
      originalSizeMB: parseFloat(originalSizeMB.toFixed(2)),
      transcodedSizeMB: parseFloat(originalSizeMB.toFixed(2)),
      reductionPercent: 0,
      format: 'Original Lossless Master',
      compressed: false,
    };
  }

  const AudioCtx =
    typeof window !== 'undefined'
      ? window.AudioContext || (window as any).webkitAudioContext
      : null;

  if (!AudioCtx) {
    const error =
      file.size > MAX_AUDIO_UPLOAD_SIZE_BYTES
        ? `File is ${originalSizeMB.toFixed(1)} MB and Web Audio compression is unavailable in this runtime.`
        : undefined;
    return {
      file,
      originalSizeMB: parseFloat(originalSizeMB.toFixed(2)),
      transcodedSizeMB: parseFloat(originalSizeMB.toFixed(2)),
      reductionPercent: 0,
      format: 'Original Audio Master',
      compressed: false,
      error,
    };
  }

  let audioContext: AudioContext | null = null;
  try {
    onProgress?.('Decoding master audio channels...', 12);
    const arrayBuffer = await file.arrayBuffer();
    audioContext = new AudioCtx();
    const decoded = await audioContext.decodeAudioData(arrayBuffer.slice(0));

    onProgress?.('Preparing 44.1/48 kHz stereo PCM buffer...', 30);
    const preparedBuffer = await resampleIfNeeded(decoded);

    const channels: Float32Array[] = [];
    const chanCount = Math.min(2, Math.max(1, preparedBuffer.numberOfChannels));
    for (let c = 0; c < chanCount; c++) {
      channels.push(preparedBuffer.getChannelData(c));
    }

    // Use 256 kbps for standard masters; drop to 192 kbps for very long tracks (>20 min) to guarantee <50 MB
    const targetKbps: 192 | 256 = preparedBuffer.duration > 20 * 60 ? 192 : 256;
    onProgress?.(`Encoding ${targetKbps}kbps stereo MP3 master...`, 40);

    const mp3Chunks = encodePcmChannelsToMp3(
      channels,
      preparedBuffer.sampleRate,
      targetKbps,
      (encodePct) => {
        const mapped = 40 + Math.round((encodePct / 100) * 58);
        onProgress?.(`Encoding ${targetKbps}kbps MP3 (${encodePct}%)...`, mapped);
      }
    );

    const blobParts: BlobPart[] = mp3Chunks.map(
      (chunk) => chunk.buffer.slice(chunk.byteOffset, chunk.byteOffset + chunk.byteLength) as ArrayBuffer
    );
    const mp3Blob = new Blob(blobParts, { type: 'audio/mpeg' });
    const transcodedSizeMB = mp3Blob.size / (1024 * 1024);

    const baseName = file.name.replace(/\.[^/.]+$/, '') || file.name;
    const mp3File = new File([mp3Blob], `${baseName}.mp3`, {
      type: 'audio/mpeg',
      lastModified: Date.now(),
    });

    const reductionPercent =
      originalSizeMB > 0
        ? Math.max(0, Math.round(((originalSizeMB - transcodedSizeMB) / originalSizeMB) * 100))
        : 0;

    if (mp3File.size > MAX_AUDIO_UPLOAD_SIZE_BYTES) {
      const overErr = `Compressed MP3 is still ${transcodedSizeMB.toFixed(1)} MB (exceeds 50 MB upload limit).`;
      return {
        file: mp3File,
        originalSizeMB: parseFloat(originalSizeMB.toFixed(2)),
        transcodedSizeMB: parseFloat(transcodedSizeMB.toFixed(2)),
        reductionPercent,
        format: `${targetKbps}kbps MP3`,
        bitrateKbps: targetKbps,
        compressed: true,
        error: overErr,
      };
    }

    onProgress?.(`MP3 master ready (${reductionPercent}% smaller)`, 100);

    return {
      file: mp3File,
      originalSizeMB: parseFloat(originalSizeMB.toFixed(2)),
      transcodedSizeMB: parseFloat(transcodedSizeMB.toFixed(2)),
      reductionPercent,
      format: `${targetKbps}kbps MP3 Master`,
      bitrateKbps: targetKbps,
      compressed: true,
    };
  } catch (err: any) {
    console.warn('[audioTranscoder] Browser MP3 transcode error:', err);
    const overLimit = file.size > MAX_AUDIO_UPLOAD_SIZE_BYTES;
    return {
      file,
      originalSizeMB: parseFloat(originalSizeMB.toFixed(2)),
      transcodedSizeMB: parseFloat(originalSizeMB.toFixed(2)),
      reductionPercent: 0,
      format: 'Original Audio Master',
      compressed: false,
      error: overLimit
        ? `Could not compress ${originalSizeMB.toFixed(1)} MB file (${err?.message || 'decode error'}) and raw file exceeds 50 MB limit.`
        : undefined,
    };
  } finally {
    if (audioContext) {
      try {
        await audioContext.close();
      } catch {
        // ignore close errors
      }
    }
  }
}
