import { getSupabase } from './clientService';
import { ensureUUID, generateUUID, executeWithSchemaResilience } from './schemaResilienceService';
import { isMissingColumnQueryError } from '../lib/supabaseQueryCache';
import { communityBandManager } from '../lib/communityBands';
import { upsertReleaseToDatabase } from './releasesService';

export const RELEASE_PIPELINE_STAGES = [
  'Signing / Deal Memo',
  'Pre-Production',
  'Tracking / Recording',
  'Mixing & Mastering',
  'Artwork & Layout',
  'Manufacturing / Pressing',
  'Promo & Pre-Order',
  'Street Date / Live',
] as const;

export interface LabelTeamMember {
  id: string;
  name: string;
  email: string;
  role: string;
  status?: 'active' | 'pending' | 'revoked' | string;
  permissions?: Record<string, boolean> | string[];
  invitedAt?: string;
  [key: string]: any;
}

export interface LabelRosterBand {
  id: string;
  band_id?: string;
  owner_user_id?: string;
  name: string;
  band_name?: string;
  handle?: string;
  custom_slug?: string;
  avatar_url?: string;
  logo_url?: string;
  city?: string;
  state_province?: string;
  country?: string;
  genre?: string;
  imprint?: string;
  deal_scope?: string;
  dealScope?: string;
  cycle_status?: string;
  status?: string;
  active_lp?: string;
  pipeline_stage?: number;
  physical_split?: number;
  digital_split?: number;
  advance_amount?: number;
  recouped_amount?: number;
  contact_email?: string;
  contract_terms?: Record<string, any>;
  asset_vault?: Record<string, any>;
  expenses?: any[];
  income?: any[];
  [key: string]: any;
}

export interface LabelDemoSubmission {
  id: string;
  label_id?: string;
  owner_id?: string;
  band_name: string;
  band_id?: string;
  contact_email?: string;
  genre?: string;
  location?: string;
  streaming_url?: string;
  pitch_notes?: string;
  status?: string;
  submitted_at?: string;
  created_at?: string;
  [key: string]: any;
}

export interface LabelWorkspaceSnapshot {
  roster?: LabelRosterBand[];
  catalogReleases?: Record<string, any[]>;
  catalogApparel?: Record<string, any[]>;
  catalog?: any[];
  storefrontSyncRecord?: Record<string, any>;
  storefrontSettings?: {
    heroBanner?: any;
    marquee?: string;
    config?: any;
    promoCodes?: any[];
    taxRate?: number;
    isTaxInclusive?: boolean;
    flatShippingRate?: number;
    freeShippingThreshold?: number;
    carriers?: Record<string, boolean>;
    accentColor?: string;
    fontPreset?: string;
    themePreset?: string;
    [key: string]: any;
  };
  orders?: any[];
  orderTracking?: Record<string, any>;
  transactions?: any[];
  productionEvents?: any[];
  vanApparelStocks?: Record<string, any>;
  bandTaxProfiles?: Record<string, any>;
  teamMembers?: LabelTeamMember[];
  demoSubmissions?: LabelDemoSubmission[];
  podItems?: Record<string, any>;
  updatedAt?: string;
  [key: string]: any;
}

export interface NexusBandSearchResult {
  id: string;
  name?: string;
  band_name?: string;
  custom_slug?: string;
  handle?: string;
  logo_url?: string;
  avatar_url?: string;
  city?: string;
  state_province?: string;
  country?: string;
  genre?: string;
  record_label?: string;
  owner_user_id?: string;
  is_verified?: boolean;
  verification_status?: string;
}

export interface CommunityReleaseCandidate {
  source_release_id: string;
  title: string;
  year?: string;
  type?: string;
  label?: string;
  label_tag?: string;
  cover_url?: string;
  tracks?: any[];
  isImprintMatch: boolean;
  raw?: any;
}

