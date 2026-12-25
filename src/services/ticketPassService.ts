import { getSupabase } from '../supabase';
import { executeWithSchemaResilience, ensureUUID } from './schemaResilienceService';
import { authFetch } from '../utils/apiConfig';
import {
  EVENT_TICKET_COLUMNS,
  EVENT_TICKET_CORE_COLUMNS,
  runProjectedQuery,
} from '../lib/queryProjections';
import { isEgressCircuitBreakerActive } from '../lib/egressCircuitBreaker';

export type TicketPassStatus = 'valid' | 'checked_in' | 'cancelled' | 'listed_for_resale';

export interface EventTicketPass {
  id: string;
  ticket_code: string;
  show_id: string;
  show_name: string;
  show_date?: string;
  venue_name?: string;
  tier_id?: string;
  tier_name: string;
  price?: number;
  buyer_user_id?: string | null;
  buyer_email?: string;
  buyer_name: string;
  order_id?: string;
  status: TicketPassStatus;
  checked_in_at?: string | null;
  created_at: string;
  source?: 'show_tickets' | 'event_tickets' | 'local';
}

export interface IssueTicketOrderItem {
  tier_id?: string;
  tier_name: string;
  quantity: number;
  price?: number;
}

export interface IssueTicketOrderParams {
  showId: string;
  showName: string;
  showDate?: string;
  venueName?: string;
  buyerUserId?: string | null;
  buyerEmail?: string;
  buyerName: string;
  orderId?: string;
  items: IssueTicketOrderItem[];
}

export type TicketScanOutcome = 'valid' | 'already_scanned' | 'wrong_show' | 'invalid';

export interface TicketValidationResult {
  outcome: TicketScanOutcome;
  code: string;
  pass?: EventTicketPass;
  checkedInAt?: string | null;
}

const LOCAL_TICKETS_KEY = 'nexus_event_tickets';

function readLocalTickets(): EventTicketPass[] {
  try {
    const raw = localStorage.getItem(LOCAL_TICKETS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeLocalTickets(tickets: EventTicketPass[]): void {
  try {
    localStorage.setItem(LOCAL_TICKETS_KEY, JSON.stringify(tickets));
    window.dispatchEvent(new CustomEvent('nexus_tickets_updated', { detail: { count: tickets.length } }));
  } catch {
    // ignore storage quota errors
  }
}

function mergeTicketLists(primary: EventTicketPass[], secondary: EventTicketPass[]): EventTicketPass[] {
  const byCode = new Map<string, EventTicketPass>();
  for (const t of secondary) {
    if (!t?.ticket_code) continue;
    byCode.set(t.ticket_code.toUpperCase(), t);
  }
  for (const t of primary) {
    if (!t?.ticket_code) continue;
    const key = t.ticket_code.toUpperCase();
    const existing = byCode.get(key);
    if (!existing) {
      byCode.set(key, t);
    } else {
      // Preserve checked_in status if either source recorded a scan
      const isCheckedIn = t.status === 'checked_in' || existing.status === 'checked_in';
      byCode.set(key, {
        ...existing,
        ...t,
        status: isCheckedIn ? 'checked_in' : (t.status || existing.status || 'valid'),
        checked_in_at: t.checked_in_at || existing.checked_in_at || null,
        show_name: t.show_name || existing.show_name,
        show_date: t.show_date || existing.show_date,
        venue_name: t.venue_name || existing.venue_name,
      });
    }
  }
  return Array.from(byCode.values()).sort((a, b) => {
    const timeA = new Date(a.created_at || 0).getTime();
    const timeB = new Date(b.created_at || 0).getTime();
    return timeB - timeA;
  });
}

function generateCryptoToken(length = 8): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = new Uint8Array(length);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < length; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  let out = '';
  for (let i = 0; i < length; i++) {
    out += alphabet[bytes[i] % alphabet.length];
  }
  return out;
}

export function generateTicketCode(showId: string): string {
  const cleaned = String(showId || 'SHOW')
    .replace(/[^a-zA-Z0-9]/g, '')
    .toUpperCase()
    .slice(0, 4)
    .padEnd(4, 'X');
  return `NXS-TIX-${cleaned}-${generateCryptoToken(8)}`;
}

export function extractTicketCode(rawPayload: string): string {
  const trimmed = String(rawPayload || '').trim();
  if (!trimmed) return '';

  // Support JSON QR payloads if ever scanned
  if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
    try {
      const parsed = JSON.parse(trimmed);
      const code = parsed.ticket_code || parsed.ticketCode || parsed.code;
      if (typeof code === 'string' && code.trim()) {
        return code.trim().toUpperCase();
      }
    } catch {
      // fall through
    }
  }

  // Support URL QR payloads with ?ticket_code= or ?code=
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const url = new URL(trimmed);
      const code = url.searchParams.get('ticket_code') || url.searchParams.get('code');
      if (code && code.trim()) {
        return code.trim().toUpperCase();
      }
    } catch {
      // fall through
    }
  }

  return trimmed.toUpperCase();
}

