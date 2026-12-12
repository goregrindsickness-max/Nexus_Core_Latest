export interface StateOption {
  code: string;
  name: string;
}

export interface CountryOption {
  code: string;
  name: string;
}

export const US_STATES: StateOption[] = [
  { code: 'AL', name: 'Alabama' },
  { code: 'AK', name: 'Alaska' },
  { code: 'AZ', name: 'Arizona' },
  { code: 'AR', name: 'Arkansas' },
  { code: 'CA', name: 'California' },
  { code: 'CO', name: 'Colorado' },
  { code: 'CT', name: 'Connecticut' },
  { code: 'DE', name: 'Delaware' },
  { code: 'FL', name: 'Florida' },
  { code: 'GA', name: 'Georgia' },
  { code: 'HI', name: 'Hawaii' },
  { code: 'ID', name: 'Idaho' },
  { code: 'IL', name: 'Illinois' },
  { code: 'IN', name: 'Indiana' },
  { code: 'IA', name: 'Iowa' },
  { code: 'KS', name: 'Kansas' },
  { code: 'KY', name: 'Kentucky' },
  { code: 'LA', name: 'Louisiana' },
  { code: 'ME', name: 'Maine' },
  { code: 'MD', name: 'Maryland' },
  { code: 'MA', name: 'Massachusetts' },
  { code: 'MI', name: 'Michigan' },
  { code: 'MN', name: 'Minnesota' },
  { code: 'MS', name: 'Mississippi' },
  { code: 'MO', name: 'Missouri' },
  { code: 'MT', name: 'Montana' },
  { code: 'NE', name: 'Nebraska' },
  { code: 'NV', name: 'Nevada' },
  { code: 'NH', name: 'New Hampshire' },
  { code: 'NJ', name: 'New Jersey' },
  { code: 'NM', name: 'New Mexico' },
  { code: 'NY', name: 'New York' },
  { code: 'NC', name: 'North Carolina' },
  { code: 'ND', name: 'North Dakota' },
  { code: 'OH', name: 'Ohio' },
  { code: 'OK', name: 'Oklahoma' },
  { code: 'OR', name: 'Oregon' },
  { code: 'PA', name: 'Pennsylvania' },
  { code: 'RI', name: 'Rhode Island' },
  { code: 'SC', name: 'South Carolina' },
  { code: 'SD', name: 'South Dakota' },
  { code: 'TN', name: 'Tennessee' },
  { code: 'TX', name: 'Texas' },
  { code: 'UT', name: 'Utah' },
  { code: 'VT', name: 'Vermont' },
  { code: 'VA', name: 'Virginia' },
  { code: 'WA', name: 'Washington' },
  { code: 'WV', name: 'West Virginia' },
  { code: 'WI', name: 'Wisconsin' },
  { code: 'WY', name: 'Wyoming' },
];

export const COUNTRIES: CountryOption[] = [
  { code: 'US', name: 'United States' },
  { code: 'CA', name: 'Canada' },
  { code: 'GB', name: 'United Kingdom' },
  { code: 'DE', name: 'Germany' },
  { code: 'FR', name: 'France' },
  { code: 'AU', name: 'Australia' },
  { code: 'JP', name: 'Japan' },
  { code: 'MX', name: 'Mexico' },
  { code: 'NL', name: 'Netherlands' },
  { code: 'CH', name: 'Switzerland' },
  { code: 'ES', name: 'Spain' },
  { code: 'SE', name: 'Sweden' },
  { code: 'NO', name: 'Norway' },
  { code: 'FI', name: 'Finland' },
  { code: 'DK', name: 'Denmark' },
  { code: 'BE', name: 'Belgium' },
  { code: 'AT', name: 'Austria' },
  { code: 'PL', name: 'Poland' },
  { code: 'IT', name: 'Italy' },
  { code: 'IE', name: 'Ireland' },
  { code: 'PT', name: 'Portugal' },
  { code: 'CZ', name: 'Czech Republic' },
  { code: 'BR', name: 'Brazil' },
  { code: 'NZ', name: 'New Zealand' },
  { code: 'KR', name: 'South Korea' },
  { code: 'SG', name: 'Singapore' },
  { code: 'ZA', name: 'South Africa' },
  { code: 'IN', name: 'India' },
  { code: 'AR', name: 'Argentina' },
  { code: 'CL', name: 'Chile' },
  { code: 'CO', name: 'Colombia' },
  { code: 'EG', name: 'Egypt' },
  { code: 'EE', name: 'Estonia' },
  { code: 'GR', name: 'Greece' },
  { code: 'HU', name: 'Hungary' },
  { code: 'IS', name: 'Iceland' },
  { code: 'ID', name: 'Indonesia' },
  { code: 'IL', name: 'Israel' },
  { code: 'JM', name: 'Jamaica' },
  { code: 'KE', name: 'Kenya' },
  { code: 'LV', name: 'Latvia' },
  { code: 'LT', name: 'Lithuania' },
  { code: 'MY', name: 'Malaysia' },
  { code: 'NG', name: 'Nigeria' },
  { code: 'PE', name: 'Peru' },
  { code: 'PH', name: 'Philippines' },
  { code: 'RO', name: 'Romania' },
  { code: 'SA', name: 'Saudi Arabia' },
  { code: 'SK', name: 'Slovakia' },
  { code: 'TH', name: 'Thailand' },
  { code: 'TR', name: 'Turkey' },
  { code: 'AE', name: 'United Arab Emirates' },
  { code: 'UY', name: 'Uruguay' },
  { code: 'VN', name: 'Vietnam' },
  { code: 'OTHER', name: 'Other / Global' },
];

