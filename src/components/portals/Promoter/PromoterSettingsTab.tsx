import React, { useState, useEffect, useRef, useMemo } from 'react';
import { UserProfile } from '../../../types';
import { resolvePromoterLogo, PROMOTER_DEFAULT_AVATAR } from '../../../utils/bandProfileUtils';
import { 
  Trash2, Globe, Upload, Disc, ChevronLeft, Settings,
  Palette, Check, Plus, ExternalLink, Copy, Calendar
} from 'lucide-react';
import { V2ExpandableCard } from '../../V2ExpandableCard';
import SettingsView from '../../SettingsView';
import BillingSettingsView from '../../BillingSettingsView';
import { openSafeExternalUrl } from '../../../utils/financeExport';
import {
  SettingsShell,
  SettingsShellGroup,
  SharedMediaUploaderGrid,
  SharedPayoutsBillingPanel,
  SharedSupportLegalPanel,
} from '../../settings';
import { useSessionStore } from '../../../store/useSessionStore';
import { useShowsStore } from '../../../store/useShowsStore';
import { useNotificationStore } from '../../../store/useNotificationStore';
import { getSupabase, uploadBase64ToStorage, executeWithSchemaResilience } from '../../../supabase';
import { GENRE_CLUSTERS } from '../../auth/authConstants';
import { AffiliatedEntitiesSection } from '../../social/cards/AffiliatedEntitiesSection';
import { COUNTRIES, US_STATES, isUnitedStatesCountry, normalizeCountryCode, getCountryTaxConfig } from '../../../constants/location';
import { SUPPORTED_CURRENCIES, useLocalePreferences, getCurrencySymbol } from '../../../utils/localePreferences';
import { PROMOTER_BILLING_MATRIX, normalizePromoterTierKey, type CanonicalPromoterTierId } from '../../../config/promoterBilling';
import {
  readScopedStorageItem,
  writeScopedStorageItem,
} from '../../../utils/scopedStorage';
import {
  PromoterOperatingModel,
  resolvePromoterOperatingConfig,
  savePromoterOperatingConfigToStorage,
} from '../../../utils/promoterOperatingModel';

interface PromoterTeamMember {
  id: string;
  name: string;
  email: string;
  role: string;
  status?: 'active' | 'invited';
  invited_at?: string;
}

interface PromoterBookingPolicies {
  radius_clause: string;
  age_policy: string;
  cancellation_policy: string;
  guestlist_policy: string;
  load_in_notes: string;
}

function resolveInitialTeamMembers(profile: UserProfile | null | undefined): PromoterTeamMember[] {
  const metaMembers = profile?.promoter_metadata?.team_members;
  if (Array.isArray(metaMembers) && metaMembers.length > 0) {
    return metaMembers.filter((m: any) => m && (m.email || m.name));
  }
  try {
    const saved = readScopedStorageItem('nexus_promoter_team_members', profile?.id);
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch (_) {}
  if (profile?.email || profile?.name) {
    return [{
      id: profile.id || 'u1',
      name: profile.name || 'Promoter Leader',
      email: profile.email || '',
      role: 'CHIEF OPERATOR / PROMOTER',
      status: 'active',
    }];
  }
  return [];
}

function resolveInitialBookingPolicies(profile: UserProfile | null | undefined): PromoterBookingPolicies {
  const metaPolicies = profile?.promoter_metadata?.booking_policies;
  if (metaPolicies && typeof metaPolicies === 'object') {
    return {
      radius_clause: metaPolicies.radius_clause || '',
      age_policy: metaPolicies.age_policy || 'All Ages',
      cancellation_policy: metaPolicies.cancellation_policy || '',
      guestlist_policy: metaPolicies.guestlist_policy || '',
      load_in_notes: metaPolicies.load_in_notes || '',
    };
  }
  try {
    const saved = readScopedStorageItem('nexus_promoter_booking_policies', profile?.id);
    if (saved) {
      const parsed = JSON.parse(saved);
      if (parsed && typeof parsed === 'object') {
        return {
          radius_clause: parsed.radius_clause || '',
          age_policy: parsed.age_policy || 'All Ages',
          cancellation_policy: parsed.cancellation_policy || '',
          guestlist_policy: parsed.guestlist_policy || '',
          load_in_notes: parsed.load_in_notes || '',
        };
      }
    }
  } catch (_) {}
  return {
    radius_clause: '',
    age_policy: 'All Ages',
    cancellation_policy: '',
    guestlist_policy: '',
    load_in_notes: '',
  };
}

// Helper to compress uploaded images to avoid LocalStorage quota overflow
function compressImage(base64Str: string, maxWidth = 800, maxHeight = 800, quality = 0.7): Promise<string> {
  return new Promise((resolve) => {
    const img = window.Image ? new window.Image() : null;
    if (!img) {
      resolve(base64Str);
      return;
    }
    img.src = base64Str;
    img.onload = () => {
      let width = img.width;
      let height = img.height;

      if (width > maxWidth || height > maxHeight) {
        if (width > height) {
          height = Math.round((height * maxWidth) / width);
          width = maxWidth;
        } else {
          width = Math.round((width * maxHeight) / height);
          height = maxHeight;
        }
      }

      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/webp', quality));
      } else {
        resolve(base64Str);
      }
    };
    img.onerror = () => {
      resolve(base64Str);
    };
  });
}

interface PromoterSettingsTabProps {
  userProfile: UserProfile;
  setUserProfile?: any;
  shows?: any[];
  showLocalToast?: (msg: string) => void;
  onLogout?: () => void;
  initialExpandedSection?: string | null;
}

