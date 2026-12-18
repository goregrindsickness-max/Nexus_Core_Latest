import { useState, useEffect, useCallback, useRef } from 'react';

export const SUPPORTED_CURRENCIES = [
  { code: 'USD', symbol: '$', label: 'USD ($) — US Dollar' },
  { code: 'EUR', symbol: '€', label: 'EUR (€) — Euro' },
  { code: 'GBP', symbol: '£', label: 'GBP (£) — British Pound' },
  { code: 'CAD', symbol: 'CA$', label: 'CAD ($) — Canadian Dollar' },
  { code: 'AUD', symbol: 'A$', label: 'AUD ($) — Australian Dollar' },
  { code: 'MXN', symbol: 'MX$', label: 'MXN ($) — Mexican Peso' },
  { code: 'JPY', symbol: '¥', label: 'JPY (¥) — Japanese Yen' },
  { code: 'CHF', symbol: 'CHF', label: 'CHF — Swiss Franc' },
  { code: 'SEK', symbol: 'kr', label: 'SEK (kr) — Swedish Krona' },
  { code: 'BRL', symbol: 'R$', label: 'BRL (R$) — Brazilian Real' },
  { code: 'NZD', symbol: 'NZ$', label: 'NZD ($) — New Zealand Dollar' },
] as const;

export type CurrencyCode = (typeof SUPPORTED_CURRENCIES)[number]['code'];
export type DistanceUnit = 'mi' | 'km';
export type TimeFormat = '12h' | '24h';
export type DateFormat = 'MM/DD/YYYY' | 'DD/MM/YYYY';

export interface LocalePreferences {
  currency: CurrencyCode;
  distanceUnit: DistanceUnit;
  timeFormat: TimeFormat;
  dateFormat: DateFormat;
  timezone: string;
  country?: string;
}

export const COMMON_TIMEZONES: Array<{ value: string; label: string }> = [
  { value: 'UTC', label: 'UTC — Coordinated Universal Time' },
  { value: 'America/New_York', label: 'America/New_York (ET)' },
  { value: 'America/Chicago', label: 'America/Chicago (CT)' },
  { value: 'America/Denver', label: 'America/Denver (MT)' },
  { value: 'America/Los_Angeles', label: 'America/Los_Angeles (PT)' },
  { value: 'America/Toronto', label: 'America/Toronto (ET)' },
  { value: 'America/Vancouver', label: 'America/Vancouver (PT)' },
  { value: 'America/Mexico_City', label: 'America/Mexico_City (CST)' },
  { value: 'America/Sao_Paulo', label: 'America/Sao_Paulo (BRT)' },
  { value: 'America/Argentina/Buenos_Aires', label: 'America/Buenos_Aires (ART)' },
  { value: 'Europe/London', label: 'Europe/London (GMT/BST)' },
  { value: 'Europe/Dublin', label: 'Europe/Dublin (GMT/IST)' },
  { value: 'Europe/Berlin', label: 'Europe/Berlin (CET/CEST)' },
  { value: 'Europe/Paris', label: 'Europe/Paris (CET/CEST)' },
  { value: 'Europe/Amsterdam', label: 'Europe/Amsterdam (CET/CEST)' },
  { value: 'Europe/Madrid', label: 'Europe/Madrid (CET/CEST)' },
  { value: 'Europe/Rome', label: 'Europe/Rome (CET/CEST)' },
  { value: 'Europe/Zurich', label: 'Europe/Zurich (CET/CEST)' },
  { value: 'Europe/Stockholm', label: 'Europe/Stockholm (CET/CEST)' },
  { value: 'Europe/Oslo', label: 'Europe/Oslo (CET/CEST)' },
  { value: 'Europe/Helsinki', label: 'Europe/Helsinki (EET/EEST)' },
  { value: 'Europe/Warsaw', label: 'Europe/Warsaw (CET/CEST)' },
  { value: 'Europe/Prague', label: 'Europe/Prague (CET/CEST)' },
  { value: 'Europe/Lisbon', label: 'Europe/Lisbon (WET/WEST)' },
  { value: 'Europe/Athens', label: 'Europe/Athens (EET/EEST)' },
  { value: 'Asia/Tokyo', label: 'Asia/Tokyo (JST)' },
  { value: 'Asia/Seoul', label: 'Asia/Seoul (KST)' },
  { value: 'Asia/Singapore', label: 'Asia/Singapore (SGT)' },
  { value: 'Asia/Kolkata', label: 'Asia/Kolkata (IST)' },
  { value: 'Asia/Dubai', label: 'Asia/Dubai (GST)' },
  { value: 'Australia/Sydney', label: 'Australia/Sydney (AEST/AEDT)' },
  { value: 'Australia/Melbourne', label: 'Australia/Melbourne (AEST/AEDT)' },
  { value: 'Australia/Perth', label: 'Australia/Perth (AWST)' },
  { value: 'Pacific/Auckland', label: 'Pacific/Auckland (NZST/NZDT)' },
  { value: 'Africa/Johannesburg', label: 'Africa/Johannesburg (SAST)' },
];

