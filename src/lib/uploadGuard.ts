/**
 * Client-side Image Compression & Upload Size Guard
 *
 * - Runs images through an HTML5 <canvas> downscaler/compressor before any
 *   Supabase Storage upload:
 *   - Avatars & logos: max 512px width/height
 *   - Flyers, Photo Pit, marketplace & general photos: max 1600px width/height
 *   - Encoded as image/webp (with image/jpeg fallback) at 0.82 quality
 * - Hard-rejects any non-image or compressed file exceeding 5 MB (5 * 1024 * 1024 bytes)
 *   and emits a user-facing error toast.
 */

export const MAX_UPLOAD_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB
export const MAX_CLIP_VIDEO_SIZE_BYTES = 50 * 1024 * 1024; // 50 MB for video clips
export const MAX_AUDIO_UPLOAD_SIZE_BYTES = 50 * 1024 * 1024; // 50 MB cloud upload limit for audio-vault masters & stems
export const MAX_LOCAL_RAW_AUDIO_SIZE_BYTES = 150 * 1024 * 1024; // 150 MB local selection limit before browser MP3 compression
export const SUPPORTED_AUDIO_EXTENSIONS = ['wav', 'flac', 'mp3', 'm4a', 'aac', 'ogg'] as const;
export const AVATAR_LOGO_MAX_DIMENSION = 512;
export const CHAT_IMAGE_MAX_DIMENSION = 1200;
export const GENERAL_IMAGE_MAX_DIMENSION = 1600;
export const IMAGE_COMPRESSION_QUALITY = 0.82;

export class UploadSizeLimitError extends Error {
  public readonly code = 'UPLOAD_SIZE_LIMIT_EXCEEDED';
  public readonly byteSize: number;
  public readonly maxBytes: number;

  constructor(message: string, byteSize: number, maxBytes: number = MAX_UPLOAD_SIZE_BYTES) {
    super(message);
    this.name = 'UploadSizeLimitError';
    this.byteSize = byteSize;
    this.maxBytes = maxBytes;
  }
}

export function isUploadSizeLimitError(err: unknown): err is UploadSizeLimitError {
  return Boolean(
    err &&
      typeof err === 'object' &&
      ((err as any).code === 'UPLOAD_SIZE_LIMIT_EXCEEDED' ||
        (err as any).name === 'UploadSizeLimitError')
  );
}

export function emitUploadErrorToast(message: string): void {
  console.error('[UploadGuard]', message);
  if (typeof window === 'undefined') return;
  try {
    const EventCtor =
      typeof CustomEvent === 'function'
        ? CustomEvent
        : (window as any).CustomEvent;
    if (typeof EventCtor === 'function' && typeof window.dispatchEvent === 'function') {
      window.dispatchEvent(
        new EventCtor('nexus_core_toast', {
          detail: {
            message,
            type: 'error',
          },
        })
      );
    }
  } catch {
    // Ignore event dispatch failures in restricted environments
  }
}

export function resolveImageMaxDimension(bucketName?: string, pathOrToken?: string): number {
  const combined = `${bucketName || ''} ${pathOrToken || ''}`.toLowerCase();
  if (
    bucketName?.toLowerCase().trim() === 'avatars' ||
    /(?:^|[/_-])(avatar|logo|band[-_]?logo|profile[-_]?avatar|creative[-_]?avatar|label[-_]?avatar|promoter[-_]?logo)(?:$|[/_.-])/i.test(
      combined
    )
  ) {
    return AVATAR_LOGO_MAX_DIMENSION;
  }
  if (
    /(?:^|[/_-])(chat|dm|chat[-_]?attachment|message[-_]?attachment)(?:$|[/_.-])/i.test(
      combined
    )
  ) {
    return CHAT_IMAGE_MAX_DIMENSION;
  }
  return GENERAL_IMAGE_MAX_DIMENSION;
}