function isMatchingShowId(passShowId: string | undefined | null, activeShowId: string | undefined | null): boolean {
  const a = String(passShowId || '').trim();
  const b = String(activeShowId || '').trim();
  if (!b || b === 'unlinked') return true;
  if (!a || a === 'unlinked') return false;
  if (a.toLowerCase() === b.toLowerCase()) return true;
  try {
    return ensureUUID(a) === ensureUUID(b);
  } catch {
    return false;
  }
}

function mapRowToPass(row: any): EventTicketPass {
  return {
    id: String(row.id || row.ticket_code || `tix-${Date.now()}`),
    ticket_code: String(row.ticket_code || row.code || '').toUpperCase(),
    show_id: String(row.show_id || ''),
    show_name: String(row.show_name || row.event_name || 'Live Event Pass'),
    show_date: row.show_date || row.event_date || undefined,
    venue_name: row.venue_name || row.venue || undefined,
    tier_id: row.tier_id || row.sku || undefined,
    tier_name: String(row.tier_name || row.variant_name || 'General Admission'),
    price: typeof row.price === 'number' ? row.price : Number(row.price || 0) || undefined,
    buyer_user_id: row.buyer_user_id || null,
    buyer_email: row.buyer_email || row.customer_email || undefined,
    buyer_name: String(row.buyer_name || row.customer_name || 'Will-Call Guest'),
    order_id: row.order_id || undefined,
    status: (row.status === 'checked_in' || row.checked_in_at || row.scanned)
      ? 'checked_in'
      : row.status === 'cancelled'
      ? 'cancelled'
      : 'valid',
    checked_in_at: row.checked_in_at || null,
    created_at: row.created_at || new Date().toISOString(),
  };
}

function mapShowTicketRowToPass(row: any): EventTicketPass {
  const rawStatus = String(row?.status || 'valid').toLowerCase();
  const status: TicketPassStatus =
    rawStatus === 'checked_in' || Boolean(row?.checked_in_at)
      ? 'checked_in'
      : rawStatus === 'listed_for_resale'
      ? 'listed_for_resale'
      : rawStatus === 'cancelled' || rawStatus === 'refunded'
      ? 'cancelled'
      : 'valid';
  const ticketCode = String(row?.qr_secret || row?.ticket_code || row?.id || '').trim();
  const faceValueCents = Number(row?.face_value_cents);
  return {
    id: String(row?.id || ticketCode || `show-tix-${Date.now()}`),
    ticket_code: ticketCode,
    show_id: String(row?.show_id || ''),
    show_name: String(row?.show_title || row?.show_name || 'Live Event Pass'),
    show_date: row?.show_date || undefined,
    venue_name: [row?.venue_name, row?.city].filter(Boolean).join(' • ') || undefined,
    tier_name: String(row?.tier_name || 'General Admission'),
    price: Number.isFinite(faceValueCents) && faceValueCents > 0 ? faceValueCents / 100 : undefined,
    buyer_user_id: row?.owner_user_id || null,
    buyer_email: row?.attendee_email || undefined,
    buyer_name: String(row?.attendee_name || 'Verified Attendee'),
    order_id: row?.order_id || undefined,
    status,
    checked_in_at: row?.checked_in_at || null,
    created_at: row?.created_at || new Date().toISOString(),
    source: 'show_tickets',
  };
}

