export type ProfileEntityCategory = 'label' | 'band' | 'creative' | 'promoter' | 'personal';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const UUID_EMBEDDED_REGEX = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

export function isValidUuidString(val?: unknown): val is string {
  return typeof val === 'string' && UUID_REGEX.test(val.trim());
}

export function normalizeUuid(val?: unknown): string | null {
  if (val === null || val === undefined) return null;
  const raw = String(val).trim();
  if (!raw) return null;
  const match = raw.match(UUID_EMBEDDED_REGEX);
  if (match && UUID_REGEX.test(match[0])) {
    return match[0].toLowerCase();
  }
  return null;
}

function normalizeHandle(val?: unknown): string {
  if (!val) return '';
  return String(val).replace(/^@+/, '').toLowerCase().trim();
}

function normalizeText(val?: unknown): string {
  if (!val) return '';
  return String(val).toLowerCase().trim().replace(/\s+/g, ' ');
}

function stripParenSuffix(val: string): { primary: string; secondary: string } {
  const match = val.match(/^(.+?)\s*\((.+?)\)$/);
  if (match) {
    return {
      primary: normalizeText(match[1]),
      secondary: normalizeText(match[2]),
    };
  }
  return { primary: normalizeText(val), secondary: '' };
}

/**
 * Authoritatively determines whether a profile object represents an explicit entity page
 * (Band, Label, Creative Pro studio, or Venue Promoter) versus a personal user profile
 * (Fan, Fan Only, Member, Industry Pro).
 *
 * CRITICAL: A personal user's `profiles` row frequently carries affiliated `band_id` or
 * `band_name` metadata. That affiliation must NEVER turn their personal profile card into
 * a Band entity card.
 */
export function resolveProfileEntityCategory(
  profile?: any,
  fallbackWorkspaceType?: string,
  fallbackPortalRole?: string
): ProfileEntityCategory {
  const prof = profile || {};

  const accType = normalizeText(prof.account_type);
  const typeVal = normalizeText(prof.type);
  const roleVal = normalizeText(prof.role);
  const profWs = normalizeText(prof.workspace_type || prof.workspaceType || prof.portalRole);

  // 1. Explicit entity flags on the profile object itself always win
  if (prof.isLabelProfile === true || typeVal === 'label' || accType === 'label' || profWs === 'label') {
    return 'label';
  }
  if (
    prof.isBandProfile === true ||
    prof.isBand === true ||
    prof.isRealBand === true ||
    typeVal === 'band' ||
    accType === 'band' ||
    profWs === 'band'
  ) {
    return 'band';
  }
  if (
    prof.isCreativeProfile === true ||
    typeVal === 'creative' ||
    accType === 'creative' ||
    profWs === 'creative'
  ) {
    return 'creative';
  }
  if (
    prof.isPromoterProfile === true ||
    prof.is_promoter === true ||
    typeVal === 'promoter' ||
    accType === 'promoter' ||
    profWs === 'promoter'
  ) {
    return 'promoter';
  }

  // 2. Explicit personal markers win over fallback props (e.g., Band/ProfileCard fallback)
  if (
    prof.isPersonal === true ||
    prof.isIndustryProPersonal === true ||
    typeVal === 'user' ||
    typeVal === 'person' ||
    typeVal === 'people' ||
    typeVal === 'personal' ||
    accType === 'fan' ||
    accType === 'fan_only' ||
    accType === 'fan only' ||
    accType === 'industry_pro' ||
    accType === 'industry pro' ||
    accType === 'user' ||
    accType === 'member' ||
    accType === 'personal' ||
    profWs === 'fan' ||
    profWs === 'fan_only' ||
    profWs === 'industry_pro' ||
    profWs === 'personal' ||
    profWs === 'user' ||
    roleVal === 'fan' ||
    roleVal === 'fan listener' ||
    roleVal === 'fan only' ||
    roleVal === 'fan supporter' ||
    roleVal === 'listener' ||
    roleVal === 'member' ||
    roleVal === 'community member' ||
    roleVal === 'industry pro' ||
    roleVal === 'user' ||
    roleVal === 'supporter'
  ) {
    return 'personal';
  }

  // 3. Role-based entity checks on the profile itself
  if (roleVal === 'record label' || roleVal === 'label') return 'label';
  if (
    roleVal === 'band' ||
    roleVal === 'band / artist' ||
    roleVal === 'artist' ||
    roleVal === 'official band' ||
    roleVal === 'archive band'
  ) {
    return 'band';
  }
  if (roleVal === 'creative' || roleVal === 'creative pro') return 'creative';
  if (
    roleVal === 'promoter' ||
    roleVal === 'promoter / venue' ||
    roleVal === 'venue promoter' ||
    roleVal === 'event promoter'
  ) {
    return 'promoter';
  }

  // 4. Only consult fallback workspace/portal props when the profile itself had no personal/entity markers
  const fallbacks = [normalizeText(fallbackWorkspaceType), normalizeText(fallbackPortalRole)].filter(Boolean);
  if (fallbacks.some((v) => v === 'label' || v.includes('record label'))) return 'label';
  if (fallbacks.some((v) => v === 'creative' || v === 'creative pro')) return 'creative';
  if (fallbacks.some((v) => v === 'promoter' || v.includes('promoter'))) return 'promoter';
  if (fallbacks.some((v) => v === 'band' || v === 'band / artist')) return 'band';

  return 'personal';
}

