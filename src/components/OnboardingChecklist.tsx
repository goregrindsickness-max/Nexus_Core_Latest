import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  Check,
  Sparkles,
  Camera,
  Compass,
  Bell,
  MessageSquarePlus,
  Calendar,
  Building2,
  Disc,
  Minus,
  X,
  ChevronRight,
  ChevronDown,
  Award,
  ShieldCheck,
  Cake,
  ShoppingBag,
  Users,
  DollarSign,
  Wrench,
  Briefcase,
  Ticket,
} from 'lucide-react';
import { FOLLOW_EVENT_NAME } from '../utils/followSyncService';
import {
  BIRTHDAY_UPDATED_EVENT,
  hasValidBirthday,
  loadBirthdayPrefsFromStorage,
  resolveEffectiveBirthdayProfile,
} from '../utils/birthdayUtils';
import {
  resolveBandLogo,
  resolveBandCover,
  resolveBandBio,
  resolveLabelLogo,
  resolveLabelCover,
  resolveCreativeLogo,
  resolveCreativeCover,
  resolvePromoterLogo,
  resolvePromoterCover,
  VIRULENT_EXCISION_DEFAULT_LOGO,
  VIRULENT_EXCISION_DEFAULT_COVER,
  PROMOTER_DEFAULT_AVATAR,
  PROMOTER_DEFAULT_COVER,
  VORTEX_GRAPHICS_DEFAULT_AVATAR,
  VORTEX_GRAPHICS_DEFAULT_COVER,
  DEFAULT_PERSONAL_AVATAR,
  DEFAULT_PERSONAL_COVER,
} from '../utils/bandProfileUtils';

export type ChecklistRoleCategory = 'fan' | 'industry' | 'workspace';

export type ChecklistWorkspaceRole = 'band' | 'label' | 'promoter' | 'creative';

export type ChecklistActionType =
  | 'none'
  | 'edit_profile'
  | 'edit_birthday'
  | 'select_circles'
  | 'enable_push'
  | 'create_post'
  | 'rsvp_show'
  | 'claim_entity'
  | 'publish_release'
  | 'navigate_workspace';

export interface ChecklistNavTarget {
  tab: string;
  subNav?: string;
}

export interface OnboardingChecklistStep {
  stepNumber: number;
  id: string;
  label: string;
  sublabel: string;
  completed: boolean;
  roleCategory: 'shared' | ChecklistRoleCategory;
  actionType: ChecklistActionType;
  ctaLabel?: string;
  navTarget?: ChecklistNavTarget;
}

export interface OnboardingEvaluationInput {
  role?: string;
  portalRole?: string;
  userProfile?: any;
  avatar_url?: string | null;
  cover_url?: string | null;
  subscribedCircles?: string[];
  pushEnabled?: boolean;
  birthday_month?: number | null;
  birthday_day?: number | null;
  hasFirstPostOrReply?: boolean;
  hasBookmarkedOrRsvpedShow?: boolean;
  hasCreatedOrClaimedEntity?: boolean;
  hasPublishedFlyerTrackOrMerch?: boolean;
  lockAllCompleted?: boolean;
  scenePioneerUnlocked?: boolean;
}

export interface WorkspaceChecklistEvaluationInput {
  workspaceRole: ChecklistWorkspaceRole;
  userProfile?: any;
  activeBand?: any;
  bands?: any[];
  feed?: any[];
  clips?: any[];
  shopItems?: any[];
  liveEvents?: any[];
  avatar_url?: string | null;
  cover_url?: string | null;
  storage?: Pick<Storage, 'getItem'>;
}

export interface ChecklistProgressSummary {
  completedCount: number;
  totalCount: number;
  percentage: number;
  pillLabel: string;
  isComplete: boolean;
  unlockedBadge: string | null;
}

export interface ChecklistPersistedState {
  minimized: boolean;
  dismissed: boolean;
  scenePioneerUnlocked: boolean;
  autoCollapsedOnComplete: boolean;
}

export const SCENE_PIONEER_BADGE_LABEL = 'Scene Pioneer';
export const ONBOARDING_STATE_CHANGED_EVENT = 'nexus_onboarding_checklist_updated';
export const SCENE_PIONEER_UNLOCKED_EVENT = 'nexus_scene_pioneer_unlocked';

const INDUSTRY_ROLE_TOKENS = new Set([
  'industry',
  'industry_pro',
  'industry pro',
  'artist',
  'band',
  'artist/band',
  'band / artist',
  'venue',
  'promoter',
  'event promoter',
  'label',
  'record label',
  'creative',
  'creative pro',
]);

const FAN_ROLE_TOKENS = new Set([
  'fan',
  'fan_only',
  'fan listener',
  'listener',
]);

export function resolveUserChecklistKey(userProfile?: any): string {
  const raw = String(
    userProfile?.id || userProfile?.email || userProfile?.handle || userProfile?.console_handle || 'guest'
  )
    .trim()
    .toLowerCase();
  return raw || 'guest';
}

export function resolveWorkspaceChecklistRole(
  portalRole?: string,
  userProfile?: any
): ChecklistWorkspaceRole | null {
  const rawCandidate = String(
    portalRole || userProfile?.active_workspace || ''
  )
    .trim()
    .toLowerCase();

  if (!rawCandidate) return null;
  if (rawCandidate === 'band' || rawCandidate === 'artist' || rawCandidate === 'artist/band' || rawCandidate === 'band / artist') {
    return 'band';
  }
  if (rawCandidate === 'label' || rawCandidate === 'record label') {
    return 'label';
  }
  if (rawCandidate === 'promoter' || rawCandidate === 'event promoter') {
    return 'promoter';
  }
  if (rawCandidate === 'creative' || rawCandidate === 'creative pro') {
    return 'creative';
  }
  return null;
}

export function resolveActiveChecklistStorageKey(
  portalRole?: string,
  userProfile?: any,
  activeBand?: any
): string {
  const baseKey = resolveUserChecklistKey(userProfile);
  const workspaceRole = resolveWorkspaceChecklistRole(portalRole, userProfile);
  if (!workspaceRole) return baseKey;

  let entityToken = 'default';
  if (workspaceRole === 'band') {
    entityToken = String(activeBand?.id || userProfile?.band_id || activeBand?.name || 'default');
  } else if (workspaceRole === 'label') {
    entityToken = String(userProfile?.label_id || userProfile?.label_name || 'default');
  } else if (workspaceRole === 'promoter') {
    entityToken = String(userProfile?.promoter_id || userProfile?.promoter_agency || 'default');
  } else if (workspaceRole === 'creative') {
    entityToken = String(userProfile?.creative_id || userProfile?.creative_name || 'default');
  }

  const cleanEntity = entityToken.trim().toLowerCase().replace(/[^a-z0-9_-]+/g, '_') || 'default';
  return `${baseKey}__ws_${workspaceRole}_${cleanEntity}`;
}

export function getChecklistStorageKey(userKey: string): string {
  const normalized = String(userKey || 'guest').trim().toLowerCase() || 'guest';
  return `nexus_onboarding_checklist_state_${normalized}`;
}

export function isIndustryChecklistRole(role?: string, userProfile?: any): boolean {
  const explicitRole = String(role || '').trim().toLowerCase();
  if (explicitRole && FAN_ROLE_TOKENS.has(explicitRole)) {
    return false;
  }
  if (explicitRole && INDUSTRY_ROLE_TOKENS.has(explicitRole)) {
    return true;
  }

  const profileAccountType = String(userProfile?.account_type || '').trim().toLowerCase();
  const profileWorkspace = String(userProfile?.active_workspace || '').trim().toLowerCase();
  const profileRole = String(userProfile?.role || userProfile?.portalRole || '').trim().toLowerCase();

  if (FAN_ROLE_TOKENS.has(profileAccountType) && !INDUSTRY_ROLE_TOKENS.has(profileWorkspace)) {
    return false;
  }

  for (const candidate of [explicitRole, profileWorkspace, profileAccountType, profileRole]) {
    if (!candidate) continue;
    if (INDUSTRY_ROLE_TOKENS.has(candidate)) return true;
    if (
      candidate.includes('band') ||
      candidate.includes('artist') ||
      candidate.includes('venue') ||
      candidate.includes('promoter') ||
      candidate.includes('label') ||
      candidate.includes('creative') ||
      candidate.includes('industry')
    ) {
      return true;
    }
  }

  return false;
}

