export const DEFAULT_FOLDERS = [
  'All Photos',
  'Profile Pics',
  'Cover Images',
];

export const extractSupabaseStorageLocation = (
  url?: string | null
): { bucket: string; objectPath: string } | null => {
  if (!url || typeof url !== 'string') return null;
  const marker = '/storage/v1/object/public/';
  const idx = url.indexOf(marker);
  if (idx === -1) return null;
  const after = url.slice(idx + marker.length).split('?')[0];
  const slashIdx = after.indexOf('/');
  if (slashIdx <= 0) return null;
  const bucket = decodeURIComponent(after.slice(0, slashIdx));
  const objectPath = decodeURIComponent(after.slice(slashIdx + 1));
  if (!bucket || !objectPath) return null;
  return { bucket, objectPath };
};

export const isHardcodedPlaceholder = (imgUrl?: string, title?: string, id?: string) => {
  if (!imgUrl || typeof imgUrl !== 'string') return true;
  const lowerUrl = imgUrl.toLowerCase();
  const lowerTitle = (title || '').toLowerCase();
  const lowerId = (id || '').toLowerCase();

  if (
    lowerUrl.includes('1541701494587') ||
    lowerTitle.includes('brutal cmyk') ||
    lowerId === 'gal-1' ||
    lowerId.includes('brutal_cmyk')
  ) {
    return true;
  }

  if (
    lowerUrl.includes('1514525253161') ||
    lowerTitle.includes('live concert stage lighting') ||
    lowerId === 'gal-2' ||
    lowerId.includes('live_concert')
  ) {
    return true;
  }

  if (
    lowerUrl.includes('1511671782779') ||
    lowerUrl.includes('1498038432885') ||
    lowerTitle.includes('gothic album design') ||
    lowerId === 'gal-3' ||
    lowerId.includes('gothic_album')
  ) {
    return true;
  }

  if (lowerUrl.includes('1618005182384')) {
    return true;
  }

  return false;
};

export const isActualImageUrl = (url?: string): boolean => {
  if (!url || typeof url !== 'string') return false;
  const clean = url.trim().toLowerCase().split('?')[0];

  if (
    clean.includes('bandcamp.com') ||
    clean.includes('youtube.com') ||
    clean.includes('youtu.be') ||
    clean.includes('vimeo.com') ||
    clean.endsWith('.mp3') ||
    clean.endsWith('.wav') ||
    clean.endsWith('.ogg') ||
    clean.endsWith('.m4a') ||
    clean.endsWith('.flac') ||
    clean.endsWith('.aac') ||
    clean.endsWith('.mp4') ||
    clean.endsWith('.webm') ||
    clean.endsWith('.mov') ||
    clean.endsWith('.avi') ||
    clean.endsWith('.mkv')
  ) {
    return false;
  }

  const isImageExt =
    clean.endsWith('.jpg') ||
    clean.endsWith('.jpeg') ||
    clean.endsWith('.png') ||
    clean.endsWith('.webp') ||
    clean.endsWith('.gif') ||
    clean.endsWith('.svg') ||
    clean.endsWith('.bmp');

  const isBase64 = url.trim().startsWith('data:image/');
  const isStorageUrl = url.includes('/storage/v1/object/public/');
  const isUnsplash = url.includes('images.unsplash.com');

  return isImageExt || isBase64 || isStorageUrl || isUnsplash;
};