export const LOCALE_PREFS_STORAGE_KEY = 'nexus_core_locale_preferences_v1';
export const LOCALE_PREFS_EVENT = 'nexus_locale_preferences_updated';
const LEGACY_BUYER_PREFS_KEY = 'nexus_buyer_billing_prefs_v1';

const VALID_CURRENCY_SET = new Set<string>(SUPPORTED_CURRENCIES.map((c) => c.code));

export function normalizeCurrencyCode(raw?: string | null, fallback: CurrencyCode = 'USD'): CurrencyCode {
  if (!raw) return fallback;
  const trimmed = String(raw).trim().toUpperCase();
  if (VALID_CURRENCY_SET.has(trimmed)) {
    return trimmed as CurrencyCode;
  }
  // Extract leading 3-letter code from formats like "USD ($)" or "EUR (€)"
  const match = trimmed.match(/^([A-Z]{3})\b/);
  if (match && VALID_CURRENCY_SET.has(match[1])) {
    return match[1] as CurrencyCode;
  }
  return fallback;
}

export function getCurrencySymbol(currency?: string | null): string {
  const code = normalizeCurrencyCode(currency);
  const found = SUPPORTED_CURRENCIES.find((c) => c.code === code);
  return found?.symbol || '$';
}

export function detectBrowserTimezone(): string {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (tz && typeof tz === 'string') return tz;
  } catch {
    // ignore
  }
  return 'UTC';
}

export function detectDefaultLocalePreferences(): LocalePreferences {
  const timezone = detectBrowserTimezone();
  let distanceUnit: DistanceUnit = 'mi';
  let timeFormat: TimeFormat = '12h';
  let dateFormat: DateFormat = 'MM/DD/YYYY';

  let country: string | undefined;

  try {
    const lang = (typeof navigator !== 'undefined' && navigator.language) || 'en-US';
    const upperLang = lang.toUpperCase();
    const regionMatch = upperLang.match(/[-_]([A-Z]{2})(?:$|[-_])/);
    if (regionMatch) {
      country = regionMatch[1];
    }
    // Metric by default outside US/GB/LR/MM
    if (!upperLang.endsWith('-US') && !upperLang.endsWith('-GB') && upperLang !== 'EN-US') {
      distanceUnit = 'km';
    }
    // DD/MM/YYYY outside US by default
    if (!upperLang.endsWith('-US') && upperLang !== 'EN-US') {
      dateFormat = 'DD/MM/YYYY';
    }
    const hourCycle = (Intl.DateTimeFormat(lang, { hour: 'numeric' }).resolvedOptions() as any)?.hourCycle;
    if (hourCycle === 'h23' || hourCycle === 'h24') {
      timeFormat = '24h';
    }
  } catch {
    // ignore
  }

  return {
    currency: 'USD',
    distanceUnit,
    timeFormat,
    dateFormat,
    timezone,
    ...(country ? { country } : {}),
  };
}

export function readStoredLocalePreferences(): Partial<LocalePreferences> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = localStorage.getItem(LOCALE_PREFS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        const result: Partial<LocalePreferences> = {};
        if (parsed.currency) result.currency = normalizeCurrencyCode(parsed.currency);
        if (parsed.distanceUnit === 'mi' || parsed.distanceUnit === 'km') result.distanceUnit = parsed.distanceUnit;
        if (parsed.timeFormat === '12h' || parsed.timeFormat === '24h') result.timeFormat = parsed.timeFormat;
        if (parsed.dateFormat === 'MM/DD/YYYY' || parsed.dateFormat === 'DD/MM/YYYY') result.dateFormat = parsed.dateFormat;
        if (typeof parsed.timezone === 'string' && parsed.timezone.trim()) result.timezone = parsed.timezone.trim();
        if (typeof parsed.country === 'string' && parsed.country.trim()) result.country = parsed.country.trim().toUpperCase();
        return result;
      }
    }

    // Legacy fallback: check PaymentMethodsSettings currency key
    const legacyRaw = localStorage.getItem(LEGACY_BUYER_PREFS_KEY);
    if (legacyRaw) {
      const parsed = JSON.parse(legacyRaw);
      if (parsed?.defaultCurrency) {
        return { currency: normalizeCurrencyCode(parsed.defaultCurrency) };
      }
    }
  } catch {
    // ignore storage errors
  }
  return {};
}