export function resolveOnboardingChecklistSteps(
  input: OnboardingEvaluationInput
): OnboardingChecklistStep[] {
  const effectiveRole = input.role ?? input.portalRole;
  const isIndustry = isIndustryChecklistRole(effectiveRole, input.userProfile);

  const resolvedAvatar =
    input.avatar_url ??
    input.userProfile?.avatar_url ??
    input.userProfile?.avatar ??
    null;
  const resolvedCover =
    input.cover_url ??
    input.userProfile?.cover_url ??
    input.userProfile?.banner_url ??
    input.userProfile?.banner ??
    null;

  const step2Completed = Boolean(
    typeof resolvedAvatar === 'string' &&
      resolvedAvatar.trim().length > 0 &&
      typeof resolvedCover === 'string' &&
      resolvedCover.trim().length > 0
  );

  const circlesList = Array.isArray(input.subscribedCircles)
    ? input.subscribedCircles.filter((c) => typeof c === 'string' && c.trim().length > 0)
    : [];
  const step3Completed = circlesList.length >= 3;

  const step4Completed = Boolean(input.pushEnabled);

  const resolvedBdayMonth =
    input.birthday_month !== undefined
      ? input.birthday_month
      : input.userProfile?.birthday_month;
  const resolvedBdayDay =
    input.birthday_day !== undefined
      ? input.birthday_day
      : input.userProfile?.birthday_day;
  const step5BirthdayCompleted = hasValidBirthday({
    birthday_month: resolvedBdayMonth,
    birthday_day: resolvedBdayDay,
  });

  const sharedSteps: OnboardingChecklistStep[] = [
    {
      stepNumber: 1,
      id: 'account_created',
      label: 'Account Created',
      sublabel: 'Your Nexus Core identity is initialized',
      completed: true, // Step 1 is always pre-checked for endowed progress
      roleCategory: 'shared',
      actionType: 'none',
      ctaLabel: 'Completed',
    },
    {
      stepNumber: 2,
      id: 'upload_avatar_cover',
      label: 'Upload Profile Avatar & Cover Banner',
      sublabel: step2Completed
        ? 'Avatar and cover banner uploaded'
        : 'Add both your profile photo and cover banner',
      completed: step2Completed,
      roleCategory: 'shared',
      actionType: 'edit_profile',
      ctaLabel: 'Edit Profile',
    },
    {
      stepNumber: 3,
      id: 'subscribe_circles',
      label: 'Subscribe to 3+ Circles/Scenes',
      sublabel: step3Completed
        ? `${circlesList.length} scenes subscribed`
        : `${circlesList.length}/3 subscribed — pick your underground scenes`,
      completed: step3Completed,
      roleCategory: 'shared',
      actionType: 'select_circles',
      ctaLabel: 'Choose Circles',
    },
    {
      stepNumber: 4,
      id: 'enable_push',
      label: 'Enable Push Notifications for DMs & Show Alerts',
      sublabel: step4Completed
        ? 'Push alerts active for DMs & show drops'
        : 'Get instant alerts for pit RSVPs, tour dates & DMs',
      completed: step4Completed,
      roleCategory: 'shared',
      actionType: 'enable_push',
      ctaLabel: 'Enable Alerts',
    },
    {
      stepNumber: 5,
      id: 'add_birthday',
      label: 'Add Your Birthday (Month & Day) for Scene Shoutouts',
      sublabel: step5BirthdayCompleted
        ? 'Month & day set for scene birthday shoutouts'
        : 'Optional Month & Day only — no birth year asked',
      completed: step5BirthdayCompleted,
      roleCategory: 'shared',
      actionType: 'edit_birthday',
      ctaLabel: 'Add Birthday',
    },
  ];

  const shouldLockAll = Boolean(input.lockAllCompleted || input.scenePioneerUnlocked);
  const withLock = (steps: OnboardingChecklistStep[]): OnboardingChecklistStep[] =>
    shouldLockAll ? steps.map((s) => ({ ...s, completed: true })) : steps;

  if (isIndustry) {
    const step6IndustryDone = Boolean(input.hasCreatedOrClaimedEntity);
    const step7IndustryDone = Boolean(input.hasPublishedFlyerTrackOrMerch);

    return withLock([
      ...sharedSteps,
      {
        stepNumber: 6,
        id: 'industry_create_claim_entity',
        label: 'Create or claim a Band/Venue/Brand entity page',
        sublabel: step6IndustryDone
          ? 'Official entity workspace connected'
          : 'Set up your Band, Venue, Promoter, Label, or Creative page',
        completed: step6IndustryDone,
        roleCategory: 'industry',
        actionType: 'claim_entity',
        ctaLabel: 'Claim Page',
      },
      {
        stepNumber: 7,
        id: 'industry_publish_flyer_track_merch',
        label: 'Publish your first show flyer, track/clip, or merch listing',
        sublabel: step7IndustryDone
          ? 'First release, flyer, or merch drop live'
          : 'Post a show flyer, streamable track/clip, or merch item',
        completed: step7IndustryDone,
        roleCategory: 'industry',
        actionType: 'publish_release',
        ctaLabel: 'Publish Drop',
      },
    ]);
  }

  const step6FanDone = Boolean(input.hasFirstPostOrReply);
  const step7FanDone = Boolean(input.hasBookmarkedOrRsvpedShow);

  return withLock([
    ...sharedSteps,
    {
      stepNumber: 6,
      id: 'fan_first_post_or_reply',
      label: 'Make your first post or forum reply',
      sublabel: step6FanDone
        ? 'First community post or reply published'
        : 'Drop a post in the feed or reply to a Circle thread',
      completed: step6FanDone,
      roleCategory: 'fan',
      actionType: 'create_post',
      ctaLabel: 'Create Post',
    },
    {
      stepNumber: 7,
      id: 'fan_bookmark_rsvp_show',
      label: 'Bookmark/RSVP to an upcoming show',
      sublabel: step7FanDone
        ? 'Show RSVP locked in on your radar'
        : 'RSVP to an upcoming gig or tour stop near you',
      completed: step7FanDone,
      roleCategory: 'fan',
      actionType: 'rsvp_show',
      ctaLabel: 'Browse Shows',
    },
  ]);
}

const DEFAULT_PLACEHOLDER_IMAGES = new Set<string>([
  DEFAULT_PERSONAL_AVATAR,
  DEFAULT_PERSONAL_COVER,
  VIRULENT_EXCISION_DEFAULT_LOGO,
  VIRULENT_EXCISION_DEFAULT_COVER,
  PROMOTER_DEFAULT_AVATAR,
  PROMOTER_DEFAULT_COVER,
  VORTEX_GRAPHICS_DEFAULT_AVATAR,
  VORTEX_GRAPHICS_DEFAULT_COVER,
]);

function isCustomUploadedImage(url?: string | null): boolean {
  if (!url || typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed || trimmed === 'undefined' || trimmed === 'null') return false;
  return !DEFAULT_PLACEHOLDER_IMAGES.has(trimmed);
}

