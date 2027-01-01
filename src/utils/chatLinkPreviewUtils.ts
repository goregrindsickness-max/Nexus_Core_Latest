import { sanitizeSafeExternalUrl } from './groupMessagingUtils';

export type MessageTextSegment =
  | { type: 'text'; value: string }
  | { type: 'link'; label: string; href: string };

export type NexusLinkEntityKind = 'show' | 'band' | 'label' | 'merch';

export interface NexusSmartLinkPreview {
  kind: NexusLinkEntityKind;
  badge: string;
  title: string;
  subtitle: string;
  href: string;
  entityId?: string;
  slug?: string;
}

export interface NexusLinkPreviewCacheHints {
  appOrigin?: string | null;
  shows?: Array<{
    id?: string;
    title?: string;
    name?: string;
    venue?: string;
    venue_name?: string;
    city?: string;
    date?: string;
    show_date?: string;
  }>;
  profiles?: Array<{
    id?: string;
    name?: string;
    handle?: string;
    slug?: string;
    roleBadge?: string;
  }>;
}

const RAW_HTTP_URL_PATTERN = /https?:\/\/[^\s<>"'`]+/gi;
const TRAILING_PUNCTUATION_CHARS = new Set(['.', ',', '!', '?', ';', ':', ']', '}', '"', "'"]);

function stripTrailingProsePunctuation(rawCandidate: string): { url: string; trailing: string } {
  let url = rawCandidate;
  let trailing = '';

  while (url.length > 0) {
    const lastChar = url[url.length - 1];
    if (TRAILING_PUNCTUATION_CHARS.has(lastChar)) {
      url = url.slice(0, -1);
      trailing = lastChar + trailing;
      continue;
    }
    if (lastChar === ')') {
      const openCount = (url.match(/\(/g) || []).length;
      const closeCount = (url.match(/\)/g) || []).length;
      if (closeCount > openCount) {
        url = url.slice(0, -1);
        trailing = lastChar + trailing;
        continue;
      }
    }
    break;
  }

  return { url, trailing };
}

/**
 * Splits plain message text into safe text and sanitized http(s) link segments.
 * Never returns HTML; callers render segments directly with React text/anchor bindings.
 */
export function tokenizeMessageTextWithLinks(text: string): MessageTextSegment[] {
  if (!text || typeof text !== 'string') return [];

  const segments: MessageTextSegment[] = [];
  const pushText = (val: string) => {
    if (!val) return;
    const prev = segments[segments.length - 1];
    if (prev && prev.type === 'text') {
      prev.value += val;
    } else {
      segments.push({ type: 'text', value: val });
    }
  };

  let lastIndex = 0;
  RAW_HTTP_URL_PATTERN.lastIndex = 0;

  let match: RegExpExecArray | null;
  while ((match = RAW_HTTP_URL_PATTERN.exec(text)) !== null) {
    const matchStart = match.index;
    const rawMatched = match[0];

    if (matchStart > lastIndex) {
      pushText(text.slice(lastIndex, matchStart));
    }

    const { url, trailing } = stripTrailingProsePunctuation(rawMatched);
    const safeHref = sanitizeSafeExternalUrl(url);

    if (safeHref) {
      segments.push({
        type: 'link',
        label: url,
        href: safeHref,
      });
    } else {
      pushText(url);
    }

    if (trailing) {
      pushText(trailing);
    }

    lastIndex = matchStart + rawMatched.length;
  }

  if (lastIndex < text.length) {
    pushText(text.slice(lastIndex));
  }

  return segments;
}

function humanizeSlug(raw: string): string {
  const decoded = (() => {
    try {
      return decodeURIComponent(raw);
    } catch {
      return raw;
    }
  })();

  const cleaned = decoded
    .replace(/^@/, '')
    .replace(/[-_+]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) return '';
  return cleaned
    .split(' ')
    .map((word) => (word.length > 0 ? word[0].toUpperCase() + word.slice(1) : word))
    .join(' ');
}

function isLikelyUuid(val: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val.trim());
}

function isNexusCoreHost(hostname: string, appOrigin?: string | null): boolean {
  const host = hostname.toLowerCase();
  if (
    host === 'nexus-core.app' ||
    host.endsWith('.nexus-core.app') ||
    host === 'nexuscore.app' ||
    host.endsWith('.nexuscore.app') ||
    host === 'localhost' ||
    host === '127.0.0.1'
  ) {
    return true;
  }

  const effectiveOrigin =
    appOrigin || (typeof window !== 'undefined' ? window.location.origin : null);
  if (effectiveOrigin) {
    try {
      const originHost = new URL(effectiveOrigin).hostname.toLowerCase();
      if (originHost && host === originHost) return true;
    } catch {
      // ignore invalid origin
    }
  }

  return false;
}

