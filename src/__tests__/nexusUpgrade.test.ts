import { describe, it, expect, vi } from 'vitest';

vi.hoisted(() => {
  if (typeof globalThis.window !== 'undefined') {
    const win = globalThis.window as any;
    if (typeof win.atob !== 'function' && typeof globalThis.atob === 'function') {
      win.atob = globalThis.atob.bind(globalThis);
    }
    if (typeof win.btoa !== 'function' && typeof globalThis.btoa === 'function') {
      win.btoa = globalThis.btoa.bind(globalThis);
    }
  }
});

import {
  buildShowRadarItems,
  filterShowsByPipelineStage,
  getMissingAdvanceCheckpoints,
  getPipelineCounts,
} from '../components/portals/Band/showsPipelineUtils';
import { buildShowFromAcceptedOffer } from '../hooks/usePromoterOffers';
import { autoBuildConstrainedRoute, validateTourLeg } from '../lib/tourRoutingEngine';
import { parseItineraryText } from '../lib/itineraryImporter';
import { buildEpkDocument, hasStructuredTechRider } from '../utils/epkPdfGenerator';
import { Offer, Show } from '../types';

describe('Nexus Core 4-Feature Upgrade', () => {
  describe('1. 5-Stage Booking Pipeline & 10-Day Show Radar', () => {
    const today = '2026-10-10';

    const sampleShows: Show[] = [
      {
        id: 'show-today',
        created_at: '2026-10-01T00:00:00Z',
        name: 'Cobra Lounge',
        venue_name: 'Cobra Lounge',
        city: 'Chicago',
        state_province: 'IL',
        date: '2026-10-10',
        show_date: '2026-10-10',
        status: 'Active',
        doors_time: '7:00 PM',
        set_time: '10:00 PM',
        shore_power: true,
        tables_provided: true,
        wifi_network: 'CobraGuest',
      },
      {
        id: 'show-soon-incomplete',
        created_at: '2026-10-01T00:00:00Z',
        name: 'The Sanctuary',
        venue_name: 'The Sanctuary',
        city: 'Detroit',
        state_province: 'MI',
        date: '2026-10-15',
        show_date: '2026-10-15',
        status: 'Active',
        doors_time: '',
        set_time: '',
        shore_power: false,
        tables_provided: false,
        wifi_network: '',
      },
      {
        id: 'show-later',
        created_at: '2026-10-01T00:00:00Z',
        name: 'Far Future Club',
        venue_name: 'Far Future Club',
        city: 'Austin',
        state_province: 'TX',
        date: '2026-11-20',
        show_date: '2026-11-20',
        status: 'Active',
      },
      {
        id: 'show-settled',
        created_at: '2026-09-01T00:00:00Z',
        name: 'Past Venue',
        venue_name: 'Past Venue',
        city: 'Milwaukee',
        state_province: 'WI',
        date: '2026-09-12',
        show_date: '2026-09-12',
        status: 'Completed',
        is_settled: true,
      },
    ];

    const sampleOffers: Offer[] = [
      {
        id: 'offer-pending',
        promoter_id: 'p1',
        promoter_name: 'Alex Buyer',
        promoter_email: 'alex@venue.com',
        band_id: 'b1',
        band_name: 'Necro Test',
        venue_name: 'Ace of Cups',
        city: 'Columbus',
        state_province: 'OH',
        date: '2026-10-18',
        guarantee_amount: 850,
        status: 'pending',
        created_at: '2026-10-02T00:00:00Z',
      },
      {
        id: 'offer-counter',
        promoter_id: 'p2',
        promoter_name: 'Sam Talent',
        promoter_email: 'sam@club.com',
        band_id: 'b1',
        band_name: 'Necro Test',
        venue_name: 'Reggies Rock Club',
        city: 'Chicago',
        state_province: 'IL',
        date: '2026-10-25',
        guarantee_amount: 1200,
        status: 'renegotiating',
        renegotiation_notes: 'Counter at $1,200 + 80/20 door split',
        created_at: '2026-10-03T00:00:00Z',
      },
    ];

    it('surfaces confirmed shows within 10 days + active offers and detects missing advancing checkpoints', () => {
      const radar = buildShowRadarItems(
        sampleShows,
        sampleOffers,
        { 'show-today': 3, 'show-soon-incomplete': 0 },
        today
      );

      // Should include show-today (T-0), show-soon-incomplete (T-5), plus pending & renegotiating offers; NOT show-later or show-settled
      expect(radar.map((r) => r.id)).toEqual([
        'show-today',
        'show-soon-incomplete',
        'offer-pending',
        'offer-counter',
      ]);

      const completeShow = radar.find((r) => r.id === 'show-today')!;
      expect(completeShow.statusLabel).toBe('SHOW DAY');
      expect(completeShow.missingCheckpoints).toHaveLength(0);

      const incompleteShow = radar.find((r) => r.id === 'show-soon-incomplete')!;
      expect(incompleteShow.statusLabel).toBe('T-5D');
      expect(incompleteShow.missingCheckpoints.map((m) => m.key)).toEqual([
        'doors_time',
        'set_time',
        'itineraries',
        'shore_power',
        'tables_provided',
        'wifi_network',
      ]);

      expect(getMissingAdvanceCheckpoints(sampleShows[0], 2)).toHaveLength(0);
    });

    it('computes accurate 5-stage pipeline counts and stage filtering', () => {
      const counts = getPipelineCounts(sampleShows, sampleOffers, today);
      expect(counts).toEqual({
        offers: 1,
        counter: 1,
        confirmed: 2, // show-soon-incomplete + show-later
        show_day: 1, // show-today
        settled: 1, // show-settled
      });

      expect(filterShowsByPipelineStage('confirmed', sampleShows, today).map((s) => s.id)).toEqual([
        'show-soon-incomplete',
        'show-later',
      ]);
      expect(filterShowsByPipelineStage('show_day', sampleShows, today).map((s) => s.id)).toEqual([
        'show-today',
      ]);
      expect(filterShowsByPipelineStage('settled', sampleShows, today).map((s) => s.id)).toEqual([
        'show-settled',
      ]);
    });

    it('creates a pre-populated Show row when an offer is accepted', () => {
      const acceptedOffer: Offer = {
        ...sampleOffers[0],
        promoter_phone: '614-555-0199',
        country: 'USA',
        status: 'accepted',
      };
      const show = buildShowFromAcceptedOffer(acceptedOffer);
      expect(show.source_offer_id).toBe(acceptedOffer.id);
      expect(show.venue_name).toBe('Ace of Cups');
      expect(show.city).toBe('Columbus');
      expect(show.state_province).toBe('OH');
      expect(show.show_date).toBe('2026-10-18');
      expect(show.guarantee_amount).toBe(850);
      expect(show.promoter_contact).toContain('Alex Buyer');
      expect(show.promoter_contact).toContain('alex@venue.com');
      expect(show.status).toBe('Active');
    });
  });

  describe('2. Constraint-Based Tour Package Router & Leg Guardrails', () => {
    it('classifies leg distances into optimal, caution (310-400), warning (400-500), and violation (500+)', () => {
      expect(validateTourLeg(275, 250, 310, 400).tier).toBe('optimal');
      expect(validateTourLeg(140, 250, 310, 400).tier).toBe('under_min');

      const caution = validateTourLeg(355, 250, 310, 400);
      expect(caution.tier).toBe('caution');
      expect(caution.badgeLabel).toContain('Long drive leg');

      const warning = validateTourLeg(450, 250, 310, 400);
      expect(warning.tier).toBe('warning');
      expect(warning.badgeLabel).toContain('Rest day recommended');

      const violation = validateTourLeg(560, 250, 310, 400);
      expect(violation.tier).toBe('violation');
      expect(violation.badgeLabel).toContain('Exceeds 500 mi ceiling');
    });

    it('builds circle and one-way constrained routes honoring pinned must-visit cities', () => {
      const circleStops = autoBuildConstrainedRoute({
        tourShape: 'circle',
        startCity: 'Chicago, IL',
        flyOutCity: 'Austin, TX',
        startDate: '2026-11-01',
        endDate: '2026-11-06',
        idealMinMiles: 250,
        idealMaxMiles: 310,
        ceilingMiles: 400,
        offDayPolicy: 'no_off_days',
        mustVisitCities: [
          { id: 'pin-1', city: 'Columbus', state: 'OH', date: '2026-11-03', venueName: 'Ace of Cups' },
        ],
      });

      expect(circleStops.length).toBeGreaterThanOrEqual(4);
      expect(circleStops[0].city).toBe('Chicago');
      expect(circleStops[circleStops.length - 1].city).toBe('Chicago');
      const pinnedStop = circleStops.find((s) => s.date === '2026-11-03');
      expect(pinnedStop?.city).toBe('Columbus');
      expect(pinnedStop?.venueName).toBe('Ace of Cups');

      const oneWayStops = autoBuildConstrainedRoute({
        tourShape: 'one_way',
        startCity: 'Chicago, IL',
        flyOutCity: 'Nashville, TN',
        startDate: '2026-11-01',
        endDate: '2026-11-05',
        idealMinMiles: 250,
        idealMaxMiles: 310,
        ceilingMiles: 400,
        offDayPolicy: 'max_1_per_week',
        mustVisitCities: [],
      });

      expect(oneWayStops[0].city).toBe('Chicago');
      expect(oneWayStops[oneWayStops.length - 1].city).toBe('Nashville');
    });
  });

  describe('3. Smart Itinerary & Text Importer', () => {
    it('parses multi-format pasted routing sheets into normalized draft stops', () => {
      const rawText = [
        '2026-10-14 - Chicago, IL - Cobra Lounge',
        '10/15/2026 | Detroit, MI @ The Sanctuary',
        'Fri Oct 16, 2026 Cleveland, OH - Now Thats Class',
      ].join('\n');

      const stops = parseItineraryText(rawText, 2026);
      expect(stops).toHaveLength(3);

      expect(stops[0]).toMatchObject({
        date: '2026-10-14',
        city: 'Chicago',
        state_province: 'IL',
        venue_name: 'Cobra Lounge',
      });
      expect(stops[1]).toMatchObject({
        date: '2026-10-15',
        city: 'Detroit',
        state_province: 'MI',
        venue_name: 'The Sanctuary',
      });
      expect(stops[2]).toMatchObject({
        date: '2026-10-16',
        city: 'Cleveland',
        state_province: 'OH',
        venue_name: 'Now Thats Class',
      });
    });
  });

  describe('4. Dynamic 1-Click EPK PDF & Structured Tech Rider Generator', () => {
    it('detects structured tech rider data and outputs a valid multi-section PDF buffer', async () => {
      const rider = {
        stagePlotNotes: 'Center drum riser, dual 4x12 cabs stage L/R.',
        inputList: [
          { channel: 'CH 01', instrument: 'Kick Drum', micOrDi: 'Beta 52A', standOrNotes: 'Short Boom' },
          { channel: 'CH 02', instrument: 'Lead Vocal', micOrDi: 'SM58', standOrNotes: 'Straight Stand' },
        ],
        backlineRequirements: 'Shared 4x12 16-ohm cabs',
        merchTableNeeds: '1x 8ft table with 15A drop',
        hospitalityLodgingSpecs: 'Hot meal or $20 buyout + towels',
      };

      expect(hasStructuredTechRider(rider)).toBe(true);

      const { doc, filename } = await buildEpkDocument({
        band: {
          band_name: 'Birdflesh',
          city: 'Växjö',
          country: 'Sweden',
          founded_year: '1992',
          micro_genres: ['GRINDCORE', 'DEATHGRIND'],
          bio: 'Cult Swedish grindcore maniacs.',
          booking_email: 'booking@birdflesh.se',
          tech_rider_json: rider,
          is_verified: true,
        },
        releases: [
          { title: 'All the Miseries', type: 'Album', release_date: '2019-06-01', label: 'Everlasting Spew' },
        ],
        shows: [
          {
            id: 's1',
            created_at: '2026-01-01',
            name: 'Obscene Extreme',
            venue_name: 'Battlefield',
            city: 'Trutnov',
            country: 'Czech Republic',
            date: '2025-07-10',
            status: 'Completed',
            is_settled: true,
          },
        ],
      });

      expect(filename).toBe('birdflesh-epk-nexus-core.pdf');
      const arrayBuf = doc.output('arraybuffer');
      expect(arrayBuf.byteLength).toBeGreaterThan(1500);
      const header = new TextDecoder().decode(new Uint8Array(arrayBuf.slice(0, 5)));
      expect(header).toBe('%PDF-');
    });
  });
});
