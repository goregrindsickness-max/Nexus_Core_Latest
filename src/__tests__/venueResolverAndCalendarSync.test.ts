import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import express from 'express';
import request from 'supertest';
import dns from 'dns';

// In-memory Supabase mock tables
const db: {
  venues: Record<string, any>[];
  shows: Record<string, any>[];
  bands: Record<string, any>[];
} = {
  venues: [],
  shows: [],
  bands: [],
};

const mockGenerateContent = vi.fn();

function makeSupabaseMock() {
  const from = (table: 'venues' | 'shows' | 'bands') => {
    const getRows = () => db[table] || [];

    const createSelectChain = () => {
      let filters: Array<(r: any) => boolean> = [];
      let limitVal: number | null = null;

      const exec = () => {
        let rows = getRows().filter((r) => filters.every((fn) => fn(r)));
        if (limitVal !== null) rows = rows.slice(0, limitVal);
        return rows;
      };

      const chain: any = {
        eq(col: string, val: any) {
          filters.push((r) => String(r[col] ?? '') === String(val ?? ''));
          return chain;
        },
        ilike(col: string, val: string) {
          const target = String(val || '').toLowerCase();
          filters.push((r) => String(r[col] ?? '').toLowerCase() === target);
          return chain;
        },
        in(col: string, vals: any[]) {
          const set = new Set(vals.map((v) => String(v)));
          filters.push((r) => set.has(String(r[col] ?? '')));
          return chain;
        },
        gte(col: string, val: number) {
          filters.push((r) => typeof r[col] === 'number' && r[col] >= val);
          return chain;
        },
        lte(col: string, val: number) {
          filters.push((r) => typeof r[col] === 'number' && r[col] <= val);
          return chain;
        },
        order() {
          return chain;
        },
        limit(n: number) {
          limitVal = n;
          return chain;
        },
        maybeSingle: async () => {
          const rows = exec();
          return { data: rows[0] || null, error: null };
        },
        single: async () => {
          const rows = exec();
          return { data: rows[0] || null, error: rows[0] ? null : { message: 'Not found' } };
        },
        then(resolve: any, reject: any) {
          return Promise.resolve({ data: exec(), error: null }).then(resolve, reject);
        },
      };
      return chain;
    };

    return {
      select: () => createSelectChain(),
      insert(payload: any) {
        const items = Array.isArray(payload) ? payload : [payload];
        const inserted = items.map((item) => ({ ...item }));
        db[table].push(...inserted);
        return {
          select: () => ({
            single: async () => ({ data: inserted[0] || null, error: null }),
            then: (resolve: any, reject: any) =>
              Promise.resolve({ data: inserted, error: null }).then(resolve, reject),
          }),
          then: (resolve: any, reject: any) =>
            Promise.resolve({ data: inserted, error: null }).then(resolve, reject),
        };
      },
      upsert(payload: any, opts?: { onConflict?: string }) {
        const items = Array.isArray(payload) ? payload : [payload];
        const conflictKey = opts?.onConflict || 'id';
        const results: any[] = [];

        for (const item of items) {
          const keyVal = item[conflictKey];
          const idx =
            keyVal !== undefined && keyVal !== null
              ? db[table].findIndex((r) => r[conflictKey] === keyVal)
              : -1;
          if (idx >= 0) {
            db[table][idx] = { ...db[table][idx], ...item };
            results.push(db[table][idx]);
          } else {
            const row = { ...item };
            db[table].push(row);
            results.push(row);
          }
        }

        return {
          select: () => ({
            single: async () => ({ data: results[0] || null, error: null }),
            then: (resolve: any, reject: any) =>
              Promise.resolve({ data: results, error: null }).then(resolve, reject),
          }),
          then: (resolve: any, reject: any) =>
            Promise.resolve({ data: results, error: null }).then(resolve, reject),
        };
      },
      update(patch: Record<string, any>) {
        return {
          eq(col: string, val: any) {
            const matched: any[] = [];
            for (let i = 0; i < db[table].length; i++) {
              if (String(db[table][i][col] ?? '') === String(val ?? '')) {
                db[table][i] = { ...db[table][i], ...patch };
                matched.push(db[table][i]);
              }
            }
            return Promise.resolve({ data: matched, error: null });
          },
        };
      },
    };
  };

  return { from };
}

const mockSupabase = makeSupabaseMock();