function lookupCachedShow(
  entityId: string | undefined,
  shows?: NexusLinkPreviewCacheHints['shows']
): { title?: string; subtitle?: string } | null {
  if (!entityId || !Array.isArray(shows) || shows.length === 0) return null;
  const target = entityId.trim().toLowerCase();
  const match = shows.find((s) => String(s?.id || '').trim().toLowerCase() === target);
  if (!match) return null;
  const title = (match.title || match.name || '').trim();
  const venue = (match.venue || match.venue_name || '').trim();
  const city = (match.city || '').trim();
  const date = (match.date || match.show_date || '').trim();
  const subtitle = [venue, city, date].filter(Boolean).join(' · ');
  return {
    title: title || undefined,
    subtitle: subtitle || undefined,
  };
}

function lookupCachedProfile(
  slugOrId: string | undefined,
  profiles?: NexusLinkPreviewCacheHints['profiles']
): { name?: string; roleBadge?: string; id?: string } | null {
  if (!slugOrId || !Array.isArray(profiles) || profiles.length === 0) return null;
  const needle = slugOrId.trim().toLowerCase().replace(/^@/, '');
  const match = profiles.find((p) => {
    const pid = String(p?.id || '').trim().toLowerCase();
    const handle = String(p?.handle || '').trim().toLowerCase().replace(/^@/, '');
    const slug = String(p?.slug || '').trim().toLowerCase().replace(/^@/, '');
    const nameSlug = String(p?.name || '')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-');
    return pid === needle || handle === needle || slug === needle || nameSlug === needle;
  });
  if (!match) return null;
  return { name: match.name, roleBadge: match.roleBadge, id: match.id };
}

/**
 * Classifies a single sanitized URL as an internal Nexus Core entity preview
 * (show/event, band, label, or merch drop) strictly client-side with zero network calls.
 */
export function parseNexusSmartLinkPreview(
  rawUrl: string,
  hints?: NexusLinkPreviewCacheHints
): NexusSmartLinkPreview | null {
  const safeHref = sanitizeSafeExternalUrl(rawUrl);
  if (!safeHref) return null;

  let parsed: URL;
  try {
    parsed = new URL(safeHref);
  } catch {
    return null;
  }

  if (!isNexusCoreHost(parsed.hostname, hints?.appOrigin)) {
    return null;
  }

  const pathParts = parsed.pathname
    .split('/')
    .map((p) => p.trim())
    .filter(Boolean);
  const firstSeg = (pathParts[0] || '').toLowerCase();
  const secondSeg = pathParts[1] || '';
  const params = parsed.searchParams;

  // 1. Merch Drop / Storefront / Pay Merch links
  const checkoutMode = (params.get('checkout_mode') || '').toLowerCase();
  const merchQueryId = params.get('merch') || params.get('drop') || params.get('store');
  if (
    checkoutMode === 'merch' ||
    firstSeg === 'merch' ||
    firstSeg === 'drop' ||
    firstSeg === 'drops' ||
    firstSeg === 'store' ||
    firstSeg === 'storefront' ||
    Boolean(merchQueryId)
  ) {
    const itemName = (params.get('item_name') || '').trim();
    const bandName = (params.get('band_name') || '').trim();
    const rawSlug = secondSeg || merchQueryId || params.get('id') || '';
    const title =
      itemName ||
      (rawSlug && !isLikelyUuid(rawSlug) ? humanizeSlug(rawSlug) : '') ||
      (bandName ? `${bandName} Merch` : 'Nexus Merch Drop');
    const subtitle = bandName
      ? `${bandName} · Nexus Storefront`
      : 'Nexus Core Merch & Drops';
    return {
      kind: 'merch',
      badge: 'Merch Drop',
      title,
      subtitle,
      href: safeHref,
      entityId: rawSlug || undefined,
      slug: rawSlug || undefined,
    };
  }

  // 2. Show / Event / Ticket Pay links
  const showIdParam = params.get('show_id') || params.get('show') || params.get('event');
  if (
    firstSeg === 'show' ||
    firstSeg === 'shows' ||
    firstSeg === 'event' ||
    firstSeg === 'events' ||
    (firstSeg === 'pay' && Boolean(showIdParam)) ||
    Boolean(showIdParam)
  ) {
    const showId = (firstSeg === 'pay' ? showIdParam : secondSeg || showIdParam) || '';
    const cached = lookupCachedShow(showId, hints?.shows);
    const title =
      cached?.title ||
      (showId && !isLikelyUuid(showId) ? humanizeSlug(showId) : 'Nexus Live Show');
    const subtitle =
      cached?.subtitle ||
      (firstSeg === 'pay' ? 'Tickets & Door Pass · Nexus Core' : 'Show Flyer & Lineup · Nexus Core');
    return {
      kind: 'show',
      badge: 'Show / Event',
      title,
      subtitle,
      href: safeHref,
      entityId: showId || undefined,
      slug: showId || undefined,
    };
  }

  // 3. Label links
  const labelParam = params.get('label');
  if (firstSeg === 'label' || firstSeg === 'labels' || Boolean(labelParam)) {
    const rawSlug = secondSeg || labelParam || '';
    const cached = lookupCachedProfile(rawSlug, hints?.profiles);
    const title =
      cached?.name ||
      (rawSlug && !isLikelyUuid(rawSlug) ? humanizeSlug(rawSlug) : 'Nexus Record Label');
    return {
      kind: 'label',
      badge: 'Label',
      title,
      subtitle: 'Label Roster & Releases · Nexus Core',
      href: safeHref,
      entityId: cached?.id || rawSlug || undefined,
      slug: rawSlug || undefined,
    };
  }

  // 4. Band links (including /band/:slug, /bands/:slug, ?band=, or ?profile= matching a cached band)
  const bandParam = params.get('band');
  const profileParam = params.get('profile');
  if (firstSeg === 'band' || firstSeg === 'bands' || Boolean(bandParam)) {
    const rawSlug = secondSeg || bandParam || '';
    const cached = lookupCachedProfile(rawSlug, hints?.profiles);
    const title =
      cached?.name ||
      (rawSlug && !isLikelyUuid(rawSlug) ? humanizeSlug(rawSlug) : 'Nexus Band Profile');
    return {
      kind: 'band',
      badge: 'Band',
      title,
      subtitle: 'Band Profile & Discography · Nexus Core',
      href: safeHref,
      entityId: cached?.id || rawSlug || undefined,
      slug: rawSlug || undefined,
    };
  }

  if (profileParam) {
    const cached = lookupCachedProfile(profileParam, hints?.profiles);
    const badgeUpper = String(cached?.roleBadge || '').toUpperCase();
    const isLabel = badgeUpper.includes('LABEL');
    const title = cached?.name || humanizeSlug(profileParam) || 'Nexus Profile';
    return {
      kind: isLabel ? 'label' : 'band',
      badge: isLabel ? 'Label' : badgeUpper.includes('BAND') ? 'Band' : 'Nexus Profile',
      title,
      subtitle: isLabel ? 'Label Profile · Nexus Core' : 'Artist & Scene Profile · Nexus Core',
      href: safeHref,
      entityId: cached?.id || profileParam,
      slug: profileParam,
    };
  }

  return null;
}

