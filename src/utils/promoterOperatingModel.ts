import { readScopedStorageItem, writeScopedStorageItem } from './scopedStorage';

export type PromoterOperatingModel = 'independent' | 'venue' | 'hybrid';

export interface PromoterHomeVenueDefaults {
  home_venue_name: string;
  home_address: string;
  home_city: string;
  home_state: string;
  home_capacity: number;
  doors_time: string;
  default_production_cost: number;
}

export interface PromoterOperatingConfig {
  operating_model: PromoterOperatingModel;
  home_venue: PromoterHomeVenueDefaults;
}

export interface VenueBarMetrics {
  bar_gross_sales: number;
  use_bar_breakdown?: boolean;
  bar_draft_sales?: number;
  bar_liquor_sales?: number;
  bar_na_sales?: number;
  total_attendance?: number;
  misc_coat_check?: number;
  misc_atm_split?: number;
  misc_parking?: number;
  misc_vip_tables?: number;
  misc_rentals_sponsors?: number;
  house_staff_payroll?: number;
  bar_cogs_pct?: number;
  house_utilities_cleaning?: number;
}

export interface ComputedVenueBarPnL {
  grossBarSales: number;
  attendance: number;
  perHeadBarSpend: number;
  barCogsPct: number;
  barCogsAmount: number;
  barNet: number;
  totalMiscIncome: number;
  houseStaffPayroll: number;
  houseUtilitiesCleaning: number;
  totalHouseOperatingCosts: number;
  trueNetNightlyProfit: number;
  hasAnyData: boolean;
}

export interface FavoriteRoomPreset {
  key: string;
  name: string;
  address: string;
  city: string;
  state: string;
  capacity: number;
  doors_time: string;
  usageCount: number;
  isSaved?: boolean;
}

const OPERATING_CONFIG_STORAGE_BASE = 'nexus_promoter_operating_config_v1';
const FAVORITE_ROOMS_STORAGE_BASE = 'nexus_promoter_favorite_rooms_v1';

export const DEFAULT_HOME_VENUE_DEFAULTS: PromoterHomeVenueDefaults = {
  home_venue_name: '',
  home_address: '',
  home_city: '',
  home_state: '',
  home_capacity: 0,
  doors_time: '19:00',
  default_production_cost: 0,
};

export const EMPTY_VENUE_BAR_METRICS: VenueBarMetrics = {
  bar_gross_sales: 0,
  use_bar_breakdown: false,
  bar_draft_sales: 0,
  bar_liquor_sales: 0,
  bar_na_sales: 0,
  total_attendance: 0,
  misc_coat_check: 0,
  misc_atm_split: 0,
  misc_parking: 0,
  misc_vip_tables: 0,
  misc_rentals_sponsors: 0,
  house_staff_payroll: 0,
  bar_cogs_pct: 22,
  house_utilities_cleaning: 0,
};

const round2 = (n: number): number => Math.round((Number.isFinite(n) ? n : 0) * 100) / 100;
const nonNeg = (n: unknown): number => {
  const num = Number(n);
  return Number.isFinite(num) && num > 0 ? num : 0;
};

export function normalizeOperatingModel(raw: unknown): PromoterOperatingModel {
  const s = String(raw || '').trim().toLowerCase();
  if (s === 'venue' || s === 'in_house' || s === 'in-house' || s === 'single_venue') return 'venue';
  if (s === 'hybrid') return 'hybrid';
  return 'independent';
}

export function resolvePromoterOperatingConfig(userProfile: any): PromoterOperatingConfig {
  const userId = userProfile?.id || userProfile?.promoter_id || null;
  const meta = userProfile?.promoter_metadata || {};
  const metaHome = meta?.home_venue && typeof meta.home_venue === 'object' ? meta.home_venue : {};

  let stored: Partial<PromoterOperatingConfig> | null = null;
  try {
    const raw = readScopedStorageItem(OPERATING_CONFIG_STORAGE_BASE, userId);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') stored = parsed;
    }
  } catch {
    // ignore corrupted local storage
  }

  const storedHome = stored?.home_venue && typeof stored.home_venue === 'object' ? stored.home_venue : undefined;

  const operating_model = normalizeOperatingModel(
    meta.operating_model ?? stored?.operating_model ?? 'independent'
  );

  const home_venue_name = String(
    meta.home_venue_name ??
      storedHome?.home_venue_name ??
      metaHome.name ??
      ''
  ).trim();

  const home_address = String(
    meta.home_address ??
      storedHome?.home_address ??
      metaHome.address ??
      meta.street_address ??
      ''
  ).trim();

  const home_city = String(
    meta.home_city ??
      storedHome?.home_city ??
      metaHome.city ??
      meta.city ??
      ''
  ).trim();

  const home_state = String(
    meta.home_state ??
      storedHome?.home_state ??
      metaHome.state ??
      metaHome.state_province ??
      meta.state ??
      meta.state_province ??
      ''
  ).trim();

  const home_capacity = Math.round(
    nonNeg(
      meta.home_capacity ??
        storedHome?.home_capacity ??
        metaHome.capacity ??
        meta.capacity ??
        0
    )
  );

  const doors_time = String(
    meta.home_doors_time ??
      meta.doors_time ??
      storedHome?.doors_time ??
      metaHome.doors_time ??
      '19:00'
  ).trim() || '19:00';

  const default_production_cost = nonNeg(
    meta.home_production_cost ??
      meta.default_production_cost ??
      storedHome?.default_production_cost ??
      metaHome.default_production_cost ??
      0
  );

  return {
    operating_model,
    home_venue: {
      home_venue_name,
      home_address,
      home_city,
      home_state,
      home_capacity,
      doors_time,
      default_production_cost,
    },
  };
}

