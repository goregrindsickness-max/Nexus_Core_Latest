/**
 * Pure helpers for Supabase Auth password recovery links (cross-browser `token_hash`,
 * PKCE `code`, and implicit hash flows) and reset-request cooldown tracking.
 *
 * Security note: URL parameters only signal UI state (opening the reset dialog or passing
 * a one-time `token_hash` to `supabase.auth.verifyOtp`). Actual password changes always
 * execute through Supabase Auth's `supabase.auth.updateUser({ password })`, which verifies
 * the live recovery JWT server-side.
 */

export const PRODUCTION_RECOVERY_ORIGIN = 'https://www.thenexuscoreapp.com';
export const PASSWORD_RESET_COOLDOWN_MS = 60_000;
export const PASSWORD_RESET_COOLDOWN_STORAGE_KEY = 'nexus_password_reset_last_sent_at';

export interface RecoveryLocationInfo {
  isRecovery: boolean;
  hasCode: boolean;
  hasRecoveryToken: boolean;
  tokenHash: string | null;
  errorMessage: string | null;
}

const RECOVERY_QUERY_KEYS = [
  'recovery',
  'type',
  'code',
  'token_hash',
  'error',
  'error_code',
  'error_description',
] as const;

const RECOVERY_HASH_KEYS = [
  'access_token',
  'refresh_token',
  'expires_at',
  'expires_in',
  'provider_token',
  'provider_refresh_token',
  'token_type',
  'token_hash',
  'type',
  'error',
  'error_code',
  'error_description',
] as const;

function isLoopbackHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return host === 'localhost' || host === '127.0.0.1' || host === '[::1]';
}

/**
 * Builds a safe redirect URL for `supabase.auth.resetPasswordForEmail`.
 * - Rejects unsafe schemes (`javascript:`, `data:`, etc.).
 * - Always uses the production origin on native APK builds or Capacitor loopback origins
 *   (e.g. `capacitor://localhost`, `https://localhost`, `http://localhost` without a dev port).
 * - Preserves `http://localhost:<port>` / `http://127.0.0.1:<port>` strictly during local dev.
 */
export function buildPasswordRecoveryRedirectUrl(
  origin?: string,
  options?: { isNative?: boolean }
): string | undefined {
  if (options?.isNative) {
    return `${PRODUCTION_RECOVERY_ORIGIN}/?recovery=1`;
  }

  const raw = String(origin || '').trim();
  if (!raw) return undefined;

  try {
    const parsed = new URL(raw);
    if (parsed.protocol === 'capacitor:' || parsed.protocol === 'ionic:' || parsed.protocol === 'file:') {
      return `${PRODUCTION_RECOVERY_ORIGIN}/?recovery=1`;
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return undefined;
    }

    if (isLoopbackHost(parsed.hostname)) {
      // Capacitor Android WebView serves assets from `https://localhost` or `http://localhost` (no dev port)
      if (!parsed.port || parsed.protocol === 'https:') {
        return `${PRODUCTION_RECOVERY_ORIGIN}/?recovery=1`;
      }
      return `${parsed.origin}/?recovery=1`;
    }

    return `${parsed.origin}/?recovery=1`;
  } catch {
    return undefined;
  }
}

/**
 * Detects whether the current URL represents a Supabase password recovery redirect:
 * - Cross-browser/cross-device OTP token: `?token_hash=...&type=recovery`
 * - PKCE flow: `?recovery=1&code=...`
 * - Implicit hash flow: `#access_token=...&type=recovery`
 * - Recovery error redirect: `error_code=otp_expired` / `access_denied`
 */
