export interface PostAuthorHeaderInput {
  post: any;
  matchedAuthorProfile?: any;
  matchedAuthorBand?: any;
  userProfile?: any;
  activeBand?: any;
  isCurrentUser?: boolean;
  isOwnedBandPost?: boolean;
  isArtistOrBand?: boolean;
  isLabel?: boolean;
  isCreative?: boolean;
  isPromoter?: boolean;
  localSavedFullName?: string | null;
}

export interface PostAuthorHeaderDisplay {
  /** Primary white line: @handle / username / custom_slug, or display name fallback when no separate handle exists */
  primaryLine: string;
  /** Secondary uppercase line: real/display name in ALL CAPS, or null when no separate handle exists or it would duplicate primaryLine */
  secondaryLine: string | null;
  /** Resolved formatted @handle (with leading @) if one exists, otherwise null */
  resolvedHandle: string | null;
  /** Resolved raw display/real name (unformatted casing) if one exists, otherwise null */
  resolvedDisplayName: string | null;
}

const GENERIC_INVALID_HANDLES = new Set([
  'user',
  'new user',
  'newuser',
  'member',
  'scene member',
  'scenemember',
  'anonymous',
  'anonymous user',
  'anon',
  'unknown',
  'guest',
]);

const GENERIC_INVALID_NAMES = new Set([
  'user',
  'new user',
  'member',
  'scene member',
  'anonymous',
  'anonymous user',
  'anon',
  'unknown',
  'guest',
]);

function cleanString(val: unknown): string {
  return typeof val === 'string' ? val.trim() : '';
}

