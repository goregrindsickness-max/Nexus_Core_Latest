import { useState, useEffect, useCallback, useRef } from 'react';
import { supabase } from '../lib/supabaseClient';
import {
  VENUE_BASE_COLUMNS,
  VENUE_CARD_COLUMNS,
  VenueResult,
  getAllBlackBookVenues,
} from '../services/venueSearchService';
import { createMonogramPlaceholderSvg } from '../utils/imageFallbacks';
import { cachedSupabaseQuery } from '../lib/supabaseQueryCache';
import { venuesStore } from '../utils/indexedDB';
import { isEgressCircuitBreakerActive } from '../lib/egressCircuitBreaker';

export const VENUE_CARD_SELECT_COLUMNS = VENUE_CARD_COLUMNS;

export interface VenueCardRecord extends VenueResult {
  category: string;
  avatar_url: string | null;
  placeholder_svg: string;
}

export interface UseVenuesOptions {
  initialSearch?: string;
  pageSize?: number;
  debounceMs?: number;
  enabled?: boolean;
  placeType?: string;
  standbyOnly?: boolean;
  cityFilter?: string | null;
}

function isMissingColumnError(err: any): boolean {
  const code = String(err?.code || '');
  const msg = String(err?.message || err?.details || '').toLowerCase();
  return (
    code === '42703' ||
    code === 'PGRST204' ||
    msg.includes('does not exist') ||
    msg.includes('could not find the')
  );
}

export function mapVenueRowToCard(row: any): VenueCardRecord {
  const name = String(row?.name || 'Unnamed Venue').trim();
  const rawAvatar = row?.avatar_url ?? row?.logo_url ?? null;
  const avatarUrl =
    typeof rawAvatar === 'string' && rawAvatar.trim().length > 0 ? rawAvatar.trim() : null;
  const city = String(row?.city || '').trim();
  const state = String(row?.state || row?.state_province || '').trim();
  const streetAddress = row?.streetAddress || row?.street_address || row?.address || '';
  const fullAddress =
    row?.full_address ||
    row?.fullAddress ||
    [streetAddress, city, state].filter(Boolean).join(', ');
  const parsedLat =
    typeof row?.lat === 'number'
      ? row.lat
      : row?.lat != null && row?.lat !== ''
        ? Number(row.lat)
        : undefined;
  const parsedLng =
    typeof row?.lng === 'number'
      ? row.lng
      : row?.lng != null && row?.lng !== ''
        ? Number(row.lng)
        : undefined;
  const intelList = Array.isArray(row?.intel_entries)
    ? row.intel_entries
    : Array.isArray(row?.intelEntries)
      ? row.intelEntries
      : undefined;

  return {
    id: String(row?.id || `venue_${name.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`),
    name,
    category: String(row?.category || row?.place_type || 'venues'),
    place_type: row?.place_type || row?.category || 'venue',
    avatar_url: avatarUrl,
    placeholder_svg: createMonogramPlaceholderSvg(name, 'venue'),
    city,
    state,
    state_province: state,
    country: row?.country || 'USA',
    address: streetAddress,
    streetAddress,
    fullAddress,
    capacity: row?.capacity,
    payoutRating: row?.payoutRating ?? row?.payout_rating ?? 4.5,
    loadInRating: row?.loadInRating ?? row?.load_in_rating ?? 4.0,
    genreFit: row?.genreFit ?? row?.genre_fit ?? 90,
    lat: Number.isFinite(parsedLat as number) ? parsedLat : undefined,
    lng: Number.isFinite(parsedLng as number) ? parsedLng : undefined,
    contactName: row?.contactName || row?.talent_buyer || row?.buyers,
    contactEmail: row?.contactEmail || row?.booking_email || row?.email,
    contactPhone: row?.contactPhone || row?.phone,
    buyers: row?.buyers || row?.talent_buyer || row?.contactName || '',
    talent_buyer: row?.talent_buyer || row?.buyers,
    email: row?.email || row?.booking_email || row?.contactEmail || '',
    booking_email: row?.booking_email || row?.email,
    phone: row?.phone || row?.contactPhone,
    website: row?.website,
    sound_specs: row?.sound_specs,
    load_in_notes: row?.load_in_notes,
    promoter_id: row?.promoter_id,
    is_standby_open: Boolean(row?.is_standby_open),
    standby_notes: row?.standby_notes,
    is_blacklisted: Boolean(row?.is_blacklisted),
    blacklist_reason: row?.blacklist_reason,
    intel_entries: intelList,
    intelEntries: intelList,
    created_by: row?.created_by,
    updated_by: row?.updated_by,
    updated_at: row?.updated_at,
    deleted_at: row?.deleted_at ?? null,
    operational_status: row?.operational_status ?? null,
    age_policy: row?.age_policy ?? null,
    booking_form_url: row?.booking_form_url ?? null,
    social_links: row?.social_links ?? null,
    contact_verified_at: row?.contact_verified_at ?? null,
    last_show_at: row?.last_show_at ?? null,
    status: row?.status ?? null,
    claim_status: row?.claim_status ?? null,
    metal_friendly: typeof row?.metal_friendly === 'boolean' ? row.metal_friendly : null,
    needs_enrichment: typeof row?.needs_enrichment === 'boolean' ? row.needs_enrichment : null,
    is_locked: Boolean(row?.is_locked),
    locked_by: row?.locked_by ?? null,
    claimed_by: row?.claimed_by ?? row?.claimed_by_user_id ?? null,
    source: row?.source || 'blackbook',
    displayText:
      row?.displayText ||
      `${name}${city ? ` • ${city}${state ? `, ${state}` : ''}` : ''}${row?.capacity ? ` (Cap: ${row.capacity})` : ''}`,
  };
}

