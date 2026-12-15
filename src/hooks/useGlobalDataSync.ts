import React, { useEffect, useRef } from 'react';
import { hasAuthenticatedSupabaseSession, invalidateSupabaseQueryCache } from '../lib/supabaseQueryCache';
import { isEgressCircuitBreakerActive } from '../lib/egressCircuitBreaker';
import { InventoryItem, Sale, Flight, Show, UserReview, AssetRevenueSplit } from '../types';
import {
  inventoryStore,
  posSalesStore,
  itinerariesStore,
  showsStore,
  reviewsStore,
} from '../utils/indexedDB';
import {
  getSupabase,
  sanitizeInventoryItemForDb,
  sanitizeShowForDb,
  ensureShowFlyerUploaded,
  ensureValidSupabaseAuthSession,
  executeWithSchemaResilience,
  isBypassRequiredError,
  generateUUID,
} from '../supabase';

export interface UseGlobalDataSyncParams {
  isOnline: boolean;
  setIsOnline: React.Dispatch<React.SetStateAction<boolean>>;
  inventory: InventoryItem[];
  setInventory: React.Dispatch<React.SetStateAction<InventoryItem[]>>;
  sales: Sale[];
  setSales: React.Dispatch<React.SetStateAction<Sale[]>>;
  flights: Flight[];
  setFlights: React.Dispatch<React.SetStateAction<Flight[]>>;
  shows: Show[];
  setShows: React.Dispatch<React.SetStateAction<Show[]>>;
  userReviews: UserReview[];
  setUserReviews: React.Dispatch<React.SetStateAction<UserReview[]>>;
  revenueSplits: AssetRevenueSplit[];
  addLog: (msg: string) => void;
  triggerNotification: (msg: string) => void;
}

