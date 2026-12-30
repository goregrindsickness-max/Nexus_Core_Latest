import { getSupabase, executeWithSchemaResilience } from '../supabase';
import {
  readScopedStorageItem,
  writeScopedStorageItem,
} from '../utils/scopedStorage';

export interface MerchPrinterReview {
  name: string;
  rating: number;
  text: string;
  date: string;
}

export interface MerchPrinterFinishedWork {
  id: string;
  url: string;
  description: string;
  submittedBy: string;
  date: string;
  likes: number;
}

export interface MerchPrinterRecord {
  id: string;
  name: string;
  company_name: string;
  email: string;
  phone: string;
  notes: string;
  rating: number;
  price_range: 'budget' | 'moderate' | 'premium';
  region: string;
  specialties: string[];
  likes: number;
  liked_by_user: boolean;
  offers_dtg: boolean;
  offers_dtf: boolean;
  max_screen_colors: number;
  reviews: MerchPrinterReview[];
  finished_works: MerchPrinterFinishedWork[];
  blacklisted?: boolean;
  blacklist_reason?: string | null;
  created_at?: string;
  creator_id?: string | null;
}

export interface StagedPrinterAssignment {
  id: string;
  alliance_id: string;
  alliance_name: string;
  printer_id: string;
  printer_name: string;
  printer_email: string;
  printer_region: string;
  staged_at: string;
}

export const MERCH_PRINTERS_STORAGE_KEY = 'nexus_core_printers';
export const CREATIVE_ALLIANCES_STORAGE_BASE = 'nexus_core_creative_alliances';
export const STAGED_ALLIANCE_PRINTERS_STORAGE_BASE = 'nexus_staged_alliance_printers_v1';

export const VENDOR_PRINTERS_TABLE = 'vendor_printers';

/**
 * Exact verified column set on live public.vendor_printers.
 * Never select nonexistent legacy columns (e.g. location, website, specialty, turnaround).
 */
export const VENDOR_PRINTERS_SELECT_COLUMNS =
  'id, company_name, email, phone, notes, rating, price_range, region, specialties, is_blacklisted, blacklist_reason, created_at, creator_id';

export const PLACEHOLDER_PHONES = new Set([
  '+1-800-555-0199',
  '+44-20-7946-0192',
  '+1-216-555-0144',
  '+1-503-555-0182',
]);

