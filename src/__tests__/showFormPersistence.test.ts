import { describe, it, expect, vi, beforeEach } from 'vitest';
import { sanitizeShowForDb, ensureUUID } from '../services/schemaResilienceService';

const mockUpsert = vi.fn(async () => ({ data: null, error: null }));
const mockUpdate = vi.fn(() => ({ eq: vi.fn(async () => ({ data: null, error: null })) }));

const mockSupabaseClient = {
  auth: {
    getSession: async () => ({
      data: { session: { user: { id: '11111111-1111-4111-8111-111111111111' } } },
      error: null,
    }),
  },
  from: () => ({
    upsert: mockUpsert,
    update: mockUpdate,
  }),
};

vi.mock('../services/clientService', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../services/clientService')>();
  return {
    ...actual,
    getSupabase: () => mockSupabaseClient,
  };
});

vi.mock('../lib/supabaseClient', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/supabaseClient')>();
  return {
    ...actual,
    getSupabase: () => mockSupabaseClient,
    ensureValidSupabaseAuthSession: async () => ({
      user: { id: '11111111-1111-4111-8111-111111111111' },
    }),
  };
});

import { saveShowFromForm } from '../services/showFormPersistence';

describe('ShowForm persistence & sanitization', () => {
  beforeEach(() => {
    mockUpsert.mockClear();
    mockUpdate.mockClear();
    localStorage.clear();
  });

  it('preserves publication, box office, advancing, and structured additional_notes metadata in sanitizeShowForDb', () => {
    const sanitized = sanitizeShowForDb({
      id: 'sh_custom_123',
      name: 'St. Vitus Bar',
      date: '2026-11-14',
      city: 'Brooklyn',
      state_province: 'NY',
      country: 'United States',
      band_id: 'b1',
      is_published: true,
      publication_status: 'public_announced',
      festival_name: 'Autumn Onslaught',
      price: '$20',
      presale_price: '$15',
      ticket_url: 'https://dice.fm/event/123',
      external_ticket_url: 'https://dice.fm/event/123',
      currency: 'USD ($)',
      tax_rate: 8.25,
      stage_name: 'Main Stage',
      time_slot: 'late',
      dinner_arrangements: '$20 Buyout',
      local_food_notes: 'Taco spot across the street',
      audio_production_requirements: 'M32 console + 4 wedges',
      stage_backline_requirements: '4x12 cab + drum shells',
      guest_list: [{ id: 'g1', name: 'Alex Guest', additional_count: 1 }],
      genre: 'Death Metal',
      tour_group_slug: 'autumn-onslaught-2026',
      share_earn_enabled: true,
      share_earn_commission_pct: 10,
      additional_notes: 'Load in through side alley',
    });

    expect(sanitized.id).toBe(ensureUUID('sh_custom_123'));
    expect(sanitized.is_published).toBe(true);
    expect(sanitized.publication_status).toBe('public_announced');
    expect(sanitized.festival_name).toBe('Autumn Onslaught');
    expect(sanitized.price).toBe('$20');
    expect(sanitized.presale_price).toBe('$15');
    expect(sanitized.ticket_url).toBe('https://dice.fm/event/123');
    expect(sanitized.currency).toBe('USD');
    expect(sanitized.settlement_currency).toBe('USD');
    expect(sanitized.tax_rate).toBe(8.25);
    expect(sanitized.stage_name).toBe('Main Stage');
    expect(sanitized.time_slot).toBe('late');
    expect(sanitized.dinner_arrangements).toBe('$20 Buyout');
    expect(sanitized.local_food_notes).toBe('Taco spot across the street');
    expect(sanitized.genre).toBe('Death Metal');
    expect(sanitized.tour_group_slug).toBe('autumn-onslaught-2026');
    expect(sanitized.share_earn_enabled).toBe(true);
    expect(sanitized.share_earn_commission_pct).toBe(10);

    const parsedExtra = JSON.parse(sanitized.additional_notes);
    expect(parsedExtra.notes).toBe('Load in through side alley');
    expect(parsedExtra.time_slot).toBe('late');
    expect(parsedExtra.audio_production_requirements).toBe('M32 console + 4 wedges');
    expect(parsedExtra.stage_backline_requirements).toBe('4x12 cab + drum shells');
    expect(parsedExtra.guest_list).toEqual([{ id: 'g1', name: 'Alex Guest', additional_count: 1 }]);
  });

  it('saveShowFromForm uses consistent UUID IDs and keeps activeBandId when community submitted', async () => {
    let capturedShows: any[] = [];
    const setShows = (updater: any) => {
      capturedShows = typeof updater === 'function' ? updater(capturedShows) : updater;
    };

    const saved = await saveShowFromForm({
      payload: {
        name: 'Regency Ballroom',
        date: '2026-12-01',
        city: 'San Francisco',
        state_province: 'CA',
        country: 'United States',
        load_in_time: '16:00',
        set_time: '21:30',
        is_community_submitted: true,
        is_published: true,
        publication_status: 'public_announced',
        price: '$25',
        currency: 'EUR (€)',
        tax_rate: 5,
        stage_name: 'Main Hall',
        time_slot: 'late',
      },
      activeBandId: '22222222-2222-4222-8222-222222222222',
      userId: '11111111-1111-4111-8111-111111111111',
      setShows: setShows as any,
    });

    expect(saved.id).toBe(ensureUUID(saved.id));
    expect(saved.band_id).toBe('22222222-2222-4222-8222-222222222222');
    expect(saved.is_community_submitted).toBe(true);
    expect(saved.is_published).toBe(true);
    expect(saved.price).toBe('$25');
    expect(saved.currency).toBe('EUR');
    expect(capturedShows).toHaveLength(1);
    expect(capturedShows[0].id).toBe(saved.id);
    expect(mockUpsert).toHaveBeenCalledTimes(1);
    const upsertedRow = (mockUpsert.mock.calls[0] as any)[0][0];
    expect(upsertedRow.id).toBe(saved.id);
    expect(upsertedRow.band_id).toBe('22222222-2222-4222-8222-222222222222');
  });
});