function getCurrentLoggedInUser(): { id?: string; email?: string; name?: string } {
  try {
    const raw = localStorage.getItem('nexus_core_user_profile');
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return {
      id: parsed?.id,
      email: parsed?.email,
      name: parsed?.full_name || parsed?.username,
    };
  } catch {
    return {};
  }
}

function lookupShowMetadataLocally(showId: string): { name?: string; date?: string; venue?: string } {
  if (!showId || showId === 'unlinked') return {};
  try {
    const masterShows = JSON.parse(localStorage.getItem('nexus_master_shows') || '[]');
    if (Array.isArray(masterShows)) {
      const found = masterShows.find((s: any) => isMatchingShowId(s?.id, showId));
      if (found) {
        return {
          name: found.name || found.title || found.festival_name,
          date: found.date,
          venue: found.venue || found.venue_name || found.city,
        };
      }
    }
  } catch {
    // ignore
  }
  return {};
}

export async function issueTicketPassesForOrder(params: IssueTicketOrderParams): Promise<EventTicketPass[]> {
  const nowIso = new Date().toISOString();
  const loggedIn = getCurrentLoggedInUser();
  const showMeta = lookupShowMetadataLocally(params.showId);
  const resolvedShowName = params.showName || showMeta.name || 'Live Concert Pass';
  const resolvedShowDate = params.showDate || showMeta.date;
  const resolvedVenueName = params.venueName || showMeta.venue;
  const resolvedBuyerUserId = params.buyerUserId || loggedIn.id || null;
  const resolvedBuyerEmail = (params.buyerEmail || loggedIn.email || '').trim().toLowerCase();
  const resolvedBuyerName = (params.buyerName || loggedIn.name || 'Will-Call Guest').trim();

  const createdPasses: EventTicketPass[] = [];

  for (const item of params.items) {
    const qty = Math.max(1, Math.min(50, Math.floor(Number(item.quantity) || 1)));
    for (let i = 0; i < qty; i++) {
      const code = generateTicketCode(params.showId);
      const id =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : ensureUUID(`${code}-${Date.now()}-${i}`);
      createdPasses.push({
        id,
        ticket_code: code,
        show_id: params.showId || 'unlinked',
        show_name: resolvedShowName,
        show_date: resolvedShowDate,
        venue_name: resolvedVenueName,
        tier_id: item.tier_id || undefined,
        tier_name: item.tier_name || 'General Admission',
        price: typeof item.price === 'number' ? item.price : undefined,
        buyer_user_id: resolvedBuyerUserId,
        buyer_email: resolvedBuyerEmail || undefined,
        buyer_name: resolvedBuyerName,
        order_id: params.orderId || undefined,
        status: 'valid',
        checked_in_at: null,
        created_at: nowIso,
      });
    }
  }

  // Always save immediately to localStorage so passes render instantly & survive offline reloads
  const existingLocal = readLocalTickets();
  writeLocalTickets(mergeTicketLists(createdPasses, existingLocal));

  // Persist to Supabase event_tickets (and fallback to ticket_orders if event_tickets table doesn't exist)
  const supabase = getSupabase();
  if (supabase && createdPasses.length > 0) {
    for (const pass of createdPasses) {
      const dbPayload: Record<string, any> = {
        id: pass.id,
        show_id: pass.show_id && pass.show_id !== 'unlinked' ? ensureUUID(pass.show_id) : null,
        tier_id: pass.tier_id || null,
        tier_name: pass.tier_name,
        show_name: pass.show_name,
        show_date: pass.show_date || null,
        venue_name: pass.venue_name || null,
        price: pass.price ?? null,
        buyer_user_id: pass.buyer_user_id ? ensureUUID(pass.buyer_user_id) : null,
        buyer_email: pass.buyer_email || null,
        buyer_name: pass.buyer_name,
        order_id: pass.order_id || null,
        ticket_code: pass.ticket_code,
        status: 'valid',
        created_at: pass.created_at,
      };

      try {
        const res = await executeWithSchemaResilience(
          (cleanPayload) => supabase.from('event_tickets').upsert([cleanPayload], { onConflict: 'ticket_code' }),
          dbPayload
        );
        if (res.error) {
          const msg = String(res.error.message || '').toLowerCase();
          const codeStr = String(res.error.code || '');
          // If event_tickets table is missing, gracefully try ticket_orders
          if (codeStr === '42P01' || codeStr === 'PGRST205' || msg.includes('could not find the table') || msg.includes('does not exist')) {
            await executeWithSchemaResilience(
              (cleanPayload) => supabase.from('ticket_orders').insert([cleanPayload]),
              dbPayload
            );
          }
        }
      } catch (err) {
        console.warn('[ticketPassService] Supabase ticket persist fallback:', err);
      }
    }
  }

  return createdPasses;
}

