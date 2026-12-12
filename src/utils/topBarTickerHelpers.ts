import { InventoryItem, Offer, Sale, Show } from '../types';
import { formatCurrency } from './localePreferences';
import { detectBorderCrossings } from './borderCrossingHelpers';
import { getMissingAdvanceCheckpoints } from '../components/portals/Band/showsPipelineUtils';

export type TopBarTickerTone = 'urgent' | 'warning' | 'live' | 'info';

export type TopBarTickerAction =
  | 'open_events'
  | 'open_sales'
  | 'open_merch'
  | 'open_finance'
  | 'open_settings'
  | 'open_notifications'
  | 'sync_queue';

export interface TopBarTickerItem {
  id: string;
  tag: string;
  text: string;
  tone: TopBarTickerTone;
  action: TopBarTickerAction;
}

export interface BuildTopBarTickerParams {
  bandName?: string;
  isOnline?: boolean;
  pendingSyncCount?: number;
  shows?: Show[];
  currentOrNextShow?: Show | null;
  countdownString?: string;
  hasSettleReminder?: boolean;
  firstShowToSettle?: Show | null;
  inventory?: InventoryItem[];
  sales?: Sale[];
  offers?: Offer[];
  notifications?: Array<{ id?: string; title?: string; message?: string; is_read?: boolean }>;
  bandJoinRequests?: Array<{ id?: string; status?: string }>;
  preferredCurrency?: string;
  referenceDate?: Date;
}

function getItemTotalStock(item: InventoryItem): number {
  const anyItem = item as any;
  const table = Number(item.table_stock ?? 0);
  const van = Number(item.van_stock ?? 0);
  if (item.table_stock !== undefined || item.van_stock !== undefined) {
    return Math.max(0, table + van);
  }
  return Math.max(0, Number(anyItem.stock ?? 0));
}

function formatShortDate(dateStr?: string): string {
  if (!dateStr) return 'TBD';
  const iso = String(dateStr).split('T')[0];
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (m) {
    const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    if (!Number.isNaN(d.getTime())) {
      return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
    }
  }
  return iso;
}

