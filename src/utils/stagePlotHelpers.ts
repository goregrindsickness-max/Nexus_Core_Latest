export type StageTokenKind =
  | 'drum_kit'
  | 'guitar_amp_l'
  | 'guitar_amp_r'
  | 'bass_rig'
  | 'synth_sampler'
  | 'drop_power'
  | 'lead_vox'
  | 'backing_vox'
  | 'monitor_wedge'
  | 'iem_rack';

export type StageTokenGroup = 'backline' | 'vocals_monitoring';

export type StageStandType = 'Short Boom' | 'Tall Boom' | 'Clip' | 'DI' | 'None';

export interface StageToken {
  id: string;
  kind: StageTokenKind;
  label: string;
  /** Horizontal stage coordinate in percent (6..94; 0 = House Left / Stage Right, 100 = House Right / Stage Left) */
  x: number;
  /** Vertical stage coordinate in percent (8..92; 0 = Upstage / Backline, 100 = Downstage / Audience) */
  y: number;
  phantomPower?: boolean;
  notes?: string;
}

export interface StageInputChannel {
  id: string;
  channel: number;
  source: string;
  micOrDi: string;
  stand: StageStandType;
  phantom48v: boolean;
}

export type StagePlotPresetKey = 'metal_4pc' | 'twin_guitar_5pc' | 'power_trio_3pc';

export interface StagePlotData {
  tokens: StageToken[];
  inputs: StageInputChannel[];
  stageNotes: string;
  presetApplied?: StagePlotPresetKey | 'custom';
  updatedAt: string;
}

export interface StageTokenPaletteMeta {
  kind: StageTokenKind;
  defaultLabel: string;
  shortTag: string;
  group: StageTokenGroup;
  defaultX: number;
  defaultY: number;
  defaultPhantom?: boolean;
  accent: 'violet' | 'cyan' | 'emerald' | 'amber' | 'rose';
}

export const STAGE_STAND_OPTIONS: StageStandType[] = [
  'Short Boom',
  'Tall Boom',
  'Clip',
  'DI',
  'None',
];

export const STAGE_TOKEN_PALETTE: StageTokenPaletteMeta[] = [
  // Backline & Riser
  {
    kind: 'drum_kit',
    defaultLabel: 'Drum Kit',
    shortTag: 'DRUMS',
    group: 'backline',
    defaultX: 50,
    defaultY: 22,
    accent: 'violet',
  },
  {
    kind: 'guitar_amp_l',
    defaultLabel: 'Guitar Amp L',
    shortTag: 'GTR L',
    group: 'backline',
    defaultX: 20,
    defaultY: 36,
    accent: 'rose',
  },
  {
    kind: 'guitar_amp_r',
    defaultLabel: 'Guitar Amp R',
    shortTag: 'GTR R',
    group: 'backline',
    defaultX: 80,
    defaultY: 36,
    accent: 'rose',
  },
  {
    kind: 'bass_rig',
    defaultLabel: 'Bass Rig',
    shortTag: 'BASS',
    group: 'backline',
    defaultX: 74,
    defaultY: 26,
    defaultPhantom: true,
    accent: 'cyan',
  },
  {
    kind: 'synth_sampler',
    defaultLabel: 'Synth / Sampler',
    shortTag: 'SYNTH',
    group: 'backline',
    defaultX: 30,
    defaultY: 48,
    defaultPhantom: true,
    accent: 'violet',
  },
  {
    kind: 'drop_power',
    defaultLabel: 'Drop Power (AC)',
    shortTag: 'AC DROP',
    group: 'backline',
    defaultX: 50,
    defaultY: 36,
    accent: 'amber',
  },
  // Vocals & Monitoring
  {
    kind: 'lead_vox',
    defaultLabel: 'Lead Vox',
    shortTag: 'LEAD VOX',
    group: 'vocals_monitoring',
    defaultX: 50,
    defaultY: 74,
    accent: 'emerald',
  },
  {
    kind: 'backing_vox',
    defaultLabel: 'Backing Vox',
    shortTag: 'BG VOX',
    group: 'vocals_monitoring',
    defaultX: 24,
    defaultY: 72,
    accent: 'emerald',
  },
  {
    kind: 'monitor_wedge',
    defaultLabel: 'Monitor Wedge',
    shortTag: 'WEDGE',
    group: 'vocals_monitoring',
    defaultX: 50,
    defaultY: 86,
    accent: 'cyan',
  },
  {
    kind: 'iem_rack',
    defaultLabel: 'IEM Rack',
    shortTag: 'IEM',
    group: 'vocals_monitoring',
    defaultX: 86,
    defaultY: 22,
    accent: 'violet',
  },
];