vi.mock('../../server/lib/supabaseAdmin', () => ({
  getSupabaseService: () => mockSupabase,
  getUserOwnedEntityIds: async (_sb: any, user: any) => {
    const owned = new Set<string>([user.id]);
    if (user.id === 'owner-user-1') owned.add('band-owned-1');
    return owned;
  },
  assertBandOrEntityOwner: async (_sb: any, user: any, entityId: string) =>
    Boolean(user.isAdmin || (user.id === 'owner-user-1' && entityId === 'band-owned-1')),
  hasAnyOwnershipMatch: (user: any, ownedIds: Set<string>, candidates: any[]) => {
    if (user?.isAdmin) return true;
    return candidates.some((c) => c && (c === user.id || ownedIds.has(String(c))));
  },
}));

vi.mock('../../server/lib/clients', () => ({
  getGemini: async () => ({
    models: {
      generateContent: mockGenerateContent,
    },
  }),
  dataDir: '/tmp/nexus-venue-calendar-test-data',
  enrichVenueWithBlackBook: vi.fn(async () => {}),
  readShowRsvps: () => [],
  writeShowRsvps: () => {},
  syncRsvpToSupabase: async () => {},
  loadPushSubscriptionsAsync: async () => [],
  writePushSubscriptions: () => {},
}));

vi.mock('../../server/middleware/auth', () => ({
  requireAuth: (req: any, res: any, next: any) => {
    const role = req.headers['x-test-role'];
    if (!role) return res.status(401).json({ error: 'Authentication required' });
    if (role === 'admin') {
      req.authUser = { id: 'admin-1', email: 'admin@nexus.test', isAdmin: true };
    } else if (role === 'owner') {
      req.authUser = { id: 'owner-user-1', email: 'owner@nexus.test', isAdmin: false };
    } else {
      req.authUser = { id: 'other-user-2', email: 'other@nexus.test', isAdmin: false };
    }
    return next();
  },
  requireAdmin: (req: any, res: any, next: any) => {
    if (req.headers['x-test-role'] !== 'admin') {
      return res.status(403).json({ error: 'Admin required' });
    }
    req.authUser = { id: 'admin-1', email: 'admin@nexus.test', isAdmin: true };
    return next();
  },
  optionalAuth: (_req: any, _res: any, next: any) => next(),
}));

import {
  normalizeVenueName,
  haversineMeters,
  resolveOrCreateBlackBookVenue,
} from '../../server/lib/venueResolver';
import {
  stripHtmlToCappedText,
  MAX_GEMINI_FALLBACK_TEXT_CHARS,
} from '../../server/lib/venueCalendarIngestor';
import { showsRouter } from '../../server/routes/shows';

function createTestApp() {
  const app = express();
  app.use(express.json());
  app.use(showsRouter);
  return app;
}