export const DEFAULT_SEEDED_PRINTERS: MerchPrinterRecord[] = [
  {
    id: 'p1',
    name: 'Apex Screenprinting & Stitch',
    company_name: 'Apex Merch Co.',
    email: 'orders@apexprints.com',
    phone: '',
    notes: 'Premium heavy tees, tour apparel, custom embroidery, and fast turnaround hoodies.',
    rating: 4.9,
    price_range: 'moderate',
    region: 'Austin, TX',
    specialties: ['T-Shirts, Hoodies, Shorts (Screen-print)', 'T-Shirts, Hoodies, Shorts (DTF/DTG)'],
    likes: 89,
    liked_by_user: false,
    offers_dtg: true,
    offers_dtf: true,
    max_screen_colors: 8,
    reviews: [
      {
        name: 'Dave G. (Bassist)',
        rating: 5,
        text: 'The best screenprinting for our US tour. Extremely fast turnaround.',
        date: '2026-05-15',
      },
      {
        name: 'Sarah L. (Tour Mgr)',
        rating: 4.8,
        text: 'Custom embroidery looks pristine, t-shirts are heavy-weight and durable.',
        date: '2026-04-20',
      },
    ],
    finished_works: [
      {
        id: 'fw_p1_1',
        url: 'https://images.unsplash.com/photo-1503342217505-b0a15ec3261c?w=500&auto=format&fit=crop&q=60',
        description: 'Double-sided vintage heavyweight tee with 6-color screen print. High resolution distress effect.',
        submittedBy: 'Apex Merch Co.',
        date: '2026-05-15',
        likes: 18,
      },
      {
        id: 'fw_p1_2',
        url: 'https://images.unsplash.com/photo-1556911220-e15b29be8c8f?w=500&auto=format&fit=crop&q=60',
        description: 'Premium heavyweight pull-over hoodie with custom gold-thread sleeve embroidery detail.',
        submittedBy: 'Sarah L. (Tour Mgr)',
        date: '2026-04-20',
        likes: 24,
      },
    ],
  },
  {
    id: 'p2',
    name: 'Classic Merch Press Ltd.',
    company_name: 'Classic Merch Ltd.',
    email: 'sales@classicmerchpress.co.uk',
    phone: '',
    notes: 'Europe & UK support. CD duplication, 180g vinyl pressings, caps, sew-on patches, and stickers.',
    rating: 4.7,
    price_range: 'premium',
    region: 'London, UK',
    specialties: [
      'Vinyl Pressing',
      'CD / Cassette Duplication',
      'Stickers (Standard/ Holographic)',
      'Vinyl Logo Stickers',
    ],
    likes: 54,
    liked_by_user: false,
    offers_dtg: false,
    offers_dtf: false,
    max_screen_colors: 6,
    reviews: [
      {
        name: 'Marcus K. (Guitar)',
        rating: 5,
        text: 'Vinyl pressing arrived right in time for the London headliner show. Exceptional! Def recommended.',
        date: '2026-05-10',
      },
    ],
    finished_works: [
      {
        id: 'fw_p2_1',
        url: 'https://images.unsplash.com/photo-1603048588665-791ca8aea617?w=500&auto=format&fit=crop&q=60',
        description: 'Split-color custom vinyl pressings. High gloss custom gatefold packaging printed perfectly.',
        submittedBy: 'Marcus K. (Guitar)',
        date: '2026-05-10',
        likes: 31,
      },
      {
        id: 'fw_p2_2',
        url: 'https://images.unsplash.com/photo-1588850561407-ed78c282e89b?w=500&auto=format&fit=crop&q=60',
        description: 'Structured custom snapback caps with 3D embroidery and custom inner tape printing.',
        submittedBy: 'Grave Digger (Tour Lead)',
        date: '2026-05-01',
        likes: 14,
      },
    ],
  },
  {
    id: 'p5',
    name: 'Cascade Pressing & Duplication',
    company_name: 'Cascade Wax Works',
    email: 'pressing@cascadewax.com',
    phone: '',
    notes: 'Dedicated 12" LP / 7" pressing plant, splatter wax runs, jewel-case CDs, and pro-dubbed ferro cassettes with OBI strips.',
    rating: 4.9,
    price_range: 'moderate',
    region: 'Portland, OR',
    specialties: ['Vinyl Pressing', 'CD / Cassette Duplication'],
    likes: 92,
    liked_by_user: false,
    offers_dtg: false,
    offers_dtf: false,
    max_screen_colors: 4,
    reviews: [
      {
        name: 'Apex Brutality HQ',
        rating: 5,
        text: 'Test pressings approved in 18 days and zero warping across 500 splatter LPs.',
        date: '2026-06-04',
      },
    ],
    finished_works: [],
  },
  {
    id: 'p3',
    name: 'Black Harbor Print Co.',
    company_name: 'Black Harbor Printing',
    email: 'sales@blackharborprint.com',
    phone: '',
    notes: 'Excellent wholesale budgets, amazing tour packages, screen printing, and custom canvas tour flags.',
    rating: 4.8,
    price_range: 'budget',
    region: 'Cleveland, OH',
    specialties: ['T-Shirts, Hoodies, Shorts (Screen-print)', 'Sublimation (Wall Flags/ Accessories)'],
    likes: 67,
    liked_by_user: false,
    offers_dtg: false,
    offers_dtf: false,
    max_screen_colors: 4,
    reviews: [
      {
        name: 'Jimmy T.',
        rating: 5,
        text: 'Best budget bundles for screenprints. Very easy to work with!',
        date: '2026-03-12',
      },
    ],
    finished_works: [
      {
        id: 'fw_p3_1',
        url: 'https://images.unsplash.com/photo-1576566588028-4147f3842f27?w=500&auto=format&fit=crop&q=60',
        description: 'Standard budget bundle tees. Screen printed front-print, extremely soft discharge ink.',
        submittedBy: 'Jimmy T.',
        date: '2026-03-12',
        likes: 9,
      },
    ],
  },
  {
    id: 'p4',
    name: 'Sticker Ninja',
    company_name: 'Sticker Ninja Corp',
    email: 'support@stickerninja.com',
    phone: '',
    notes: 'Specialists in high quality die-cut tour stickers, high-gloss holographic stickers, and patches.',
    rating: 4.9,
    price_range: 'budget',
    region: 'Portland, OR',
    specialties: ['Stickers (Standard/ Holographic)', 'Vinyl Logo Stickers'],
    likes: 104,
    liked_by_user: false,
    offers_dtg: false,
    offers_dtf: true,
    max_screen_colors: 0,
    reviews: [
      {
        name: 'Renee S.',
        rating: 5,
        text: 'Holographic stickers sold out in two nights! Top quality material.',
        date: '2026-05-02',
      },
    ],
    finished_works: [
      {
        id: 'fw_p4_1',
        url: 'https://images.unsplash.com/photo-1572375995301-3b188a101c40?w=500&auto=format&fit=crop&q=60',
        description: 'Premium laptop die-cut stickers. 100% waterproof high-gloss vinyl material.',
        submittedBy: 'Renee S.',
        date: '2026-05-02',
        likes: 42,
      },
    ],
  },
];