export function sanitizeSlug(input: string): string {
  return String(input || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function getScopedLabelCatalogKey(
  scopeId?: string | null,
  bucket: 'releases' | 'apparel' | 'sync' | string = 'releases'
): string {
  const safeScope = String(scopeId || 'global').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '_') || 'global';
  return `nexus_label_catalog_${safeScope}_${bucket}`;
}

export function formatCatalogNumber(
  rawCat?: string | number | null,
  imprintOrPrefix?: string | null,
  labelName?: string | null,
  fallbackSeq?: number
): string {
  const clean = String(rawCat ?? '').trim();
  if (clean && /[A-Za-z]/.test(clean)) return clean.toUpperCase();
  const basePrefix = String(imprintOrPrefix || labelName || 'NXS')
    .replace(/[^A-Za-z0-9]/g, '')
    .slice(0, 3)
    .toUpperCase() || 'NXS';
  if (!clean) {
    const seqNum = Number.isFinite(fallbackSeq) && (fallbackSeq as number) > 0 ? Math.floor(fallbackSeq as number) : 1;
    return `${basePrefix}-${String(seqNum).padStart(3, '0')}`;
  }
  const padded = /^\d+$/.test(clean) ? clean.padStart(3, '0') : clean.toUpperCase();
  return `${basePrefix}-${padded}`;
}

function getSnapshotStorageKey(labelId: string): string {
  return `nexus_label_workspace_snapshot_${String(labelId || 'default').trim().toLowerCase()}`;
}

export function getLocalLabelSnapshot(labelId: string): LabelWorkspaceSnapshot | null {
  if (typeof window === 'undefined' || !window.localStorage || !labelId) return null;
  try {
    const raw = window.localStorage.getItem(getSnapshotStorageKey(labelId));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

export async function fetchLabelWorkspaceSnapshot(
  ownerId?: string | null,
  labelId?: string | null
): Promise<LabelWorkspaceSnapshot | null> {
  const local = labelId ? getLocalLabelSnapshot(labelId) : null;
  const supabase = getSupabase();
  if (!supabase || (!ownerId && !labelId)) return local;

  try {
    let q = supabase.from('labels').select('id, metadata');
    if (labelId) {
      q = q.eq('id', ensureUUID(labelId));
    } else if (ownerId) {
      const uid = ensureUUID(ownerId);
      q = q.or(`owner_id.eq.${uid},creator_id.eq.${uid},user_id.eq.${uid}`);
    }
    const { data } = await q.limit(1).maybeSingle();
    const remoteSnap = data?.metadata?.workspace_snapshot;
    if (remoteSnap && typeof remoteSnap === 'object') {
      if (labelId && typeof window !== 'undefined') {
        try {
          window.localStorage.setItem(getSnapshotStorageKey(labelId), JSON.stringify(remoteSnap));
        } catch {}
      }
      return remoteSnap as LabelWorkspaceSnapshot;
    }
  } catch {
    // fallback to local snapshot
  }
  return local;
}

export async function persistLabelWorkspaceSnapshot(
  userProfile: any,
  labelId: string,
  snapshot: LabelWorkspaceSnapshot
): Promise<boolean> {
  const safeId = String(labelId || userProfile?.label_id || '').trim();
  if (!safeId) return false;
  const nextSnap: LabelWorkspaceSnapshot = {
    ...snapshot,
    updatedAt: new Date().toISOString(),
  };
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.setItem(getSnapshotStorageKey(safeId), JSON.stringify(nextSnap));
    } catch {}
  }

  const supabase = getSupabase();
  if (!supabase) return true;
  try {
    const uuid = ensureUUID(safeId);
    const { data: existing } = await supabase
      .from('labels')
      .select('metadata')
      .eq('id', uuid)
      .maybeSingle();
    const mergedMeta = {
      ...(existing?.metadata && typeof existing.metadata === 'object' ? existing.metadata : {}),
      workspace_snapshot: nextSnap,
    };
    const { error } = await supabase
      .from('labels')
      .update({ metadata: mergedMeta, updated_at: new Date().toISOString() })
      .eq('id', uuid);
    return !error;
  } catch {
    return false;
  }
}

export async function saveLabelProfileSettingsToSupabase(
  profile: Record<string, any>
): Promise<boolean> {
  if (!profile || typeof profile !== 'object') return false;
  const supabase = getSupabase();
  if (!supabase) return false;

  const userId = profile.id ? ensureUUID(String(profile.id)) : '';
  const labelId = profile.label_id ? ensureUUID(String(profile.label_id)) : '';
  const labelName = String(
    profile.label_company_name || profile.label_name || profile.company_name || profile.name || 'Record Label'
  ).trim();
  const labelSlug = sanitizeSlug(profile.label_url_slug || profile.slug || labelName);
  const labelAvatar = profile.label_avatar || profile.avatar_url || null;
  const labelBanner = profile.label_banner || profile.banner_url || null;
  const labelHq = profile.label_headquarters || profile.headquarters || null;
  const labelBio = profile.label_bio !== undefined ? profile.label_bio : profile.bio ?? null;
  const labelLinks = profile.label_links !== undefined ? profile.label_links : profile.links ?? undefined;
  const labelGenres = Array.isArray(profile.label_genres)
    ? profile.label_genres
    : Array.isArray(profile.genres)
      ? profile.genres
      : [];

  const existingLabelMeta =
    profile.label_metadata && typeof profile.label_metadata === 'object'
      ? profile.label_metadata
      : {};

  const mergedMeta: Record<string, any> = {
    ...existingLabelMeta,
    label_id: labelId || existingLabelMeta.label_id || undefined,
    label_company_name: labelName,
    label_url_slug: labelSlug,
    label_avatar: labelAvatar,
    label_banner: labelBanner,
    label_headquarters: labelHq,
    label_genres: labelGenres,
    ...(labelBio !== undefined ? { bio: labelBio, label_bio: labelBio } : {}),
    ...(labelLinks !== undefined ? { links: labelLinks, label_links: labelLinks } : {}),
  };

  try {
    if (labelId) {
      const labelPayload: Record<string, any> = {
        id: labelId,
        owner_id: userId || undefined,
        name: labelName,
        company_name: labelName,
        slug: labelSlug,
        handle: labelSlug ? `@${labelSlug}` : undefined,
        logo_url: labelAvatar,
        avatar_url: labelAvatar,
        banner_url: labelBanner,
        headquarters: labelHq,
        genres: labelGenres,
        ...(labelBio !== undefined ? { bio: labelBio } : {}),
        ...(labelLinks !== undefined ? { links: labelLinks } : {}),
        metadata: mergedMeta,
        updated_at: new Date().toISOString(),
      };
      const labelRes = await executeWithSchemaResilience(
        async (payload) => await supabase.from('labels').upsert(payload, { onConflict: 'id' }),
        labelPayload
      );
      if (labelRes?.error) {
        console.warn('[labelService] saveLabelProfileSettingsToSupabase label upsert notice:', labelRes.error);
      }
    }

    if (userId) {
      const profileUpdate: Record<string, any> = {
        label_id: labelId || undefined,
        label_company_name: labelName,
        label_url_slug: labelSlug,
        label_avatar: labelAvatar,
        label_banner: labelBanner,
        label_headquarters: labelHq,
        label_genres: labelGenres,
        ...(labelBio !== undefined ? { label_bio: labelBio } : {}),
        ...(labelLinks !== undefined ? { label_links: labelLinks } : {}),
        label_metadata: mergedMeta,
        updated_at: new Date().toISOString(),
      };
      const profRes = await supabase
        .from('profiles')
        .update(profileUpdate)
        .eq('id', userId);
      if (profRes?.error) {
        console.warn('[labelService] saveLabelProfileSettingsToSupabase profile update notice:', profRes.error);
        return false;
      }
    }
    return true;
  } catch (err) {
    console.warn('[labelService] saveLabelProfileSettingsToSupabase error:', err);
    return false;
  }
}

export async function saveLabelViewModeToSupabase(
  userId?: string | null,
  viewMode?: string
): Promise<boolean> {
  if (!userId || !viewMode) return false;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem('label_view_mode', viewMode);
    }
    const supabase = getSupabase();
    if (!supabase) return true;
    const { error } = await supabase
      .from('profiles')
      .update({ updated_at: new Date().toISOString() })
      .eq('id', ensureUUID(userId));
    return !error;
  } catch {
    return false;
  }
}

