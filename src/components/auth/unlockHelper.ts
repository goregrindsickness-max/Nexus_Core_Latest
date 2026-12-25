import {
  isCircuitBreakerOrQuotaError,
  isSupabaseQuotaRestrictedError,
} from '../../lib/egressCircuitBreaker';
import { PROFILE_UNLOCK_COLUMNS, runProjectedQuery } from '../../lib/queryProjections';
import { PROFILE_CARD_COLUMNS } from '../../lib/supabaseQueryCache';

export function withCriticalEgressHeader<T>(query: T): T {
  if (query && typeof (query as any).setHeader === 'function') {
    return (query as any).setHeader('x-nexus-critical', 'true');
  }
  return query;
}

export function isAuthServiceUnavailableError(err: unknown): boolean {
  if (!err) return false;
  if (isCircuitBreakerOrQuotaError(err) || isSupabaseQuotaRestrictedError(err)) {
    return true;
  }

  const status = Number((err as any)?.status ?? (err as any)?.statusCode);
  if (
    status === 0 ||
    status === 402 ||
    status === 429 ||
    status === 502 ||
    status === 503 ||
    status === 504 ||
    (Number.isFinite(status) && status >= 500)
  ) {
    return true;
  }

  const rawText =
    typeof err === 'string'
      ? err
      : `${(err as any)?.code || ''} ${(err as any)?.message || ''} ${(err as any)?.details || ''} ${(err as any)?.hint || ''}`;
  const lower = rawText.toLowerCase();

  return (
    lower.includes('failed to fetch') ||
    lower.includes('networkerror') ||
    lower.includes('network request failed') ||
    lower.includes('fetch failed') ||
    lower.includes('load failed') ||
    lower.includes('timeout') ||
    lower.includes('offline') ||
    lower.includes('service unavailable') ||
    lower.includes('too many requests') ||
    lower.includes('egress') ||
    lower.includes('quota')
  );
}

export function getAuthUnavailableMessage(err: unknown): string {
  const isQuota =
    isSupabaseQuotaRestrictedError(err) ||
    String((err as any)?.code || '').toUpperCase() === 'EGRESS_QUOTA_RESTRICTED' ||
    Number((err as any)?.status ?? (err as any)?.statusCode) === 402;

  if (isQuota) {
    return 'Supabase is temporarily unavailable (egress quota blackout). Cached/PIN unlock only works for profiles already saved on this device.';
  }

  return 'Authentication service is temporarily unavailable (network or API cooldown). Cached/PIN unlock only works for profiles already saved on this device.';
}

export function isPinOrPasswordMatch(profile: any, enteredPin: string): boolean {
  if (!profile || !enteredPin) return false;
  const trimmedEntered = enteredPin.trim();
  if (!trimmedEntered) return false;

  const dbPin = String(profile.pin || '').trim();
  const storedPassword =
    typeof profile.password === 'string' ? profile.password.trim() : '';

  if (dbPin && dbPin === trimmedEntered) return true;
  if (storedPassword && storedPassword === trimmedEntered) return true;

  if (trimmedEntered.length >= 4 && dbPin.length >= 4) {
    return (
      trimmedEntered.startsWith(dbPin) ||
      dbPin.startsWith(trimmedEntered) ||
      trimmedEntered.padEnd(6, '0') === dbPin.padEnd(6, '0') ||
      trimmedEntered === (dbPin + '000000').slice(0, 6) ||
      dbPin === (trimmedEntered + '000000').slice(0, 6)
    );
  }

  return false;
}

export function getCachedProfileCandidates(currentUserProfile?: any): any[] {
  const candidates: any[] = [];
  if (currentUserProfile && typeof currentUserProfile === 'object') {
    candidates.push(currentUserProfile);
  }

  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem('nexus_core_user_profile');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          candidates.push(parsed);
        }
      }
    }
  } catch {
    // Ignore storage read/parse errors
  }

  return candidates;
}

