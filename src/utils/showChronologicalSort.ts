/**
 * Deterministic chronological sorting helpers for Community Shows preview tiles.
 * Normalizes mixed date formats (YYYY-MM-DD, MM/DD/YYYY, ISO timestamps, month-day strings,
 * Tonight/Tomorrow) without modifying protected `src/utils/showDisplayUtils.ts`.
 */

export interface ChronologicalSortOptions {
  /** Reference "now" date for deterministic testing of relative tokens (Tonight/Tomorrow). */
  now?: Date;
}

const MONTH_NAME_MAP: Record<string, number> = {
  jan: 0,
  january: 0,
  feb: 1,
  february: 1,
  mar: 2,
  march: 2,
  apr: 3,
  april: 3,
  may: 4,
  jun: 5,
  june: 5,
  jul: 6,
  july: 6,
  aug: 7,
  august: 7,
  sep: 8,
  sept: 8,
  september: 8,
  oct: 9,
  october: 9,
  nov: 10,
  november: 10,
  dec: 11,
  december: 11,
};

function makeLocalDateTs(year: number, monthIndex: number, day: number): number | null {
  if (
    !Number.isInteger(year) ||
    !Number.isInteger(monthIndex) ||
    !Number.isInteger(day) ||
    year < 1900 ||
    year > 2200 ||
    monthIndex < 0 ||
    monthIndex > 11 ||
    day < 1 ||
    day > 31
  ) {
    return null;
  }
  const d = new Date(year, monthIndex, day, 0, 0, 0, 0);
  if (
    d.getFullYear() !== year ||
    d.getMonth() !== monthIndex ||
    d.getDate() !== day
  ) {
    return null;
  }
  return d.getTime();
}

/**
 * Safely parses mixed date strings into a local-midnight millisecond timestamp.
 * Handles:
 * - ISO timestamps (`2027-05-14T19:30:00Z`, `2027-05-14T19:30:00-05:00`)
 * - ISO / slash Y-M-D (`2027-05-14`, `2027/5/14`)
 * - US M/D/Y or M-D-Y (`05/14/2027`, `5/4/2027`, `05-14-2027`)
 * - Month-name dates (`May 14, 2027`, `May 14`)
 * - Relative keywords (`Tonight`, `Tomorrow`)
 *
 * Returns `null` for missing, placeholder (`TBA`, `Upcoming`), or invalid calendar dates
 * (e.g., `2027-02-30`).
 */
export function parseShowDateTimestamp(
  raw: unknown,
  options?: ChronologicalSortOptions
): number | null {
  if (raw == null) return null;
  if (raw instanceof Date) {
    const t = raw.getTime();
    return Number.isFinite(t) ? t : null;
  }
  if (typeof raw === 'number') {
    return Number.isFinite(raw) && raw > 0 ? raw : null;
  }

  const str = String(raw).trim();
  if (!str) return null;

  const lower = str.toLowerCase();
  if (
    lower === 'tba' ||
    lower === 'tbd' ||
    lower === 'upcoming' ||
    lower === 'n/a' ||
    lower === 'null' ||
    lower === 'undefined'
  ) {
    return null;
  }

  const refNow = options?.now ? new Date(options.now.getTime()) : new Date();
  if (lower.includes('tonight') || lower === 'today') {
    return makeLocalDateTs(refNow.getFullYear(), refNow.getMonth(), refNow.getDate());
  }
  if (lower.includes('tomorrow')) {
    const tmr = new Date(refNow.getFullYear(), refNow.getMonth(), refNow.getDate() + 1);
    return makeLocalDateTs(tmr.getFullYear(), tmr.getMonth(), tmr.getDate());
  }

  // Full ISO datetime timestamp (preserve exact UTC instant when time/offset is present)
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(str)) {
    const parsed = Date.parse(str);
    if (Number.isFinite(parsed)) {
      return parsed;
    }
    return null;
  }

  // YYYY-MM-DD or YYYY/MM/DD (also matches leading date inside date ranges like "2027-05-14 - 2027-05-16")
  const ymdMatch = str.match(/^\s*(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?!\d)/);
  if (ymdMatch) {
    const year = parseInt(ymdMatch[1], 10);
    const month = parseInt(ymdMatch[2], 10) - 1;
    const day = parseInt(ymdMatch[3], 10);
    return makeLocalDateTs(year, month, day);
  }

  // MM/DD/YYYY or MM-DD-YYYY (strictly reject out-of-range month/day like 2027/02/30)
  const mdyMatch = str.match(/^\s*(\d{1,2})[-/](\d{1,2})[-/](\d{4})(?!\d)/);
  if (mdyMatch) {
    const month = parseInt(mdyMatch[1], 10) - 1;
    const day = parseInt(mdyMatch[2], 10);
    const year = parseInt(mdyMatch[3], 10);
    return makeLocalDateTs(year, month, day);
  }

  // Month name with explicit year (e.g. "May 14, 2027", "Fri, May 14 2027")
  const monthYearMatch = str.match(
    /\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?\s+(\d{1,2})(?:st|nd|rd|th)?(?:\s*[-–]\s*\d{1,2}(?:st|nd|rd|th)?)?[,\s]+(\d{4})\b/i
  );
  if (monthYearMatch) {
    const monthIdx = MONTH_NAME_MAP[monthYearMatch[1].toLowerCase()];
    const day = parseInt(monthYearMatch[2], 10);
    const year = parseInt(monthYearMatch[3], 10);
    if (monthIdx !== undefined) {
      return makeLocalDateTs(year, monthIdx, day);
    }
  }

  // Month name without year (e.g. "Jun 15") — infer reference year
  const monthOnlyMatch = str.match(
    /\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?\s+(\d{1,2})(?:st|nd|rd|th)?\b/i
  );
  if (monthOnlyMatch) {
    const monthIdx = MONTH_NAME_MAP[monthOnlyMatch[1].toLowerCase()];
    const day = parseInt(monthOnlyMatch[2], 10);
    if (monthIdx !== undefined) {
      return makeLocalDateTs(refNow.getFullYear(), monthIdx, day);
    }
  }

  return null;
}

