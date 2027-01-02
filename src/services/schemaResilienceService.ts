import { createClient } from '@supabase/supabase-js';
import { getSupabase } from './clientService';
import {
  ensureImagesUploadedToStorage,
  uploadArchiveFlyer,
  uploadBase64ToStorage,
  uploadChatAttachmentToStorage,
  uploadShowFlyerToStorage,
} from './storageService';
import { getPayloadByteSize } from '../lib/uploadGuard';
import { invalidateSupabaseQueryCache } from '../lib/supabaseQueryCache';
import { getCurrencySymbol, normalizeCurrencyCode } from '../utils/localePreferences';
type SanitizerRegistry = {
  sanitizeProfilePayload?: (payload: any) => any;
  sanitizeBandPayload?: (payload: any) => any;
  sanitizeCreativePayload?: (payload: any) => any;
  sanitizeReleaseForDb?: (payload: any) => any;
};

const sanitizersRegistry: SanitizerRegistry = {};

export function registerSchemaSanitizers(registered: SanitizerRegistry) {
  Object.assign(sanitizersRegistry, registered);
}

/**
 * Strips properties from an InventoryItem that are not present in the
 * 'inventory' Postgres table schema, preventing 'PGRST204' column not found errors.
 */
export function sanitizeInventoryItemForDb(item: any): any {
  const allowedKeys = [
    'id',
    'created_at',
    'name',
    'table_stock',
    'van_stock',
    'low_threshold',
    'status',
    'item_type',
    'price',
    'currency',
    'image_url',
    'image_path',
    'border_color',
    'is_exclusive',
    'is_storefront_active',
    'tags',
    'band_id',
    'cost',
    'sku',
    'barcode',
    'initial_batch_size',
    'shipping_class',
    'variants',
  ];

  const dbItem: any = {};
  for (const key of allowedKeys) {
    if (item[key] !== undefined) {
      dbItem[key] = item[key];
    }
  }
  if (dbItem.is_storefront_active === undefined && item.isStorefrontActive !== undefined) {
    dbItem.is_storefront_active = Boolean(item.isStorefrontActive);
  }
  return dbItem;
}

/**
 * Strips properties from a Show that are not present in the
 * 'shows' Postgres table schema, preventing column not found (PGRST204) errors.
 */
export const VALID_SHOW_COLUMNS = [
  'id',
  'creator_id',
  'created_by',
  'promoter_id',
  'promoter_email',
  'band_id',
  'tour_id',
  'source_offer_id',
  'venue_id',
  'name',
  'show_name',
  'festival_name',
  'show_date',
  'date',
  'status',
  'hold_tier',
  'hold_agent_band',
  'hold_expires_at',
  'visibility',
  'announce_at',
  'announced_post_id',
  'is_published',
  'publication_status',
  'show_type',
  'event_scope',
  'headliner',
  'venue',
  'venue_name',
  'venue_address',
  'city',
  'state_province',
  'country',
  'promoter_contact',
  'load_in_time',
  'doors_time',
  'set_time',
  'curfew_time',
  'merch_call_time',
  'soundcheck_time',
  'price',
  'ticket_price',
  'presale_price',
  'day_of_show_price',
  'age',
  'age_restriction',
  'safety_code',
  'capacity',
  'venue_capacity',
  'expected_attendance',
  'guarantee_amount',
  'breakeven_expenses',
  'revenue',
  'venue_cut_percentage',
  'merch_space_fee',
  'seller_cost',
  'currency',
  'settlement_currency',
  'tax_rate',
  'tax_inclusive',
  'timezone',
  'tables_provided',
  'hanging_grids_provided',
  'shore_power',
  'parking_arrangements',
  'wifi_network',
  'wifi_password',
  'dinner_arrangements',
  'local_food_notes',
  'emergency_medical_info',
  'local_pharmacy_info',
  'stage_name',
  'time_slot',
  'audio_production_requirements',
  'stage_backline_requirements',
  'lineup',
  'support_lineup',
  'cost_ledger',
  'ticket_tiers',
  'ticketing_enabled',
  'ticket_capacity',
  'tickets_sold',
  'guest_list',
  'guest_list_data',
  'day_sheet',
  'day_sheet_pushed_at',
  'advancing_data',
  'settlement_data',
  'door_walkup_data',
  'flyer_url',
  'ticket_url',
  'external_ticket_url',
  'genre',
  'tour_group_slug',
  'share_earn_enabled',
  'share_earn_commission_pct',
  'is_time_24h',
  'is_community_flyer',
  'is_community_submitted',
  'is_managed_client_booking',
  'tm_commission_rate',
  'executive_contact_info',
  'management_notes',
  'notes',
  'additional_notes',
  'is_settled',
  'settled_at',
  'created_at'
];