export async function queryPaginatedVenues(params: {
  search?: string;
  page?: number;
  pageSize?: number;
  placeType?: string;
  standbyOnly?: boolean;
  cityFilter?: string | null;
  includeDeleted?: boolean;
}): Promise<{ venues: VenueCardRecord[]; hasMore: boolean }> {
  const {
    search = '',
    page = 0,
    pageSize = 30,
    placeType,
    standbyOnly = false,
    cityFilter,
    includeDeleted = false,
  } = params;
  const from = Math.max(0, page * pageSize);
  const to = from + pageSize - 1;
  const cleanSearch = search.trim().replace(/[%_]/g, '');

  if (isEgressCircuitBreakerActive()) {
    try {
      const stored = await venuesStore.getItem<any>('nexus_master_venues');
      const rawList: any[] = stored ? (typeof stored === 'string' ? JSON.parse(stored) : stored) : [];
      if (Array.isArray(rawList)) {
        const needle = cleanSearch.toLowerCase();
        const cityNeedle = (cityFilter || '').trim().toLowerCase();
        const filtered = rawList
          .filter((row) => {
            if (!row || (!includeDeleted && row.deleted_at)) return false;
            if (standbyOnly && !row.is_standby_open) return false;
            if (placeType && (placeType === 'studio' || placeType === 'rehearsal') && row.place_type !== placeType) {
              return false;
            }
            if (cityNeedle && !String(row.city || '').toLowerCase().includes(cityNeedle)) {
              return false;
            }
            if (needle) {
              const hay = `${row.name || ''} ${row.city || ''} ${row.state_province || row.state || ''}`.toLowerCase();
              if (!hay.includes(needle)) return false;
            }
            return true;
          })
          .sort((a, b) => String(a?.name || '').localeCompare(String(b?.name || '')));
        const pageSlice = filtered.slice(from, to + 1).map(mapVenueRowToCard);
        return {
          venues: pageSlice,
          hasMore: from + pageSlice.length < filtered.length,
        };
      }
    } catch (_) {}
    return { venues: [], hasMore: false };
  }

  const cacheKey = `venues:page:${page}:size:${pageSize}:q:${cleanSearch.toLowerCase()}:pt:${placeType || ''}:sb:${standbyOnly ? 1 : 0}:city:${(cityFilter || '').trim().toLowerCase()}:del:${includeDeleted ? 1 : 0}`;

  return cachedSupabaseQuery(
    cacheKey,
    async () => {
      const buildQuery = (columns: string, withExtendedFilters: boolean) => {
        let qb = supabase
          .from('venues')
          .select(columns)
          .order('name', { ascending: true })
          .range(from, to);

        if (withExtendedFilters && !includeDeleted) {
          qb = qb.is('deleted_at', null);
        }
        if (withExtendedFilters && standbyOnly) {
          qb = qb.eq('is_standby_open', true);
        }
        if (withExtendedFilters && placeType && (placeType === 'studio' || placeType === 'rehearsal')) {
          qb = qb.eq('place_type', placeType);
        }
        if (cityFilter && cityFilter.trim()) {
          qb = qb.ilike('city', cityFilter.trim());
        }
        if (cleanSearch.length > 0) {
          qb = qb.or(
            `name.ilike.%${cleanSearch}%,city.ilike.%${cleanSearch}%,state_province.ilike.%${cleanSearch}%`
          );
        }
        return qb;
      };

      // 1. Primary: Query Supabase `venues` table with explicit column selection & deleted_at IS NULL
      let { data, error } = await buildQuery(VENUE_CARD_COLUMNS, true);
      if (error && isMissingColumnError(error)) {
        const fallbackRes = await buildQuery(VENUE_BASE_COLUMNS, false);
        data = fallbackRes.data;
        error = fallbackRes.error;
      }

      if (!error && Array.isArray(data)) {
        const venues = data.map(mapVenueRowToCard);
        return {
          venues,
          hasMore: data.length >= pageSize,
        };
      }

      // 2. Fallback: Paginated server query via getAllBlackBookVenues
      const serverVenues = await getAllBlackBookVenues({
        query: cleanSearch,
        page,
        pageSize,
      });
      const mapped = serverVenues.map(mapVenueRowToCard);
      return {
        venues: mapped,
        hasMore: mapped.length >= pageSize,
      };
    },
    5 * 60_000,
    (res) => Boolean(res && Array.isArray(res.venues) && res.venues.length > 0)
  );
}