export const STAGE_PLOT_PRESETS: Array<{
  key: StagePlotPresetKey;
  label: string;
  subtitle: string;
}> = [
  {
    key: 'metal_4pc',
    label: '4-Piece Metal / Hardcore',
    subtitle: 'Drums, 1x High-Gain Stack, Bass, Lead + Backing Vox, 3 Wedges',
  },
  {
    key: 'twin_guitar_5pc',
    label: '5-Piece Twin-Guitar',
    subtitle: 'Drums, Dual Guitar Cabs L/R, Bass, IEM Rack, Lead + 2 BG Vox',
  },
  {
    key: 'power_trio_3pc',
    label: '3-Piece Power Trio',
    subtitle: 'Drums, Guitar Rig, Bass Rig, Lead + Backing Vox, 3 Wedges',
  },
];

export function getTokenPaletteMeta(kind: StageTokenKind): StageTokenPaletteMeta {
  return (
    STAGE_TOKEN_PALETTE.find((item) => item.kind === kind) || STAGE_TOKEN_PALETTE[0]
  );
}

export function clampStageCoord(value: number, axis: 'x' | 'y'): number {
  const min = axis === 'x' ? 7 : 10;
  const max = axis === 'x' ? 93 : 90;
  return Math.round(Math.min(max, Math.max(min, value)) * 10) / 10;
}

function makeId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export function createStageToken(
  kind: StageTokenKind,
  overrides?: Partial<StageToken>
): StageToken {
  const meta = getTokenPaletteMeta(kind);
  return {
    id: makeId('tok'),
    kind,
    label: overrides?.label ?? meta.defaultLabel,
    x: clampStageCoord(overrides?.x ?? meta.defaultX, 'x'),
    y: clampStageCoord(overrides?.y ?? meta.defaultY, 'y'),
    phantomPower: overrides?.phantomPower ?? Boolean(meta.defaultPhantom),
    notes: overrides?.notes ?? '',
  };
}