export function sanitizePrinterPhone(rawPhone?: unknown): string {
  const trimmed = String(rawPhone || '').trim();
  if (!trimmed || PLACEHOLDER_PHONES.has(trimmed)) return '';
  return trimmed;
}

function normalizePriceRange(raw?: unknown): 'budget' | 'moderate' | 'premium' {
  const val = String(raw || '').toLowerCase().trim();
  if (val === 'budget' || val === 'premium') return val;
  return 'moderate';
}

export function normalizeMerchPrinterRecord(
  raw: Record<string, any>,
  existing?: MerchPrinterRecord
): MerchPrinterRecord {
  const companyName = String(raw?.company_name || existing?.company_name || raw?.name || 'Print Supplier').trim();
  const repName = String(raw?.name || existing?.name || companyName).trim();
  const cleanPhone = sanitizePrinterPhone(raw?.phone !== undefined ? raw.phone : existing?.phone);
  const rawSpecialties = Array.isArray(raw?.specialties)
    ? raw.specialties
    : typeof raw?.specialties === 'string'
      ? raw.specialties.split(',').map((s: string) => s.trim()).filter(Boolean)
      : existing?.specialties || [];

  const specialties = rawSpecialties.map((s: unknown) => String(s || '').trim()).filter(Boolean);
  const isBlacklisted =
    typeof raw?.is_blacklisted === 'boolean'
      ? raw.is_blacklisted
      : typeof raw?.blacklisted === 'boolean'
        ? raw.blacklisted
        : Boolean(existing?.blacklisted);

  const parsedRating = Number(raw?.rating);
  const rating = Number.isFinite(parsedRating) && parsedRating > 0
    ? Math.min(5, Math.max(1, parsedRating))
    : existing?.rating ?? 4.8;

  const parsedMaxColors = Number(raw?.max_screen_colors);
  const maxScreenColors = Number.isFinite(parsedMaxColors) && parsedMaxColors >= 0
    ? Math.min(16, Math.round(parsedMaxColors))
    : existing?.max_screen_colors ?? 6;

  return {
    id: String(raw?.id || existing?.id || `printer_${Date.now()}`),
    name: repName,
    company_name: companyName,
    email: String(raw?.email || existing?.email || '').trim(),
    phone: cleanPhone,
    notes: String(raw?.notes ?? existing?.notes ?? '').trim(),
    rating,
    price_range: normalizePriceRange(raw?.price_range ?? existing?.price_range),
    region: String(raw?.region ?? existing?.region ?? '').trim(),
    specialties,
    likes: typeof raw?.likes === 'number' && Number.isFinite(raw.likes) ? raw.likes : existing?.likes ?? 0,
    liked_by_user: Boolean(existing?.liked_by_user ?? raw?.liked_by_user ?? false),
    offers_dtg: typeof raw?.offers_dtg === 'boolean' ? raw.offers_dtg : Boolean(existing?.offers_dtg),
    offers_dtf: typeof raw?.offers_dtf === 'boolean' ? raw.offers_dtf : Boolean(existing?.offers_dtf),
    max_screen_colors: maxScreenColors,
    reviews: Array.isArray(raw?.reviews) ? raw.reviews : existing?.reviews || [],
    finished_works: Array.isArray(raw?.finished_works) ? raw.finished_works : existing?.finished_works || [],
    blacklisted: isBlacklisted,
    blacklist_reason:
      raw?.blacklist_reason !== undefined
        ? raw.blacklist_reason
        : existing?.blacklist_reason ?? null,
    created_at: raw?.created_at || existing?.created_at,
    creator_id: raw?.creator_id !== undefined ? raw.creator_id : existing?.creator_id ?? null,
  };
}