export function isPersonalProfileTarget(
  profile?: any,
  fallbackWorkspaceType?: string,
  fallbackPortalRole?: string
): boolean {
  return resolveProfileEntityCategory(profile, fallbackWorkspaceType, fallbackPortalRole) === 'personal';
}

/**
 * Resolves the authoritative UUID to use for `follows` queries/mutations for a profile card.
 * Personal profiles ALWAYS prioritize their personal `id` / `user_id` / `profile_id` and NEVER
 * accidentally swap to an affiliated `band_id` / `creative_id` / `promoter_id` / `label_id`.
 */
export function resolveFollowTargetUuid(
  profile?: any,
  fallbackWorkspaceType?: string,
  fallbackPortalRole?: string
): string | null {
  if (!profile) return null;
  if (typeof profile === 'string') return normalizeUuid(profile);

  const category = resolveProfileEntityCategory(profile, fallbackWorkspaceType, fallbackPortalRole);

  if (category === 'band') {
    const candidates = [profile.band_id, profile.bandId, profile.raw_id, profile.id];
    for (const c of candidates) {
      const uid = normalizeUuid(c);
      if (uid) return uid;
    }
    return null;
  }

  if (category === 'promoter') {
    const candidates = [
      profile.promoter_id,
      profile.registered_promoter_id,
      typeof profile.promoter_metadata === 'object' ? profile.promoter_metadata?.id : null,
      profile.raw_id,
      profile.id,
    ];
    for (const c of candidates) {
      const uid = normalizeUuid(c);
      if (uid) return uid;
    }
    return null;
  }

  if (category === 'creative') {
    const candidates = [
      profile.creative_id,
      profile.registered_creative_id,
      profile.raw_id,
      profile.id,
      profile.creator_id,
      profile.user_id,
    ];
    for (const c of candidates) {
      const uid = normalizeUuid(c);
      if (uid) return uid;
    }
    return null;
  }

  if (category === 'label') {
    const candidates = [profile.label_id, profile.raw_id, profile.id];
    for (const c of candidates) {
      const uid = normalizeUuid(c);
      if (uid) return uid;
    }
    return null;
  }

  // Personal profile: NEVER prioritize band_id / creative_id / promoter_id / label_id
  const personalCandidates = [
    profile.id,
    profile.raw_id,
    profile.user_id,
    profile.userId,
    profile.profile_id,
    profile.profileId,
  ];
  for (const c of personalCandidates) {
    const uid = normalizeUuid(c);
    if (uid) return uid;
  }
  return null;
}

/**
 * Safely merges a DB post row's JSONB `data` with a cached local feed post without ever
 * corrupting a string `author` (e.g., `"Robert Torres"`) by spreading it into an object.
 */
export function normalizeAuthorField(authorVal: unknown): Record<string, any> {
  if (!authorVal) return {};
  if (typeof authorVal === 'string') {
    const trimmed = authorVal.trim();
    return trimmed ? { name: trimmed } : {};
  }
  if (typeof authorVal === 'object' && !Array.isArray(authorVal)) {
    return { ...(authorVal as Record<string, any>) };
  }
  return {};
}

