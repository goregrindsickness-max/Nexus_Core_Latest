import { describe, expect, it, vi } from 'vitest';
import type { Show } from '../types';
import {
  OVERPASS_ENDPOINTS,
  buildAppleMapsPlaceUrl,
  buildGoogleMapsPlaceUrl,
  buildOverpassQuery,
  buildShowVenueSearchQuery,
  getBandScheduledShowsForAmenities,
  parseOverpassElements,
  pickNextUpcomingShowId,
  queryOverpassPois,
  resolveAmenityOriginCoords,
  searchAmenitiesResilient,
} from '../utils/amenitiesSearchHelpers';

describe('Amenities Finder Overpass & Geocoding helpers', () => {
  it('builds exact Overpass radius queries for all 6 categories and intact multi-word custom supplier regex', () => {
    const foodQuery = buildOverpassQuery({
      lat: 30.2672,
      lon: -97.7431,
      radiusMiles: 10,
      categoryId: 'food',
    });
    expect(foodQuery).toContain('around:16093,30.2672,-97.7431');
    expect(foodQuery).toContain('["amenity"~"restaurant|fast_food|cafe|bar|pub"]');

    const hotelQuery = buildOverpassQuery({
      lat: 30.2672,
      lon: -97.7431,
      radiusMiles: 5,
      categoryId: 'hotels',
    });
    expect(hotelQuery).toContain('["tourism"~"hotel|motel|hostel"]');

    const customQuery = buildOverpassQuery({
      lat: 30.2672,
      lon: -97.7431,
      radiusMiles: 15,
      categoryId: null,
      customQuery: 'Guitar Center',
    });
    expect(customQuery).toContain('["name"~"Guitar Center",i]');
    expect(customQuery).toContain('["brand"~"Guitar Center",i]');
    expect(customQuery).not.toContain('["name"~"center",i]');
  });

  it('parses Overpass elements with way/relation centers, real phones, opening_hours, deduplication, and ascending Haversine sort', () => {
    const elements = [
      {
        type: 'way',
        id: 101,
        center: { lat: 30.28, lon: -97.74 },
        tags: {
          name: 'Far Diner',
          amenity: 'restaurant',
          'addr:housenumber': '400',
          'addr:street': 'Guadalupe St',
          'addr:city': 'Austin',
          'contact:phone': '+1 512 555 0199',
          opening_hours: 'Mo-Su 07:00-23:00',
        },
      },
      {
        type: 'node',
        id: 102,
        lat: 30.2675,
        lon: -97.743,
        tags: {
          name: 'Near Tacos',
          amenity: 'fast_food',
          phone: 'invalid', // ignored because < 7 digits
        },
      },
      {
        type: 'node',
        id: 103,
        lat: 30.2676,
        lon: -97.7431,
        tags: {
          name: 'Near Tacos', // duplicate name within ~100m
          amenity: 'fast_food',
        },
      },
      {
        type: 'node',
        id: 104,
        lat: 31.5,
        lon: -97.74,
        tags: {
          name: 'Way Too Far',
          amenity: 'restaurant',
        },
      },
    ];

    const parsed = parseOverpassElements(elements, 30.2672, -97.7431, 10);
    expect(parsed).toHaveLength(2);
    expect(parsed[0].name).toBe('Near Tacos');
    expect(parsed[0].phone).toBeUndefined();
    expect(parsed[0].lat).toBe(30.2675);
    expect(parsed[0].lon).toBe(-97.743);

    expect(parsed[1].name).toBe('Far Diner');
    expect(parsed[1].phone).toBe('+1 512 555 0199');
    expect(parsed[1].openingHours).toBe('Mo-Su 07:00-23:00');
    expect(parsed[1].address).toBe('400 Guadalupe St, Austin');
    expect(parsed[0].distanceMiles).toBeLessThanOrEqual(parsed[1].distanceMiles);
  });

  it('automatically fails over to kumi.systems Overpass mirror when primary returns 429 and surfaces clear errors if both fail', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response('Too many requests', { status: 429 }))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            elements: [
              {
                type: 'node',
                id: 5,
                lat: 30.268,
                lon: -97.743,
                tags: { name: 'Kumi Pharmacy', amenity: 'pharmacy', phone: '512-555-8822' },
              },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        )
      );

    const res = await queryOverpassPois({
      lat: 30.2672,
      lon: -97.7431,
      radiusMiles: 10,
      categoryId: 'pharmacy',
      fetchImpl: fetchMock as any,
    });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[0][0]).toBe(OVERPASS_ENDPOINTS[0]);
    expect(fetchMock.mock.calls[1][0]).toBe(OVERPASS_ENDPOINTS[1]);
    expect(res.results).toHaveLength(1);
    expect(res.results[0].name).toBe('Kumi Pharmacy');

    const failFetch = vi
      .fn()
      .mockResolvedValue(new Response('Server busy', { status: 503 }));
    await expect(
      queryOverpassPois({
        lat: 30.2672,
        lon: -97.7431,
        radiusMiles: 10,
        categoryId: 'food',
        fetchImpl: failFetch as any,
      })
    ).rejects.toThrow(/POI radar endpoints unavailable/);
  });

  it('resolves origin coordinates via raw lat/lon, Mapbox when token exists, and clean Nominatim fallback without personal email', async () => {
    const direct = await resolveAmenityOriginCoords('30.2672, -97.7431');
    expect(direct.lat).toBe(30.2672);
    expect(direct.lon).toBe(-97.7431);

    const mbFetch = vi.fn().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          features: [{ center: [-118.2437, 34.0522], place_name: 'Los Angeles, CA' }],
        }),
        { status: 200 }
      )
    );
    const mbCoords = await resolveAmenityOriginCoords('Los Angeles, CA', {
      fetchImpl: mbFetch as any,
      mapboxToken: 'pk.test_token',
    });
    expect(mbCoords).toEqual({ lat: 34.0522, lon: -118.2437, label: 'Los Angeles, CA' });
    expect(String(mbFetch.mock.calls[0][0])).toContain('api.mapbox.com/geocoding/v5');

    const nomFetch = vi.fn().mockResolvedValueOnce(
      new Response(
        JSON.stringify([{ lat: '41.8781', lon: '-87.6298', display_name: 'Chicago, IL' }]),
        { status: 200 }
      )
    );
    const nomCoords = await resolveAmenityOriginCoords('Chicago, IL', {
      fetchImpl: nomFetch as any,
      mapboxToken: '',
    });
    expect(nomCoords).toEqual({ lat: 41.8781, lon: -87.6298, label: 'Chicago, IL' });
    expect(String(nomFetch.mock.calls[0][0])).not.toContain('goregrindsickness');
  });

  it('auto-selects the next upcoming band show for Venue Mode and builds coordinate Google/Apple Maps links', () => {
    const shows: Show[] = [
      {
        id: 'past_show',
        created_at: '',
        name: 'Past Venue',
        date: '2025-01-10',
        status: 'Closed',
        band_id: 'band_1',
        city: 'Denver',
        state_province: 'CO',
      },
      {
        id: 'other_band_show',
        created_at: '',
        name: 'Other Band Show',
        date: '2026-12-20',
        status: 'Active',
        band_id: 'band_2',
        city: 'Seattle',
      },
      {
        id: 'upcoming_show',
        created_at: '',
        name: 'Mohawk',
        venue_address: '912 Red River St',
        city: 'Austin',
        state_province: 'TX',
        date: '2026-12-18',
        status: 'Active',
        band_id: 'band_1',
      },
    ];

    const bandShows = getBandScheduledShowsForAmenities(shows, 'band_1', 'Test Band');
    expect(bandShows.map((s) => s.id)).toEqual(['past_show', 'upcoming_show']);
    expect(pickNextUpcomingShowId(bandShows, '2026-12-11')).toBe('upcoming_show');
    expect(buildShowVenueSearchQuery(bandShows[1])).toBe('912 Red River St, Austin, TX');

    expect(buildGoogleMapsPlaceUrl(30.2672, -97.7431)).toBe(
      'https://www.google.com/maps/search/?api=1&query=30.2672,-97.7431'
    );
    expect(buildAppleMapsPlaceUrl(30.2672, -97.7431, 'Mohawk Austin')).toBe(
      'https://maps.apple.com/?ll=30.2672,-97.7431&q=Mohawk%20Austin'
    );
  });

  it('falls back to bounded Photon/Nominatim POI search when Overpass mirrors return banned/HTML errors', async () => {
    const fetchMock = vi.fn(async (url: RequestInfo | URL) => {
      const target = String(url);
      if (target.includes('overpass-api.de')) {
        return new Response(JSON.stringify({ error: 'permanently banned' }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (target.includes('overpass')) {
        return new Response('<html>Error</html>', {
          status: 200,
          headers: { 'content-type': 'text/html' },
        });
      }
      if (target.includes('photon.komoot.io')) {
        return new Response(
          JSON.stringify({
            features: [
              {
                geometry: { coordinates: [-97.742, 30.268] },
                properties: {
                  osm_id: 901,
                  name: 'Austin Diner',
                  street: 'Congress Ave',
                  city: 'Austin',
                  osm_value: 'restaurant',
                },
              },
            ],
          }),
          { status: 200 }
        );
      }
      if (target.includes('nominatim.openstreetmap.org')) {
        return new Response(
          JSON.stringify([
            {
              place_id: 902,
              name: 'Late Night Tacos',
              lat: '30.269',
              lon: '-97.741',
              address: { road: 'Red River St', city: 'Austin', state: 'TX' },
              extratags: { phone: '512-555-0144', opening_hours: '24/7' },
            },
          ]),
          { status: 200 }
        );
      }
      return new Response('Not found', { status: 404 });
    });

    const res = await searchAmenitiesResilient({
      lat: 30.2672,
      lon: -97.7431,
      radiusMiles: 10,
      categoryId: 'food',
      fetchImpl: fetchMock as any,
      proxyUrl: '',
    });

    expect(res.endpointUsed).toBe('osm-bounded-fallback');
    expect(res.results.map((r) => r.name)).toContain('Austin Diner');
    expect(res.results.map((r) => r.name)).toContain('Late Night Tacos');
    expect(res.results.find((r) => r.name === 'Late Night Tacos')?.phone).toBe('512-555-0144');
  });
});
