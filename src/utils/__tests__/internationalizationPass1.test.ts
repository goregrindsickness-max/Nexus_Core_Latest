import { describe, it, expect } from 'vitest';
import {
  COUNTRIES,
  normalizeCountryCode,
  isUnitedStatesCountry,
  isStateRequiredCountry,
  formatLocationDisplay,
  getCountryTaxConfig,
} from '../../constants/location';
import { resolveZipCode } from '../../services/schemaResilienceService';
import {
  normalizeCurrencyCode,
  formatCurrency,
  formatDistanceWithUnit,
  formatTimeWithPreference,
  resolveLocalePreferences,
  SUPPORTED_CURRENCIES,
} from '../localePreferences';
import { hasCompletePersonalShipping } from '../buyerPersonalIdentity';
import {
  normalizeStripeConnectCountry,
  STRIPE_CONNECT_EXPRESS_SUPPORTED_COUNTRIES,
} from '../../../server/routes/payments';

describe('Internationalization Pass 1: Country Codes & Location Helpers', () => {
  it('uses canonical ISO-3166 alpha-2 codes in COUNTRIES (plus OTHER)', () => {
    for (const c of COUNTRIES) {
      expect(c.code === 'OTHER' || /^[A-Z]{2}$/.test(c.code)).toBe(true);
    }
    const codes = new Set(COUNTRIES.map((c) => c.code));
    for (const required of ['US', 'CA', 'GB', 'DE', 'FR', 'AU', 'JP', 'MX', 'NL', 'CH', 'ES', 'SE', 'NO', 'FI', 'DK', 'BE', 'AT', 'PL', 'IT', 'IE', 'PT', 'CZ', 'BR', 'NZ', 'KR', 'SG', 'ZA', 'IN', 'AR', 'CL', 'CO', 'OTHER']) {
      expect(codes.has(required)).toBe(true);
    }
  });

  it('normalizes legacy alpha-3 codes, aliases, and full names to canonical ISO-2', () => {
    expect(normalizeCountryCode('USA')).toBe('US');
    expect(normalizeCountryCode('United States')).toBe('US');
    expect(normalizeCountryCode('GBR')).toBe('GB');
    expect(normalizeCountryCode('UK')).toBe('GB');
    expect(normalizeCountryCode('DEU')).toBe('DE');
    expect(normalizeCountryCode('SWE')).toBe('SE');
    expect(normalizeCountryCode('IRL')).toBe('IE');
    expect(normalizeCountryCode('MEX')).toBe('MX');
    expect(normalizeCountryCode('AUT')).toBe('AT');
    expect(normalizeCountryCode('PRT')).toBe('PT');
    expect(normalizeCountryCode('CAN')).toBe('CA');
    expect(normalizeCountryCode('AUS')).toBe('AU');
    expect(normalizeCountryCode('JPN')).toBe('JP');
    expect(normalizeCountryCode('FRA')).toBe('FR');
    expect(normalizeCountryCode('NLD')).toBe('NL');
    expect(normalizeCountryCode('CHE')).toBe('CH');
    expect(normalizeCountryCode('ESP')).toBe('ES');
    expect(normalizeCountryCode('BRA')).toBe('BR');
    expect(normalizeCountryCode('OTHER')).toBe('OTHER');
    expect(normalizeCountryCode('', 'US')).toBe('US');
  });

  it('distinguishes US vs state-required vs state-optional countries', () => {
    expect(isUnitedStatesCountry('US')).toBe(true);
    expect(isUnitedStatesCountry('USA')).toBe(true);
    expect(isUnitedStatesCountry('DE')).toBe(false);

    expect(isStateRequiredCountry('US')).toBe(true);
    expect(isStateRequiredCountry('CA')).toBe(true);
    expect(isStateRequiredCountry('AU')).toBe(true);
    expect(isStateRequiredCountry('GB')).toBe(false);
    expect(isStateRequiredCountry('DE')).toBe(false);
    expect(isStateRequiredCountry('JP')).toBe(false);
    expect(isStateRequiredCountry('SG')).toBe(false);
  });

  it('does not corrupt international city names with US state abbreviations in formatLocationDisplay', () => {
    expect(formatLocationDisplay('Rio de Janeiro')).toBe('Rio de Janeiro');
    expect(formatLocationDisplay('La Paz')).toBe('La Paz');
    expect(formatLocationDisplay('Al Ain')).toBe('Al Ain');
    expect(formatLocationDisplay('Berlin, Germany')).toBe('Berlin, Germany');
    expect(formatLocationDisplay('Austin, TX')).toBe('Austin, Texas, United States');
    expect(formatLocationDisplay('Austin, Texas')).toBe('Austin, Texas, United States');
    expect(formatLocationDisplay('')).toBe('Global');
  });

  it('returns country-aware tax ID and legal entity labels', () => {
    const usCfg = getCountryTaxConfig('US');
    expect(usCfg.taxIdLabel).toContain('EIN');
    const deCfg = getCountryTaxConfig('DE');
    expect(deCfg.taxIdLabel).toContain('VAT');
    expect(deCfg.taxIdLabel).not.toContain('SSN');
  });
});