export function writeStoredLocalePreferences(prefs: LocalePreferences): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(LOCALE_PREFS_STORAGE_KEY, JSON.stringify(prefs));

    // Keep legacy PaymentMethodsSettings cache in sync if present
    try {
      const legacyRaw = localStorage.getItem(LEGACY_BUYER_PREFS_KEY);
      if (legacyRaw) {
        const parsed = JSON.parse(legacyRaw);
        if (parsed && typeof parsed === 'object') {
          parsed.defaultCurrency = prefs.currency;
          localStorage.setItem(LEGACY_BUYER_PREFS_KEY, JSON.stringify(parsed));
        }
      }
    } catch {
      // ignore
    }

    window.dispatchEvent(new CustomEvent(LOCALE_PREFS_EVENT, { detail: prefs }));
  } catch {
    // ignore storage errors
  }
}

export function resolveLocalePreferences(
  activeBand?: any | null,
  userProfile?: any | null
): LocalePreferences {
  const defaults = detectDefaultLocalePreferences();
  const stored = readStoredLocalePreferences();

  const rawCurrency =
    activeBand?.default_currency ||
    userProfile?.preferred_currency ||
    userProfile?.promoter_metadata?.currency ||
    stored.currency ||
    defaults.currency;

  const rawDistance =
    activeBand?.distance_unit ||
    userProfile?.distance_unit ||
    stored.distanceUnit ||
    defaults.distanceUnit;

  const rawTimeFormat =
    activeBand?.time_format ||
    userProfile?.time_format ||
    stored.timeFormat ||
    defaults.timeFormat;

  const rawDateFormat =
    activeBand?.date_format ||
    userProfile?.date_format ||
    userProfile?.promoter_metadata?.date_format ||
    stored.dateFormat ||
    defaults.dateFormat;

  const rawTimezone =
    activeBand?.timezone ||
    userProfile?.timezone ||
    stored.timezone ||
    defaults.timezone;

  const rawCountry =
    activeBand?.country ||
    userProfile?.country ||
    stored.country ||
    defaults.country;

  const normalizedCountry =
    typeof rawCountry === 'string' && rawCountry.trim()
      ? rawCountry.trim().toUpperCase()
      : undefined;

  return {
    currency: normalizeCurrencyCode(rawCurrency, defaults.currency),
    distanceUnit: rawDistance === 'km' ? 'km' : 'mi',
    timeFormat: rawTimeFormat === '24h' ? '24h' : '12h',
    dateFormat: rawDateFormat === 'DD/MM/YYYY' ? 'DD/MM/YYYY' : 'MM/DD/YYYY',
    timezone: typeof rawTimezone === 'string' && rawTimezone.trim() ? rawTimezone.trim() : defaults.timezone,
    ...(normalizedCountry ? { country: normalizedCountry } : {}),
  };
}

export const ZERO_DECIMAL_CURRENCIES = new Set<string>([
  'JPY', 'KRW', 'VND', 'CLP', 'ISK', 'UGX', 'RWF', 'PYG', 'GNF', 'XAF', 'XOF', 'XPF',
]);

export function isZeroDecimalCurrency(currency?: string | null): boolean {
  if (!currency) return false;
  const trimmed = String(currency).trim().toUpperCase();
  const match = trimmed.match(/^([A-Z]{3})\b/);
  const code = match ? match[1] : trimmed;
  return ZERO_DECIMAL_CURRENCIES.has(code);
}

export function toStripeMinorUnits(amount: number, currency?: string | null): number {
  const safe = Number.isFinite(amount) ? Math.max(0, amount) : 0;
  return isZeroDecimalCurrency(currency) ? Math.round(safe) : Math.round(safe * 100);
}

export function fromStripeMinorUnits(minorUnits: number, currency?: string | null): number {
  const safe = Number.isFinite(minorUnits) ? minorUnits : 0;
  return isZeroDecimalCurrency(currency) ? Math.round(safe) : safe / 100;
}

