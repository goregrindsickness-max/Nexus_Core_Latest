import { getSupabase } from '../supabase';
import { executeWithSchemaResilience } from '../services/schemaResilienceService';
import { isStateRequiredCountry, normalizeCountryCode } from '../constants/location';

export interface PersonalShippingAddress {
  name: string;
  street: string;
  city: string;
  state: string;
  zip: string;
  country?: string;
  phone: string;
}

const SHIPPING_CACHE_PREFIX = 'nexus_personal_shipping_v1_';

function getShippingCacheKey(userId?: string | null): string | null {
  const cleanId = String(userId || '').trim();
  return cleanId ? `${SHIPPING_CACHE_PREFIX}${cleanId}` : null;
}

/**
 * Resolves the authenticated human buyer's personal display/legal name.
 * Never reads workspace business entities (label_company_name, band_name, promoter_company, etc.).
 */
export function resolvePersonalBuyerName(userProfile?: any): string {
  if (!userProfile || typeof userProfile !== 'object') return '';
  const candidates = [
    userProfile.full_name,
    userProfile.legal_name,
    userProfile.username,
    userProfile.console_handle ? String(userProfile.console_handle).replace(/^@+/, '') : '',
  ];
  for (const cand of candidates) {
    if (typeof cand === 'string' && cand.trim().length > 0) {
      return cand.trim();
    }
  }
  return '';
}

/**
 * Resolves the authenticated human buyer's personal email.
 */
export function resolvePersonalBuyerEmail(userProfile?: any): string {
  if (!userProfile || typeof userProfile !== 'object') return '';
  return typeof userProfile.email === 'string' ? userProfile.email.trim() : '';
}

function readCachedPersonalShipping(userId?: string | null): Partial<PersonalShippingAddress> {
  const key = getShippingCacheKey(userId);
  if (!key || typeof window === 'undefined') return {};
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') {
      return {
        name: typeof parsed.name === 'string' ? parsed.name : '',
        street: typeof parsed.street === 'string' ? parsed.street : '',
        city: typeof parsed.city === 'string' ? parsed.city : '',
        state: typeof parsed.state === 'string' ? parsed.state : '',
        zip: typeof parsed.zip === 'string' ? parsed.zip : '',
        country: typeof parsed.country === 'string' ? normalizeCountryCode(parsed.country) : '',
        phone: typeof parsed.phone === 'string' ? parsed.phone : '',
      };
    }
  } catch {
    // ignore storage parse error
  }
  return {};
}

function writeCachedPersonalShipping(userId: string | null | undefined, addr: PersonalShippingAddress): void {
  const key = getShippingCacheKey(userId);
  if (!key || typeof window === 'undefined') return;
  try {
    localStorage.setItem(key, JSON.stringify(addr));
  } catch {
    // ignore storage quota errors
  }
}

/**
 * Synchronously extracts personal shipping info from userProfile (never business/label warehouse addresses),
 * falling back to the user-scoped local cache for instant form hydration.
 */
export function getInitialPersonalShipping(userProfile?: any): PersonalShippingAddress {
  const cached = readCachedPersonalShipping(userProfile?.id);
  const personalName = resolvePersonalBuyerName(userProfile) || cached.name || '';
  const street = String(userProfile?.shipping_street || cached.street || '').trim();
  const city = String(userProfile?.shipping_city || cached.city || '').trim();
  const state = String(userProfile?.shipping_state || cached.state || '').trim();
  const zip = String(userProfile?.shipping_zip || userProfile?.shipping_postal_code || cached.zip || '').trim();
  const country = normalizeCountryCode(
    userProfile?.shipping_country || cached.country || userProfile?.country || 'US',
    'US'
  );
  const phone = String(userProfile?.phone || cached.phone || '').trim();

  return {
    name: personalName,
    street,
    city,
    state,
    zip,
    country,
    phone,
  };
}

export function hasCompletePersonalShipping(addr: Partial<PersonalShippingAddress>): boolean {
  const countryCode = normalizeCountryCode(addr.country || 'US', 'US');
  const needsState = isStateRequiredCountry(countryCode);
  return Boolean(
    addr.name?.trim() &&
    addr.street?.trim() &&
    addr.city?.trim() &&
    (!needsState || addr.state?.trim()) &&
    addr.zip?.trim()
  );
}