function normalizeIdentityKey(val: string): string {
  return val
    .replace(/^@+/, '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

function normalizeCompactKey(val: string): string {
  return val
    .replace(/^@+/, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

function isValidHandleCandidate(val: unknown): val is string {
  const s = cleanString(val);
  if (!s) return false;
  const bare = s.replace(/^@+/, '').trim();
  if (!bare) return false;
  if (GENERIC_INVALID_HANDLES.has(bare.toLowerCase())) return false;
  // Reject email addresses as handles
  if (bare.includes('@')) return false;
  // Reject URLs
  if (/^https?:\/\//i.test(bare)) return false;
  return true;
}

function isValidNameCandidate(val: unknown): val is string {
  const s = cleanString(val);
  if (!s) return false;
  if (s.startsWith('@')) return false;
  if (GENERIC_INVALID_NAMES.has(s.toLowerCase())) return false;
  if (s.includes('@') && !s.includes(' ')) return false;
  return true;
}

function pickFirstValid(candidates: unknown[], validator: (v: unknown) => v is string): string | null {
  for (const c of candidates) {
    if (validator(c)) return cleanString(c);
  }
  return null;
}

function formatAsHandle(raw: string): string {
  const bare = raw.replace(/^@+/, '').trim();
  return `@${bare}`;
}

/**
 * Resolves the two-line social feed post header identity:
 * - Primary white line: author's @handle / username / screen name (or band/label @custom_slug)
 * - Secondary uppercase line: author's real/display name in ALL CAPS (e.g. MIGUEL GOREGRINDER)
 * - Clean fallback: if no separate handle/username/slug exists (or it matches the display name),
 *   show the display name once on the primary line and return `secondaryLine: null` so it never duplicates.
 */
export function resolvePostAuthorHeaderDisplay({
  post,
  matchedAuthorProfile,
  matchedAuthorBand,
  userProfile,
  activeBand,
  isCurrentUser = false,
  isOwnedBandPost = false,
  isArtistOrBand = false,
  isLabel = false,
  isCreative = false,
  isPromoter = false,
  localSavedFullName = null,
}: PostAuthorHeaderInput): PostAuthorHeaderDisplay {
  const author = (post?.author && typeof post.author === 'object' ? post.author : {}) as Record<string, any>;
  const rawAuthorName = cleanString(post?.authorName || author.name);
  const parenMatch = rawAuthorName ? rawAuthorName.match(/^(.*?)\s*\((.*?)\)$/) : null;
  const parsedHandlePart = parenMatch ? cleanString(parenMatch[1]) : '';
  const parsedParenName = parenMatch ? cleanString(parenMatch[2]) : '';

  const currentProfileFullName = pickFirstValid(
    [
      userProfile?.full_name,
      userProfile?.legal_name,
      userProfile?.legal_full_name,
      localSavedFullName,
      userProfile?.display_name,
      userProfile?.name,
    ],
    isValidNameCandidate
  );

  // 1. Resolve display / real name
  let resolvedDisplayName: string | null = null;
  if (isArtistOrBand) {
    resolvedDisplayName = pickFirstValid(
      [
        matchedAuthorBand?.band_name,
        matchedAuthorBand?.name,
        isOwnedBandPost ? activeBand?.band_name : null,
        isOwnedBandPost ? activeBand?.name : null,
        author.band_name,
        parsedParenName,
        author.name,
        rawAuthorName,
        matchedAuthorProfile?.band_name,
      ],
      isValidNameCandidate
    );
  } else if (isLabel) {
    resolvedDisplayName = pickFirstValid(
      [
        author.label_name,
        author.company_name,
        matchedAuthorProfile?.label_metadata?.company_name,
        matchedAuthorProfile?.label_metadata?.label_name,
        isCurrentUser ? userProfile?.label_company_name : null,
        parsedParenName,
        author.name,
        rawAuthorName,
        matchedAuthorProfile?.full_name,
      ],
      isValidNameCandidate
    );
  } else if (isCreative || isPromoter) {
    resolvedDisplayName = pickFirstValid(
      [
        parsedParenName,
        author.full_name,
        author.legal_name,
        author.legalName,
        author.realName,
        post?.legalName,
        post?.realName,
        isCreative ? matchedAuthorProfile?.creative_name : null,
        author.name,
        rawAuthorName,
        matchedAuthorProfile?.full_name,
      ],
      isValidNameCandidate
    );
  } else {
    resolvedDisplayName = pickFirstValid(
      [
        parsedParenName,
        author.full_name,
        author.legal_name,
        author.legalName,
        author.realName,
        post?.legalName,
        post?.realName,
        matchedAuthorProfile?.full_name,
        matchedAuthorProfile?.legal_name,
        matchedAuthorProfile?.display_name,
        isCurrentUser ? currentProfileFullName : null,
        !rawAuthorName.startsWith('@') && !parenMatch ? rawAuthorName : null,
        !cleanString(author.name).startsWith('@') && !parenMatch ? author.name : null,
      ],
      isValidNameCandidate
    );
  }

  // 2. Resolve handle / username / screen name / custom_slug
  const bandMeta = matchedAuthorProfile?.band_metadata || (isCurrentUser ? userProfile?.band_metadata : null) || {};
  const labelMeta = matchedAuthorProfile?.label_metadata || (isCurrentUser ? userProfile?.label_metadata : null) || {};
  const creativeMeta = matchedAuthorProfile?.creative_metadata || (isCurrentUser ? userProfile?.creative_metadata : null) || {};

  let rawHandleCandidate: string | null = null;
  if (isArtistOrBand) {
    rawHandleCandidate = pickFirstValid(
      [
        matchedAuthorBand?.custom_slug,
        matchedAuthorBand?.slug,
        isOwnedBandPost ? activeBand?.custom_slug : null,
        isOwnedBandPost ? activeBand?.slug : null,
        author.custom_slug,
        post?.custom_slug,
        author.slug,
        bandMeta?.custom_slug,
        author.handle,
        post?.authorHandle,
        post?.handle,
        parsedHandlePart && !parsedHandlePart.includes(' ') ? parsedHandlePart : null,
      ],
      isValidHandleCandidate
    );
  } else if (isLabel) {
    rawHandleCandidate = pickFirstValid(
      [
        author.custom_slug,
        author.label_url_slug,
        post?.custom_slug,
        author.slug,
        matchedAuthorProfile?.label_url_slug,
        labelMeta?.custom_slug,
        labelMeta?.label_url_slug,
        labelMeta?.slug,
        isCurrentUser ? userProfile?.label_url_slug : null,
        author.handle,
        post?.authorHandle,
        post?.handle,
        parsedHandlePart && !parsedHandlePart.includes(' ') ? parsedHandlePart : null,
      ],
      isValidHandleCandidate
    );
  } else if (isCreative) {
    rawHandleCandidate = pickFirstValid(
      [
        author.creative_handle,
        author.console_handle,
        author.username,
        author.handle,
        post?.authorHandle,
        post?.username,
        post?.handle,
        creativeMeta?.creative_handle,
        matchedAuthorProfile?.creative_handle,
        matchedAuthorProfile?.console_handle,
        matchedAuthorProfile?.username,
        matchedAuthorProfile?.handle,
        isCurrentUser ? userProfile?.creative_handle : null,
        isCurrentUser ? userProfile?.console_handle : null,
        parsedHandlePart && !parsedHandlePart.includes(' ') ? parsedHandlePart : null,
      ],
      isValidHandleCandidate
    );
  } else {
    rawHandleCandidate = pickFirstValid(
      [
        author.console_handle,
        author.username,
        author.screen_name,
        author.handle,
        post?.authorHandle,
        post?.username,
        post?.handle,
        matchedAuthorProfile?.console_handle,
        matchedAuthorProfile?.username,
        matchedAuthorProfile?.screen_name,
        matchedAuthorProfile?.handle,
        isCurrentUser ? userProfile?.console_handle : null,
        isCurrentUser ? userProfile?.username : null,
        isCurrentUser ? userProfile?.screen_name : null,
        isCurrentUser ? userProfile?.handle : null,
        parsedHandlePart || null,
        rawAuthorName.startsWith('@') ? rawAuthorName : null,
      ],
      isValidHandleCandidate
    );
  }

  // If the candidate handle contains spaces and didn't explicitly start with '@' (e.g. a real name leaked into handle),
  // ignore it unless it's clearly distinct from displayName and has no spaces.
  if (rawHandleCandidate && !rawHandleCandidate.startsWith('@') && /\s/.test(rawHandleCandidate)) {
    const sameAsName =
      resolvedDisplayName &&
      normalizeIdentityKey(rawHandleCandidate) === normalizeIdentityKey(resolvedDisplayName);
    if (sameAsName || !parsedHandlePart) {
      rawHandleCandidate = null;
    }
  }

  // Check if the candidate handle is actually just repeating the display name (e.g. band_name stored without a separate slug)
  if (rawHandleCandidate && resolvedDisplayName) {
    const handleSameExact =
      !rawHandleCandidate.startsWith('@') &&
      normalizeIdentityKey(rawHandleCandidate) === normalizeIdentityKey(resolvedDisplayName);
    if (handleSameExact && !isArtistOrBand && !isLabel) {
      rawHandleCandidate = null;
    }
  }

  const formattedHandle = rawHandleCandidate ? formatAsHandle(rawHandleCandidate) : null;

  // 3. Final two-line layout with strict deduplication
  if (formattedHandle) {
    const isDuplicateOfHandle =
      !resolvedDisplayName ||
      normalizeIdentityKey(resolvedDisplayName) === normalizeIdentityKey(formattedHandle) ||
      (!isArtistOrBand &&
        !isLabel &&
        normalizeCompactKey(resolvedDisplayName) === normalizeCompactKey(formattedHandle) &&
        !resolvedDisplayName.includes(' '));

    return {
      primaryLine: formattedHandle,
      secondaryLine: isDuplicateOfHandle ? null : resolvedDisplayName.toUpperCase(),
      resolvedHandle: formattedHandle,
      resolvedDisplayName,
    };
  }

  // Clean fallback: no separate handle/username yet -> show display name ONCE on primary line, hide secondary line
  const fallbackPrimary = resolvedDisplayName || rawAuthorName || 'Member';
  return {
    primaryLine: fallbackPrimary,
    secondaryLine: null,
    resolvedHandle: null,
    resolvedDisplayName: resolvedDisplayName || (isValidNameCandidate(rawAuthorName) ? rawAuthorName : null),
  };
}