export function savePromoterOperatingConfigToStorage(
  userId: string | null | undefined,
  config: PromoterOperatingConfig
): boolean {
  const ok = writeScopedStorageItem(
    OPERATING_CONFIG_STORAGE_BASE,
    userId,
    JSON.stringify(config)
  );
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent('nexus_promoter_operating_model_changed', { detail: config })
    );
  }
  return ok;
}

/**
 * Progressive disclosure helper for Bar & Venue P&L.
 * - 'independent': always hidden
 * - 'venue': always shown
 * - 'hybrid': shown for home-venue shows, hidden when explicitly marked off-site
 */
export function shouldShowVenueBarModule(
  operatingModel: PromoterOperatingModel,
  showOrEvent?: any
): boolean {
  if (operatingModel === 'independent') return false;
  if (operatingModel === 'venue') return true;
  if (!showOrEvent) return true;
  const orig = showOrEvent.original || showOrEvent;
  const venueMode = String(orig?.venue_mode ?? showOrEvent?.venue_mode ?? '').toLowerCase();
  if (venueMode === 'offsite' || venueMode === 'off-site' || venueMode === 'third_party') {
    return false;
  }
  if (orig?.is_home_venue === false || showOrEvent?.is_home_venue === false) {
    return false;
  }
  return true;
}

export function isShowMarkedHomeVenue(
  operatingModel: PromoterOperatingModel,
  showOrEvent?: any
): boolean {
  return shouldShowVenueBarModule(operatingModel, showOrEvent);
}

export function computeVenueBarPnL(
  rawMetrics: Partial<VenueBarMetrics> | null | undefined,
  doorNet: number,
  fallbackAttendance: number = 0
): ComputedVenueBarPnL {
  const m = rawMetrics || {};
  const draft = nonNeg(m.bar_draft_sales);
  const liquor = nonNeg(m.bar_liquor_sales);
  const na = nonNeg(m.bar_na_sales);
  const breakdownSum = round2(draft + liquor + na);
  const directBar = nonNeg(m.bar_gross_sales);
  const grossBarSales = m.use_bar_breakdown && breakdownSum > 0 ? breakdownSum : directBar;

  const attendance = Math.max(
    0,
    Math.round(
      m.total_attendance !== undefined && m.total_attendance !== null && Number(m.total_attendance) > 0
        ? Number(m.total_attendance)
        : Math.max(0, Number(fallbackAttendance) || 0)
    )
  );

  const perHeadBarSpend = attendance > 0 && grossBarSales > 0 ? round2(grossBarSales / attendance) : 0;

  const barCogsPct = Math.min(100, nonNeg(m.bar_cogs_pct));
  const barCogsAmount = grossBarSales > 0 ? round2((grossBarSales * barCogsPct) / 100) : 0;
  const barNet = round2(grossBarSales - barCogsAmount);

  const totalMiscIncome = round2(
    nonNeg(m.misc_coat_check) +
      nonNeg(m.misc_atm_split) +
      nonNeg(m.misc_parking) +
      nonNeg(m.misc_vip_tables) +
      nonNeg(m.misc_rentals_sponsors)
  );

  const houseStaffPayroll = round2(nonNeg(m.house_staff_payroll));
  const houseUtilitiesCleaning = round2(nonNeg(m.house_utilities_cleaning));
  const totalHouseOperatingCosts = round2(houseStaffPayroll + houseUtilitiesCleaning);

  const safeDoorNet = Number.isFinite(doorNet) ? doorNet : 0;
  const trueNetNightlyProfit = round2(
    safeDoorNet + barNet + totalMiscIncome - totalHouseOperatingCosts
  );

  const hasAnyData =
    grossBarSales > 0 ||
    totalMiscIncome > 0 ||
    totalHouseOperatingCosts > 0;

  return {
    grossBarSales,
    attendance,
    perHeadBarSpend,
    barCogsPct,
    barCogsAmount,
    barNet,
    totalMiscIncome,
    houseStaffPayroll,
    houseUtilitiesCleaning,
    totalHouseOperatingCosts,
    trueNetNightlyProfit,
    hasAnyData,
  };
}