export async function hydrateLabelOwnershipForProfile(
  userProfile: any
): Promise<{
  label_id?: string;
  label_name?: string;
  label_company_name?: string;
  label_url_slug?: string;
  label_avatar?: string;
  label_banner?: string;
  label_bio?: string;
  label_metadata?: Record<string, any>;
} | null> {
  const supabase = getSupabase();
  if (!supabase || !userProfile?.id) return null;
  const selectCols =
    'id, name, company_name, label_name, slug, custom_slug, handle, logo_url, avatar_url, cover_url, banner_url, bio, headquarters, location, genres, verification_status, is_verified, owner_id, creator_id, user_id, metadata';

  const runSelect = async (
    applyFilter: (query: any) => any
  ): Promise<{ data: any; error: any }> => {
    let res = await applyFilter(supabase.from('labels').select(selectCols));
    if (res?.error && isMissingColumnQueryError(res.error)) {
      res = await applyFilter(supabase.from('labels').select('*'));
    }
    return res;
  };

  try {
    const ownerUuid = ensureUUID(String(userProfile.id));
    let res = await runSelect((q) =>
      q
        .or(`owner_id.eq.${ownerUuid},creator_id.eq.${ownerUuid},user_id.eq.${ownerUuid}`)
        .order('updated_at', { ascending: false })
        .limit(1)
        .maybeSingle()
    );

    let data = !res?.error ? res?.data : null;

    // Fallback: look up directly by userProfile.label_id if ownership columns are null/unlinked
    const rawLabelId = String(userProfile?.label_id || '').trim();
    const hasDistinctLabelId =
      rawLabelId.length > 0 &&
      rawLabelId !== String(userProfile.id) &&
      rawLabelId !== 'null' &&
      rawLabelId !== 'undefined';
    if (!data?.id && hasDistinctLabelId) {
      const fallbackRes = await runSelect((q) =>
        q.eq('id', ensureUUID(rawLabelId)).maybeSingle()
      );
      if (!fallbackRes?.error && fallbackRes?.data?.id) {
        data = fallbackRes.data;
      }
    }

    if (!data?.id) return null;

    const meta = data.metadata && typeof data.metadata === 'object' ? data.metadata : {};
    const resolvedName = String(
      data.label_name ||
        data.company_name ||
        data.name ||
        meta.label_name ||
        meta.label_company_name ||
        ''
    ).trim();
    const resolvedSlug = String(
      data.custom_slug ||
        data.slug ||
        data.handle ||
        meta.custom_slug ||
        meta.label_url_slug ||
        ''
    )
      .replace(/^@+/, '')
      .trim();
    const resolvedAvatar = String(
      data.logo_url || data.avatar_url || meta.logo_url || meta.label_avatar || ''
    ).trim();
    const resolvedBanner = String(
      data.cover_url || data.banner_url || meta.cover_url || meta.label_banner || ''
    ).trim();
    const resolvedBio =
      typeof data.bio === 'string' && data.bio.trim()
        ? data.bio
        : typeof meta.bio === 'string' && meta.bio.trim()
          ? meta.bio
          : undefined;

    return {
      label_id: data.id,
      ...(resolvedName ? { label_name: resolvedName, label_company_name: resolvedName } : {}),
      ...(resolvedSlug ? { label_url_slug: resolvedSlug } : {}),
      ...(resolvedAvatar ? { label_avatar: resolvedAvatar } : {}),
      ...(resolvedBanner ? { label_banner: resolvedBanner } : {}),
      ...(resolvedBio ? { label_bio: resolvedBio } : {}),
      label_metadata: {
        ...meta,
        id: data.id,
        label_id: data.id,
        ...(resolvedName ? { label_name: resolvedName, label_company_name: resolvedName } : {}),
        ...(resolvedSlug ? { label_url_slug: resolvedSlug, custom_slug: resolvedSlug } : {}),
        ...(resolvedAvatar ? { label_avatar: resolvedAvatar, logo_url: resolvedAvatar } : {}),
        ...(resolvedBanner ? { label_banner: resolvedBanner, cover_url: resolvedBanner } : {}),
        is_registered: true,
      },
    };
  } catch {
    return null;
  }
}