export function loadLocalMerchPrinters(): MerchPrinterRecord[] {
  try {
    if (typeof localStorage !== 'undefined') {
      const saved = localStorage.getItem(MERCH_PRINTERS_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          const seedById = new Map(DEFAULT_SEEDED_PRINTERS.map((p) => [p.id, p]));
          const cleaned = parsed
            .filter((p) => p && typeof p === 'object')
            .map((raw) => {
              const seedFallback = seedById.get(String(raw.id || ''));
              const normalized = normalizeMerchPrinterRecord(raw, seedFallback);
              if (
                normalized.id === 'p2' &&
                !normalized.specialties.includes('Vinyl Pressing')
              ) {
                return {
                  ...normalized,
                  specialties: [
                    'Vinyl Pressing',
                    'CD / Cassette Duplication',
                    ...normalized.specialties,
                  ],
                };
              }
              return normalized;
            });

          if (!cleaned.some((p) => p.id === 'p5')) {
            const p5 = seedById.get('p5');
            if (p5) cleaned.splice(Math.min(2, cleaned.length), 0, { ...p5 });
          }

          return cleaned;
        }
      }
    }
  } catch {
    // Fall back to canonical seed dataset
  }

  return DEFAULT_SEEDED_PRINTERS.map((p) => ({
    ...p,
    specialties: [...p.specialties],
    reviews: [...p.reviews],
    finished_works: [...p.finished_works],
  }));
}

export function saveLocalMerchPrinters(printers: MerchPrinterRecord[]): void {
  try {
    if (typeof localStorage !== 'undefined') {
      const sanitized = printers.map((p) => normalizeMerchPrinterRecord(p));
      localStorage.setItem(MERCH_PRINTERS_STORAGE_KEY, JSON.stringify(sanitized));
    }
  } catch {
    // Ignore storage quota errors
  }
}

export function mergeCloudPrintersWithLocal(
  localPrinters: MerchPrinterRecord[],
  cloudRows: Record<string, any>[]
): MerchPrinterRecord[] {
  const merged = localPrinters.map((p) => ({ ...p }));
  for (const cloudRow of cloudRows || []) {
    if (!cloudRow || !cloudRow.id) continue;
    const idx = merged.findIndex((p) => p.id === cloudRow.id);
    if (idx > -1) {
      merged[idx] = normalizeMerchPrinterRecord(cloudRow, merged[idx]);
    } else {
      merged.push(normalizeMerchPrinterRecord(cloudRow));
    }
  }
  return merged;
}

/**
 * Safely checks whether a printer's region matches any stop on an active tour route.
 * Blank or whitespace-only regions never falsely match.
 */
export function isPrinterOnTourRoute(
  region: string | null | undefined,
  tourRoute: readonly string[]
): boolean {
  const trimmedRegion = String(region || '').trim().toLowerCase();
  if (!trimmedRegion || !Array.isArray(tourRoute) || tourRoute.length === 0) {
    return false;
  }
  return tourRoute.some((stop) => {
    const trimmedStop = String(stop || '').trim().toLowerCase();
    if (!trimmedStop) return false;
    return trimmedRegion.includes(trimmedStop) || trimmedStop.includes(trimmedRegion);
  });
}

export async function fetchCloudMerchPrinters(
  supabaseOverride?: any
): Promise<{ rows: Record<string, any>[]; connected: boolean }> {
  const sb = supabaseOverride ?? getSupabase();
  if (!sb) {
    return { rows: [], connected: false };
  }

  try {
    const { data, error } = await sb
      .from(VENDOR_PRINTERS_TABLE)
      .select(VENDOR_PRINTERS_SELECT_COLUMNS)
      .order('created_at', { ascending: false })
      .limit(100);

    if (error) {
      return { rows: [], connected: false };
    }

    return {
      rows: Array.isArray(data) ? data : [],
      connected: true,
    };
  } catch {
    return { rows: [], connected: false };
  }
}