describe('Black Book Venue Auto-Match / Auto-Create Resolver', () => {
  beforeEach(() => {
    db.venues = [
      {
        id: 'venue-nile-1',
        name: 'The Nile Theater',
        city: 'Mesa',
        state_province: 'AZ',
        address: '105 W Main St',
        lat: 33.4152,
        lng: -111.8315,
        status: 'claimed',
        created_by: 'owner-user-1',
        calendar_source_url: null,
      },
      {
        id: 'venue-vitus-2',
        name: 'Saint Vitus Bar',
        city: 'Brooklyn',
        state_province: 'NY',
        address: '1120 Manhattan Ave',
        lat: 40.7367,
        lng: -73.9554,
        status: 'claimed',
        created_by: 'owner-user-1',
        calendar_source_url: null,
      },
    ];
    db.shows = [];
    db.bands = [
      { id: 'band-1', name: 'Sanguisugabogg', genre: 'Brutal Death Metal' },
      { id: 'band-2', name: '200 Stab Wounds', genre: 'Death Metal' },
      { id: 'band-3', name: 'Frozen Soul', genre: 'Death Metal' },
    ];
    mockGenerateContent.mockReset();
  });

  it('normalizes venue names by stripping leading "the ", punctuation, and common suffixes', () => {
    expect(normalizeVenueName('The Nile Theater')).toBe('nile');
    expect(normalizeVenueName('Nile Theatre!')).toBe('nile');
    expect(normalizeVenueName('Saint Vitus Bar')).toBe('saint vitus');
    expect(normalizeVenueName('The Masquerade - Live Hall')).toBe('masquerade');
    expect(normalizeVenueName('The Underground Club Room')).toBe('underground');
    expect(normalizeVenueName('The Club')).toBe('club');
  });

  it('matches existing Black Book venue by normalized name + city + state', async () => {
    const res = await resolveOrCreateBlackBookVenue(mockSupabase, {
      venueName: 'Nile Theatre',
      city: 'mesa',
      state: 'az',
      createdByUserId: 'owner-user-1',
    });

    expect(res.matched).toBe(true);
    expect(res.created).toBe(false);
    expect(res.matchReason).toBe('normalized_name');
    expect(res.venueId).toBe('venue-nile-1');
    expect(db.venues.length).toBe(2);
  });

  it('matches existing Black Book venue within 150m coordinates even when name differs', async () => {
    // ~45 meters away from Saint Vitus Bar (40.7367, -73.9554)
    expect(haversineMeters(40.7367, -73.9554, 40.7371, -73.9554)).toBeLessThan(150);

    const res = await resolveOrCreateBlackBookVenue(mockSupabase, {
      venueName: 'Greenpoint Metal Dungeon',
      city: 'Brooklyn',
      state: 'NY',
      lat: 40.7371,
      lng: -73.9554,
      createdByUserId: 'owner-user-1',
    });

    expect(res.matched).toBe(true);
    expect(res.created).toBe(false);
    expect(res.matchReason).toBe('coordinates');
    expect(res.venueId).toBe('venue-vitus-2');
    expect(db.venues.length).toBe(2);
  });

  it('auto-creates an unclaimed Black Book venue with source=auto_show_entry when no match exists', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const res = await resolveOrCreateBlackBookVenue(mockSupabase, {
      venueName: 'The Crypt Basement',
      city: 'Denver',
      state: 'CO',
      address: '666 Colfax Ave',
      createdByUserId: 'owner-user-1',
    });

    expect(res.matched).toBe(false);
    expect(res.created).toBe(true);
    expect(res.matchReason).toBe('auto_created');
    expect(res.venueId).toBeTruthy();
    expect(res.venue?.status).toBe('unclaimed');
    expect(res.venue?.source).toBe('auto_show_entry');
    expect(res.venue?.created_by).toBe('owner-user-1');
    expect(db.venues.length).toBe(3);
    // Must never download or upload external images during auto-creation
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });

  it('POST /api/shows binds matched or auto-created venue_id to the created show', async () => {
    const app = createTestApp();

    // Matched existing venue
    const matchedRes = await request(app)
      .post('/api/shows')
      .set('x-test-role', 'owner')
      .send({
        name: 'Sanguisugabogg Live',
        date: '2026-12-20',
        venueName: 'Nile Theatre',
        city: 'Mesa',
        state: 'AZ',
        band_id: 'band-owned-1',
      });

    expect(matchedRes.status).toBe(200);
    expect(matchedRes.body.venueId).toBe('venue-nile-1');
    expect(matchedRes.body.show.venue_id).toBe('venue-nile-1');

    // Auto-created new unclaimed venue
    const autoRes = await request(app)
      .post('/api/shows')
      .set('x-test-role', 'owner')
      .send({
        name: 'Underground Slaughter Fest',
        date: '2026-12-21',
        venueName: 'Subterranean Vault',
        city: 'Chicago',
        state: 'IL',
      });

    expect(autoRes.status).toBe(200);
    expect(autoRes.body.venueResolution.created).toBe(true);
    expect(autoRes.body.show.venue_id).toBe(autoRes.body.venueId);
    const createdVenue = db.venues.find((v) => v.id === autoRes.body.venueId);
    expect(createdVenue?.status).toBe('unclaimed');
    expect(createdVenue?.source).toBe('auto_show_entry');
  });
});

