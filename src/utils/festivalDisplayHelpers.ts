import {
  formatSupportActsPreview,
  getSupportActsList,
  isMultiDayShow,
  parseShowExtraNotes,
} from './showDisplayUtils';
import { sanitizeHeadlinerFormatting } from './canonicalTourStopUtils';

const GENERIC_SHOW_LABELS = new Set([
  'tour show',
  'live show',
  'show',
  'gig',
  'live act',
  'underground show',
  'headliner',
  'live event',
  'untitled show',
]);

const NON_FESTIVAL_PARENTHETICALS = new Set([
  'tour',
  'tour stop',
  'rescheduled',
  'sold out',
  'canceled',
  'cancelled',
  'all ages',
  '18+',
  '21+',
  'free',
  'diy',
  'matinee',
  'late show',
  'early show',
]);

function cleanString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

export function isGenericShowLabel(value?: unknown): boolean {
  const cleaned = cleanString(value).toLowerCase();
  if (!cleaned) return true;
  return GENERIC_SHOW_LABELS.has(cleaned);
}

function hasMultiDayIndicators(show: any): boolean {
  if (!show || typeof show !== 'object') return false;
  if (isMultiDayShow(show)) return true;
  if (show.isMultiDayFest === true) return true;
  const directFormat = cleanString(show.format).toLowerCase();
  if (directFormat === 'multi_day' || directFormat === 'multiday' || directFormat === 'festival') {
    return true;
  }
  const extra = parseShowExtraNotes(show);
  const extraFormat = cleanString(extra.format).toLowerCase();
  return extraFormat === 'multi_day' || extraFormat === 'multiday' || extraFormat === 'festival';
}

function extractParentheticalFestivalFallback(show: any): string {
  if (!show || typeof show !== 'object') return '';
  const venueLower = cleanString(show.venue_name || show.venue).toLowerCase();
  const cityLower = cleanString(show.city).toLowerCase();
  const candidates = [show.show_name, show.name, show.headliner];

  for (const raw of candidates) {
    const text = cleanString(raw);
    if (!text) continue;
    const match = text.match(/^.+?\s*\(([^()]{3,})\)\s*$/);
    if (!match) continue;
    const inside = match[1].trim();
    const insideLower = inside.toLowerCase();
    if (!inside || isGenericShowLabel(inside) || NON_FESTIVAL_PARENTHETICALS.has(insideLower)) {
      continue;
    }
    if (venueLower && (insideLower === venueLower || venueLower.includes(insideLower))) {
      continue;
    }
    if (cityLower && insideLower === cityLower) {
      continue;
    }
    return inside;
  }

  return '';
}

/**
 * Resolves the festival / package name associated with a show from direct fields,
 * parsed `additional_notes`, or (for legacy multi-day records) trailing parentheticals
 * such as `"Dimmu Borgir & Edguy (Hellsinki Metal Festival 2027)"`.
 */
export function getEffectiveFestivalName(show: any): string {
  if (!show || typeof show !== 'object') return '';
  const extra = parseShowExtraNotes(show);

  const explicitCandidates = [
    show.festival_name,
    show.festivalName,
    show.package_name,
    show.packageName,
    extra.festival_name,
    extra.festivalName,
    extra.package_name,
    extra.packageName,
    show.tour_name,
    show.tourName,
    extra.tour_name,
    extra.tour_title,
    extra.tourTitle,
  ];

  for (const candidate of explicitCandidates) {
    const cleaned = cleanString(candidate);
    if (cleaned && !isGenericShowLabel(cleaned)) {
      return cleaned;
    }
  }

  if (hasMultiDayIndicators(show)) {
    return extractParentheticalFestivalFallback(show);
  }

  return '';
}

/**
 * Returns true when a show is a multi-day festival with a distinct festival/package name.
 * Single-night tour stops intentionally return false so they keep prioritizing the headliner.
 */
export function isMultiDayFestivalShow(show: any): boolean {
  if (!show || typeof show !== 'object') return false;
  if (!hasMultiDayIndicators(show)) return false;
  return Boolean(getEffectiveFestivalName(show));
}

/**
 * Extracts the primary headliner name cleanly, stripping any legacy trailing
 * ` (Festival Name)` suffix so headliners and festival names don't duplicate each other.
 */
export function getCleanHeadlinerForShow(show: any): string {
  if (!show || typeof show !== 'object') return '';
  const extra = parseShowExtraNotes(show);
  const festivalName = getEffectiveFestivalName(show);

  const candidates = [
    show.headliner,
    extra.headliner,
    show.band_name,
    extra.band_name,
    show.artist_name,
    show.artist,
    show.name,
    show.show_name,
  ];

  const venueHint = cleanString(show.venue_name || show.venue || extra.venue_name || extra.venue);

  for (const candidate of candidates) {
    let cleaned = sanitizeHeadlinerFormatting(candidate, venueHint);
    if (!cleaned || isGenericShowLabel(cleaned)) continue;

    if (festivalName) {
      const escapedFest = festivalName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const suffixPattern = new RegExp(`\\s*\\(${escapedFest}\\)\\s*$`, 'i');
      cleaned = cleaned.replace(suffixPattern, '').trim();
    }

    if (cleaned && !isGenericShowLabel(cleaned)) {
      return cleaned;
    }
  }

  return '';
}

/**
 * Primary display title for community show preview cards, directory listings,
 * and companion modals: prioritizes the festival name for multi-day festivals,
 * otherwise displays the headliner/event title.
 */
export function getCommunityShowDisplayTitle(show: any, fallback = 'Live Show'): string {
  if (!show || typeof show !== 'object') return fallback;

  if (isMultiDayFestivalShow(show)) {
    return getEffectiveFestivalName(show);
  }

  const headliner = getCleanHeadlinerForShow(show);
  if (headliner) return headliner;

  const fest = getEffectiveFestivalName(show);
  if (fest) return fest;

  const titleFallback = cleanString(show.title || show.show_name || show.name);
  return titleFallback && !isGenericShowLabel(titleFallback) ? titleFallback : fallback;
}

/**
 * Compact lineup subtitle for preview cards.
 * - For multi-day festivals where the festival name is promoted to the headline,
 *   leads with the headliner(s) followed by support acts (e.g. `ft. Dimmu Borgir & Edguy, Biohazard +18`).
 * - For single-night shows, preserves the standard `w/ ...` support preview.
 */
export function getCommunityShowPreviewLineup(show: any, maxActs = 2): string {
  if (!show || typeof show !== 'object') return '';

  if (!isMultiDayFestivalShow(show)) {
    return formatSupportActsPreview(show, maxActs);
  }

  const festivalName = getEffectiveFestivalName(show);
  const festivalLower = festivalName.toLowerCase();
  const cleanHeadliner = getCleanHeadlinerForShow(show);
  const supportActs = getSupportActsList(show);

  const combined: string[] = [];
  const seen = new Set<string>();

  const pushAct = (act: string) => {
    const trimmed = act.trim();
    if (!trimmed) return;
    const key = trimmed.toLowerCase();
    if (key === festivalLower || seen.has(key)) return;
    seen.add(key);
    combined.push(trimmed);
  };

  if (cleanHeadliner) {
    pushAct(cleanHeadliner);
  }
  for (const act of supportActs) {
    pushAct(act);
  }

  if (combined.length === 0) return '';

  const shown = combined.slice(0, maxActs);
  const remaining = combined.length - shown.length;
  return `ft. ${shown.join(', ')}${remaining > 0 ? ` +${remaining}` : ''}`;
}