export function buildVendorPrinterDbPayload(
  printer: MerchPrinterRecord,
  creatorId?: string | null
): Record<string, any> {
  const payload: Record<string, any> = {
    id: printer.id,
    company_name: printer.company_name || printer.name,
    email: printer.email || null,
    phone: sanitizePrinterPhone(printer.phone) || null,
    notes: printer.notes || null,
    rating: Number.isFinite(printer.rating) ? printer.rating : 4.8,
    price_range: normalizePriceRange(printer.price_range),
    region: printer.region || null,
    specialties: Array.isArray(printer.specialties) ? printer.specialties : [],
    is_blacklisted: Boolean(printer.blacklisted),
    blacklist_reason: printer.blacklist_reason || null,
  };

  if (creatorId) {
    payload.creator_id = creatorId;
  } else if (printer.creator_id) {
    payload.creator_id = printer.creator_id;
  }

  return payload;
}

export async function upsertMerchPrinterToCloud(
  printer: MerchPrinterRecord,
  supabaseOverride?: any
): Promise<boolean> {
  const sb = supabaseOverride ?? getSupabase();
  if (!sb) return false;

  let creatorId: string | null = printer.creator_id || null;
  try {
    const sessionRes = await sb.auth?.getSession?.();
    const uid = sessionRes?.data?.session?.user?.id;
    if (uid) creatorId = uid;
  } catch {
    // Ignore session lookup failures
  }

  const dbPayload = buildVendorPrinterDbPayload(printer, creatorId);

  try {
    const res = await executeWithSchemaResilience(
      async (payload) => await sb.from(VENDOR_PRINTERS_TABLE).upsert([payload]),
      dbPayload
    );
    return !res?.error;
  } catch {
    return false;
  }
}

export async function deleteMerchPrinterFromCloud(
  printerId: string,
  supabaseOverride?: any
): Promise<boolean> {
  const sb = supabaseOverride ?? getSupabase();
  if (!sb || !printerId) return false;

  try {
    const { error } = await sb.from(VENDOR_PRINTERS_TABLE).delete().eq('id', printerId);
    return !error;
  } catch {
    return false;
  }
}

export function loadScopedCreativeAlliances(userId?: string | null): any[] {
  try {
    const scopedRaw = readScopedStorageItem(CREATIVE_ALLIANCES_STORAGE_BASE, userId);
    if (scopedRaw) {
      const parsed = JSON.parse(scopedRaw);
      if (Array.isArray(parsed)) return parsed;
    }
    if (typeof localStorage !== 'undefined') {
      const legacyRaw = localStorage.getItem(CREATIVE_ALLIANCES_STORAGE_BASE);
      if (legacyRaw) {
        const parsed = JSON.parse(legacyRaw);
        if (Array.isArray(parsed)) return parsed;
      }
    }
  } catch {
    // Ignore parse errors
  }
  return [];
}

