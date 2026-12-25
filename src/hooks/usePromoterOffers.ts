import { useEffect, useCallback } from 'react';
import { Offer, Show } from '../types';
import { useOffersManagement } from './useOffersManagement';
import { offersStore } from '../utils/indexedDB';
import { getSupabase, executeWithSchemaResilience, sanitizeShowForDb, ensureUUID } from '../supabase';
import { invalidateSupabaseQueryCache } from '../lib/supabaseQueryCache';
import {
  BOOKING_OFFER_COLUMNS,
  BOOKING_OFFER_CORE_COLUMNS,
  runProjectedQuery,
} from '../lib/queryProjections';
import { isEgressCircuitBreakerActive } from '../lib/egressCircuitBreaker';
import { ensureBlackBookVenueStub } from '../services/venueStubService';
import { useRef } from 'react';
import {
  normalizeScopeId,
  readScopedStorageItem,
  writeScopedStorageItem,
} from '../utils/scopedStorage';

interface UsePromoterOffersOptions {
  isHydrated: boolean;
  bands: any[];
  activeBandId: string;
  userProfile?: any;
  activeTab?: string;
  setShows: React.Dispatch<React.SetStateAction<Show[]>>;
  triggerNotification: (msg: string) => void;
  addLog: (msg: string) => void;
}

function normalizeOfferRow(row: any): Offer {
  const showDate = row.show_date || row.date || new Date().toISOString().split('T')[0];
  let history = row.counter_history;
  if (typeof history === 'string') {
    try {
      history = JSON.parse(history);
    } catch {
      history = [];
    }
  }
  return {
    id: String(row.id),
    promoter_id: String(row.promoter_id || 'promoter-direct'),
    promoter_name: row.promoter_name || 'Promoter',
    promoter_email: row.promoter_email || '',
    promoter_phone: row.promoter_phone || '',
    band_id: String(row.band_id || ''),
    band_name: row.band_name || 'Artist',
    venue_name: row.venue_name || row.venue || 'Venue',
    city: row.city || '',
    state_province: row.state_province || '',
    country: row.country || 'USA',
    date: String(showDate).split('T')[0],
    show_date: String(showDate).split('T')[0],
    guarantee_amount: Number(row.guarantee_amount ?? 0),
    status: row.status || 'pending',
    created_at: row.created_at || new Date().toISOString(),
    notes: row.notes || '',
    renegotiation_notes: row.renegotiation_notes || '',
    last_action_by: row.last_action_by || 'promoter',
    load_in_time: row.load_in_time,
    doors_time: row.doors_time,
    set_time: row.set_time,
    curfew_time: row.curfew_time,
    venue_address: row.venue_address,
    expected_attendance: row.expected_attendance,
    age_restriction: row.age_restriction,
    additional_notes: row.additional_notes,
    details_completed: row.details_completed,
    show_type: row.show_type,
    deposit_amount: row.deposit_amount,
    deposit_due_date: row.deposit_due_date,
    currency: row.currency,
    radius_clause: row.radius_clause,
    offer_expiration: row.offer_expiration,
    venue_cut_percentage: row.venue_cut_percentage,
    merch_cut_percentage: row.merch_cut_percentage,
    show_lineup: row.show_lineup,
    event_id: row.event_id || undefined,
    event_name: row.event_name || undefined,
    stage_name: row.stage_name || undefined,
    soundcheck_time: row.soundcheck_time || undefined,
    merch_call_time: row.merch_call_time || undefined,
    dinner_arrangements: row.dinner_arrangements || undefined,
    travel_arrangements: row.travel_arrangements || undefined,
    venue_id: row.venue_id,
    show_id: row.show_id,
    tour_package_id: row.tour_package_id,
    tables_provided: row.tables_provided,
    shore_power: row.shore_power,
    wifi_network: row.wifi_network,
    deal_type: row.deal_type || undefined,
    door_split_percentage: row.door_split_percentage ?? undefined,
    counter_history: Array.isArray(history) ? history : [],
  };
}

