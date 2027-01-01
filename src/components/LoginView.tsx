import React, { useState, useEffect, useMemo } from 'react';
import {
  Lock,
  ChevronDown,
  ChevronUp,
  Building2,
  Guitar,
  Palette,
  Ticket,
  Disc3,
  AlertTriangle,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { supabase } from '../lib/supabase';
import {
  BAND_CARD_COLUMNS,
  BAND_DETAIL_COLUMNS,
  CREATIVE_CARD_COLUMNS,
  CREATIVE_DETAIL_COLUMNS,
  PROFILE_CARD_COLUMNS,
} from '../lib/supabaseQueryCache';
import { PROFILE_UNLOCK_COLUMNS, runProjectedQuery } from '../lib/queryProjections';
import {
  buildBlackoutDevProfile,
  getAuthUnavailableMessage,
  isAuthServiceUnavailableError,
  isBlackoutDevBypassAvailable,
  isPinOrPasswordMatch,
  resolveUnlockProfileFromSupabaseOrFallback,
  withCriticalEgressHeader,
} from './auth/unlockHelper';
import {
  getEgressCircuitBreakerSnapshot,
  subscribeEgressCircuitBreaker,
} from '../lib/egressCircuitBreaker';
import { isValidStorageOrImageUrl, sanitizeBandPayload, sanitizeCreativePayload, autoSyncCreativeProfile, autoSyncPromoterProfile } from '../supabase';
import { sanitizeProfilePayload, sanitizeProfileUpsertPayload, executeSanitizedProfileUpsert } from '../services/profileService';
const getSupabase = () => supabase;
import {
  uploadBase64ToStorage,
  compressImageAtModuleLevel,
  executeWithSchemaResilience,
  normalizeLoadedProfile,
  normalizeRegisteredWorkspaces,
  ensureAutoFollowMiguel,
  generateUUID,
  RegisteredWorkspaceRef
} from './auth/authConstants';
import { isMiguelNameOrProfile } from './social/utils/profileUtils';
import { registerOrUpdateLabelEntity } from '../services/labelService';
import { hasRegisteredWorkspace } from '../types';
import { COUNTRIES, US_STATES, normalizeCountryCode, isStateRequiredCountry } from '../constants/location';
import { formatCurrency, readStoredLocalePreferences } from '../utils/localePreferences';
import { MASTER_GENRES } from '../constants/genres';
import TermsOfServiceView from './TermsOfServiceView';
import { LabelCheckoutModal } from './auth/LabelCheckoutModal';
import { PromoterCheckoutModal } from './auth/PromoterCheckoutModal';
import { UnlockTab } from './auth/UnlockTab';
import { BandRegistrationSection } from './auth/BandRegistrationSection';
import { CreativeRegistrationSection } from './auth/CreativeRegistrationSection';
import {
  normalizeSceneCategory,
  saveSceneCategoryOffline,
  type SceneCategoryId,
} from '../utils/sceneCategories';
import { PromoterRegistrationSection } from './auth/PromoterRegistrationSection';
import { LabelRegistrationSection } from './auth/LabelRegistrationSection';
import { FanRegistrationSection } from './auth/FanRegistrationSection';
import { VisualIdentityStep } from './auth/VisualIdentityStep';
import { useSessionStore } from '../store/useSessionStore';
import { useNotificationStore } from '../store/useNotificationStore';
import { resolveSettingsAccent } from './settings/SettingsShell';
import {
  buildProfileIdentityPrivacyPayload,
  getEffectiveDisplayName,
  getEffectiveLegalName,
  getPublicProfileDisplayName,
  saveProfilePrivacyPrefsOffline,
  shouldHideLegalNamePublicly,
} from '../utils/profilePrivacyUtils';

interface LoginViewProps {
  onLogin: (user: any, band?: any, bandId?: string) => void;
  triggerNotification?: (msg: string) => void;
  initialTab?: 'unlock' | 'signup';
  isUpgradeMode?: boolean;
  userProfile?: any;
  onTabChange?: (tab: 'unlock' | 'signup') => void;
  onBackToSplash?: () => void;
}

export const LoginView: React.FC<LoginViewProps> = ({
  onLogin,
  triggerNotification,
  initialTab = 'unlock',
  isUpgradeMode = false,
  userProfile: propUserProfile,
  onTabChange,
  onBackToSplash,
}) => {
  // Direct Zustand store bindings (props remain supported for backwards compatibility)
  const storeUserProfile = useSessionStore((s) => s.userProfile);
  const storeActiveWorkspace = useSessionStore((s) => s.activeWorkspace);
  const storePatchUserProfile = useSessionStore((s) => s.patchUserProfile);
  const storeShowToast = useNotificationStore((s) => s.showToast);

  const userProfile = propUserProfile ?? storeUserProfile ?? undefined;

  const notifyUser = React.useCallback(
    (msg: string) => {
      storeShowToast(msg);
      triggerNotification?.(msg);
    },
    [storeShowToast, triggerNotification]
  );

  // Navigation & Page State
  const [activeTab, setActiveTab] = useState<'unlock' | 'signup'>(initialTab);
  const [registrationPage, setRegistrationPage] = useState<1 | 2>(1);
  const [accountTypeToggle, setAccountTypeToggle] = useState<'Fan Only Supporter' | 'Industry Pro'>('Fan Only Supporter');
  const [isRoleGatewayPassed, setIsRoleGatewayPassed] = useState(isUpgradeMode);
  const [newUserId, setNewUserId] = useState<string | null>(null);
  const [registeredBandId, setRegisteredBandId] = useState<string | null>(null);
  const [registeredCreativeId, setRegisteredCreativeId] = useState<string | null>(null);
  const [registeredLabelId, setRegisteredLabelId] = useState<string | null>(null);
  const [registeredPromoterId, setRegisteredPromoterId] = useState<string | null>(null);

  // Sign-in tab state — never pre-fill dummy/admin emails on fresh installs
  const [email, setEmail] = useState(() => {
    const params = new URLSearchParams(window.location.search);
    const paramEmail = (params.get('email') || '').trim();
    if (paramEmail && !paramEmail.toLowerCase().includes('admin@example.com') && !paramEmail.toLowerCase().includes('admin@nexus.com')) {
      return paramEmail;
    }
    const existingEmail = isUpgradeMode ? (userProfile?.email || '').trim() : '';
    if (existingEmail && !existingEmail.toLowerCase().includes('admin@example.com') && !existingEmail.toLowerCase().includes('admin@nexus.com')) {
      return existingEmail;
    }
    return '';
  });
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const [lastUnlockError, setLastUnlockError] = useState<unknown>(null);
  const [breakerSnapshot, setBreakerSnapshot] = useState(() =>
    getEgressCircuitBreakerSnapshot()
  );

  useEffect(() => {
    const unsubscribe = subscribeEgressCircuitBreaker((next) => {
      setBreakerSnapshot(next || getEgressCircuitBreakerSnapshot());
    });
    return unsubscribe;
  }, []);

  // Active roles state
  const [activeUserRoles, setActiveUserRoles] = useState<string[]>(() => {
    if (typeof window !== 'undefined' && isUpgradeMode) {
      const wizardRolesRaw = localStorage.getItem('nexus_wizard_roles');
      if (wizardRolesRaw) {
        try {
          const roles = JSON.parse(wizardRolesRaw);
          if (Array.isArray(roles) && roles.length > 0) return roles;
        } catch (e) {
          console.error('Failed to parse wizard roles', e);
        }
      }
    }
    const targetWorkspace = typeof window !== 'undefined' ? localStorage.getItem('nexus_target_register_workspace') : null;
    if (targetWorkspace) {
      const role = targetWorkspace.toUpperCase();
      if (['BAND', 'PROMOTER', 'CREATIVE', 'LABEL'].includes(role)) return [role];
    }
    return ['FAN'];
  });

  const isWorkspaceRegistration = isUpgradeMode || activeUserRoles.some(r => ['BAND', 'CREATIVE', 'PROMOTER', 'LABEL'].includes(r));
  const [isPersonalProfileAccordionOpen, setIsPersonalProfileAccordionOpen] = useState(() => !isWorkspaceRegistration);

  // Personal / Fan Registration Fields
  const [legalName, setLegalName] = useState(() =>
    isUpgradeMode ? getEffectiveLegalName(userProfile) || userProfile?.name || '' : ''
  );
  const [displayName, setDisplayName] = useState(() =>
    isUpgradeMode ? getEffectiveDisplayName(userProfile) : ''
  );
  const [hideLegalNamePublicly, setHideLegalNamePublicly] = useState<boolean>(() =>
    isUpgradeMode ? shouldHideLegalNamePublicly(userProfile) : false
  );
  const [hideLegalTouched, setHideLegalTouched] = useState<boolean>(false);
  const [handle, setHandle] = useState(() => isUpgradeMode ? userProfile?.console_handle || '' : '');
  const [signupEmail, setSignupEmail] = useState(() => {
    if (isUpgradeMode && userProfile?.email) return userProfile?.email;
    const params = new URLSearchParams(window.location.search);
    return params.get('email') || '';
  });
  const [signUpPassword, setSignUpPassword] = useState(() => isUpgradeMode ? userProfile?.pin || '' : '');
  const [showSignUpPassword, setShowSignUpPassword] = useState(false);
  const [signUpUnlockPin, setSignUpUnlockPin] = useState(() => isUpgradeMode ? userProfile?.pin || '' : '');
  const [city, setCity] = useState(() => isUpgradeMode ? userProfile?.city || '' : '');
  const [stateProvince, setStateProvince] = useState(() => isUpgradeMode ? userProfile?.state_province || '' : '');
  const [country, setCountry] = useState(() => isUpgradeMode ? normalizeCountryCode(userProfile?.country, 'US') : 'US');
  const [phone, setPhone] = useState(() => isUpgradeMode ? userProfile?.phone || '' : '');
  const [zipCode, setZipCode] = useState(() => isUpgradeMode ? userProfile?.zip_code || '' : '');
  const [consoleHandle, setConsoleHandle] = useState(() => isUpgradeMode ? userProfile?.console_handle || '' : '');
  const [customGenre, setCustomGenre] = useState('');
  const [isMicroGenresExpanded, setIsMicroGenresExpanded] = useState(false);
  const [expandedSignupClusters, setExpandedSignupClusters] = useState<Record<string, boolean>>({});

  const fullName = legalName;
  const setFullName = setLegalName;
  const screenName = handle;
  const setScreenName = setHandle;

  const handleDisplayNameChange = (val: string) => {
    setDisplayName(val);
    if (!hideLegalTouched) {
      setHideLegalNamePublicly(val.trim().length > 0);
    }
  };

  const handleHideLegalNameChange = (checked: boolean) => {
    setHideLegalTouched(true);
    setHideLegalNamePublicly(checked);
  };

  // Visual Identity Page 2 State
  const [profileAvatar, setProfileAvatar] = useState<string>(() => isUpgradeMode ? userProfile?.avatar_url || '' : '');
  const [profileBanner, setProfileBanner] = useState<string>(() => isUpgradeMode ? userProfile?.banner_url || '' : '');
  const [originalFileNames, setOriginalFileNames] = useState<Record<string, string>>({});
  const [avatarScale, setAvatarScale] = useState(1);
  const [avatarPosX, setAvatarPosX] = useState(0);
  const [avatarPosY, setAvatarPosY] = useState(0);
  const [avatarNaturalSize, setAvatarNaturalSize] = useState({ width: 0, height: 0 });
  const [isDraggingAvatar, setIsDraggingAvatar] = useState(false);

  const [bannerScale, setBannerScale] = useState(1);
  const [bannerPosX, setBannerPosX] = useState(0);
  const [bannerPosY, setBannerPosY] = useState(0);
  const [bannerNaturalSize, setBannerNaturalSize] = useState({ width: 0, height: 0 });
  const [isDraggingBanner, setIsDraggingBanner] = useState(false);

  // Band Crop Adjuster States
  const [bandLogoScale, setBandLogoScale] = useState(1);
  const [bandLogoPosX, setBandLogoPosX] = useState(0);
  const [bandLogoPosY, setBandLogoPosY] = useState(0);
  const [bandLogoNaturalSize, setBandLogoNaturalSize] = useState({ width: 0, height: 0 });
  const [isDraggingBandLogo, setIsDraggingBandLogo] = useState(false);

  const [bandBannerScale, setBandBannerScale] = useState(1);
  const [bandBannerPosX, setBandBannerPosX] = useState(0);
  const [bandBannerPosY, setBandBannerPosY] = useState(0);
  const [bandBannerNaturalSize, setBandBannerNaturalSize] = useState({ width: 0, height: 0 });
  const [isDraggingBandBanner, setIsDraggingBandBanner] = useState(false);

  // Creative Crop Adjuster States
  const [creativeAvatarScale, setCreativeAvatarScale] = useState(1);
  const [creativeAvatarPosX, setCreativeAvatarPosX] = useState(0);
  const [creativeAvatarPosY, setCreativeAvatarPosY] = useState(0);
  const [creativeAvatarNaturalSize, setCreativeAvatarNaturalSize] = useState({ width: 0, height: 0 });
  const [isDraggingCreativeAvatar, setIsDraggingCreativeAvatar] = useState(false);

  const [creativeBannerScale, setCreativeBannerScale] = useState(1);
  const [creativeBannerPosX, setCreativeBannerPosX] = useState(0);
  const [creativeBannerPosY, setCreativeBannerPosY] = useState(0);
  const [creativeBannerNaturalSize, setCreativeBannerNaturalSize] = useState({ width: 0, height: 0 });
  const [isDraggingCreativeBanner, setIsDraggingCreativeBanner] = useState(false);

  // Label Crop Adjuster States
  const [labelAvatarScale, setLabelAvatarScale] = useState(1);
  const [labelAvatarPosX, setLabelAvatarPosX] = useState(0);
  const [labelAvatarPosY, setLabelAvatarPosY] = useState(0);
  const [labelAvatarNaturalSize, setLabelAvatarNaturalSize] = useState({ width: 0, height: 0 });
  const [isDraggingLabelAvatar, setIsDraggingLabelAvatar] = useState(false);

  const [labelBannerScale, setLabelBannerScale] = useState(1);
  const [labelBannerPosX, setLabelBannerPosX] = useState(0);
  const [labelBannerPosY, setLabelBannerPosY] = useState(0);
  const [labelBannerNaturalSize, setLabelBannerNaturalSize] = useState({ width: 0, height: 0 });
  const [isDraggingLabelBanner, setIsDraggingLabelBanner] = useState(false);

  // Promoter Crop Adjuster States
  const [promoterLogoScale, setPromoterLogoScale] = useState(1);
  const [promoterLogoPosX, setPromoterLogoPosX] = useState(0);
  const [promoterLogoPosY, setPromoterLogoPosY] = useState(0);
  const [promoterLogoNaturalSize, setPromoterLogoNaturalSize] = useState({ width: 0, height: 0 });
  const [isDraggingPromoterLogo, setIsDraggingPromoterLogo] = useState(false);

  const [promoterCoverScale, setPromoterCoverScale] = useState(1);
  const [promoterCoverPosX, setPromoterCoverPosX] = useState(0);
  const [promoterCoverPosY, setPromoterCoverPosY] = useState(0);
  const [promoterCoverNaturalSize, setPromoterCoverNaturalSize] = useState({ width: 0, height: 0 });
  const [isDraggingPromoterCover, setIsDraggingPromoterCover] = useState(false);

  // Accordion active section
  const [activeAccordionSection, setActiveAccordionSection] = useState<string>(() => {
    if (typeof window !== 'undefined') {
      const target = localStorage.getItem('nexus_target_register_workspace');
      if (target) return target.toUpperCase();
    }
    return activeUserRoles.find(r => ['BAND', 'CREATIVE', 'PROMOTER', 'LABEL'].includes(r)) || '';
  });

  // Band Specifics
  const [bandName, setBandName] = useState(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('band') || '';
  });
  const [bandGenre, setBandGenre] = useState('Extreme Metal');
  const [primarySceneCategory, setPrimarySceneCategory] = useState<SceneCategoryId | null>(null);
  const [bandSubGenre, setBandSubGenre] = useState('ALL');
  const [bandCity, setBandCity] = useState('');
  const [bandStateProvince, setBandStateProvince] = useState('');
  const [bandCountry, setBandCountry] = useState('US');
  const [bandHomebase, setBandHomebase] = useState('');
  const [bandYoutubeVideo, setBandYoutubeVideo] = useState('');
  const [bandAudioHub, setBandAudioHub] = useState('');
  const [bandMetalArchivesUrl, setBandMetalArchivesUrl] = useState('');
  const [deferMusicUpload, setDeferMusicUpload] = useState(true);
  const [bandLogo, setBandLogo] = useState('');
  const [bandBanner, setBandBanner] = useState('');
  const [bandSectionAOpen, setBandSectionAOpen] = useState(true);
  const [bandSectionBOpen, setBandSectionBOpen] = useState(false);
  const [bandSectionCOpen, setBandSectionCOpen] = useState(false);
  const [bandSubGenres, setBandSubGenres] = useState<string[]>([]);
  const [bandFoundedYear, setBandFoundedYear] = useState('');
  const [bandBio, setBandBio] = useState('');
  const [bandSocialOpen, setBandSocialOpen] = useState(false);
  const [bandInstagram, setBandInstagram] = useState('');
  const [bandSpotify, setBandSpotify] = useState('');
  const [bandAppleMusic, setBandAppleMusic] = useState('');
  const [bandBandcamp, setBandBandcamp] = useState('');
  const [bandWebsite, setBandWebsite] = useState('');
  const [bandMyRole, setBandMyRole] = useState('');
  const [bandRecordLabel, setBandRecordLabel] = useState('');
  const [bandLegalName, setBandLegalName] = useState('');
  const [bandTaxId, setBandTaxId] = useState('');
  const [bandLegalType, setBandLegalType] = useState('LLC');
  const [bandBookingEmail, setBandBookingEmail] = useState('');
  const [bandBookingPhone, setBandBookingPhone] = useState('');
  const [bandTechRider, setBandTechRider] = useState('');
  const [bandHeadcount, setBandHeadcount] = useState<number | ''>('');
  const [bandRoster, setBandRoster] = useState<{name: string, role: string, access: string}[]>([]);
  const [bandStripeConnected, setBandStripeConnected] = useState(false);
  const [bandPaypalConnected, setBandPaypalConnected] = useState(false);
  const [profileSlug, setProfileSlug] = useState('');
  const [selectedApparelSizes, setSelectedApparelSizes] = useState<string[]>(['M', 'L', 'XL']);
  const [touringVehicle, setTouringVehicle] = useState('Van');
  const [bandIsVerified, setBandIsVerified] = useState(true);
  const [bandVerificationPlatform, setBandVerificationPlatform] = useState('Official Band Direct Registration');

  // Creative Specifics
  const [creativeBusinessName, setCreativeBusinessName] = useState('');
  const [creativeHandle, setCreativeHandle] = useState('');
  const [creativeBiography, setCreativeBiography] = useState('');
  const [creativeCity, setCreativeCity] = useState(() => isUpgradeMode ? userProfile?.city || '' : '');
  const [creativeState, setCreativeState] = useState(() => isUpgradeMode ? userProfile?.state_province || '' : '');
  const [creativeCountry, setCreativeCountry] = useState(() => isUpgradeMode ? normalizeCountryCode(userProfile?.country, 'US') : 'US');
  const [creativeInstagram, setCreativeInstagram] = useState('');
  const [creativeArtStation, setCreativeArtStation] = useState('');
  const [creativeWebsite, setCreativeWebsite] = useState('');
  const [creativePrimarySpecialty, setCreativePrimarySpecialty] = useState('GRAPHIC_DESIGN');
  const [creativeCoreSkill, setCreativeCoreSkill] = useState('MERCH_DESIGN');
  const [creativeSecondarySpecialty, setCreativeSecondarySpecialty] = useState('PHOTOGRAPHY');
  const [creativeSecondaryCoreSkill, setCreativeSecondaryCoreSkill] = useState('LIVE_MUSIC_PHOTO');
  const [creativePrimaryGear, setCreativePrimaryGear] = useState('');
  const [creativeGenres, setCreativeGenres] = useState<string[]>([]);
  const [isCreativeGenresExpanded, setIsCreativeGenresExpanded] = useState(false);
  const [creativeSectionAOpen, setCreativeSectionAOpen] = useState(true);
  const [creativeSectionBOpen, setCreativeSectionBOpen] = useState(false);
  const [creativeSectionCOpen, setCreativeSectionCOpen] = useState(false);
  const [creativeSocialOpen, setCreativeSocialOpen] = useState(false);
  const [creativeLegalFirstName, setCreativeLegalFirstName] = useState('');
  const [creativeLegalLastName, setCreativeLegalLastName] = useState('');
  const [creativeLegalFullName, setCreativeLegalFullName] = useState('');
  const [creativeLegalEntityType, setCreativeLegalEntityType] = useState('SOLE_PROPRIETORSHIP');
  const [creativeTaxId, setCreativeTaxId] = useState('');
  const [creativeBaseRateSetup, setCreativeBaseRateSetup] = useState('DAY_RATE');
  const [creativeBaseRateValue, setCreativeBaseRateValue] = useState(350);
  const [creativeBroadcastBulletin, setCreativeBroadcastBulletin] = useState('');
  const [creativeStripeConnected, setCreativeStripeConnected] = useState(false);
  const [creativePaypalConnected, setCreativePaypalConnected] = useState(false);
  const [creativeSetupPaymentLater, setCreativeSetupPaymentLater] = useState(false);
  const [creativeAvatar, setCreativeAvatar] = useState('');
  const [creativeBanner, setCreativeBanner] = useState('');

  // Promoter Specifics
  const [promoterAgency, setPromoterAgency] = useState('');
  const [promoterTitle, setPromoterTitle] = useState('TALENT BUYER');
  const [promoterRegion, setPromoterRegion] = useState('');
  const [promoterPhone, setPromoterPhone] = useState('');
  const [promoterAdminEmail, setPromoterAdminEmail] = useState('');
  const [promoterBookingEmail, setPromoterBookingEmail] = useState('');
  const [promoterVenueClass, setPromoterVenueClass] = useState('Club');
  const [promoterCapacity, setPromoterCapacity] = useState('350');
  const [promoterCurrency, setPromoterCurrency] = useState('USD');
  const [promoterPipeline, setPromoterPipeline] = useState<'subscription' | 'festival'>('subscription');
  const [promoterSocialOpen, setPromoterSocialOpen] = useState(false);
  const [promoterInstagram, setPromoterInstagram] = useState('');
  const [promoterTwitter, setPromoterTwitter] = useState('');
  const [promoterWebsite, setPromoterWebsite] = useState('');
  const [promoterGenres, setPromoterGenres] = useState<string[]>([]);
  const [isPromoterGenresExpanded, setIsPromoterGenresExpanded] = useState(false);
  const [promoterLegalFullName, setPromoterLegalFullName] = useState('');
  const [promoterLegalFirstName, setPromoterLegalFirstName] = useState('');
  const [promoterLegalLastName, setPromoterLegalLastName] = useState('');
  const [promoterLegalEntityType, setPromoterLegalEntityType] = useState('SOLE_PROPRIETORSHIP');
  const [promoterTaxId, setPromoterTaxId] = useState('');
  const [promoterStreetAddress, setPromoterStreetAddress] = useState('');
  const [promoterCity, setPromoterCity] = useState('');
  const [promoterState, setPromoterState] = useState('');
  const [promoterCountry, setPromoterCountry] = useState('US');
  const [promoterTechRider, setPromoterTechRider] = useState('');
  const [promoterSecurityMap, setPromoterSecurityMap] = useState('');
  const [promoterDeferTechSpecs, setPromoterDeferTechSpecs] = useState(false);
  const [promoterLogo, setPromoterLogo] = useState('');
  const [promoterCoverImage, setPromoterCoverImage] = useState('');
  const [promoterSectionAOpen, setPromoterSectionAOpen] = useState(true);
  const [promoterSectionBOpen, setPromoterSectionBOpen] = useState(false);
  const [promoterSectionCOpen, setPromoterSectionCOpen] = useState(false);
  const [promoterStripeConnected, setPromoterStripeConnected] = useState(false);
  const [promoterPaypalConnected, setPromoterPaypalConnected] = useState(false);
  const [promoterSetupPaymentLater, setPromoterSetupPaymentLater] = useState(false);

  // Label Specifics
  const [labelCompanyName, setLabelCompanyName] = useState(() => isUpgradeMode ? userProfile?.label_company_name || '' : '');
  const [labelVerificationId, setLabelVerificationId] = useState(() => isUpgradeMode ? userProfile?.label_verification_id || '' : '');
  const [labelUrlSlug, setLabelUrlSlug] = useState(() => isUpgradeMode ? userProfile?.label_url_slug || '' : '');
  const [labelArOperationsEmail, setLabelArOperationsEmail] = useState(() => isUpgradeMode ? userProfile?.label_ar_operations_email || '' : '');
  const [labelLegalClearancePhone, setLabelLegalClearancePhone] = useState(() => isUpgradeMode ? userProfile?.label_legal_clearance_phone || '' : '');
  const [labelBookingEmail, setLabelBookingEmail] = useState(() => isUpgradeMode ? userProfile?.label_booking_email || '' : '');
  const [labelHeadquarters, setLabelHeadquarters] = useState(() => isUpgradeMode ? userProfile?.label_headquarters || '' : '');
  const [labelFoundedYear, setLabelFoundedYear] = useState(() => isUpgradeMode ? userProfile?.label_founded_year || '' : '');
  const [labelRosterCount, setLabelRosterCount] = useState(() => isUpgradeMode ? userProfile?.label_roster_count || '' : '');
  const [labelPlanTier, setLabelPlanTier] = useState(() => isUpgradeMode ? userProfile?.label_plan_tier || 'independent_imprint' : 'independent_imprint');
  const [labelIsAnnualBilling, setLabelIsAnnualBilling] = useState(() => isUpgradeMode ? userProfile?.label_billing_cycle === 'ANNUAL' : false);
  const [selectedRosterArtists, setSelectedRosterArtists] = useState<string[]>([]);
  const [rosterSearchQuery, setRosterSearchQuery] = useState('');
  const [rosterSearchResults, setRosterSearchResults] = useState<Array<{ id: string; name: string }>>([]);
  const [isSearchingRoster, setIsSearchingRoster] = useState(false);
  const [labelSubLabels, setLabelSubLabels] = useState(() => isUpgradeMode ? (userProfile?.label_sub_labels || []).join(', ') : '');
  const [labelMasterDistroModel, setLabelMasterDistroModel] = useState(() => isUpgradeMode ? userProfile?.label_master_distro_model || 'IN_HOUSE_FULFILLMENT' : 'IN_HOUSE_FULFILLMENT');
  const [labelDigitalAccreditationScheme, setLabelDigitalAccreditationScheme] = useState(() => isUpgradeMode ? userProfile?.label_digital_accreditation_scheme || 'LABEL_PROVIDES_INDEPENDENT_CODES' : 'LABEL_PROVIDES_INDEPENDENT_CODES');
  const [distChannelDsp, setDistChannelDsp] = useState(() => isUpgradeMode ? !!userProfile?.label_dist_channel_dsp : true);
  const [distChannelDirect, setDistChannelDirect] = useState(() => isUpgradeMode ? !!userProfile?.label_dist_channel_direct : false);
  const [distChannelPhysical, setDistChannelPhysical] = useState(() => isUpgradeMode ? !!userProfile?.label_dist_channel_physical : false);
  const [labelDefaultContractSplit, setLabelDefaultContractSplit] = useState(() => isUpgradeMode ? userProfile?.label_default_contract_split ?? 50 : 50);
  const [isLabelGenresExpanded, setIsLabelGenresExpanded] = useState(false);
  const [labelGenres, setLabelGenres] = useState<string[]>(() => isUpgradeMode ? userProfile?.label_genres || [] : []);
  const [labelLegalEntityType, setLabelLegalEntityType] = useState(() => isUpgradeMode ? userProfile?.label_legal_entity_type || 'LLC' : 'LLC');
  const [labelTaxRegistrationNumber, setLabelTaxRegistrationNumber] = useState(() => isUpgradeMode ? userProfile?.label_tax_registration_number || '' : '');
  const [labelShippingPostalCode, setLabelShippingPostalCode] = useState(() => isUpgradeMode ? userProfile?.label_shipping_postal_code || '' : '');
  const [labelShippingCountry, setLabelShippingCountry] = useState(() => isUpgradeMode ? normalizeCountryCode(userProfile?.label_shipping_country, 'US') : 'US');
  const [labelStripeConnected, setLabelStripeConnected] = useState(() => isUpgradeMode ? !!userProfile?.label_stripe_connected : false);
  const [labelPaypalConnected, setLabelPaypalConnected] = useState(() => isUpgradeMode ? !!userProfile?.label_paypal_connected : false);
  const [labelSetupPaymentLater, setLabelSetupPaymentLater] = useState(() => isUpgradeMode ? !!userProfile?.label_setup_payment_later : false);
  const [labelAvatar, setLabelAvatar] = useState(() => isUpgradeMode ? userProfile?.label_avatar || '' : '');
  const [labelBanner, setLabelBanner] = useState(() => isUpgradeMode ? userProfile?.label_banner || '' : '');
  const [labelSectionAOpen, setLabelSectionAOpen] = useState(true);
  const [labelSectionBOpen, setLabelSectionBOpen] = useState(false);
  const [labelSectionCOpen, setLabelSectionCOpen] = useState(false);

  // General Consent & Modals
  const [nexusConsentChecked, setNexusConsentChecked] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [statusMessage, setStatusMessage] = useState('');
  const [viewingTerms, setViewingTerms] = useState(false);

  // Checkout Modals State
  const [showLabelCheckoutModal, setShowLabelCheckoutModal] = useState(false);
  const [showPromoterCheckoutModal, setShowPromoterCheckoutModal] = useState(false);
  const [checkoutCardName, setCheckoutCardName] = useState('');
  const [checkoutCardNumber, setCheckoutCardNumber] = useState('');
  const [checkoutCardExpiry, setCheckoutCardExpiry] = useState('');
  const [checkoutCardCvc, setCheckoutCardCvc] = useState('');
  const [checkoutCardZip, setCheckoutCardZip] = useState('');
  const [checkoutError, setCheckoutError] = useState('');
  const [checkoutLoading, setCheckoutLoading] = useState(false);
  const [stagedSignupData, setStagedSignupData] = useState<{ newProfile: any; newBand: any; newBandId: any } | null>(null);

  // Setup helpers
  const selectTab = (tab: 'unlock' | 'signup') => {
    setActiveTab(tab);
    onTabChange?.(tab);
  };

  const isSectionStaged = (role: string) => {
    if (role === 'BAND') return !!bandName.trim();
    if (role === 'PROMOTER') return !!promoterAgency.trim();
    if (role === 'CREATIVE') return !!(creativeBusinessName.trim() || creativeHandle.trim());
    if (role === 'LABEL') return !!labelCompanyName.trim();
    return false;
  };

  useEffect(() => {
    if (activeTab === 'signup' && !isUpgradeMode && !isRoleGatewayPassed) {
      setActiveUserRoles(['FAN']);
      setIsRoleGatewayPassed(true);
      setActiveAccordionSection('FAN');
    }
  }, [activeTab, isUpgradeMode, isRoleGatewayPassed]);

  useEffect(() => {
    if (isRoleGatewayPassed && activeUserRoles.length > 0) {
      setActiveAccordionSection(activeUserRoles[0]);
    }
  }, [isRoleGatewayPassed, activeUserRoles]);

  // Handle Unlock Sign In
  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLastUnlockError(null);
    setIsLoading(true);
    setStatusMessage('Authenticating operator credentials...');

    try {
      const supabase = getSupabase();
      const cleanEmail = email.trim().toLowerCase();
      const enteredPin = pin.trim();

      const unlockResult = await resolveUnlockProfileFromSupabaseOrFallback({
        supabase,
        cleanEmail,
        enteredPin,
        currentUserProfile: userProfile,
      });

      const data = unlockResult.data;
      const normalizedProfile = normalizeLoadedProfile(data);

      if (unlockResult.mode === 'cached_pin') {
        console.warn(
          '[Supabase Auth] Unlocked via cached local profile PIN while Supabase is unavailable/blacked out for:',
          cleanEmail
        );
        onLogin(normalizedProfile);
        return;
      }

      if (unlockResult.mode === 'auth_only') {
        onLogin(normalizedProfile);
        return;
      }

      const dbPin = (normalizedProfile.pin || '0000').trim();

      // Clear any prior account's Supabase Auth JWT before establishing the new session
      let establishedSession: any = unlockResult.establishedSession || null;
      let lastAuthError: unknown = null;
      try {
        const { data: existingSessionData } = await supabase.auth.getSession();
        const existingAuthUser = existingSessionData?.session?.user;
        if (
          existingAuthUser &&
          existingAuthUser.id !== data.id &&
          (existingAuthUser.email || '').toLowerCase() !== cleanEmail
        ) {
          await supabase.auth.signOut().catch(() => {});
        }

        const storedPassword =
          typeof normalizedProfile.password === 'string' ? normalizedProfile.password.trim() : '';

        const passCandidates = Array.from(new Set([
          enteredPin,
          enteredPin.length < 6 ? enteredPin.padEnd(6, '0') : null,
          storedPassword.length >= 6 ? storedPassword : null,
        ])).filter((p): p is string => Boolean(p) && p.length >= 6);

        for (const pass of passCandidates) {
          const { data: authResult, error: authError } = await supabase.auth.signInWithPassword({
            email: cleanEmail,
            password: pass
          });
          if (authResult?.session) {
            establishedSession = authResult.session;
            console.log('[Supabase Auth] Successfully established active auth session for:', cleanEmail);
            break;
          }
          if (authError) {
            lastAuthError = authError;
          }
        }
      } catch (aErr) {
        lastAuthError = aErr;
        console.warn('[Supabase Auth] Session auto-login exception:', aErr);
      }

      const isPinMatch = isPinOrPasswordMatch(normalizedProfile, enteredPin);

      if (!establishedSession && !isPinMatch) {
        if (lastAuthError && isAuthServiceUnavailableError(lastAuthError)) {
          throw new Error(getAuthUnavailableMessage(lastAuthError));
        }
        throw new Error('Invalid credentials or account not found.');
      }

      if (!establishedSession) {
        console.warn(
          '[Supabase Auth] Profile PIN unlocked without an active Supabase Auth JWT session for:',
          cleanEmail,
          '— Sign in with your account password (not just Unlock PIN) to establish auth.uid() for RLS-protected messaging.'
        );
      } else if (establishedSession.user?.id && data.id && establishedSession.user.id !== data.id) {
        console.warn(
          '[Supabase Auth] Auth UID mismatch detected on unlock:',
          { authUid: establishedSession.user.id, profileId: data.id, email: cleanEmail }
        );
      }

      // If user upgraded/migrated from 4-digit to 6-digit PIN (and signed in via PIN match), sync database profiles record
      if (!establishedSession && isPinMatch && dbPin !== enteredPin && enteredPin.length >= 4) {
        try {
          normalizedProfile.pin = enteredPin;
          await supabase.from('profiles').update({ pin: enteredPin }).eq('id', data.id);
        } catch (_) {}
      }

      const isOwnerMiguel = isMiguelNameOrProfile(data);

      // Query bands table for this user to check if they own/created a band workspace
      let userBand: any = null;
      try {
        const { data: bandData } = await runProjectedQuery(
          (cols) =>
            withCriticalEgressHeader(supabase.from('bands').select(cols))
              .eq('creator_id', data.id)
              .order('created_at', { ascending: false })
              .limit(1)
              .maybeSingle(),
          BAND_DETAIL_COLUMNS,
          BAND_CARD_COLUMNS
        );

        if (bandData) {
          userBand = {
            ...bandData,
            name: bandData.band_name || bandData.name || 'Artist'
          };
        }
      } catch (bErr) {
        console.warn('Could not fetch user band on login:', bErr);
      }

      const hasConfirmedBand = Boolean(
        userBand ||
        (data.band_id && data.band_id !== data.id) ||
        (data.band_name && String(data.band_name).trim()) ||
        (data.bandName && String(data.bandName).trim())
      );

      if (hasConfirmedBand) {
        const effectiveBandId = userBand?.id || data.band_id;
        const effectiveBandName = userBand?.band_name || userBand?.name || data.band_name || data.bandName || '';

        if (effectiveBandName) {
          normalizedProfile.band_id = effectiveBandId;
          normalizedProfile.band_name = effectiveBandName;
          normalizedProfile.bandName = effectiveBandName;

          normalizedProfile.allowed_workspaces = Array.from(new Set([
            ...(normalizedProfile.allowed_workspaces || []),
            'band'
          ]));

          normalizedProfile.registered_workspaces = normalizeRegisteredWorkspaces(
            normalizedProfile.registered_workspaces || [],
            [{ type: 'band', id: effectiveBandId, name: effectiveBandName }]
          );

          normalizedProfile.active_workspace = (normalizedProfile.account_type === 'fan' || normalizedProfile.account_type === 'fan_only')
            ? 'fan_only'
            : 'industry_pro';
          if (normalizedProfile.account_type !== 'fan' && normalizedProfile.account_type !== 'fan_only') {
            normalizedProfile.account_type = 'industry_pro';
          }

          // Backfill NULL band_id or band_name in profiles table in Supabase
          if (!data.band_id || !data.band_name || !data.registered_workspaces) {
            await supabase.from('profiles').update({
              band_id: effectiveBandId,
              band_name: effectiveBandName,
              bandName: effectiveBandName,
              allowed_workspaces: normalizedProfile.allowed_workspaces,
              registered_workspaces: normalizedProfile.registered_workspaces
            }).eq('id', data.id);
          }
        }
      }

      // Query creatives table for this user to check if they own/created a creative workspace
      const cmRaw = data.creative_metadata && typeof data.creative_metadata === 'object' ? data.creative_metadata : null;
      const cleanCreativeField = (v: any) => (v && typeof v === 'string' && v.trim() && (isOwnerMiguel || !v.toLowerCase().includes('vortex graphics'))) ? v.trim() : '';
      const hasConfirmedCreativeMeta = Boolean(
        cmRaw && (
          cmRaw.is_registered === true ||
          Boolean(cleanCreativeField(cmRaw.business_name)) ||
          Boolean(cleanCreativeField(cmRaw.creative_name))
        )
      );
      const hasConfirmedCreative = Boolean(
        hasConfirmedCreativeMeta ||
        cleanCreativeField(data.creative_business_name) ||
        cleanCreativeField(data.creative_name) ||
        (data.creative_id && data.creative_id !== data.id && !String(data.creative_name || '').toLowerCase().includes('vortex graphics')) ||
        (hasRegisteredWorkspace(data, 'creative') && (isOwnerMiguel || hasConfirmedCreativeMeta || Boolean(cleanCreativeField(data.creative_name) || cleanCreativeField(data.creative_business_name))))
      );

      let userCreative: any = null;
      try {
        const { data: creativeData } = await runProjectedQuery(
          (cols) =>
            withCriticalEgressHeader(supabase.from('creatives').select(cols))
              .or(`creator_id.eq.${data.id},user_id.eq.${data.id}`)
              .order('created_at', { ascending: false })
              .limit(1)
              .maybeSingle(),
          CREATIVE_DETAIL_COLUMNS,
          CREATIVE_CARD_COLUMNS
        );

        if (creativeData) {
          userCreative = creativeData;
        } else if (hasConfirmedCreative) {
          userCreative = await autoSyncCreativeProfile({ ...data, ...normalizedProfile });
        }
      } catch (cErr) {
        console.warn('Could not fetch user creative on login:', cErr);
      }

      if (userCreative || hasConfirmedCreative) {
        const effectiveCreativeId = userCreative?.id || data.creative_id;
        const effectiveCreativeName =
          cleanCreativeField(userCreative?.business_name) ||
          cleanCreativeField(userCreative?.creative_name) ||
          cleanCreativeField(userCreative?.name) ||
          cleanCreativeField(data.creative_business_name) ||
          cleanCreativeField(data.creative_name) ||
          cleanCreativeField(cmRaw?.business_name) ||
          (isOwnerMiguel ? 'Vortex Graphics' : '');
        const effectiveCreativeAvatar = userCreative?.avatar_url || userCreative?.creative_avatar || userCreative?.image || data.creative_avatar;
        const effectiveCreativeBanner = userCreative?.banner_url || userCreative?.creative_banner || userCreative?.cover_url || data.creative_banner;

        if (effectiveCreativeName) {
          normalizedProfile.creative_id = effectiveCreativeId;
          normalizedProfile.creative_name = effectiveCreativeName;
          normalizedProfile.creative_business_name = effectiveCreativeName;
          if (effectiveCreativeAvatar) normalizedProfile.creative_avatar = effectiveCreativeAvatar;
          if (effectiveCreativeBanner) normalizedProfile.creative_banner = effectiveCreativeBanner;

          normalizedProfile.allowed_workspaces = Array.from(new Set([
            ...(normalizedProfile.allowed_workspaces || []),
            'creative'
          ]));

          normalizedProfile.registered_workspaces = normalizeRegisteredWorkspaces(
            normalizedProfile.registered_workspaces || [],
            [{ type: 'creative', id: effectiveCreativeId, name: effectiveCreativeName }]
          );

          if (normalizedProfile.account_type !== 'fan' && normalizedProfile.account_type !== 'fan_only') {
            normalizedProfile.account_type = 'industry_pro';
          }

          // Backfill NULL creative_id or creative_name in profiles table in Supabase
          if (!data.creative_id || !data.creative_name || !data.registered_workspaces) {
            await supabase.from('profiles').update({
              creative_id: effectiveCreativeId,
              creative_name: effectiveCreativeName,
              allowed_workspaces: normalizedProfile.allowed_workspaces,
              registered_workspaces: normalizedProfile.registered_workspaces
            }).eq('id', data.id);
          }
        }
      }

      // Query promoters table / promoter_metadata for this user to check if they own/created a promoter workspace
      const pmRaw = data.promoter_metadata && typeof data.promoter_metadata === 'object' ? data.promoter_metadata : null;
      const cleanPromoterField = (v: any) => (v && typeof v === 'string' && v.trim() && (isOwnerMiguel || !v.toLowerCase().includes('nexus live'))) ? v.trim() : '';
      const hasConfirmedPromoterMeta = Boolean(
        pmRaw && (
          pmRaw.is_registered === true ||
          Boolean(cleanPromoterField(pmRaw.brand_name)) ||
          Boolean(cleanPromoterField(pmRaw.agency_name)) ||
          Boolean(cleanPromoterField(pmRaw.entity_name)) ||
          Boolean(cleanPromoterField(pmRaw.business_name))
        )
      );
      const isFanAccountData = data.account_type === 'fan' || data.account_type === 'fan_only';
      const hasConfirmedPromoter = Boolean(
        isOwnerMiguel ||
        data.account_type === 'promoter' ||
        data.active_workspace === 'promoter' ||
        hasConfirmedPromoterMeta ||
        cleanPromoterField(data.promoter_agency) ||
        cleanPromoterField(data.promoter_brand) ||
        cleanPromoterField(data.promoter_name) ||
        (!isFanAccountData && data.promoter_id && data.promoter_id !== data.id && !String(data.promoter_name || data.promoter_agency || '').toLowerCase().includes('nexus live')) ||
        (hasRegisteredWorkspace(data, 'promoter') && (isOwnerMiguel || hasConfirmedPromoterMeta || Boolean(cleanPromoterField(data.promoter_agency) || cleanPromoterField(data.promoter_name))))
      );

      let userPromoter: any = null;
      try {
        const { PROMOTER_CARD_COLUMNS, hasAuthenticatedSupabaseSession } = await import('../lib/supabaseQueryCache');
        if (await hasAuthenticatedSupabaseSession(supabase)) {
          const { data: promoterData } = await withCriticalEgressHeader(
            supabase.from('promoters').select(PROMOTER_CARD_COLUMNS)
          )
            .or(`id.eq.${data.id},user_id.eq.${data.id}`)
            .order('created_at', { ascending: false })
            .limit(1)
            .maybeSingle();

          if (promoterData && (isOwnerMiguel || !String(promoterData.entity_name || promoterData.name || '').toLowerCase().includes('nexus live'))) {
            userPromoter = promoterData;
          } else if (hasConfirmedPromoter) {
            userPromoter = await autoSyncPromoterProfile({ ...data, ...normalizedProfile });
          }
        } else if (hasConfirmedPromoter) {
          userPromoter = await autoSyncPromoterProfile({ ...data, ...normalizedProfile });
        }
      } catch (pErr) {
        console.warn('Could not fetch user promoter on login:', pErr);
      }

      if (userPromoter || hasConfirmedPromoter) {
        const effectivePromoterId = userPromoter?.id || data.promoter_id || data.id;
        const effectivePromoterName =
          cleanPromoterField(userPromoter?.entity_name) ||
          cleanPromoterField(userPromoter?.brand_name) ||
          cleanPromoterField(userPromoter?.name) ||
          cleanPromoterField(pmRaw?.brand_name) ||
          cleanPromoterField(pmRaw?.agency_name) ||
          cleanPromoterField(data.promoter_agency) ||
          cleanPromoterField(data.promoter_brand) ||
          cleanPromoterField(data.promoter_name) ||
          (isOwnerMiguel ? 'Nexus Live Productions' : '');
        const effectivePromoterLogo = userPromoter?.promoter_logo || userPromoter?.logo_url || pmRaw?.logo_url || data.promoter_logo;
        const effectivePromoterBanner = userPromoter?.promoter_cover_image || userPromoter?.banner_url || pmRaw?.banner_url || data.promoter_cover_image;
        const effectivePromoterBio = userPromoter?.bio || pmRaw?.bio || data.promoter_bio;

        if (effectivePromoterName) {
          normalizedProfile.promoter_id = effectivePromoterId;
          normalizedProfile.promoter_name = effectivePromoterName;
          normalizedProfile.promoter_agency = effectivePromoterName;
          normalizedProfile.promoter_brand = effectivePromoterName;
          if (effectivePromoterLogo) normalizedProfile.promoter_logo = effectivePromoterLogo;
          if (effectivePromoterBanner) normalizedProfile.promoter_cover_image = effectivePromoterBanner;
          if (effectivePromoterBio) normalizedProfile.promoter_bio = effectivePromoterBio;

          normalizedProfile.allowed_workspaces = Array.from(new Set([
            ...(normalizedProfile.allowed_workspaces || []),
            'promoter'
          ]));

          normalizedProfile.registered_workspaces = normalizeRegisteredWorkspaces(
            normalizedProfile.registered_workspaces || [],
            [{ type: 'promoter', id: effectivePromoterId, name: effectivePromoterName }]
          );

          normalizedProfile.promoter_metadata = {
            ...(normalizedProfile.promoter_metadata || {}),
            ...(userPromoter || {}),
            brand_name: effectivePromoterName,
            agency_name: effectivePromoterName,
            entity_name: effectivePromoterName,
            business_name: effectivePromoterName,
            logo_url: effectivePromoterLogo,
            banner_url: effectivePromoterBanner,
            bio: effectivePromoterBio
          };

          if (normalizedProfile.account_type !== 'fan' && normalizedProfile.account_type !== 'fan_only') {
            normalizedProfile.account_type = 'industry_pro';
          }

          // Backfill NULL promoter_id or promoter_agency in profiles table in Supabase
          if (!data.promoter_id || !data.promoter_agency || !data.promoter_logo) {
            await supabase.from('profiles').update({
              promoter_id: effectivePromoterId,
              promoter_agency: effectivePromoterName,
              promoter_brand: effectivePromoterName,
              promoter_name: effectivePromoterName,
              promoter_logo: effectivePromoterLogo,
              promoter_cover_image: effectivePromoterBanner,
              allowed_workspaces: normalizedProfile.allowed_workspaces,
              registered_workspaces: normalizedProfile.registered_workspaces
            }).eq('id', data.id);
          }
        }
      } else {
        // Strip any polluted default promoter markers from unconfirmed/fan profiles
        delete normalizedProfile.promoter_id;
        delete normalizedProfile.promoter_name;
        delete normalizedProfile.promoter_agency;
        delete normalizedProfile.promoter_brand;
        delete normalizedProfile.promoter_logo;
        delete normalizedProfile.promoter_cover_image;
        delete normalizedProfile.promoter_bio;
        delete normalizedProfile.promoter_metadata;
      }

      onLogin(normalizedProfile, userBand, userBand?.id);
    } catch (err: any) {
      setLastUnlockError(err);
      setError(err.message || 'Authentication failed');
      setIsLoading(false);
    }
  };

  const canUseBlackoutDevBypass = isBlackoutDevBypassAvailable({
    lastError: lastUnlockError,
    breakerSnapshot,
  });

  const handleEnterBlackoutDevMode = () => {
    try {
      const devProfile = buildBlackoutDevProfile({
        emailInput: email,
        currentUserProfile: userProfile,
        lastError: lastUnlockError,
        breakerSnapshot,
      });
      // Seed local session/profile only — leave Supabase Auth untouched so auth.uid() stays null
      useSessionStore.getState().loginSession(devProfile);
      const toastMsg =
        'Offline Dev Mode (read/UI-only) active until Supabase egress resets. No live auth session.';
      useNotificationStore.getState().showToast(toastMsg, 'info');
      triggerNotification?.(toastMsg);
      setError('');
      setLastUnlockError(null);
      onLogin(devProfile);
    } catch (err: any) {
      setError(err?.message || 'Offline dev mode bypass unavailable.');
    }
  };

  // Build Payload Objects
  const buildProfileObject = (
    avatarUrl?: string,
    bannerUrl?: string,
    labelAvatarUrl?: string,
    labelBannerUrl?: string,
    promoterLogoUrl?: string,
    promoterCoverUrl?: string,
    creativeAvatarUrl?: string,
    creativeBannerUrl?: string,
    bandLogoUrl?: string,
    bandBannerUrl?: string,
    explicitBandId?: string,
    explicitUserId?: string
  ) => {
    const hasBand = activeUserRoles.includes('BAND');
    const hasCreative = activeUserRoles.includes('CREATIVE');
    const hasLabel = activeUserRoles.includes('LABEL');
    const hasPromoter = activeUserRoles.includes('PROMOTER');
    const resolvedBandLogo = bandLogoUrl || bandLogo || undefined;
    const resolvedBandBanner = bandBannerUrl || bandBanner || undefined;
    const existingBaseProfile = isUpgradeMode ? userProfile : null;
    // Personal avatar should ONLY come from personal profile avatar inputs, never overwritten by entity logos (promoter/band/label)
    const uploadedAvatarUrl = avatarUrl || null;
    const existingAvatarUrl = (profileAvatar && !profileAvatar.includes('Nexus%20Icon%20Circuits.png')) ? profileAvatar : (existingBaseProfile?.avatar_url || null);
    const resolvedAvatar = uploadedAvatarUrl || existingAvatarUrl || undefined;

    const uploadedBannerUrl = bannerUrl || null;
    const existingBannerUrl = (profileBanner && !profileBanner.includes('Nexus%20Icon%20Circuits.png')) ? profileBanner : (existingBaseProfile?.banner_url || existingBaseProfile?.cover_url || null);
    const resolvedBanner = uploadedBannerUrl || existingBannerUrl || undefined;
    const finalProfileId = explicitUserId || ((isUpgradeMode && existingBaseProfile?.id) ? existingBaseProfile.id : (newUserId || generateUUID()));
    const finalScreenName = screenName.trim() || creativeHandle.trim() || 'user';
    const finalLegalName = legalName.trim() || creativeLegalFullName.trim() || fullName;
    const allowedWorkspaces = activeUserRoles.map(r => r.toLowerCase());
    const finalGenre = bandGenre === 'Other' ? (customGenre.trim() || 'Other') : (bandSubGenre !== 'ALL' ? bandSubGenre : bandGenre);

    const activeBandIdToUse = hasBand
      ? (explicitBandId || registeredBandId || (existingBaseProfile as any)?.band_id || generateUUID())
      : (isUpgradeMode ? (existingBaseProfile as any)?.band_id : undefined);
    const activeCreativeIdToUse = registeredCreativeId || (hasCreative ? generateUUID() : (isUpgradeMode ? existingBaseProfile?.creative_id : undefined));
    const activeLabelIdToUse = registeredLabelId || (hasLabel ? generateUUID() : (isUpgradeMode ? existingBaseProfile?.label_id : undefined));
    const activePromoterIdToUse = registeredPromoterId || (hasPromoter ? generateUUID() : (isUpgradeMode ? existingBaseProfile?.promoter_id : undefined));

    const registeredRefs: RegisteredWorkspaceRef[] = [];
    if (hasBand && activeBandIdToUse) {
      registeredRefs.push({
        type: 'band',
        id: activeBandIdToUse,
        name: bandName.trim() || 'Band Workspace',
        role: 'Artist/Band'
      });
    }
    if (hasPromoter && activePromoterIdToUse) {
      registeredRefs.push({
        type: 'promoter',
        id: activePromoterIdToUse,
        name: promoterAgency.trim() || 'Promoter Agency',
        role: 'Promoter'
      });
    }
    if (hasCreative && activeCreativeIdToUse) {
      registeredRefs.push({
        type: 'creative',
        id: activeCreativeIdToUse,
        name: creativeBusinessName.trim() || creativeHandle.trim() || 'Creative Studio',
        role: 'Creative Pro'
      });
    }
    if (hasLabel && activeLabelIdToUse) {
      registeredRefs.push({
        type: 'label',
        id: activeLabelIdToUse,
        name: labelCompanyName.trim() || labelUrlSlug.trim() || 'Record Label',
        role: 'Record Label'
      });
    }

    const labelMetadata = hasLabel ? {
      company_name: labelCompanyName.trim(),
      verification_id: labelVerificationId.trim(),
      url_slug: labelUrlSlug.trim(),
      ar_operations_email: labelArOperationsEmail.trim(),
      legal_clearance_phone: labelLegalClearancePhone.trim(),
      booking_email: labelBookingEmail.trim(),
      headquarters: labelHeadquarters.trim(),
      founded_year: labelFoundedYear.trim(),
      roster_count: labelRosterCount.trim(),
      plan_tier: labelPlanTier,
      billing_cycle: labelIsAnnualBilling ? 'ANNUAL' : 'MONTHLY',
      sub_labels: labelSubLabels ? labelSubLabels.split(',').map(s=>s.trim()).filter(Boolean) : [],
      master_distro_model: labelMasterDistroModel,
      digital_accreditation_scheme: labelDigitalAccreditationScheme,
      dist_channel_dsp: distChannelDsp,
      dist_channel_direct: distChannelDirect,
      dist_channel_physical: distChannelPhysical,
      default_contract_split: labelDefaultContractSplit,
      genres: labelGenres,
      legal_entity_type: labelLegalEntityType,
      tax_registration_number: labelTaxRegistrationNumber.trim(),
      shipping_postal_code: labelShippingPostalCode.trim(),
      shipping_country: normalizeCountryCode(labelShippingCountry, 'US'),
      stripe_connected: labelStripeConnected,
      paypal_connected: labelPaypalConnected,
      avatar_url: labelAvatarUrl || labelAvatar || undefined,
      banner_url: labelBannerUrl || labelBanner || undefined
    } : undefined;

    const isOwnerMiguel = isMiguelNameOrProfile({ id: existingBaseProfile?.id, email: existingBaseProfile?.email || signupEmail, name: existingBaseProfile?.name || fullName, full_name: existingBaseProfile?.full_name || fullName });
    const promoterAgencyName = promoterAgency.trim() || (isOwnerMiguel ? 'Nexus Live Productions' : (fullName ? `${fullName} Productions` : 'Promoter Operations'));
    const promoterMetadata = hasPromoter ? {
      ...(existingBaseProfile?.promoter_metadata || {}),
      agency_name: promoterAgencyName,
      brand_name: promoterAgencyName,
      promoter_name: promoterAgencyName,
      company_name: promoterAgencyName,
      title: promoterTitle || 'Lead Talent Buyer & Production Director',
      region: promoterRegion.trim(),
      target_region: promoterRegion.trim(),
      phone: promoterPhone.trim(),
      admin_email: promoterAdminEmail.trim(),
      booking_email: promoterBookingEmail.trim(),
      venue_class: promoterVenueClass,
      capacity: promoterCapacity,
      currency: promoterCurrency,
      pipeline: promoterPipeline,
      instagram: promoterInstagram.trim(),
      twitter: promoterTwitter.trim(),
      website: promoterWebsite.trim(),
      genres: promoterGenres,
      legal_full_name: promoterLegalFullName.trim() || `${promoterLegalFirstName} ${promoterLegalLastName}`.trim(),
      legal_entity_type: promoterLegalEntityType,
      tax_id: promoterTaxId.trim(),
      street_address: promoterStreetAddress.trim(),
      city: promoterCity.trim(),
      state: promoterState.trim(),
      state_province: promoterState.trim(),
      country: normalizeCountryCode(promoterCountry, 'US'),
      tech_rider: promoterTechRider.trim(),
      security_map: promoterSecurityMap ? promoterSecurityMap.trim() : undefined,
      defer_tech_specs: promoterDeferTechSpecs,
      logo_url: promoterLogoUrl || promoterLogo || existingBaseProfile?.promoter_logo || (existingBaseProfile?.promoter_metadata as any)?.logo_url || undefined,
      cover_url: promoterCoverUrl || promoterCoverImage || existingBaseProfile?.promoter_cover_image || (existingBaseProfile?.promoter_metadata as any)?.cover_url || undefined,
      banner_url: promoterCoverUrl || promoterCoverImage || existingBaseProfile?.promoter_cover_image || (existingBaseProfile?.promoter_metadata as any)?.banner_url || undefined,
      stripe_connected: promoterStripeConnected,
      paypal_connected: promoterPaypalConnected,
      home_venue: {
        ...(existingBaseProfile?.promoter_metadata?.home_venue || {}),
        name: promoterAgencyName,
        address: promoterStreetAddress.trim(),
        city: promoterCity.trim(),
        state_province: promoterState.trim(),
        country: normalizeCountryCode(promoterCountry, 'US'),
        capacity: promoterCapacity ? (Number(promoterCapacity) || promoterCapacity) : undefined,
        load_in_time: existingBaseProfile?.promoter_metadata?.home_venue?.load_in_time || '16:00',
        doors_time: existingBaseProfile?.promoter_metadata?.home_venue?.doors_time || '19:00',
        set_time: existingBaseProfile?.promoter_metadata?.home_venue?.set_time || '21:00',
        curfew_time: existingBaseProfile?.promoter_metadata?.home_venue?.curfew_time || '23:30',
        expected_attendance: (Number(promoterCapacity) > 700 ? '700+' : Number(promoterCapacity) > 300 ? '300-700' : Number(promoterCapacity) > 100 ? '100-300' : '+100') as any,
        age_restriction: existingBaseProfile?.promoter_metadata?.home_venue?.age_restriction || 'All Ages',
        additional_notes: `Venue Class: ${promoterVenueClass || 'General'}. Pipeline: ${promoterPipeline || 'subscription'}`,
        gear_provided: promoterTechRider.trim() || existingBaseProfile?.promoter_metadata?.home_venue?.gear_provided || '',
        audio_requirements: promoterTechRider.trim() || existingBaseProfile?.promoter_metadata?.home_venue?.audio_requirements || '',
        backline_requirements: promoterSecurityMap ? promoterSecurityMap.trim() : (existingBaseProfile?.promoter_metadata?.home_venue?.backline_requirements || ''),
        wifi_network: existingBaseProfile?.promoter_metadata?.home_venue?.wifi_network || '',
        wifi_password: existingBaseProfile?.promoter_metadata?.home_venue?.wifi_password || '',
        soundcheck_time: existingBaseProfile?.promoter_metadata?.home_venue?.soundcheck_time || '18:00',
        merch_call_time: existingBaseProfile?.promoter_metadata?.home_venue?.merch_call_time || '17:00',
        stages: existingBaseProfile?.promoter_metadata?.home_venue?.stages || []
      },
      saved_venues: existingBaseProfile?.promoter_metadata?.saved_venues || []
    } : (existingBaseProfile?.promoter_metadata || undefined);

    const normalizedCreativeCountry = normalizeCountryCode(creativeCountry, 'US');
    const creativeLocationParts = [creativeCity.trim(), creativeState.trim(), normalizedCreativeCountry].filter(Boolean);
    const creativeFormattedLocation = creativeLocationParts.join(', ');

    const creativeMetadata = hasCreative ? {
      business_name: creativeBusinessName.trim() || creativeHandle.trim(),
      handle: creativeHandle.trim(),
      biography: creativeBiography.trim(),
      city: creativeCity.trim(),
      state_province: creativeState.trim(),
      country: normalizedCreativeCountry,
      base_location: creativeFormattedLocation,
      location: creativeFormattedLocation,
      instagram: creativeInstagram.trim(),
      artstation: creativeArtStation.trim(),
      website: creativeWebsite.trim(),
      primary_specialty: creativePrimarySpecialty,
      core_skill_1: creativeCoreSkill,
      secondary_specialty: creativeSecondarySpecialty,
      core_skill_2: creativeSecondaryCoreSkill,
      primary_gear: creativePrimaryGear.trim(),
      genres: creativeGenres,
      legal_full_name: creativeLegalFullName.trim() || `${creativeLegalFirstName} ${creativeLegalLastName}`.trim(),
      legal_entity_type: creativeLegalEntityType,
      tax_id: creativeTaxId.trim(),
      base_rate_type: creativeBaseRateSetup,
      base_rate_value: Number(creativeBaseRateValue) || 0,
      broadcast_bulletin: creativeBroadcastBulletin.trim(),
      avatar_url: creativeAvatarUrl || creativeAvatar || undefined,
      banner_url: creativeBannerUrl || creativeBanner || undefined,
      stripe_connected: creativeStripeConnected,
      paypal_connected: creativePaypalConnected
    } : undefined;

    const normalizedBandCountry = normalizeCountryCode(bandCountry, 'US');
    const computedBandHomebase = [bandCity.trim(), bandStateProvince.trim(), normalizedBandCountry].filter(Boolean).join(', ');
    const allBandGenreTags = Array.from(new Set([finalGenre, ...bandSubGenres].filter(Boolean)));

    const bandMetadata = hasBand ? {
      name: bandName.trim(),
      micro_genres: allBandGenreTags,
      city: bandCity.trim(),
      state: bandStateProvince.trim(),
      state_province: bandStateProvince.trim(),
      country: normalizedBandCountry,
      homebase: computedBandHomebase,
      location: computedBandHomebase,
      founded_year: bandFoundedYear.trim(),
      bio: bandBio.trim(),
      custom_slug: profileSlug.trim() || bandName.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-'),
      booking_email: bandBookingEmail.trim(),
      booking_phone: bandBookingPhone.trim(),
      featured_youtube_url: bandYoutubeVideo.trim(),
      youtube_url: bandYoutubeVideo.trim(),
      streaming_url: bandAudioHub.trim(),
      metal_archives_url: bandMetalArchivesUrl.trim(),
      metal_archives: bandMetalArchivesUrl.trim(),
      tour_vehicle: touringVehicle,
      lineup: bandRoster,
      headcount: bandHeadcount !== '' ? Number(bandHeadcount) : undefined,
      apparel_sizes: selectedApparelSizes,
      tech_rider_url: bandTechRider.trim(),
      user_role_in_band: bandMyRole.trim(),
      record_label: bandRecordLabel.trim(),
      legal_name: bandLegalName.trim(),
      tax_id: bandTaxId.trim(),
      legal_entity_type: bandLegalType.trim(),
      instagram: bandInstagram.trim(),
      spotify: bandSpotify.trim(),
      bandcamp: bandBandcamp.trim(),
      website: bandWebsite.trim(),
      logo_url: resolvedBandLogo,
      banner_url: resolvedBandBanner
    } : undefined;

    const resolvedLegalNameValue = existingBaseProfile
      ? (existingBaseProfile.legal_name || existingBaseProfile.full_name || legalName.trim() || fullName.trim() || 'New User')
      : (legalName.trim() || fullName.trim() || 'New User');
    const resolvedDisplayNameInput = displayName.trim() || existingBaseProfile?.display_name || '';
    const identityPrivacy = buildProfileIdentityPrivacyPayload({
      legalName: resolvedLegalNameValue,
      displayName: resolvedDisplayNameInput,
      hideLegalNamePublicly: hideLegalTouched
        ? hideLegalNamePublicly
        : (resolvedDisplayNameInput.length > 0 ? true : Boolean(existingBaseProfile?.hide_legal_name_publicly ?? hideLegalNamePublicly)),
    });
    const publicPersonalDisplayName = getPublicProfileDisplayName(
      {
        ...identityPrivacy,
        console_handle: consoleHandle.trim() || handle.trim() || finalScreenName.trim(),
      },
      finalScreenName.trim() || identityPrivacy.display_name || 'Operator'
    );

    const resPayload: any = {
      ...(existingBaseProfile || {}),
      id: finalProfileId,
      full_name: identityPrivacy.full_name,
      legal_name: identityPrivacy.legal_name,
      legalName: identityPrivacy.legal_name,
      display_name: identityPrivacy.display_name,
      hide_legal_name_publicly: identityPrivacy.hide_legal_name_publicly,
      name: (hasPromoter && promoterAgencyName)
        ? promoterAgencyName
        : (hasLabel && labelCompanyName.trim())
          ? labelCompanyName.trim()
          : (hasCreative && (creativeBusinessName.trim() || creativeHandle.trim()))
            ? (creativeBusinessName.trim() || creativeHandle.trim())
            : (hasBand && bandName.trim())
              ? bandName.trim()
              : existingBaseProfile
                ? (existingBaseProfile.display_name || publicPersonalDisplayName || existingBaseProfile.name || 'Operator')
                : (publicPersonalDisplayName || finalScreenName.trim() || 'Operator'),
      email: signupEmail.trim() || 'operator@nexus.core',
      pin: signUpUnlockPin.trim() || signUpPassword.trim() || '0000',
      avatar_url: resolvedAvatar || existingBaseProfile?.avatar_url,
      banner_url: resolvedBanner || existingBaseProfile?.banner_url,
      cover_url: resolvedBanner || existingBaseProfile?.cover_url,
      bandName: hasBand ? (bandName.trim() || existingBaseProfile?.bandName || existingBaseProfile?.band_name) : (existingBaseProfile?.bandName || existingBaseProfile?.band_name || undefined),
      band_name: hasBand ? (bandName.trim() || existingBaseProfile?.band_name || existingBaseProfile?.bandName) : (existingBaseProfile?.band_name || existingBaseProfile?.bandName || undefined),
      band_id: hasBand ? activeBandIdToUse : (existingBaseProfile?.band_id || undefined),
      band_logo: hasBand ? resolvedBandLogo : (existingBaseProfile?.band_logo || (existingBaseProfile?.band_metadata as any)?.logo_url || undefined),
      band_banner: hasBand ? resolvedBandBanner : (existingBaseProfile?.band_banner || (existingBaseProfile?.band_metadata as any)?.banner_url || undefined),
      account_type: isWorkspaceRegistration 
        ? 'industry_pro'
        : (accountTypeToggle === 'Industry Pro' ? 'pro' : 'fan'),
      active_workspace: (accountTypeToggle === 'Industry Pro' || isWorkspaceRegistration) ? 'industry_pro' : 'fan_only',
      sub_tier: existingBaseProfile ? (existingBaseProfile.sub_tier || 'free_for_life') : 'free_for_life',
      trial_started_at:
        (existingBaseProfile as any)?.trial_started_at ||
        (existingBaseProfile?.band_metadata as any)?.trial_started_at ||
        new Date().toISOString(),
      trial_ends_at:
        (existingBaseProfile as any)?.trial_ends_at ||
        (existingBaseProfile?.band_metadata as any)?.trial_ends_at ||
        new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString(),
      console_handle: existingBaseProfile ? (existingBaseProfile.console_handle || consoleHandle.trim() || handle.trim() || finalScreenName.trim() || 'user') : (
        hasLabel ? labelUrlSlug.trim()
        : hasCreative ? creativeHandle.trim()
        : hasBand ? profileSlug.trim()
        : (consoleHandle.trim() || handle.trim() || finalScreenName.trim() || 'user')
      ),
      role: isWorkspaceRegistration ? 'Industry Pro' : (accountTypeToggle === 'Industry Pro' ? 'Industry Pro' : 'Fan Listener'),
      allowed_workspaces: (isWorkspaceRegistration || accountTypeToggle === 'Industry Pro')
        ? ['industry_pro', 'band', 'promoter', 'creative', 'label']
        : ['fan'],
      registered_workspaces: normalizeRegisteredWorkspaces(
        (isWorkspaceRegistration || accountTypeToggle === 'Industry Pro')
          ? (existingBaseProfile?.registered_workspaces || []).filter((w: any) => {
              const str = typeof w === 'string' ? w.toLowerCase().trim() : (w?.type || '').toLowerCase().trim();
              return str !== 'fan' && str !== 'fan_only';
            })
          : (existingBaseProfile?.registered_workspaces || []),
        (isWorkspaceRegistration || accountTypeToggle === 'Industry Pro')
          ? [
              'industry_pro',
              ...(hasBand || existingBaseProfile?.band_id ? ['band'] : []),
              ...(hasCreative || existingBaseProfile?.creative_id ? ['creative'] : []),
              ...(hasPromoter || existingBaseProfile?.promoter_id ? ['promoter'] : []),
              ...(hasLabel || existingBaseProfile?.label_id ? ['label'] : [])
            ]
          : ['fan']
      ),
      screen_name: finalScreenName.trim() || undefined,
      city: city.trim() || undefined,
      state_province: stateProvince.trim() || undefined,
      country: normalizeCountryCode(country, 'US'),
      zip_code: zipCode.trim() || undefined,
      phone: phone.replace(/(?!^\+)[^\d]/g, '') || undefined,
      genre_tags: customGenre ? customGenre.split(',').map(g => g.trim()).filter(Boolean) : (finalGenre ? [finalGenre] : ['General']),
      scene_category: normalizeSceneCategory(primarySceneCategory) || existingBaseProfile?.scene_category || undefined,
      
      // JSONB Metadata Objects to guarantee zero data loss and clean column isolation
      label_metadata: labelMetadata,
      promoter_metadata: promoterMetadata,
      band_metadata: hasBand
        ? {
            ...bandMetadata,
            trial_started_at:
              (existingBaseProfile as any)?.trial_started_at ||
              (existingBaseProfile?.band_metadata as any)?.trial_started_at ||
              new Date().toISOString(),
            trial_ends_at:
              (existingBaseProfile as any)?.trial_ends_at ||
              (existingBaseProfile?.band_metadata as any)?.trial_ends_at ||
              new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString(),
          }
        : (existingBaseProfile?.band_metadata || undefined),
      creative_metadata: creativeMetadata,
      label_id: hasLabel ? (registeredLabelId || existingBaseProfile?.label_id) : (existingBaseProfile?.label_id || undefined),
      promoter_id: hasPromoter ? (registeredPromoterId || existingBaseProfile?.promoter_id) : (existingBaseProfile?.promoter_id || undefined),
      promoter_view_mode: hasPromoter ? (existingBaseProfile?.promoter_view_mode || 'simple') : (existingBaseProfile?.promoter_view_mode || undefined),
      promoter_agency: hasPromoter ? promoterAgencyName : (existingBaseProfile?.promoter_agency || undefined),
      promoter_brand: hasPromoter ? promoterAgencyName : (existingBaseProfile?.promoter_brand || undefined),
      promoter_name: hasPromoter ? promoterAgencyName : (existingBaseProfile?.promoter_name || undefined),
      agency_name: hasPromoter ? promoterAgencyName : (existingBaseProfile?.agency_name || undefined),
      promoter_logo: hasPromoter ? (promoterLogoUrl || promoterLogo || existingBaseProfile?.promoter_logo) : (existingBaseProfile?.promoter_logo || undefined),
      promoter_cover_image: hasPromoter ? (promoterCoverUrl || promoterCoverImage || existingBaseProfile?.promoter_cover_image) : (existingBaseProfile?.promoter_cover_image || undefined),
      target_region: hasPromoter ? (promoterRegion.trim() || existingBaseProfile?.target_region) : (existingBaseProfile?.target_region || undefined),
      promoter_region: hasPromoter ? (promoterRegion.trim() || existingBaseProfile?.promoter_region) : (existingBaseProfile?.promoter_region || undefined),
      creative_id: hasCreative ? (registeredCreativeId || existingBaseProfile?.creative_id) : (existingBaseProfile?.creative_id || undefined),
      creative_name: hasCreative ? (creativeBusinessName.trim() || creativeHandle.trim() || existingBaseProfile?.creative_name) : (existingBaseProfile?.creative_name || undefined),
      creative_business_name: hasCreative ? (creativeBusinessName.trim() || existingBaseProfile?.creative_business_name) : (existingBaseProfile?.creative_business_name || undefined),
      creative_handle: hasCreative ? (creativeHandle.trim() || existingBaseProfile?.creative_handle) : (existingBaseProfile?.creative_handle || undefined),
      creative_avatar: hasCreative ? (creativeAvatarUrl || creativeAvatar || existingBaseProfile?.creative_avatar) : (existingBaseProfile?.creative_avatar || undefined),
      creative_banner: hasCreative ? (creativeBannerUrl || creativeBanner || existingBaseProfile?.creative_banner) : (existingBaseProfile?.creative_banner || undefined),
    };

    return sanitizeProfilePayload(resPayload);
  };

  const buildBandObject = (logoUrl?: string, bannerUrl?: string, explicitBandId?: string, explicitUserId?: string) => {
    const hasBand = activeUserRoles.includes('BAND');
    if (!hasBand) return undefined;
    const finalLogo = (logoUrl && !logoUrl.startsWith('data:')) ? logoUrl : (bandLogo && !bandLogo.startsWith('data:')) ? bandLogo : undefined;
    const finalBanner = (bannerUrl && !bannerUrl.startsWith('data:')) ? bannerUrl : (bandBanner && !bandBanner.startsWith('data:')) ? bandBanner : undefined;
    const bandIdToUse = explicitBandId || registeredBandId || generateUUID();
    const finalGenre = bandGenre === 'Other' ? (customGenre.trim() || 'Other') : (bandSubGenre !== 'ALL' ? bandSubGenre : bandGenre);
    const finalProfileId = explicitUserId || ((isUpgradeMode && userProfile?.id) ? userProfile.id : (newUserId || generateUUID()));

    const normalizedBandCountry = normalizeCountryCode(bandCountry, 'US');
    const computedHomebase = [bandCity.trim(), bandStateProvince.trim(), normalizedBandCountry].filter(Boolean).join(', ');
    const allGenreTags = Array.from(new Set([finalGenre, ...bandSubGenres].filter(Boolean)));

    return sanitizeBandPayload({
      id: bandIdToUse,
      name: bandName.trim() || 'Default Band',
      band_name: bandName.trim() || 'Default Band',
      logo_url: finalLogo,
      cover_url: finalBanner,
      micro_genres: allGenreTags,
      scene_category: normalizeSceneCategory(primarySceneCategory) || undefined,
      city: bandCity.trim() || undefined,
      state: bandStateProvince.trim() || undefined,
      state_province: bandStateProvince.trim() || undefined,
      country: normalizedBandCountry,
      homebase: computedHomebase || undefined,
      location: computedHomebase || undefined,
      founded_year: bandFoundedYear.trim() || undefined,
      bio: bandBio.trim() || undefined,
      custom_slug: profileSlug.trim() || bandName.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-'),
      booking_email: bandBookingEmail.trim() || undefined,
      booking_phone: bandBookingPhone.trim() || undefined,
      featured_youtube_url: bandYoutubeVideo.trim() || undefined,
      youtube_url: bandYoutubeVideo.trim() || undefined,
      streaming_url: bandAudioHub.trim() || undefined,
      metal_archives_url: bandMetalArchivesUrl.trim() || undefined,
      metal_archives: bandMetalArchivesUrl.trim() || undefined,
      tour_vehicle: touringVehicle || undefined,
      lineup: bandRoster.length > 0 ? JSON.stringify(bandRoster) : undefined,
      headcount: bandHeadcount !== '' ? Number(bandHeadcount) : undefined,
      apparel_sizes: selectedApparelSizes,
      tech_rider_url: bandTechRider.trim() || undefined,
      user_role_in_band: bandMyRole.trim() || undefined,
      record_label: bandRecordLabel.trim() || undefined,
      legal_name: bandLegalName.trim() || undefined,
      tax_id: bandTaxId.trim() || undefined,
      legal_entity_type: bandLegalType.trim() || undefined,
      instagram: bandInstagram.trim() || undefined,
      spotify: bandSpotify.trim() || undefined,
      bandcamp: bandBandcamp.trim() || undefined,
      website: bandWebsite.trim() || undefined,
      is_verified: bandIsVerified ?? true,
      verification_platform: bandVerificationPlatform || 'Official Band Direct Registration',
      creator_id: finalProfileId,
      user_id: finalProfileId
    });
  };

  const buildCreativeObject = (explicitCreativeId?: string, avatarUrlOverride?: string, bannerUrlOverride?: string, explicitUserId?: string) => {
    const hasCreative = activeUserRoles.includes('CREATIVE');
    if (!hasCreative) return undefined;
    const finalProfileId = explicitUserId || ((isUpgradeMode && userProfile?.id) ? userProfile.id : (newUserId || generateUUID()));
    const idToUse = explicitCreativeId || registeredCreativeId || generateUUID();
    const nameToUse = creativeBusinessName.trim() || creativeHandle.trim() || 'Default Creative';
    const handleToUse = creativeHandle.trim() || undefined;
    const bioToUse = creativeBiography.trim() || undefined;
    const gearToUse = creativePrimaryGear.trim() || undefined;
    const rateTypeToUse = creativeBaseRateSetup || undefined;
    const rateValToUse = Number(creativeBaseRateValue) || 0;
    const activeCurrency = readStoredLocalePreferences().currency || 'USD';
    const rateRangeToUse = rateValToUse
      ? `${formatCurrency(rateValToUse, activeCurrency)} (${rateTypeToUse || 'FLAT'})`
      : `${formatCurrency(300, activeCurrency)} per delivery`;
    const resolvedAvatar = avatarUrlOverride || creativeAvatar || undefined;
    const resolvedBanner = bannerUrlOverride || creativeBanner || undefined;

    const normalizedCreativeCountry = normalizeCountryCode(creativeCountry, 'US');
    const locParts = [creativeCity.trim(), creativeState.trim(), normalizedCreativeCountry].filter(Boolean);
    const locString = locParts.join(', ');

    const cleanCreativePayload = {
      id: idToUse,
      creator_id: finalProfileId,
      user_id: finalProfileId,
      business_name: nameToUse,
      creative_name: nameToUse,
      name: nameToUse,
      handle: handleToUse,
      creative_handle: handleToUse,
      bio: bioToUse,
      biography: bioToUse,
      primary_category: creativePrimarySpecialty || 'GRAPHIC_DESIGN',
      primary_skill: creativeCoreSkill || 'MERCH_DESIGN',
      secondary_category: creativeSecondarySpecialty || undefined,
      secondary_skill: creativeSecondaryCoreSkill || undefined,
      skills: [creativeCoreSkill, creativeSecondaryCoreSkill].filter(Boolean),
      selected_skills: [creativeCoreSkill, creativeSecondaryCoreSkill].filter(Boolean),
      primary_gear: gearToUse,
      gear: gearToUse ? [gearToUse] : [],
      gear_tags: gearToUse ? [gearToUse] : [],
      genres: creativeGenres.length > 0 ? creativeGenres : undefined,
      genre_tags: creativeGenres.length > 0 ? creativeGenres : undefined,
      rate_range: rateRangeToUse,
      base_rate_setup: rateTypeToUse,
      base_rate_value: rateValToUse || undefined,
      day_rate: rateValToUse ? String(rateValToUse) : undefined,
      live_update_ticker: creativeBroadcastBulletin.trim() || undefined,
      broadcast_bulletin: creativeBroadcastBulletin.trim() || undefined,
      quick_broadcast: creativeBroadcastBulletin.trim() || undefined,
      city: creativeCity.trim() || undefined,
      state_province: creativeState.trim() || undefined,
      country: normalizedCreativeCountry,
      avatar_url: resolvedAvatar,
      banner_url: resolvedBanner,
      image: resolvedAvatar,
      image_url: resolvedAvatar,
      cover_url: resolvedBanner,
      creative_avatar: resolvedAvatar,
      creative_banner: resolvedBanner,
      instagram: creativeInstagram.trim() || undefined,
      artstation: creativeArtStation.trim() || undefined,
      website: creativeWebsite.trim() || undefined,
      portfolio_link: creativeWebsite.trim() || creativeArtStation.trim() || undefined,
      legal_full_name: creativeLegalFullName.trim() || undefined,
      legal_name: creativeLegalFullName.trim() || undefined,
      legal_entity_type: creativeLegalEntityType || undefined,
      tax_id: creativeTaxId.trim() || undefined,
      payout_method: creativeStripeConnected ? 'stripe' : (creativePaypalConnected ? 'paypal' : (creativeSetupPaymentLater ? 'later' : undefined)),
    };

    return sanitizeCreativePayload(cleanCreativePayload);
  };

  const buildPromoterObject = (explicitPromoterId?: string, logoUrlOverride?: string, bannerUrlOverride?: string, explicitUserId?: string) => {
    const hasPromoter = activeUserRoles.includes('PROMOTER');
    if (!hasPromoter) return undefined;
    const finalProfileId = explicitUserId || ((isUpgradeMode && userProfile?.id) ? userProfile.id : (newUserId || generateUUID()));
    const idToUse = explicitPromoterId || registeredPromoterId || (isUpgradeMode ? userProfile?.promoter_id : undefined) || generateUUID();
    const isOwnerMiguel = isMiguelNameOrProfile({ id: userProfile?.id, email: userProfile?.email || signupEmail, name: userProfile?.name || fullName, full_name: userProfile?.full_name || fullName });
    const pName = promoterAgency.trim() || (isOwnerMiguel ? 'Nexus Live Productions' : (userProfile?.name || fullName ? `${userProfile?.name || fullName} Productions` : 'Promoter Operations'));
    const resolvedLogo = logoUrlOverride || promoterLogo || (userProfile?.promoter_logo) || (userProfile?.promoter_metadata as any)?.logo_url || undefined;
    const resolvedBanner = bannerUrlOverride || promoterCoverImage || (userProfile?.promoter_cover_image) || (userProfile?.promoter_metadata as any)?.cover_url || undefined;

    return {
      id: idToUse,
      user_id: finalProfileId,
      creator_id: finalProfileId,
      owner_id: finalProfileId,
      corporate_name: pName,
      brand_name: pName,
      agency_name: pName,
      promoter_name: pName,
      name: pName,
      promoter_logo: resolvedLogo,
      logo_url: resolvedLogo,
      promoter_cover_image: resolvedBanner,
      cover_url: resolvedBanner,
      banner_url: resolvedBanner,
      title: promoterTitle || 'Lead Talent Buyer & Production Director',
      region: promoterRegion.trim() || undefined,
      target_region: promoterRegion.trim() || undefined,
      phone: promoterPhone.trim() || undefined,
      admin_email: promoterAdminEmail.trim() || undefined,
      booking_email: promoterBookingEmail.trim() || undefined,
      venue_class: promoterVenueClass || undefined,
      capacity: promoterCapacity ? (Number(promoterCapacity) || promoterCapacity) : undefined,
      currency: promoterCurrency || 'USD',
      instagram: promoterInstagram.trim() || undefined,
      twitter: promoterTwitter.trim() || undefined,
      website: promoterWebsite.trim() || undefined,
      genres: promoterGenres || [],
      street_address: promoterStreetAddress.trim() || undefined,
      city: promoterCity.trim() || undefined,
      state: promoterState.trim() || undefined,
      state_province: promoterState.trim() || undefined,
      country: normalizeCountryCode(promoterCountry, 'US'),
      tech_rider: promoterTechRider.trim() || undefined,
      security_map: promoterSecurityMap ? promoterSecurityMap.trim() : undefined,
      defer_tech_specs: promoterDeferTechSpecs,
      home_venue: {
        name: pName,
        address: promoterStreetAddress.trim(),
        city: promoterCity.trim(),
        state_province: promoterState.trim(),
        country: normalizeCountryCode(promoterCountry, 'US'),
        capacity: promoterCapacity ? (Number(promoterCapacity) || promoterCapacity) : undefined,
        gear_provided: promoterTechRider.trim(),
        audio_requirements: promoterTechRider.trim(),
        backline_requirements: promoterSecurityMap ? promoterSecurityMap.trim() : ''
      }
    };
  };

  // Image File Handling
  const handleFileChange = async (file: File | undefined, type: string) => {
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) {
      triggerNotification?.("⚠️ FILE SIZE EXCEEDS LIMIT. KEEP GRAPHICS UNDER 10MB.");
      setError("FILE SIZE TOO LARGE. GRAPHICS LIMIT IS 10MB.");
      return;
    }
    setError("");

    const baseNameWithoutExt = file.name.substring(0, file.name.lastIndexOf('.')) || file.name;
    const cleanBaseName = baseNameWithoutExt.replace(/[^a-zA-Z0-9_-]/g, '_');
    setOriginalFileNames(prev => ({ ...prev, [type]: cleanBaseName }));

    const reader = new FileReader();
    reader.onload = async (event) => {
      const base64Result = event.target?.result as string;
      const optimizedPreview = await compressImageAtModuleLevel(base64Result, 800, 800, 0.75);

      if (type === 'avatar') setProfileAvatar(optimizedPreview);
      else if (type === 'banner') setProfileBanner(optimizedPreview);
      else if (type === 'label_avatar') setLabelAvatar(optimizedPreview);
      else if (type === 'label_banner') setLabelBanner(optimizedPreview);
      else if (type === 'promoter_logo') setPromoterLogo(optimizedPreview);
      else if (type === 'promoter_cover') setPromoterCoverImage(optimizedPreview);
      else if (type === 'creative_avatar') setCreativeAvatar(optimizedPreview);
      else if (type === 'creative_banner') setCreativeBanner(optimizedPreview);
      else if (type === 'band_logo') setBandLogo(optimizedPreview);
      else if (type === 'band_banner') setBandBanner(optimizedPreview);

      triggerNotification?.(`🟢 ${type.toUpperCase()} STAGED FOR REGISTRATION.`);
    };

    reader.readAsDataURL(file);
  };

  const cropImage = (base64Str: string, scale: number, posX: number, posY: number, width: number, height: number): Promise<string> => {
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) return resolve(base64Str);
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';

        const imgRatio = img.width / img.height;
        const containerRatio = width / height;
        let drawWidth = width;
        let drawHeight = height;
        let offsetX = 0;
        let offsetY = 0;
        
        if (imgRatio > containerRatio) {
          drawWidth = height * imgRatio;
          offsetX = (width - drawWidth) / 2;
        } else {
          drawHeight = width / imgRatio;
          offsetY = (height - drawHeight) / 2;
        }
        
        ctx.translate(width / 2, height / 2);
        ctx.scale(scale, scale);
        ctx.translate(-width / 2, -height / 2);
        ctx.translate(posX, posY);
        
        ctx.drawImage(img, offsetX, offsetY, drawWidth, drawHeight);
        resolve(canvas.toDataURL('image/jpeg', 0.92));
      };
      img.onerror = () => resolve(base64Str);
      img.src = base64Str;
    });
  };

  // Main Registration Form Submission (Page 1)
  const handleSignup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fullName.trim()) {
      setError("FULL LEGAL NAME IS REQUIRED.");
      return;
    }
    if (!signupEmail.trim() || !signupEmail.includes('@')) {
      setError("VALID EMAIL ADDRESS IS REQUIRED.");
      return;
    }
    if (!signUpPassword.trim() || signUpPassword.trim().length < 6) {
      setError("PASSWORD IS REQUIRED (MINIMUM 6 CHARACTERS).");
      return;
    }
    if (!signUpUnlockPin.trim() || signUpUnlockPin.trim().length < 6) {
      setError("6-DIGIT QUICK LOGIN PIN IS REQUIRED.");
      return;
    }
    if (!city.trim()) {
      setError("CITY IS REQUIRED.");
      return;
    }
    if (isStateRequiredCountry(country) && !stateProvince.trim()) {
      setError("STATE / PROVINCE IS REQUIRED.");
      return;
    }
    if (!country.trim()) {
      setError("COUNTRY IS REQUIRED.");
      return;
    }
    if (!nexusConsentChecked) {
      setError("PLEASE REVIEW AND AGREE TO THE TERMS OF SERVICE AND PRIVACY POLICY.");
      setViewingTerms(true);
      return;
    }
    if (activeUserRoles.length === 0) {
      setError("NO ROLE SELECTED.");
      return;
    }

    if (!isWorkspaceRegistration && activeUserRoles.includes('FAN') && (!customGenre || customGenre.trim() === '')) {
      setError("YOU MUST CHOOSE AT LEAST 1 PREFERRED GENRE TO CALIBRATE YOUR ALGORITHMIC FEED.");
      return;
    }

    if (activeUserRoles.includes('BAND') && !bandName.trim()) { setError('BAND / ARTIST NAME IS REQUIRED.'); return; }
    if (activeUserRoles.includes('PROMOTER') && !promoterAgency.trim()) { setError('PROMOTER AGENCY / VENUE NAME IS REQUIRED.'); return; }
    if (activeUserRoles.includes('CREATIVE') && !creativeBusinessName.trim() && !creativeHandle.trim()) { setError('CREATIVE BUSINESS NAME OR HANDLE IS REQUIRED.'); return; }
    if (activeUserRoles.includes('LABEL') && !labelCompanyName.trim()) { setError('RECORD LABEL COMPANY NAME IS REQUIRED.'); return; }

    setIsLoading(true);
    setStatusMessage('Constructing workspace schema...');

    try {
      const rootFullName = fullName.trim() || creativeBusinessName.trim() || 'New User';
      const rootEmail = signupEmail.trim() || 'operator@nexus.core';

      const supabase = getSupabase();
      if (supabase && navigator.onLine && !isUpgradeMode) {
        setStatusMessage('Verifying credentials uniqueness...');
        const { data: existingProfile } = await supabase
          .from('profiles')
          .select('id, email, full_name')
          .eq('email', rootEmail)
          .maybeSingle();

        if (existingProfile) {
          setError(`An account with the email ${rootEmail} already exists. Please log in instead or use a different email address.`);
          setIsLoading(false);
          return;
        }
      }

      const hasBand = activeUserRoles.includes('BAND');
      const hasCreative = activeUserRoles.includes('CREATIVE');
      const hasLabel = activeUserRoles.includes('LABEL');
      const hasPromoter = activeUserRoles.includes('PROMOTER');

      const newBandId = hasBand ? (registeredBandId || generateUUID()) : undefined;
      if (newBandId && !registeredBandId) setRegisteredBandId(newBandId);
      const newCreativeId = hasCreative ? (registeredCreativeId || generateUUID()) : undefined;
      if (newCreativeId && !registeredCreativeId) setRegisteredCreativeId(newCreativeId);
      const newLabelId = hasLabel ? (registeredLabelId || generateUUID()) : undefined;
      if (newLabelId && !registeredLabelId) setRegisteredLabelId(newLabelId);
      const newPromoterId = hasPromoter ? (registeredPromoterId || generateUUID()) : undefined;
      if (newPromoterId && !registeredPromoterId) setRegisteredPromoterId(newPromoterId);

      let newProfileId = (isUpgradeMode && userProfile?.id) ? userProfile.id : generateUUID();
      let hasVerifiedAuthUser = Boolean(isUpgradeMode && userProfile?.id);

      if (supabase && !isUpgradeMode) {
        setStatusMessage('Creating platform security credentials...');
        const authPass = signUpPassword.trim().length >= 6 ? signUpPassword.trim() : (signUpUnlockPin.trim() + "000000").slice(0, 6);
        const userConsoleHandle = consoleHandle.trim() || handle.trim() || rootFullName.replace(/\s+/g, '') || 'user';
        const userAccountType = isWorkspaceRegistration ? 'industry_pro' : (accountTypeToggle === 'Industry Pro' ? 'pro' : 'fan');
        const userRole = isWorkspaceRegistration ? 'Industry Pro' : (accountTypeToggle === 'Industry Pro' ? 'Industry Pro' : 'Fan Listener');

        const signupPrivacy = buildProfileIdentityPrivacyPayload({
          legalName: rootFullName,
          displayName: displayName.trim(),
          hideLegalNamePublicly: hideLegalTouched
            ? hideLegalNamePublicly
            : displayName.trim().length > 0,
        });

        const { data: authData, error: authError } = await supabase.auth.signUp({
          email: rootEmail,
          password: authPass,
          options: {
            data: {
              full_name: signupPrivacy.full_name,
              legal_name: signupPrivacy.legal_name,
              name: signupPrivacy.display_name,
              display_name: signupPrivacy.display_name,
              hide_legal_name_publicly: signupPrivacy.hide_legal_name_publicly,
              console_handle: userConsoleHandle,
              handle: userConsoleHandle,
              account_type: userAccountType,
              role: userRole,
              pin: signUpUnlockPin.trim() || '0000',
              phone: phone.replace(/(?!^\+)[^\d]/g, '') || phone.trim() || undefined,
              provider: 'email',
              account_provider: 'email'
            }
          }
        });
        
        if (authError) {
          if (authError.message?.toLowerCase().includes('already registered') || authError.message?.toLowerCase().includes('already exists')) {
            setError(`An account with the email ${rootEmail} is already registered. Please sign in instead.`);
            setIsLoading(false);
            return;
          } else {
            throw authError;
          }
        } else if (authData?.user) {
          newProfileId = authData.user.id;
          hasVerifiedAuthUser = true;
          // Ensure native JWT session token is active and retained
          if (authData.session) {
            console.log('[Supabase Auth] Active auth session established via signUp for:', rootEmail);
          } else {
            try {
              const { data: postSignUpRes } = await supabase.auth.signInWithPassword({
                email: rootEmail,
                password: authPass
              });
              if (postSignUpRes?.session) {
                console.log('[Supabase Auth] Active auth session established via post-signup signInWithPassword for:', rootEmail);
              }
            } catch (loginErr) {
              console.warn('[Supabase Auth] Post-signup login notice:', loginErr);
            }
          }
        }
      }

      const initialProfile = buildProfileObject(
        undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined,
        newBandId,
        newProfileId
      );
      if (!hasBand && !userProfile?.band_id) {
        delete (initialProfile as any).bandname;
        delete (initialProfile as any).bandName;
        delete (initialProfile as any).band_name;
        delete (initialProfile as any).band_id;
      }
      const initialBand = buildBandObject(undefined, undefined, newBandId, newProfileId);
      const initialCreative = buildCreativeObject(newCreativeId, undefined, undefined, newProfileId);
      const initialPromoter = buildPromoterObject(newPromoterId, undefined, undefined, newProfileId);

      saveProfilePrivacyPrefsOffline(initialProfile, {
        legal_name: initialProfile.legal_name || '',
        display_name: initialProfile.display_name || '',
        hide_legal_name_publicly: Boolean(initialProfile.hide_legal_name_publicly),
      });

      if (supabase && newProfileId && hasVerifiedAuthUser) {
        setStatusMessage('Establishing secure database credentials...');
        const profileRes = await executeSanitizedProfileUpsert(supabase, initialProfile);
        if (profileRes?.error) {
          console.error('Failed to create initial profile:', profileRes.error);
          throw new Error(`Profile registration error: ${profileRes.error.message || 'Database error creating profile'}`);
        }

        if (hasBand && initialBand) {
          const bandRes = await executeWithSchemaResilience(async (payload) => supabase.from('bands').upsert(payload), initialBand);
          if (bandRes?.error) {
            console.warn('Band secondary table registration warning (bypassed):', bandRes.error);
          }
        }
        if (hasCreative && initialCreative) {
          const creativeRes = await executeWithSchemaResilience(async (payload) => supabase.from('creatives').upsert(payload), initialCreative);
          if (creativeRes?.error) {
            console.warn('Creative secondary table registration warning (bypassed):', creativeRes.error);
          }
        }
        if (hasPromoter && initialPromoter) {
          const promoterRes = await executeWithSchemaResilience(async (payload) => supabase.from('promoters').upsert(payload), initialPromoter);
          if (promoterRes?.error) {
            console.warn('Promoter secondary table registration warning (bypassed):', promoterRes.error);
          }
        }
      }

      if (supabase && newProfileId) {
        setNewUserId(newProfileId);
        setRegistrationPage(2);
        setIsLoading(false);
        return;
      }

      const newProfile = buildProfileObject(
        undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined,
        newBandId,
        newProfileId
      );
      if (!hasBand && !userProfile?.band_id) {
        delete (newProfile as any).bandname;
        delete (newProfile as any).bandName;
        delete (newProfile as any).band_name;
        delete (newProfile as any).band_id;
      }
      const newBand = buildBandObject(undefined, undefined, newBandId, newProfileId);

      if (hasLabel) {
        setStagedSignupData({ newProfile, newBand, newBandId });
        setShowLabelCheckoutModal(true);
        setIsLoading(false);
        return;
      }
      if (hasPromoter) {
        newProfile.promoter_view_mode = newProfile.promoter_view_mode || 'simple';
        storePatchUserProfile({ promoter_view_mode: newProfile.promoter_view_mode });
        setStagedSignupData({ newProfile, newBand, newBandId });
        setShowPromoterCheckoutModal(true);
        setIsLoading(false);
        return;
      }

      onLogin(newProfile, hasBand ? newBand : undefined, hasBand ? newBandId : undefined);
    } catch (err: any) {
      console.error(err);
      setError(err.message || 'Signup failed');
      setIsLoading(false);
    }
  };

  // Visual Identity Submission (Page 2)
  const handlePage2Submit = async () => {
    setIsLoading(true);
    setStatusMessage('Syncing visual identity...');
    const supabase = getSupabase();
    if (!supabase || !newUserId) {
      setError('System Error: Missing database connection or user context.');
      setIsLoading(false);
      return;
    }

    try {
      let finalAvatarUrl = null;
      let finalBannerUrl = null;

      // 1. Personal Profile Avatar & Banner
  if (profileAvatar?.startsWith('data:')) {
    const scaledPosX = avatarPosX * (800 / 220);
    const scaledPosY = avatarPosY * (800 / 220);
    const croppedAvatar = await cropImage(profileAvatar, avatarScale, scaledPosX, scaledPosY, 800, 800);
    const compressedAvatar = await compressImageAtModuleLevel(croppedAvatar, 800, 800, 0.92);
    finalAvatarUrl = await uploadBase64ToStorage(compressedAvatar, 'avatars', newUserId, originalFileNames['avatar'] || 'profile-avatar');
  } else if (profileAvatar && !profileAvatar.includes('Nexus%20Icon%20Circuits.png')) {
    finalAvatarUrl = profileAvatar;
  } else if (userProfile?.avatar_url && !userProfile.avatar_url.includes('Nexus%20Icon%20Circuits.png')) {
    finalAvatarUrl = userProfile.avatar_url;
  } else {
    finalAvatarUrl = profileAvatar || userProfile?.avatar_url || null; // <-- Changed from undefined to null
  }

  if (profileBanner?.startsWith('data:')) {
    const scaledBannerPosX = bannerPosX * (1920 / 400);
    const scaledBannerPosY = bannerPosY * (864 / 180);
    const croppedBanner = await cropImage(profileBanner, bannerScale, scaledBannerPosX, scaledBannerPosY, 1920, 864);
    const compressedBanner = await compressImageAtModuleLevel(croppedBanner, 1920, 1080, 0.92);
    finalBannerUrl = await uploadBase64ToStorage(compressedBanner, 'bannersv2', newUserId, originalFileNames['banner'] || 'profile-banner');
  } else if (profileBanner && !profileBanner.includes('Nexus%20Icon%20Circuits.png')) {
    finalBannerUrl = profileBanner;
  } else if (userProfile?.banner_url && !userProfile.banner_url.includes('Nexus%20Icon%20Circuits.png')) {
    finalBannerUrl = userProfile.banner_url;
  } else {
    finalBannerUrl = profileBanner || userProfile?.banner_url || userProfile?.cover_url || null; // <-- Changed from undefined to null
  }

      // Update personal profile ONLY if new personal avatar or banner images were explicitly uploaded on Page 2
      const personalProfileUpdates: any = {};
      if (finalAvatarUrl) personalProfileUpdates.avatar_url = finalAvatarUrl;
      if (finalBannerUrl) {
        personalProfileUpdates.banner_url = finalBannerUrl;
        personalProfileUpdates.cover_url = finalBannerUrl;
      }
      if (Object.keys(personalProfileUpdates).length > 0) {
        await supabase.from('profiles').update(personalProfileUpdates).eq('id', newUserId);
      }

      // 2. Band Workspace Visuals
      const hasBand = activeUserRoles.includes('BAND');
      const activeBandId = registeredBandId || (hasBand ? generateUUID() : undefined);
      let processedBandLogo = bandLogo;
      let processedBandBanner = bandBanner;

      if (hasBand) {
        if (bandLogo?.startsWith('data:')) {
          const scaledPosX = bandLogoPosX * (800 / 220);
          const scaledPosY = bandLogoPosY * (800 / 220);
          const croppedLogo = await cropImage(bandLogo, bandLogoScale, scaledPosX, scaledPosY, 800, 800);
          const compressedLogo = await compressImageAtModuleLevel(croppedLogo, 800, 800, 0.92);
          const uploadRes = await uploadBase64ToStorage(compressedLogo, 'community-bands', activeBandId || newUserId, originalFileNames['band_logo'] || 'band-logo');
          if (uploadRes && typeof uploadRes === 'string' && !uploadRes.startsWith('data:')) {
            processedBandLogo = uploadRes;
          } else {
            processedBandLogo = '';
          }
        }

        if (bandBanner?.startsWith('data:')) {
          const scaledBannerPosX = bandBannerPosX * (1920 / 400);
          const scaledBannerPosY = bandBannerPosY * (864 / 180);
          const croppedBanner = await cropImage(bandBanner, bandBannerScale, scaledBannerPosX, scaledBannerPosY, 1920, 864);
          const compressedBanner = await compressImageAtModuleLevel(croppedBanner, 1920, 1080, 0.92);
          const uploadRes = await uploadBase64ToStorage(compressedBanner, 'community-bands', activeBandId || newUserId, originalFileNames['band_banner'] || 'band-banner');
          if (uploadRes && typeof uploadRes === 'string' && !uploadRes.startsWith('data:')) {
            processedBandBanner = uploadRes;
          } else {
            processedBandBanner = '';
          }
        }

        const finalBandObj = buildBandObject(processedBandLogo, processedBandBanner, activeBandId);
        if (finalBandObj) {
          await executeWithSchemaResilience(async (payload) => supabase.from('bands').upsert(payload), finalBandObj);
        }
      }

      // 3. Creative Workspace Visuals
      const hasCreative = activeUserRoles.includes('CREATIVE');
      const activeCreativeId = registeredCreativeId || (hasCreative ? generateUUID() : undefined);
      let processedCreativeAvatar = creativeAvatar;
      let processedCreativeBanner = creativeBanner;

      if (hasCreative) {
        if (creativeAvatar?.startsWith('data:')) {
          const scaledPosX = creativeAvatarPosX * (800 / 220);
          const scaledPosY = creativeAvatarPosY * (800 / 220);
          const croppedAvatar = await cropImage(creativeAvatar, creativeAvatarScale, scaledPosX, scaledPosY, 800, 800);
          const compressedAvatar = await compressImageAtModuleLevel(croppedAvatar, 800, 800, 0.92);
          const uploadRes = await uploadBase64ToStorage(compressedAvatar, 'avatars', activeCreativeId || newUserId || 'creative', originalFileNames['creative_avatar'] || 'creative-avatar');
          if (uploadRes && typeof uploadRes === 'string' && !uploadRes.startsWith('data:')) {
            processedCreativeAvatar = uploadRes;
          } else {
            processedCreativeAvatar = '';
          }
        }

        if (creativeBanner?.startsWith('data:')) {
          const scaledBannerPosX = creativeBannerPosX * (1920 / 400);
          const scaledBannerPosY = creativeBannerPosY * (864 / 180);
          const croppedBanner = await cropImage(creativeBanner, creativeBannerScale, scaledBannerPosX, scaledBannerPosY, 1920, 864);
          const compressedBanner = await compressImageAtModuleLevel(croppedBanner, 1920, 1080, 0.92);
          const uploadRes = await uploadBase64ToStorage(compressedBanner, 'bannersv2', activeCreativeId || newUserId || 'creative', originalFileNames['creative_banner'] || 'creative-banner');
          if (uploadRes && typeof uploadRes === 'string' && !uploadRes.startsWith('data:')) {
            processedCreativeBanner = uploadRes;
          } else {
            processedCreativeBanner = '';
          }
        }

        const finalCreativeObj = buildCreativeObject(activeCreativeId, processedCreativeAvatar, processedCreativeBanner, newUserId);
        if (finalCreativeObj) {
          const creativeRes = await executeWithSchemaResilience(async (payload) => supabase.from('creatives').upsert(payload), finalCreativeObj);
          if (creativeRes?.error) {
            console.warn('Creative secondary table visuals update warning (bypassed):', creativeRes.error);
          }
        }
      }

      // 4. Record Label Workspace Visuals
      const hasLabel = activeUserRoles.includes('LABEL');
      let processedLabelAvatar = labelAvatar;
      let processedLabelBanner = labelBanner;

      if (hasLabel) {
        if (labelAvatar?.startsWith('data:')) {
          const scaledPosX = labelAvatarPosX * (800 / 220);
          const scaledPosY = labelAvatarPosY * (800 / 220);
          const croppedAvatar = await cropImage(labelAvatar, labelAvatarScale, scaledPosX, scaledPosY, 800, 800);
          const compressedAvatar = await compressImageAtModuleLevel(croppedAvatar, 800, 800, 0.92);
          processedLabelAvatar = await uploadBase64ToStorage(compressedAvatar, 'community-bands', newUserId, originalFileNames['label_avatar'] || 'label-avatar');
        }

        if (labelBanner?.startsWith('data:')) {
          const scaledBannerPosX = labelBannerPosX * (1920 / 400);
          const scaledBannerPosY = labelBannerPosY * (864 / 180);
          const croppedBanner = await cropImage(labelBanner, labelBannerScale, scaledBannerPosX, scaledBannerPosY, 1920, 864);
          const compressedBanner = await compressImageAtModuleLevel(croppedBanner, 1920, 1080, 0.92);
          processedLabelBanner = await uploadBase64ToStorage(compressedBanner, 'community-bands', newUserId, originalFileNames['label_banner'] || 'label-banner');
        }
      }

      // 5. Promoter Workspace Visuals
      const hasPromoter = activeUserRoles.includes('PROMOTER');
      let processedPromoterLogo = promoterLogo;
      let processedPromoterCover = promoterCoverImage;

      if (hasPromoter) {
        if (promoterLogo?.startsWith('data:')) {
          const scaledPosX = promoterLogoPosX * (800 / 220);
          const scaledPosY = promoterLogoPosY * (800 / 220);
          const croppedLogo = await cropImage(promoterLogo, promoterLogoScale, scaledPosX, scaledPosY, 800, 800);
          const compressedLogo = await compressImageAtModuleLevel(croppedLogo, 800, 800, 0.92);
          processedPromoterLogo = await uploadBase64ToStorage(compressedLogo, 'community-bands', newUserId, originalFileNames['promoter_logo'] || 'promoter-logo');
        }

        if (promoterCoverImage?.startsWith('data:')) {
          const scaledBannerPosX = promoterCoverPosX * (1920 / 400);
          const scaledBannerPosY = promoterCoverPosY * (864 / 180);
          const croppedBanner = await cropImage(promoterCoverImage, promoterCoverScale, scaledBannerPosX, scaledBannerPosY, 1920, 864);
          const compressedBanner = await compressImageAtModuleLevel(croppedBanner, 1920, 1080, 0.92);
          processedPromoterCover = await uploadBase64ToStorage(compressedBanner, 'community-bands', newUserId, originalFileNames['promoter_cover'] || 'promoter-cover');
        }
      }

      const { data: updatedProfile } = await runProjectedQuery(
        (cols) =>
          supabase
            .from('profiles')
            .select(cols)
            .eq('id', newUserId)
            .maybeSingle(),
        PROFILE_CARD_COLUMNS
      );

      // Only use entity visual as personal avatar if no personal avatar exists at all and a personal visual was not set
      if (!finalAvatarUrl) {
        finalAvatarUrl = userProfile?.avatar_url || updatedProfile?.avatar_url || (processedBandLogo ? undefined : undefined);
      }

      if (!finalBannerUrl) {
        finalBannerUrl = userProfile?.banner_url || userProfile?.cover_url || updatedProfile?.banner_url || undefined;
      }

      const freshProfileObj = buildProfileObject(
        finalAvatarUrl || undefined,
        finalBannerUrl || undefined,
        processedLabelAvatar,
        processedLabelBanner,
        processedPromoterLogo,
        processedPromoterCover,
        processedCreativeAvatar,
        processedCreativeBanner,
        processedBandLogo,
        processedBandBanner,
        activeBandId,
        newUserId
      );
      
      const profileToUse: any = {
        ...(updatedProfile || {}),
        ...freshProfileObj,
        account_type: isWorkspaceRegistration ? 'industry_pro' : (accountTypeToggle === 'Industry Pro' ? 'industry_pro' : 'fan')
      };

      // Personal avatar must NEVER be overwritten by promoter logo
      const uploadedFinalAvatar = finalAvatarUrl || null;
      const existingFinalAvatar = (
        freshProfileObj.avatar_url ||
        updatedProfile?.avatar_url ||
        updatedProfile?.avatar ||
        userProfile?.avatar_url ||
        null
      );

      const resolvedFinalAvatar = uploadedFinalAvatar || existingFinalAvatar || null;

      const uploadedFinalCover = finalBannerUrl || null;
      const existingFinalCover = (
        freshProfileObj.cover_url ||
        freshProfileObj.banner_url ||
        updatedProfile?.cover_url ||
        updatedProfile?.banner_url ||
        userProfile?.banner_url ||
        userProfile?.cover_url ||
        null
      );

      const resolvedFinalCover = uploadedFinalCover || existingFinalCover || null;

      if (resolvedFinalAvatar) {
        profileToUse.avatar_url = resolvedFinalAvatar;
        profileToUse.avatar = resolvedFinalAvatar;
        profileToUse.profile_image = resolvedFinalAvatar;
      }

      if (resolvedFinalCover) {
        profileToUse.banner_url = resolvedFinalCover;
        profileToUse.cover_url = resolvedFinalCover;
        profileToUse.cover_image = resolvedFinalCover;
        profileToUse.banner = resolvedFinalCover;
      }

      if (hasCreative) {
        profileToUse.creative_id = activeCreativeId || registeredCreativeId || newUserId;
        profileToUse.creative_name = creativeBusinessName.trim() || creativeHandle.trim() || profileToUse.creative_name;
        profileToUse.creative_business_name = creativeBusinessName.trim() || profileToUse.creative_business_name;
        profileToUse.creative_handle = creativeHandle.trim() || profileToUse.creative_handle;
        profileToUse.creative_avatar = processedCreativeAvatar || profileToUse.creative_avatar;
        profileToUse.creative_banner = processedCreativeBanner || profileToUse.creative_banner;
        profileToUse.creative_metadata = {
          ...(profileToUse.creative_metadata || {}),
          id: profileToUse.creative_id,
          business_name: creativeBusinessName.trim() || profileToUse.creative_name,
          creative_name: creativeBusinessName.trim() || profileToUse.creative_name,
          handle: creativeHandle.trim() || profileToUse.creative_handle,
          creative_avatar: processedCreativeAvatar || profileToUse.creative_avatar,
          creative_banner: processedCreativeBanner || profileToUse.creative_banner,
          avatar_url: processedCreativeAvatar || profileToUse.creative_avatar,
          banner_url: processedCreativeBanner || profileToUse.creative_banner,
          image: processedCreativeAvatar || profileToUse.creative_avatar,
          specialty: creativePrimarySpecialty || 'visual',
          skills: [creativeCoreSkill, creativeSecondaryCoreSkill].filter(Boolean),
          bio: creativeBiography.trim() || undefined,
          gear: creativePrimaryGear.trim() || undefined,
          rate_range: creativeBaseRateValue ? `${creativeBaseRateValue} (${creativeBaseRateSetup || 'FLAT'})` : undefined
        };
      }

      if (hasPromoter) {
        const activePromoterId = registeredPromoterId || profileToUse.promoter_id || newUserId;
        profileToUse.promoter_id = activePromoterId;
        profileToUse.promoter_view_mode = profileToUse.promoter_view_mode || 'simple';
        storePatchUserProfile({ promoter_view_mode: profileToUse.promoter_view_mode });
        const isOwnerMiguel = isMiguelNameOrProfile({ id: profileToUse.id || userProfile?.id, email: profileToUse.email || userProfile?.email, name: profileToUse.name || userProfile?.name, full_name: profileToUse.full_name || userProfile?.full_name });
        const pName = promoterAgency.trim() || profileToUse.promoter_agency || profileToUse.promoter_brand || profileToUse.promoter_name || (isOwnerMiguel ? 'Nexus Live Productions' : (profileToUse.name ? `${profileToUse.name} Productions` : 'Promoter Operations'));
        profileToUse.promoter_agency = pName;
        profileToUse.promoter_brand = pName;
        profileToUse.promoter_name = pName;
        profileToUse.agency_name = pName;
        if (processedPromoterLogo) profileToUse.promoter_logo = processedPromoterLogo;
        if (processedPromoterCover) profileToUse.promoter_cover_image = processedPromoterCover;
        profileToUse.target_region = promoterRegion.trim() || profileToUse.target_region || '';
        profileToUse.promoter_region = promoterRegion.trim() || profileToUse.promoter_region || '';
        profileToUse.promoter_metadata = {
          ...(userProfile?.promoter_metadata || {}),
          ...(profileToUse.promoter_metadata || {}),
          brand_name: pName,
          agency_name: pName,
          company_name: pName,
          promoter_name: pName,
          title: promoterTitle || profileToUse.promoter_metadata?.title || 'Lead Talent Buyer & Production Director',
          region: promoterRegion.trim() || profileToUse.promoter_metadata?.region || '',
          target_region: promoterRegion.trim() || profileToUse.promoter_metadata?.target_region || '',
          phone: promoterPhone.trim() || profileToUse.promoter_metadata?.phone,
          admin_email: promoterAdminEmail.trim() || profileToUse.promoter_metadata?.admin_email,
          booking_email: promoterBookingEmail.trim() || profileToUse.promoter_metadata?.booking_email,
          logo_url: processedPromoterLogo || profileToUse.promoter_logo || profileToUse.promoter_metadata?.logo_url,
          cover_url: processedPromoterCover || profileToUse.promoter_cover_image || profileToUse.promoter_metadata?.cover_url,
          banner_url: processedPromoterCover || profileToUse.promoter_cover_image || profileToUse.promoter_metadata?.banner_url,
          home_venue: {
            ...(userProfile?.promoter_metadata?.home_venue || {}),
            ...(profileToUse.promoter_metadata?.home_venue || {}),
            name: pName,
            address: promoterStreetAddress.trim() || profileToUse.promoter_metadata?.home_venue?.address || '',
            city: promoterCity.trim() || profileToUse.promoter_metadata?.home_venue?.city || '',
            state_province: promoterState.trim() || profileToUse.promoter_metadata?.home_venue?.state_province || '',
            country: normalizeCountryCode(promoterCountry || profileToUse.promoter_metadata?.home_venue?.country, 'US'),
            capacity: promoterCapacity ? (Number(promoterCapacity) || promoterCapacity) : profileToUse.promoter_metadata?.home_venue?.capacity,
            gear_provided: promoterTechRider.trim() || profileToUse.promoter_metadata?.home_venue?.gear_provided || '',
            audio_requirements: promoterTechRider.trim() || profileToUse.promoter_metadata?.home_venue?.audio_requirements || '',
            backline_requirements: promoterSecurityMap ? promoterSecurityMap.trim() : (profileToUse.promoter_metadata?.home_venue?.backline_requirements || '')
          }
        };
      }

      const activeBandIdToKeep = (hasBand && activeBandId) ? activeBandId : (updatedProfile?.band_id || userProfile?.band_id || freshProfileObj.band_id);
      const activeBandNameToKeep = (hasBand && bandName.trim()) ? bandName.trim() : (updatedProfile?.band_name || updatedProfile?.bandName || userProfile?.band_name || userProfile?.bandName || freshProfileObj.band_name || freshProfileObj.bandName);

      if (activeBandIdToKeep) {
        profileToUse.band_id = activeBandIdToKeep;
        if (activeBandNameToKeep) {
          profileToUse.band_name = activeBandNameToKeep;
          profileToUse.bandName = activeBandNameToKeep;
        }
      }

      // Preserve band metadata & visuals so promoter onboarding never overwrites them
      profileToUse.band_metadata = (hasBand && freshProfileObj.band_metadata) ? freshProfileObj.band_metadata : (userProfile?.band_metadata || updatedProfile?.band_metadata || freshProfileObj.band_metadata);
      profileToUse.band_logo = (hasBand && processedBandLogo) ? processedBandLogo : (userProfile?.band_logo || updatedProfile?.band_logo || (userProfile?.band_metadata as any)?.logo_url);
      profileToUse.band_banner = (hasBand && processedBandBanner) ? processedBandBanner : (userProfile?.band_banner || updatedProfile?.band_banner || (userProfile?.band_metadata as any)?.banner_url);

      const isProAccount = profileToUse.account_type === 'industry_pro' || profileToUse.account_type === 'industry pro' || profileToUse.account_type === 'pro' || isWorkspaceRegistration || accountTypeToggle === 'Industry Pro';

      profileToUse.registered_workspaces = normalizeRegisteredWorkspaces(
        isProAccount
          ? (updatedProfile?.registered_workspaces || userProfile?.registered_workspaces || []).filter((w: any) => {
              const str = typeof w === 'string' ? w.toLowerCase().trim() : (w?.type || '').toLowerCase().trim();
              return str !== 'fan' && str !== 'fan_only';
            })
          : (updatedProfile?.registered_workspaces || userProfile?.registered_workspaces || []),
        isProAccount
          ? [
              'industry_pro',
              ...(hasBand || profileToUse.band_id ? ['band'] : []),
              ...(hasCreative || profileToUse.creative_id ? ['creative'] : []),
              ...(hasPromoter || profileToUse.promoter_id ? ['promoter'] : []),
              ...(hasLabel || profileToUse.label_id ? ['label'] : [])
            ]
          : ['fan']
      );

      profileToUse.allowed_workspaces = isProAccount
        ? ['industry_pro', 'band', 'promoter', 'creative', 'label']
        : ['fan'];

      console.log('Final Payload Sent to DB:', JSON.stringify(profileToUse, null, 2));
      if (supabase && newUserId) {
        await executeSanitizedProfileUpsert(supabase, profileToUse);
        if (hasPromoter) {
          const finalPromoterObj = buildPromoterObject(profileToUse.promoter_id, processedPromoterLogo, processedPromoterCover, newUserId);
          if (finalPromoterObj) {
            const promoterRes = await executeWithSchemaResilience(async (payload) => supabase.from('promoters').upsert(payload), finalPromoterObj);
            if (promoterRes?.error) {
              console.warn('Promoter secondary table visuals update warning (bypassed):', promoterRes.error);
            }
          }
        }
        if (hasLabel && (labelCompanyName.trim() || labelUrlSlug.trim())) {
          try {
            const labelRes = await registerOrUpdateLabelEntity(profileToUse, {
              companyName: labelCompanyName.trim() || labelUrlSlug.trim(),
              urlSlug: labelUrlSlug.trim() || undefined,
              headquarters: labelHeadquarters.trim() || undefined,
              foundedYear: labelFoundedYear.trim() || undefined,
              legalEntityType: labelLegalEntityType,
              taxId: labelTaxRegistrationNumber.trim() || undefined,
              distroModel: labelMasterDistroModel,
              defaultContractSplit: labelDefaultContractSplit,
              genres: labelGenres,
              avatarUrl: processedLabelAvatar || undefined,
              bannerUrl: processedLabelBanner || undefined,
            });
            if (labelRes?.updatedProfile) {
              profileToUse.label_id = labelRes.labelId;
              profileToUse.label_company_name = labelRes.updatedProfile.label_company_name;
              profileToUse.label_url_slug = labelRes.updatedProfile.label_url_slug;
              profileToUse.label_metadata = labelRes.updatedProfile.label_metadata;
              profileToUse.registered_workspaces = labelRes.updatedProfile.registered_workspaces;
            }
          } catch (labelErr) {
            console.warn('Label secondary table registration warning (bypassed):', labelErr);
          }
        }
      }

      const finalBandObj = hasBand ? buildBandObject(processedBandLogo, processedBandBanner, activeBandId, newUserId) : undefined;
      onLogin(profileToUse, finalBandObj, activeBandIdToKeep);
    } catch (ex: any) {
      console.error('Page 2 Upload Error:', ex);
      setError(ex.message || 'Failed to upload visuals.');
    } finally {
      setIsLoading(false);
    }
  };

  // Checkout Handlers
  const handleCompleteLabelCheckout = async () => {
    if (!stagedSignupData) return;
    setCheckoutLoading(true);
    setCheckoutError('');
    try {
      if (!checkoutCardName.trim()) { setCheckoutError('CARDHOLDER NAME IS REQUIRED.'); setCheckoutLoading(false); return; }
      if (!checkoutCardNumber.trim() || checkoutCardNumber.replace(/\s/g, '').length < 16) { setCheckoutError('INVALID CARD NUMBER.'); setCheckoutLoading(false); return; }
      const supabase = getSupabase();
      if (supabase) {
        await executeSanitizedProfileUpsert(supabase, stagedSignupData.newProfile);
      }
      setShowLabelCheckoutModal(false);
      onLogin(stagedSignupData.newProfile, stagedSignupData.newBand, stagedSignupData.newBandId);
    } catch (err: any) {
      setCheckoutError(err.message || 'Payment processing failed.');
    } finally {
      setCheckoutLoading(false);
    }
  };

  const handleDeferLabelPayment = async () => {
    if (!stagedSignupData) return;
    const supabase = getSupabase();
    if (supabase) {
      await executeSanitizedProfileUpsert(supabase, stagedSignupData.newProfile);
    }
    setShowLabelCheckoutModal(false);
    onLogin(stagedSignupData.newProfile, stagedSignupData.newBand, stagedSignupData.newBandId);
  };

  const handleCompletePromoterCheckout = async () => {
    if (!stagedSignupData) return;
    setCheckoutLoading(true);
    setCheckoutError('');
    try {
      if (!checkoutCardName.trim()) { setCheckoutError('CARDHOLDER NAME IS REQUIRED.'); setCheckoutLoading(false); return; }
      if (!checkoutCardNumber.trim() || checkoutCardNumber.replace(/\s/g, '').length < 16) { setCheckoutError('INVALID CARD NUMBER.'); setCheckoutLoading(false); return; }
      const supabase = getSupabase();
      if (supabase) {
        await executeSanitizedProfileUpsert(supabase, stagedSignupData.newProfile);
        const finalPromoterObj = buildPromoterObject(stagedSignupData.newProfile.promoter_id, undefined, undefined, stagedSignupData.newProfile.id);
        if (finalPromoterObj) {
          await executeWithSchemaResilience(async (payload) => supabase.from('promoters').upsert(payload), finalPromoterObj);
        }
      }
      setShowPromoterCheckoutModal(false);
      onLogin(stagedSignupData.newProfile, stagedSignupData.newBand, stagedSignupData.newBandId);
    } catch (err: any) {
      setCheckoutError(err.message || 'Payment processing failed.');
    } finally {
      setCheckoutLoading(false);
    }
  };

  const handleDeferPromoterPayment = async () => {
    if (!stagedSignupData) return;
    const supabase = getSupabase();
    if (supabase) {
      await executeSanitizedProfileUpsert(supabase, stagedSignupData.newProfile);
      const finalPromoterObj = buildPromoterObject(stagedSignupData.newProfile.promoter_id, undefined, undefined, stagedSignupData.newProfile.id);
      if (finalPromoterObj) {
        await executeWithSchemaResilience(async (payload) => supabase.from('promoters').upsert(payload), finalPromoterObj);
      }
    }
    setShowPromoterCheckoutModal(false);
    onLogin(stagedSignupData.newProfile, stagedSignupData.newBand, stagedSignupData.newBandId);
  };

  // Dynamic 6-workspace accent for Obsidian 2.0 shell (never hardcoded pink fallback)
  const activeAuthAccent = useMemo(() => {
    if (activeTab === 'signup') {
      const focusRole = activeAccordionSection || activeUserRoles.find((r) => ['BAND', 'PROMOTER', 'LABEL', 'CREATIVE'].includes(r));
      if (focusRole === 'BAND') return resolveSettingsAccent('band');
      if (focusRole === 'PROMOTER') return resolveSettingsAccent('promoter');
      if (focusRole === 'LABEL') return resolveSettingsAccent('label');
      if (focusRole === 'CREATIVE') return resolveSettingsAccent('creative');
      return resolveSettingsAccent(
        accountTypeToggle === 'Industry Pro' ? 'industry_pro' : 'fan_only'
      );
    }
    return resolveSettingsAccent(storeActiveWorkspace || 'industry_pro');
  }, [activeTab, activeAccordionSection, activeUserRoles, accountTypeToggle, storeActiveWorkspace]);

  const bandAccent = resolveSettingsAccent('band');
  const creativeAccent = resolveSettingsAccent('creative');
  const promoterAccent = resolveSettingsAccent('promoter');
  const labelAccent = resolveSettingsAccent('label');
  const fanAccent = resolveSettingsAccent('fan_only');
  const industryAccent = resolveSettingsAccent('industry_pro');

  // Sign-up Tab Render
  if (activeTab === 'signup') {
    return (
      <div className="w-full min-h-screen bg-[#050608] text-zinc-100 font-sans p-0 select-none overflow-y-auto relative">
        <div
          className="fixed inset-0 pointer-events-none opacity-30 transition-all duration-500"
          style={{
            background: `radial-gradient(circle at 18% 15%, ${activeAuthAccent.hex}24 0%, transparent 45%), radial-gradient(circle at 82% 82%, ${activeAuthAccent.secondaryHex}1f 0%, transparent 45%)`,
          }}
        />
        <div className="w-full min-h-screen p-3 sm:p-6 md:p-8 relative z-10">
          <div className="w-full max-w-xl mx-auto mt-2 sm:mt-4 bg-[#090a0f]/95 border border-white/[0.08] rounded-2xl overflow-hidden shadow-[0_32px_90px_rgba(0,0,0,0.85)] backdrop-blur-xl">
            {/* Dynamic Workspace Accent Top Hairline */}
            <div
              className="h-[2px] w-full transition-all duration-300"
              style={{
                background: `linear-gradient(90deg, transparent, ${activeAuthAccent.hex}, transparent)`,
              }}
            />
            <div className="p-5 sm:p-8">
            <div className="flex items-center justify-between gap-2 mb-5">
              {onBackToSplash ? (
                <button
                  type="button"
                  onClick={onBackToSplash}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.08] text-xs font-medium text-zinc-300 hover:text-white transition-colors cursor-pointer"
                >
                  <span>← Back to Overview</span>
                </button>
              ) : (
                <div />
              )}
              <span
                className="text-[11px] font-mono font-semibold px-2.5 py-1 rounded-lg border"
                style={{
                  color: activeAuthAccent.hex,
                  backgroundColor: `${activeAuthAccent.hex}14`,
                  borderColor: `${activeAuthAccent.hex}40`,
                }}
              >
                Step {registrationPage} of 2 · {registrationPage === 1 ? 'Account & Role' : 'Visual Identity'}
              </span>
            </div>

            {!isWorkspaceRegistration && (
              <div className="grid grid-cols-2 gap-1.5 bg-[#050608] p-1.5 rounded-xl border border-white/[0.07] mb-6">
                <button
                  type="button"
                  onClick={() => selectTab('unlock')}
                  className="py-2.5 px-3 rounded-lg text-xs font-bold tracking-wide transition-all flex items-center justify-center gap-2 text-zinc-400 hover:text-white hover:bg-white/[0.04] cursor-pointer"
                >
                  <Lock className="w-3.5 h-3.5 text-zinc-400" />
                  <span>Sign In</span>
                </button>
                <button
                  type="button"
                  className="py-2.5 px-3 rounded-lg text-xs font-bold tracking-wide transition-all flex items-center justify-center gap-2 bg-[#141720] border text-white shadow-md cursor-pointer"
                  style={{ borderColor: `${activeAuthAccent.hex}66` }}
                >
                  <span>Create Account</span>
                </button>
              </div>
            )}

            <form onSubmit={handleSignup} className="w-full flex flex-col items-stretch space-y-5" autoComplete="off" noValidate>
              {registrationPage === 1 ? (
                <>
                  {isWorkspaceRegistration ? (
                    <div
                      className="bg-[#0d1017] p-4 rounded-2xl border mb-4 shadow-lg text-left relative overflow-hidden"
                      style={{ borderColor: `${activeAuthAccent.hex}44` }}
                    >
                      <div
                        className="absolute top-0 left-0 right-0 h-[2px]"
                        style={{
                          background: `linear-gradient(90deg, transparent, ${activeAuthAccent.hex}, transparent)`,
                        }}
                      />
                      <div className="flex items-center justify-between gap-2 mb-2">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div
                            className="w-9 h-9 rounded-xl border flex items-center justify-center shrink-0"
                            style={{
                              backgroundColor: `${activeAuthAccent.hex}18`,
                              borderColor: `${activeAuthAccent.hex}44`,
                            }}
                          >
                            <Building2 className="w-4 h-4" style={{ color: activeAuthAccent.hex }} />
                          </div>
                          <div className="min-w-0">
                            <h2 className="text-xs font-black uppercase tracking-wider text-white truncate">
                              Workspace Registration Hub
                            </h2>
                            <p className="text-[10px] font-mono text-zinc-400 uppercase tracking-wide">
                              {activeAuthAccent.label} Setup
                            </p>
                          </div>
                        </div>
                        <span
                          className="text-[9px] font-mono px-2 py-0.5 rounded-md border uppercase font-bold tracking-wider shrink-0"
                          style={{
                            color: activeAuthAccent.hex,
                            backgroundColor: `${activeAuthAccent.hex}16`,
                            borderColor: `${activeAuthAccent.hex}44`,
                          }}
                        >
                          Isolated Workspace
                        </span>
                      </div>

                      <div className="mt-2.5 pt-2.5 border-t border-white/[0.06] flex items-center justify-between text-[10px] font-mono gap-2">
                        <span className="text-zinc-400">OPERATOR PERSONA</span>
                        <span className="text-zinc-100 font-semibold bg-white/[0.04] px-2 py-0.5 rounded-md border border-white/[0.08] truncate">
                          {userProfile?.full_name || userProfile?.name || userProfile?.email || signupEmail || 'Active Persona'}
                        </span>
                      </div>
                    </div>
                  ) : null}

                  {/* BAND ACCORDION (#39ff14) */}
                  {activeUserRoles.includes('BAND') && (
                    <div
                      className="border rounded-2xl overflow-hidden mb-4 transition-all bg-[#0d1017]"
                      style={{ borderColor: `${bandAccent.hex}44` }}
                    >
                      <div
                        className="p-4 border-b border-white/[0.06] flex justify-between items-center cursor-pointer hover:bg-white/[0.03] transition-colors"
                        onClick={() => setActiveAccordionSection(activeAccordionSection === 'BAND' ? '' : 'BAND')}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div
                            className="w-9 h-9 rounded-xl border flex items-center justify-center shrink-0"
                            style={{ backgroundColor: `${bandAccent.hex}16`, borderColor: `${bandAccent.hex}44` }}
                          >
                            <Guitar className="w-4 h-4" style={{ color: bandAccent.hex }} />
                          </div>
                          <div className="min-w-0">
                            <h3 className="text-xs font-black tracking-wider uppercase text-white truncate">
                              Band &amp; Solo Artist Portal
                            </h3>
                            <div className="text-[9px] font-mono tracking-wider" style={{ color: bandAccent.hex }}>
                              {activeAccordionSection === 'BAND' ? 'CONFIG OPEN' : 'CLICK TO CONFIGURE'}
                            </div>
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span
                            className={`text-[9px] font-mono font-bold uppercase bg-[#090a0f] px-2 py-0.5 border rounded-md ${
                              isSectionStaged('BAND') ? bandAccent.badgeClass : 'border-white/[0.08] text-zinc-500'
                            }`}
                          >
                            {isSectionStaged('BAND') ? 'STAGED' : 'UNSTAGED'}
                          </span>
                          {activeAccordionSection === 'BAND' ? (
                            <ChevronUp className="w-4 h-4 text-zinc-400" />
                          ) : (
                            <ChevronDown className="w-4 h-4 text-zinc-400" />
                          )}
                        </div>
                      </div>
                      
                      {activeAccordionSection === 'BAND' && (
                        <BandRegistrationSection
                          bandSectionAOpen={bandSectionAOpen}
                          setBandSectionAOpen={setBandSectionAOpen}
                          bandSectionBOpen={bandSectionBOpen}
                          setBandSectionBOpen={setBandSectionBOpen}
                          bandSectionCOpen={bandSectionCOpen}
                          setBandSectionCOpen={setBandSectionCOpen}
                          bandName={bandName}
                          setBandName={setBandName}
                          bandCity={bandCity}
                          setBandCity={setBandCity}
                          bandCountry={bandCountry}
                          setBandCountry={setBandCountry}
                          bandStateProvince={bandStateProvince}
                          setBandStateProvince={setBandStateProvince}
                          bandGenre={bandGenre}
                          setBandGenre={setBandGenre}
                          bandTags={bandSubGenres}
                          setBandTags={setBandSubGenres}
                          bandRoster={bandRoster}
                          setBandRoster={setBandRoster}
                          bandBiography={bandBio}
                          setBandBiography={setBandBio}
                          bandCustomUrl={profileSlug}
                          setBandCustomUrl={setProfileSlug}
                          bandSocialOpen={bandSocialOpen}
                          setBandSocialOpen={setBandSocialOpen}
                          bandInstagram={bandInstagram}
                          setBandInstagram={setBandInstagram}
                          bandSpotify={bandSpotify}
                          setBandSpotify={setBandSpotify}
                          bandYoutubeVideo={bandYoutubeVideo}
                          setBandYoutubeVideo={setBandYoutubeVideo}
                          bandBandcamp={bandBandcamp}
                          setBandBandcamp={setBandBandcamp}
                          bandMetalArchivesUrl={bandMetalArchivesUrl}
                          setBandMetalArchivesUrl={setBandMetalArchivesUrl}
                          bandWebsite={bandWebsite}
                          setBandWebsite={setBandWebsite}
                          bandMyRole={bandMyRole}
                          setBandMyRole={setBandMyRole}
                          bandFormationYear={bandFoundedYear}
                          setBandFormationYear={setBandFoundedYear}
                          bandPrimaryEmail={bandBookingEmail}
                          setBandPrimaryEmail={setBandBookingEmail}
                          bandPhone={bandBookingPhone}
                          setBandPhone={setBandBookingPhone}
                          bandRecordLabel={bandRecordLabel}
                          setBandRecordLabel={setBandRecordLabel}
                          bandLegalName={bandLegalName}
                          setBandLegalName={setBandLegalName}
                          bandTaxId={bandTaxId}
                          setBandTaxId={setBandTaxId}
                          bandLegalType={bandLegalType}
                          setBandLegalType={setBandLegalType}
                          bandStripeConnected={bandStripeConnected}
                          setBandStripeConnected={setBandStripeConnected}
                          bandPaypalConnected={bandPaypalConnected}
                          setBandPaypalConnected={setBandPaypalConnected}
                          bandSetupPaymentLater={deferMusicUpload}
                          setBandSetupPaymentLater={setDeferMusicUpload}
                          selectedApparelSizes={selectedApparelSizes}
                          setSelectedApparelSizes={setSelectedApparelSizes}
                          touringVehicle={touringVehicle}
                          setTouringVehicle={setTouringVehicle}
                          bandTechRider={bandTechRider}
                          setBandTechRider={setBandTechRider}
                          bandIsVerified={bandIsVerified}
                          setBandIsVerified={setBandIsVerified}
                          bandVerificationPlatform={bandVerificationPlatform}
                          setBandVerificationPlatform={setBandVerificationPlatform}
                          triggerNotification={triggerNotification}
                        />
                      )}
                    </div>
                  )}

                  {/* CREATIVE ACCORDION (#ec4899) */}
                  {activeUserRoles.includes('CREATIVE') && (
                    <div
                      className="border rounded-2xl overflow-hidden mb-4 transition-all bg-[#0d1017]"
                      style={{ borderColor: `${creativeAccent.hex}44` }}
                    >
                      <div
                        className="p-4 border-b border-white/[0.06] flex justify-between items-center cursor-pointer hover:bg-white/[0.03] transition-colors"
                        onClick={() => setActiveAccordionSection(activeAccordionSection === 'CREATIVE' ? '' : 'CREATIVE')}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div
                            className="w-9 h-9 rounded-xl border flex items-center justify-center shrink-0"
                            style={{ backgroundColor: `${creativeAccent.hex}16`, borderColor: `${creativeAccent.hex}44` }}
                          >
                            <Palette className="w-4 h-4" style={{ color: creativeAccent.hex }} />
                          </div>
                          <div className="min-w-0">
                            <h3 className="text-xs font-black tracking-wider uppercase text-white truncate">
                              Creative Labs &amp; Crew Suite
                            </h3>
                            <div className="text-[9px] font-mono tracking-wider" style={{ color: creativeAccent.hex }}>
                              {activeAccordionSection === 'CREATIVE' ? 'CONFIG OPEN' : 'CLICK TO CONFIGURE'}
                            </div>
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span
                            className={`text-[9px] font-mono font-bold uppercase bg-[#090a0f] px-2 py-0.5 border rounded-md ${
                              isSectionStaged('CREATIVE') ? creativeAccent.badgeClass : 'border-white/[0.08] text-zinc-500'
                            }`}
                          >
                            {isSectionStaged('CREATIVE') ? 'STAGED' : 'UNSTAGED'}
                          </span>
                          {activeAccordionSection === 'CREATIVE' ? (
                            <ChevronUp className="w-4 h-4 text-zinc-400" />
                          ) : (
                            <ChevronDown className="w-4 h-4 text-zinc-400" />
                          )}
                        </div>
                      </div>
                      
                      {activeAccordionSection === 'CREATIVE' && (
                        <CreativeRegistrationSection
                          creativeSectionAOpen={creativeSectionAOpen}
                          setCreativeSectionAOpen={setCreativeSectionAOpen}
                          creativeSectionBOpen={creativeSectionBOpen}
                          setCreativeSectionBOpen={setCreativeSectionBOpen}
                          creativeSectionCOpen={creativeSectionCOpen}
                          setCreativeSectionCOpen={setCreativeSectionCOpen}
                          creativeBusinessName={creativeBusinessName}
                          setCreativeBusinessName={setCreativeBusinessName}
                          creativeHandle={creativeHandle}
                          setCreativeHandle={setCreativeHandle}
                          creativeBiography={creativeBiography}
                          setCreativeBiography={setCreativeBiography}
                          creativeCity={creativeCity}
                          setCreativeCity={setCreativeCity}
                          creativeState={creativeState}
                          setCreativeState={setCreativeState}
                          creativeCountry={creativeCountry}
                          setCreativeCountry={setCreativeCountry}
                          creativeSocialOpen={creativeSocialOpen}
                          setCreativeSocialOpen={setCreativeSocialOpen}
                          creativeInstagram={creativeInstagram}
                          setCreativeInstagram={setCreativeInstagram}
                          creativeArtStation={creativeArtStation}
                          setCreativeArtStation={setCreativeArtStation}
                          creativeWebsite={creativeWebsite}
                          setCreativeWebsite={setCreativeWebsite}
                          creativePrimarySpecialty={creativePrimarySpecialty}
                          setCreativePrimarySpecialty={setCreativePrimarySpecialty}
                          creativeCoreSkill={creativeCoreSkill}
                          setCreativeCoreSkill={setCreativeCoreSkill}
                          creativeSecondarySpecialty={creativeSecondarySpecialty}
                          setCreativeSecondarySpecialty={setCreativeSecondarySpecialty}
                          creativeSecondaryCoreSkill={creativeSecondaryCoreSkill}
                          setCreativeSecondaryCoreSkill={setCreativeSecondaryCoreSkill}
                          creativePrimaryGear={creativePrimaryGear}
                          setCreativePrimaryGear={setCreativePrimaryGear}
                          isCreativeGenresExpanded={isCreativeGenresExpanded}
                          setIsCreativeGenresExpanded={setIsCreativeGenresExpanded}
                          creativeGenres={creativeGenres}
                          setCreativeGenres={setCreativeGenres}
                          creativeLegalFullName={creativeLegalFullName}
                          setCreativeLegalFullName={setCreativeLegalFullName}
                          setCreativeLegalFirstName={setCreativeLegalFirstName}
                          setCreativeLegalLastName={setCreativeLegalLastName}
                          creativeLegalEntityType={creativeLegalEntityType}
                          setCreativeLegalEntityType={setCreativeLegalEntityType}
                          creativeTaxId={creativeTaxId}
                          setCreativeTaxId={setCreativeTaxId}
                          creativeBaseRateSetup={creativeBaseRateSetup}
                          setCreativeBaseRateSetup={setCreativeBaseRateSetup}
                          creativeBaseRateValue={creativeBaseRateValue}
                          setCreativeBaseRateValue={setCreativeBaseRateValue}
                          creativeBroadcastBulletin={creativeBroadcastBulletin}
                          setCreativeBroadcastBulletin={setCreativeBroadcastBulletin}
                          creativeStripeConnected={creativeStripeConnected}
                          setCreativeStripeConnected={setCreativeStripeConnected}
                          creativePaypalConnected={creativePaypalConnected}
                          setCreativePaypalConnected={setCreativePaypalConnected}
                          creativeSetupPaymentLater={creativeSetupPaymentLater}
                          setCreativeSetupPaymentLater={setCreativeSetupPaymentLater}
                        />
                      )}
                    </div>
                  )}

                  {/* PROMOTER ACCORDION (#facc15) */}
                  {activeUserRoles.includes('PROMOTER') && (
                    <div
                      className="border rounded-2xl overflow-hidden mb-4 transition-all bg-[#0d1017]"
                      style={{ borderColor: `${promoterAccent.hex}44` }}
                    >
                      <div
                        className="p-4 border-b border-white/[0.06] flex justify-between items-center cursor-pointer hover:bg-white/[0.03] transition-colors"
                        onClick={() => setActiveAccordionSection(activeAccordionSection === 'PROMOTER' ? '' : 'PROMOTER')}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div
                            className="w-9 h-9 rounded-xl border flex items-center justify-center shrink-0"
                            style={{ backgroundColor: `${promoterAccent.hex}16`, borderColor: `${promoterAccent.hex}44` }}
                          >
                            <Ticket className="w-4 h-4" style={{ color: promoterAccent.hex }} />
                          </div>
                          <div className="min-w-0">
                            <h3 className="text-xs font-black tracking-wider uppercase text-white truncate">
                              Promoter &amp; Venue Portal
                            </h3>
                            <div className="text-[9px] font-mono tracking-wider" style={{ color: promoterAccent.hex }}>
                              {activeAccordionSection === 'PROMOTER' ? 'CONFIG OPEN' : 'CLICK TO CONFIGURE'}
                            </div>
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span
                            className={`text-[9px] font-mono font-bold uppercase bg-[#090a0f] px-2 py-0.5 border rounded-md ${
                              isSectionStaged('PROMOTER') ? promoterAccent.badgeClass : 'border-white/[0.08] text-zinc-500'
                            }`}
                          >
                            {isSectionStaged('PROMOTER') ? 'STAGED' : 'UNSTAGED'}
                          </span>
                          {activeAccordionSection === 'PROMOTER' ? (
                            <ChevronUp className="w-4 h-4 text-zinc-400" />
                          ) : (
                            <ChevronDown className="w-4 h-4 text-zinc-400" />
                          )}
                        </div>
                      </div>

                      {activeAccordionSection === 'PROMOTER' && (
                        <PromoterRegistrationSection
                          promoterSectionAOpen={promoterSectionAOpen}
                          setPromoterSectionAOpen={setPromoterSectionAOpen}
                          promoterSectionBOpen={promoterSectionBOpen}
                          setPromoterSectionBOpen={setPromoterSectionBOpen}
                          promoterSectionCOpen={promoterSectionCOpen}
                          setPromoterSectionCOpen={setPromoterSectionCOpen}
                          promoterPipeline={promoterPipeline}
                          setPromoterPipeline={setPromoterPipeline}
                          promoterAgency={promoterAgency}
                          setPromoterAgency={setPromoterAgency}
                          promoterTitle={promoterTitle}
                          setPromoterTitle={setPromoterTitle}
                          promoterRegion={promoterRegion}
                          setPromoterRegion={setPromoterRegion}
                          promoterPhone={promoterPhone}
                          setPromoterPhone={setPromoterPhone}
                          promoterAdminEmail={promoterAdminEmail}
                          setPromoterAdminEmail={setPromoterAdminEmail}
                          promoterBookingEmail={promoterBookingEmail}
                          setPromoterBookingEmail={setPromoterBookingEmail}
                          promoterVenueClass={promoterVenueClass}
                          setPromoterVenueClass={setPromoterVenueClass}
                          promoterCapacity={promoterCapacity}
                          setPromoterCapacity={setPromoterCapacity}
                          promoterCurrency={promoterCurrency}
                          setPromoterCurrency={setPromoterCurrency}
                          promoterSocialOpen={promoterSocialOpen}
                          setPromoterSocialOpen={setPromoterSocialOpen}
                          promoterInstagram={promoterInstagram}
                          setPromoterInstagram={setPromoterInstagram}
                          promoterTwitter={promoterTwitter}
                          setPromoterTwitter={setPromoterTwitter}
                          promoterWebsite={promoterWebsite}
                          setPromoterWebsite={setPromoterWebsite}
                          isPromoterGenresExpanded={isPromoterGenresExpanded}
                          setIsPromoterGenresExpanded={setIsPromoterGenresExpanded}
                          promoterGenres={promoterGenres}
                          setPromoterGenres={setPromoterGenres}
                          promoterLegalFullName={promoterLegalFullName}
                          setPromoterLegalFullName={setPromoterLegalFullName}
                          setPromoterLegalFirstName={setPromoterLegalFirstName}
                          setPromoterLegalLastName={setPromoterLegalLastName}
                          promoterLegalEntityType={promoterLegalEntityType}
                          setPromoterLegalEntityType={setPromoterLegalEntityType}
                          promoterTaxId={promoterTaxId}
                          setPromoterTaxId={setPromoterTaxId}
                          promoterStreetAddress={promoterStreetAddress}
                          setPromoterStreetAddress={setPromoterStreetAddress}
                          promoterCity={promoterCity}
                          setPromoterCity={setPromoterCity}
                          promoterState={promoterState}
                          setPromoterState={setPromoterState}
                          promoterCountry={promoterCountry}
                          setPromoterCountry={setPromoterCountry}
                          promoterTechRider={promoterTechRider}
                          setPromoterTechRider={setPromoterTechRider}
                          promoterSecurityMap={promoterSecurityMap}
                          setPromoterSecurityMap={setPromoterSecurityMap}
                          promoterDeferTechSpecs={promoterDeferTechSpecs}
                          setPromoterDeferTechSpecs={setPromoterDeferTechSpecs}
                          promoterLogo={promoterLogo}
                          setPromoterLogo={setPromoterLogo}
                          promoterCoverImage={promoterCoverImage}
                          setPromoterCoverImage={setPromoterCoverImage}
                          promoterStripeConnected={promoterStripeConnected}
                          setPromoterStripeConnected={setPromoterStripeConnected}
                          promoterPaypalConnected={promoterPaypalConnected}
                          setPromoterPaypalConnected={setPromoterPaypalConnected}
                          promoterSetupPaymentLater={promoterSetupPaymentLater}
                          setPromoterSetupPaymentLater={setPromoterSetupPaymentLater}
                        />
                      )}
                    </div>
                  )}

                  {/* LABEL ACCORDION (#f97316) */}
                  {activeUserRoles.includes('LABEL') && (
                    <div
                      className="border rounded-2xl overflow-hidden mb-4 transition-all bg-[#0d1017]"
                      style={{ borderColor: `${labelAccent.hex}44` }}
                    >
                      <div
                        className="p-4 border-b border-white/[0.06] flex justify-between items-center cursor-pointer hover:bg-white/[0.03] transition-colors"
                        onClick={() => setActiveAccordionSection(activeAccordionSection === 'LABEL' ? '' : 'LABEL')}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div
                            className="w-9 h-9 rounded-xl border flex items-center justify-center shrink-0"
                            style={{ backgroundColor: `${labelAccent.hex}16`, borderColor: `${labelAccent.hex}44` }}
                          >
                            <Disc3 className="w-4 h-4" style={{ color: labelAccent.hex }} />
                          </div>
                          <div className="min-w-0">
                            <h3 className="text-xs font-black tracking-wider uppercase text-white truncate">
                              Record Label Portal
                            </h3>
                            <div className="text-[9px] font-mono tracking-wider" style={{ color: labelAccent.hex }}>
                              {activeAccordionSection === 'LABEL' ? 'CONFIG OPEN' : 'CLICK TO CONFIGURE'}
                            </div>
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span
                            className={`text-[9px] font-mono font-bold uppercase bg-[#090a0f] px-2 py-0.5 border rounded-md ${
                              isSectionStaged('LABEL') ? labelAccent.badgeClass : 'border-white/[0.08] text-zinc-500'
                            }`}
                          >
                            {isSectionStaged('LABEL') ? 'STAGED' : 'UNSTAGED'}
                          </span>
                          {activeAccordionSection === 'LABEL' ? (
                            <ChevronUp className="w-4 h-4 text-zinc-400" />
                          ) : (
                            <ChevronDown className="w-4 h-4 text-zinc-400" />
                          )}
                        </div>
                      </div>

                      {activeAccordionSection === 'LABEL' && (
                        <LabelRegistrationSection
                          labelSectionAOpen={labelSectionAOpen}
                          setLabelSectionAOpen={setLabelSectionAOpen}
                          labelSectionBOpen={labelSectionBOpen}
                          setLabelSectionBOpen={setLabelSectionBOpen}
                          labelSectionCOpen={labelSectionCOpen}
                          setLabelSectionCOpen={setLabelSectionCOpen}
                          labelCompanyName={labelCompanyName}
                          setLabelCompanyName={setLabelCompanyName}
                          labelVerificationId={labelVerificationId}
                          setLabelVerificationId={setLabelVerificationId}
                          labelUrlSlug={labelUrlSlug}
                          setLabelUrlSlug={setLabelUrlSlug}
                          labelArOperationsEmail={labelArOperationsEmail}
                          setLabelArOperationsEmail={setLabelArOperationsEmail}
                          labelLegalClearancePhone={labelLegalClearancePhone}
                          setLabelLegalClearancePhone={setLabelLegalClearancePhone}
                          labelBookingEmail={labelBookingEmail}
                          setLabelBookingEmail={setLabelBookingEmail}
                          labelHeadquarters={labelHeadquarters}
                          setLabelHeadquarters={setLabelHeadquarters}
                          labelFoundedYear={labelFoundedYear}
                          setLabelFoundedYear={setLabelFoundedYear}
                          labelRosterCount={labelRosterCount}
                          setLabelRosterCount={setLabelRosterCount}
                          labelPlanTier={labelPlanTier}
                          setLabelPlanTier={setLabelPlanTier}
                          labelIsAnnualBilling={labelIsAnnualBilling}
                          setLabelIsAnnualBilling={setLabelIsAnnualBilling}
                          selectedRosterArtists={selectedRosterArtists}
                          setSelectedRosterArtists={setSelectedRosterArtists}
                          rosterSearchQuery={rosterSearchQuery}
                          setRosterSearchQuery={setRosterSearchQuery}
                          isSearchingRoster={isSearchingRoster}
                          rosterSearchResults={rosterSearchResults}
                          labelSubLabels={labelSubLabels}
                          setLabelSubLabels={setLabelSubLabels}
                          labelMasterDistroModel={labelMasterDistroModel}
                          setLabelMasterDistroModel={setLabelMasterDistroModel}
                          labelDigitalAccreditationScheme={labelDigitalAccreditationScheme}
                          setLabelDigitalAccreditationScheme={setLabelDigitalAccreditationScheme}
                          distChannelDsp={distChannelDsp}
                          setDistChannelDsp={setDistChannelDsp}
                          distChannelDirect={distChannelDirect}
                          setDistChannelDirect={setDistChannelDirect}
                          distChannelPhysical={distChannelPhysical}
                          setDistChannelPhysical={setDistChannelPhysical}
                          labelDefaultContractSplit={labelDefaultContractSplit}
                          setLabelDefaultContractSplit={setLabelDefaultContractSplit}
                          isLabelGenresExpanded={isLabelGenresExpanded}
                          setIsLabelGenresExpanded={setIsLabelGenresExpanded}
                          labelGenres={labelGenres}
                          setLabelGenres={setLabelGenres}
                          labelLegalEntityType={labelLegalEntityType}
                          setLabelLegalEntityType={setLabelLegalEntityType}
                          labelTaxRegistrationNumber={labelTaxRegistrationNumber}
                          setLabelTaxRegistrationNumber={setLabelTaxRegistrationNumber}
                          labelShippingPostalCode={labelShippingPostalCode}
                          setLabelShippingPostalCode={setLabelShippingPostalCode}
                          labelShippingCountry={labelShippingCountry}
                          setLabelShippingCountry={setLabelShippingCountry}
                          labelStripeConnected={labelStripeConnected}
                          setLabelStripeConnected={setLabelStripeConnected}
                          labelPaypalConnected={labelPaypalConnected}
                          setLabelPaypalConnected={setLabelPaypalConnected}
                          labelSetupPaymentLater={labelSetupPaymentLater}
                          setLabelSetupPaymentLater={setLabelSetupPaymentLater}
                          labelAvatar={labelAvatar}
                          setLabelAvatar={setLabelAvatar}
                          labelBanner={labelBanner}
                          setLabelBanner={setLabelBanner}
                        />
                      )}
                    </div>
                  )}

                  {/* FAN / PERSONAL REGISTRATION */}
                  {(!isWorkspaceRegistration || activeAccordionSection === 'FAN') && (
                    <FanRegistrationSection
                      fullName={fullName}
                      setFullName={setFullName}
                      displayName={displayName}
                      setDisplayName={handleDisplayNameChange}
                      hideLegalNamePublicly={hideLegalNamePublicly}
                      setHideLegalNamePublicly={handleHideLegalNameChange}
                      screenName={screenName}
                      setScreenName={setScreenName}
                      signupEmail={signupEmail}
                      setSignupEmail={setSignupEmail}
                      signUpPassword={signUpPassword}
                      setSignUpPassword={setSignUpPassword}
                      showSignUpPassword={showSignUpPassword}
                      setShowSignUpPassword={setShowSignUpPassword}
                      city={city}
                      setCity={setCity}
                      country={country}
                      setCountry={setCountry}
                      stateProvince={stateProvince}
                      setStateProvince={setStateProvince}
                      phone={phone}
                      setPhone={setPhone}
                      zipCode={zipCode}
                      setZipCode={setZipCode}
                      signUpUnlockPin={signUpUnlockPin}
                      setSignUpUnlockPin={setSignUpUnlockPin}
                      isWorkspaceRegistration={isWorkspaceRegistration}
                      customGenre={customGenre}
                      setCustomGenre={setCustomGenre}
                      isMicroGenresExpanded={isMicroGenresExpanded}
                      setIsMicroGenresExpanded={setIsMicroGenresExpanded}
                      expandedSignupClusters={expandedSignupClusters}
                      setExpandedSignupClusters={setExpandedSignupClusters}
                      primarySceneCategory={primarySceneCategory}
                      setPrimarySceneCategory={(nextScene) => {
                        setPrimarySceneCategory(nextScene);
                        if (userProfile?.id) {
                          saveSceneCategoryOffline(`profile:${userProfile.id}`, nextScene);
                        }
                      }}
                      portalRole={accountTypeToggle === 'Industry Pro' ? 'industry_pro' : 'fan_only'}
                    />
                  )}

                  {/* Account Type Selector (Fan #22d3ee / Industry Pro #a855f7) */}
                  {!isWorkspaceRegistration && (
                    <div className="pt-2">
                      <label className="text-xs font-semibold text-zinc-300 block mb-2">Choose Your Account Path</label>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-2">
                        <button
                          type="button"
                          onClick={() => setAccountTypeToggle('Fan Only Supporter')}
                          className={`p-3.5 rounded-xl border text-left transition-all cursor-pointer ${
                            accountTypeToggle === 'Fan Only Supporter'
                              ? 'bg-[#0d1017]'
                              : 'bg-[#050608] border-white/[0.08] hover:border-white/[0.16]'
                          }`}
                          style={
                            accountTypeToggle === 'Fan Only Supporter'
                              ? {
                                  borderColor: `${fanAccent.hex}88`,
                                  boxShadow: `0 0 24px -10px ${fanAccent.hex}66`,
                                }
                              : undefined
                          }
                        >
                          <div className="flex items-center justify-between mb-1">
                            <span
                              className="text-xs font-bold"
                              style={{ color: accountTypeToggle === 'Fan Only Supporter' ? fanAccent.hex : '#e4e4e7' }}
                            >
                              Fan Supporter
                            </span>
                            <span
                              className="w-2.5 h-2.5 rounded-full"
                              style={{
                                backgroundColor: accountTypeToggle === 'Fan Only Supporter' ? fanAccent.hex : '#3f3f46',
                              }}
                            />
                          </div>
                          <p className="text-[11px] text-zinc-400 leading-relaxed">
                            Follow bands, discover local GPS shows, stream vault releases, and collect merch. Upgrade anytime.
                          </p>
                        </button>

                        <button
                          type="button"
                          onClick={() => setAccountTypeToggle('Industry Pro')}
                          className={`p-3.5 rounded-xl border text-left transition-all cursor-pointer ${
                            accountTypeToggle === 'Industry Pro'
                              ? 'bg-[#0d1017]'
                              : 'bg-[#050608] border-white/[0.08] hover:border-white/[0.16]'
                          }`}
                          style={
                            accountTypeToggle === 'Industry Pro'
                              ? {
                                  borderColor: `${industryAccent.hex}88`,
                                  boxShadow: `0 0 24px -10px ${industryAccent.hex}66`,
                                }
                              : undefined
                          }
                        >
                          <div className="flex items-center justify-between mb-1">
                            <span
                              className="text-xs font-bold"
                              style={{ color: accountTypeToggle === 'Industry Pro' ? industryAccent.hex : '#e4e4e7' }}
                            >
                              Industry Pro &amp; Artist
                            </span>
                            <span
                              className="w-2.5 h-2.5 rounded-full"
                              style={{
                                backgroundColor: accountTypeToggle === 'Industry Pro' ? industryAccent.hex : '#3f3f46',
                              }}
                            />
                          </div>
                          <p className="text-[11px] text-zinc-400 leading-relaxed">
                            Register as an active Band / Solo Artist, Venue Promoter, Record Label, or Creative Studio.
                          </p>
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Terms Alignment & Submission Footer */}
                  <div className="pt-2">
                    <div className="flex items-start space-x-2.5 mb-4">
                      <input
                        id="terms-checkbox"
                        type="checkbox"
                        checked={nexusConsentChecked}
                        onChange={(e) => setNexusConsentChecked(e.target.checked)}
                        className="w-4 h-4 rounded border-zinc-800 bg-[#050608] mt-0.5 cursor-pointer"
                        style={{ accentColor: activeAuthAccent.hex }}
                      />
                      <label htmlFor="terms-checkbox" className="text-xs font-sans text-zinc-400 leading-relaxed cursor-pointer select-none">
                        I agree to the{' '}
                        <button
                          type="button"
                          onClick={() => setViewingTerms(true)}
                          className="underline inline font-semibold hover:text-white transition-colors cursor-pointer"
                          style={{ color: activeAuthAccent.hex }}
                        >
                          Terms of Service
                        </button>{' '}
                        and{' '}
                        <button
                          type="button"
                          onClick={() => setViewingTerms(true)}
                          className="underline inline font-semibold hover:text-white transition-colors cursor-pointer"
                          style={{ color: activeAuthAccent.hex }}
                        >
                          Privacy Policy
                        </button>
                        , including acceptance of the 7.77% platform fee for completed creative projects/jobs.
                      </label>
                    </div>

                    {error && (
                      <div className="text-xs font-medium text-rose-300 bg-rose-950/40 border border-rose-500/40 px-3.5 py-2.5 rounded-xl mb-4 flex items-center gap-2">
                        <AlertTriangle className="w-4 h-4 shrink-0 text-rose-400" />
                        <span>{error}</span>
                      </div>
                    )}

                    <div className="flex gap-3">
                      <button
                        type="button"
                        onClick={() => selectTab('unlock')}
                        className="w-1/3 border border-white/[0.1] text-zinc-300 py-3 rounded-xl text-xs font-semibold text-center hover:bg-white/[0.05] transition-all cursor-pointer"
                      >
                        Sign In Instead
                      </button>
                      <button
                        type="submit"
                        disabled={isLoading}
                        className={`w-2/3 font-bold py-3 rounded-xl text-xs tracking-wide transition-all cursor-pointer ${
                          isLoading
                            ? 'bg-zinc-800 text-zinc-500 cursor-not-allowed'
                            : activeAuthAccent.buttonClass
                        }`}
                      >
                        {isLoading ? 'Saving Account...' : 'Continue to Visual Setup →'}
                      </button>
                    </div>
                  </div>
                </>
              ) : (
                <VisualIdentityStep
                  activeUserRoles={activeUserRoles}
                  isWorkspaceRegistration={isWorkspaceRegistration}
                  isPersonalProfileAccordionOpen={isPersonalProfileAccordionOpen}
                  setIsPersonalProfileAccordionOpen={setIsPersonalProfileAccordionOpen}
                  isLoading={isLoading}
                  activeAccent={activeAuthAccent}
                  onFileChange={handleFileChange}
                  onSubmit={handlePage2Submit}
                  personalAvatar={{
                    imageUrl: profileAvatar,
                    scale: avatarScale,
                    setScale: setAvatarScale,
                    posX: avatarPosX,
                    setPosX: setAvatarPosX,
                    posY: avatarPosY,
                    setPosY: setAvatarPosY,
                    isDragging: isDraggingAvatar,
                    setIsDragging: setIsDraggingAvatar,
                    setNaturalSize: setAvatarNaturalSize,
                  }}
                  personalBanner={{
                    imageUrl: profileBanner,
                    scale: bannerScale,
                    setScale: setBannerScale,
                    posX: bannerPosX,
                    setPosX: setBannerPosX,
                    posY: bannerPosY,
                    setPosY: setBannerPosY,
                    isDragging: isDraggingBanner,
                    setIsDragging: setIsDraggingBanner,
                    setNaturalSize: setBannerNaturalSize,
                  }}
                  bandName={bandName}
                  bandLogo={{
                    imageUrl: bandLogo,
                    scale: bandLogoScale,
                    setScale: setBandLogoScale,
                    posX: bandLogoPosX,
                    setPosX: setBandLogoPosX,
                    posY: bandLogoPosY,
                    setPosY: setBandLogoPosY,
                    isDragging: isDraggingBandLogo,
                    setIsDragging: setIsDraggingBandLogo,
                    setNaturalSize: setBandLogoNaturalSize,
                  }}
                  bandBanner={{
                    imageUrl: bandBanner,
                    scale: bandBannerScale,
                    setScale: setBandBannerScale,
                    posX: bandBannerPosX,
                    setPosX: setBandBannerPosX,
                    posY: bandBannerPosY,
                    setPosY: setBandBannerPosY,
                    isDragging: isDraggingBandBanner,
                    setIsDragging: setIsDraggingBandBanner,
                    setNaturalSize: setBandBannerNaturalSize,
                  }}
                  creativeDisplayName={creativeBusinessName || creativeHandle}
                  creativeAvatar={{
                    imageUrl: creativeAvatar,
                    scale: creativeAvatarScale,
                    setScale: setCreativeAvatarScale,
                    posX: creativeAvatarPosX,
                    setPosX: setCreativeAvatarPosX,
                    posY: creativeAvatarPosY,
                    setPosY: setCreativeAvatarPosY,
                    isDragging: isDraggingCreativeAvatar,
                    setIsDragging: setIsDraggingCreativeAvatar,
                    setNaturalSize: setCreativeAvatarNaturalSize,
                  }}
                  creativeBanner={{
                    imageUrl: creativeBanner,
                    scale: creativeBannerScale,
                    setScale: setCreativeBannerScale,
                    posX: creativeBannerPosX,
                    setPosX: setCreativeBannerPosX,
                    posY: creativeBannerPosY,
                    setPosY: setCreativeBannerPosY,
                    isDragging: isDraggingCreativeBanner,
                    setIsDragging: setIsDraggingCreativeBanner,
                    setNaturalSize: setCreativeBannerNaturalSize,
                  }}
                  labelDisplayName={labelCompanyName}
                  labelAvatar={{
                    imageUrl: labelAvatar,
                    scale: labelAvatarScale,
                    setScale: setLabelAvatarScale,
                    posX: labelAvatarPosX,
                    setPosX: setLabelAvatarPosX,
                    posY: labelAvatarPosY,
                    setPosY: setLabelAvatarPosY,
                    isDragging: isDraggingLabelAvatar,
                    setIsDragging: setIsDraggingLabelAvatar,
                    setNaturalSize: setLabelAvatarNaturalSize,
                  }}
                  labelBanner={{
                    imageUrl: labelBanner,
                    scale: labelBannerScale,
                    setScale: setLabelBannerScale,
                    posX: labelBannerPosX,
                    setPosX: setLabelBannerPosX,
                    posY: labelBannerPosY,
                    setPosY: setLabelBannerPosY,
                    isDragging: isDraggingLabelBanner,
                    setIsDragging: setIsDraggingLabelBanner,
                    setNaturalSize: setLabelBannerNaturalSize,
                  }}
                  promoterDisplayName={promoterAgency}
                  promoterLogo={{
                    imageUrl: promoterLogo,
                    scale: promoterLogoScale,
                    setScale: setPromoterLogoScale,
                    posX: promoterLogoPosX,
                    setPosX: setPromoterLogoPosX,
                    posY: promoterLogoPosY,
                    setPosY: setPromoterLogoPosY,
                    isDragging: isDraggingPromoterLogo,
                    setIsDragging: setIsDraggingPromoterLogo,
                    setNaturalSize: setPromoterLogoNaturalSize,
                  }}
                  promoterCover={{
                    imageUrl: promoterCoverImage,
                    scale: promoterCoverScale,
                    setScale: setPromoterCoverScale,
                    posX: promoterCoverPosX,
                    setPosX: setPromoterCoverPosX,
                    posY: promoterCoverPosY,
                    setPosY: setPromoterCoverPosY,
                    isDragging: isDraggingPromoterCover,
                    setIsDragging: setIsDraggingPromoterCover,
                    setNaturalSize: setPromoterCoverNaturalSize,
                  }}
                />
              )}
            </form>

            {/* Checkout Modals */}
            <LabelCheckoutModal
              isOpen={showLabelCheckoutModal}
              onClose={() => setShowLabelCheckoutModal(false)}
              labelPlanTier={labelPlanTier}
              labelIsAnnualBilling={labelIsAnnualBilling}
              checkoutCardName={checkoutCardName}
              setCheckoutCardName={setCheckoutCardName}
              checkoutCardNumber={checkoutCardNumber}
              setCheckoutCardNumber={setCheckoutCardNumber}
              checkoutCardExpiry={checkoutCardExpiry}
              setCheckoutCardExpiry={setCheckoutCardExpiry}
              checkoutCardCvc={checkoutCardCvc}
              setCheckoutCardCvc={setCheckoutCardCvc}
              checkoutCardZip={checkoutCardZip}
              setCheckoutCardZip={setCheckoutCardZip}
              checkoutError={checkoutError}
              setCheckoutError={setCheckoutError}
              checkoutLoading={checkoutLoading}
              onCompleteCheckout={handleCompleteLabelCheckout}
              onDeferPayment={handleDeferLabelPayment}
            />

            <PromoterCheckoutModal
              isOpen={showPromoterCheckoutModal}
              onClose={() => setShowPromoterCheckoutModal(false)}
              promoterPipeline={promoterPipeline}
              checkoutCardName={checkoutCardName}
              setCheckoutCardName={setCheckoutCardName}
              checkoutCardNumber={checkoutCardNumber}
              setCheckoutCardNumber={setCheckoutCardNumber}
              checkoutCardExpiry={checkoutCardExpiry}
              setCheckoutCardExpiry={setCheckoutCardExpiry}
              checkoutCardCvc={checkoutCardCvc}
              setCheckoutCardCvc={setCheckoutCardCvc}
              checkoutCardZip={checkoutCardZip}
              setCheckoutCardZip={setCheckoutCardZip}
              checkoutError={checkoutError}
              setCheckoutError={setCheckoutError}
              checkoutLoading={checkoutLoading}
              onCompleteCheckout={handleCompletePromoterCheckout}
              onDeferPayment={handleDeferPromoterPayment}
            />
            </div>
          </div>
        </div>
      </div>
    );
  }

  // Sign-in / Unlock Tab Render
  return (
    <div className="flex-1 flex flex-col items-center justify-center p-4 sm:p-8 bg-[#050608] text-zinc-100 font-sans min-h-screen select-none relative overflow-hidden">
      <div
        className="fixed inset-0 pointer-events-none opacity-35 transition-all duration-500"
        style={{
          background: `radial-gradient(circle at 20% 20%, ${activeAuthAccent.hex}24 0%, transparent 45%), radial-gradient(circle at 80% 80%, ${activeAuthAccent.secondaryHex}20 0%, transparent 45%)`,
        }}
      />
      <UnlockTab
        email={email}
        setEmail={setEmail}
        pin={pin}
        setPin={setPin}
        showSignUpPassword={showSignUpPassword}
        setShowSignUpPassword={setShowSignUpPassword}
        error={error}
        isLoading={isLoading}
        onSubmit={handleUnlock}
        onSelectSignUp={() => { setActiveTab('signup'); setError(''); setLastUnlockError(null); }}
        onBackToSplash={onBackToSplash}
        showBlackoutDevBypass={canUseBlackoutDevBypass}
        onEnterBlackoutDevMode={handleEnterBlackoutDevMode}
      />

      <AnimatePresence>
        {viewingTerms && (
          <motion.div 
            initial={{ opacity: 0, y: 50 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 50 }}
            className="fixed inset-0 z-[9999] bg-[#050608] overflow-y-auto"
          >
            <TermsOfServiceView
              onBack={() => setViewingTerms(false)}
              triggerNotification={notifyUser}
              isRegistrationModal={(activeTab as string) === 'signup'}
              onAgreeAndAccept={() => {
                setNexusConsentChecked(true);
                setViewingTerms(false);
                setError('');
                notifyUser('Accepted Terms of Service & Privacy Policy');
              }}
              onDeclineAndExit={() => {
                setNexusConsentChecked(false);
                setViewingTerms(false);
                if (onBackToSplash) {
                  onBackToSplash();
                } else {
                  setActiveTab('unlock');
                }
                notifyUser('Registration declined');
              }}
            />
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

export default LoginView;