export function autoPopulateInputsFromStagePlot(
  tokens: StageToken[]
): StageInputChannel[] {
  const rows: Array<Omit<StageInputChannel, 'id' | 'channel'>> = [];

  const drums = tokens.filter((t) => t.kind === 'drum_kit');
  const basses = tokens.filter((t) => t.kind === 'bass_rig');
  const guitarsL = tokens.filter((t) => t.kind === 'guitar_amp_l');
  const guitarsR = tokens.filter((t) => t.kind === 'guitar_amp_r');
  const synths = tokens.filter((t) => t.kind === 'synth_sampler');
  const leadVox = tokens.filter((t) => t.kind === 'lead_vox');
  const bgVox = tokens.filter((t) => t.kind === 'backing_vox');

  // 1. Drums
  drums.forEach((kit, idx) => {
    const prefix = drums.length > 1 ? `Kit ${idx + 1} ` : '';
    const phantomOh = kit.phantomPower !== false;
    rows.push(
      { source: `${prefix}Kick In`, micOrDi: 'Beta 91A / Beta 52', stand: 'Short Boom', phantom48v: false },
      { source: `${prefix}Kick Trigger / Out`, micOrDi: 'Active DI / D112', stand: 'DI', phantom48v: true },
      { source: `${prefix}Snare Top`, micOrDi: 'SM57', stand: 'Short Boom', phantom48v: false },
      { source: `${prefix}Snare Bottom`, micOrDi: 'SM57 / e604', stand: 'Clip', phantom48v: false },
      { source: `${prefix}Hi-Hat`, micOrDi: 'SM81 / KSM137', stand: 'Short Boom', phantom48v: phantomOh },
      { source: `${prefix}Rack Tom`, micOrDi: 'e604 / MD421', stand: 'Clip', phantom48v: false },
      { source: `${prefix}Floor Tom`, micOrDi: 'e604 / MD421', stand: 'Clip', phantom48v: false },
      { source: `${prefix}Overhead L`, micOrDi: 'SM81 / C414', stand: 'Tall Boom', phantom48v: phantomOh },
      { source: `${prefix}Overhead R`, micOrDi: 'SM81 / C414', stand: 'Tall Boom', phantom48v: phantomOh }
    );
  });

  // 2. Bass
  basses.forEach((bass, idx) => {
    const label = bass.label?.trim() || (basses.length > 1 ? `Bass ${idx + 1}` : 'Bass');
    rows.push(
      {
        source: `${label} DI`,
        micOrDi: 'Radial J48 / Active DI',
        stand: 'DI',
        phantom48v: bass.phantomPower !== false,
      },
      {
        source: `${label} Cab Mic`,
        micOrDi: 'Beta 52 / MD421',
        stand: 'Short Boom',
        phantom48v: false,
      }
    );
  });

  // 3. Guitars (L then R)
  guitarsL.forEach((gtr, idx) => {
    const label = gtr.label?.trim() || (guitarsL.length > 1 ? `Gtr L ${idx + 1}` : 'Gtr L');
    rows.push({
      source: `${label} SM57`,
      micOrDi: 'SM57 / e906',
      stand: 'Short Boom',
      phantom48v: Boolean(gtr.phantomPower),
    });
  });

  guitarsR.forEach((gtr, idx) => {
    const label = gtr.label?.trim() || (guitarsR.length > 1 ? `Gtr R ${idx + 1}` : 'Gtr R');
    rows.push({
      source: `${label} SM57`,
      micOrDi: 'SM57 / e906',
      stand: 'Short Boom',
      phantom48v: Boolean(gtr.phantomPower),
    });
  });

  // 4. Synths / Samplers / Backing Tracks
  synths.forEach((syn, idx) => {
    const label = syn.label?.trim() || (synths.length > 1 ? `Synth ${idx + 1}` : 'Synth / Sampler');
    const needs48 = syn.phantomPower !== false;
    rows.push(
      {
        source: `${label} L`,
        micOrDi: 'Stereo DI (Left)',
        stand: 'DI',
        phantom48v: needs48,
      },
      {
        source: `${label} R`,
        micOrDi: 'Stereo DI (Right)',
        stand: 'DI',
        phantom48v: needs48,
      }
    );
  });

  // 5. Lead Vocals
  leadVox.forEach((vox, idx) => {
    const label = vox.label?.trim() || (leadVox.length > 1 ? `Lead Vox ${idx + 1}` : 'Lead Vox');
    rows.push({
      source: label,
      micOrDi: 'SM58 / Beta 58A',
      stand: 'Tall Boom',
      phantom48v: Boolean(vox.phantomPower),
    });
  });

  // 6. Backing Vocals
  bgVox.forEach((vox, idx) => {
    const label = vox.label?.trim() || `Backing Vox ${idx + 1}`;
    rows.push({
      source: label,
      micOrDi: 'SM58',
      stand: 'Tall Boom',
      phantom48v: Boolean(vox.phantomPower),
    });
  });

  return rows.slice(0, 24).map((row, i) => ({
    id: makeId(`ch${i + 1}`),
    channel: i + 1,
    ...row,
  }));
}

