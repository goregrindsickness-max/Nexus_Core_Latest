import { StemCategory } from '../../types/studio';

export interface WaveformPeakResult {
  peaks: number[]; // Normalized 0.08 .. 1.0
  durationSec: number | null;
  source: 'decoded' | 'envelope';
}

const waveformCache = new Map<string, WaveformPeakResult>();
const inFlightDecodes = new Map<string, Promise<WaveformPeakResult>>();

let sharedAudioContext: AudioContext | null = null;

function getSharedAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!sharedAudioContext || sharedAudioContext.state === 'closed') {
    try {
      sharedAudioContext = new Ctor();
    } catch {
      return null;
    }
  }
  return sharedAudioContext;
}

/**
 * Generates a smooth, musical fallback envelope (intro -> verse -> chorus -> breakdown -> outro)
 * when CORS or a browser codec limitation prevents Web Audio API decoding.
 */
export function buildSmoothEnvelopeFallback(seedKey: string, barCount = 64): number[] {
  let hash = 2166136261;
  for (let i = 0; i < seedKey.length; i++) {
    hash ^= seedKey.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const phaseA = ((hash >>> 0) % 360) * (Math.PI / 180);
  const phaseB = (((hash >>> 8) & 0xff) / 255) * Math.PI * 2;
  const peaks: number[] = [];

  for (let i = 0; i < barCount; i++) {
    const t = i / Math.max(1, barCount - 1);
    // Natural fade-in & fade-out curve
    const edgeWindow = Math.sin(Math.pow(t, 0.72) * Math.PI);
    // Multi-harmonic smooth wave
    const macro = 0.52 + 0.24 * Math.sin(t * Math.PI * 3.2 + phaseA);
    const micro = 0.14 * Math.sin(t * Math.PI * 13 + phaseB) + 0.08 * Math.cos(t * Math.PI * 23 + phaseA);
    const raw = (macro + micro) * (0.35 + 0.65 * edgeWindow);
    peaks.push(Math.max(0.12, Math.min(0.96, Number(raw.toFixed(3)))));
  }
  return peaks;
}

/**
 * Decodes real audio peak amplitudes via Web Audio API `AudioContext.decodeAudioData`
 * and caches results by stem URL. Falls back smoothly if CORS or codec prevents decoding.
 */
export async function decodeWaveformPeaks(
  audioUrl: string,
  barCount = 64
): Promise<WaveformPeakResult> {
  const cleanUrl = String(audioUrl || '').trim();
  const cacheKey = `${cleanUrl}::${barCount}`;

  const cached = waveformCache.get(cacheKey);
  if (cached) return cached;

  if (!cleanUrl || !/^https?:\/\//i.test(cleanUrl)) {
    const fallback: WaveformPeakResult = {
      peaks: buildSmoothEnvelopeFallback(cleanUrl || 'empty', barCount),
      durationSec: null,
      source: 'envelope',
    };
    return fallback;
  }

  const existingPromise = inFlightDecodes.get(cacheKey);
  if (existingPromise) return existingPromise;

  const task = (async (): Promise<WaveformPeakResult> => {
    try {
      const ctx = getSharedAudioContext();
      if (!ctx || typeof fetch !== 'function') {
        throw new Error('AudioContext unavailable');
      }

      const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timeoutId = setTimeout(() => controller?.abort(), 12000);

      const response = await fetch(cleanUrl, {
        mode: 'cors',
        credentials: 'omit',
        signal: controller?.signal,
      }).finally(() => clearTimeout(timeoutId));

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }

      const contentLength = Number(response.headers.get('content-length') || 0);
      // Guard against decoding huge >35MB uncompressed buffers into JS memory on mobile WebViews
      if (contentLength > 35 * 1024 * 1024) {
        throw new Error('Buffer exceeds safe mobile decode threshold');
      }

      const arrayBuffer = await response.arrayBuffer();
      const audioBuffer = await ctx.decodeAudioData(arrayBuffer.slice(0));
      const channelData = audioBuffer.getChannelData(0);
      const totalSamples = channelData.length;
      const samplesPerBucket = Math.max(1, Math.floor(totalSamples / barCount));

      const rawPeaks: number[] = [];
      let maxPeak = 0.001;

      for (let b = 0; b < barCount; b++) {
        const start = b * samplesPerBucket;
        const end = Math.min(totalSamples, start + samplesPerBucket);
        // Sample stride keeps decoding fast on mobile CPUs while capturing real transients
        const stride = Math.max(1, Math.floor((end - start) / 128));
        let sumSq = 0;
        let peak = 0;
        let count = 0;
        for (let i = start; i < end; i += stride) {
          const sample = Math.abs(channelData[i]);
          if (sample > peak) peak = sample;
          sumSq += sample * sample;
          count++;
        }
        const rms = count > 0 ? Math.sqrt(sumSq / count) : 0;
        const combined = peak * 0.65 + rms * 0.35;
        if (combined > maxPeak) maxPeak = combined;
        rawPeaks.push(combined);
      }

      const normalized = rawPeaks.map((v) =>
        Math.max(0.1, Math.min(1, Number((v / maxPeak).toFixed(3))))
      );

      const result: WaveformPeakResult = {
        peaks: normalized,
        durationSec:
          Number.isFinite(audioBuffer.duration) && audioBuffer.duration > 0
            ? audioBuffer.duration
            : null,
        source: 'decoded',
      };
      waveformCache.set(cacheKey, result);
      return result;
    } catch {
      const fallback: WaveformPeakResult = {
        peaks: buildSmoothEnvelopeFallback(cleanUrl, barCount),
        durationSec: null,
        source: 'envelope',
      };
      waveformCache.set(cacheKey, fallback);
      return fallback;
    } finally {
      inFlightDecodes.delete(cacheKey);
    }
  })();

  inFlightDecodes.set(cacheKey, task);
  return task;
}

