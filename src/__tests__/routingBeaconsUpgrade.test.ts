import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  resolveBandDirectContactEmail,
  filterOffersForBand,
  filterBeaconsForBand,
  calculateOfferNetBreakdown,
  computeRoutingTelemetry,
  buildCounterOfferUpdate,
  BandRoutingBeacon,
} from '../utils/routingOffersHelpers';
import { buildShowFromAcceptedOffer } from '../hooks/usePromoterOffers';
import { Offer } from '../types';
import { ensureUUID } from '../supabase';

describe('Routing Beacons & Offers upgrade helpers', () => {
  const bandAId = '11111111-1111-4111-8111-111111111111';
  const bandBId = '22222222-2222-4222-8222-222222222222';

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  describe('resolveBandDirectContactEmail', () => {
    it('prefers band booking_email, executive_contact_email, contact_email, email, then userProfile.email', () => {
      expect(
        resolveBandDirectContactEmail(
          {
            booking_email: 'book@neonvoid.band',
            executive_contact_email: 'exec@neonvoid.band',
            email: 'info@neonvoid.band',
          },
          { email: 'owner@user.com' }
        )
      ).toBe('book@neonvoid.band');

      expect(
        resolveBandDirectContactEmail(
          { executive_contact_email: 'exec@neonvoid.band' },
          { email: 'owner@user.com' }
        )
      ).toBe('exec@neonvoid.band');

      expect(
        resolveBandDirectContactEmail({}, { email: 'owner@user.com' })
      ).toBe('owner@user.com');
    });

    it('returns blank string when neither band nor profile has an email (never leaks hardcoded personal email)', () => {
      const resolved = resolveBandDirectContactEmail(null, null);
      expect(resolved).toBe('');
      expect(resolved).not.toContain('goregrindsickness');
      expect(resolved).not.toBe('booking@band.com');
    });
  });

  describe('filterOffersForBand & filterBeaconsForBand', () => {
    const sampleOffers: Offer[] = [
      {
        id: 'off-1',
        promoter_id: 'prom-1',
        promoter_name: 'Red River Booking',
        promoter_email: 'red@river.com',
        band_id: bandAId,
        band_name: 'Neon Void',
        venue_name: 'Mohawk Austin',
        city: 'Austin',
        state_province: 'TX',
        date: '2026-08-14',
        guarantee_amount: 850,
        status: 'pending',
        created_at: '2026-05-01T00:00:00Z',
        last_action_by: 'promoter',
      },
      {
        id: 'off-2',
        promoter_id: 'prom-blocked',
        promoter_name: 'Blocked Promoter',
        promoter_email: 'bad@promo.com',
        band_id: bandAId,
        band_name: 'Neon Void',
        venue_name: 'Bad Room',
        city: 'Austin',
        state_province: 'TX',
        date: '2026-08-15',
        guarantee_amount: 300,
        status: 'pending',
        created_at: '2026-05-01T00:00:00Z',
      },
      {
        id: 'off-3',
        promoter_id: 'prom-2',
        promoter_name: 'Other Booking',
        promoter_email: 'other@book.com',
        band_id: bandBId,
        band_name: 'Chrome Choir',
        venue_name: 'Club Dada',
        city: 'Dallas',
        state_province: 'TX',
        date: '2026-08-16',
        guarantee_amount: 1200,
        status: 'accepted',
        created_at: '2026-05-01T00:00:00Z',
      },
    ];

    it('strictly scopes offers to activeBand.id and excludes blocked promoters', () => {
      const bandAOffers = filterOffersForBand(sampleOffers, bandAId, ['prom-blocked']);
      expect(bandAOffers.map((o) => o.id)).toEqual(['off-1']);

      const bandBOffers = filterOffersForBand(sampleOffers, bandBId, []);
      expect(bandBOffers.map((o) => o.id)).toEqual(['off-3']);

      expect(filterOffersForBand(sampleOffers, '', [])).toEqual([]);
    });

    it('matches normalized UUID band IDs when comparing offers', () => {
      const legacyId = 'band-slug-alpha';
      const normalizedOffer: Offer = {
        ...sampleOffers[0],
        id: 'off-uuid',
        band_id: ensureUUID(legacyId),
      };
      expect(filterOffersForBand([normalizedOffer], legacyId, [])).toHaveLength(1);
    });

    it('strictly scopes beacons to activeBand.id (with band_name fallback only when band_id absent)', () => {
      const beacons: BandRoutingBeacon[] = [
        {
          id: 'b-1',
          band_id: bandAId,
          band_name: 'Neon Void',
          target_region: 'Austin, TX',
          start_date: '2026-08-10',
          end_date: '2026-08-20',
          created_at: '2026-05-01T00:00:00Z',
          is_active: true,
        },
        {
          id: 'b-2',
          band_id: bandBId,
          band_name: 'Chrome Choir',
          target_region: 'Seattle, WA',
          start_date: '2026-08-10',
          end_date: '2026-08-20',
          created_at: '2026-05-01T00:00:00Z',
          is_active: true,
        },
      ];

      expect(filterBeaconsForBand(beacons, bandAId, 'Neon Void').map((b) => b.id)).toEqual(['b-1']);
      expect(filterBeaconsForBand(beacons, bandBId, 'Chrome Choir').map((b) => b.id)).toEqual(['b-2']);
      expect(filterBeaconsForBand(beacons, 'non-existent-band', 'Unknown')).toEqual([]);
    });
  });

  describe('calculateOfferNetBreakdown & computeRoutingTelemetry', () => {
    it('computes real deal breakdown and estimated net from offer terms', () => {
      const offer: Offer & { tax_rate?: number; fees_amount?: number } = {
        id: 'off-terms',
        promoter_id: 'p1',
        promoter_name: 'Test',
        promoter_email: 'p@test.com',
        band_id: bandAId,
        band_name: 'Neon Void',
        venue_name: 'Empire Control Room',
        city: 'Austin',
        state_province: 'TX',
        date: '2026-09-01',
        guarantee_amount: 1000,
        venue_cut_percentage: 20,
        merch_cut_percentage: 15,
        deposit_amount: 250,
        tax_rate: 8,
        fees_amount: 20,
        status: 'pending',
        created_at: '2026-05-01T00:00:00Z',
      };

      const breakdown = calculateOfferNetBreakdown(offer);
      expect(breakdown.guarantee).toBe(1000);
      expect(breakdown.doorSplitLabel).toBe('80/20');
      expect(breakdown.merchCutLabel).toBe('15% House');
      expect(breakdown.taxFeesLabel).toBe('8% Tax · $20 Fees');
      expect(breakdown.depositAmount).toBe(250);
      expect(breakdown.estimatedNet).toBe(900);
    });

    it('computes active beacons (excluding paused), pending offers, and confirmed guarantee total', () => {
      const refDate = new Date('2026-06-01T12:00:00Z');
      const beacons: BandRoutingBeacon[] = [
        {
          id: 'b-active',
          band_id: bandAId,
          band_name: 'Neon Void',
          target_region: 'Austin, TX',
          start_date: '2026-07-01',
          end_date: '2026-07-10',
          created_at: '2026-05-01T00:00:00Z',
          is_active: true,
        },
        {
          id: 'b-paused',
          band_id: bandAId,
          band_name: 'Neon Void',
          target_region: 'Dallas, TX',
          start_date: '2026-07-11',
          end_date: '2026-07-15',
          created_at: '2026-05-01T00:00:00Z',
          is_active: false,
        },
      ];
      const offers: Offer[] = [
        {
          id: 'o1',
          promoter_id: 'p1',
          promoter_name: 'P1',
          promoter_email: 'p1@t.com',
          band_id: bandAId,
          band_name: 'Neon Void',
          venue_name: 'V1',
          city: 'Austin',
          date: '2026-07-02',
          guarantee_amount: 500,
          status: 'pending',
          created_at: '2026-05-01T00:00:00Z',
        },
        {
          id: 'o2',
          promoter_id: 'p1',
          promoter_name: 'P1',
          promoter_email: 'p1@t.com',
          band_id: bandAId,
          band_name: 'Neon Void',
          venue_name: 'V2',
          city: 'Houston',
          date: '2026-07-05',
          guarantee_amount: 1250,
          status: 'accepted',
          created_at: '2026-05-01T00:00:00Z',
        },
      ];

      const telemetry = computeRoutingTelemetry(beacons, offers, refDate);
      expect(telemetry.activeBeaconsCount).toBe(1);
      expect(telemetry.pausedBeaconsCount).toBe(1);
      expect(telemetry.pendingOffersCount).toBe(1);
      expect(telemetry.confirmedOffersCount).toBe(1);
      expect(telemetry.confirmedGuaranteesTotal).toBe(1250);
    });
  });

  describe('buildCounterOfferUpdate & buildShowFromAcceptedOffer', () => {
    it('updates guarantee, door split, status, and preserves real negotiation history', () => {
      const baseOffer: Offer = {
        id: 'off-counter-1',
        promoter_id: 'p1',
        promoter_name: 'Promoter X',
        promoter_email: 'px@test.com',
        band_id: bandAId,
        band_name: 'Neon Void',
        venue_name: 'Hotel Vegas',
        city: 'Austin',
        state_province: 'TX',
        date: '2026-09-12',
        guarantee_amount: 500,
        venue_cut_percentage: 25,
        notes: 'Initial offer from venue',
        status: 'pending',
        last_action_by: 'promoter',
        created_at: '2026-05-01T00:00:00Z',
      };

      const countered = buildCounterOfferUpdate(baseOffer, {
        guaranteeAmount: 750,
        doorSplitBandPct: 85,
        notes: 'Need $750 guarantee + 85/15 door split for 5-piece touring crew',
      });

      expect(countered.status).toBe('renegotiating');
      expect(countered.guarantee_amount).toBe(750);
      expect(countered.door_split_percentage).toBe(85);
      expect(countered.venue_cut_percentage).toBe(15);
      expect(countered.last_action_by).toBe('band');
      expect(countered.counter_history).toHaveLength(2);
      expect(countered.counter_history?.[0].guarantee_amount).toBe(500);
      expect(countered.counter_history?.[1].guarantee_amount).toBe(750);
    });

    it('builds an active schedule Show preserving band_id and offer terms on acceptance', () => {
      const acceptedOffer: Offer = {
        id: 'off-accept-1',
        promoter_id: 'p1',
        promoter_name: 'Promoter Y',
        promoter_email: 'py@test.com',
        band_id: bandAId,
        band_name: 'Neon Void',
        venue_name: 'The Empty Bottle',
        city: 'Chicago',
        state_province: 'IL',
        country: 'USA',
        date: '2026-10-03',
        guarantee_amount: 900,
        status: 'accepted',
        created_at: '2026-05-01T00:00:00Z',
      };

      const show = buildShowFromAcceptedOffer(acceptedOffer);
      expect(show.band_id).toBe(bandAId);
      expect(show.venue_name).toBe('The Empty Bottle');
      expect(show.city).toBe('Chicago');
      expect(show.guarantee_amount).toBe(900);
      expect(show.source_offer_id).toBe('off-accept-1');
    });
  });
});