export function getPayloadByteSize(payload: any): number {
  if (!payload) return 0;

  if (typeof Blob !== 'undefined' && payload instanceof Blob) {
    return payload.size;
  }

  if (typeof payload === 'object') {
    if (typeof payload.size === 'number' && Number.isFinite(payload.size)) {
      return payload.size;
    }
    if (typeof payload.byteLength === 'number' && Number.isFinite(payload.byteLength)) {
      return payload.byteLength;
    }
  }

  if (typeof payload === 'string') {
    if (payload.startsWith('data:')) {
      const commaIdx = payload.indexOf(',');
      if (commaIdx !== -1) {
        const meta = payload.slice(0, commaIdx);
        const body = payload.slice(commaIdx + 1);
        if (meta.includes(';base64')) {
          const clean = body.replace(/\s+/g, '');
          const padding = clean.endsWith('==') ? 2 : clean.endsWith('=') ? 1 : 0;
          return Math.max(0, Math.floor((clean.length * 3) / 4) - padding);
        }
        try {
          return decodeURIComponent(body).length;
        } catch {
          return body.length;
        }
      }
    }
    if (typeof TextEncoder !== 'undefined') {
      return new TextEncoder().encode(payload).length;
    }
    return payload.length;
  }

  return 0;
}

export function dataUriToBlob(dataUri: string): Blob {
  const parts = dataUri.split(',');
  const header = parts[0] || '';
  const mimeMatch = header.match(/data:([^;]+)/i);
  const contentType = mimeMatch ? mimeMatch[1] : 'image/jpeg';

  if (!header.includes(';base64')) {
    const rawText = decodeURIComponent(parts[1] || '');
    return new Blob([rawText], { type: contentType });
  }

  const cleanedData = (parts[1] || '')
    .replace(/[\s\r\n]+/g, '')
    .replace(/-/g, '+')
    .replace(/_/g, '/');
  const binary =
    typeof window !== 'undefined' && typeof window.atob === 'function'
      ? window.atob(cleanedData)
      : atob(cleanedData);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: contentType });
}

export function isImagePayload(payload: any, pathOrToken?: string): boolean {
  if (!payload) return false;

  if (typeof payload === 'string') {
    if (payload.startsWith('data:image/')) return true;
    return false;
  }

  if (typeof payload === 'object') {
    const mime = typeof payload.type === 'string' ? payload.type.toLowerCase().trim() : '';
    if (mime.startsWith('image/')) return true;
    if (mime.startsWith('video/') || mime.startsWith('audio/') || mime === 'application/json') {
      return false;
    }

    const nameHint =
      (typeof payload.name === 'string' ? payload.name : '') || pathOrToken || '';
    if (/\.(png|jpe?g|webp|gif|bmp|avif|tiff?)(\?.*)?$/i.test(nameHint)) {
      return true;
    }
  }

  return false;
}

export function isVideoPayload(payload: any, pathOrToken?: string): boolean {
  if (!payload) return false;

  if (typeof payload === 'string') {
    return payload.startsWith('data:video/');
  }

  if (typeof payload === 'object') {
    const mime = typeof payload.type === 'string' ? payload.type.toLowerCase().trim() : '';
    if (mime.startsWith('video/')) return true;

    const nameHint =
      (typeof payload.name === 'string' ? payload.name : '') || pathOrToken || '';
    if (/\.(mp4|mov|webm|m4v)(\?.*)?$/i.test(nameHint)) {
      return true;
    }
  }

  return false;
}

export function isAudioPayload(payload: any, pathOrToken?: string): boolean {
  if (!payload) return false;

  if (typeof payload === 'string') {
    return payload.startsWith('data:audio/');
  }

  if (typeof payload === 'object') {
    const mime = typeof payload.type === 'string' ? payload.type.toLowerCase().trim() : '';
    if (mime.startsWith('audio/')) return true;

    const nameHint =
      (typeof payload.name === 'string' ? payload.name : '') || pathOrToken || '';
    if (/\.(wav|flac|mp3|m4a|aac|ogg|aiff?|opus)(\?.*)?$/i.test(nameHint)) {
      return true;
    }
  }

  return false;
}