export function loadStagedAlliancePrinters(
  userId?: string | null
): StagedPrinterAssignment[] {
  try {
    const raw = readScopedStorageItem(STAGED_ALLIANCE_PRINTERS_STORAGE_BASE, userId);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {
    // Ignore parse errors
  }
  return [];
}

export function persistStagedAlliancePrinterAssignment(
  params: {
    allianceId: string;
    allianceName: string;
    printer: MerchPrinterRecord;
  },
  userId?: string | null
): { assignment: StagedPrinterAssignment; allAssignments: StagedPrinterAssignment[] } {
  const assignment: StagedPrinterAssignment = {
    id: `stage_${Date.now()}`,
    alliance_id: params.allianceId,
    alliance_name: params.allianceName,
    printer_id: params.printer.id,
    printer_name: params.printer.company_name || params.printer.name,
    printer_email: params.printer.email,
    printer_region: params.printer.region,
    staged_at: new Date().toISOString(),
  };

  const existing = loadStagedAlliancePrinters(userId);
  const filtered = existing.filter(
    (entry) =>
      !(
        entry.alliance_id === assignment.alliance_id &&
        entry.printer_id === assignment.printer_id
      )
  );
  const allAssignments = [assignment, ...filtered];
  writeScopedStorageItem(
    STAGED_ALLIANCE_PRINTERS_STORAGE_BASE,
    userId,
    JSON.stringify(allAssignments)
  );

  // Also stamp the staged supplier reference onto the scoped Creative Alliance cache if present
  try {
    const alliances = loadScopedCreativeAlliances(userId);
    if (alliances.length > 0 && params.allianceId) {
      let mutated = false;
      const updated = alliances.map((a) => {
        if (String(a?.id || '') === String(params.allianceId)) {
          mutated = true;
          return {
            ...a,
            staged_printer: {
              printer_id: assignment.printer_id,
              printer_name: assignment.printer_name,
              printer_email: assignment.printer_email,
              printer_region: assignment.printer_region,
              staged_at: assignment.staged_at,
            },
          };
        }
        return a;
      });
      if (mutated) {
        writeScopedStorageItem(
          CREATIVE_ALLIANCES_STORAGE_BASE,
          userId,
          JSON.stringify(updated)
        );
      }
    }
  } catch {
    // Non-fatal cache enrichment
  }

  return { assignment, allAssignments };
}

export const PENDING_PRINTER_REORDER_STORAGE_KEY = 'nexus_pending_printer_reorder_v1';

/**
 * Extracts deduplicated upcoming show city/region strings from a band or promoter's show list
 * for real tour-proximity sorting (replaces any hardcoded tour route fallback).
 */
export function extractUpcomingTourCities(
  shows?: ReadonlyArray<Record<string, any>> | null,
  referenceDateIso?: string
): string[] {
  if (!Array.isArray(shows) || shows.length === 0) return [];

  const todayIso = (referenceDateIso || new Date().toISOString()).slice(0, 10);
  const seen = new Set<string>();
  const cities: string[] = [];

  for (const show of shows) {
    if (!show || typeof show !== 'object') continue;
    const statusLower = String(show.status || '').toLowerCase();
    if (show.is_canceled || statusLower === 'canceled' || statusLower === 'cancelled') {
      continue;
    }

    const rawDate = String(show.date || show.show_date || '').trim();
    const datePrefix = rawDate.length >= 10 ? rawDate.slice(0, 10) : '';
    if (datePrefix && /^\d{4}-\d{2}-\d{2}$/.test(datePrefix) && datePrefix < todayIso) {
      continue;
    }

    const cityPart = String(show.city || show.venue_city || '').trim();
    const statePart = String(show.state || show.venue_state || show.region || '').trim();
    const locationPart = String(show.location || '').trim();

    let candidate = '';
    if (cityPart && statePart) {
      const escapedState = statePart.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const alreadyHasState = new RegExp(`(?:,|\\s)${escapedState}$`, 'i').test(cityPart);
      candidate = alreadyHasState ? cityPart : `${cityPart}, ${statePart}`;
    } else if (cityPart) {
      candidate = cityPart;
    } else if (locationPart) {
      candidate = locationPart;
    }

    const normalized = candidate.trim();
    if (!normalized) continue;
    const key = normalized.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      cities.push(normalized);
    }
  }

  return cities;
}

/**
 * Infers the best matching MerchandisePrintersView specialty filter for a given inventory item.
 */
export function resolveSpecialtyForInventoryItem(
  item?: { name?: string; item_type?: string; category?: string } | null
): string {
  if (!item) return 'All';
  const haystack = `${item.name || ''} ${item.item_type || ''} ${item.category || ''}`.toLowerCase();

  if (/\b(vinyl|lp|7"|12"|wax|record)\b/.test(haystack)) {
    return 'Vinyl Pressing';
  }
  if (/\b(cd|cassette|tape|album|ep|music|media)\b/.test(haystack)) {
    return 'CD / Cassette Duplication';
  }
  if (/\b(sticker|decal|patch|pin)\b/.test(haystack)) {
    return 'Stickers (Standard/ Holographic)';
  }
  if (/\b(flag|banner|tapestry|poster|sublimation)\b/.test(haystack)) {
    return 'Sublimation (Wall Flags/ Accessories)';
  }
  if (/\b(tee|t-shirt|shirt|hoodie|sweater|crewneck|short|apparel|merch|garment|longsleeve)\b/.test(haystack)) {
    return 'T-Shirts, Hoodies, Shorts (Screen-print)';
  }

  return 'All';
}

