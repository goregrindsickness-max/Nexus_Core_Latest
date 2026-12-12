import { resolveLocationCoordinates } from '../lib/geoResolution';

export function calculateHaversineDistance(lat1: number, lon1: number, lat2: number, lon2: number) {
  const R = 3958.8; // Radius of the Earth in miles
  const rlat1 = lat1 * (Math.PI / 180);
  const rlat2 = lat2 * (Math.PI / 180);
  const difflat = rlat2 - rlat1;
  const difflon = (lon2 - lon1) * (Math.PI / 180);

  const d = 2 * R * Math.asin(Math.sqrt(Math.sin(difflat / 2) * Math.sin(difflat / 2) + Math.cos(rlat1) * Math.cos(rlat2) * Math.sin(difflon / 2) * Math.sin(difflon / 2)));
  const dKm = d * 1.60934; return { miles: Math.round(d), km: Math.round(dKm) };
}

export function getShowCoordinates(show: any): { lat: number; lng: number } {
  if (!show) return { lat: 0, lng: 0 };

  if (typeof show.venue_lat === 'number' && typeof show.venue_lng === 'number' && (show.venue_lat !== 0 || show.venue_lng !== 0)) {
    return { lat: show.venue_lat, lng: show.venue_lng };
  }
  if (typeof show.lat === 'number' && typeof show.lng === 'number' && (show.lat !== 0 || show.lng !== 0)) {
    return { lat: show.lat, lng: show.lng };
  }

  // Try to parse from mapUrl
  if (show.mapUrl) {
    const match = show.mapUrl.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/);
    if (match) {
      return { lat: parseFloat(match[1]), lng: parseFloat(match[2]) };
    }
  }

  const resolved = resolveLocationCoordinates({
    city: show.city,
    state: show.state_province || show.state,
    country: show.country,
    venueName: show.venue_name || show.venue || show.name,
    festivalName: show.festival_name,
    fallbackKey: show.id || show.venue || show.name || 'show',
  });
  return { lat: resolved.lat, lng: resolved.lng };
}
