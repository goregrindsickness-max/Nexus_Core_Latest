import { beforeEach, describe, expect, it } from 'vitest';
import {
  autoPopulateInputsFromStagePlot,
  clearShowStagePlotOverride,
  createStagePlotPreset,
  createStageToken,
  formatFohSpecSheet,
  hasShowStagePlotOverride,
  loadStagePlot,
  saveStagePlot,
} from '../utils/stagePlotHelpers';
import {
  DEFAULT_BORDER_CHECKLIST,
  detectBorderCrossings,
  escapeCsvCell,
  exportGearManifestCsv,
  loadBorderChecklist,
  loadGearManifest,
  saveBorderChecklist,
  saveGearManifest,
} from '../utils/borderCrossingHelpers';
import { Show } from '../types';

function makeShow(overrides: Partial<Show>): Show {
  return {
    id: overrides.id || 'show_1',
    name: overrides.name || 'Test Venue',
    date: overrides.date || '2026-08-10',
    city: overrides.city || 'Buffalo',
    country: overrides.country,
    status: overrides.status || 'Scheduled',
    ...overrides,
  } as Show;
}

describe('Stage Plot & Input List Helpers', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('creates all 3 genre quick-presets with populated tokens and inputs (max 24 channels)', () => {
    const metal = createStagePlotPreset('metal_4pc');
    const twin = createStagePlotPreset('twin_guitar_5pc');
    const trio = createStagePlotPreset('power_trio_3pc');

    expect(metal.tokens.some((t) => t.kind === 'drum_kit')).toBe(true);
    expect(metal.inputs.length).toBeGreaterThan(8);
    expect(metal.inputs.length).toBeLessThanOrEqual(24);

    expect(twin.tokens.some((t) => t.kind === 'guitar_amp_l')).toBe(true);
    expect(twin.tokens.some((t) => t.kind === 'guitar_amp_r')).toBe(true);
    expect(twin.tokens.some((t) => t.kind === 'iem_rack')).toBe(true);

    expect(trio.tokens.some((t) => t.kind === 'bass_rig')).toBe(true);
    expect(trio.inputs[0].channel).toBe(1);
  });

  it('auto-populates FOH input patch channels from stage tokens and caps at 24 channels', () => {
    const tokens = [
      createStageToken('drum_kit', { label: 'Main Kit' }),
      createStageToken('bass_rig', { label: 'Ampeg SVT', phantomPower: true }),
      createStageToken('guitar_amp_l', { label: '5150 III + 4x12' }),
      createStageToken('synth_sampler', { label: 'SP-404', phantomPower: true }),
      createStageToken('lead_vox', { label: 'Lead Vox' }),
    ];

    const inputs = autoPopulateInputsFromStagePlot(tokens);
    expect(inputs.length).toBeLessThanOrEqual(24);
    expect(inputs.some((c) => c.source.includes('Kick In'))).toBe(true);
    expect(inputs.some((c) => c.source.includes('5150 III + 4x12'))).toBe(true);
    expect(inputs.some((c) => c.source.includes('SP-404 L') && c.phantom48v)).toBe(true);
    expect(inputs.every((c, idx) => c.channel === idx + 1)).toBe(true);
  });

  it('formats a clean FOH Spec Sheet for email/SMS advancing', () => {
    const plot = createStagePlotPreset('metal_4pc');
    const spec = formatFohSpecSheet({
      bandName: 'Vortex Rift',
      showLabel: 'The Garrison • Toronto • 2026-08-12',
      plot,
    });

    expect(spec).toContain('ARTIST: VORTEX RIFT');
    expect(spec).toContain('SHOW:   The Garrison • Toronto • 2026-08-12');
    expect(spec).toContain('5150 III + 4x12');
    expect(spec).toContain('CH 01 |');
    expect(spec).toContain('+48V');
  });

  it('isolates stage plot storage per activeBand.id and supports optional show override', () => {
    const bandAPlot = createStagePlotPreset('power_trio_3pc');
    const bandBPlot = createStagePlotPreset('twin_guitar_5pc');

    saveStagePlot('band_a', bandAPlot);
    saveStagePlot('band_b', bandBPlot);

    expect(loadStagePlot('band_a').presetApplied).toBe('power_trio_3pc');
    expect(loadStagePlot('band_b').presetApplied).toBe('twin_guitar_5pc');

    expect(hasShowStagePlotOverride('band_a', 'show_99')).toBe(false);
    saveStagePlot('band_a', createStagePlotPreset('metal_4pc'), 'show_99');
    expect(hasShowStagePlotOverride('band_a', 'show_99')).toBe(true);
    expect(loadStagePlot('band_a', 'show_99').presetApplied).toBe('metal_4pc');

    clearShowStagePlotOverride('band_a', 'show_99');
    expect(hasShowStagePlotOverride('band_a', 'show_99')).toBe(false);
    expect(loadStagePlot('band_a', 'show_99').presetApplied).toBe('power_trio_3pc');
  });
});

