import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.hoisted(() => {
  if (typeof globalThis.Audio === 'undefined') {
    (globalThis as any).Audio = class MockAudio {
      preload = 'none';
      src = '';
      addEventListener() {}
      removeEventListener() {}
      pause() {}
      load() {}
    };
  }
});

vi.mock('../supabase', () => ({
  getSupabase: () => null,
  generateUUID: () => '00000000-0000-4000-8000-000000000099',
  ensureUUID: (id?: string) => id || '00000000-0000-4000-8000-000000000099',
  uploadShowFlyerToStorage: vi.fn(),
  syncCommunityShowToCloud: vi.fn(),
}));

import {
  CANONICAL_SHOW_JSON_TEMPLATE,
  deriveTourBatchFromImportedShows,
  normalizeAgePolicy,
  normalizeIsoDate,
  normalizePriceDisplay,
  normalizeSafeHttpUrl,
  normalizeTime24,
  parseShowImportJson,
} from '../components/social/modals/showJsonImportUtils';
import { ShowJsonImportPanel } from '../components/social/modals/ShowJsonImportPanel';
import { CreateCommunityShowModal } from '../components/social/modals/CreateCommunityShowModal';

const defaultPanelTheme = {
  accentText: 'text-emerald-400',
  accentSoftText: 'text-emerald-300',
  focusBorder: 'focus:border-emerald-400/80',
  pillActive: 'bg-emerald-400 text-black shadow-sm',
  primaryBtn: 'bg-emerald-400 hover:bg-emerald-300 text-black',
};