/**
 * Formats a numeric amount using Intl.NumberFormat with the target ISO-4217 currency.
 */
export function formatCurrency(
  amount: number,
  currency?: string | null,
  localeOrOptions?: string | Intl.NumberFormatOptions
): string {
  const code = normalizeCurrencyCode(currency, 'USD');
  const safeAmount = Number.isFinite(amount) ? amount : 0;
  const zeroDecimal = isZeroDecimalCurrency(code);
  const locale = typeof localeOrOptions === 'string' ? localeOrOptions : undefined;
  const extraOpts = localeOrOptions && typeof localeOrOptions === 'object' ? localeOrOptions : undefined;

  const defaultDigits = zeroDecimal ? 0 : 2;
  const maxFrac = extraOpts?.maximumFractionDigits !== undefined
    ? (zeroDecimal ? 0 : extraOpts.maximumFractionDigits)
    : defaultDigits;
  const minFrac = extraOpts?.minimumFractionDigits !== undefined
    ? Math.min(extraOpts.minimumFractionDigits, maxFrac)
    : Math.min(defaultDigits, maxFrac);

  try {
    return new Intl.NumberFormat(locale || undefined, {
      ...extraOpts,
      style: 'currency',
      currency: code,
      minimumFractionDigits: minFrac,
      maximumFractionDigits: maxFrac,
    }).format(safeAmount);
  } catch {
    const sym = getCurrencySymbol(code);
    return `${sym}${maxFrac === 0 ? Math.round(safeAmount).toLocaleString() : safeAmount.toFixed(maxFrac)}`;
  }
}

export function formatMinorCurrency(
  minorUnits: number,
  currency?: string | null,
  localeOrOptions?: string | Intl.NumberFormatOptions
): string {
  return formatCurrency(fromStripeMinorUnits(minorUnits, currency), currency, localeOrOptions);
}

export interface CurrencyTotalBucket {
  currency: CurrencyCode;
  total: number;
  count: number;
}

/**
 * Groups mixed-currency entries into per-currency buckets so USD, EUR, GBP, JPY, etc.
 * are never naively summed together as a single number.
 */
export function groupAmountsByCurrency(
  entries: Array<{ amount: number; currency?: string | null }>,
  fallbackCurrency?: string
): CurrencyTotalBucket[];
export function groupAmountsByCurrency<T>(
  entries: T[],
  getAmount: (item: T) => number,
  getCurrency: (item: T) => string | null | undefined,
  fallbackCurrency?: string
): CurrencyTotalBucket[];
export function groupAmountsByCurrency<T>(
  entries: T[],
  secondArg?: string | ((item: T) => number),
  thirdArg?: (item: T) => string | null | undefined,
  fourthArg?: string
): CurrencyTotalBucket[] {
  const usesAccessors = typeof secondArg === 'function';
  const fallback = normalizeCurrencyCode(
    usesAccessors ? (fourthArg || 'USD') : ((secondArg as string | undefined) || 'USD'),
    'USD'
  );
  const map = new Map<CurrencyCode, CurrencyTotalBucket>();

  for (const entry of entries || []) {
    const amt = usesAccessors
      ? Number((secondArg as (item: T) => number)(entry))
      : Number((entry as any)?.amount);
    if (!Number.isFinite(amt)) continue;
    const rawCurrency = usesAccessors
      ? thirdArg?.(entry)
      : (entry as any)?.currency;
    const code = normalizeCurrencyCode(rawCurrency, fallback);
    const existing = map.get(code);
    if (existing) {
      existing.total += amt;
      existing.count += 1;
    } else {
      map.set(code, { currency: code, total: amt, count: 1 });
    }
  }

  return Array.from(map.values()).sort((a, b) => Math.abs(b.total) - Math.abs(a.total));
}

export type MultiCurrencyTotalInput =
  | Array<{ amount: number; currency?: string | null }>
  | Array<{ total: number; currency?: string | null; count?: number }>
  | Record<string, number>;

/**
 * Formats an array of currency-tagged amounts, pre-grouped CurrencyTotalBucket[], or a currency->total map.
 * - Empty: returns formatCurrency(0, fallbackCurrency)
 * - Single currency: returns formatted currency string (e.g. "$4,200.00")
 * - Multiple currencies: returns grouped breakdown (e.g. "USD $4,200.00 · EUR €2,850.00")
 */