export function formatPersonalShippingOneLine(addr: Partial<PersonalShippingAddress>): string {
  const parts: string[] = [];
  if (addr.street?.trim()) parts.push(addr.street.trim());
  const cityStateZip = [
    addr.city?.trim(),
    [addr.state?.trim(), addr.zip?.trim()].filter(Boolean).join(' '),
  ]
    .filter(Boolean)
    .join(', ');
  if (cityStateZip) parts.push(cityStateZip);
  const countryCode = normalizeCountryCode(addr.country);
  if (countryCode && countryCode !== 'OTHER') parts.push(countryCode);
  return parts.join(', ');
}

/**
 * Hydrates personal shipping columns directly from the authenticated user's personal `profiles` row.
 */
export async function fetchPersonalShippingFromProfile(
  userProfile?: any
): Promise<PersonalShippingAddress> {
  const initial = getInitialPersonalShipping(userProfile);
  const userId = String(userProfile?.id || '').trim();
  const supabase = getSupabase();
  if (!supabase || !userId) return initial;

  try {
    const { data, error } = await supabase
      .from('profiles')
      .select('full_name, shipping_street, shipping_city, shipping_state, shipping_zip, shipping_country, country, phone')
      .eq('id', userId)
      .maybeSingle();

    if (!error && data) {
      const hydrated: PersonalShippingAddress = {
        name: String(data.full_name || initial.name || '').trim(),
        street: String(data.shipping_street || initial.street || '').trim(),
        city: String(data.shipping_city || initial.city || '').trim(),
        state: String(data.shipping_state || initial.state || '').trim(),
        zip: String(data.shipping_zip || initial.zip || '').trim(),
        country: normalizeCountryCode(
          data.shipping_country || data.country || initial.country || 'US',
          'US'
        ),
        phone: String(data.phone || initial.phone || '').trim(),
      };
      writeCachedPersonalShipping(userId, hydrated);
      return hydrated;
    }
  } catch {
    // Graceful fallback if shipping columns are not yet migrated
  }

  return initial;
}

/**
 * Persists updated personal buyer shipping info strictly to the authenticated user's personal `profiles` row.
 */
export async function savePersonalShippingToProfile(
  userProfile: any,
  shipping: PersonalShippingAddress
): Promise<boolean> {
  const userId = String(userProfile?.id || '').trim();
  const cleanCountry = normalizeCountryCode(shipping.country || userProfile?.country || 'US', 'US');
  const clean: PersonalShippingAddress = {
    name: String(shipping.name || '').trim().slice(0, 120),
    street: String(shipping.street || '').trim().slice(0, 200),
    city: String(shipping.city || '').trim().slice(0, 100),
    state: String(shipping.state || '').trim().slice(0, 60),
    zip: String(shipping.zip || '').trim().slice(0, 30),
    country: cleanCountry,
    phone: String(shipping.phone || '').trim().slice(0, 40),
  };

  if (userId) {
    writeCachedPersonalShipping(userId, clean);
  }

  // Keep local cached profile copy in sync for personal shipping fields only
  try {
    const raw = localStorage.getItem('nexus_core_user_profile');
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && (!userId || parsed.id === userId)) {
        const updated = {
          ...parsed,
          shipping_street: clean.street,
          shipping_city: clean.city,
          shipping_state: clean.state,
          shipping_zip: clean.zip,
          shipping_country: clean.country,
          ...(clean.phone ? { phone: clean.phone } : {}),
        };
        localStorage.setItem('nexus_core_user_profile', JSON.stringify(updated));
      }
    }
  } catch {
    // ignore
  }

  const supabase = getSupabase();
  if (!supabase || !userId) return false;

  try {
    const payload: Record<string, any> = {
      shipping_street: clean.street || null,
      shipping_city: clean.city || null,
      shipping_state: clean.state || null,
      shipping_zip: clean.zip || null,
      shipping_country: clean.country || null,
      ...(clean.phone ? { phone: clean.phone } : {}),
    };
    const res = await executeWithSchemaResilience(
      (safePayload) => supabase.from('profiles').update(safePayload).eq('id', userId),
      payload
    );
    return !res.error;
  } catch {
    return false;
  }
}
