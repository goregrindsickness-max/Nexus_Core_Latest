import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';

vi.hoisted(() => {
  if (typeof (globalThis as any).Audio === 'undefined') {
    (globalThis as any).Audio = class {
      preload = 'auto';
      src = '';
      currentTime = 0;
      duration = 0;
      volume = 1;
      addEventListener() {}
      removeEventListener() {}
      pause() {}
      play() {
        return Promise.resolve();
      }
      load() {}
    };
  }
});

vi.mock('../components/portals/Band/MasterAudioUploaderModal', () => ({
  default: () => null,
  MasterAudioUploaderModal: () => null,
}));

import EventsWorkspace from '../components/portals/Band/EventsWorkspace';

const buildBaseProps = (overrides: Record<string, any> = {}) => ({
  activeBand: {
    id: 'band-123',
    name: 'Virulent Excision',
    currency: 'USD',
    releases: [],
  },
  activeBandId: 'band-123',
  activeShowDisplay: 'NO SHOWS OR TOURS CURRENTLY BOOKED',
  bandViewMode: 'simple',
  concertBg: '',
  countdownString: '',
  currentOrNextShow: null,
  filteredInventory: [],
  filteredNotes: [],
  filteredSales: [],
  filteredShows: [],
  isCritical: false,
  offers: [],
  showSpecificNotes: [],
  shows: [],
  sortedShows: [],
  totalTableStock: 0,
  totalVanStock: 0,
  userProfile: { id: 'user-1', role: 'Band Member' },
  musicTrackCount: 0,
  hasSettleReminder: false,
  firstShowToSettle: null,
  setActiveTab: vi.fn(),
  setDashboardV2ActiveNav: vi.fn(),
  setEditingItem: vi.fn(),
  setAutoOpenSettlementShowId: vi.fn(),
  onOpenTransferModal: vi.fn(),
  triggerNotification: vi.fn(),
  renderTime: (t: string) => t,
  ...overrides,
});

describe('Band Workspace landing hero card (EventsWorkspace)', () => {
  it('fixes duplicate + icon and renders compact 3-up quick actions row with smart Upload Audio / + Release labels', () => {
    const htmlNewBand = renderToStaticMarkup(<EventsWorkspace {...buildBaseProps()} />);
    expect(htmlNewBand).toContain('ADD SHOW / FLYER');
    expect(htmlNewBand).not.toContain('+ ADD SHOW / FLYER');
    expect(htmlNewBand).toContain('Quick POS');
    expect(htmlNewBand).toContain('+ Merch');
    expect(htmlNewBand).toContain('+ Release');
    expect(htmlNewBand).not.toContain('Upload Audio');

    const htmlPreseededBand = renderToStaticMarkup(
      <EventsWorkspace
        {...buildBaseProps({
          activeBand: {
            id: 'band-123',
            name: 'Virulent Excision',
            currency: 'USD',
            releases: [{ id: 'rel-1', title: 'Necrotic Demo', tracks: [] }],
          },
          musicTrackCount: 0,
        })}
      />
    );
    expect(htmlPreseededBand).toContain('Upload Audio');
    expect(htmlPreseededBand).not.toContain('+ Release');
  });

  it('renders 3-state Table Stock meter: State 1 (No Merch), State 2 (Van/Storage Transfer), State 3 (Active Table Stock + active-show critical gating)', () => {
    // State 1 — No Merch (totalInventory === 0)
    const state1Html = renderToStaticMarkup(
      <EventsWorkspace
        {...buildBaseProps({
          totalTableStock: 0,
          totalVanStock: 0,
          isCritical: true,
          currentOrNextShow: null,
        })}
      />
    );
    expect(state1Html).toContain('No merch cataloged yet');
    expect(state1Html).toContain('+ Add Merch');
    expect(state1Html).not.toContain('WARNING: CRITICAL TABLE INVENTORY LEVELS');

    // State 2 — Stock in Van/Storage, Table Empty
    const state2Html = renderToStaticMarkup(
      <EventsWorkspace
        {...buildBaseProps({
          totalTableStock: 0,
          totalVanStock: 42,
          isCritical: true,
          currentOrNextShow: null,
        })}
      />
    );
    expect(state2Html).toContain('42 pcs in Van/Storage · 0 on table');
    expect(state2Html).toContain('Transfer to Table');
    expect(state2Html).not.toContain('WARNING: CRITICAL TABLE INVENTORY LEVELS');

    // State 3a — Active Table Stock with NO active show (critical suppressed)
    const state3NoShowHtml = renderToStaticMarkup(
      <EventsWorkspace
        {...buildBaseProps({
          totalTableStock: 5,
          totalVanStock: 45,
          isCritical: true,
          currentOrNextShow: null,
        })}
      />
    );
    expect(state3NoShowHtml).toContain('10%');
    expect(state3NoShowHtml).toContain('5 on table · 45 in van');
    expect(state3NoShowHtml).not.toContain('WARNING: CRITICAL TABLE INVENTORY LEVELS');

    // State 3b — Active Table Stock WITH active show + critical (warning shown)
    const state3ActiveShowCriticalHtml = renderToStaticMarkup(
      <EventsWorkspace
        {...buildBaseProps({
          totalTableStock: 5,
          totalVanStock: 45,
          isCritical: true,
          currentOrNextShow: {
            id: 'show-live-1',
            name: 'The Cobalt',
            date: '2026-12-31T20:00:00Z',
          },
          activeShowDisplay: 'THE COBALT',
          countdownString: '2h 15m',
        })}
      />
    );
    expect(state3ActiveShowCriticalHtml).toContain('5 on table · 45 in van');
    expect(state3ActiveShowCriticalHtml).toContain('WARNING: CRITICAL TABLE INVENTORY LEVELS');
  });

  it('renders the UNCLOSED COUNT banner when hasSettleReminder and firstShowToSettle are present', () => {
    const htmlWithReminder = renderToStaticMarkup(
      <EventsWorkspace
        {...buildBaseProps({
          hasSettleReminder: true,
          firstShowToSettle: {
            id: 'show-unclosed-9',
            name: 'The Rickshaw Theatre',
          },
        })}
      />
    );
    expect(htmlWithReminder).toContain('UNCLOSED COUNT');
    expect(htmlWithReminder).toContain('The Rickshaw Theatre');
    expect(htmlWithReminder).toContain('Count Out');

    const htmlWithoutReminder = renderToStaticMarkup(
      <EventsWorkspace
        {...buildBaseProps({
          hasSettleReminder: false,
          firstShowToSettle: null,
        })}
      />
    );
    expect(htmlWithoutReminder).not.toContain('UNCLOSED COUNT');
  });
});