export function buildShowFromAcceptedOffer(offer: Offer): Show {
  const showDate = (offer.show_date || offer.date || new Date().toISOString().split('T')[0]).split('T')[0];
  const deterministicId = ensureUUID(`show-offer-${offer.id}`);
  const contactParts = [offer.promoter_name, offer.promoter_email, offer.promoter_phone].filter(Boolean);
  return {
    id: deterministicId,
    created_at: new Date().toISOString(),
    name: offer.event_name || offer.venue_name,
    venue: offer.venue_name,
    venue_name: offer.venue_name,
    venue_id: offer.venue_id || undefined,
    promoter_id: offer.promoter_id || undefined,
    promoter_email: offer.promoter_email || undefined,
    created_by: offer.promoter_id || undefined,
    date: showDate,
    show_date: showDate,
    status: 'Active',
    guarantee_amount: offer.guarantee_amount,
    revenue: offer.guarantee_amount,
    show_type: offer.show_type === 'festival' ? 'festival' : 'headliner',
    band_id: offer.band_id,
    source_offer_id: offer.id,
    tour_id: offer.tour_package_id,
    city: offer.city,
    state_province: offer.state_province,
    country: offer.country || 'USA',
    promoter_contact: contactParts.join(' • '),
    additional_notes: offer.notes || offer.additional_notes || '',
    event_scope: offer.tour_package_id ? 'tour' : 'single',
    load_in_time: offer.load_in_time || '',
    doors_time: offer.doors_time || '',
    set_time: offer.set_time || '',
    curfew_time: offer.curfew_time || '',
    venue_address: offer.venue_address || '',
    expected_attendance: offer.expected_attendance || '300-700',
    age_restriction: offer.age_restriction || 'all',
    tables_provided: offer.tables_provided,
    shore_power: offer.shore_power,
    wifi_network: offer.wifi_network,
  };
}

