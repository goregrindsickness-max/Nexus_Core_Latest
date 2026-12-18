/**
 * User/Promoter-scoped localStorage helpers.
 * Refuses to fall back to `'default'` or unscoped singleton keys when `userId`
 * is missing during hydration, preventing cross-account state contamination.
 */

export function normalizeScopeId(scopeId?: string | null): string | null {
  if (typeof scopeId !== 'string') return null;
  const clean = scopeId.trim();
  if (
    !clean ||
    clean === 'default' ||
    clean === 'undefined' ||
    clean === 'null' ||
    clean === 'guest'
  ) {
    return null;
  }
  return clean;
}

export function scopedKey(base: string, userId?: string | null): string | null {
  const cleanId = normalizeScopeId(userId);
  if (!cleanId) return null;
  return `${base}_${cleanId}`;
}

export function resolveActiveAuthScopeId(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const authUserId = normalizeScopeId(localStorage.getItem('nexus_auth_user_id'));
    if (authUserId) return authUserId;
    const rawProfile = localStorage.getItem('nexus_core_user_profile');
    if (rawProfile && rawProfile !== 'null') {
      const parsed = JSON.parse(rawProfile);
      return normalizeScopeId(parsed?.id || parsed?.user_id);
    }
  } catch (_) {}
  return null;
}

export function readScopedStorageItem(base: string, userId?: string | null): string | null {
  if (typeof window === 'undefined') return null;
  const key = scopedKey(base, userId);
  if (!key) return null;
  try {
    return localStorage.getItem(key);
  } catch (_) {
    return null;
  }
}

export function writeScopedStorageItem(
  base: string,
  userId: string | null | undefined,
  value: string
): boolean {
  if (typeof window === 'undefined') return false;
  const key = scopedKey(base, userId);
  if (!key) return false;
  try {
    localStorage.setItem(key, value);
    return true;
  } catch (_) {
    return false;
  }
}

export function removeScopedStorageItem(base: string, userId?: string | null): void {
  if (typeof window === 'undefined') return;
  const key = scopedKey(base, userId);
  if (!key) return;
  try {
    localStorage.removeItem(key);
  } catch (_) {}
}
