/**
 * Locale-aware Time Formatting Utilities (supports 12-Hour AM/PM and 24-Hour clock preferences)
 */
import { formatClockTime, type TimeFormat } from '../utils/localePreferences';

/**
 * Formats any time string ("15:00", "7:30 PM", "09:00", ISO timestamps) according
 * to the user's configured timeFormat preference ('12h' vs '24h').
 */
export function formatTimeTo12Hour(timeStr?: string | null, timeFormatOverride?: TimeFormat): string {
  if (!timeStr || !timeStr.trim()) return '--:--';
  const clean = timeStr.trim();

  // If string contains ISO timestamp like "2027-02-11T19:30:00"
  const isoMatch = clean.match(/T(\d{2}):(\d{2})/);
  if (isoMatch) {
    return formatClockTime(`${isoMatch[1]}:${isoMatch[2]}`, timeFormatOverride);
  }

  return formatClockTime(clean, timeFormatOverride);
}

export const formatTimeForLocale = formatTimeTo12Hour;

/**
 * Formats a time range (e.g. "15:00", "19:00" -> "3:00 PM - 7:00 PM" or "15:00 - 19:00")
 */
export function formatTimeRange(
  start?: string | null,
  end?: string | null,
  timeFormatOverride?: TimeFormat
): string {
  if (!start && !end) return '--:--';
  if (start && !end) return formatTimeTo12Hour(start, timeFormatOverride);
  if (!start && end) return formatTimeTo12Hour(end, timeFormatOverride);
  return `${formatTimeTo12Hour(start, timeFormatOverride)} - ${formatTimeTo12Hour(end, timeFormatOverride)}`;
}
