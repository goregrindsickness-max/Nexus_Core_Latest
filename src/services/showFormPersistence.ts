import { Show } from '../types';
import {
  getSupabase,
  executeWithSchemaResilience,
  sanitizeShowForDb,
  ensureShowFlyerUploaded,
  ensureUUID,
  generateUUID,
  ensureValidSupabaseAuthSession,
  enqueueOfflineAction,
} from '../supabase';
import { invalidateSupabaseQueryCache } from '../lib/supabaseQueryCache';
import { useShowsStore } from '../store/useShowsStore';
import { DraftImportedStop } from '../components/portals/Band/ItineraryImporterDrawer';
import { normalizeCountryCode } from '../constants/location';
import { normalizeCurrencyCode } from '../utils/localePreferences';

export interface SaveShowFromFormOptions {
  payload: any;
  activeBandId?: string;
  userId?: string;
  setShows: React.Dispatch<React.SetStateAction<Show[]>>;
  addLog?: (msg: string) => void;
  triggerNotification?: (msg: string, subMsg?: string) => void;
}

export async function saveShowFromForm({
  payload,
  activeBandId,
  userId,
  setShows,
  addLog,
  triggerNotification,
}: SaveShowFromFormOptions): Promise<Show> {
  const showId = ensureUUID(payload.id || generateUUID());
  const timestamp = payload.created_at || new Date().toISOString();
  const isPublished =
    payload.is_published !== undefined
      ? Boolean(payload.is_published)
      : payload.publication_status === 'public_announced';
  const publicationStatus =
    payload.publication_status || (isPublished ? 'public_announced' : 'embargoed_private');

  const resolvedGuarantee =
    payload.guarantee_amount !== undefined ? Number(payload.guarantee_amount) : Number(payload.revenue || 0);

  const newShow: Show = {
    id: showId,
    created_at: timestamp,
    name: payload.name,
    show_name: payload.show_name || payload.festival_name || payload.name,
    venue: payload.venue || payload.name,
    venue_name: payload.venue_name || payload.name,
    festival_name: payload.festival_name || undefined,
    date: payload.date,
    show_date: payload.date,
    status: payload.status || 'Active',
    is_published: isPublished,
    publication_status: publicationStatus,
    revenue: resolvedGuarantee,
    show_type: payload.show_type || 'headliner',
    band_id: payload.band_id || activeBandId || 'b1',
    is_community_submitted: Boolean(payload.is_community_submitted),
    external_ticket_url: payload.external_ticket_url || undefined,
    ticket_url: payload.ticket_url || payload.external_ticket_url || undefined,
    price: payload.price,
    presale_price: payload.presale_price,
    day_of_show_price: payload.day_of_show_price,
    ticket_tiers: Array.isArray(payload.ticket_tiers) ? payload.ticket_tiers : undefined,

    event_scope: payload.event_scope,
    tour_id: payload.tour_id,
    venue_address: payload.venue_address,
    city: payload.city,
    state_province: payload.state_province,
    country: payload.country ? normalizeCountryCode(payload.country) || payload.country : undefined,
    promoter_contact: payload.promoter_contact,
    load_in_time: payload.load_in_time,
    doors_time: payload.doors_time,
    set_time: payload.set_time,
    curfew_time: payload.curfew_time,
    venue_cut_percentage: payload.venue_cut_percentage,
    guarantee_amount: resolvedGuarantee,
    currency: payload.currency ? normalizeCurrencyCode(payload.currency) : undefined,
    settlement_currency: payload.settlement_currency
      ? normalizeCurrencyCode(payload.settlement_currency)
      : payload.currency
        ? normalizeCurrencyCode(payload.currency)
        : undefined,
    tax_rate: payload.tax_rate,
    tax_inclusive: payload.tax_inclusive !== undefined ? Boolean(payload.tax_inclusive) : undefined,
    timezone: typeof payload.timezone === 'string' && payload.timezone.trim() ? payload.timezone.trim() : undefined,
    expected_attendance: payload.expected_attendance,
    guest_list: payload.guest_list,
    additional_notes: payload.additional_notes,
    merch_space_fee: payload.merch_space_fee,
    seller_cost: payload.seller_cost,
    tables_provided: payload.tables_provided,
    hanging_grids_provided: payload.hanging_grids_provided,
    shore_power: payload.shore_power,
    parking_arrangements: payload.parking_arrangements,
    age_restriction: payload.age_restriction,
    wifi_network: payload.wifi_network,
    wifi_password: payload.wifi_password,
    merch_call_time: payload.merch_call_time,
    soundcheck_time: payload.soundcheck_time,
    dinner_arrangements: payload.dinner_arrangements,
    local_food_notes: payload.local_food_notes,
    emergency_medical_info: payload.emergency_medical_info,
    local_pharmacy_info: payload.local_pharmacy_info,
    audio_production_requirements: payload.audio_production_requirements,
    stage_backline_requirements: payload.stage_backline_requirements,
    stage_name: payload.stage_name,
    time_slot: payload.time_slot,
    support_lineup: payload.support_lineup,
    ...(payload.genre ? { genre: payload.genre } : {}),
    ...(payload.tour_group_slug ? { tour_group_slug: payload.tour_group_slug } : {}),
    share_earn_enabled: Boolean(payload.share_earn_enabled),
    share_earn_commission_pct: Number(payload.share_earn_commission_pct) || 5,
    ...(userId ? { created_by: ensureUUID(userId) } : {}),
  };

  if (payload.id) {
    setShows((prev) => prev.map((s) => (s.id === payload.id || ensureUUID(s.id) === showId ? newShow : s)));
    addLog?.(`Updated scheduled show: ${newShow.name}`);
    triggerNotification?.('Show updated successfully!');
  } else {
    setShows((prev) => [newShow, ...prev]);
    addLog?.(`Tour date scheduled: ${newShow.name}`);
    triggerNotification?.('New show scheduled!');
  }

  const writeExtendedSyncState = (pending: boolean, errorMsg?: string) => {
    try {
      const existing = localStorage.getItem('nexus_core_shows_extended');
      const localStorageShowsMap = existing ? JSON.parse(existing) : {};
      localStorageShowsMap[showId] = {
        ...(localStorageShowsMap[showId] || {}),
        ...newShow,
        _pendingCloudSync: pending,
        ...(pending
          ? { _lastSyncError: errorMsg || 'Pending cloud sync' }
          : { _syncedToCloudAt: new Date().toISOString() }),
      };
      if (!pending) {
        delete localStorageShowsMap[showId]._lastSyncError;
      }
      localStorage.setItem('nexus_core_shows_extended', JSON.stringify(localStorageShowsMap));
      if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
        window.dispatchEvent(new CustomEvent('COMMUNITY_SHOWS_SYNC_STATUS_CHANGED'));
      }
    } catch {
      // ignore storage errors
    }
  };

  writeExtendedSyncState(true, 'Awaiting cloud sync');

  const supabase = getSupabase();
  if (supabase) {
    const session = await ensureValidSupabaseAuthSession(supabase);
    const creatorUuid = ensureUUID(
      session?.user?.id || userId || newShow.band_id || activeBandId || '00000000-0000-4000-a000-000000000000'
    );
    const showForDb: any = {
      ...newShow,
      id: showId,
      creator_id: creatorUuid,
      created_by: creatorUuid,
    };
    const uploadedShow = await ensureShowFlyerUploaded(
      { ...showForDb, ...(payload.flyer_url ? { flyer_url: payload.flyer_url } : {}) },
      showForDb.creator_id
    );
    const prunedDbShow = sanitizeShowForDb(uploadedShow);

    if (!session) {
      enqueueOfflineAction({
        id: generateUUID(),
        table: 'shows',
        action: payload.id ? 'update' : 'upsert',
        payload: prunedDbShow,
        eqFilters: payload.id ? [{ column: 'id', value: showForDb.id }] : [],
        timestamp: new Date().toISOString(),
      });
      writeExtendedSyncState(true, 'Sign in required to sync show to cloud');
      addLog?.('Database session invalid. Show cached locally & queued for cloud sync.');
      triggerNotification?.(`"${newShow.name}" saved locally (pending sync) — sign in to publish to cloud.`);
      return newShow;
    }

    const { error: dbErr } = await executeWithSchemaResilience(async (dbPayload) => {
      if (payload.id) {
        return await supabase.from('shows').update(dbPayload).eq('id', dbPayload.id || showForDb.id);
      }
      return await supabase.from('shows').upsert([dbPayload], { onConflict: 'id' });
    }, prunedDbShow);

    if (dbErr) {
      enqueueOfflineAction({
        id: generateUUID(),
        table: 'shows',
        action: payload.id ? 'update' : 'upsert',
        payload: prunedDbShow,
        eqFilters: payload.id ? [{ column: 'id', value: showForDb.id }] : [],
        timestamp: new Date().toISOString(),
      });
      writeExtendedSyncState(true, dbErr.message || 'Database sync failed');
      addLog?.(`Database sync issue (queued for retry): ${dbErr.message}`);
      triggerNotification?.(`"${newShow.name}" saved locally (pending sync): ${dbErr.message}`);
    } else {
      writeExtendedSyncState(false);
      addLog?.('Show coordinates successfully synchronized to live cloud.');
    }
    invalidateSupabaseQueryCache('shows:');
    useShowsStore.getState().invalidateShows('community');
  } else {
    triggerNotification?.(`"${newShow.name}" saved locally (pending sync) — cloud client unavailable.`);
  }

  return newShow;
}