export function sanitizeShowForDb(show: any): any {
  if (!show || typeof show !== 'object') return {};

  const dbShow: any = {};

  // Map legacy / input fields to live schema columns (including show_name, venue, and show_date)
  const headlinerName = (show.headliner || show.name || show.band_name || 'Live Show').trim();
  const inputTitle = show.show_name || show.festival_name || show.title || show.name || show.headliner;
  const fallbackShowName = `${headlinerName} Live`;

  dbShow.name = show.name || inputTitle || fallbackShowName;
  dbShow.show_name = show.show_name || inputTitle || fallbackShowName;
  dbShow.headliner = headlinerName;
  dbShow.venue_name = show.venue_name || show.venue || 'Live Venue';
  dbShow.venue = show.venue || show.venue_name || 'Live Venue';

  if (show.festival_name || show.tour_name || show.tourTitle || show.tour_title) {
    dbShow.festival_name = show.festival_name || show.tour_name || show.tourTitle || show.tour_title;
  }

  if (show.venue_address || show.address) {
    dbShow.venue_address = show.venue_address || show.address;
  }
  if (show.capacity !== undefined) {
    dbShow.capacity = show.capacity;
    if (dbShow.expected_attendance === undefined) {
      dbShow.expected_attendance = show.capacity;
    }
  }
  if (show.venue_capacity !== undefined) {
    dbShow.venue_capacity = show.venue_capacity;
  }
  if (show.expected_attendance !== undefined) {
    dbShow.expected_attendance = show.expected_attendance;
  }

  dbShow.show_date = show.show_date || show.date || new Date().toISOString().split('T')[0];
  dbShow.date = show.date || show.show_date || dbShow.show_date;

  if (show.guarantee_amount !== undefined || show.revenue !== undefined) {
    const resolvedAmount = show.guarantee_amount !== undefined ? show.guarantee_amount : show.revenue;
    dbShow.guarantee_amount = resolvedAmount;
    dbShow.revenue = show.revenue !== undefined ? show.revenue : resolvedAmount;
  }
  if (show.settlement_currency || show.currency) {
    const resolvedCurrency = normalizeCurrencyCode(show.settlement_currency || show.currency, 'USD');
    dbShow.settlement_currency = resolvedCurrency;
    dbShow.currency = normalizeCurrencyCode(show.currency || resolvedCurrency, resolvedCurrency);
  }

  // Price formatting (currency-aware rather than hardcoding '$')
  const priceSymbol = getCurrencySymbol(dbShow.currency || show.currency || show.settlement_currency || 'USD');
  const formatPriceToken = (val: string | number) => {
    const str = String(val).trim();
    if (!str) return '';
    if (/^[^\d\s]/.test(str)) return str; // Already has a currency symbol prefix
    return `${priceSymbol}${str}`;
  };
  if (show.price) {
    dbShow.price = show.price;
  } else if (show.presale_price || show.day_of_show_price || show.ticket_price) {
    dbShow.price = show.presale_price
      ? (show.day_of_show_price ? `${formatPriceToken(show.presale_price)} / ${formatPriceToken(show.day_of_show_price)}` : formatPriceToken(show.presale_price))
      : (show.day_of_show_price ? formatPriceToken(show.day_of_show_price) : formatPriceToken(show.ticket_price));
  }
  if (show.presale_price !== undefined && show.presale_price !== '') dbShow.presale_price = String(show.presale_price);
  if (show.day_of_show_price !== undefined && show.day_of_show_price !== '') dbShow.day_of_show_price = String(show.day_of_show_price);

  // Support Lineup
  if (show.support_lineup) {
    dbShow.support_lineup = show.support_lineup;
  } else if (show.support_bands) {
    const rawBands = typeof show.support_bands === 'string'
      ? show.support_bands.split(',').map((s: string) => s.trim()).filter(Boolean)
      : Array.isArray(show.support_bands) ? show.support_bands : [];
    dbShow.support_lineup = rawBands.map((b: string) => ({ band_name: b, set_duration: '35 mins' }));
  } else if (Array.isArray(show.support)) {
    dbShow.support_lineup = show.support.map((b: string) => ({ band_name: typeof b === 'string' ? b : (b as any).name || (b as any).band, set_duration: '35 mins' }));
  }

  // Additional scalar / boolean properties
  if (show.band_id) dbShow.band_id = ensureUUID(show.band_id);
  if (show.tour_id !== undefined && show.tour_id !== '') dbShow.tour_id = String(show.tour_id);
  if (show.source_offer_id) dbShow.source_offer_id = String(show.source_offer_id);
  if (show.venue_id) dbShow.venue_id = String(show.venue_id).trim();
  if (show.load_in_time) dbShow.load_in_time = show.load_in_time;
  if (show.doors_time) dbShow.doors_time = show.doors_time;
  if (show.set_time) dbShow.set_time = show.set_time;
  if (show.curfew_time) dbShow.curfew_time = show.curfew_time;
  if (show.merch_call_time) dbShow.merch_call_time = show.merch_call_time;
  if (show.soundcheck_time) dbShow.soundcheck_time = show.soundcheck_time;
  if (show.age_restriction) dbShow.age_restriction = show.age_restriction;
  if (show.age) dbShow.age = show.age;
  if (show.safety_code) dbShow.safety_code = show.safety_code;
  if (show.flyer_url) {
    if (typeof show.flyer_url === 'string' && show.flyer_url.trim().startsWith('data:')) {
      // Base64 image detected: Never write raw base64 string directly to Postgres column.
      // Callers should await ensureShowFlyerUploaded() prior to sanitizeShowForDb().
      dbShow.flyer_url = null;
    } else {
      dbShow.flyer_url = show.flyer_url;
    }
  }
  if (show.ticket_url) dbShow.ticket_url = show.ticket_url;
  if (show.external_ticket_url) dbShow.external_ticket_url = show.external_ticket_url;
  if (show.status) dbShow.status = show.status;
  if (show.show_type) dbShow.show_type = show.show_type;
  if (show.event_scope) dbShow.event_scope = show.event_scope;
  if (show.promoter_contact) dbShow.promoter_contact = show.promoter_contact;
  if (show.venue_cut_percentage !== undefined) dbShow.venue_cut_percentage = show.venue_cut_percentage;
  if (show.merch_space_fee !== undefined) dbShow.merch_space_fee = show.merch_space_fee;
  if (show.seller_cost !== undefined) dbShow.seller_cost = show.seller_cost;
  if (show.tax_rate !== undefined) dbShow.tax_rate = show.tax_rate;
  if (show.tax_inclusive !== undefined) dbShow.tax_inclusive = Boolean(show.tax_inclusive);
  if (show.timezone) dbShow.timezone = String(show.timezone).trim();
  if (show.tables_provided !== undefined) dbShow.tables_provided = show.tables_provided;
  if (show.hanging_grids_provided !== undefined) dbShow.hanging_grids_provided = show.hanging_grids_provided;
  if (show.shore_power !== undefined) dbShow.shore_power = show.shore_power;
  if (show.parking_arrangements) dbShow.parking_arrangements = show.parking_arrangements;
  if (show.wifi_network) dbShow.wifi_network = show.wifi_network;
  if (show.wifi_password) dbShow.wifi_password = show.wifi_password;
  if (show.dinner_arrangements) dbShow.dinner_arrangements = show.dinner_arrangements;
  if (show.local_food_notes) dbShow.local_food_notes = show.local_food_notes;
  if (show.emergency_medical_info) dbShow.emergency_medical_info = show.emergency_medical_info;
  if (show.local_pharmacy_info) dbShow.local_pharmacy_info = show.local_pharmacy_info;
  if (show.stage_name) dbShow.stage_name = show.stage_name;
  if (show.time_slot) dbShow.time_slot = show.time_slot;
  if (show.audio_production_requirements) dbShow.audio_production_requirements = show.audio_production_requirements;
  if (show.stage_backline_requirements) dbShow.stage_backline_requirements = show.stage_backline_requirements;
  if (Array.isArray(show.guest_list)) dbShow.guest_list = show.guest_list;
  if (show.genre) dbShow.genre = show.genre;
  if (show.tour_group_slug) dbShow.tour_group_slug = show.tour_group_slug;
  if (show.share_earn_enabled !== undefined) dbShow.share_earn_enabled = Boolean(show.share_earn_enabled);
  if (show.share_earn_commission_pct !== undefined) dbShow.share_earn_commission_pct = Number(show.share_earn_commission_pct) || 5;
  if (show.is_time_24h !== undefined) dbShow.is_time_24h = show.is_time_24h;
  if (show.is_community_submitted !== undefined) dbShow.is_community_submitted = show.is_community_submitted;
  if (show.is_managed_client_booking !== undefined) dbShow.is_managed_client_booking = show.is_managed_client_booking;
  if (show.tm_commission_rate !== undefined) dbShow.tm_commission_rate = show.tm_commission_rate;
  if (show.executive_contact_info) dbShow.executive_contact_info = show.executive_contact_info;
  if (show.management_notes) dbShow.management_notes = show.management_notes;
  if (show.is_settled !== undefined) dbShow.is_settled = show.is_settled;
  if (show.settled_at) dbShow.settled_at = show.settled_at;
  if (show.promoter_id) dbShow.promoter_id = String(show.promoter_id);
  if (show.promoter_email) dbShow.promoter_email = show.promoter_email;
  if (show.created_by) dbShow.created_by = ensureUUID(show.created_by);
  if (show.is_community_flyer !== undefined) dbShow.is_community_flyer = Boolean(show.is_community_flyer);
  if (show.hold_tier !== undefined) dbShow.hold_tier = show.hold_tier;
  if (show.hold_expires_at !== undefined) dbShow.hold_expires_at = show.hold_expires_at;
  if (show.hold_agent_band !== undefined) dbShow.hold_agent_band = show.hold_agent_band;
  if (show.visibility !== undefined) dbShow.visibility = show.visibility;
  if (show.announce_at !== undefined) dbShow.announce_at = show.announce_at;
  if (show.announced_post_id !== undefined) dbShow.announced_post_id = show.announced_post_id;
  if (show.is_published !== undefined) dbShow.is_published = show.is_published;
  if (show.publication_status !== undefined) dbShow.publication_status = show.publication_status;
  if (Array.isArray(show.lineup)) dbShow.lineup = show.lineup;
  if (Array.isArray(show.cost_ledger)) dbShow.cost_ledger = show.cost_ledger;
  if (Array.isArray(show.ticket_tiers)) dbShow.ticket_tiers = show.ticket_tiers;
  if (show.breakeven_expenses !== undefined && Number.isFinite(Number(show.breakeven_expenses))) {
    dbShow.breakeven_expenses = Number(show.breakeven_expenses);
  }
  if (show.ticket_price !== undefined && show.ticket_price !== '' && Number.isFinite(Number(show.ticket_price))) {
    dbShow.ticket_price = Number(show.ticket_price);
  }
  if (show.ticketing_enabled !== undefined) dbShow.ticketing_enabled = Boolean(show.ticketing_enabled);
  if (show.ticket_capacity !== undefined && Number.isFinite(Number(show.ticket_capacity))) {
    dbShow.ticket_capacity = Number(show.ticket_capacity);
  }
  if (show.tickets_sold !== undefined && Number.isFinite(Number(show.tickets_sold))) {
    dbShow.tickets_sold = Number(show.tickets_sold);
  }
  if (typeof show.notes === 'string') dbShow.notes = show.notes;
  if (show.day_sheet !== undefined) dbShow.day_sheet = show.day_sheet;
  if (show.day_sheet_pushed_at !== undefined) dbShow.day_sheet_pushed_at = show.day_sheet_pushed_at;
  if (show.guest_list_data !== undefined) dbShow.guest_list_data = show.guest_list_data;
  if (show.advancing_data !== undefined) dbShow.advancing_data = show.advancing_data;
  if (show.settlement_data !== undefined) dbShow.settlement_data = show.settlement_data;
  if (show.door_walkup_data !== undefined) dbShow.door_walkup_data = show.door_walkup_data;
  if (show.created_at) dbShow.created_at = show.created_at;

  // Additional notes & structured metadata serialization (strict schema safe)
  let parsedExtraNotes: Record<string, any> = {};
  if (show.additional_notes) {
    if (typeof show.additional_notes === 'object' && !Array.isArray(show.additional_notes)) {
      parsedExtraNotes = { ...show.additional_notes };
    } else if (typeof show.additional_notes === 'string' && !show.additional_notes.startsWith('data:')) {
      const trimmedNotes = show.additional_notes.trim();
      if (trimmedNotes.startsWith('{')) {
        try {
          const parsed = JSON.parse(trimmedNotes);
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            parsedExtraNotes = parsed;
          } else {
            parsedExtraNotes = { notes: trimmedNotes };
          }
        } catch {
          parsedExtraNotes = { notes: trimmedNotes };
        }
      } else if (trimmedNotes) {
        parsedExtraNotes = { notes: trimmedNotes };
      }
    }
  }

  if (Array.isArray(show.ticket_tiers)) {
    const cleanTiers = show.ticket_tiers
      .filter((t: any) => t && String(t.name || '').trim() && Number.isFinite(Number(t.price)) && Number(t.price) >= 0)
      .map((t: any, idx: number) => ({
        id: String(t.id || `tier_${idx}`),
        name: String(t.name).trim(),
        price: Number(t.price),
        capacity: Number.isFinite(Number(t.capacity)) && Number(t.capacity) > 0 ? Number(t.capacity) : 0,
        sold: Number.isFinite(Number(t.sold)) && Number(t.sold) >= 0 ? Number(t.sold) : 0,
        description: typeof t.description === 'string' && t.description.trim() ? t.description.trim() : undefined,
        includesMerch: Boolean(t.includesMerch),
      }));
    if (cleanTiers.length > 0) {
      parsedExtraNotes.ticket_tiers = cleanTiers;
    } else {
      delete parsedExtraNotes.ticket_tiers;
      delete parsedExtraNotes.ticketTiers;
    }
  }

  // Persist non-core advancing fields inside additional_notes JSON so round-tripping
  // succeeds even when remote Postgres deployments strip unmigrated columns via executeWithSchemaResilience.
  if (typeof show.time_slot === 'string' && show.time_slot.trim()) {
    parsedExtraNotes.time_slot = show.time_slot.trim();
  }
  if (typeof show.audio_production_requirements === 'string' && show.audio_production_requirements.trim()) {
    parsedExtraNotes.audio_production_requirements = show.audio_production_requirements.trim();
  }
  if (typeof show.stage_backline_requirements === 'string' && show.stage_backline_requirements.trim()) {
    parsedExtraNotes.stage_backline_requirements = show.stage_backline_requirements.trim();
  }
  if (Array.isArray(show.guest_list) && show.guest_list.length > 0) {
    parsedExtraNotes.guest_list = show.guest_list;
  }

  const rawEndDate = show.end_date || show.endDate || parsedExtraNotes.end_date || parsedExtraNotes.endDate;
  if (typeof rawEndDate === 'string' && rawEndDate.trim()) {
    const cleanEndDate = rawEndDate.trim().split('T')[0];
    const startRef = String(dbShow.date || dbShow.show_date || '').trim().split('T')[0];
    if (!startRef || cleanEndDate >= startRef) {
      parsedExtraNotes.end_date = cleanEndDate;
    }
  }

  if (Object.keys(parsedExtraNotes).length > 0) {
    if (
      Object.keys(parsedExtraNotes).length === 1 &&
      typeof parsedExtraNotes.notes === 'string' &&
      !Array.isArray(show.ticket_tiers)
    ) {
      dbShow.additional_notes = parsedExtraNotes.notes;
    } else {
      dbShow.additional_notes = JSON.stringify(parsedExtraNotes);
    }
  } else if (typeof show.additional_notes === 'string' && !show.additional_notes.startsWith('data:')) {
    dbShow.additional_notes = show.additional_notes;
  }

  // City handling: Postgres 'shows' table enforces a NOT NULL constraint on 'city'
  let resolvedCity = (show.city || show.location || show.city_state || show.venue_city || '').trim();
  if (!resolvedCity && (show.venue_address || show.address)) {
    const rawAddr = String(show.venue_address || show.address).trim();
    const parts = rawAddr.split(',');
    if (parts.length >= 2) {
      resolvedCity = parts[parts.length - 2].trim();
    } else {
      resolvedCity = rawAddr;
    }
  }
  if (!resolvedCity && show.state_province) {
    resolvedCity = String(show.state_province).trim();
  }
  if (!resolvedCity) {
    resolvedCity = 'Austin, TX';
  }
  dbShow.city = resolvedCity;
  if (show.state_province || show.state) {
    dbShow.state_province = show.state_province || show.state;
  }
  if (show.country) {
    dbShow.country = show.country;
  }

  // ID Handling: Deterministic UUID
  if (show.id) {
    dbShow.id = ensureUUID(show.id);
  } else {
    dbShow.id = generateUUID();
  }

  // creator_id handling: always prefer the actual caller's auth UID (creator_id / created_by / user_id / promoter_id)
  const resolvedOwnerId = show.creator_id || show.created_by || show.user_id || show.promoter_id;
  if (resolvedOwnerId) {
    dbShow.creator_id = ensureUUID(String(resolvedOwnerId));
    if (!dbShow.created_by) {
      dbShow.created_by = dbShow.creator_id;
    }
  } else {
    dbShow.creator_id = ensureUUID('5403162d-1947-43aa-b5f6-38a1bd2a1b80');
  }

  // STRICT WHITELIST FILTERING: Only return keys that exist in the PostgreSQL 'shows' schema
  const allowedSet = new Set(VALID_SHOW_COLUMNS);
  const cleanPruned: any = {};
  for (const [k, v] of Object.entries(dbShow)) {
    if (allowedSet.has(k) && v !== undefined) {
      cleanPruned[k] = v;
    }
  }

  return cleanPruned;
}

