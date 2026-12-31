import { supabase, getRawSupabase, rawClient, getSupabase, ensureValidSupabaseAuthSession } from './supabaseClient';
import { authFetch, getSupabaseAccessToken } from '../utils/apiConfig';
import {
  AVATAR_LOGO_MAX_DIMENSION,
  CHAT_IMAGE_MAX_DIMENSION,
  GENERAL_IMAGE_MAX_DIMENSION,
  IMAGE_COMPRESSION_QUALITY,
  MAX_UPLOAD_SIZE_BYTES,
  MAX_CLIP_VIDEO_SIZE_BYTES,
  MAX_AUDIO_UPLOAD_SIZE_BYTES,
  UploadSizeLimitError,
  compressImageViaCanvas,
  guardAndPrepareUpload,
  guardAndPrepareVideoUpload,
  isUploadSizeLimitError,
} from './uploadGuard';

export {
  MAX_UPLOAD_SIZE_BYTES,
  MAX_CLIP_VIDEO_SIZE_BYTES,
  MAX_AUDIO_UPLOAD_SIZE_BYTES,
  UploadSizeLimitError,
  isUploadSizeLimitError,
};

/**
 * Canonical Storage & Read-Through Cache Manager
 * Consolidates Supabase Storage uploads, WebP image transcoding/compression,
 * and safe localStorage read-through cache utilities into a single module.
 */

export function isClientOnline(): boolean {
  if (typeof navigator === 'undefined') return true;
  return navigator.onLine !== false;
}

export function sanitizeForLocalStorage<T>(data: T): T {
  if (!data || typeof data !== 'object') return data;

  try {
    const clone = JSON.parse(JSON.stringify(data));

    const sanitizeValue = (obj: any) => {
      if (!obj || typeof obj !== 'object') return;

      for (const key of Object.keys(obj)) {
        const val = obj[key];
        if (typeof val === 'string') {
          if (val.length > 30000 && (val.startsWith('data:image/') || val.startsWith('data:application/'))) {
            delete obj[key];
          }
        } else if (typeof val === 'object' && val !== null) {
          sanitizeValue(val);
        }
      }
    };

    sanitizeValue(clone);
    return clone;
  } catch (_) {
    return data;
  }
}

export function safeSetLocalStorageItem(key: string, value: any): boolean {
  if (typeof window === 'undefined') return false;

  const strVal = typeof value === 'string' ? value : JSON.stringify(value);

  if (strVal.length > 1500000 && typeof value === 'object' && value !== null) {
    const sanitized = sanitizeForLocalStorage(value);
    try {
      localStorage.setItem(key, JSON.stringify(sanitized));
      return true;
    } catch (_) {}
  }

  try {
    localStorage.setItem(key, strVal);
    return true;
  } catch (err: any) {
    if (err?.name === 'QuotaExceededError' || err?.code === 22 || err?.number === -2147024882) {
      console.warn(`[StorageManager] QuotaExceededError on setting "${key}". Sanitizing payload...`);

      if (typeof value === 'object' && value !== null) {
        try {
          const sanitized = sanitizeForLocalStorage(value);
          localStorage.setItem(key, JSON.stringify(sanitized));
          return true;
        } catch (_) {}
      }

      try {
        const nonEssentialKeys = [
          'nexus_core_venues',
          'nexus_musicbrainz_venues',
          'nexus_core_notifications',
          'nexus_core_shows_extended',
          'nexus_core_sales_offline',
          'nexus_master_setlists',
          'nexus_my_collections_v1',
          'distro_db_announcements'
        ];
        for (const evictKey of nonEssentialKeys) {
          if (evictKey !== key) {
            localStorage.removeItem(evictKey);
          }
        }

        const retryVal = typeof value === 'object' && value !== null
          ? JSON.stringify(sanitizeForLocalStorage(value))
          : strVal;

        localStorage.setItem(key, retryVal);
        return true;
      } catch (_) {
        console.warn(`[StorageManager] Could not write "${key}" to localStorage even after eviction.`);
      }
    } else {
      console.warn(`[StorageManager] Error setting "${key}" in localStorage:`, err);
    }
    return false;
  }
}

export function safeGetLocalStorageItem<T = string>(key: string, fallback: T | null = null): T | null {
  if (typeof window === 'undefined') return fallback;
  try {
    const item = localStorage.getItem(key);
    if (item === null) return fallback;
    return item as unknown as T;
  } catch (_) {
    return fallback;
  }
}

export const compressImage = async (
  file: File | Blob,
  maxWidth = GENERAL_IMAGE_MAX_DIMENSION,
  quality = IMAGE_COMPRESSION_QUALITY
): Promise<Blob> => {
  if (!file || !file.type?.startsWith('image/')) return file;
  const result = await compressImageViaCanvas(file, {
    maxDimension: maxWidth,
    quality,
  });
  return result instanceof Blob ? result : file;
};

const getAudioContentType = (fileName: string, mimeType?: string): string => {
  if (mimeType && mimeType.startsWith('audio/')) return mimeType;
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.wav')) return 'audio/wav';
  if (lower.endsWith('.mp3')) return 'audio/mpeg';
  if (lower.endsWith('.flac')) return 'audio/flac';
  if (lower.endsWith('.ogg')) return 'audio/ogg';
  if (lower.endsWith('.m4a')) return 'audio/mp4';
  if (lower.endsWith('.aac')) return 'audio/aac';
  return 'audio/mpeg';
};

const getImageContentType = (fileName: string, mimeType?: string): string => {
  if (mimeType && mimeType.startsWith('image/')) return mimeType;
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.gif')) return 'image/gif';
  return 'image/jpeg';
};

export interface AudioVaultUploadOptions {
  bandId?: string;
  folder?: 'masters' | 'stems';
  releaseFolder?: string;
  projectId?: string;
}

export interface AudioVaultUploadResult {
  url: string | null;
  path: string | null;
  error: string | null;
}

const sanitizeStorageSegment = (value?: string): string =>
  String(value || '')
    .trim()
    .replace(/[^a-zA-Z0-9._-]/g, '_');

export const uploadAudioVault = async (
  file: File | Blob,
  customName?: string,
  onProgress?: (percent: number) => void,
  options?: AudioVaultUploadOptions
): Promise<AudioVaultUploadResult> => {
  try {
    const originalName = (file as File).name || customName || 'master_audio.mp3';
    const guard = await guardAndPrepareUpload(file, {
      bucketName: 'audio-vault',
      pathOrToken: originalName,
      maxSizeBytes: MAX_AUDIO_UPLOAD_SIZE_BYTES,
    });
    if (!guard.ok) {
      const limitMsg = guard.errorMessage || 'Audio file exceeds 50 MB upload limit.';
      return { url: null, path: null, error: limitMsg };
    }
    const preparedFile = guard.payload;

    const cleanBaseName = originalName.replace(/[^a-zA-Z0-9._-]/g, '_');
    const contentType = getAudioContentType(originalName, preparedFile?.type || file.type);
    const uniqueSalt = Math.random().toString(36).substring(2, 8);
    const timestamp = Date.now();
    const cleanBandId = sanitizeStorageSegment(options?.bandId);
    const cleanProjectId = sanitizeStorageSegment(options?.projectId);
    const cleanReleaseFolder = sanitizeStorageSegment(options?.releaseFolder);
    const folder = options?.folder === 'stems' ? 'stems' : 'masters';

    const targetPath = cleanReleaseFolder && folder === 'masters'
      ? `masters/${cleanReleaseFolder}/${timestamp}_${uniqueSalt}_${cleanBaseName}`
      : cleanBandId
        ? cleanProjectId && folder === 'stems'
          ? `bands/${cleanBandId}/stems/${cleanProjectId}/${timestamp}_${uniqueSalt}_${cleanBaseName}`
          : `bands/${cleanBandId}/${folder}/${timestamp}_${uniqueSalt}_${cleanBaseName}`
        : `${folder}/${timestamp}_${uniqueSalt}_${cleanBaseName}`;

    onProgress?.(15);

    const maxAttempts = 3;
    let lastErrorMessage = 'Upload to Supabase audio-vault failed.';

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        const { data, error } = await supabase.storage
          .from('audio-vault')
          .upload(targetPath, preparedFile, {
            cacheControl: '31536000',
            upsert: true,
            contentType,
          });

        if (isUploadSizeLimitError(error)) {
          return {
            url: null,
            path: null,
            error: (error as any)?.message || 'Audio file exceeds 50 MB storage limit.',
          };
        }

        if (!error && data?.path) {
          const { data: pub } = supabase.storage
            .from('audio-vault')
            .getPublicUrl(data.path);

          onProgress?.(100);
          return {
            url: pub.publicUrl,
            path: data.path,
            error: null,
          };
        }

        lastErrorMessage = error?.message || `Storage upload attempt ${attempt} failed.`;
        console.warn(`[uploadAudioVault] Attempt ${attempt}/${maxAttempts} failed for ${targetPath}:`, lastErrorMessage);
      } catch (innerErr: any) {
        if (isUploadSizeLimitError(innerErr)) {
          return {
            url: null,
            path: null,
            error: innerErr?.message || 'Audio file exceeds 50 MB storage limit.',
          };
        }
        lastErrorMessage = innerErr?.message || String(innerErr);
        console.warn(`[uploadAudioVault] Attempt ${attempt}/${maxAttempts} exception:`, lastErrorMessage);
      }

      if (attempt < maxAttempts) {
        await new Promise((resolve) => setTimeout(resolve, 600 * attempt));
      }
    }

    return {
      url: null,
      path: null,
      error: lastErrorMessage,
    };
  } catch (err: any) {
    const errMsg = err?.message || 'Unexpected error uploading to audio-vault.';
    console.error('[AUDIO-VAULT CRITICAL EXCEPTION]:', err);
    return {
      url: null,
      path: null,
      error: errMsg,
    };
  }
};