export function formatMultiCurrencyTotals(
  entries: MultiCurrencyTotalInput,
  fallbackCurrency: string = 'USD',
  localeOrOptions?: string | Intl.NumberFormatOptions
): string {
  const fallback = normalizeCurrencyCode(fallbackCurrency, 'USD');
  const normalizedEntries: Array<{ amount: number; currency?: string | null }> = Array.isArray(entries)
    ? entries.map((item: any) => ({
        amount: typeof item?.amount === 'number' ? item.amount : Number(item?.total),
        currency: item?.currency,
      }))
    : Object.entries(entries || {}).map(([currency, amount]) => ({
        amount: Number(amount),
        currency,
      }));

  const buckets = groupAmountsByCurrency(normalizedEntries, fallback);
  if (buckets.length === 0) {
    return formatCurrency(0, fallback, localeOrOptions);
  }
  if (buckets.length === 1) {
    return formatCurrency(buckets[0].total, buckets[0].currency, localeOrOptions);
  }
  return buckets
    .map((b) => `${b.currency} ${formatCurrency(b.total, b.currency, localeOrOptions)}`)
    .join(' · ');
}

/**
 * Returns currency-appropriate quick-cash bill denominations for POS tender buttons.
 */
export function getQuickCashDenominations(currency?: string | null): number[] {
  const code = normalizeCurrencyCode(currency, 'USD');
  if (code === 'JPY') return [1000, 2000, 5000, 10000];
  if (code === 'MXN' || code === 'SEK') return [50, 100, 200, 500];
  return [10, 20, 50, 100];
}

const COUNTRY_DEFAULT_TIMEZONES: Record<string, string> = {
  US: 'America/New_York',
  CA: 'America/Toronto',
  GB: 'Europe/London',
  IE: 'Europe/Dublin',
  DE: 'Europe/Berlin',
  FR: 'Europe/Paris',
  NL: 'Europe/Amsterdam',
  BE: 'Europe/Paris',
  ES: 'Europe/Madrid',
  IT: 'Europe/Rome',
  CH: 'Europe/Zurich',
  AT: 'Europe/Berlin',
  SE: 'Europe/Stockholm',
  NO: 'Europe/Oslo',
  DK: 'Europe/Berlin',
  FI: 'Europe/Helsinki',
  PL: 'Europe/Warsaw',
  CZ: 'Europe/Prague',
  PT: 'Europe/Lisbon',
  GR: 'Europe/Athens',
  JP: 'Asia/Tokyo',
  KR: 'Asia/Seoul',
  SG: 'Asia/Singapore',
  IN: 'Asia/Kolkata',
  AU: 'Australia/Sydney',
  NZ: 'Pacific/Auckland',
  MX: 'America/Mexico_City',
  BR: 'America/Sao_Paulo',
  AR: 'America/Argentina/Buenos_Aires',
  CL: 'America/Argentina/Buenos_Aires',
  CO: 'America/New_York',
  ZA: 'Africa/Johannesburg',
};

const US_STATE_TIMEZONES: Record<string, string> = {
  CA: 'America/Los_Angeles', OR: 'America/Los_Angeles', WA: 'America/Los_Angeles', NV: 'America/Los_Angeles',
  AZ: 'America/Denver', CO: 'America/Denver', UT: 'America/Denver', NM: 'America/Denver', WY: 'America/Denver', MT: 'America/Denver', ID: 'America/Denver',
  TX: 'America/Chicago', IL: 'America/Chicago', MN: 'America/Chicago', WI: 'America/Chicago', MO: 'America/Chicago', TN: 'America/Chicago', LA: 'America/Chicago', OK: 'America/Chicago', KS: 'America/Chicago', NE: 'America/Chicago', IA: 'America/Chicago', AR: 'America/Chicago', AL: 'America/Chicago', MS: 'America/Chicago',
  NY: 'America/New_York', MA: 'America/New_York', PA: 'America/New_York', FL: 'America/New_York', GA: 'America/New_York', NC: 'America/New_York', VA: 'America/New_York', OH: 'America/New_York', MI: 'America/New_York', NJ: 'America/New_York', MD: 'America/New_York', DC: 'America/New_York', CT: 'America/New_York',
};