/**
 * Stripe Connect Express supported ISO-3166 alpha-2 country codes.
 */
export const STRIPE_CONNECT_COUNTRIES: CountryOption[] = [
  { code: 'US', name: 'United States' },
  { code: 'CA', name: 'Canada' },
  { code: 'GB', name: 'United Kingdom' },
  { code: 'DE', name: 'Germany' },
  { code: 'FR', name: 'France' },
  { code: 'AU', name: 'Australia' },
  { code: 'JP', name: 'Japan' },
  { code: 'MX', name: 'Mexico' },
  { code: 'NL', name: 'Netherlands' },
  { code: 'CH', name: 'Switzerland' },
  { code: 'ES', name: 'Spain' },
  { code: 'SE', name: 'Sweden' },
  { code: 'NO', name: 'Norway' },
  { code: 'FI', name: 'Finland' },
  { code: 'DK', name: 'Denmark' },
  { code: 'BE', name: 'Belgium' },
  { code: 'AT', name: 'Austria' },
  { code: 'PL', name: 'Poland' },
  { code: 'IT', name: 'Italy' },
  { code: 'IE', name: 'Ireland' },
  { code: 'PT', name: 'Portugal' },
  { code: 'CZ', name: 'Czech Republic' },
  { code: 'BR', name: 'Brazil' },
  { code: 'NZ', name: 'New Zealand' },
  { code: 'SG', name: 'Singapore' },
  { code: 'AE', name: 'United Arab Emirates' },
  { code: 'BG', name: 'Bulgaria' },
  { code: 'CY', name: 'Cyprus' },
  { code: 'EE', name: 'Estonia' },
  { code: 'GR', name: 'Greece' },
  { code: 'HK', name: 'Hong Kong' },
  { code: 'HR', name: 'Croatia' },
  { code: 'HU', name: 'Hungary' },
  { code: 'ID', name: 'Indonesia' },
  { code: 'LT', name: 'Lithuania' },
  { code: 'LU', name: 'Luxembourg' },
  { code: 'LV', name: 'Latvia' },
  { code: 'MT', name: 'Malta' },
  { code: 'MY', name: 'Malaysia' },
  { code: 'RO', name: 'Romania' },
  { code: 'SI', name: 'Slovenia' },
  { code: 'SK', name: 'Slovakia' },
  { code: 'TH', name: 'Thailand' },
];

export const STRIPE_CONNECT_COUNTRY_CODES = new Set(
  STRIPE_CONNECT_COUNTRIES.map((c) => c.code)
);