describe('Internationalization Pass 1: US ZIP Resolver Guard', () => {
  it('resolves US 5-digit ZIP codes only when country is US/USA', () => {
    expect(resolveZipCode('90210', 'US')).toBe('Los Angeles, CA');
    expect(resolveZipCode('90210', 'USA')).toBe('Los Angeles, CA');
  });

  it('leaves non-US 5-digit postal codes and omitted-country codes untouched', () => {
    expect(resolveZipCode('10115', 'DE')).toBe('10115');
    expect(resolveZipCode('75001', 'FR')).toBe('75001');
    expect(resolveZipCode('60611', 'MX')).toBe('60611');
    expect(resolveZipCode('90210')).toBe('90210');
  });
});

describe('Internationalization Pass 1: Stripe Connect Country Normalization', () => {
  it('normalizes legacy alpha-3 codes to valid Stripe Connect Express ISO-2 codes', () => {
    expect(normalizeStripeConnectCountry('IRL')).toBe('IE');
    expect(normalizeStripeConnectCountry('SWE')).toBe('SE');
    expect(normalizeStripeConnectCountry('AUT')).toBe('AT');
    expect(normalizeStripeConnectCountry('PRT')).toBe('PT');
    expect(normalizeStripeConnectCountry('GBR')).toBe('GB');
    expect(normalizeStripeConnectCountry('USA')).toBe('US');

    expect(STRIPE_CONNECT_EXPRESS_SUPPORTED_COUNTRIES.has('IE')).toBe(true);
    expect(STRIPE_CONNECT_EXPRESS_SUPPORTED_COUNTRIES.has('SE')).toBe(true);
    expect(STRIPE_CONNECT_EXPRESS_SUPPORTED_COUNTRIES.has('DE')).toBe(true);
    expect(STRIPE_CONNECT_EXPRESS_SUPPORTED_COUNTRIES.has('OTHER')).toBe(false);
  });
});

describe('Internationalization Pass 1: Locale Preferences & Shipping Validation', () => {
  it('supports all 11 global currencies and formats with Intl.NumberFormat', () => {
    expect(SUPPORTED_CURRENCIES.length).toBe(11);
    expect(normalizeCurrencyCode('EUR (€)')).toBe('EUR');
    expect(normalizeCurrencyCode('gbp')).toBe('GBP');
    expect(normalizeCurrencyCode('INVALID')).toBe('USD');

    expect(formatCurrency(100, 'USD')).toContain('100');
    expect(formatCurrency(100, 'EUR')).toContain('€');
    expect(formatCurrency(100, 'GBP')).toContain('£');
    expect(formatCurrency(1500, 'JPY')).not.toContain('.00');
  });

  it('resolves locale preferences with Band > UserProfile > fallback precedence', () => {
    const resolved = resolveLocalePreferences(
      { default_currency: 'EUR', distance_unit: 'km', time_format: '24h', timezone: 'Europe/Berlin' },
      { preferred_currency: 'GBP', distance_unit: 'mi', time_format: '12h', timezone: 'Europe/London' }
    );
    expect(resolved.currency).toBe('EUR');
    expect(resolved.distanceUnit).toBe('km');
    expect(resolved.timeFormat).toBe('24h');
    expect(resolved.timezone).toBe('Europe/Berlin');

    const profileOnly = resolveLocalePreferences(null, {
      preferred_currency: 'GBP',
      distance_unit: 'km',
      time_format: '24h',
      timezone: 'Europe/London',
    });
    expect(profileOnly.currency).toBe('GBP');
    expect(profileOnly.distanceUnit).toBe('km');
  });

  it('formats distance units and 12h/24h time preferences accurately', () => {
    expect(formatDistanceWithUnit(100, 'mi')).toBe('100 mi');
    expect(formatDistanceWithUnit(100, 'km')).toBe('161 km');
    const sampleDate = new Date('2026-06-01T19:30:00Z');
    expect(formatTimeWithPreference(sampleDate, '24h', 'UTC')).toContain('19:30');
    expect(formatTimeWithPreference(sampleDate, '12h', 'UTC').toUpperCase()).toMatch(/0?7:30\s*PM/);
  });

  it('allows international shipping addresses without state when country does not require state', () => {
    expect(
      hasCompletePersonalShipping({
        name: 'Alex Morgan',
        street: '10 Downing St',
        city: 'London',
        state: '',
        zip: 'SW1A 2AA',
        country: 'GB',
      })
    ).toBe(true);

    expect(
      hasCompletePersonalShipping({
        name: 'Alex Morgan',
        street: '123 Main St',
        city: 'Austin',
        state: '',
        zip: '78701',
        country: 'US',
      })
    ).toBe(false);

    expect(
      hasCompletePersonalShipping({
        name: 'Alex Morgan',
        street: '123 Main St',
        city: 'Austin',
        state: 'TX',
        zip: '78701',
        country: 'US',
      })
    ).toBe(true);
  });
});