function readStoredArray(
  storage: Pick<Storage, 'getItem'> | null,
  key: string
): any[] {
  if (!storage) return [];
  try {
    const raw = storage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function resolveWorkspaceChecklistSteps(
  input: WorkspaceChecklistEvaluationInput
): OnboardingChecklistStep[] {
  const {
    workspaceRole,
    userProfile,
    activeBand,
    bands = [],
    feed = [],
    clips = [],
    shopItems = [],
    liveEvents = [],
    avatar_url,
    cover_url,
  } = input;

  const storage: Pick<Storage, 'getItem'> | null =
    input.storage ||
    (typeof window !== 'undefined' && window.localStorage ? window.localStorage : null);

  const uid = String(userProfile?.id || '').trim();
  const uHandle = String(userProfile?.console_handle || userProfile?.handle || '')
    .replace(/^@+/, '')
    .trim()
    .toLowerCase();

  const hasUserReleasePost = Array.isArray(feed) && feed.some((post: any) => {
    if (!post) return false;
    const pUid = String(post.user_id || post.profile_id || post.author_id || post.author?.id || '').trim();
    const pHandle = String(post.author?.handle || post.handle || post.console_handle || '')
      .replace(/^@+/, '')
      .trim()
      .toLowerCase();
    const isMine = (uid && pUid && uid === pUid) || (uHandle && uHandle !== 'user' && pHandle === uHandle);
    if (!isMine) return false;
    return Boolean(
      post.eventData ||
        post.event_data ||
        post.songData ||
        post.attached_song ||
        post.tapeData ||
        post.merchData ||
        post.merch_data ||
        post.image ||
        post.image_url ||
        (Array.isArray(post.images) && post.images.length > 0) ||
        post.youtubeId
    );
  });

  if (workspaceRole === 'band') {
    const bandId = String(activeBand?.id || userProfile?.band_id || '').trim();
    const bandName = String(activeBand?.name || activeBand?.band_name || userProfile?.band_name || '')
      .trim()
      .toLowerCase();

    const resolvedLogo =
      avatar_url ||
      activeBand?.logo_url ||
      activeBand?.avatar_url ||
      resolveBandLogo(activeBand, userProfile, avatar_url);
    const resolvedCover =
      cover_url ||
      activeBand?.cover_url ||
      activeBand?.banner_url ||
      resolveBandCover(activeBand, userProfile, cover_url);
    const brandingDone = isCustomUploadedImage(resolvedLogo) && isCustomUploadedImage(resolvedCover);

    const bio = String(resolveBandBio(activeBand, userProfile) || '').trim();
    const hasRealBio = Boolean(bio) && bio !== 'Official Nexus Artist Profile.';
    const hasGenreOrLineupOrEmail = Boolean(
      activeBand?.genre ||
        (Array.isArray(activeBand?.micro_genres) && activeBand.micro_genres.length > 0) ||
        activeBand?.lineup ||
        activeBand?.booking_email ||
        userProfile?.band_email
    );
    const identityDone = hasRealBio && hasGenreOrLineupOrEmail;

    const matchesBandShow = (ev: any) => {
      if (!ev) return false;
      const evBandId = String(ev.band_id || ev.bandId || '').trim();
      const evHeadliner = String(ev.headliner || ev.band_name || ev.artist_name || '').trim().toLowerCase();
      return Boolean(
        (bandId && evBandId && evBandId === bandId) ||
          (bandName && evHeadliner && evHeadliner.includes(bandName)) ||
          (uid && ev.created_by === uid)
      );
    };

    const cachedBandShows = [
      ...readStoredArray(storage, 'nexus_core_shows_offline'),
      ...readStoredArray(storage, 'nexus_core_shows_extended'),
      ...(bandId ? readStoredArray(storage, `nexus_core_${bandId}_shows`) : []),
    ];
    const showsDone =
      (Array.isArray(liveEvents) && liveEvents.some(matchesBandShow)) ||
      cachedBandShows.some(matchesBandShow);

    const matchesBandItem = (item: any) => {
      if (!item) return false;
      const itemBandId = String(item.band_id || item.bandId || '').trim();
      const itemBandName = String(item.band_name || item.artist || item.brand || '').trim().toLowerCase();
      return Boolean(
        (bandId && itemBandId && itemBandId === bandId) ||
          (bandName && itemBandName && itemBandName.includes(bandName)) ||
          (uid && (item.owner_id === uid || item.seller_id === uid || item.user_id === uid))
      );
    };

    const cachedInventory = [
      ...(bandId ? readStoredArray(storage, `nexus_core_${bandId}_inventory_offline`) : []),
      ...readStoredArray(storage, 'nexus_master_inventory'),
    ];
    const hasStreamLink = Boolean(
      activeBand?.featured_youtube_url ||
        activeBand?.streaming_url ||
        activeBand?.bandcamp ||
        activeBand?.spotify
    );
    const hasBandClip =
      Array.isArray(clips) &&
      clips.some((c: any) => (bandId && c?.band_id === bandId) || (uid && c?.user_id === uid));
    const hasBandFeedDrop =
      Array.isArray(feed) &&
      feed.some((p: any) => {
        if (!p) return false;
        const pBandId = String(p.band_id || '').trim();
        const isBandPost = Boolean(bandId && pBandId && pBandId === bandId);
        return isBandPost && Boolean(p.songData || p.attached_song || p.tapeData || p.merchData || p.merch_data || p.eventData);
      });

    const merchOrReleaseDone =
      (Array.isArray(shopItems) && shopItems.some(matchesBandItem)) ||
      cachedInventory.some(matchesBandItem) ||
      hasStreamLink ||
      hasBandClip ||
      hasBandFeedDrop ||
      hasUserReleasePost;

    return [
      {
        stepNumber: 1,
        id: 'band_branding',
        label: 'Upload Band Logo & Cover Banner',
        sublabel: brandingDone
          ? 'Band logo and cover banner live'
          : 'Add official band artwork for your feed & storefront',
        completed: brandingDone,
        roleCategory: 'workspace',
        actionType: 'edit_profile',
        ctaLabel: 'Upload Art',
      },
      {
        stepNumber: 2,
        id: 'band_identity',
        label: 'Complete Band Bio, Genre & Booking Info',
        sublabel: identityDone
          ? 'Bio, genre tags, and booking contact configured'
          : 'Add your sound bio, subgenres, and booking email',
        completed: identityDone,
        roleCategory: 'workspace',
        actionType: 'navigate_workspace',
        ctaLabel: 'Band Settings',
        navTarget: { tab: 'home-v2', subNav: 'SETTINGS' },
      },
      {
        stepNumber: 3,
        id: 'band_show_calendar',
        label: 'Add an Upcoming Show or Tour Date',
        sublabel: showsDone
          ? 'Live date synced to your band tour calendar'
          : 'Log an upcoming gig, festival slot, or tour run',
        completed: showsDone,
        roleCategory: 'workspace',
        actionType: 'navigate_workspace',
        ctaLabel: 'Tour Dates',
        navTarget: { tab: 'home-v2', subNav: 'EVENTS' },
      },
      {
        stepNumber: 4,
        id: 'band_merch_release',
        label: 'Publish Merch, Release, or Stream Link',
        sublabel: merchOrReleaseDone
          ? 'Merch drop or audio release active'
          : 'List a vinyl/tee SKU or link your featured release',
        completed: merchOrReleaseDone,
        roleCategory: 'workspace',
        actionType: 'navigate_workspace',
        ctaLabel: 'Merch & Drops',
        navTarget: { tab: 'home-v2', subNav: 'MERCH' },
      },
    ];
  }

  if (workspaceRole === 'label') {
    const labelLogo = resolveLabelLogo(userProfile, avatar_url);
    const labelCover = resolveLabelCover(userProfile, cover_url);
    const brandingDone = isCustomUploadedImage(labelLogo) && isCustomUploadedImage(labelCover);

    const labelId = String(userProfile?.label_id || '').trim();
    const rosterDone = Boolean(
      (Array.isArray(userProfile?.label_band_roster) && userProfile.label_band_roster.length > 0) ||
        (labelId && Array.isArray(bands) && bands.some((b: any) => String(b?.label_id || '') === labelId)) ||
        Number(userProfile?.label_metadata?.roster_count || 0) > 0
    );

    const labelReleases = readStoredArray(storage, 'label_catalog_releases');
    const catalogDone =
      labelReleases.length > 0 ||
      (Array.isArray(shopItems) &&
        shopItems.some(
          (item: any) =>
            (labelId && item?.label_id === labelId) ||
            (uid && (item?.owner_id === uid || item?.user_id === uid))
        )) ||
      hasUserReleasePost;

    const payoutsDone = Boolean(
      userProfile?.label_stripe_connected ||
        userProfile?.label_paypal_connected ||
        userProfile?.label_metadata?.stripe_account_id ||
        userProfile?.label_metadata?.paypal_email ||
        userProfile?.stripe_account_id ||
        userProfile?.paypal_email
    );

    return [
      {
        stepNumber: 1,
        id: 'label_branding',
        label: 'Upload Label Emblem & Banner',
        sublabel: brandingDone
          ? 'Official label crest and banner active'
          : 'Add dedicated imprint artwork for your label HQ',
        completed: brandingDone,
        roleCategory: 'workspace',
        actionType: 'edit_profile',
        ctaLabel: 'Edit Branding',
      },
      {
        stepNumber: 2,
        id: 'label_roster',
        label: 'Add or Sign Your First Roster Artist',
        sublabel: rosterDone
          ? 'Active artist roster connected'
          : 'Link a signed band or artist to your label roster',
        completed: rosterDone,
        roleCategory: 'workspace',
        actionType: 'navigate_workspace',
        ctaLabel: 'Manage Roster',
        navTarget: { tab: 'label', subNav: 'ROSTER' },
      },
      {
        stepNumber: 3,
        id: 'label_catalog',
        label: 'Publish a Catalog Release or Pressing',
        sublabel: catalogDone
          ? 'Catalog release or SKU published'
          : 'Register your first vinyl, tape, CD, or digital drop',
        completed: catalogDone,
        roleCategory: 'workspace',
        actionType: 'navigate_workspace',
        ctaLabel: 'Open Catalog',
        navTarget: { tab: 'label', subNav: 'CATALOG' },
      },
      {
        stepNumber: 4,
        id: 'label_payouts',
        label: 'Connect Label Payouts & Storefront',
        sublabel: payoutsDone
          ? 'Stripe or PayPal distro payouts active'
          : 'Connect Stripe or PayPal to settle distro & royalty splits',
        completed: payoutsDone,
        roleCategory: 'workspace',
        actionType: 'navigate_workspace',
        ctaLabel: 'Setup Payouts',
        navTarget: { tab: 'label', subNav: 'FINANCE' },
      },
    ];
  }

  if (workspaceRole === 'promoter') {
    const pm = userProfile?.promoter_metadata || {};
    const promoterLogo = resolvePromoterLogo(userProfile, avatar_url);
    const promoterCover = resolvePromoterCover(userProfile, cover_url);
    const brandingDone = isCustomUploadedImage(promoterLogo) && isCustomUploadedImage(promoterCover);

    const detailsDone = Boolean(
      (pm?.brand_name || userProfile?.promoter_agency || userProfile?.promoter_name) &&
        (userProfile?.promoter_booking_email || pm?.booking_email || userProfile?.promoter_bio || pm?.bio)
    );

    const promoterId = String(userProfile?.promoter_id || '').trim();
    const cachedPromoterShows = [
      ...readStoredArray(storage, 'nexus_core_shows_extended'),
      ...readStoredArray(storage, 'nexus_community_shows'),
    ];
    const matchesPromoterShow = (ev: any) =>
      Boolean(
        ev &&
          ((uid && ev.created_by === uid) ||
            (promoterId && ev.promoter_id === promoterId) ||
            ev.isCommunityShow)
      );
    const eventsDone =
      (Array.isArray(liveEvents) && liveEvents.some(matchesPromoterShow)) ||
      cachedPromoterShows.some(matchesPromoterShow);

    const routingDone = Boolean(
      (Array.isArray(pm?.saved_venues) && pm.saved_venues.length > 0) ||
        pm?.home_venue ||
        pm?.routing_notes ||
        userProfile?.target_region ||
        userProfile?.promoter_region
    );

    return [
      {
        stepNumber: 1,
        id: 'promoter_branding',
        label: 'Upload Agency Logo & Cover Banner',
        sublabel: brandingDone
          ? 'Promoter agency branding live'
          : 'Upload your booking brand mark and header banner',
        completed: brandingDone,
        roleCategory: 'workspace',
        actionType: 'edit_profile',
        ctaLabel: 'Edit Branding',
      },
      {
        stepNumber: 2,
        id: 'promoter_agency_details',
        label: 'Set Agency Bio, Region & Booking Email',
        sublabel: detailsDone
          ? 'Agency credentials and booking contact saved'
          : 'Add your agency name, bio, and advance contact email',
        completed: detailsDone,
        roleCategory: 'workspace',
        actionType: 'edit_profile',
        ctaLabel: 'Agency Info',
      },
      {
        stepNumber: 3,
        id: 'promoter_first_event',
        label: 'Publish Your First Show or Festival',
        sublabel: eventsDone
          ? 'Live event listed on the Nexus circuit'
          : 'Create and publish a live show bill or festival flyer',
        completed: eventsDone,
        roleCategory: 'workspace',
        actionType: 'navigate_workspace',
        ctaLabel: 'Publish Show',
        navTarget: { tab: 'promoter', subNav: 'WORKSPACE' },
      },
      {
        stepNumber: 4,
        id: 'promoter_venues_routing',
        label: 'Add Saved Venues or Tour Routing',
        sublabel: routingDone
          ? 'Venue directory and routing market configured'
          : 'Save partner venues or set your active touring market',
        completed: routingDone,
        roleCategory: 'workspace',
        actionType: 'navigate_workspace',
        ctaLabel: 'Tour Routing',
        navTarget: { tab: 'promoter', subNav: 'ROUTING' },
      },
    ];
  }

  // Creative Studio Workspace
  const cm = userProfile?.creative_metadata || {};
  const creativeLogo = resolveCreativeLogo(userProfile, avatar_url);
  const creativeCover = resolveCreativeCover(userProfile, cover_url);
  const brandingDone = isCustomUploadedImage(creativeLogo) && isCustomUploadedImage(creativeCover);

  const craftDone = Boolean(
    (cm?.primary_category || (Array.isArray(cm?.skills) && cm.skills.length > 0)) &&
      (cm?.day_rate || cm?.pricing_notes || cm?.bio || userProfile?.creative_bio)
  );

  const cachedPortfolio = readStoredArray(
    storage,
    `nexus_core_creative_portfolio_${userProfile?.id || 'default'}`
  );
  const portfolioDone =
    Boolean(cm?.portfolio_link) ||
    cachedPortfolio.length > 0 ||
    hasUserReleasePost;

  const bookingsDone = Boolean(
    cm?.booking_email ||
      cm?.availability_status ||
      userProfile?.stripe_account_id ||
      userProfile?.paypal_email
  );

  return [
    {
      stepNumber: 1,
      id: 'creative_branding',
      label: 'Upload Studio Logo & Cover Banner',
      sublabel: brandingDone
        ? 'Studio mark and portfolio banner live'
        : 'Add custom artwork representing your creative studio',
      completed: brandingDone,
      roleCategory: 'workspace',
      actionType: 'edit_profile',
      ctaLabel: 'Edit Branding',
    },
    {
      stepNumber: 2,
      id: 'creative_craft_rates',
      label: 'Set Primary Craft, Skills & Day Rate',
      sublabel: craftDone
        ? 'Specialty craft and pricing guidance published'
        : 'Define your craft (art, video, mixing) and rate card',
      completed: craftDone,
      roleCategory: 'workspace',
      actionType: 'navigate_workspace',
      ctaLabel: 'Craft & Rates',
      navTarget: { tab: 'creative', subNav: 'JOBS' },
    },
    {
      stepNumber: 3,
      id: 'creative_portfolio',
      label: 'Publish Portfolio Work or Reel',
      sublabel: portfolioDone
        ? 'Portfolio samples live for bands & labels'
        : 'Showcase flyers, album art, mixes, or video reels',
      completed: portfolioDone,
      roleCategory: 'workspace',
      actionType: 'navigate_workspace',
      ctaLabel: 'Portfolio',
      navTarget: { tab: 'creative', subNav: 'PORTFOLIO' },
    },
    {
      stepNumber: 4,
      id: 'creative_bookings',
      label: 'Configure Booking Availability & Payouts',
      sublabel: bookingsDone
        ? 'Client booking status & payouts ready'
        : 'Set booking contact, open slots, or Stripe/PayPal payouts',
      completed: bookingsDone,
      roleCategory: 'workspace',
      actionType: 'navigate_workspace',
      ctaLabel: 'Booking Setup',
      navTarget: { tab: 'creative', subNav: 'BOOKINGS' },
    },
  ];
}

export function calculateChecklistSummary(
  steps: OnboardingChecklistStep[],
  options?: {
    pillPrefix?: string;
    badgeLabel?: string | null;
  }
): ChecklistProgressSummary {
  const totalCount = steps.length || 7;
  const completedCount = steps.filter((s) => Boolean(s.completed)).length;
  const percentage = Math.round((completedCount / totalCount) * 100);
  const isComplete = completedCount >= totalCount && totalCount > 0;
  const pillPrefix = options?.pillPrefix || 'Profile Setup';
  const resolvedBadge =
    options && 'badgeLabel' in options
      ? options.badgeLabel ?? null
      : SCENE_PIONEER_BADGE_LABEL;
  return {
    completedCount,
    totalCount,
    percentage,
    pillLabel: `${pillPrefix} • ${completedCount}/${totalCount} (${percentage}%)`,
    isComplete,
    unlockedBadge: isComplete ? resolvedBadge : null,
  };
}

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;

function getDefaultStorage(customStorage?: StorageLike): StorageLike | null {
  if (customStorage) return customStorage;
  if (typeof window !== 'undefined' && window.localStorage) {
    return window.localStorage;
  }
  return null;
}

export function getChecklistPersistedState(
  userKey = 'guest',
  customStorage?: StorageLike
): ChecklistPersistedState {
  const storage = getDefaultStorage(customStorage);
  const fallback: ChecklistPersistedState = {
    minimized: false,
    dismissed: false,
    scenePioneerUnlocked: false,
    autoCollapsedOnComplete: false,
  };
  if (!storage) return fallback;

  try {
    const raw = storage.getItem(getChecklistStorageKey(userKey));
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return {
      minimized: Boolean(parsed?.minimized),
      dismissed: Boolean(parsed?.dismissed),
      scenePioneerUnlocked: Boolean(parsed?.scenePioneerUnlocked),
      autoCollapsedOnComplete: Boolean(parsed?.autoCollapsedOnComplete),
    };
  } catch {
    return fallback;
  }
}

export function saveChecklistPersistedState(
  userKey: string,
  nextState: Partial<ChecklistPersistedState>,
  customStorage?: StorageLike
): ChecklistPersistedState {
  const storage = getDefaultStorage(customStorage);
  const current = getChecklistPersistedState(userKey, customStorage);
  const merged: ChecklistPersistedState = {
    ...current,
    ...nextState,
  };
  const isUnchanged =
    current.dismissed === merged.dismissed &&
    current.minimized === merged.minimized &&
    current.scenePioneerUnlocked === merged.scenePioneerUnlocked &&
    current.autoCollapsedOnComplete === merged.autoCollapsedOnComplete;
  if (isUnchanged) {
    return current;
  }
  if (storage) {
    try {
      storage.setItem(getChecklistStorageKey(userKey), JSON.stringify(merged));
    } catch {
      // ignore storage errors
    }
  }
  if (typeof window !== 'undefined' && !customStorage) {
    window.dispatchEvent(
      new CustomEvent(ONBOARDING_STATE_CHANGED_EVENT, {
        detail: { userKey, state: merged },
      })
    );
  }
  return merged;
}

export function setChecklistMinimized(
  userKey: string,
  minimized: boolean,
  customStorage?: StorageLike
): ChecklistPersistedState {
  return saveChecklistPersistedState(userKey, { minimized }, customStorage);
}

export function dismissChecklistConfirmed(
  userKey: string,
  customStorage?: StorageLike
): ChecklistPersistedState {
  return saveChecklistPersistedState(userKey, { dismissed: true }, customStorage);
}

export function setShowSetupChecklist(
  userKey: string,
  show: boolean,
  customStorage?: StorageLike
): ChecklistPersistedState {
  return saveChecklistPersistedState(
    userKey,
    {
      dismissed: !show,
      minimized: show ? false : getChecklistPersistedState(userKey, customStorage).minimized,
    },
    customStorage
  );
}

export function syncCompletionAndPioneerBadge(
  userKey: string,
  summary: ChecklistProgressSummary,
  customStorage?: StorageLike
): ChecklistPersistedState {
  const current = getChecklistPersistedState(userKey, customStorage);
  if (summary.isComplete && (!current.scenePioneerUnlocked || !current.autoCollapsedOnComplete)) {
    const updated = saveChecklistPersistedState(
      userKey,
      {
        scenePioneerUnlocked: true,
        autoCollapsedOnComplete: true,
        minimized: true,
      },
      customStorage
    );
    if (typeof window !== 'undefined' && !customStorage) {
      window.dispatchEvent(
        new CustomEvent(SCENE_PIONEER_UNLOCKED_EVENT, {
          detail: {
            userKey,
            badge: SCENE_PIONEER_BADGE_LABEL,
          },
        })
      );
    }
    return updated;
  }
  return current;
}

export function hasScenePioneerBadge(
  userProfile?: any,
  customStorage?: StorageLike
): boolean {
  const badges: string[] = [
    ...(Array.isArray(userProfile?.badges) ? userProfile.badges : []),
    ...(Array.isArray(userProfile?.customBadges) ? userProfile.customBadges : []),
  ];
  if (
    badges.some((b) =>
      String(b || '')
        .toLowerCase()
        .includes('scene pioneer')
    )
  ) {
    return true;
  }
  const userKey = resolveUserChecklistKey(userProfile);
  const persisted = getChecklistPersistedState(userKey, customStorage);
  return Boolean(persisted.scenePioneerUnlocked);
}

export interface OnboardingChecklistProps {
  userProfile?: any;
  setUserProfile?: React.Dispatch<React.SetStateAction<any>>;
  portalRole?: string;
  activeBand?: any;
  bands?: any[];
  feed?: any[];
  clips?: any[];
  shopItems?: any[];
  liveEvents?: any[];
  discoverProfiles?: any[];
  profileAvatarUrl?: string | null;
  profileCoverUrl?: string | null;
  profileBlurb?: string;
  subscribedCircles?: string[];
  prefPushNotifications?: boolean;
  setPrefPushNotifications?: (val: boolean) => void;
  onFollowBandsAction?: () => void;
  onCustomizeProfileAction?: () => void;
  onOpenProfileSettingsAction?: (section?: string) => void;
  onDropPostAction?: () => void;
  onSelectCirclesAction?: () => void;
  onEnablePushAction?: () => void;
  onRsvpShowAction?: () => void;
  onClaimEntityAction?: () => void;
  onPublishReleaseAction?: () => void;
  triggerNotification?: (msg: string) => void;
}

const EMPTY_CHECKLIST_ARRAY: any[] = [];

const isSameChecklistState = (a: ChecklistPersistedState, b: ChecklistPersistedState): boolean =>
  a.dismissed === b.dismissed &&
  a.minimized === b.minimized &&
  a.scenePioneerUnlocked === b.scenePioneerUnlocked &&
  a.autoCollapsedOnComplete === b.autoCollapsedOnComplete;

export const OnboardingChecklist: React.FC<OnboardingChecklistProps> = ({
  userProfile,
  setUserProfile,
  portalRole,
  activeBand,
  bands = EMPTY_CHECKLIST_ARRAY,
  feed = EMPTY_CHECKLIST_ARRAY,
  clips = EMPTY_CHECKLIST_ARRAY,
  shopItems = EMPTY_CHECKLIST_ARRAY,
  liveEvents = EMPTY_CHECKLIST_ARRAY,
  profileAvatarUrl,
  profileCoverUrl,
  subscribedCircles: propSubscribedCircles,
  prefPushNotifications,
  setPrefPushNotifications,
  onCustomizeProfileAction,
  onOpenProfileSettingsAction,
  onDropPostAction,
  onSelectCirclesAction,
  onEnablePushAction,
  onRsvpShowAction,
  onClaimEntityAction,
  onPublishReleaseAction,
  triggerNotification,
}) => {
  const userKey = useMemo(() => resolveUserChecklistKey(userProfile), [userProfile]);
  const workspaceRole = useMemo(
    () => resolveWorkspaceChecklistRole(portalRole, userProfile),
    [portalRole, userProfile]
  );
  const checklistStorageKey = useMemo(
    () => resolveActiveChecklistStorageKey(portalRole, userProfile, activeBand),
    [portalRole, userProfile, activeBand]
  );

  const [persistedState, setPersistedState] = useState<ChecklistPersistedState>(() =>
    getChecklistPersistedState(checklistStorageKey)
  );
  const [confirmDismissOpen, setConfirmDismissOpen] = useState(false);
  const [liveSignalTick, setLiveSignalTick] = useState(0);
  const [liveAvatarOverride, setLiveAvatarOverride] = useState<string | null>(null);
  const [liveCoverOverride, setLiveCoverOverride] = useState<string | null>(null);
  const [manualStepCompletions, setManualStepCompletions] = useState<Record<string, boolean>>({});

  // Sync persisted state when workspace/user key changes
  useEffect(() => {
    const next = getChecklistPersistedState(checklistStorageKey);
    setPersistedState((prev) => (isSameChecklistState(prev, next) ? prev : next));
    setLiveAvatarOverride(null);
    setLiveCoverOverride(null);
  }, [checklistStorageKey]);

  useEffect(() => {
    const refresh = () => {
      const next = getChecklistPersistedState(checklistStorageKey);
      setPersistedState((prev) => (isSameChecklistState(prev, next) ? prev : next));
      setLiveSignalTick((t) => t + 1);
    };
    const handleAvatar = (e: any) => {
      const url = e?.detail?.avatarUrl || e?.detail?.avatar_url || e?.detail?.avatar;
      if (url) setLiveAvatarOverride((prev) => (prev === url ? prev : url));
      setLiveSignalTick((t) => t + 1);
    };
    const handleCover = (e: any) => {
      const url =
        e?.detail?.coverUrl ||
        e?.detail?.cover_url ||
        e?.detail?.banner_url ||
        e?.detail?.bannerUrl;
      if (url) setLiveCoverOverride(url);
      setLiveSignalTick((t) => t + 1);
    };

    window.addEventListener(ONBOARDING_STATE_CHANGED_EVENT, refresh);
    window.addEventListener(BIRTHDAY_UPDATED_EVENT, refresh);
    window.addEventListener(FOLLOW_EVENT_NAME, refresh);
    window.addEventListener('nexus_avatar_updated', handleAvatar);
    window.addEventListener('nexus_cover_updated', handleCover);
    window.addEventListener('nexus_show_rsvped', refresh);
    window.addEventListener('nexus_band_updated', refresh);
    window.addEventListener('nexus_shows_updated', refresh);
    window.addEventListener('nexus_inventory_updated', refresh);
    window.addEventListener('storage', refresh);

    return () => {
      window.removeEventListener(ONBOARDING_STATE_CHANGED_EVENT, refresh);
      window.removeEventListener(BIRTHDAY_UPDATED_EVENT, refresh);
      window.removeEventListener(FOLLOW_EVENT_NAME, refresh);
      window.removeEventListener('nexus_avatar_updated', handleAvatar);
      window.removeEventListener('nexus_cover_updated', handleCover);
      window.removeEventListener('nexus_show_rsvped', refresh);
      window.removeEventListener('nexus_band_updated', refresh);
      window.removeEventListener('nexus_shows_updated', refresh);
      window.removeEventListener('nexus_inventory_updated', refresh);
      window.removeEventListener('storage', refresh);
    };
  }, [checklistStorageKey]);

  // Live evaluation of subscribed circles
  const resolvedSubscribedCircles = useMemo(() => {
    void liveSignalTick;
    if (Array.isArray(propSubscribedCircles)) {
      return propSubscribedCircles;
    }
    if (Array.isArray(userProfile?.subscribed_circles)) {
      return userProfile.subscribed_circles;
    }
    if (typeof window !== 'undefined') {
      try {
        const raw = localStorage.getItem('nexus_forum_subscriptions');
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) return parsed;
        }
      } catch {
        // ignore
      }
    }
    return [];
  }, [propSubscribedCircles, userProfile?.subscribed_circles, liveSignalTick]);

  // Live evaluation of push notification permission / subscription state
  const resolvedPushEnabled = useMemo(() => {
    void liveSignalTick;
    if (manualStepCompletions.enable_push) return true;
    if (typeof prefPushNotifications === 'boolean') {
      if (
        typeof window !== 'undefined' &&
        localStorage.getItem(`nexus_push_enabled_${userKey}`) === 'true'
      ) {
        return true;
      }
      if (
        typeof Notification !== 'undefined' &&
        Notification.permission === 'granted' &&
        prefPushNotifications
      ) {
        return true;
      }
    }
    if (userProfile?.push_enabled === true || userProfile?.pushNotificationsEnabled === true) {
      return true;
    }
    if (typeof window !== 'undefined') {
      try {
        if (
          localStorage.getItem(`nexus_push_enabled_${userKey}`) === 'true' ||
          localStorage.getItem('nexus_push_enabled') === 'true'
        ) {
          return true;
        }
      } catch {
        // ignore
      }
    }
    if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
      return true;
    }
    return false;
  }, [prefPushNotifications, userProfile, userKey, liveSignalTick, manualStepCompletions]);

  // Live evaluation of user posts or forum replies
  const hasFirstPostOrReply = useMemo(() => {
    void liveSignalTick;
    if (manualStepCompletions.fan_first_post_or_reply) return true;
    const uid = String(userProfile?.id || '').trim();
    const uHandle = String(userProfile?.console_handle || userProfile?.handle || '')
      .replace(/^@+/, '')
      .trim()
      .toLowerCase();
    const uName = String(userProfile?.full_name || userProfile?.name || '')
      .trim()
      .toLowerCase();

    if (Array.isArray(feed)) {
      const hasFeedPostOrComment = feed.some((post: any) => {
        if (!post) return false;
        const pUid = String(
          post.user_id || post.profile_id || post.author_id || post.author?.id || ''
        ).trim();
        if (uid && pUid && uid === pUid) return true;
        const pHandle = String(post.author?.handle || post.handle || post.console_handle || '')
          .replace(/^@+/, '')
          .trim()
          .toLowerCase();
        if (uHandle && uHandle !== 'user' && uHandle !== 'member' && pHandle === uHandle) {
          return true;
        }
        const pName = String(post.author?.name || post.authorName || '')
          .trim()
          .toLowerCase();
        if (
          uName &&
          uName !== 'user' &&
          uName !== 'member' &&
          uName !== 'nexus member' &&
          pName === uName
        ) {
          return true;
        }
        if (Array.isArray(post.comments)) {
          return post.comments.some((c: any) => {
            const cUid = String(c?.user_id || c?.userId || '').trim();
            if (uid && cUid && uid === cUid) return true;
            const cAuthor = String(c?.author || c?.username || c?.author_name || '')
              .trim()
              .toLowerCase();
            return Boolean(uName && cAuthor && cAuthor === uName);
          });
        }
        return false;
      });
      if (hasFeedPostOrComment) return true;
    }

    if (typeof window !== 'undefined') {
      try {
        const cacheKeys = ['nexus_forum_threads_cache', 'nexus_forum_threads_v2'];
        const activeBandId = String(activeBand?.id || '').trim();
        for (const key of cacheKeys) {
          const cachedThreads = localStorage.getItem(key);
          if (!cachedThreads) continue;
          const threads = JSON.parse(cachedThreads);
          if (!Array.isArray(threads)) continue;
          const matchedThread = threads.some((t: any) => {
            if (!t) return false;
            const tUid = String(t?.userId || t?.user_id || '').trim();
            if (uid && tUid && uid === tUid) return true;
            if (activeBandId && t?.band_id && String(t.band_id) === activeBandId) return true;
            const tHandle = String(t?.authorHandle || t?.author || '')
              .replace(/^@+/, '')
              .trim()
              .toLowerCase();
            if (uHandle && uHandle !== 'user' && uHandle !== 'member' && tHandle === uHandle) return true;
            if (uName && uName !== 'user' && uName !== 'member' && uName !== 'nexus member' && tHandle === uName) {
              return true;
            }
            const commentList = Array.isArray(t?.comments)
              ? t.comments
              : Array.isArray(t?.commentsList)
                ? t.commentsList
                : [];
            return commentList.some((c: any) => {
              const cUid = String(c?.userId || c?.user_id || '').trim();
              if (uid && cUid && uid === cUid) return true;
              const cHandle = String(c?.authorHandle || c?.author || '')
                .replace(/^@+/, '')
                .trim()
                .toLowerCase();
              return Boolean(
                (uHandle && uHandle !== 'user' && uHandle !== 'member' && cHandle === uHandle) ||
                  (uName && uName !== 'user' && uName !== 'member' && uName !== 'nexus member' && cHandle === uName)
              );
            });
          });
          if (matchedThread) return true;
        }
      } catch {
        // ignore
      }
    }

    return false;
  }, [feed, userProfile, activeBand?.id, liveSignalTick, manualStepCompletions]);

  // Live evaluation of Bookmarked / RSVP'd show
  const hasBookmarkedOrRsvpedShow = useMemo(() => {
    void liveSignalTick;
    if (manualStepCompletions.fan_bookmark_rsvp_show) return true;
    if (
      Array.isArray(userProfile?.rsvped_shows) &&
      userProfile.rsvped_shows.length > 0
    ) {
      return true;
    }
    if (
      Array.isArray(userProfile?.bookmarked_shows) &&
      userProfile.bookmarked_shows.length > 0
    ) {
      return true;
    }
    if (typeof window !== 'undefined') {
      try {
        const savedRsvps = localStorage.getItem('nexus_rsvped_shows');
        if (savedRsvps) {
          const parsed = JSON.parse(savedRsvps);
          if (Array.isArray(parsed) && parsed.length > 0) return true;
        }
        for (let i = 0; i < localStorage.length; i++) {
          const k = localStorage.key(i);
          if (k && k.startsWith('nexus_event_rsvp_')) {
            const val = localStorage.getItem(k);
            if (val === 'going' || val === 'maybe') return true;
          }
        }
      } catch {
        // ignore
      }
    }
    return false;
  }, [userProfile, liveSignalTick, manualStepCompletions]);

  // Live evaluation of Industry Step 5: Create or claim a Band/Venue/Brand entity page
  const hasCreatedOrClaimedEntity = useMemo(() => {
    void liveSignalTick;
    if (manualStepCompletions.industry_create_claim_entity) return true;
    if (activeBand && (activeBand.id || activeBand.name)) return true;
    if (Array.isArray(bands) && bands.length > 0) return true;
    if (
      Boolean(
        userProfile?.band_id ||
          userProfile?.band_name ||
          userProfile?.promoter_id ||
          userProfile?.promoter_agency ||
          userProfile?.promoter_metadata?.brand_name ||
          userProfile?.creative_id ||
          userProfile?.creative_name ||
          userProfile?.label_id ||
          userProfile?.label_name ||
          userProfile?.venue_id ||
          userProfile?.venue_name ||
          (Array.isArray(userProfile?.claimed_entities) &&
            userProfile.claimed_entities.length > 0)
      )
    ) {
      return true;
    }
    if (typeof window !== 'undefined') {
      try {
        const activeBandCache = localStorage.getItem('nexus_active_band');
        if (activeBandCache) {
          const parsed = JSON.parse(activeBandCache);
          if (parsed && (parsed.id || parsed.name)) return true;
        }
        const claimedCache = localStorage.getItem(`nexus_claimed_entity_${userKey}`);
        if (claimedCache === 'true') return true;
      } catch {
        // ignore
      }
    }
    return false;
  }, [activeBand, bands, userProfile, userKey, liveSignalTick, manualStepCompletions]);

  // Live evaluation of Industry Step 6: Publish first show flyer, track/clip, or merch listing
  const hasPublishedFlyerTrackOrMerch = useMemo(() => {
    void liveSignalTick;
    if (manualStepCompletions.industry_publish_flyer_track_merch) return true;
    if (Array.isArray(clips) && clips.length > 0) return true;
    const bandId = String(activeBand?.id || userProfile?.band_id || '').trim();
    if (
      Array.isArray(shopItems) &&
      shopItems.some((item: any) =>
        Boolean(
          item?.isCustom ||
            item?.owner_id === userProfile?.id ||
            (bandId && item?.band_id === bandId)
        )
      )
    ) {
      return true;
    }
    if (
      Array.isArray(liveEvents) &&
      liveEvents.some((ev: any) =>
        Boolean(
          ev?.created_by === userProfile?.id ||
            ev?.isCommunityShow ||
            (bandId && ev?.band_id === bandId)
        )
      )
    ) {
      return true;
    }
    const uid = String(userProfile?.id || '').trim();
    const uHandle = String(userProfile?.console_handle || userProfile?.handle || '')
      .replace(/^@+/, '')
      .trim()
      .toLowerCase();

    if (Array.isArray(feed)) {
      const hasReleasePost = feed.some((post: any) => {
        if (!post) return false;
        const pUid = String(
          post.user_id || post.profile_id || post.author_id || post.author?.id || ''
        ).trim();
        const pHandle = String(post.author?.handle || post.handle || post.console_handle || '')
          .replace(/^@+/, '')
          .trim()
          .toLowerCase();
        const pBandId = String(post.band_id || '').trim();
        const isMine =
          (uid && pUid && uid === pUid) ||
          (bandId && pBandId && bandId === pBandId) ||
          (uHandle && uHandle !== 'user' && pHandle === uHandle);
        if (!isMine) return false;
        return Boolean(
          post.eventData ||
            post.event_data ||
            post.songData ||
            post.attached_song ||
            post.tapeData ||
            post.merchData ||
            post.merch_data ||
            post.image ||
            post.image_url ||
            (Array.isArray(post.images) && post.images.length > 0) ||
            post.youtubeId
        );
      });
      if (hasReleasePost) return true;
    }

    return false;
  }, [clips, shopItems, liveEvents, feed, userProfile, activeBand, liveSignalTick, manualStepCompletions]);

  const effectiveAvatar =
    liveAvatarOverride ||
    profileAvatarUrl ||
    userProfile?.avatar_url ||
    userProfile?.avatar ||
    null;
  const effectiveCover =
    liveCoverOverride ||
    profileCoverUrl ||
    userProfile?.cover_url ||
    userProfile?.banner_url ||
    userProfile?.banner ||
    null;

  const effectiveBirthday = useMemo(() => {
    void liveSignalTick;
    const stored = loadBirthdayPrefsFromStorage(userKey);
    const resolved = resolveEffectiveBirthdayProfile(userProfile, userProfile);
    return {
      birthday_month: resolved.birthday_month ?? stored.birthday_month,
      birthday_day: resolved.birthday_day ?? stored.birthday_day,
    };
  }, [userProfile, userKey, liveSignalTick]);

  const accountScenePioneerLocked = useMemo(() => {
    void liveSignalTick;
    return Boolean(
      hasScenePioneerBadge(userProfile) ||
        getChecklistPersistedState(userKey).scenePioneerUnlocked
    );
  }, [userProfile, userKey, liveSignalTick]);

  const workspaceMeta = useMemo(() => {
    switch (workspaceRole) {
      case 'band':
        return {
          title: 'Band Workspace Setup',
          trackBadge: 'Band Track',
          pillPrefix: 'Band Setup',
          completionBadgeLabel: 'Band Ready',
          subtitle: 'Configure your band artwork, bio, live dates, and merch distro',
          cardClass:
            'bg-gradient-to-br from-[#07150a] via-[#090b0a] to-[#061308] border-[#39ff14]/45 shadow-[0_0_24px_rgba(57,255,20,0.16)]',
          pillClass:
            'border-[#39ff14]/50 hover:border-[#39ff14]/80 shadow-[0_0_20px_rgba(57,255,20,0.16)]',
          pillIconBg: 'bg-[#39ff14]/15 border-[#39ff14]/40',
          iconText: 'text-[#39ff14]',
          hoverText: 'group-hover:text-[#39ff14]',
          badgePill: 'bg-[#39ff14]/15 text-[#39ff14] border-[#39ff14]/35',
          trackClass: 'bg-emerald-500/15 text-[#39ff14] border-[#39ff14]/35',
          barClass: 'bg-gradient-to-r from-emerald-500 via-[#39ff14] to-lime-400',
          rowHover: 'bg-zinc-900/80 hover:bg-zinc-900 border-zinc-800/90 hover:border-[#39ff14]/55 text-zinc-100',
          stepCircle: 'bg-zinc-800 text-[#39ff14] group-hover:bg-[#39ff14]/20 border border-zinc-700',
          rowTitleHover: 'text-white group-hover:text-[#39ff14]',
          ctaText: 'text-[#39ff14] group-hover:text-emerald-200',
          minHover: 'hover:text-[#39ff14]',
        };
      case 'label':
        return {
          title: 'Label HQ Setup',
          trackBadge: 'Label Track',
          pillPrefix: 'Label Setup',
          completionBadgeLabel: 'Label Ready',
          subtitle: 'Configure your label crest, roster artists, catalog pressings & payouts',
          cardClass:
            'bg-gradient-to-br from-[#160d07] via-[#09090b] to-[#140e06] border-orange-500/45 shadow-[0_0_24px_rgba(249,115,22,0.18)]',
          pillClass:
            'border-orange-500/45 hover:border-amber-400/75 shadow-[0_0_20px_rgba(249,115,22,0.18)]',
          pillIconBg: 'bg-orange-500/20 border-amber-400/40',
          iconText: 'text-amber-300',
          hoverText: 'group-hover:text-amber-300',
          badgePill: 'bg-orange-500/15 text-amber-300 border-orange-400/35',
          trackClass: 'bg-amber-500/15 text-orange-300 border-orange-500/35',
          barClass: 'bg-gradient-to-r from-orange-600 via-amber-500 to-orange-400',
          rowHover: 'bg-zinc-900/80 hover:bg-zinc-900 border-zinc-800/90 hover:border-orange-500/55 text-zinc-100',
          stepCircle: 'bg-zinc-800 text-amber-300 group-hover:bg-orange-500/25 border border-zinc-700',
          rowTitleHover: 'text-white group-hover:text-amber-300',
          ctaText: 'text-amber-300 group-hover:text-amber-200',
          minHover: 'hover:text-amber-300',
        };
      case 'promoter':
        return {
          title: 'Promoter Hub Setup',
          trackBadge: 'Promoter Track',
          pillPrefix: 'Promoter Setup',
          completionBadgeLabel: 'Promoter Ready',
          subtitle: 'Set up your agency branding, venue directory, routing & live shows',
          cardClass:
            'bg-gradient-to-br from-[#171306] via-[#09090b] to-[#130f06] border-yellow-400/45 shadow-[0_0_24px_rgba(250,204,21,0.16)]',
          pillClass:
            'border-yellow-400/45 hover:border-yellow-300/75 shadow-[0_0_20px_rgba(250,204,21,0.16)]',
          pillIconBg: 'bg-yellow-500/20 border-yellow-400/40',
          iconText: 'text-yellow-300',
          hoverText: 'group-hover:text-yellow-300',
          badgePill: 'bg-yellow-500/15 text-yellow-300 border-yellow-400/35',
          trackClass: 'bg-yellow-500/15 text-yellow-300 border-yellow-400/35',
          barClass: 'bg-gradient-to-r from-amber-500 via-yellow-400 to-amber-300',
          rowHover: 'bg-zinc-900/80 hover:bg-zinc-900 border-zinc-800/90 hover:border-yellow-400/55 text-zinc-100',
          stepCircle: 'bg-zinc-800 text-yellow-300 group-hover:bg-yellow-500/25 border border-zinc-700',
          rowTitleHover: 'text-white group-hover:text-yellow-300',
          ctaText: 'text-yellow-300 group-hover:text-yellow-200',
          minHover: 'hover:text-yellow-300',
        };
      case 'creative':
        return {
          title: 'Creative Studio Setup',
          trackBadge: 'Creative Track',
          pillPrefix: 'Studio Setup',
          completionBadgeLabel: 'Studio Ready',
          subtitle: 'Highlight your craft, rate card, portfolio samples & booking desk',
          cardClass:
            'bg-gradient-to-br from-[#15091a] via-[#09090d] to-[#120718] border-fuchsia-500/45 shadow-[0_0_24px_rgba(217,70,239,0.18)]',
          pillClass:
            'border-fuchsia-500/45 hover:border-purple-400/75 shadow-[0_0_20px_rgba(217,70,239,0.18)]',
          pillIconBg: 'bg-fuchsia-500/20 border-fuchsia-400/40',
          iconText: 'text-fuchsia-300',
          hoverText: 'group-hover:text-fuchsia-300',
          badgePill: 'bg-fuchsia-500/15 text-fuchsia-300 border-fuchsia-400/35',
          trackClass: 'bg-purple-500/20 text-fuchsia-300 border-fuchsia-400/30',
          barClass: 'bg-gradient-to-r from-purple-600 via-fuchsia-500 to-pink-400',
          rowHover: 'bg-zinc-900/80 hover:bg-zinc-900 border-zinc-800/90 hover:border-fuchsia-400/55 text-zinc-100',
          stepCircle: 'bg-zinc-800 text-fuchsia-300 group-hover:bg-fuchsia-500/25 border border-zinc-700',
          rowTitleHover: 'text-white group-hover:text-fuchsia-300',
          ctaText: 'text-fuchsia-300 group-hover:text-fuchsia-200',
          minHover: 'hover:text-fuchsia-300',
        };
      default:
        return null;
    }
  }, [workspaceRole]);

  const steps = useMemo(() => {
    void liveSignalTick;
    if (workspaceRole) {
      return resolveWorkspaceChecklistSteps({
        workspaceRole,
        userProfile,
        activeBand,
        bands,
        feed,
        clips,
        shopItems,
        liveEvents,
        avatar_url: liveAvatarOverride || profileAvatarUrl,
        cover_url: liveCoverOverride || profileCoverUrl,
      });
    }
    return resolveOnboardingChecklistSteps({
      role: portalRole,
      userProfile,
      avatar_url: effectiveAvatar,
      cover_url: effectiveCover,
      subscribedCircles: resolvedSubscribedCircles,
      pushEnabled: resolvedPushEnabled,
      birthday_month: effectiveBirthday.birthday_month,
      birthday_day: effectiveBirthday.birthday_day,
      hasFirstPostOrReply,
      hasBookmarkedOrRsvpedShow,
      hasCreatedOrClaimedEntity,
      hasPublishedFlyerTrackOrMerch,
      lockAllCompleted: accountScenePioneerLocked,
    });
  }, [
    workspaceRole,
    portalRole,
    userProfile,
    activeBand,
    bands,
    feed,
    clips,
    shopItems,
    liveEvents,
    liveAvatarOverride,
    liveCoverOverride,
    profileAvatarUrl,
    profileCoverUrl,
    effectiveAvatar,
    effectiveCover,
    resolvedSubscribedCircles,
    resolvedPushEnabled,
    effectiveBirthday.birthday_month,
    effectiveBirthday.birthday_day,
    hasFirstPostOrReply,
    hasBookmarkedOrRsvpedShow,
    hasCreatedOrClaimedEntity,
    hasPublishedFlyerTrackOrMerch,
    accountScenePioneerLocked,
    liveSignalTick,
  ]);

  const summary = useMemo(
    () =>
      workspaceMeta
        ? calculateChecklistSummary(steps, {
            pillPrefix: workspaceMeta.pillPrefix,
            badgeLabel: workspaceMeta.completionBadgeLabel,
          })
        : calculateChecklistSummary(steps),
    [steps, workspaceMeta]
  );

  const pioneerToastedKeysRef = React.useRef<Set<string>>(new Set());
  const latestCompletionContextRef = React.useRef({
    summary,
    workspaceMeta,
    userProfile,
    setUserProfile,
    triggerNotification,
  });
  latestCompletionContextRef.current = {
    summary,
    workspaceMeta,
    userProfile,
    setUserProfile,
    triggerNotification,
  };

  // Auto-collapse & reward handling on 100% completion
  useEffect(() => {
    if (!summary.isComplete) return;
    const {
      summary: latestSummary,
      workspaceMeta: latestWorkspaceMeta,
      userProfile: latestUserProfile,
      setUserProfile: latestSetUserProfile,
      triggerNotification: latestTriggerNotification,
    } = latestCompletionContextRef.current;

    if (workspaceRole && latestWorkspaceMeta) {
      const authoritativeWsState = getChecklistPersistedState(checklistStorageKey);
      const alreadyCollapsedWs = authoritativeWsState.autoCollapsedOnComplete;
      const wsToastKey = `nexus_ws_setup_toasted_${checklistStorageKey}`;
      const alreadyToastedWs =
        pioneerToastedKeysRef.current.has(checklistStorageKey) ||
        (typeof window !== 'undefined' && localStorage.getItem(wsToastKey) === 'true');

      if (!alreadyCollapsedWs) {
        const updated = saveChecklistPersistedState(checklistStorageKey, {
          autoCollapsedOnComplete: true,
          minimized: true,
        });
        setPersistedState((prev) => (isSameChecklistState(prev, updated) ? prev : updated));
      }
      if (!alreadyToastedWs && userKey && userKey !== 'guest') {
        pioneerToastedKeysRef.current.add(checklistStorageKey);
        try {
          localStorage.setItem(wsToastKey, 'true');
        } catch (_) {}
        latestTriggerNotification?.(`⚡ ${latestWorkspaceMeta.title} 100% complete!`);
      }
      return;
    }

    // Personal/account onboarding: unlock "Scene Pioneer" badge and auto-collapse when all 7 steps reach 100%
    const authoritativeState = getChecklistPersistedState(checklistStorageKey);
    const alreadyHadBadge =
      authoritativeState.scenePioneerUnlocked ||
      hasScenePioneerBadge(latestUserProfile) ||
      pioneerToastedKeysRef.current.has(userKey) ||
      (typeof window !== 'undefined' &&
        localStorage.getItem(`nexus_scene_pioneer_toasted_${userKey}`) === 'true');

    if (!authoritativeState.scenePioneerUnlocked || !authoritativeState.autoCollapsedOnComplete) {
      const updated = syncCompletionAndPioneerBadge(checklistStorageKey, latestSummary);
      setPersistedState((prev) => (isSameChecklistState(prev, updated) ? prev : updated));
    } else if (!persistedState.scenePioneerUnlocked || !persistedState.autoCollapsedOnComplete) {
      setPersistedState((prev) =>
        isSameChecklistState(prev, authoritativeState) ? prev : authoritativeState
      );
    }

    if (latestSetUserProfile) {
      latestSetUserProfile((prev: any) => {
        if (!prev) return prev;
        const existingBadges = Array.isArray(prev.badges) ? prev.badges : [];
        const hasBadge = existingBadges.some((b: string) =>
          String(b).toLowerCase().includes('scene pioneer')
        );
        if (hasBadge) return prev;
        const nextBadges = [...existingBadges, `🏆 ${SCENE_PIONEER_BADGE_LABEL}`];
        return {
          ...prev,
          badges: nextBadges,
          customBadges: nextBadges,
        };
      });
    }

    if (!alreadyHadBadge && userKey && userKey !== 'guest') {
      pioneerToastedKeysRef.current.add(userKey);
      try {
        localStorage.setItem(`nexus_scene_pioneer_toasted_${userKey}`, 'true');
      } catch (_) {}
      latestTriggerNotification?.('🏆 All 7 setup steps complete! Unlocked "Scene Pioneer" profile badge.');
    }
  }, [
    summary.isComplete,
    workspaceRole,
    checklistStorageKey,
    persistedState.scenePioneerUnlocked,
    persistedState.autoCollapsedOnComplete,
    userKey,
  ]);

  const handleMinimizeToggle = useCallback(
    (minimized: boolean) => {
      const next = setChecklistMinimized(checklistStorageKey, minimized);
      setPersistedState(next);
    },
    [checklistStorageKey]
  );

  const handleConfirmDismiss = useCallback(() => {
    const next = dismissChecklistConfirmed(checklistStorageKey);
    setPersistedState(next);
    setConfirmDismissOpen(false);
    triggerNotification?.('Setup checklist hidden. You can re-enable it anytime in Profile Settings.');
  }, [checklistStorageKey, triggerNotification]);

  const handleStepClick = useCallback(
    async (step: OnboardingChecklistStep) => {
      if (step.completed || step.actionType === 'none') return;

      switch (step.actionType) {
        case 'navigate_workspace': {
          const target = step.navTarget;
          if (target && typeof window !== 'undefined') {
            try {
              if (target.tab === 'label' && target.subNav) {
                localStorage.setItem('label_active_tab', target.subNav);
                window.dispatchEvent(new CustomEvent('nexus_label_nav', { detail: target.subNav }));
              } else if (target.tab === 'promoter' && target.subNav) {
                localStorage.setItem('promoter_active_tab', target.subNav);
                window.dispatchEvent(new CustomEvent('nexus_promoter_nav', { detail: target.subNav }));
              } else if (target.tab === 'creative' && target.subNav) {
                localStorage.setItem('creative_active_tab', target.subNav);
                window.dispatchEvent(new CustomEvent('nexus_creative_nav', { detail: target.subNav }));
              }
            } catch {
              // ignore storage errors
            }
            window.dispatchEvent(
              new CustomEvent('nexus_navigate', {
                detail: { tab: target.tab, subNav: target.subNav },
              })
            );
          }
          break;
        }
        case 'edit_profile': {
          onCustomizeProfileAction?.();
          break;
        }
        case 'edit_birthday': {
          if (onOpenProfileSettingsAction) {
            onOpenProfileSettingsAction('birthday');
          } else {
            onCustomizeProfileAction?.();
          }
          if (typeof window !== 'undefined') {
            window.dispatchEvent(
              new CustomEvent('nexus:open-profile-settings', {
                detail: { section: 'birthday' },
              })
            );
          }
          break;
        }
        case 'select_circles': {
          if (onSelectCirclesAction) {
            onSelectCirclesAction();
          } else if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('nexus:open-circle-selector'));
          }
          break;
        }
        case 'enable_push': {
          if (onEnablePushAction) {
            onEnablePushAction();
          } else {
            try {
              if (typeof Notification !== 'undefined' && Notification.permission === 'default') {
                await Notification.requestPermission();
              }
            } catch {
              // ignore browser permission prompt error
            }
            setPrefPushNotifications?.(true);
            try {
              localStorage.setItem(`nexus_push_enabled_${userKey}`, 'true');
              localStorage.setItem('nexus_push_enabled', 'true');
            } catch {
              // ignore
            }
            setManualStepCompletions((prev) => ({ ...prev, enable_push: true }));
            triggerNotification?.('🔔 Push notifications enabled for DMs & Show Alerts!');
          }
          break;
        }
        case 'create_post': {
          onDropPostAction?.();
          break;
        }
        case 'rsvp_show': {
          if (onRsvpShowAction) {
            onRsvpShowAction();
          } else if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('nexus:open-events-directory'));
          }
          break;
        }
        case 'claim_entity': {
          if (onClaimEntityAction) {
            onClaimEntityAction();
          } else {
            onCustomizeProfileAction?.();
          }
          break;
        }
        case 'publish_release': {
          if (onPublishReleaseAction) {
            onPublishReleaseAction();
          } else {
            onDropPostAction?.();
          }
          break;
        }
        default:
          break;
      }
    },
    [
      onCustomizeProfileAction,
      onOpenProfileSettingsAction,
      onSelectCirclesAction,
      onEnablePushAction,
      onDropPostAction,
      onRsvpShowAction,
      onClaimEntityAction,
      onPublishReleaseAction,
      setPrefPushNotifications,
      triggerNotification,
      userKey,
    ]
  );

  if (persistedState.dismissed) {
    return null;
  }

  const isIndustry = isIndustryChecklistRole(portalRole, userProfile);
  const pillContainerClass =
    workspaceMeta?.pillClass ||
    'border-violet-500/45 hover:border-teal-400/70 shadow-[0_0_20px_rgba(139,92,246,0.18)]';
  const pillIconContainerClass =
    workspaceMeta?.pillIconBg || 'bg-violet-500/20 border-teal-400/40';
  const iconAccentClass = workspaceMeta?.iconText || 'text-teal-300';
  const hoverAccentClass = workspaceMeta?.hoverText || 'group-hover:text-teal-300';
  const barGradientClass =
    workspaceMeta?.barClass || 'bg-gradient-to-r from-violet-500 via-fuchsia-500 to-teal-400';

  // Minimized Compact Pill State (never overlaps bottom Scene Radio player or floating side tabs)
  if (persistedState.minimized) {
    return (
      <div
        className={`mb-3 flex items-center justify-between gap-2 rounded-full bg-[#0b0b12]/95 border px-3.5 py-2 transition-all ${pillContainerClass}`}
        data-testid="onboarding-checklist-pill"
      >
        <button
          type="button"
          onClick={() => handleMinimizeToggle(false)}
          className="flex items-center gap-2.5 min-w-0 flex-1 text-left cursor-pointer group"
          aria-label={workspaceMeta ? `Expand ${workspaceMeta.title}` : 'Expand Profile Setup Checklist'}
        >
          <span
            className={`w-6 h-6 rounded-full border flex items-center justify-center shrink-0 ${pillIconContainerClass}`}
          >
            {summary.isComplete ? (
              <Award className={`w-3.5 h-3.5 ${workspaceMeta ? iconAccentClass : 'text-amber-400'}`} />
            ) : (
              <Sparkles className={`w-3.5 h-3.5 ${iconAccentClass}`} />
            )}
          </span>
          <span
            className={`text-xs font-extrabold tracking-tight text-white font-mono tabular-nums truncate transition-colors ${hoverAccentClass}`}
          >
            {summary.pillLabel}
          </span>
          {summary.isComplete && summary.unlockedBadge && (
            <span
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border shrink-0 ${
                workspaceMeta
                  ? workspaceMeta.badgePill
                  : 'bg-amber-500/20 text-amber-300 border-amber-400/40'
              }`}
            >
              {workspaceMeta ? '⚡' : '🏆'} {summary.unlockedBadge}
            </span>
          )}
          <div className="hidden sm:flex items-center w-20 h-1.5 bg-zinc-800 rounded-full overflow-hidden shrink-0">
            <div
              className={`h-full transition-all duration-300 ${barGradientClass}`}
              style={{ width: `${summary.percentage}%` }}
            />
          </div>
          <ChevronDown className={`w-4 h-4 text-zinc-400 shrink-0 ml-auto ${hoverAccentClass}`} />
        </button>

        <button
          type="button"
          onClick={() => {
            handleMinimizeToggle(false);
            setConfirmDismissOpen(true);
          }}
          aria-label="Dismiss setup checklist"
          title="Dismiss setup checklist"
          className="w-6 h-6 rounded-full bg-zinc-900/90 hover:bg-zinc-800 border border-zinc-800 text-zinc-400 hover:text-white flex items-center justify-center shrink-0 transition-colors cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    );
  }

  const getStepIcon = (step: OnboardingChecklistStep) => {
    switch (step.id) {
      case 'account_created':
        return ShieldCheck;
      case 'upload_avatar_cover':
      case 'band_branding':
      case 'label_branding':
      case 'promoter_branding':
      case 'creative_branding':
        return Camera;
      case 'subscribe_circles':
        return Compass;
      case 'enable_push':
        return Bell;
      case 'add_birthday':
        return Cake;
      case 'fan_first_post_or_reply':
        return MessageSquarePlus;
      case 'fan_bookmark_rsvp_show':
      case 'band_show_calendar':
      case 'promoter_first_event':
        return Calendar;
      case 'industry_create_claim_entity':
      case 'band_identity':
      case 'promoter_agency_details':
        return Building2;
      case 'industry_publish_flyer_track_merch':
      case 'label_catalog':
        return Disc;
      case 'band_merch_release':
        return ShoppingBag;
      case 'label_roster':
        return Users;
      case 'label_payouts':
        return DollarSign;
      case 'promoter_venues_routing':
        return Ticket;
      case 'creative_craft_rates':
        return Wrench;
      case 'creative_portfolio':
        return Disc;
      case 'creative_bookings':
        return Briefcase;
      default:
        return Sparkles;
    }
  };

  return (
    <div
      className={`mb-3 rounded-2xl border p-3.5 sm:p-4 text-left relative overflow-hidden ${
        workspaceMeta?.cardClass ||
        'bg-gradient-to-br from-[#0e0b16] via-[#09090e] to-[#071517] border-violet-500/45 shadow-[0_0_24px_rgba(139,92,246,0.18)]'
      }`}
      data-testid="onboarding-checklist-card"
    >
      {/* Top Header with Role Badge, Progress Pill, Minimize (—) & Dismiss (×) */}
      <div className="flex items-start justify-between gap-2 mb-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div
            className={`w-8 h-8 rounded-xl border flex items-center justify-center shrink-0 ${
              workspaceMeta?.pillIconBg || 'bg-violet-500/20 border-violet-400/40'
            }`}
          >
            <Sparkles className={`w-4 h-4 ${iconAccentClass}`} />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-xs sm:text-sm font-black uppercase tracking-wider text-white">
                {workspaceMeta ? workspaceMeta.title : 'Welcome to Nexus Core'}
              </h3>
              <span
                className={`px-2 py-0.5 rounded-md text-[10px] font-mono font-bold tabular-nums border ${
                  workspaceMeta?.badgePill || 'bg-teal-500/15 text-teal-300 border-teal-400/30'
                }`}
              >
                {summary.completedCount}/{summary.totalCount} ({summary.percentage}%)
              </span>
              <span
                className={`px-1.5 py-0.5 rounded text-[9px] font-mono font-bold uppercase tracking-wider border ${
                  workspaceMeta?.trackClass || 'bg-violet-500/20 text-violet-300 border-violet-400/30'
                }`}
              >
                {workspaceMeta
                  ? workspaceMeta.trackBadge
                  : isIndustry
                  ? 'Industry Track'
                  : 'Fan Track'}
              </span>
            </div>
            <p className="text-[11px] text-zinc-400 font-mono truncate mt-0.5">
              {workspaceMeta ? (
                workspaceMeta.subtitle
              ) : (
                <>
                  Complete all 7 profile activation steps to unlock the{' '}
                  <span className="text-amber-300 font-bold">Scene Pioneer</span> badge
                </>
              )}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => handleMinimizeToggle(true)}
            aria-label="Minimize setup checklist"
            title="Minimize to compact pill"
            className={`w-7 h-7 rounded-lg bg-zinc-900/90 hover:bg-zinc-800 border border-zinc-800 text-zinc-300 flex items-center justify-center transition-colors cursor-pointer ${
              workspaceMeta?.minHover || 'hover:text-teal-300'
            }`}
          >
            <Minus className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setConfirmDismissOpen(true)}
            aria-label="Dismiss setup checklist"
            title="Hide setup checklist"
            className="w-7 h-7 rounded-lg bg-zinc-900/90 hover:bg-rose-950/70 border border-zinc-800 hover:border-rose-500/40 text-zinc-400 hover:text-rose-300 flex items-center justify-center transition-colors cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Progress Bar */}
      <div className="w-full h-1.5 bg-zinc-900 rounded-full overflow-hidden mb-3 border border-zinc-800/80">
        <div
          className={`h-full transition-all duration-500 ${barGradientClass}`}
          style={{ width: `${summary.percentage}%` }}
        />
      </div>

      {/* Confirmed Dismissal Dialog */}
      {confirmDismissOpen && (
        <div
          className="mb-3 rounded-xl bg-zinc-950/95 border border-rose-500/40 p-3.5 space-y-2.5 shadow-xl"
          role="dialog"
          aria-label="Confirm hide setup checklist"
          data-testid="onboarding-dismiss-dialog"
        >
          <p className="text-xs font-bold text-zinc-100 leading-snug">
            Hide setup checklist? You can re-enable it anytime in Profile Settings.
          </p>
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setConfirmDismissOpen(false)}
              className="px-3 py-1.5 rounded-lg text-xs font-bold bg-zinc-900 hover:bg-zinc-800 text-zinc-300 border border-zinc-800 transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleConfirmDismiss}
              className="px-3 py-1.5 rounded-lg text-xs font-bold bg-rose-600 hover:bg-rose-500 text-white border border-rose-400/40 transition-colors cursor-pointer"
            >
              Hide Checklist
            </button>
          </div>
        </div>
      )}

      {/* Role/Workspace Checklist Rows */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        {steps.map((step) => {
          const IconComp = getStepIcon(step);
          const isInteractive = !step.completed && step.actionType !== 'none';
          return (
            <button
              key={step.id}
              type="button"
              disabled={!isInteractive}
              onClick={() => handleStepClick(step)}
              data-testid={`checklist-step-${step.stepNumber}`}
              className={`min-h-[48px] flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-xl border text-left transition-all ${
                step.completed
                  ? 'bg-emerald-950/20 border-emerald-500/35 text-emerald-300 cursor-default'
                  : workspaceMeta
                  ? `${workspaceMeta.rowHover} cursor-pointer group active:scale-[0.99]`
                  : 'bg-zinc-900/80 hover:bg-zinc-900 border-zinc-800/90 hover:border-teal-400/55 text-zinc-100 cursor-pointer group active:scale-[0.99]'
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0 flex-1">
                <div
                  className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 font-mono text-[10px] font-bold ${
                    step.completed
                      ? 'bg-emerald-500 text-black shadow-[0_0_10px_rgba(16,185,129,0.4)]'
                      : workspaceMeta
                      ? workspaceMeta.stepCircle
                      : 'bg-zinc-800 text-teal-300 group-hover:bg-violet-500/30 border border-zinc-700'
                  }`}
                >
                  {step.completed ? (
                    <Check className="w-3.5 h-3.5 stroke-[3]" />
                  ) : (
                    <IconComp className="w-3.5 h-3.5" />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div
                    className={`text-xs font-bold leading-tight truncate ${
                      step.completed
                        ? 'line-through text-emerald-300/85'
                        : workspaceMeta
                        ? workspaceMeta.rowTitleHover
                        : 'text-white group-hover:text-teal-300'
                    }`}
                  >
                    {step.stepNumber}. {step.label}
                  </div>
                  <div className="text-[10px] text-zinc-400 truncate mt-0.5">{step.sublabel}</div>
                </div>
              </div>

              {isInteractive && (
                <span
                  className={`inline-flex items-center gap-1 text-[10px] font-mono font-bold shrink-0 ${
                    workspaceMeta?.ctaText || 'text-teal-300 group-hover:text-teal-200'
                  }`}
                >
                  <span className="hidden xs:inline">{step.ctaLabel}</span>
                  <ChevronRight className="w-3.5 h-3.5 transition-transform group-hover:translate-x-0.5" />
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
};

export default OnboardingChecklist;