describe('International Border Crossing Detection & Customs Manifest', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('renders zero crossings when all scheduled dates are in the same country', () => {
    const shows = [
      makeShow({ id: 's1', date: '2026-08-10', city: 'Buffalo', country: 'US' }),
      makeShow({ id: 's2', date: '2026-08-11', city: 'Cleveland', country: 'USA' }),
      makeShow({ id: 's3', date: '2026-08-12', city: 'Detroit', country: 'United States' }),
    ];

    const res = detectBorderCrossings(shows, new Date(2026, 7, 9));
    expect(res.legs).toHaveLength(0);
    expect(Object.keys(res.byNextShowId)).toHaveLength(0);
  });

  it('detects consecutive cross-border legs (US -> CA, GB -> DE, DE -> CH) and normalizes legacy codes', () => {
    const shows = [
      makeShow({ id: 's2', date: '2026-08-12', city: 'Toronto', country: 'CAN' }),
      makeShow({ id: 's1', date: '2026-08-10', city: 'Buffalo', country: 'USA' }),
      makeShow({ id: 's3', date: '2026-08-14', city: 'London', country: 'UK' }),
      makeShow({ id: 's4', date: '2026-08-16', city: 'Berlin', country: 'DEU' }),
      makeShow({ id: 's5', date: '2026-08-18', city: 'Zurich', country: 'CH' }),
    ];

    // Reference date = Aug 9, 2026 -> 3 days before Toronto (Aug 12)
    const res = detectBorderCrossings(shows, new Date(2026, 7, 9));
    expect(res.legs).toHaveLength(4);
    expect(res.legs[0].fromCountry).toBe('US');
    expect(res.legs[0].toCountry).toBe('CA');
    expect(res.legs[0].pillText).toBe('BORDER CROSSING: US → CA · 3 DAYS BEFORE TORONTO');
    expect(res.byNextShowId['s2']?.id).toBe('s1__s2');
    expect(res.legs[2].fromCountry).toBe('GB');
    expect(res.legs[2].toCountry).toBe('DE');
    expect(res.legs[3].fromCountry).toBe('DE');
    expect(res.legs[3].toCountry).toBe('CH');
  });

  it('ignores archived shows and OTHER/blank countries', () => {
    const shows = [
      makeShow({ id: 's1', date: '2026-08-10', city: 'Seattle', country: 'US' }),
      makeShow({ id: 's2', date: '2026-08-11', city: 'Mystery', country: 'OTHER' }),
      makeShow({
        id: 's3',
        date: '2026-08-12',
        city: 'Vancouver',
        country: 'CA',
        additional_notes: '{"archived":true}',
      }),
    ];

    const res = detectBorderCrossings(shows, new Date(2026, 7, 9));
    expect(res.legs).toHaveLength(0);
  });

  it('persists checklist and gear manifest per band and exports formula-safe Customs CSV', () => {
    expect(DEFAULT_BORDER_CHECKLIST).toHaveLength(5);

    saveBorderChecklist('band_x', 's1__s2', { carnet_manifest: true, passports: true });
    expect(loadBorderChecklist('band_x', 's1__s2').carnet_manifest).toBe(true);
    expect(loadBorderChecklist('band_y', 's1__s2').carnet_manifest).toBeUndefined();

    const items = [
      {
        id: 'g1',
        description: '=SUM(1,2) Guitar',
        brandModel: 'ESP E-II Eclipse',
        serialNumber: 'ES123456',
        originCountry: 'JP',
        declaredValue: 2200,
        quantity: 1,
      },
      {
        id: 'g2',
        description: 'Tube Head, 100W',
        brandModel: 'EVH 5150 III',
        serialNumber: '+EVH9981',
        originCountry: 'MX',
        declaredValue: 1800,
        quantity: 2,
      },
    ];
    saveGearManifest('band_x', items);
    expect(loadGearManifest('band_x')).toHaveLength(2);
    expect(loadGearManifest('band_y')).toHaveLength(0);

    expect(escapeCsvCell('=CMD()')).toBe("'=CMD()");
    expect(escapeCsvCell('+123')).toBe("'+123");

    const csv = exportGearManifestCsv({
      bandName: 'Vortex Rift',
      items,
      currency: 'USD',
    });
    expect(csv).toContain("'=SUM(1,2) Guitar");
    expect(csv).toContain("'+EVH9981");
    expect(csv).toContain('"Tube Head, 100W"');
    expect(csv).toContain('TOTAL DECLARED VALUE');
    expect(csv).toContain('5800.00');
  });
});