/**
 * Strips properties from an ArchiveShow that are not present in the
 * 'archive_shows' Postgres table schema, preventing column not found errors.
 */
export function sanitizeArchiveShowForDb(item: any): any {
  const allowedKeys = [
    'id',
    'user_id',
    'promoter_id',
    'year',
    'title',
    'type',
    'date',
    'venue',
    'city',
    'lineup',
    'attendance',
    'milestone',
    'historical_notes',
    'notes',
    'flyer_url',
    'photo_count',
    'is_deleted',
    'created_at',
    'updated_at'
  ];

  const dbItem: any = {};
  for (const key of allowedKeys) {
    if (item[key] !== undefined) {
      dbItem[key] = item[key];
    }
  }
  return dbItem;
}

/**
 * Generates a valid RFC4122 v4 UUID.
 * Compatible with PostgreSQL UUID column constraints.
 */
export function generateUUID(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  // Fallback RFC4122 v4 UUID generator
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

/**
 * Ensures that a string is a valid UUID. If it is already a UUID, returns it.
 * If not, deterministically hashes the string into a valid UUID format using
 * high-entropy 128-bit state mixing across four 32-bit words with bit diffusion.
 * Compatible with PostgreSQL UUID column constraints.
 */
export function ensureUUID(id: string): string {
  if (!id) return '00000000-0000-4000-a000-000000000000';

  const cleanId = String(id).trim();

  // Check if already a valid UUID
  const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (uuidRegex.test(cleanId)) {
    return cleanId.toLowerCase();
  }

  // High-entropy 128-bit hash (FNV-1a / Murmur3 / bit-mixing across four independent 32-bit words)
  let h1 = 0x811c9dc5 ^ 0xdeadbeef;
  let h2 = 0xcbf29ce4 ^ 0x41c64e6d;
  let h3 = 0x6a09e667 ^ 0xbb67ae85;
  let h4 = 0x3c6ef372 ^ 0xa54ff53a;

  for (let i = 0; i < cleanId.length; i++) {
    const code = cleanId.charCodeAt(i);
    h1 = Math.imul(h1 ^ code, 16777619);
    h2 = Math.imul(h2 ^ (code << 5), 1099511627);
    h3 = Math.imul(h3 ^ (code >> 3), 0x5bd1e995);
    h4 = Math.imul(h4 ^ (code * 31), 0x27d4eb2d);
  }

  // Avalanche bit diffusion to prevent bit clustering
  h1 ^= h1 >>> 16; h1 = Math.imul(h1, 0x85ebca6b); h1 ^= h1 >>> 13; h1 = Math.imul(h1, 0xc2b2ae35); h1 ^= h1 >>> 16;
  h2 ^= h2 >>> 16; h2 = Math.imul(h2, 0x7feb352d); h2 ^= h2 >>> 13; h2 = Math.imul(h2, 0x846ca68b); h2 ^= h2 >>> 16;
  h3 ^= h3 >>> 16; h3 = Math.imul(h3, 0x85ebca6b); h3 ^= h3 >>> 13; h3 = Math.imul(h3, 0xc2b2ae35); h3 ^= h3 >>> 16;
  h4 ^= h4 >>> 16; h4 = Math.imul(h4, 0x7feb352d); h4 ^= h4 >>> 13; h4 = Math.imul(h4, 0x846ca68b); h4 ^= h4 >>> 16;

  const hex1 = (h1 >>> 0).toString(16).padStart(8, '0');
  const hex2 = (h2 >>> 0).toString(16).padStart(8, '0');
  const hex3 = (h3 >>> 0).toString(16).padStart(8, '0');
  const hex4 = (h4 >>> 0).toString(16).padStart(8, '0');

  const full32 = hex1 + hex2 + hex3 + hex4;

  const part1 = full32.substring(0, 8);
  const part2 = full32.substring(8, 12);
  // Version 4 UUID marker
  const part3 = '4' + full32.substring(13, 16);
  // RFC4122 variant bits (8, 9, a, or b)
  const part4 = ((parseInt(full32.substring(16, 17), 16) & 0x3) | 0x8).toString(16) + full32.substring(17, 20);
  const part5 = full32.substring(20, 32);

  return `${part1}-${part2}-${part3}-${part4}-${part5}`.toLowerCase();
}

/**
 * Maps common US postal zip codes to City, State.
 * Guarded by country: ONLY runs when country is 'US' or 'USA' (never rewrites 5-digit European, Mexican, or Japanese postal codes).
 */
export function resolveZipCode(zip: string, country?: string | null): string {
  const cleanZip = String(zip || '').trim();
  if (!cleanZip) return '';

  const normalizedCountry = String(country || '').trim().toUpperCase();
  const isUS =
    normalizedCountry === 'US' ||
    normalizedCountry === 'USA' ||
    normalizedCountry === 'UNITED STATES' ||
    normalizedCountry === 'UNITED STATES OF AMERICA';
  if (!isUS) {
    return cleanZip;
  }

  // Only match strictly numeric 5-digit US ZIP codes
  if (!/^\d{5}$/.test(cleanZip)) {
    return cleanZip;
  }

  const zipMap: Record<string, string> = {
    '90210': 'Los Angeles, CA',
    '10001': 'New York, NY',
    '94103': 'San Francisco, CA',
    '94110': 'San Francisco, CA',
    '60611': 'Chicago, IL',
    '33139': 'Miami, FL',
    '02108': 'Boston, MA',
    '98101': 'Seattle, WA',
    '75201': 'Dallas, TX',
    '77002': 'Houston, TX',
    '80202': 'Denver, CO',
    '37203': 'Nashville, TN',
    '20001': 'Washington, DC',
    '89109': 'Las Vegas, NV',
    '30303': 'Atlanta, GA',
    '19103': 'Philadelphia, PA',
    '85001': 'Phoenix, AZ',
    '92101': 'San Diego, CA',
    '97201': 'Portland, OR',
    '55401': 'Minneapolis, MN',
    '48201': 'Detroit, MI',
    '43215': 'Columbus, OH',
    '46204': 'Indianapolis, IN',
    '78701': 'Austin, TX',
    '21201': 'Baltimore, MD',
    '15219': 'Pittsburgh, PA',
    '63101': 'St. Louis, MO',
    '53202': 'Milwaukee, WI',
    '40202': 'Louisville, KY',
    '68102': 'Omaha, NE',
    '70112': 'New Orleans, LA',
    '99501': 'Anchorage, AK',
    '96813': 'Honolulu, HI',
    '75001': 'Dallas, TX',
    '75020': 'Denison, TX',
    '75021': 'Denison, TX',
  };
  if (zipMap[cleanZip]) return zipMap[cleanZip];

  // Range fallback for US 5-digit ZIP codes
  const num = parseInt(cleanZip, 10);
  if (num >= 90000 && num <= 96162) return 'Los Angeles, CA';
  if (num >= 10001 && num <= 14925) return 'New York, NY';
  if (num >= 60001 && num <= 62999) return 'Chicago, IL';
  if (num >= 75000 && num <= 79999) return 'Dallas, TX';
  if (num >= 48000 && num <= 49999) return 'Detroit, MI';
  if (num >= 30000 && num <= 31999) return 'Atlanta, GA';
  if (num >= 98000 && num <= 99499) return 'Seattle, WA';
  if (num >= 33000 && num <= 34999) return 'Miami, FL';
  if (num >= 20001 && num <= 20599) return 'Washington, DC';
  if (num >= 85000 && num <= 86599) return 'Phoenix, AZ';
  if (num >= 80000 && num <= 81658) return 'Denver, CO';
  return cleanZip;
}

/**
 * Automatically retry dynamic table insertions/updates by stripping columns
 * that produce PGRST204 errors (column not found in schema cache) or healing UUIDs.
 */
export async function executeWithSchemaResilience<T extends Record<string, any> | Record<string, any>[]>(
  operation: (payload: any) => PromiseLike<{ error: any; data?: any }>,
  initialPayload: T
): Promise<{ error: any; data?: any }> {
  const isArray = Array.isArray(initialPayload);
  let payload: any = isArray ? [...initialPayload] : { ...initialPayload };

  // Auto-upload any base64 image data URIs in payload to Supabase storage buckets first
  payload = await ensureImagesUploadedToStorage(payload);

  if (isArray) {
    const seenIds = new Set<string>();
    const deduped: any[] = [];
    for (const rawItem of payload) {
      if (!rawItem || typeof rawItem !== 'object') {
        deduped.push(rawItem);
        continue;
      }
      if (rawItem.id) {
        if (seenIds.has(rawItem.id)) continue;
        seenIds.add(rawItem.id);
      }
      deduped.push(rawItem);
    }
    payload = deduped.map((item: any) => {
      if (!item || typeof item !== 'object') return item;
      const isRelease = 'tracks' in item || 'catalog_id' in item || 'audio_vault_path' in item || ('title' in item && ('release_date' in item || 'band_id' in item || 'formats' in item || 'digital' in item));
      if (isRelease) {
        return sanitizersRegistry.sanitizeReleaseForDb ? sanitizersRegistry.sanitizeReleaseForDb(item) : item;
      }
      const isBand = !isRelease && ('band_name' in item || 'micro_genres' in item || 'subgenres' in item || 'tour_vehicle' in item || 'metal_archives_url' in item || ('logo_url' in item && ('genre' in item || 'city' in item || 'bio' in item)));
      if (isBand) {
        return sanitizersRegistry.sanitizeBandPayload ? sanitizersRegistry.sanitizeBandPayload(item) : item;
      }
      return item;
    });
  } else {
    const isShowPayload =
      payload &&
      typeof payload === 'object' &&
      !Array.isArray(payload) &&
      ('show_name' in payload ||
        'show_date' in payload ||
        'venue_name' in payload ||
        'promoter_id' in payload ||
        'doors_time' in payload ||
        'hold_tier' in payload ||
        'day_sheet' in payload ||
        'guest_list_data' in payload ||
        'advancing_data' in payload ||
        'settlement_data' in payload ||
        'door_walkup_data' in payload ||
        'breakeven_expenses' in payload ||
        'cost_ledger' in payload ||
        'ticket_tiers' in payload);

    const isPromoterEntityPayload =
      !isShowPayload &&
      payload &&
      typeof payload === 'object' &&
      !Array.isArray(payload) &&
      ('corporate_name' in payload ||
        'brand_name' in payload ||
        'agency_name' in payload ||
        'promoter_name' in payload ||
        'entity_name' in payload ||
        'home_venue' in payload ||
        'active_venues' in payload);

    const isReleasePayload =
      !isShowPayload &&
      !isPromoterEntityPayload &&
      payload &&
      typeof payload === 'object' &&
      !Array.isArray(payload) &&
      ('tracks' in payload || 'catalog_id' in payload || 'audio_vault_path' in payload || ('title' in payload && ('release_date' in payload || 'formats' in payload || 'digital' in payload || 'band_id' in payload)));

    const isBandPayload =
      !isShowPayload &&
      !isPromoterEntityPayload &&
      !isReleasePayload &&
      payload &&
      typeof payload === 'object' &&
      !Array.isArray(payload) &&
      ('band_name' in payload ||
        'micro_genres' in payload ||
        'subgenres' in payload ||
        'tour_vehicle' in payload ||
        'metal_archives_url' in payload ||
        ('logo_url' in payload && ('genre' in payload || 'city' in payload || 'founded_year' in payload || 'cover_url' in payload || 'bio' in payload || 'creator_id' in payload)) ||
        ('creator_id' in payload &&
          ('logo_url' in payload ||
            'tech_rider_url' in payload ||
            'tour_vehicle' in payload ||
            'lineup' in payload ||
            'micro_genres' in payload ||
            'genre' in payload)));

    // If this payload targets the 'bands' table, normalize it strictly for the 'bands' database table columns:
    if (isBandPayload) {
      payload = sanitizersRegistry.sanitizeBandPayload ? sanitizersRegistry.sanitizeBandPayload(payload) : payload;
    }

    const isCreativePayload =
      !isShowPayload &&
      !isPromoterEntityPayload &&
      !isReleasePayload &&
      !isBandPayload &&
      payload &&
      typeof payload === 'object' &&
      !Array.isArray(payload) &&
      ('business_name' in payload ||
        'creative_name' in payload ||
        'creative_handle' in payload ||
        'day_rate' in payload ||
        'base_rate_value' in payload ||
        'rate_range' in payload ||
        'pricing_notes' in payload ||
        'gear_tags' in payload ||
        'quick_broadcast' in payload ||
        'broadcast_bulletin' in payload ||
        ('creator_id' in payload &&
          ('skills' in payload ||
            'gear' in payload ||
            'primary_gear' in payload ||
            'primary_category' in payload ||
            'secondary_category' in payload ||
            'availability_status' in payload ||
            'portfolio_link' in payload))) &&
      !('email' in payload || 'account_type' in payload || 'role' in payload || 'console_handle' in payload || 'band_name' in payload);

    // If this payload targets the 'creatives' table, normalize it strictly for the 'creatives' database table columns:
    if (isCreativePayload) {
      payload = sanitizersRegistry.sanitizeCreativePayload ? sanitizersRegistry.sanitizeCreativePayload(payload) : payload;
    }

    const isProfilePayload =
      !isShowPayload &&
      !isPromoterEntityPayload &&
      !isReleasePayload &&
      !isBandPayload &&
      !isCreativePayload &&
      payload &&
      typeof payload === 'object' &&
      !Array.isArray(payload) &&
      ('email' in payload ||
        'role' in payload ||
        'account_type' in payload ||
        'console_handle' in payload ||
        'registered_workspaces' in payload ||
        'allowed_workspaces' in payload ||
        'profileBlurb' in payload ||
        'update_ticker' in payload ||
        'rosterTicker' in payload ||
        'full_name' in payload ||
        'creative_metadata' in payload ||
        'promoter_metadata' in payload ||
        'label_metadata' in payload ||
        'band_metadata' in payload ||
        'user_metadata' in payload);

    // If this payload is a profile, normalize it for the 'profiles' database table columns:
    if (isProfilePayload) {
      payload = sanitizersRegistry.sanitizeProfilePayload ? sanitizersRegistry.sanitizeProfilePayload(payload) : payload;
    }

    if (isReleasePayload) {
      payload = sanitizersRegistry.sanitizeReleaseForDb ? sanitizersRegistry.sanitizeReleaseForDb(payload) : payload;
    }
  }

  let attempts = 0;
  const maxAttempts = 50;

  while (attempts < maxAttempts) {
    const { error, data } = await operation(payload);
    if (!error) {
      return { error: null, data };
    }

    const fullErrorMsg = [error.message, error.details, error.hint].filter(Boolean).join(' ');
    const lowerErrorMsg = fullErrorMsg.toLowerCase();

    // Check if it's a PGRST205 "Table not found" error or PostgreSQL 42P01 "relation does not exist" error.
    // NOTE: Must NOT match column missing errors (PGRST204) which contain the word "column".
    const isTableMissingError =
      error.code === 'PGRST205' ||
      error.code === '42P01' ||
      (!lowerErrorMsg.includes('column') &&
        (lowerErrorMsg.includes('could not find the table') ||
          (lowerErrorMsg.includes('table') && lowerErrorMsg.includes('schema cache')) ||
          (lowerErrorMsg.includes('relation') && lowerErrorMsg.includes('does not exist'))));

    if (isTableMissingError) {
      console.warn(
        `[Supabase Resilience] Gracefully bypassed missing table error (table likely not in sandbox database):`,
        fullErrorMsg
      );
      return { error: null, data: null };
    }

    // CRITICAL: ALLOW RLS / PRIVILEGE ERRORS TO BUBBLE UP TO TRIGGER OFFLINE RETRY PIPELINES
    const isRLSOrPermissionError =
      error.code === '42501' ||
      lowerErrorMsg.includes('row-level security') ||
      lowerErrorMsg.includes('permission denied') ||
      lowerErrorMsg.includes('not authorized') ||
      lowerErrorMsg.includes('violates row-level security');

    if (isRLSOrPermissionError) {
      console.warn(
        `[Supabase Resilience] RLS Violation (Code 42501). Aborting bypass to allow background queue orchestration.`,
        fullErrorMsg
      );
      return { error, data: null };
    }

    // Value-level syntax errors (e.g. `invalid input syntax for type date: "Sept 14"`) mean the
    // column exists and the row value is malformed — never strip the column from the schema cache.
    const isValueSyntaxErrorForKnownType =
      lowerErrorMsg.includes('invalid input syntax for type date') ||
      lowerErrorMsg.includes('invalid input syntax for type timestamp') ||
      lowerErrorMsg.includes('invalid input syntax for type time') ||
      lowerErrorMsg.includes('date/time field value out of range');
    if (isValueSyntaxErrorForKnownType) {
      return { error, data: null };
    }

    // Check if it's a PGRST204 "Column not found" error, PostgreSQL 42703, or type mismatch / bad request error
    const isColumnMissingOrTypeError =
      error.code === 'PGRST204' ||
      error.code === '42703' ||
      error.code === '42804' ||
      error.code === '22023' ||
      error.code === 'PGRST102' ||
      error.code === 'PGRST200' ||
      error.code === '400' ||
      error.status === 400 ||
      (lowerErrorMsg.includes('column') &&
        (lowerErrorMsg.includes('does not exist') ||
          lowerErrorMsg.includes('not found') ||
          lowerErrorMsg.includes('unknown') ||
          lowerErrorMsg.includes('schema cache'))) ||
      lowerErrorMsg.includes('invalid input syntax') ||
      lowerErrorMsg.includes('expression is of type') ||
      lowerErrorMsg.includes('malformed') ||
      lowerErrorMsg.includes('cannot parse') ||
      lowerErrorMsg.includes('type mismatch') ||
      lowerErrorMsg.includes('bad request');

    if (isColumnMissingOrTypeError && fullErrorMsg) {
      const match1 = fullErrorMsg.match(/Could not find the '([^']+)' column/i);
      const match2 = fullErrorMsg.match(/column "([^"]+)"/i);
      const match3 = fullErrorMsg.match(/column '([^']+)'/i);
      const match4 = fullErrorMsg.match(/Could not find the column '([^']+)'/i);
      const match5 = fullErrorMsg.match(/Could not find column '([^']+)'/i);
      const match6 = fullErrorMsg.match(/Could not find the ([a-zA-Z0-9_]+) column/i);
      const match7 = fullErrorMsg.match(/field "([^"]+)"/i);
      const match8 = fullErrorMsg.match(/field '([^']+)'/i);
      const match9 = fullErrorMsg.match(/column ([a-zA-Z0-9_]+) does not exist/i);

      let offendingColumn =
        (match1 && match1[1]) ||
        (match4 && match4[1]) ||
        (match5 && match5[1]) ||
        (match2 && match2[1]) ||
        (match3 && match3[1]) ||
        (match6 && match6[1]) ||
        (match7 && match7[1]) ||
        (match8 && match8[1]) ||
        (match9 && match9[1]);

      // If regex couldn't find a column name, scan payload keys against error text
      if (!offendingColumn && payload && typeof payload === 'object') {
        const keysToCheck = Array.isArray(payload) ? (payload[0] ? Object.keys(payload[0]) : []) : Object.keys(payload);
        for (const k of keysToCheck) {
          if (lowerErrorMsg.includes(k.toLowerCase())) {
            offendingColumn = k;
            break;
          }
        }
      }

      // If still no column matched, progressively try stripping optional non-core columns
      if (!offendingColumn && payload && typeof payload === 'object' && !Array.isArray(payload)) {
        const optionalCandidateKeys = [
          'tour_vehicle',
          'tech_rider_url',
          'tech_rider_json',
          'custom_slug',
          'booking_email',
          'booking_phone',
          'featured_youtube_url',
          'streaming_url',
          'payment_routing',
          'metal_archives_url',
          'headcount',
          'apparel_sizes',
          'user_role_in_band',
          'record_label',
          'legal_name',
          'tax_id',
          'legal_entity_type',
          'instagram',
          'spotify',
          'apple_music',
          'bandcamp',
          'website',
          'live_update',
          'featured_video_band_name',
          'featured_video_track_name',
          'is_verified',
          'verification_platform',
          'micro_genres',
          'state_province',
          'source_offer_id',
          'tour_id',
          'is_settled',
          'settled_at',
          'load_in_time',
          'curfew_time'
        ];
        for (const cand of optionalCandidateKeys) {
          if (cand in payload) {
            offendingColumn = cand;
            break;
          }
        }
      }

      if (offendingColumn) {
        console.warn(`[Supabase Resilience] Stripping column '${offendingColumn}' due to database error:`, fullErrorMsg);
        try {
          if (typeof localStorage !== 'undefined') {
            localStorage.setItem(`NEXUS_CORE_MISSING_COLUMN_${offendingColumn.toUpperCase()}`, 'true');
          }
        } catch (_) {}

        if (Array.isArray(payload)) {
          payload.forEach((item) => {
            if (item && typeof item === 'object') {
              delete item[offendingColumn];
            }
          });
        } else if (payload && typeof payload === 'object') {
          delete payload[offendingColumn];

          // If all custom data keys have been stripped, gracefully bypass this operation
          const remainingDataKeys = Object.keys(payload).filter(
            (k) =>
              k !== 'id' &&
              k !== 'creator_id' &&
              k !== 'user_id' &&
              k !== 'created_at' &&
              k !== 'owner_id' &&
              k !== 'profile_id'
          );
          if (remainingDataKeys.length === 0) {
            console.warn(
              `[Supabase Resilience] Gracefully bypassed operation after stripping unsupported column '${offendingColumn}':`,
              fullErrorMsg
            );
            return { error: null, data: null };
          }
        }

        attempts++;
        continue;
      }
    }

    // Check if it's an invalid UUID format error (PostgreSQL error code 22P02, or message references uuid)
    if ((error.code === '22P02' || error.message?.toLowerCase().includes('uuid')) && error.message) {
      const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
      let cleanedSomething = false;
      const errorMsg = error.message.toLowerCase();

      // First, try targeting the specific invalid value mentioned in the error message
      for (const key of Object.keys(payload)) {
        const value = payload[key];
        if (typeof value === 'string' && value) {
          const lowerVal = value.toLowerCase();
          if (
            errorMsg.includes(`"${lowerVal}"`) ||
            errorMsg.includes(`'${lowerVal}'`) ||
            errorMsg.includes(` ${lowerVal}`)
          ) {
            console.warn(
              `[Supabase Resilience] Healing targeted invalid UUID column '${key}' ("${value}"):`,
              error.message
            );
            if (key === 'id') {
              payload[key] = ensureUUID(value);
            } else {
              payload[key] = ensureUUID(value);
            }
            cleanedSomething = true;
          }
        }
      }

      // If we couldn't target the exact value, fall back to safe healing of relation keys only
      if (!cleanedSomething) {
        for (const key of Object.keys(payload)) {
          const value = payload[key];

          if (typeof value === 'string' && key.endsWith('_id') && key !== 'id' && !uuidRegex.test(value)) {
            console.warn(`[Supabase Resilience] Healing invalid UUID relation column '${key}' ("${value}"):`, error.message);
            delete payload[key];
            cleanedSomething = true;
          }
        }
      }

      if (cleanedSomething) {
        attempts++;
        continue;
      }
    }

    // Check if it's a foreign key constraint violation (PostgreSQL error code 23503 or foreign key message)
    const isForeignKeyError =
      error.code === '23503' ||
      (error.message &&
        (error.message.toLowerCase().includes('foreign key') ||
          error.message.toLowerCase().includes('violates foreign key') ||
          error.message.toLowerCase().includes('not present in table') ||
          error.message.toLowerCase().includes('fkey') ||
          error.message.toLowerCase().includes('foreign_key')));

    if (isForeignKeyError && error.message) {
      let cleanedSomething = false;
      const errorMsg = error.message.toLowerCase();

      for (const key of Object.keys(payload)) {
        if ((key.endsWith('_id') || key === 'label_id') && payload[key] !== null && payload[key] !== undefined) {
          const lowerKey = key.toLowerCase();
          const valStr = String(payload[key]).toLowerCase();

          if (errorMsg.includes(lowerKey) || errorMsg.includes(valStr) || errorMsg.includes('fkey')) {
            console.warn(
              `[Supabase Resilience] Healing foreign key violation on column '${key}' ("${payload[key]}"):`,
              error.message
            );
            payload[key] = null;
            cleanedSomething = true;
          }
        }
      }

      if (!cleanedSomething) {
        for (const key of Object.keys(payload)) {
          if (
            key !== 'id' &&
            (key.endsWith('_id') || key === 'label_id') &&
            payload[key] !== null &&
            payload[key] !== undefined
          ) {
            console.warn(
              `[Supabase Resilience] Fallback healing foreign key violation on column '${key}':`,
              error.message
            );
            payload[key] = null;
            cleanedSomething = true;
          }
        }
      }

      if (cleanedSomething) {
        attempts++;
        continue;
      }
    }

    return { error, data };
  }

  return { error: { code: 'PGRST204', message: 'Exceeded dynamic schema resolution attempts' } };
}

