import fs from 'fs';
import path from 'path';
import { describe, it, expect, beforeEach } from 'vitest';
import {
  FORCE_MAINTENANCE_BANNER,
  MAINTENANCE_CARD_COPY,
  shouldShowMaintenanceCard,
} from '../components/common/MaintenanceEmblemCard';
import {
  ALLOW_BLACKOUT_DEV_BYPASS,
  BLACKOUT_DEV_OWNER_EMAIL,
  BLACKOUT_DEV_OWNER_ID,
  buildBlackoutDevProfile,
  isBlackoutDevBypassAvailable,
} from '../components/auth/unlockHelper';
import { useSessionStore } from '../store/useSessionStore';
import type { EgressBreakerSnapshot } from '../lib/egressCircuitBreaker';

const readSource = (relPath: string) =>
  fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');

const makeBreakerSnapshot = (
  overrides: Partial<EgressBreakerSnapshot> = {}
): EgressBreakerSnapshot => ({
  isTripped: false,
  cooldownRemainingMs: 0,
  trippedReason: null,
  showBanner: false,
  bannerMessage: '',
  requestsInWindow: 0,
  bytesInWindow: 0,
  sessionRequests: 0,
  sessionBytes: 0,
  ...overrides,
});

describe('Supabase Egress Blackout — Maintenance Card & Gated Offline Dev Bypass', () => {
  beforeEach(() => {
    localStorage.clear();
    useSessionStore.getState().logout();
  });

  describe('1. Splash & Landing Maintenance Card', () => {
    it('exports FORCE_MAINTENANCE_BANNER with post-reset TODO comment and exact maintenance copy', () => {
      expect(typeof FORCE_MAINTENANCE_BANNER).toBe('boolean');
      expect(MAINTENANCE_CARD_COPY.badge).toBe('SYSTEM MAINTENANCE');
      expect(MAINTENANCE_CARD_COPY.title).toBe('Backend Maintenance in Progress');
      expect(MAINTENANCE_CARD_COPY.body).toContain(
        'Nexus Core is currently undergoing scheduled backend maintenance.'
      );

      const cardSrc = readSource('src/components/common/MaintenanceEmblemCard.tsx');
      expect(cardSrc).toContain('// TODO: toggle off post-egress reset');
      expect(cardSrc).toContain('export const FORCE_MAINTENANCE_BANNER = false;');
    });

    it('activates on forceBanner, 402 quota blackout, 429 cooldown, or logoFailed+offline — never when healthy', () => {
      // Healthy online state with no error
      expect(
        shouldShowMaintenanceCard({
          forceBanner: false,
          breakerSnapshot: makeBreakerSnapshot(),
          isOnline: true,
          logoFailed: false,
        })
      ).toBe(false);

      // Logo failed alone while online and breaker healthy -> stays false (uses inline SVG fallback instead)
      expect(
        shouldShowMaintenanceCard({
          forceBanner: false,
          breakerSnapshot: makeBreakerSnapshot(),
          isOnline: true,
          logoFailed: true,
        })
      ).toBe(false);

      // Forced toggle on
      expect(
        shouldShowMaintenanceCard({
          forceBanner: true,
          breakerSnapshot: makeBreakerSnapshot(),
          isOnline: true,
          logoFailed: false,
        })
      ).toBe(true);

      // 429 burst/byte cooldown tripped
      expect(
        shouldShowMaintenanceCard({
          forceBanner: false,
          breakerSnapshot: makeBreakerSnapshot({ isTripped: true, trippedReason: 'burst' }),
          isOnline: true,
          logoFailed: false,
        })
      ).toBe(true);

      // 402 quota blackout tripped
      expect(
        shouldShowMaintenanceCard({
          forceBanner: false,
          breakerSnapshot: makeBreakerSnapshot({ isTripped: true, trippedReason: 'quota' }),
          isOnline: true,
          logoFailed: false,
        })
      ).toBe(true);

      // Logo onError while offline
      expect(
        shouldShowMaintenanceCard({
          forceBanner: false,
          breakerSnapshot: makeBreakerSnapshot(),
          isOnline: false,
          logoFailed: true,
        })
      ).toBe(true);
    });

    it('wires MaintenanceEmblemCard and inline SVG fallback into both SplashView and LandingView without keeping broken img active', () => {
      for (const file of ['src/components/SplashView.tsx', 'src/components/LandingView.tsx']) {
        const src = readSource(file);
        expect(src).toContain('MaintenanceEmblemCard');
        expect(src).toContain('NexusBracketsSvgFallback');
        expect(src).toContain('useMaintenanceCardState(logoFailed)');
        expect(src).toContain('onError={() => setLogoFailed(true)}');
        expect(src).toContain('{showMaintenance ? (');
      }
    });
  });

  describe('2. Gated Offline/Egress-Blackout Dev Login Bypass', () => {
    it('exports ALLOW_BLACKOUT_DEV_BYPASS with post-reset TODO comment and strictly blocks bypass when Supabase is healthy or flag is off', () => {
      expect(ALLOW_BLACKOUT_DEV_BYPASS).toBe(true);

      const helperSrc = readSource('src/components/auth/unlockHelper.ts');
      expect(helperSrc).toContain('// TODO: remove post-egress reset');
      expect(helperSrc).toContain('export const ALLOW_BLACKOUT_DEV_BYPASS = true;');

      // Disabled when flag is false, even during a quota blackout
      expect(
        isBlackoutDevBypassAvailable({
          allowBypass: false,
          breakerSnapshot: makeBreakerSnapshot({ isTripped: true, trippedReason: 'quota' }),
          isOnline: false,
        })
      ).toBe(false);

      // Disabled when online, breaker healthy, and no unavailable error
      expect(
        isBlackoutDevBypassAvailable({
          allowBypass: true,
          breakerSnapshot: makeBreakerSnapshot(),
          isOnline: true,
          lastError: new Error('Invalid credentials or account not found.'),
        })
      ).toBe(false);

      // Enabled on 402 quota blackout, 429 cooldown, offline, or thrown blackout error
      expect(
        isBlackoutDevBypassAvailable({
          allowBypass: true,
          breakerSnapshot: makeBreakerSnapshot({ isTripped: true, trippedReason: 'quota' }),
          isOnline: true,
        })
      ).toBe(true);
      expect(
        isBlackoutDevBypassAvailable({
          allowBypass: true,
          breakerSnapshot: makeBreakerSnapshot({ isTripped: true, trippedReason: 'burst' }),
          isOnline: true,
        })
      ).toBe(true);
      expect(
        isBlackoutDevBypassAvailable({
          allowBypass: true,
          breakerSnapshot: makeBreakerSnapshot(),
          isOnline: false,
        })
      ).toBe(true);
      expect(
        isBlackoutDevBypassAvailable({
          allowBypass: true,
          breakerSnapshot: makeBreakerSnapshot(),
          isOnline: true,
          lastError: new Error(
            'Authentication service is temporarily unavailable (network or API cooldown).'
          ),
        })
      ).toBe(true);
    });

    it('throws if buildBlackoutDevProfile is called while Supabase is reachable', () => {
      expect(() =>
        buildBlackoutDevProfile({
          allowBypass: true,
          breakerSnapshot: makeBreakerSnapshot(),
          isOnline: true,
          emailInput: 'someone@test.com',
        })
      ).toThrow(/only available during an egress blackout/i);
    });

    it('builds owner @bdmCEO profile by default or from typed email, prefers cached local profile without leaking pin/password, and never sets a fake JWT', () => {
      const blackoutParams = {
        allowBypass: true,
        breakerSnapshot: makeBreakerSnapshot({ isTripped: true, trippedReason: 'quota' }),
        isOnline: true,
      };

      // Default blank email -> @bdmCEO owner profile
      const ownerDev = buildBlackoutDevProfile(blackoutParams);
      expect(ownerDev.id).toBe(BLACKOUT_DEV_OWNER_ID);
      expect(ownerDev.email).toBe(BLACKOUT_DEV_OWNER_EMAIL);
      expect(ownerDev.console_handle).toBe('bdmCEO');
      expect(ownerDev.offline_dev_mode).toBe(true);
      expect(ownerDev.offline_read_only).toBe(true);
      expect(ownerDev.access_token).toBeUndefined();

      // Custom typed email without cached profile
      const customDev = buildBlackoutDevProfile({
        ...blackoutParams,
        emailInput: 'james.mcruff@abc.com',
      });
      expect(customDev.email).toBe('james.mcruff@abc.com');
      expect(customDev.id).toMatch(/^offline-dev-/);
      expect(customDev.offline_dev_mode).toBe(true);
      expect(customDev.offline_read_only).toBe(true);

      // Cached local profile matched by email -> preserves fields while stripping pin & password
      localStorage.setItem(
        'nexus_core_user_profile',
        JSON.stringify({
          id: 'cached-uuid-123',
          email: '123@abc.com',
          full_name: 'James McRuff',
          pin: '123456',
          password: 'secret-password',
          active_workspace: 'fan_only',
        })
      );
      const cachedDev = buildBlackoutDevProfile({
        ...blackoutParams,
        emailInput: '123@abc.com',
      });
      expect(cachedDev.id).toBe('cached-uuid-123');
      expect(cachedDev.full_name).toBe('James McRuff');
      expect(cachedDev.pin).toBeUndefined();
      expect(cachedDev.password).toBeUndefined();
      expect(cachedDev.offline_dev_mode).toBe(true);
      expect(cachedDev.offline_read_only).toBe(true);
    });

    it('wires Enter Offline Dev Mode button on UnlockTab and LoginView without touching supabase.auth', () => {
      const unlockSrc = readSource('src/components/auth/UnlockTab.tsx');
      expect(unlockSrc).toContain('Enter Offline Dev Mode (Blackout Bypass)');
      expect(unlockSrc).toContain('showBlackoutDevBypass && onEnterBlackoutDevMode');

      const loginSrc = readSource('src/components/LoginView.tsx');
      expect(loginSrc).toContain('isBlackoutDevBypassAvailable');
      expect(loginSrc).toContain('buildBlackoutDevProfile');
      expect(loginSrc).toContain('useSessionStore.getState().loginSession(devProfile)');
      expect(loginSrc).toContain('Offline Dev Mode (read/UI-only)');
    });
  });
});