export async function registerOrUpdateLabelEntity(
  profile: Record<string, any>,
  details: {
    companyName: string;
    urlSlug?: string;
    headquarters?: string;
    foundedYear?: string | number;
    legalEntityType?: string;
    taxId?: string;
    distroModel?: string;
    defaultContractSplit?: any;
    genres?: string[];
    avatarUrl?: string;
    bannerUrl?: string;
    bio?: string;
  }
): Promise<{ updatedProfile: any; labelId: string; persistedToSupabase: boolean }> {
  const labelId = profile?.label_id ? ensureUUID(String(profile.label_id)) : generateUUID();
  const companyName = String(details.companyName || profile?.label_company_name || 'Record Label').trim();
  const slug = sanitizeSlug(details.urlSlug || companyName);
  const metadata = {
    ...(profile?.label_metadata && typeof profile.label_metadata === 'object' ? profile.label_metadata : {}),
    label_id: labelId,
    label_company_name: companyName,
    label_url_slug: slug,
    headquarters: details.headquarters || null,
    founded_year: details.foundedYear || null,
    legal_entity_type: details.legalEntityType || null,
    tax_id: details.taxId || null,
    distro_model: details.distroModel || null,
    default_contract_split: details.defaultContractSplit ?? null,
    genres: Array.isArray(details.genres) ? details.genres : [],
    avatar_url: details.avatarUrl || null,
    banner_url: details.bannerUrl || null,
    bio: details.bio || null,
    is_registered: true,
  };

  const updatedProfile = {
    ...profile,
    label_id: labelId,
    label_company_name: companyName,
    label_url_slug: slug,
    label_headquarters: details.headquarters || profile?.label_headquarters,
    label_founded_year: details.foundedYear || profile?.label_founded_year,
    label_avatar: details.avatarUrl || profile?.label_avatar,
    label_banner: details.bannerUrl || profile?.label_banner,
    label_genres: Array.isArray(details.genres) ? details.genres : profile?.label_genres || [],
    label_bio: details.bio ?? profile?.label_bio,
    label_metadata: metadata,
  };

  const persistedToSupabase = await saveLabelProfileSettingsToSupabase(updatedProfile);
  return { updatedProfile, labelId, persistedToSupabase };
}