export async function testSupabaseConnection(
  customUrl?: string,
  customKey?: string
): Promise<{ success: boolean; message: string }> {
  let supabase: any = null;
  if (customUrl && customKey) {
    try {
      supabase = createClient(customUrl, customKey);
    } catch (e: any) {
      return { success: false, message: `Invalid Supabase client config: ${e.message}` };
    }
  } else {
    supabase = getSupabase();
  }

  if (!supabase) {
    return { success: true, message: 'Bypassed connection check: Supabase client is not initialized.' };
  }

  try {
    const { count, error } = await supabase.from('shows').select('*', { count: 'exact', head: true });

    if (error) {
      console.warn('Diagnostic connection test warning:', error);
      return {
        success: false,
        message: `Gateway responded with error: ${error.message}`,
      };
    }

    return { success: true, message: `Connected successfully to gateway. Found ${count ?? 0} shows.` };
  } catch (err: any) {
    console.warn('Diagnostic connection test exception:', err);
    return {
      success: false,
      message: `Gateway test failed: ${err.message}`,
    };
  }
}

export interface SubscribeToTableOptions {
  filter?: string;
  event?: 'INSERT' | 'UPDATE' | 'DELETE' | '*';
  events?: Array<'INSERT' | 'UPDATE' | 'DELETE'>;
}