export interface ReorderQuoteBriefParams {
  itemName: string;
  remainingStock: number;
  quantity: number;
  supplierName?: string;
  formatSpec?: string;
  printColors?: string;
  deadlineDate?: string;
}

/**
 * Formats a clean, ready-to-send or ready-to-paste quote brief for email, Gmail, WhatsApp, or DMs.
 */
export function buildReorderQuoteBrief(params: ReorderQuoteBriefParams): string {
  const {
    itemName,
    remainingStock,
    quantity,
    supplierName,
    formatSpec,
    printColors,
    deadlineDate,
  } = params;

  const greeting = supplierName ? `Hi ${supplierName} team,` : 'Hi,';
  const lines: string[] = [
    greeting,
    '',
    `We are running low on "${itemName}" (${remainingStock} units remaining) and would like a quote for a restock run of ${quantity} units.`,
  ];

  const specLines: string[] = [];
  if (formatSpec && formatSpec.trim()) {
    specLines.push(`- Garment / Format: ${formatSpec.trim()}`);
  }
  if (printColors && printColors.trim()) {
    specLines.push(`- Print Colors / Finish: ${printColors.trim()}`);
  }
  if (deadlineDate && deadlineDate.trim()) {
    specLines.push(`- Target Deadline: ${deadlineDate.trim()}`);
  }

  if (specLines.length > 0) {
    lines.push('', 'Production Specs:', ...specLines);
  }

  lines.push('', 'Please let us know unit pricing, setup fees, and current turnaround. Cheers!');
  return lines.join('\n');
}

export function stagePendingPrinterReorderIntent(item: Record<string, any>): void {
  try {
    if (typeof sessionStorage !== 'undefined' && item && item.id) {
      sessionStorage.setItem(PENDING_PRINTER_REORDER_STORAGE_KEY, JSON.stringify(item));
    }
  } catch {
    // Ignore storage restriction errors
  }
}

export function consumePendingPrinterReorderIntent(): Record<string, any> | null {
  try {
    if (typeof sessionStorage !== 'undefined') {
      const raw = sessionStorage.getItem(PENDING_PRINTER_REORDER_STORAGE_KEY);
      if (raw) {
        sessionStorage.removeItem(PENDING_PRINTER_REORDER_STORAGE_KEY);
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object' && parsed.id) {
          return parsed;
        }
      }
    }
  } catch {
    // Ignore parse errors
  }
  return null;
}

export interface LabelWarehouseNormalizationInput {
  catalogReleases?: Record<string, any[]>;
  catalogApparel?: Record<string, any[]>;
  labelRosterData?: Array<{ id?: string; name?: string }>;
  labelDisplayName?: string;
  podItems?: Record<string, boolean>;
}

/**
 * Normalizes a Label's physical warehouse releases (vinyl/CD/cassette) and apparel into
 * canonical InventoryItem[] records for MerchandisePrintersView low-stock restocking.
 */