export async function queryDeletedVenues(limit = 50): Promise<VenueCardRecord[]> {
  if (isEgressCircuitBreakerActive()) {
    return [];
  }
  try {
    const { data, error } = await supabase
      .from('venues')
      .select(VENUE_CARD_COLUMNS)
      .not('deleted_at', 'is', null)
      .order('deleted_at', { ascending: false })
      .limit(limit);

    if (!error && Array.isArray(data)) {
      return data.map(mapVenueRowToCard);
    }
  } catch (_) {}
  return [];
}

export function useVenues(options: UseVenuesOptions = {}) {
  const {
    initialSearch = '',
    pageSize = 30,
    debounceMs = 300,
    enabled = true,
    placeType,
    standbyOnly = false,
    cityFilter = null,
  } = options;

  const [searchQuery, setSearchQuery] = useState(initialSearch);
  const [debouncedQuery, setDebouncedQuery] = useState(initialSearch.trim());
  const [venues, setVenues] = useState<VenueCardRecord[]>([]);
  const [page, setPage] = useState(0);
  const [hasMore, setHasMore] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const requestIdRef = useRef(0);

  // 300ms debounce on search input
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQuery(searchQuery.trim());
      setPage(0);
    }, debounceMs);
    return () => clearTimeout(timer);
  }, [searchQuery, debounceMs]);

  const fetchPage = useCallback(
    async (targetPage: number, queryStr: string, append: boolean) => {
      if (!enabled) return;
      const reqId = ++requestIdRef.current;
      setLoading(true);
      setError(null);

      try {
        const result = await queryPaginatedVenues({
          search: queryStr,
          page: targetPage,
          pageSize,
          placeType,
          standbyOnly,
          cityFilter,
        });
        if (reqId !== requestIdRef.current) return;

        setVenues((prev) => {
          if (!append) return result.venues;
          const seen = new Set(prev.map((v) => v.id));
          const merged = [...prev];
          result.venues.forEach((v) => {
            if (!seen.has(v.id)) {
              seen.add(v.id);
              merged.push(v);
            }
          });
          return merged;
        });
        setHasMore(result.hasMore);
      } catch (err: any) {
        if (reqId === requestIdRef.current) {
          setError(err?.message || 'Failed to load venues');
        }
      } finally {
        if (reqId === requestIdRef.current) {
          setLoading(false);
        }
      }
    },
    [enabled, pageSize, placeType, standbyOnly, cityFilter]
  );

  useEffect(() => {
    fetchPage(0, debouncedQuery, false);
  }, [debouncedQuery, fetchPage]);

  const loadMore = useCallback(async () => {
    if (loading || !hasMore) return;
    const nextPage = page + 1;
    setPage(nextPage);
    await fetchPage(nextPage, debouncedQuery, true);
  }, [loading, hasMore, page, debouncedQuery, fetchPage]);

  const refresh = useCallback(async () => {
    setPage(0);
    await fetchPage(0, debouncedQuery, false);
  }, [debouncedQuery, fetchPage]);

  return {
    venues,
    setVenues,
    loading,
    error,
    hasMore,
    page,
    searchQuery,
    setSearchQuery,
    debouncedQuery,
    loadMore,
    refresh,
  };
}