export function validateAudioFileFormat(
  file: File | Blob | null | undefined,
  fileNameOverride?: string,
  options?: { allowPreTranscodeSize?: boolean }
): { ok: boolean; errorMessage?: string } {
  if (!file) {
    return { ok: false, errorMessage: 'No audio file selected.' };
  }
  const name = ((file as File).name || fileNameOverride || '').trim();
  const ext = name.includes('.') ? name.split('.').pop()?.toLowerCase() || '' : '';
  const mime = typeof file.type === 'string' ? file.type.toLowerCase().trim() : '';

  const extAllowed = Boolean(ext && (SUPPORTED_AUDIO_EXTENSIONS as readonly string[]).includes(ext));
  const mimeAllowed =
    mime.startsWith('audio/') &&
    !mime.includes('video/') &&
    (ext === '' || extAllowed || ext === 'mpeg' || ext === 'wave');

  if (!extAllowed && !mimeAllowed) {
    return {
      ok: false,
      errorMessage: 'Unsupported audio format. Please upload WAV, FLAC, MP3, M4A, AAC, or OGG.',
    };
  }

  const maxAllowedBytes = options?.allowPreTranscodeSize
    ? MAX_LOCAL_RAW_AUDIO_SIZE_BYTES
    : MAX_AUDIO_UPLOAD_SIZE_BYTES;
  const size = getPayloadByteSize(file);
  if (size > maxAllowedBytes) {
    const limitMB = Math.round(maxAllowedBytes / (1024 * 1024));
    return {
      ok: false,
      errorMessage: `Audio file exceeds the ${limitMB} MB limit (${formatBytesAsMB(size, maxAllowedBytes)}).`,
    };
  }

  return { ok: true };
}

function canvasToBlobWithType(
  canvas: HTMLCanvasElement,
  mimeType: 'image/webp' | 'image/jpeg',
  quality: number
): Promise<Blob | null> {
  return new Promise((resolve) => {
    try {
      if (typeof canvas.toBlob !== 'function') {
        resolve(null);
        return;
      }
      canvas.toBlob(
        (blob) => {
          if (blob && blob.size > 0) {
            resolve(blob);
          } else {
            resolve(null);
          }
        },
        mimeType,
        quality
      );
    } catch {
      resolve(null);
    }
  });
}

function deriveCompressedFilename(originalName: string | undefined, mimeType: string): string {
  const ext = mimeType === 'image/webp' ? 'webp' : 'jpg';
  const raw = (originalName || 'image').trim() || 'image';
  const dotIdx = raw.lastIndexOf('.');
  const base = dotIdx > 0 ? raw.slice(0, dotIdx) : raw;
  const cleanBase = base.replace(/[^a-zA-Z0-9._-]/g, '_') || 'image';
  return `${cleanBase}.${ext}`;
}

export interface CompressImageOptions {
  maxDimension?: number;
  quality?: number;
  bucketName?: string;
  pathOrToken?: string;
}

/**
 * Downscales and transcodes an image File/Blob/data-URI via HTML5 <canvas>
 * to image/webp (fallback image/jpeg) at 0.82 quality.
 */
