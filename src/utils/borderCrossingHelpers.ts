import { COUNTRIES, normalizeCountryCode } from '../constants/location';
import { Show } from '../types';

export interface BorderCrossingLeg {
  id: string;
  fromShow: Show;
  toShow: Show;
  fromCountry: string;
  toCountry: string;
  fromCountryName: string;
  toCountryName: string;
  destinationCity: string;
  gapDays: number;
  daysUntilCrossing: number;
  pillText: string;
}

export interface BorderChecklistItemDef {
  id: string;
  label: string;
  hint: string;
}

export interface GearManifestItem {
  id: string;
  description: string;
  brandModel: string;
  serialNumber: string;
  originCountry: string;
  declaredValue: number;
  quantity: number;
}

export const DEFAULT_BORDER_CHECKLIST: BorderChecklistItemDef[] = [
  {
    id: 'carnet_manifest',
    label: 'ATA Carnet / Gear Serial Manifest Printed (3 Copies)',
    hint: 'Keep signed copies in the van glovebox and tour manager binder for customs inspection.',
  },
  {
    id: 'passports',
    label: 'Passports Verified (6+ Months Validity)',
    hint: 'Confirm every band and crew member has an undamaged passport valid 6+ months beyond return.',
  },
  {
    id: 'work_permits',
    label: 'Work Permits / Visa / R100 Exemption Docs Ready',
    hint: 'Carry promoter invitation letter, deal memo, and applicable visa or R100/bar-venue exemption paperwork.',
  },
  {
    id: 'merch_invoice',
    label: 'Packed Merch Count & Commercial Invoice Prepared',
    hint: 'Declare exact unit counts, wholesale cost, and country of origin separately from band backline.',
  },
  {
    id: 'vehicle_insurance',
    label: 'Vehicle Insurance / Green Card / Cross-Border Coverage Confirmed',
    hint: 'Verify rental/van policy permits cross-border transit and includes roadside assistance.',
  },
];

export function resolveValidIso2Country(rawCountry?: string): string {
  if (!rawCountry || !rawCountry.trim()) return '';
  const normalized = normalizeCountryCode(rawCountry, '');
  if (!normalized || normalized === 'OTHER') return '';
  return /^[A-Z]{2}$/.test(normalized) ? normalized : '';
}

export function getCountryDisplayName(iso2: string): string {
  const found = COUNTRIES.find((c) => c.code === iso2);
  return found ? found.name : iso2;
}

function parseLocalMidnight(dateStr?: string): Date | null {
  if (!dateStr) return null;
  const isoPart = String(dateStr).split('T')[0];
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoPart);
  if (match) {
    const d = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
    return Number.isNaN(d.getTime()) ? null : d;
  }
  const parsed = new Date(dateStr);
  if (Number.isNaN(parsed.getTime())) return null;
  return new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate());
}

function diffCalendarDays(from: Date, to: Date): number {
  const msPerDay = 24 * 60 * 60 * 1000;
  const utcA = Date.UTC(from.getFullYear(), from.getMonth(), from.getDate());
  const utcB = Date.UTC(to.getFullYear(), to.getMonth(), to.getDate());
  return Math.round((utcB - utcA) / msPerDay);
}

function isShowArchivedOrCancelled(show: Show): boolean {
  if (show.additional_notes && String(show.additional_notes).includes('"archived":true')) {
    return true;
  }
  if (String(show.status || '').toLowerCase() === 'cancelled') {
    return true;
  }
  return false;
}

export function buildBorderPillText(params: {
  fromCountry: string;
  toCountry: string;
  daysUntilCrossing: number;
  destinationCity: string;
}): string {
  const cityUpper = (params.destinationCity || params.toCountry).trim().toUpperCase();
  let timingPart: string;
  if (params.daysUntilCrossing > 1) {
    timingPart = `${params.daysUntilCrossing} DAYS BEFORE ${cityUpper}`;
  } else if (params.daysUntilCrossing === 1) {
    timingPart = `1 DAY BEFORE ${cityUpper}`;
  } else if (params.daysUntilCrossing === 0) {
    timingPart = `CROSSING TODAY · ${cityUpper}`;
  } else {
    timingPart = `ARRIVAL ${cityUpper}`;
  }
  return `BORDER CROSSING: ${params.fromCountry} → ${params.toCountry} · ${timingPart}`;
}

