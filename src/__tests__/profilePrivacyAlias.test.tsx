import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, it, expect, beforeEach } from 'vitest';
import {
  buildProfileIdentityPrivacyPayload,
  getPublicProfileDisplayName,
  loadProfilePrivacyPrefsOffline,
  saveProfilePrivacyPrefsOffline,
  shouldHideLegalNamePublicly,
} from '../utils/profilePrivacyUtils';
import { normalizeLoadedProfile, sanitizeProfilePayload } from '../services/profileService';
import { getAvailablePersonas } from '../components/social/utils/personaResolution';
import { FanRegistrationSection } from '../components/auth/FanRegistrationSection';
import SettingsView from '../components/SettingsView';
import { UserProfile } from '../types';

describe('Offline legal_name vs. public display_name / stage-name alias flow', () => {
  beforeEach(() => {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.clear();
    }
  });

  describe('getPublicProfileDisplayName privacy helper', () => {
    it('hides legal_name and returns display_name when hide_legal_name_publicly is true and display_name is set', () => {
      const profile = {
        legal_name: 'Jordan Vance',
        full_name: 'Jordan Vance',
        display_name: 'Vex Grim',
        hide_legal_name_publicly: true,
        console_handle: '@vexgrim',
      };

      expect(shouldHideLegalNamePublicly(profile)).toBe(true);
      expect(getPublicProfileDisplayName(profile)).toBe('Vex Grim');
      expect(getPublicProfileDisplayName(profile)).not.toContain('Jordan Vance');
    });

    it('never leaks legal_name when hide_legal_name_publicly is true even if display_name is blank', () => {
      const profileWithHandle = {
        legal_name: 'Jordan Vance',
        full_name: 'Jordan Vance',
        display_name: '',
        hide_legal_name_publicly: true,
        console_handle: 'vexgrim',
      };

      expect(getPublicProfileDisplayName(profileWithHandle)).toBe('@vexgrim');
      expect(getPublicProfileDisplayName(profileWithHandle)).not.toContain('Jordan');

      const profileNoHandle = {
        legal_name: 'Jordan Vance',
        display_name: '',
        hide_legal_name_publicly: true,
      };
      expect(getPublicProfileDisplayName(profileNoHandle, 'Scene Member')).toBe('Scene Member');
    });

    it('falls back to legal_name when no alias is set and hide_legal_name_publicly is false/unset', () => {
      const profile = {
        legal_name: 'Jordan Vance',
        display_name: '',
        hide_legal_name_publicly: false,
        console_handle: '@jordanv',
      };

      expect(getPublicProfileDisplayName(profile)).toBe('Jordan Vance');
    });

    it('falls back to @handle when neither display_name nor legal_name is set', () => {
      const profile = {
        console_handle: 'crypt_walker',
      };

      expect(getPublicProfileDisplayName(profile)).toBe('@crypt_walker');
    });
  });

  describe('signup & settings payload sanitization and offline persistence', () => {
    it('builds and sanitizes payloads with legal_name, display_name, and hide_legal_name_publicly', () => {
      const aliasPayload = buildProfileIdentityPrivacyPayload({
        legalName: 'Jordan Vance',
        displayName: 'Vex Grim',
      });

      expect(aliasPayload).toEqual({
        legal_name: 'Jordan Vance',
        display_name: 'Vex Grim',
        hide_legal_name_publicly: true,
        full_name: 'Vex Grim',
      });

      const sanitized = sanitizeProfilePayload({
        id: 'user-123',
        email: 'vex@example.com',
        console_handle: '@vexgrim',
        ...aliasPayload,
      });

      expect(sanitized.legal_name).toBe('Jordan Vance');
      expect(sanitized.display_name).toBe('Vex Grim');
      expect(sanitized.hide_legal_name_publicly).toBe(true);
      expect(sanitized.full_name).toBe('Vex Grim');
    });

    it('defaults display_name to legal_name when alias is left blank and hiding is not requested', () => {
      const blankAliasPayload = buildProfileIdentityPrivacyPayload({
        legalName: 'Jordan Vance',
        displayName: '',
        hideLegalNamePublicly: false,
      });

      expect(blankAliasPayload).toEqual({
        legal_name: 'Jordan Vance',
        display_name: 'Jordan Vance',
        hide_legal_name_publicly: false,
        full_name: 'Jordan Vance',
      });

      const sanitized = sanitizeProfilePayload({
        id: 'user-456',
        ...blankAliasPayload,
      });

      expect(sanitized.legal_name).toBe('Jordan Vance');
      expect(sanitized.display_name).toBe('Jordan Vance');
      expect(sanitized.hide_legal_name_publicly).toBe(false);
    });

    it('does not copy legal_name into full_name during sanitization when hidden with blank alias', () => {
      const hiddenBlankPayload = buildProfileIdentityPrivacyPayload({
        legalName: 'Jordan Vance',
        displayName: '',
        hideLegalNamePublicly: true,
      });

      expect(hiddenBlankPayload.display_name).toBe('');
      expect(hiddenBlankPayload.full_name).toBe('');
      expect(hiddenBlankPayload.hide_legal_name_publicly).toBe(true);

      const sanitized = sanitizeProfilePayload({
        id: 'user-789',
        console_handle: '@vexgrim',
        ...hiddenBlankPayload,
      });

      expect(sanitized.legal_name).toBe('Jordan Vance');
      expect(sanitized.hide_legal_name_publicly).toBe(true);
      expect(sanitized.full_name).toBe('');
      expect(sanitized.full_name).not.toContain('Jordan');
    });

    it('hydrates offline privacy prefs into normalizeLoadedProfile and posting personas', () => {
      const baseRecord = {
        id: 'offline-user-1',
        email: 'offline@example.com',
        full_name: 'Jordan Vance',
        console_handle: '@vexgrim',
        active_workspace: 'fan_only',
      };

      saveProfilePrivacyPrefsOffline(baseRecord, {
        legal_name: 'Jordan Vance',
        display_name: 'Vex Grim',
        hide_legal_name_publicly: true,
      });

      const loadedPrefs = loadProfilePrivacyPrefsOffline(baseRecord);
      expect(loadedPrefs).toEqual({
        legal_name: 'Jordan Vance',
        display_name: 'Vex Grim',
        hide_legal_name_publicly: true,
      });

      const normalized = normalizeLoadedProfile(baseRecord);
      expect(normalized.legal_name).toBe('Jordan Vance');
      expect(normalized.display_name).toBe('Vex Grim');
      expect(normalized.hide_legal_name_publicly).toBe(true);
      expect(normalized.name).toBe('Vex Grim');

      const personas = getAvailablePersonas({
        portalRole: 'fan_only',
        userProfile: normalized,
        profileFullLegalName: 'Jordan Vance',
        profileHandle: '@vexgrim',
      });
      const fanPersona = personas.find((p) => p.type === 'fan');
      expect(fanPersona?.realName).toBe('Vex Grim');
      expect(fanPersona?.realName).not.toContain('Jordan Vance');
    });
  });

  describe('UI rendering (Signup & Settings)', () => {
    it('renders Legal Name helper note, optional Display Name field, and hide toggle in FanRegistrationSection', () => {
      const html = renderToStaticMarkup(
        <FanRegistrationSection
          fullName="Jordan Vance"
          setFullName={() => {}}
          displayName="Vex Grim"
          setDisplayName={() => {}}
          hideLegalNamePublicly={true}
          setHideLegalNamePublicly={() => {}}
          screenName="@vexgrim"
          setScreenName={() => {}}
          signupEmail="vex@example.com"
          setSignupEmail={() => {}}
          signUpPassword=""
          setSignUpPassword={() => {}}
          showSignUpPassword={false}
          setShowSignUpPassword={() => {}}
          city="Austin"
          setCity={() => {}}
          country="US"
          setCountry={() => {}}
          stateProvince="TX"
          setStateProvince={() => {}}
          phone=""
          setPhone={() => {}}
          zipCode=""
          setZipCode={() => {}}
          signUpUnlockPin=""
          setSignUpUnlockPin={() => {}}
          isWorkspaceRegistration={false}
          customGenre=""
          setCustomGenre={() => {}}
          isMicroGenresExpanded={false}
          setIsMicroGenresExpanded={() => {}}
          expandedSignupClusters={{}}
          setExpandedSignupClusters={() => {}}
        />
      );

      expect(html).toContain('Legal Name');
      expect(html).toContain(
        'Private — only used for account recovery, payouts, and safety. Your Display Name or @handle is what the scene sees.'
      );
      expect(html).toContain('Display Name / Stage Name');
      expect(html).toContain('Keep my Legal Name hidden from public view.');
    });

    it('renders Display Name & Privacy section in SettingsView with masked private Legal Name by default', () => {
      const mockProfile: UserProfile = {
        id: 'settings-user-1',
        name: 'Vex Grim',
        full_name: 'Vex Grim',
        legal_name: 'Jordan Vance',
        display_name: 'Vex Grim',
        hide_legal_name_publicly: true,
        email: 'vex@example.com',
        console_handle: '@vexgrim',
        role: 'Fan Listener',
        avatar_url: '',
        active_workspace: 'fan_only',
        registered_workspaces: ['fan_only'],
      };

      const html = renderToStaticMarkup(
        <SettingsView
          userProfile={mockProfile}
          setUserProfile={() => {}}
          onBack={() => {}}
          shows={[]}
          setShows={() => {}}
          inventory={[]}
          setInventory={() => {}}
          sales={[]}
          setSales={() => {}}
          triggerNotification={() => {}}
          addLog={() => {}}
          activeBandName=""
          logs={[]}
          onSubmitSale={() => {}}
          handleRestock={() => {}}
          dbStatus="idle"
          supabaseUrl=""
          supabaseKey=""
          bands={[]}
          setBands={() => {}}
          activeBand={null}
          setActiveBandId={() => {}}
          setIsBandModalOpen={() => {}}
          initialExpandedSection="privacy"
        />
      );

      expect(html).toContain('DISPLAY NAME &amp; PRIVACY');
      expect(html).toContain('Use my Display Name / Stage Name publicly (keep Legal Name private)');
      expect(html).toContain('Vex Grim');
      expect(html).toContain('Legal Name (Private — Account Owner Only)');
      // Legal Name input is masked (type="password") and readOnly by default until Reveal/Edit is clicked
      expect(html).toContain('id="settings-private-legal-name"');
      expect(html).toContain('type="password"');
      expect(html).toMatch(/id="settings-private-legal-name"[^>]*readonly/i);
    });
  });
});
