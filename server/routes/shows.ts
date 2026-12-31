import express from 'express';
import crypto from 'crypto';
import path from 'path';
import fs from 'fs';
import { Type } from '@google/genai';
import {
  getSupabaseService,
  getUserOwnedEntityIds,
  assertBandOrEntityOwner,
  hasAnyOwnershipMatch,
} from '../lib/supabaseAdmin';
import {
  getGemini,
  dataDir,
  enrichVenueWithBlackBook,
  readShowRsvps,
  writeShowRsvps,
  syncRsvpToSupabase,
  ShowRsvp,
  loadPushSubscriptionsAsync,
  writePushSubscriptions,
} from '../lib/clients';
import {
  registerPushSubscription,
  dispatchPushToUsers,
} from '../lib/pushDispatcher';
import {
  sendShowRsvpConfirmationEmail,
  sendTicketConfirmationEmail,
} from '../services/emailService';
import {
  requireAuth,
  requireAdmin,
} from '../middleware/auth';
import {
  aiLimiter,
  scrapeLimiter,
  apiMutationLimiter,
} from '../middleware/security';
import {
  resolveOrCreateBlackBookVenue,
  normalizeVenueName,
} from '../lib/venueResolver';
import {
  assertSafeCalendarUrl,
  ingestVenueCalendar,
  tagCalendarEventsForVenue,
  buildExternalEventKey,
} from '../lib/venueCalendarIngestor';
import { loadKnownBandDirectory } from './bands';

export { resolveOrCreateBlackBookVenue, normalizeVenueName };

export const showsRouter = express.Router();

// ============================================================
// BLACK BOOK VENUE CHECK-OR-STUB & FLYER PARSING
// ============================================================
showsRouter.post('/api/venues/check-or-stub', requireAuth, apiMutationLimiter, async (req, res) => {
  try {
    const {
      name,
      city,
      state,
      country,
      address,
      lat,
      lng,
      capacity,
      existingVenueId,
      venueId,
      source,
    } = req.body || {};
    if (!name || !city) {
      return res.status(400).json({ error: 'Venue name and city are required' });
    }

    const sb = getSupabaseService();
    if (!sb) {
      return res.status(503).json({ error: 'Supabase service unavailable' });
    }

    const parsedCap =
      typeof capacity === 'number'
        ? capacity
        : typeof capacity === 'string' && capacity.trim()
          ? Number(capacity)
          : undefined;

    const resolution = await resolveOrCreateBlackBookVenue(sb, {
      existingVenueId: existingVenueId || venueId || null,
      venueName: name,
      city,
      state,
      country,
      address,
      lat,
      lng,
      capacity: typeof parsedCap === 'number' && Number.isFinite(parsedCap) ? parsedCap : undefined,
      createdByUserId: req.authUser!.id,
      source: typeof source === 'string' && source.trim() ? source.trim() : 'auto_show_entry',
    });

    if (resolution.matchReason === 'insufficient_data') {
      return res.json({
        status: 'skipped',
        venue: null,
        venueId: null,
        matched: false,
        created: false,
        matchReason: resolution.matchReason,
      });
    }

    if (!resolution.venueId) {
      return res.status(500).json({ error: 'Unable to resolve or create venue listing' });
    }

    return res.json({
      status: resolution.created ? 'stub_created' : 'exists',
      venue: resolution.venue,
      venueId: resolution.venueId,
      matched: resolution.matched,
      created: resolution.created,
      matchReason: resolution.matchReason,
    });
  } catch (err: any) {
    return res.status(500).json({ error: err.message || 'Check or stub failed' });
  }
});

// ============================================================
// SHOW CREATION / UPDATE WITH BLACK BOOK VENUE AUTO-RESOLVER
// ============================================================
showsRouter.post(
  '/api/shows',
  requireAuth,
  apiMutationLimiter,
  express.json(),
  async (req: express.Request, res: express.Response) => {
    try {
      const body = req.body?.show || req.body || {};
      const user = req.authUser!;
      const sb = getSupabaseService();
      if (!sb) {
        return res.status(503).json({ error: 'Database unavailable.' });
      }

      const showDate = String(body.date || body.show_date || '').trim();
      const venueName = String(body.venueName || body.venue_name || body.venue || '').trim();
      const showName = String(
        body.name || body.show_name || body.title || body.headliner || venueName || ''
      ).trim();

      if (!showName || !showDate) {
        return res.status(400).json({ error: 'Show name/title and date are required.' });
      }

      if (body.band_id && !user.isAdmin) {
        const ownsBand = await assertBandOrEntityOwner(sb, user, String(body.band_id));
        if (!ownsBand) {
          return res.status(403).json({
            error: 'Forbidden: Not authorized to create or update shows for this band.',
          });
        }
      }

      const city = String(body.city || '').trim();
      const state = String(body.state || body.state_province || '').trim();
      const address = String(body.venue_address || body.address || '').trim();

      const venueResolution = await resolveOrCreateBlackBookVenue(sb, {
        existingVenueId: body.venue_id || body.venueId || null,
        venueName,
        city,
        state,
        address,
        lat: body.lat ?? body.venue_lat ?? null,
        lng: body.lng ?? body.venue_lng ?? null,
        createdByUserId: user.id,
        source: 'auto_show_entry',
      });

      const showId = String(body.id || '').trim() || `show-${crypto.randomUUID()}`;
      let existingShowRow: Record<string, any> | null = null;
      if (body.id) {
        const existingCheck = await sb
          .from('shows')
          .select('id,creator_id,band_id')
          .eq('id', showId)
          .maybeSingle();
        if (
          existingCheck.error &&
          (existingCheck.error.code === '42703' ||
            existingCheck.error.code === 'PGRST204' ||
            String(existingCheck.error.message || '').toLowerCase().includes('does not exist'))
        ) {
          const fallbackCheck = await sb
            .from('shows')
            .select('id,band_id')
            .eq('id', showId)
            .maybeSingle();
          existingShowRow = fallbackCheck.data || null;
        } else {
          existingShowRow = existingCheck.data || null;
        }
      }

      if (existingShowRow && !user.isAdmin) {
        const ownedIds = await getUserOwnedEntityIds(sb, user);
        const canModify = hasAnyOwnershipMatch(user, ownedIds, [
          existingShowRow.creator_id,
          existingShowRow.band_id,
        ]);
        if (!canModify) {
          return res.status(403).json({
            error: 'Forbidden: Not authorized to modify this show.',
          });
        }
      }

      const showRecord: Record<string, any> = {
        id: showId,
        name: showName,
        date: showDate,
        city: city || 'Tour City',
        state_province: state || null,
        country: String(body.country || 'USA').trim(),
        venue_address: address || null,
        venue_id: venueResolution.venueId || null,
        band_id: body.band_id || null,
        tour_id: body.tour_id || null,
        festival_name: body.festival_name || null,
        doors_time: body.doors_time || body.doorsTime || null,
        set_time: body.set_time || body.setTime || null,
        load_in_time: body.load_in_time || body.loadInTime || null,
        curfew_time: body.curfew_time || body.curfewTime || null,
        guarantee_amount: Number(body.guarantee_amount) || 0,
        status: String(body.status || 'Scheduled').trim(),
        genre: body.genre || undefined,
        genre_bucket: body.genre_bucket || 'extreme_metal',
        additional_notes: body.additional_notes || null,
      };

      if (venueResolution.venueId) {
        showRecord.external_event_key =
          body.external_event_key ||
          buildExternalEventKey(venueResolution.venueId, showDate, showName);
      }

      Object.keys(showRecord).forEach((k) => {
        if (showRecord[k] === undefined) delete showRecord[k];
      });

      let upsertRes = await sb
        .from('shows')
        .upsert(showRecord, { onConflict: 'id' })
        .select('id,name,date,city,state_province,venue_id,status,genre,genre_bucket')
        .single();

      if (
        upsertRes.error &&
        (upsertRes.error.code === '42703' ||
          upsertRes.error.code === 'PGRST204' ||
          String(upsertRes.error.message || '').toLowerCase().includes('does not exist'))
      ) {
        const fallbackRecord = { ...showRecord };
        delete fallbackRecord.venue_id;
        delete fallbackRecord.genre_bucket;
        delete fallbackRecord.external_event_key;
        upsertRes = await sb
          .from('shows')
          .upsert(fallbackRecord, { onConflict: 'id' })
          .select('id,name,date,city,state_province,status')
          .single();
      }

      if (upsertRes.error) {
        return res.status(500).json({ error: upsertRes.error.message || 'Failed to save show.' });
      }

      return res.json({
        success: true,
        show: {
          ...upsertRes.data,
          venue_id: upsertRes.data?.venue_id ?? venueResolution.venueId,
        },
        venueId: venueResolution.venueId,
        venueResolution,
      });
    } catch (err: any) {
      return res.status(500).json({ error: err.message || 'Failed to save show.' });
    }
  }
);

showsRouter.post('/api/parse-flyer', requireAuth, aiLimiter, express.json({ limit: '25mb' }), async (req, res) => {
  try {
    const { imageBase64, mimeType = 'image/jpeg' } = req.body;
    if (!imageBase64) {
      return res.status(400).json({ error: 'Missing imageBase64 payload' });
    }

    const ai = await getGemini();
    if (!ai) {
      return res.status(503).json({ error: 'Gemini AI is not configured on the server.' });
    }

    const cleanBase64 = imageBase64.replace(/^data:[^;]+;base64,/, '');

    const prompt = `Analyze this concert/tour flyer image carefully.
1. Determine if this is a "single_show" (one concert date at one venue) or a "tour_poster" (multiple dates/cities listed on a tour routing poster).
2. Extract all bands on the bill (headliner + support/opening bands).
3. Extract every date, city, state/country, venue name, doors/show time, cover price, and age restriction visible on the flyer.
   - Convert all dates to YYYY-MM-DD format if possible (use the year shown on the flyer, or assume ${new Date().getFullYear()} if no year is printed).
4. Enrich each extracted band with their likely genre and hometown/country based on your music knowledge, and enrich each venue with its estimated capacity and street address if known.

Return ONLY valid JSON matching the schema.`;

    const response = await ai.models.generateContent({
      model: 'gemini-2.5-flash',
      contents: [
        {
          inlineData: {
            data: cleanBase64,
            mimeType,
          },
        },
        { text: prompt },
      ],
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            flyerType: {
              type: Type.STRING,
              description: "Either 'single_show' or 'tour_poster'",
            },
            tourOrEventTitle: {
              type: Type.STRING,
              description: 'Name of the tour, festival, or concert event',
            },
            headliner: {
              type: Type.STRING,
              description: 'Primary headlining band name',
            },
            supportBands: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
              description: 'List of all support/opening bands on the flyer',
            },
            bandsMetadata: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  name: { type: Type.STRING },
                  role: { type: Type.STRING, description: 'Headliner, Direct Support, Opener' },
                  genre: { type: Type.STRING },
                  originCity: { type: Type.STRING },
                },
                required: ['name'],
              },
            },
            dates: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  date: { type: Type.STRING, description: 'YYYY-MM-DD format' },
                  rawDateText: {
                    type: Type.STRING,
                    description: "Original date text on flyer e.g. 'FRI OCT 14'",
                  },
                  city: { type: Type.STRING },
                  stateOrCountry: { type: Type.STRING },
                  venueName: { type: Type.STRING },
                  venueAddress: { type: Type.STRING },
                  estimatedVenueCapacity: { type: Type.INTEGER },
                  doorsTime: { type: Type.STRING, description: "e.g. '7:00 PM'" },
                  ticketPrice: { type: Type.STRING, description: "e.g. '$20 ADV / $25 DOS'" },
                  ageRestriction: { type: Type.STRING, description: "e.g. 'All Ages', '21+'" },
                  lineupOverride: {
                    type: Type.ARRAY,
                    items: { type: Type.STRING },
                    description: 'Specific bands playing this stop if different from main bill',
                  },
                },
                required: ['city', 'venueName'],
              },
            },
            promoterOrPresenter: { type: Type.STRING },
            ticketLinkOrInfo: { type: Type.STRING },
          },
          required: ['flyerType', 'headliner', 'supportBands', 'dates'],
        },
      },
    });

    const parsed = JSON.parse(response.text || '{}');

    const sb = getSupabaseService();
    if (sb && Array.isArray(parsed.dates)) {
      for (const stop of parsed.dates) {
        if (stop?.venueName && stop?.city) {
          try {
            const resolved = await resolveOrCreateBlackBookVenue(sb, {
              venueName: stop.venueName,
              city: stop.city,
              state: stop.stateOrCountry || '',
              address: stop.venueAddress || null,
              capacity: stop.estimatedVenueCapacity || undefined,
              createdByUserId: req.authUser!.id,
              source: 'auto_show_entry',
            });
            if (resolved.venueId) {
              stop.venue_id = resolved.venueId;
              stop.venueId = resolved.venueId;
              stop.venueMatchReason = resolved.matchReason;
            }
          } catch (_) {}
        }
      }
    }

    return res.json({
      success: true,
      data: parsed,
    });
  } catch (err: any) {
    console.error('[FLYER OCR PARSE ERROR]', err);
    return res
      .status(500)
      .json({ error: err.message || 'Failed to parse flyer with Gemini Vision' });
  }
});

// ============================================================
// SHOW RSVPS
// ============================================================
showsRouter.get('/api/shows/rsvps', requireAuth, (req, res) => {
  try {
    const authUser = req.authUser!;
    const { userId, userEmail, showId } = req.query;
    let rsvps = readShowRsvps();
    if (!authUser.isAdmin) {
      rsvps = rsvps.filter(
        (r) =>
          r.user_id === authUser.id ||
          (authUser.email && r.user_email?.toLowerCase() === authUser.email.toLowerCase())
      );
    } else {
      if (userId) {
        rsvps = rsvps.filter((r) => r.user_id === userId || r.user_email === userId);
      }
      if (userEmail) {
        rsvps = rsvps.filter(
          (r) => r.user_email?.toLowerCase() === String(userEmail).toLowerCase()
        );
      }
    }
    if (showId) {
      rsvps = rsvps.filter((r) => r.show_id === showId);
    }
    res.json({ success: true, count: rsvps.length, rsvps });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to load RSVPs' });
  }
});

showsRouter.post(
  '/api/shows/rsvp',
  requireAuth,
  apiMutationLimiter,
  express.json(),
  async (req, res) => {
    try {
      const authUser = req.authUser!;
      const {
        show_id,
        show_title,
        show_date,
        venue_name,
        city,
        user_email,
        pushSubscription,
      } = req.body;
      if (!show_id || !show_title) {
        return res.status(400).json({ error: 'show_id and show_title are required' });
      }

      const verifiedUserId = authUser.id;
      const verifiedEmail =
        authUser.email ||
        (typeof user_email === 'string' ? user_email.trim().toLowerCase() : undefined);

      const rsvps = readShowRsvps();
      const rsvpKey = `rsvp_${show_id}_${verifiedUserId}`;
      const existingIdx = rsvps.findIndex(
        (r) =>
          r.id === rsvpKey ||
          (r.show_id === String(show_id) &&
            (r.user_id === verifiedUserId ||
              (verifiedEmail && r.user_email?.toLowerCase() === verifiedEmail)))
      );

      const rsvpRecord: ShowRsvp = {
        id: existingIdx >= 0 ? rsvps[existingIdx].id : rsvpKey,
        show_id: String(show_id),
        user_id: verifiedUserId,
        user_email:
          verifiedEmail || (existingIdx >= 0 ? rsvps[existingIdx].user_email : undefined),
        show_title: String(show_title),
        show_date: String(show_date || new Date().toISOString().split('T')[0]),
        venue_name: venue_name || (existingIdx >= 0 ? rsvps[existingIdx].venue_name : undefined),
        city: city || (existingIdx >= 0 ? rsvps[existingIdx].city : undefined),
        reminder_sent_24h: false,
        created_at:
          existingIdx >= 0 ? rsvps[existingIdx].created_at : new Date().toISOString(),
      };

      if (existingIdx >= 0) {
        rsvps[existingIdx] = rsvpRecord;
      } else {
        rsvps.push(rsvpRecord);
      }

      writeShowRsvps(rsvps);

      const { fcmToken, token, platform: devicePlatform, sendReminderNow } = req.body || {};
      const resolvedToken = fcmToken || token;

      if (pushSubscription && pushSubscription.endpoint) {
        await registerPushSubscription({
          userId: verifiedUserId,
          userEmail: verifiedEmail,
          platform: 'web',
          webPushSubscription: pushSubscription,
        });
        const subs = await loadPushSubscriptionsAsync();
        const subEndpoint = pushSubscription.endpoint;
        const subIdx = subs.findIndex((s) => s.subscription?.endpoint === subEndpoint);
        const subEntry = {
          id:
            subIdx >= 0
              ? subs[subIdx].id
              : `sub_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
          subscription: pushSubscription,
          userId: verifiedUserId,
          userEmail: verifiedEmail,
          created_at: new Date().toISOString(),
          last_used_at: new Date().toISOString(),
        };
        if (subIdx >= 0) subs[subIdx] = subEntry;
        else subs.push(subEntry);
        writePushSubscriptions(subs);
      } else if (resolvedToken && typeof resolvedToken === 'string') {
        await registerPushSubscription({
          userId: verifiedUserId,
          userEmail: verifiedEmail,
          platform: devicePlatform || 'android',
          fcmToken: resolvedToken,
        });
      }

      // Check if show falls within immediate 24-32h window or explicit reminder request
      let pushResult = null;
      const now = new Date();
      const tomorrowStr = new Date(now.getTime() + 24 * 60 * 60 * 1000).toISOString().split('T')[0];
      const todayStr = now.toISOString().split('T')[0];
      const cleanDateStr = String(rsvpRecord.show_date || '').split('T')[0];
      const showTimeMs = new Date(rsvpRecord.show_date || '').getTime();
      const hoursDiff = !isNaN(showTimeMs) ? (showTimeMs - now.getTime()) / (1000 * 60 * 60) : 999;
      const isImmediateWindow =
        Boolean(sendReminderNow) ||
        cleanDateStr === tomorrowStr ||
        cleanDateStr === todayStr ||
        (hoursDiff >= -2 && hoursDiff <= 32);

      if (isImmediateWindow) {
        pushResult = await dispatchPushToUsers({
          userIds: [verifiedUserId],
          userEmails: verifiedEmail ? [verifiedEmail] : undefined,
          title: `🔥 Concert Alert: ${rsvpRecord.show_title}`,
          body: `Reminder: ${rsvpRecord.show_title}${rsvpRecord.venue_name ? ` at ${rsvpRecord.venue_name}` : ''}${rsvpRecord.city ? ` (${rsvpRecord.city})` : ''} is coming up! Your digital pass is ready in your pit list.`,
          tag: `nexus-rsvp-24h-${rsvpRecord.show_id}`,
          data: {
            type: 'show_reminder',
            targetId: String(rsvpRecord.show_id),
            route: '/shows',
            targetTab: 'social',
            category: 'vip_guestlist_access',
            priority: 'P1',
            workspace: 'fan_only',
            showId: String(rsvpRecord.show_id),
            showTitle: rsvpRecord.show_title,
          },
        });
        if (pushResult.delivered + pushResult.fcmSkipped > 0) {
          rsvpRecord.reminder_sent_24h = true;
          const idx = rsvps.findIndex((r) => r.id === rsvpRecord.id);
          if (idx >= 0) rsvps[idx] = rsvpRecord;
          writeShowRsvps(rsvps);
        }
      }

      await syncRsvpToSupabase(rsvpRecord);

      if (verifiedEmail) {
        void sendShowRsvpConfirmationEmail({
          to: verifiedEmail,
          showId: rsvpRecord.show_id,
          showTitle: rsvpRecord.show_title,
          showDate: rsvpRecord.show_date,
          venueName: rsvpRecord.venue_name,
          city: rsvpRecord.city,
        }).catch(() => {});
      }

      console.log(
        `[SHOW RSVP SUCCESS] Registered RSVP for "${show_title}" (ID: ${show_id}, User: ${verifiedEmail || verifiedUserId})`
      );
      res.json({ success: true, rsvp: rsvpRecord, ...(pushResult ? { pushResult } : {}) });
    } catch (err: any) {
      console.error('[SHOW RSVP ERROR]', err);
      res.status(500).json({ error: err.message || 'Failed to register RSVP' });
    }
  }
);

// ============================================================
// SHOW SETTLEMENT FINALIZATION + SERVER-TRIGGERED PUSH ALERT
// ============================================================
showsRouter.post(
  '/api/shows/settlements',
  requireAuth,
  apiMutationLimiter,
  express.json(),
  async (req: express.Request, res: express.Response) => {
    try {
      const authUser = req.authUser!;
      const sb = getSupabaseService();
      const {
        show_id,
        showId,
        show_title,
        showTitle,
        band_id,
        bandId,
        gross_merch_sales = 0,
        venue_cut_apparel_pct = 0,
        venue_cut_media_pct = 0,
        show_guarantee = 0,
        variance_penalty_total = 0,
        net_venue_cut = 0,
        band_net_payout = 0,
        artist_signature = '',
        venue_signature = '',
        status = 'settled',
        finalize = true,
        recipientUserIds = [],
        currency: bodyCurrency,
        settlement_currency: bodySettlementCurrency,
      } = req.body || {};

      const resolvedShowId = String(show_id || showId || '').trim();
      if (!resolvedShowId) {
        return res.status(400).json({ error: 'show_id is required' });
      }

      const resolvedBandId = band_id || bandId || null;
      if (resolvedBandId && !authUser.isAdmin) {
        const ownsBand = await assertBandOrEntityOwner(sb, authUser, String(resolvedBandId));
        if (!ownsBand) {
          return res.status(403).json({ error: 'Forbidden: Not authorized to settle this show.' });
        }
      }

      const nowIso = new Date().toISOString();
      const settlementPayload = {
        show_id: resolvedShowId,
        created_at: nowIso,
        gross_merch_sales: Number(gross_merch_sales) || 0,
        venue_cut_apparel_pct: Number(venue_cut_apparel_pct) || 0,
        venue_cut_media_pct: Number(venue_cut_media_pct) || 0,
        show_guarantee: Number(show_guarantee) || 0,
        variance_penalty_total: Number(variance_penalty_total) || 0,
        net_venue_cut: Number(net_venue_cut) || 0,
        band_net_payout: Number(band_net_payout) || 0,
        artist_signature: String(artist_signature || ''),
        venue_signature: String(venue_signature || ''),
        status: String(status || 'settled'),
      };

      const targetRecipientIds = new Set<string>();
      if (authUser.isAdmin && Array.isArray(recipientUserIds)) {
        recipientUserIds.forEach((id: any) => {
          const clean = String(id || '').trim();
          if (clean) targetRecipientIds.add(clean);
        });
      }
      let resolvedTitle = String(show_title || showTitle || '').trim();
      let resolvedCurrency = String(bodySettlementCurrency || bodyCurrency || '').trim().toUpperCase();

      if (sb) {
        const { data: showRow } = await sb
          .from('shows')
          .select('id, show_name, headliner, creator_id, promoter_id, owner_id, band_id, currency, settlement_currency')
          .eq('id', resolvedShowId)
          .maybeSingle();

        if (showRow) {
          if (!resolvedTitle) {
            resolvedTitle = showRow.show_name || showRow.headliner || 'Live Show';
          }
          if (!resolvedCurrency) {
            resolvedCurrency = String(showRow.settlement_currency || showRow.currency || '').trim().toUpperCase();
          }
          if (!authUser.isAdmin) {
            const ownedIds = await getUserOwnedEntityIds(sb, authUser);
            const isShowParty = hasAnyOwnershipMatch(authUser, ownedIds, [
              showRow.creator_id,
              showRow.promoter_id,
              showRow.owner_id,
              showRow.band_id,
            ]);
            if (!isShowParty) {
              return res.status(403).json({ error: 'Forbidden: Not authorized to settle this show.' });
            }
          }
          if (showRow.creator_id) targetRecipientIds.add(String(showRow.creator_id));
          if (showRow.promoter_id) targetRecipientIds.add(String(showRow.promoter_id));
          if (showRow.owner_id) targetRecipientIds.add(String(showRow.owner_id));
        } else if (!authUser.isAdmin) {
          return res.status(404).json({ error: 'Show not found.' });
        }

        await sb.from('show_settlements_v1').insert([settlementPayload]);

        if (finalize !== false) {
          await sb
            .from('shows')
            .update({ status: 'Closed', revenue: settlementPayload.band_net_payout })
            .eq('id', resolvedShowId);
        }
      }

      if (!/^[A-Z]{3}$/.test(resolvedCurrency)) {
        resolvedCurrency = 'USD';
      }
      const formatPayoutAmount = (amount: number, curr: string) => {
        const zeroDecimal = new Set(['JPY', 'KRW', 'VND', 'CLP', 'ISK']).has(curr);
        try {
          return new Intl.NumberFormat('en-US', {
            style: 'currency',
            currency: curr,
            minimumFractionDigits: zeroDecimal ? 0 : 2,
            maximumFractionDigits: zeroDecimal ? 0 : 2,
          }).format(amount);
        } catch {
          return `${curr} ${zeroDecimal ? Math.round(amount) : amount.toFixed(2)}`;
        }
      };

      if (targetRecipientIds.size === 0) {
        targetRecipientIds.add(authUser.id);
      }

      const notifTitle = `💰 Settlement Locked${resolvedTitle ? `: ${resolvedTitle}` : ''}`;
      const formattedPayout = formatPayoutAmount(settlementPayload.band_net_payout, resolvedCurrency);
      const notifBody = `Show settlement finalized. Net band payout: ${formattedPayout}.`;

      if (sb) {
        for (const uid of targetRecipientIds) {
          try {
            await sb.from('nexus_notifications').insert([
              {
                id: `notif_settle_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
                user_id: uid,
                actor_id: authUser.id,
                type: 'settlement',
                title: notifTitle,
                message: notifBody,
                is_read: false,
                read: false,
                created_at: nowIso,
              },
            ]);
          } catch (_) {}
        }
      }

      const pushResult = await dispatchPushToUsers({
        userIds: Array.from(targetRecipientIds),
        title: notifTitle,
        body: notifBody,
        tag: `nexus-settlement-${resolvedShowId}`,
        data: {
          type: 'notice',
          targetId: resolvedShowId,
          route: '/shows',
          targetTab: 'shows',
          category: 'settlement',
          priority: 'P0',
          showId: resolvedShowId,
          payout: String(settlementPayload.band_net_payout),
        },
      });

      return res.json({
        success: true,
        settlement: settlementPayload,
        pushResult,
      });
    } catch (err: any) {
      console.error('[SHOW SETTLEMENT ERROR]', err);
      return res.status(500).json({ error: err.message || 'Failed to finalize show settlement' });
    }
  }
);

