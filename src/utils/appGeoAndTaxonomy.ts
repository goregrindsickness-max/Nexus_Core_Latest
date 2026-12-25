import { Show } from '../types';

export function getShowCoordinates(show: Show): { lat: number; lng: number } {
  if (show.id === 'show_stop_102') return { lat: 40.7358, lng: -73.9546 };
  if (show.id === 'show_stop_103') return { lat: 39.6654, lng: -105.2054 };

  const cityLower = (show.city || '').toLowerCase().trim();
  const addressLower = (show.venue_address || '').toLowerCase().trim();

  const cityMatches: { [key: string]: { lat: number; lng: number } } = {
    chicago: { lat: 41.8781, lng: -87.6298 },
    brooklyn: { lat: 40.7358, lng: -73.9546 },
    'new york': { lat: 40.7128, lng: -74.0060 },
    denver: { lat: 39.7392, lng: -104.9903 },
    morrison: { lat: 39.6536, lng: -105.1911 },
    austin: { lat: 30.2672, lng: -97.7431 },
    seattle: { lat: 47.6062, lng: -122.3321 },
    losangeles: { lat: 34.0522, lng: -118.2437 },
    los_angeles: { lat: 34.0522, lng: -118.2437 },
    nashville: { lat: 36.1627, lng: -86.7816 },
    london: { lat: 51.5074, lng: -0.1278 },
  };

  for (const [key, coords] of Object.entries(cityMatches)) {
    if (cityLower.includes(key) || addressLower.includes(key)) {
      return coords;
    }
  }

  const str = show.venue_address || show.name || show.id || '';
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = str.charCodeAt(i) + ((hash << 5) - hash);
  }
  const lat = 25.0 + Math.abs((hash % 1000) / 1000) * 24.0;
  const lng = -124.0 + Math.abs(((hash >> 3) % 1000) / 1000) * 53.0;
  return { lat, lng };
}

export function compressImageAtModuleLevel(
  base64Str: string,
  maxWidth = 1920,
  maxHeight = 1080,
  quality = 0.92
): Promise<string> {
  return new Promise((resolve) => {
    const img = document.createElement('img');
    img.src = base64Str;
    img.onload = () => {
      let width = img.width;
      let height = img.height;
      if (width <= 0 || height <= 0) {
        resolve(base64Str);
        return;
      }
      if (width > maxWidth || height > maxHeight) {
        if (width > height) {
          height = Math.round((height * maxWidth) / width);
          width = maxWidth;
        } else {
          width = Math.round((width * maxHeight) / height);
          height = maxHeight;
        }
      }
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, 0, 0, width, height);
        try {
          resolve(canvas.toDataURL('image/webp', quality));
        } catch {
          resolve(base64Str);
        }
      } else {
        resolve(base64Str);
      }
    };
    img.onerror = () => {
      resolve(base64Str);
    };
  });
}

export function calculateHaversineDistance(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
) {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  const dKm = R * c;
  const dMi = dKm * 0.621371;
  return { miles: Math.round(dMi), km: Math.round(dKm) };
}

export const CREATIVE_CORE_SKILLS: Record<string, string[]> = {
  ARTIST_DESIGNER: ['LOGO_ART', 'ALBUM_ARTWORK', 'LAYOUT_DESIGN', 'GRAPHIC_DESIGN', 'MERCHANDISE_DESIGN', 'TYPOGRAPHY_LETTERING', 'ANIMATION_MOTION', '3D_RENDERING'],
  SOUND_RECORDING: ['MIX_MASTER', 'FOH_SOUND', 'SYSTEM_MONITOR_TECH'],
  PHOTO_VIDEO_SOCIAL: ['PHOTOGRAPHY', 'VIDEO_PRODUCTION', 'MUSIC_VIDEO_DIRECTOR'],
  SESSION_MUSICIAN_TECHS: ['TOUR_MANAGEMENT', 'SESSION_MUSICIAN', 'LIGHTING_DIRECTOR', 'STAGE_DESIGN', 'BOOKING_AGENT'],
};

export const GENRE_CLUSTERS = [
  {
    name: 'CLUSTER 01: EXTREME METAL',
    genres: ['DEATH METAL', 'SLAMMING BDM', 'BRUTAL DEATH METAL', 'BRUTAL DEATHCORE', 'TECHNICAL BDM', 'DEATH N\' ROLL', 'TECH DEATH', 'BLASTING BDM', 'GRINDCORE', 'DEATHGRIND', 'GOREGRIND/PORNOGRIND', 'THRASH METAL', 'DEATH THRASH', 'MELODIC DEATH', 'OSDM', 'DOOM', 'BLACK METAL', 'BLACKENED DEATH', 'SYMPHONIC BLACK', 'DEATHCORE', 'PROGRESSIVE DEATH'],
  },
  {
    name: 'CLUSTER 02: ROCK/HEAVY METAL',
    genres: ['TRADITIONAL HEAVY METAL', 'DOOM METAL', 'STONER METAL', 'SLUDGE METAL', 'STONER ROCK', 'PROG METAL', 'POWER METAL', 'ALTERNATIVE ROCK', 'GOTHIC ROCK', 'HARD ROCK', 'NEW WAVE', 'FOLK METAL', 'AVANT-GARDE', 'DJENT', 'MATHCORE', 'MATH ROCK', 'SHOE GAZE', 'NOISE ROCK', 'INDIE ROCK', 'NU METAL'],
  },
  {
    name: 'CLUSTER 03: HARDCORE',
    genres: ['TRADITIONAL HARDCORE', 'METALCORE', 'BEATDOWN', 'YOUTH CREW', 'FASTCORE', 'POST HARDCORE', 'MELODIC HARDCORE', 'SKRAMZ/SCREAMO', 'POWER VIOLENCE', 'MINCECORE'],
  },
  {
    name: 'CLUSTER 04: PUNK/ALTERNATIVE',
    genres: ['PUNK ROCK', 'POP PUNK', 'MATH ROCK', 'MIDWEST EMO', 'SKATE PUNK', 'MELODIC PUNK', 'INDIE PUNK', 'POST PUNK', 'GRUNGE'],
  },
  {
    name: 'CLUSTER 05: INDUSTRIAL/EDM',
    genres: ['EBM', 'SYNTHWAVE', 'DARKWAVE/COLD WAVE', 'AGGROTECH/TERROR EBM', 'TECHNO', 'INDUSTRIAL METAL', 'DUBSTEP', 'DRUM & BASS', 'GABBER/HARDSTYLE', 'BREAKCORE', 'HARSH NOISE WALL', 'WITCH HOUSE'],
  },
  {
    name: 'CLUSTER 06: HIP HOP/RAP',
    genres: ['UNDERGROUND RAP', 'TRAP', 'BOOM BAP', 'PHONK', 'DRILL', 'CLOUD RAP', 'EXPERIMENTAL', 'GRIME'],
  },
];