export const deleteAudioVaultObject = async (publicUrl?: string | null): Promise<boolean> => {
  if (!publicUrl || typeof publicUrl !== 'string') return false;
  const trimmed = publicUrl.trim();
  if (!trimmed || trimmed.startsWith('blob:') || trimmed.startsWith('data:')) return false;

  try {
    const match = trimmed.match(/\/storage\/v1\/object\/(?:public|sign)\/([^/]+)\/([^?#]+)/i);
    if (!match) return false;
    const bucket = decodeURIComponent(match[1]);
    const objectPath = decodeURIComponent(match[2]);
    if (!bucket || !objectPath) return false;
    const { error } = await supabase.storage.from(bucket).remove([objectPath]);
    return !error;
  } catch (err) {
    console.warn('[AUDIO-VAULT DELETE NOTICE]:', err);
    return false;
  }
};

export const uploadArtworkToVault = async (
  file: File | Blob,
  customName?: string
): Promise<string | null> => {
  try {
    const originalName = (file as File).name || customName || 'artwork.webp';
    let userId = 'anonymous';
    try {
      const { data: { session } } = await supabase.auth.getSession();
      userId = session?.user?.id || 'anonymous';
    } catch (_) {}

    const guard = await guardAndPrepareUpload(file, {
      bucketName: 'community-bands',
      pathOrToken: originalName,
      maxDimension: GENERAL_IMAGE_MAX_DIMENSION,
    });
    if (!guard.ok) {
      throw new UploadSizeLimitError(
        guard.errorMessage || 'File exceeds 5 MB upload limit.',
        guard.byteSize
      );
    }

    const compressed = guard.payload;
    const contentType = guard.contentType || getImageContentType(originalName, compressed.type);
    const ext = contentType === 'image/webp' ? 'webp' : contentType === 'image/jpeg' ? 'jpg' : 'webp';
    const baseRaw = originalName.replace(/\.[^/.]+$/, '').replace(/[^a-zA-Z0-9._-]/g, '_');
    const fileName = `artwork/${userId}/${Date.now()}_${baseRaw}.${ext}`;

    const targetBuckets = ['community-bands', 'audio-vault', 'public-assets', 'feed_media'];

    for (const bucketName of targetBuckets) {
      try {
        const { data, error } = await supabase.storage
          .from(bucketName)
          .upload(fileName, compressed, {
            cacheControl: '31536000',
            upsert: true,
            contentType
          });

        if (isUploadSizeLimitError(error)) {
          throw error;
        }

        if (!error && data) {
          const { data: { publicUrl } } = supabase.storage
            .from(bucketName)
            .getPublicUrl(data.path);

          return publicUrl;
        }
      } catch (innerErr) {
        if (isUploadSizeLimitError(innerErr)) throw innerErr;
      }
    }

    return null;
  } catch (err) {
    if (isUploadSizeLimitError(err)) throw err;
    console.error('[ARTWORK UPLOAD EXCEPTION]:', err);
    return null;
  }
};

export const uploadFeedMedia = async (file: File): Promise<string | null> => {
  try {
    const isAudio = file.type.startsWith('audio/') || /\.(mp3|wav|m4a|ogg|flac|aac)$/i.test(file.name);
    if (isAudio) {
      const res = await uploadAudioVault(file);
      return res.url;
    }

    const guard = await guardAndPrepareUpload(file, {
      bucketName: 'feed_media',
      pathOrToken: file.name,
      maxDimension: GENERAL_IMAGE_MAX_DIMENSION,
    });
    if (!guard.ok) {
      throw new UploadSizeLimitError(
        guard.errorMessage || 'File exceeds 5 MB upload limit.',
        guard.byteSize
      );
    }

    let userId = 'anonymous';
    try {
      const { data: { session } } = await supabase.auth.getSession();
      userId = session?.user?.id || 'anonymous';
    } catch (_) {}

    const uploadPayload = guard.payload;
    const contentType = guard.contentType || file.type || 'image/webp';
    const fileExt =
      contentType === 'image/webp'
        ? 'webp'
        : contentType === 'image/jpeg'
          ? 'jpg'
          : file.name.split('.').pop()?.toLowerCase() || 'webp';
    const fileName = `${userId}/${Date.now()}-${Math.random().toString(36).substring(7)}.${fileExt}`;

    const { data, error } = await supabase.storage
      .from('feed_media')
      .upload(fileName, uploadPayload, {
        cacheControl: '31536000',
        upsert: true,
        contentType
      });

    if (isUploadSizeLimitError(error)) {
      throw error;
    }

    if (error) {
      console.error(`[STORAGE UPLOAD ERROR in feed_media]:`, error.message);
      return uploadArtworkToVault(uploadPayload, file.name);
    }

    const { data: { publicUrl } } = supabase.storage
      .from('feed_media')
      .getPublicUrl(data.path);

    return publicUrl;
  } catch (err) {
    if (isUploadSizeLimitError(err)) throw err;
    console.error('[STORAGE EXCEPTION]:', err);
    return null;
  }
};

export function compressAndTranscodeImageToWebP(
  file: any,
  options?: { maxDimension?: number; bucketName?: string; pathOrToken?: string }
): Promise<any> {
  return compressImageViaCanvas(file, {
    maxDimension: options?.maxDimension,
    quality: IMAGE_COMPRESSION_QUALITY,
    bucketName: options?.bucketName,
    pathOrToken: options?.pathOrToken,
  });
}

export function isValidStorageOrImageUrl(
  url?: string | null,
  _bucketType?: 'community-bands' | 'avatars' | 'bannersv2' | 'inventory-items' | 'any'
): boolean {
  if (!url || typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed || trimmed.includes('undefined') || trimmed.includes('null')) return false;

  if (trimmed.startsWith('data:image/')) {
    return true;
  }

  if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
    return true;
  }

  if (trimmed.startsWith('/')) {
    return true;
  }

  return false;
}

export function base64ToBlob(base64Str: string): Blob {
  const block = base64Str.split(';');
  const contentType = block[0].split(':')[1] || 'image/jpeg';

  let base64Data: string;
  if (base64Str.includes(',')) {
    base64Data = base64Str.split(',')[1];
  } else {
    base64Data = block[1]?.replace('base64,', '') || base64Str;
  }

  const cleanedData = base64Data.replace(/[\s\r\n]+/g, '').replace(/-/g, '+').replace(/_/g, '/');
  const raw = typeof window !== 'undefined' ? window.atob(cleanedData) : atob(cleanedData);
  const rawLength = raw.length;
  const uInt8Array = new Uint8Array(rawLength);

  for (let i = 0; i < rawLength; ++i) {
    uInt8Array[i] = raw.charCodeAt(i);
  }

  return new Blob([uInt8Array], { type: contentType });
}

export async function uploadBase64ToStorage(
  base64Str: string,
  bucketName: string,
  userId: string,
  fileNameToken = 'image'
): Promise<string> {
  if (!base64Str) return '';
  if (!base64Str.startsWith('data:')) {
    return base64Str;
  }

  const client = supabase || getSupabase() || getRawSupabase() || rawClient;
  if (!client) {
    throw new Error('Storage upload unavailable: Supabase client is not initialized.');
  }

  try {
    const activeSession = await ensureValidSupabaseAuthSession(client);

    let authUserId = activeSession?.user?.id;
    if (!authUserId) {
      try {
        const { data: userData } = await client.auth.getUser();
        authUserId = userData?.user?.id;
      } catch (_) {}
    }

    const cleanRequested = bucketName ? bucketName.toLowerCase().trim() : '';
    const cleanToken = String(fileNameToken || 'asset').toLowerCase().replace(/[^a-zA-Z0-9_-]/g, '_');

    let primaryBucket = 'community-bands';
    if (
      cleanRequested === 'archives' ||
      cleanRequested.includes('archive') ||
      cleanToken.includes('archive') ||
      cleanToken.includes('flyer')
    ) {
      primaryBucket = 'archives';
    } else if (cleanRequested === 'stories' || cleanRequested.includes('stori') || cleanToken.includes('story')) {
      primaryBucket = 'stories';
    } else if (cleanRequested === 'clips' || cleanRequested.includes('clip') || cleanToken.includes('clip')) {
      primaryBucket = 'clips';
    } else if (cleanRequested === 'shop-merch' || cleanRequested === 'shop_merch' || cleanToken.includes('shop') || cleanToken.includes('classified')) {
      primaryBucket = 'shop-merch';
    } else if (cleanRequested === 'inventory-items' || cleanRequested.includes('inventory') || cleanRequested.includes('merch') || cleanToken.includes('inventory') || cleanToken.includes('merch')) {
      primaryBucket = 'shop-merch';
    } else if (cleanRequested.includes('audio') || cleanRequested.includes('track') || cleanRequested.includes('music')) {
      primaryBucket = 'audio-vault';
    } else if (cleanRequested.includes('photo') || cleanRequested.includes('gallery') || cleanRequested.includes('pit')) {
      primaryBucket = 'photo-pit';
    } else if (
      cleanRequested === 'avatars' ||
      cleanToken.includes('avatar') ||
      cleanToken.includes('logo') ||
      cleanToken.includes('profile-avatar') ||
      cleanToken.includes('creative-avatar') ||
      cleanToken.includes('label-avatar') ||
      cleanToken.includes('promoter-logo')
    ) {
      primaryBucket = 'avatars';
    } else if (
      cleanRequested === 'banners' ||
      cleanRequested === 'bannersv2' ||
      cleanToken.includes('banner') ||
      cleanToken.includes('cover') ||
      cleanToken.includes('profile-banner') ||
      cleanToken.includes('creative-banner') ||
      cleanToken.includes('label-banner') ||
      cleanToken.includes('promoter-cover')
    ) {
      primaryBucket = 'bannersv2';
    } else if (
      cleanRequested === 'releases' ||
      cleanRequested === 'community-bands' ||
      !cleanRequested
    ) {
      primaryBucket = 'community-bands';
    } else if (cleanRequested === 'assets') {
      primaryBucket = 'public-assets';
    } else {
      primaryBucket = cleanRequested;
    }

    const isArchiveRequested =
      cleanRequested === 'archives' ||
      cleanRequested.includes('archive') ||
      cleanToken.includes('archive') ||
      cleanToken.includes('flyer');
    const isStoryRequested = cleanRequested === 'stories' || cleanRequested.includes('stori') || cleanToken.includes('story');
    const isClipRequested = cleanRequested === 'clips' || cleanRequested.includes('clip') || cleanToken.includes('clip');
    const bucketCandidates = Array.from(
      new Set(
        [
          primaryBucket,
          ...(isArchiveRequested ? ['archives', 'public-assets', 'community-bands', 'feed_media', 'bannersv2'] : []),
          ...(isStoryRequested ? ['stories', 'photo-pit', 'clips', 'public-assets', 'media'] : []),
          ...(isClipRequested ? ['clips'] : []),
          'archives',
          'stories',
          'photo-pit',
          'community-bands',
          'public-assets',
          'media',
          cleanRequested,
          'shop-merch',
          'inventory-items',
          'avatars',
          'bannersv2',
          'audio-vault',
        ].filter((b): b is string => typeof b === 'string' && b.trim().length > 0)
      )
    );

    const cleanAuthId = String(authUserId || userId || 'user').replace(/[^a-zA-Z0-9_-]/g, '_');
    const guard = await guardAndPrepareUpload(base64Str, {
      bucketName: primaryBucket,
      pathOrToken: cleanToken,
    });
    if (!guard.ok) {
      throw new UploadSizeLimitError(
        guard.errorMessage || 'File exceeds 5 MB upload limit.',
        guard.byteSize
      );
    }

    const blob: Blob =
      guard.payload instanceof Blob ? guard.payload : base64ToBlob(base64Str);
    const mimeType = guard.contentType || blob.type || 'image/webp';
    const fileExt = (mimeType.split('/')[1] || 'webp').toLowerCase().replace('jpeg', 'jpg');
    const timestamp = Date.now();

    let lastErrorMessage = '';

    for (const targetBucket of bucketCandidates) {
      const folderPath = `${cleanAuthId}/${cleanToken}_${timestamp}.${fileExt}`;
      const flatPath = `${cleanToken}_${cleanAuthId}_${timestamp}.${fileExt}`;
      const pathAttempts = [folderPath, flatPath];

      for (const currentPath of pathAttempts) {
        try {
          const { data: uploadData, error: uploadError } = await client.storage
            .from(targetBucket)
            .upload(currentPath, blob, {
              upsert: true,
              cacheControl: '31536000',
              contentType: mimeType,
            });

          if (isUploadSizeLimitError(uploadError)) {
            throw uploadError;
          }

          if (!uploadError && uploadData) {
            const finalPath = uploadData.path || currentPath;
            const { data: publicUrlData } = client.storage.from(targetBucket).getPublicUrl(finalPath);
            if (publicUrlData?.publicUrl && !publicUrlData.publicUrl.startsWith('data:')) {
              return publicUrlData.publicUrl;
            }
          } else if (uploadError) {
            lastErrorMessage = uploadError.message;
          }
        } catch (attemptErr: any) {
          if (isUploadSizeLimitError(attemptErr)) throw attemptErr;
          lastErrorMessage = attemptErr?.message || String(attemptErr);
        }
      }
    }

    throw new Error(
      `Storage upload failed (${lastErrorMessage || 'no matching bucket'}).`
    );
  } catch (err: any) {
    if (isUploadSizeLimitError(err)) throw err;
    console.warn('[STORAGE HELPER ERROR] Failed uploading asset:', err?.message || err);
    throw err instanceof Error ? err : new Error(String(err || 'Storage upload failed'));
  }
}

export async function uploadCommunityBandMedia(
  imageInput: string | File | null | undefined,
  bandId: string,
  mediaType: 'logo' | 'cover' | 'banner' | 'avatar' = 'logo'
): Promise<string> {
  if (!imageInput) return '';
  if (typeof imageInput === 'string' && !imageInput.startsWith('data:')) {
    return imageInput;
  }

  try {
    const resolvedBandId = bandId || 'band';
    const token = (mediaType === 'logo' || mediaType === 'avatar') ? 'band-logo' : 'band-cover';
    const maxDimension =
      mediaType === 'logo' || mediaType === 'avatar'
        ? AVATAR_LOGO_MAX_DIMENSION
        : GENERAL_IMAGE_MAX_DIMENSION;

    const guard = await guardAndPrepareUpload(imageInput, {
      bucketName: 'community-bands',
      pathOrToken: token,
      maxDimension,
    });
    if (!guard.ok) {
      throw new UploadSizeLimitError(
        guard.errorMessage || 'File exceeds 5 MB upload limit.',
        guard.byteSize
      );
    }

    const processedFile = guard.payload;
    let base64String = '';
    if (typeof processedFile === 'string') {
      base64String = processedFile;
    } else if (processedFile instanceof File || processedFile instanceof Blob) {
      base64String = await new Promise<string>((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result as string);
        reader.onerror = () => resolve('');
        reader.readAsDataURL(processedFile);
      });
    }

    if (!base64String) {
      return typeof imageInput === 'string' && !imageInput.startsWith('data:') ? imageInput : '';
    }

    const publicUrl = await uploadBase64ToStorage(
      base64String,
      'community-bands',
      resolvedBandId,
      token
    );

    if (publicUrl && !publicUrl.startsWith('data:')) {
      try {
        if (resolvedBandId && resolvedBandId !== 'band') {
          if (token === 'band-logo') {
            localStorage.setItem(`nexus_core_band_logo_${resolvedBandId}`, publicUrl);
          } else {
            localStorage.setItem(`nexus_core_band_cover_${resolvedBandId}`, publicUrl);
          }
        }
      } catch (_) {}

      return publicUrl;
    }

    return '';
  } catch (err) {
    if (isUploadSizeLimitError(err)) throw err;
    console.warn(`[uploadCommunityBandMedia] Error uploading ${mediaType}:`, err);
    return typeof imageInput === 'string' && !imageInput.startsWith('data:') ? imageInput : '';
  }
}

export async function uploadArchiveFlyer(
  imageInput: string | File | Blob | null | undefined,
  showId: string = 'archive-show',
  customTitle: string = 'flyer'
): Promise<string> {
  if (!imageInput) return '';
  if (typeof imageInput === 'string' && !imageInput.startsWith('data:')) {
    return imageInput;
  }

  try {
    const resolvedShowId = showId || `show_${Date.now()}`;
    const cleanToken = `flyer_${customTitle.substring(0, 30).toLowerCase().replace(/[^a-zA-Z0-9_-]/g, '_')}`;

    const guard = await guardAndPrepareUpload(imageInput, {
      bucketName: 'archives',
      pathOrToken: cleanToken,
      maxDimension: GENERAL_IMAGE_MAX_DIMENSION,
    });
    if (!guard.ok) {
      throw new UploadSizeLimitError(
        guard.errorMessage || 'File exceeds 5 MB upload limit.',
        guard.byteSize
      );
    }

    const processedFile = guard.payload;
    let base64String = '';
    if (typeof processedFile === 'string') {
      base64String = processedFile;
    } else if (processedFile instanceof File || processedFile instanceof Blob) {
      base64String = await new Promise<string>((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve((reader.result as string) || '');
        reader.onerror = () => resolve('');
        reader.readAsDataURL(processedFile);
      });
    }

    if (!base64String) {
      return typeof imageInput === 'string' && !imageInput.startsWith('data:') ? imageInput : '';
    }

    const publicUrl = await uploadBase64ToStorage(
      base64String,
      'archives',
      resolvedShowId,
      cleanToken
    );

    if (publicUrl && !publicUrl.startsWith('data:')) {
      return publicUrl;
    }

    return '';
  } catch (err) {
    if (isUploadSizeLimitError(err)) throw err;
    console.warn(`[uploadArchiveFlyer] Error uploading archive flyer to 'archives' bucket:`, err);
    return typeof imageInput === 'string' && !imageInput.startsWith('data:') ? imageInput : '';
  }
}

/**
 * Compresses and uploads a show/tour flyer to Supabase Storage with cacheControl: '31536000'.
 * Never returns a data:image/ string. Throws if storage upload fails.
 */
export async function uploadShowFlyerToStorage(
  imageInput: File | Blob | string | null | undefined,
  showId: string = 'show_flyer',
  customTitle: string = 'flyer'
): Promise<string> {
  if (!imageInput) return '';
  if (typeof imageInput === 'string') {
    const trimmed = imageInput.trim();
    if (!trimmed) return '';
    if (!trimmed.startsWith('data:')) {
      return trimmed;
    }
  }

  const url = await uploadArchiveFlyer(imageInput, showId, customTitle);
  if (!url || url.startsWith('data:')) {
    throw new Error('Failed to upload show flyer to Supabase Storage.');
  }
  return url;
}

/**
 * Compresses an attached chat image client-side (max 1200px width, WebP/JPEG 0.82 quality),
 * uploads to Supabase Storage with cacheControl: '31536000', and returns ONLY the public HTTPS URL.
 * Never returns a data:image/ string.
 */
export async function uploadChatAttachmentToStorage(
  imageInput: File | Blob | string | null | undefined,
  userId: string = 'chat'
): Promise<string> {
  if (!imageInput) {
    throw new Error('No attachment provided.');
  }
  if (typeof imageInput === 'string') {
    const trimmed = imageInput.trim();
    if (!trimmed) throw new Error('Empty attachment URL.');
    if (!trimmed.startsWith('data:')) {
      return trimmed;
    }
    if (!trimmed.startsWith('data:image/')) {
      throw new Error('Unsupported inline data attachment.');
    }
  }

  const client = supabase || getSupabase() || getRawSupabase() || rawClient;
  if (!client) {
    throw new Error('Storage upload unavailable: Supabase client is not initialized.');
  }

  const guard = await guardAndPrepareUpload(imageInput, {
    bucketName: 'feed_media',
    pathOrToken: 'chat_attachment',
    maxDimension: CHAT_IMAGE_MAX_DIMENSION,
  });
  if (!guard.ok) {
    throw new UploadSizeLimitError(
      guard.errorMessage || 'Attachment exceeds 5 MB upload limit.',
      guard.byteSize
    );
  }

  let authUserId = '';
  try {
    const activeSession = await ensureValidSupabaseAuthSession(client);
    authUserId = activeSession?.user?.id || '';
  } catch (_) {}

  const cleanUserId = String(authUserId || userId || 'chat').replace(/[^a-zA-Z0-9_-]/g, '_');
  const uploadPayload: Blob =
    guard.payload instanceof Blob
      ? guard.payload
      : typeof guard.payload === 'string' && guard.payload.startsWith('data:')
        ? base64ToBlob(guard.payload)
        : (imageInput as Blob);

  const contentType = guard.contentType || uploadPayload.type || 'image/webp';
  const ext =
    contentType === 'image/webp'
      ? 'webp'
      : contentType === 'image/png'
        ? 'png'
        : contentType === 'image/gif'
          ? 'gif'
          : 'jpg';
  const uniqueSuffix = `${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;
  const folderPath = `chat_attachments/${cleanUserId}/${uniqueSuffix}.${ext}`;
  const flatPath = `chat_${cleanUserId}_${uniqueSuffix}.${ext}`;
  const targetBuckets = ['feed_media', 'archives', 'public-assets', 'community-bands', 'photo-pit'];

  let lastErrorMessage = '';
  for (const bucketName of targetBuckets) {
    for (const filePath of [folderPath, flatPath]) {
      try {
        const { data, error } = await client.storage
          .from(bucketName)
          .upload(filePath, uploadPayload, {
            cacheControl: '31536000',
            upsert: true,
            contentType,
          });
        if (isUploadSizeLimitError(error)) {
          throw error;
        }
        if (!error && data) {
          const finalPath = data.path || filePath;
          const { data: urlData } = client.storage.from(bucketName).getPublicUrl(finalPath);
          if (urlData?.publicUrl && !urlData.publicUrl.startsWith('data:')) {
            return urlData.publicUrl;
          }
        } else if (error) {
          lastErrorMessage = error.message;
        }
      } catch (innerErr: any) {
        if (isUploadSizeLimitError(innerErr)) throw innerErr;
        lastErrorMessage = innerErr?.message || String(innerErr);
      }
    }
  }

  throw new Error(`Chat image upload failed (${lastErrorMessage || 'no writable storage bucket'}).`);
}

/**
 * Uploads chat audio (voice notes / song demos) to Supabase Storage via guardAndPrepareUpload.
 * Never returns an inline data:audio/ URI.
 */
export async function uploadChatAudioToStorage(
  audioInput: File | Blob,
  userId: string = 'chat',
  filenameHint: string = 'voice_note.webm'
): Promise<string> {
  if (!audioInput) {
    throw new Error('No audio file provided.');
  }

  const client = supabase || getSupabase() || getRawSupabase() || rawClient;
  if (!client) {
    throw new Error('Storage upload unavailable: Supabase client is not initialized.');
  }

  const guard = await guardAndPrepareUpload(audioInput, {
    bucketName: 'audio-vault',
    pathOrToken: filenameHint,
    maxSizeBytes: 10 * 1024 * 1024, // 10 MB ceiling for demos/voice notes
  });
  if (!guard.ok) {
    throw new UploadSizeLimitError(
      guard.errorMessage || 'Audio attachment exceeds the 10 MB upload limit.',
      guard.byteSize,
      10 * 1024 * 1024
    );
  }

  let authUserId = '';
  try {
    const activeSession = await ensureValidSupabaseAuthSession(client);
    authUserId = activeSession?.user?.id || '';
  } catch (_) {}

  const cleanUserId = String(authUserId || userId || 'chat').replace(/[^a-zA-Z0-9_-]/g, '_');
  const uploadPayload: Blob = guard.payload instanceof Blob ? guard.payload : audioInput;
  const contentType = guard.contentType || uploadPayload.type || 'audio/webm';
  const extFromName = filenameHint.includes('.') ? filenameHint.split('.').pop()?.toLowerCase() : '';
  const ext =
    extFromName && /^[a-z0-9]{2,5}$/.test(extFromName)
      ? extFromName
      : contentType.includes('mpeg') || contentType.includes('mp3')
        ? 'mp3'
        : contentType.includes('wav')
          ? 'wav'
          : contentType.includes('ogg')
            ? 'ogg'
            : contentType.includes('mp4') || contentType.includes('m4a')
              ? 'm4a'
              : 'webm';

  const uniqueSuffix = `${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;
  const folderPath = `chat_audio/${cleanUserId}/${uniqueSuffix}.${ext}`;
  const flatPath = `chat_audio_${cleanUserId}_${uniqueSuffix}.${ext}`;
  const targetBuckets = ['audio-vault', 'assets', 'marketplace', 'feed_media', 'archives', 'public-assets'];

  let lastErrorMessage = '';
  for (const bucketName of targetBuckets) {
    for (const filePath of [folderPath, flatPath]) {
      try {
        const { data, error } = await client.storage
          .from(bucketName)
          .upload(filePath, uploadPayload, {
            cacheControl: '31536000',
            upsert: true,
            contentType,
          });
        if (isUploadSizeLimitError(error)) {
          throw error;
        }
        if (!error && data) {
          const finalPath = data.path || filePath;
          const { data: urlData } = client.storage.from(bucketName).getPublicUrl(finalPath);
          if (urlData?.publicUrl && !urlData.publicUrl.startsWith('data:')) {
            return urlData.publicUrl;
          }
        } else if (error) {
          lastErrorMessage = error.message;
        }
      } catch (innerErr: any) {
        if (isUploadSizeLimitError(innerErr)) throw innerErr;
        lastErrorMessage = innerErr?.message || String(innerErr);
      }
    }
  }

  throw new Error(`Chat audio upload failed (${lastErrorMessage || 'no writable storage bucket'}).`);
}

/**
 * Uploads a band-scoped Push-To-Talk audio clip to Supabase Storage (`audio-vault` bucket under `bands/<bandId>/ptt/`).
 */
export async function uploadPttAudioClip(
  audioBlob: Blob,
  bandId: string,
  extHint: string = 'webm'
): Promise<string> {
  if (!audioBlob) {
    throw new Error('No PTT audio clip provided.');
  }

  const client = supabase || getSupabase() || getRawSupabase() || rawClient;
  if (!client) {
    throw new Error('Storage upload unavailable: Supabase client is not initialized.');
  }

  const cleanBandId = sanitizeStorageSegment(bandId || 'unscoped') || 'unscoped';
  const cleanExt = String(extHint || 'webm')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '') || 'webm';
  const filenameHint = `ptt_${Date.now()}.${cleanExt}`;

  const guard = await guardAndPrepareUpload(audioBlob, {
    bucketName: 'audio-vault',
    pathOrToken: filenameHint,
    maxSizeBytes: 10 * 1024 * 1024,
  });
  if (!guard.ok) {
    throw new UploadSizeLimitError(
      guard.errorMessage || 'PTT audio clip exceeds upload limit.',
      guard.byteSize,
      10 * 1024 * 1024
    );
  }

  const uploadPayload: Blob = guard.payload instanceof Blob ? guard.payload : audioBlob;
  const contentType = guard.contentType || uploadPayload.type || (cleanExt === 'm4a' ? 'audio/mp4' : 'audio/webm');
  const uniqueSuffix = `${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;
  const bandScopedPath = `bands/${cleanBandId}/ptt/${uniqueSuffix}.${cleanExt}`;
  const targetBuckets = ['audio-vault', 'audio', 'feed_media', 'public-assets'];

  let lastErrorMessage = '';
  for (const bucketName of targetBuckets) {
    try {
      const { data, error } = await client.storage
        .from(bucketName)
        .upload(bandScopedPath, uploadPayload, {
          cacheControl: '31536000',
          upsert: true,
          contentType,
        });
      if (isUploadSizeLimitError(error)) {
        throw error;
      }
      if (!error && data) {
        const finalPath = data.path || bandScopedPath;
        const { data: urlData } = client.storage.from(bucketName).getPublicUrl(finalPath);
        if (urlData?.publicUrl && !urlData.publicUrl.startsWith('data:')) {
          return urlData.publicUrl;
        }
      } else if (error) {
        lastErrorMessage = error.message;
      }
    } catch (innerErr: any) {
      if (isUploadSizeLimitError(innerErr)) throw innerErr;
      lastErrorMessage = innerErr?.message || String(innerErr);
    }
  }

  throw new Error(`PTT audio upload failed (${lastErrorMessage || 'no writable storage bucket'}).`);
}

/**
 * Uploads chat documents (PDF riders, stage plots, contracts, etc.) to Supabase Storage via guardAndPrepareUpload.
 */
export async function uploadChatDocumentToStorage(
  file: File,
  userId: string = 'chat'
): Promise<{ url: string; name: string; mimeType: string; sizeBytes: number }> {
  if (!file) {
    throw new Error('No file provided.');
  }

  const client = supabase || getSupabase() || getRawSupabase() || rawClient;
  if (!client) {
    throw new Error('Storage upload unavailable: Supabase client is not initialized.');
  }

  const guard = await guardAndPrepareUpload(file, {
    bucketName: 'assets',
    pathOrToken: file.name,
  });
  if (!guard.ok) {
    throw new UploadSizeLimitError(
      guard.errorMessage || 'Document exceeds the 5 MB upload limit.',
      guard.byteSize
    );
  }

  let authUserId = '';
  try {
    const activeSession = await ensureValidSupabaseAuthSession(client);
    authUserId = activeSession?.user?.id || '';
  } catch (_) {}

  const cleanUserId = String(authUserId || userId || 'chat').replace(/[^a-zA-Z0-9_-]/g, '_');
  const safeBaseName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80) || 'document.pdf';
  const uniqueSuffix = `${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
  const folderPath = `chat_docs/${cleanUserId}/${uniqueSuffix}_${safeBaseName}`;
  const flatPath = `chat_doc_${cleanUserId}_${uniqueSuffix}_${safeBaseName}`;
  const targetBuckets = ['assets', 'marketplace', 'feed_media', 'archives', 'public-assets'];
  const contentType = guard.contentType || file.type || 'application/octet-stream';

  let lastErrorMessage = '';
  for (const bucketName of targetBuckets) {
    for (const filePath of [folderPath, flatPath]) {
      try {
        const { data, error } = await client.storage
          .from(bucketName)
          .upload(filePath, guard.payload, {
            cacheControl: '31536000',
            upsert: true,
            contentType,
          });
        if (isUploadSizeLimitError(error)) throw error;
        if (!error && data) {
          const finalPath = data.path || filePath;
          const { data: urlData } = client.storage.from(bucketName).getPublicUrl(finalPath);
          if (urlData?.publicUrl && !urlData.publicUrl.startsWith('data:')) {
            return {
              url: urlData.publicUrl,
              name: file.name,
              mimeType: contentType,
              sizeBytes: guard.byteSize,
            };
          }
        } else if (error) {
          lastErrorMessage = error.message;
        }
      } catch (innerErr: any) {
        if (isUploadSizeLimitError(innerErr)) throw innerErr;
        lastErrorMessage = innerErr?.message || String(innerErr);
      }
    }
  }

  throw new Error(`Document upload failed (${lastErrorMessage || 'no writable storage bucket'}).`);
}

export async function testPhotoPitStorageConnection(): Promise<{
  success: boolean;
  bucketExists: boolean;
  canWrite: boolean;
  publicUrlAccessible: boolean;
  errorMessage?: string;
  testedBucket: string;
  samplePublicUrl?: string;
  diagnostics: string[];
}> {
  const diagnostics: string[] = [];
  const client = getRawSupabase() || rawClient || getSupabase();

  if (!client) {
    return {
      success: false,
      bucketExists: false,
      canWrite: false,
      publicUrlAccessible: false,
      testedBucket: 'photo-pit',
      errorMessage: 'Supabase client is not initialized or offline.',
      diagnostics: ['Supabase client is not initialized.']
    };
  }

  const targetBucket = 'photo-pit';
  diagnostics.push(`1. Checking Supabase project client... connected.`);

  let bucketExists = false;
  let canWrite = false;
  let publicUrlAccessible = false;
  let samplePublicUrl = '';
  let errorMessage = '';

  try {
    const { data: buckets, error: listError } = await client.storage.listBuckets();
    if (listError) {
      diagnostics.push(`listBuckets() restricted: ${listError.message}`);
    } else if (buckets) {
      const found = buckets.find((b: any) => b.id === targetBucket || b.name === targetBucket);
      if (found) {
        bucketExists = true;
        diagnostics.push(`Bucket "${targetBucket}" found in Supabase (public: ${Boolean(found.public)}).`);
      } else {
        diagnostics.push(`Bucket "${targetBucket}" not found in list.`);
      }
    }

    const testBlob = new Blob([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0, 31, 21, 196, 137, 0, 0, 0, 10, 73, 68, 65, 84, 120, 156, 99, 0, 1, 0, 0, 5, 0, 1, 13, 10, 45, 180, 0, 0, 0, 0, 73, 69, 78, 68, 174, 66, 96, 130])], { type: 'image/png' });
    const testPath = `_test_connection_${Date.now()}.png`;

    const { error: uploadError } = await client.storage
      .from(targetBucket)
      .upload(testPath, testBlob, {
        upsert: true,
        contentType: 'image/png'
      });

    if (uploadError) {
      errorMessage = uploadError.message;
      diagnostics.push(`Write to "${targetBucket}" failed: ${uploadError.message}`);
    } else {
      canWrite = true;
      bucketExists = true;
      diagnostics.push(`Write test to "${targetBucket}" succeeded!`);

      const { data: urlData } = client.storage.from(targetBucket).getPublicUrl(testPath);
      if (urlData?.publicUrl) {
        samplePublicUrl = urlData.publicUrl;
        publicUrlAccessible = true;
      }

      try {
        await client.storage.from(targetBucket).remove([testPath]);
      } catch (_) {}
    }

    return {
      success: canWrite && publicUrlAccessible,
      bucketExists,
      canWrite,
      publicUrlAccessible,
      testedBucket: targetBucket,
      samplePublicUrl,
      errorMessage: errorMessage || undefined,
      diagnostics
    };
  } catch (e: any) {
    return {
      success: false,
      bucketExists,
      canWrite,
      publicUrlAccessible,
      testedBucket: targetBucket,
      errorMessage: e?.message || String(e),
      diagnostics: [...diagnostics, `Exception during test: ${e?.message || e}`]
    };
  }
}