export function getCachedWaveformPeaks(audioUrl: string, barCount = 64): WaveformPeakResult | null {
  return waveformCache.get(`${String(audioUrl || '').trim()}::${barCount}`) || null;
}

export const STEM_CATEGORY_STYLES: Record<
  StemCategory,
  {
    label: string;
    shortLabel: string;
    spineBg: string;
    badgeText: string;
    badgeBorder: string;
    wavePlayed: string;
    meterFill: string;
    faderAccent: string;
  }
> = {
  drums: {
    label: 'Drums',
    shortLabel: 'DRM',
    spineBg: 'bg-amber-400',
    badgeText: 'text-amber-300',
    badgeBorder: 'border-amber-500/40 bg-amber-950/50',
    wavePlayed: 'bg-gradient-to-t from-amber-600 to-amber-300',
    meterFill: 'bg-amber-400',
    faderAccent: 'accent-amber-400',
  },
  guitars: {
    label: 'Guitars',
    shortLabel: 'GTR',
    spineBg: 'bg-violet-400',
    badgeText: 'text-violet-300',
    badgeBorder: 'border-violet-500/40 bg-violet-950/50',
    wavePlayed: 'bg-gradient-to-t from-violet-600 to-violet-300',
    meterFill: 'bg-violet-400',
    faderAccent: 'accent-violet-400',
  },
  bass: {
    label: 'Bass',
    shortLabel: 'BAS',
    spineBg: 'bg-cyan-400',
    badgeText: 'text-cyan-300',
    badgeBorder: 'border-cyan-500/40 bg-cyan-950/50',
    wavePlayed: 'bg-gradient-to-t from-cyan-600 to-cyan-300',
    meterFill: 'bg-cyan-400',
    faderAccent: 'accent-cyan-400',
  },
  vocals: {
    label: 'Vocals',
    shortLabel: 'VOX',
    spineBg: 'bg-rose-400',
    badgeText: 'text-rose-300',
    badgeBorder: 'border-rose-500/40 bg-rose-950/50',
    wavePlayed: 'bg-gradient-to-t from-rose-600 to-rose-300',
    meterFill: 'bg-rose-400',
    faderAccent: 'accent-rose-400',
  },
  synths: {
    label: 'Synths / FX',
    shortLabel: 'SYN',
    spineBg: 'bg-emerald-400',
    badgeText: 'text-emerald-300',
    badgeBorder: 'border-emerald-500/40 bg-emerald-950/50',
    wavePlayed: 'bg-gradient-to-t from-emerald-600 to-emerald-300',
    meterFill: 'bg-emerald-400',
    faderAccent: 'accent-emerald-400',
  },
  other: {
    label: 'Aux / Bus',
    shortLabel: 'AUX',
    spineBg: 'bg-zinc-400',
    badgeText: 'text-zinc-300',
    badgeBorder: 'border-zinc-600/50 bg-zinc-900/70',
    wavePlayed: 'bg-gradient-to-t from-zinc-500 to-zinc-200',
    meterFill: 'bg-zinc-300',
    faderAccent: 'accent-zinc-300',
  },
};

export function formatTimecode(sec: number, includeMs = false): string {
  const safe = Number.isFinite(sec) && sec > 0 ? sec : 0;
  const mins = Math.floor(safe / 60);
  const wholeSecs = Math.floor(safe % 60);
  const base = `${mins < 10 ? '0' : ''}${mins}:${wholeSecs < 10 ? '0' : ''}${wholeSecs}`;
  if (!includeMs) return base;
  const tenths = Math.floor((safe - Math.floor(safe)) * 100);
  return `${base}.${tenths < 10 ? '0' : ''}${tenths}`;
}

export function volumePercentToDb(volumePercent: number): string {
  if (volumePercent <= 0) return '-∞ dB';
  // 85% = 0.0 dB nominal unity, 100% = +1.4 dB
  const db = 20 * Math.log10(volumePercent / 85);
  return `${db >= 0 ? '+' : ''}${db.toFixed(1)} dB`;
}