export async function fetchTicketsForUser(
  userId?: string | null,
  _email?: string | null
): Promise<EventTicketPass[]> {
  const normUid = (userId || '').trim();
  if (!normUid) {
    return [];
  }

  const normalizedUuid = ensureUUID(normUid);
  const uidCandidates = Array.from(new Set([normUid, normalizedUuid].filter(Boolean)));

  // 1. Primary authoritative source: server-side show_tickets strictly owned by auth.uid()
  const authoritativePasses: EventTicketPass[] = [];
  const authoritativeOrderIds = new Set<string>();
  try {
    const res = await authFetch('/api/tickets/my');
    if (res.ok) {
      const json = await res.json();
      if (Array.isArray(json?.tickets)) {
        for (const row of json.tickets) {
          const mapped = mapShowTicketRowToPass(row);
          if (mapped.ticket_code || mapped.id) {
            authoritativePasses.push(mapped);
            if (mapped.order_id) authoritativeOrderIds.add(String(mapped.order_id));
          }
        }
      }
    }
  } catch {
    // Non-fatal: continue with strict legacy fallback below
  }

  // 2. Local cache strictly scoped to buyer_user_id === userId (no email OR or unowned device leaks)
  const localAll = readLocalTickets();
  const matchingLocal = localAll
    .filter((t) => {
      if (!t?.buyer_user_id) return false;
      const uidMatch =
        t.buyer_user_id === normUid || ensureUUID(t.buyer_user_id) === normalizedUuid;
      if (!uidMatch) return false;
      if (t.order_id && authoritativeOrderIds.has(String(t.order_id))) return false;
      return true;
    })
    .map((t) => ({ ...t, source: t.source || ('local' as const) }));

  // 3. Secondary legacy Supabase tables strictly filtered by buyer_user_id
  const legacyRemotePasses: EventTicketPass[] = [];
  const supabase = getSupabase();
  if (supabase && !isEgressCircuitBreakerActive()) {
    try {
      const { data, error } = await runProjectedQuery(
        (cols) =>
          supabase
            .from('event_tickets')
            .select(cols)
            .in('buyer_user_id', uidCandidates)
            .order('created_at', { ascending: false })
            .limit(100),
        EVENT_TICKET_COLUMNS,
        EVENT_TICKET_CORE_COLUMNS
      );

      if (!error && Array.isArray(data)) {
        for (const row of data) {
          if (!row?.ticket_code) continue;
          if (row.order_id && authoritativeOrderIds.has(String(row.order_id))) continue;
          legacyRemotePasses.push({ ...mapRowToPass(row), source: 'event_tickets' });
        }
      } else if (error) {
        const { data: orderData } = await runProjectedQuery(
          (cols) =>
            supabase
              .from('ticket_orders')
              .select(cols)
              .in('buyer_user_id', uidCandidates)
              .order('created_at', { ascending: false })
              .limit(100),
          EVENT_TICKET_COLUMNS,
          EVENT_TICKET_CORE_COLUMNS
        );
        if (Array.isArray(orderData)) {
          for (const row of orderData) {
            if (!row?.ticket_code) continue;
            if (row.order_id && authoritativeOrderIds.has(String(row.order_id))) continue;
            legacyRemotePasses.push({ ...mapRowToPass(row), source: 'event_tickets' });
          }
        }
      }
    } catch {
      // Ignore if legacy table doesn't exist
    }
  }

  const mergedLegacy = mergeTicketLists(legacyRemotePasses, matchingLocal);
  return mergeTicketLists(authoritativePasses, mergedLegacy);
}