const COUNTRY_ALIAS_TO_ISO2: Record<string, string> = {
  // Alpha-3 -> Alpha-2
  USA: 'US',
  CAN: 'CA',
  GBR: 'GB',
  UK: 'GB',
  DEU: 'DE',
  FRA: 'FR',
  AUS: 'AU',
  JPN: 'JP',
  MEX: 'MX',
  NLD: 'NL',
  CHE: 'CH',
  ESP: 'ES',
  SWE: 'SE',
  NOR: 'NO',
  FIN: 'FI',
  DNK: 'DK',
  BEL: 'BE',
  AUT: 'AT',
  POL: 'PL',
  ITA: 'IT',
  IRL: 'IE',
  PRT: 'PT',
  CZE: 'CZ',
  BRA: 'BR',
  NZL: 'NZ',
  KOR: 'KR',
  SGP: 'SG',
  ZAF: 'ZA',
  IND: 'IN',
  ARG: 'AR',
  CHL: 'CL',
  COL: 'CO',
  EGY: 'EG',
  EST: 'EE',
  GRC: 'GR',
  HUN: 'HU',
  ISL: 'IS',
  IDN: 'ID',
  ISR: 'IL',
  JAM: 'JM',
  KEN: 'KE',
  LVA: 'LV',
  LTU: 'LT',
  MYS: 'MY',
  NGA: 'NG',
  PER: 'PE',
  PHL: 'PH',
  ROU: 'RO',
  SAU: 'SA',
  SVK: 'SK',
  THA: 'TH',
  TUR: 'TR',
  ARE: 'AE',
  URY: 'UY',
  VNM: 'VN',
  BGR: 'BG',
  CYP: 'CY',
  HKG: 'HK',
  HRV: 'HR',
  LUX: 'LU',
  MLT: 'MT',
  SVN: 'SI',
  // Common full-name / colloquial aliases
  'UNITED STATES': 'US',
  'UNITED STATES OF AMERICA': 'US',
  'U.S.': 'US',
  'U.S.A.': 'US',
  AMERICA: 'US',
  'UNITED KINGDOM': 'GB',
  'GREAT BRITAIN': 'GB',
  ENGLAND: 'GB',
  SCOTLAND: 'GB',
  WALES: 'GB',
  'NORTHERN IRELAND': 'GB',
  CANADA: 'CA',
  GERMANY: 'DE',
  DEUTSCHLAND: 'DE',
  FRANCE: 'FR',
  AUSTRALIA: 'AU',
  JAPAN: 'JP',
  MEXICO: 'MX',
  NETHERLANDS: 'NL',
  'THE NETHERLANDS': 'NL',
  HOLLAND: 'NL',
  SWITZERLAND: 'CH',
  SPAIN: 'ES',
  SWEDEN: 'SE',
  NORWAY: 'NO',
  FINLAND: 'FI',
  DENMARK: 'DK',
  BELGIUM: 'BE',
  AUSTRIA: 'AT',
  POLAND: 'PL',
  ITALY: 'IT',
  IRELAND: 'IE',
  PORTUGAL: 'PT',
  'CZECH REPUBLIC': 'CZ',
  CZECHIA: 'CZ',
  BRAZIL: 'BR',
  'NEW ZEALAND': 'NZ',
  'SOUTH KOREA': 'KR',
  SINGAPORE: 'SG',
  'SOUTH AFRICA': 'ZA',
  INDIA: 'IN',
  ARGENTINA: 'AR',
  CHILE: 'CL',
  COLOMBIA: 'CO',
  EGYPT: 'EG',
  ESTONIA: 'EE',
  GREECE: 'GR',
  HUNGARY: 'HU',
  ICELAND: 'IS',
  INDONESIA: 'ID',
  ISRAEL: 'IL',
  JAMAICA: 'JM',
  KENYA: 'KE',
  LATVIA: 'LV',
  LITHUANIA: 'LT',
  MALAYSIA: 'MY',
  NIGERIA: 'NG',
  PERU: 'PE',
  PHILIPPINES: 'PH',
  ROMANIA: 'RO',
  'SAUDI ARABIA': 'SA',
  SLOVAKIA: 'SK',
  THAILAND: 'TH',
  TURKEY: 'TR',
  'UNITED ARAB EMIRATES': 'AE',
  UAE: 'AE',
  URUGUAY: 'UY',
  VIETNAM: 'VN',
  OTHER: 'OTHER',
  'OTHER / GLOBAL': 'OTHER',
  GLOBAL: 'OTHER',
};

const KNOWN_ISO2_CODES = new Set([
  ...COUNTRIES.map((c) => c.code),
  ...STRIPE_CONNECT_COUNTRIES.map((c) => c.code),
]);

/**
 * Normalizes any legacy ISO alpha-3 code, alias, or country name to canonical ISO-3166 alpha-2.
 * Returns `fallback` (default '') when input is empty or unresolvable.
 */
export function normalizeCountryCode(code?: string | null, fallback = ''): string {
  const raw = String(code || '').trim();
  if (!raw) return fallback;
  const upper = raw.toUpperCase();
  if (COUNTRY_ALIAS_TO_ISO2[upper]) {
    return COUNTRY_ALIAS_TO_ISO2[upper];
  }
  if (KNOWN_ISO2_CODES.has(upper)) {
    return upper;
  }
  // Accept valid 2-letter alphabetic codes not explicitly listed (except 'UK', handled above)
  if (/^[A-Z]{2}$/.test(upper)) {
    return upper;
  }
  return fallback;
}

