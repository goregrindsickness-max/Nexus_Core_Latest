import { getSupabase } from './clientService';
import { executeWithSchemaResilience, generateUUID, ensureUUID } from './schemaResilienceService';
import { cachedSupabaseQuery, invalidateSupabaseQueryCache } from '../lib/supabaseQueryCache';
import { UserProfile, normalizeRegisteredWorkspaces } from '../types';
import { formatCurrency, formatTimeWithPreference, resolveLocalePreferences } from '../utils/localePreferences';
import { useSessionStore } from '../store/useSessionStore';

export interface LabelRosterBand {
  id: string;
  band_id?: string;
  owner_user_id?: string;
  name: string;
  handle: string;
  avatar_url?: string;
  city?: string;
  state?: string;
  genre?: string;
  status: 'STUDIO / WRITING' | 'PRE-RELEASE' | 'TOURING' | 'OFF-CYCLE' | 'SHOW' | 'STUDIO' | 'FREEZE' | string;
  contract_status?: 'pending_acceptance' | 'active' | string;
  imprint?: string;
  deal_scope?: 'Album / EP Deal' | 'Distribution & Pressing Only' | 'Single Release' | 'Legacy Catalog Reissue' | string;
  contact_email?: string;
  inventory_level: number;
  revenue_split: number;
  digital_split?: number;
  pending_ledger: number;
  active_lp: string;
  contract_option_status?: string;
  advance_amount?: number;
  recouped_amount?: number;
  unrecouped_balance?: number;
  release_pipeline_stage?: number;
  master_files_url?: string;
  artwork_files_url?: string;
  pressing_plant?: string;
  vault_notes?: string;
  vehicle_id?: string;
  location_label?: string;
  created_at?: string;
}

export const RELEASE_PIPELINE_STAGES = [
  'Masters',
  'Test Press',
  'Print Art',
  'Pressing',
  'Street Date',
] as const;

export interface LabelDemoSubmission {
  id: string;
  band_id?: string;
  owner_user_id?: string;
  band_name: string;
  handle?: string;
  genre?: string;
  city?: string;
  state?: string;
  contact_email?: string;
  demo_title: string;
  demo_url: string;
  pitch_notes?: string;
  avatar_url?: string;
  source: 'nexus_pitch' | 'manual';
  status: 'pending' | 'converted' | 'archived';
  submitted_at: string;
}

export interface NexusBandSearchResult {
  id: string;
  band_name: string;
  custom_slug: string;
  logo_url?: string;
  city?: string;
  state_province?: string;
  genre?: string;
  owner_user_id?: string;
}

export interface LabelProductionEvent {
  id: string;
  bandId: string;
  bandName: string;
  title: string;
  date: string;
  type: 'RELEASE' | 'PRESSING' | 'LIVE' | 'STUDIO' | 'STREET_DATE' | 'PROMO' | string;
  details?: string;
}

export interface LabelOrderRecord {
  id: string;
  date: string;
  items: string;
  buyer: string;
  status: 'UNFULFILLED' | 'SHIPPED / TRACKING LOGGED' | string;
  tracking_id?: string;
  total_amount?: number;
}

export interface LabelTransactionRecord {
  id: string;
  source: string;
  category?: string;
  entryType?: 'income' | 'expense';
  gross: number;
  bandId: string;
  bandName: string;
  splitPct: number;
  recoupApplied?: number;
  recoupmentBalanceAfter?: number;
  timestamp: string;
  status?: 'SETTLED' | 'PROCESSING' | 'POSTED' | string;
  payment_method?: 'cash' | 'stripe' | 'offline' | string;
}

export interface LabelPromoRule {
  code: string;
  discountType: 'percentage' | 'fixed' | 'free_shipping';
  value: number;
  active: boolean;
}

export interface LabelStorefrontSettings {
  heroBanner: string | null;
  marquee: string;
  config: {
    artistDiscSubpages: boolean;
    segregateMediaTypes: boolean;
    segregateApparelEnums: boolean;
    requireZipcode: boolean;
    autoSyncInventory: boolean;
  };
  promoCodes: LabelPromoRule[];
  taxRate: number;
  isTaxInclusive: boolean;
  flatShippingRate: number;
  freeShippingThreshold: number;
  carriers: {
    uspsMediaMail: boolean;
    uspsGroundAdvantage: boolean;
    dhlExpressWorldwide: boolean;
    domesticPost?: boolean;
    royalMail?: boolean;
    deutschePost?: boolean;
    canadaPost?: boolean;
    australiaPost?: boolean;
    japanPost?: boolean;
    customCarrier?: boolean;
  };
  accentColor: string;
  fontPreset: string;
  themePreset: string;
}

export interface LabelTeamMember {
  id: string;
  name: string;
  email: string;
  role: string;
}

export interface LabelVanApparelStock {
  bandName: string;
  route: string;
  sizes: { S: number; M: number; L: number; XL: number; '2XL': number };
  burnRatePerStop: number;
  nextStopInDays: number;
  targetRouteSector: string;
}

export interface LabelTaxProfile {
  company_ein: string;
  taxIdCaptured: boolean;
}

export interface LabelWorkspaceSnapshot {
  roster: LabelRosterBand[];
  catalogReleases: Record<string, any[]>;
  catalogApparel: Record<string, any[]>;
  storefrontSyncRecord: Record<string, boolean>;
  storefrontSettings?: Partial<LabelStorefrontSettings>;
  orders: LabelOrderRecord[];
  orderTracking: Record<string, string>;
  transactions: LabelTransactionRecord[];
  productionEvents: LabelProductionEvent[];
  vanApparelStocks: Record<string, LabelVanApparelStock>;
  bandTaxProfiles: Record<string, LabelTaxProfile>;
  teamMembers: LabelTeamMember[];
  demoSubmissions?: LabelDemoSubmission[];
  planTier?: 'independent_imprint' | 'underground_syndicate' | 'sovereign_record_group';
  billingCycle?: 'monthly' | 'annual';
  podItems?: Record<string, boolean>;
  updatedAt?: string;
}

export interface LabelRegistrationInput {
  companyName: string;
  urlSlug?: string;
  headquarters?: string;
  foundedYear?: string;
  legalEntityType?: string;
  taxId?: string;
  distroModel?: string;
  defaultContractSplit?: number;
  genres?: string[];
  avatarUrl?: string;
  bannerUrl?: string;
  bio?: string;
}

export function getScopedLabelCatalogKey(labelId: string | undefined | null, kind: 'releases' | 'apparel' | 'sync'): string {
  const safeId = (labelId && String(labelId).trim()) || 'unscoped';
  return `label_catalog_${safeId}_${kind}`;
}