export function mergePostDataSafely(parsedData: Record<string, any>, cachedFp?: Record<string, any>): Record<string, any> {
  if (!cachedFp) {
    const authorObj = normalizeAuthorField(parsedData?.author);
    return Object.keys(authorObj).length > 0 ? { ...parsedData, author: authorObj } : parsedData;
  }
  const mergedAuthor = {
    ...normalizeAuthorField(cachedFp.author),
    ...normalizeAuthorField(parsedData.author),
  };
  return {
    ...cachedFp,
    ...parsedData,
    ...(Object.keys(mergedAuthor).length > 0 ? { author: mergedAuthor } : {}),
  };
}

export function resolvePostCategoryFromFields(item: any, postObj: any): ProfileEntityCategory | '' {
  const authorObj = normalizeAuthorField(postObj?.author ?? item?.author);
  const rawWorkspace = normalizeText(
    postObj?.workspace_type ||
    postObj?.workspaceType ||
    authorObj.workspace_type ||
    authorObj.workspaceType ||
    item?.workspace_type ||
    item?.workspaceType ||
    ''
  );

  const personaId = normalizeText(
    postObj?.persona_id || authorObj.personaId || item?.persona_id || ''
  );

  const rawRole = normalizeText(
    postObj?.authorRole ||
    authorObj.role ||
    postObj?.role ||
    item?.authorRole ||
    item?.role ||
    ''
  );

  if (rawWorkspace === 'label' || personaId.startsWith('label') || personaId.includes(':label')) return 'label';
  if (rawWorkspace === 'band' || personaId.startsWith('band') || personaId.includes(':band')) return 'band';
  if (rawWorkspace === 'creative' || personaId.startsWith('creative') || personaId.includes(':creative')) return 'creative';
  if (rawWorkspace === 'promoter' || personaId.startsWith('promoter') || personaId.includes(':promoter')) return 'promoter';
  if (
    rawWorkspace === 'industry_pro' ||
    rawWorkspace === 'industry pro' ||
    rawWorkspace === 'pro' ||
    rawWorkspace === 'fan' ||
    rawWorkspace === 'fan_only' ||
    rawWorkspace === 'fan only' ||
    rawWorkspace === 'personal' ||
    rawWorkspace === 'user' ||
    rawWorkspace === 'social' ||
    personaId === 'industry_pro' ||
    personaId === 'fan' ||
    personaId === 'personal'
  ) {
    return 'personal';
  }

  if (postObj?.isBandProfile || authorObj.isBand) return 'band';
  if (postObj?.isLabelProfile || authorObj.isLabel) return 'label';
  if (postObj?.isCreativeProfile || authorObj.isCreative) return 'creative';
  if (postObj?.isPromoterProfile || authorObj.isPromoter) return 'promoter';

  if (rawRole === 'record label' || rawRole === 'label') return 'label';
  if (rawRole === 'band / artist' || rawRole === 'band' || rawRole === 'artist') return 'band';
  if (rawRole === 'creative pro' || rawRole === 'creative') return 'creative';
  if (
    rawRole === 'promoter / venue' ||
    rawRole === 'venue promoter' ||
    rawRole === 'event promoter' ||
    rawRole === 'promoter'
  ) {
    return 'promoter';
  }
  if (
    rawRole === 'industry pro' ||
    rawRole === 'fan' ||
    rawRole === 'fan listener' ||
    rawRole === 'fan supporter' ||
    rawRole === 'member' ||
    rawRole === 'community member' ||
    rawRole === 'user'
  ) {
    return 'personal';
  }

  return '';
}

export interface TimelineTargetDescriptor {
  viewedCategory: ProfileEntityCategory;
  isEffYou: boolean;
  targetIds: string[];
  ownerIds: string[];
  strictEntityOnlyIds: string[];
  targetNames: string[];
  targetHandles: string[];
  targetEmail?: string;
  loggedInIds: string[];
  loggedInNames: string[];
  loggedInHandles: string[];
}