export async function ensureImagesUploadedToStorage(payload: any): Promise<any> {
  if (!payload || typeof payload !== 'object') return payload;

  const isArray = Array.isArray(payload);
  const items = isArray ? payload : [payload];

  for (const item of items) {
    if (!item || typeof item !== 'object') continue;

    const isCreative = Boolean(
      'business_name' in item ||
        'creative_name' in item ||
        'creative_handle' in item ||
        'day_rate' in item ||
        'primary_category' in item ||
        'portfolio_link' in item ||
        ('creator_id' in item &&
          ('skills' in item ||
            'gear' in item ||
            'gear_tags' in item ||
            'primary_gear' in item ||
            'availability_status' in item))
    );

    const isBand = Boolean(
      !isCreative &&
        ('band_name' in item ||
          ('creator_id' in item &&
            ('tech_rider_url' in item || 'tour_vehicle' in item || 'lineup' in item || 'micro_genres' in item)) ||
          ('logo_url' in item &&
            !('email' in item ||
              'account_type' in item ||
              'role' in item ||
              'full_name' in item ||
              'console_handle' in item ||
              'creative_avatar' in item)))
    );

    const isProfile = Boolean(
      !isCreative &&
        !isBand &&
        ('email' in item ||
          'account_type' in item ||
          'console_handle' in item ||
          'registered_workspaces' in item ||
          'full_name' in item)
    );

    const userId = item.id || item.user_id || item.creator_id || 'user';

    if (isCreative) {
      const creativeAvatarKeys = ['avatar_url', 'creative_avatar', 'avatar', 'image'];
      let uploadedAvatarUrl: string | null = null;
      let existingAvatarUrl: string | null = null;

      for (const key of creativeAvatarKeys) {
        const val = item[key];
        if (typeof val === 'string' && val.trim().length > 0) {
          if (val.startsWith('data:image/') || val.startsWith('data:')) {
            try {
              const publicUrl = await uploadBase64ToStorage(val, 'avatars', userId, 'creative-avatar');
              if (publicUrl && typeof publicUrl === 'string' && !publicUrl.startsWith('data:')) {
                item[key] = publicUrl;
                if (!uploadedAvatarUrl) {
                  uploadedAvatarUrl = publicUrl;
                }
              } else {
                item[key] = null;
              }
            } catch (_) {
              item[key] = null;
            }
          } else if (!existingAvatarUrl && !val.includes('Nexus%20Icon%20Circuits.png')) {
            existingAvatarUrl = val;
          }
        }
      }

      const hasCreativeAvatarKey = creativeAvatarKeys.some((k) => k in item);
      if (hasCreativeAvatarKey) {
        const safeCreativeAvatar = typeof item.avatar_url === 'string' && !item.avatar_url.startsWith('data:') ? item.avatar_url : null;
        const safeCreativeAltAvatar = typeof item.creative_avatar === 'string' && !item.creative_avatar.startsWith('data:') ? item.creative_avatar : null;
        item.avatar_url = uploadedAvatarUrl || existingAvatarUrl || safeCreativeAvatar || safeCreativeAltAvatar || null;
      }

      const creativeBannerKeys = ['banner_url', 'creative_banner', 'banner', 'cover_url'];
      let uploadedBannerUrl: string | null = null;
      let existingBannerUrl: string | null = null;

      for (const key of creativeBannerKeys) {
        const val = item[key];
        if (typeof val === 'string' && val.trim().length > 0) {
          if (val.startsWith('data:image/') || val.startsWith('data:')) {
            try {
              const publicUrl = await uploadBase64ToStorage(val, 'bannersv2', userId, 'creative-banner');
              if (publicUrl && typeof publicUrl === 'string' && !publicUrl.startsWith('data:')) {
                item[key] = publicUrl;
                if (!uploadedBannerUrl) {
                  uploadedBannerUrl = publicUrl;
                }
              } else {
                item[key] = null;
              }
            } catch (_) {
              item[key] = null;
            }
          } else if (!existingBannerUrl) {
            existingBannerUrl = val;
          }
        }
      }

      const hasCreativeBannerKey = creativeBannerKeys.some((k) => k in item);
      if (hasCreativeBannerKey) {
        const safeCreativeBanner = typeof item.banner_url === 'string' && !item.banner_url.startsWith('data:') ? item.banner_url : null;
        const safeCreativeAltBanner = typeof item.creative_banner === 'string' && !item.creative_banner.startsWith('data:') ? item.creative_banner : null;
        item.banner_url = uploadedBannerUrl || existingBannerUrl || safeCreativeBanner || safeCreativeAltBanner || null;
      }
      delete item.cover_url;
      delete item.band_name;
      delete item.band_id;
    } else if (isBand && !isProfile) {
      const bandLogoKeys = ['logo_url', 'logo', 'band_logo'];
      let uploadedLogoUrl: string | null = null;
      let existingLogoUrl: string | null = null;

      for (const key of bandLogoKeys) {
        const val = item[key];
        if (typeof val === 'string' && val.trim().length > 0) {
          if (val.startsWith('data:image/') || val.startsWith('data:')) {
            try {
              const publicUrl = await uploadBase64ToStorage(val, 'community-bands', userId, 'band-logo');
              if (publicUrl && typeof publicUrl === 'string' && !publicUrl.startsWith('data:')) {
                item[key] = publicUrl;
                if (!uploadedLogoUrl) {
                  uploadedLogoUrl = publicUrl;
                }
              } else {
                item[key] = null;
              }
            } catch (_) {
              item[key] = null;
            }
          } else if (!existingLogoUrl && !val.includes('Nexus%20Icon%20Circuits.png')) {
            existingLogoUrl = val;
          }
        }
      }

      const hasBandLogoKey = bandLogoKeys.some((k) => k in item);
      if (hasBandLogoKey) {
        const safeBandLogo = typeof item.logo_url === 'string' && !item.logo_url.startsWith('data:') ? item.logo_url : null;
        item.logo_url = uploadedLogoUrl || existingLogoUrl || safeBandLogo || null;
      }

      const bandCoverKeys = ['cover_url', 'cover', 'band_cover'];
      let uploadedCoverUrl: string | null = null;
      let existingCoverUrl: string | null = null;

      for (const key of bandCoverKeys) {
        const val = item[key];
        if (typeof val === 'string' && val.trim().length > 0) {
          if (val.startsWith('data:image/') || val.startsWith('data:')) {
            try {
              const publicUrl = await uploadBase64ToStorage(val, 'community-bands', userId, 'band-cover');
              if (publicUrl && typeof publicUrl === 'string' && !publicUrl.startsWith('data:')) {
                item[key] = publicUrl;
                if (!uploadedCoverUrl) {
                  uploadedCoverUrl = publicUrl;
                }
              } else {
                item[key] = null;
              }
            } catch (_) {
              item[key] = null;
            }
          } else if (!existingCoverUrl) {
            existingCoverUrl = val;
          }
        }
      }

      const hasBandCoverKey = bandCoverKeys.some((k) => k in item);
      if (hasBandCoverKey) {
        const safeBandCover = typeof item.cover_url === 'string' && !item.cover_url.startsWith('data:') ? item.cover_url : null;
        item.cover_url = uploadedCoverUrl || existingCoverUrl || safeBandCover || null;
      }

      delete item.avatar_url;
      delete item.avatarUrl;
      delete item.avatar;
      delete item.creative_avatar;
      delete item.promoter_logo;
      delete item.label_avatar;
      delete item.profileAvatarUrl;
      delete item.banner_url;
      delete item.bannerUrl;
      delete item.banner;
      delete item.creative_banner;
      delete item.promoter_cover_image;
      delete item.label_banner;
      delete item.coverImage;
      delete item.profileCoverUrl;
      delete item.logo;
      delete item.band_logo;
      delete item.cover;
      delete item.band_cover;
    } else {
      const personalAvatarKeys = [
        'avatar_url',
        'avatarUrl',
        'avatar',
        'profileAvatarUrl',
      ];
      let uploadedAvatarUrl: string | null = null;
      let existingAvatarUrl: string | null = null;

      for (const key of personalAvatarKeys) {
        const val = item[key];
        if (typeof val === 'string' && val.trim().length > 0) {
          if (val.startsWith('data:image/') || val.startsWith('data:')) {
            try {
              const publicUrl = await uploadBase64ToStorage(val, 'avatars', userId, 'profile-avatar');
              if (publicUrl && typeof publicUrl === 'string' && !publicUrl.startsWith('data:')) {
                item[key] = publicUrl;
                if (!uploadedAvatarUrl) {
                  uploadedAvatarUrl = publicUrl;
                }
              } else {
                item[key] = null;
              }
            } catch (_) {
              item[key] = null;
            }
          } else if (!existingAvatarUrl && !val.includes('Nexus%20Icon%20Circuits.png')) {
            existingAvatarUrl = val;
          }
        }
      }

      if (uploadedAvatarUrl || existingAvatarUrl) {
        item.avatar_url = uploadedAvatarUrl || existingAvatarUrl || null;
      } else if (typeof item.avatar_url === 'string' && item.avatar_url.startsWith('data:')) {
        item.avatar_url = null;
      }

      const personalBannerKeys = [
        'banner_url',
        'bannerUrl',
        'banner',
        'coverImage',
        'profileCoverUrl',
      ];
      let uploadedBannerUrl: string | null = null;
      let existingBannerUrl: string | null = null;

      for (const key of personalBannerKeys) {
        const val = item[key];
        if (typeof val === 'string' && val.trim().length > 0) {
          if (val.startsWith('data:image/') || val.startsWith('data:')) {
            try {
              const publicUrl = await uploadBase64ToStorage(val, 'bannersv2', userId, 'profile-banner');
              if (publicUrl && typeof publicUrl === 'string' && !publicUrl.startsWith('data:')) {
                item[key] = publicUrl;
                if (!uploadedBannerUrl) {
                  uploadedBannerUrl = publicUrl;
                }
              } else {
                item[key] = null;
              }
            } catch (_) {
              item[key] = null;
            }
          } else if (!existingBannerUrl) {
            existingBannerUrl = val;
          }
        }
      }

      if (uploadedBannerUrl || existingBannerUrl) {
        item.banner_url = uploadedBannerUrl || existingBannerUrl || null;
      } else if (typeof item.banner_url === 'string' && item.banner_url.startsWith('data:')) {
        item.banner_url = null;
      }
      if (item.cover_url !== undefined && isProfile) {
        const safeCoverUrl = typeof item.cover_url === 'string' && !item.cover_url.startsWith('data:') ? item.cover_url : null;
        item.cover_url = uploadedBannerUrl || existingBannerUrl || safeCoverUrl || null;
      }

      if (item.creative_avatar && typeof item.creative_avatar === 'string' && item.creative_avatar.startsWith('data:')) {
        try {
          const publicUrl = await uploadBase64ToStorage(item.creative_avatar, 'avatars', userId, 'creative-avatar');
          item.creative_avatar = publicUrl && !publicUrl.startsWith('data:') ? publicUrl : null;
        } catch (_) {
          item.creative_avatar = null;
        }
      }
      if (item.creative_banner && typeof item.creative_banner === 'string' && item.creative_banner.startsWith('data:')) {
        try {
          const publicUrl = await uploadBase64ToStorage(item.creative_banner, 'bannersv2', userId, 'creative-banner');
          item.creative_banner = publicUrl && !publicUrl.startsWith('data:') ? publicUrl : null;
        } catch (_) {
          item.creative_banner = null;
        }
      }
    }

    // Show flyers (`flyer_url` / `flyerUrl`): always upload to Storage, never keep raw data:image/ strings
    for (const flyerKey of ['flyer_url', 'flyerUrl'] as const) {
      const fVal = item[flyerKey];
      if (typeof fVal === 'string' && fVal.trim().startsWith('data:')) {
        try {
          const showTargetId = String(item.id || userId || 'show_flyer');
          const publicUrl = await uploadArchiveFlyer(fVal, showTargetId, String(item.name || item.headliner || 'flyer'));
          if (publicUrl && !publicUrl.startsWith('data:')) {
            item[flyerKey] = publicUrl;
            if ('flyer_url' in item) item.flyer_url = publicUrl;
            if ('flyerUrl' in item && item.flyerUrl?.startsWith('data:')) item.flyerUrl = publicUrl;
          } else {
            item[flyerKey] = null;
          }
        } catch (_) {
          item[flyerKey] = null;
        }
      }
    }

    // Releases & posts media/cover fields (`cover_image`, `cover_url`, `media_url`, `image_url`)
    for (const mediaKey of ['cover_image', 'cover_url', 'media_url', 'image_url'] as const) {
      const mVal = item[mediaKey];
      if (typeof mVal === 'string' && mVal.trim().startsWith('data:image/')) {
        const targetBucket =
          mediaKey === 'cover_image' || mediaKey === 'cover_url' ? 'community-bands' : 'feed_media';
        try {
          const publicUrl = await uploadBase64ToStorage(mVal, targetBucket, userId, mediaKey);
          item[mediaKey] = publicUrl && !publicUrl.startsWith('data:') ? publicUrl : null;
        } catch (_) {
          item[mediaKey] = null;
        }
      }
    }
  }

  return isArray ? items : items[0];
}