/**
 * Extracts up to `maxPreviews` unique Nexus Core smart link previews from a message body.
 */
export function extractNexusSmartPreviewsFromText(
  text: string,
  hints?: NexusLinkPreviewCacheHints,
  maxPreviews: number = 2
): NexusSmartLinkPreview[] {
  const segments = tokenizeMessageTextWithLinks(text);
  const seen = new Set<string>();
  const previews: NexusSmartLinkPreview[] = [];

  for (const seg of segments) {
    if (seg.type !== 'link') continue;
    if (seen.has(seg.href)) continue;
    seen.add(seg.href);

    const preview = parseNexusSmartLinkPreview(seg.href, hints);
    if (preview) {
      previews.push(preview);
      if (previews.length >= maxPreviews) break;
    }
  }

  return previews;
}

/**
 * Reads real audio duration (in whole seconds) from a local audio File using
 * an off-DOM HTMLAudioElement metadata load. Falls back to `null` if unreadable.
 */
export function readAudioFileDurationSec(
  file: File,
  timeoutMs: number = 3500
): Promise<number | null> {
  if (typeof window === 'undefined' || typeof document === 'undefined' || typeof URL === 'undefined') {
    return Promise.resolve(null);
  }
  if (!file || typeof URL.createObjectURL !== 'function') {
    return Promise.resolve(null);
  }

  return new Promise((resolve) => {
    let settled = false;
    const objectUrl = URL.createObjectURL(file);
    const audio = document.createElement('audio');
    audio.preload = 'metadata';

    const finish = (value: number | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      audio.removeEventListener('loadedmetadata', onLoadedMetadata);
      audio.removeEventListener('error', onError);
      try {
        audio.removeAttribute('src');
        audio.load();
      } catch {
        // ignore cleanup error
      }
      try {
        URL.revokeObjectURL(objectUrl);
      } catch {
        // ignore revoke error
      }
      resolve(value);
    };

    const onLoadedMetadata = () => {
      const dur = audio.duration;
      if (typeof dur === 'number' && Number.isFinite(dur) && dur > 0) {
        finish(Math.max(1, Math.round(dur)));
      } else {
        finish(null);
      }
    };

    const onError = () => finish(null);

    const timer = setTimeout(() => finish(null), timeoutMs);

    audio.addEventListener('loadedmetadata', onLoadedMetadata);
    audio.addEventListener('error', onError);
    audio.src = objectUrl;
  });
}