export function suggestTimezoneForLocation(
  countryCode?: string | null,
  stateOrProvince?: string | null,
  fallbackTimezone?: string | null
): string {
  const cc = (countryCode || '').trim().toUpperCase();
  const st = (stateOrProvince || '').trim().toUpperCase();
  if ((cc === 'US' || cc === 'USA' || cc === 'UNITED STATES') && st && US_STATE_TIMEZONES[st]) {
    return US_STATE_TIMEZONES[st];
  }
  if (cc === 'CA' || cc === 'CANADA') {
    if (st === 'BC') return 'America/Vancouver';
    if (st === 'AB' || st === 'SK') return 'America/Denver';
    if (st === 'MB') return 'America/Chicago';
    return 'America/Toronto';
  }
  if (cc === 'AU' || cc === 'AUSTRALIA') {
    if (st === 'WA') return 'Australia/Perth';
    if (st === 'VIC') return 'Australia/Melbourne';
    return 'Australia/Sydney';
  }
  if (COUNTRY_DEFAULT_TIMEZONES[cc]) {
    return COUNTRY_DEFAULT_TIMEZONES[cc];
  }
  return (fallbackTimezone && fallbackTimezone.trim()) || detectBrowserTimezone();
}

/**
 * Formats a display time string (e.g. "19:30", "7:30 PM", "Doors 20:00", or ISO timestamp)
 * honoring the user's preferred clock format ('12h' vs '24h').
 */
export function formatClockTime(
  timeInput?: string | null,
  timeFormat?: TimeFormat
): string {
  if (!timeInput || !String(timeInput).trim()) return '';
  const effectiveFormat: TimeFormat =
    timeFormat || readStoredLocalePreferences().timeFormat || detectDefaultLocalePreferences().timeFormat;
  let str = String(timeInput).trim();

  // Handle ISO timestamps containing T19:30
  const isoMatch = str.match(/T(\d{2}):(\d{2})/);
  if (isoMatch) {
    str = `${isoMatch[1]}:${isoMatch[2]}`;
  }

  if (effectiveFormat === '24h') {
    // Convert any 12h AM/PM tokens into 24h HH:MM
    str = str.replace(/\b(\d{1,2}):(\d{2})\s*(AM|PM)\b/gi, (_m, hStr, min, meridiem) => {
      let h = parseInt(hStr, 10);
      const upper = String(meridiem).toUpperCase();
      if (upper === 'PM' && h < 12) h += 12;
      if (upper === 'AM' && h === 12) h = 0;
      return `${String(h).padStart(2, '0')}:${min}`;
    });
    // Zero-pad bare H:MM -> HH:MM
    str = str.replace(/\b(\d):(\d{2})\b/g, '0$1:$2');
    return str;
  }

  // 12h output: normalize any existing AM/PM duplicates
  if (/\b\d{1,2}:\d{2}\s*(AM|PM)\b/i.test(str)) {
    return str
      .replace(/\b(\d{1,2}:\d{2})\s*(am|pm)\b/gi, (_m, hm, ap) => `${hm} ${String(ap).toUpperCase()}`)
      .replace(/\s*(AM|PM)\s*(AM|PM)/gi, ' $1');
  }

  // Convert 24h HH:MM -> H:MM AM/PM
  return str.replace(/\b([01]?[0-9]|2[0-3]):([0-5][0-9])(?::[0-5][0-9])?(?!\s*(?:AM|PM))\b/gi, (_m, hStr, min) => {
    let hour = parseInt(hStr, 10);
    const ampm = hour >= 12 ? 'PM' : 'AM';
    hour = hour % 12 || 12;
    return `${hour}:${min} ${ampm}`;
  });
}

export function formatTimezoneShort(timezone?: string | null, date: Date = new Date()): string {
  const tz = typeof timezone === 'string' && timezone.trim() ? timezone.trim() : '';
  if (!tz) return '';
  try {
    const parts = new Intl.DateTimeFormat(undefined, {
      timeZone: tz,
      timeZoneName: 'short',
    }).formatToParts(date);
    const tzPart = parts.find((p) => p.type === 'timeZoneName')?.value;
    return tzPart || tz;
  } catch {
    return tz;
  }
}

export function formatTimeWithPreference(
  dateInput: Date | string | number,
  timeFormat: TimeFormat = '12h',
  timezone?: string
): string {
  const date = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (Number.isNaN(date.getTime())) return '';
  try {
    return new Intl.DateTimeFormat(undefined, {
      hour: '2-digit',
      minute: '2-digit',
      hour12: timeFormat === '12h',
      ...(timezone ? { timeZone: timezone } : {}),
    }).format(date);
  } catch {
    return date.toLocaleTimeString(undefined, { hour12: timeFormat === '12h' });
  }
}