export async function fetchLabelInboxFromSupabase(
  userId?: string | null,
  _labelId?: string | null
): Promise<{
  channels: Array<{
    id: string;
    name: string;
    category: string;
    avatarText: string;
    badgeColor: string;
    partnerId?: string;
  }>;
  messages: Record<string, any[]>;
}> {
  const supabase = getSupabase();
  if (!supabase || !userId) return { channels: [], messages: {} };
  try {
    const uid = ensureUUID(userId);
    const { data, error } = await supabase
      .from('nexus_chats')
      .select('id, sender_id, receiver_id, message, content, is_read, created_at')
      .or(`sender_id.eq.${uid},receiver_id.eq.${uid}`)
      .order('created_at', { ascending: false })
      .limit(80);
    if (error || !Array.isArray(data)) return { channels: [], messages: {} };

    const messagesByPartner: Record<string, any[]> = {};
    const channelsMap = new Map<
      string,
      {
        id: string;
        name: string;
        category: string;
        avatarText: string;
        badgeColor: string;
        partnerId?: string;
      }
    >();
    for (const row of data) {
      const partnerId = String(row.sender_id === uid ? row.receiver_id : row.sender_id || '').trim();
      if (!partnerId) continue;
      if (!channelsMap.has(partnerId)) {
        channelsMap.set(partnerId, {
          id: partnerId,
          name: 'Scene Contact',
          category: 'direct',
          avatarText: 'SC',
          badgeColor: 'purple',
          partnerId,
        });
      }
      if (!messagesByPartner[partnerId]) messagesByPartner[partnerId] = [];
      messagesByPartner[partnerId].push({
        id: row.id,
        sender: row.sender_id === uid ? 'label' : 'partner',
        text: row.message || row.content || '',
        timestamp: row.created_at ? new Date(row.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '',
      });
    }
    return {
      channels: Array.from(channelsMap.values()),
      messages: messagesByPartner,
    };
  } catch {
    return { channels: [], messages: {} };
  }
}

export async function sendLabelInboxMessageToSupabase(
  senderProfileOrPayload: any,
  receiverId?: string,
  _contactName?: string,
  text?: string
): Promise<boolean> {
  const supabase = getSupabase();
  if (!supabase) return false;
  const senderId =
    typeof senderProfileOrPayload === 'object' && senderProfileOrPayload !== null
      ? senderProfileOrPayload.id || senderProfileOrPayload.senderId
      : senderProfileOrPayload;
  const targetReceiverId =
    receiverId ||
    (typeof senderProfileOrPayload === 'object' && senderProfileOrPayload !== null
      ? senderProfileOrPayload.receiverId
      : '');
  const messageText =
    text ||
    (typeof senderProfileOrPayload === 'object' && senderProfileOrPayload !== null
      ? senderProfileOrPayload.message
      : '');
  if (!senderId || !targetReceiverId || !messageText) return false;
  try {
    const { error } = await supabase.from('nexus_chats').insert([
      {
        sender_id: ensureUUID(String(senderId)),
        receiver_id: ensureUUID(String(targetReceiverId)),
        message: messageText,
        content: messageText,
        created_at: new Date().toISOString(),
      },
    ]);
    return !error;
  } catch {
    return false;
  }
}

export async function persistLabelRosterBandAndOffer(
  userProfile: any,
  labelId: string,
  band: LabelRosterBand
): Promise<{ success: boolean; notificationSent: boolean }> {
  const supabase = getSupabase();
  if (!supabase || !labelId || !band?.name) {
    return { success: true, notificationSent: false };
  }
  try {
    const row = {
      id: band.id ? ensureUUID(String(band.id)) : generateUUID(),
      label_id: ensureUUID(String(labelId)),
      owner_id: userProfile?.id ? ensureUUID(String(userProfile.id)) : null,
      band_id: band.band_id ? ensureUUID(String(band.band_id)) : null,
      band_name: band.name,
      handle: band.handle || band.custom_slug || sanitizeSlug(band.name),
      imprint: band.imprint || null,
      deal_scope: band.deal_scope || band.dealScope || null,
      cycle_status: band.cycle_status || band.status || 'PRE-RELEASE',
      status: band.status || 'Active',
      updated_at: new Date().toISOString(),
    };
    const { error } = await supabase.from('label_roster').upsert([row], { onConflict: 'id' });
    return { success: !error, notificationSent: Boolean(band.owner_user_id && !error) };
  } catch {
    return { success: false, notificationSent: false };
  }
}

export async function updateLabelRosterBandInSupabase(
  userProfile: any,
  labelId: string,
  band: LabelRosterBand
): Promise<boolean> {
  const res = await persistLabelRosterBandAndOffer(userProfile, labelId, band);
  return res.success;
}

export async function fetchIncomingLabelDemoPitches(
  ownerId?: string | null,
  labelId?: string | null
): Promise<LabelDemoSubmission[]> {
  const supabase = getSupabase();
  if (!supabase || (!ownerId && !labelId)) return [];
  try {
    const q = supabase.from('label_demo_submissions').select('*').order('created_at', { ascending: false }).limit(50);
    const { data, error } = labelId
      ? await q.eq('label_id', ensureUUID(labelId))
      : await q.eq('owner_id', ensureUUID(String(ownerId)));
    if (error || !Array.isArray(data)) return [];
    return data as LabelDemoSubmission[];
  } catch {
    return [];
  }
}

export async function persistLabelDemoSubmissionToSupabase(
  userProfile: any,
  labelId: string,
  submission: LabelDemoSubmission
): Promise<boolean> {
  const supabase = getSupabase();
  if (!supabase || !submission) return false;
  try {
    const { error } = await supabase.from('label_demo_submissions').upsert(
      [
        {
          ...submission,
          id: submission.id ? ensureUUID(String(submission.id)) : generateUUID(),
          label_id: labelId ? ensureUUID(String(labelId)) : null,
          owner_id: userProfile?.id ? ensureUUID(String(userProfile.id)) : null,
        },
      ],
      { onConflict: 'id' }
    );
    return !error;
  } catch {
    return false;
  }
}

export async function searchNexusBandsForLabel(
  query: string
): Promise<NexusBandSearchResult[]> {
  const needle = String(query || '').trim().toLowerCase();
  if (needle.length < 2) return [];

  const localMatches = communityBandManager
    .getAll()
    .filter((b: any) => {
      const name = String(b?.name || b?.band_name || '').toLowerCase();
      return name.includes(needle);
    })
    .slice(0, 12)
    .map((b: any) => ({
      id: String(b.id),
      name: String(b.name || b.band_name || ''),
      band_name: String(b.band_name || b.name || ''),
      custom_slug: b.custom_slug,
      handle: b.custom_slug ? `@${b.custom_slug}` : undefined,
      logo_url: b.logo_url || b.avatar_url,
      avatar_url: b.avatar_url || b.logo_url,
      city: b.city,
      state_province: b.state_province,
      country: b.country,
      genre: b.genre || (Array.isArray(b.micro_genres) ? b.micro_genres[0] : undefined),
      record_label: b.record_label,
      owner_user_id: b.creator_id || b.owner_id,
      is_verified: b.is_verified,
      verification_status: b.verification_status,
    }));

  const supabase = getSupabase();
  if (!supabase) return localMatches;

  try {
    const { data } = await supabase
      .from('bands')
      .select('id, band_name, custom_slug, logo_url, city, state_province, country, micro_genres, record_label, creator_id, is_verified')
      .ilike('band_name', `%${query.trim()}%`)
      .limit(15);
    if (!Array.isArray(data) || data.length === 0) return localMatches;
    const seen = new Set<string>();
    const out: NexusBandSearchResult[] = [];
    for (const b of [...data, ...localMatches]) {
      const id = String((b as any).id || '');
      if (!id || seen.has(id)) continue;
      seen.add(id);
      out.push({
        id,
        name: String((b as any).band_name || (b as any).name || ''),
        band_name: String((b as any).band_name || (b as any).name || ''),
        custom_slug: (b as any).custom_slug,
        logo_url: (b as any).logo_url || (b as any).avatar_url,
        city: (b as any).city,
        state_province: (b as any).state_province,
        country: (b as any).country,
        genre: (b as any).genre || (Array.isArray((b as any).micro_genres) ? (b as any).micro_genres[0] : undefined),
        record_label: (b as any).record_label,
        owner_user_id: (b as any).creator_id || (b as any).owner_user_id,
        is_verified: (b as any).is_verified,
      });
    }
    return out;
  } catch {
    return localMatches;
  }
}

export async function fetchBandCommunityDiscography(params: {
  bandId?: string;
  bandName: string;
  parentLabelName?: string;
  subImprints?: string[];
}): Promise<CommunityReleaseCandidate[]> {
  const imprintKeys = new Set(
    [params.parentLabelName || '', ...(params.subImprints || [])]
      .map((s) => String(s || '').trim().toLowerCase())
      .filter(Boolean)
  );
  const candidates: CommunityReleaseCandidate[] = [];
  const seen = new Set<string>();

  const pushCandidate = (rel: any) => {
    if (!rel || !rel.title) return;
    const sourceId = String(rel.id || `${rel.title}-${rel.year || rel.release_date || ''}`).trim();
    if (seen.has(sourceId)) return;
    seen.add(sourceId);
    const lbl = String(rel.label || rel.record_label || '').trim();
    candidates.push({
      source_release_id: sourceId,
      title: String(rel.title).trim(),
      year: String(rel.year || rel.release_date || rel.releaseDate || '').trim() || undefined,
      type: rel.type || 'Album',
      label: lbl || undefined,
      cover_url: rel.cover_url || rel.cover_image || rel.coverUrl || undefined,
      tracks: Array.isArray(rel.tracks) ? rel.tracks : [],
      isImprintMatch: Boolean(lbl && Array.from(imprintKeys).some((k) => lbl.toLowerCase().includes(k))),
      raw: rel,
    });
  };

  const localBand =
    communityBandManager.findByName(params.bandName) ||
    communityBandManager.findMatch(params.bandId || params.bandName);
  if (localBand && Array.isArray((localBand as any).discography)) {
    (localBand as any).discography.forEach(pushCandidate);
  }

  const supabase = getSupabase();
  if (supabase && params.bandId) {
    try {
      const { data } = await supabase
        .from('releases')
        .select('id, title, type, release_date, label, cover_url, cover_image, tracks')
        .eq('band_id', ensureUUID(params.bandId))
        .limit(60);
      if (Array.isArray(data)) data.forEach(pushCandidate);
    } catch {}
  }

  return candidates;
}

export async function importCommunityReleasesToLabelCatalog(params: {
  userProfile: any;
  labelId?: string;
  parentLabelName: string;
  bandId: string;
  bandName: string;
  bandImprint?: string;
  existingReleases: any[];
  candidates: CommunityReleaseCandidate[];
}): Promise<{ importedReleases: any[]; skippedCount: number }> {
  const existingKeys = new Set(
    (params.existingReleases || []).map((r: any) =>
      String(r?.source_release_id || r?.title || '').toLowerCase().trim()
    )
  );
  const importedReleases: any[] = [];
  let skippedCount = 0;

  for (const cand of params.candidates || []) {
    const keyTitle = cand.title.toLowerCase().trim();
    if (existingKeys.has(cand.source_release_id.toLowerCase()) || existingKeys.has(keyTitle)) {
      skippedCount += 1;
      continue;
    }
    const rel = {
      id: generateUUID(),
      band_id: ensureUUID(params.bandId),
      band: params.bandName,
      label_id: params.labelId ? ensureUUID(params.labelId) : undefined,
      label: cand.label || params.bandImprint || params.parentLabelName,
      title: cand.title,
      type: cand.type || 'Album',
      releaseDate: cand.year || '',
      cover_url: cand.cover_url || '',
      coverImage: cand.cover_url || '',
      tracks: cand.tracks || [],
      source_release_id: cand.source_release_id,
    };
    await upsertReleaseToDatabase(rel, params.bandId, params.userProfile?.id).catch(() => {});
    importedReleases.push(rel);
  }

  return { importedReleases, skippedCount };
}

export async function upsertWarehouseCatalogItemToSupabase(params: {
  userProfile: any;
  labelId?: string;
  bandId?: string;
  bandName?: string;
  item: Record<string, any>;
}): Promise<boolean> {
  const supabase = getSupabase();
  if (!supabase || !params.item) return false;
  try {
    const payload = {
      ...params.item,
      id: params.item.id ? ensureUUID(String(params.item.id)) : generateUUID(),
      band_id: params.bandId ? ensureUUID(String(params.bandId)) : undefined,
      updated_at: new Date().toISOString(),
    };
    const { error } = await executeWithSchemaResilience(
      async (p) => await supabase.from('inventory').upsert([p], { onConflict: 'id' }),
      payload
    );
    if (error && isMissingColumnQueryError(error)) {
      return false;
    }
    return !error;
  } catch {
    return false;
  }
}