export async function fetchTicketsForShow(showId: string): Promise<EventTicketPass[]> {
  if (!showId) return [];
  const localMatches = readLocalTickets().filter((t) => isMatchingShowId(t.show_id, showId));
  const remotePasses: EventTicketPass[] = [];

  const supabase = getSupabase();
  if (supabase && !isEgressCircuitBreakerActive()) {
    try {
      const uuidShowId = ensureUUID(showId);
      const idCandidates = uuidShowId !== showId ? [showId, uuidShowId] : [showId];

      const { data, error } = await runProjectedQuery(
        (cols) =>
          supabase
            .from('event_tickets')
            .select(cols)
            .in('show_id', idCandidates)
            .order('created_at', { ascending: false })
            .limit(500),
        EVENT_TICKET_COLUMNS,
        EVENT_TICKET_CORE_COLUMNS
      );

      if (!error && Array.isArray(data)) {
        for (const row of data) {
          if (row?.ticket_code) remotePasses.push(mapRowToPass(row));
        }
      } else if (error) {
        const { data: orderData } = await runProjectedQuery(
          (cols) =>
            supabase
              .from('ticket_orders')
              .select(cols)
              .in('show_id', idCandidates)
              .order('created_at', { ascending: false })
              .limit(500),
          EVENT_TICKET_COLUMNS,
          EVENT_TICKET_CORE_COLUMNS
        );
        if (Array.isArray(orderData)) {
          for (const row of orderData) {
            if (row?.ticket_code) remotePasses.push(mapRowToPass(row));
          }
        }
      }
    } catch {
      // ignore missing table
    }
  }

  return mergeTicketLists(remotePasses, localMatches);
}