export async function batchImportShowsFromStops({
  selectedStops,
  activeBandId,
  userId,
  setShows,
  addLog,
  triggerNotification,
}: {
  selectedStops: DraftImportedStop[];
  activeBandId?: string;
  userId?: string;
  setShows: React.Dispatch<React.SetStateAction<Show[]>>;
  addLog?: (msg: string) => void;
  triggerNotification?: (msg: string, subMsg?: string) => void;
}): Promise<Show[]> {
  if (!selectedStops || selectedStops.length === 0) return [];
  const nowIso = new Date().toISOString();
  const createdShows: Show[] = selectedStops.map((stop, idx) => {
    const id = ensureUUID(`imported-${Date.now()}-${idx}-${stop.date}-${stop.city}`);
    const venueDisplay = (stop.matchedVenue?.name || stop.venue_name || stop.city || 'Imported Tour Stop').trim();
    return {
      id,
      created_at: nowIso,
      name: venueDisplay,
      venue: venueDisplay,
      venue_id: stop.matchedVenue?.id,
      date: stop.date || new Date().toISOString().split('T')[0],
      city: stop.city || '',
      state_province: stop.state_province || '',
      country: stop.country ? (normalizeCountryCode(stop.country) || stop.country) : '',
      status: 'Active',
      show_type: 'tour date',
      band_id: activeBandId || 'b1',
      venue_lat: stop.matchedVenue?.lat,
      venue_lng: stop.matchedVenue?.lng,
      additional_notes: stop.notes || '',
      is_published: true,
      publication_status: 'public_announced',
    };
  });

  setShows((prev) => [...createdShows, ...prev]);
  triggerNotification?.(`Imported ${createdShows.length} ${createdShows.length === 1 ? 'show' : 'shows'} into schedule.`);
  addLog?.(`Batch imported ${createdShows.length} shows via Smart Importer.`);

  const sb = getSupabase();
  if (sb) {
    const session = await ensureValidSupabaseAuthSession(sb);
    const uploadedFlyerCache = new Map<string, string>();
    for (const sh of createdShows) {
      const creatorUuid = ensureUUID(
        session?.user?.id || userId || sh.band_id || activeBandId || '00000000-0000-4000-a000-000000000000'
      );
      let preparedShow: any = {
        ...sh,
        creator_id: creatorUuid,
        created_by: creatorUuid,
      };
      const rawFlyer = typeof preparedShow.flyer_url === 'string' ? preparedShow.flyer_url.trim() : '';
      if (rawFlyer && rawFlyer.startsWith('data:')) {
        if (uploadedFlyerCache.has(rawFlyer)) {
          preparedShow.flyer_url = uploadedFlyerCache.get(rawFlyer);
        } else {
          preparedShow = await ensureShowFlyerUploaded(preparedShow, preparedShow.creator_id);
          if (preparedShow.flyer_url && !String(preparedShow.flyer_url).startsWith('data:')) {
            uploadedFlyerCache.set(rawFlyer, preparedShow.flyer_url);
          }
        }
      }
      const dbPayload = sanitizeShowForDb(preparedShow);
      if (session) {
        await executeWithSchemaResilience(
          async (p) => await sb.from('shows').upsert([p], { onConflict: 'id' }),
          dbPayload
        );
      } else {
        enqueueOfflineAction({
          id: generateUUID(),
          table: 'shows',
          action: 'upsert',
          payload: dbPayload,
          eqFilters: [{ column: 'id', value: dbPayload.id }],
          timestamp: new Date().toISOString(),
        });
      }
    }
    invalidateSupabaseQueryCache('shows:');
  }

  return createdShows;
}