export function parsePasswordRecoveryFromLocation(loc: {
  search?: string;
  hash?: string;
}): RecoveryLocationInfo {
  const searchStr = String(loc?.search || '').replace(/^\?/, '');
  const hashStr = String(loc?.hash || '').replace(/^#/, '');

  const searchParams = new URLSearchParams(searchStr);
  const hashParams = new URLSearchParams(hashStr);

  const queryType = (searchParams.get('type') || '').toLowerCase();
  const hashType = (hashParams.get('type') || '').toLowerCase();
  const recoveryFlag = searchParams.get('recovery');
  const hasCode = Boolean(searchParams.get('code'));
  const hasRecoveryToken = hashType === 'recovery' && Boolean(hashParams.get('access_token'));

  const rawTokenHash = (
    searchParams.get('token_hash') ||
    hashParams.get('token_hash') ||
    ''
  ).trim();
  const isRecoveryType =
    recoveryFlag === '1' ||
    recoveryFlag === 'true' ||
    queryType === 'recovery' ||
    hashType === 'recovery';
  const tokenHash = rawTokenHash && isRecoveryType ? rawTokenHash : null;

  const errorCode = (searchParams.get('error_code') || hashParams.get('error_code') || '').toLowerCase();
  const errorKind = (searchParams.get('error') || hashParams.get('error') || '').toLowerCase();
  const rawDesc = searchParams.get('error_description') || hashParams.get('error_description') || '';

  const hasError = Boolean(errorCode || errorKind || rawDesc);

  let errorMessage: string | null = null;
  if (hasError && (isRecoveryType || errorCode === 'otp_expired' || errorCode === 'access_denied')) {
    if (errorCode === 'otp_expired') {
      errorMessage = 'This password reset link has expired or was already used. Request a new reset email from Sign In.';
    } else if (rawDesc) {
      errorMessage = rawDesc.replace(/\+/g, ' ').trim();
    } else {
      errorMessage = 'This password reset link is invalid. Request a new reset email from Sign In.';
    }
  }

  return {
    isRecovery: Boolean(isRecoveryType || errorMessage),
    hasCode,
    hasRecoveryToken,
    tokenHash,
    errorMessage,
  };
}

/**
 * Strips auth recovery query/hash parameters from a URL string so tokens or one-time codes
 * do not linger in the address bar or re-trigger the modal on page reload.
 */
export function stripAuthRecoveryParamsFromUrl(href: string): string {
  try {
    const parsed = new URL(href);
    for (const key of RECOVERY_QUERY_KEYS) {
      parsed.searchParams.delete(key);
    }

    const hashStr = parsed.hash.replace(/^#/, '');
    if (hashStr) {
      const hashParams = new URLSearchParams(hashStr);
      let removedAny = false;
      for (const key of RECOVERY_HASH_KEYS) {
        if (hashParams.has(key)) {
          hashParams.delete(key);
          removedAny = true;
        }
      }
      if (removedAny) {
        const nextHash = hashParams.toString();
        parsed.hash = nextHash ? `#${nextHash}` : '';
      }
    }

    return parsed.pathname + parsed.search + parsed.hash;
  } catch {
    return '/';
  }
}

/**
 * Computes remaining whole seconds in the password-reset cooldown window.
 */
export function getRecoveryCooldownRemainingSeconds(
  lastSentAtMs: number,
  nowMs: number = Date.now(),
  cooldownMs: number = PASSWORD_RESET_COOLDOWN_MS
): number {
  if (!Number.isFinite(lastSentAtMs) || lastSentAtMs <= 0) return 0;
  const elapsed = nowMs - lastSentAtMs;
  if (elapsed >= cooldownMs) return 0;
  return Math.max(0, Math.ceil((cooldownMs - elapsed) / 1000));
}

export function readStoredResetCooldownSeconds(nowMs: number = Date.now()): number {
  if (typeof sessionStorage === 'undefined') return 0;
  try {
    const raw = sessionStorage.getItem(PASSWORD_RESET_COOLDOWN_STORAGE_KEY);
    if (!raw) return 0;
    const ts = Number(raw);
    return getRecoveryCooldownRemainingSeconds(ts, nowMs);
  } catch {
    return 0;
  }
}

export function recordResetEmailSentAt(nowMs: number = Date.now()): void {
  if (typeof sessionStorage === 'undefined') return;
  try {
    sessionStorage.setItem(PASSWORD_RESET_COOLDOWN_STORAGE_KEY, String(nowMs));
  } catch {
    // ignore storage errors
  }
}