export async function uploadClipVideoFile(
  file: File | Blob | string,
  userId: string = 'user',
  fileNameToken: string = 'clip'
): Promise<string> {
  if (!file) return '';

  if (typeof file === 'string') {
    if (file.startsWith('http://') || file.startsWith('https://')) {
      if (!file.startsWith('blob:')) {
        return file;
      }
    }
  }

  const client = supabase || getSupabase() || getRawSupabase() || rawClient;
  if (!client) {
    console.warn('[STORAGE] Supabase client unavailable for clip upload.');
    return '';
  }

  try {
    const activeSession = await ensureValidSupabaseAuthSession(client);
    const authUserId = activeSession?.user?.id || userId || 'user';
    const cleanAuthId = String(authUserId).replace(/[^a-zA-Z0-9_-]/g, '_');
    const cleanToken = String(fileNameToken || 'clip').replace(/[^a-zA-Z0-9_-]/g, '_');
    const timestamp = Date.now();

    let uploadPayload: Blob | File;
    if (typeof file === 'string' && file.startsWith('data:')) {
      try {
        const parts = file.split(',');
        const mimeMatch = parts[0].match(/:(.*?);/);
        const mime = mimeMatch ? mimeMatch[1] : 'video/mp4';
        const bstr = atob(parts[1]);
        let n = bstr.length;
        const u8arr = new Uint8Array(n);
        while (n--) {
          u8arr[n] = bstr.charCodeAt(n);
        }
        uploadPayload = new Blob([u8arr], { type: mime });
      } catch (convErr) {
        console.warn('[STORAGE] Data URL conversion failed:', convErr);
        return '';
      }
    } else if (typeof file === 'object' && file !== null) {
      uploadPayload = file as Blob | File;
    } else {
      return '';
    }

    const rawPayload = uploadPayload;
    const guard = await guardAndPrepareVideoUpload(rawPayload, {
      bucketName: 'clips',
      pathOrToken: fileNameToken,
    });
    if (!guard.ok) {
      throw new UploadSizeLimitError(
        guard.errorMessage || 'Clip exceeds 50 MB upload limit.',
        guard.byteSize,
        MAX_CLIP_VIDEO_SIZE_BYTES
      );
    }
    uploadPayload = guard.payload;

    let rawName = 'clip.mp4';
    if (uploadPayload && typeof uploadPayload === 'object' && 'name' in uploadPayload && typeof (uploadPayload as any).name === 'string') {
      rawName = (uploadPayload as any).name;
    }
    const extMatch = rawName.match(/\.([a-zA-Z0-9]+)$/);
    const ext = extMatch ? extMatch[1].toLowerCase() : 'mp4';
    const cleanBaseName = rawName.replace(/\.[^/.]+$/, '').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 32);
    const safeFileName = `${cleanBaseName || 'clip'}.${ext}`;

    let contentType = 'video/mp4';
    if (uploadPayload && typeof uploadPayload === 'object' && 'type' in uploadPayload && typeof (uploadPayload as any).type === 'string' && (uploadPayload as any).type && (uploadPayload as any).type !== 'application/octet-stream') {
      contentType = (uploadPayload as any).type;
    } else if (ext === 'webm') {
      contentType = 'video/webm';
    } else if (ext === 'mov') {
      contentType = 'video/quicktime';
    } else {
      contentType = 'video/mp4';
    }

    const flatPath = `${cleanToken}_${cleanAuthId}_${timestamp}_${safeFileName}`;
    const candidateBuckets = ['clips', 'marketplace', 'assets', 'posts'];
    let lastStorageError = '';

    for (const bName of candidateBuckets) {
      try {
        const { data: uploadData, error: uploadError } = await client.storage
          .from(bName)
          .upload(flatPath, uploadPayload, {
            upsert: true,
            cacheControl: '31536000',
            contentType,
          });

        if (isUploadSizeLimitError(uploadError)) {
          throw uploadError;
        }

        if (!uploadError && uploadData) {
          const finalPath = uploadData.path || flatPath;
          const { data: publicUrlData } = client.storage.from(bName).getPublicUrl(finalPath);
          if (publicUrlData?.publicUrl) {
            return publicUrlData.publicUrl;
          }
        } else if (uploadError) {
          lastStorageError = uploadError.message;
        }
      } catch (innerErr: any) {
        if (isUploadSizeLimitError(innerErr)) throw innerErr;
        lastStorageError = innerErr?.message || String(innerErr);
      }
    }

    try {
      let base64String = '';
      if (typeof file === 'string' && file.startsWith('data:')) {
        base64String = file;
      } else if (uploadPayload && uploadPayload.size <= MAX_CLIP_VIDEO_SIZE_BYTES) {
        base64String = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onloadend = () => resolve(reader.result as string);
          reader.onerror = reject;
          reader.readAsDataURL(uploadPayload);
        });
      }

      if (base64String && (await getSupabaseAccessToken())) {
        const response = await authFetch('/api/upload', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            fileData: base64String,
            fileName: safeFileName,
            mimeType: contentType,
          }),
        });

        if (response.ok) {
          const resJson = await response.json();
          const uploadedUrl = resJson?.url || resJson?.publicUrl;
          if (uploadedUrl && !String(uploadedUrl).startsWith('blob:')) {
            return uploadedUrl;
          }
        } else {
          const errJson = await response.json().catch(() => null);
          if (errJson?.error) {
            lastStorageError = errJson.error;
          }
        }
      }
    } catch (srvErr: any) {
      lastStorageError = srvErr?.message || lastStorageError;
    }

    throw new Error(
      `Video upload failed: ${lastStorageError || 'unable to store clip video in cloud storage.'}`
    );
  } catch (err: any) {
    if (isUploadSizeLimitError(err)) throw err;
    console.error('[STORAGE HELPER ERROR] Failed uploading clip file:', err);
    throw err instanceof Error ? err : new Error(String(err || 'Clip video upload failed.'));
  }
}