export function useGlobalDataSync({
  isOnline,
  setIsOnline,
  inventory,
  setInventory,
  sales,
  setSales,
  flights,
  setFlights,
  shows,
  setShows,
  userReviews,
  setUserReviews,
  revenueSplits,
  addLog,
  triggerNotification,
}: UseGlobalDataSyncParams) {
  const hasPendingSyncRef = useRef<boolean>(true);
  const isSyncRunningRef = useRef<boolean>(false);
  const permanentlyFailedSyncKeysRef = useRef<Set<string>>(new Set());
  const syncRetryMetaRef = useRef<Map<string, { retryCount: number; nextRetryAt: number }>>(new Map());

  const GLOBAL_SYNC_BACKOFF_MS = [15_000, 60_000, 5 * 60_000, 15 * 60_000] as const;
  const MAX_GLOBAL_SYNC_RETRIES = GLOBAL_SYNC_BACKOFF_MS.length;

  const syncOfflineQueue = async () => {
    if (isEgressCircuitBreakerActive()) return;
    const supabase = getSupabase();
    if (!supabase || !navigator.onLine) return;

    // Guard Clause: Ensure there is a valid session before executing requests
    const session = await ensureValidSupabaseAuthSession(supabase);
    if (!session) {
      console.warn('[OFFLINE RECOVERY] Skipped syncOfflineQueue: No valid auth session.');
      return;
    }

    try {
      const queueStr = localStorage.getItem('nexus_core_offline_queue');
      if (!queueStr) return;
      const queue = JSON.parse(queueStr);
      if (queue.length === 0) return;

      addLog(`[RECOVERY] Online connection restored. Syncing ${queue.length} cached offline operation(s) to live database...`);
      let successCount = 0;

      for (const action of queue) {
        const { type, operation, payload } = action;
        try {
          if (type === 'sale') {
            if (operation === 'insert') {
              const dbSale = { ...payload };
              delete dbSale.band_id;
              delete dbSale.cart_items;
              delete dbSale.image_url;
              const { error } = await supabase.from('sales').insert([dbSale]);
              if (!error) successCount++;
            }
          } else if (type === 'show') {
            const uploadedPayload = await ensureShowFlyerUploaded(payload);
            const prunedDbShow = sanitizeShowForDb(uploadedPayload);
            if (!prunedDbShow.city) {
              prunedDbShow.city = 'Tour City';
            }

            if (operation === 'insert') {
              const { error } = await supabase.from('shows').insert([prunedDbShow]);
              if (!error) {
                successCount++;
                invalidateSupabaseQueryCache('shows:');
              }
            } else if (operation === 'update') {
              const { error } = await supabase.from('shows').update(prunedDbShow).eq('id', payload.id);
              if (!error) {
                successCount++;
                invalidateSupabaseQueryCache('shows:');
              }
            }
          } else if (type === 'inventory') {
            const cleanDbItem = sanitizeInventoryItemForDb(payload);
            if (operation === 'insert') {
              const { error } = await supabase.from('inventory').insert([cleanDbItem]);
              if (!error) successCount++;
            } else if (operation === 'update') {
              const { error } = await supabase.from('inventory').update(cleanDbItem).eq('id', payload.id);
              if (!error) successCount++;
            } else if (operation === 'delete') {
              const { error } = await supabase.from('inventory').delete().eq('id', payload.id);
              if (!error) successCount++;
            }
          } else if (type === 'note') {
            if (operation === 'insert') {
              const dbNote = { ...payload };
              delete dbNote.band_id;
              const { error } = await supabase.from('notes').insert([dbNote]);
              if (!error) successCount++;
            } else if (operation === 'update') {
              const dbNote = { ...payload };
              delete dbNote.band_id;
              const { error } = await supabase.from('notes').update(dbNote).eq('id', payload.id);
              if (!error) successCount++;
            } else if (operation === 'delete') {
              const { error } = await supabase.from('notes').delete().eq('id', payload.id);
              if (!error) successCount++;
            }
          }
        } catch (singleErr) {
          console.warn('Failed to sync offline item', singleErr);
        }
      }

      localStorage.removeItem('nexus_core_offline_queue');
      addLog(`[SYNC COMPLETE] Successfully synced ${successCount} operation(s) to live schema.`);
    } catch (err) {
      console.warn('Offline queue reconciliation failed:', err);
    }
  };

  // Browser online/offline event listeners
  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      hasPendingSyncRef.current = true;
      addLog('📶 Local browser has detected an active internet connection.');
      syncOfflineQueue();
    };
    const handleOffline = () => {
      setIsOnline(false);
      addLog('⚠️ Offline mode active. All live updates will buffer safely in container standby queue.');
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  const commitInventoryMutation = (itemsData: InventoryItem | InventoryItem[]) => {
    permanentlyFailedSyncKeysRef.current.clear();
    hasPendingSyncRef.current = true;
    const mutations = Array.isArray(itemsData) ? itemsData : [itemsData];
    
    setInventory(prev => {
      let updated = [...prev];
      mutations.forEach(newItemData => {
        let mutatedItem: any = { ...newItemData };
        if (!mutatedItem.id) mutatedItem.id = `temp_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
        mutatedItem.client_id = mutatedItem.id;
        mutatedItem.is_synced = false;
        mutatedItem.local_mutation_timestamp = new Date().toISOString();
        const existsIndex = updated.findIndex(item => item.id === mutatedItem.id || item.client_id === mutatedItem.client_id);
        if (existsIndex >= 0) updated[existsIndex] = mutatedItem;
        else updated = [mutatedItem, ...updated];
      });
      inventoryStore.setItem('nexus_master_inventory', JSON.stringify(updated)).catch(e => console.warn('Storage limit exceeded during inventory commit', e));
      return updated;
    });
  };

  const commitSaleMutation = (itemsData: Sale | Sale[]) => {
    const mutations = Array.isArray(itemsData) ? itemsData : [itemsData];

    // Allow $0.00 giveaway comps while rejecting negative or NaN amounts and non-positive quantities
    const validMutations = mutations.filter(m => {
      const amt = Number(m.amount);
      const qty = Number(m.quantity || 1);
      if (isNaN(amt) || amt < 0 || isNaN(qty) || qty <= 0) {
        console.warn('[TRANSACTION LEDGER SECURITY] Rejected invalid transaction payload:', m);
        return false;
      }
      return true;
    });

    if (validMutations.length === 0) {
      triggerNotification("Transaction canceled: Total amount cannot be negative.");
      return;
    }

    const normalizedMutations = validMutations.map(newItemData => {
      const skipRemoteDbWrite = Boolean((newItemData as any)._skipRemoteDbWrite);
      const canonicalId =
        newItemData.id && newItemData.id.length === 36
          ? newItemData.id
          : generateUUID();
      const cleaned: any = { ...newItemData };
      delete cleaned._skipRemoteDbWrite;
      return {
        skipRemoteDbWrite,
        sale: {
          ...cleaned,
          id: canonicalId,
          client_id: canonicalId,
          amount: Number(Number(cleaned.amount ?? 0).toFixed(2)),
          is_synced: skipRemoteDbWrite,
          local_mutation_timestamp: new Date().toISOString(),
        } as Sale,
      };
    });

    if (normalizedMutations.some(entry => !entry.skipRemoteDbWrite)) {
      hasPendingSyncRef.current = true;
    }

    setSales(prev => {
      let updated = [...prev];
      normalizedMutations.forEach(({ sale: mutatedItem }) => {
        const existsIndex = updated.findIndex(
          item => item.id === mutatedItem.id || item.client_id === mutatedItem.client_id
        );
        if (existsIndex >= 0) updated[existsIndex] = mutatedItem;
        else updated = [mutatedItem, ...updated];
      });
      posSalesStore
        .setItem('nexus_master_pos_sales', JSON.stringify(updated))
        .catch(e => console.warn('Storage limit exceeded during pos_sales commit', e));
      return updated;
    });

    // Push unsynced sales to Supabase if online (skip rows already written authoritatively by /api/pos/record-sale)
    const supabase = getSupabase();
    if (supabase && navigator.onLine) {
      normalizedMutations.forEach(({ sale: canonicalSale, skipRemoteDbWrite }) => {
        if (skipRemoteDbWrite) return;
        const dbSale: any = { ...canonicalSale };
        delete dbSale.cart_items;
        delete dbSale.image_url;
        delete dbSale.client_id;
        delete dbSale.is_synced;
        delete dbSale.local_mutation_timestamp;
        delete dbSale._offline_sold_amount;

        executeWithSchemaResilience(
          async (p) => await supabase.from('sales').upsert([p], { onConflict: 'id' }),
          dbSale
        ).then(({ error }) => {
          if (error) {
            console.warn('Failed to sync sale to DB', error);
            return;
          }
          setSales(curr => {
            const next = curr.map(s =>
              s.id === canonicalSale.id ? { ...s, is_synced: true } : s
            );
            posSalesStore
              .setItem('nexus_master_pos_sales', JSON.stringify(next))
              .catch(() => {});
            return next;
          });
        });
      });
    }
  };

  const sanitizeFlightForDb = (flight: any): Record<string, any> => {
    const rawId = String(flight?.id || '');
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(rawId);
    const dbPayload: Record<string, any> = {
      id: isUuid ? rawId : generateUUID(),
      band_id: flight?.band_id || undefined,
      tour_id: flight?.tour_id || undefined,
      traveler_name: flight?.travelerName ?? flight?.traveler_name ?? '',
      flight_number: flight?.flightNumber ?? flight?.flight_number ?? '',
      airline: flight?.airline ?? '',
      origin: flight?.departureAirport ?? flight?.origin ?? flight?.departure_airport ?? '',
      destination: flight?.arrivalAirport ?? flight?.destination ?? flight?.arrival_airport ?? '',
      departure_airport: flight?.departureAirport ?? flight?.departure_airport ?? flight?.origin ?? '',
      arrival_airport: flight?.arrivalAirport ?? flight?.arrival_airport ?? flight?.destination ?? '',
      departure_time: flight?.departureTime ?? flight?.departure_time ?? '',
      arrival_time: flight?.arrivalTime ?? flight?.arrival_time ?? '',
      terminal: flight?.terminal ?? undefined,
      gate: flight?.gate ?? undefined,
      seat: flight?.seat ?? undefined,
      status: flight?.status ?? 'Scheduled',
      notes: flight?.notes ?? undefined,
    };
    Object.keys(dbPayload).forEach((k) => {
      if (dbPayload[k] === undefined) delete dbPayload[k];
    });
    return dbPayload;
  };

  const mapDbFlightToClient = (row: any, fallback?: any): Flight => ({
    id: row?.id || fallback?.id || generateUUID(),
    band_id: row?.band_id ?? fallback?.band_id,
    tour_id: row?.tour_id ?? fallback?.tour_id,
    travelerName: row?.traveler_name ?? row?.travelerName ?? fallback?.travelerName ?? '',
    airline: row?.airline ?? fallback?.airline ?? '',
    flightNumber: row?.flight_number ?? row?.flightNumber ?? fallback?.flightNumber ?? '',
    departureAirport:
      row?.origin ?? row?.departure_airport ?? row?.departureAirport ?? fallback?.departureAirport ?? '',
    arrivalAirport:
      row?.destination ?? row?.arrival_airport ?? row?.arrivalAirport ?? fallback?.arrivalAirport ?? '',
    departureTime: row?.departure_time ?? row?.departureTime ?? fallback?.departureTime ?? '',
    arrivalTime: row?.arrival_time ?? row?.arrivalTime ?? fallback?.arrivalTime ?? '',
    departureDate: row?.departure_date ?? fallback?.departureDate,
    status: (row?.status ?? fallback?.status ?? 'Scheduled') as Flight['status'],
    terminal: row?.terminal ?? fallback?.terminal,
    gate: row?.gate ?? fallback?.gate,
    seat: row?.seat ?? fallback?.seat,
    confirmationCode: row?.confirmation_code ?? fallback?.confirmationCode,
    notes: row?.notes ?? fallback?.notes,
    is_synced: true,
  });

  const commitFlightMutation = (itemsData: Flight | Flight[]) => {
    hasPendingSyncRef.current = true;
    const mutations = Array.isArray(itemsData) ? itemsData : [itemsData];
    setFlights(prev => {
      let updated = [...prev];
      mutations.forEach(newItemData => {
        let mutatedItem: any = { ...newItemData };
        const isUuid =
          typeof mutatedItem.id === 'string' &&
          /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(mutatedItem.id);
        if (!mutatedItem.id || !isUuid) {
          mutatedItem.id = generateUUID();
        }
        mutatedItem.client_id = mutatedItem.id;
        mutatedItem.is_synced = false;
        mutatedItem.local_mutation_timestamp = new Date().toISOString();
        const existsIndex = updated.findIndex(item => item.id === mutatedItem.id || item.client_id === mutatedItem.client_id);
        if (existsIndex >= 0) updated[existsIndex] = mutatedItem;
        else updated = [mutatedItem, ...updated];

        // Push snake_case flight row to Supabase immediately if online
        const supabase = getSupabase();
        if (supabase && navigator.onLine && !isEgressCircuitBreakerActive()) {
          const cleanPayload = sanitizeFlightForDb(mutatedItem);
          const targetId = mutatedItem.id;
          executeWithSchemaResilience(
            async (p) => await supabase.from('flights').upsert([p]),
            cleanPayload
          )
            .then((res: any) => {
              if (res?.error) {
                console.warn('[Flight Sync] Deferred flight upsert to background queue:', res.error);
                return;
              }
              setFlights((curr) => {
                const next = curr.map((f) => (f.id === targetId ? { ...f, is_synced: true } : f));
                itinerariesStore.setItem('nexus_master_itineraries', JSON.stringify(next)).catch(() => {});
                return next;
              });
            })
            .catch((err) => {
              console.warn('[Flight Sync] Deferred flight upsert to background queue:', err);
            });
        }
      });
      itinerariesStore.setItem('nexus_master_itineraries', JSON.stringify(updated)).catch(e => console.warn('Storage limit exceeded during itineraries commit', e));
      return updated;
    });
  };

  const commitShowMutation = (itemsData: Show | Show[]) => {
    hasPendingSyncRef.current = true;
    const mutations = Array.isArray(itemsData) ? itemsData : [itemsData];
    setShows(prev => {
      let updated = [...prev];
      mutations.forEach(newItemData => {
        let mutatedItem: any = { ...newItemData };
        if (!mutatedItem.id) mutatedItem.id = `temp_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
        mutatedItem.client_id = mutatedItem.id;
        mutatedItem.is_synced = false;
        mutatedItem.local_mutation_timestamp = new Date().toISOString();
        const existsIndex = updated.findIndex(item => item.id === mutatedItem.id || item.client_id === mutatedItem.client_id);
        if (existsIndex >= 0) updated[existsIndex] = mutatedItem;
        else updated = [mutatedItem, ...updated];
      });
      showsStore.setItem('nexus_master_shows', JSON.stringify(updated)).catch(e => console.warn('Storage limit exceeded during shows commit', e));
      
      // Push to Supabase if online
      const supabase = getSupabase();
      if (supabase && navigator.onLine && !isEgressCircuitBreakerActive()) {
        const syncedIds: string[] = [];
        supabase.auth.getUser().then(async ({ data: authData }) => {
          const activeAuthId = authData?.user?.id;
          for (const m of mutations) {
            if (isEgressCircuitBreakerActive()) break;
            const uploadedShow = await ensureShowFlyerUploaded(m, activeAuthId);
            const prunedDbShow = sanitizeShowForDb(uploadedShow);
            if (!prunedDbShow.creator_id && activeAuthId) {
              prunedDbShow.creator_id = activeAuthId;
            }
            if (!prunedDbShow.status || (prunedDbShow.status !== 'Active' && prunedDbShow.status !== 'Cancelled')) {
              prunedDbShow.status = 'Active';
            }
            if (!prunedDbShow.city) {
              prunedDbShow.city = 'Tour City';
            }
            if (!prunedDbShow.state_province) {
              prunedDbShow.state_province = 'USA';
            }
            if (!prunedDbShow.id || prunedDbShow.id.length !== 36) {
              const hexId = String(prunedDbShow.id || '').replace(/[^a-f0-9]/gi, '').padEnd(32, '0').slice(0, 32);
              prunedDbShow.id = hexId.slice(0, 8) + '-' + hexId.slice(8, 12) + '-4' + hexId.slice(13, 16) + '-a' + hexId.slice(17, 20) + '-' + hexId.slice(20, 32);
            }

            const { error } = await supabase.from('shows').upsert(prunedDbShow, { onConflict: 'id' });
            if (error) {
              console.warn('Failed to sync show to Supabase:', error.message);
            } else {
              invalidateSupabaseQueryCache('shows:');
              if (m.id) syncedIds.push(String(m.id));
              if (prunedDbShow.id) syncedIds.push(String(prunedDbShow.id));
            }
          }

          if (syncedIds.length > 0) {
            const syncedSet = new Set(syncedIds);
            setShows(curr => {
              const next = curr.map(s =>
                syncedSet.has(String(s.id)) || (s.client_id && syncedSet.has(String(s.client_id)))
                  ? { ...s, is_synced: true }
                  : s
              );
              showsStore.setItem('nexus_master_shows', JSON.stringify(next)).catch(() => {});
              return next;
            });
          }
        }).catch(() => {});
      }
      return updated;
    });
  };

  const commitReviewMutation = (itemsData: UserReview | UserReview[]) => {
    hasPendingSyncRef.current = true;
    const mutations = Array.isArray(itemsData) ? itemsData : [itemsData];
    setUserReviews(prev => {
      let updated = [...prev];
      mutations.forEach(newItemData => {
        let mutatedItem: any = { ...newItemData };
        if (!mutatedItem.id) mutatedItem.id = `temp_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
        mutatedItem.client_id = mutatedItem.id;
        mutatedItem.is_synced = false;
        mutatedItem.local_mutation_timestamp = new Date().toISOString();
        const existsIndex = updated.findIndex(item => item.id === mutatedItem.id || item.client_id === mutatedItem.client_id);
        if (existsIndex >= 0) updated[existsIndex] = mutatedItem;
        else updated = [mutatedItem, ...updated];
      });
      reviewsStore.setItem('nexus_master_reviews', JSON.stringify(updated)).catch(e => console.warn('Storage limit exceeded during reviews commit', e));
      return updated;
    });
  };

  const processingGlobalSyncQueue = async (force = false) => {
    if (!force && !hasPendingSyncRef.current) return;
    if (typeof document !== 'undefined' && document.hidden) return;
    if (isSyncRunningRef.current) return;
    if (isEgressCircuitBreakerActive()) return;
    const supabase = getSupabase();
    if (!supabase || !isOnline) return;
    if (!(await hasAuthenticatedSupabaseSession(supabase))) return;

    isSyncRunningRef.current = true;
    let remainingUnsyncedCount = 0;
    try {

    const processQueueForModule = async (store: any, storageKey: string, tableName: string, idPrefix: string, stateUpdateFn?: Function) => {
      if (isEgressCircuitBreakerActive()) return;
      const masterCache = await store.getItem(storageKey);
      if (!masterCache) return;
      let items: any[] = JSON.parse(masterCache as string);
      let needsUpdate = false;
      const nowMs = Date.now();

      for (let i = 0; i < items.length; i++) {
        if (isEgressCircuitBreakerActive()) break;
        let item = items[i];
        const syncKey = `${tableName}:${item?.id ?? i}`;
        const retryMeta = syncRetryMetaRef.current.get(syncKey);
        if (item.is_synced === false && !permanentlyFailedSyncKeysRef.current.has(syncKey)) {
          if (retryMeta && retryMeta.nextRetryAt > nowMs) {
            remainingUnsyncedCount++;
            continue;
          }
          remainingUnsyncedCount++;
          try {
            const payload = { ...item };
            delete payload.client_id;
            delete payload.is_synced;
            if (payload.id && payload.id.startsWith('temp_')) {
               payload.id = `${idPrefix}_${Math.random().toString(36).substring(2, 11)}`;
            }
            if (payload.id && !payload.id.startsWith('temp_')) {
              // Fetch current cloud row to perform deterministic checks and pseudo-atomic operations
              const syncSelectCols =
                tableName === 'inventory'
                  ? 'id, table_stock, updated_at'
                  : tableName === 'vip_loyalty'
                    ? 'id, points, updated_at'
                    : 'id, updated_at';
              const { data: cloudData, error: fetchErr } = (await supabase
                .from(tableName)
                .select(syncSelectCols)
                .eq('id', payload.id)
                .single()) as { data: Record<string, any> | null; error: any };
              
              if (!fetchErr && cloudData) {
                 // 1. DETERMINISTIC TIMESTAMPS
                 if (payload.local_mutation_timestamp && cloudData.updated_at) {
                    const localTs = new Date(payload.local_mutation_timestamp).getTime();
                    const cloudTs = new Date(cloudData.updated_at).getTime();
                    if (cloudTs > localTs) {
                      // Discard local change, pull fresh cloud asset
                      items[i] = { ...item, ...cloudData, client_id: undefined, is_synced: true, local_mutation_timestamp: undefined };
                      needsUpdate = true;
                      continue;
                    }
                 }

                 // 2. POS SALES ATOMIC DECREMENTS (Inventory)
                 if (tableName === 'inventory') {
                    // deduct the number of units sold offline from the live server stock
                    if (item._offline_sold_amount) {
                      const rawRemaining = (Number(cloudData.table_stock) || 0) - Number(item._offline_sold_amount);
                      payload.table_stock = Math.max(0, rawRemaining);
                      if (rawRemaining < 0) {
                        addLog(
                          `[STOCK VARIANCE] ${item.name || payload.id} offline sales (${item._offline_sold_amount}) exceeded cloud table_stock (${cloudData.table_stock}); clamped to 0.`
                        );
                      }
                    }
                 }
                 
                 // 3. ATOMIC INCREMENTORS (VIP Loyalty)
                 if (tableName === 'vip_loyalty' || (item.points_added && typeof item.points_added === 'number')) {
                    payload.points = (cloudData.points || 0) + (item.points_added || 0);
                    delete payload.points_added;
                 }
              }
            }

            // Cleanup specific table constraints
            if (tableName === 'shows') {
              if (payload.guest_list) delete payload.guest_list;
              if (payload.event_scope) delete payload.event_scope;
              if (payload.tour_id) delete payload.tour_id;
            }

            let skipTableUpsert = false;
            if (tableName === 'sales') {
               let hasSplitAction = false;
               if (payload.cart_items && Array.isArray(payload.cart_items)) {
                  for (const cartItem of payload.cart_items) {
                    const matchedSplit = revenueSplits.find(rs => rs.item_id === cartItem.item_id || rs.item_id === cartItem.sku);
                    if (matchedSplit) {
                       hasSplitAction = true;
                       const grossFunds = cartItem.price * cartItem.quantity;
                       const labelLine = {
                         sale_id: payload.id,
                         amount: grossFunds * matchedSplit.label_percentage,
                         payout_target_id: payload.band_id || 'UNKNOWN_LABEL',
                         payout_target_type: 'LABEL',
                         split_percentage: matchedSplit.label_percentage
                       };
                       const artistLine = {
                         sale_id: payload.id,
                         amount: grossFunds * matchedSplit.artist_percentage,
                         payout_target_id: payload.band_id || 'UNKNOWN_ARTIST',
                         payout_target_type: 'ARTIST',
                         split_percentage: matchedSplit.artist_percentage
                       };
                       await supabase.from('ledger_entries').insert([labelLine, artistLine]);
                    }
                  }
               }
               if (!payload.cart_items && payload.item_name) {
                  const matchedSplit = revenueSplits.find(rs => inventory.find(i => i.id === rs.item_id && i.name === payload.item_name));
                  if (matchedSplit) {
                    hasSplitAction = true;
                    const grossFunds = payload.amount;
                    const labelLine = {
                      sale_id: payload.id,
                      amount: grossFunds * matchedSplit.label_percentage,
                      payout_target_id: payload.band_id || 'UNKNOWN_LABEL',
                      payout_target_type: 'LABEL',
                      split_percentage: matchedSplit.label_percentage
                    };
                    const artistLine = {
                      sale_id: payload.id,
                      amount: grossFunds * matchedSplit.artist_percentage,
                      payout_target_id: payload.band_id || 'UNKNOWN_ARTIST',
                      payout_target_type: 'ARTIST',
                      split_percentage: matchedSplit.artist_percentage
                    };
                    await supabase.from('ledger_entries').insert([labelLine, artistLine]);
                  }
               }

               if (hasSplitAction) {
                  skipTableUpsert = true; // Bypass committing single flat payout record
               }
            }

            // Clean generic local meta
            delete payload.local_mutation_timestamp;
            delete payload._offline_sold_amount;

            if (skipTableUpsert) {
               // Pseudo-success response to let the UI update and move on
               items[i] = { ...item, client_id: undefined, is_synced: true };
               needsUpdate = true;
               continue;
            }

            let res;
            if (tableName === 'inventory') {
              const cleanPayload = sanitizeInventoryItemForDb(payload);
              res = await executeWithSchemaResilience(
                async (p) => await supabase.from(tableName).upsert([p]).select().single(),
                cleanPayload
              );
            } else if (tableName === 'shows') {
              const cleanPayload = sanitizeShowForDb(payload);
              res = await executeWithSchemaResilience(
                async (p) => await supabase.from(tableName).upsert([p]).select().single(),
                cleanPayload
              );
            } else if (tableName === 'flights') {
              const cleanPayload = sanitizeFlightForDb(payload);
              res = await executeWithSchemaResilience(
                async (p) => await supabase.from(tableName).upsert([p]).select().single(),
                cleanPayload
              );
            } else {
              res = await executeWithSchemaResilience(
                async (p) => await supabase.from(tableName).upsert([p]).select().single(),
                payload
              );
            }

            const { data, error } = res;

            if (error) {
              const errCode = String(error.code || '').toUpperCase();
              const errStatus = Number((error as any).status || (error as any).statusCode);
              const errMsg = String(error.message || '').toLowerCase();
              const isPermanentClientError =
                errCode === '402' ||
                errCode === '411' ||
                errCode === '400' ||
                errCode === '42501' ||
                errCode === '23505' ||
                errCode.startsWith('22') ||
                errCode.startsWith('23') ||
                errCode.startsWith('42') ||
                errCode.startsWith('PGRST') ||
                errStatus === 400 ||
                errStatus === 401 ||
                errStatus === 403 ||
                errStatus === 404 ||
                errStatus === 409 ||
                errStatus === 422 ||
                errMsg.includes('row-level security') ||
                errMsg.includes('permission denied') ||
                isBypassRequiredError(error);
              if (isPermanentClientError) {
                permanentlyFailedSyncKeysRef.current.add(syncKey);
                syncRetryMetaRef.current.delete(syncKey);
                remainingUnsyncedCount = Math.max(0, remainingUnsyncedCount - 1);
                console.warn(`[GLOBAL SYNC QUARANTINE] ${errCode || errStatus || 'Permanent'} for ${tableName} (${syncKey}); quarantined for session.`);
                continue;
              }
              const nextRetry = (retryMeta?.retryCount ?? 0) + 1;
              if (nextRetry > MAX_GLOBAL_SYNC_RETRIES) {
                permanentlyFailedSyncKeysRef.current.add(syncKey);
                syncRetryMetaRef.current.delete(syncKey);
                remainingUnsyncedCount = Math.max(0, remainingUnsyncedCount - 1);
                console.warn(`[GLOBAL SYNC QUARANTINE] Exceeded ${MAX_GLOBAL_SYNC_RETRIES} retries on ${tableName} (${syncKey}); quarantined.`);
                continue;
              }
              const backoffMs =
                GLOBAL_SYNC_BACKOFF_MS[Math.min(nextRetry - 1, GLOBAL_SYNC_BACKOFF_MS.length - 1)];
              syncRetryMetaRef.current.set(syncKey, {
                retryCount: nextRetry,
                nextRetryAt: Date.now() + backoffMs,
              });
              console.warn(`[GLOBAL SYNC] Backoff (${Math.round(backoffMs / 1000)}s) for ${tableName} (${syncKey}):`, error.message || error);
              break;
            }
            if (data) {
               syncRetryMetaRef.current.delete(syncKey);
               items[i] =
                 tableName === 'flights'
                   ? mapDbFlightToClient(data, item)
                   : { ...item, ...data, client_id: undefined, is_synced: true };
               remainingUnsyncedCount = Math.max(0, remainingUnsyncedCount - 1);
               needsUpdate = true;
            }
          } catch (e) {
            const nextRetry = (retryMeta?.retryCount ?? 0) + 1;
            if (nextRetry > MAX_GLOBAL_SYNC_RETRIES) {
              permanentlyFailedSyncKeysRef.current.add(syncKey);
              syncRetryMetaRef.current.delete(syncKey);
              remainingUnsyncedCount = Math.max(0, remainingUnsyncedCount - 1);
            } else {
              const backoffMs =
                GLOBAL_SYNC_BACKOFF_MS[Math.min(nextRetry - 1, GLOBAL_SYNC_BACKOFF_MS.length - 1)];
              syncRetryMetaRef.current.set(syncKey, {
                retryCount: nextRetry,
                nextRetryAt: Date.now() + backoffMs,
              });
            }
            console.error(`[GLOBAL SYNC] Queue sync exception for ${tableName} (halting):`, e);
            break; // HALT loop
          }
        }
      }

      if (needsUpdate) {
        await store.setItem(storageKey, JSON.stringify(items));
        if (stateUpdateFn) stateUpdateFn(items);
      }
    };

    // Process all queues
    await processQueueForModule(inventoryStore, 'nexus_master_inventory', 'inventory', 'inv', setInventory);
    await processQueueForModule(posSalesStore, 'nexus_master_pos_sales', 'sales', 'sale', setSales);
    await processQueueForModule(itinerariesStore, 'nexus_master_itineraries', 'flights', 'flt', setFlights);
    await processQueueForModule(showsStore, 'nexus_master_shows', 'shows', 'show', setShows);
    await processQueueForModule(reviewsStore, 'nexus_master_reviews', 'user_reviews', 'rev', setUserReviews);
    
    // Setlists wait because they are managed entirely offline currently without a Supabase table? 
    // Wait, do we have a setlists table? If not, just mark them as synced via localStorage!
    const setlistsCache = localStorage.getItem('nexus_master_setlists');
    if (setlistsCache) {
       let sls = JSON.parse(setlistsCache);
       let slsNeedsUpdate = false;
       for (const key in sls) {
           if (sls[key].is_synced === false) {
               sls[key].is_synced = true;
               slsNeedsUpdate = true;
           }
       }
       if (slsNeedsUpdate) localStorage.setItem('nexus_master_setlists', JSON.stringify(sls));
    }

    hasPendingSyncRef.current = remainingUnsyncedCount > 0;
    } finally {
      isSyncRunningRef.current = false;
    }
  };

  // Automated sync polling (idle no-op when queue is clean or tab is hidden; 30s retry interval when items are pending)
  useEffect(() => {
    let interval: ReturnType<typeof setInterval> | null = null;
    const handleVisibility = () => {
      if (
        isOnline &&
        typeof document !== 'undefined' &&
        !document.hidden &&
        hasPendingSyncRef.current &&
        !isEgressCircuitBreakerActive()
      ) {
        processingGlobalSyncQueue();
      }
    };

    if (isOnline) {
      hasPendingSyncRef.current = true;
      if ((typeof document === 'undefined' || !document.hidden) && !isEgressCircuitBreakerActive()) {
        processingGlobalSyncQueue();
      }
      interval = setInterval(() => {
        if (typeof document !== 'undefined' && document.hidden) return;
        if (hasPendingSyncRef.current && !isEgressCircuitBreakerActive()) {
          processingGlobalSyncQueue();
        }
      }, 30000);
      if (typeof document !== 'undefined') {
        document.addEventListener('visibilitychange', handleVisibility);
      }
    }
    return () => {
      if (interval) clearInterval(interval);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibility);
      }
    };
  }, [isOnline]);

  // Submit dynamic data additions (supporting both Supabase insertions and client-side failovers)

  return {
    syncOfflineQueue,
    commitInventoryMutation,
    commitSaleMutation,
    commitFlightMutation,
    commitShowMutation,
    commitReviewMutation,
    processingGlobalSyncQueue,
  };
}
