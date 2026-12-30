import {
  type BandShowBillingRole,
  getBandBillingRoleInShow,
  getEffectiveShowStartDate,
  parseShowExtraNotes,
} from './showDisplayUtils';
import { getCleanHeadlinerForShow } from './festivalDisplayHelpers';

const CO_HEADLINER_SPLIT_REGEX =
  /\s*(?:&|\+|\/|\||•|;|,|\bw\/|\bwith\b|\bfeat\.?|\bft\.?)\s*/i;

const GENERIC_ACT_TOKENS = new Set([
  'tba',
  'tbd',
  'local support',
  'support',
  'various',
  'none',
  'n/a',
  'na',
  '-',
  'live show',
  'tour show',
  'live act',
  'headliner',
  'special guests',
  'and more',
  'more',
]);

/**
 * Strips diacritics/accents (e.g., Motörhead -> motorhead, Mgła -> mgla, Ø -> o, Æ -> ae),
 * normalizes quotes, and folds punctuation into single spaces while preserving word boundaries.
 */
export function normalizeBandNameLoose(name?: unknown): string {
  if (typeof name !== 'string') return '';
  return name
    .replace(/[øØ]/g, 'o')
    .replace(/[æÆ]/g, 'ae')
    .replace(/[œŒ]/g, 'oe')
    .replace(/[łŁ]/g, 'l')
    .replace(/[đĐ]/g, 'd')
    .replace(/[ß]/g, 'ss')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[’'`]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Compact alphanumeric key for punctuation-heavy names (e.g., "D.R.I." === "DRI").
 */
function normalizeBandNameCompact(name?: unknown): string {
  const loose = normalizeBandNameLoose(name);
  if (!loose) return '';
  // Collapse single-letter initialisms like "d r i" -> "dri" without fusing multi-word band names
  const tokens = loose.split(' ');
  if (tokens.length >= 2 && tokens.every((t) => t.length === 1)) {
    return tokens.join('');
  }
  return loose;
}

function stripDecoratorVariants(raw: string): string[] {
  const trimmed = raw.trim();
  if (!trimmed) return [];
  const results = new Set<string>([trimmed]);
  const beforeParen = trimmed.split(/\s*\(/)[0].trim();
  if (beforeParen.length >= 2) results.add(beforeParen);
  const beforeAt = trimmed.split(/\s+at\s+/i)[0].trim();
  if (beforeAt.length >= 2) results.add(beforeAt);
  const beforeDash = trimmed.split(/\s+[-–—]\s+/)[0].trim();
  if (beforeDash.length >= 2) results.add(beforeDash);
  return Array.from(results);
}

/**
 * Splits co-headliner / multi-act strings (e.g., "Extermination Dismemberment & Organectomy",
 * "Nile & Coroner", "Meshuggah (Milwaukee Metal Fest)", "Dying Fetus / Cradle of Filth")
 * while ALSO keeping the unsplit name so bands whose real name includes "&" still match.
 */
export function splitCoHeadlinerSegments(rawName?: unknown): string[] {
  if (typeof rawName !== 'string') return [];
  const trimmed = rawName.trim();
  if (!trimmed) return [];

  const segments = new Set<string>();
  for (const variant of stripDecoratorVariants(trimmed)) {
    segments.add(variant);
    const pieces = variant
      .split(CO_HEADLINER_SPLIT_REGEX)
      .map((s) => s.trim())
      .filter((s) => s.length >= 2);
    for (const piece of pieces) {
      for (const pieceVariant of stripDecoratorVariants(piece)) {
        if (pieceVariant.length >= 2) {
          segments.add(pieceVariant);
        }
      }
    }
  }

  return Array.from(segments).filter((seg) => !GENERIC_ACT_TOKENS.has(seg.toLowerCase()));
}

function extractRawSupportStrings(item: unknown): string[] {
  if (!item) return [];
  if (typeof item === 'string') {
    const trimmed = item.trim();
    if (!trimmed) return [];
    if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
      try {
        return extractRawSupportStrings(JSON.parse(trimmed));
      } catch {
        // fall through to plain string
      }
    }
    return [trimmed];
  }
  if (Array.isArray(item)) {
    return item.flatMap(extractRawSupportStrings);
  }
  if (typeof item === 'object') {
    const obj = item as Record<string, unknown>;
    const candidate = obj.band_name ?? obj.bandName ?? obj.name ?? obj.band ?? obj.title ?? obj.artist;
    if (typeof candidate === 'string' && candidate.trim()) {
      return [candidate.trim()];
    }
  }
  return [];
}

function buildTargetNameKeys(bandTarget: any): Set<string> {
  const keys = new Set<string>();
  const rawNames =
    typeof bandTarget === 'string'
      ? [bandTarget]
      : [
          bandTarget?.band_name,
          bandTarget?.bandName,
          bandTarget?.name,
          bandTarget?.entity_name,
          bandTarget?.corporate_name,
        ];

  for (const raw of rawNames) {
    if (typeof raw !== 'string' || !raw.trim()) continue;
    for (const variant of stripDecoratorVariants(raw)) {
      const loose = normalizeBandNameLoose(variant);
      if (loose.length >= 2) keys.add(loose);
      const compact = normalizeBandNameCompact(variant);
      if (compact.length >= 2) keys.add(compact);
    }
  }
  return keys;
}

function segmentMatchesTargetKeys(rawSegment: string, targetKeys: Set<string>): boolean {
  if (!rawSegment || targetKeys.size === 0) return false;
  for (const seg of splitCoHeadlinerSegments(rawSegment)) {
    const loose = normalizeBandNameLoose(seg);
    if (loose.length >= 2 && targetKeys.has(loose)) return true;
    const compact = normalizeBandNameCompact(seg);
    if (compact.length >= 2 && targetKeys.has(compact)) return true;
  }
  return false;
}

/**
 * Enhanced band-to-show billing role resolver built on top of `getBandBillingRoleInShow`.
 * Handles co-headliner bills ("Extermination Dismemberment & Organectomy", "Nile & Coroner"),
 * diacritics/umlauts, and punctuation/initialism differences without loose substring false positives.
 */
export function getBandBillingRoleInShowEnhanced(
  showOrGig: any,
  bandTarget: any
): BandShowBillingRole {
  if (!showOrGig || !bandTarget) return null;

  const baseRole = getBandBillingRoleInShow(showOrGig, bandTarget);
  if (baseRole !== null) return baseRole;

  const targetKeys = buildTargetNameKeys(bandTarget);
  if (targetKeys.size === 0) return null;

  const extra = parseShowExtraNotes(showOrGig);
  const cleanHeadliner = getCleanHeadlinerForShow(showOrGig);

  const headlinerCandidates = [
    showOrGig.headliner,
    cleanHeadliner,
    showOrGig.band_name,
    showOrGig.bandName,
    extra.headliner,
    extra.band_name,
    showOrGig.name,
    showOrGig.show_name,
  ].filter((v): v is string => typeof v === 'string' && v.trim().length > 0);

  for (const h of headlinerCandidates) {
    if (segmentMatchesTargetKeys(h, targetKeys)) {
      return 'headliner';
    }
  }

  const supportSources = [
    showOrGig.support_lineup,
    showOrGig.supportLineup,
    showOrGig.support_bands,
    showOrGig.supportBands,
    showOrGig.support_acts,
    showOrGig.supportActs,
    showOrGig.support,
    showOrGig.lineup,
    extra.support_lineup,
    extra.support_bands,
    extra.support_acts,
    extra.lineup,
  ];

  for (const src of supportSources) {
    if (!src) continue;
    for (const rawAct of extractRawSupportStrings(src)) {
      if (segmentMatchesTargetKeys(rawAct, targetKeys)) {
        return 'support';
      }
    }
  }

  return null;
}

export function doesShowFeatureBandEnhanced(showOrGig: any, bandTarget: any): boolean {
  return getBandBillingRoleInShowEnhanced(showOrGig, bandTarget) !== null;
}

/**
 * Counts distinct tour / festival runs across a band's upcoming shows using
 * tour_group_slug, tour_name, festival_name, tour_id, and additional_notes tour fields.
 */
export function countDistinctToursForShows(shows: any[]): number {
  if (!Array.isArray(shows) || shows.length === 0) return 0;
  const distinct = new Set<string>();
  for (const s of shows) {
    if (!s || typeof s !== 'object') continue;
    const extra = parseShowExtraNotes(s);
    const keyRaw =
      s.tour_group_slug ||
      extra.tour_group_slug ||
      s.tour_name ||
      extra.tour_name ||
      extra.tour_title ||
      s.festival_name ||
      extra.festival_name ||
      s.tour_id ||
      extra.tour_id ||
      s.tour ||
      '';
    const key = String(keyRaw).trim().toLowerCase();
    if (key) {
      distinct.add(key);
    }
  }
  return distinct.size;
}

/**
 * Builds a stable signature list check to decide if two show arrays have identical IDs, dates, and headliners.
 */
export function areShowListsEquivalent(prev: any[], next: any[]): boolean {
  if (prev.length !== next.length) return false;
  for (let i = 0; i < next.length; i++) {
    const a = prev[i];
    const b = next[i];
    if (a?.id !== b?.id) return false;
    if ((a?.headliner || '') !== (b?.headliner || '')) return false;
    if ((getEffectiveShowStartDate(a) || '') !== (getEffectiveShowStartDate(b) || '')) return false;
    if ((a?.flyer_url || a?.flyerUrl || '') !== (b?.flyer_url || b?.flyerUrl || '')) return false;
  }
  return true;
}