export function detectBorderCrossings(
  shows: Show[],
  referenceDate: Date = new Date()
): {
  legs: BorderCrossingLeg[];
  byNextShowId: Record<string, BorderCrossingLeg>;
} {
  const eligible = (shows || [])
    .filter((s) => s && s.id && !isShowArchivedOrCancelled(s) && parseLocalMidnight(s.date))
    .sort((a, b) => {
      const da = parseLocalMidnight(a.date)!.getTime();
      const db = parseLocalMidnight(b.date)!.getTime();
      return da - db;
    });

  const legs: BorderCrossingLeg[] = [];
  const byNextShowId: Record<string, BorderCrossingLeg> = {};
  const todayMidnight = new Date(
    referenceDate.getFullYear(),
    referenceDate.getMonth(),
    referenceDate.getDate()
  );

  for (let i = 1; i < eligible.length; i++) {
    const prev = eligible[i - 1];
    const next = eligible[i];
    const fromCountry = resolveValidIso2Country(prev.country);
    const toCountry = resolveValidIso2Country(next.country);
    if (!fromCountry || !toCountry || fromCountry === toCountry) {
      continue;
    }

    const fromDate = parseLocalMidnight(prev.date)!;
    const toDate = parseLocalMidnight(next.date)!;
    const gapDays = Math.max(0, diffCalendarDays(fromDate, toDate));
    const daysUntilCrossing = diffCalendarDays(todayMidnight, toDate);
    const destinationCity =
      (next.city && next.city.trim()) ||
      (next.name && next.name.split(',')[0].trim()) ||
      getCountryDisplayName(toCountry);

    const leg: BorderCrossingLeg = {
      id: `${prev.id}__${next.id}`,
      fromShow: prev,
      toShow: next,
      fromCountry,
      toCountry,
      fromCountryName: getCountryDisplayName(fromCountry),
      toCountryName: getCountryDisplayName(toCountry),
      destinationCity,
      gapDays,
      daysUntilCrossing,
      pillText: buildBorderPillText({
        fromCountry,
        toCountry,
        daysUntilCrossing,
        destinationCity,
      }),
    };

    legs.push(leg);
    byNextShowId[next.id] = leg;
  }

  return { legs, byNextShowId };
}

function safeKeySegment(val?: string): string {
  return (val || 'default').replace(/[^a-zA-Z0-9_-]/g, '_');
}

export function loadBorderChecklist(
  bandId: string | undefined,
  legId: string
): Record<string, boolean> {
  try {
    const key = `nexus_border_checklist_v1_${safeKeySegment(bandId)}_${safeKeySegment(legId)}`;
    const raw = localStorage.getItem(key);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        return parsed as Record<string, boolean>;
      }
    }
  } catch {
    // ignore
  }
  return {};
}

export function saveBorderChecklist(
  bandId: string | undefined,
  legId: string,
  state: Record<string, boolean>
): void {
  try {
    const key = `nexus_border_checklist_v1_${safeKeySegment(bandId)}_${safeKeySegment(legId)}`;
    localStorage.setItem(key, JSON.stringify(state));
  } catch {
    // ignore
  }
}

export function loadGearManifest(bandId?: string): GearManifestItem[] {
  try {
    const key = `nexus_gear_manifest_v1_${safeKeySegment(bandId)}`;
    const raw = localStorage.getItem(key);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed as GearManifestItem[];
      }
    }
  } catch {
    // ignore
  }
  return [];
}

export function saveGearManifest(
  bandId: string | undefined,
  items: GearManifestItem[]
): void {
  try {
    const key = `nexus_gear_manifest_v1_${safeKeySegment(bandId)}`;
    localStorage.setItem(key, JSON.stringify(items));
  } catch {
    // ignore
  }
}

/**
 * Neutralize CSV formula injection (Excel/Sheets leading =, +, -, @, tab, CR)
 * and wrap per RFC-4180.
 */
export function escapeCsvCell(value: string | number | null | undefined): string {
  const raw = value === null || value === undefined ? '' : String(value);
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function exportGearManifestCsv(params: {
  bandName?: string;
  items: GearManifestItem[];
  currency: string;
  leg?: BorderCrossingLeg | null;
}): string {
  const { bandName = 'Artist', items, currency, leg } = params;
  const rows: string[][] = [
    [
      'Band / Artist',
      'Route Crossing',
      'Crossing Date',
      'Item #',
      'Item / Gear Description',
      'Brand & Model',
      'Serial Number',
      'Origin Country (ISO-2)',
      'Qty',
      `Declared Value (${currency})`,
      `Line Total (${currency})`,
    ],
  ];

  const routeStr = leg ? `${leg.fromCountry} -> ${leg.toCountry}` : 'International Tour';
  const dateStr = leg?.toShow?.date ? String(leg.toShow.date).split('T')[0] : '';

  items.forEach((item, idx) => {
    const qty = Math.max(1, Number(item.quantity) || 1);
    const unitVal = Number(item.declaredValue) || 0;
    const lineTotal = unitVal * qty;
    rows.push([
      bandName,
      routeStr,
      dateStr,
      String(idx + 1),
      item.description || '',
      item.brandModel || '',
      item.serialNumber || '',
      resolveValidIso2Country(item.originCountry) || item.originCountry || '',
      String(qty),
      unitVal.toFixed(2),
      lineTotal.toFixed(2),
    ]);
  });

  const grandTotal = items.reduce(
    (sum, item) => sum + (Number(item.declaredValue) || 0) * Math.max(1, Number(item.quantity) || 1),
    0
  );
  rows.push([
    bandName,
    routeStr,
    dateStr,
    '',
    'TOTAL DECLARED VALUE',
    '',
    '',
    '',
    String(items.reduce((sum, item) => sum + Math.max(1, Number(item.quantity) || 1), 0)),
    '',
    grandTotal.toFixed(2),
  ]);

  return rows.map((row) => row.map(escapeCsvCell).join(',')).join('\r\n');
}
