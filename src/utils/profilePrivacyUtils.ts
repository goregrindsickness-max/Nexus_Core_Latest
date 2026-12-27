export interface ProfileNamePrivacyFields {
  id?: string | null;
  email?: string | null;
  legal_name?: string | null;
  legalName?: string | null;
  full_name?: string | null;
  display_name?: string | null;
  displayName?: string | null;
  hide_legal_name_publicly?: boolean | null;
  hideLegalNamePublicly?: boolean | null;
  console_handle?: string | null;
  screen_name?: string | null;
  handle?: string | null;
  username?: string | null;
  name?: string | null;
}

export interface ProfilePrivacyPayload {
  legal_name: string;
  display_name: string;
  hide_legal_name_publicly: boolean;
  full_name: string;
}

const PROFILE_PRIVACY_STORAGE_KEY = 'nexus_profile_privacy_prefs_v1';

function cleanStr(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

export function getEffectiveLegalName(profile?: ProfileNamePrivacyFields | null): string {
  if (!profile || typeof profile !== 'object') return '';
  return cleanStr(profile.legal_name) || cleanStr(profile.legalName) || cleanStr(profile.full_name);
}

export function getEffectiveDisplayName(profile?: ProfileNamePrivacyFields | null): string {
  if (!profile || typeof profile !== 'object') return '';
  return cleanStr(profile.display_name) || cleanStr(profile.displayName);
}

export function formatProfileHandleFallback(profile?: ProfileNamePrivacyFields | null): string {
  if (!profile || typeof profile !== 'object') return '';
  const raw =
    cleanStr(profile.console_handle) ||
    cleanStr(profile.handle) ||
    cleanStr(profile.screen_name) ||
    cleanStr(profile.username);
  if (!raw) return '';
  const stripped = raw.replace(/^@+/, '').trim();
  return stripped ? `@${stripped}` : '';
}

export function shouldHideLegalNamePublicly(profile?: ProfileNamePrivacyFields | null): boolean {
  if (!profile || typeof profile !== 'object') return false;
  if (typeof profile.hide_legal_name_publicly === 'boolean') {
    return profile.hide_legal_name_publicly;
  }
  if (typeof profile.hideLegalNamePublicly === 'boolean') {
    return profile.hideLegalNamePublicly;
  }
  const displayName = getEffectiveDisplayName(profile);
  const legalName = getEffectiveLegalName(profile);
  if (!displayName) return false;
  if (!legalName) return true;
  return displayName.toLowerCase() !== legalName.toLowerCase();
}

/**
 * Resolves the safe public-facing name for cards, posts, comments, and directories.
 * - Returns `display_name` whenever it is non-empty.
 * - When `hide_legal_name_publicly` is true and no `display_name` alias is set,
 *   falls back to `@handle` (or `fallback`) so `legal_name` is NEVER leaked.
 * - When `hide_legal_name_publicly` is false and no `display_name` is set,
 *   falls back to `legal_name`, then `@handle`, then `fallback`.
 */
export function getPublicProfileDisplayName(
  profile?: ProfileNamePrivacyFields | null,
  fallback = 'Scene Member'
): string {
  if (!profile || typeof profile !== 'object') return fallback;

  const displayName = getEffectiveDisplayName(profile);
  const legalName = getEffectiveLegalName(profile);
  const handleFallback = formatProfileHandleFallback(profile);
  const hideLegal = shouldHideLegalNamePublicly(profile);

  if (displayName) {
    return displayName;
  }

  if (hideLegal) {
    return handleFallback || fallback;
  }

  if (legalName) {
    return legalName;
  }

  const legacyName = cleanStr(profile.name);
  if (legacyName) {
    return legacyName;
  }

  return handleFallback || fallback;
}

/**
 * Builds a normalized profile identity & privacy payload for signup and settings saves.
 * - If `displayName` is blank, `display_name` defaults to `legalName` (unless hidden with a handle).
 * - Sets `full_name` to the public-safe display name when `hide_legal_name_publicly` is enabled
 *   with a distinct alias so legacy public `full_name` queries never leak private `legal_name`.
 */
export function buildProfileIdentityPrivacyPayload(input: {
  legalName: string;
  displayName?: string;
  hideLegalNamePublicly?: boolean;
}): ProfilePrivacyPayload {
  const cleanLegal = cleanStr(input.legalName);
  const rawDisplay = cleanStr(input.displayName);
  const hasDistinctAlias =
    Boolean(rawDisplay) && (!cleanLegal || rawDisplay.toLowerCase() !== cleanLegal.toLowerCase());
  const hideLegal =
    typeof input.hideLegalNamePublicly === 'boolean'
      ? input.hideLegalNamePublicly
      : hasDistinctAlias;

  const effectiveDisplay = hideLegal && !rawDisplay ? '' : rawDisplay || cleanLegal;
  const publicSafeFullName = hideLegal
    ? rawDisplay || ''
    : cleanLegal || effectiveDisplay;

  return {
    legal_name: cleanLegal,
    display_name: effectiveDisplay,
    hide_legal_name_publicly: hideLegal,
    full_name: publicSafeFullName,
  };
}

function getPrivacyStorageKey(profile?: ProfileNamePrivacyFields | null): string {
  if (!profile) return '';
  const id = cleanStr(profile.id);
  if (id) return id.toLowerCase();
  const email = cleanStr(profile.email);
  if (email) return email.toLowerCase();
  return '';
}

export function saveProfilePrivacyPrefsOffline(
  profile: ProfileNamePrivacyFields | null | undefined,
  prefs: Pick<ProfilePrivacyPayload, 'legal_name' | 'display_name' | 'hide_legal_name_publicly'>
): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  const key = getPrivacyStorageKey(profile);
  if (!key) return;
  try {
    const raw = window.localStorage.getItem(PROFILE_PRIVACY_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    const map = parsed && typeof parsed === 'object' ? parsed : {};
    map[key] = {
      legal_name: cleanStr(prefs.legal_name),
      display_name: cleanStr(prefs.display_name),
      hide_legal_name_publicly: Boolean(prefs.hide_legal_name_publicly),
      updated_at: new Date().toISOString(),
    };
    window.localStorage.setItem(PROFILE_PRIVACY_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota or restricted-mode errors offline
  }
}

export function loadProfilePrivacyPrefsOffline(
  profile?: ProfileNamePrivacyFields | null
): Pick<ProfilePrivacyPayload, 'legal_name' | 'display_name' | 'hide_legal_name_publicly'> | null {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  const key = getPrivacyStorageKey(profile);
  if (!key) return null;
  try {
    const raw = window.localStorage.getItem(PROFILE_PRIVACY_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    const entry = parsed?.[key];
    if (!entry || typeof entry !== 'object') return null;
    return {
      legal_name: cleanStr(entry.legal_name),
      display_name: cleanStr(entry.display_name),
      hide_legal_name_publicly: Boolean(entry.hide_legal_name_publicly),
    };
  } catch {
    return null;
  }
}
