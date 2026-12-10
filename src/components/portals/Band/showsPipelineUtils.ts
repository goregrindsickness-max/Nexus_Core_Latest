import { Offer, Show } from '../../../types';

export type DealPipelineStage = 'offers' | 'counter' | 'confirmed' | 'show_day' | 'settled';

export interface AdvanceCheckpointMissing {
  key: 'doors_time' | 'set_time' | 'shore_power' | 'tables_provided' | 'wifi_network' | 'itineraries';
  label: string;
  severity: 'critical' | 'warning';
}

export interface ShowRadarEntry {
  kind: 'show' | 'offer';
  id: string;
  date: string;
  daysUntil: number;
  title: string;
  location: string;
  statusLabel: string;
  missingCheckpoints: AdvanceCheckpointMissing[];
  show?: Show;
  offer?: Offer;
}

export function getNormalizedShowDate(item: { date?: string; show_date?: string }): string {
  const raw = item?.show_date || item?.date || '';
  return String(raw).trim().split('T')[0];
}

export function getLocalIsoDate(referenceDate: Date = new Date()): string {
  const year = referenceDate.getFullYear();
  const month = String(referenceDate.getMonth() + 1).padStart(2, '0');
  const day = String(referenceDate.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function diffDaysFromToday(dateIso: string, todayIso: string): number {
  if (!dateIso || !/^\d{4}-\d{2}-\d{2}$/.test(dateIso)) return 9999;
  const [y1, m1, d1] = todayIso.split('-').map(Number);
  const [y2, m2, d2] = dateIso.split('-').map(Number);
  const t1 = Date.UTC(y1, m1 - 1, d1);
  const t2 = Date.UTC(y2, m2 - 1, d2);
  return Math.round((t2 - t1) / 86_400_000);
}

export function isShowSettled(show: Show): boolean {
  const status = String(show?.status || '').trim();
  return status === 'Completed' || status === 'Closed' || Boolean(show?.is_settled);
}

export function getMissingAdvanceCheckpoints(
  show: Show,
  itineraryRowCount?: number
): AdvanceCheckpointMissing[] {
  const missing: AdvanceCheckpointMissing[] = [];

  if (!show.doors_time || !String(show.doors_time).trim()) {
    missing.push({ key: 'doors_time', label: 'Doors Time', severity: 'critical' });
  }
  if (!show.set_time || !String(show.set_time).trim()) {
    missing.push({ key: 'set_time', label: 'Set Time', severity: 'critical' });
  }
  if (itineraryRowCount === 0) {
    missing.push({ key: 'itineraries', label: 'Run of Show Itinerary', severity: 'critical' });
  }
  if (show.shore_power !== true) {
    missing.push({ key: 'shore_power', label: 'Shore Power', severity: 'warning' });
  }
  if (show.tables_provided !== true) {
    missing.push({ key: 'tables_provided', label: 'Merch Tables', severity: 'warning' });
  }
  if (!show.wifi_network || !String(show.wifi_network).trim()) {
    missing.push({ key: 'wifi_network', label: 'Venue Wi-Fi', severity: 'warning' });
  }

  return missing;
}

export function buildShowRadarItems(
  shows: Show[],
  offers: Offer[],
  itineraryCountsByShowId: Record<string, number> = {},
  todayIso: string = getLocalIsoDate()
): ShowRadarEntry[] {
  const items: ShowRadarEntry[] = [];

  for (const show of shows || []) {
    if (String(show.status || '') !== 'Active') continue;
    const dateStr = getNormalizedShowDate(show);
    const daysUntil = diffDaysFromToday(dateStr, todayIso);
    if (daysUntil < 0 || daysUntil > 10) continue;

    const itineraryCount =
      itineraryCountsByShowId[show.id] !== undefined ? itineraryCountsByShowId[show.id] : 0;

    items.push({
      kind: 'show',
      id: show.id,
      date: dateStr,
      daysUntil,
      title: show.venue_name || show.venue || show.name || 'Confirmed Show',
      location: [show.city, show.state_province].filter(Boolean).join(', ') || 'Location TBD',
      statusLabel: daysUntil === 0 ? 'SHOW DAY' : `T-${daysUntil}D`,
      missingCheckpoints: getMissingAdvanceCheckpoints(show, itineraryCount),
      show,
    });
  }

  for (const offer of offers || []) {
    if (offer.status !== 'pending' && offer.status !== 'renegotiating') continue;
    const dateStr = getNormalizedShowDate(offer);
    const daysUntil = diffDaysFromToday(dateStr, todayIso);
    items.push({
      kind: 'offer',
      id: offer.id,
      date: dateStr,
      daysUntil,
      title: offer.venue_name || 'Venue Offer',
      location: [offer.city, offer.state_province].filter(Boolean).join(', ') || 'Location TBD',
      statusLabel: offer.status === 'renegotiating' ? 'COUNTER' : 'OFFER',
      missingCheckpoints: [],
      offer,
    });
  }

  return items.sort((a, b) => {
    if (!a.date && !b.date) return 0;
    if (!a.date) return 1;
    if (!b.date) return -1;
    return a.date.localeCompare(b.date);
  });
}

export function getPipelineCounts(
  shows: Show[],
  offers: Offer[],
  todayIso: string = getLocalIsoDate()
): Record<DealPipelineStage, number> {
  const offersCount = (offers || []).filter((o) => o.status === 'pending').length;
  const counterCount = (offers || []).filter((o) => o.status === 'renegotiating').length;
  let confirmedCount = 0;
  let showDayCount = 0;
  let settledCount = 0;

  for (const show of shows || []) {
    if (isShowSettled(show)) {
      settledCount++;
      continue;
    }
    if (String(show.status || '') === 'Active') {
      const dateStr = getNormalizedShowDate(show);
      if (dateStr === todayIso) {
        showDayCount++;
      } else if (dateStr > todayIso) {
        confirmedCount++;
      }
    }
  }

  return {
    offers: offersCount,
    counter: counterCount,
    confirmed: confirmedCount,
    show_day: showDayCount,
    settled: settledCount,
  };
}

export function filterShowsByPipelineStage(
  stage: Extract<DealPipelineStage, 'confirmed' | 'show_day' | 'settled'>,
  shows: Show[],
  todayIso: string = getLocalIsoDate()
): Show[] {
  if (stage === 'settled') {
    return (shows || []).filter(isShowSettled);
  }
  if (stage === 'show_day') {
    return (shows || []).filter(
      (s) => !isShowSettled(s) && String(s.status || '') === 'Active' && getNormalizedShowDate(s) === todayIso
    );
  }
  return (shows || []).filter(
    (s) => !isShowSettled(s) && String(s.status || '') === 'Active' && getNormalizedShowDate(s) > todayIso
  );
}