export function extractPostAuthorNamesAndHandles(item: any, postObj: any): {
  authorNames: string[];
  authorHandles: string[];
  authorIds: string[];
  authorEntityIds: string[];
  authorEmail: string;
} {
  const authorObj = normalizeAuthorField(postObj?.author ?? item?.author);
  const rawNames = [
    typeof postObj?.author === 'string' ? postObj.author : '',
    typeof item?.author === 'string' ? item.author : '',
    authorObj.name,
    authorObj.full_name,
    authorObj.legal_name,
    authorObj.realName,
    authorObj.display_name,
    postObj?.authorName,
    postObj?.authorFullName,
    postObj?.author_name,
    item?.authorName,
    item?.author_name,
  ];

  const nameSet = new Set<string>();
  rawNames.forEach((n) => {
    const norm = normalizeText(n).replace(/^@+/, '');
    if (!norm) return;
    nameSet.add(norm);
    const { primary, secondary } = stripParenSuffix(norm);
    if (primary) nameSet.add(primary);
    if (secondary) nameSet.add(secondary);
  });

  const rawHandles = [
    authorObj.console_handle,
    authorObj.handle,
    authorObj.username,
    postObj?.authorHandle,
    postObj?.author_handle,
    postObj?.handle,
    item?.author_handle,
    item?.authorHandle,
  ];
  const handleSet = new Set<string>();
  rawHandles.forEach((h) => {
    const norm = normalizeHandle(h);
    if (norm) handleSet.add(norm);
  });

  const idSet = new Set<string>();
  const addId = (val: unknown) => {
    if (!val) return;
    const raw = String(val).trim().toLowerCase();
    if (!raw || raw === 'current' || raw === 'anonymous' || raw === 'guest') return;
    idSet.add(raw);
    const uid = normalizeUuid(raw);
    if (uid) idSet.add(uid);
  };

  [
    item?.profile_id,
    item?.author_id,
    item?.authorId,
    item?.user_id,
    item?.userId,
    postObj?.profile_id,
    postObj?.author_id,
    postObj?.authorId,
    postObj?.user_id,
    postObj?.userId,
    postObj?.postedBy,
    authorObj.id,
    authorObj.user_id,
    authorObj.profile_id,
  ].forEach(addId);

  const entityIdSet = new Set<string>();
  const addEntityId = (val: unknown) => {
    if (!val) return;
    const raw = String(val).trim().toLowerCase();
    if (!raw) return;
    entityIdSet.add(raw);
    const uid = normalizeUuid(raw);
    if (uid) entityIdSet.add(uid);
  };
  [
    authorObj.entityId,
    authorObj.entitySlug,
    postObj?.entityId,
    postObj?.entitySlug,
    postObj?.label_id,
    postObj?.band_id,
    postObj?.bandId,
    postObj?.creative_id,
    postObj?.promoter_id,
    item?.band_id,
    item?.label_id,
    item?.creative_id,
    item?.promoter_id,
  ].forEach(addEntityId);

  const authorEmail = normalizeText(
    authorObj.email || postObj?.authorEmail || postObj?.author_email || item?.author_email || ''
  );

  return {
    authorNames: Array.from(nameSet),
    authorHandles: Array.from(handleSet),
    authorIds: Array.from(idSet),
    authorEntityIds: Array.from(entityIdSet),
    authorEmail,
  };
}

const GENERIC_NAMES = new Set([
  '',
  'user',
  'you',
  'nexus user',
  'member',
  'fan',
  'fan listener',
  'anonymous',
  'anonymous user',
  'artist',
  'band',
  'unknown user',
]);

/**
 * Determines whether a post belongs on the viewed profile card's timeline.
 *
 * Rules:
 * - Directed wall posts addressed to this profile/entity appear on its timeline.
 * - Entity profile cards (Band / Label / Creative / Promoter) enforce strict workspace isolation
 *   so personal posts do not pollute an entity card.
 * - Personal profile cards show ALL posts authored by the owner (matched by UUID, handle, full/display
 *   name, or email), and only exclude posts explicitly published as a SEPARATE entity workspace
 *   (e.g., Miguel posting as "Virulent Excision" or "Vortex Graphics").
 */