export function createStagePlotPreset(preset: StagePlotPresetKey): StagePlotData {
  let tokens: StageToken[] = [];
  let stageNotes = '';

  if (preset === 'metal_4pc') {
    tokens = [
      createStageToken('drum_kit', { label: 'Drum Kit (Double Kick)', x: 50, y: 22 }),
      createStageToken('guitar_amp_l', { label: '5150 III + 4x12', x: 18, y: 34 }),
      createStageToken('bass_rig', { label: 'Ampeg SVT + 8x10', x: 82, y: 34, phantomPower: true }),
      createStageToken('drop_power', { label: 'AC Drop (Backline L)', x: 22, y: 50 }),
      createStageToken('drop_power', { label: 'AC Drop (Backline R)', x: 78, y: 50 }),
      createStageToken('lead_vox', { label: 'Lead Vox (Center)', x: 50, y: 74 }),
      createStageToken('backing_vox', { label: 'Backing Vox (Gtr)', x: 22, y: 72 }),
      createStageToken('monitor_wedge', { label: 'Wedge SL', x: 22, y: 87 }),
      createStageToken('monitor_wedge', { label: 'Wedge C', x: 50, y: 87 }),
      createStageToken('monitor_wedge', { label: 'Wedge SR', x: 78, y: 87 }),
    ];
    stageNotes = 'Drum riser preferred (8x8 ft). Heavy kick + vocals in front wedges; clean DI + cab mic on bass.';
  } else if (preset === 'twin_guitar_5pc') {
    tokens = [
      createStageToken('drum_kit', { label: 'Drum Kit', x: 50, y: 20 }),
      createStageToken('guitar_amp_l', { label: '5150 III + 4x12 (Gtr L)', x: 16, y: 32 }),
      createStageToken('guitar_amp_r', { label: 'Dual Rectifier + 4x12 (Gtr R)', x: 84, y: 32 }),
      createStageToken('bass_rig', { label: 'Bass Rig + DI', x: 68, y: 24, phantomPower: true }),
      createStageToken('iem_rack', { label: 'IEM Split Rack', x: 88, y: 18 }),
      createStageToken('drop_power', { label: 'AC Drop SL', x: 20, y: 52 }),
      createStageToken('drop_power', { label: 'AC Drop SR', x: 80, y: 52 }),
      createStageToken('lead_vox', { label: 'Lead Vox', x: 50, y: 74 }),
      createStageToken('backing_vox', { label: 'Backing Vox L', x: 22, y: 72 }),
      createStageToken('backing_vox', { label: 'Backing Vox R', x: 78, y: 72 }),
      createStageToken('monitor_wedge', { label: 'Wedge L', x: 22, y: 87 }),
      createStageToken('monitor_wedge', { label: 'Wedge C', x: 50, y: 87 }),
      createStageToken('monitor_wedge', { label: 'Wedge R', x: 78, y: 87 }),
    ];
    stageNotes = 'Self-contained IEM split snake available on request; 2x separate 15A/20A AC drops at downstage pedalboards.';
  } else {
    // power_trio_3pc
    tokens = [
      createStageToken('drum_kit', { label: 'Drum Kit', x: 50, y: 22 }),
      createStageToken('guitar_amp_l', { label: 'Tube Half-Stack', x: 20, y: 36 }),
      createStageToken('bass_rig', { label: 'Bass Stack + DI', x: 80, y: 36, phantomPower: true }),
      createStageToken('drop_power', { label: 'AC Drop Center', x: 50, y: 54 }),
      createStageToken('lead_vox', { label: 'Lead Vox (Gtr)', x: 34, y: 74 }),
      createStageToken('backing_vox', { label: 'Backing Vox (Bass)', x: 70, y: 74 }),
      createStageToken('monitor_wedge', { label: 'Wedge L', x: 34, y: 87 }),
      createStageToken('monitor_wedge', { label: 'Wedge R', x: 70, y: 87 }),
      createStageToken('monitor_wedge', { label: 'Drum Fill', x: 64, y: 24 }),
    ];
    stageNotes = 'Tight 3-piece footprint; fast 10-minute changeover capable. Drum fill wedge appreciated.';
  }

  return {
    tokens,
    inputs: autoPopulateInputsFromStagePlot(tokens),
    stageNotes,
    presetApplied: preset,
    updatedAt: new Date().toISOString(),
  };
}

function describeStageZone(x: number, y: number): string {
  const depth = y < 38 ? 'Upstage' : y > 64 ? 'Downstage' : 'Midstage';
  const side = x < 36 ? 'House Left' : x > 64 ? 'House Right' : 'Center';
  return `${depth} ${side}`;
}