export async function validateAndRedeemTicketCode(
  rawPayload: string,
  activeShowId: string
): Promise<TicketValidationResult> {
  const ticketCode = extractTicketCode(rawPayload);
  if (!ticketCode) {
    return { outcome: 'invalid', code: '' };
  }

  let matchedPass: EventTicketPass | undefined;
  let sourceTable: 'event_tickets' | 'ticket_orders' | null = null;

  // 1. Check Supabase first for authoritative cross-device redemption state
  const supabase = getSupabase();
  if (supabase) {
    try {
      const { data, error } = await runProjectedQuery(
        (cols) =>
          supabase
            .from('event_tickets')
            .select(cols)
            .ilike('ticket_code', ticketCode)
            .limit(1),
        EVENT_TICKET_COLUMNS,
        EVENT_TICKET_CORE_COLUMNS
      );

      if (!error && Array.isArray(data) && data.length > 0) {
        matchedPass = mapRowToPass(data[0]);
        sourceTable = 'event_tickets';
      } else if (error) {
        const { data: orderData } = await runProjectedQuery(
          (cols) =>
            supabase
              .from('ticket_orders')
              .select(cols)
              .ilike('ticket_code', ticketCode)
              .limit(1),
          EVENT_TICKET_COLUMNS,
          EVENT_TICKET_CORE_COLUMNS
        );
        if (Array.isArray(orderData) && orderData.length > 0) {
          matchedPass = mapRowToPass(orderData[0]);
          sourceTable = 'ticket_orders';
        }
      }
    } catch {
      // fallback to local check
    }
  }

  // 2. Merge with local cache in case offline or table not provisioned
  const localAll = readLocalTickets();
  const localMatch = localAll.find((t) => t.ticket_code.toUpperCase() === ticketCode);
  if (!matchedPass && localMatch) {
    matchedPass = localMatch;
  } else if (matchedPass && localMatch) {
    // If local already checked it in offline, honor checked_in
    if (localMatch.status === 'checked_in' && matchedPass.status !== 'checked_in') {
      matchedPass = {
        ...matchedPass,
        status: 'checked_in',
        checked_in_at: localMatch.checked_in_at || new Date().toISOString(),
      };
    }
  }

  if (!matchedPass) {
    return { outcome: 'invalid', code: ticketCode };
  }

  // 3. Verify show ownership
  if (activeShowId && !isMatchingShowId(matchedPass.show_id, activeShowId)) {
    return { outcome: 'wrong_show', code: ticketCode, pass: matchedPass };
  }

  // 4. Reject cancelled passes
  if (matchedPass.status === 'cancelled') {
    return { outcome: 'invalid', code: ticketCode, pass: matchedPass };
  }

  // 5. Reject already redeemed passes
  if (matchedPass.status === 'checked_in') {
    return {
      outcome: 'already_scanned',
      code: ticketCode,
      pass: matchedPass,
      checkedInAt: matchedPass.checked_in_at || new Date().toISOString(),
    };
  }

  // 6. Valid & unredeemed -> mark checked_in in Supabase and localStorage
  const checkedInAt = new Date().toISOString();
  const redeemedPass: EventTicketPass = {
    ...matchedPass,
    status: 'checked_in',
    checked_in_at: checkedInAt,
  };

  const updatedLocal = mergeTicketLists([redeemedPass], localAll);
  writeLocalTickets(updatedLocal);

  if (supabase) {
    const targetTable = sourceTable || 'event_tickets';
    try {
      await executeWithSchemaResilience(
        (cleanPayload) =>
          supabase
            .from(targetTable)
            .update(cleanPayload)
            .ilike('ticket_code', redeemedPass.ticket_code),
        { status: 'checked_in', checked_in_at: checkedInAt }
      );
    } catch (err) {
      console.warn('[ticketPassService] Supabase check-in update fallback:', err);
    }
  }

  return {
    outcome: 'valid',
    code: ticketCode,
    pass: redeemedPass,
    checkedInAt,
  };
}

export async function toggleTicketCheckInStatus(
  ticketCode: string,
  nextCheckedIn: boolean
): Promise<void> {
  const normCode = extractTicketCode(ticketCode);
  if (!normCode) return;

  const checkedInAt = nextCheckedIn ? new Date().toISOString() : null;
  const nextStatus: TicketPassStatus = nextCheckedIn ? 'checked_in' : 'valid';

  const localAll = readLocalTickets();
  const updated = localAll.map((t) =>
    t.ticket_code.toUpperCase() === normCode
      ? { ...t, status: nextStatus, checked_in_at: checkedInAt }
      : t
  );
  writeLocalTickets(updated);

  const supabase = getSupabase();
  if (supabase) {
    try {
      const res = await executeWithSchemaResilience(
        (cleanPayload) =>
          supabase
            .from('event_tickets')
            .update(cleanPayload)
            .ilike('ticket_code', normCode),
        { status: nextStatus, checked_in_at: checkedInAt }
      );
      if (res.error) {
        await executeWithSchemaResilience(
          (cleanPayload) =>
            supabase
              .from('ticket_orders')
              .update(cleanPayload)
              .ilike('ticket_code', normCode),
          { status: nextStatus, checked_in_at: checkedInAt }
        );
      }
    } catch {
      // ignore offline
    }
  }
}
