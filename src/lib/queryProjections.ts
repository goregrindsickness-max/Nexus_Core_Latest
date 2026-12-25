/**
 * Explicit PostgREST column projections & schema-safe fallback helpers
 * for tables outside protected supabaseQueryCache.ts.
 *
 * Eliminates eager select('*') payloads across offers, tickets, routing beacons,
 * flights, and profile unlock lookups while preserving schema resilience on older DBs.
 */
import { isMissingColumnQueryError, PROFILE_CARD_COLUMNS } from './supabaseQueryCache';

export const EVENT_TICKET_COLUMNS =
  'id, ticket_code, show_id, show_name, show_date, venue_name, tier_id, tier_name, price, buyer_user_id, buyer_email, buyer_name, order_id, status, checked_in_at, created_at';

export const EVENT_TICKET_CORE_COLUMNS =
  'id, ticket_code, show_id, show_name, tier_name, price, buyer_user_id, buyer_email, buyer_name, order_id, status, checked_in_at, created_at';

export const BOOKING_OFFER_COLUMNS =
  'id, promoter_id, promoter_name, promoter_email, promoter_phone, band_id, band_name, venue_name, city, state_province, country, date, show_date, guarantee_amount, status, created_at, notes, renegotiation_notes, last_action_by, load_in_time, doors_time, set_time, curfew_time, venue_address, expected_attendance, age_restriction, additional_notes, details_completed, show_type, deposit_amount, deposit_due_date, currency, radius_clause, offer_expiration, venue_cut_percentage, merch_cut_percentage, show_lineup, event_id, event_name, stage_name, soundcheck_time, merch_call_time, dinner_arrangements, travel_arrangements, venue_id, show_id, tour_package_id, tables_provided, shore_power, wifi_network, deal_type, door_split_percentage, counter_history';

export const BOOKING_OFFER_CORE_COLUMNS =
  'id, promoter_id, promoter_name, promoter_email, band_id, band_name, venue_name, city, state_province, country, date, show_date, guarantee_amount, status, created_at, notes, show_type, venue_id, show_id';

export const ROUTING_BEACON_COLUMNS =
  'id, band_id, band_name, target_region, start_date, end_date, availability_start, availability_end, radius_miles, booking_email, contact_local, genre_tags, is_active, created_at';

export const ROUTING_BEACON_CORE_COLUMNS =
  'id, band_id, band_name, target_region, start_date, end_date, booking_email, is_active, created_at';

export const FLIGHT_LIST_COLUMNS =
  'id, band_id, tour_id, traveler_name, airline, flight_number, origin, destination, departure_time, arrival_time, status, terminal, gate, seat, notes';

export const FLIGHT_LIST_CORE_COLUMNS =
  'id, band_id, traveler_name, airline, flight_number, origin, destination, departure_time, arrival_time, status';

export const PROFILE_UNLOCK_COLUMNS = `${PROFILE_CARD_COLUMNS}, pin, password`;

export async function runProjectedQuery<T = any>(
  buildQuery: (columns: string) => PromiseLike<{ data: any; error: any }>,
  primaryColumns: string,
  fallbackColumns?: string
): Promise<{ data: T; error: any }> {
  let result = await buildQuery(primaryColumns);
  if (result?.error && isMissingColumnQueryError(result.error) && fallbackColumns) {
    result = await buildQuery(fallbackColumns);
  }
  return result as { data: T; error: any };
}