export async function compressImageViaCanvas<T extends File | Blob | string>(
  input: T,
  options: CompressImageOptions = {}
): Promise<File | Blob | T> {
  if (!input) return input;

  if (!isImagePayload(input, options.pathOrToken)) {
    return input;
  }

  // Convert string data URI to Blob first so we always operate on binary Blobs
  let sourceBlob: Blob;
  let originalName: string | undefined;

  if (typeof input === 'string') {
    if (!input.startsWith('data:image/')) {
      return input;
    }
    try {
      sourceBlob = dataUriToBlob(input);
    } catch {
      return input;
    }
  } else {
    sourceBlob = input as Blob;
    originalName = typeof (input as File).name === 'string' ? (input as File).name : undefined;
  }

  // Non-DOM / SSR / headless Node environment fallback
  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    return sourceBlob;
  }

  const maxDimension =
    options.maxDimension ?? resolveImageMaxDimension(options.bucketName, options.pathOrToken || originalName);
  const quality = options.quality ?? IMAGE_COMPRESSION_QUALITY;

  const dataUrl = await new Promise<string | null>((resolve) => {
    if (typeof input === 'string' && input.startsWith('data:image/')) {
      resolve(input);
      return;
    }
    if (typeof FileReader !== 'undefined') {
      try {
        const reader = new FileReader();
        reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : null);
        reader.onerror = () => resolve(null);
        reader.readAsDataURL(sourceBlob);
        return;
      } catch {
        // Fallback below
      }
    }
    if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
      try {
        resolve(URL.createObjectURL(sourceBlob));
        return;
      } catch {
        resolve(null);
        return;
      }
    }
    resolve(null);
  });

  if (!dataUrl) {
    return sourceBlob;
  }

  const isObjectUrl = dataUrl.startsWith('blob:');

  return new Promise<File | Blob>((resolve) => {
    const img = new Image();
    img.onload = async () => {
      if (isObjectUrl && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
        try {
          URL.revokeObjectURL(dataUrl);
        } catch {}
      }

      try {
        let width = img.naturalWidth || img.width;
        let height = img.naturalHeight || img.height;

        if (!width || !height || width <= 0 || height <= 0) {
          resolve(sourceBlob);
          return;
        }

        if (width > maxDimension || height > maxDimension) {
          if (width >= height) {
            height = Math.max(1, Math.round((height * maxDimension) / width));
            width = maxDimension;
          } else {
            width = Math.max(1, Math.round((width * maxDimension) / height));
            height = maxDimension;
          }
        }

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(sourceBlob);
          return;
        }

        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, 0, 0, width, height);

        // Try WebP first; fallback to JPEG if WebP encoding isn't supported
        let encodedBlob = await canvasToBlobWithType(canvas, 'image/webp', quality);
        let finalMime: 'image/webp' | 'image/jpeg' = 'image/webp';

        if (!encodedBlob || encodedBlob.type !== 'image/webp') {
          const jpegBlob = await canvasToBlobWithType(canvas, 'image/jpeg', quality);
          if (jpegBlob) {
            encodedBlob = jpegBlob;
            finalMime = 'image/jpeg';
          }
        }

        if (!encodedBlob) {
          resolve(sourceBlob);
          return;
        }

        const finalName = deriveCompressedFilename(originalName, finalMime);
        if (typeof File === 'function') {
          try {
            resolve(new File([encodedBlob], finalName, { type: finalMime }));
            return;
          } catch {
            // Fallback to Blob below
          }
        }
        resolve(encodedBlob);
      } catch {
        resolve(sourceBlob);
      }
    };

    img.onerror = () => {
      if (isObjectUrl && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
        try {
          URL.revokeObjectURL(dataUrl);
        } catch {}
      }
      resolve(sourceBlob);
    };

    img.src = dataUrl;
  });
}

export function formatBytesAsMB(bytes: number, maxBytes: number = MAX_UPLOAD_SIZE_BYTES): string {
  const mb = bytes / (1024 * 1024);
  const limitMb = Math.round(maxBytes / (1024 * 1024));
  if (bytes > maxBytes && mb < limitMb + 0.01) {
    return `${limitMb}.01 MB`;
  }
  return `${mb.toFixed(2)} MB`;
}

export interface UploadGuardValidationResult {
  ok: boolean;
  byteSize: number;
  errorMessage?: string;
}