export function normalizeLabelWarehouseToInventoryItems(
  input: LabelWarehouseNormalizationInput
): Array<{
  id: string;
  band_id: string;
  name: string;
  image_url: string;
  item_type: string;
  status: 'Critical' | 'Warning' | 'Healthy';
  price: number;
  table_stock: number;
  van_stock: number;
  low_threshold: number;
  initial_batch_size: number;
}> {
  const {
    catalogReleases = {},
    catalogApparel = {},
    labelRosterData = [],
    labelDisplayName = 'Label',
    podItems = {},
  } = input || {};

  const items: Array<{
    id: string;
    band_id: string;
    name: string;
    image_url: string;
    item_type: string;
    status: 'Critical' | 'Warning' | 'Healthy';
    price: number;
    table_stock: number;
    van_stock: number;
    low_threshold: number;
    initial_batch_size: number;
  }> = [];

  Object.entries(catalogReleases || {}).forEach(([bandId, releases]) => {
    const band = labelRosterData.find((b) => b?.id === bandId);
    const bandName = band?.name || labelDisplayName;
    (Array.isArray(releases) ? releases : []).forEach((release: any) => {
      if (!release || !release.id || podItems[release.id]) return;
      const vinylQty = Number(release.formats?.vinyl?.warehouse_qty ?? 0) || 0;
      const cdQty = Number(release.formats?.cd?.warehouse_qty ?? 0) || 0;
      const cassetteQty = Number(release.formats?.cassette?.warehouse_qty ?? 0) || 0;
      const totalQty = vinylQty + cdQty + cassetteQty;

      let itemType = 'MUSIC';
      if (release.formats?.vinyl && (vinylQty > 0 || (!release.formats?.cd && !release.formats?.cassette))) {
        itemType = 'Vinyl / LP';
      } else if (release.formats?.cd && (cdQty > 0 || !release.formats?.cassette)) {
        itemType = 'CD';
      } else if (release.formats?.cassette) {
        itemType = 'Cassette';
      }

      const rawTitle = String(release.title || release.name || 'Untitled Release').trim();
      const displayName = bandName && !rawTitle.toLowerCase().includes(bandName.toLowerCase())
        ? `${rawTitle} (${bandName})`
        : rawTitle;

      items.push({
        id: String(release.id),
        band_id: bandId,
        name: displayName,
        image_url: release.coverImage || release.coverUrl || release.cover_url || release.image_url || '',
        item_type: itemType,
        status: totalQty <= 10 ? 'Critical' : totalQty <= 20 ? 'Warning' : 'Healthy',
        price: Number(release.price) || 10.0,
        table_stock: 0,
        van_stock: totalQty,
        low_threshold: 10,
        initial_batch_size: 100,
      });
    });
  });

  Object.entries(catalogApparel || {}).forEach(([bandId, apparelList]) => {
    const band = labelRosterData.find((b) => b?.id === bandId);
    const bandName = band?.name || labelDisplayName;
    (Array.isArray(apparelList) ? apparelList : []).forEach((apparel: any) => {
      if (!apparel || !apparel.id || podItems[apparel.id]) return;
      const totalQty = Number(apparel.warehouse_qty) || 0;
      const rawTitle = String(apparel.title || apparel.name || 'Label Apparel').trim();
      const displayName = bandName && !rawTitle.toLowerCase().includes(bandName.toLowerCase())
        ? `${rawTitle} (${bandName})`
        : rawTitle;

      items.push({
        id: String(apparel.id),
        band_id: bandId,
        name: displayName,
        image_url: apparel.image_url || '',
        item_type: 'Apparel',
        status: totalQty <= 10 ? 'Critical' : totalQty <= 20 ? 'Warning' : 'Healthy',
        price: Number(apparel.price) || 25.0,
        table_stock: 0,
        van_stock: totalQty,
        low_threshold: 10,
        initial_batch_size: 100,
      });
    });
  });

  return items;
}

/**
 * Normalizes Promoter Storefront merch/poster catalog items into InventoryItem[]
 * so low-stock posters, tees, and bundles work inside MerchandisePrintersView.
 */
export function normalizePromoterMerchToInventoryItems(
  merchItems?: ReadonlyArray<{
    id: string;
    name: string;
    category?: string;
    price?: number;
    stock?: number;
    imageUrl?: string;
  }> | null
): Array<{
  id: string;
  name: string;
  image_url: string;
  item_type: string;
  status: 'Critical' | 'Warning' | 'Healthy';
  price: number;
  table_stock: number;
  van_stock: number;
  low_threshold: number;
  initial_batch_size: number;
}> {
  if (!Array.isArray(merchItems)) return [];
  return merchItems
    .filter((m) => m && m.id && m.name)
    .map((item) => {
      const stock = Math.max(0, Number(item.stock) || 0);
      const cat = String(item.category || '').toLowerCase();
      const itemType =
        cat === 'poster'
          ? 'Poster / Print'
          : cat === 'apparel'
            ? 'Apparel'
            : cat === 'bundle'
              ? 'VIP Bundle'
              : 'Accessory';

      return {
        id: String(item.id),
        name: String(item.name).trim(),
        image_url: item.imageUrl || '',
        item_type: itemType,
        status: stock <= 10 ? 'Critical' : stock <= 15 ? 'Warning' : 'Healthy',
        price: Number(item.price) || 0,
        table_stock: stock,
        van_stock: 0,
        low_threshold: 10,
        initial_batch_size: 100,
      };
    });
}