export function sanitizeSlug(raw: string): string {
  return String(raw || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

const VALID_UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isValidLabelUuid(val?: string | null): boolean {
  return Boolean(val && typeof val === 'string' && VALID_UUID_RE.test(val.trim()));
}

/**
 * Persists a newly registered or updated Record Label entity into Supabase (`labels` + `profiles`),
 * falling back gracefully when optional columns or tables are absent.
 */
export async function registerOrUpdateLabelEntity(
  userProfile: UserProfile,
  input: LabelRegistrationInput
): Promise<{ labelId: string; updatedProfile: UserProfile; persistedToSupabase: boolean }> {
  const supabase = getSupabase();
  const cleanName = input.companyName.trim().toUpperCase();
  const cleanSlug = sanitizeSlug(input.urlSlug || cleanName) || `label-${Date.now().toString(36)}`;
  let existingLabelId =
    userProfile?.label_id &&
    userProfile.label_id !== userProfile.id &&
    isValidLabelUuid(userProfile.label_id)
      ? userProfile.label_id
      : '';

  if (!existingLabelId && supabase && userProfile?.id) {
    try {
      const { data: existingLabelRow } = await supabase
        .from('labels')
        .select('id')
        .eq('owner_id', userProfile.id)
        .order('updated_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      if (existingLabelRow?.id && isValidLabelUuid(existingLabelRow.id)) {
        existingLabelId = existingLabelRow.id;
      }
    } catch {}
  }

  if (!existingLabelId) {
    existingLabelId = generateUUID();
  }

  const existingRegistered = (userProfile.registered_workspaces || []).filter((w: any) => {
    const str = typeof w === 'string' ? w.toLowerCase().trim() : String(w?.type || '').toLowerCase().trim();
    return str !== 'fan' && str !== 'fan_only';
  });
  const nextRegistered = normalizeRegisteredWorkspaces(existingRegistered, [
    'industry_pro',
    {
      type: 'label',
      id: existingLabelId,
      name: cleanName,
    },
  ]);
  const nextAllowed = Array.from(
    new Set([
      ...(userProfile.allowed_workspaces || []).filter((w: string) => w !== 'fan' && w !== 'fan_only'),
      'industry_pro',
      'label',
    ])
  );

  const labelMetadataBlob: Record<string, any> = {
    ...((userProfile as any)?.label_metadata || {}),
    id: existingLabelId,
    label_id: existingLabelId,
    label_name: cleanName,
    label_company_name: cleanName,
    handle: cleanSlug,
    label_url_slug: cleanSlug,
    headquarters: input.headquarters || userProfile.label_headquarters || '',
    founded_year: input.foundedYear || userProfile.label_founded_year || '',
    legal_entity_type: input.legalEntityType || userProfile.label_legal_entity_type || 'LLC',
    tax_registration_number: input.taxId || userProfile.label_tax_registration_number || '',
    master_distro_model: input.distroModel || userProfile.label_master_distro_model || 'IN_HOUSE_FULFILLMENT',
    default_contract_split: input.defaultContractSplit ?? userProfile.label_default_contract_split ?? 50,
    genres: input.genres || userProfile.label_genres || [],
    logo_url: input.avatarUrl ?? userProfile.label_avatar ?? '',
    banner_url: input.bannerUrl ?? userProfile.label_banner ?? '',
    bio: input.bio ?? (userProfile as any)?.label_bio ?? '',
    is_registered: true,
    updated_at: new Date().toISOString(),
  };

  const updatedProfile: UserProfile = {
    ...userProfile,
    account_type: 'industry_pro',
    active_workspace: 'label',
    role: !userProfile.role || userProfile.role === 'Fan Listener' ? 'Industry Pro' : userProfile.role,
    registered_workspaces: nextRegistered,
    allowed_workspaces: nextAllowed,
    label_id: existingLabelId,
    label_company_name: cleanName,
    label_url_slug: cleanSlug,
    label_headquarters: labelMetadataBlob.headquarters,
    label_founded_year: labelMetadataBlob.founded_year,
    label_legal_entity_type: labelMetadataBlob.legal_entity_type,
    label_tax_registration_number: labelMetadataBlob.tax_registration_number,
    label_master_distro_model: labelMetadataBlob.master_distro_model,
    label_default_contract_split: labelMetadataBlob.default_contract_split,
    label_genres: labelMetadataBlob.genres,
    label_avatar: labelMetadataBlob.logo_url,
    label_banner: labelMetadataBlob.banner_url,
    label_view_mode: (userProfile as any).label_view_mode || 'simple',
    ...(labelMetadataBlob ? { label_metadata: labelMetadataBlob } : {}),
  } as UserProfile;

  let persistedToSupabase = false;

  if (supabase && userProfile?.id) {
    // 1. Upsert into dedicated `labels` table with schema resilience
    try {
      const labelRowPayload: Record<string, any> = {
        id: existingLabelId,
        owner_id: userProfile.id,
        creator_id: userProfile.id,
        user_id: userProfile.id,
        name: cleanName,
        company_name: cleanName,
        slug: cleanSlug,
        handle: cleanSlug,
        headquarters: labelMetadataBlob.headquarters,
        founded_year: labelMetadataBlob.founded_year,
        legal_entity_type: labelMetadataBlob.legal_entity_type,
        tax_registration_number: labelMetadataBlob.tax_registration_number,
        master_distro_model: labelMetadataBlob.master_distro_model,
        default_contract_split: labelMetadataBlob.default_contract_split,
        genres: labelMetadataBlob.genres,
        logo_url: labelMetadataBlob.logo_url,
        avatar_url: labelMetadataBlob.logo_url,
        banner_url: labelMetadataBlob.banner_url,
        bio: labelMetadataBlob.bio,
        metadata: labelMetadataBlob,
        updated_at: new Date().toISOString(),
      };

      const { error } = await executeWithSchemaResilience(
        async (sanitized) => {
          return await supabase.from('labels').upsert(sanitized, { onConflict: 'id' });
        },
        labelRowPayload
      );
      if (!error) persistedToSupabase = true;
    } catch {
      // Table may not exist yet; continue to profiles sync
    }

    // 2. Persist onto `profiles` with schema resilience (strictly in label_* columns; never cross-pollinate creative_metadata)
    try {
      const existingCreativeMeta =
        (userProfile.creative_metadata && typeof userProfile.creative_metadata === 'object'
          ? userProfile.creative_metadata
          : {}) as Record<string, any>;
      const { label_profile: _staleLabelProfile, ...cleanCreativeMeta } = existingCreativeMeta;

      const profilePayload: Record<string, any> = {
        account_type: 'industry_pro',
        active_workspace: 'label',
        registered_workspaces: nextRegistered,
        allowed_workspaces: nextAllowed,
        label_id: existingLabelId,
        label_company_name: cleanName,
        label_url_slug: cleanSlug,
        label_headquarters: labelMetadataBlob.headquarters,
        label_founded_year: labelMetadataBlob.founded_year,
        label_legal_entity_type: labelMetadataBlob.legal_entity_type,
        label_tax_registration_number: labelMetadataBlob.tax_registration_number,
        label_master_distro_model: labelMetadataBlob.master_distro_model,
        label_default_contract_split: labelMetadataBlob.default_contract_split,
        label_genres: labelMetadataBlob.genres,
        label_avatar: labelMetadataBlob.logo_url,
        label_banner: labelMetadataBlob.banner_url,
        label_view_mode: (userProfile as any).label_view_mode || 'simple',
        label_metadata: labelMetadataBlob,
        ...(existingCreativeMeta.label_profile ? { creative_metadata: cleanCreativeMeta } : {}),
        updated_at: new Date().toISOString(),
      };

      const { error } = await executeWithSchemaResilience(
        async (sanitized) => {
          return await supabase.from('profiles').update(sanitized).eq('id', userProfile.id);
        },
        profilePayload
      );
      if (!error) persistedToSupabase = true;
      invalidateSupabaseQueryCache(`label_hydration_${userProfile.id}`);
    } catch (err) {
      console.warn('[labelService] Profile sync warning:', err);
    }
  }

  useSessionStore.getState().applyProfileUpdate(updatedProfile);

  return { labelId: existingLabelId, updatedProfile, persistedToSupabase };
}

/**
 * Persists full Label Profile & Merchant Settings edits from LabelSpecsDrawer or TeamBillingTab to Supabase.
 */
export async function saveLabelProfileSettingsToSupabase(
  userProfile: UserProfile
): Promise<boolean> {
  const supabase = getSupabase();
  if (!supabase || !userProfile?.id) return false;

  let labelId =
    userProfile.label_id && isValidLabelUuid(userProfile.label_id)
      ? userProfile.label_id
      : ((userProfile as any)?.label_metadata?.label_id && isValidLabelUuid((userProfile as any).label_metadata.label_id)
          ? (userProfile as any).label_metadata.label_id
          : undefined);

  if (!labelId) {
    try {
      const { data: existingLabelRow } = await supabase
        .from('labels')
        .select('id')
        .eq('owner_id', userProfile.id)
        .order('updated_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      if (existingLabelRow?.id && isValidLabelUuid(existingLabelRow.id)) {
        labelId = existingLabelRow.id;
      }
    } catch {}
  }

  if (!labelId && userProfile.label_company_name) {
    labelId = generateUUID();
  }

  const hasExplicitBio =
    typeof (userProfile as any).label_bio === 'string' ||
    typeof (userProfile as any)?.label_metadata?.bio === 'string';
  const resolvedBio =
    typeof (userProfile as any).label_bio === 'string'
      ? (userProfile as any).label_bio
      : typeof (userProfile as any)?.label_metadata?.bio === 'string'
        ? (userProfile as any).label_metadata.bio
        : '';
  const resolvedLinks =
    (userProfile as any).label_links ??
    (userProfile as any).links ??
    (userProfile as any)?.label_metadata?.links;

  const labelMetadataBlob: Record<string, any> = {
    ...((userProfile as any)?.label_metadata || {}),
    ...(labelId ? { id: labelId, label_id: labelId } : {}),
    label_name: userProfile.label_company_name || '',
    label_company_name: userProfile.label_company_name || '',
    handle: userProfile.label_url_slug || '',
    label_url_slug: userProfile.label_url_slug || '',
    headquarters: userProfile.label_headquarters || '',
    founded_year: userProfile.label_founded_year || '',
    roster_count: userProfile.label_roster_count || '',
    security_pin: userProfile.label_security_pin || '',
    band_roster: userProfile.label_band_roster || [],
    sub_labels: userProfile.label_sub_labels || [],
    legal_entity_type: userProfile.label_legal_entity_type || 'LLC',
    tax_registration_number: userProfile.label_tax_registration_number || '',
    master_distro_model: userProfile.label_master_distro_model || 'IN_HOUSE_FULFILLMENT',
    shipping_postal_code: userProfile.label_shipping_postal_code || '',
    shipping_country: userProfile.label_shipping_country || 'US',
    default_contract_split: userProfile.label_default_contract_split ?? 50,
    digital_accreditation_scheme: userProfile.label_digital_accreditation_scheme || 'LABEL_PROVIDES_INDEPENDENT_CODES',
    genres: userProfile.label_genres || [],
    logo_url: userProfile.label_avatar || '',
    banner_url: userProfile.label_banner || '',
    bio: resolvedBio,
    ...(resolvedLinks !== undefined ? { links: resolvedLinks } : {}),
    stripe_account_id: userProfile.stripe_account_id || '',
    paypal_email: userProfile.paypal_email || '',
    setup_payment_later: Boolean(userProfile.label_setup_payment_later),
    plan_tier: userProfile.label_plan_tier || 'DISTRO_SEED',
    billing_cycle: userProfile.label_billing_cycle || 'monthly',
    is_registered: true,
    updated_at: new Date().toISOString(),
  };

  let ok = false;

  if (labelId && isValidLabelUuid(labelId)) {
    try {
      const { error } = await executeWithSchemaResilience(
        async (sanitized) => {
          return await supabase.from('labels').upsert(sanitized, { onConflict: 'id' });
        },
        {
          id: labelId,
          owner_id: userProfile.id,
          name: userProfile.label_company_name || '',
          company_name: userProfile.label_company_name || '',
          slug: userProfile.label_url_slug || '',
          handle: userProfile.label_url_slug || '',
          headquarters: userProfile.label_headquarters || '',
          founded_year: userProfile.label_founded_year || '',
          legal_entity_type: userProfile.label_legal_entity_type || 'LLC',
          tax_registration_number: userProfile.label_tax_registration_number || '',
          master_distro_model: userProfile.label_master_distro_model || 'IN_HOUSE_FULFILLMENT',
          default_contract_split: userProfile.label_default_contract_split ?? 50,
          genres: userProfile.label_genres || [],
          logo_url: userProfile.label_avatar || '',
          avatar_url: userProfile.label_avatar || '',
          banner_url: userProfile.label_banner || '',
          bio: resolvedBio,
          ...(resolvedLinks !== undefined ? { links: resolvedLinks } : {}),
          metadata: labelMetadataBlob,
          updated_at: new Date().toISOString(),
        }
      );
      if (!error) ok = true;
    } catch {}
  }

  try {
    const existingCreativeMeta =
      (userProfile.creative_metadata && typeof userProfile.creative_metadata === 'object'
        ? userProfile.creative_metadata
        : {}) as Record<string, any>;
    const { label_profile: _staleLabelProfile, ...cleanCreativeMeta } = existingCreativeMeta;

    const profilePayload: Record<string, any> = {
      ...(labelId ? { label_id: labelId } : {}),
      label_company_name: userProfile.label_company_name || '',
      label_url_slug: userProfile.label_url_slug || '',
      label_headquarters: userProfile.label_headquarters || '',
      label_founded_year: userProfile.label_founded_year || '',
      label_roster_count: userProfile.label_roster_count || '',
      label_band_roster: userProfile.label_band_roster || [],
      label_sub_labels: userProfile.label_sub_labels || [],
      label_legal_entity_type: userProfile.label_legal_entity_type || 'LLC',
      label_tax_registration_number: userProfile.label_tax_registration_number || '',
      label_master_distro_model: userProfile.label_master_distro_model || 'IN_HOUSE_FULFILLMENT',
      label_shipping_postal_code: userProfile.label_shipping_postal_code || '',
      label_shipping_country: userProfile.label_shipping_country || 'US',
      label_default_contract_split: userProfile.label_default_contract_split ?? 50,
      label_digital_accreditation_scheme: userProfile.label_digital_accreditation_scheme || 'LABEL_PROVIDES_INDEPENDENT_CODES',
      label_genres: userProfile.label_genres || [],
      label_avatar: userProfile.label_avatar || '',
      label_banner: userProfile.label_banner || '',
      ...(hasExplicitBio ? { label_bio: resolvedBio } : {}),
      ...(resolvedLinks !== undefined ? { label_links: resolvedLinks } : {}),
      stripe_account_id: userProfile.stripe_account_id || null,
      paypal_email: userProfile.paypal_email || null,
      label_setup_payment_later: Boolean(userProfile.label_setup_payment_later),
      label_metadata: labelMetadataBlob,
      ...(existingCreativeMeta.label_profile ? { creative_metadata: cleanCreativeMeta } : {}),
      updated_at: new Date().toISOString(),
    };

    const { error } = await executeWithSchemaResilience(
      async (sanitized) => {
        return await supabase.from('profiles').update(sanitized).eq('id', userProfile.id);
      },
      profilePayload
    );
    if (!error) ok = true;
    invalidateSupabaseQueryCache(`label_hydration_${userProfile.id}`);
  } catch (err) {
    console.warn('[labelService] saveLabelProfileSettingsToSupabase warning:', err);
  }

  return ok;
}

/**
 * Persists Label Simple / Full Command preference without altering active_workspace.
 */
export async function saveLabelViewModeToSupabase(
  userId: string | undefined,
  mode: 'simple' | 'full'
): Promise<void> {
  const supabase = getSupabase();
  if (!supabase || !userId) return;
  try {
    await executeWithSchemaResilience(
      async (sanitized) => {
        return await supabase.from('profiles').update(sanitized).eq('id', userId);
      },
      {
        label_view_mode: mode,
      }
    );
  } catch (err) {
    console.warn('[labelService] saveLabelViewModeToSupabase warning:', err);
  }
}

/**
 * Hydrates Label ownership fields on login / session restore (explicit scalar columns, cached).
 */
export async function hydrateLabelOwnershipForProfile(
  userProfile: UserProfile
): Promise<Partial<UserProfile> | null> {
  const supabase = getSupabase();
  if (!supabase || !userProfile?.id) return null;

  return await cachedSupabaseQuery(
    `label_hydration_${userProfile.id}`,
    async () => {
      try {
        // 1. Check `labels` table first (explicit scalar columns only)
        let labelRow: any = null;
        const labelColumns =
          'id, owner_id, name, company_name, slug, handle, headquarters, founded_year, legal_entity_type, tax_registration_number, master_distro_model, default_contract_split, genres, logo_url, avatar_url, banner_url, metadata';
        try {
          const { data } = await supabase
            .from('labels')
            .select(labelColumns)
            .eq('owner_id', userProfile.id)
            .order('updated_at', { ascending: false })
            .limit(1)
            .maybeSingle();
          if (data) labelRow = data;
        } catch {
          // Table may not exist or lack owner_id
        }

        // 2. Fallback to `profiles` metadata (strictly label_metadata or legacy creative_metadata.label_profile read-only)
        const existingCreativeMeta = (userProfile.creative_metadata || {}) as Record<string, any>;
        let profileLabelMeta: Record<string, any> | null =
          (userProfile as any).label_metadata || existingCreativeMeta.label_profile || null;

        if (!labelRow && !profileLabelMeta) {
          try {
            const { data } = await supabase
              .from('profiles')
              .select('label_id, label_company_name, label_url_slug, label_avatar, label_banner, label_metadata, creative_metadata')
              .eq('id', userProfile.id)
              .maybeSingle();
            if (data) {
              const cm = (data.creative_metadata || {}) as Record<string, any>;
              profileLabelMeta = (data as any).label_metadata || cm.label_profile || null;
              if (!profileLabelMeta && (data.label_id || data.label_company_name)) {
                profileLabelMeta = {
                  id: data.label_id,
                  label_id: data.label_id,
                  label_company_name: data.label_company_name,
                  label_url_slug: data.label_url_slug,
                  logo_url: data.label_avatar,
                  banner_url: data.label_banner,
                  is_registered: true,
                };
              }
            }
          } catch {}
        }

        // 2b. Fallback lookup in `labels` by slug/company_name if owner_id row was absent
        if (!labelRow) {
          const fallbackSlug = sanitizeSlug(
            userProfile.label_url_slug || profileLabelMeta?.label_url_slug || profileLabelMeta?.handle || ''
          );
          const fallbackName = String(
            userProfile.label_company_name || profileLabelMeta?.label_company_name || profileLabelMeta?.label_name || ''
          ).trim();
          if (fallbackSlug || fallbackName) {
            try {
              const query = supabase.from('labels').select(labelColumns);
              const { data } = fallbackSlug
                ? await query.eq('slug', fallbackSlug).limit(1).maybeSingle()
                : await query.ilike('company_name', fallbackName).limit(1).maybeSingle();
              if (data) labelRow = data;
            } catch {}
          }
        }

        const existingWorkspaceLabelId = (() => {
          const rw = Array.isArray(userProfile.registered_workspaces) ? userProfile.registered_workspaces : [];
          for (const entry of rw) {
            if (entry && typeof entry === 'object' && String((entry as any).type || '').toLowerCase() === 'label') {
              const cand = String((entry as any).id || '').trim();
              if (cand && cand !== userProfile.id && cand !== 'label_entity') {
                return cand;
              }
            }
          }
          return '';
        })();

        const resolvedId =
          labelRow?.id ||
          (userProfile.label_id && userProfile.label_id !== userProfile.id ? userProfile.label_id : '') ||
          profileLabelMeta?.label_id ||
          profileLabelMeta?.id ||
          existingWorkspaceLabelId ||
          '';
        const resolvedName =
          labelRow?.company_name ||
          labelRow?.name ||
          profileLabelMeta?.label_company_name ||
          profileLabelMeta?.label_name ||
          userProfile.label_company_name ||
          '';

        if (!resolvedId && !resolvedName) return null;

        const meta = { ...(profileLabelMeta || {}), ...(labelRow?.metadata || {}) };
        const canonicalSlug =
          labelRow?.slug ||
          labelRow?.handle ||
          meta.label_url_slug ||
          meta.handle ||
          userProfile.label_url_slug ||
          sanitizeSlug(resolvedName);
        const finalLabelId = resolvedId || (canonicalSlug ? `label:${canonicalSlug}` : 'label:primary');

        return {
          label_id: finalLabelId,
          label_company_name: resolvedName,
          label_url_slug: canonicalSlug,
          label_headquarters: labelRow?.headquarters || meta.headquarters || userProfile.label_headquarters || '',
          label_founded_year: labelRow?.founded_year || meta.founded_year || userProfile.label_founded_year || '',
          label_legal_entity_type: labelRow?.legal_entity_type || meta.legal_entity_type || userProfile.label_legal_entity_type || 'LLC',
          label_tax_registration_number: labelRow?.tax_registration_number || meta.tax_registration_number || userProfile.label_tax_registration_number || '',
          label_master_distro_model: labelRow?.master_distro_model || meta.master_distro_model || userProfile.label_master_distro_model || 'IN_HOUSE_FULFILLMENT',
          label_default_contract_split: labelRow?.default_contract_split ?? meta.default_contract_split ?? userProfile.label_default_contract_split ?? 50,
          label_genres: labelRow?.genres || meta.genres || userProfile.label_genres || [],
          label_avatar: labelRow?.logo_url || labelRow?.avatar_url || meta.logo_url || userProfile.label_avatar || '',
          label_banner: labelRow?.banner_url || meta.banner_url || userProfile.label_banner || '',
          label_band_roster: meta.band_roster || userProfile.label_band_roster || [],
          label_sub_labels: meta.sub_labels || userProfile.label_sub_labels || [],
          label_shipping_postal_code: meta.shipping_postal_code || userProfile.label_shipping_postal_code || '',
          label_shipping_country: meta.shipping_country || userProfile.label_shipping_country || 'US',
          label_digital_accreditation_scheme: meta.digital_accreditation_scheme || userProfile.label_digital_accreditation_scheme || 'LABEL_PROVIDES_INDEPENDENT_CODES',
          label_metadata: { ...meta, id: finalLabelId, label_id: finalLabelId, is_registered: true },
        } as Partial<UserProfile>;
      } catch {
        return null;
      }
    },
    30_000
  );
}

const LOCAL_SNAPSHOT_PREFIX = 'nexus_label_workspace_snapshot_';

export function getLocalLabelSnapshot(labelId: string): LabelWorkspaceSnapshot | null {
  if (!labelId) return null;
  try {
    const raw = localStorage.getItem(`${LOCAL_SNAPSHOT_PREFIX}${labelId}`);
    if (!raw) return null;
    return JSON.parse(raw) as LabelWorkspaceSnapshot;
  } catch {
    return null;
  }
}

export function saveLocalLabelSnapshot(labelId: string, snapshot: LabelWorkspaceSnapshot): void {
  if (!labelId) return;
  try {
    localStorage.setItem(`${LOCAL_SNAPSHOT_PREFIX}${labelId}`, JSON.stringify(snapshot));
  } catch {}
}

/**
 * Loads the persisted Label workspace operational state (roster, catalog, orders, transactions,
 * calendar events, storefront config, van stock, tax EINs, team) from Supabase with local fallback.
 */
export async function fetchLabelWorkspaceSnapshot(
  userId: string | undefined,
  labelId: string | undefined
): Promise<LabelWorkspaceSnapshot | null> {
  const effectiveKey = labelId || userId || '';
  const localFallback = getLocalLabelSnapshot(effectiveKey);
  const supabase = getSupabase();
  if (!supabase || !userId) return localFallback;

  return await cachedSupabaseQuery(
    `label_snapshot_${effectiveKey}`,
    async () => {
      try {
        // Read authoritative snapshot from `profiles.creative_metadata.label_workspace_snapshot`
        try {
          const { data } = await supabase
            .from('profiles')
            .select('creative_metadata')
            .eq('id', userId)
            .maybeSingle();
          const cm = (data?.creative_metadata || {}) as Record<string, any>;
          const ws = cm?.label_workspace_snapshot?.[effectiveKey] || cm?.label_workspace_snapshot?.default;
          if (ws && typeof ws === 'object') {
            saveLocalLabelSnapshot(effectiveKey, ws as LabelWorkspaceSnapshot);
            return ws as LabelWorkspaceSnapshot;
          }
        } catch {}

        return localFallback;
      } catch {
        return localFallback;
      }
    },
    60_000
  );
}

/**
 * Persists the Label workspace operational snapshot to Supabase (`labels.metadata` + `profiles.creative_metadata` fallback)
 * AND optionally mirrors rows into dedicated tables (`label_roster`, `label_catalog_items`, etc.) with schema resilience.
 */
export async function persistLabelWorkspaceSnapshot(
  userProfile: UserProfile,
  labelId: string,
  snapshot: LabelWorkspaceSnapshot,
  changedTable?: 'roster' | 'catalog' | 'orders' | 'transactions' | 'events' | 'settings' | 'team'
): Promise<void> {
  const effectiveKey = labelId || userProfile?.id || '';
  const stamped: LabelWorkspaceSnapshot = {
    ...snapshot,
    updatedAt: new Date().toISOString(),
  };

  saveLocalLabelSnapshot(effectiveKey, stamped);

  const supabase = getSupabase();
  if (!supabase || !userProfile?.id) return;

  // Strip oversized inline base64 blobs (>60KB) before storing in JSONB snapshot so egress stays lean
  const stripLargeBlobs = (obj: any): any => {
    if (typeof obj === 'string') {
      if (obj.startsWith('data:') && obj.length > 60_000) return '';
      return obj;
    }
    if (Array.isArray(obj)) return obj.map(stripLargeBlobs);
    if (obj && typeof obj === 'object') {
      const out: Record<string, any> = {};
      for (const k of Object.keys(obj)) {
        out[k] = stripLargeBlobs(obj[k]);
      }
      return out;
    }
    return obj;
  };

  const cleanSnapshot = stripLargeBlobs(stamped);

  // Persist into `profiles.creative_metadata.label_workspace_snapshot[effectiveKey]` for universal reliability
  try {
    const { data: currentRow } = await supabase
      .from('profiles')
      .select('creative_metadata')
      .eq('id', userProfile.id)
      .maybeSingle();

    const currentCreativeMeta =
      (currentRow?.creative_metadata && typeof currentRow.creative_metadata === 'object'
        ? currentRow.creative_metadata
        : userProfile.creative_metadata && typeof userProfile.creative_metadata === 'object'
          ? userProfile.creative_metadata
          : {}) as Record<string, any>;

    const nextMap = {
      ...(currentCreativeMeta.label_workspace_snapshot || {}),
      [effectiveKey]: cleanSnapshot,
    };

    await executeWithSchemaResilience(
      async (sanitized) => {
        return await supabase.from('profiles').update(sanitized).eq('id', userProfile.id);
      },
      {
        creative_metadata: {
          ...currentCreativeMeta,
          label_workspace_snapshot: nextMap,
        },
        updated_at: stamped.updatedAt,
      }
    );
    invalidateSupabaseQueryCache(`label_snapshot_${effectiveKey}`);
  } catch (err) {
    console.warn(`[labelService] snapshot persist warning (${changedTable || 'general'}):`, err);
  }
}

/**
 * Fetches real conversations for the Label Message Center from Supabase `nexus_chats`
 * scoped strictly to the label owner (explicit scalar columns, bounded).
 */
export async function fetchLabelInboxFromSupabase(userId: string | undefined): Promise<{
  channels: Array<{
    id: string;
    name: string;
    category: string;
    avatarText: string;
    badgeColor: string;
    partnerId?: string;
  }>;
  messages: Record<string, Array<{ id: string; sender: 'label' | 'band'; text: string; timestamp: string }>>;
}> {
  const supabase = getSupabase();
  if (!supabase || !userId) return { channels: [], messages: {} };

  return await cachedSupabaseQuery(
    `label_inbox_${userId}`,
    async () => {
      try {
        const { data, error } = await supabase
          .from('nexus_chats')
          .select('id, sender_id, receiver_id, sender_name, receiver_name, content, message, created_at')
          .or(`sender_id.eq.${userId},receiver_id.eq.${userId}`)
          .order('created_at', { ascending: false })
          .limit(50);

        if (error || !Array.isArray(data) || data.length === 0) {
          return { channels: [], messages: {} };
        }

        const chronological = data.slice().reverse();

        const channelMap = new Map<
          string,
          { id: string; name: string; category: string; avatarText: string; badgeColor: string; partnerId?: string }
        >();
        const msgMap: Record<string, Array<{ id: string; sender: 'label' | 'band'; text: string; timestamp: string }>> = {};

        chronological.forEach((row: any) => {
          const isMe = row.sender_id === userId;
          const partnerId = isMe ? row.receiver_id : row.sender_id;
          if (!partnerId) return;
          const partnerName = (isMe ? row.receiver_name : row.sender_name) || `Contact ${String(partnerId).slice(0, 6)}`;
          const initials = partnerName
            .split(/\s+/)
            .map((w: string) => w[0] || '')
            .join('')
            .toUpperCase()
            .slice(0, 2) || 'NX';

          if (!channelMap.has(partnerId)) {
            channelMap.set(partnerId, {
              id: partnerId,
              name: partnerName,
              category: 'Direct Thread',
              avatarText: initials,
              badgeColor: 'text-[#f97316] bg-orange-950/30 border-[#f97316]/30',
              partnerId,
            });
          }

          if (!msgMap[partnerId]) msgMap[partnerId] = [];
          msgMap[partnerId].push({
            id: String(row.id || generateUUID()),
            sender: isMe ? 'label' : 'band',
            text: row.content || row.message || '',
            timestamp: row.created_at
              ? formatTimeWithPreference(row.created_at, resolveLocalePreferences().timeFormat)
              : 'Now',
          });
        });

        return {
          channels: Array.from(channelMap.values()),
          messages: msgMap,
        };
      } catch {
        return { channels: [], messages: {} };
      }
    },
    45_000
  );
}

export async function sendLabelInboxMessageToSupabase(
  userProfile: UserProfile,
  partnerId: string,
  partnerName: string,
  text: string
): Promise<boolean> {
  const supabase = getSupabase();
  if (!supabase || !userProfile?.id || !partnerId || !text.trim() || text.includes('data:image/')) return false;
  try {
    const { error } = await executeWithSchemaResilience(
      async (sanitized) => {
        return await supabase.from('nexus_chats').insert(sanitized);
      },
      {
        sender_id: userProfile.id,
        receiver_id: partnerId,
        sender_name: userProfile.label_company_name || userProfile.name || 'Record Label',
        receiver_name: partnerName,
        content: text.trim(),
        message: text.trim(),
        created_at: new Date().toISOString(),
      }
    );
    if (!error) {
      invalidateSupabaseQueryCache(`label_inbox_${userProfile.id}`);
    }
    return !error;
  } catch {
    return false;
  }
}

/**
 * Derives a clean 2–4 character uppercase catalog prefix from an imprint or parent label name
 * (e.g. "Apex Brutality Recordings" -> "ABR", "United Guttural Records" -> "UGR").
 */
export function deriveImprintPrefix(imprintName?: string, fallbackLabelName?: string): string {
  const source = (imprintName || fallbackLabelName || '').trim();
  if (!source) return 'NX';
  const words = source
    .replace(/[^a-zA-Z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
  if (words.length >= 2) {
    return words
      .slice(0, 3)
      .map((w) => w[0].toUpperCase())
      .join('');
  }
  return source.replace(/[^a-zA-Z0-9]/g, '').slice(0, 3).toUpperCase() || 'NX';
}

/**
 * Formats catalog numbers cleanly with monospace imprint prefixes (e.g. ABR-001, UGR-014, UBR-009).
 */
export function formatCatalogNumber(
  rawCatalogId?: string | null,
  imprintName?: string,
  fallbackLabelName?: string,
  fallbackIndex = 1
): string {
  const prefix = deriveImprintPrefix(imprintName, fallbackLabelName);
  const cleaned = String(rawCatalogId || '').trim().toUpperCase();
  if (cleaned && /^[A-Z]{2,5}-\d{2,5}$/.test(cleaned)) {
    return cleaned;
  }
  const digits = cleaned.replace(/[^0-9]/g, '');
  if (digits.length > 0) {
    return `${prefix}-${digits.padStart(3, '0')}`;
  }
  return `${prefix}-${String(Math.max(1, fallbackIndex)).padStart(3, '0')}`;
}

/**
 * Live debounced autocomplete search against Supabase `bands` (by band_name or custom_slug),
 * using explicit scalar columns and a tight limit to keep egress minimal.
 */
export async function searchNexusBandsForLabel(query: string): Promise<NexusBandSearchResult[]> {
  const supabase = getSupabase();
  const cleaned = query.trim().replace(/[%_,]/g, '');
  if (!supabase || cleaned.length < 1) return [];

  const slugQuery = sanitizeSlug(cleaned);
  const resultsMap = new Map<string, NexusBandSearchResult>();

  const extractPrimaryGenre = (raw: any): string | undefined => {
    if (!raw) return undefined;
    if (Array.isArray(raw)) {
      const first = raw.find((item) => typeof item === 'string' && item.trim().length > 0);
      return first ? first.trim() : undefined;
    }
    if (typeof raw === 'string') {
      const trimmed = raw.trim();
      if (!trimmed) return undefined;
      if (trimmed.startsWith('[')) {
        try {
          const parsed = JSON.parse(trimmed);
          if (Array.isArray(parsed) && parsed[0]) return String(parsed[0]).trim();
        } catch {
          // fall through to comma split
        }
      }
      return trimmed.split(',')[0]?.trim() || undefined;
    }
    return undefined;
  };

  try {
    const orClauses = [
      `band_name.ilike.%${cleaned}%`,
      `custom_slug.ilike.%${cleaned}%`,
      ...(slugQuery && slugQuery !== cleaned.toLowerCase() ? [`custom_slug.ilike.%${slugQuery}%`] : []),
    ].join(',');

    let { data, error } = await supabase
      .from('bands')
      .select('id, band_name, custom_slug, logo_url, city, state_province, micro_genres, creator_id')
      .or(orClauses)
      .order('band_name', { ascending: true })
      .limit(12);

    // Schema-resilient fallback if micro_genres or state_province differs on older DB instances
    if (error) {
      console.warn('[labelService] searchNexusBandsForLabel primary bands query error, retrying minimal projection:', error.message);
      const retry = await supabase
        .from('bands')
        .select('id, band_name, custom_slug, logo_url, city, creator_id')
        .or(orClauses)
        .order('band_name', { ascending: true })
        .limit(12);
      data = retry.data as any;
      error = retry.error;
    }

    if (!error && Array.isArray(data)) {
      data.forEach((row: any) => {
        if (!row?.id || !row?.band_name) return;
        const slug = row.custom_slug || sanitizeSlug(row.band_name);
        resultsMap.set(String(row.id), {
          id: String(row.id),
          band_name: String(row.band_name),
          custom_slug: slug,
          logo_url: row.logo_url || undefined,
          city: row.city || undefined,
          state_province: row.state_province || undefined,
          genre: extractPrimaryGenre(row.micro_genres),
          owner_user_id: row.creator_id || undefined,
        });
      });
    }
  } catch (err) {
    console.warn('[labelService] searchNexusBandsForLabel bands query warning:', err);
  }

  // Fallback to band-type profiles if fewer than 6 results
  if (resultsMap.size < 6) {
    try {
      const { data: pRows, error: pErr } = await supabase
        .from('profiles')
        .select('id, band_name, full_name, avatar_url, city, state_province, genre_tags')
        .eq('account_type', 'band')
        .or(`band_name.ilike.%${cleaned}%,full_name.ilike.%${cleaned}%`)
        .limit(8);

      if (!pErr && Array.isArray(pRows)) {
        pRows.forEach((p: any) => {
          const name = p.band_name || p.full_name;
          if (!p?.id || !name) return;
          const dupByName = Array.from(resultsMap.values()).some(
            (existing) => existing.band_name.toLowerCase() === String(name).toLowerCase()
          );
          if (!dupByName) {
            resultsMap.set(String(p.id), {
              id: String(p.id),
              band_name: String(name),
              custom_slug: sanitizeSlug(name),
              logo_url: p.avatar_url || undefined,
              city: p.city || undefined,
              state_province: p.state_province || undefined,
              genre: extractPrimaryGenre(p.genre_tags),
              owner_user_id: String(p.id),
            });
          }
        });
      }
    } catch {
      // silent fallback
    }
  }

  return Array.from(resultsMap.values()).slice(0, 10);
}

/**
 * Persists a newly signed / offered band to Supabase `label_roster` (with schema resilience)
 * and sends a real offer notification to the matched band owner in `nexus_notifications`.
 */
export async function persistLabelRosterBandAndOffer(
  userProfile: UserProfile,
  labelId: string | undefined,
  band: LabelRosterBand
): Promise<{ rosterPersisted: boolean; notificationSent: boolean }> {
  const supabase = getSupabase();
  if (!supabase || !userProfile?.id) {
    return { rosterPersisted: false, notificationSent: false };
  }

  let rosterPersisted = false;
  let notificationSent = false;
  const resolvedLabelName = userProfile.label_company_name || 'Record Label';

  // 1. Persist into `label_roster` table if present
  try {
    const rowPayload: Record<string, any> = {
      id: isValidLabelUuid(band.id) ? band.id : generateUUID(),
      label_id: labelId && isValidLabelUuid(labelId) ? labelId : userProfile.id,
      owner_id: userProfile.id,
      band_id: band.band_id && isValidLabelUuid(band.band_id) ? band.band_id : null,
      band_name: band.name,
      handle: band.handle,
      imprint: band.imprint || resolvedLabelName,
      deal_scope: band.deal_scope || 'Album / EP Deal',
      cycle_status: band.status,
      status: band.contract_status || 'active',
      physical_split: band.revenue_split,
      digital_split: band.digital_split ?? 70,
      advance_amount: band.advance_amount ?? 0,
      unrecouped_balance: band.unrecouped_balance ?? 0,
      contact_email: band.contact_email || null,
      active_lp: band.active_lp,
      created_at: band.created_at || new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };

    const { error } = await executeWithSchemaResilience(
      async (sanitized) => await supabase.from('label_roster').upsert(sanitized, { onConflict: 'id' }),
      rowPayload
    );
    if (!error) rosterPersisted = true;
  } catch {
    // Table may not exist yet; snapshot persistence in `labels` / `profiles` remains authoritative
  }

  // 2. Send two-way roster offer notification to matched Nexus Core band owner
  const targetUserId = band.owner_user_id;
  if (band.contract_status === 'pending_acceptance' && targetUserId && isValidLabelUuid(targetUserId)) {
    try {
      const imprintNote =
        band.imprint && band.imprint.toLowerCase() !== resolvedLabelName.toLowerCase()
          ? ` (${band.imprint})`
          : '';
      const advanceCurrency = (userProfile as any).currency || resolveLocalePreferences(null, userProfile).currency;
      const advanceNote =
        (band.advance_amount || 0) > 0
          ? ` · ${formatCurrency(Number(band.advance_amount), advanceCurrency)} advance`
          : '';

      const { error } = await executeWithSchemaResilience(
        async (clean) => await supabase.from('nexus_notifications').insert([clean]),
        {
          id: generateUUID(),
          user_id: targetUserId,
          actor_id: isValidLabelUuid(userProfile.id) ? userProfile.id : null,
          title: `Label Roster Offer from ${resolvedLabelName}`,
          message: `${resolvedLabelName}${imprintNote} invited ${band.name} to a ${band.deal_scope || 'Roster Deal'} (${band.revenue_split}% Physical / ${band.digital_split ?? 70}% Digital${advanceNote}).`,
          type: 'label_roster_offer',
          data: {
            label_id: labelId || userProfile.id,
            label_name: resolvedLabelName,
            imprint: band.imprint || resolvedLabelName,
            band_id: band.band_id || band.id,
            band_name: band.name,
            deal_scope: band.deal_scope,
            physical_split: band.revenue_split,
            digital_split: band.digital_split ?? 70,
            advance_amount: band.advance_amount ?? 0,
            category: 'LABEL',
          },
          is_read: false,
          created_at: new Date().toISOString(),
        }
      );
      if (!error) notificationSent = true;
    } catch (err) {
      console.warn('[labelService] Roster offer notification warning:', err);
    }
  }

  return { rosterPersisted, notificationSent };
}

/**
 * Updates an existing roster band's Release Pipeline stage, Deal Terms, or Asset Vault fields in Supabase `label_roster`.
 */
export async function updateLabelRosterBandInSupabase(
  userProfile: UserProfile,
  labelId: string | undefined,
  band: LabelRosterBand
): Promise<boolean> {
  const supabase = getSupabase();
  if (!supabase || !userProfile?.id) return false;

  try {
    const resolvedLabelName = userProfile.label_company_name || 'Record Label';
    const rowPayload: Record<string, any> = {
      id: isValidLabelUuid(band.id) ? band.id : undefined,
      label_id: labelId && isValidLabelUuid(labelId) ? labelId : userProfile.id,
      owner_id: userProfile.id,
      band_id: band.band_id && isValidLabelUuid(band.band_id) ? band.band_id : null,
      band_name: band.name,
      handle: band.handle,
      imprint: band.imprint || resolvedLabelName,
      deal_scope: band.deal_scope || 'Album / EP Deal',
      cycle_status: band.status,
      status: band.contract_status || 'active',
      physical_split: band.revenue_split,
      digital_split: band.digital_split ?? 70,
      advance_amount: band.advance_amount ?? 0,
      recouped_amount: band.recouped_amount ?? 0,
      unrecouped_balance: band.unrecouped_balance ?? 0,
      release_pipeline_stage: band.release_pipeline_stage ?? 0,
      master_files_url: band.master_files_url || null,
      artwork_files_url: band.artwork_files_url || null,
      pressing_plant: band.pressing_plant || null,
      vault_notes: band.vault_notes || null,
      active_lp: band.active_lp,
      updated_at: new Date().toISOString(),
    };

    if (!rowPayload.id) {
      delete rowPayload.id;
    }

    const { error } = await executeWithSchemaResilience(
      async (sanitized) => {
        if (sanitized.id) {
          return await supabase.from('label_roster').upsert(sanitized, { onConflict: 'id' });
        }
        return await supabase
          .from('label_roster')
          .update(sanitized)
          .eq('owner_id', userProfile.id)
          .eq('band_name', band.name);
      },
      rowPayload
    );
    return !error;
  } catch {
    return false;
  }
}

/**
 * Fetches incoming A&R demo submissions from `nexus_notifications` and `label_demo_submissions` (bounded).
 */
export async function fetchIncomingLabelDemoPitches(
  userId: string | undefined,
  labelId: string | undefined
): Promise<LabelDemoSubmission[]> {
  const supabase = getSupabase();
  if (!supabase || !userId) return [];

  return await cachedSupabaseQuery(
    `label_demo_pitches_${userId}_${labelId || 'default'}`,
    async () => {
      const results: LabelDemoSubmission[] = [];
      const seenIds = new Set<string>();

      // 1. Check incoming demo pitch notifications sent to the label owner
      try {
        const { data, error } = await supabase
          .from('nexus_notifications')
          .select('id, actor_id, title, message, type, data, created_at')
          .eq('user_id', userId)
          .in('type', ['demo_submission', 'label_demo_pitch', 'ar_demo'])
          .order('created_at', { ascending: false })
          .limit(25);

        if (!error && Array.isArray(data)) {
          data.forEach((row: any) => {
            const d = (row.data && typeof row.data === 'object' ? row.data : {}) as Record<string, any>;
            const bandName = String(d.band_name || row.title || 'Nexus Core Band').trim();
            const id = `pitch_${row.id}`;
            if (seenIds.has(id)) return;
            seenIds.add(id);
            results.push({
              id,
              band_id: d.band_id || undefined,
              owner_user_id: d.owner_user_id || row.actor_id || undefined,
              band_name: bandName,
              handle: d.handle || sanitizeSlug(bandName),
              genre: d.genre || undefined,
              city: d.city || undefined,
              state: d.state || undefined,
              contact_email: d.contact_email || undefined,
              demo_title: String(d.demo_title || row.title || 'Unreleased Demo Pitch'),
              demo_url: String(d.demo_url || d.audio_url || d.link || ''),
              pitch_notes: String(d.pitch_notes || row.message || ''),
              avatar_url: d.avatar_url || undefined,
              source: 'nexus_pitch',
              status: d.status === 'archived' || d.status === 'converted' ? d.status : 'pending',
              submitted_at: row.created_at || new Date().toISOString(),
            });
          });
        }
      } catch {
        // non-fatal
      }

      // 2. Check optional dedicated `label_demo_submissions` table
      try {
        const targetLabelId = labelId && isValidLabelUuid(labelId) ? labelId : userId;
        const { data, error } = await supabase
          .from('label_demo_submissions')
          .select('id, band_id, owner_user_id, band_name, handle, genre, city, state, contact_email, demo_title, demo_url, pitch_notes, avatar_url, source, status, created_at')
          .or(`label_id.eq.${targetLabelId},owner_id.eq.${userId}`)
          .order('created_at', { ascending: false })
          .limit(25);

        if (!error && Array.isArray(data)) {
          data.forEach((row: any) => {
            const id = String(row.id);
            if (seenIds.has(id)) return;
            seenIds.add(id);
            results.push({
              id,
              band_id: row.band_id || undefined,
              owner_user_id: row.owner_user_id || undefined,
              band_name: String(row.band_name || 'Demo Band'),
              handle: row.handle || sanitizeSlug(row.band_name || 'demo'),
              genre: row.genre || undefined,
              city: row.city || undefined,
              state: row.state || undefined,
              contact_email: row.contact_email || undefined,
              demo_title: String(row.demo_title || 'Demo Recording'),
              demo_url: String(row.demo_url || ''),
              pitch_notes: row.pitch_notes || undefined,
              avatar_url: row.avatar_url || undefined,
              source: row.source === 'manual' ? 'manual' : 'nexus_pitch',
              status: row.status === 'archived' || row.status === 'converted' ? row.status : 'pending',
              submitted_at: row.created_at || new Date().toISOString(),
            });
          });
        }
      } catch {
        // Table may not exist yet; snapshot persistence remains authoritative
      }

      return results;
    },
    60_000
  );
}

/**
 * Persists a logged/updated A&R demo submission to `label_demo_submissions` with schema resilience.
 */
export async function persistLabelDemoSubmissionToSupabase(
  userProfile: UserProfile,
  labelId: string | undefined,
  submission: LabelDemoSubmission
): Promise<boolean> {
  const supabase = getSupabase();
  if (!supabase || !userProfile?.id) return false;

  try {
    const payload: Record<string, any> = {
      id: isValidLabelUuid(submission.id) ? submission.id : generateUUID(),
      label_id: labelId && isValidLabelUuid(labelId) ? labelId : userProfile.id,
      owner_id: userProfile.id,
      band_id: submission.band_id && isValidLabelUuid(submission.band_id) ? submission.band_id : null,
      owner_user_id: submission.owner_user_id && isValidLabelUuid(submission.owner_user_id) ? submission.owner_user_id : null,
      band_name: submission.band_name,
      handle: submission.handle || sanitizeSlug(submission.band_name),
      genre: submission.genre || null,
      city: submission.city || null,
      state: submission.state || null,
      contact_email: submission.contact_email || null,
      demo_title: submission.demo_title,
      demo_url: submission.demo_url,
      pitch_notes: submission.pitch_notes || null,
      avatar_url: submission.avatar_url || null,
      source: submission.source,
      status: submission.status,
      created_at: submission.submitted_at || new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };

    const { error } = await executeWithSchemaResilience(
      async (sanitized) => await supabase.from('label_demo_submissions').upsert(sanitized, { onConflict: 'id' }),
      payload
    );
    if (!error) {
      invalidateSupabaseQueryCache(`label_demo_pitches_${userProfile.id}_${labelId || 'default'}`);
    }
    return !error;
  } catch {
    return false;
  }
}

export interface CommunityReleaseCandidate {
  source_release_id: string;
  band_id: string;
  band_name: string;
  title: string;
  year: string;
  type: 'Album' | 'EP' | 'Single' | 'Demo' | 'Split';
  cover_url: string;
  label_tag: string;
  catalog_id?: string;
  tracks: Array<{
    id: string;
    num: string;
    title: string;
    duration: string;
    lyrics: string;
    stream_url?: string;
  }>;
  matchedImprint?: string;
  isImprintMatch: boolean;
}

function normalizeImprintStem(raw: string): string {
  return String(raw || '')
    .toLowerCase()
    .replace(/\b(records|recordings|music|productions|distro|distribution|llc|inc)\b/g, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function matchLabelImprint(
  releaseLabelTag: string,
  parentLabelName: string,
  subImprints: string[] = []
): { isMatch: boolean; matchedImprint?: string } {
  const rawTag = String(releaseLabelTag || '').trim();
  if (!rawTag) return { isMatch: false };

  const configured = Array.from(
    new Set([parentLabelName, ...(subImprints || [])].map((s) => String(s || '').trim()).filter(Boolean))
  );
  if (configured.length === 0) return { isMatch: false };

  const tagSegments = rawTag
    .split(/[\/,;]+/)
    .map((s) => s.trim())
    .filter(Boolean);

  for (const imp of configured) {
    const impLower = imp.toLowerCase();
    const impStem = normalizeImprintStem(imp);
    for (const seg of tagSegments) {
      const segLower = seg.toLowerCase();
      if (segLower === impLower) {
        return { isMatch: true, matchedImprint: imp };
      }
      const segStem = normalizeImprintStem(seg);
      if (
        segStem.length >= 4 &&
        impStem.length >= 4 &&
        (segStem === impStem || segStem.includes(impStem) || impStem.includes(segStem))
      ) {
        return { isMatch: true, matchedImprint: imp };
      }
    }
  }

  return { isMatch: false };
}

function normalizeReleaseType(raw?: string): 'Album' | 'EP' | 'Single' | 'Demo' | 'Split' {
  const lower = String(raw || '').toLowerCase().trim();
  if (lower.includes('ep')) return 'EP';
  if (lower.includes('single')) return 'Single';
  if (lower.includes('demo')) return 'Demo';
  if (lower.includes('split')) return 'Split';
  return 'Album';
}

function normalizeReleaseYear(rawDateOrYear?: string): string {
  const str = String(rawDateOrYear || '').trim();
  const match = str.match(/\b(19\d{2}|20\d{2})\b/);
  return match ? match[1] : str.slice(0, 4);
}

/**
 * Queries a band's community discography across Supabase (`bands`, `band_releases`, `releases`)
 * and seeded Nexus Core community records (`communityBandManager`), tagging imprint matches.
 */
export async function fetchBandCommunityDiscography(params: {
  bandId?: string;
  bandName: string;
  parentLabelName: string;
  subImprints?: string[];
}): Promise<CommunityReleaseCandidate[]> {
  const { bandId, bandName, parentLabelName, subImprints = [] } = params;
  const supabase = getSupabase();
  const cleanName = bandName.trim();
  const normBandName = cleanName.toLowerCase().replace(/[^a-z0-9]/g, '');

  const rawItems: Array<{
    id?: string;
    title: string;
    year: string;
    type?: string;
    cover_url?: string;
    label_tag?: string;
    catalog_id?: string;
    tracks?: any[];
  }> = [];

  // 1. Seeded / live communityBandManager archive (fast, authoritative seeded metadata)
  try {
    const { communityBandManager } = await import('../lib/communityBands');
    const matched =
      (bandId ? communityBandManager.getById(bandId) : undefined) ||
      (cleanName ? communityBandManager.findByName(cleanName) : undefined);
    if (matched && Array.isArray(matched.discography)) {
      matched.discography.forEach((rel: any) => {
        if (!rel?.title) return;
        rawItems.push({
          id: rel.id,
          title: String(rel.title).trim(),
          year: normalizeReleaseYear(rel.year || rel.release_date || rel.releaseDate || rel.release_year),
          type: rel.type,
          cover_url:
            rel.cover_url ||
            rel.cover_image ||
            rel.coverUrl ||
            rel.coverImage ||
            rel.image_url ||
            rel.artwork ||
            '',
          label_tag: String(rel.label || rel.record_label || rel.release_info || '').trim(),
          catalog_id: rel.catalog_id || rel.catalogId,
          tracks: Array.isArray(rel.tracks) ? rel.tracks : [],
        });
      });
    }
  } catch (err) {
    console.warn('[labelService] communityBandManager lookup notice:', err);
  }

  if (supabase) {
    // 2. Supabase `bands` row (`discography` JSON field if column exists)
    try {
      const targetUuid = bandId && isValidLabelUuid(bandId) ? bandId : undefined;
      let query = supabase.from('bands').select('id, band_name, record_label, discography');
      query = targetUuid
        ? query.eq('id', targetUuid)
        : query.ilike('band_name', `%${cleanName.replace(/[%_,]/g, '')}%`);
      const { data, error } = await query.limit(1).maybeSingle();
      if (!error && data) {
        const bandDisc = Array.isArray((data as any).discography) ? (data as any).discography : [];
        bandDisc.forEach((rel: any) => {
          if (!rel?.title) return;
          rawItems.push({
            id: rel.id,
            title: String(rel.title).trim(),
            year: normalizeReleaseYear(rel.year || rel.release_date || rel.releaseDate),
            type: rel.type,
            cover_url:
              rel.cover_url ||
              rel.cover_image ||
              rel.coverUrl ||
              rel.coverImage ||
              rel.image_url ||
              '',
            label_tag: String(rel.label || rel.record_label || rel.release_info || '').trim(),
            catalog_id: rel.catalog_id || rel.catalogId,
            tracks: Array.isArray(rel.tracks) ? rel.tracks : [],
          });
        });
      }
    } catch {
      // `discography` column may not exist on `bands`; safe silent fallback
    }

    // 3. Optional Supabase `band_releases` table (bounded by band_id)
    if (bandId && isValidLabelUuid(bandId)) {
      try {
        const { data, error } = await supabase
          .from('band_releases')
          .select('id, band_id, title, release_date, year, type, cover_url, cover_image, label, record_label, catalog_id, tracks')
          .eq('band_id', bandId)
          .limit(50);
        if (!error && Array.isArray(data)) {
          data.forEach((rel: any) => {
            if (!rel?.title) return;
            rawItems.push({
              id: rel.id,
              title: String(rel.title).trim(),
              year: normalizeReleaseYear(rel.year || rel.release_date),
              type: rel.type,
              cover_url: rel.cover_url || rel.cover_image || '',
              label_tag: String(rel.label || rel.record_label || '').trim(),
              catalog_id: rel.catalog_id,
              tracks: Array.isArray(rel.tracks) ? rel.tracks : [],
            });
          });
        }
      } catch {
        // `band_releases` table may not exist; safe silent fallback
      }
    }

    // 4. Supabase `releases` table (community releases synced to `releases`)
    try {
      const { fetchReleasesFromDatabase } = await import('./releasesService');
      const allDbReleases = await fetchReleasesFromDatabase();
      const targetUuid = bandId ? ensureUUID(bandId).toLowerCase() : '';
      allDbReleases.forEach((rel: any) => {
        if (!rel?.title) return;
        const rBandId = String(rel.band_id || '').toLowerCase();
        const rBandNorm = String(rel.band || rel.band_name || rel.artist || '')
          .toLowerCase()
          .replace(/[^a-z0-9]/g, '');
        const matchesBand =
          (bandId && (rBandId === bandId.toLowerCase() || (targetUuid && rBandId === targetUuid))) ||
          (normBandName.length > 2 && rBandNorm === normBandName);
        if (!matchesBand) return;
        // Skip items already flagged as label catalog imports for another context unless original community release
        if (rel.formats?.meta?.importedFromCommunity) return;
        rawItems.push({
          id: rel.id,
          title: String(rel.title).trim(),
          year: normalizeReleaseYear(rel.releaseDate || rel.release_date),
          type: rel.type,
          cover_url: rel.coverImage || rel.coverUrl || rel.cover_image || rel.cover_url || '',
          label_tag: String(rel.label || '').trim(),
          catalog_id: rel.catalogId || rel.catalog_id,
          tracks: Array.isArray(rel.tracks) ? rel.tracks : [],
        });
      });
    } catch {
      // non-fatal
    }
  }

  // Deduplicate by normalized (title + year), preferring richer cover URL (Supabase) & tracklist
  const dedupedMap = new Map<string, CommunityReleaseCandidate>();
  rawItems.forEach((item) => {
    const normTitle = item.title.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (!normTitle) return;
    const dedupKey = `${normTitle}|${item.year || 'unknown'}`;
    const existing = dedupedMap.get(dedupKey);

    const cover = String(item.cover_url || '').trim();
    const tracks = (item.tracks || []).map((t: any, idx: number) => ({
      id: String(t.id || `tr_${normTitle}_${idx + 1}`),
      num: String(t.num || t.number || idx + 1),
      title: String(t.title || `Track ${idx + 1}`),
      duration: String(t.duration || '3:30'),
      lyrics: String(t.lyrics || ''),
      stream_url: t.stream_url || t.audioUrl || t.url || t.previewUrl || undefined,
    }));

    const labelTag = item.label_tag || existing?.label_tag || '';
    const matchInfo = matchLabelImprint(labelTag, parentLabelName, subImprints);
    const sourceId =
      item.id && String(item.id).trim()
        ? String(item.id).trim()
        : ensureUUID(`comm_${bandId || normBandName}_${normTitle}_${item.year || 'na'}`);

    if (!existing) {
      dedupedMap.set(dedupKey, {
        source_release_id: sourceId,
        band_id: bandId || ensureUUID(normBandName),
        band_name: cleanName,
        title: item.title,
        year: item.year,
        type: normalizeReleaseType(item.type),
        cover_url: cover,
        label_tag: labelTag,
        catalog_id: item.catalog_id,
        tracks,
        matchedImprint: matchInfo.matchedImprint,
        isImprintMatch: matchInfo.isMatch,
      });
    } else {
      const preferNewCover =
        (!existing.cover_url && cover) ||
        (cover.includes('supabase.co') && !existing.cover_url.includes('supabase.co'));
      const preferNewTracks = tracks.length > existing.tracks.length;
      const mergedMatch = matchInfo.isMatch
        ? matchInfo
        : { isMatch: existing.isImprintMatch, matchedImprint: existing.matchedImprint };
      dedupedMap.set(dedupKey, {
        ...existing,
        cover_url: preferNewCover ? cover : existing.cover_url,
        tracks: preferNewTracks ? tracks : existing.tracks,
        label_tag: existing.label_tag || labelTag,
        catalog_id: existing.catalog_id || item.catalog_id,
        isImprintMatch: mergedMatch.isMatch,
        matchedImprint: mergedMatch.matchedImprint,
      });
    }
  });

  return Array.from(dedupedMap.values()).sort(
    (a, b) => (parseInt(b.year || '0', 10) || 0) - (parseInt(a.year || '0', 10) || 0)
  );
}

/**
 * Imports selected community releases into the Label's catalog (`releases` + `label_catalog_items`)
 * without duplicating existing `source_release_id` or matching `(title + year)` entries.
 */
export async function importCommunityReleasesToLabelCatalog(params: {
  userProfile: UserProfile;
  labelId: string | undefined;
  parentLabelName: string;
  bandId: string;
  bandName: string;
  bandImprint?: string;
  existingReleases: any[];
  candidates: CommunityReleaseCandidate[];
}): Promise<{ importedReleases: any[]; skippedCount: number }> {
  const {
    userProfile,
    labelId,
    parentLabelName,
    bandId,
    bandName,
    bandImprint,
    existingReleases = [],
    candidates,
  } = params;

  const existingSourceIds = new Set<string>();
  const existingTitleYears = new Set<string>();

  existingReleases.forEach((rel) => {
    const srcId = rel?.source_release_id || rel?.formats?.meta?.sourceReleaseId;
    if (srcId) existingSourceIds.add(String(srcId).trim());
    const tNorm = String(rel?.title || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    const yNorm = normalizeReleaseYear(rel?.releaseDate || rel?.release_date || rel?.year);
    if (tNorm) existingTitleYears.add(`${tNorm}|${yNorm || 'unknown'}`);
  });

  const supabase = getSupabase();
  const { upsertReleaseToDatabase } = await import('./releasesService');

  const importedReleases: any[] = [];
  let skippedCount = 0;

  for (const cand of candidates) {
    const tNorm = cand.title.toLowerCase().replace(/[^a-z0-9]/g, '');
    const tyKey = `${tNorm}|${cand.year || 'unknown'}`;
    if (existingSourceIds.has(cand.source_release_id) || existingTitleYears.has(tyKey)) {
      skippedCount++;
      continue;
    }

    const resolvedImprint = cand.matchedImprint || bandImprint || parentLabelName;
    const catNum = formatCatalogNumber(
      cand.catalog_id,
      resolvedImprint,
      parentLabelName,
      existingReleases.length + importedReleases.length + 1
    );
    const releaseId = ensureUUID(`lrel_${labelId || userProfile?.id || 'lbl'}_${cand.source_release_id}`);
    const releaseDate = cand.year
      ? cand.year.length === 4
        ? `${cand.year}-01-01`
        : cand.year
      : '';

    const digitalTracks = cand.tracks.map((tr, idx) => ({
      id: `d_${releaseId.slice(0, 8)}_${idx + 1}`,
      title: tr.title,
      duration: tr.duration || '3:30',
      audioUrl: tr.stream_url,
      url: tr.stream_url,
      platforms: { spotify: true, apple: true, bandcamp: true },
    }));

    const newReleaseObj = {
      id: releaseId,
      source_release_id: cand.source_release_id,
      label_id: labelId || undefined,
      band_id: bandId,
      band: bandName,
      imprint: resolvedImprint,
      catalogId: catNum,
      catalog_id: catNum,
      title: cand.title,
      type: cand.type || 'Album',
      releaseDate,
      release_date: releaseDate,
      label: resolvedImprint,
      coverImage: cand.cover_url,
      coverUrl: cand.cover_url,
      cover_image: cand.cover_url,
      cover_url: cand.cover_url,
      tracks: cand.tracks,
      digital: digitalTracks,
      formats: {
        vinyl: {
          warehouse_qty: 100,
          variants: [
            {
              id: 'v1',
              name: 'Pitch Black Wax',
              colorHex: '#111114',
              pressingLabel: '1st Pressing',
              qty: 100,
            },
          ],
        },
        cd: { warehouse_qty: 200 },
        cassette: { warehouse_qty: 0 },
        meta: {
          retailPrice: 28,
          wholesalePrice: 16,
          pressingRunTotal: 300,
          unitsSold: 0,
          sourceReleaseId: cand.source_release_id,
          importedFromCommunity: true,
          originalLabelTag: cand.label_tag,
        },
      },
      retailPrice: 28,
      wholesalePrice: 16,
      pressingRunTotal: 300,
      unitsSold: 0,
      status: 'active',
    };

    // 1. Persist to `releases` table & local cache
    await upsertReleaseToDatabase(newReleaseObj as any, bandId).catch(() => {});

    // 2. Mirror commercial catalog item into `label_catalog_items` with schema resilience
    if (supabase && userProfile?.id) {
      try {
        await executeWithSchemaResilience(
          async (sanitized) =>
            await supabase.from('label_catalog_items').upsert(sanitized, { onConflict: 'id' }),
          {
            id: releaseId,
            label_id: isValidLabelUuid(labelId) ? labelId : userProfile.id,
            owner_id: userProfile.id,
            band_id: isValidLabelUuid(bandId) ? bandId : null,
            band_name: bandName,
            source_release_id: cand.source_release_id,
            imprint: resolvedImprint,
            catalog_number: catNum,
            title: cand.title,
            release_year: cand.year || '',
            format: cand.type || 'Album',
            cover_url: cand.cover_url || null,
            tracks: cand.tracks,
            pressing_run: 300,
            stock_remaining: 300,
            retail_price: 28,
            wholesale_price: 16,
            status: 'active',
            updated_at: new Date().toISOString(),
          }
        );
      } catch {
        // `label_catalog_items` table optional; `releases` & snapshot remain authoritative
      }
    }

    existingSourceIds.add(cand.source_release_id);
    existingTitleYears.add(tyKey);
    importedReleases.push(newReleaseObj);
  }

  return { importedReleases, skippedCount };
}

/**
 * Persists a logged or edited Master Warehouse item to Supabase `label_catalog_items` with schema resilience.
 */
export async function upsertWarehouseCatalogItemToSupabase(params: {
  userProfile: UserProfile;
  labelId: string | undefined;
  bandId: string;
  bandName: string;
  item: Record<string, any>;
}): Promise<boolean> {
  const supabase = getSupabase();
  const { userProfile, labelId, bandId, bandName, item } = params;
  if (!supabase || !userProfile?.id || !item) return false;

  const itemId = isValidLabelUuid(item.id)
    ? item.id
    : ensureUUID(`lwh_${labelId || userProfile.id}_${item.id || item.title || item.name || Date.now()}`);
  const title = String(item.title || item.name || 'Warehouse SKU').trim();
  const stockRemaining = Number(
    item.warehouse_qty ??
      ((Number(item.table_stock) || 0) + (Number(item.van_stock) || 0))
  ) || 0;
  const retailPrice = Number(item.price || 0) || 0;
  const wholesalePrice = Number(item.wholesale_cost || item.cost || Math.round(retailPrice * 0.6)) || 0;

  try {
    const { error } = await executeWithSchemaResilience(
      async (sanitized) =>
        await supabase.from('label_catalog_items').upsert(sanitized, { onConflict: 'id' }),
      {
        id: itemId,
        label_id: isValidLabelUuid(labelId) ? labelId : userProfile.id,
        owner_id: userProfile.id,
        band_id: isValidLabelUuid(bandId) ? bandId : null,
        band_name: bandName || userProfile.label_company_name || 'Record Label',
        catalog_number: item.sku || item.catalogId || item.catalog_id || null,
        title,
        format: String(item.type || item.item_type || 'Apparel'),
        cover_url: item.image_url || item.coverImage || item.cover_url || null,
        pressing_run: Number(item.initial_batch_size || stockRemaining) || 0,
        stock_remaining: stockRemaining,
        retail_price: retailPrice,
        wholesale_price: wholesalePrice,
        sizes: item.sizes || null,
        status: item.isStorefrontActive === false ? 'archived' : 'active',
        updated_at: new Date().toISOString(),
      }
    );
    return !error;
  } catch {
    return false;
  }
}