export function isUnitedStatesCountry(code?: string | null): boolean {
  const normalized = normalizeCountryCode(code);
  return normalized === 'US';
}

export function isStateRequiredCountry(code?: string | null): boolean {
  const normalized = normalizeCountryCode(code);
  return normalized === 'US' || normalized === 'CA' || normalized === 'AU';
}

export function getCountryName(code?: string | null): string {
  const normalized = normalizeCountryCode(code);
  if (!normalized || normalized === 'OTHER') return '';
  const match =
    COUNTRIES.find((c) => c.code === normalized) ||
    STRIPE_CONNECT_COUNTRIES.find((c) => c.code === normalized);
  return match?.name || normalized;
}

export function getCountryTaxConfig(code?: string | null): {
  isUS: boolean;
  entityTypeLabel: string;
  taxIdLabel: string;
  taxIdPlaceholder: string;
  entityOptions: Array<{ value: string; label: string }>;
} {
  const isUS = isUnitedStatesCountry(code || 'US');
  if (isUS) {
    return {
      isUS: true,
      entityTypeLabel: 'Legal Entity Type',
      taxIdLabel: 'EIN / SSN (Encrypted)',
      taxIdPlaceholder: '12-3456789 or SSN',
      entityOptions: [
        { value: 'LLC', label: 'LLC (Limited Liability Company)' },
        { value: 'SOLE_PROPRIETORSHIP', label: 'Sole Proprietorship / Individual' },
        { value: 'PARTNERSHIP', label: 'General Partnership' },
        { value: 'CORPORATION', label: 'Corporation (C-Corp / S-Corp)' },
        { value: 'NON_PROFIT', label: 'Non-Profit / Collective' },
      ],
    };
  }
  return {
    isUS: false,
    entityTypeLabel: 'Legal Entity / Business Structure',
    taxIdLabel: 'VAT / Company Reg / Tax ID',
    taxIdPlaceholder: 'e.g. VAT, ABN, UTR, Steuer-ID, RFC',
    entityOptions: [
      { value: 'SOLE_TRADER', label: 'Sole Trader / Individual' },
      { value: 'LTD', label: 'Private Limited (Ltd / Pty Ltd)' },
      { value: 'GMBH', label: 'GmbH / UG / S.A. / S.L. / BV' },
      { value: 'PARTNERSHIP', label: 'Partnership / Band Collective' },
      { value: 'CORPORATION', label: 'Corporation / Inc.' },
      { value: 'NON_PROFIT', label: 'Non-Profit / Association' },
    ],
  };
}