export default function PromoterSettingsTab({ 
  userProfile: propUserProfile, 
  setUserProfile: _externalSetUserProfile, 
  shows: propShows = [],
  showLocalToast: _externalShowLocalToast,
  onLogout,
  initialExpandedSection = null
}: PromoterSettingsTabProps) {
  const storeUserProfile = useSessionStore((s) => s.userProfile);
  const storeShows = useShowsStore((s) => s.workspaceShows);
  const userProfile = (storeUserProfile || propUserProfile) as UserProfile;
  const shows = propShows.length > 0 ? propShows : storeShows;

  const { preferences: localePrefs, updatePreferences } = useLocalePreferences(null, userProfile);

  const setUserProfile = (updatedProfile: any) => {
    useSessionStore.getState().patchUserProfile(updatedProfile);
  };

  const showLocalToast = (msg: string, type: 'info' | 'error' = 'info') => {
    useNotificationStore.getState().showToast(msg, type);
  };

  // Accordion expansion state
  const [expandedSection, setExpandedSection] = useState<string | null>(initialExpandedSection);

  useEffect(() => {
    if (initialExpandedSection) {
      setExpandedSection(initialExpandedSection);
      const timer = setTimeout(() => {
        try {
          const el = document.getElementById(`promoter-settings-${initialExpandedSection}`);
          el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        } catch (_) {}
      }, 120);
      return () => clearTimeout(timer);
    }
  }, [initialExpandedSection]);

  // Local states for System Preferences (SettingsView props)
  const [localShows, setLocalShows] = useState<any[]>([]);
  const [localInventory, setLocalInventory] = useState<any[]>([]);
  const [localSales, setLocalSales] = useState<any[]>([]);
  const [localVenues, setLocalVenues] = useState<any[]>([]);
  const [localLogs, setLocalLogs] = useState<string[]>([]);
  const [showSubscriptionTiers, setShowSubscriptionTiers] = useState(false);
  const [localBands, setLocalBands] = useState<any[]>([]);
  const [, setLocalActiveBandId] = useState('');
  const [, setIsBandModalOpen] = useState(false);
  const [isSavingProfile, setIsSavingProfile] = useState(false);

  // Booking Policies & Venue Rider Notes (persisted to promoter_metadata.booking_policies)
  const [bookingPolicies, setBookingPolicies] = useState<PromoterBookingPolicies>(() =>
    resolveInitialBookingPolicies(userProfile)
  );

  // Promoter Profile states matching Promoter Onboarding Form
  // 1. Media Assets
  const [promoterLogo, setPromoterLogo] = useState(() => {
    const resolved = resolvePromoterLogo(userProfile);
    return resolved === PROMOTER_DEFAULT_AVATAR ? '' : resolved;
  });
  const [promoterCoverImage, setPromoterCoverImage] = useState(
    userProfile.promoter_cover_image || userProfile.promoter_metadata?.promoter_cover_image || userProfile.promoter_metadata?.cover_url || userProfile.promoter_metadata?.banner_url || ''
  );

  // 2. Section A: Agency & Operating Identity (Matching Promoter Onboarding Form Section A)
  const initialOpConfig = resolvePromoterOperatingConfig(userProfile);
  const [operatingModel, setOperatingModel] = useState<PromoterOperatingModel>(
    initialOpConfig.operating_model
  );
  const [homeVenueName, setHomeVenueName] = useState<string>(
    initialOpConfig.home_venue.home_venue_name
  );
  const [homeVenueAddress, setHomeVenueAddress] = useState<string>(
    initialOpConfig.home_venue.home_address
  );
  const [homeVenueCity, setHomeVenueCity] = useState<string>(
    initialOpConfig.home_venue.home_city
  );
  const [homeVenueState, setHomeVenueState] = useState<string>(
    initialOpConfig.home_venue.home_state
  );
  const [homeVenueCapacity, setHomeVenueCapacity] = useState<string>(
    initialOpConfig.home_venue.home_capacity > 0 ? String(initialOpConfig.home_venue.home_capacity) : ''
  );
  const [homeDoorsTime, setHomeDoorsTime] = useState<string>(
    initialOpConfig.home_venue.doors_time || '19:00'
  );
  const [homeProductionCost, setHomeProductionCost] = useState<string>(
    initialOpConfig.home_venue.default_production_cost > 0
      ? String(initialOpConfig.home_venue.default_production_cost)
      : ''
  );
  const [promoterPipeline, setPromoterPipeline] = useState<'subscription' | 'festival'>(
    userProfile.promoter_metadata?.pipeline || 'subscription'
  );
  const [promoterAgency, setPromoterAgency] = useState(
    userProfile.promoter_agency || userProfile.promoter_brand || userProfile.promoter_name || userProfile.promoter_metadata?.agency_name || userProfile.promoter_metadata?.brand_name || userProfile.promoter_metadata?.business_name || ''
  );
  const [promoterTitle, setPromoterTitle] = useState(
    userProfile.promoter_metadata?.title || 'TALENT BUYER'
  );
  const [promoterRegion, setPromoterRegion] = useState(
    userProfile.promoter_region || userProfile.promoter_metadata?.region || userProfile.promoter_metadata?.target_region || userProfile.promoter_metadata?.base_location || ''
  );
  const [promoterPhone, setPromoterPhone] = useState(
    userProfile.promoter_metadata?.phone || ''
  );
  const [promoterAdminEmail, setPromoterAdminEmail] = useState(
    userProfile.promoter_metadata?.admin_email || userProfile.email || ''
  );
  const [promoterBookingEmail, setPromoterBookingEmail] = useState(
    userProfile.promoter_booking_email || userProfile.promoter_metadata?.booking_email || ''
  );
  const [promoterVenueClass, setPromoterVenueClass] = useState(
    userProfile.promoter_metadata?.venue_class || 'Club'
  );
  const [promoterCapacity, setPromoterCapacity] = useState(
    String(userProfile.promoter_metadata?.capacity || userProfile.promoter_metadata?.home_venue?.capacity || '350')
  );
  const [promoterCurrency, setPromoterCurrency] = useState(
    userProfile.promoter_metadata?.currency || userProfile.preferred_currency || localePrefs.currency || 'USD'
  );
  const [promoterSocialOpen, setPromoterSocialOpen] = useState(false);
  const [promoterInstagram, setPromoterInstagram] = useState(
    userProfile.promoter_metadata?.instagram || ''
  );
  const [promoterTwitter, setPromoterTwitter] = useState(
    userProfile.promoter_metadata?.twitter || ''
  );
  const [promoterWebsite, setPromoterWebsite] = useState(
    userProfile.promoter_metadata?.website || userProfile.promoter_metadata?.portfolio_link || ''
  );
  const [bio, setBio] = useState(
    userProfile.promoter_metadata?.bio || (userProfile as any)?.promoter_bio || readScopedStorageItem('nexus_promoter_bio', userProfile?.id) || ''
  );

  // 3. Section B: Tax Hygiene & Venue Specifications (Matching Promoter Onboarding Form Section B)
  const [promoterLegalFullName, setPromoterLegalFullName] = useState(
    userProfile.promoter_metadata?.legal_full_name || userProfile.name || ''
  );
  const [promoterLegalEntityType, setPromoterLegalEntityType] = useState(
    userProfile.promoter_metadata?.legal_entity_type || 'LLC'
  );
  const [promoterTaxId, setPromoterTaxId] = useState(
    userProfile.promoter_metadata?.tax_id || ''
  );
  const [promoterStreetAddress, setPromoterStreetAddress] = useState(
    userProfile.promoter_metadata?.street_address || userProfile.promoter_metadata?.home_venue?.address || ''
  );
  const [promoterCity, setPromoterCity] = useState(
    userProfile.promoter_metadata?.city || userProfile.promoter_metadata?.home_venue?.city || ''
  );
  const [promoterState, setPromoterState] = useState(
    userProfile.promoter_metadata?.state || userProfile.promoter_metadata?.state_province || userProfile.promoter_metadata?.home_venue?.state_province || ''
  );
  const [promoterCountry, setPromoterCountry] = useState(() =>
    normalizeCountryCode(userProfile.promoter_metadata?.country || userProfile.promoter_metadata?.home_venue?.country || userProfile.country, 'US')
  );
  const [promoterTechRider, setPromoterTechRider] = useState(
    userProfile.promoter_metadata?.tech_rider || userProfile.promoter_metadata?.home_venue?.gear_provided || ''
  );
  const [promoterSecurityMap, setPromoterSecurityMap] = useState(
    userProfile.promoter_metadata?.security_map || userProfile.promoter_metadata?.home_venue?.backline_requirements || ''
  );
  const [promoterDeferTechSpecs, setPromoterDeferTechSpecs] = useState(
    Boolean(userProfile.promoter_metadata?.defer_tech_specs)
  );
  const [venueProductionNotes, setVenueProductionNotes] = useState(
    userProfile.promoter_metadata?.venue_specs || userProfile.promoter_metadata?.home_venue?.audio_requirements || ''
  );

  // 4. Section C: Standard Offer & Settlement Defaults (Promoter Deal & Offer Structures)
  const [dealStructure, setDealStructure] = useState(
    userProfile.promoter_metadata?.deal_structure || 'DOOR_SPLIT'
  );
  const [defaultGuarantee, setDefaultGuarantee] = useState(
    String(userProfile.promoter_metadata?.default_guarantee || '350')
  );
  const [defaultSplitPercentage, setDefaultSplitPercentage] = useState(
    String(userProfile.promoter_metadata?.default_split_percentage || '80')
  );
  const [standardHouseNut, setStandardHouseNut] = useState(
    String(userProfile.promoter_metadata?.standard_house_nut || '150')
  );
  const [merchSplitPolicy, setMerchSplitPolicy] = useState(
    userProfile.promoter_metadata?.merch_split_policy || '0% - Band Keeps 100% of Merch Sales'
  );
  const [offerNotes, setOfferNotes] = useState(
    userProfile.promoter_metadata?.offer_notes || userProfile.promoter_metadata?.pricing_notes || ''
  );

  // 5. Genre Taxonomy & Booking Matrix (Matching Promoter Onboarding Form Genre Matrix)
  const [isPromoterGenresExpanded, setIsPromoterGenresExpanded] = useState(true);
  const [promoterGenres, setPromoterGenres] = useState<string[]>(() => {
    if (Array.isArray(userProfile.promoter_metadata?.genres)) {
      return userProfile.promoter_metadata.genres;
    }
    if (Array.isArray(userProfile.promoter_metadata?.genre_tags)) {
      return userProfile.promoter_metadata.genre_tags;
    }
    try {
      const savedGenres = readScopedStorageItem('nexus_promoter_genres', userProfile?.id);
      if (savedGenres) {
        const parsed = JSON.parse(savedGenres);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch (_) {}
    return [];
  });
  const [newGenreInput, setNewGenreInput] = useState('');
  const [targetBookingScopes, setTargetBookingScopes] = useState<string[]>(() => {
    if (Array.isArray(userProfile.promoter_metadata?.booking_scopes)) {
      return userProfile.promoter_metadata.booking_scopes;
    }
    return ['Local Support & Openers', 'Regional Touring Packages', 'All-Ages Community Showcases'];
  });

  // Subscription & Team states
  const [inviteEmail, setInviteEmail] = useState('');
  const [teamMembers, setTeamMembers] = useState<PromoterTeamMember[]>(() =>
    resolveInitialTeamMembers(userProfile)
  );

  // Re-hydrate cleanly whenever userProfile or its async promoter_metadata arrives/updates
  const lastHydratedSnapshotRef = useRef<string>('');
  const hydrationFingerprint = JSON.stringify({
    id: userProfile?.id || '',
    meta: userProfile?.promoter_metadata || null,
    agency: userProfile?.promoter_agency || '',
    brand: userProfile?.promoter_brand || '',
    name: userProfile?.promoter_name || '',
    region: userProfile?.promoter_region || '',
    bookingEmail: userProfile?.promoter_booking_email || '',
    logo: userProfile?.promoter_logo ?? null,
    cover: userProfile?.promoter_cover_image ?? null,
    currency: userProfile?.preferred_currency || '',
  });

  useEffect(() => {
    if (!userProfile) return;
    if (lastHydratedSnapshotRef.current === hydrationFingerprint) return;
    lastHydratedSnapshotRef.current = hydrationFingerprint;

    const meta = userProfile.promoter_metadata || {};
    const resolvedLogo = resolvePromoterLogo(userProfile);
    setPromoterLogo(resolvedLogo === PROMOTER_DEFAULT_AVATAR ? '' : resolvedLogo);
    setPromoterCoverImage(
      userProfile.promoter_cover_image !== undefined
        ? (userProfile.promoter_cover_image || '')
        : (meta.promoter_cover_image || meta.cover_url || meta.banner_url || '')
    );
    const hydratedOp = resolvePromoterOperatingConfig(userProfile);
    setOperatingModel(hydratedOp.operating_model);
    setHomeVenueName(hydratedOp.home_venue.home_venue_name);
    setHomeVenueAddress(hydratedOp.home_venue.home_address);
    setHomeVenueCity(hydratedOp.home_venue.home_city);
    setHomeVenueState(hydratedOp.home_venue.home_state);
    setHomeVenueCapacity(hydratedOp.home_venue.home_capacity > 0 ? String(hydratedOp.home_venue.home_capacity) : '');
    setHomeDoorsTime(hydratedOp.home_venue.doors_time || '19:00');
    setHomeProductionCost(
      hydratedOp.home_venue.default_production_cost > 0
        ? String(hydratedOp.home_venue.default_production_cost)
        : ''
    );
    setPromoterPipeline(meta.pipeline || 'subscription');
    setPromoterAgency(userProfile.promoter_agency || userProfile.promoter_brand || userProfile.promoter_name || meta.agency_name || meta.brand_name || meta.business_name || '');
    setPromoterTitle(meta.title || 'TALENT BUYER');
    setPromoterRegion(userProfile.promoter_region || meta.region || meta.target_region || meta.base_location || '');
    setPromoterPhone(meta.phone || '');
    setPromoterAdminEmail(meta.admin_email || userProfile.email || '');
    setPromoterBookingEmail(userProfile.promoter_booking_email || meta.booking_email || '');
    setPromoterVenueClass(meta.venue_class || 'Club');
    setPromoterCapacity(String(meta.capacity || meta.home_venue?.capacity || '350'));
    setPromoterCurrency(meta.currency || userProfile.preferred_currency || localePrefs.currency || 'USD');
    setPromoterInstagram(meta.instagram || '');
    setPromoterTwitter(meta.twitter || '');
    setPromoterWebsite(meta.website || meta.portfolio_link || '');
    setBio(meta.bio || (userProfile as any)?.promoter_bio || readScopedStorageItem('nexus_promoter_bio', userProfile?.id) || '');

    setPromoterLegalFullName(meta.legal_full_name || userProfile.name || '');
    setPromoterLegalEntityType(meta.legal_entity_type || 'LLC');
    setPromoterTaxId(meta.tax_id || '');
    setPromoterStreetAddress(meta.street_address || meta.home_venue?.address || '');
    setPromoterCity(meta.city || meta.home_venue?.city || '');
    setPromoterState(meta.state || meta.state_province || meta.home_venue?.state_province || '');
    setPromoterCountry(normalizeCountryCode(meta.country || meta.home_venue?.country || userProfile.country, 'US'));
    setPromoterTechRider(meta.tech_rider || meta.home_venue?.gear_provided || '');
    setPromoterSecurityMap(meta.security_map || meta.home_venue?.backline_requirements || '');
    setPromoterDeferTechSpecs(Boolean(meta.defer_tech_specs));
    setVenueProductionNotes(meta.venue_specs || meta.home_venue?.audio_requirements || '');

    setDealStructure(meta.deal_structure || 'DOOR_SPLIT');
    setDefaultGuarantee(String(meta.default_guarantee || '350'));
    setDefaultSplitPercentage(String(meta.default_split_percentage || '80'));
    setStandardHouseNut(String(meta.standard_house_nut || '150'));
    setMerchSplitPolicy(meta.merch_split_policy || '0% - Band Keeps 100% of Merch Sales');
    setOfferNotes(meta.offer_notes || meta.pricing_notes || '');

    if (Array.isArray(meta.genres)) {
      setPromoterGenres(meta.genres);
    } else if (Array.isArray(meta.genre_tags)) {
      setPromoterGenres(meta.genre_tags);
    }
    if (Array.isArray(meta.booking_scopes)) {
      setTargetBookingScopes(meta.booking_scopes);
    }
    setTeamMembers(resolveInitialTeamMembers(userProfile));
    setBookingPolicies(resolveInitialBookingPolicies(userProfile));
  }, [hydrationFingerprint]);

  const PLAN_LIMITS: Record<string, number> = {
    local_booking_agent: PROMOTER_BILLING_MATRIX.tiers.local_booking_agent.teamSeatLimit,
    regional_talent_buyer: PROMOTER_BILLING_MATRIX.tiers.regional_talent_buyer.teamSeatLimit,
    promoter_power: PROMOTER_BILLING_MATRIX.tiers.regional_talent_buyer.teamSeatLimit,
    enterprise_network: PROMOTER_BILLING_MATRIX.tiers.enterprise_network.teamSeatLimit,
    promoter_enterprise: PROMOTER_BILLING_MATRIX.tiers.enterprise_network.teamSeatLimit
  };

  const rawSubTier = userProfile?.sub_tier;
  const normalizedPaidTier: CanonicalPromoterTierId | null = rawSubTier
    ? (() => {
        const normalized = normalizePromoterTierKey(rawSubTier);
        if (
          normalized === 'local_booking_agent' ||
          normalized === 'regional_talent_buyer' ||
          normalized === 'enterprise_network'
        ) {
          return normalized;
        }
        return null;
      })()
    : null;
  const isPaidPromoterTier = Boolean(normalizedPaidTier);
  const activeTierId = normalizedPaidTier || 'local_booking_agent';
  const currentLimit = PLAN_LIMITS[activeTierId] || PROMOTER_BILLING_MATRIX.tiers.local_booking_agent.teamSeatLimit;
  const occupiedSeats = teamMembers.length;
  const isLimitReached = occupiedSeats >= currentLimit;

  const persistTeamMembers = async (updated: PromoterTeamMember[], successMessage: string) => {
    setTeamMembers(updated);
    try {
      writeScopedStorageItem('nexus_promoter_team_members', userProfile?.id, JSON.stringify(updated));
    } catch (_) {}
    await handleSavePromoterProfile({ team_members: updated }, { successMessage });
  };

  // Invite handling (persisted to Supabase promoter_metadata.team_members + scopedStorage)
  const handleInvite = async () => {
    if (isLimitReached) return;
    const cleanEmail = inviteEmail.trim();
    if (!cleanEmail) return;
    if (teamMembers.some((m) => m.email.toLowerCase() === cleanEmail.toLowerCase())) {
      showLocalToast(`${cleanEmail} is already listed on your promoter team.`);
      return;
    }
    
    const newMember: PromoterTeamMember = {
      id: `u${Date.now()}`,
      name: 'Pending Collaborator',
      email: cleanEmail,
      role: 'PROMOTER / CREW',
      status: 'invited',
      invited_at: new Date().toISOString(),
    };
    
    const updated = [...teamMembers, newMember];
    setInviteEmail('');
    await persistTeamMembers(updated, `✓ Invitation saved for ${cleanEmail}.`);
  };

  const handleRemove = async (id: string) => {
    const updated = teamMembers.filter(m => m.id !== id);
    await persistTeamMembers(updated, '✓ Collaborator removed from promoter team.');
  };

  const handleRoleChange = async (id: string, newRole: string) => {
    const updated = teamMembers.map(m => m.id === id ? { ...m, role: newRole } : m);
    await persistTeamMembers(updated, `✓ Updated member role to ${newRole}.`);
  };

  // Image Uploads
  const handleLocalImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      const reader = new FileReader();
      reader.onload = async (event) => {
        if (event.target?.result && typeof event.target.result === 'string') {
          try {
            const compressed = await compressImage(event.target.result, 256, 256, 0.75);
            const publicUrl = await uploadBase64ToStorage(compressed, 'community-bands', userProfile.id, 'promoter-avatar');
            setPromoterLogo(publicUrl);
            setUserProfile((prev: any) => ({ ...prev, promoter_logo: publicUrl }));
            const supabase = getSupabase();
            if (supabase && userProfile?.id) {
              const promoterId = userProfile?.promoter_id || userProfile?.registered_promoter_id || userProfile?.id;
              const { error: profileErr } = await executeWithSchemaResilience(
                async (payload) => supabase.from('profiles').update(payload).eq('id', userProfile.id),
                {
                  promoter_metadata: {
                    ...(userProfile?.promoter_metadata || {}),
                    promoter_logo: publicUrl,
                    logo_url: publicUrl
                  }
                }
              );
              if (profileErr) throw profileErr;
              if (promoterId) {
                const { error: promoterErr } = await executeWithSchemaResilience(
                  async (payload) => supabase.from('promoters').upsert(payload, { onConflict: 'id' }),
                  { id: promoterId, promoter_logo: publicUrl, logo_url: publicUrl }
                );
                if (promoterErr) console.warn('Promoter table logo sync warning:', promoterErr);
              }
            }
            showLocalToast('✓ Promoter emblem updated successfully.');
          } catch (err: any) {
            console.error('Avatar upload failed:', err);
            showLocalToast(`⚠️ Failed to upload emblem: ${err?.message || 'Storage or database error'}`);
          }
        }
      };
      reader.readAsDataURL(e.target.files[0]);
    }
  };

  const handleLocalCoverImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      const reader = new FileReader();
      reader.onload = async (event) => {
        if (event.target?.result && typeof event.target.result === 'string') {
          try {
            const compressed = await compressImage(event.target.result, 800, 450, 0.75);
            const publicUrl = await uploadBase64ToStorage(compressed, 'community-bands', userProfile.id, 'promoter-banner');
            setPromoterCoverImage(publicUrl);
            setUserProfile((prev: any) => ({ ...prev, promoter_cover_image: publicUrl }));
            // Persist to Supabase
            const supabase = getSupabase();
            if (supabase && userProfile?.id) {
              const promoterId = userProfile?.promoter_id || userProfile?.registered_promoter_id || userProfile?.id;
              const { error: profileErr } = await executeWithSchemaResilience(
                async (payload) => supabase.from('profiles').update(payload).eq('id', userProfile.id),
                {
                  promoter_metadata: {
                    ...(userProfile?.promoter_metadata || {}),
                    promoter_cover_image: publicUrl,
                    cover_url: publicUrl,
                    banner_url: publicUrl
                  }
                }
              );
              if (profileErr) throw profileErr;
              if (promoterId) {
                const { error: promoterErr } = await executeWithSchemaResilience(
                  async (payload) => supabase.from('promoters').upsert(payload, { onConflict: 'id' }),
                  { id: promoterId, promoter_cover_image: publicUrl, cover_url: publicUrl, banner_url: publicUrl }
                );
                if (promoterErr) console.warn('Promoter table banner sync warning:', promoterErr);
              }
            }
            showLocalToast('✓ Promoter cover banner updated successfully.');
          } catch (err: any) {
            console.error('Banner upload failed:', err);
            showLocalToast(`⚠️ Failed to upload cover banner: ${err?.message || 'Storage or database error'}`);
          }
        }
      };
      reader.readAsDataURL(e.target.files[0]);
    }
  };

  const handleSavePromoterProfile = async (
    overrides?: any,
    options?: { successMessage?: string }
  ): Promise<boolean> => {
    const pAgency = overrides?.promoter_agency !== undefined ? overrides.promoter_agency : (overrides?.agency_name !== undefined ? overrides.agency_name : promoterAgency);
    const pTitle = overrides?.promoter_title !== undefined ? overrides.promoter_title : (overrides?.title !== undefined ? overrides.title : promoterTitle);
    const pRegion = overrides?.promoter_region !== undefined ? overrides.promoter_region : (overrides?.region !== undefined ? overrides.region : promoterRegion);
    const pPhone = overrides?.promoter_phone !== undefined ? overrides.promoter_phone : (overrides?.phone !== undefined ? overrides.phone : promoterPhone);
    const pAdminEmail = overrides?.promoter_admin_email !== undefined ? overrides.promoter_admin_email : (overrides?.admin_email !== undefined ? overrides.admin_email : promoterAdminEmail);
    const pBookingEmail = overrides?.promoter_booking_email !== undefined ? overrides.promoter_booking_email : (overrides?.booking_email !== undefined ? overrides.booking_email : promoterBookingEmail);
    const pVenueClass = overrides?.promoter_venue_class !== undefined ? overrides.promoter_venue_class : (overrides?.venue_class !== undefined ? overrides.venue_class : promoterVenueClass);
    const pCapacity = overrides?.promoter_capacity !== undefined ? overrides.promoter_capacity : (overrides?.capacity !== undefined ? overrides.capacity : promoterCapacity);
    const pCurrency = overrides?.promoter_currency !== undefined ? overrides.promoter_currency : (overrides?.currency !== undefined ? overrides.currency : promoterCurrency);
    const pPipeline = overrides?.promoter_pipeline !== undefined ? overrides.promoter_pipeline : (overrides?.pipeline !== undefined ? overrides.pipeline : promoterPipeline);
    const pInstagram = overrides?.promoter_instagram !== undefined ? overrides.promoter_instagram : (overrides?.instagram !== undefined ? overrides.instagram : promoterInstagram);
    const pTwitter = overrides?.promoter_twitter !== undefined ? overrides.promoter_twitter : (overrides?.twitter !== undefined ? overrides.twitter : promoterTwitter);
    const pWebsite = overrides?.promoter_website !== undefined ? overrides.promoter_website : (overrides?.website !== undefined ? overrides.website : promoterWebsite);
    const pBio = overrides?.bio !== undefined ? overrides.bio : bio;
    const pLegalName = overrides?.legal_full_name !== undefined ? overrides.legal_full_name : promoterLegalFullName;
    const pLegalEntity = overrides?.legal_entity_type !== undefined ? overrides.legal_entity_type : promoterLegalEntityType;
    const pTaxId = overrides?.tax_id !== undefined ? overrides.tax_id : promoterTaxId;
    const pStreet = overrides?.street_address !== undefined ? overrides.street_address : promoterStreetAddress;
    const pCity = overrides?.city !== undefined ? overrides.city : promoterCity;
    const pState = overrides?.state !== undefined ? overrides.state : promoterState;
    const pCountry = overrides?.country !== undefined ? overrides.country : promoterCountry;
    const pTechRider = overrides?.tech_rider !== undefined ? overrides.tech_rider : promoterTechRider;
    const pSecurityMap = overrides?.security_map !== undefined ? overrides.security_map : promoterSecurityMap;
    const pDeferTech = overrides?.defer_tech_specs !== undefined ? overrides.defer_tech_specs : promoterDeferTechSpecs;
    const pVenueSpecs = overrides?.venue_specs !== undefined ? overrides.venue_specs : venueProductionNotes;
    const pDealStructure = overrides?.deal_structure !== undefined ? overrides.deal_structure : dealStructure;
    const pGuarantee = overrides?.default_guarantee !== undefined ? overrides.default_guarantee : defaultGuarantee;
    const pSplit = overrides?.default_split_percentage !== undefined ? overrides.default_split_percentage : defaultSplitPercentage;
    const pHouseNut = overrides?.standard_house_nut !== undefined ? overrides.standard_house_nut : standardHouseNut;
    const pMerchPolicy = overrides?.merch_split_policy !== undefined ? overrides.merch_split_policy : merchSplitPolicy;
    const pOfferNotes = overrides?.offer_notes !== undefined ? overrides.offer_notes : offerNotes;
    const pGenres = overrides?.genres !== undefined ? overrides.genres : promoterGenres;
    const pScopes = overrides?.booking_scopes !== undefined ? overrides.booking_scopes : targetBookingScopes;
    const pTeamMembers = overrides?.team_members !== undefined ? overrides.team_members : teamMembers;
    const pBookingPolicies = overrides?.booking_policies !== undefined ? overrides.booking_policies : bookingPolicies;
    const pLogo = overrides?.promoter_logo !== undefined ? overrides.promoter_logo : promoterLogo;
    const pCover = overrides?.promoter_cover_image !== undefined ? overrides.promoter_cover_image : promoterCoverImage;

    const pOperatingModel: PromoterOperatingModel =
      overrides?.operating_model !== undefined ? overrides.operating_model : operatingModel;
    const pHomeVenueName =
      overrides?.home_venue_name !== undefined ? overrides.home_venue_name : homeVenueName;
    const pHomeAddress =
      overrides?.home_address !== undefined ? overrides.home_address : (homeVenueAddress || pStreet);
    const pHomeCity =
      overrides?.home_city !== undefined ? overrides.home_city : (homeVenueCity || pCity);
    const pHomeState =
      overrides?.home_state !== undefined ? overrides.home_state : (homeVenueState || pState);
    const pHomeCapacityNum = Math.max(
      0,
      parseInt(
        String(
          overrides?.home_capacity !== undefined
            ? overrides.home_capacity
            : (homeVenueCapacity || pCapacity || '0')
        ),
        10
      ) || 0
    );
    const pHomeDoors =
      overrides?.home_doors_time !== undefined
        ? overrides.home_doors_time
        : (homeDoorsTime || '19:00');
    const pHomeProdCost = Math.max(
      0,
      Number(
        overrides?.home_production_cost !== undefined
          ? overrides.home_production_cost
          : (homeProductionCost || 0)
      ) || 0
    );

    const updatedHomeVenue = {
      name: pHomeVenueName.trim() || pAgency.trim() || 'Main Operating Venue',
      address: pHomeAddress.trim() || pStreet.trim(),
      city: pHomeCity.trim() || pCity.trim(),
      state: pHomeState.trim() || pState.trim(),
      state_province: pHomeState.trim() || pState.trim(),
      country: normalizeCountryCode(pCountry, 'US'),
      capacity: pHomeCapacityNum > 0 ? pHomeCapacityNum : (pCapacity ? (Number(pCapacity) || pCapacity) : undefined),
      doors_time: pHomeDoors.trim() || '19:00',
      default_production_cost: pHomeProdCost,
      gear_provided: pTechRider.trim(),
      audio_requirements: pVenueSpecs.trim() || pTechRider.trim(),
      backline_requirements: pSecurityMap.trim()
    };

    const hasLogoOverride = overrides?.promoter_logo !== undefined;
    const hasCoverOverride = overrides?.promoter_cover_image !== undefined;
    const resolvedLogo = hasLogoOverride ? overrides.promoter_logo : (pLogo !== '' ? pLogo : '');
    const resolvedCover = hasCoverOverride ? overrides.promoter_cover_image : (pCover !== '' ? pCover : '');

    // Keep global locale preferences synced with promoter default currency
    if (pCurrency) {
      updatePreferences({ currency: pCurrency as any });
    }

    const changedMetadataFields: Record<string, any> = {
      agency_name: pAgency.trim(),
      brand_name: pAgency.trim(),
      business_name: pAgency.trim(),
      promoter_name: pAgency.trim(),
      title: pTitle.trim(),
      region: pRegion.trim(),
      target_region: pRegion.trim(),
      phone: pPhone.trim(),
      admin_email: pAdminEmail.trim(),
      booking_email: pBookingEmail.trim(),
      venue_class: pVenueClass,
      ...(pCapacity ? { capacity: Number(pCapacity) || pCapacity } : {}),
      currency: pCurrency,
      pipeline: pPipeline,
      operating_model: pOperatingModel,
      home_venue_name: pHomeVenueName.trim(),
      home_address: pHomeAddress.trim(),
      home_city: pHomeCity.trim(),
      home_state: pHomeState.trim(),
      home_capacity: pHomeCapacityNum,
      home_doors_time: pHomeDoors.trim() || '19:00',
      home_production_cost: pHomeProdCost,
      instagram: pInstagram.trim(),
      twitter: pTwitter.trim(),
      website: pWebsite.trim(),
      bio: pBio.trim(),
      legal_full_name: pLegalName.trim(),
      legal_entity_type: pLegalEntity,
      tax_id: pTaxId.trim(),
      street_address: pStreet.trim(),
      city: pCity.trim(),
      state: pState.trim(),
      state_province: pState.trim(),
      country: normalizeCountryCode(pCountry, 'US'),
      tech_rider: pTechRider.trim(),
      security_map: pSecurityMap.trim(),
      defer_tech_specs: pDeferTech,
      venue_specs: pVenueSpecs.trim(),
      deal_structure: pDealStructure,
      default_guarantee: pGuarantee,
      default_split_percentage: pSplit,
      standard_house_nut: pHouseNut,
      merch_split_policy: pMerchPolicy,
      offer_notes: pOfferNotes.trim(),
      genres: pGenres,
      genre_tags: pGenres,
      booking_scopes: pScopes,
      team_members: pTeamMembers,
      booking_policies: pBookingPolicies,
      home_venue: updatedHomeVenue,
      ...(hasLogoOverride || resolvedLogo ? { promoter_logo: resolvedLogo, logo_url: resolvedLogo } : {}),
      ...(hasCoverOverride || resolvedCover ? { promoter_cover_image: resolvedCover, cover_url: resolvedCover, banner_url: resolvedCover } : {})
    };

    setUserProfile((prev: any) => ({
      ...prev,
      preferred_currency: pCurrency,
      promoter_agency: pAgency.trim(),
      promoter_brand: pAgency.trim(),
      promoter_name: pAgency.trim(),
      promoter_title: pTitle.trim(),
      promoter_region: pRegion.trim(),
      promoter_booking_email: pBookingEmail.trim(),
      promoter_logo: hasLogoOverride ? resolvedLogo : (pLogo !== undefined ? pLogo : prev?.promoter_logo),
      promoter_cover_image: hasCoverOverride ? resolvedCover : (pCover !== undefined ? pCover : prev?.promoter_cover_image),
      promoter_bio: pBio.trim(),
      promoter_metadata: {
        ...(prev?.promoter_metadata || {}),
        ...changedMetadataFields
      }
    }));

    try {
      writeScopedStorageItem('nexus_promoter_bio', userProfile?.id, pBio.trim());
      if (Array.isArray(pGenres)) {
        writeScopedStorageItem('nexus_promoter_genres', userProfile?.id, JSON.stringify(pGenres));
      }
      if (Array.isArray(pTeamMembers)) {
        writeScopedStorageItem('nexus_promoter_team_members', userProfile?.id, JSON.stringify(pTeamMembers));
      }
      if (pBookingPolicies) {
        writeScopedStorageItem('nexus_promoter_booking_policies', userProfile?.id, JSON.stringify(pBookingPolicies));
      }
      savePromoterOperatingConfigToStorage(userProfile?.id, {
        operating_model: pOperatingModel,
        home_venue: {
          home_venue_name: pHomeVenueName.trim(),
          home_address: pHomeAddress.trim(),
          home_city: pHomeCity.trim(),
          home_state: pHomeState.trim(),
          home_capacity: pHomeCapacityNum,
          doors_time: pHomeDoors.trim() || '19:00',
          default_production_cost: pHomeProdCost,
        },
      });
    } catch (_) {}

    const supabase = getSupabase();
    if (supabase && userProfile?.id) {
      setIsSavingProfile(true);
      try {
        const promoterId = userProfile?.promoter_id || userProfile?.registered_promoter_id || userProfile?.id;
        let remotePromoterMeta: Record<string, any> = {};
        try {
          const { data: remoteProfile } = await supabase
            .from('profiles')
            .select('promoter_metadata')
            .eq('id', userProfile.id)
            .maybeSingle();
          if (remoteProfile?.promoter_metadata && typeof remoteProfile.promoter_metadata === 'object' && !Array.isArray(remoteProfile.promoter_metadata)) {
            remotePromoterMeta = remoteProfile.promoter_metadata as Record<string, any>;
          }
        } catch (_) {}

        const mergedMetadata = {
          ...(userProfile?.promoter_metadata || {}),
          ...remotePromoterMeta,
          ...changedMetadataFields,
          home_venue: {
            ...(remotePromoterMeta?.home_venue || {}),
            ...updatedHomeVenue
          }
        };

        const { error: profileError } = await executeWithSchemaResilience(
          async (payload) => supabase.from('profiles').update(payload).eq('id', userProfile.id),
          {
            promoter_metadata: mergedMetadata,
            preferred_currency: pCurrency,
            ...(promoterId ? { promoter_id: promoterId } : {})
          }
        );

        if (profileError) {
          console.error('Promoter DB profile save failed:', profileError);
          showLocalToast(`⚠️ Failed to save promoter settings: ${profileError.message || 'Database write error'}`);
          return false;
        }

        if (promoterId) {
          const promotersPayload: Record<string, any> = {
            id: promoterId,
            user_id: userProfile.id,
            creator_id: userProfile.id,
            owner_id: userProfile.id,
            corporate_name: pAgency.trim() || null,
            ...(pAgency.trim() ? {
              brand_name: pAgency.trim(),
              agency_name: pAgency.trim(),
              promoter_name: pAgency.trim(),
              name: pAgency.trim(),
            } : {}),
            ...(pTitle.trim() ? { title: pTitle.trim() } : {}),
            ...(pRegion.trim() ? { region: pRegion.trim(), target_region: pRegion.trim() } : {}),
            ...(pPhone.trim() ? { phone: pPhone.trim() } : {}),
            ...(pAdminEmail.trim() ? { admin_email: pAdminEmail.trim() } : {}),
            ...(pBookingEmail.trim() ? { booking_email: pBookingEmail.trim() } : {}),
            venue_class: pVenueClass,
            ...(pCapacity ? { capacity: Number(pCapacity) || pCapacity } : {}),
            currency: pCurrency,
            pipeline: pPipeline,
            ...(pInstagram.trim() ? { instagram: pInstagram.trim() } : {}),
            ...(pTwitter.trim() ? { twitter: pTwitter.trim() } : {}),
            ...(pWebsite.trim() ? { website: pWebsite.trim() } : {}),
            ...(pBio.trim() ? { bio: pBio.trim(), description: pBio.trim() } : {}),
            genres: pGenres,
            ...(pStreet.trim() ? { street_address: pStreet.trim() } : {}),
            ...(pCity.trim() ? { city: pCity.trim() } : {}),
            ...(pState.trim() ? { state: pState.trim(), state_province: pState.trim() } : {}),
            country: normalizeCountryCode(pCountry, 'US'),
            ...(pTechRider.trim() ? { tech_rider: pTechRider.trim() } : {}),
            ...(pSecurityMap.trim() ? { security_map: pSecurityMap.trim() } : {}),
            defer_tech_specs: pDeferTech,
            home_venue: updatedHomeVenue,
            ...(hasLogoOverride || resolvedLogo ? { promoter_logo: resolvedLogo, logo_url: resolvedLogo } : {}),
            ...(hasCoverOverride || resolvedCover ? { promoter_cover_image: resolvedCover, cover_url: resolvedCover, banner_url: resolvedCover } : {})
          };

          const { error: promoterError } = await executeWithSchemaResilience(
            async (payload) => supabase.from('promoters').upsert(payload, { onConflict: 'id' }),
            promotersPayload
          );
          if (promoterError) {
            console.warn('Promoter table secondary upsert warning:', promoterError);
            showLocalToast(`⚠️ Saved profile, but public promoter record sync failed: ${promoterError.message || 'Please retry.'}`);
            return false;
          }
        }
      } catch (err: any) {
        console.error('Promoter settings save error:', err);
        showLocalToast(`⚠️ Failed to save promoter settings: ${err?.message || 'Unexpected error'}`);
        return false;
      } finally {
        setIsSavingProfile(false);
      }
    }

    showLocalToast(options?.successMessage || '✓ Promoter specifications updated successfully.');
    return true;
  };

  // Genre specialties presets
  const togglePromoterGenre = (genre: string) => {
    let updated: string[];
    if (promoterGenres.includes(genre)) {
      updated = promoterGenres.filter(x => x !== genre);
    } else {
      updated = [...promoterGenres, genre];
    }
    setPromoterGenres(updated);
    void handleSavePromoterProfile({ genres: updated });
  };

  const addCustomPromoterGenre = () => {
    if (!newGenreInput.trim()) return;
    const clean = newGenreInput.trim().toUpperCase();
    if (promoterGenres.includes(clean)) {
      showLocalToast('Genre already selected.');
      return;
    }
    const updated = [...promoterGenres, clean];
    setPromoterGenres(updated);
    setNewGenreInput('');
    void handleSavePromoterProfile({ genres: updated });
  };

  const toggleBookingScope = (scope: string) => {
    let updated: string[];
    if (targetBookingScopes.includes(scope)) {
      updated = targetBookingScopes.filter(s => s !== scope);
    } else {
      updated = [...targetBookingScopes, scope];
    }
    setTargetBookingScopes(updated);
    void handleSavePromoterProfile({ booking_scopes: updated });
  };

  const toggleSection = (section: string) => {
    setExpandedSection(prev => prev === section ? null : section);
  };

  return (
    <SettingsShell
      workspace="promoter"
      title="Promoter Portal Settings & Contracts"
      subtitle="Manage promoter workspace, venue specs & payout channels"
      onLogout={onLogout}
    >
      {/* PROFILE SETTINGS GROUP */}
      <SettingsShellGroup
        workspace="promoter"
        label="Profile Settings"
        description="Agency identity, operating model, deal defaults & payouts"
      >
        <div className="space-y-3">
          {/* 1. ACCORDION TAB: Promoter Profile & Media */}
          <div id="promoter-settings-profile_ab">
          <V2ExpandableCard 
            theme="yellow" 
            title="Promoter Profile & Media" 
            isExpanded={expandedSection === 'profile_ab'} 
            onToggle={() => toggleSection('profile_ab')}
          >
            <div className="p-5 space-y-8 text-left">
              
              {/* SECTION A: MEDIA ASSETS */}
              <SharedMediaUploaderGrid
                workspace="promoter"
                sectionHeading="Section A: Brand & Venue Media"
                avatarLabel="Promoter Emblem / Avatar"
                avatarUrl={promoterLogo}
                avatarAlt="Logo"
                avatarButtonLabel="Upload Emblem (PNG/JPG)"
                avatarInputId="promoter-avatar-uploader-acc"
                avatarPlaceholder={<Palette className="w-10 h-10 text-zinc-700 animate-pulse" />}
                onAvatarUpload={handleLocalImageUpload}
                onAvatarRemove={() => {
                  setPromoterLogo('');
                  void handleSavePromoterProfile(
                    { promoter_logo: '' },
                    { successMessage: '✓ Promoter emblem removed.' }
                  );
                }}
                bannerLabel="Promoter Cover Banner"
                bannerUrl={promoterCoverImage}
                bannerAlt="Banner"
                bannerButtonLabel="Upload Banner (Aspect 16:9)"
                bannerInputId="promoter-cover-uploader-acc"
                bannerPlaceholder={
                  <div className="flex flex-col items-center text-zinc-600 gap-1">
                    <Disc className="w-8 h-8 opacity-30 animate-spin" style={{ animationDuration: '10s' }} />
                    <span className="text-[8px] font-mono">[ NO BANNER LOADED ]</span>
                  </div>
                }
                onBannerUpload={handleLocalCoverImageUpload}
                onBannerRemove={() => {
                  setPromoterCoverImage('');
                  void handleSavePromoterProfile(
                    { promoter_cover_image: '' },
                    { successMessage: '✓ Promoter cover banner removed.' }
                  );
                }}
              />

              <hr className="border-zinc-900/60" />

              {/* SECTION B: AGENCY & VENUE SHOWCASE (MATCHING ONBOARDING FORM SECTION A) */}
              <div className="space-y-4">
                <h4 className="text-xs uppercase font-mono tracking-widest text-amber-400 font-bold border-b border-zinc-900 pb-2 flex items-center gap-2">
                  <span className="w-1.5 h-1.5 bg-amber-400 rounded-full animate-pulse" />
                  Section B: Agency &amp; Operating Identity
                </h4>

                {/* Promoter Operating Model Toggle */}
                <div className="space-y-3 text-left border-b border-zinc-900/80 pb-4 font-mono">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="text-[9.5px] uppercase tracking-widest text-amber-400 font-black">
                      Promoter Operating Model
                    </label>
                    <span className="text-[9px] uppercase tracking-wider text-zinc-400">
                      Adapts New Show forms &amp; Venue/Bar P&amp;L
                    </span>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                    {(
                      [
                        {
                          id: 'independent' as PromoterOperatingModel,
                          title: 'Independent / Roaming',
                          subtitle: 'Books across multiple rooms & cities',
                          detail: 'Keeps venue blank per show with Favorite Rooms quick-pick. Hides in-house Bar P&L.',
                        },
                        {
                          id: 'venue' as PromoterOperatingModel,
                          title: 'In-House / Single Venue',
                          subtitle: 'Owns or exclusively books one room',
                          detail: 'Auto-fills home venue details on every show/hold & unlocks Bar & Venue P&L.',
                        },
                        {
                          id: 'hybrid' as PromoterOperatingModel,
                          title: 'Hybrid',
                          subtitle: 'Home venue + occasional off-site dates',
                          detail: 'Defaults to home venue with a 1-tap Home / Off-Site toggle per show.',
                        },
                      ]
                    ).map((opt) => {
                      const active = operatingModel === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => {
                            setOperatingModel(opt.id);
                            void handleSavePromoterProfile(
                              { operating_model: opt.id },
                              { successMessage: `✓ Operating model set to ${opt.title}.` }
                            );
                          }}
                          className={`p-3 rounded-xl border text-left transition-all cursor-pointer flex flex-col gap-1 ${
                            active
                              ? 'bg-amber-500/12 border-amber-400/70 shadow-[0_0_14px_rgba(245,158,11,0.16)]'
                              : 'bg-[#090a0f] border-zinc-800/90 hover:border-zinc-700'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span
                              className={`text-[11px] font-black uppercase tracking-wider ${
                                active ? 'text-amber-300' : 'text-zinc-200'
                              }`}
                            >
                              {opt.title}
                            </span>
                            <span
                              className={`w-2.5 h-2.5 rounded-full border shrink-0 ${
                                active
                                  ? 'bg-amber-400 border-amber-300 shadow-[0_0_8px_rgba(245,158,11,0.7)]'
                                  : 'border-zinc-700 bg-transparent'
                              }`}
                            />
                          </div>
                          <span className="text-[10px] font-sans font-semibold text-zinc-300">
                            {opt.subtitle}
                          </span>
                          <span className="text-[10px] font-sans text-zinc-500 leading-snug">
                            {opt.detail}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  {/* Conditional Home Venue Defaults Section */}
                  {(operatingModel === 'venue' || operatingModel === 'hybrid') && (
                    <div className="mt-3 p-4 rounded-xl bg-[#090a0f] border border-amber-500/35 space-y-3.5">
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800/80 pb-2">
                        <div>
                          <div className="text-[10px] font-black uppercase tracking-widest text-amber-400">
                            Home Venue Defaults
                          </div>
                          <p className="text-[10px] font-sans text-zinc-400 mt-0.5">
                            Pre-populates new shows &amp; holds automatically{operatingModel === 'hybrid' ? ' unless switched to Off-Site.' : '.'}
                          </p>
                        </div>
                        <span className="text-[9px] uppercase tracking-wider text-emerald-400 font-bold">
                          Bar &amp; Venue P&amp;L Unlocked
                        </span>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        <div className="space-y-1 md:col-span-2">
                          <label className="text-[9px] uppercase tracking-widest text-zinc-400 font-bold">
                            Home Venue Name
                          </label>
                          <input
                            type="text"
                            value={homeVenueName}
                            onChange={(e) => setHomeVenueName(e.target.value)}
                            placeholder="e.g. The Obsidian Vault"
                            className="w-full bg-black border border-zinc-800 focus:border-amber-400 text-amber-200 px-3 py-2 rounded-lg focus:outline-none text-xs font-mono"
                          />
                        </div>

                        <div className="space-y-1 md:col-span-2">
                          <label className="text-[9px] uppercase tracking-widest text-zinc-400 font-bold">
                            Street Address
                          </label>
                          <input
                            type="text"
                            value={homeVenueAddress}
                            onChange={(e) => {
                              setHomeVenueAddress(e.target.value);
                              if (!promoterStreetAddress) setPromoterStreetAddress(e.target.value);
                            }}
                            placeholder="e.g. 412 Red River St"
                            className="w-full bg-black border border-zinc-800 focus:border-amber-400 text-zinc-200 px-3 py-2 rounded-lg focus:outline-none text-xs font-mono"
                          />
                        </div>

                        <div className="space-y-1">
                          <label className="text-[9px] uppercase tracking-widest text-zinc-400 font-bold">
                            City
                          </label>
                          <input
                            type="text"
                            value={homeVenueCity}
                            onChange={(e) => {
                              setHomeVenueCity(e.target.value);
                              if (!promoterCity) setPromoterCity(e.target.value);
                            }}
                            placeholder="e.g. Austin"
                            className="w-full bg-black border border-zinc-800 focus:border-amber-400 text-zinc-200 px-3 py-2 rounded-lg focus:outline-none text-xs font-mono"
                          />
                        </div>

                        <div className="space-y-1">
                          <label className="text-[9px] uppercase tracking-widest text-zinc-400 font-bold">
                            State / Province
                          </label>
                          <input
                            type="text"
                            value={homeVenueState}
                            onChange={(e) => {
                              setHomeVenueState(e.target.value);
                              if (!promoterState) setPromoterState(e.target.value);
                            }}
                            placeholder="e.g. TX"
                            className="w-full bg-black border border-zinc-800 focus:border-amber-400 text-zinc-200 px-3 py-2 rounded-lg focus:outline-none text-xs font-mono"
                          />
                        </div>

                        <div className="space-y-1">
                          <label className="text-[9px] uppercase tracking-widest text-zinc-400 font-bold">
                            Home Room Capacity
                          </label>
                          <input
                            type="number"
                            min={0}
                            value={homeVenueCapacity}
                            onChange={(e) => {
                              setHomeVenueCapacity(e.target.value);
                              setPromoterCapacity(e.target.value);
                            }}
                            placeholder="e.g. 350"
                            className="w-full bg-black border border-zinc-800 focus:border-amber-400 text-amber-300 px-3 py-2 rounded-lg focus:outline-none text-xs font-mono tabular-nums"
                          />
                        </div>

                        <div className="space-y-1">
                          <label className="text-[9px] uppercase tracking-widest text-zinc-400 font-bold">
                            Default Doors Time
                          </label>
                          <input
                            type="time"
                            value={homeDoorsTime}
                            onChange={(e) => setHomeDoorsTime(e.target.value || '19:00')}
                            style={{ colorScheme: 'dark' }}
                            className="w-full bg-black border border-zinc-800 focus:border-amber-400 text-amber-300 px-3 py-2 rounded-lg focus:outline-none text-xs font-mono"
                          />
                        </div>

                        <div className="space-y-1 md:col-span-2">
                          <label className="text-[9px] uppercase tracking-widest text-zinc-400 font-bold">
                            Default Room / House Production Cost ({getCurrencySymbol(promoterCurrency || localePrefs.currency)}, Optional)
                          </label>
                          <input
                            type="number"
                            min={0}
                            value={homeProductionCost}
                            onChange={(e) => setHomeProductionCost(e.target.value)}
                            placeholder="e.g. 250 (house FOH, lighting, sound tech)"
                            className="w-full bg-black border border-zinc-800 focus:border-amber-400 text-zinc-200 px-3 py-2 rounded-lg focus:outline-none text-xs font-mono tabular-nums"
                          />
                        </div>
                      </div>

                      <div className="flex justify-end pt-1">
                        <button
                          type="button"
                          onClick={() =>
                            handleSavePromoterProfile(undefined, {
                              successMessage: '✓ Home Venue Defaults saved.',
                            })
                          }
                          className="bg-amber-400 hover:bg-amber-300 text-black px-3.5 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-wider transition-all cursor-pointer flex items-center gap-1.5"
                        >
                          <Check className="w-3.5 h-3.5" />
                          <span>Save Home Venue Defaults</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                {/* Account Pipeline Toggle */}
                <div className="space-y-1.5 text-left border-b border-zinc-900/80 pb-3 font-mono">
                  <label className="text-[9px] uppercase tracking-widest text-zinc-400 font-bold block mb-1">
                    Operational Account Pipeline
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={() => setPromoterPipeline('subscription')}
                      className={`p-3 rounded-xl font-mono text-xs uppercase tracking-wider transition-all border flex items-center justify-center gap-2 cursor-pointer ${
                        promoterPipeline === 'subscription'
                          ? 'bg-yellow-500/10 text-yellow-400 border-yellow-500/40 font-bold shadow-[0_0_8px_rgba(234,179,8,0.2)]'
                          : 'bg-zinc-950 border-zinc-850 text-zinc-500 hover:border-zinc-700'
                      }`}
                    >
                      <span>🏢</span>
                      <span>VENUE / YEAR-ROUND AGENCY</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setPromoterPipeline('festival')}
                      className={`p-3 rounded-xl font-mono text-xs uppercase tracking-wider transition-all border flex items-center justify-center gap-2 cursor-pointer ${
                        promoterPipeline === 'festival'
                          ? 'bg-yellow-500/10 text-yellow-400 border-yellow-500/40 font-bold shadow-[0_0_8px_rgba(234,179,8,0.2)]'
                          : 'bg-zinc-950 border-zinc-850 text-zinc-500 hover:border-zinc-700'
                      }`}
                    >
                      <span>🎪</span>
                      <span>ANNUAL FESTIVAL OPERATOR</span>
                    </button>
                  </div>
                  <p className="text-[10px] text-zinc-400 font-sans leading-normal mt-1.5">
                    {promoterPipeline === 'subscription'
                      ? 'Configured for year-round venues, nightclubs, or active booking agencies with calendar planning grids and routing engines.'
                      : 'Configured for standalone annual festivals, seasonal outdoor series, and multi-day showcases with dedicated ticketing manifests.'}
                  </p>
                </div>
                
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-2 font-mono">
                  <div className="space-y-1 text-left md:col-span-2">
                    <label className="text-[9px] uppercase tracking-widest text-zinc-400 font-bold">Booking Agency / Production Name</label>
                    <input
                      type="text"
                      className="w-full bg-[#090b0e] border border-zinc-900 text-yellow-400 px-3 py-2 rounded focus:outline-none focus:border-yellow-500 text-xs font-mono"
                      value={promoterAgency}
                      onChange={(e) => setPromoterAgency(e.target.value)}
                      placeholder="ENTER BOOKING AGENCY OR VENUE PRODUCTION"
                    />
                  </div>
                  
                  <div className="space-y-1 text-left">
                    <label className="text-[9px] uppercase tracking-widest text-zinc-400 font-bold">My Title / Role</label>
                    <input
                      type="text"
                      className="w-full bg-[#090b0e] border border-zinc-900 text-zinc-200 px-3 py-2 rounded focus:outline-none focus:border-yellow-500 text-xs font-mono"
                      value={promoterTitle}
                      onChange={(e) => setPromoterTitle(e.target.value)}
                      placeholder="e.g. TALENT BUYER, OWNER, Lead Booker"
                    />
                  </div>
                  
                  <div className="space-y-1 text-left">
                    <label className="text-[9px] uppercase tracking-widest text-zinc-400 font-bold">Promoting Jurisdiction / Region</label>
                    <input
                      type="text"
                      className="w-full bg-[#090b0e] border border-zinc-900 text-zinc-200 px-3 py-2 rounded focus:outline-none focus:border-yellow-500 text-xs font-mono"
                      value={promoterRegion}
                      onChange={(e) => setPromoterRegion(e.target.value)}
                      placeholder="e.g. Midwest US, Bavaria, UK Midlands"
                    />
                  </div>

                  <div className="space-y-1 text-left">
                    <label className="text-[9px] uppercase tracking-widest text-zinc-400 font-bold">Admin Phone Number</label>
                    <input
                      type="text"
                      className="w-full bg-[#090b0e] border border-zinc-900 text-zinc-200 px-3 py-2 rounded focus:outline-none focus:border-yellow-500 text-xs font-mono"
                      value={promoterPhone}
                      onChange={(e) => setPromoterPhone(e.target.value)}
                      placeholder="+1 / +44 / +49..."
                    />
                  </div>

                  <div className="space-y-1 text-left">
                    <label className="text-[9px] uppercase tracking-widest text-zinc-400 font-bold">Administrative Email</label>
                    <input
                      type="email"
                      className="w-full bg-[#090b0e] border border-zinc-900 text-zinc-200 px-3 py-2 rounded focus:outline-none focus:border-yellow-500 text-xs font-mono"
                      value={promoterAdminEmail}
                      onChange={(e) => setPromoterAdminEmail(e.target.value)}
                      placeholder="e.g. admin@agency.com"
                    />
                  </div>

                  <div className="space-y-1 text-left md:col-span-2">
                    <label className="text-[9px] uppercase tracking-widest text-zinc-400 font-bold">Booking Submissions Email</label>
                    <input
                      type="email"
                      className="w-full bg-[#090b0e] border border-zinc-900 text-zinc-200 px-3 py-2 rounded focus:outline-none focus:border-yellow-500 text-xs font-mono"
                      value={promoterBookingEmail}
                      onChange={(e) => setPromoterBookingEmail(e.target.value)}
                      placeholder="e.g. booking@agency.com"
                    />
                  </div>

                  <div className="space-y-1 text-left">
                    <label className="text-[9px] uppercase tracking-widest text-zinc-400 font-bold">Venue Classification</label>
                    <select
                      className="w-full bg-[#090b0e] border border-zinc-900 text-zinc-200 px-3 py-2 rounded focus:outline-none focus:border-yellow-500 text-xs font-mono uppercase"
                      value={promoterVenueClass}
                      onChange={(e) => setPromoterVenueClass(e.target.value)}
                    >
                      <option value="Club">CLUB</option>
                      <option value="Theater">THEATER</option>
                      <option value="Arena">ARENA</option>
                      <option value="Festival">FESTIVAL</option>
                      <option value="Outdoor">OUTDOOR STAGE</option>
                    </select>
                  </div>

                  <div className="space-y-1 text-left">
                    <label className="text-[9px] uppercase tracking-widest text-zinc-400 font-bold">Venue Capacity</label>
                    <input
                      type="text"
                      className="w-full bg-[#090b0e] border border-zinc-900 text-zinc-200 px-3 py-2 rounded focus:outline-none focus:border-yellow-500 text-xs font-mono"
                      value={promoterCapacity}
                      onChange={(e) => setPromoterCapacity(e.target.value)}
                      placeholder="e.g. 350, 1500"
                    />
                  </div>

                  <div className="space-y-1 text-left md:col-span-2">
                    <label className="text-[9px] uppercase tracking-widest text-zinc-400 font-bold">Default Settlement Currency</label>
                    <select
                      className="w-full bg-[#090a0f] border border-zinc-900 text-zinc-200 px-3 py-2 rounded focus:outline-none focus:border-amber-500 text-xs font-mono uppercase"
                      value={promoterCurrency}
                      onChange={(e) => {
                        const nextCurrency = e.target.value;
                        setPromoterCurrency(nextCurrency);
                        updatePreferences({ currency: nextCurrency as any });
                      }}
                    >
                      {SUPPORTED_CURRENCIES.map((c) => (
                        <option key={c.code} value={c.code}>{c.code} ({c.symbol} {c.label})</option>
                      ))}
                    </select>
                  </div>

                  {/* Socials & Website Links Toggle */}
                  <div className="md:col-span-2 border border-zinc-900 rounded-xl p-3.5 bg-zinc-950/40">
                    <div 
                      className="flex items-center justify-between cursor-pointer group"
                      onClick={() => setPromoterSocialOpen(!promoterSocialOpen)}
                    >
                      <span className="text-[9px] font-mono font-bold text-zinc-400 uppercase tracking-widest flex items-center gap-1.5">
                        <Globe className="w-3.5 h-3.5 text-yellow-500" />
                        <span>Official Social Channels & Public Website</span>
                      </span>
                      <span className="text-zinc-500 text-[10px] group-hover:text-yellow-500 transition-colors">
                        {promoterSocialOpen ? '▼ [ COLLAPSE ]' : '▶ [ EXPAND ]'}
                      </span>
                    </div>

                    {promoterSocialOpen && (
                      <div className="mt-3.5 space-y-3 pt-3 border-t border-zinc-900">
                        <div className="space-y-1 text-left">
                          <label className="text-[8.5px] uppercase tracking-wider text-zinc-500 font-bold">Instagram Handle</label>
                          <input 
                            type="text" 
                            placeholder="@HANDLE"
                            value={promoterInstagram}
                            onChange={(e) => setPromoterInstagram(e.target.value)}
                            className="w-full bg-[#090b0e] border border-zinc-900 text-zinc-200 px-3 py-2 rounded focus:outline-none focus:border-yellow-500 text-xs font-mono"
                          />
                        </div>
                        <div className="space-y-1 text-left">
                          <label className="text-[8.5px] uppercase tracking-wider text-zinc-500 font-bold">Twitter / X Handle</label>
                          <input 
                            type="text" 
                            placeholder="@HANDLE"
                            value={promoterTwitter}
                            onChange={(e) => setPromoterTwitter(e.target.value)}
                            className="w-full bg-[#090b0e] border border-zinc-900 text-zinc-200 px-3 py-2 rounded focus:outline-none focus:border-yellow-500 text-xs font-mono"
                          />
                        </div>
                        <div className="space-y-1 text-left">
                          <label className="text-[8.5px] uppercase tracking-wider text-zinc-500 font-bold">Official Website URL</label>
                          <input 
                            type="url" 
                            placeholder="HTTPS://DOMAIN.COM"
                            value={promoterWebsite}
                            onChange={(e) => setPromoterWebsite(e.target.value)}
                            className="w-full bg-[#090b0e] border border-zinc-900 text-zinc-200 px-3 py-2 rounded focus:outline-none focus:border-yellow-500 text-xs font-mono"
                          />
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="space-y-1 text-left md:col-span-2">
                    <label className="text-[9px] uppercase tracking-widest text-zinc-400 font-bold">Biography & Agency Overview Summary</label>
                    <textarea
                      rows={3}
                      className="w-full bg-[#090b0e] border border-zinc-900 text-zinc-200 px-3 py-2 rounded focus:outline-none focus:border-yellow-500 text-xs font-sans leading-relaxed"
                      value={bio}
                      onChange={(e) => setBio(e.target.value)}
                      placeholder="Give a brief summary of your promoter background, booking history, venue affiliations, and subcultural specialties..."
                    />
                  </div>
                </div>

                <div className="pt-2 flex justify-end">
                  <button
                    type="button"
                    onClick={() => handleSavePromoterProfile()}
                    className="bg-yellow-500 hover:bg-yellow-400 text-black px-4 py-2 rounded-lg text-[10px] font-black uppercase font-mono tracking-wider transition-all cursor-pointer shadow-[0_0_15px_rgba(234,179,8,0.25)] flex items-center gap-1.5"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>Save Agency Specifications</span>
                  </button>
                </div>
              </div>

            </div>
          </V2ExpandableCard>
          </div>

          {/* 2. ACCORDION TAB: Tax Hygiene & Venue Specifications */}
          <V2ExpandableCard 
            theme="yellow" 
            title="Tax Hygiene & Venue Specifications" 
            isExpanded={expandedSection === 'profile_c'} 
            onToggle={() => toggleSection('profile_c')}
          >
            <div className="p-5 space-y-6 text-left">
              <div className="space-y-1.5">
                <span className="text-[9px] font-mono font-bold uppercase tracking-wider text-yellow-400 block">
                  Legal Entity, Tax Verification & Venue Production Coordinates
                </span>
                <p className="text-[10.5px] text-zinc-400 leading-normal font-sans">
                  Configure tax reporting entities and physical venue infrastructure specifications. These technical production links and house specifications automatically populate rider agreements and incoming tour routing sheets.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-5 pt-1 font-mono">
                <div className="space-y-1.5 text-left md:col-span-2">
                  <label className="text-[9px] uppercase tracking-widest text-zinc-400 font-bold">Legal Full Name</label>
                  <input
                    type="text"
                    className="w-full bg-[#090b0e] border border-zinc-900 text-zinc-200 px-3 py-2 rounded focus:outline-none focus:border-yellow-500 text-xs font-mono"
                    value={promoterLegalFullName}
                    onChange={(e) => setPromoterLegalFullName(e.target.value)}
                    placeholder="LEGAL FULL NAME"
                  />
                </div>

                {(() => {
                  const taxCfg = getCountryTaxConfig(promoterCountry);
                  return (
                    <>
                      <div className="space-y-1.5 text-left">
                        <label className="text-[9px] uppercase tracking-widest text-zinc-400 font-bold">{taxCfg.entityTypeLabel}</label>
                        <select
                          className="w-full bg-[#090b0e] border border-zinc-900 text-zinc-200 px-3 py-2 rounded focus:outline-none focus:border-yellow-500 text-xs font-mono uppercase"
                          value={promoterLegalEntityType}
                          onChange={(e) => setPromoterLegalEntityType(e.target.value)}
                        >
                          {taxCfg.entityOptions.map((opt) => (
                            <option key={opt.value} value={opt.value}>{opt.label}</option>
                          ))}
                        </select>
                      </div>

                      <div className="space-y-1.5 text-left">
                        <label className="text-[9px] uppercase tracking-widest text-zinc-400 font-bold">{taxCfg.taxIdLabel}</label>
                        <input
                          type="text"
                          className="w-full bg-[#090b0e] border border-zinc-900 text-zinc-200 px-3 py-2 rounded focus:outline-none focus:border-yellow-500 text-xs font-mono"
                          value={promoterTaxId}
                          onChange={(e) => setPromoterTaxId(e.target.value)}
                          placeholder={taxCfg.taxIdPlaceholder}
                        />
                      </div>
                    </>
                  );
                })()}

                <div className="space-y-1.5 text-left md:col-span-2">
                  <label className="text-[9px] uppercase tracking-widest text-zinc-400 font-bold">Venue Operational Street Address</label>
                  <input
                    type="text"
                    className="w-full bg-[#090b0e] border border-zinc-900 text-zinc-200 px-3 py-2 rounded focus:outline-none focus:border-yellow-500 text-xs font-mono"
                    value={promoterStreetAddress}
                    onChange={(e) => setPromoterStreetAddress(e.target.value)}
                    placeholder="Venue Operational Street Address"
                  />
                </div>

                <div className="space-y-1.5 text-left">
                  <label className="text-[9px] uppercase tracking-widest text-zinc-400 font-bold">City</label>
                  <input
                    type="text"
                    className="w-full bg-[#090b0e] border border-zinc-900 text-zinc-200 px-3 py-2 rounded focus:outline-none focus:border-yellow-500 text-xs font-mono"
                    value={promoterCity}
                    onChange={(e) => setPromoterCity(e.target.value)}
                    placeholder="City (e.g. Austin / Berlin / London)"
                  />
                </div>

                <div className="space-y-1.5 text-left">
                  <label className="text-[9px] uppercase tracking-widest text-zinc-400 font-bold">State / Province / Region</label>
                  {isUnitedStatesCountry(promoterCountry) ? (
                    <select
                      className="w-full bg-[#090b0e] border border-zinc-900 text-zinc-200 px-3 py-2 rounded focus:outline-none focus:border-yellow-500 text-xs font-mono"
                      value={promoterState}
                      onChange={(e) => setPromoterState(e.target.value)}
                    >
                      <option value="">SELECT STATE...</option>
                      {US_STATES.map((st) => (
                        <option key={st.code} value={st.code}>{st.name.toUpperCase()} ({st.code})</option>
                      ))}
                    </select>
                  ) : (
                    <input
                      type="text"
                      className="w-full bg-[#090b0e] border border-zinc-900 text-zinc-200 px-3 py-2 rounded focus:outline-none focus:border-yellow-500 text-xs font-mono"
                      value={promoterState}
                      onChange={(e) => setPromoterState(e.target.value)}
                      placeholder="Province / Region / County (Opt.)"
                    />
                  )}
                </div>

                <div className="space-y-1.5 text-left md:col-span-2">
                  <label className="text-[9px] uppercase tracking-widest text-zinc-400 font-bold">Country</label>
                  <select
                    className="w-full bg-[#090b0e] border border-zinc-900 text-zinc-200 px-3 py-2 rounded focus:outline-none focus:border-yellow-500 text-xs font-mono"
                    value={normalizeCountryCode(promoterCountry, 'US')}
                    onChange={(e) => {
                      const next = normalizeCountryCode(e.target.value, 'US');
                      const wasUs = isUnitedStatesCountry(promoterCountry);
                      const isNowUs = isUnitedStatesCountry(next);
                      setPromoterCountry(next);
                      if (wasUs !== isNowUs) setPromoterState('');
                    }}
                  >
                    {COUNTRIES.map((c) => (
                      <option key={c.code} value={c.code}>{c.name.toUpperCase()}</option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5 text-left md:col-span-2">
                  <label className="text-[9px] uppercase tracking-widest text-zinc-400 font-bold">Tech Rider Document Link / URL</label>
                  <input
                    type="text"
                    className="w-full bg-[#090b0e] border border-zinc-900 text-zinc-200 px-3 py-2 rounded focus:outline-none focus:border-yellow-500 text-xs font-mono"
                    value={promoterTechRider}
                    onChange={(e) => setPromoterTechRider(e.target.value)}
                    placeholder="HTTPS://DRIVE.GOOGLE.COM/FILE/... or N/A"
                  />
                </div>

                <div className="space-y-1.5 text-left md:col-span-2">
                  <label className="text-[9px] uppercase tracking-widest text-zinc-400 font-bold">Security Map Document Link / URL</label>
                  <input
                    type="text"
                    className="w-full bg-[#090b0e] border border-zinc-900 text-zinc-200 px-3 py-2 rounded focus:outline-none focus:border-yellow-500 text-xs font-mono"
                    value={promoterSecurityMap}
                    onChange={(e) => setPromoterSecurityMap(e.target.value)}
                    placeholder="HTTPS://DRIVE.GOOGLE.COM/FILE/... or N/A"
                  />
                </div>

                <div className="md:col-span-2 pt-1">
                  <label className="w-full p-3 rounded-xl border bg-zinc-950/60 border-zinc-850 text-zinc-400 flex items-center gap-2.5 cursor-pointer hover:border-zinc-700 transition-colors">
                    <input 
                      type="checkbox" 
                      checked={Boolean(promoterDeferTechSpecs)}
                      onChange={(e) => setPromoterDeferTechSpecs(e.target.checked)}
                      className="w-3.5 h-3.5 accent-yellow-500 rounded border-zinc-700 cursor-pointer"
                    />
                    <span className="text-[10px] font-mono font-bold text-zinc-300">DEFER DETAILED TECHNICAL SPECIFICATIONS</span>
                  </label>
                </div>

                <div className="space-y-1.5 text-left md:col-span-2">
                  <label className="text-[9px] uppercase tracking-widest text-zinc-400 font-bold">In-House Audio, PA, Lighting & Staging Specifications</label>
                  <textarea
                    rows={3}
                    className="w-full bg-[#090b0e] border border-zinc-900 text-zinc-200 px-3 py-2 rounded focus:outline-none focus:border-yellow-500 text-xs font-sans leading-relaxed"
                    value={venueProductionNotes}
                    onChange={(e) => setVenueProductionNotes(e.target.value)}
                    placeholder="List house FOH console, stage dimensions, monitor wedges, sub arrays, lighting rig details, and backline provided..."
                  />
                </div>
              </div>

              <div className="pt-2 flex justify-end font-mono">
                <button
                  type="button"
                  onClick={() => handleSavePromoterProfile()}
                  className="bg-yellow-500 hover:bg-yellow-400 text-black px-4 py-2 rounded-lg text-[10px] font-black uppercase tracking-wider transition-all cursor-pointer shadow-md shadow-yellow-500/10 flex items-center gap-1.5"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>Save Venue Specifications</span>
                </button>
              </div>
            </div>
          </V2ExpandableCard>

          {/* 3. ACCORDION TAB: Standard Offer Defaults */}
          <V2ExpandableCard 
            theme="yellow" 
            title="Standard Offer Defaults" 
            isExpanded={expandedSection === 'profile_d'} 
            onToggle={() => toggleSection('profile_d')}
          >
            <div className="p-5 space-y-6 text-left">
              <div className="space-y-1.5 font-mono">
                <span className="text-[9px] font-mono font-bold uppercase tracking-wider text-yellow-400 block">Standard Booking Deal & Split Matrix</span>
                <p className="text-[10px] text-zinc-400 font-sans leading-normal">
                  Configure default payment models, door revenue splits, house nut deductions, and rider policies automatically attached to generated artist contracts and gig offers.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-5 pt-1 font-mono">
                <div className="space-y-2">
                  <label className="text-[9px] uppercase tracking-widest text-zinc-400 font-bold">Default Deal Structure Format</label>
                  <select
                    className="w-full bg-[#090b0e] border border-zinc-900 text-zinc-200 px-3 py-2 rounded focus:outline-none focus:border-yellow-500 text-xs uppercase"
                    value={dealStructure}
                    onChange={(e) => setDealStructure(e.target.value)}
                  >
                    <option value="DOOR_SPLIT">Door Split % (After Production Expenses)</option>
                    <option value="GUARANTEE_PLUS_BONUS">Fixed Guarantee + Door Bonus</option>
                    <option value="FLAT_GUARANTEE">Flat Guaranteed Payout</option>
                    <option value="VERSUS_DEAL">Versus Deal (Guarantee vs % whichever higher)</option>
                  </select>
                </div>

                <div className="space-y-2">
                  <label className="text-[9px] uppercase tracking-widest text-zinc-400 font-bold">Standard Base Guarantee ({promoterCurrency || localePrefs.currency})</label>
                  <input
                    type="text"
                    className="w-full bg-[#090b0e] border border-zinc-900 text-zinc-200 px-3 py-2 rounded focus:outline-none focus:border-yellow-500 text-xs font-mono"
                    value={defaultGuarantee}
                    onChange={(e) => setDefaultGuarantee(e.target.value)}
                    placeholder="e.g. 350"
                  />
                </div>

                <div className="space-y-2">
                  <label className="text-[9px] uppercase tracking-widest text-zinc-400 font-bold">Default Band Door Split Percentage (%)</label>
                  <input
                    type="text"
                    className="w-full bg-[#090b0e] border border-zinc-900 text-zinc-200 px-3 py-2 rounded focus:outline-none focus:border-yellow-500 text-xs font-mono"
                    value={defaultSplitPercentage}
                    onChange={(e) => setDefaultSplitPercentage(e.target.value)}
                    placeholder="e.g. 80"
                  />
                </div>

                <div className="space-y-2">
                  <label className="text-[9px] uppercase tracking-widest text-zinc-400 font-bold">Standard House Nut / Production Fee ({promoterCurrency || localePrefs.currency})</label>
                  <input
                    type="text"
                    className="w-full bg-[#090b0e] border border-zinc-900 text-zinc-200 px-3 py-2 rounded focus:outline-none focus:border-yellow-500 text-xs font-mono"
                    value={standardHouseNut}
                    onChange={(e) => setStandardHouseNut(e.target.value)}
                    placeholder="e.g. 150"
                  />
                </div>

                <div className="space-y-2 md:col-span-2">
                  <label className="text-[9px] uppercase tracking-widest text-zinc-400 font-bold">Merch Commission Policy</label>
                  <select
                    className="w-full bg-[#090b0e] border border-zinc-900 text-zinc-200 px-3 py-2 rounded focus:outline-none focus:border-yellow-500 text-xs uppercase"
                    value={merchSplitPolicy}
                    onChange={(e) => setMerchSplitPolicy(e.target.value)}
                  >
                    <option value="0% - Band Keeps 100% of Merch Sales">0% - Band Keeps 100% of Merch Sales</option>
                    <option value="10% - Soft Goods Only">10% - Soft Goods Only (Apparel/Posters)</option>
                    <option value="15% - Standard Hall Fee (Venue Sells)">15% - Standard Hall Fee (Venue Staffs Counter)</option>
                    <option value="20% - Full Venue POS Operation">20% - Full Venue POS Operation</option>
                  </select>
                </div>

                <div className="space-y-2 md:col-span-2">
                  <label className="text-[9px] uppercase tracking-widest text-zinc-400 font-bold">Hospitality, Buyouts & Curfew Terms</label>
                  <textarea
                    rows={2}
                    className="w-full bg-[#090b0e] border border-zinc-900 text-zinc-200 px-3 py-2 rounded focus:outline-none focus:border-yellow-500 text-xs font-sans leading-relaxed"
                    value={offerNotes}
                    onChange={(e) => setOfferNotes(e.target.value)}
                    placeholder={`e.g. Includes 2 hot meal buyouts (${getCurrencySymbol(promoterCurrency || localePrefs.currency)}25/each), 2 cases water, 1 case local beer. Strict 23:30 sound curfew.`}
                  />
                </div>
              </div>

              <div className="pt-2 flex justify-end font-mono">
                <button
                  type="button"
                  onClick={() => handleSavePromoterProfile()}
                  className="bg-yellow-500 hover:bg-yellow-400 text-black px-4 py-2 rounded-lg text-[10px] font-black uppercase tracking-wider transition-all cursor-pointer shadow-md shadow-yellow-500/10 flex items-center gap-1.5"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>Save Offer Defaults</span>
                </button>
              </div>
            </div>
          </V2ExpandableCard>

          {/* 4. ACCORDION TAB: Genre & Booking Preferences */}
          <V2ExpandableCard 
            theme="yellow" 
            title="Genre & Booking Preferences" 
            isExpanded={expandedSection === 'profile_e'} 
            onToggle={() => toggleSection('profile_e')}
          >
            <div className="p-5 space-y-6 text-left">
              
              {/* TARGET BOOKING RADIUS & SCOPE */}
              <div className="space-y-3 font-mono">
                <span className="text-[9.5px] uppercase font-mono tracking-widest text-yellow-400 font-bold border-b border-zinc-900 pb-2 flex items-center gap-1.5">
                  <span className="w-1.5 h-1.5 bg-yellow-400 rounded-full animate-pulse" />
                  Booking Scope & Talent Routing Priorities
                </span>
                <p className="text-[10px] text-zinc-400 font-sans">
                  Select your primary booking priorities to optimize automated routing recommendations and tour package proposals.
                </p>

                <div className="flex flex-wrap gap-2 pt-1 font-mono">
                  {[
                    'Local Support & Openers',
                    'Regional Touring Packages',
                    'National Co-Headliners',
                    'International Festival Routing',
                    'All-Ages Community Showcases',
                    'Late-Night 21+ Club Shows'
                  ].map((scope, idx) => {
                    const selected = targetBookingScopes.includes(scope);
                    return (
                      <button
                        key={`scope-${idx}`}
                        type="button"
                        onClick={() => toggleBookingScope(scope)}
                        className={`px-3 py-1.5 border rounded-xl text-[10px] font-black uppercase transition-all flex items-center gap-1.5 cursor-pointer ${
                          selected
                            ? 'bg-yellow-950/20 border-yellow-500/40 text-yellow-400 shadow shadow-yellow-500/20'
                            : 'bg-zinc-950 border-zinc-900 text-zinc-550 hover:text-zinc-400'
                        }`}
                      >
                        {selected ? '●' : '○'} {scope}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* GENRE TAXONOMY MATRIX (MATCHING ONBOARDING FORM) */}
              <div className="space-y-3 pt-3 border-t border-zinc-900/70 font-mono">
                <div 
                  className="flex items-center justify-between cursor-pointer group"
                  onClick={() => setIsPromoterGenresExpanded(!isPromoterGenresExpanded)}
                >
                  <div>
                    <label className="block text-[9.5px] font-mono tracking-wider text-yellow-500 font-bold uppercase cursor-pointer">
                      Genre Taxonomy Matrix ({promoterGenres.length} Selected)
                    </label>
                    <div className="text-[8px] font-mono text-zinc-500 uppercase mt-0.5">
                      [ SELECT PRIMARY SONIC CLUSTERS FOR BOOKING & ROUTING DISPATCH ]
                    </div>
                  </div>
                  <span className="text-zinc-500 text-[10px] group-hover:text-yellow-500 transition-colors">
                    {isPromoterGenresExpanded ? '▼ [ COLLAPSE ]' : '▶ [ EXPAND ]'}
                  </span>
                </div>

                {isPromoterGenresExpanded && (
                  <div className="mt-3 space-y-3">
                    {GENRE_CLUSTERS.map((cluster, clusterIdx) => (
                      <div key={`promoter-settings-cluster-${clusterIdx}-${cluster.name}`} className="bg-zinc-950/50 border border-zinc-850/80 rounded-xl p-3">
                        <div className="text-[8.5px] font-mono font-bold text-zinc-400 mb-2 uppercase tracking-widest flex items-center justify-between">
                          <span>{cluster.name}</span>
                          <span className="text-zinc-600 text-[8px]">
                            {cluster.genres.filter(g => promoterGenres.includes(g)).length} Active
                          </span>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {cluster.genres.map((genre, gIdx) => {
                            const isSelected = promoterGenres.includes(genre);
                            return (
                              <button
                                key={`promoter-settings-cluster-${clusterIdx}-genre-${gIdx}-${genre}`}
                                type="button"
                                onClick={(e) => {
                                  e.preventDefault();
                                  togglePromoterGenre(genre);
                                }}
                                className={`text-[8.5px] font-mono px-2 py-1 rounded-lg border transition-colors cursor-pointer ${
                                  isSelected
                                    ? 'bg-yellow-500/10 text-yellow-400 border-yellow-500/40 shadow-[0_0_8px_rgba(234,179,8,0.25)] font-bold'
                                    : 'bg-zinc-950 border-zinc-800 text-zinc-500 hover:border-zinc-700 hover:text-zinc-400'
                                }`}
                              >
                                {genre}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                <div className="flex gap-3 pt-3 font-mono">
                  <input
                    type="text"
                    className="flex-grow bg-[#090b0e] border border-zinc-900 text-zinc-200 px-3 py-2 rounded-xl focus:outline-none focus:border-yellow-500 text-xs"
                    placeholder="Add custom musical subgenre affinity..."
                    value={newGenreInput}
                    onChange={(e) => setNewGenreInput(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && addCustomPromoterGenre()}
                  />
                  <button
                    type="button"
                    onClick={addCustomPromoterGenre}
                    className="bg-zinc-900 hover:bg-zinc-850 border border-zinc-800 text-zinc-200 px-4 py-2 rounded-xl text-[10px] font-black uppercase tracking-wider transition-all cursor-pointer flex items-center gap-1.5"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add Genre</span>
                  </button>
                </div>
              </div>

              <div className="pt-2 flex justify-end font-mono">
                <button
                  type="button"
                  onClick={() => handleSavePromoterProfile()}
                  className="bg-yellow-500 hover:bg-yellow-400 text-black px-4 py-2 rounded-lg text-[10px] font-black uppercase tracking-wider transition-all cursor-pointer shadow-md shadow-yellow-500/10 flex items-center gap-1.5"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>Save Booking Preferences</span>
                </button>
              </div>

            </div>
          </V2ExpandableCard>
        </div>
      </SettingsShellGroup>

      {/* WORKSPACE MANAGEMENT GROUP */}
      <SettingsShellGroup
        workspace="promoter"
        label="Workspace Management"
        description="Team seats, affiliated entities, payouts, ticketing & billing"
      >
        <div className="space-y-3">
          {/* 5. ACCORDION TAB: Collaborator Team & Roster */}
          <V2ExpandableCard 
            theme="yellow" 
            title="Team Members & Roles" 
            isExpanded={expandedSection === 'team'} 
            onToggle={() => toggleSection('team')}
          >
            <div className="p-5 space-y-6 text-left">
              <div className="flex items-center justify-between border-b border-zinc-900 pb-3 flex-wrap gap-4">
                <div>
                  <h4 className="text-[10px] uppercase font-mono tracking-wider text-amber-400 font-bold">Group Seat Capacity &amp; Roster</h4>
                  <p className="text-[10.5px] text-zinc-400 font-sans mt-0.5">Delegate booking offers, show advancing, door check-in, and settlement access.</p>
                </div>
                
                <div className="flex items-center gap-3 bg-[#090a0f] border border-zinc-900 px-4 py-2 rounded-xl shrink-0 font-mono">
                  <div className="flex flex-col">
                    <span className="text-[8px] text-zinc-500 uppercase font-black">Seats occupied</span>
                    <span className="text-sm font-black text-white">{occupiedSeats} / {currentLimit}</span>
                  </div>
                  <div className="w-[1px] h-6 bg-zinc-900" />
                  <div className={`text-[10px] uppercase font-extrabold px-1 ${isLimitReached ? 'text-red-400' : 'text-amber-400'}`}>
                    {isLimitReached ? 'FULL CAPACITY' : 'OPEN SLOTS'}
                  </div>
                </div>
              </div>

              {/* LIST MEMBERS */}
              <div className="space-y-2 pt-1 font-mono">
                {teamMembers.map((member, idx) => (
                  <div 
                    key={`${member.id}-${idx}`} 
                    className="flex flex-col sm:flex-row justify-between items-start sm:items-center p-3.5 bg-[#090a0f] border border-zinc-900 rounded-xl gap-3 hover:border-amber-500/30 transition-colors"
                  >
                    <div className="flex items-center gap-3">
                      <div className="w-8 h-8 rounded-full bg-amber-500/15 border border-amber-500/30 text-amber-300 flex items-center justify-center text-xs font-black">
                        {(member?.name || member?.email || 'TM').substring(0, 2).toUpperCase()}
                      </div>
                      <div className="flex flex-col text-left">
                        <span className="text-xs font-black text-white">{member?.name}</span>
                        <span className="text-[9.5px] text-zinc-500">{member.email}</span>
                      </div>
                    </div>

                    <div className="flex items-center gap-3 w-full sm:w-auto justify-between sm:justify-end">
                      <select
                        className="bg-black border border-zinc-800 text-zinc-300 text-[10px] px-2 py-1 rounded focus:outline-none focus:border-amber-500 uppercase font-bold"
                        value={member.role}
                        onChange={(e) => { void handleRoleChange(member.id, e.target.value); }}
                        disabled={member.role.includes('CHIEF OPERATOR')}
                      >
                        <option value="CHIEF OPERATOR / PROMOTER">CHIEF OPERATOR / PROMOTER</option>
                        <option value="TALENT BUYER">TALENT BUYER</option>
                        <option value="PROMOTER / CREW">PROMOTER / CREW</option>
                        <option value="PRODUCTION MANAGER">PRODUCTION MANAGER</option>
                        <option value="BOX OFFICE / DOOR">BOX OFFICE / DOOR</option>
                        <option value="SOUND ENGINEER">SOUND ENGINEER</option>
                        <option value="LIGHTING ASSISTANT">LIGHTING ASSISTANT</option>
                      </select>

                      {!member.role.includes('CHIEF OPERATOR') && (
                        <button 
                          type="button" 
                          onClick={() => { void handleRemove(member.id); }}
                          className="text-zinc-500 hover:text-red-400 p-1 cursor-pointer transition-colors"
                          title="Remove collaborator"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              {/* INVITE FORM */}
              {!isLimitReached && (
                <div className="pt-2 border-t border-zinc-900/60 font-mono">
                  <span className="text-[8.5px] font-mono text-zinc-500 uppercase tracking-widest block mb-2">Invite Booking or Production Crew</span>
                  <div className="flex gap-3">
                    <input
                      type="email"
                      className="flex-grow bg-[#090a0f] border border-zinc-800 text-zinc-200 px-3 py-2 rounded-xl focus:outline-none focus:border-amber-500 text-xs"
                      placeholder="e.g. talentbuyer@agency.com"
                      value={inviteEmail}
                      onChange={(e) => setInviteEmail(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          void handleInvite();
                        }
                      }}
                    />
                    <button
                      type="button"
                      disabled={isSavingProfile}
                      onClick={() => { void handleInvite(); }}
                      className="bg-amber-500 hover:bg-amber-400 text-black px-4 py-2 rounded-xl text-[10px] font-black uppercase tracking-wider transition-all cursor-pointer shadow-md disabled:opacity-60"
                    >
                      Issue Seat Invite
                    </button>
                  </div>
                </div>
              )}
            </div>
          </V2ExpandableCard>

          {/* 5b. ACCORDION TAB: Public Pages & Festival Entities */}
          <V2ExpandableCard
            theme="yellow"
            title="Public Pages & Festival Entities"
            isExpanded={expandedSection === 'public_entities'}
            onToggle={() => toggleSection('public_entities')}
          >
            <div className="p-5 text-left">
              <AffiliatedEntitiesSection
                variant="manage"
                userProfile={userProfile}
                setUserProfile={setUserProfile}
                isOwnProfile={true}
                showPromoterWorkspacePointer={true}
                triggerNotification={showLocalToast}
              />
            </div>
          </V2ExpandableCard>

          {/* 6. ACCORDION TAB: Payout Accounts */}
          <div id="promoter-settings-profile_f">
          <V2ExpandableCard 
            theme="yellow" 
            title="Payout Accounts" 
            isExpanded={expandedSection === 'profile_f'} 
            onToggle={() => toggleSection('profile_f')}
          >
            <div className="p-5 space-y-6 text-left">
              <SharedPayoutsBillingPanel
                workspace="promoter"
                role="promoter"
                portalLabel="Promoter"
                userProfile={userProfile}
                clearanceLevel={5}
              />
            </div>
          </V2ExpandableCard>
          </div>

          {/* 7. ACCORDION TAB: Hardware Workstations & Tablet Setup */}
          <V2ExpandableCard 
            theme="yellow" 
            title="Ticketing & POS Integrations" 
            isExpanded={expandedSection === 'tools'} 
            onToggle={() => toggleSection('tools')}
          >
            <div className="bg-[#090a0f] border-t border-zinc-900/60 p-4 space-y-4">
              <SettingsView
                portalType="promoter"
                userProfile={userProfile}
                setUserProfile={setUserProfile as any}
                shows={shows.length > 0 ? shows : localShows}
                setShows={setLocalShows}
                inventory={localInventory}
                setInventory={setLocalInventory}
                sales={localSales}
                setSales={setLocalSales}
                venues={localVenues}
                setVenues={setLocalVenues}
                onBack={() => {}}
                triggerNotification={showLocalToast}
                addLog={(msg) => setLocalLogs(prev => [...prev, msg])}
                activeBandName=""
                logs={localLogs}
                onSubmitSale={() => {}}
                handleRestock={() => {}}
                dbStatus="idle"
                supabaseUrl=""
                supabaseKey=""
                bands={localBands}
                setBands={setLocalBands}
                activeBand={null}
                setActiveBandId={setLocalActiveBandId}
                setIsBandModalOpen={setIsBandModalOpen}
                onlyShowSection="tools"
              />
              <div className="pt-2 border-t border-zinc-900">
                <PromoterStorefrontGatewayPanel
                  shows={shows}
                  triggerNotification={showLocalToast}
                  userProfile={userProfile}
                />
              </div>
            </div>
          </V2ExpandableCard>

          {/* 8. ACCORDION TAB: Subscription & Billing */}
          <div id="promoter-settings-billing">
          <V2ExpandableCard 
            theme="yellow" 
            title="Subscription & Billing" 
            isExpanded={expandedSection === 'billing'} 
            onToggle={() => toggleSection('billing')}
          >
            {!showSubscriptionTiers ? (
              <div className="p-5 space-y-4 text-left font-mono bg-[#090a0f] border-t border-zinc-900">
                <div className="border border-amber-500/35 bg-[#090a0f] hover:bg-zinc-950 p-5 rounded-xl flex flex-col gap-4 text-center transition-all duration-300 relative overflow-hidden shadow-[0_0_15px_rgba(245,158,11,0.12)]">
                  {/* Subtle glowing accent overlay */}
                  <div className="absolute top-0 left-0 right-0 h-0.5 bg-gradient-to-r from-amber-500/20 via-yellow-400/60 to-amber-500/20" />
                  
                  <div className="flex items-center justify-center gap-2 border-b border-zinc-900 pb-3 w-full">
                    <span className="text-xs">💳</span>
                    <h4 className="text-[11px] font-mono font-black text-white uppercase tracking-widest">[ SUBSCRIPTIONS &amp; ACCOUNT STATUS ]</h4>
                  </div>
                  <div className="flex flex-col items-center justify-center gap-4 font-mono text-center w-full">
                    <div className="space-y-2 max-w-xl mx-auto">
                      <p className="text-[11px] text-zinc-300 leading-relaxed uppercase">
                        STATUS: <span className="text-amber-400 font-black underline bg-amber-500/10 px-2 py-0.5 rounded ml-1 border border-amber-500/30">
                          {isPaidPromoterTier
                            ? 'FOUNDING PROMOTER TIER ACTIVE'
                            : '30-DAY FREE TRIAL / FOUNDING RATES'}
                        </span>
                      </p>
                      <p className="text-[10px] text-zinc-400 font-sans leading-normal">
                        All promoter accounts include a 30-day free trial and Founding Promoter pricing lock: Local Booking Agent ($19.99/mo vs $29.99 retail), Regional Talent Buyer ($49/mo vs $89 retail), and Enterprise Network ($99/mo vs $249 retail).
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowSubscriptionTiers(true)}
                      className="px-6 py-3 border border-amber-500/50 hover:border-yellow-400 bg-amber-500/15 hover:bg-amber-500 hover:text-black text-amber-300 text-[9.5px] font-black uppercase tracking-widest transition-all cursor-pointer shadow-md shadow-amber-500/10 shrink-0 whitespace-nowrap min-h-[44px] flex items-center justify-center rounded-xl mx-auto"
                    >
                      [ VIEW SUBSCRIPTION TIERS ]
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <div className="p-4 bg-[#090a0f] border-t border-zinc-900 flex flex-col gap-4">
                <button
                  type="button"
                  onClick={() => setShowSubscriptionTiers(false)}
                  className="self-start px-3 py-1.5 rounded-lg border border-zinc-800 bg-zinc-950 hover:bg-zinc-900 text-zinc-400 hover:text-white text-[9px] font-mono uppercase font-bold flex items-center gap-1.5 transition-all cursor-pointer active:scale-95"
                >
                  <ChevronLeft className="w-3.5 h-3.5" /> [ Back to Summary ]
                </button>
                <BillingSettingsView 
                  userProfile={userProfile}
                  onClose={() => setShowSubscriptionTiers(false)}
                  onNotification={showLocalToast}
                  isAccordionMode={true}
                />
              </div>
            )}
          </V2ExpandableCard>
          </div>

          {/* 9. ACCORDION TAB: System Preferences */}
          <V2ExpandableCard 
            theme="yellow" 
            title="System Preferences" 
            isExpanded={expandedSection === 'system'} 
            onToggle={() => toggleSection('system')}
          >
            <div className="bg-[#090a0f] border-t border-zinc-900/60 p-5">
              <SettingsView
                portalType="promoter"
                userProfile={userProfile}
                setUserProfile={setUserProfile as any}
                shows={shows.length > 0 ? shows : localShows}
                setShows={setLocalShows}
                inventory={localInventory}
                setInventory={setLocalInventory}
                sales={localSales}
                setSales={setLocalSales}
                venues={localVenues}
                setVenues={setLocalVenues}
                onBack={() => {}}
                triggerNotification={showLocalToast}
                addLog={(msg) => setLocalLogs(prev => [...prev, msg])}
                activeBandName=""
                logs={localLogs}
                onSubmitSale={() => {}}
                handleRestock={() => {}}
                dbStatus="idle"
                supabaseUrl=""
                supabaseKey=""
                bands={localBands}
                setBands={setLocalBands}
                activeBand={null}
                setActiveBandId={setLocalActiveBandId}
                setIsBandModalOpen={setIsBandModalOpen}
                hideSectionProcessors
                hideSectionTools
              />
            </div>
          </V2ExpandableCard>

        </div>
      </SettingsShellGroup>

      {/* UTILITIES GROUP */}
      <SettingsShellGroup
        workspace="promoter"
        label="Utilities & Support"
        description="House booking rules, help desk & platform legal"
      >
        <div className="space-y-3">
          {/* 11. ACCORDION TAB: Booking Policies & Venue Rider Notes */}
          <V2ExpandableCard 
            theme="yellow" 
            title="Booking Policies & Venue Rider Notes" 
            isExpanded={expandedSection === 'booking_policies'} 
            onToggle={() => toggleSection('booking_policies')}
          >
            <div className="p-5 space-y-6 text-left">
              <div className="space-y-1 text-left font-mono">
                <span className="text-[9.5px] uppercase font-mono tracking-widest text-amber-400 font-bold block">
                  House Booking Rules, Radius Clauses &amp; Advancing Notes
                </span>
                <p className="text-[10.5px] text-zinc-400 font-sans leading-normal">
                  Store your agency&apos;s standard booking policies and venue rider guidelines for offers, day sheets, and incoming band submissions.
                </p>
              </div>

              <div className="bg-[#090a0f] border border-zinc-900 rounded-xl p-4 space-y-4 font-mono">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1 text-left">
                    <label className="text-[9px] uppercase tracking-widest text-zinc-400 font-bold">Radius Clause Policy</label>
                    <input
                      type="text"
                      className="w-full bg-black border border-zinc-800 text-zinc-200 px-3 py-2 rounded focus:outline-none focus:border-amber-500 text-xs"
                      placeholder="e.g. 60 mi / 30 days before & after"
                      value={bookingPolicies.radius_clause}
                      onChange={(e) => setBookingPolicies(prev => ({ ...prev, radius_clause: e.target.value }))}
                    />
                  </div>

                  <div className="space-y-1 text-left">
                    <label className="text-[9px] uppercase tracking-widest text-zinc-400 font-bold">Age Restriction &amp; Door Policy</label>
                    <select
                      className="w-full bg-black border border-zinc-800 text-zinc-200 px-3 py-2 rounded focus:outline-none focus:border-amber-500 text-xs uppercase"
                      value={bookingPolicies.age_policy}
                      onChange={(e) => setBookingPolicies(prev => ({ ...prev, age_policy: e.target.value }))}
                    >
                      <option value="All Ages">All Ages</option>
                      <option value="All Ages (21+ Bar w/ ID)">All Ages (21+ Bar w/ ID)</option>
                      <option value="16+">16+</option>
                      <option value="18+">18+</option>
                      <option value="21+">21+</option>
                    </select>
                  </div>

                  <div className="space-y-1 text-left">
                    <label className="text-[9px] uppercase tracking-widest text-zinc-400 font-bold">Guestlist &amp; Comp Allowance</label>
                    <input
                      type="text"
                      className="w-full bg-black border border-zinc-800 text-zinc-200 px-3 py-2 rounded focus:outline-none focus:border-amber-500 text-xs"
                      placeholder="e.g. 4 comps touring / 2 comps local"
                      value={bookingPolicies.guestlist_policy}
                      onChange={(e) => setBookingPolicies(prev => ({ ...prev, guestlist_policy: e.target.value }))}
                    />
                  </div>

                  <div className="space-y-1 text-left">
                    <label className="text-[9px] uppercase tracking-widest text-zinc-400 font-bold">Cancellation &amp; Force Majeure Terms</label>
                    <input
                      type="text"
                      className="w-full bg-black border border-zinc-800 text-zinc-200 px-3 py-2 rounded focus:outline-none focus:border-amber-500 text-xs"
                      placeholder="e.g. 14-day written notice required"
                      value={bookingPolicies.cancellation_policy}
                      onChange={(e) => setBookingPolicies(prev => ({ ...prev, cancellation_policy: e.target.value }))}
                    />
                  </div>
                </div>

                <div className="space-y-1 text-left">
                  <label className="text-[9px] uppercase tracking-widest text-zinc-400 font-bold">Load-In, Parking &amp; Backline Rider Notes</label>
                  <textarea
                    rows={3}
                    className="w-full bg-black border border-zinc-800 text-zinc-200 px-3 py-2 rounded focus:outline-none focus:border-amber-500 text-xs font-sans leading-relaxed"
                    placeholder="e.g. Van/trailer load-in behind alley door at 17:00. House drum shell pack & 8x10 bass cab available—bring breakables and snare..."
                    value={bookingPolicies.load_in_notes}
                    onChange={(e) => setBookingPolicies(prev => ({ ...prev, load_in_notes: e.target.value }))}
                  />
                </div>

                <div className="flex justify-end pt-1">
                  <button
                    type="button"
                    disabled={isSavingProfile}
                    onClick={() => {
                      void handleSavePromoterProfile(
                        { booking_policies: bookingPolicies },
                        { successMessage: '✓ Booking policies & venue rider notes saved.' }
                      );
                    }}
                    className="bg-amber-500 hover:bg-amber-400 text-black px-4 py-2 rounded-lg text-[10px] font-black uppercase tracking-wider transition-all cursor-pointer shadow-md shadow-amber-500/10 flex items-center gap-1.5 disabled:opacity-60"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>Save Booking Policies</span>
                  </button>
                </div>
              </div>
            </div>
          </V2ExpandableCard>

          {/* 12. SHARED SUPPORT & LEGAL PANELS (Help Desk + Terms of Service) */}
          <SharedSupportLegalPanel
            workspace="promoter"
            portalType="promoter"
            mode="cards"
            helpExpanded={expandedSection === 'help'}
            onToggleHelp={() => toggleSection('help')}
            termsExpanded={expandedSection === 'tos'}
            onToggleTerms={() => toggleSection('tos')}
          />

        </div>
      </SettingsShellGroup>

    </SettingsShell>
  );
}

interface PromoterStorefrontGatewayPanelProps {
  shows?: any[];
  ticketingEventId?: string;
  triggerNotification?: (msg: string) => void;
  userProfile?: UserProfile | null;
}

function PromoterStorefrontGatewayPanel({
  shows,
  ticketingEventId,
  triggerNotification,
  userProfile = null,
}: PromoterStorefrontGatewayPanelProps) {
  const storeShows = useShowsStore((s) => s.workspaceShows);
  const storeShowToast = useNotificationStore((s) => s.showToast);
  const notify = triggerNotification ?? storeShowToast;
  const effectiveShows = useMemo(
    () => (Array.isArray(shows) && shows.length > 0 ? shows : storeShows),
    [shows, storeShows]
  );
  const { formatDate } = useLocalePreferences(null, userProfile);

  const selectableShows = useMemo(() => {
    const todayIso = new Date().toISOString().slice(0, 10);
    return (Array.isArray(effectiveShows) ? effectiveShows : [])
      .filter(
        (s) =>
          s &&
          s.id &&
          !s.is_community_show &&
          !s.isCommunityShow &&
          String(s.status || '').toLowerCase() !== 'canceled' &&
          String(s.status || '').toLowerCase() !== 'cancelled'
      )
      .sort((a, b) => {
        const da = String(a.date || a.show_date || '');
        const db = String(b.date || b.show_date || '');
        const aUpcoming = da >= todayIso ? 0 : 1;
        const bUpcoming = db >= todayIso ? 0 : 1;
        if (aUpcoming !== bUpcoming) return aUpcoming - bUpcoming;
        return da.localeCompare(db);
      });
  }, [effectiveShows]);

  const [selectedShowId, setSelectedShowId] = useState<string>(() => {
    if (ticketingEventId && ticketingEventId !== 'demo-sandbox') return ticketingEventId;
    return selectableShows[0]?.id ? String(selectableShows[0].id) : '';
  });

  useEffect(() => {
    if (ticketingEventId && ticketingEventId !== 'demo-sandbox') {
      setSelectedShowId(ticketingEventId);
      return;
    }
    if (selectableShows.length > 0 && !selectableShows.some((s) => String(s.id) === selectedShowId)) {
      setSelectedShowId(String(selectableShows[0].id));
    } else if (selectableShows.length === 0 && selectedShowId) {
      setSelectedShowId('');
    }
  }, [selectableShows, ticketingEventId, selectedShowId]);

  const shopLink = selectedShowId
    ? `${typeof window !== 'undefined' ? window.location.origin : ''}/pay?show_id=${encodeURIComponent(selectedShowId)}`
    : '';

  const handleCopyLink = async () => {
    if (!shopLink) return;
    try {
      await navigator.clipboard.writeText(shopLink);
      notify('✓ POS storefront link copied to clipboard.');
    } catch {
      notify('Select and copy the storefront link above.');
    }
  };

  return (
    <div className="space-y-4 p-4 bg-zinc-950/40 border border-zinc-900/60 rounded-xl font-mono text-zinc-300">
      <div className="space-y-3">
        <div className="space-y-1">
          <span className="text-[10px] text-[#facc15] font-bold uppercase tracking-wider block">
            Public Venue Storefront Gateway URI
          </span>
          <p className="text-[11px] text-zinc-400 font-sans leading-normal">
            Select an active show to generate its direct self-checkout link for flyers, tickets, and QR displays. Configure payout channels under Payout Accounts above.
          </p>
        </div>

        {selectableShows.length > 0 ? (
          <>
            <div className="space-y-1 text-left">
              <label className="text-[9px] uppercase tracking-widest text-zinc-400 font-bold block">
                Active Show / Event
              </label>
              <select
                value={selectedShowId}
                onChange={(e) => setSelectedShowId(e.target.value)}
                className="w-full bg-[#090b0e] border border-zinc-800 focus:border-[#facc15] text-zinc-200 px-3 py-2 rounded-lg text-xs font-mono outline-none cursor-pointer"
              >
                {selectableShows.map((s) => {
                  const title = s.title || s.name || s.headliner || s.venue || 'Untitled Show';
                  const rawDate = s.date || s.show_date || '';
                  const dateLabel = rawDate ? formatDate(rawDate) : 'TBD';
                  const venueLabel = s.venue || s.venue_name || '';
                  return (
                    <option key={String(s.id)} value={String(s.id)}>
                      {title}{venueLabel ? ` — ${venueLabel}` : ''} ({dateLabel})
                    </option>
                  );
                })}
              </select>
            </div>

            <div className="w-full bg-black/80 border border-zinc-900 p-3 rounded-xl overflow-x-auto">
              <span className="text-xs text-[#facc15]/90 font-mono block whitespace-nowrap leading-none select-all">
                {shopLink}
              </span>
            </div>

            <div className="flex flex-col sm:flex-row gap-2.5">
              <button
                type="button"
                onClick={handleCopyLink}
                className="flex-1 py-2 bg-[#facc15]/10 hover:bg-[#facc15]/20 border border-[#facc15]/35 text-[#facc15] text-[10px] font-mono uppercase font-black rounded-lg tracking-wider transition-colors cursor-pointer flex items-center justify-center gap-1.5"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>COPY POS STOREFRONT LINK</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  void openSafeExternalUrl(shopLink, {
                    triggerNotification: notify,
                    label: 'storefront gateway URL',
                  });
                }}
                className="flex-1 py-2 bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-300 hover:text-white text-[10px] font-mono uppercase font-black rounded-lg tracking-wider transition-colors cursor-pointer flex items-center justify-center gap-1.5"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>VISIT PUBLIC GATEWAY</span>
              </button>
            </div>
          </>
        ) : (
          <div className="p-4 rounded-xl bg-black/50 border border-zinc-900 text-center space-y-1.5">
            <Calendar className="w-5 h-5 text-[#facc15]/70 mx-auto" />
            <p className="text-xs font-bold text-zinc-200">No Active Show Selected Yet</p>
            <p className="text-[11px] font-sans text-zinc-500">
              Create or publish a show in your Promoter Workspace to generate a live public POS checkout URL.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}