export async function uploadClipThumbnailFile(
  thumbnailInput: File | Blob | string,
  userId: string = 'user',
  fileNameToken: string = 'clip_thumb'
): Promise<string> {
  if (!thumbnailInput) return '';
  if (typeof thumbnailInput === 'string' && (thumbnailInput.startsWith('http://') || thumbnailInput.startsWith('https://') || thumbnailInput.startsWith('/uploads/'))) {
    return thumbnailInput;
  }

  const client = supabase || getSupabase() || getRawSupabase() || rawClient;
  try {
    const guard = await guardAndPrepareUpload(thumbnailInput, {
      bucketName: 'clips',
      pathOrToken: fileNameToken,
      maxDimension: 720,
      quality: 0.8,
      emitToast: false,
    });
    if (!guard.ok || !guard.payload) return '';

    const payloadBlob: Blob =
      guard.payload instanceof Blob
        ? guard.payload
        : typeof thumbnailInput === 'string'
          ? base64ToBlob(thumbnailInput)
          : thumbnailInput;

    const mimeType = guard.contentType || payloadBlob.type || 'image/webp';
    const fileExt = mimeType.includes('webp') ? 'webp' : 'jpg';
    const timestamp = Date.now();
    const cleanAuthId = String(userId || 'user').replace(/[^a-zA-Z0-9_-]/g, '_');
    const cleanToken = String(fileNameToken || 'clip_thumb').replace(/[^a-zA-Z0-9_-]/g, '_');
    const storagePath = `thumbnails/${cleanAuthId}_${cleanToken}_${timestamp}.${fileExt}`;

    if (client) {
      for (const bName of ['clips', 'assets', 'marketplace', 'posts']) {
        try {
          const { data: uploadData, error: uploadError } = await client.storage
            .from(bName)
            .upload(storagePath, payloadBlob, {
              upsert: true,
              cacheControl: '31536000',
              contentType: mimeType,
            });
          if (!uploadError && uploadData) {
            const finalPath = uploadData.path || storagePath;
            const { data: pubData } = client.storage.from(bName).getPublicUrl(finalPath);
            if (pubData?.publicUrl && !pubData.publicUrl.startsWith('data:')) {
              return pubData.publicUrl;
            }
          }
        } catch (_) {}
      }
    }

    if (await getSupabaseAccessToken()) {
      const base64Data = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onloadend = () => resolve(String(reader.result || ''));
        reader.onerror = reject;
        reader.readAsDataURL(payloadBlob);
      });
      if (base64Data) {
        const response = await authFetch('/api/upload', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            fileData: base64Data,
            fileName: `${cleanToken}_${timestamp}.${fileExt}`,
            mimeType,
          }),
        });
        if (response.ok) {
          const resJson = await response.json();
          const uploadedUrl = resJson?.url || resJson?.publicUrl;
          if (uploadedUrl) return uploadedUrl;
        }
      }
    }
  } catch (err) {
    console.warn('[STORAGE] Clip thumbnail upload skipped:', err);
  }
  return '';
}