export function formatTimeRangeWithPreference(
  timeInput?: string | null,
  timeFormat?: TimeFormat
): string {
  if (!timeInput || !String(timeInput).trim()) return '';
  const clean = String(timeInput).trim();
  if (clean.includes('-')) {
    return clean
      .split('-')
      .map((part) => formatClockTime(part.trim(), timeFormat))
      .join(' - ');
  }
  return formatClockTime(clean, timeFormat);
}

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;
const SHORT_WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
const LONG_WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const;

export type DateDisplayStyle = 'numeric' | 'short' | 'medium' | 'weekday-short' | 'weekday-long';

function parseCalendarDate(dateInput?: Date | string | number | null): Date | null {
  if (dateInput === null || dateInput === undefined || dateInput === '') return null;
  if (dateInput instanceof Date) {
    return Number.isNaN(dateInput.getTime()) ? null : dateInput;
  }
  if (typeof dateInput === 'number') {
    const d = new Date(dateInput);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  const str = String(dateInput).trim();
  if (!str) return null;
  const isoDateOnly = str.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (isoDateOnly) {
    const year = parseInt(isoDateOnly[1], 10);
    const month = parseInt(isoDateOnly[2], 10) - 1;
    const day = parseInt(isoDateOnly[3], 10);
    const localDate = new Date(year, month, day);
    return Number.isNaN(localDate.getTime()) ? null : localDate;
  }
  const d = new Date(str);
  return Number.isNaN(d.getTime()) ? null : d;
}

/**
 * Formats a date honoring the user's DD/MM/YYYY vs MM/DD/YYYY preference.
 * Supports numeric ("18/12/2026" vs "12/18/2026") as well as short/medium/weekday labels.
 */
export function formatDateWithPreference(
  dateInput?: Date | string | number | null,
  dateFormat?: DateFormat,
  style: DateDisplayStyle = 'numeric'
): string {
  const date = parseCalendarDate(dateInput);
  if (!date) return typeof dateInput === 'string' ? dateInput : '';

  const effectiveFormat: DateFormat =
    dateFormat || readStoredLocalePreferences().dateFormat || detectDefaultLocalePreferences().dateFormat;

  const dayNum = date.getDate();
  const monthIdx = date.getMonth();
  const year = date.getFullYear();
  const dd = String(dayNum).padStart(2, '0');
  const mm = String(monthIdx + 1).padStart(2, '0');
  const monthShort = SHORT_MONTHS[monthIdx] || '';

  if (style === 'numeric') {
    return effectiveFormat === 'DD/MM/YYYY' ? `${dd}/${mm}/${year}` : `${mm}/${dd}/${year}`;
  }
  if (style === 'short') {
    return effectiveFormat === 'DD/MM/YYYY' ? `${dayNum} ${monthShort}` : `${monthShort} ${dayNum}`;
  }
  if (style === 'medium') {
    return effectiveFormat === 'DD/MM/YYYY'
      ? `${dayNum} ${monthShort} ${year}`
      : `${monthShort} ${dayNum}, ${year}`;
  }
  if (style === 'weekday-short') {
    const wd = SHORT_WEEKDAYS[date.getDay()] || '';
    return effectiveFormat === 'DD/MM/YYYY'
      ? `${wd}, ${dayNum} ${monthShort} ${year}`
      : `${wd}, ${monthShort} ${dayNum}, ${year}`;
  }
  const wdLong = LONG_WEEKDAYS[date.getDay()] || '';
  return effectiveFormat === 'DD/MM/YYYY'
    ? `${wdLong}, ${dayNum} ${monthShort} ${year}`
    : `${wdLong}, ${monthShort} ${dayNum}, ${year}`;
}

export function formatDistanceWithUnit(miles: number, unit: DistanceUnit = 'mi'): string {
  const safeMiles = Number.isFinite(miles) ? miles : 0;
  if (unit === 'km') {
    const km = Math.round(safeMiles * 1.60934);
    return `${km.toLocaleString()} km`;
  }
  return `${Math.round(safeMiles).toLocaleString()} mi`;
}

export function useLocalePreferences(
  activeBandOrOptions?: any | null,
  userProfileArg?: any | null
) {
  const isOptionsBag =
    activeBandOrOptions &&
    typeof activeBandOrOptions === 'object' &&
    userProfileArg === undefined &&
    ('activeBand' in activeBandOrOptions || 'userProfile' in activeBandOrOptions) &&
    !('band_name' in activeBandOrOptions) &&
    !('default_currency' in activeBandOrOptions);

  const activeBand = isOptionsBag ? activeBandOrOptions.activeBand : activeBandOrOptions;
  const userProfile = isOptionsBag ? activeBandOrOptions.userProfile : userProfileArg;

  const [preferences, setPreferences] = useState<LocalePreferences>(() =>
    resolveLocalePreferences(activeBand, userProfile)
  );
  const preferencesRef = useRef<LocalePreferences>(preferences);
  preferencesRef.current = preferences;

  useEffect(() => {
    const resolved = resolveLocalePreferences(activeBand, userProfile);
    preferencesRef.current = resolved;
    setPreferences(resolved);
  }, [
    activeBand?.id,
    activeBand?.default_currency,
    activeBand?.distance_unit,
    activeBand?.time_format,
    activeBand?.date_format,
    activeBand?.timezone,
    userProfile?.id,
    userProfile?.preferred_currency,
    userProfile?.distance_unit,
    userProfile?.time_format,
    userProfile?.date_format,
    userProfile?.timezone,
    userProfile?.promoter_metadata?.currency,
    userProfile?.promoter_metadata?.date_format,
  ]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleEvent = (e: Event) => {
      const detail = (e as CustomEvent<LocalePreferences>).detail;
      if (detail && typeof detail === 'object') {
        const merged = { ...preferencesRef.current, ...detail };
        preferencesRef.current = merged;
        setPreferences(merged);
      } else {
        const resolved = resolveLocalePreferences(activeBand, userProfile);
        preferencesRef.current = resolved;
        setPreferences(resolved);
      }
    };
    const handleStorage = (e: StorageEvent) => {
      if (e.key === LOCALE_PREFS_STORAGE_KEY || e.key === LEGACY_BUYER_PREFS_KEY) {
        const resolved = resolveLocalePreferences(activeBand, userProfile);
        preferencesRef.current = resolved;
        setPreferences(resolved);
      }
    };
    window.addEventListener(LOCALE_PREFS_EVENT, handleEvent);
    window.addEventListener('storage', handleStorage);
    return () => {
      window.removeEventListener(LOCALE_PREFS_EVENT, handleEvent);
      window.removeEventListener('storage', handleStorage);
    };
  }, [activeBand, userProfile]);

  const updatePreferences = useCallback(
    (patch: Partial<LocalePreferences>) => {
      const prev = preferencesRef.current;
      const next: LocalePreferences = {
        currency: patch.currency ? normalizeCurrencyCode(patch.currency, prev.currency) : prev.currency,
        distanceUnit: patch.distanceUnit === 'km' || patch.distanceUnit === 'mi' ? patch.distanceUnit : prev.distanceUnit,
        timeFormat: patch.timeFormat === '24h' || patch.timeFormat === '12h' ? patch.timeFormat : prev.timeFormat,
        dateFormat: patch.dateFormat === 'DD/MM/YYYY' || patch.dateFormat === 'MM/DD/YYYY' ? patch.dateFormat : prev.dateFormat,
        timezone: patch.timezone !== undefined && patch.timezone.trim() ? patch.timezone.trim() : prev.timezone,
        ...(patch.country !== undefined
          ? (patch.country.trim() ? { country: patch.country.trim().toUpperCase() } : {})
          : (prev.country ? { country: prev.country } : {})),
      };
      preferencesRef.current = next;
      setPreferences(next);
      writeStoredLocalePreferences(next);
    },
    []
  );

  const fmtCurrency = useCallback(
    (amount: number, currencyOverride?: string | null) =>
      formatCurrency(amount, currencyOverride || preferences.currency),
    [preferences.currency]
  );

  const fmtTime = useCallback(
    (dateInput: Date | string | number) =>
      formatTimeWithPreference(dateInput, preferences.timeFormat, preferences.timezone),
    [preferences.timeFormat, preferences.timezone]
  );

  const fmtDate = useCallback(
    (dateInput?: Date | string | number | null, style: DateDisplayStyle = 'numeric') =>
      formatDateWithPreference(dateInput, preferences.dateFormat, style),
    [preferences.dateFormat]
  );

  const fmtDistance = useCallback(
    (miles: number) => formatDistanceWithUnit(miles, preferences.distanceUnit),
    [preferences.distanceUnit]
  );

  return {
    ...preferences,
    preferences,
    prefs: preferences,
    updatePreferences,
    formatCurrency: fmtCurrency,
    formatTime: fmtTime,
    formatDate: fmtDate,
    formatDistance: fmtDistance,
  };
}