/**
 * Extracts a safe normalized date timestamp from a show record across common date fields.
 * Prefers machine-readable `rawDate` / `show_date` before display-formatted `date`.
 */
export function getShowSortDateTimestamp(
  show: Record<string, any> | null | undefined,
  options?: ChronologicalSortOptions
): number | null {
  if (!show || typeof show !== 'object') return null;
  const candidates = [show.rawDate, show.show_date, show.date];
  for (const cand of candidates) {
    const ts = parseShowDateTimestamp(cand, options);
    if (ts !== null) return ts;
  }
  return null;
}

/**
 * Parses 12-hour or 24-hour clock times (including labels like "Doors 7:30 PM", "Set 9pm", "19:00:00")
 * into minutes since midnight (0–1439). Returns `null` when missing or unparseable.
 */
export function parseShowTimeMinutes(raw: unknown): number | null {
  if (raw == null) return null;
  const str = String(raw).trim();
  if (!str) return null;

  // Match 12h format with AM/PM first (e.g. "Doors 7:30 PM", "8pm", "12:15am")
  const match12 = str.match(/\b(\d{1,2})(?::(\d{2}))?(?::\d{2})?\s*(a\.?m\.?|p\.?m\.?)\b/i);
  if (match12) {
    let hour = parseInt(match12[1], 10);
    const minute = match12[2] ? parseInt(match12[2], 10) : 0;
    if (hour < 1 || hour > 12 || minute < 0 || minute > 59) return null;
    const isPm = match12[3].toLowerCase().startsWith('p');
    if (isPm && hour < 12) hour += 12;
    if (!isPm && hour === 12) hour = 0;
    return hour * 60 + minute;
  }

  // Match 24h format (e.g. "19:30", "19:30:00", "Doors 20:00")
  const match24 = str.match(/\b(\d{1,2}):(\d{2})(?::\d{2})?\b/);
  if (match24) {
    const hour = parseInt(match24[1], 10);
    const minute = parseInt(match24[2], 10);
    if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;
    return hour * 60 + minute;
  }

  return null;
}

/**
 * Resolves the best tie-breaking time in minutes from `show_time` -> `doors_time` -> `set_time` -> `time`.
 */
export function getShowSortTimeMinutes(show: Record<string, any> | null | undefined): number | null {
  if (!show || typeof show !== 'object') return null;
  const candidates = [show.show_time, show.doors_time, show.set_time, show.time];
  for (const cand of candidates) {
    const mins = parseShowTimeMinutes(cand);
    if (mins !== null) return mins;
  }
  return null;
}

/**
 * Extracts a comparable title string for final alphabetical tie-breaking.
 */
export function getShowSortTitle(show: Record<string, any> | null | undefined): string {
  if (!show || typeof show !== 'object') return '';
  return String(
    show.title ||
      show.headliner ||
      show.festival_name ||
      show.show_name ||
      show.name ||
      show.tour_name ||
      ''
  ).trim();
}

function getLocalDayKey(ts: number): number {
  const d = new Date(ts);
  return d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate();
}

/**
 * Deterministic comparator for Community Shows preview tiles:
 * 1. Ascending by calendar date (earliest upcoming date first)
 * 2. Missing / unparseable dates pushed cleanly to the end
 * 3. Tie-break by `show_time` / `doors_time` / `time` (ascending; missing times after timed shows)
 * 4. Tie-break by `title` (alphabetical, case-insensitive)
 */
export function compareShowsChronologically(
  a: Record<string, any>,
  b: Record<string, any>,
  options?: ChronologicalSortOptions
): number {
  const tsA = getShowSortDateTimestamp(a, options);
  const tsB = getShowSortDateTimestamp(b, options);

  if (tsA === null && tsB === null) {
    // Both missing/unparseable dates: tie-break by time then title
  } else if (tsA === null) {
    return 1;
  } else if (tsB === null) {
    return -1;
  } else {
    const dayA = getLocalDayKey(tsA);
    const dayB = getLocalDayKey(tsB);
    if (dayA !== dayB) {
      return dayA - dayB;
    }
  }

  const timeA = getShowSortTimeMinutes(a);
  const timeB = getShowSortTimeMinutes(b);
  if (timeA !== null && timeB !== null && timeA !== timeB) {
    return timeA - timeB;
  }
  if (timeA === null && timeB !== null) return 1;
  if (timeA !== null && timeB === null) return -1;

  // If both share the same calendar day and parsed time (or neither has a clock time),
  // fall back to exact timestamp if ISO times differ, then alphabetical title.
  if (tsA !== null && tsB !== null && tsA !== tsB) {
    return tsA - tsB;
  }

  const titleA = getShowSortTitle(a);
  const titleB = getShowSortTitle(b);
  return titleA.localeCompare(titleB, undefined, { sensitivity: 'base' });
}

/**
 * Returns a new array of shows sorted deterministically in chronological order
 * without mutating the input array.
 */
export function sortShowsChronologically<T extends Record<string, any>>(
  shows: readonly T[],
  options?: ChronologicalSortOptions
): T[] {
  return [...shows].sort((a, b) => compareShowsChronologically(a, b, options));
}
