import { getSupabase } from './clientService';
import { executeWithSchemaResilience, generateUUID } from './schemaResilienceService';
import { cachedSupabaseQuery, invalidateSupabaseQueryCache } from '../lib/supabaseQueryCache';
import { UserProfile, normalizeRegisteredWorkspaces } from '../types';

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
  vehicle_id?: string;
  location_label?: string;
  created_at?: string;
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
  gross: number;
  bandId: string;
  bandName: string;
  splitPct: number;
  timestamp: string;
  status?: 'SETTLED' | 'PROCESSING';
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
  const existingLabelId =
    userProfile?.label_id &&
    userProfile.label_id !== userProfile.id &&
    isValidLabelUuid(userProfile.label_id)
      ? userProfile.label_id
      : generateUUID();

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

    // 2. Persist onto `profiles` with schema resilience (mirrors metadata inside creative_metadata.label_profile fallback)
    try {
      const existingCreativeMeta =
        (userProfile.creative_metadata && typeof userProfile.creative_metadata === 'object'
          ? userProfile.creative_metadata
          : {}) as Record<string, any>;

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
        creative_metadata: {
          ...existingCreativeMeta,
          label_profile: labelMetadataBlob,
        },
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

  try {
    localStorage.setItem('nexus_core_user_profile', JSON.stringify(updatedProfile));
    window.dispatchEvent(new CustomEvent('nexus_core_user_profile_updated', { detail: updatedProfile }));
  } catch {}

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

  const labelId = userProfile.label_id || undefined;
  const labelMetadataBlob: Record<string, any> = {
    ...((userProfile as any)?.label_metadata || {}),
    id: labelId,
    label_id: labelId,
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

    const profilePayload: Record<string, any> = {
      active_workspace: 'label',
      label_id: labelId,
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
      stripe_account_id: userProfile.stripe_account_id || null,
      paypal_email: userProfile.paypal_email || null,
      label_setup_payment_later: Boolean(userProfile.label_setup_payment_later),
      label_metadata: labelMetadataBlob,
      creative_metadata: {
        ...existingCreativeMeta,
        label_profile: labelMetadataBlob,
      },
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
        active_workspace: 'label',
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
        try {
          const { data } = await supabase
            .from('labels')
            .select(
              'id, owner_id, name, company_name, slug, handle, headquarters, founded_year, legal_entity_type, tax_registration_number, master_distro_model, default_contract_split, genres, logo_url, avatar_url, banner_url, metadata'
            )
            .eq('owner_id', userProfile.id)
            .order('updated_at', { ascending: false })
            .limit(1)
            .maybeSingle();
          if (data) labelRow = data;
        } catch {
          // Table may not exist or lack owner_id
        }

        // 2. Fallback to `profiles` metadata (creative_metadata.label_profile or label_metadata)
        const existingCreativeMeta = (userProfile.creative_metadata || {}) as Record<string, any>;
        let profileLabelMeta: Record<string, any> | null =
          (userProfile as any).label_metadata || existingCreativeMeta.label_profile || null;

        if (!labelRow && !profileLabelMeta) {
          try {
            const { data } = await supabase
              .from('profiles')
              .select('label_id, label_company_name, label_url_slug, label_avatar, label_banner, creative_metadata')
              .eq('id', userProfile.id)
              .maybeSingle();
            if (data) {
              const cm = (data.creative_metadata || {}) as Record<string, any>;
              profileLabelMeta = cm.label_profile || null;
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

        const resolvedId =
          labelRow?.id ||
          profileLabelMeta?.label_id ||
          profileLabelMeta?.id ||
          (userProfile.label_id && userProfile.label_id !== userProfile.id ? userProfile.label_id : '');
        const resolvedName =
          labelRow?.company_name ||
          labelRow?.name ||
          profileLabelMeta?.label_company_name ||
          profileLabelMeta?.label_name ||
          userProfile.label_company_name ||
          '';

        if (!resolvedId && !resolvedName) return null;

        const meta = { ...(profileLabelMeta || {}), ...(labelRow?.metadata || {}) };

        return {
          label_id: resolvedId || generateUUID(),
          label_company_name: resolvedName,
          label_url_slug: labelRow?.slug || labelRow?.handle || meta.label_url_slug || meta.handle || userProfile.label_url_slug || sanitizeSlug(resolvedName),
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
          label_metadata: { ...meta, is_registered: true },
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
        // 1. Try `labels.workspace_state` / `labels.metadata`
        if (labelId && isValidLabelUuid(labelId)) {
          try {
            const { data } = await supabase
              .from('labels')
              .select('id, metadata')
              .eq('id', labelId)
              .maybeSingle();
            const ws = (data?.metadata as any)?.workspace_snapshot;
            if (ws && typeof ws === 'object') {
              saveLocalLabelSnapshot(effectiveKey, ws as LabelWorkspaceSnapshot);
              return ws as LabelWorkspaceSnapshot;
            }
          } catch {}
        }

        // 2. Try `profiles.creative_metadata.label_workspace_snapshot`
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
    15_000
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

  // 1. Persist into `labels.metadata.workspace_snapshot` if `labels` table exists
  if (labelId && isValidLabelUuid(labelId)) {
    try {
      const existingMeta = ((userProfile as any)?.label_metadata || {}) as Record<string, any>;
      await executeWithSchemaResilience(
        async (sanitized) => {
          return await supabase.from('labels').upsert(sanitized, { onConflict: 'id' });
        },
        {
          id: labelId,
          owner_id: userProfile.id,
          name: userProfile.label_company_name || '',
          metadata: {
            ...existingMeta,
            workspace_snapshot: cleanSnapshot,
          },
          updated_at: stamped.updatedAt,
        }
      );
    } catch {}
  }

  // 2. Mirror into `profiles.creative_metadata.label_workspace_snapshot[effectiveKey]` for universal reliability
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

  try {
    const { data, error } = await supabase
      .from('nexus_chats')
      .select('id, sender_id, receiver_id, sender_name, receiver_name, content, message, created_at')
      .or(`sender_id.eq.${userId},receiver_id.eq.${userId}`)
      .order('created_at', { ascending: true })
      .limit(100);

    if (error || !Array.isArray(data) || data.length === 0) {
      return { channels: [], messages: {} };
    }

    const channelMap = new Map<
      string,
      { id: string; name: string; category: string; avatarText: string; badgeColor: string; partnerId?: string }
    >();
    const msgMap: Record<string, Array<{ id: string; sender: 'label' | 'band'; text: string; timestamp: string }>> = {};

    data.forEach((row: any) => {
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
          ? new Date(row.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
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
}

export async function sendLabelInboxMessageToSupabase(
  userProfile: UserProfile,
  partnerId: string,
  partnerName: string,
  text: string
): Promise<boolean> {
  const supabase = getSupabase();
  if (!supabase || !userProfile?.id || !partnerId || !text.trim()) return false;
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

  const resultsMap = new Map<string, NexusBandSearchResult>();

  try {
    const { data, error } = await supabase
      .from('bands')
      .select('id, band_name, custom_slug, logo_url, avatar_url, city, state_province, genre, user_id, owner_id, created_by')
      .or(`band_name.ilike.%${cleaned}%,custom_slug.ilike.%${cleaned}%`)
      .order('band_name', { ascending: true })
      .limit(12);

    if (!error && Array.isArray(data)) {
      data.forEach((row: any) => {
        if (!row?.id || !row?.band_name) return;
        const slug = row.custom_slug || sanitizeSlug(row.band_name);
        resultsMap.set(String(row.id), {
          id: String(row.id),
          band_name: String(row.band_name),
          custom_slug: slug,
          logo_url: row.logo_url || row.avatar_url || undefined,
          city: row.city || undefined,
          state_province: row.state_province || undefined,
          genre: Array.isArray(row.genre) ? row.genre[0] : row.genre || undefined,
          owner_user_id: row.owner_id || row.user_id || row.created_by || undefined,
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
        .select('id, band_name, full_name, avatar_url, city, state_province, genre')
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
              genre: Array.isArray(p.genre) ? p.genre[0] : p.genre || undefined,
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
      const advanceNote =
        (band.advance_amount || 0) > 0
          ? ` · $${Number(band.advance_amount).toLocaleString()} advance`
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

