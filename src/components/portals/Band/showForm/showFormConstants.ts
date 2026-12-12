import { GuestListItem, Show, SupportBand } from '../../../../types';
import {
  COUNTRIES as ISO_COUNTRIES,
  US_STATES as CANONICAL_US_STATES,
  normalizeCountryCode,
  StateOption,
  CountryOption,
} from '../../../../constants/location';
import { SUPPORTED_CURRENCIES } from '../../../../utils/localePreferences';

export type ShowFormTabId = 'core' | 'schedule' | 'boxoffice' | 'advancing';

export type ShowBillingType = 'headliner' | 'support' | 'opener' | 'festival' | 'tour date' | 'one-off';

export interface ShowFormFieldError {
  field: string;
  message: string;
  tab: ShowFormTabId;
  elementId: string;
}

export interface VenueSuggestion {
  name: string;
  address?: string;
  city?: string;
  state?: string;
  country?: string;
  source: 'directory' | 'online';
}

export const SHOW_FORM_TABS: { id: ShowFormTabId; label: string }[] = [
  { id: 'core', label: 'Core Routing' },
  { id: 'schedule', label: 'Schedule & Lineup' },
  { id: 'boxoffice', label: 'Box Office' },
  { id: 'advancing', label: 'Advancing & Guests' },
];

export const SHOW_TYPE_OPTIONS: { value: 'headliner' | 'support' | 'opener' | 'festival'; label: string }[] = [
  { value: 'headliner', label: 'Headliner' },
  { value: 'support', label: 'Direct Support' },
  { value: 'opener', label: 'Opener' },
  { value: 'festival', label: 'Festival' },
];

export const CURRENCY_OPTIONS = SUPPORTED_CURRENCIES;

export const US_STATES: StateOption[] = CANONICAL_US_STATES;

export const CA_PROVINCES: StateOption[] = [
  { code: 'AB', name: 'Alberta' },
  { code: 'BC', name: 'British Columbia' },
  { code: 'MB', name: 'Manitoba' },
  { code: 'NB', name: 'New Brunswick' },
  { code: 'NL', name: 'Newfoundland & Labrador' },
  { code: 'NS', name: 'Nova Scotia' },
  { code: 'NT', name: 'Northwest Territories' },
  { code: 'NU', name: 'Nunavut' },
  { code: 'ON', name: 'Ontario' },
  { code: 'PE', name: 'Prince Edward Island' },
  { code: 'QC', name: 'Quebec' },
  { code: 'SK', name: 'Saskatchewan' },
  { code: 'YT', name: 'Yukon' },
];

export const AU_STATES: StateOption[] = [
  { code: 'ACT', name: 'Australian Capital Territory' },
  { code: 'NSW', name: 'New South Wales' },
  { code: 'NT', name: 'Northern Territory' },
  { code: 'QLD', name: 'Queensland' },
  { code: 'SA', name: 'South Australia' },
  { code: 'TAS', name: 'Tasmania' },
  { code: 'VIC', name: 'Victoria' },
  { code: 'WA', name: 'Western Australia' },
];

export function getRegionsForCountry(countryCode?: string): StateOption[] | null {
  const code = normalizeCountryCode(countryCode);
  if (code === 'US') return US_STATES;
  if (code === 'CA') return CA_PROVINCES;
  if (code === 'AU') return AU_STATES;
  return null;
}

export const COUNTRIES: CountryOption[] = ISO_COUNTRIES.filter((c) => c.code !== 'OTHER');

export { normalizeCountryCode };

export function sanitizeShowFormText(text: string): string {
  if (!text) return '';
  return text
    .trim()
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '')
    .replace(/<[^>]*>/g, '');
}

export function formatShowTimeReadout(time24: string, isTime24Hour: boolean): string {
  if (!time24) return 'Unset';
  if (isTime24Hour) return time24;
  const parts = time24.split(':');
  if (parts.length < 2) return time24;
  let hrs = parseInt(parts[0], 10);
  const mins = parts[1];
  if (isNaN(hrs)) return time24;
  const ampm = hrs >= 12 ? 'PM' : 'AM';
  hrs = hrs % 12;
  if (hrs === 0) hrs = 12;
  return `${hrs.toString().padStart(2, '0')}:${mins} ${ampm}`;
}

export function normalizeHydratedShowType(rawType?: string): 'headliner' | 'support' | 'opener' | 'festival' {
  const lower = (rawType || '').toLowerCase().trim();
  if (lower === 'festival') return 'festival';
  if (lower === 'opener') return 'opener';
  if (lower === 'support' || lower === 'direct support') return 'support';
  return 'headliner';
}

export function extractUniqueToursFromShows(shows: Show[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const s of shows) {
    const candidate = (s.tour_id || '').trim();
    if (candidate && !seen.has(candidate.toLowerCase())) {
      seen.add(candidate.toLowerCase());
      result.push(candidate);
    }
  }
  return result;
}

export function hydrateSupportLineup(show: Show | null | undefined): SupportBand[] {
  if (!show || !Array.isArray(show.support_lineup)) return [];
  return show.support_lineup.map((item: any) => ({
    name: String(item?.name || item?.band_name || ''),
    start_time: item?.start_time ? String(item.start_time) : '',
    end_time: item?.end_time ? String(item.end_time) : '',
  }));
}

export function hydrateGuestList(show: Show | null | undefined, extraNotes: Record<string, any>): GuestListItem[] {
  const source = Array.isArray(show?.guest_list) && show!.guest_list.length > 0
    ? show!.guest_list
    : Array.isArray(extraNotes?.guest_list)
      ? extraNotes.guest_list
      : [];
  return source.map((g: any, idx: number) => ({
    id: String(g?.id || `guest_${idx}`),
    name: String(g?.name || ''),
    additional_count: Number(g?.additional_count || 0),
  }));
}