export function usePromoterOffers({
  isHydrated,
  bands,
  activeBandId,
  userProfile,
  activeTab,
  setShows,
  triggerNotification,
  addLog,
}: UsePromoterOffersOptions) {
  const { offers, setOffers, blockedPromoters, setBlockedPromoters } = useOffersManagement();
  const activeScopeId = normalizeScopeId(userProfile?.id);
  const lastHydratedBlockedScopeRef = useRef<string | null>(null);

  const persistOfferToSupabase = useCallback(async (offer: Offer) => {
    const supabase = getSupabase();
    if (!supabase) return;
    const payload = {
      id: ensureUUID(offer.id),
      promoter_id: offer.promoter_id || null,
      promoter_name: offer.promoter_name,
      promoter_email: offer.promoter_email,
      promoter_phone: offer.promoter_phone || null,
      band_id: offer.band_id ? ensureUUID(offer.band_id) : null,
      band_name: offer.band_name,
      venue_name: offer.venue_name,
      venue_id: offer.venue_id ? ensureUUID(offer.venue_id) : null,
      show_id: offer.show_id ? ensureUUID(offer.show_id) : null,
      event_id: offer.event_id || null,
      event_name: offer.event_name || null,
      stage_name: offer.stage_name || null,
      show_type: offer.show_type || 'standard',
      tour_package_id: offer.tour_package_id || null,
      city: offer.city,
      state_province: offer.state_province || null,
      country: offer.country || 'USA',
      date: offer.date,
      show_date: offer.show_date || offer.date,
      guarantee_amount: Number(offer.guarantee_amount ?? 0) || 0,
      deposit_amount: offer.deposit_amount ?? null,
      deposit_due_date: offer.deposit_due_date || null,
      currency: offer.currency || 'USD',
      radius_clause: offer.radius_clause || null,
      offer_expiration: offer.offer_expiration || null,
      venue_cut_percentage: offer.venue_cut_percentage ?? null,
      merch_cut_percentage: offer.merch_cut_percentage ?? null,
      show_lineup: offer.show_lineup || null,
      soundcheck_time: offer.soundcheck_time || null,
      merch_call_time: offer.merch_call_time || null,
      dinner_arrangements: offer.dinner_arrangements || null,
      travel_arrangements: offer.travel_arrangements || null,
      additional_notes: offer.additional_notes || null,
      details_completed: offer.details_completed ?? null,
      status: offer.status,
      notes: offer.notes || null,
      renegotiation_notes: offer.renegotiation_notes || null,
      last_action_by: offer.last_action_by || 'band',
      counter_history: offer.counter_history || [],
      load_in_time: offer.load_in_time || null,
      doors_time: offer.doors_time || null,
      set_time: offer.set_time || null,
      curfew_time: offer.curfew_time || null,
      venue_address: offer.venue_address || null,
      expected_attendance: offer.expected_attendance || null,
      age_restriction: offer.age_restriction || null,
      tables_provided: offer.tables_provided ?? null,
      shore_power: offer.shore_power ?? null,
      wifi_network: offer.wifi_network || null,
      deal_type: offer.deal_type || null,
      door_split_percentage: offer.door_split_percentage ?? null,
      created_at: offer.created_at || new Date().toISOString(),
    };
    try {
      await executeWithSchemaResilience(
        async (clean) => await supabase.from('booking_offers').upsert(clean, { onConflict: 'id' }),
        payload
      );
    } catch (err) {
      console.warn('[usePromoterOffers] Failed to sync booking_offers to Supabase:', err);
    }
  }, []);

  const persistAcceptedShowToSupabase = useCallback(async (newShow: Show) => {
    const supabase = getSupabase();
    if (!supabase) return;
    try {
      const dbShow = sanitizeShowForDb(newShow);
      await executeWithSchemaResilience(
        async (clean) => await supabase.from('shows').upsert(clean, { onConflict: 'id' }),
        dbShow
      );
      invalidateSupabaseQueryCache('shows:');
    } catch (err) {
      console.warn('[usePromoterOffers] Failed to insert accepted offer show into public.shows:', err);
    }
  }, []);

  // Save offers to offline store when offers or isHydrated change
  useEffect(() => {
    if (!isHydrated) return;
    try {
      offersStore.setItem('nexus_master_offers', JSON.stringify(offers)).catch((e) => console.warn(e));
      writeScopedStorageItem('nexus_core_offers_offline', activeScopeId, JSON.stringify(offers));
    } catch (e) {
      console.error('Failed to save offers:', e);
    }
  }, [offers, isHydrated, activeScopeId]);

  // Hydrate offers directly from public.booking_offers on Supabase
  useEffect(() => {
    if (!isHydrated) return;
    let cancelled = false;

    const loadBookingOffersFromDb = async () => {
      if (isEgressCircuitBreakerActive()) return;
      const supabase = getSupabase();
      if (!supabase) return;
      try {
        const isPromoterMode =
          activeTab === 'promoter' ||
          userProfile?.active_workspace === 'promoter' ||
          userProfile?.account_type === 'promoter';
        const promoterId = userProfile?.id ? String(userProfile.id) : '';
        const promoterEmail = userProfile?.email ? String(userProfile.email) : '';
        const bandUuid = activeBandId ? ensureUUID(activeBandId) : '';
        const hasValidBandUuid = Boolean(bandUuid && bandUuid !== '00000000-0000-4000-a000-000000000000');

        const buildFilteredQuery = (cols: string) => {
          let q = supabase
            .from('booking_offers')
            .select(cols)
            .order('created_at', { ascending: false })
            .limit(100);

          if (isPromoterMode) {
            if (promoterId && promoterEmail) {
              q = q.or(`promoter_id.eq.${promoterId},promoter_email.eq.${promoterEmail}`);
            } else if (promoterId) {
              q = q.eq('promoter_id', promoterId);
            } else if (promoterEmail) {
              q = q.eq('promoter_email', promoterEmail);
            }
          } else if (hasValidBandUuid) {
            q = q.eq('band_id', bandUuid);
          } else if (promoterId) {
            q = q.eq('promoter_id', promoterId);
          } else if (promoterEmail) {
            q = q.eq('promoter_email', promoterEmail);
          }
          return q;
        };

        if (isPromoterMode && !promoterId && !promoterEmail) return;
        if (!isPromoterMode && !hasValidBandUuid && !promoterId && !promoterEmail) return;

        const { data, error } = await runProjectedQuery(
          buildFilteredQuery,
          BOOKING_OFFER_COLUMNS,
          BOOKING_OFFER_CORE_COLUMNS
        );
        if (cancelled) return;
        if (!error && Array.isArray(data) && data.length > 0) {
          const normalized = data.map(normalizeOfferRow);
          setOffers((prev) => {
            const byId = new Map<string, Offer>();
            normalized.forEach((o) => byId.set(o.id, o));
            prev.forEach((localOffer) => {
              if (!byId.has(localOffer.id)) {
                byId.set(localOffer.id, localOffer);
              }
            });
            return Array.from(byId.values());
          });
        }
      } catch (err) {
        console.warn('[usePromoterOffers] Could not fetch booking_offers:', err);
      }
    };

    loadBookingOffersFromDb();
    return () => {
      cancelled = true;
    };
  }, [isHydrated, activeBandId, activeTab, userProfile?.id, userProfile?.email, userProfile?.active_workspace, userProfile?.account_type, setOffers]);

  // Hydrate & sync blocked promoters persistence strictly scoped by active userId
  useEffect(() => {
    if (!isHydrated) return;
    if (!activeScopeId) {
      lastHydratedBlockedScopeRef.current = null;
      return;
    }
    if (lastHydratedBlockedScopeRef.current !== activeScopeId) {
      lastHydratedBlockedScopeRef.current = activeScopeId;
      try {
        const stored = readScopedStorageItem('nexus_core_blocked_promoters', activeScopeId);
        if (stored) {
          const parsed = JSON.parse(stored);
          if (Array.isArray(parsed)) {
            setBlockedPromoters(parsed);
            return;
          }
        }
      } catch (_) {}
    }
    writeScopedStorageItem('nexus_core_blocked_promoters', activeScopeId, JSON.stringify(blockedPromoters));
  }, [blockedPromoters, isHydrated, activeScopeId, setBlockedPromoters]);

  const handoffAcceptedOfferToShow = useCallback(
    (offer: Offer) => {
      const newShow = buildShowFromAcceptedOffer(offer);
      setShows((sPrev) => {
        const existingIndex = (sPrev || []).findIndex(
          (s) => s.id === newShow.id || (s.source_offer_id && s.source_offer_id === offer.id)
        );
        let nextShows: Show[];
        if (existingIndex >= 0) {
          nextShows = sPrev.map((s, idx) =>
            idx === existingIndex
              ? {
                  ...s,
                  venue_name: newShow.venue_name || s.venue_name,
                  name: newShow.name || s.name,
                  city: newShow.city || s.city,
                  state_province: newShow.state_province || s.state_province,
                  country: newShow.country || s.country,
                  date: newShow.date || s.date,
                  show_date: newShow.show_date || s.show_date,
                  guarantee_amount: newShow.guarantee_amount ?? s.guarantee_amount,
                  promoter_contact: newShow.promoter_contact || s.promoter_contact,
                  load_in_time: offer.load_in_time || s.load_in_time,
                  doors_time: offer.doors_time || s.doors_time,
                  set_time: offer.set_time || s.set_time,
                  curfew_time: offer.curfew_time || s.curfew_time,
                  venue_address: offer.venue_address || s.venue_address,
                  expected_attendance: offer.expected_attendance || s.expected_attendance,
                  age_restriction: offer.age_restriction || s.age_restriction,
                  source_offer_id: offer.id,
                }
              : s
          );
        } else {
          nextShows = [newShow, ...(sPrev || [])];
        }
        try {
          writeScopedStorageItem('nexus_core_shows_offline', activeScopeId, JSON.stringify(nextShows));
        } catch {}
        return nextShows;
      });
      void persistAcceptedShowToSupabase(newShow);
      if (offer.venue_name && offer.city) {
        void ensureBlackBookVenueStub({
          name: offer.venue_name,
          city: offer.city,
          state: offer.state_province,
          country: offer.country || 'USA',
          address: offer.venue_address,
          existingVenueId: offer.venue_id,
          source: 'accepted_offer',
        });
      }
      return newShow.id;
    },
    [setShows, persistAcceptedShowToSupabase, activeScopeId]
  );

  const notifyTargetBandOfOffer = useCallback(
    async (offer: Offer) => {
      if (offer.status === 'draft' || offer.status === 'declined') return;
      const supabase = getSupabase();
      if (!supabase) return;
      const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
      const matchedBand = (bands || []).find(
        (b: any) => String(b?.id || '') === String(offer.band_id || '') ||
          (b?.name && offer.band_name && String(b.name).toLowerCase() === String(offer.band_name).toLowerCase())
      );
      let targetUserId =
        matchedBand?.user_id ||
        matchedBand?.owner_id ||
        matchedBand?.admin_id ||
        matchedBand?.created_by ||
        (uuidRegex.test(String(offer.band_id || '')) ? String(offer.band_id) : '');

      if (!targetUserId && offer.band_id && uuidRegex.test(String(offer.band_id))) {
        try {
          const { data: bandRow } = await supabase
            .from('bands')
            .select('user_id, owner_id, created_by')
            .eq('id', offer.band_id)
            .maybeSingle();
          targetUserId = bandRow?.user_id || bandRow?.owner_id || bandRow?.created_by || String(offer.band_id);
        } catch (_) {}
      }

      if (!targetUserId || !uuidRegex.test(String(targetUserId))) return;

      try {
        const actorId = offer.promoter_id && uuidRegex.test(String(offer.promoter_id)) ? String(offer.promoter_id) : null;
        await executeWithSchemaResilience(
          async (clean) => await supabase.from('nexus_notifications').insert([clean]),
          {
            id: ensureUUID(`notif-offer-${offer.id}`),
            user_id: String(targetUserId),
            actor_id: actorId,
            title: `Booking Offer: ${offer.event_name || offer.venue_name}`,
            message: `${offer.promoter_name || 'Promoter'} sent a $${Number(offer.guarantee_amount || 0).toLocaleString()} booking offer for ${offer.venue_name} (${offer.date}).`,
            type: 'booking_offer',
            data: {
              offer_id: offer.id,
              band_id: offer.band_id,
              venue_name: offer.venue_name,
              date: offer.date,
              guarantee_amount: offer.guarantee_amount,
              category: 'GIGS',
            },
            is_read: false,
            created_at: new Date().toISOString(),
          }
        );
      } catch (err) {
        console.warn('[usePromoterOffers] Failed to insert band offer notification:', err);
      }
    },
    [bands]
  );

  const handleCreateOffer = useCallback(
    (newOffer: Offer) => {
      const cleanOffer: Offer = {
        ...newOffer,
        id: ensureUUID(newOffer.id || `offer-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`),
        show_date: newOffer.show_date || newOffer.date,
      };
      if (blockedPromoters.includes(cleanOffer.promoter_id)) {
        cleanOffer.status = 'declined';
        cleanOffer.notes = 'AUTOMATICALLY DECLINED: The target roster has blocked future offers from your account.';
      }
      setOffers((prev) => [cleanOffer, ...prev]);
      void persistOfferToSupabase(cleanOffer);
      void notifyTargetBandOfOffer(cleanOffer);
      triggerNotification(
        cleanOffer.status === 'draft'
          ? `Contract draft for ${cleanOffer.band_name} saved!`
          : `Formal Booking Offer for ${cleanOffer.band_name} registered!`
      );
      addLog(`Offer logged ($${Number(cleanOffer.guarantee_amount || 0).toLocaleString()}) for ${cleanOffer.band_name} at ${cleanOffer.venue_name}.`);
    },
    [blockedPromoters, setOffers, persistOfferToSupabase, notifyTargetBandOfOffer, triggerNotification, addLog]
  );

  const handleCreateBatchOffers = useCallback(
    (batchOffers: Offer[]) => {
      if (!Array.isArray(batchOffers) || batchOffers.length === 0) return;
      const prepared = batchOffers.map((o) => ({
        ...o,
        id: ensureUUID(o.id || `offer-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`),
        show_date: o.show_date || o.date,
      }));
      setOffers((prev) => [...prepared, ...prev]);
      prepared.forEach((o) => void persistOfferToSupabase(o));
      triggerNotification(`Drafted ${prepared.length} venue booking proposal${prepared.length === 1 ? '' : 's'} into Offers pipeline.`);
      addLog(`Created ${prepared.length} batch booking proposals from constrained tour router.`);
    },
    [setOffers, persistOfferToSupabase, triggerNotification, addLog]
  );

  const handleUpdateOffer = useCallback(
    (updatedOffer: Offer) => {
      const existing = useOffersManagement.getState().offers.find((o) => o.id === updatedOffer.id);
      let enriched: Offer = { ...updatedOffer, show_date: updatedOffer.show_date || updatedOffer.date };
      if (enriched.status === 'accepted') {
        const showId = handoffAcceptedOfferToShow(enriched);
        enriched = { ...enriched, show_id: showId };
        if (existing?.status !== 'accepted') {
          triggerNotification(`Offer accepted! Added ${enriched.venue_name} (${enriched.date}) to Events & Black Book.`);
          addLog(`Accepted booking proposal of $${Number(enriched.guarantee_amount || 0).toLocaleString()} at ${enriched.venue_name}.`);
        }
      } else if (enriched.status === 'declined' && existing?.status !== 'declined') {
        triggerNotification(
          existing?.status === 'accepted'
            ? `Cancellation logged for ${enriched.venue_name} (${enriched.date}).`
            : `Offer for ${enriched.venue_name} declined.`
        );
      }
      setOffers((prev) => prev.map((o) => (o.id === enriched.id ? enriched : o)));
      void persistOfferToSupabase(enriched);
    },
    [handoffAcceptedOfferToShow, setOffers, persistOfferToSupabase, triggerNotification, addLog]
  );

  const handleAcceptOffer = useCallback(
    (offerId: string) => {
      const target = offers.find((o) => o.id === offerId);
      if (!target) return;
      const showId = handoffAcceptedOfferToShow(target);
      const acceptedOffer: Offer = {
        ...target,
        status: 'accepted',
        last_action_by: 'band',
        show_id: showId,
      };
      setOffers((prev) => prev.map((o) => (o.id === offerId ? acceptedOffer : o)));
      void persistOfferToSupabase(acceptedOffer);
      triggerNotification(`Offer accepted! Added ${target.venue_name} (${target.date}) to Events & Black Book.`);
      addLog(`Accepted booking proposal of $${target.guarantee_amount} at ${target.venue_name}.`);
    },
    [offers, handoffAcceptedOfferToShow, setOffers, persistOfferToSupabase, triggerNotification, addLog]
  );

  const handleDeclineOffer = useCallback(
    (offerId: string) => {
      const target = offers.find((o) => o.id === offerId);
      if (!target) return;
      const declined: Offer = { ...target, status: 'declined', last_action_by: 'band' };
      setOffers((prev) => prev.map((o) => (o.id === offerId ? declined : o)));
      void persistOfferToSupabase(declined);
      triggerNotification(`Offer for ${target.venue_name} declined.`);
      addLog(`Declined promoter offer for proposed date ${target.date} at ${target.venue_name}.`);
    },
    [offers, setOffers, persistOfferToSupabase, triggerNotification, addLog]
  );

  const handleBlockPromoter = useCallback(
    (offerId: string) => {
      const targetOffer = offers.find((o) => o.id === offerId);
      if (!targetOffer) return;

      const promoterId = targetOffer.promoter_id;
      if (!blockedPromoters.includes(promoterId)) {
        setBlockedPromoters((prev) => [...prev, promoterId]);

        setOffers((prev) =>
          prev.map((o) => {
            if (o.promoter_id === promoterId && o.status !== 'accepted') {
              const updated = {
                ...o,
                status: 'declined' as const,
                last_action_by: 'band' as const,
                notes: 'AUTOMATICALLY DECLINED DUE TO PROMOTER BLOCK',
              };
              void persistOfferToSupabase(updated);
              return updated;
            }
            return o;
          })
        );

        triggerNotification(`Promoter ${targetOffer.promoter_name} has been permanently blocked.`);
        addLog(`Blocked promoter ${targetOffer.promoter_name}. All their pending offers were declined.`);
      }
    },
    [offers, blockedPromoters, setBlockedPromoters, setOffers, persistOfferToSupabase, triggerNotification, addLog]
  );

  const handleRenegotiateOffer = useCallback(
    (offerId: string, extraNotes: string, targetGuarantee: number) => {
      const target = offers.find((o) => o.id === offerId);
      if (!target) return;

      const existingHistory = Array.isArray(target.counter_history) ? [...target.counter_history] : [];
      if (existingHistory.length === 0) {
        existingHistory.push({
          id: `hist-init-${target.id}`,
          actor: target.last_action_by || 'promoter',
          guarantee_amount: target.guarantee_amount,
          notes: target.notes || 'Initial offer',
          created_at: target.created_at,
        });
      }
      existingHistory.push({
        id: `hist-${Date.now()}`,
        actor: 'band',
        guarantee_amount: targetGuarantee,
        notes: extraNotes || `Counter proposal at $${targetGuarantee}`,
        created_at: new Date().toISOString(),
      });

      const updated: Offer = {
        ...target,
        status: 'renegotiating',
        guarantee_amount: targetGuarantee,
        renegotiation_notes: extraNotes,
        last_action_by: 'band',
        counter_history: existingHistory,
      };

      setOffers((prev) => prev.map((o) => (o.id === offerId ? updated : o)));
      void persistOfferToSupabase(updated);
      triggerNotification(`Counter-offer submitted of $${targetGuarantee}.`);
      addLog(`Submitted counter-offer to promoter for ${target.venue_name} ($${targetGuarantee}).`);
    },
    [offers, setOffers, persistOfferToSupabase, triggerNotification, addLog]
  );

  return {
    offers,
    setOffers,
    blockedPromoters,
    setBlockedPromoters,
    handleCreateOffer,
    handleCreateBatchOffers,
    handleUpdateOffer,
    handleAcceptOffer,
    handleDeclineOffer,
    handleBlockPromoter,
    handleRenegotiateOffer,
  };
}