export function formatFohSpecSheet(params: {
  bandName?: string;
  showLabel?: string;
  plot: StagePlotData;
}): string {
  const { bandName = 'Artist', showLabel, plot } = params;
  const lines: string[] = [];
  lines.push(`==================================================`);
  lines.push(`FOH TECHNICAL STAGE PLOT & INPUT PATCH SHEET`);
  lines.push(`ARTIST: ${bandName.toUpperCase()}`);
  if (showLabel) {
    lines.push(`SHOW:   ${showLabel}`);
  }
  lines.push(`==================================================`);
  lines.push('');

  const backlineTokens = plot.tokens.filter(
    (t) => getTokenPaletteMeta(t.kind).group === 'backline' && t.kind !== 'drop_power'
  );
  const powerTokens = plot.tokens.filter((t) => t.kind === 'drop_power');
  const vocalTokens = plot.tokens.filter(
    (t) => t.kind === 'lead_vox' || t.kind === 'backing_vox'
  );
  const monitorTokens = plot.tokens.filter(
    (t) => t.kind === 'monitor_wedge' || t.kind === 'iem_rack'
  );

  lines.push('1. STAGE LAYOUT (AUDIENCE / FOH PERSPECTIVE)');
  if (backlineTokens.length === 0 && vocalTokens.length === 0) {
    lines.push('   - No stage elements placed.');
  } else {
    [...backlineTokens, ...vocalTokens].forEach((t) => {
      const p48 = t.phantomPower ? ' [+48V]' : '';
      lines.push(`   - ${t.label} (${describeStageZone(t.x, t.y)})${p48}`);
    });
  }
  lines.push('');

  lines.push('2. MONITORING & POWER DROPS');
  lines.push(
    `   - Monitoring: ${
      monitorTokens.length > 0
        ? monitorTokens.map((m) => `${m.label} (${describeStageZone(m.x, m.y)})`).join(', ')
        : 'Standard house wedges'
    }`
  );
  lines.push(
    `   - AC Power Drops: ${
      powerTokens.length > 0
        ? powerTokens.map((p) => `${p.label} (${describeStageZone(p.x, p.y)})`).join(', ')
        : '2x standard stage AC quads'
    }`
  );
  lines.push('');

  lines.push(`3. CHANNEL / INPUT PATCH LIST (${plot.inputs.length} CHANNELS)`);
  if (plot.inputs.length === 0) {
    lines.push('   - No input channels configured.');
  } else {
    plot.inputs.forEach((ch, idx) => {
      const chNum = String(ch.channel || idx + 1).padStart(2, '0');
      const p48 = ch.phantom48v ? ' | +48V' : '';
      lines.push(
        `   CH ${chNum} | ${ch.source || 'TBD'} | ${ch.micOrDi || 'House Mic'} | Stand: ${ch.stand}${p48}`
      );
    });
  }

  if (plot.stageNotes?.trim()) {
    lines.push('');
    lines.push('4. PRODUCTION & CHANGEOVER NOTES');
    lines.push(`   ${plot.stageNotes.trim()}`);
  }

  return lines.join('\n');
}

function getStorageKey(bandId?: string, showId?: string): string {
  const safeBand = (bandId || 'default').replace(/[^a-zA-Z0-9_-]/g, '_');
  if (showId) {
    const safeShow = showId.replace(/[^a-zA-Z0-9_-]/g, '_');
    return `nexus_stage_plot_v1_${safeBand}_show_${safeShow}`;
  }
  return `nexus_stage_plot_v1_${safeBand}`;
}

export function hasShowStagePlotOverride(bandId?: string, showId?: string): boolean {
  if (!showId) return false;
  try {
    return Boolean(localStorage.getItem(getStorageKey(bandId, showId)));
  } catch {
    return false;
  }
}

export function loadStagePlot(bandId?: string, showId?: string): StagePlotData {
  try {
    if (showId) {
      const showRaw = localStorage.getItem(getStorageKey(bandId, showId));
      if (showRaw) {
        const parsed = JSON.parse(showRaw) as StagePlotData;
        if (parsed && Array.isArray(parsed.tokens) && Array.isArray(parsed.inputs)) {
          return parsed;
        }
      }
    }
    const masterRaw = localStorage.getItem(getStorageKey(bandId));
    if (masterRaw) {
      const parsed = JSON.parse(masterRaw) as StagePlotData;
      if (parsed && Array.isArray(parsed.tokens) && Array.isArray(parsed.inputs)) {
        return parsed;
      }
    }
  } catch {
    // fallback to default preset
  }
  return createStagePlotPreset('metal_4pc');
}

export function saveStagePlot(
  bandId: string | undefined,
  data: StagePlotData,
  showId?: string
): void {
  try {
    const payload: StagePlotData = {
      ...data,
      inputs: data.inputs.slice(0, 24).map((ch, idx) => ({ ...ch, channel: idx + 1 })),
      updatedAt: new Date().toISOString(),
    };
    localStorage.setItem(getStorageKey(bandId, showId), JSON.stringify(payload));
  } catch {
    // ignore quota errors
  }
}

export function clearShowStagePlotOverride(bandId?: string, showId?: string): void {
  if (!showId) return;
  try {
    localStorage.removeItem(getStorageKey(bandId, showId));
  } catch {
    // ignore
  }
}