export function findCachedUnlockProfile(
  cleanEmail: string,
  enteredPin: string,
  currentUserProfile?: any,
  requirePinMatch = true
): any | null {
  const normEmail = cleanEmail.trim().toLowerCase();
  if (!normEmail) return null;

  for (const candidate of getCachedProfileCandidates(currentUserProfile)) {
    const candidateEmail = String(candidate?.email || '').trim().toLowerCase();
    if (!candidateEmail || candidateEmail !== normEmail) continue;
    if (!requirePinMatch || isPinOrPasswordMatch(candidate, enteredPin)) {
      return candidate;
    }
  }

  return null;
}

export interface UnlockLookupResult {
  mode: 'remote' | 'cached_pin' | 'auth_only';
  data: any;
  establishedSession: any;
  unavailableError?: unknown;
}

function buildMinimalProfileFromAuthUser(authUser: any, cleanEmail: string): any {
  const meta = authUser?.user_metadata || {};
  const fallbackName =
    meta.full_name ||
    meta.name ||
    cleanEmail.split('@')[0] ||
    'Operator';
  return {
    id: authUser.id,
    email: authUser.email || cleanEmail,
    full_name: fallbackName,
    name: fallbackName,
    active_workspace: meta.active_workspace || meta.account_type || 'industry_pro',
    account_type: meta.account_type || 'industry_pro',
  };
}

export async function resolveUnlockProfileFromSupabaseOrFallback(params: {
  supabase: any;
  cleanEmail: string;
  enteredPin: string;
  currentUserProfile?: any;
  isOnline?: boolean;
}): Promise<UnlockLookupResult> {
  const { supabase, cleanEmail, enteredPin, currentUserProfile } = params;
  const isOnline =
    params.isOnline ??
    (typeof navigator === 'undefined' ? true : navigator.onLine !== false);

  if (!supabase || !isOnline) {
    const cached = findCachedUnlockProfile(cleanEmail, enteredPin, currentUserProfile, true);
    if (cached) {
      return { mode: 'cached_pin', data: cached, establishedSession: null };
    }
    throw new Error('Database offline. Enter exact local cached credentials.');
  }

  const { data, error: dbError } = await runProjectedQuery(
    (cols) =>
      withCriticalEgressHeader(supabase.from('profiles').select(cols))
        .ilike('email', cleanEmail)
        .limit(1)
        .maybeSingle(),
    PROFILE_UNLOCK_COLUMNS,
    PROFILE_CARD_COLUMNS
  );

  if (dbError && isAuthServiceUnavailableError(dbError)) {
    // Try Supabase Auth directly first in case /auth/v1/ is reachable while /rest/v1/ is blocked/throttled
    let establishedSession: any = null;
    if (enteredPin.length >= 6 && supabase?.auth?.signInWithPassword) {
      try {
        const { data: authResult } = await supabase.auth.signInWithPassword({
          email: cleanEmail,
          password: enteredPin,
        });
        if (authResult?.session) {
          establishedSession = authResult.session;
        }
      } catch {
        // Fall through to cached PIN check / accurate unavailable error
      }
    }

    if (establishedSession?.user) {
      const cachedForEmail = findCachedUnlockProfile(
        cleanEmail,
        enteredPin,
        currentUserProfile,
        false
      );
      return {
        mode: 'auth_only',
        data: cachedForEmail || buildMinimalProfileFromAuthUser(establishedSession.user, cleanEmail),
        establishedSession,
        unavailableError: dbError,
      };
    }

    const cachedMatch = findCachedUnlockProfile(cleanEmail, enteredPin, currentUserProfile, true);
    if (cachedMatch) {
      return {
        mode: 'cached_pin',
        data: cachedMatch,
        establishedSession: null,
        unavailableError: dbError,
      };
    }

    throw new Error(getAuthUnavailableMessage(dbError));
  }

  if (dbError || !data) {
    throw new Error('Invalid credentials or account not found.');
  }

  return { mode: 'remote', data, establishedSession: null };
}