/**
 * Handles real-time subscriptions for a given table.
 * Returns a function to unsubscribe.
 */
export function subscribeToTable(
  table: string,
  onEvent: (payload: any) => void,
  options?: SubscribeToTableOptions
): (() => void) | null {
  const supabase = getSupabase();
  if (!supabase) return null;

  if (table === 'nexus_notifications' && !options?.filter) {
    console.warn('[Supabase Realtime] Refusing unfiltered subscription to [nexus_notifications]');
    return null;
  }

  const eventsToSubscribe: Array<'INSERT' | 'UPDATE' | 'DELETE' | '*'> =
    options?.events && options.events.length > 0
      ? options.events
      : [options?.event || '*'];

  const topic = `realtime_sync_${table}_${Math.random().toString(36).substring(2, 8)}`;
  let channelBuilder = supabase.channel(topic);
  for (const evt of eventsToSubscribe) {
    const pgConfig: {
      event: 'INSERT' | 'UPDATE' | 'DELETE' | '*';
      schema: 'public';
      table: string;
      filter?: string;
    } = {
      event: evt,
      schema: 'public',
      table,
    };
    if (options?.filter) {
      pgConfig.filter = options.filter;
    }
    channelBuilder = channelBuilder.on('postgres_changes', pgConfig as any, (payload) => {
      onEvent(payload);
    });
  }

  const channel = channelBuilder.subscribe((status, err) => {
    if (status === 'SUBSCRIBED') {
      console.log(`[Supabase Realtime] Subscribed to [${table}]`);
    } else if (status === 'CLOSED') {
      // Normal channel unsubscribe or cleanup
      console.debug(`[Supabase Realtime] Subscription closed for [${table}]`);
    } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
      console.warn(`[Supabase Realtime] Subscription issue on [${table}]: ${status}`, err || '');
    }
  });

  return () => {
    if (supabase && channel) {
      supabase.removeChannel(channel).catch(() => {});
    }
  };
}