export function buildTopBarTickerItems(
  params: BuildTopBarTickerParams
): TopBarTickerItem[] {
  const {
    bandName,
    isOnline = true,
    pendingSyncCount = 0,
    shows = [],
    currentOrNextShow = null,
    countdownString = '',
    hasSettleReminder = false,
    firstShowToSettle = null,
    inventory = [],
    sales = [],
    offers = [],
    notifications = [],
    bandJoinRequests = [],
    preferredCurrency = 'USD',
    referenceDate = new Date(),
  } = params;

  const items: TopBarTickerItem[] = [];

  // 1. Offline / Pending Sync Queue
  if (!isOnline || pendingSyncCount > 0) {
    items.push({
      id: 'sync_status',
      tag: !isOnline ? 'OFFLINE' : 'SYNC',
      text: !isOnline
        ? `Offline buffer active${pendingSyncCount > 0 ? ` · ${pendingSyncCount} queued update${pendingSyncCount === 1 ? '' : 's'} will sync on reconnect` : ' · Local changes saved safely'}`
        : `${pendingSyncCount} offline update${pendingSyncCount === 1 ? '' : 's'} queued · Tap to sync now`,
      tone: 'warning',
      action: 'sync_queue',
    });
  }

  // 2. Unsettled Past Show Reminder
  if (hasSettleReminder && firstShowToSettle) {
    const venueLabel = firstShowToSettle.festival_name || firstShowToSettle.name || 'Recent Show';
    const loc = firstShowToSettle.city ? ` (${firstShowToSettle.city})` : '';
    items.push({
      id: `settle_${firstShowToSettle.id}`,
      tag: 'SETTLE',
      text: `Closeout due for ${venueLabel}${loc} · Log final payout & merch split`,
      tone: 'urgent',
      action: 'open_events',
    });
  }

  // 3. Imminent International Border Crossing (within 30 days)
  const { legs } = detectBorderCrossings(shows, referenceDate);
  const upcomingBorder = legs.find(
    (leg) => leg.daysUntilCrossing >= 0 && leg.daysUntilCrossing <= 30
  );
  if (upcomingBorder) {
    const dayLabel =
      upcomingBorder.daysUntilCrossing === 0
        ? 'TODAY'
        : upcomingBorder.daysUntilCrossing === 1
          ? 'in 1 day'
          : `in ${upcomingBorder.daysUntilCrossing} days`;
    items.push({
      id: `border_${upcomingBorder.id}`,
      tag: 'BORDER',
      text: `${upcomingBorder.fromCountry} → ${upcomingBorder.toCountry} ${dayLabel} before ${upcomingBorder.destinationCity} · Verify Carnet & passports`,
      tone: 'warning',
      action: 'open_events',
    });
  }

  // 4. Next Scheduled Show & Advance Readiness
  if (currentOrNextShow) {
    const showTitle = currentOrNextShow.festival_name || currentOrNextShow.name || 'Upcoming Show';
    const cityPart = currentOrNextShow.city ? ` · ${currentOrNextShow.city}` : '';
    const datePart = formatShortDate(currentOrNextShow.date);
    const missingCheckpoints = getMissingAdvanceCheckpoints(currentOrNextShow);
    const advanceNote =
      missingCheckpoints.length > 0
        ? ` · Advance needed: ${missingCheckpoints.slice(0, 2).join(', ')}`
        : ' · Advance ready';
    const cleanCountdown = countdownString?.trim() ? ` · ${countdownString.trim()}` : '';
    items.push({
      id: `next_show_${currentOrNextShow.id}`,
      tag: 'NEXT SHOW',
      text: `${showTitle}${cityPart} (${datePart})${cleanCountdown}${advanceNote}`,
      tone: missingCheckpoints.length > 0 ? 'warning' : 'live',
      action: 'open_events',
    });
  }

  // 5. Pending Booking Offers
  const pendingOffers = (offers || []).filter((o) => {
    const st = String(o?.status || '').toLowerCase();
    return st === 'pending' || st === 'countered' || st === 'open';
  });
  if (pendingOffers.length > 0) {
    const topOffer = pendingOffers[0] as any;
    const offerDetail = topOffer?.venue_name || topOffer?.city || topOffer?.show_name || '';
    items.push({
      id: 'pending_offers',
      tag: 'OFFERS',
      text: `${pendingOffers.length} pending booking offer${pendingOffers.length === 1 ? '' : 's'}${offerDetail ? ` · Latest: ${offerDetail}` : ''} · Tap to review`,
      tone: 'info',
      action: 'open_events',
    });
  }

  // 6. Low / Out-of-Stock Merch Alert
  const lowStockItems = (inventory || [])
    .map((item) => ({ item, qty: getItemTotalStock(item) }))
    .filter(({ item, qty }) => qty <= (item.low_threshold ?? 5))
    .sort((a, b) => a.qty - b.qty);

  if (lowStockItems.length > 0) {
    const top = lowStockItems[0];
    const outCount = lowStockItems.filter((x) => x.qty === 0).length;
    const label = top.item.name || 'Merch Item';
    items.push({
      id: 'low_merch',
      tag: outCount > 0 ? 'STOCK OUT' : 'LOW MERCH',
      text:
        outCount > 0
          ? `${outCount} merch item${outCount === 1 ? '' : 's'} sold out (${label}) · ${lowStockItems.length} total low-stock SKUs`
          : `${lowStockItems.length} low-stock merch item${lowStockItems.length === 1 ? '' : 's'} · ${label} (${top.qty} left)`,
      tone: outCount > 0 ? 'urgent' : 'warning',
      action: 'open_merch',
    });
  }

  // 7. Today's Live Sales Snapshot
  const todayKey = `${referenceDate.getFullYear()}-${String(referenceDate.getMonth() + 1).padStart(2, '0')}-${String(referenceDate.getDate()).padStart(2, '0')}`;
  const todaySales = (sales || []).filter((s) => {
    if (!s?.created_at) return false;
    const d = new Date(s.created_at);
    if (Number.isNaN(d.getTime())) return String(s.created_at).startsWith(todayKey);
    const saleKey = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    return saleKey === todayKey;
  });

  if (todaySales.length > 0) {
    const byCurrency = new Map<string, number>();
    let totalUnits = 0;
    todaySales.forEach((s) => {
      const qty = Math.max(1, Number(s.quantity) || 1);
      const curr = (s.currency || preferredCurrency || 'USD').toUpperCase();
      byCurrency.set(curr, (byCurrency.get(curr) || 0) + (Number(s.amount) || 0) * qty);
      totalUnits += qty;
    });
    const revStr = Array.from(byCurrency.entries())
      .map(([curr, amt]) => formatCurrency(amt, curr))
      .join(' + ');
    items.push({
      id: 'today_sales',
      tag: 'SALES TODAY',
      text: `${revStr} across ${totalUnits} unit${totalUnits === 1 ? '' : 's'} (${todaySales.length} order${todaySales.length === 1 ? '' : 's'})`,
      tone: 'live',
      action: 'open_sales',
    });
  }

  // 8. Unread Notifications
  const unreadNotifs = (notifications || []).filter((n) => n && !n.is_read);
  if (unreadNotifs.length > 0) {
    const latest = unreadNotifs[0];
    const snippet = (latest.title || latest.message || '').trim();
    items.push({
      id: 'unread_notifs',
      tag: 'ALERTS',
      text: `${unreadNotifs.length} unread alert${unreadNotifs.length === 1 ? '' : 's'}${snippet ? ` · ${snippet}` : ''}`,
      tone: 'info',
      action: 'open_notifications',
    });
  }

  // 9. Pending Band Join Requests
  const pendingJoins = (bandJoinRequests || []).filter(
    (r) => !r.status || String(r.status).toLowerCase() === 'pending'
  );
  if (pendingJoins.length > 0) {
    items.push({
      id: 'roster_requests',
      tag: 'ROSTER',
      text: `${pendingJoins.length} pending band member join request${pendingJoins.length === 1 ? '' : 's'} · Tap to approve`,
      tone: 'info',
      action: 'open_settings',
    });
  }

  // Clean actionable fallback if a band has zero upcoming shows, stock alerts, sales, or notifications
  if (items.length === 0) {
    items.push({
      id: 'workspace_ready',
      tag: 'BRIEFING',
      text: `${bandName || 'Band Workspace'} ready · Add a tour date or merch SKU to activate live countdowns, border & stock alerts`,
      tone: 'live',
      action: 'open_events',
    });
  }

  return items;
}