// ============================================================
// SHOW TICKET VELOCITY / SALE ALERT + SERVER-TRIGGERED PUSH
// ============================================================
showsRouter.post(
  '/api/shows/ticket-alert',
  requireAuth,
  apiMutationLimiter,
  express.json(),
  async (req: express.Request, res: express.Response) => {
    try {
      const authUser = req.authUser!;
      const sb = getSupabaseService();
      const {
        show_id,
        showId,
        show_title,
        showTitle,
        venue_name,
        venueName,
        city,
        percentage,
        quantity = 1,
        gateRevenue = 0,
        recipientUserId,
        recipientUserIds = [],
        buyerUserId,
        alertType = 'ticket_velocity',
      } = req.body || {};

      const resolvedShowId = String(show_id || showId || '').trim();
      let resolvedTitle = String(show_title || showTitle || '').trim();
      const resolvedVenue = String(venue_name || venueName || '').trim();

      if (!resolvedShowId && !resolvedTitle) {
        return res.status(400).json({ error: 'showId or showTitle is required' });
      }

      const targetIds = new Set<string>();
      if (authUser.isAdmin) {
        if (recipientUserId) targetIds.add(String(recipientUserId).trim());
        if (Array.isArray(recipientUserIds)) {
          recipientUserIds.forEach((id: any) => {
            if (id) targetIds.add(String(id).trim());
          });
        }
      }

      let isVerifiedShowParty = authUser.isAdmin;
      if (sb && resolvedShowId) {
        const { data: showRow } = await sb
          .from('shows')
          .select('id, show_name, headliner, creator_id, promoter_id, owner_id, band_id')
          .eq('id', resolvedShowId)
          .maybeSingle();

        if (showRow) {
          if (!resolvedTitle) resolvedTitle = showRow.show_name || showRow.headliner || 'Live Show';
          if (!authUser.isAdmin) {
            const ownedIds = await getUserOwnedEntityIds(sb, authUser);
            isVerifiedShowParty = hasAnyOwnershipMatch(authUser, ownedIds, [
              showRow.creator_id,
              showRow.promoter_id,
              showRow.owner_id,
              showRow.band_id,
            ]);
          }
          if (isVerifiedShowParty) {
            if (showRow.creator_id) targetIds.add(String(showRow.creator_id));
            if (showRow.promoter_id) targetIds.add(String(showRow.promoter_id));
            if (showRow.owner_id) targetIds.add(String(showRow.owner_id));
          }
        }
      }

      if (!isVerifiedShowParty) {
        if (alertType !== 'ticket_confirmation') {
          return res.status(403).json({
            error: 'Forbidden: Only the show owner, promoter, band, or an admin may dispatch ticket alerts.',
          });
        }
        targetIds.clear();
        targetIds.add(authUser.id);
      } else if (buyerUserId && String(buyerUserId) === authUser.id) {
        targetIds.add(authUser.id);
      }

      if (targetIds.size === 0) {
        targetIds.add(authUser.id);
      }

      const cleanTitle = resolvedTitle || 'Live Show';
      const pctText = percentage !== undefined ? `${percentage}% sold` : `${quantity} pass(es) issued`;
      const notifTitle =
        alertType === 'ticket_confirmation'
          ? `🎟️ Pass Issued: ${cleanTitle}`
          : `💰 Ticket Alert: ${cleanTitle}`;
      const notifBody = `${pctText}${resolvedVenue ? ` at ${resolvedVenue}` : ''}${city ? ` (${city})` : ''}${Number(gateRevenue) > 0 ? ` — Gate revenue: $${Number(gateRevenue).toFixed(2)}` : ''}.`;

      if (sb) {
        const nowIso = new Date().toISOString();
        for (const uid of targetIds) {
          try {
            await sb.from('nexus_notifications').insert([
              {
                id: `notif_tkt_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
                user_id: uid,
                actor_id: authUser.id,
                type: String(alertType),
                title: notifTitle,
                message: notifBody,
                is_read: false,
                read: false,
                created_at: nowIso,
              },
            ]);
          } catch (_) {}
        }
      }

      const pushResult = await dispatchPushToUsers({
        userIds: Array.from(targetIds),
        title: notifTitle,
        body: notifBody,
        tag: `nexus-ticket-${resolvedShowId || 'sale'}`,
        data: {
          type: 'notice',
          targetId: resolvedShowId || cleanTitle,
          route: '/sales',
          targetTab: 'sales',
          category: 'ticket_velocity',
          priority: 'P0',
          showId: resolvedShowId,
          percentage: percentage !== undefined ? String(percentage) : '',
          quantity: String(quantity),
        },
      });

      if (alertType === 'ticket_confirmation') {
        const buyerEmail = String(
          req.body?.buyerEmail || req.body?.attendeeEmail || authUser.email || ''
        )
          .trim()
          .toLowerCase();
        if (buyerEmail) {
          void sendTicketConfirmationEmail({
            to: buyerEmail,
            showTitle: cleanTitle,
            showDate: typeof req.body?.showDate === 'string' ? req.body.showDate : undefined,
            venueName: resolvedVenue || undefined,
            city: typeof city === 'string' ? city : undefined,
            tierName: typeof req.body?.tierName === 'string' ? req.body.tierName : 'General Admission',
            quantity: Number(quantity) || 1,
            passToken: typeof req.body?.passToken === 'string' ? req.body.passToken : undefined,
            orderId: typeof req.body?.orderId === 'string' ? req.body.orderId : undefined,
          }).catch(() => {});
        }
      }

      return res.json({
        success: true,
        pushResult,
      });
    } catch (err: any) {
      console.error('[SHOW TICKET ALERT ERROR]', err);
      return res.status(500).json({ error: err.message || 'Failed to dispatch ticket alert' });
    }
  }
);

showsRouter.delete(
  '/api/shows/rsvp/:showId',
  requireAuth,
  apiMutationLimiter,
  express.json(),
  async (req, res) => {
    try {
      const authUser = req.authUser!;
      const { showId } = req.params;
      const { userId, userEmail } = req.body || {};
      const targetUserId = authUser.isAdmin && userId ? String(userId) : authUser.id;
      const targetEmail =
        authUser.isAdmin && userEmail ? String(userEmail).toLowerCase() : authUser.email;

      let rsvps = readShowRsvps();
      rsvps = rsvps.filter((r) => {
        if (r.show_id !== showId) return true;
        if (targetUserId && r.user_id === targetUserId) return false;
        if (targetEmail && r.user_email?.toLowerCase() === targetEmail) return false;
        if (authUser.isAdmin && !userId && !userEmail) return false;
        return true;
      });

      writeShowRsvps(rsvps);

      const supabase = getSupabaseService();
      if (supabase) {
        try {
          let q = supabase.from('show_rsvps').delete().eq('show_id', showId);
          if (targetUserId) q = q.eq('user_id', targetUserId);
          else if (targetEmail) q = q.eq('user_email', targetEmail);
          await q;
        } catch (_) {}
      }

      res.json({ success: true, showId });
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'Failed to cancel RSVP' });
    }
  }
);

// ============================================================
// VENUES PERSISTENCE & CROSS-DEVICE SYNC APIS
// ============================================================
const venuesCacheFile = path.join(dataDir, 'venues_cache.json');

const initialSeededVenues = [
  {
    id: 'v-seed-1',
    name: 'Saint Vitus Bar',
    city: 'Brooklyn',
    state: 'NY',
    address: '1120 Manhattan Ave',
    capacity: 250,
    contact: 'booking@saintvitusbar.com',
    soundSystem: 'D&B Audiotechnik V-Series, Midas M32 Console',
    stageDimensions: '18ft x 12ft x 2ft',
    greenRoom: 'Basement lounge behind stage, private restroom, mini-fridge',
    loadIn: 'Street level through front double doors on Manhattan Ave',
    genres: 'Metal, Doom, Hardcore, Experimental',
    notes: 'Iconic underground metal venue. Strict 11pm live music curfew on weeknights.',
    status: 'Verified',
  },
  {
    id: 'v-seed-2',
    name: 'The Regent Theater',
    city: 'Los Angeles',
    state: 'CA',
    address: '448 S Main St',
    capacity: 1100,
    contact: 'talent@regentdtla.com',
    soundSystem: 'L-Acoustics Kara II Line Array, Avid S6L FOH & Monitors',
    stageDimensions: '36ft x 24ft x 4ft',
    greenRoom: '2 upstairs dressing rooms with showers, catering area',
    loadIn: 'Rear alley dock off 5th & Main, ramp access directly to stage left',
    genres: 'Death Metal, Industrial, Punk, Post-Punk, Alternative',
    notes: 'Historic sloping floor theater in DTLA. In-house pizza shop attached.',
    status: 'Verified',
  },
  {
    id: 'v-seed-3',
    name: 'Reggies Rock Club',
    city: 'Chicago',
    state: 'IL',
    address: '2105 S State St',
    capacity: 400,
    contact: 'booking@reggieslive.com',
    soundSystem: 'JBL VTX Line Array, Allen & Heath dLive S5000',
    stageDimensions: '24ft x 16ft x 3.5ft',
    greenRoom: 'Large second-floor green room with laundry, shower, and kitchenette',
    loadIn: 'Dedicated tour bus parking out front, ramp load-in through side alley door',
    genres: 'Metal, Thrash, Punk, Stoner Rock, Hardcore',
    notes: 'Very tour-friendly venue with record store and rooftop bar attached.',
    status: 'Verified',
  },
  {
    id: 'v-seed-4',
    name: 'Mohawk',
    city: 'Austin',
    state: 'TX',
    address: '912 Red River St',
    capacity: 650,
    contact: 'booking@mohawkaustin.com',
    soundSystem: 'Martin Audio Wavefront Precision, Midas Pro2',
    stageDimensions: '26ft x 18ft (Outdoor Stage), 16ft x 10ft (Indoor)',
    greenRoom: 'Backstage artist patio and climate-controlled green room',
    loadIn: 'Red River St loading zone, direct ramp to outdoor stage',
    genres: 'Metal, Indie, Punk, Noise Rock, Doom',
    notes: 'Multi-level indoor/outdoor Red River Cultural District staple.',
    status: 'Verified',
  },
  {
    id: 'v-seed-5',
    name: 'The Masquerade (Hell Stage)',
    city: 'Atlanta',
    state: 'GA',
    address: '50 Lower Alabama St',
    capacity: 550,
    contact: 'booking@masqueradeatlanta.com',
    soundSystem: 'Electro-Voice X-Line Advance, Yamaha CL5',
    stageDimensions: '28ft x 18ft x 3.5ft',
    greenRoom: 'Private suite behind stage with shower and Wi-Fi',
    loadIn: 'Underground loading dock with freight elevator to stage level',
    genres: 'Metalcore, Deathcore, Heavy Metal, Goth, Emo',
    notes: 'Located in Kenny’s Alley at Underground Atlanta. Three stages (Heaven, Hell, Purgatory).',
    status: 'Verified',
  },
  {
    id: 'v-seed-6',
    name: '1720',
    city: 'Los Angeles',
    state: 'CA',
    address: '1720 E 16th St',
    capacity: 750,
    contact: 'info@1720.la',
    soundSystem: 'Funktion-One Evo 6 / L-Acoustics, DiGiCo SD12',
    stageDimensions: '30ft x 20ft x 3ft',
    greenRoom: 'Two private green rooms behind stage',
    loadIn: 'Ground-level roll-up warehouse door on 16th St',
    genres: 'Extreme Metal, Hardcore, Doom, Electronic, Underground',
    notes: 'Industrial warehouse venue in DTLA Arts District border.',
    status: 'Verified',
  },
];

import { BUILT_IN_BLACK_BOOK_VENUES } from '../seeds/seedVenuesData';

async function loadCachedVenues(): Promise<any[]> {
  try {
    if (fs.existsSync(venuesCacheFile)) {
      const content = await fs.promises.readFile(venuesCacheFile, 'utf8');
      if (content && content.trim()) {
        const parsed = JSON.parse(content);
        if (Array.isArray(parsed) && parsed.length > initialSeededVenues.length) return parsed;
      }
    }
  } catch (e) {
    console.warn('[SERVER VENUES] Local cache read warning:', e);
  }
  const combinedSeed = [
    ...initialSeededVenues,
    ...BUILT_IN_BLACK_BOOK_VENUES.map((v) => ({
      id: v.id,
      name: v.name,
      city: v.city,
      state: v.state,
      country: v.country || 'USA',
      address: v.fullAddress || v.streetAddress,
      street_address: v.streetAddress,
      capacity: v.capacity,
      payout_rating: v.payoutRating,
      load_in_rating: v.loadInRating,
      genre_fit: v.genreFit,
      contact: v.contactEmail || v.contactPhone || v.contactName,
      email: v.contactEmail,
      phone: v.contactPhone,
      buyers: v.contactName,
      website: v.website,
      notes: v.parkingNotes || v.notes,
      tags: v.tags,
      status: 'Verified',
    })),
  ];
  try {
    await fs.promises.writeFile(
      venuesCacheFile,
      JSON.stringify(combinedSeed, null, 2),
      'utf8'
    );
  } catch (_) {}
  return combinedSeed;
}

async function saveCachedVenues(venuesList: any[]): Promise<void> {
  try {
    const existing = await loadCachedVenues();
    const map = new Map<string, any>();
    existing.forEach((v: any) => {
      if (v && v.name) {
        const key = v.id || `${v.name.toLowerCase()}_${(v.city || '').toLowerCase()}`;
        map.set(key, v);
      }
    });
    venuesList.forEach((v: any) => {
      if (v && v.name) {
        const key = v.id || `${v.name.toLowerCase()}_${(v.city || '').toLowerCase()}`;
        map.set(key, {
          ...(map.get(key) || {}),
          ...v,
          updatedAt: new Date().toISOString(),
        });
      }
    });
    await fs.promises.writeFile(
      venuesCacheFile,
      JSON.stringify(Array.from(map.values()), null, 2),
      'utf8'
    );
  } catch (e) {
    console.warn('[SERVER VENUES] Local cache write warning:', e);
  }
}

showsRouter.get('/api/venues', async (req: express.Request, res: express.Response) => {
  try {
    const allVenues = await loadCachedVenues();
    const q = String(req.query.q || '').trim().toLowerCase();
    const hasPagination = req.query.page !== undefined || req.query.limit !== undefined;
    const page = Math.max(0, Number(req.query.page) || 0);
    const limit = Math.min(Math.max(Number(req.query.limit) || 20, 1), 100);

    let filtered = allVenues;
    if (q) {
      filtered = allVenues.filter((v: any) => {
        const hay = `${v?.name || ''} ${v?.city || ''} ${v?.state || ''} ${v?.address || ''} ${(v?.tags || []).join(' ')}`.toLowerCase();
        return hay.includes(q);
      });
    }

    const venues = hasPagination
      ? filtered.slice(page * limit, page * limit + limit)
      : filtered;

    res.json({ success: true, total: filtered.length, page, limit, venues });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to load venues' });
  }
});

function findMatchingVenue(existing: any[], venue: any): any | undefined {
  const normId = venue?.id ? String(venue.id).trim().toLowerCase() : '';
  const normName = String(venue?.name || '').trim().toLowerCase();
  const normCity = String(venue?.city || '').trim().toLowerCase();
  return existing.find((v: any) => {
    if (!v) return false;
    if (normId && v.id && String(v.id).trim().toLowerCase() === normId) return true;
    if (normName && normCity) {
      return (
        String(v.name || '').trim().toLowerCase() === normName &&
        String(v.city || '').trim().toLowerCase() === normCity
      );
    }
    return false;
  });
}

function isServerVenueClaimedOrLocked(venue: any): boolean {
  if (!venue || typeof venue !== 'object') return false;
  if (venue.is_locked === true) return true;
  if (String(venue.locked_by || '').trim().length > 0) return true;
  if (String(venue.claimed_by || '').trim().length > 0) return true;
  if (String(venue.claimed_by_user_id || '').trim().length > 0) return true;
  const claimStatus = String(venue.claim_status || '').trim().toLowerCase();
  if (claimStatus === 'claimed' || claimStatus === 'verified') return true;
  const status = String(venue.status || '').trim().toLowerCase();
  if (status === 'claimed') return true;
  return false;
}

function canAuthUserModifyVenue(
  matched: any | undefined,
  authUser: { id: string; isAdmin: boolean },
  ownedEntityIds?: Set<string>
): { allowed: boolean; isLocked: boolean } {
  if (!matched) return { allowed: true, isLocked: false };
  const locked = isServerVenueClaimedOrLocked(matched);
  if (!locked) {
    // Community additions and edits are allowed on unlocked/unclaimed stubs
    return { allowed: true, isLocked: false };
  }
  if (authUser.isAdmin) {
    return { allowed: true, isLocked: true };
  }
  const owned = ownedEntityIds || new Set<string>([authUser.id]);
  const ownerMatched = hasAnyOwnershipMatch(authUser as any, owned, [
    matched.claimed_by,
    matched.claimed_by_user_id,
    matched.locked_by,
    matched.promoter_id,
  ]);
  return { allowed: ownerMatched, isLocked: true };
}

function sanitizeIncomingVenueLockFields(
  incoming: Record<string, any>,
  existing: Record<string, any> | undefined,
  isAdmin: boolean
): Record<string, any> {
  if (isAdmin) return incoming;
  const sanitized = { ...incoming };
  // Non-admins cannot spoof claim/lock state via community edits
  sanitized.is_locked = existing?.is_locked ?? false;
  sanitized.locked_by = existing?.locked_by ?? null;
  sanitized.claimed_by = existing?.claimed_by ?? null;
  sanitized.claimed_by_user_id = existing?.claimed_by_user_id ?? null;
  sanitized.claim_status = existing?.claim_status ?? 'unclaimed';
  if (sanitized.status === 'claimed' && existing?.status !== 'claimed') {
    sanitized.status = existing?.status || 'unclaimed';
  }
  return sanitized;
}

showsRouter.post(
  '/api/venues',
  requireAuth,
  apiMutationLimiter,
  async (req: express.Request, res: express.Response) => {
    try {
      const venue = req.body?.venue || req.body;
      if (!venue || !venue.name) {
        return res.status(400).json({ error: 'Venue name is required' });
      }
      const existing = await loadCachedVenues();
      const matched = findMatchingVenue(existing, venue);
      let ownedEntityIds: Set<string> | undefined;
      if (matched && isServerVenueClaimedOrLocked(matched) && !req.authUser!.isAdmin) {
        const supabase = getSupabaseService(req.headers.authorization || null);
        ownedEntityIds = await getUserOwnedEntityIds(supabase, req.authUser!);
      }
      const perm = canAuthUserModifyVenue(matched, req.authUser!, ownedEntityIds);
      if (!perm.allowed) {
        return res.status(403).json({
          error:
            'Forbidden: This Black Book venue card is claimed and locked by its verified owner.',
        });
      }
      const safeVenue = sanitizeIncomingVenueLockFields(venue, matched, req.authUser!.isAdmin);
      const venueWithOwner = {
        ...safeVenue,
        created_by: matched ? matched.created_by || req.authUser!.id : req.authUser!.id,
        updated_by: req.authUser!.id,
      };
      await saveCachedVenues([venueWithOwner]);
      const updated = await loadCachedVenues();
      res.json({ success: true, venue: venueWithOwner, count: updated.length });
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'Failed to save venue' });
    }
  }
);

showsRouter.post(
  '/api/venues/batch',
  requireAuth,
  apiMutationLimiter,
  async (req: express.Request, res: express.Response) => {
    try {
      const venues = req.body?.venues || (Array.isArray(req.body) ? req.body : []);
      if (!Array.isArray(venues) || venues.length === 0) {
        return res.status(400).json({ error: 'Venues array is required' });
      }
      const existing = await loadCachedVenues();
      let ownedEntityIds: Set<string> | undefined;
      const sanitizedVenues: any[] = [];
      for (const venue of venues) {
        if (!venue || !venue.name) continue;
        const matched = findMatchingVenue(existing, venue);
        if (matched && isServerVenueClaimedOrLocked(matched) && !req.authUser!.isAdmin && !ownedEntityIds) {
          const supabase = getSupabaseService(req.headers.authorization || null);
          ownedEntityIds = await getUserOwnedEntityIds(supabase, req.authUser!);
        }
        const perm = canAuthUserModifyVenue(matched, req.authUser!, ownedEntityIds);
        if (!perm.allowed) {
          return res.status(403).json({
            error: `Forbidden: "${matched.name}" is claimed and locked by its verified owner.`,
          });
        }
        const safeVenue = sanitizeIncomingVenueLockFields(venue, matched, req.authUser!.isAdmin);
        sanitizedVenues.push({
          ...safeVenue,
          created_by: matched ? matched.created_by || req.authUser!.id : req.authUser!.id,
          updated_by: req.authUser!.id,
        });
      }
      await saveCachedVenues(sanitizedVenues);
      const updated = await loadCachedVenues();
      res.json({ success: true, count: updated.length, venues: updated });
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'Failed to batch save venues' });
    }
  }
);

showsRouter.post(
  '/api/venues/batch-delete',
  requireAuth,
  apiMutationLimiter,
  async (req: express.Request, res: express.Response) => {
    try {
      const { ids = [], keys = [] } = req.body || {};
      const idSet = new Set((ids as string[]).map((id: string) => String(id).trim().toLowerCase()));
      const keySet = new Set((keys as string[]).map((k: string) => String(k).trim().toLowerCase()));

      const existing = await loadCachedVenues();
      const needsOwnedLookup =
        !req.authUser!.isAdmin &&
        existing.some((v: any) => v && isServerVenueClaimedOrLocked(v));
      const ownedEntityIds = needsOwnedLookup
        ? await getUserOwnedEntityIds(getSupabaseService(req.headers.authorization || null), req.authUser!)
        : undefined;

      const filtered = existing.filter((v: any) => {
        if (!v) return false;
        const matchedById = v.id && idSet.has(String(v.id).trim().toLowerCase());
        const key = `${(v.name || '').trim().toLowerCase()}_${(v.city || '').trim().toLowerCase()}`;
        const matchedByKey = keySet.has(key);
        if (matchedById || matchedByKey) {
          const perm = canAuthUserModifyVenue(v, req.authUser!, ownedEntityIds);
          if (!perm.allowed) {
            return true;
          }
          // For unlocked cards, preserve creator/admin guard on destructive bulk delete
          if (!perm.isLocked && !req.authUser!.isAdmin && v.created_by && v.created_by !== req.authUser!.id) {
            return true;
          }
          return false;
        }
        return true;
      });

      await fs.promises.writeFile(venuesCacheFile, JSON.stringify(filtered, null, 2), 'utf8');
      res.json({
        success: true,
        count: filtered.length,
        purgedCount: existing.length - filtered.length,
      });
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'Failed to batch delete venues' });
    }
  }
);

showsRouter.delete(
  '/api/venues/:id',
  requireAuth,
  apiMutationLimiter,
  async (req: express.Request, res: express.Response) => {
    try {
      const venueId = req.params.id;
      const venueName = ((req.query.name as string) || '').trim().toLowerCase();
      const venueCity = ((req.query.city as string) || '').trim().toLowerCase();

      const existing = await loadCachedVenues();
      const target = existing.find((v: any) => {
        if (!v) return false;
        if (venueId && venueId !== 'undefined' && venueId !== 'null' && v.id === venueId)
          return true;
        if (venueName && venueCity && v.name && v.city) {
          return (
            v.name.trim().toLowerCase() === venueName &&
            v.city.trim().toLowerCase() === venueCity
          );
        }
        return false;
      });

      if (target) {
        let ownedEntityIds: Set<string> | undefined;
        if (isServerVenueClaimedOrLocked(target) && !req.authUser!.isAdmin) {
          const supabase = getSupabaseService(req.headers.authorization || null);
          ownedEntityIds = await getUserOwnedEntityIds(supabase, req.authUser!);
        }
        const perm = canAuthUserModifyVenue(target, req.authUser!, ownedEntityIds);
        if (!perm.allowed) {
          return res.status(403).json({
            error: 'Forbidden: This venue card is claimed and locked by its verified owner.',
          });
        }
        if (
          !perm.isLocked &&
          !req.authUser!.isAdmin &&
          target.created_by &&
          target.created_by !== req.authUser!.id
        ) {
          return res.status(403).json({
            error: 'Forbidden: Only the venue creator or admin may remove this venue.',
          });
        }
      }

      const filtered = existing.filter((v: any) => {
        if (!v) return false;
        if (venueId && venueId !== 'undefined' && venueId !== 'null' && v.id === venueId) {
          return false;
        }
        if (venueName && venueCity && v.name && v.city) {
          if (
            v.name.trim().toLowerCase() === venueName &&
            v.city.trim().toLowerCase() === venueCity
          ) {
            return false;
          }
        }
        return true;
      });

      await fs.promises.writeFile(venuesCacheFile, JSON.stringify(filtered, null, 2), 'utf8');
      res.json({ success: true, count: filtered.length, deletedId: venueId });
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'Failed to delete venue' });
    }
  }
);

// ============================================================
// 4-TIER VENUE CALENDAR INGESTOR (MANUAL TRIGGER ONLY — NO CRON)
// ============================================================
showsRouter.post(
  '/api/venues/:id/sync-calendar',
  requireAuth,
  apiMutationLimiter,
  express.json(),
  async (req: express.Request, res: express.Response) => {
    try {
      const venueId = String(req.params.id || '').trim();
      if (!venueId) {
        return res.status(400).json({ error: 'Venue ID is required.' });
      }

      const sb = getSupabaseService();
      if (!sb) {
        return res.status(503).json({ error: 'Database unavailable.' });
      }

      const user = req.authUser!;

      // Load venue with explicit columns (fallback if calendar_source_url/status not yet migrated)
      const venueFullQuery = await sb
        .from('venues')
        .select('id,name,city,state_province,address,created_by,promoter_id,calendar_source_url,status')
        .eq('id', venueId)
        .maybeSingle();

      let venue: Record<string, any> | null = venueFullQuery.data || null;
      if (
        venueFullQuery.error &&
        (venueFullQuery.error.code === '42703' ||
          venueFullQuery.error.code === 'PGRST204' ||
          String(venueFullQuery.error.message || '').toLowerCase().includes('does not exist'))
      ) {
        const venueFallbackQuery = await sb
          .from('venues')
          .select('id,name,city,state_province,address,created_by,promoter_id')
          .eq('id', venueId)
          .maybeSingle();
        venue = venueFallbackQuery.data || null;
      }

      if (!venue) {
        return res.status(404).json({ error: 'Venue not found.' });
      }

      // Enforce Admin or Venue Owner authorization
      if (!user.isAdmin) {
        const ownedIds = await getUserOwnedEntityIds(sb, user);
        const isVenueOwner = hasAnyOwnershipMatch(user, ownedIds, [
          venue.created_by,
          venue.owner_id,
          venue.promoter_id,
          venue.id,
        ]);
        if (!isVenueOwner) {
          return res.status(403).json({
            error: 'Forbidden: Only an admin or the venue owner may sync this venue calendar.',
          });
        }
      }

      const overrideSourceUrl = String(
        req.body?.sourceUrl || req.body?.calendar_source_url || ''
      ).trim();
      const targetSourceUrl = overrideSourceUrl || String(venue.calendar_source_url || '').trim();

      if (!targetSourceUrl) {
        return res.status(400).json({
          error: 'A calendar_source_url or sourceUrl override is required to sync this venue.',
        });
      }

      // SSRF-validate before persisting calendar_source_url or fetching externally
      const safeParsedUrl = await assertSafeCalendarUrl(targetSourceUrl);
      const safeSourceUrl = safeParsedUrl.toString();

      if (overrideSourceUrl) {
        try {
          await sb
            .from('venues')
            .update({ calendar_source_url: safeSourceUrl })
            .eq('id', venueId);
        } catch {
          // Non-fatal if calendar_source_url column has not been migrated yet
        }
      }

      // Run 4-tier ingestor (Tier 1 ICS/Squarespace -> Tier 2 JSON-LD -> Tier 3 Aggregators -> Tier 4 Gemini)
      const ingestResult = await ingestVenueCalendar(safeSourceUrl, String(venue.name || 'Venue'));

      // Heavy-first tagging against public.bands directory + heavy scene keywords
      const knownBands = await loadKnownBandDirectory(sb, 500);
      const taggedEvents = tagCalendarEventsForVenue(venue.id, ingestResult.events, knownBands);

      let syncedCount = 0;
      const upsertWarnings: string[] = [];

      if (taggedEvents.length > 0) {
        const showRows = taggedEvents.map((evt) => ({
          id: evt.deterministicShowId,
          venue_id: venue!.id,
          name: evt.title,
          date: evt.date,
          city: venue!.city || 'TBA',
          state_province: venue!.state_province || null,
          venue_address: venue!.address || null,
          doors_time: evt.doorsTime || null,
          status: evt.status || 'Scheduled',
          genre: evt.resolvedGenre,
          genre_bucket: evt.genreBucket,
          tour_group_slug: buildTourGroupSlug(evt.headliner || evt.title, evt.title),
          external_source: 'venue_calendar',
          external_event_id: evt.externalEventKey,
          external_event_key: evt.externalEventKey,
          is_published: true,
          additional_notes: JSON.stringify({
            headliner: evt.headliner || evt.title,
            support_acts: evt.supportActs,
            ticket_url: evt.ticketUrl || null,
            calendar_tier: ingestResult.tierUsed,
            calendar_source_url: safeSourceUrl,
            matched_band_ids: evt.matchedBandIds,
            matched_band_names: evt.matchedBandNames,
            is_heavy_scene: evt.isHeavyScene,
          }),
        }));

        // Primary idempotent upsert on external_event_key
        const primaryUpsert = await sb
          .from('shows')
          .upsert(showRows, { onConflict: 'external_event_key' });

        if (!primaryUpsert.error) {
          syncedCount = showRows.length;
        } else {
          // Graceful fallback if external_event_key / genre_bucket / venue_id aren't indexed yet
          const fallbackRows = showRows.map((row) => {
            const copy: Record<string, any> = { ...row };
            const msg = String(primaryUpsert.error.message || '').toLowerCase();
            if (msg.includes('external_event_key')) delete copy.external_event_key;
            if (msg.includes('genre_bucket')) delete copy.genre_bucket;
            if (msg.includes('venue_id')) delete copy.venue_id;
            return copy;
          });

          const idUpsert = await sb
            .from('shows')
            .upsert(fallbackRows, { onConflict: 'id' });

          if (!idUpsert.error) {
            syncedCount = fallbackRows.length;
          } else {
            upsertWarnings.push(idUpsert.error.message || 'Upsert failed');
          }
        }
      }

      const extremeMetalCount = taggedEvents.filter(
        (e) => e.genreBucket === 'extreme_metal'
      ).length;
      const generalCount = taggedEvents.filter((e) => e.genreBucket === 'general').length;

      return res.json({
        success: true,
        venueId: venue.id,
        venueName: venue.name,
        sourceUrl: safeSourceUrl,
        resolvedFeedUrl: ingestResult.resolvedFeedUrl,
        tierUsed: ingestResult.tierUsed,
        aggregatorPlatform: ingestResult.aggregatorPlatform,
        syncedCount,
        totalExtracted: taggedEvents.length,
        extremeMetalCount,
        generalCount,
        warnings: upsertWarnings.length > 0 ? upsertWarnings : undefined,
        events: taggedEvents,
      });
    } catch (err: any) {
      const status = typeof err?.status === 'number' ? err.status : 500;
      return res.status(status).json({
        error: err?.message || 'Venue calendar sync failed.',
      });
    }
  }
);

// ============================================================
// TOUR PACKAGES PERSISTENCE & CROSS-DEVICE SYNC APIS
// ============================================================
const tourPackagesCacheFile = path.join(dataDir, 'tour_packages_cache.json');

function isServerCommunityTour(t: any): boolean {
  if (!t) return false;
  const title = (t.title || '').toLowerCase().trim();
  const headliner = (t.headlinerClientName || t.headliner_client_name || '').toLowerCase().trim();
  const id = (t.id || '').toLowerCase().trim();
  if (
    id === 'tour-pkg-europe-summer' ||
    id === 'tour-pkg-fall-2026' ||
    title === 'european festival & club siege 2026' ||
    title.includes('european festival & club siege') ||
    title === 'west coast heavy package 2026' ||
    title.includes('us and canada') ||
    title.includes('canada tour') ||
    headliner.includes('dying fetus') ||
    headliner.includes('dying') ||
    title.includes('dying') ||
    id.includes('us-and-canada') ||
    id.includes('us_and_canada') ||
    id.includes('dying-fetus') ||
    headliner.includes('vader') ||
    title.includes('reign forever') ||
    title.includes('kingdom of blood') ||
    headliner.includes('nile') ||
    headliner.includes('nekrogoblikon') ||
    headliner.includes('havok')
  ) {
    return true;
  }
  if (
    Array.isArray(t.stops) &&
    t.stops.some(
      (s: any) =>
        s.is_community_submitted === true ||
        (typeof s.id === 'string' &&
          (s.id.includes('df000') || s.id.includes('sh_comm_') || s.id.toLowerCase() === 'pkg-eu1')) ||
        (typeof s.venueName === 'string' && s.venueName.toLowerCase().includes('dying fetus')) ||
        (typeof s.name === 'string' && s.name.toLowerCase().includes('dying fetus'))
    )
  ) {
    return true;
  }
  return false;
}

async function loadCachedTourPackages(): Promise<any[]> {
  try {
    if (fs.existsSync(tourPackagesCacheFile)) {
      const content = await fs.promises.readFile(tourPackagesCacheFile, 'utf8');
      if (content && content.trim()) {
        const parsed = JSON.parse(content);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed.filter((t: any) => !isServerCommunityTour(t));
        }
      }
    }
  } catch (e) {
    console.warn('[SERVER TOURS] Local cache read warning:', e);
  }
  return [];
}

async function saveCachedTourPackages(toursList: any[]): Promise<void> {
  try {
    const existing = await loadCachedTourPackages();
    const map = new Map<string, any>();
    existing.forEach((t: any) => {
      if (t && t.id && !isServerCommunityTour(t)) map.set(t.id, t);
    });
    toursList.forEach((t: any) => {
      if (t && t.id && !isServerCommunityTour(t)) {
        map.set(t.id, {
          ...(map.get(t.id) || {}),
          ...t,
          updatedAt: new Date().toISOString(),
        });
      }
    });
    await fs.promises.writeFile(
      tourPackagesCacheFile,
      JSON.stringify(Array.from(map.values()), null, 2),
      'utf8'
    );
  } catch (e) {
    console.warn('[SERVER TOURS] Local cache write warning:', e);
  }
}

showsRouter.get(
  '/api/tour-packages',
  requireAuth,
  async (req: express.Request, res: express.Response) => {
    try {
      const allTours = await loadCachedTourPackages();
      const user = req.authUser!;
      if (user.isAdmin) {
        return res.json({ success: true, tours: allTours });
      }

      const supabase = getSupabaseService();
      const ownedIds = await getUserOwnedEntityIds(supabase, user);

      const visibleTours = allTours
        .filter((tour: any) => {
          const isParticipant = hasAnyOwnershipMatch(user, ownedIds, [
            tour.creator_id,
            tour.owner_id,
            tour.promoterId,
            tour.organizer_promoter_id,
            tour.tour_manager_id,
            tour.headlinerClientId,
            ...(Array.isArray(tour.lineup_band_ids) ? tour.lineup_band_ids : []),
            ...(Array.isArray(tour.bands)
              ? tour.bands.flatMap((b: any) => [b?.id, b?.bandId])
              : []),
          ]);
          return isParticipant || tour.publicationStatus === 'public_announced';
        })
        .map((tour: any) => {
          const isParticipant = hasAnyOwnershipMatch(user, ownedIds, [
            tour.creator_id,
            tour.owner_id,
            tour.promoterId,
            tour.organizer_promoter_id,
            tour.tour_manager_id,
            tour.headlinerClientId,
            ...(Array.isArray(tour.lineup_band_ids) ? tour.lineup_band_ids : []),
            ...(Array.isArray(tour.bands)
              ? tour.bands.flatMap((b: any) => [b?.id, b?.bandId])
              : []),
          ]);
          if (isParticipant) return tour;

          return {
            ...tour,
            stops: Array.isArray(tour.stops)
              ? tour.stops.map((s: any) => ({
                  ...s,
                  venueContactEmail: undefined,
                  venueContactPhone: undefined,
                  grossDeal: undefined,
                }))
              : [],
          };
        });

      res.json({ success: true, tours: visibleTours });
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'Failed to load tour packages' });
    }
  }
);

showsRouter.post(
  '/api/tour-packages',
  requireAuth,
  apiMutationLimiter,
  express.json(),
  async (req: express.Request, res: express.Response) => {
    try {
      const payload = req.body?.tour || req.body?.tours || req.body;
      const toursToSave = Array.isArray(payload) ? payload : [payload];
      if (toursToSave.length === 0 || !toursToSave[0]?.id) {
        return res.status(400).json({ error: 'Valid tour package is required' });
      }

      const user = req.authUser!;
      const supabase = getSupabaseService();
      const ownedIds = await getUserOwnedEntityIds(supabase, user);
      const existingTours = await loadCachedTourPackages();
      const existingMap = new Map(existingTours.map((t: any) => [t.id, t]));

      const authorizedToursToSave: any[] = [];
      for (const tour of toursToSave) {
        if (!tour || !tour.id) continue;
        const existing = existingMap.get(tour.id);
        if (existing) {
          const isAuthorizedEditor = hasAnyOwnershipMatch(user, ownedIds, [
            existing.creator_id,
            existing.owner_id,
            existing.promoterId,
            existing.organizer_promoter_id,
            existing.tour_manager_id,
            existing.headlinerClientId,
            ...(Array.isArray(existing.lineup_band_ids) ? existing.lineup_band_ids : []),
            ...(Array.isArray(existing.bands)
              ? existing.bands.flatMap((b: any) => [b?.id, b?.bandId])
              : []),
          ]);
          if (!isAuthorizedEditor) {
            return res
              .status(403)
              .json({ error: `Forbidden: Not authorized to modify tour package ${tour.id}` });
          }
        }
        const mergedLineupBandIds = Array.from(
          new Set([
            ...(Array.isArray(tour.lineup_band_ids) ? tour.lineup_band_ids : []),
            ...(Array.isArray(tour.bands)
              ? tour.bands.map((b: any) => b?.bandId).filter(Boolean)
              : []),
          ])
        );
        authorizedToursToSave.push({
          ...tour,
          creator_id: existing?.creator_id || tour.creator_id || user.id,
          owner_id: existing?.owner_id || tour.owner_id || user.id,
          organizer_promoter_id: tour.organizer_promoter_id ?? existing?.organizer_promoter_id,
          tour_manager_id: tour.tour_manager_id ?? existing?.tour_manager_id,
          lineup_band_ids: mergedLineupBandIds,
          status: tour.status || existing?.status || 'ACTIVE',
        });
      }

      const computeStopUuid = (stopId: string) => {
        const hexId = (stopId || '')
          .replace(/[^a-f0-9]/gi, '')
          .padEnd(32, '0')
          .slice(0, 32);
        return (
          hexId.slice(0, 8) +
          '-' +
          hexId.slice(8, 12) +
          '-4' +
          hexId.slice(13, 16) +
          '-a' +
          hexId.slice(17, 20) +
          '-' +
          hexId.slice(20, 32)
        );
      };

      if (supabase && !user.isAdmin) {
        const stopUuids = new Set<string>();
        for (const tour of authorizedToursToSave) {
          if (Array.isArray(tour.stops)) {
            for (const stop of tour.stops) {
              stopUuids.add(computeStopUuid(stop?.id || ''));
            }
          }
        }
        if (stopUuids.size > 0) {
          const { data: existingShows } = await supabase
            .from('shows')
            .select('id, creator_id, owner_id, promoter_id, band_id')
            .in('id', Array.from(stopUuids));
          if (Array.isArray(existingShows)) {
            for (const exShow of existingShows) {
              const ownsStop = hasAnyOwnershipMatch(user, ownedIds, [
                exShow.creator_id,
                exShow.owner_id,
                exShow.promoter_id,
                exShow.band_id,
              ]);
              if (!ownsStop) {
                return res.status(403).json({
                  error: `Forbidden: Not authorized to overwrite existing show stop ${exShow.id}.`,
                });
              }
            }
          }
        }
      }

      if (supabase) {
        for (const tour of authorizedToursToSave) {
          if (Array.isArray(tour.stops)) {
            for (const stop of tour.stops) {
              try {
                const resolvedVenue = await resolveOrCreateBlackBookVenue(supabase, {
                  existingVenueId: stop.venueId || stop.venue_id || null,
                  venueName: stop.venueName,
                  city: stop.city,
                  state: stop.state,
                  address: stop.venueAddress || null,
                  lat: stop.lat ?? null,
                  lng: stop.lng ?? null,
                  createdByUserId: user.id,
                  source: 'auto_show_entry',
                });
                if (resolvedVenue.venueId) {
                  stop.venueId = resolvedVenue.venueId;
                  stop.venue_id = resolvedVenue.venueId;
                }

                const stopUuid = computeStopUuid(stop?.id || '');
                const isPublished = tour.publicationStatus === 'public_announced';
                const showRecord: Record<string, any> = {
                  id: stopUuid,
                  creator_id: tour.creator_id || user.id,
                  venue_id: resolvedVenue.venueId || null,
                  show_name: (tour.title || 'Tour') + ' - ' + (stop.city || 'Tour Stop'),
                  headliner: tour.headlinerClientName || 'Headliner Band',
                  date: stop.date,
                  show_date: stop.date,
                  venue_name: stop.venueName || 'Venue',
                  venue: stop.venueName || 'Venue',
                  city: stop.city || 'Tour City',
                  state_province: stop.state || 'USA',
                  country: 'USA',
                  guarantee_amount: stop.grossDeal || 2000,
                  doors_time: stop.doorsTime || '19:00',
                  set_time: stop.showStartTime || '20:00',
                  promoter_contact: stop.venueContactName || '',
                  parking_arrangements: stop.parkingNotes || '',
                  status: 'Active',
                  is_managed_client_booking: true,
                  additional_notes: JSON.stringify({
                    tour_id: tour.id,
                    tour_title: tour.title,
                    tour_status: tour.status || 'ACTIVE',
                    organizer_promoter_id: tour.organizer_promoter_id || null,
                    creator_id: tour.creator_id || user.id,
                    tour_manager_id: tour.tour_manager_id || null,
                    lineup_band_ids: Array.isArray(tour.lineup_band_ids) ? tour.lineup_band_ids : [],
                    stop_id: stop.id,
                    venue_id: resolvedVenue.venueId || null,
                    load_in_time: stop.loadInTime,
                    soundcheck_time: stop.soundcheckTime,
                    curfew_time: stop.curfewTime,
                    hospitality: stop.hospitalityNotes,
                    venue_email: stop.venueContactEmail,
                    venue_phone: stop.venueContactPhone,
                    stop_status: stop.status,
                    publication_status: tour.publicationStatus || 'embargoed_private',
                    is_published: isPublished,
                    embargo_until_date: tour.embargoUntilDate || '',
                  }),
                  support_lineup: Array.isArray(tour.bands)
                    ? tour.bands.map((b: any) => b.name).join(', ')
                    : '',
                };
                const stopUpsert = await supabase
                  .from('shows')
                  .upsert(showRecord, { onConflict: 'id' });
                if (
                  stopUpsert.error &&
                  String(stopUpsert.error.message || '').toLowerCase().includes('venue_id')
                ) {
                  delete showRecord.venue_id;
                  await supabase.from('shows').upsert(showRecord, { onConflict: 'id' });
                }
              } catch (_) {}
            }
          }
        }
      }

      await saveCachedTourPackages(authorizedToursToSave);

      const updated = await loadCachedTourPackages();
      res.json({ success: true, count: updated.length, tours: authorizedToursToSave });
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'Failed to save tour package' });
    }
  }
);

showsRouter.delete(
  '/api/tour-packages/:id',
  requireAuth,
  apiMutationLimiter,
  async (req: express.Request, res: express.Response) => {
    try {
      const tourId = req.params.id;
      const existing = await loadCachedTourPackages();
      const target = existing.find((t: any) => t.id === tourId);
      if (target) {
        const ownedIds = await getUserOwnedEntityIds(getSupabaseService(), req.authUser!);
        const isOwner = hasAnyOwnershipMatch(req.authUser!, ownedIds, [
          target.creator_id,
          target.owner_id,
          target.promoterId,
          target.organizer_promoter_id,
          target.headlinerClientId,
        ]);
        if (!isOwner) {
          return res.status(403).json({
            error:
              'Forbidden: Only the tour creator or authorized manager can delete this tour package.',
          });
        }
      }

      const filtered = existing.filter((t: any) => t.id !== tourId);
      await fs.promises.writeFile(
        tourPackagesCacheFile,
        JSON.stringify(filtered, null, 2),
        'utf8'
      );
      res.json({ success: true, count: filtered.length });
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'Failed to delete tour package' });
    }
  }
);

// ============================================================
// MUSICBRAINZ VENUE SEEDING, FLYER PARSING & VENUE GROUNDING
// ============================================================
export interface NormalizedSeedRequest {
  targets: Array<{ query: string; city: string; country: string }>;
  limit: number;
}

export function normalizeSeedMusicBrainzRequest(body: any): NormalizedSeedRequest {
  const { query = '', city = '', country = 'US', limit = 40, cities } = body || {};
  const safeLimit = Math.min(Math.max(Number(limit) || 35, 10), 100);
  const cleanCountry = typeof country === 'string' && country.trim() ? country.trim() : 'US';

  if (Array.isArray(cities) && cities.length > 0) {
    const uniqueCities = Array.from(
      new Set(
        cities
          .map((c) => (typeof c === 'string' ? c.trim() : ''))
          .filter(Boolean)
      )
    );
    if (uniqueCities.length > 0) {
      return {
        targets: uniqueCities.map((c) => ({
          query: typeof query === 'string' ? query.trim() : '',
          city: c,
          country: cleanCountry,
        })),
        limit: safeLimit,
      };
    }
  }

  return {
    targets: [
      {
        query: typeof query === 'string' ? query.trim() : '',
        city: typeof city === 'string' ? city.trim() : '',
        country: cleanCountry,
      },
    ],
    limit: safeLimit,
  };
}

export function buildSeedMusicBrainzResponse(params: {
  importedVenues: any[];
  totalVenues: number;
  citiesProcessed: string[];
}) {
  return {
    success: true,
    importedCount: params.importedVenues.length,
    importedVenues: params.importedVenues,
    totalVenues: params.totalVenues,
    citiesProcessed: params.citiesProcessed,
  };
}

const US_STATE_MAP: Record<string, string> = {
  alabama: 'AL', alaska: 'AK', arizona: 'AZ', arkansas: 'AR', california: 'CA',
  colorado: 'CO', connecticut: 'CT', delaware: 'DE', florida: 'FL', georgia: 'GA',
  hawaii: 'HI', idaho: 'ID', illinois: 'IL', indiana: 'IN', iowa: 'IA',
  kansas: 'KS', kentucky: 'KY', louisiana: 'LA', maine: 'ME', maryland: 'MD',
  massachusetts: 'MA', michigan: 'MI', minnesota: 'MN', mississippi: 'MS', missouri: 'MO',
  montana: 'MT', nebraska: 'NE', nevada: 'NV', 'new hampshire': 'NH', 'new jersey': 'NJ',
  'new mexico': 'NM', 'new york': 'NY', 'north carolina': 'NC', 'north dakota': 'ND', ohio: 'OH',
  oklahoma: 'OK', oregon: 'OR', pennsylvania: 'PA', 'rhode island': 'RI', 'south carolina': 'SC',
  'south dakota': 'SD', tennessee: 'TN', texas: 'TX', utah: 'UT', vermont: 'VT',
  virginia: 'VA', washington: 'WA', 'west virginia': 'WV', wisconsin: 'WI', wyoming: 'WY',
  'district of columbia': 'DC',
};

export function mapMusicBrainzPlaceToSeededVenue(
  p: any,
  fallbackCity: string,
  fallbackCountry = 'US'
) {
  const addr = (p.address || '').trim();
  const areaName = (p.area?.name || '').trim();
  let resolvedCity = fallbackCity || areaName || 'Unknown City';
  let resolvedState = fallbackCountry || 'US';

  const stateZipMatch = addr.match(/,\s*([A-Z]{2})(?:\s+\d{5}(?:-\d{4})?)?(?:,\s*USA?)?$/i);
  if (stateZipMatch) {
    resolvedState = stateZipMatch[1].toUpperCase();
  } else {
    const parts = addr
      .split(',')
      .map((part: string) => part.trim())
      .filter(Boolean);
    for (const part of parts) {
      const cleanPart = part.replace(/\d+/g, '').trim().toLowerCase();
      if (US_STATE_MAP[cleanPart]) {
        resolvedState = US_STATE_MAP[cleanPart];
        break;
      }
      if (/^[A-Z]{2}$/.test(part)) {
        resolvedState = part;
        break;
      }
    }
    if (parts.length >= 2 && (!resolvedCity || resolvedCity === 'Unknown City')) {
      resolvedCity = parts[parts.length - 2] || areaName;
    }
  }

  if (
    US_STATE_MAP[areaName.toLowerCase()] &&
    fallbackCity &&
    fallbackCity.toLowerCase() !== areaName.toLowerCase()
  ) {
    resolvedState = US_STATE_MAP[areaName.toLowerCase()];
    resolvedCity = fallbackCity;
  }

  const pType = p.type || 'Live Music Venue';
  const coords = p.coordinates
    ? `${p.coordinates.latitude}, ${p.coordinates.longitude}`
    : '';

  let estimatedCap: number | null = null;
  const lowerType = pType.toLowerCase();
  const lowerName = String(p.name || '').toLowerCase();
  if (lowerType.includes('stadium')) estimatedCap = 35000;
  else if (lowerType.includes('arena')) estimatedCap = 12000;
  else if (lowerType.includes('amphitheatre')) estimatedCap = 6500;
  else if (
    lowerType.includes('hall') ||
    lowerName.includes('theater') ||
    lowerName.includes('theatre') ||
    lowerName.includes('ballroom')
  )
    estimatedCap = 1200;
  else if (
    lowerType.includes('club') ||
    lowerName.includes('bar') ||
    lowerName.includes('lounge') ||
    lowerName.includes('pub') ||
    lowerName.includes('tavern')
  )
    estimatedCap = 300;

  const tagsList = Array.isArray(p.tags)
    ? p.tags
        .map((t: any) => t.name)
        .slice(0, 5)
        .join(', ')
    : '';

  return {
    id: `mb-${p.id}`,
    mbid: p.id,
    name: p.name.trim(),
    city: resolvedCity,
    state: resolvedState,
    address: p.address || `${resolvedCity}, ${resolvedState}`,
    capacity: estimatedCap,
    contact: null as string | null,
    soundSystem: `In-House ${pType} PA System`,
    stageDimensions:
      estimatedCap && estimatedCap >= 1000
        ? '40ft x 28ft x 4ft'
        : estimatedCap && estimatedCap >= 500
          ? '28ft x 18ft x 3.5ft'
          : null,
    greenRoom:
      estimatedCap && estimatedCap >= 500
        ? 'Private backstage dressing suite & production office'
        : null,
    loadIn: p.address
      ? `Direct load-in at ${p.address}${coords ? ` (${coords})` : ''}`
      : null,
    genres: tagsList || null,
    notes: `MusicBrainz ${pType}${p.disambiguation ? ` — ${p.disambiguation}` : ''}.${p['life-span']?.begin ? ` Est. ${p['life-span'].begin.slice(0, 4)}.` : ''}`,
    status: 'Unverified',
  };
}

showsRouter.post(
  '/api/venues/seed-musicbrainz',
  requireAuth,
  scrapeLimiter,
  async (req: express.Request, res: express.Response) => {
    try {
      const { targets, limit: safeLimit } = normalizeSeedMusicBrainzRequest(req.body);
      const mappedVenues: ReturnType<typeof mapMusicBrainzPlaceToSeededVenue>[] = [];
      const citiesProcessed: string[] = [];

      for (let i = 0; i < targets.length; i++) {
        const { query, city, country } = targets[i];
        const cityOnly = city.includes(',') ? city.split(',')[0].trim() : city;

        const searchParts: string[] = [];
        if (query) {
          searchParts.push(`place:"${query}" OR "${query}"`);
        } else {
          searchParts.push(
            `(type:Venue OR type:Club OR type:Hall OR type:Stadium OR type:" indoor arena")`
          );
        }

        if (cityOnly) {
          searchParts.push(`(area:"${cityOnly}" OR address:"${cityOnly}")`);
        }

        if (country && !cityOnly && !query) {
          searchParts.push(`area:"${country}"`);
        }

        const luceneQuery = searchParts.join(' AND ');
        const mbUrl = `https://musicbrainz.org/ws/2/place/?query=${encodeURIComponent(luceneQuery)}&fmt=json&limit=${safeLimit}`;

        console.log(`[MUSICBRAINZ VENUES] Fetching real venues for query: ${luceneQuery}`);

        const mbResponse = await fetch(mbUrl, {
          headers: {
            'User-Agent': 'NexusCoreTouringOS/1.0 (contact@thenexuscoreapp.com)',
            Accept: 'application/json',
          },
        });

        if (!mbResponse.ok) {
          if (targets.length === 1) {
            throw new Error(`MusicBrainz API returned status ${mbResponse.status}`);
          }
          console.warn(`[MUSICBRAINZ VENUES] Skipping "${city}": HTTP ${mbResponse.status}`);
          continue;
        }

        const data: any = await mbResponse.json();
        const rawPlaces: any[] = Array.isArray(data?.places) ? data.places : [];
        if (city) citiesProcessed.push(city);

        const cityVenues = rawPlaces
          .filter((p) => {
            if (!p || !p.name) return false;
            if (p['life-span']?.ended === true) return false;
            const pType = (p.type || '').toLowerCase();
            if (
              pType.includes('studio') ||
              pType.includes('pressing') ||
              pType.includes('religious')
            )
              return false;
            return true;
          })
          .map((p) => mapMusicBrainzPlaceToSeededVenue(p, cityOnly, country));

        mappedVenues.push(...cityVenues);

        if (i < targets.length - 1) {
          await new Promise((resolve) => setTimeout(resolve, 1100));
        }
      }

      const seen = new Set<string>();
      const uniqueNewVenues = mappedVenues.filter((v) => {
        const key = `${v.name.toLowerCase()}_${v.city.toLowerCase()}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });

      const ai = await getGemini();
      if (ai && uniqueNewVenues.length > 0) {
        const batchToEnrich = uniqueNewVenues.slice(0, 15);
        try {
          const venueListText = batchToEnrich
            .map(
              (v, idx) =>
                `${idx + 1}. "${v.name}" in ${v.city}, ${v.state} (Address: ${v.address})`
            )
            .join('\n');

          const enrichResponse = await ai.models.generateContent({
            model: 'gemini-3-flash-preview',
            contents: `You are an expert live music touring production manager and talent buyer. 
For each of the following real music venues, provide accurate real-world booking and production details:
${venueListText}

Return a JSON array where each object corresponds to the venue by exact "name" and includes:
- "name": Exact name from the list
- "capacity": Real standing/total capacity (integer)
- "contact": Official booking email, talent buyer contact, or website URL (e.g., "booking@...", "talent@...", or official website domain)
- "website": Official website URL (e.g., "https://...")
- "phone": Box office or venue phone number if known
- "soundSystem": Real or typical PA / FOH console specs for this specific room
- "stageDimensions": Stage size or room configuration
- "greenRoom": Backstage / dressing room details
- "loadIn": Load-in access and parking notes
- "genres": Primary genres booked at this venue`,
            config: {
              tools: [{ googleSearch: {} }],
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    name: { type: Type.STRING },
                    capacity: { type: Type.NUMBER },
                    contact: { type: Type.STRING },
                    website: { type: Type.STRING },
                    phone: { type: Type.STRING },
                    soundSystem: { type: Type.STRING },
                    stageDimensions: { type: Type.STRING },
                    greenRoom: { type: Type.STRING },
                    loadIn: { type: Type.STRING },
                    genres: { type: Type.STRING },
                  },
                  required: ['name'],
                },
              },
            },
          });

          const enrichedArray = JSON.parse(enrichResponse.text || '[]');
          if (Array.isArray(enrichedArray)) {
            const enrichMap = new Map<string, any>();
            enrichedArray.forEach((item: any) => {
              if (item && item.name) {
                enrichMap.set(item.name.trim().toLowerCase(), item);
              }
            });

            uniqueNewVenues.forEach((v) => {
              const match = enrichMap.get(v.name.toLowerCase());
              if (match) {
                if (match.capacity && Number(match.capacity) > 0)
                  v.capacity = Number(match.capacity);
                if (match.contact && match.contact.trim()) {
                  const contactParts = [match.contact.trim()];
                  if (match.phone && !match.contact.includes(match.phone))
                    contactParts.push(match.phone.trim());
                  if (match.website && !match.contact.includes(match.website))
                    contactParts.push(match.website.trim());
                  v.contact = contactParts.join(' | ');
                }
                if (match.soundSystem && match.soundSystem.trim())
                  v.soundSystem = match.soundSystem.trim();
                if (match.stageDimensions && match.stageDimensions.trim())
                  v.stageDimensions = match.stageDimensions.trim();
                if (match.greenRoom && match.greenRoom.trim())
                  v.greenRoom = match.greenRoom.trim();
                if (match.loadIn && match.loadIn.trim()) v.loadIn = match.loadIn.trim();
                if (match.genres && match.genres.trim()) v.genres = match.genres.trim();
              }
            });
          }
        } catch (aiErr: any) {
          console.warn(
            '[MUSICBRAINZ VENUES] AI enrichment pass skipped or partial:',
            aiErr?.message || aiErr
          );
        }
      }

      if (uniqueNewVenues.length > 0) {
        await saveCachedVenues(uniqueNewVenues);
      }

      const allCached = await loadCachedVenues();

      res.json(
        buildSeedMusicBrainzResponse({
          importedVenues: uniqueNewVenues,
          totalVenues: allCached.length,
          citiesProcessed,
        })
      );
    } catch (error: any) {
      console.error('[MUSICBRAINZ VENUES ERROR]:', error);
      res
        .status(500)
        .json({ error: error.message || 'Failed to seed venues from MusicBrainz' });
    }
  }
);

showsRouter.post(
  '/api/parse-show-flyer',
  requireAuth,
  aiLimiter,
  express.json({ limit: '50mb' }),
  async (req: express.Request, res: express.Response) => {
    try {
      const { imageBase64, mimeType = 'image/jpeg' } = req.body;
      if (!imageBase64) {
        return res.status(400).json({ error: 'Flyer image data is required.' });
      }

      const ai = await getGemini();
      if (!ai) {
        return res.status(500).json({ error: 'Gemini API is not configured on the server.' });
      }

      const cleanBase64 = imageBase64.includes('base64,')
        ? imageBase64.split('base64,')[1]
        : imageBase64;

      const currentYear = new Date().getFullYear();

      const response = await ai.models.generateContent({
        model: 'gemini-3-flash-preview',
        contents: [
          {
            inlineData: {
              data: cleanBase64,
              mimeType: mimeType || 'image/jpeg',
            },
          },
          {
            text: `You are an expert live music and concert flyer parser. Analyze this concert or tour flyer image carefully.
Determine if this is a SINGLE SHOW flyer or a MULTI-STOP TOUR flyer (which lists multiple dates, cities, and venues).
Extract all details accurately:
- isTourFlyer: true if the flyer lists 2 or more dates/cities, false if it is a single concert.
- showTitle: The name of the tour, festival, or event (or Headliner + Tour Name).
- headliner: The main headlining band/artist (usually largest logo at the top).
- supportBands: Array of all opening/support bands listed on the flyer.
- genre: Primary musical genre (e.g., Death Metal, Hardcore, Thrash Metal, Metalcore, Punk, etc.).
- ageLimit: Age restriction if mentioned (e.g., "All Ages", "18+", "21+"), otherwise "All Ages".
- ticketPrice: Ticket price if mentioned (number only, e.g. 25), otherwise 20.
- doorsTime: Doors or start time if mentioned (e.g., "7:00 PM"), otherwise "7:00 PM".
- description: A brief 1-2 sentence hype summary of the lineup/tour.
- stops: An array of every date/show listed on the flyer. Even if it is a single show, include that 1 show in the "stops" array!
  For each stop in "stops", provide:
  - date: Formatted strictly as YYYY-MM-DD (if the year is not printed on the flyer, assume ${currentYear}).
  - venueName: Name of the venue for that stop (or "TBA" if only city is shown).
  - city: City name.
  - state: 2-letter state or country code (e.g., "CA", "NY", "TX", "UK").
  - address: Street address if printed on the flyer, otherwise "".
  - time: Time for that specific stop if printed, otherwise "7:00 PM".
  - price: Price for that stop if printed, otherwise 20.`,
          },
        ],
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              isTourFlyer: { type: Type.BOOLEAN },
              showTitle: { type: Type.STRING },
              headliner: { type: Type.STRING },
              supportBands: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
              genre: { type: Type.STRING },
              ageLimit: { type: Type.STRING },
              ticketPrice: { type: Type.NUMBER },
              doorsTime: { type: Type.STRING },
              description: { type: Type.STRING },
              stops: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    date: { type: Type.STRING },
                    venueName: { type: Type.STRING },
                    city: { type: Type.STRING },
                    state: { type: Type.STRING },
                    address: { type: Type.STRING },
                    time: { type: Type.STRING },
                    price: { type: Type.NUMBER },
                  },
                  required: ['date', 'venueName', 'city', 'state'],
                },
              },
            },
            required: ['isTourFlyer', 'headliner', 'supportBands', 'stops'],
          },
        },
      });

      const text = response.text;
      if (!text) {
        throw new Error('Empty response from Gemini Vision parser.');
      }

      const parsed = JSON.parse(text);
      const sb = getSupabaseService();
      if (sb && Array.isArray(parsed.stops)) {
        for (const stop of parsed.stops) {
          if (stop?.venueName && stop?.city) {
            try {
              const resolved = await resolveOrCreateBlackBookVenue(sb, {
                venueName: stop.venueName,
                city: stop.city,
                state: stop.state || '',
                address: stop.address || null,
                createdByUserId: req.authUser!.id,
                source: 'auto_show_entry',
              });
              if (resolved.venueId) {
                stop.venue_id = resolved.venueId;
                stop.venueId = resolved.venueId;
                stop.venueMatchReason = resolved.matchReason;
              }
            } catch (_) {}
          }
        }
      }
      res.json({ success: true, data: parsed });
    } catch (error: any) {
      console.error('[PARSE SHOW FLYER ERROR]:', error);
      res.status(500).json({ error: error.message || 'Failed to parse show flyer.' });
    }
  }
);

showsRouter.post('/api/venue-grounding', requireAuth, aiLimiter, async (req, res) => {
  try {
    const { venueName, city, state, query, lat, lng } = req.body;
    const searchQuery = query || `${venueName || ''} ${city || ''} ${state || ''}`.trim();

    if (!searchQuery) {
      return res.status(400).json({ error: 'Venue name or search query is required' });
    }

    const ai = await getGemini();
    if (!ai) {
      return res.status(500).json({ error: 'Gemini API is not configured on the server.' });
    }

    const toolConfig: any = {};
    if (typeof lat === 'number' && typeof lng === 'number') {
      toolConfig.retrievalConfig = {
        latLng: {
          latitude: lat,
          longitude: lng,
        },
      };
    }

    const prompt = `Find accurate real-world venue and booking intelligence for the live music venue: "${searchQuery}".
Please return structured details in valid JSON format (inside a \`\`\`json codeblock or plain JSON) with the following keys:
{
  "name": "Official Venue Name",
  "address": "Full street address",
  "city": "City",
  "state": "State/Province abbreviation",
  "capacity": 500,
  "contact": "Booking email or contact info if public, otherwise website or phone",
  "website": "Official website URL",
  "phone": "Phone number",
  "rating": "Google Maps rating if available",
  "soundSystem": "Known PA / sound system specs or room acoustics description",
  "stageDimensions": "Stage size or room layout notes",
  "greenRoom": "Backstage / green room notes if known",
  "loadIn": "Load-in / parking / street access details based on location",
  "genres": "Common music genres hosted here",
  "notes": "Summary of the venue vibe, neighborhood, and touring tips for bands"
}`;

    const response = await ai.models.generateContent({
      model: 'gemini-2.5-flash',
      contents: prompt,
      config: {
        tools: [{ googleMaps: {} }, { googleSearch: {} }],
        ...(Object.keys(toolConfig).length > 0 ? { toolConfig } : {}),
      },
    });

    const rawText = response.text || '';
    let parsedVenue: any = {};

    try {
      const jsonMatch =
        rawText.match(/```(?:json)?\s*([\s\S]*?)```/) ||
        rawText.match(/(\{[\s\S]*\})/);
      if (jsonMatch && jsonMatch[1]) {
        parsedVenue = JSON.parse(jsonMatch[1].trim());
      } else {
        parsedVenue = JSON.parse(rawText.trim());
      }
    } catch (_) {
      parsedVenue = {
        name: venueName || searchQuery,
        city: city || '',
        state: state || '',
        notes: rawText,
      };
    }

    const groundingChunks =
      response.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
    const mapsSources: Array<{ title: string; uri: string; placeId?: string }> = [];
    const webSources: Array<{ title: string; uri: string }> = [];

    for (const chunk of groundingChunks as any[]) {
      if (chunk.maps && chunk.maps.uri) {
        mapsSources.push({
          title: chunk.maps.title || parsedVenue.name || 'Google Maps Place',
          uri: chunk.maps.uri,
          placeId: chunk.maps.placeId,
        });
      } else if (chunk.web && chunk.web.uri) {
        webSources.push({
          title: chunk.web.title || 'Web Source',
          uri: chunk.web.uri,
        });
      }
    }

    const enrichedResult = {
      ...parsedVenue,
      mapsUri: mapsSources[0]?.uri || null,
      mapsTitle: mapsSources[0]?.title || null,
      mapsSources,
      webSources,
    };

    if (enrichedResult.name && enrichedResult.city) {
      await saveCachedVenues([
        {
          id: `v-grounded-${Date.now()}`,
          name: enrichedResult.name,
          city: enrichedResult.city,
          state: enrichedResult.state || state || '',
          address: enrichedResult.address || '',
          capacity: Number(enrichedResult.capacity) || 350,
          contact: enrichedResult.contact || enrichedResult.website || 'Verified via Maps',
          soundSystem: enrichedResult.soundSystem || 'Standard In-House PA',
          stageDimensions: enrichedResult.stageDimensions || 'Standard Stage',
          greenRoom: enrichedResult.greenRoom || 'Backstage Area',
          loadIn: enrichedResult.loadIn || 'Street / Alley Load-in',
          genres: enrichedResult.genres || 'Live Music',
          notes: enrichedResult.notes || '',
          mapsUri: enrichedResult.mapsUri,
          status: 'Verified',
        },
      ]);
    }

    res.json({
      success: true,
      data: enrichedResult,
    });
  } catch (error: any) {
    console.error('[VENUE GROUNDING ERROR]:', error);
    res
      .status(500)
      .json({ error: error.message || 'Failed to ground venue with Google Maps' });
  }
});

// ============================================================
// LIVE VENUE PIT WALL (PERSISTENT MULTI-USER SHOW CHAT)
// ============================================================
export interface PitWallReplyRef {
  id: string;
  username: string;
  text: string;
}

export interface PitWallMessage {
  id: string;
  eventId: string;
  user_id: string;
  username: string;
  handle?: string;
  avatar_url?: string;
  role?: string;
  category?: 'chat' | 'set_times' | 'merch' | 'meetup' | 'pit';
  text: string;
  replyTo?: PitWallReplyRef | null;
  reactions?: Record<string, string[]>;
  timestamp: string;
  created_at: string;
}

export interface PitWallPinnedNotice {
  text: string;
  updatedBy: string;
  updatedAt: string;
}

interface PitWallStoreData {
  messagesByEvent: Record<string, PitWallMessage[]>;
  pinnedByEvent: Record<string, PitWallPinnedNotice | null>;
}

const PIT_WALL_STORE_PATH = path.join(dataDir, 'venue_pit_walls.json');

const LEGACY_MOCK_AUTHORS = new Set([
  'pit host',
  'jax_riff',
  'valkyrie_v',
  'metalhead99',
  'sarahv',
  'tour crew',
]);

function isLegacyMockPitMessage(msg: any): boolean {
  if (!msg) return true;
  const id = String(msg.id || '');
  if (id.startsWith('seed-') || id === 'msg_1' || id === 'msg_2') return true;
  const uid = String(msg.user_id || '');
  if (uid.startsWith('seed-')) return true;
  const uname = String(msg.username || msg.author || msg.user || '').toLowerCase().trim();
  if (LEGACY_MOCK_AUTHORS.has(uname)) return true;
  return false;
}

function readPitWallStore(): PitWallStoreData {
  try {
    if (fs.existsSync(PIT_WALL_STORE_PATH)) {
      const raw = fs.readFileSync(PIT_WALL_STORE_PATH, 'utf-8');
      const parsed = JSON.parse(raw);
      return {
        messagesByEvent: parsed?.messagesByEvent && typeof parsed.messagesByEvent === 'object' ? parsed.messagesByEvent : {},
        pinnedByEvent: parsed?.pinnedByEvent && typeof parsed.pinnedByEvent === 'object' ? parsed.pinnedByEvent : {},
      };
    }
  } catch (err) {
    console.warn('[PitWall] Failed to read pit wall store:', err);
  }
  return { messagesByEvent: {}, pinnedByEvent: {} };
}

function writePitWallStore(store: PitWallStoreData): void {
  try {
    if (!fs.existsSync(dataDir)) {
      fs.mkdirSync(dataDir, { recursive: true });
    }
    fs.writeFileSync(PIT_WALL_STORE_PATH, JSON.stringify(store, null, 2), 'utf-8');
  } catch (err) {
    console.warn('[PitWall] Failed to write pit wall store:', err);
  }
}

function normalizeEventKey(rawEventId: string): string {
  return decodeURIComponent(String(rawEventId || 'default_event')).trim() || 'default_event';
}

showsRouter.get('/api/shows/:eventId/pitwall', async (req, res) => {
  try {
    const eventKey = normalizeEventKey(req.params.eventId);
    const store = readPitWallStore();
    const localMessages = (store.messagesByEvent[eventKey] || []).filter(m => !isLegacyMockPitMessage(m));
    const pinnedNotice = store.pinnedByEvent[eventKey] || null;

    // Also merge any persisted rows from Supabase nexus_venue_chat if available
    const sb = getSupabaseService();
    const mergedMap = new Map<string, PitWallMessage>();
    for (const msg of localMessages) {
      mergedMap.set(msg.id, msg);
    }

    if (sb) {
      try {
        const { data, error } = await sb
          .from('nexus_venue_chat')
          .select('*, profiles(username, full_name, avatar_url, role)')
          .eq('event_id', eventKey)
          .order('created_at', { ascending: true })
          .limit(200);

        if (!error && Array.isArray(data)) {
          for (const row of data) {
            const rowId = String(row.id || `sb_${row.created_at}`);
            const text = String(row.message || '').trim();
            if (!text) continue;
            const username =
              row.sender_name ||
              row.profiles?.username ||
              row.profiles?.full_name ||
              'Attendee';
            if (LEGACY_MOCK_AUTHORS.has(String(username).toLowerCase().trim())) continue;

            // Avoid duplicating a message that was already saved locally around the same timestamp & text
            const alreadyExists = Array.from(mergedMap.values()).some(
              existing =>
                existing.id === rowId ||
                (existing.text === text &&
                  existing.username.toLowerCase() === String(username).toLowerCase() &&
                  Math.abs(new Date(existing.created_at).getTime() - new Date(row.created_at).getTime()) < 10000)
            );
            if (!alreadyExists) {
              mergedMap.set(rowId, {
                id: rowId,
                eventId: eventKey,
                user_id: String(row.profile_id || 'attendee'),
                username: String(username),
                avatar_url: row.profiles?.avatar_url || '',
                role: row.profiles?.role || 'Fan',
                category: 'chat',
                text,
                replyTo: null,
                reactions: {},
                created_at: row.created_at || new Date().toISOString(),
                timestamp: row.created_at
                  ? new Date(row.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
                  : 'Just now',
              });
            }
          }
        }
      } catch (_) {}
    }

    const messages = Array.from(mergedMap.values()).sort(
      (a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
    );

    // Save cleaned list back if needed
    if (messages.length !== (store.messagesByEvent[eventKey] || []).length) {
      store.messagesByEvent[eventKey] = messages;
      writePitWallStore(store);
    }

    res.json({
      success: true,
      eventId: eventKey,
      messages,
      pinnedNotice,
    });
  } catch (error: any) {
    console.error('[PitWall GET Error]:', error);
    res.status(500).json({ error: error.message || 'Failed to load Venue Pit Wall' });
  }
});

showsRouter.post('/api/shows/:eventId/pitwall', requireAuth, apiMutationLimiter, async (req, res) => {
  try {
    const eventKey = normalizeEventKey(req.params.eventId);
    const actor = req.authUser!;
    const {
      username,
      handle,
      avatar_url,
      role,
      category,
      text,
      replyTo,
    } = req.body || {};

    const cleanText = String(text || '').trim();
    if (!cleanText) {
      return res.status(400).json({ error: 'Message text is required' });
    }

    const nowIso = new Date().toISOString();
    const timeFormatted = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const msgId = `pit_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;

    const validCategories = new Set(['chat', 'set_times', 'merch', 'meetup', 'pit']);
    const normalizedCat = validCategories.has(category) ? category : 'chat';

    const newMessage: PitWallMessage = {
      id: msgId,
      eventId: eventKey,
      user_id: actor.id,
      username: String(username || actor.userMetadata?.name || actor.email?.split('@')[0] || 'Scene Attendee').trim().slice(0, 80),
      handle: handle ? String(handle).trim().slice(0, 60) : undefined,
      avatar_url: avatar_url ? String(avatar_url).trim().slice(0, 1024) : '',
      role: role ? String(role).trim().slice(0, 50) : 'Fan',
      category: normalizedCat,
      text: cleanText.slice(0, 1000),
      replyTo:
        replyTo && replyTo.id && replyTo.text
          ? {
              id: String(replyTo.id),
              username: String(replyTo.username || 'Attendee').slice(0, 80),
              text: String(replyTo.text).slice(0, 200),
            }
          : null,
      reactions: {},
      timestamp: timeFormatted,
      created_at: nowIso,
    };

    const store = readPitWallStore();
    const existing = (store.messagesByEvent[eventKey] || []).filter(m => !isLegacyMockPitMessage(m));
    const deduped = existing.filter(m => m.id !== newMessage.id);
    deduped.push(newMessage);
    store.messagesByEvent[eventKey] = deduped.slice(-250);
    writePitWallStore(store);

    // Best-effort sync to Supabase nexus_venue_chat
    const sb = getSupabaseService();
    if (sb) {
      try {
        await sb.from('nexus_venue_chat').insert({
          event_id: eventKey,
          profile_id: /^[0-9a-f-]{36}$/i.test(actor.id) ? actor.id : null,
          sender_name: newMessage.username,
          message: newMessage.text,
          created_at: nowIso,
        });
      } catch (_) {}
    }

    res.json({
      success: true,
      message: newMessage,
      messages: store.messagesByEvent[eventKey],
    });
  } catch (error: any) {
    console.error('[PitWall POST Error]:', error);
    res.status(500).json({ error: error.message || 'Failed to post Pit Wall message' });
  }
});

showsRouter.post('/api/shows/:eventId/pitwall/:messageId/react', requireAuth, apiMutationLimiter, async (req, res) => {
  try {
    const eventKey = normalizeEventKey(req.params.eventId);
    const messageId = String(req.params.messageId || '').trim();
    const { emoji } = req.body || {};
    const cleanEmoji = String(emoji || '🤘').trim().slice(0, 16);
    const actorId = req.authUser!.id;

    const store = readPitWallStore();
    const list = store.messagesByEvent[eventKey] || [];
    const target = list.find(m => m.id === messageId);
    if (!target) {
      return res.status(404).json({ error: 'Message not found' });
    }

    if (!target.reactions || typeof target.reactions !== 'object') {
      target.reactions = {};
    }
    const currentUsers = Array.isArray(target.reactions[cleanEmoji]) ? target.reactions[cleanEmoji] : [];
    if (currentUsers.includes(actorId)) {
      target.reactions[cleanEmoji] = currentUsers.filter(u => u !== actorId);
      if (target.reactions[cleanEmoji].length === 0) {
        delete target.reactions[cleanEmoji];
      }
    } else {
      target.reactions[cleanEmoji] = [...currentUsers, actorId];
    }

    writePitWallStore(store);
    res.json({
      success: true,
      message: target,
    });
  } catch (error: any) {
    console.error('[PitWall React Error]:', error);
    res.status(500).json({ error: error.message || 'Failed to react to Pit Wall message' });
  }
});

showsRouter.post('/api/shows/:eventId/pitwall/pin', requireAuth, apiMutationLimiter, async (req, res) => {
  try {
    const eventKey = normalizeEventKey(req.params.eventId);
    const { text, updatedBy } = req.body || {};
    const cleanText = String(text || '').trim();
    const actor = req.authUser!;

    if (!actor.isAdmin) {
      const sb = getSupabaseService();
      let authorizedHost = false;
      if (sb) {
        const { data: showRow } = await sb
          .from('shows')
          .select('id, creator_id, promoter_id, owner_id, band_id')
          .eq('id', eventKey)
          .maybeSingle();
        if (showRow) {
          const ownedIds = await getUserOwnedEntityIds(sb, actor);
          authorizedHost = hasAnyOwnershipMatch(actor, ownedIds, [
            showRow.creator_id,
            showRow.promoter_id,
            showRow.owner_id,
            showRow.band_id,
          ]);
        }
      }
      if (!authorizedHost) {
        return res.status(403).json({
          error: 'Forbidden: Only the show creator, promoter, performing band owner, or admin can pin notices.',
        });
      }
    }

    const store = readPitWallStore();
    if (!cleanText) {
      store.pinnedByEvent[eventKey] = null;
    } else {
      store.pinnedByEvent[eventKey] = {
        text: cleanText.slice(0, 300),
        updatedBy: String(updatedBy || actor.email || 'Show Host').trim(),
        updatedAt: new Date().toISOString(),
      };
    }
    writePitWallStore(store);

    res.json({
      success: true,
      pinnedNotice: store.pinnedByEvent[eventKey],
    });
  } catch (error: any) {
    console.error('[PitWall Pin Error]:', error);
    res.status(500).json({ error: error.message || 'Failed to update pinned Pit Wall notice' });
  }
});

showsRouter.delete('/api/shows/:eventId/pitwall/:messageId', requireAuth, apiMutationLimiter, async (req, res) => {
  try {
    const eventKey = normalizeEventKey(req.params.eventId);
    const messageId = String(req.params.messageId || '').trim();
    const actor = req.authUser!;

    const store = readPitWallStore();
    const existing = store.messagesByEvent[eventKey] || [];
    const target = existing.find(m => m.id === messageId);
    if (!target) {
      return res.status(404).json({ error: 'Message not found' });
    }
    if (!actor.isAdmin && String(target.user_id) !== String(actor.id)) {
      return res.status(403).json({ error: 'Forbidden: you can only delete your own Pit Wall messages.' });
    }

    store.messagesByEvent[eventKey] = existing.filter(m => m.id !== messageId);
    writePitWallStore(store);

    res.json({
      success: true,
      messageId,
    });
  } catch (error: any) {
    console.error('[PitWall DELETE Error]:', error);
    res.status(500).json({ error: error.message || 'Failed to delete Pit Wall message' });
  }
});

// ============================================================
// SMART ITINERARY & FLYER / PDF PARSER
// ============================================================
showsRouter.post('/api/routing/parse-flyer', requireAuth, aiLimiter, express.json({ limit: '25mb' }), async (req, res) => {
  try {
    const rawBase64 = req.body?.fileBase64 || req.body?.imageBase64;
    const mimeType = String(req.body?.mimeType || 'image/jpeg').trim();
    if (!rawBase64 || typeof rawBase64 !== 'string') {
      return res.status(400).json({ error: 'Missing fileBase64 payload' });
    }

    const ai = await getGemini();
    if (!ai) {
      return res.status(503).json({ error: 'Gemini AI is not configured on the server.' });
    }

    const cleanBase64 = rawBase64.replace(/^data:[^;]+;base64,/, '');
    const prompt = `Extract every tour date / concert stop visible in this flyer image or PDF document.
Convert dates to YYYY-MM-DD (assume ${new Date().getFullYear()} if year is omitted).
For each stop return:
- date: YYYY-MM-DD
- city: city name
- state_province: US state or region code if shown
- venue_name: venue name if shown, otherwise empty string
- notes: short note (supporting bands, fest name, doors time, or ticket note if visible)

Return ONLY valid JSON matching the schema.`;

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: [
        {
          inlineData: {
            data: cleanBase64,
            mimeType,
          },
        },
        { text: prompt },
      ],
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            stops: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  date: { type: Type.STRING },
                  city: { type: Type.STRING },
                  state_province: { type: Type.STRING },
                  venue_name: { type: Type.STRING },
                  notes: { type: Type.STRING },
                },
                required: ['date', 'city'],
              },
            },
          },
          required: ['stops'],
        },
      },
    });

    const parsed = JSON.parse(response.text || '{}');
    const stops = Array.isArray(parsed.stops) ? parsed.stops : [];
    const sb = getSupabaseService();
    if (sb && stops.length > 0) {
      for (const stop of stops) {
        if (stop?.venue_name && stop?.city) {
          try {
            const resolved = await resolveOrCreateBlackBookVenue(sb, {
              venueName: stop.venue_name,
              city: stop.city,
              state: stop.state_province || '',
              createdByUserId: req.authUser!.id,
              source: 'auto_show_entry',
            });
            if (resolved.venueId) {
              stop.venue_id = resolved.venueId;
              stop.venueId = resolved.venueId;
              stop.venueMatchReason = resolved.matchReason;
            }
          } catch (_) {}
        }
      }
    }
    return res.json({ success: true, stops });
  } catch (err: any) {
    const msg = String(err?.message || 'Failed to parse tour flyer');
    const status = msg.includes('402') || msg.includes('RESOURCE_EXHAUSTED') ? 402 : 500;
    console.error('[ROUTING FLYER PARSE ERROR]', err);
    return res.status(status).json({ error: msg });
  }
});

// ============================================================
// BOX OFFICE UPGRADE: EXTREME METAL DISCOVERY, DOOR SCANNER,
// ANTI-SCALP QR RESALE & SHARE-AND-EARN AFFILIATE APIS
// ============================================================

export const EXTREME_METAL_GENRES = [
  'Brutal Death Metal',
  'Death Metal',
  'Slam',
  'Technical Death',
  'Black Metal',
  'Grindcore',
  'Doom / Sludge',
  'Thrash',
  'Hardcore / Punk',
] as const;

const ALLOWED_EXTERNAL_DISCOVERY_KEYWORDS = [
  'metal',
  'death metal',
  'brutal death',
  'black metal',
  'grindcore',
  'slam',
  'thrash',
  'doom',
  'sludge',
  'hardcore',
  'punk',
  'crust',
  'powerviolence',
  'metalcore',
  'deathcore',
  'stoner',
];

export function normalizeExtremeMetalGenre(rawGenre?: string | null, fallbackText?: string | null): string {
  const combined = `${rawGenre || ''} ${fallbackText || ''}`.toLowerCase();
  if (/brutal\s*death|bdm/.test(combined)) return 'Brutal Death Metal';
  if (/slam/.test(combined)) return 'Slam';
  if (/tech(nical)?\s*death/.test(combined)) return 'Technical Death';
  if (/death\s*metal|deathcore|osdm/.test(combined)) return 'Death Metal';
  if (/black\s*metal|dsbm|war\s*metal|blackened/.test(combined)) return 'Black Metal';
  if (/grind(core)?|goregrind|mince|powerviolence/.test(combined)) return 'Grindcore';
  if (/doom|sludge|stoner|drone/.test(combined)) return 'Doom / Sludge';
  if (/thrash|speed\s*metal|crossover/.test(combined)) return 'Thrash';
  if (/hardcore|punk|crust|d-beat|beatdown/.test(combined)) return 'Hardcore / Punk';
  if (rawGenre && EXTREME_METAL_GENRES.includes(rawGenre as any)) return rawGenre;
  return 'Death Metal';
}

export function isExtremeMetalOrHardcoreMatch(text: string): boolean {
  const lower = String(text || '').toLowerCase();
  return ALLOWED_EXTERNAL_DISCOVERY_KEYWORDS.some((kw) => lower.includes(kw));
}

export function buildTourGroupSlug(headliner?: string | null, tourName?: string | null): string {
  const base = String(tourName || headliner || 'underground-show')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 72);
  return base || 'underground-show';
}

export function timingSafeTokenMatch(expected?: string | null, provided?: string | null): boolean {
  if (!expected || !provided) return false;
  const a = Buffer.from(String(expected), 'utf8');
  const b = Buffer.from(String(provided), 'utf8');
  if (a.length !== b.length || a.length === 0) return false;
  return crypto.timingSafeEqual(a, b);
}

export function isWithinDoorScannerWindow(showDateRaw?: string | null, now = new Date()): boolean {
  if (!showDateRaw) return false;
  const raw = String(showDateRaw).trim();
  // Support YYYY-MM-DD (treat as full show day +/- 24 hours across timezones) or full ISO timestamp
  const dateOnlyMatch = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  let windowStartMs: number;
  let windowEndMs: number;
  if (dateOnlyMatch) {
    const startOfDayUtc = Date.UTC(
      Number(dateOnlyMatch[1]),
      Number(dateOnlyMatch[2]) - 1,
      Number(dateOnlyMatch[3]),
      0,
      0,
      0
    );
    const endOfDayUtc = startOfDayUtc + 24 * 60 * 60 * 1000 - 1;
    windowStartMs = startOfDayUtc - 24 * 60 * 60 * 1000;
    windowEndMs = endOfDayUtc + 24 * 60 * 60 * 1000;
  } else {
    const parsed = Date.parse(raw);
    if (!Number.isFinite(parsed)) return false;
    windowStartMs = parsed - 24 * 60 * 60 * 1000;
    windowEndMs = parsed + 24 * 60 * 60 * 1000;
  }
  const nowMs = now.getTime();
  return nowMs >= windowStartMs && nowMs <= windowEndMs;
}

export function generateCryptoSecret(prefix = ''): string {
  return `${prefix}${crypto.randomBytes(24).toString('base64url')}`;
}

export function groupDiscoveryShows(shows: any[]) {
  const bySlug = new Map<string, any[]>();
  for (const s of shows) {
    const headliner = String(s.headliner || s.band_name || s.name || 'Underground Live').trim();
    const slug =
      String(s.tour_group_slug || '').trim() ||
      buildTourGroupSlug(headliner, s.tour_name || s.festival_name || headliner);
    const list = bySlug.get(slug) || [];
    list.push({ ...s, tour_group_slug: slug, headliner });
    bySlug.set(slug, list);
  }

  const todayIso = new Date().toISOString().slice(0, 10);
  const groups = Array.from(bySlug.entries()).map(([slug, items]) => {
    const sorted = [...items].sort((a, b) =>
      String(a.date || a.show_date || '9999-12-31').localeCompare(
        String(b.date || b.show_date || '9999-12-31')
      )
    );
    const upcoming = sorted.filter((item) => String(item.date || item.show_date || '') >= todayIso);
    const nextStop = upcoming[0] || sorted[0];
    return {
      tour_group_slug: slug,
      headliner: nextStop.headliner || nextStop.name || 'Underground Live',
      tour_name: nextStop.tour_name || nextStop.festival_name || null,
      genre: normalizeExtremeMetalGenre(nextStop.genre, `${nextStop.headliner || ''} ${nextStop.name || ''}`),
      nextStop,
      totalDates: sorted.length,
      moreDatesCount: Math.max(0, sorted.length - 1),
      dates: sorted,
    };
  });

  groups.sort((a, b) =>
    String(a.nextStop?.date || a.nextStop?.show_date || '9999-12-31').localeCompare(
      String(b.nextStop?.date || b.nextStop?.show_date || '9999-12-31')
    )
  );

  return groups;
}

const DISCOVERY_SHOW_COLUMNS = [
  'id',
  'name',
  'headliner',
  'date',
  'venue_address',
  'city',
  'state_province',
  'country',
  'doors_time',
  'set_time',
  'price',
  'ticket_url',
  'external_ticket_url',
  'flyer_url',
  'genre',
  'tour_group_slug',
  'tour_id',
  'band_id',
  'festival_name',
  'share_earn_enabled',
  'share_earn_commission_pct',
  'tickets_sold',
  'checked_in_count',
  'face_value_cents',
  'external_source',
  'external_event_id',
  'is_published',
].join(',');

// 1) GET /api/shows/discovery — Bounded extreme-metal-first event discovery with attraction grouping
showsRouter.get('/api/shows/discovery', async (req, res) => {
  try {
    const sb = getSupabaseService();
    if (!sb) {
      return res.status(503).json({ error: 'Database unavailable.' });
    }

    const genreFilter = String(req.query.genre || 'all').trim();
    const searchFilter = String(req.query.q || '').trim().toLowerCase();
    const dateRange = String(req.query.dateRange || 'all').trim();

    const { data, error } = await sb
      .from('shows')
      .select(DISCOVERY_SHOW_COLUMNS)
      .order('date', { ascending: true })
      .limit(150);

    if (error) {
      return res.status(500).json({ error: error.message });
    }

    const now = new Date();
    const todayStr = now.toISOString().slice(0, 10);

    const normalized = (data || [])
      .filter((s: any) => s.is_published !== false)
      .map((s: any) => ({
        ...s,
        genre: normalizeExtremeMetalGenre(s.genre, `${s.headliner || ''} ${s.name || ''} ${s.festival_name || ''}`),
        tour_group_slug:
          s.tour_group_slug || buildTourGroupSlug(s.headliner || s.name, s.festival_name || s.headliner || s.name),
      }))
      .filter((s: any) => {
        if (genreFilter && genreFilter.toLowerCase() !== 'all') {
          if (String(s.genre).toLowerCase() !== genreFilter.toLowerCase()) return false;
        }
        if (searchFilter) {
          const hay = `${s.headliner || ''} ${s.name || ''} ${s.city || ''} ${s.state_province || ''} ${s.genre || ''} ${s.festival_name || ''}`.toLowerCase();
          if (!hay.includes(searchFilter)) return false;
        }
        if (dateRange && dateRange !== 'all') {
          const dStr = String(s.date || '').slice(0, 10);
          if (!dStr) return false;
          const dMs = Date.parse(`${dStr}T00:00:00Z`);
          const todayMs = Date.parse(`${todayStr}T00:00:00Z`);
          if (!Number.isFinite(dMs)) return false;
          const diffDays = (dMs - todayMs) / (24 * 60 * 60 * 1000);
          if (diffDays < 0) return false;
          if (dateRange === 'next_7_days' && diffDays > 7) return false;
          if (dateRange === 'next_30_days' && diffDays > 30) return false;
          if (dateRange === 'next_60_days' && diffDays > 60) return false;
          if (dateRange === 'this_week' && diffDays > 7) return false;
          if (dateRange === 'this_month') {
            const dObj = new Date(dMs);
            if (dObj.getUTCMonth() !== now.getUTCMonth() || dObj.getUTCFullYear() !== now.getUTCFullYear()) {
              return false;
            }
          }
          if (dateRange === 'this_weekend') {
            const dow = new Date(dMs).getUTCDay();
            if (diffDays > 7 || (dow !== 5 && dow !== 6 && dow !== 0)) return false;
          }
        }
        return true;
      });

    const groups = groupDiscoveryShows(normalized);
    return res.json({
      shows: normalized,
      groups,
      total: normalized.length,
    });
  } catch (err: any) {
    console.error('[DISCOVERY GET ERROR]', err);
    return res.status(500).json({ error: err.message || 'Failed to load discovery events.' });
  }
});

// 2) POST /api/shows/sync-discovery — Optional Ticketmaster Metal/Hardcore/Punk sync merged with native shows
showsRouter.post('/api/shows/sync-discovery', requireAdmin, apiMutationLimiter, async (req, res) => {
  try {
    const sb = getSupabaseService();
    if (!sb) {
      return res.status(503).json({ error: 'Database unavailable.' });
    }

    const tmApiKey = String(process.env.TICKETMASTER_API_KEY || '').trim();
    const city = typeof req.body?.city === 'string' ? req.body.city.trim().slice(0, 80) : '';
    const rawCountry = typeof req.body?.countryCode === 'string' ? req.body.countryCode.trim().toUpperCase() : '';
    const COUNTRY_ALIAS_MAP: Record<string, string> = {
      USA: 'US', GBR: 'GB', UK: 'GB', CAN: 'CA', DEU: 'DE', FRA: 'FR', AUS: 'AU', JPN: 'JP',
      MEX: 'MX', NLD: 'NL', CHE: 'CH', ESP: 'ES', SWE: 'SE', NOR: 'NO', FIN: 'FI', DNK: 'DK',
      BEL: 'BE', AUT: 'AT', POL: 'PL', ITA: 'IT', IRL: 'IE', PRT: 'PT', CZE: 'CZ', BRA: 'BR', NZL: 'NZ',
    };
    const mappedCountry = COUNTRY_ALIAS_MAP[rawCountry] || rawCountry;
    const isAllCountries = !mappedCountry || mappedCountry === 'ALL' || mappedCountry === 'GLOBAL';
    const countryCode = !isAllCountries && /^[A-Z]{2}$/.test(mappedCountry) ? mappedCountry : '';
    let syncedExternalCount = 0;
    const externalShows: any[] = [];

    if (tmApiKey) {
      // Strictly hardcoded Ticketmaster Discovery v2 endpoint filtered to Metal / Hardcore / Punk
      const keywords = ['Metal', 'Hardcore', 'Punk'];
      for (const kw of keywords) {
        const tmUrl = new URL('https://app.ticketmaster.com/discovery/v2/events.json');
        tmUrl.searchParams.set('apikey', tmApiKey);
        tmUrl.searchParams.set('classificationName', 'music');
        tmUrl.searchParams.set('keyword', kw);
        if (countryCode) {
          tmUrl.searchParams.set('countryCode', countryCode);
        }
        tmUrl.searchParams.set('size', '25');
        tmUrl.searchParams.set('sort', 'date,asc');
        if (city) tmUrl.searchParams.set('city', city);

        try {
          const tmRes = await fetch(tmUrl.toString(), {
            headers: { Accept: 'application/json' },
          });
          if (!tmRes.ok) continue;
          const tmJson: any = await tmRes.json();
          const events = tmJson?._embedded?.events || [];

          for (const evt of events) {
            const classificationText = (evt.classifications || [])
              .map((c: any) => `${c.genre?.name || ''} ${c.subGenre?.name || ''} ${c.segment?.name || ''}`)
              .join(' ');
            const attractionName =
              evt._embedded?.attractions?.[0]?.name || evt.name || 'Metal Live';
            const matchHaystack = `${classificationText} ${attractionName} ${evt.name || ''}`;
            if (!isExtremeMetalOrHardcoreMatch(matchHaystack)) {
              continue;
            }

            const venueObj = evt._embedded?.venues?.[0];
            const dateStr = evt.dates?.start?.localDate;
            if (!dateStr) continue;
            const slug = buildTourGroupSlug(attractionName, attractionName);
            const normalizedGenre = normalizeExtremeMetalGenre(classificationText, `${attractionName} ${kw}`);
            const minPrice = Number(evt.priceRanges?.[0]?.min);
            const eventCurrency = String(evt.priceRanges?.[0]?.currency || 'USD').toUpperCase();
            const isZeroDecimal = ['JPY', 'KRW', 'VND', 'CLP', 'ISK'].includes(eventCurrency);
            const faceValueCents =
              Number.isFinite(minPrice) && minPrice > 0
                ? isZeroDecimal
                  ? Math.round(minPrice)
                  : Math.round(minPrice * 100)
                : isZeroDecimal
                  ? 3500
                  : 2500;
            let formattedPrice = 'TBA';
            if (Number.isFinite(minPrice) && minPrice > 0) {
              try {
                formattedPrice = new Intl.NumberFormat('en', {
                  style: 'currency',
                  currency: eventCurrency,
                  maximumFractionDigits: isZeroDecimal ? 0 : 2,
                }).format(minPrice);
              } catch {
                formattedPrice = `${eventCurrency} ${Math.round(minPrice)}`;
              }
            }

            externalShows.push({
              id: `tm_${evt.id}`,
              name: venueObj?.name || evt.name || attractionName,
              headliner: attractionName,
              date: dateStr,
              city: venueObj?.city?.name || city || 'TBA',
              state_province: venueObj?.state?.stateCode || '',
              country: venueObj?.country?.countryCode || countryCode || 'US',
              venue_address: venueObj?.address?.line1 || '',
              doors_time: evt.dates?.start?.localTime ? String(evt.dates.start.localTime).slice(0, 5) : '19:00',
              timezone: evt.dates?.timezone || venueObj?.timezone || '',
              currency: eventCurrency,
              price: formattedPrice,
              face_value_cents: faceValueCents,
              external_ticket_url: evt.url || '',
              ticket_url: evt.url || '',
              flyer_url: evt.images?.[0]?.url || '',
              genre: normalizedGenre,
              tour_group_slug: slug,
              external_source: 'ticketmaster',
              external_event_id: String(evt.id),
              is_published: true,
            });
          }
        } catch (tmErr) {
          console.warn(`[TM SYNC WARN] keyword=${kw}:`, tmErr);
        }
      }

      if (externalShows.length > 0) {
        // Deduplicate by external_event_id before upserting
        const deduped = Array.from(
          new Map(externalShows.map((item) => [item.external_event_id, item])).values()
        );
        const { error: upsertErr } = await sb
          .from('shows')
          .upsert(deduped, { onConflict: 'external_source,external_event_id' });
        if (!upsertErr) {
          syncedExternalCount = deduped.length;
        } else {
          console.warn('[TM UPSERT WARN]:', upsertErr.message);
        }
      }
    }

    const { data: allShows, error: loadErr } = await sb
      .from('shows')
      .select(DISCOVERY_SHOW_COLUMNS)
      .order('date', { ascending: true })
      .limit(150);

    if (loadErr) {
      return res.status(500).json({ error: loadErr.message });
    }

    const normalized = (allShows || [])
      .filter((s: any) => s.is_published !== false)
      .map((s: any) => ({
        ...s,
        genre: normalizeExtremeMetalGenre(s.genre, `${s.headliner || ''} ${s.name || ''}`),
        tour_group_slug:
          s.tour_group_slug || buildTourGroupSlug(s.headliner || s.name, s.festival_name || s.headliner || s.name),
      }));

    return res.json({
      success: true,
      ticketmasterConfigured: Boolean(tmApiKey),
      syncedExternalCount,
      groups: groupDiscoveryShows(normalized),
      shows: normalized,
    });
  } catch (err: any) {
    console.error('[SYNC DISCOVERY ERROR]', err);
    return res.status(500).json({ error: err.message || 'Discovery sync failed.' });
  }
});

// 3) DOOR CREW SCANNER TOKEN MANAGEMENT & PUBLIC TOKENIZED CHECK-IN
showsRouter.post('/api/shows/:showId/door-token', requireAuth, apiMutationLimiter, async (req, res) => {
  try {
    const sb = getSupabaseService();
    if (!sb) {
      return res.status(503).json({ error: 'Database unavailable.' });
    }

    const showId = String(req.params.showId || '').trim();
    const rotate = Boolean(req.body?.rotate);
    const userId = req.authUser!.id;

    const { data: show, error } = await sb
      .from('shows')
      .select('id, name, headliner, date, band_id, user_id, promoter_id, door_scan_token, door_scan_token_rotated_at')
      .eq('id', showId)
      .maybeSingle();

    if (error || !show) {
      return res.status(404).json({ error: 'Show not found.' });
    }

    const ownedIds = await getUserOwnedEntityIds(sb, req.authUser!);
    const isOwner =
      String(show.user_id || '') === userId ||
      hasAnyOwnershipMatch(req.authUser!, ownedIds, [show.band_id, show.promoter_id, show.user_id]);

    if (!isOwner) {
      return res.status(403).json({ error: 'Only the show band or promoter can manage door scanner tokens.' });
    }

    let token = show.door_scan_token;
    let rotatedAt = show.door_scan_token_rotated_at;

    if (!token || rotate) {
      token = generateCryptoSecret('door_');
      rotatedAt = new Date().toISOString();
      const { error: updateErr } = await sb
        .from('shows')
        .update({
          door_scan_token: token,
          door_scan_token_rotated_at: rotatedAt,
        })
        .eq('id', showId);

      if (updateErr) {
        return res.status(500).json({ error: updateErr.message });
      }
    }

    return res.json({
      showId,
      token,
      rotatedAt,
      scannerPath: `/door-scan/${encodeURIComponent(showId)}/${encodeURIComponent(token)}`,
    });
  } catch (err: any) {
    console.error('[DOOR TOKEN ERROR]', err);
    return res.status(500).json({ error: err.message || 'Failed to generate door scanner link.' });
  }
});

showsRouter.get('/api/door-scan/:showId/:token', apiMutationLimiter, async (req, res) => {
  try {
    const sb = getSupabaseService();
    if (!sb) {
      return res.status(503).json({ error: 'Database unavailable.' });
    }

    const showId = String(req.params.showId || '').trim();
    const token = String(req.params.token || '').trim();

    const { data: show, error } = await sb
      .from('shows')
      .select('id, name, headliner, date, venue_address, city, state_province, doors_time, door_scan_token, tickets_sold, checked_in_count')
      .eq('id', showId)
      .maybeSingle();

    if (error || !show) {
      return res.status(404).json({ error: 'Show not found.' });
    }

    if (!timingSafeTokenMatch(show.door_scan_token, token)) {
      return res.status(403).json({ error: 'Invalid or rotated door scanner link.', code: 'INVALID_TOKEN' });
    }

    if (!isWithinDoorScannerWindow(show.date)) {
      return res.status(403).json({
        error: 'Door scanner link is only active within 24 hours of show date.',
        code: 'OUTSIDE_SHOW_WINDOW',
        showDate: show.date,
      });
    }

    const { data: tickets, error: tErr } = await sb
      .from('show_tickets')
      .select('id, attendee_name, attendee_email, tier_name, status, checked_in_at, created_at')
      .eq('show_id', showId)
      .order('created_at', { ascending: false })
      .limit(500);

    if (tErr) {
      return res.status(500).json({ error: tErr.message });
    }

    const rows = tickets || [];
    const checkedInCount = rows.filter((t: any) => t.status === 'checked_in').length;
    const validRemaining = rows.filter((t: any) => t.status === 'valid').length;
    const listedForResaleCount = rows.filter((t: any) => t.status === 'listed_for_resale').length;
    const totalIssued = Math.max(Number(show.tickets_sold) || 0, rows.length);

    return res.json({
      show: {
        id: show.id,
        name: show.name,
        headliner: show.headliner || show.name,
        date: show.date,
        city: show.city,
        state_province: show.state_province,
        doors_time: show.doors_time,
      },
      stats: {
        checkedInCount,
        ticketsSold: totalIssued,
        validRemaining,
        listedForResaleCount,
      },
      roster: rows,
    });
  } catch (err: any) {
    console.error('[DOOR SCAN LOAD ERROR]', err);
    return res.status(500).json({ error: err.message || 'Failed to initialize door scanner.' });
  }
});

showsRouter.post('/api/door-scan/:showId/:token/check-in', apiMutationLimiter, async (req, res) => {
  try {
    const sb = getSupabaseService();
    if (!sb) {
      return res.status(503).json({ error: 'Database unavailable.' });
    }

    const showId = String(req.params.showId || '').trim();
    const token = String(req.params.token || '').trim();
    const qrSecret = typeof req.body?.qrSecret === 'string' ? req.body.qrSecret.trim() : '';
    const ticketId = typeof req.body?.ticketId === 'string' ? req.body.ticketId.trim() : '';

    if (!qrSecret && !ticketId) {
      return res.status(400).json({ error: 'Provide a QR code secret or ticket ID.' });
    }

    const { data: show, error } = await sb
      .from('shows')
      .select('id, name, headliner, date, door_scan_token, tickets_sold, checked_in_count')
      .eq('id', showId)
      .maybeSingle();

    if (error || !show) {
      return res.status(404).json({ error: 'Show not found.' });
    }

    if (!timingSafeTokenMatch(show.door_scan_token, token)) {
      return res.status(403).json({ error: 'Invalid or rotated door scanner link.', code: 'INVALID_TOKEN' });
    }

    if (!isWithinDoorScannerWindow(show.date)) {
      return res.status(403).json({
        error: 'Door scanner link is only active within 24 hours of show date.',
        code: 'OUTSIDE_SHOW_WINDOW',
      });
    }

    let lookupQuery = sb
      .from('show_tickets')
      .select('id, show_id, attendee_name, attendee_email, tier_name, status, checked_in_at, qr_secret')
      .eq('show_id', showId);

    if (qrSecret) {
      lookupQuery = lookupQuery.eq('qr_secret', qrSecret);
    } else {
      lookupQuery = lookupQuery.eq('id', ticketId);
    }

    const { data: ticket } = await lookupQuery.maybeSingle();

    if (!ticket) {
      // Fallback: check guestlists access passes by pass_token or guest_id extracted from QR verification URL or raw token
      let parsedToken = qrSecret;
      let parsedGuestId = '';
      if (qrSecret && (/^https?:\/\//i.test(qrSecret) || qrSecret.includes('guest_confirm=1') || qrSecret.includes('token='))) {
        try {
          const normalizedUrl = qrSecret.startsWith('http')
            ? qrSecret
            : `https://nexuscore.local/${qrSecret.replace(/^\/+/, '')}`;
          const parsedUrl = new URL(normalizedUrl);
          parsedToken = (parsedUrl.searchParams.get('token') || qrSecret).trim();
          parsedGuestId = (parsedUrl.searchParams.get('guest_id') || '').trim();
          const urlShowId = (parsedUrl.searchParams.get('show_id') || '').trim();
          if (urlShowId && urlShowId !== '__master_vip__' && urlShowId !== showId) {
            return res.status(409).json({
              valid: false,
              status: 'wrong_show',
              headline: 'WRONG SHOW PASS',
              message: 'This guestlist access pass is issued for a different show.',
            });
          }
        } catch {
          // treat as raw token string
        }
      }

      let guestRow: any = null;
      try {
        if (parsedToken) {
          const { data: byToken } = await sb
            .from('guestlists')
            .select('id, show_id, name, additional_count, access_type, pass_token, status, checked_in, checked_in_at')
            .eq('show_id', showId)
            .eq('pass_token', parsedToken)
            .maybeSingle();
          guestRow = byToken;
        }
        if (!guestRow && parsedGuestId) {
          const { data: byId } = await sb
            .from('guestlists')
            .select('id, show_id, name, additional_count, access_type, pass_token, status, checked_in, checked_in_at')
            .eq('show_id', showId)
            .eq('id', parsedGuestId)
            .maybeSingle();
          if (byId && (!byId.pass_token || !parsedToken || byId.pass_token === parsedToken)) {
            guestRow = byId;
          }
        }
      } catch {
        guestRow = null;
      }

      if (guestRow) {
        if (guestRow.checked_in || guestRow.status === 'checked_in') {
          return res.status(409).json({
            valid: false,
            status: 'already_scanned',
            headline: 'ALREADY CHECKED IN',
            message: `Guestlist pass for ${guestRow.name} was already scanned${guestRow.checked_in_at ? ` at ${new Date(guestRow.checked_in_at).toLocaleTimeString()}` : ''} and cannot be reused.`,
            checkedInAt: guestRow.checked_in_at,
            ticket: {
              id: guestRow.id,
              attendee_name: guestRow.name,
              tier_name: guestRow.access_type || 'COMP',
              status: 'checked_in',
              checked_in_at: guestRow.checked_in_at,
            },
          });
        }

        const nowIso = new Date().toISOString();
        const { data: updatedGuest, error: guestUpdateErr } = await sb
          .from('guestlists')
          .update({
            status: 'checked_in',
            checked_in: true,
            checked_in_at: nowIso,
          })
          .eq('id', guestRow.id)
          .eq('show_id', showId)
          .neq('status', 'checked_in')
          .select('id, name, access_type, status, checked_in, checked_in_at')
          .maybeSingle();

        if (guestUpdateErr && (guestUpdateErr.code === '42703' || String(guestUpdateErr.message || '').includes('column'))) {
          return res.json({
            valid: true,
            status: 'checked_in',
            headline: 'VALID — GUEST CHECKED IN',
            message: `${guestRow.name} admitted (${guestRow.access_type || 'COMP'}).`,
            ticket: {
              id: guestRow.id,
              attendee_name: guestRow.name,
              tier_name: guestRow.access_type || 'COMP',
              status: 'checked_in',
              checked_in_at: nowIso,
            },
          });
        }

        if (!updatedGuest) {
          return res.status(409).json({
            valid: false,
            status: 'already_scanned',
            headline: 'ALREADY CHECKED IN',
            message: 'Guestlist pass was already checked in.',
          });
        }

        return res.json({
          valid: true,
          status: 'checked_in',
          headline: 'VALID — GUEST CHECKED IN',
          message: `${updatedGuest.name} admitted (${updatedGuest.access_type || 'COMP'}).`,
          ticket: {
            id: updatedGuest.id,
            attendee_name: updatedGuest.name,
            tier_name: updatedGuest.access_type || 'COMP',
            status: 'checked_in',
            checked_in_at: updatedGuest.checked_in_at || nowIso,
          },
        });
      }

      return res.status(404).json({
        valid: false,
        status: 'invalid',
        headline: 'INVALID TICKET',
        message: 'QR code does not match any active ticket or guestlist pass for this show.',
      });
    }

    if (ticket.status === 'listed_for_resale') {
      return res.status(409).json({
        valid: false,
        status: 'listed_for_resale',
        headline: 'LISTED FOR RESALE — INVALID',
        message: 'This pass is listed on the resale market. Its original QR code has been revoked.',
        ticket: {
          id: ticket.id,
          attendee_name: ticket.attendee_name,
          tier_name: ticket.tier_name,
          status: ticket.status,
        },
      });
    }

    if (ticket.status === 'checked_in') {
      return res.status(409).json({
        valid: false,
        status: 'already_scanned',
        headline: 'ALREADY SCANNED',
        message: `Ticket was already checked in${ticket.checked_in_at ? ` at ${new Date(ticket.checked_in_at).toLocaleTimeString()}` : ''}.`,
        checkedInAt: ticket.checked_in_at,
        ticket: {
          id: ticket.id,
          attendee_name: ticket.attendee_name,
          tier_name: ticket.tier_name,
          status: ticket.status,
          checked_in_at: ticket.checked_in_at,
        },
      });
    }

    if (ticket.status !== 'valid') {
      return res.status(409).json({
        valid: false,
        status: ticket.status,
        headline: 'INVALID PASS',
        message: `Pass status is "${ticket.status}" and cannot be admitted.`,
      });
    }

    const nowIso = new Date().toISOString();
    const { data: updatedTicket, error: updateErr } = await sb
      .from('show_tickets')
      .update({
        status: 'checked_in',
        checked_in_at: nowIso,
        checked_in_by: 'door_crew_token',
        updated_at: nowIso,
      })
      .eq('id', ticket.id)
      .eq('show_id', showId)
      .eq('status', 'valid')
      .select('id, attendee_name, attendee_email, tier_name, status, checked_in_at')
      .maybeSingle();

    if (updateErr) {
      return res.status(500).json({ error: updateErr.message });
    }

    if (!updatedTicket) {
      return res.status(409).json({
        valid: false,
        status: 'already_scanned',
        headline: 'ALREADY SCANNED',
        message: 'Concurrent scan detected — ticket already checked in.',
      });
    }

    const { data: allTickets } = await sb
      .from('show_tickets')
      .select('status')
      .eq('show_id', showId)
      .limit(1000);

    const rows = allTickets || [];
    const checkedInCount = rows.filter((t: any) => t.status === 'checked_in').length;
    const validRemaining = rows.filter((t: any) => t.status === 'valid').length;
    const ticketsSold = Math.max(Number(show.tickets_sold) || 0, rows.length);

    await sb
      .from('shows')
      .update({ checked_in_count: checkedInCount })
      .eq('id', showId);

    return res.json({
      valid: true,
      status: 'checked_in',
      headline: 'VALID — CHECKED IN',
      message: `${updatedTicket.attendee_name || 'Ticket Holder'} admitted (${updatedTicket.tier_name || 'GA'}).`,
      ticket: updatedTicket,
      stats: {
        checkedInCount,
        ticketsSold,
        validRemaining,
      },
    });
  } catch (err: any) {
    console.error('[DOOR CHECK-IN ERROR]', err);
    return res.status(500).json({ error: err.message || 'Check-in failed.' });
  }
});

// Authenticated guestlist token persistence & door check-in verification
showsRouter.post('/api/guestlist/dispatch', requireAuth, apiMutationLimiter, async (req, res) => {
  try {
    const sb = getSupabaseService();
    const {
      guestId,
      showId,
      bandId,
      passToken,
      medium = 'sms',
      email,
      phone,
    } = req.body || {};

    if (!guestId) {
      return res.status(400).json({ error: 'guestId is required.' });
    }
    if (!req.authUser!.isAdmin) {
      if (!bandId) {
        return res.status(403).json({ error: 'Forbidden: bandId is required.' });
      }
      const ownsBand = await assertBandOrEntityOwner(sb, req.authUser!, String(bandId));
      if (!ownsBand) {
        return res.status(403).json({ error: 'Forbidden: Not authorized for this band.' });
      }
    }

    const token =
      typeof passToken === 'string' && passToken.trim()
        ? passToken.trim()
        : `NXG-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
    const passSentAt = new Date().toISOString();

    if (sb && showId && showId !== '__master_vip__') {
      const fullPatch: Record<string, any> = {
        pass_token: token,
        pass_sent_at: passSentAt,
        status: 'sent',
        confirmed_sent: true,
        confirmed_sent_at: passSentAt,
        confirmed_sent_via: medium === 'email' ? 'email' : 'sms',
        ...(email ? { email: String(email).trim() } : {}),
        ...(phone ? { phone: String(phone).trim() } : {}),
      };
      const { error } = await sb
        .from('guestlists')
        .update(fullPatch)
        .eq('id', String(guestId));
      if (error && (error.code === '42703' || String(error.message || '').includes('column'))) {
        await sb
          .from('guestlists')
          .update({
            confirmed_sent: true,
            confirmed_sent_at: passSentAt,
            confirmed_sent_via: medium === 'email' ? 'email' : 'sms',
            ...(email ? { email: String(email).trim() } : {}),
            ...(phone ? { phone: String(phone).trim() } : {}),
          })
          .eq('id', String(guestId));
      }
    }

    return res.json({
      success: true,
      passToken: token,
      passSentAt,
      status: 'sent',
    });
  } catch (err: any) {
    console.error('[GUESTLIST DISPATCH ERROR]', err);
    return res.status(500).json({ error: err.message || 'Failed to dispatch guest pass.' });
  }
});

showsRouter.post('/api/guestlist/verify-checkin', requireAuth, apiMutationLimiter, async (req, res) => {
  try {
    const sb = getSupabaseService();
    if (!sb) {
      return res.status(503).json({ error: 'Database unavailable.' });
    }

    const { showId, bandId, qrInput, guestId: bodyGuestId, passToken: bodyPassToken } = req.body || {};
    if (!req.authUser!.isAdmin && bandId) {
      const ownsBand = await assertBandOrEntityOwner(sb, req.authUser!, String(bandId));
      if (!ownsBand) {
        return res.status(403).json({ error: 'Forbidden: Not authorized to verify check-in for this band.' });
      }
    }

    let lookupToken = typeof bodyPassToken === 'string' ? bodyPassToken.trim() : '';
    let lookupGuestId = typeof bodyGuestId === 'string' ? bodyGuestId.trim() : '';
    const rawQr = typeof qrInput === 'string' ? qrInput.trim() : '';

    if (rawQr) {
      if (/^https?:\/\//i.test(rawQr) || rawQr.includes('guest_confirm=1') || rawQr.includes('token=')) {
        try {
          const normalized = rawQr.startsWith('http')
            ? rawQr
            : `https://nexuscore.local/${rawQr.replace(/^\/+/, '')}`;
          const parsed = new URL(normalized);
          lookupToken = (parsed.searchParams.get('token') || lookupToken || rawQr).trim();
          lookupGuestId = (parsed.searchParams.get('guest_id') || lookupGuestId).trim();
          const qrShowId = (parsed.searchParams.get('show_id') || '').trim();
          if (showId && qrShowId && qrShowId !== '__master_vip__' && qrShowId !== showId) {
            return res.status(409).json({
              valid: false,
              status: 'wrong_show',
              message: 'This QR pass belongs to a different show date.',
            });
          }
        } catch {
          lookupToken = lookupToken || rawQr;
        }
      } else {
        lookupToken = lookupToken || rawQr;
      }
    }

    if (!lookupToken && !lookupGuestId) {
      return res.status(400).json({ error: 'Provide a QR pass token or guestId.' });
    }

    let guestRow: any = null;
    if (lookupToken) {
      let q = sb
        .from('guestlists')
        .select('id, show_id, name, additional_count, access_type, pass_token, status, checked_in, checked_in_at')
        .eq('pass_token', lookupToken);
      if (showId && showId !== '__master_vip__') q = q.eq('show_id', String(showId));
      const { data } = await q.maybeSingle();
      guestRow = data;
    }

    if (!guestRow && lookupGuestId) {
      let q = sb
        .from('guestlists')
        .select('id, show_id, name, additional_count, access_type, pass_token, status, checked_in, checked_in_at')
        .eq('id', lookupGuestId);
      if (showId && showId !== '__master_vip__') q = q.eq('show_id', String(showId));
      const { data } = await q.maybeSingle();
      if (data && (!data.pass_token || !lookupToken || data.pass_token === lookupToken)) {
        guestRow = data;
      }
    }

    if (!guestRow) {
      return res.status(404).json({
        valid: false,
        status: 'not_found',
        message: 'Guest pass not found for this show.',
      });
    }

    if (guestRow.checked_in || guestRow.status === 'checked_in') {
      return res.status(409).json({
        valid: false,
        status: 'already_scanned',
        message: `${guestRow.name} was already checked in — pass reuse blocked.`,
        checkedInAt: guestRow.checked_in_at,
        guest: guestRow,
      });
    }

    const nowIso = new Date().toISOString();
    const { data: updated, error: updErr } = await sb
      .from('guestlists')
      .update({
        status: 'checked_in',
        checked_in: true,
        checked_in_at: nowIso,
      })
      .eq('id', guestRow.id)
      .neq('status', 'checked_in')
      .select('id, show_id, name, additional_count, access_type, pass_token, status, checked_in, checked_in_at')
      .maybeSingle();

    if (updErr && (updErr.code === '42703' || String(updErr.message || '').includes('column'))) {
      return res.json({
        valid: true,
        status: 'checked_in',
        message: `${guestRow.name} checked in.`,
        guest: { ...guestRow, status: 'checked_in', checked_in: true, checked_in_at: nowIso },
      });
    }

    if (!updated) {
      return res.status(409).json({
        valid: false,
        status: 'already_scanned',
        message: `${guestRow.name} was already checked in — pass reuse blocked.`,
      });
    }

    return res.json({
      valid: true,
      status: 'checked_in',
      message: `${updated.name} verified & checked in.`,
      guest: updated,
    });
  } catch (err: any) {
    console.error('[GUESTLIST CHECK-IN ERROR]', err);
    return res.status(500).json({ error: err.message || 'Check-in verification failed.' });
  }
});

// 4) NATIVE TICKETS WALLET & ANTI-SCALP QR RESALE MANAGEMENT
showsRouter.get('/api/tickets/my', requireAuth, async (req, res) => {
  try {
    const sb = getSupabaseService();
    if (!sb) {
      return res.status(503).json({ error: 'Database unavailable.' });
    }
    const userId = req.authUser!.id;
    const { data, error } = await sb
      .from('show_tickets')
      .select(
        'id, show_id, order_id, owner_user_id, attendee_name, attendee_email, tier_name, face_value_cents, resale_price_cents, status, qr_secret, resale_listed_at, checked_in_at, show_title, show_date, venue_name, city, band_id, promoter_id, created_at'
      )
      .eq('owner_user_id', userId)
      .order('created_at', { ascending: false })
      .limit(100);

    if (error) {
      return res.status(500).json({ error: error.message });
    }

    // Never expose active QR secret if ticket is listed for resale (already rotated & suspended)
    const tickets = (data || []).map((t: any) => ({
      ...t,
      qr_secret: t.status === 'valid' ? t.qr_secret : null,
    }));

    return res.json({ tickets });
  } catch (err: any) {
    return res.status(500).json({ error: err.message || 'Failed to load tickets.' });
  }
});

showsRouter.get('/api/tickets/resale-marketplace', async (_req, res) => {
  try {
    const sb = getSupabaseService();
    if (!sb) {
      return res.status(503).json({ error: 'Database unavailable.' });
    }
    const { data, error } = await sb
      .from('show_tickets')
      .select(
        'id, show_id, owner_user_id, tier_name, face_value_cents, resale_price_cents, status, resale_listed_at, show_title, show_date, venue_name, city, band_id, promoter_id'
      )
      .eq('status', 'listed_for_resale')
      .order('resale_listed_at', { ascending: false })
      .limit(100);

    if (error) {
      return res.status(500).json({ error: error.message });
    }

    return res.json({ listings: data || [] });
  } catch (err: any) {
    return res.status(500).json({ error: err.message || 'Failed to load resale listings.' });
  }
});

showsRouter.post('/api/tickets/:ticketId/list-resale', requireAuth, apiMutationLimiter, async (req, res) => {
  try {
    const sb = getSupabaseService();
    if (!sb) {
      return res.status(503).json({ error: 'Database unavailable.' });
    }

    const ticketId = String(req.params.ticketId || '').trim();
    const userId = req.authUser!.id;
    const rawPriceMajor = Number(req.body?.resalePrice);

    const { data: ticket, error: fetchErr } = await sb
      .from('show_tickets')
      .select('*')
      .eq('id', ticketId)
      .maybeSingle();

    if (fetchErr || !ticket) {
      return res.status(404).json({ error: 'Ticket not found.' });
    }
    if (String(ticket.owner_user_id) !== userId) {
      return res.status(403).json({ error: 'You can only list tickets you own.' });
    }
    if (ticket.status !== 'valid') {
      return res.status(409).json({
        error: `Only valid, unscanned tickets can be listed for resale (current status: ${ticket.status}).`,
      });
    }

    const rawCurrency = String(ticket.currency || req.body?.currency || 'USD').trim().toUpperCase();
    const ticketCurrency = /^[A-Z]{3}$/.test(rawCurrency) ? rawCurrency : 'USD';
    const isZeroDecimal = ['JPY', 'KRW', 'VND', 'CLP', 'ISK', 'UGX', 'RWF', 'PYG', 'GNF', 'XAF', 'XOF', 'XPF'].includes(ticketCurrency);
    const minResale = isZeroDecimal ? 100 : 1;
    const maxResale = isZeroDecimal ? 500000 : 5000;
    if (!Number.isFinite(rawPriceMajor) || rawPriceMajor < minResale || rawPriceMajor > maxResale) {
      return res.status(400).json({
        error: `Resale price must be between ${minResale.toLocaleString()} and ${maxResale.toLocaleString()} ${ticketCurrency}.`,
      });
    }
    const resalePriceCents = isZeroDecimal ? Math.round(rawPriceMajor) : Math.round(rawPriceMajor * 100);

    // Anti-scalp: immediately rotate/invalidate the seller's old QR secret
    const revokedSecret = generateCryptoSecret('revoked_resale_');
    const nowIso = new Date().toISOString();

    const { data: updated, error: updateErr } = await sb
      .from('show_tickets')
      .update({
        status: 'listed_for_resale',
        resale_price_cents: resalePriceCents,
        resale_listed_at: nowIso,
        qr_secret: revokedSecret,
        updated_at: nowIso,
      })
      .eq('id', ticketId)
      .eq('owner_user_id', userId)
      .eq('status', 'valid')
      .select('id, show_id, owner_user_id, tier_name, face_value_cents, resale_price_cents, status, resale_listed_at, show_title, show_date, venue_name, city')
      .maybeSingle();

    if (updateErr || !updated) {
      return res.status(409).json({ error: updateErr?.message || 'Could not list ticket for resale.' });
    }

    const faceValueCents = Number(updated.face_value_cents) || 0;
    const markupCents = Math.max(0, resalePriceCents - faceValueCents);
    const platformFeeCents = Math.round(resalePriceCents * 0.0777);
    const artistCutCents = markupCents > 0 ? Math.round(markupCents * 0.03) : 0;
    const promoterCutCents = markupCents > 0 ? Math.round(markupCents * 0.02) : 0;
    const sellerNetCents = Math.max(0, resalePriceCents - platformFeeCents - artistCutCents - promoterCutCents);

    return res.json({
      success: true,
      qrInvalidated: true,
      ticket: { ...updated, currency: ticketCurrency, qr_secret: null },
      breakdown: {
        currency: ticketCurrency,
        faceValueCents,
        resalePriceCents,
        markupCents,
        platformFeeCents,
        artistCutCents,
        promoterCutCents,
        sellerNetCents,
      },
    });
  } catch (err: any) {
    console.error('[TICKET LIST RESALE ERROR]', err);
    return res.status(500).json({ error: err.message || 'Failed to list ticket for resale.' });
  }
});

showsRouter.post('/api/tickets/:ticketId/cancel-resale', requireAuth, apiMutationLimiter, async (req, res) => {
  try {
    const sb = getSupabaseService();
    if (!sb) {
      return res.status(503).json({ error: 'Database unavailable.' });
    }

    const ticketId = String(req.params.ticketId || '').trim();
    const userId = req.authUser!.id;

    const { data: ticket } = await sb
      .from('show_tickets')
      .select('*')
      .eq('id', ticketId)
      .maybeSingle();

    if (!ticket) {
      return res.status(404).json({ error: 'Ticket not found.' });
    }
    if (String(ticket.owner_user_id) !== userId) {
      return res.status(403).json({ error: 'You can only cancel resale for your own ticket.' });
    }
    if (ticket.status !== 'listed_for_resale') {
      return res.status(409).json({ error: 'Ticket is not currently listed for resale.' });
    }

    const restoredQrSecret = generateCryptoSecret('nxs_tkt_');
    const nowIso = new Date().toISOString();

    const { data: updated, error: updateErr } = await sb
      .from('show_tickets')
      .update({
        status: 'valid',
        resale_price_cents: null,
        resale_listed_at: null,
        qr_secret: restoredQrSecret,
        updated_at: nowIso,
      })
      .eq('id', ticketId)
      .eq('owner_user_id', userId)
      .eq('status', 'listed_for_resale')
      .select('*')
      .maybeSingle();

    if (updateErr || !updated) {
      return res.status(409).json({ error: updateErr?.message || 'Failed to cancel resale listing.' });
    }

    return res.json({
      success: true,
      ticket: updated,
    });
  } catch (err: any) {
    console.error('[TICKET CANCEL RESALE ERROR]', err);
    return res.status(500).json({ error: err.message || 'Failed to cancel resale listing.' });
  }
});

// 5) PROMOTER-CONTROLLED SHARE & EARN FAN AFFILIATE ENDPOINTS
showsRouter.post('/api/affiliates/track-click', apiMutationLimiter, async (req, res) => {
  try {
    const sb = getSupabaseService();
    if (!sb) {
      return res.status(503).json({ error: 'Database unavailable.' });
    }

    const showId = String(req.body?.showId || '').trim();
    const rawHandle = String(req.body?.refHandle || '').trim().replace(/^@/, '');
    if (!showId || !rawHandle || rawHandle.length < 2 || rawHandle.length > 48) {
      return res.status(400).json({ error: 'Valid showId and refHandle are required.' });
    }

    const safeHandle = rawHandle.replace(/[^a-zA-Z0-9._-]/g, '');
    if (!safeHandle) {
      return res.status(400).json({ error: 'Invalid referral handle.' });
    }

    const { data: show } = await sb
      .from('shows')
      .select('id, share_earn_enabled, share_earn_commission_pct')
      .eq('id', showId)
      .maybeSingle();

    if (!show || !show.share_earn_enabled) {
      return res.status(200).json({ tracked: false, reason: 'share_earn_disabled' });
    }

    const commissionPct = Number(show.share_earn_commission_pct) || 5;

    // Resolve referrer profile ID by console_handle or username/handle
    let referrerUserId: string | null = null;
    try {
      const { data: profile } = await sb
        .from('profiles')
        .select('id, console_handle')
        .ilike('console_handle', safeHandle)
        .maybeSingle();
      if (profile?.id) referrerUserId = profile.id;
    } catch {
      // Optional profile lookup
    }

    const { data: existing } = await sb
      .from('affiliate_referrals')
      .select('*')
      .eq('show_id', showId)
      .eq('referrer_handle', safeHandle)
      .maybeSingle();

    const nowIso = new Date().toISOString();
    if (existing) {
      const nextClicks = (Number(existing.clicks_count) || 0) + 1;
      await sb
        .from('affiliate_referrals')
        .update({
          clicks_count: nextClicks,
          last_click_at: nowIso,
          updated_at: nowIso,
          ...(referrerUserId && !existing.referrer_user_id ? { referrer_user_id: referrerUserId } : {}),
        })
        .eq('id', existing.id);

      return res.json({
        tracked: true,
        showId,
        refHandle: safeHandle,
        clicksCount: nextClicks,
        commissionPct,
      });
    }

    await sb.from('affiliate_referrals').insert({
      show_id: showId,
      referrer_user_id: referrerUserId,
      referrer_handle: safeHandle,
      clicks_count: 1,
      tickets_sold_count: 0,
      total_earned_cents: 0,
      commission_pct: commissionPct,
      last_click_at: nowIso,
      updated_at: nowIso,
    });

    return res.json({
      tracked: true,
      showId,
      refHandle: safeHandle,
      clicksCount: 1,
      commissionPct,
    });
  } catch (err: any) {
    console.error('[AFFILIATE CLICK TRACK ERROR]', err);
    return res.status(500).json({ error: err.message || 'Failed to track referral click.' });
  }
});

showsRouter.get('/api/affiliates/dashboard', requireAuth, async (req, res) => {
  try {
    const sb = getSupabaseService();
    if (!sb) {
      return res.status(503).json({ error: 'Database unavailable.' });
    }
    const userId = req.authUser!.id;

    const { data: profile } = await sb
      .from('profiles')
      .select('id, console_handle, display_name, full_name, email')
      .eq('id', userId)
      .maybeSingle();

    const handle =
      String(profile?.console_handle || '').trim().replace(/^@/, '') ||
      String(profile?.display_name || profile?.full_name || profile?.email?.split('@')[0] || userId.slice(0, 8))
        .toLowerCase()
        .replace(/[^a-z0-9._-]/g, '');

    const { data: activeShows, error: showErr } = await sb
      .from('shows')
      .select(
        'id, name, headliner, date, city, state_province, price, face_value_cents, genre, share_earn_enabled, share_earn_commission_pct, tickets_sold, flyer_url'
      )
      .eq('share_earn_enabled', true)
      .order('date', { ascending: true })
      .limit(100);

    if (showErr) {
      return res.status(500).json({ error: showErr.message });
    }

    const { data: myReferrals } = await sb
      .from('affiliate_referrals')
      .select('*')
      .or(`referrer_user_id.eq.${userId},referrer_handle.eq.${handle}`)
      .limit(100);

    const referralByShow = new Map<string, any>();
    for (const r of myReferrals || []) {
      referralByShow.set(String(r.show_id), r);
    }

    const programs = (activeShows || []).map((s: any) => {
      const ref = referralByShow.get(String(s.id));
      return {
        showId: s.id,
        headliner: s.headliner || s.name || 'Underground Show',
        venueName: s.name || 'Venue',
        date: s.date,
        city: s.city,
        stateProvince: s.state_province,
        genre: normalizeExtremeMetalGenre(s.genre, s.headliner || s.name),
        price: s.price || (s.face_value_cents ? `$${(s.face_value_cents / 100).toFixed(2)}` : '$25'),
        commissionPct: Number(s.share_earn_commission_pct) || 5,
        flyerUrl: s.flyer_url || null,
        clicksCount: Number(ref?.clicks_count) || 0,
        ticketsSoldCount: Number(ref?.tickets_sold_count) || 0,
        totalEarnedCents: Number(ref?.total_earned_cents) || 0,
        referralPath: `/s/${encodeURIComponent(s.id)}?ref=${encodeURIComponent(handle)}`,
      };
    });

    const totals = programs.reduce(
      (acc, p) => {
        acc.clicks += p.clicksCount;
        acc.ticketsSold += p.ticketsSoldCount;
        acc.totalEarnedCents += p.totalEarnedCents;
        return acc;
      },
      { clicks: 0, ticketsSold: 0, totalEarnedCents: 0 }
    );

    return res.json({
      handle,
      programs,
      totals,
    });
  } catch (err: any) {
    console.error('[AFFILIATE DASHBOARD ERROR]', err);
    return res.status(500).json({ error: err.message || 'Failed to load Share & Earn dashboard.' });
  }
});

// ============================================================
// SERVER-SIDE FLIGHT RADAR PROXY (AERODATABOX / RAPIDAPI)
// ============================================================
showsRouter.get('/api/flights/search', requireAuth, async (req, res) => {
  try {
    const rawFlight = String(req.query.flightNumber || '').replace(/\s+/g, '').toUpperCase();
    const rawDate = String(req.query.date || '').trim();

    if (!/^[A-Z0-9]{2,10}$/.test(rawFlight)) {
      return res.status(400).json({ error: 'Invalid flightNumber format.' });
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(rawDate)) {
      return res.status(400).json({ error: 'Invalid date format (expected YYYY-MM-DD).' });
    }

    const apiKey = String(
      process.env.AERODATABOX_API_KEY || process.env.RAPIDAPI_KEY || ''
    ).trim();

    if (!apiKey) {
      return res.status(503).json({
        configured: false,
        error: 'Flight lookup API is not configured on the server.',
      });
    }

    const upstreamUrl = `https://aerodatabox.p.rapidapi.com/flights/number/${encodeURIComponent(rawFlight)}/${encodeURIComponent(rawDate)}`;
    const upstreamRes = await fetch(upstreamUrl, {
      method: 'GET',
      headers: {
        'x-rapidapi-key': apiKey,
        'x-rapidapi-host': 'aerodatabox.p.rapidapi.com',
        Accept: 'application/json',
      },
    });

    if (!upstreamRes.ok) {
      return res.status(upstreamRes.status === 404 ? 404 : 502).json({
        configured: true,
        error: `Upstream flight provider responded with status ${upstreamRes.status}.`,
      });
    }

    const contentType = upstreamRes.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) {
      return res.status(502).json({
        configured: true,
        error: 'Unexpected response format from flight provider.',
      });
    }

    const data: any = await upstreamRes.json();
    if (!Array.isArray(data) || data.length === 0) {
      return res.status(404).json({
        configured: true,
        error: 'No scheduled flight found for that flight number and date.',
      });
    }

    const flight = data[0];
    const depTime = flight?.departure?.scheduledTime?.local || flight?.departure?.actualTime?.local || '';
    const arrTime = flight?.arrival?.scheduledTime?.local || flight?.arrival?.actualTime?.local || '';

    let status = 'Scheduled';
    const apiStatus = String(flight?.status || '').toLowerCase();
    if (apiStatus.includes('arrived')) status = 'Landed';
    else if (apiStatus.includes('active') || apiStatus.includes('en route')) status = 'In Air';
    else if (apiStatus.includes('delay')) status = 'Delayed';
    else if (apiStatus.includes('cancel')) status = 'Canceled';

    return res.json({
      configured: true,
      flight: {
        airline: flight?.airline?.name || '',
        departureAirport: flight?.departure?.airport?.iata || '',
        arrivalAirport: flight?.arrival?.airport?.iata || '',
        depTime,
        arrTime,
        departureTerminal: flight?.departure?.terminal || '',
        departureGate: flight?.departure?.gate || '',
        arrivalTerminal: flight?.arrival?.terminal || '',
        arrivalGate: flight?.arrival?.gate || '',
        status,
      },
    });
  } catch (err: any) {
    console.error('[FLIGHT SEARCH PROXY ERROR]', err);
    return res.status(500).json({ error: err.message || 'Flight lookup failed.' });
  }
});

// ============================================================
// AMENITIES RADAR PROXY (Overpass Mirrors + Bounded OSM Fallback)
// ============================================================
const SERVER_AMENITY_OVERPASS_CLAUSES: Record<string, string[]> = {
  food: ['["amenity"~"restaurant|fast_food|cafe|bar|pub"]'],
  hotels: ['["tourism"~"hotel|motel|hostel"]'],
  pharmacy: ['["amenity"~"pharmacy|clinic|hospital"]'],
  grocery: ['["shop"~"supermarket|convenience|department_store"]'],
  hardware_auto: ['["shop"~"hardware|car_parts|tyres"]', '["amenity"~"fuel"]'],
  music_gear: ['["shop"~"musical_instrument|electronics"]'],
};

const SERVER_AMENITY_OSM_TAGS: Record<string, { osmTags: string[]; fallbackTerms: string[] }> = {
  food: {
    osmTags: ['amenity:restaurant', 'amenity:fast_food', 'amenity:cafe'],
    fallbackTerms: ['restaurant', 'cafe', 'diner'],
  },
  hotels: {
    osmTags: ['tourism:hotel', 'tourism:motel', 'tourism:hostel'],
    fallbackTerms: ['hotel', 'motel', 'inn'],
  },
  pharmacy: {
    osmTags: ['amenity:pharmacy', 'amenity:hospital', 'amenity:clinic'],
    fallbackTerms: ['pharmacy', 'hospital', 'urgent care'],
  },
  grocery: {
    osmTags: ['shop:supermarket', 'shop:convenience'],
    fallbackTerms: ['supermarket', 'grocery', 'convenience store'],
  },
  hardware_auto: {
    osmTags: ['shop:hardware', 'shop:car_parts', 'amenity:fuel'],
    fallbackTerms: ['hardware', 'auto parts', 'gas station'],
  },
  music_gear: {
    osmTags: ['shop:musical_instrument', 'shop:electronics'],
    fallbackTerms: ['music store', 'guitar', 'musical instruments'],
  },
};

const SERVER_OVERPASS_MIRRORS = [
  'https://overpass.openstreetmap.fr/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://overpass-api.de/api/interpreter',
];

const AMENITY_PROXY_USER_AGENT = 'NexusCoreTourLogistics/1.0 (+https://nexus-core.app)';

function computeAmenityDistanceMiles(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 3959;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Number((R * c).toFixed(1));
}

function escapeOverpassString(input: string): string {
  return input.trim().replace(/[\\.*+?^${}()|[\]"]/g, (ch) => `\\${ch}`);
}

function formatServerOsmAddress(tags: Record<string, any> | undefined, lat: number, lon: number): string {
  if (!tags) return `${lat.toFixed(4)}, ${lon.toFixed(4)}`;
  const full = String(tags['addr:full'] || '').trim();
  if (full) return full;
  const streetLine = [tags['addr:housenumber'], tags['addr:street']].filter(Boolean).join(' ').trim();
  const city = tags['addr:city'] || tags['addr:town'] || tags['addr:village'] || '';
  const state = tags['addr:state'] || '';
  const postcode = tags['addr:postcode'] || '';
  const composed = [streetLine, city, state, postcode].filter(Boolean).join(', ');
  return composed || `${lat.toFixed(4)}, ${lon.toFixed(4)}`;
}

function sanitizeServerPhone(raw?: any): string | undefined {
  const clean = String(raw || '').trim();
  if (!clean) return undefined;
  return clean.replace(/\D/g, '').length >= 7 ? clean : undefined;
}

showsRouter.get('/api/amenities/geocode', scrapeLimiter, async (req, res) => {
  const q = String(req.query.q || '').trim().slice(0, 200);
  if (!q) {
    return res.status(400).json({ error: 'Location query is required.' });
  }

  try {
    const nomRes = await fetch(
      `https://nominatim.openstreetmap.org/search?format=jsonv2&q=${encodeURIComponent(q)}&limit=1`,
      {
        headers: { 'User-Agent': AMENITY_PROXY_USER_AGENT, Accept: 'application/json' },
        signal: AbortSignal.timeout(8000),
      }
    );
    if (nomRes.ok) {
      const nomData: any = await nomRes.json();
      if (Array.isArray(nomData) && nomData.length > 0) {
        const lat = parseFloat(nomData[0].lat);
        const lon = parseFloat(nomData[0].lon);
        if (Number.isFinite(lat) && Number.isFinite(lon)) {
          return res.json({ lat, lon, label: nomData[0].display_name || q, provider: 'nominatim' });
        }
      }
    }
  } catch {
    // Fall through to Photon
  }

  try {
    const pRes = await fetch(
      `https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&limit=1`,
      {
        headers: { 'User-Agent': AMENITY_PROXY_USER_AGENT, Accept: 'application/json' },
        signal: AbortSignal.timeout(8000),
      }
    );
    if (pRes.ok) {
      const pData: any = await pRes.json();
      const feat = pData?.features?.[0];
      if (feat?.geometry?.coordinates?.length >= 2) {
        const [lon, lat] = feat.geometry.coordinates;
        if (Number.isFinite(lat) && Number.isFinite(lon)) {
          const props = feat.properties || {};
          const label = [props.name, props.city, props.state].filter(Boolean).join(', ') || q;
          return res.json({ lat, lon, label, provider: 'photon' });
        }
      }
    }
  } catch {
    // Ignore
  }

  return res.status(404).json({ error: `Could not resolve coordinates for "${q}".` });
});

showsRouter.post('/api/amenities/search', scrapeLimiter, async (req, res) => {
  try {
    const body = req.body || {};
    const lat = Number(body.lat);
    const lon = Number(body.lon);
    const radiusMiles = Math.max(0.5, Math.min(60, Number(body.radiusMiles) || 10));
    const categoryId = typeof body.categoryId === 'string' && SERVER_AMENITY_OVERPASS_CLAUSES[body.categoryId]
      ? body.categoryId
      : null;
    const customQuery = typeof body.customQuery === 'string' ? body.customQuery.trim().slice(0, 120) : '';

    if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
      return res.status(400).json({ error: 'Valid origin coordinates are required.' });
    }

    const radiusMeters = Math.round(radiusMiles * 1609.34);
    const statements: string[] = [];
    if (customQuery && !categoryId) {
      const escaped = escapeOverpassString(customQuery);
      statements.push(`nwr(around:${radiusMeters},${lat},${lon})["name"~"${escaped}",i];`);
      statements.push(`nwr(around:${radiusMeters},${lat},${lon})["brand"~"${escaped}",i];`);
    } else {
      const clauses = SERVER_AMENITY_OVERPASS_CLAUSES[categoryId || 'food'];
      if (customQuery) {
        const escaped = escapeOverpassString(customQuery);
        clauses.forEach((clause) => {
          statements.push(`nwr(around:${radiusMeters},${lat},${lon})${clause}["name"~"${escaped}",i];`);
          statements.push(`nwr(around:${radiusMeters},${lat},${lon})${clause}["brand"~"${escaped}",i];`);
        });
      } else {
        clauses.forEach((clause) => {
          statements.push(`nwr(around:${radiusMeters},${lat},${lon})${clause};`);
        });
      }
    }

    const overpassQuery = `[out:json][timeout:18];(\n  ${statements.join('\n  ')}\n);\nout center 80;`;

    // 1. Try Overpass mirrors sequentially with proper User-Agent
    for (const endpoint of SERVER_OVERPASS_MIRRORS) {
      try {
        const upstream = await fetch(endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
            'User-Agent': AMENITY_PROXY_USER_AGENT,
            Accept: 'application/json',
          },
          body: `data=${encodeURIComponent(overpassQuery)}`,
          signal: AbortSignal.timeout(10000),
        });

        if (!upstream.ok) continue;
        const ct = upstream.headers.get('content-type') || '';
        if (ct && !ct.includes('json') && !ct.includes('text/plain')) continue;

        const payload: any = await upstream.json();
        if (!payload || payload.error || !Array.isArray(payload.elements)) continue;

        const seen = new Set<string>();
        const results: any[] = [];
        for (const el of payload.elements) {
          if (!el || typeof el !== 'object') continue;
          const pLat = Number(el.lat ?? el.center?.lat);
          const pLon = Number(el.lon ?? el.center?.lon);
          if (!Number.isFinite(pLat) || !Number.isFinite(pLon)) continue;

          const tags = el.tags || {};
          const rawName = String(tags.name || tags.brand || tags.operator || '').trim();
          if (!rawName) continue;

          const dist = computeAmenityDistanceMiles(lat, lon, pLat, pLon);
          if (dist > radiusMiles + 0.15) continue;

          const key = `${rawName.toLowerCase()}_${pLat.toFixed(3)}_${pLon.toFixed(3)}`;
          if (seen.has(key)) continue;
          seen.add(key);

          results.push({
            id: `${el.type || 'node'}_${el.id ?? `${pLat}_${pLon}`}`,
            name: rawName,
            lat: pLat,
            lon: pLon,
            distanceMiles: dist,
            distance: `${dist.toFixed(1)} MI`,
            address: formatServerOsmAddress(tags, pLat, pLon),
            phone: sanitizeServerPhone(tags.phone || tags['contact:phone'] || tags['contact:mobile']),
            openingHours: String(tags.opening_hours || '').trim() || undefined,
            categoryTag:
              String(tags.cuisine || tags.amenity || tags.shop || tags.tourism || '')
                .replace(/_/g, ' ')
                .trim() || undefined,
          });
        }

        results.sort((a, b) => a.distanceMiles - b.distanceMiles);
        return res.json({ results: results.slice(0, 40), endpointUsed: endpoint });
      } catch {
        // Try next mirror
      }
    }

    // 2. Fallback: Bounded Photon (bbox + osm_tag) & Nominatim (viewbox + bounded=1 + extratags=1)
    const latDelta = radiusMiles / 69.0;
    const lonDelta = radiusMiles / (69.0 * Math.max(0.2, Math.cos((lat * Math.PI) / 180)));
    const minLon = (lon - lonDelta).toFixed(5);
    const maxLon = (lon + lonDelta).toFixed(5);
    const minLat = (lat - latDelta).toFixed(5);
    const maxLat = (lat + latDelta).toFixed(5);

    const seen = new Set<string>();
    const fallbackResults: any[] = [];
    const pushPlace = (place: any) => {
      const dist = computeAmenityDistanceMiles(lat, lon, place.lat, place.lon);
      if (dist > radiusMiles + 0.25) return;
      const key = `${place.name.toLowerCase()}_${place.lat.toFixed(3)}_${place.lon.toFixed(3)}`;
      if (seen.has(key)) return;
      seen.add(key);
      fallbackResults.push({
        ...place,
        distanceMiles: dist,
        distance: `${dist.toFixed(1)} MI`,
      });
    };

    const meta = SERVER_AMENITY_OSM_TAGS[categoryId || 'food'];
    const searchTerms = customQuery ? [customQuery] : meta.fallbackTerms;
    const photonRequests: Promise<void>[] = [];

    if (customQuery) {
      photonRequests.push(
        fetch(
          `https://photon.komoot.io/api/?q=${encodeURIComponent(customQuery)}&lat=${lat}&lon=${lon}&bbox=${minLon},${minLat},${maxLon},${maxLat}&limit=25`,
          { headers: { 'User-Agent': AMENITY_PROXY_USER_AGENT }, signal: AbortSignal.timeout(7000) }
        )
          .then((r) => (r.ok ? r.json() : null))
          .then((data: any) => {
            (data?.features || []).forEach((f: any) => {
              const p = f?.properties || {};
              const coords = f?.geometry?.coordinates;
              if (!coords || coords.length < 2 || !p.name) return;
              const street = [p.housenumber, p.street].filter(Boolean).join(' ').trim();
              const addr = [street, p.city || p.district, p.state, p.postcode].filter(Boolean).join(', ');
              pushPlace({
                id: `photon_${p.osm_id || `${coords[1]}_${coords[0]}`}`,
                name: String(p.name).trim(),
                lat: Number(coords[1]),
                lon: Number(coords[0]),
                address: addr || `${Number(coords[1]).toFixed(4)}, ${Number(coords[0]).toFixed(4)}`,
                categoryTag: String(p.osm_value || p.osm_key || '').replace(/_/g, ' ').trim() || undefined,
              });
            });
          })
          .catch(() => {})
      );
    } else {
      for (const osmTag of meta.osmTags.slice(0, 2)) {
        const tagKeyword = osmTag.split(':')[1]?.replace(/_/g, ' ') || searchTerms[0];
        photonRequests.push(
          fetch(
            `https://photon.komoot.io/api/?q=${encodeURIComponent(tagKeyword)}&lat=${lat}&lon=${lon}&bbox=${minLon},${minLat},${maxLon},${maxLat}&osm_tag=${encodeURIComponent(osmTag)}&limit=20`,
            { headers: { 'User-Agent': AMENITY_PROXY_USER_AGENT }, signal: AbortSignal.timeout(7000) }
          )
            .then((r) => (r.ok ? r.json() : null))
            .then((data: any) => {
              (data?.features || []).forEach((f: any) => {
                const p = f?.properties || {};
                const coords = f?.geometry?.coordinates;
                if (!coords || coords.length < 2 || !p.name) return;
                const street = [p.housenumber, p.street].filter(Boolean).join(' ').trim();
                const addr = [street, p.city || p.district, p.state, p.postcode].filter(Boolean).join(', ');
                pushPlace({
                  id: `photon_${p.osm_id || `${coords[1]}_${coords[0]}`}`,
                  name: String(p.name).trim(),
                  lat: Number(coords[1]),
                  lon: Number(coords[0]),
                  address: addr || `${Number(coords[1]).toFixed(4)}, ${Number(coords[0]).toFixed(4)}`,
                  categoryTag: String(p.osm_value || '').replace(/_/g, ' ').trim() || undefined,
                });
              });
            })
            .catch(() => {})
        );
      }
    }

    // Also run bounded Nominatim viewbox query for extra phone/hours & POI coverage
    const nomTerm = customQuery || searchTerms[0];
    photonRequests.push(
      fetch(
        `https://nominatim.openstreetmap.org/search?format=jsonv2&q=${encodeURIComponent(nomTerm)}&viewbox=${minLon},${maxLat},${maxLon},${minLat}&bounded=1&extratags=1&addressdetails=1&limit=25`,
        {
          headers: { 'User-Agent': AMENITY_PROXY_USER_AGENT, Accept: 'application/json' },
          signal: AbortSignal.timeout(7000),
        }
      )
        .then((r) => (r.ok ? r.json() : null))
        .then((items: any) => {
          if (!Array.isArray(items)) return;
          items.forEach((item: any) => {
            const pLat = parseFloat(item.lat);
            const pLon = parseFloat(item.lon);
            const rawName = String(item.name || '').trim();
            if (!Number.isFinite(pLat) || !Number.isFinite(pLon) || !rawName) return;
            const addrObj = item.address || {};
            const street = [addrObj.house_number, addrObj.road].filter(Boolean).join(' ').trim();
            const city = addrObj.city || addrObj.town || addrObj.village || '';
            const state = addrObj.state || '';
            const composed = [street, city, state, addrObj.postcode].filter(Boolean).join(', ');
            const extra = item.extratags || {};
            pushPlace({
              id: `nom_${item.place_id || `${pLat}_${pLon}`}`,
              name: rawName,
              lat: pLat,
              lon: pLon,
              address: composed || item.display_name || `${pLat.toFixed(4)}, ${pLon.toFixed(4)}`,
              phone: sanitizeServerPhone(extra.phone || extra['contact:phone']),
              openingHours: String(extra.opening_hours || '').trim() || undefined,
              categoryTag: String(extra.cuisine || item.type || '').replace(/_/g, ' ').trim() || undefined,
            });
          });
        })
        .catch(() => {})
    );

    await Promise.all(photonRequests);
    fallbackResults.sort((a, b) => a.distanceMiles - b.distanceMiles);

    return res.json({
      results: fallbackResults.slice(0, 40),
      endpointUsed: 'osm-bounded-fallback',
    });
  } catch (err: any) {
    console.error('[AMENITIES SEARCH PROXY ERROR]', err);
    return res.status(500).json({ error: err?.message || 'Amenities radar search failed.' });
  }
});