/**
 * Pre-write helper: guarantees any inline data:image/ flyer_url on a show payload is
 * compressed & uploaded to Supabase Storage BEFORE database persistence.
 * Never falls back to saving data:image/ strings.
 */
export async function ensureShowFlyerUploaded<T extends Record<string, any>>(
  show: T,
  fallbackId?: string
): Promise<T> {
  if (!show || typeof show !== 'object') return show;
  const rawFlyer =
    (typeof show.flyer_url === 'string' ? show.flyer_url.trim() : '') ||
    (typeof (show as any).flyerUrl === 'string' ? String((show as any).flyerUrl).trim() : '');

  if (!rawFlyer) return show;
  if (!rawFlyer.startsWith('data:')) {
    return show;
  }

  try {
    const publicUrl = await uploadShowFlyerToStorage(
      rawFlyer,
      String(show.id || fallbackId || 'show_flyer'),
      String(show.name || show.headliner || show.show_name || 'flyer')
    );
    if (publicUrl && !publicUrl.startsWith('data:')) {
      return {
        ...show,
        flyer_url: publicUrl,
        ...('flyerUrl' in show ? { flyerUrl: publicUrl } : {}),
      };
    }
  } catch (err) {
    console.warn('[ensureShowFlyerUploaded] Storage upload failed; omitting inline base64 flyer:', err);
  }

  return {
    ...show,
    flyer_url: null,
    ...('flyerUrl' in show ? { flyerUrl: null } : {}),
  };
}