describe('Post Show Console — Offline Paste JSON / Auto-Fill Importer', () => {
  beforeEach(() => {
    vi.stubGlobal('window', {
      localStorage: {
        getItem: vi.fn(() => null),
        setItem: vi.fn(),
        removeItem: vi.fn(),
      },
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    });
  });

  it('parses the exact canonical single-show JSON schema cleanly', () => {
    const raw = JSON.stringify({
      title: 'Dying Fetus',
      subgenres: ['death metal', 'brutal death metal'],
      package_name: 'Winter Carnage 2027',
      format: 'single_night',
      date: '2027-01-09',
      end_date: null,
      doors_time: '7:00 PM',
      show_time: '20:00',
      support_lineup: ['Band 1', 'Band 2', 'band 1'],
      venue_name: 'The Albatross',
      street_address: '123 Bay St',
      city: 'Jacksonville',
      state: 'fl',
      country: 'United States',
      capacity: 450,
      door_price: 25,
      presale_price: '20',
      age_policy: '18 and over',
      ticket_url: 'https://dice.fm/event/example',
      custom_ticket_tiers: [
        { name: 'Early Bird', price: '$18', capacity: 100, description: 'Limited run' },
        { name: 'GA + Vinyl Bundle', price: 45, capacity: 50, includes_merch: true },
      ],
      flyer_url: 'https://cdn.example.com/flyer.jpg',
      source_url: 'https://instagram.com/p/example',
      notes: 'Rescheduled from December; original tickets honored.',
    });

    const result = parseShowImportJson(raw);
    expect(result.ok).toBe(true);
    expect(result.warnings).toEqual([]);
    expect(result.shows).toHaveLength(1);

    const show = result.shows[0];
    expect(show.title).toBe('Dying Fetus');
    expect(show.subgenres).toEqual(['death metal', 'brutal death metal']);
    expect(show.packageName).toBe('Winter Carnage 2027');
    expect(show.format).toBe('single_night');
    expect(show.isMultiDayFest).toBe(false);
    expect(show.date).toBe('2027-01-09');
    expect(show.endDate).toBe('');
    expect(show.doorsTime).toBe('19:00');
    expect(show.showTime).toBe('20:00');
    expect(show.supportLineup).toEqual(['Band 1', 'Band 2']);
    expect(show.venueName).toBe('The Albatross');
    expect(show.streetAddress).toBe('123 Bay St');
    expect(show.city).toBe('Jacksonville');
    expect(show.state).toBe('FL');
    expect(show.country).toBe('United States');
    expect(show.capacity).toBe('450');
    expect(show.doorPrice).toBe('$25');
    expect(show.presalePrice).toBe('$20');
    expect(show.agePolicy).toBe('18+');
    expect(show.ticketUrl).toBe('https://dice.fm/event/example');
    expect(show.flyerUrl).toBe('https://cdn.example.com/flyer.jpg');
    expect(show.sourceUrl).toBe('https://instagram.com/p/example');
    expect(show.notes).toBe('Rescheduled from December; original tickets honored.');
    expect(show.customTicketTiers).toHaveLength(2);
    expect(show.customTicketTiers[0]).toMatchObject({
      name: 'Early Bird',
      price: 18,
      capacity: 100,
      includesMerch: false,
    });
    expect(show.customTicketTiers[1]).toMatchObject({
      name: 'GA + Vinyl Bundle',
      price: 45,
      capacity: 50,
      includesMerch: true,
    });
  });

  it('parses arrays of tour shows (including markdown-fenced JSON) and derives tour batch state', () => {
    const fencedJson = [
      '```json',
      JSON.stringify([
        {
          title: 'Suffocation',
          subgenres: ['brutal death metal'],
          package_name: 'South East Annihilation 2027',
          format: 'single_night',
          date: '2027-02-14',
          end_date: null,
          doors_time: '18:30',
          show_time: '19:30',
          support_lineup: ['Stabbing', 'Cordyceps'],
          venue_name: 'The Orpheum',
          street_address: null,
          city: 'Tampa',
          state: 'FL',
          country: 'United States',
          capacity: 600,
          door_price: '$30',
          presale_price: '$25',
          age_policy: 'All Ages',
          ticket_url: 'https://tickets.example.com/tampa',
          custom_ticket_tiers: [],
          flyer_url: 'https://cdn.example.com/tour-poster.jpg',
          source_url: 'https://band.example.com/tour',
          notes: 'Southeast run announced.',
        },
        {
          title: 'Suffocation',
          subgenres: ['death metal'],
          package_name: 'South East Annihilation 2027',
          format: 'single_night',
          date: '2027-02-12',
          end_date: null,
          doors_time: '7:00 PM',
          show_time: '8:00 PM',
          support_lineup: ['Stabbing', 'Virulent Excision'],
          venue_name: 'The Albatross',
          street_address: '456 Main St',
          city: 'Jacksonville',
          state: 'FL',
          country: 'United States',
          capacity: null,
          door_price: 28,
          presale_price: null,
          age_policy: '21+',
          ticket_url: 'https://tickets.example.com/jax',
          custom_ticket_tiers: [],
          flyer_url: null,
          source_url: 'https://band.example.com/tour',
          notes: null,
        },
      ]),
      '```',
    ].join('\n');

    const parsed = parseShowImportJson(fencedJson);
    expect(parsed.ok).toBe(true);
    expect(parsed.shows).toHaveLength(2);

    const batch = deriveTourBatchFromImportedShows(parsed.shows);
    expect(batch.headliner).toBe('Suffocation');
    expect(batch.packageName).toBe('South East Annihilation 2027');
    expect(batch.flyerUrl).toBe('https://cdn.example.com/tour-poster.jpg');
    expect(batch.supportBands).toEqual(['Stabbing', 'Cordyceps', 'Virulent Excision']);
    expect(batch.subgenres).toEqual(['brutal death metal', 'death metal']);
    expect(batch.stops).toHaveLength(2);
    // Sorted chronologically
    expect(batch.stops[0].show_date).toBe('2027-02-12');
    expect(batch.stops[0].city).toBe('Jacksonville');
    expect(batch.stops[0].street_address).toBe('456 Main St');
    expect(batch.stops[0].age_policy).toBe('21+');
    expect(batch.stops[1].show_date).toBe('2027-02-14');
    expect(batch.stops[1].city).toBe('Tampa');
    expect(batch.stops[1].capacity).toBe('600');
  });

  it('detects multi-day festival format from either format field or end_date > date', () => {
    const res = parseShowImportJson(
      JSON.stringify({
        title: 'Maryland Deathfest',
        format: 'single_night',
        date: '2027-05-21',
        end_date: '2027-05-24',
        venue_name: 'Nevermore Hall',
        city: 'Baltimore',
        state: 'MD',
      })
    );
    expect(res.ok).toBe(true);
    expect(res.shows[0].isMultiDayFest).toBe(true);
    expect(res.shows[0].format).toBe('multi_day');
    expect(res.shows[0].endDate).toBe('2027-05-24');
  });

  it('rejects malformed JSON, empty arrays, and sanitizes unsafe URLs and invalid dates', () => {
    expect(parseShowImportJson('{ bad json').ok).toBe(false);
    expect(parseShowImportJson('[]').ok).toBe(false);
    expect(parseShowImportJson('{"unrelated": 123}').ok).toBe(false);

    const res = parseShowImportJson(
      JSON.stringify({
        title: 'Test Show',
        date: '2027-02-30',
        end_date: '2027-01-01',
        ticket_url: 'javascript:alert(1)',
        flyer_url: 'data:text/html,<script>alert(1)</script>',
        source_url: 'https://valid.example.com/post',
        city: 'Austin',
      })
    );
    expect(res.ok).toBe(true);
    expect(res.shows[0].date).toBe('');
    expect(res.shows[0].ticketUrl).toBe('');
    expect(res.shows[0].flyerUrl).toBe('');
    expect(res.shows[0].sourceUrl).toBe('https://valid.example.com/post');
    expect(res.warnings.length).toBeGreaterThanOrEqual(3);
  });

  it('normalizes dates, 12h/24h times, prices, age policies, and URLs accurately', () => {
    expect(normalizeIsoDate('2027-01-09T19:00:00Z')).toBe('2027-01-09');
    expect(normalizeIsoDate('01/09/2027')).toBe('2027-01-09');
    expect(normalizeIsoDate('2027-02-29')).toBe('');

    expect(normalizeTime24('7:30 PM')).toBe('19:30');
    expect(normalizeTime24('12:00 AM')).toBe('00:00');
    expect(normalizeTime24('12:15 pm')).toBe('12:15');
    expect(normalizeTime24('20:00')).toBe('20:00');

    expect(normalizePriceDisplay(0)).toBe('Free');
    expect(normalizePriceDisplay(22)).toBe('$22');
    expect(normalizePriceDisplay('18.50')).toBe('$18.50');
    expect(normalizePriceDisplay('Cover at Door')).toBe('Cover at Door');

    expect(normalizeAgePolicy('all-ages')).toBe('All Ages');
    expect(normalizeAgePolicy('21 and up')).toBe('21+');
    expect(normalizeAgePolicy('18+')).toBe('18+');

    expect(normalizeSafeHttpUrl('https://example.com').url).toBe('https://example.com/');
    expect(normalizeSafeHttpUrl('javascript:void(0)').invalid).toBe(true);

    // Canonical template itself parses cleanly
    const templateParse = parseShowImportJson(JSON.stringify(CANONICAL_SHOW_JSON_TEMPLATE));
    expect(templateParse.ok).toBe(true);
    expect(templateParse.shows[0].venueName).toBe('The Albatross');
  });

  it('renders ShowJsonImportPanel and CreateCommunityShowModal Paste JSON entry point cleanly', () => {
    const panelHtml = renderToStaticMarkup(
      <ShowJsonImportPanel
        activeTab="single"
        canSwitchToTour={true}
        existingTourStopsCount={0}
        theme={defaultPanelTheme}
        onApplySingle={vi.fn()}
        onApplyTourBatch={vi.fn()}
        onClose={vi.fn()}
      />
    );
    expect(panelHtml).toContain('Paste JSON / Auto-Fill');
    expect(panelHtml).toContain('Copy Template');
    expect(panelHtml).toContain('Works completely offline');

    const modalHtml = renderToStaticMarkup(
      <CreateCommunityShowModal
        isOpen={true}
        onClose={vi.fn()}
        onSubmit={vi.fn()}
      />
    );
    expect(modalHtml).toContain('Post Show Console');
    expect(modalHtml).toContain('Single Show');
    expect(modalHtml).toContain('Tour Dates (Batch)');
    expect(modalHtml).toContain('Paste JSON');
  });
});