export async function uploadStoryMediaToStorage(
  media: File | Blob | string,
  userId?: string,
  mediaType: 'image' | 'video' = 'image'
): Promise<string> {
  if (!media) return '';

  const client = supabase || getSupabase() || getRawSupabase() || rawClient;
  if (!client) {
    return typeof media === 'string' && !media.startsWith('data:') ? media : '';
  }

  try {
    const activeSession = await ensureValidSupabaseAuthSession(client);
    const authUserId = activeSession?.user?.id || userId || 'user';
    const cleanAuthId = String(authUserId).replace(/[^a-zA-Z0-9_-]/g, '_');
    const timestamp = Date.now();

    if (typeof media === 'string' && (media.startsWith('http://') || media.startsWith('https://'))) {
      return media;
    }

    const cleanToken = `story_${timestamp}`;
    const guard = await guardAndPrepareUpload(media, {
      bucketName: 'stories',
      pathOrToken: cleanToken,
      maxDimension: GENERAL_IMAGE_MAX_DIMENSION,
    });
    if (!guard.ok) {
      throw new UploadSizeLimitError(
        guard.errorMessage || 'File exceeds 5 MB upload limit.',
        guard.byteSize
      );
    }

    const uploadPayload: Blob =
      guard.payload instanceof Blob
        ? guard.payload
        : typeof media === 'string'
          ? base64ToBlob(media)
          : media;
    const mimeType = guard.contentType || uploadPayload.type || (mediaType === 'video' ? 'video/mp4' : 'image/webp');
    const nameExt = 'name' in uploadPayload && typeof (uploadPayload as any).name === 'string' ? (uploadPayload as any).name.split('.').pop() : '';
    const fileExt = (nameExt || mimeType.split('/')[1] || (mediaType === 'video' ? 'mp4' : 'webp')).toLowerCase().replace('jpeg', 'jpg');

    const bucketCandidates = ['stories', 'photo-pit', 'clips', 'media', 'community-bands', 'public-assets'];

    const folderPath = `${cleanAuthId}/${cleanToken}.${fileExt}`;
    const flatPath = `${cleanToken}_${cleanAuthId}.${fileExt}`;
    const directPath = `story_${cleanAuthId}_${timestamp}.${fileExt}`;

    for (const targetBucket of bucketCandidates) {
      for (const currentPath of [folderPath, flatPath, directPath]) {
        try {
          const { data: uploadData, error: uploadError } = await client.storage
            .from(targetBucket)
            .upload(currentPath, uploadPayload, {
              upsert: true,
              cacheControl: '31536000',
              contentType: mimeType,
            });

          if (isUploadSizeLimitError(uploadError)) {
            throw uploadError;
          }

          if (!uploadError && uploadData) {
            const finalPath = uploadData.path || currentPath;
            const { data: publicUrlData } = client.storage.from(targetBucket).getPublicUrl(finalPath);
            if (publicUrlData?.publicUrl && !publicUrlData.publicUrl.startsWith('data:')) {
              return publicUrlData.publicUrl;
            }
          }
        } catch (innerErr) {
          if (isUploadSizeLimitError(innerErr)) throw innerErr;
        }
      }
    }

    return typeof media === 'string' && !media.startsWith('data:') ? media : '';
  } catch (err: any) {
    if (isUploadSizeLimitError(err)) throw err;
    console.error('[STORIES STORAGE ERROR] Failed uploading story media:', err);
    return typeof media === 'string' && !media.startsWith('data:') ? media : '';
  }
}