export function loadSavedFavoriteRooms(userId: string | null | undefined): FavoriteRoomPreset[] {
  try {
    const raw = readScopedStorageItem(FAVORITE_ROOMS_STORAGE_BASE, userId);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((r: any) => r && typeof r.name === 'string' && r.name.trim().length > 0)
      .map((r: any) => ({
        key: String(r.key || `${r.name.trim().toLowerCase()}::${String(r.city || '').trim().toLowerCase()}`),
        name: String(r.name).trim(),
        address: String(r.address || '').trim(),
        city: String(r.city || '').trim(),
        state: String(r.state || '').trim(),
        capacity: Math.round(nonNeg(r.capacity)),
        doors_time: String(r.doors_time || '19:00').trim() || '19:00',
        usageCount: Math.max(1, Math.round(nonNeg(r.usageCount) || 1)),
        isSaved: true,
      }));
  } catch {
    return [];
  }
}

export function saveFavoriteRoom(
  userId: string | null | undefined,
  room: {
    name: string;
    address?: string;
    city?: string;
    state?: string;
    capacity?: number;
    doors_time?: string;
  }
): FavoriteRoomPreset[] {
  const cleanName = String(room.name || '').trim();
  if (!cleanName) return loadSavedFavoriteRooms(userId);
  const cleanCity = String(room.city || '').trim();
  const key = `${cleanName.toLowerCase()}::${cleanCity.toLowerCase()}`;
  const existing = loadSavedFavoriteRooms(userId);
  const nextPreset: FavoriteRoomPreset = {
    key,
    name: cleanName,
    address: String(room.address || '').trim(),
    city: cleanCity,
    state: String(room.state || '').trim(),
    capacity: Math.round(nonNeg(room.capacity)),
    doors_time: String(room.doors_time || '19:00').trim() || '19:00',
    usageCount: 1,
    isSaved: true,
  };
  const merged = [
    nextPreset,
    ...existing.filter((r) => r.key !== key && r.name.toLowerCase() !== cleanName.toLowerCase()),
  ].slice(0, 16);
  writeScopedStorageItem(FAVORITE_ROOMS_STORAGE_BASE, userId, JSON.stringify(merged));
  return merged;
}

export function extractFavoriteRooms(
  shows: any[] = [],
  savedVenues: any[] = [],
  userId?: string | null
): FavoriteRoomPreset[] {
  const roomMap = new Map<string, FavoriteRoomPreset>();

  const upsert = (entry: {
    name: string;
    address?: string;
    city?: string;
    state?: string;
    capacity?: number;
    doors_time?: string;
    isSaved?: boolean;
  }) => {
    const cleanName = String(entry.name || '').trim();
    if (!cleanName) return;
    if (/^(venue tba|default venue|tba|n\/a|none|draft venue)/i.test(cleanName)) return;
    const cleanCity = String(entry.city || '').trim();
    const normKey = cleanName.toLowerCase();
    const existing = roomMap.get(normKey);
    if (existing) {
      roomMap.set(normKey, {
        ...existing,
        address: existing.address || String(entry.address || '').trim(),
        city: existing.city || cleanCity,
        state: existing.state || String(entry.state || '').trim(),
        capacity: existing.capacity || Math.round(nonNeg(entry.capacity)),
        doors_time: existing.doors_time || String(entry.doors_time || '19:00').trim() || '19:00',
        usageCount: existing.usageCount + 1,
        isSaved: Boolean(existing.isSaved || entry.isSaved),
      });
    } else {
      roomMap.set(normKey, {
        key: `${normKey}::${cleanCity.toLowerCase()}`,
        name: cleanName,
        address: String(entry.address || '').trim(),
        city: cleanCity,
        state: String(entry.state || '').trim(),
        capacity: Math.round(nonNeg(entry.capacity)),
        doors_time: String(entry.doors_time || '19:00').trim() || '19:00',
        usageCount: 1,
        isSaved: Boolean(entry.isSaved),
      });
    }
  };

  // 1. Explicitly saved rooms in scopedStorage
  loadSavedFavoriteRooms(userId).forEach((r) => upsert({ ...r, isSaved: true }));

  // 2. Non-fallback portfolio venues
  (savedVenues || []).forEach((v: any) => {
    if (!v || v.isFallback) return;
    upsert({
      name: v.name,
      address: v.address,
      city: v.city,
      state: v.state || v.state_province,
      capacity: Number(v.capacity || 0) || 0,
      doors_time: v.doors_time || '19:00',
      isSaved: true,
    });
  });

  // 3. Previously booked shows/holds
  (shows || []).forEach((s: any) => {
    const orig = s?.original || s || {};
    const vName = orig.venue_name || orig.venue || s?.venueName || s?.venue || '';
    if (!vName) return;
    upsert({
      name: vName,
      address: orig.venue_address || orig.address || '',
      city: orig.city || s?.city || '',
      state: orig.state || orig.state_province || s?.state || '',
      capacity: Number(orig.capacity || s?.capacity || 0) || 0,
      doors_time: orig.doors_time || s?.times?.doors || '19:00',
    });
  });

  return Array.from(roomMap.values())
    .sort((a, b) => {
      if (Boolean(a.isSaved) !== Boolean(b.isSaved)) return a.isSaved ? -1 : 1;
      return b.usageCount - a.usageCount;
    })
    .slice(0, 10);
}