export function formatLocationDisplay(profOrLocation?: any): string {
  if (!profOrLocation) return 'Global';

  let rawString = '';
  let cityInput = '';
  let stateInput = '';
  let countryInput = '';

  if (typeof profOrLocation === 'string') {
    rawString = profOrLocation;
  } else if (typeof profOrLocation === 'object') {
    cityInput = profOrLocation.city || profOrLocation.homebase_city || '';
    stateInput = profOrLocation.state_province || profOrLocation.state || '';
    countryInput = profOrLocation.country || '';
    rawString =
      profOrLocation.location ||
      profOrLocation.city_state ||
      profOrLocation.homebase ||
      profOrLocation.location_code ||
      '';
  }

  const rawPieces = [cityInput, stateInput, countryInput, rawString]
    .filter(Boolean)
    .join(',')
    .split(/[,/|]+/)
    .map((p) => p.trim())
    .filter(Boolean);

  // Pass 1: Detect explicit country first so non-US cities never trigger US state heuristics
  let explicitCountryCode = normalizeCountryCode(countryInput);
  if (explicitCountryCode === 'OTHER') explicitCountryCode = '';

  if (!explicitCountryCode) {
    for (const piece of rawPieces) {
      const upper = piece.toUpperCase();
      if (upper === 'OUTSIDE_US') continue;
      // Avoid confusing 2-letter US state codes (e.g. DE = Delaware vs Germany, IN = Indiana vs India,
      // CA = California vs Canada, AL = Alabama vs Albania, CO = Colorado vs Colombia, LA = Louisiana vs Laos,
      // ID = Idaho vs Indonesia, IL = Illinois vs Israel, ME = Maine vs Montenegro, PA = Pennsylvania vs Panama,
      // AR = Arkansas vs Argentina, MT = Montana vs Malta, NE = Nebraska vs Niger, MD = Maryland vs Moldova)
      // when they are standalone 2-letter tokens — only match full country names, alpha-3, or unambiguously non-state ISO-2 here.
      const isTwoLetterUsState = upper.length === 2 && US_STATES.some((s) => s.code === upper);
      if (isTwoLetterUsState) continue;
      const candidateCode = normalizeCountryCode(piece);
      if (candidateCode && candidateCode !== 'OTHER') {
        explicitCountryCode = candidateCode;
        break;
      }
    }
  }

  const allowUsStateMatching = !explicitCountryCode || explicitCountryCode === 'US';

  let detectedCity = '';
  let detectedState = '';
  let detectedCountry = explicitCountryCode ? getCountryName(explicitCountryCode) : '';

  for (const piece of rawPieces) {
    if (!piece) continue;
    const clean = piece.trim();
    if (!clean) continue;
    const upper = clean.toUpperCase();

    if (
      [
        'GLOBAL',
        'REMOTE',
        'ANYWHERE',
        'SCENE',
        'GLOBAL SCENE',
        'WORLDWIDE',
        'N/A',
        'NULL',
        'UNDEFINED',
        'OUTSIDE_US',
        'OTHER',
      ].includes(upper)
    ) {
      continue;
    }

    // Match explicit country token (exact country name or code that isn't a US state when in US context)
    const isTwoLetterUsState = upper.length === 2 && US_STATES.some((s) => s.code === upper);
    if (!isTwoLetterUsState || explicitCountryCode === upper) {
      const matchedCountryCode = normalizeCountryCode(clean);
      if (matchedCountryCode && matchedCountryCode !== 'OTHER') {
        if (!detectedCountry) {
          detectedCountry = getCountryName(matchedCountryCode);
        }
        if (!explicitCountryCode) {
          explicitCountryCode = matchedCountryCode;
        }
        continue;
      }
    }

    // Match US state ONLY when country is US or unspecified
    if (allowUsStateMatching) {
      const foundState = US_STATES.find(
        (s) => s.code.toUpperCase() === upper || s.name.toUpperCase() === upper
      );
      if (foundState) {
        detectedState = foundState.name;
        continue;
      }
    } else if (stateInput && clean === stateInput.trim()) {
      // Preserve non-US state/province/region verbatim
      if (!detectedState) {
        detectedState = clean;
      }
      continue;
    }

    let candidateCity = clean;
    if (allowUsStateMatching) {
      // Only strip trailing/uppercase 2-letter US state codes (case-sensitive!) or full US state names
      // so lowercase international city words like "de" (Rio de Janeiro), "la" (La Paz), "al" (Al Ain) are NEVER mangled.
      for (const st of US_STATES) {
        const trailingCodeRegex = new RegExp(`(?:^|[\\s,\\-]+)${st.code}$`);
        if (trailingCodeRegex.test(candidateCity) && candidateCity !== st.code) {
          if (!detectedState) {
            detectedState = st.name;
          }
          candidateCity = candidateCity.replace(trailingCodeRegex, '').trim();
        }
        const fullNameRegex = new RegExp(`\\b${st.name}\\b`, 'gi');
        if (fullNameRegex.test(candidateCity)) {
          if (!detectedState) {
            detectedState = st.name;
          }
          candidateCity = candidateCity.replace(fullNameRegex, ' ').trim();
        }
      }
    }

    candidateCity = candidateCity
      .replace(/\b(USA|United States|United States of America|Global|Scene)\b/gi, ' ')
      .replace(/[\s,_]+/g, ' ')
      .trim();

    if (candidateCity && !detectedCity) {
      detectedCity = candidateCity;
    } else if (candidateCity && !detectedState && candidateCity !== detectedCity && candidateCity !== detectedCountry) {
      detectedState = candidateCity;
    }
  }

  if (detectedState && !detectedCountry && allowUsStateMatching && US_STATES.some((s) => s.name === detectedState)) {
    detectedCountry = 'United States';
  }

  if (detectedCity && detectedState && detectedCity.toLowerCase() === detectedState.toLowerCase()) {
    detectedCity = '';
  }

  const parts: string[] = [];
  if (detectedCity) parts.push(detectedCity);
  if (detectedState) parts.push(detectedState);
  if (
    detectedCountry &&
    detectedCountry.toUpperCase() !== detectedState?.toUpperCase() &&
    detectedCountry.toUpperCase() !== detectedCity?.toUpperCase()
  ) {
    parts.push(detectedCountry);
  }

  if (parts.length === 0) {
    if (rawString) {
      const cleanRaw = rawString.split('/')[0].trim();
      return cleanRaw || 'Global';
    }
    return 'Global';
  }

  return parts.join(', ');
}