export function doesPostBelongOnProfileTimeline(
  item: any,
  postObj: any,
  descriptor: TimelineTargetDescriptor
): boolean {
  const {
    viewedCategory,
    isEffYou,
    targetIds,
    ownerIds,
    strictEntityOnlyIds,
    targetNames,
    targetHandles,
    targetEmail,
    loggedInIds,
    loggedInNames,
    loggedInHandles,
  } = descriptor;

  const currentIsEntityProfile = viewedCategory !== 'personal';

  const targetIdSet = new Set<string>();
  targetIds.forEach((id) => {
    const clean = String(id || '').trim().toLowerCase();
    if (!clean) return;
    targetIdSet.add(clean);
    const uid = normalizeUuid(clean);
    if (uid) targetIdSet.add(uid);
  });

  const ownerIdSet = new Set<string>();
  ownerIds.forEach((id) => {
    const clean = String(id || '').trim().toLowerCase();
    if (!clean) return;
    ownerIdSet.add(clean);
    const uid = normalizeUuid(clean);
    if (uid) ownerIdSet.add(uid);
  });

  const strictEntitySet = new Set<string>();
  strictEntityOnlyIds.forEach((id) => {
    const clean = String(id || '').trim().toLowerCase();
    if (!clean) return;
    strictEntitySet.add(clean);
    const uid = normalizeUuid(clean);
    if (uid) strictEntitySet.add(uid);
  });

  const meaningfulTargetNames = new Set(
    targetNames.map(normalizeText).filter((n) => n.length > 1 && !GENERIC_NAMES.has(n))
  );
  const meaningfulTargetHandles = new Set(
    targetHandles.map(normalizeHandle).filter((h) => h.length > 0 && !GENERIC_NAMES.has(h))
  );

  const { authorNames, authorHandles, authorIds, authorEntityIds, authorEmail } =
    extractPostAuthorNamesAndHandles(item, postObj);

  const postCategory = resolvePostCategoryFromFields(item, postObj);

  const isDirectedPost = Boolean(
    postObj?.is_timeline_post ||
    postObj?.target_profile_id ||
    postObj?.recipient ||
    item?.is_timeline_post
  );

  const directedTargetIdRaw = String(postObj?.target_profile_id || postObj?.recipient?.id || '').trim().toLowerCase();
  const directedTargetUuid = normalizeUuid(directedTargetIdRaw);
  const directedTargetName = normalizeText(postObj?.target_profile_name || postObj?.recipient?.name || '');
  const directedTargetHandle = normalizeHandle(postObj?.recipient?.handle || '');
  const directedTargetWorkspace = normalizeText(
    postObj?.target_workspace_type || postObj?.recipient?.workspace_type || ''
  );

  const matchesDirectedTarget = Boolean(
    isDirectedPost &&
      (currentIsEntityProfile
        ? (directedTargetIdRaw && strictEntitySet.has(directedTargetIdRaw)) ||
          (directedTargetUuid && strictEntitySet.has(directedTargetUuid)) ||
          (directedTargetName && meaningfulTargetNames.has(directedTargetName)) ||
          (directedTargetHandle && meaningfulTargetHandles.has(directedTargetHandle)) ||
          ((directedTargetIdRaw && ownerIdSet.has(directedTargetIdRaw)) &&
            directedTargetWorkspace === viewedCategory)
        : (directedTargetIdRaw && targetIdSet.has(directedTargetIdRaw)) ||
          (directedTargetUuid && targetIdSet.has(directedTargetUuid)) ||
          (postObj?.is_timeline_post &&
            item?.profile_id &&
            targetIdSet.has(normalizeUuid(item.profile_id) || String(item.profile_id).toLowerCase())) ||
          (directedTargetName && meaningfulTargetNames.has(directedTargetName)) ||
          (directedTargetHandle && meaningfulTargetHandles.has(directedTargetHandle)))
  );

  // 1. ENTITY TIMELINE ISOLATION (Label / Band / Creative / Promoter)
  if (currentIsEntityProfile) {
    if (matchesDirectedTarget) return true;
    if (isDirectedPost) return false;

    if (postCategory && postCategory !== viewedCategory) {
      return false;
    }

    const matchesEntityId =
      authorEntityIds.some((id) => strictEntitySet.has(id)) ||
      authorIds.some((id) => strictEntitySet.has(id));

    const matchesEntityName =
      authorNames.some((n) => meaningfulTargetNames.has(n)) ||
      authorHandles.some((h) => meaningfulTargetHandles.has(h)) ||
      authorNames.some((n) => meaningfulTargetHandles.has(n));

    if (!postCategory) {
      return matchesEntityId || matchesEntityName;
    }

    if (matchesEntityId || matchesEntityName) {
      return true;
    }

    // Reject if clearly tagged with a different entity ID or distinct author name
    if (authorEntityIds.some((id) => !ownerIdSet.has(id))) {
      return false;
    }
    const meaningfulAuthorNames = authorNames.filter((n) => n.length > 1 && !GENERIC_NAMES.has(n));
    if (meaningfulAuthorNames.length > 0) {
      return false;
    }
    return authorIds.some((id) => strictEntitySet.has(id) || ownerIdSet.has(id));
  }

  // 2. PERSONAL PROFILE TIMELINE
  if (matchesDirectedTarget) return true;
  if (isDirectedPost) return false;

  const matchesTargetById = authorIds.some((id) => targetIdSet.has(id));
  const matchesTargetByName = authorNames.some((n) => meaningfulTargetNames.has(n));
  const matchesTargetByHandle =
    authorHandles.some((h) => meaningfulTargetHandles.has(h)) ||
    authorNames.some((n) => meaningfulTargetHandles.has(n));
  const matchesTargetByEmail = Boolean(
    targetEmail && authorEmail && normalizeText(targetEmail) === authorEmail
  );

  const matchesPersonalTarget =
    matchesTargetById || matchesTargetByName || matchesTargetByHandle || matchesTargetByEmail;

  // Reject posts published as a SEPARATE entity workspace (e.g., Virulent Excision / Vortex Graphics)
  // while NEVER dropping a user's own personal posts authored under their own name/handle even if
  // their account carries a musician/artist role badge.
  if (postCategory && postCategory !== 'personal') {
    const meaningfulAuthorNames = authorNames.filter((n) => n.length > 1 && !GENERIC_NAMES.has(n));
    const authoredUnderPersonalName =
      meaningfulAuthorNames.some((n) => meaningfulTargetNames.has(n)) ||
      authorHandles.some((h) => meaningfulTargetHandles.has(h));
    const hasExplicitEntityWorkspace = Boolean(
      ['band', 'label', 'creative', 'promoter'].includes(
        normalizeText(
          postObj?.workspace_type ||
          postObj?.workspaceType ||
          normalizeAuthorField(postObj?.author).workspace_type ||
          item?.workspace_type ||
          ''
        )
      )
    );
    const hasDistinctEntityId = authorEntityIds.some((eid) => !targetIdSet.has(eid));

    // If explicitly posted from a separate entity workspace or under a different entity name/id, exclude
    if (hasExplicitEntityWorkspace || hasDistinctEntityId || !authoredUnderPersonalName) {
      return false;
    }
  }

  const loggedInIdSet = new Set<string>();
  loggedInIds.forEach((id) => {
    const clean = String(id || '').trim().toLowerCase();
    if (!clean || clean === 'current') return;
    loggedInIdSet.add(clean);
    const uid = normalizeUuid(clean);
    if (uid) loggedInIdSet.add(uid);
  });
  const meaningfulLoggedInNames = new Set(
    loggedInNames.map(normalizeText).filter((n) => n.length > 1 && !GENERIC_NAMES.has(n))
  );
  const meaningfulLoggedInHandles = new Set(
    loggedInHandles.map(normalizeHandle).filter((h) => h.length > 1 && !GENERIC_NAMES.has(h))
  );

  const isAuthoredByLoggedInUser = Boolean(
    authorIds.some((id) => loggedInIdSet.has(id)) ||
    authorHandles.some((h) => meaningfulLoggedInHandles.has(h)) ||
    authorNames.some((n) => meaningfulLoggedInNames.has(n) || meaningfulLoggedInHandles.has(n))
  );

  // Viewing someone else's personal profile
  if (!isEffYou) {
    // Only reject logged-in user's posts if they do NOT match the viewed target's identity
    if (isAuthoredByLoggedInUser && !matchesTargetById) {
      return false;
    }
    return matchesPersonalTarget;
  }

  // Viewing logged-in user's own personal profile
  return matchesPersonalTarget || isAuthoredByLoggedInUser;
}

export function sortPostsNewestFirst<T extends { created_at?: string; timestamp?: string }>(posts: T[]): T[] {
  return [...posts].sort((a, b) => {
    const timeA = new Date(a.created_at || a.timestamp || 0).getTime() || 0;
    const timeB = new Date(b.created_at || b.timestamp || 0).getTime() || 0;
    return timeB - timeA;
  });
}