describe('4-Tier Venue Calendar Sync Endpoint (POST /api/venues/:id/sync-calendar)', () => {
  let dnsSpy: any;
  let fetchSpy: any;

  beforeEach(() => {
    db.venues = [
      {
        id: 'venue-nile-1',
        name: 'The Nile Theater',
        city: 'Mesa',
        state_province: 'AZ',
        address: '105 W Main St',
        status: 'claimed',
        created_by: 'owner-user-1',
        calendar_source_url: null,
      },
    ];
    db.shows = [];
    db.bands = [
      { id: 'band-1', name: 'Sanguisugabogg', genre: 'Brutal Death Metal' },
      { id: 'band-2', name: 'Frozen Soul', genre: 'Death Metal' },
    ];
    mockGenerateContent.mockReset();

    dnsSpy = vi
      .spyOn(dns.promises, 'lookup')
      .mockResolvedValue([{ address: '93.184.216.34', family: 4 }] as any);
  });

  afterEach(() => {
    if (dnsSpy) dnsSpy.mockRestore();
    if (fetchSpy) fetchSpy.mockRestore();
  });

  it('rejects unauthenticated (401) and non-owner/non-admin callers (403)', async () => {
    const app = createTestApp();

    const unauth = await request(app)
      .post('/api/venues/venue-nile-1/sync-calendar')
      .send({ sourceUrl: 'https://theniletheater.com/events.ics' });
    expect(unauth.status).toBe(401);

    const forbidden = await request(app)
      .post('/api/venues/venue-nile-1/sync-calendar')
      .set('x-test-role', 'other')
      .send({ sourceUrl: 'https://theniletheater.com/events.ics' });
    expect(forbidden.status).toBe(403);
  });

  it('blocks SSRF attempts targeting localhost, metadata IPs, and non-http protocols', async () => {
    const app = createTestApp();

    for (const badUrl of [
      'http://127.0.0.1:3000/secret',
      'http://169.254.169.254/latest/meta-data/',
      'http://localhost/admin',
      'file:///etc/passwd',
      'http://10.0.0.5/calendar.ics',
    ]) {
      const res = await request(app)
        .post('/api/venues/venue-nile-1/sync-calendar')
        .set('x-test-role', 'admin')
        .send({ sourceUrl: badUrl });
      expect(res.status).toBe(400);
    }
  });

  it('Tier 1 (iCal/ICS): parses VEVENTs, tags heavy vs general, persists calendar_source_url, and is idempotent on re-run', async () => {
    const icsBody = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'BEGIN:VEVENT',
      'SUMMARY:Sanguisugabogg w/ Frozen Soul',
      'DTSTART:20261218T190000Z',
      'DESCRIPTION:Brutal Death Metal night at The Nile',
      'URL:https://tickets.example.com/bogg',
      'END:VEVENT',
      'BEGIN:VEVENT',
      'SUMMARY:Indie Acoustic Open Mic Night',
      'DTSTART:20261219T200000Z',
      'DESCRIPTION:Chill acoustic sets and trivia',
      'URL:https://tickets.example.com/acoustic',
      'END:VEVENT',
      'END:VCALENDAR',
    ].join('\r\n');

    fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(
      async () =>
        new Response(icsBody, {
          status: 200,
          headers: { 'content-type': 'text/calendar; charset=utf-8' },
        })
    );

    const app = createTestApp();
    const res1 = await request(app)
      .post('/api/venues/venue-nile-1/sync-calendar')
      .set('x-test-role', 'owner')
      .send({ sourceUrl: 'https://theniletheater.com/events.ics' });

    expect(res1.status).toBe(200);
    expect(res1.body.tierUsed).toBe('tier1_ics');
    expect(res1.body.syncedCount).toBe(2);
    expect(res1.body.extremeMetalCount).toBe(1);
    expect(res1.body.generalCount).toBe(1);
    expect(db.venues[0].calendar_source_url).toBe('https://theniletheater.com/events.ics');
    expect(db.shows.length).toBe(2);

    const metalShow = db.shows.find((s) => s.name.includes('Sanguisugabogg'));
    const generalShow = db.shows.find((s) => s.name.includes('Indie Acoustic'));
    expect(metalShow?.genre_bucket).toBe('extreme_metal');
    expect(generalShow?.genre_bucket).toBe('general');

    // Re-running sync with persisted calendar_source_url must NOT duplicate rows
    const res2 = await request(app)
      .post('/api/venues/venue-nile-1/sync-calendar')
      .set('x-test-role', 'owner')
      .send({});

    expect(res2.status).toBe(200);
    expect(db.shows.length).toBe(2);
  });

  it('Tier 2 (Schema.org JSON-LD): extracts MusicEvent blocks from venue HTML', async () => {
    const html = `
      <html><head>
        <script type="application/ld+json">
        {
          "@context": "https://schema.org",
          "@graph": [
            {
              "@type": "MusicEvent",
              "name": "Frozen Soul Winter Slaughter",
              "startDate": "2026-12-22T19:30:00-07:00",
              "performer": [
                { "@type": "MusicGroup", "name": "Frozen Soul" },
                { "@type": "MusicGroup", "name": "Gatecreeper" }
              ],
              "offers": { "@type": "Offer", "url": "https://tickets.example.com/frozen" }
            }
          ]
        }
        </script>
      </head><body><h1>Upcoming Shows</h1></body></html>
    `;

    fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(html, {
        status: 200,
        headers: { 'content-type': 'text/html' },
      })
    );

    const app = createTestApp();
    const res = await request(app)
      .post('/api/venues/venue-nile-1/sync-calendar')
      .set('x-test-role', 'admin')
      .send({ sourceUrl: 'https://theniletheater.com/calendar' });

    expect(res.status).toBe(200);
    expect(res.body.tierUsed).toBe('tier2_jsonld');
    expect(res.body.syncedCount).toBe(1);
    expect(res.body.extremeMetalCount).toBe(1);
    expect(res.body.events[0].headliner).toBe('Frozen Soul');
    expect(res.body.events[0].supportActs).toEqual(['Gatecreeper']);
  });

  it('Tier 3 (Songkick / Bandsintown / Dice): extracts embedded MusicEvent JSON-LD', async () => {
    const html = `
      <html><head>
        <script type="application/ld+json">
        [{
          "@type": "MusicEvent",
          "name": "Sanguisugabogg at The Nile",
          "startDate": "2026-12-28T20:00:00",
          "performer": [{ "name": "Sanguisugabogg" }],
          "offers": [{ "url": "https://dice.fm/event/bogg-nile" }]
        }]
        </script>
      </head><body>Dice Venue Page</body></html>
    `;

    fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(html, {
        status: 200,
        headers: { 'content-type': 'text/html' },
      })
    );

    const app = createTestApp();
    const res = await request(app)
      .post('/api/venues/venue-nile-1/sync-calendar')
      .set('x-test-role', 'admin')
      .send({ sourceUrl: 'https://dice.fm/venue/the-nile-theater-mesa' });

    expect(res.status).toBe(200);
    expect(res.body.tierUsed).toBe('tier3_aggregator_jsonld');
    expect(res.body.aggregatorPlatform).toBe('dice');
    expect(res.body.syncedCount).toBe(1);
    expect(res.body.extremeMetalCount).toBe(1);
  });

  it('Tier 4 (Gemini Fallback): strips HTML, caps text to 15,000 chars, and parses structured JSON events', async () => {
    const oversizedHtml = `<html><head><script>console.log("ignore")</script></head><body><h1>Calendar</h1><p>Dec 30 2026 - Dying Fetus Death Metal Night - Doors 7pm</p><p>${'x'.repeat(25000)}</p></body></html>`;

    expect(stripHtmlToCappedText(oversizedHtml).length).toBeLessThanOrEqual(
      MAX_GEMINI_FALLBACK_TEXT_CHARS
    );

    fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(oversizedHtml, {
        status: 200,
        headers: { 'content-type': 'text/html' },
      })
    );

    mockGenerateContent.mockResolvedValueOnce({
      text: JSON.stringify({
        events: [
          {
            title: 'Dying Fetus Death Metal Night',
            date: '2026-12-30',
            doorsTime: '19:00',
            headliner: 'Dying Fetus',
            supportActs: ['Full of Hell'],
            ticketUrl: 'https://theniletheater.com/tickets/df',
          },
        ],
      }),
    });

    const app = createTestApp();
    const res = await request(app)
      .post('/api/venues/venue-nile-1/sync-calendar')
      .set('x-test-role', 'admin')
      .send({ sourceUrl: 'https://theniletheater.com/raw-html-shows' });

    expect(res.status).toBe(200);
    expect(res.body.tierUsed).toBe('tier4_gemini_fallback');
    expect(res.body.syncedCount).toBe(1);
    expect(res.body.extremeMetalCount).toBe(1);
    expect(mockGenerateContent).toHaveBeenCalledTimes(1);
    const callArg = mockGenerateContent.mock.calls[0][0];
    expect(callArg.model).toBe('gemini-4-hydrogen');
    expect(callArg.contents.length).toBeLessThanOrEqual(MAX_GEMINI_FALLBACK_TEXT_CHARS + 500);
  });
});
