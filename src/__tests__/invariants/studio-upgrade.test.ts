import { describe, it, expect } from 'vitest';
import {
  MAX_UPLOAD_SIZE_BYTES,
  MAX_AUDIO_UPLOAD_SIZE_BYTES,
  validateAudioFileFormat,
  guardAndPrepareUpload,
  guardAndPrepareAudioUpload,
} from '../../lib/uploadGuard';
import {
  inferStemCategory,
  resolveStudioActor,
  canManageStudioEntity,
} from '../../hooks/useSongProjects';
import {
  buildSmoothEnvelopeFallback,
  formatTimecode,
  volumePercentToDb,
} from '../../components/studio/waveformDecoder';

function makeFakeFile(name: string, type: string, sizeBytes: number): File {
  const file = new File(['x'], name, { type });
  Object.defineProperty(file, 'size', { value: sizeBytes });
  return file;
}

describe('Studio Audio Vault Upload Guardrails & Scoping', () => {
  it('preserves 5 MB default upload cap while providing 50 MB Audio Vault cap', () => {
    expect(MAX_UPLOAD_SIZE_BYTES).toBe(5 * 1024 * 1024);
    expect(MAX_AUDIO_UPLOAD_SIZE_BYTES).toBe(50 * 1024 * 1024);
  });

  it('validates supported audio formats (WAV, FLAC, MP3, M4A, AAC, OGG) and rejects non-audio files', () => {
    expect(validateAudioFileFormat(makeFakeFile('drums.wav', 'audio/wav', 1024)).ok).toBe(true);
    expect(validateAudioFileFormat(makeFakeFile('master.flac', 'audio/flac', 1024)).ok).toBe(true);
    expect(validateAudioFileFormat(makeFakeFile('mix.mp3', 'audio/mpeg', 1024)).ok).toBe(true);
    expect(validateAudioFileFormat(makeFakeFile('vox.m4a', 'audio/mp4', 1024)).ok).toBe(true);
    expect(validateAudioFileFormat(makeFakeFile('script.exe', 'application/octet-stream', 1024)).ok).toBe(false);
    expect(validateAudioFileFormat(makeFakeFile('poster.png', 'image/png', 1024)).ok).toBe(false);
  });

  it('allows a 24 MB WAV stem into audio-vault and rejects a 55 MB WAV stem', async () => {
    const validStem = makeFakeFile('rhythm-guitars.wav', 'audio/wav', 24 * 1024 * 1024);
    const prepared = await guardAndPrepareAudioUpload(validStem, {
      bucketName: 'audio-vault',
      emitToast: false,
    });
    expect(prepared.ok).toBe(true);
    expect(prepared.payload).toBe(validStem);
    expect(prepared.byteSize).toBe(24 * 1024 * 1024);

    const viaGeneric = await guardAndPrepareUpload(validStem, {
      bucketName: 'audio-vault',
      emitToast: false,
    });
    expect(viaGeneric.ok).toBe(true);
    expect(viaGeneric.payload).toBe(validStem);

    const oversizedStem = makeFakeFile('uncompressed-hour.wav', 'audio/wav', 55 * 1024 * 1024);
    const rejected = await guardAndPrepareAudioUpload(oversizedStem, {
      bucketName: 'audio-vault',
      emitToast: false,
    });
    expect(rejected.ok).toBe(false);
    expect(rejected.errorMessage).toBeTruthy();
  });

  it('infers DAW instrument categories accurately from stem titles and roles', () => {
    expect(inferStemCategory('Session Overhead Drums')).toBe('drums');
    expect(inferStemCategory('Rhythm Guitar L')).toBe('guitars');
    expect(inferStemCategory('Sub Bass DI')).toBe('bass');
    expect(inferStemCategory('Lead Growl Vox')).toBe('vocals');
    expect(inferStemCategory('Ambient Intro Synth')).toBe('synths');
    expect(inferStemCategory('Reference Track')).toBe('other');
  });

  it('resolves real member identity and enforces band ownership / manager clearance', () => {
    const actor = resolveStudioActor({
      id: 'user-123',
      full_name: 'Elena Vance',
      avatar_url: 'https://example.com/elena.png',
    });
    expect(actor).toEqual({
      id: 'user-123',
      name: 'Elena Vance',
      avatar: 'https://example.com/elena.png',
    });

    const fallbackActor = resolveStudioActor({});
    expect(fallbackActor.name).not.toBe('You');
    expect(fallbackActor.name).toBe('Band Member');

    expect(
      canManageStudioEntity({
        entityCreatedBy: 'user-123',
        userProfile: { id: 'user-123' },
        activeBand: { owner_id: 'other-owner' },
        activeClearanceLevel: 1,
      })
    ).toBe(true);

    expect(
      canManageStudioEntity({
        entityCreatedBy: 'user-456',
        userProfile: { id: 'band-owner' },
        activeBand: { owner_id: 'band-owner' },
        activeClearanceLevel: 1,
      })
    ).toBe(true);

    expect(
      canManageStudioEntity({
        entityCreatedBy: 'user-456',
        userProfile: { id: 'guest-789' },
        activeBand: { owner_id: 'band-owner' },
        activeClearanceLevel: 1,
      })
    ).toBe(false);
  });

  it('formats DAW timecode, dB readouts, and deterministic smooth fallback waveforms', () => {
    expect(formatTimecode(0)).toBe('00:00');
    expect(formatTimecode(0, true)).toBe('00:00.00');
    expect(formatTimecode(65.42, true)).toBe('01:05.42');
    expect(volumePercentToDb(0)).toBe('-∞ dB');
    expect(volumePercentToDb(85)).toBe('+0.0 dB');
    expect(volumePercentToDb(100)).toBe('+1.4 dB');
    expect(volumePercentToDb(50)).toContain('-4.');

    const peaksA = buildSmoothEnvelopeFallback('stem-1', 48);
    const peaksB = buildSmoothEnvelopeFallback('stem-1', 48);
    expect(peaksA).toHaveLength(48);
    expect(peaksA).toEqual(peaksB);
    expect(Math.min(...peaksA)).toBeGreaterThanOrEqual(0.08);
    expect(Math.max(...peaksA)).toBeLessThanOrEqual(1);
  });
});