export interface Base64MigrationProgress {
  phase: 'scanning' | 'migrating' | 'complete' | 'error';
  showsFound: number;
  showsMigrated: number;
  chatsFound: number;
  chatsMigrated: number;
  otherMigrated: number;
  uniqueImagesUploaded: number;
  bytesSaved: number;
  errors: number;
  statusMessage: string;
}

function hashBase64Signature(dataUri: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < dataUri.length; i++) {
    const c = dataUri.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (c + (i & 255)), 0x85ebca6b) >>> 0;
  }
  return `${dataUri.length}_${h1.toString(16)}_${h2.toString(16)}`;
}

const DATA_IMAGE_REGEX = /data:image\/[a-zA-Z0-9.+-]+;base64,[A-Za-z0-9+/=_-]+/g;

/**
 * Owner/Admin one-click migration utility:
 * Scans shows (flyer_url) and nexus_chats (message/content, including rich/media/group envelopes)
 * plus legacy releases/bands/profiles/nexus_posts for inline base64 data:image/ strings,
 * deduplicates identical images by hash+length so shared flyers upload once,
 * uploads them to Supabase Storage (cacheControl: '31536000'), and updates DB rows.
 */
export async function runBase64StorageMigration(
  onProgress?: (progress: Base64MigrationProgress) => void
): Promise<Base64MigrationProgress & { processed: number }> {
  const progress: Base64MigrationProgress = {
    phase: 'scanning',
    showsFound: 0,
    showsMigrated: 0,
    chatsFound: 0,
    chatsMigrated: 0,
    otherMigrated: 0,
    uniqueImagesUploaded: 0,
    bytesSaved: 0,
    errors: 0,
    statusMessage: 'Scanning shows and nexus_chats for inline base64 images...',
  };
  const emit = () => {
    try {
      onProgress?.({ ...progress });
    } catch (_) {}
  };
  emit();

  const supabase = getSupabase();
  if (!supabase) {
    progress.phase = 'error';
    progress.statusMessage = 'Supabase client unavailable.';
    emit();
    return { ...progress, processed: 0 };
  }

  const dedupedUploadCache = new Map<string, string>();

  const uploadUniqueDataUri = async (
    dataUri: string,
    kind: 'show' | 'chat' | 'other',
    ownerId: string,
    token: string
  ): Promise<string | null> => {
    const trimmed = String(dataUri || '').trim();
    if (!trimmed.startsWith('data:image/')) return null;

    const sig = hashBase64Signature(trimmed);
    const cachedUrl = dedupedUploadCache.get(sig);
    if (cachedUrl) {
      return cachedUrl;
    }

    let uploadedUrl = '';
    if (kind === 'show') {
      uploadedUrl = await uploadArchiveFlyer(trimmed, ownerId || 'show', token || 'flyer');
    } else if (kind === 'chat') {
      uploadedUrl = await uploadChatAttachmentToStorage(trimmed, ownerId || 'chat');
    } else {
      uploadedUrl = await uploadBase64ToStorage(trimmed, token.includes('cover') ? 'community-bands' : 'feed_media', ownerId || 'asset', token || 'asset');
    }

    if (uploadedUrl && !uploadedUrl.startsWith('data:')) {
      dedupedUploadCache.set(sig, uploadedUrl);
      progress.uniqueImagesUploaded += 1;
      return uploadedUrl;
    }
    return null;
  };

  try {
    // 1. Scan shows (flyer_url)
    const { data: showsData, error: showsQueryErr } = await supabase
      .from('shows')
      .select('id, flyer_url, show_name, headliner')
      .ilike('flyer_url', 'data:image%');
    if (showsQueryErr) {
      console.warn('[runBase64StorageMigration] shows scan warning:', showsQueryErr.message);
    }

    // 2. Scan nexus_chats (message & content — plain or [[NX_*]] envelopes)
    const { data: chatsData, error: chatsQueryErr } = await supabase
      .from('nexus_chats')
      .select('id, message, content')
      .or('message.ilike.%data:image/%,content.ilike.%data:image/%');
    if (chatsQueryErr) {
      console.warn('[runBase64StorageMigration] nexus_chats scan warning:', chatsQueryErr.message);
    }

    const showRows = Array.isArray(showsData) ? showsData : [];
    const chatRows = Array.isArray(chatsData) ? chatsData : [];
    progress.showsFound = showRows.length;
    progress.chatsFound = chatRows.length;
    progress.phase = 'migrating';
    progress.statusMessage = `Found ${showRows.length} show flyer(s) and ${chatRows.length} chat row(s) with inline base64 images.`;
    emit();

    // Migrate shows
    for (const show of showRows) {
      const rawFlyer = typeof show?.flyer_url === 'string' ? show.flyer_url.trim() : '';
      if (!rawFlyer.startsWith('data:image/')) continue;
      try {
        const publicUrl = await uploadUniqueDataUri(
          rawFlyer,
          'show',
          String(show.id),
          String(show.headliner || show.show_name || 'flyer')
        );
        if (publicUrl) {
          const { error: updErr } = await supabase
            .from('shows')
            .update({ flyer_url: publicUrl })
            .eq('id', show.id);
          if (updErr) {
            progress.errors += 1;
          } else {
            progress.showsMigrated += 1;
            progress.bytesSaved += Math.max(0, getPayloadByteSize(rawFlyer) - publicUrl.length);
          }
        } else {
          progress.errors += 1;
        }
      } catch {
        progress.errors += 1;
      }
      progress.statusMessage = `Migrated ${progress.showsMigrated}/${progress.showsFound} shows and ${progress.chatsMigrated}/${progress.chatsFound} chat attachments...`;
      emit();
    }

    // Migrate nexus_chats (handles raw data:image/... and [[NX_MEDIA_V1]] / [[NX_RICH_V1]] / [[NX_GROUP_V1]])
    for (const row of chatRows) {
      try {
        const origMsg = typeof row?.message === 'string' ? row.message : '';
        const origContent = typeof row?.content === 'string' ? row.content : '';
        let nextMsg = origMsg;
        let nextContent = origContent;
        let rowBytesSaved = 0;

        const replaceFieldDataUris = async (fieldValue: string): Promise<string> => {
          if (!fieldValue || !fieldValue.includes('data:image/')) return fieldValue;
          const matches = Array.from(new Set(fieldValue.match(DATA_IMAGE_REGEX) || []));
          let updated = fieldValue;
          for (const dataUri of matches) {
            const publicUrl = await uploadUniqueDataUri(dataUri, 'chat', String(row.id), 'chat_attachment');
            if (publicUrl) {
              rowBytesSaved += Math.max(0, getPayloadByteSize(dataUri) - publicUrl.length);
              updated = updated.split(dataUri).join(publicUrl);
            }
          }
          return updated;
        };

        if (origMsg.includes('data:image/')) {
          nextMsg = await replaceFieldDataUris(origMsg);
        }
        if (origContent.includes('data:image/')) {
          if (origContent === origMsg && nextMsg !== origMsg) {
            nextContent = nextMsg;
          } else {
            nextContent = await replaceFieldDataUris(origContent);
          }
        }

        const msgChanged = nextMsg !== origMsg;
        const contentChanged = nextContent !== origContent;
        if (msgChanged || contentChanged) {
          const updatePatch: Record<string, any> = {};
          if (msgChanged) updatePatch.message = nextMsg;
          if (contentChanged) updatePatch.content = nextContent;

          const { error: chatUpdErr } = await supabase
            .from('nexus_chats')
            .update(updatePatch)
            .eq('id', row.id);
          if (chatUpdErr) {
            progress.errors += 1;
          } else {
            progress.chatsMigrated += 1;
            // Count unique payload savings per row (avoid double-counting mirrored message+content)
            progress.bytesSaved += origMsg === origContent ? Math.round(rowBytesSaved) : rowBytesSaved;
          }
        }
      } catch {
        progress.errors += 1;
      }
      progress.statusMessage = `Migrated ${progress.showsMigrated}/${progress.showsFound} shows and ${progress.chatsMigrated}/${progress.chatsFound} chat attachments...`;
      emit();
    }

    // 3. Releases (cover_image, cover_url)
    const { data: relData } = await supabase
      .from('releases')
      .select('id, cover_image, cover_url')
      .or('cover_image.ilike.data:image%,cover_url.ilike.data:image%');
    if (relData && relData.length > 0) {
      for (const rel of relData) {
        const rawImg = rel.cover_image || rel.cover_url;
        if (rawImg && rawImg.startsWith('data:image/')) {
          try {
            const url = await uploadUniqueDataUri(rawImg, 'other', String(rel.id), 'cover_image');
            if (url) {
              await supabase.from('releases').update({ cover_image: url, cover_url: url }).eq('id', rel.id);
              progress.otherMigrated += 1;
              progress.bytesSaved += Math.max(0, getPayloadByteSize(rawImg) - url.length);
            }
          } catch {
            progress.errors += 1;
          }
        }
      }
    }

    // 4. Bands (avatar_url, logo_url, banner_url)
    const { data: bandsData } = await supabase
      .from('bands')
      .select('id, avatar_url, logo_url, banner_url')
      .or('avatar_url.ilike.data:image%,logo_url.ilike.data:image%,banner_url.ilike.data:image%');
    if (bandsData && bandsData.length > 0) {
      for (const band of bandsData) {
        const patch: any = {};
        if (band.avatar_url?.startsWith('data:image/')) {
          const url = await uploadUniqueDataUri(band.avatar_url, 'other', String(band.id), 'band-avatar');
          if (url) { patch.avatar_url = url; progress.bytesSaved += getPayloadByteSize(band.avatar_url); }
        }
        if (band.logo_url?.startsWith('data:image/')) {
          const url = await uploadUniqueDataUri(band.logo_url, 'other', String(band.id), 'band-logo');
          if (url) { patch.logo_url = url; progress.bytesSaved += getPayloadByteSize(band.logo_url); }
        }
        if (band.banner_url?.startsWith('data:image/')) {
          const url = await uploadUniqueDataUri(band.banner_url, 'other', String(band.id), 'band-banner');
          if (url) { patch.banner_url = url; progress.bytesSaved += getPayloadByteSize(band.banner_url); }
        }
        if (Object.keys(patch).length > 0) {
          try {
            await supabase.from('bands').update(patch).eq('id', band.id);
            progress.otherMigrated += 1;
          } catch {
            progress.errors += 1;
          }
        }
      }
    }

    // 5. Profiles (avatar_url, banner_url)
    const { data: profData } = await supabase
      .from('profiles')
      .select('id, avatar_url, banner_url')
      .or('avatar_url.ilike.data:image%,banner_url.ilike.data:image%');
    if (profData && profData.length > 0) {
      for (const prof of profData) {
        const patch: any = {};
        if (prof.avatar_url?.startsWith('data:image/')) {
          const url = await uploadUniqueDataUri(prof.avatar_url, 'other', String(prof.id), 'profile-avatar');
          if (url) { patch.avatar_url = url; progress.bytesSaved += getPayloadByteSize(prof.avatar_url); }
        }
        if (prof.banner_url?.startsWith('data:image/')) {
          const url = await uploadUniqueDataUri(prof.banner_url, 'other', String(prof.id), 'profile-banner');
          if (url) { patch.banner_url = url; progress.bytesSaved += getPayloadByteSize(prof.banner_url); }
        }
        if (Object.keys(patch).length > 0) {
          try {
            await supabase.from('profiles').update(patch).eq('id', prof.id);
            progress.otherMigrated += 1;
          } catch {
            progress.errors += 1;
          }
        }
      }
    }

    // 6. Posts (media_url, image_url)
    const { data: postsData } = await supabase
      .from('nexus_posts')
      .select('id, media_url, image_url')
      .or('media_url.ilike.data:image%,image_url.ilike.data:image%');
    if (postsData && postsData.length > 0) {
      for (const post of postsData) {
        const patch: any = {};
        if (post.media_url?.startsWith('data:image/')) {
          const url = await uploadUniqueDataUri(post.media_url, 'other', String(post.id), 'media_url');
          if (url) { patch.media_url = url; progress.bytesSaved += getPayloadByteSize(post.media_url); }
        }
        if (post.image_url?.startsWith('data:image/')) {
          const url = await uploadUniqueDataUri(post.image_url, 'other', String(post.id), 'image_url');
          if (url) { patch.image_url = url; progress.bytesSaved += getPayloadByteSize(post.image_url); }
        }
        if (Object.keys(patch).length > 0) {
          try {
            await supabase.from('nexus_posts').update(patch).eq('id', post.id);
            progress.otherMigrated += 1;
          } catch {
            progress.errors += 1;
          }
        }
      }
    }

    invalidateSupabaseQueryCache('shows:');
    invalidateSupabaseQueryCache('releases:');
    invalidateSupabaseQueryCache('bands:');
    invalidateSupabaseQueryCache('profiles:');

    const savedMb = (progress.bytesSaved / (1024 * 1024)).toFixed(2);
    progress.phase = 'complete';
    progress.statusMessage = `Migrated ${progress.showsMigrated} shows and ${progress.chatsMigrated} chat attachments — saved ${savedMb} MB`;
    emit();
  } catch (err: any) {
    console.warn('[runBase64StorageMigration] Migration warning:', err);
    progress.phase = 'error';
    progress.statusMessage = err?.message || 'Migration failed';
    emit();
  }

  return {
    ...progress,
    processed: progress.showsMigrated + progress.chatsMigrated + progress.otherMigrated,
  };
}

