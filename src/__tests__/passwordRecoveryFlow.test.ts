import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  PRODUCTION_RECOVERY_ORIGIN,
  buildPasswordRecoveryRedirectUrl,
  getRecoveryCooldownRemainingSeconds,
  parsePasswordRecoveryFromLocation,
  stripAuthRecoveryParamsFromUrl,
} from '../utils/authRecoveryUtils';

describe('Cross-browser password recovery, redirectTo safety, and reset cooldown', () => {
  it('builds safe recovery redirect URLs and falls back to production origin outside local dev', () => {
    expect(buildPasswordRecoveryRedirectUrl('https://www.thenexuscoreapp.com')).toBe(
      'https://www.thenexuscoreapp.com/?recovery=1'
    );
    expect(buildPasswordRecoveryRedirectUrl('https://ais-dev.example.run.app/login')).toBe(
      'https://ais-dev.example.run.app/?recovery=1'
    );
    expect(buildPasswordRecoveryRedirectUrl('http://localhost:3000')).toBe(
      'http://localhost:3000/?recovery=1'
    );
    // Capacitor / Android APK origins must redirect to production, never localhost
    expect(buildPasswordRecoveryRedirectUrl('http://localhost:3000', { isNative: true })).toBe(
      `${PRODUCTION_RECOVERY_ORIGIN}/?recovery=1`
    );
    expect(buildPasswordRecoveryRedirectUrl('capacitor://localhost')).toBe(
      `${PRODUCTION_RECOVERY_ORIGIN}/?recovery=1`
    );
    expect(buildPasswordRecoveryRedirectUrl('https://localhost')).toBe(
      `${PRODUCTION_RECOVERY_ORIGIN}/?recovery=1`
    );
    expect(buildPasswordRecoveryRedirectUrl('http://localhost')).toBe(
      `${PRODUCTION_RECOVERY_ORIGIN}/?recovery=1`
    );
    expect(buildPasswordRecoveryRedirectUrl('javascript:alert(1)')).toBeUndefined();
    expect(buildPasswordRecoveryRedirectUrl('data:text/html,hi')).toBeUndefined();
    expect(buildPasswordRecoveryRedirectUrl('')).toBeUndefined();
  });

  it('detects token_hash, PKCE, implicit hash, and expired recovery link redirects accurately', () => {
    expect(parsePasswordRecoveryFromLocation({ search: '', hash: '' })).toEqual({
      isRecovery: false,
      hasCode: false,
      hasRecoveryToken: false,
      tokenHash: null,
      errorMessage: null,
    });

    expect(
      parsePasswordRecoveryFromLocation({
        search: '?recovery=1&token_hash=pkce_hash_abc&type=recovery',
        hash: '',
      })
    ).toEqual({
      isRecovery: true,
      hasCode: false,
      hasRecoveryToken: false,
      tokenHash: 'pkce_hash_abc',
      errorMessage: null,
    });

    expect(
      parsePasswordRecoveryFromLocation({ search: '?recovery=1&code=abc-123', hash: '' })
    ).toEqual({
      isRecovery: true,
      hasCode: true,
      hasRecoveryToken: false,
      tokenHash: null,
      errorMessage: null,
    });

    expect(
      parsePasswordRecoveryFromLocation({
        search: '',
        hash: '#access_token=tok&refresh_token=ref&type=recovery',
      })
    ).toEqual({
      isRecovery: true,
      hasCode: false,
      hasRecoveryToken: true,
      tokenHash: null,
      errorMessage: null,
    });

    const expired = parsePasswordRecoveryFromLocation({
      search: '?recovery=1',
      hash: '#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired',
    });
    expect(expired.isRecovery).toBe(true);
    expect(expired.tokenHash).toBeNull();
    expect(expired.errorMessage).toContain('expired');
  });

  it('strips token_hash, tokens, codes, and errors while preserving normal route/query params', () => {
    expect(
      stripAuthRecoveryParamsFromUrl(
        'https://www.thenexuscoreapp.com/?recovery=1&token_hash=secret_hash&type=recovery&tab=feed'
      )
    ).toBe('/?tab=feed');

    expect(
      stripAuthRecoveryParamsFromUrl(
        'https://thenexuscoreapp.com/?recovery=1&code=xyz&tab=feed#access_token=secret&type=recovery'
      )
    ).toBe('/?tab=feed');

    expect(
      stripAuthRecoveryParamsFromUrl(
        'https://thenexuscoreapp.com/settings?error=access_denied&error_code=otp_expired'
      )
    ).toBe('/settings');
  });

  it('calculates remaining cooldown seconds accurately over the 60s window', () => {
    const t0 = 1_700_000_000_000;
    expect(getRecoveryCooldownRemainingSeconds(0, t0)).toBe(0);
    expect(getRecoveryCooldownRemainingSeconds(t0, t0)).toBe(60);
    expect(getRecoveryCooldownRemainingSeconds(t0, t0 + 15_200)).toBe(45);
    expect(getRecoveryCooldownRemainingSeconds(t0, t0 + 59_500)).toBe(1);
    expect(getRecoveryCooldownRemainingSeconds(t0, t0 + 60_000)).toBe(0);
    expect(getRecoveryCooldownRemainingSeconds(t0, t0 + 90_000)).toBe(0);
  });

  it('wires verifyOtp single-use guard, reset cooldowns, and PASSWORD_RECOVERY handling', () => {
    const appSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/App.tsx'), 'utf8');
    expect(appSrc).toContain("event === 'PASSWORD_RECOVERY'");
    expect(appSrc).toContain('tokenHash={passwordRecoveryTokenHash}');
    expect(appSrc).toContain('!info.hasCode && !info.hasRecoveryToken && !info.tokenHash');

    const modalSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/auth/PasswordRecoveryModal.tsx'),
      'utf8'
    );
    expect(modalSrc).toContain('sb.auth.verifyOtp({');
    expect(modalSrc).toContain("type: 'recovery'");
    expect(modalSrc).toContain('verifiedTokenHashRef');
    expect(modalSrc).toContain('sb.auth.updateUser({ password: newPassword })');
    expect(modalSrc).not.toContain("from('profiles')");
    expect(modalSrc).not.toContain('localStorage');

    const unlockSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/auth/UnlockTab.tsx'),
      'utf8'
    );
    expect(unlockSrc).toContain('isSendingResetRef');
    expect(unlockSrc).toContain('resetCooldownSec');
    expect(unlockSrc).toContain('Capacitor.isNativePlatform()');

    const settingsSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/SettingsView.tsx'),
      'utf8'
    );
    expect(settingsSrc).toContain('isSendingResetRef');
    expect(settingsSrc).toContain('resetCooldownSec');
    expect(settingsSrc).toContain('Capacitor.isNativePlatform()');
  });
});