export function validateUploadPayloadSize(
  payload: any,
  contextLabel?: string,
  emitToast: boolean = true,
  maxBytes: number = MAX_UPLOAD_SIZE_BYTES
): UploadGuardValidationResult {
  const byteSize = getPayloadByteSize(payload);
  if (byteSize > maxBytes) {
    const labelPart = contextLabel ? ` (${contextLabel})` : '';
    const limitLabel = `${Math.round(maxBytes / (1024 * 1024))} MB`;
    const errorMessage = `Upload rejected${labelPart}: file size ${formatBytesAsMB(byteSize, maxBytes)} exceeds the ${limitLabel} limit.`;
    if (emitToast) {
      emitUploadErrorToast(errorMessage);
    }
    return {
      ok: false,
      byteSize,
      errorMessage,
    };
  }
  return {
    ok: true,
    byteSize,
  };
}

export interface PrepareStorageUploadOptions extends CompressImageOptions {
  emitToast?: boolean;
  skipCompressionForTestProbe?: boolean;
  maxSizeBytes?: number;
}

export interface PreparedStorageUploadResult {
  ok: boolean;
  payload: any;
  contentType?: string;
  byteSize: number;
  errorMessage?: string;
}

/**
 * Compresses images via <canvas> (512px avatars/logos, 1600px general images,
 * WebP with JPEG fallback at 0.82 quality) and enforces the upload ceiling (5 MB default, or 50 MB for video clips).
 */
export async function guardAndPrepareUpload(
  payload: any,
  options: PrepareStorageUploadOptions = {}
): Promise<PreparedStorageUploadResult> {
  const emitToast = options.emitToast !== false;
  let prepared = payload;

  const shouldCompressImage =
    !options.skipCompressionForTestProbe &&
    isImagePayload(payload, options.pathOrToken);

  if (shouldCompressImage) {
    prepared = await compressImageViaCanvas(payload, options);
  } else if (typeof payload === 'string' && payload.startsWith('data:')) {
    try {
      prepared = dataUriToBlob(payload);
    } catch {
      prepared = payload;
    }
  }

  const label =
    (prepared && typeof prepared === 'object' && typeof prepared.name === 'string' && prepared.name) ||
    (payload && typeof payload === 'object' && typeof payload.name === 'string' && payload.name) ||
    options.pathOrToken ||
    options.bucketName;

  const effectiveMaxBytes =
    typeof options.maxSizeBytes === 'number' && options.maxSizeBytes > 0
      ? options.maxSizeBytes
      : isVideoPayload(prepared, options.pathOrToken) && options.bucketName === 'clips'
        ? MAX_CLIP_VIDEO_SIZE_BYTES
        : isAudioPayload(prepared, options.pathOrToken) && options.bucketName === 'audio-vault'
          ? MAX_AUDIO_UPLOAD_SIZE_BYTES
          : MAX_UPLOAD_SIZE_BYTES;

  const sizeCheck = validateUploadPayloadSize(prepared, label, emitToast, effectiveMaxBytes);
  if (!sizeCheck.ok) {
    return {
      ok: false,
      payload: null,
      byteSize: sizeCheck.byteSize,
      errorMessage: sizeCheck.errorMessage,
    };
  }

  const resolvedContentType =
    prepared && typeof prepared === 'object' && typeof prepared.type === 'string' && prepared.type
      ? prepared.type
      : undefined;

  return {
    ok: true,
    payload: prepared,
    contentType: resolvedContentType,
    byteSize: sizeCheck.byteSize,
  };
}

export async function guardAndPrepareVideoUpload(
  payload: any,
  options: PrepareStorageUploadOptions = {}
): Promise<PreparedStorageUploadResult> {
  return guardAndPrepareUpload(payload, {
    ...options,
    maxSizeBytes: options.maxSizeBytes ?? MAX_CLIP_VIDEO_SIZE_BYTES,
  });
}

export async function guardAndPrepareAudioUpload(
  payload: any,
  options: PrepareStorageUploadOptions = {}
): Promise<PreparedStorageUploadResult> {
  return guardAndPrepareUpload(payload, {
    ...options,
    bucketName: options.bucketName ?? 'audio-vault',
    maxSizeBytes: options.maxSizeBytes ?? MAX_AUDIO_UPLOAD_SIZE_BYTES,
  });
}
