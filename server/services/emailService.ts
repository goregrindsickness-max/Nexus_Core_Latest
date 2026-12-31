import {
  sendResendEmail,
  recordEmailLog,
  emailLogs,
  getNexusEmailWrapper,
  type EmailLogEntry,
} from '../lib/clients';
import { getSupabaseService } from '../lib/supabaseAdmin';
import { escapeHtml } from '../security';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DEFAULT_APP_URL = 'https://thenexuscoreapp.com';
const inMemoryIdempotencyKeys = new Set<string>();
const MAX_MEM_IDEMPOTENCY = 500;

export type TransactionalTemplateType =
  | 'order_receipt'
  | 'seller_order_alert'
  | 'ticket_confirmation'
  | 'show_rsvp_confirmation'
  | 'show_reminder_24h'
  | 'order_shipped'
  | 'refund_confirmation'
  | 'invoice_paid'
  | 'payout_settled'
  | 'band_claim_submitted'
  | 'band_claim_admin_alert'
  | 'band_claim_approved'
  | 'band_claim_rejected'
  | 'send-test'
  | 'invite'
  | 'guestlist'
  | 'vip-loyalty'
  | 'financial-report';

export function isValidEmail(raw: unknown): raw is string {
  return typeof raw === 'string' && EMAIL_RE.test(raw.trim());
}

export function formatMoney(cents: number | null | undefined, currency = 'usd'): string {
  const amt = (Number(cents) || 0) / 100;
  const code = String(currency || 'usd').trim().toUpperCase() || 'USD';
  try {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency: code }).format(amt);
  } catch {
    return `$${amt.toFixed(2)} ${code}`;
  }
}

export function sanitizeAppUrl(url?: string | null): string {
  const clean = String(url || process.env.APP_URL || DEFAULT_APP_URL).trim().replace(/\/+$/, '');
  return /^https?:\/\//i.test(clean) ? clean : DEFAULT_APP_URL;
}

function rememberInMemoryKey(key: string) {
  inMemoryIdempotencyKeys.add(key);
  if (inMemoryIdempotencyKeys.size > MAX_MEM_IDEMPOTENCY) {
    const first = inMemoryIdempotencyKeys.values().next().value;
    if (first) inMemoryIdempotencyKeys.delete(first);
  }
}

async function hasBeenDispatched(idempotencyKey?: string): Promise<boolean> {
  if (!idempotencyKey) return false;
  if (inMemoryIdempotencyKeys.has(idempotencyKey)) return true;

  const supabase = getSupabaseService();
  if (!supabase) return false;
  try {
    const { data, error } = await supabase
      .from('email_dispatch_logs')
      .select('id')
      .eq('idempotency_key', idempotencyKey)
      .limit(1)
      .maybeSingle();
    if (!error && data?.id) {
      rememberInMemoryKey(idempotencyKey);
      return true;
    }
  } catch {
    // Table may not exist pre-migration; fall back to in-memory set
  }
  return false;
}

async function persistDispatchLog(params: {
  templateType: TransactionalTemplateType;
  endpoint: string;
  to: string;
  from: string;
  subject: string;
  status: 'SUCCESS' | 'SIMULATED' | 'FAILED' | 'SKIPPED';
  resendMessageId?: string | null;
  idempotencyKey?: string;
  metadata?: Record<string, any>;
  errorDetails?: any;
}): Promise<void> {
  const shortId = Math.random().toString(36).substring(2, 10).toUpperCase();
  if (params.status !== 'SKIPPED') {
    recordEmailLog(
      params.endpoint,
      params.to,
      params.from,
      params.subject,
      params.status,
      params.errorDetails ?? (params.resendMessageId ? { id: params.resendMessageId } : params.metadata ?? {})
    );
  }

  const supabase = getSupabaseService();
  if (!supabase) return;
  try {
    await supabase.from('email_dispatch_logs').insert([
      {
        short_id: shortId,
        template_type: params.templateType,
        endpoint: params.endpoint,
        recipient_email: params.to,
        sender_email: params.from,
        subject: params.subject,
        status: params.status,
        resend_message_id: params.resendMessageId || null,
        idempotency_key: params.idempotencyKey || null,
        metadata: params.metadata && typeof params.metadata === 'object' ? params.metadata : {},
        error_details: params.errorDetails ?? null,
      },
    ]);
  } catch {
    // Graceful no-op if migration 20261230_email_dispatch_logs.sql hasn't been applied yet
  }
}

export async function fetchPersistentEmailLogs(limit = 60): Promise<EmailLogEntry[]> {
  const supabase = getSupabaseService();
  if (!supabase) return emailLogs;
  try {
    const { data, error } = await supabase
      .from('email_dispatch_logs')
      .select('id, short_id, template_type, endpoint, recipient_email, sender_email, subject, status, resend_message_id, metadata, error_details, created_at')
      .order('created_at', { ascending: false })
      .limit(Math.min(200, Math.max(1, limit)));
    if (error || !Array.isArray(data) || data.length === 0) {
      return emailLogs;
    }
    return data.map((row: any) => ({
      id: row.short_id || String(row.id || '').slice(0, 8).toUpperCase(),
      timestamp: row.created_at || new Date().toISOString(),
      endpoint: row.endpoint || row.template_type || 'email',
      to: row.recipient_email || '',
      from: row.sender_email || '',
      subject: row.subject || '',
      status:
        row.status === 'SUCCESS' || row.status === 'SIMULATED' || row.status === 'FAILED'
          ? row.status
          : 'SUCCESS',
      response:
        row.error_details ||
        (row.resend_message_id ? { id: row.resend_message_id } : row.metadata || {}),
    }));
  } catch {
    return emailLogs;
  }
}

export interface DispatchEmailResult {
  status: 'SUCCESS' | 'SIMULATED' | 'FAILED' | 'SKIPPED';
  data?: any;
  error?: any;
  simulated?: boolean;
  skipped?: boolean;
}

export async function dispatchTransactionalEmail(params: {
  templateType: TransactionalTemplateType;
  endpoint: string;
  to: string;
  from: string;
  subject: string;
  bodyHtml: string;
  preheader: string;
  appUrl?: string;
  idempotencyKey?: string;
  metadata?: Record<string, any>;
}): Promise<DispatchEmailResult> {
  const cleanTo = String(params.to || '').trim().toLowerCase();
  const cleanSubject = String(params.subject || 'Nexus Core Notification').replace(/[\r\n]+/g, ' ').trim();

  if (!isValidEmail(cleanTo)) {
    return { status: 'SKIPPED', skipped: true, error: 'Missing or invalid recipient email.' };
  }

  if (params.idempotencyKey && (await hasBeenDispatched(params.idempotencyKey))) {
    return { status: 'SKIPPED', skipped: true };
  }

  const appUrl = sanitizeAppUrl(params.appUrl);
  const html = getNexusEmailWrapper(params.bodyHtml, escapeHtml(params.preheader), appUrl);

  try {
    const { data, error, simulated } = await sendResendEmail({
      from: params.from,
      to: cleanTo,
      subject: cleanSubject,
      html,
    });

    if (params.idempotencyKey && !error) {
      rememberInMemoryKey(params.idempotencyKey);
    }

    if (simulated) {
      await persistDispatchLog({
        templateType: params.templateType,
        endpoint: params.endpoint,
        to: cleanTo,
        from: params.from,
        subject: cleanSubject,
        status: 'SIMULATED',
        idempotencyKey: params.idempotencyKey,
        metadata: params.metadata,
        errorDetails: { message: 'RESEND_API_KEY not configured; simulated.' },
      });
      return { status: 'SIMULATED', simulated: true };
    }

    if (error) {
      await persistDispatchLog({
        templateType: params.templateType,
        endpoint: params.endpoint,
        to: cleanTo,
        from: params.from,
        subject: cleanSubject,
        status: 'FAILED',
        idempotencyKey: params.idempotencyKey,
        metadata: params.metadata,
        errorDetails: error,
      });
      return { status: 'FAILED', error };
    }

    await persistDispatchLog({
      templateType: params.templateType,
      endpoint: params.endpoint,
      to: cleanTo,
      from: params.from,
      subject: cleanSubject,
      status: 'SUCCESS',
      resendMessageId: data?.id || null,
      idempotencyKey: params.idempotencyKey,
      metadata: params.metadata,
    });
    return { status: 'SUCCESS', data };
  } catch (err: any) {
    const errPayload = { message: err?.message || String(err) };
    await persistDispatchLog({
      templateType: params.templateType,
      endpoint: params.endpoint,
      to: cleanTo,
      from: params.from,
      subject: cleanSubject,
      status: 'FAILED',
      idempotencyKey: params.idempotencyKey,
      metadata: params.metadata,
      errorDetails: errPayload,
    });
    return { status: 'FAILED', error: errPayload };
  }
}

export async function recordExternalEmailLog(params: {
  templateType: TransactionalTemplateType;
  endpoint: string;
  to: string;
  from: string;
  subject: string;
  status: 'SUCCESS' | 'SIMULATED' | 'FAILED';
  response?: any;
  metadata?: Record<string, any>;
}): Promise<void> {
  await persistDispatchLog({
    templateType: params.templateType,
    endpoint: params.endpoint,
    to: params.to,
    from: params.from,
    subject: params.subject,
    status: params.status,
    resendMessageId: params.response?.id || null,
    metadata: params.metadata,
    errorDetails: params.status === 'FAILED' ? params.response : undefined,
  });
}

function renderCardRow(label: string, value: string, accent = '#f4f4f5'): string {
  return `
    <tr>
      <td style="padding: 10px 0; border-bottom: 1px solid #23232e; color: #a1a1aa; font-size: 11px; font-family: 'SFMono-Regular', Consolas, Menlo, monospace; text-transform: uppercase; letter-spacing: 0.7px;">${escapeHtml(label)}</td>
      <td align="right" style="padding: 10px 0; border-bottom: 1px solid #23232e; color: ${accent}; font-size: 13px; font-weight: 700;">${escapeHtml(value)}</td>
    </tr>`;
}

function renderCtaButton(label: string, href: string, accentHex = '#9333ea'): string {
  const isLightAccent = ['#00ffcc', '#34d399', '#f59e0b', '#fbbf24'].includes(accentHex.toLowerCase());
  const textColor = isLightAccent ? '#070709' : '#ffffff';
  return `
    <div style="margin: 24px 0 6px 0; text-align: center;">
      <a href="${escapeHtml(href)}" target="_blank" style="display: inline-block; background-color: ${accentHex}; color: ${textColor}; font-family: 'SFMono-Regular', Consolas, Menlo, monospace; font-size: 11.5px; font-weight: 800; text-decoration: none; padding: 13px 26px; border-radius: 8px; text-transform: uppercase; letter-spacing: 1.2px;">
        ${escapeHtml(label)}
      </a>
    </div>`;
}

function formatShippingAddress(addr: any): string {
  if (!addr || typeof addr !== 'object') return '';
  const parts = [
    addr.name,
    addr.line1 || addr.street,
    addr.line2,
    [addr.city, addr.state].filter(Boolean).join(', '),
    addr.postal_code || addr.zip,
    addr.country,
  ]
    .map((p) => String(p || '').trim())
    .filter(Boolean);
  return parts.join(' • ');
}

export async function sendOrderReceiptEmail(params: {
  to: string;
  orderId: string;
  orderType?: string;
  amountCents: number;
  currency?: string;
  items?: Array<{ name?: string; title?: string; quantity?: number; qty?: number; priceCents?: number; price?: number }>;
  shippingAddress?: any;
  buyerName?: string;
  appUrl?: string;
}): Promise<DispatchEmailResult> {
  const appUrl = sanitizeAppUrl(params.appUrl);
  const totalStr = formatMoney(params.amountCents, params.currency);
  const safeOrderId = escapeHtml(params.orderId);
  const isDigital = String(params.orderType || '').toLowerCase().includes('digital');
  const greeting = params.buyerName ? `Thanks, ${escapeHtml(params.buyerName)}!` : 'Thanks for supporting the underground!';
  const shippingText = formatShippingAddress(params.shippingAddress);

  const itemRows = Array.isArray(params.items) && params.items.length > 0
    ? params.items
        .slice(0, 20)
        .map((it) => {
          const name = String(it?.name || it?.title || 'Item').trim();
          const qty = Math.max(1, Number(it?.quantity ?? it?.qty ?? 1) || 1);
          const priceStr =
            it?.priceCents !== undefined
              ? formatMoney(it.priceCents * qty, params.currency)
              : it?.price !== undefined
                ? formatMoney(Math.round(Number(it.price) * 100) * qty, params.currency)
                : '';
          return renderCardRow(`${qty}× ${name}`, priceStr || 'Included');
        })
        .join('')
    : renderCardRow('Order Type', String(params.orderType || 'Nexus Order').replace(/_/g, ' ').toUpperCase());

  const bodyHtml = `
    <div>
      <div style="font-family: 'SFMono-Regular', Consolas, Menlo, monospace; font-size: 10.5px; font-weight: 700; color: #c084fc; text-transform: uppercase; letter-spacing: 1.6px; margin-bottom: 8px;">ORDER CONFIRMED</div>
      <h1 style="margin: 0 0 10px 0; font-size: 22px; font-weight: 800; color: #ffffff; letter-spacing: -0.3px;">${greeting}</h1>
      <p style="margin: 0 0 20px 0; font-size: 14px; color: #a1a1aa; line-height: 1.55;">
        Your payment has been confirmed. Keep this receipt for your records.
      </p>
      <table border="0" cellpadding="0" cellspacing="0" width="100%" style="background-color: #111116; border: 1px solid #23232e; border-radius: 10px; padding: 6px 18px;">
        ${renderCardRow('Order ID', params.orderId)}
        ${itemRows}
        ${shippingText ? renderCardRow('Ship To', shippingText) : ''}
        ${isDigital ? renderCardRow('Delivery', 'Digital Vault / In-App Downloads', '#c084fc') : ''}
        ${renderCardRow('Total Paid', totalStr, '#34d399')}
      </table>
      ${renderCtaButton('View Orders in Nexus Core', `${appUrl}/?tab=shop`, '#9333ea')}
      <p style="margin: 14px 0 0 0; font-size: 11px; color: #71717a; text-align: center; font-family: 'SFMono-Regular', Consolas, monospace;">
        REF: ${safeOrderId}
      </p>
    </div>`;

  return dispatchTransactionalEmail({
    templateType: 'order_receipt',
    endpoint: 'stripe-webhook:order_receipt',
    to: params.to,
    from: 'Nexus Core Orders <orders@thenexuscoreapp.com>',
    subject: `Order Receipt ${totalStr} — Nexus Core #${params.orderId.slice(0, 8)}`,
    bodyHtml,
    preheader: `Your Nexus Core order (${totalStr}) is confirmed.`,
    appUrl,
    idempotencyKey: `order_receipt:${params.orderId}`,
    metadata: { orderId: params.orderId, orderType: params.orderType, amountCents: params.amountCents },
  });
}

export async function sendSellerOrderAlertEmail(params: {
  to: string;
  sellerName?: string;
  orderId: string;
  amountCents: number;
  currency?: string;
  buyerEmail?: string;
  shippingAddress?: any;
  itemSummary?: string;
  appUrl?: string;
}): Promise<DispatchEmailResult> {
  const appUrl = sanitizeAppUrl(params.appUrl);
  const totalStr = formatMoney(params.amountCents, params.currency);
  const shippingText = formatShippingAddress(params.shippingAddress);

  const bodyHtml = `
    <div>
      <div style="font-family: 'SFMono-Regular', Consolas, Menlo, monospace; font-size: 10.5px; font-weight: 700; color: #34d399; text-transform: uppercase; letter-spacing: 1.6px; margin-bottom: 8px;">NEW SALE RECEIVED</div>
      <h1 style="margin: 0 0 10px 0; font-size: 21px; font-weight: 800; color: #ffffff; letter-spacing: -0.3px;">New order for ${escapeHtml(params.sellerName || 'your store')}</h1>
      <p style="margin: 0 0 20px 0; font-size: 14px; color: #a1a1aa; line-height: 1.55;">
        A buyer completed checkout on Nexus Core. Review fulfillment details inside your dashboard.
      </p>
      <table border="0" cellpadding="0" cellspacing="0" width="100%" style="background-color: #111116; border: 1px solid #23232e; border-radius: 10px; padding: 6px 18px;">
        ${renderCardRow('Order ID', params.orderId)}
        ${params.itemSummary ? renderCardRow('Items', params.itemSummary) : ''}
        ${params.buyerEmail ? renderCardRow('Buyer', params.buyerEmail) : ''}
        ${shippingText ? renderCardRow('Ship To', shippingText) : ''}
        ${renderCardRow('Gross Total', totalStr, '#34d399')}
      </table>
      ${renderCtaButton('Open Fulfillment Queue', `${appUrl}/`, '#9333ea')}
    </div>`;

  return dispatchTransactionalEmail({
    templateType: 'seller_order_alert',
    endpoint: 'stripe-webhook:seller_order_alert',
    to: params.to,
    from: 'Nexus Core Orders <orders@thenexuscoreapp.com>',
    subject: `New Order (${totalStr}) — #${params.orderId.slice(0, 8)}`,
    bodyHtml,
    preheader: `You received a new order worth ${totalStr}.`,
    appUrl,
    idempotencyKey: `seller_order_alert:${params.orderId}:${params.to.toLowerCase()}`,
    metadata: { orderId: params.orderId, amountCents: params.amountCents },
  });
}

export async function sendTicketConfirmationEmail(params: {
  to: string;
  showTitle: string;
  showDate?: string;
  venueName?: string;
  city?: string;
  tierName?: string;
  quantity?: number;
  passToken?: string;
  orderId?: string;
  amountCents?: number;
  currency?: string;
  appUrl?: string;
}): Promise<DispatchEmailResult> {
  const appUrl = sanitizeAppUrl(params.appUrl);
  const qty = Math.max(1, Number(params.quantity) || 1);
  const totalStr = params.amountCents ? formatMoney(params.amountCents, params.currency) : '';

  const bodyHtml = `
    <div>
      <div style="font-family: 'SFMono-Regular', Consolas, Menlo, monospace; font-size: 10.5px; font-weight: 700; color: #c084fc; text-transform: uppercase; letter-spacing: 1.6px; margin-bottom: 8px;">TICKET CONFIRMED</div>
      <h1 style="margin: 0 0 10px 0; font-size: 22px; font-weight: 800; color: #ffffff; letter-spacing: -0.3px;">${escapeHtml(params.showTitle)}</h1>
      <p style="margin: 0 0 20px 0; font-size: 14px; color: #a1a1aa; line-height: 1.55;">
        Your admission pass is locked in. Present your QR ticket inside the Nexus Core app (or show this token at the door).
      </p>
      <table border="0" cellpadding="0" cellspacing="0" width="100%" style="background-color: #111116; border: 1px solid #23232e; border-radius: 10px; padding: 6px 18px;">
        ${params.showDate ? renderCardRow('Date', params.showDate) : ''}
        ${params.venueName ? renderCardRow('Venue', params.venueName) : ''}
        ${params.city ? renderCardRow('City', params.city) : ''}
        ${renderCardRow('Tier', params.tierName || 'General Admission')}
        ${renderCardRow('Quantity', String(qty))}
        ${totalStr ? renderCardRow('Total Paid', totalStr, '#34d399') : ''}
        ${params.passToken ? renderCardRow('Pass Token', params.passToken, '#c084fc') : ''}
      </table>
      ${renderCtaButton('Open Ticket Wallet', `${appUrl}/?tab=shows`, '#9333ea')}
    </div>`;

  const idemKey = params.orderId
    ? `ticket_confirmation:${params.orderId}`
    : params.passToken
      ? `ticket_confirmation:token:${params.passToken}`
      : undefined;

  return dispatchTransactionalEmail({
    templateType: 'ticket_confirmation',
    endpoint: 'tickets:confirmation',
    to: params.to,
    from: 'Nexus Core Tickets <tickets@thenexuscoreapp.com>',
    subject: `Ticket Confirmed: ${params.showTitle}`,
    bodyHtml,
    preheader: `Your pass for ${params.showTitle} is confirmed.`,
    appUrl,
    idempotencyKey: idemKey,
    metadata: { showTitle: params.showTitle, orderId: params.orderId, quantity: qty },
  });
}

export async function sendShowRsvpConfirmationEmail(params: {
  to: string;
  showId: string;
  showTitle: string;
  showDate?: string;
  venueName?: string;
  city?: string;
  appUrl?: string;
}): Promise<DispatchEmailResult> {
  const appUrl = sanitizeAppUrl(params.appUrl);
  const bodyHtml = `
    <div>
      <div style="font-family: 'SFMono-Regular', Consolas, Menlo, monospace; font-size: 10.5px; font-weight: 700; color: #c084fc; text-transform: uppercase; letter-spacing: 1.6px; margin-bottom: 8px;">RSVP CONFIRMED</div>
      <h1 style="margin: 0 0 10px 0; font-size: 21px; font-weight: 800; color: #ffffff; letter-spacing: -0.3px;">You're on the list for ${escapeHtml(params.showTitle)}</h1>
      <p style="margin: 0 0 20px 0; font-size: 14px; color: #a1a1aa; line-height: 1.55;">
        We'll send you a reminder before the show so you don't miss doors.
      </p>
      <table border="0" cellpadding="0" cellspacing="0" width="100%" style="background-color: #111116; border: 1px solid #23232e; border-radius: 10px; padding: 6px 18px;">
        ${params.showDate ? renderCardRow('Date', params.showDate) : ''}
        ${params.venueName ? renderCardRow('Venue', params.venueName) : ''}
        ${params.city ? renderCardRow('City', params.city) : ''}
      </table>
      ${renderCtaButton('View Show Details', `${appUrl}/?tab=shows`, '#9333ea')}
    </div>`;

  return dispatchTransactionalEmail({
    templateType: 'show_rsvp_confirmation',
    endpoint: '/api/shows/rsvp',
    to: params.to,
    from: 'Nexus Core Events <events@thenexuscoreapp.com>',
    subject: `RSVP Confirmed: ${params.showTitle}`,
    bodyHtml,
    preheader: `You're saved for ${params.showTitle}.`,
    appUrl,
    idempotencyKey: `rsvp_confirm:${params.showId}:${params.to.toLowerCase()}`,
    metadata: { showId: params.showId, showTitle: params.showTitle },
  });
}

export async function sendShowReminderEmail(params: {
  to: string;
  showId: string;
  showTitle: string;
  showDate?: string;
  venueName?: string;
  city?: string;
  appUrl?: string;
}): Promise<DispatchEmailResult> {
  const appUrl = sanitizeAppUrl(params.appUrl);
  const bodyHtml = `
    <div>
      <div style="font-family: 'SFMono-Regular', Consolas, Menlo, monospace; font-size: 10.5px; font-weight: 700; color: #f59e0b; text-transform: uppercase; letter-spacing: 1.6px; margin-bottom: 8px;">SHOW TOMORROW</div>
      <h1 style="margin: 0 0 10px 0; font-size: 21px; font-weight: 800; color: #ffffff; letter-spacing: -0.3px;">${escapeHtml(params.showTitle)}</h1>
      <p style="margin: 0 0 20px 0; font-size: 14px; color: #a1a1aa; line-height: 1.55;">
        Friendly reminder — your RSVP is coming up soon. Have your pass ready inside Nexus Core.
      </p>
      <table border="0" cellpadding="0" cellspacing="0" width="100%" style="background-color: #111116; border: 1px solid #23232e; border-radius: 10px; padding: 6px 18px;">
        ${params.showDate ? renderCardRow('Date', params.showDate) : ''}
        ${params.venueName ? renderCardRow('Venue', params.venueName) : ''}
        ${params.city ? renderCardRow('City', params.city) : ''}
      </table>
      ${renderCtaButton('Open Show Pass', `${appUrl}/?tab=shows`, '#f59e0b')}
    </div>`;

  return dispatchTransactionalEmail({
    templateType: 'show_reminder_24h',
    endpoint: 'cron:show-reminders-24h',
    to: params.to,
    from: 'Nexus Core Events <events@thenexuscoreapp.com>',
    subject: `Reminder: ${params.showTitle} is Tomorrow`,
    bodyHtml,
    preheader: `${params.showTitle} is coming up tomorrow.`,
    appUrl,
    idempotencyKey: `show_reminder_24h:${params.showId}:${params.to.toLowerCase()}`,
    metadata: { showId: params.showId, showTitle: params.showTitle },
  });
}

export async function sendOrderShippedEmail(params: {
  to: string;
  orderId: string;
  carrier?: string;
  trackingNumber: string;
  trackingUrl?: string;
  sellerName?: string;
  appUrl?: string;
}): Promise<DispatchEmailResult> {
  const appUrl = sanitizeAppUrl(params.appUrl);
  const safeTrackingUrl =
    params.trackingUrl && /^https?:\/\//i.test(params.trackingUrl) ? params.trackingUrl : `${appUrl}/?tab=shop`;

  const bodyHtml = `
    <div>
      <div style="font-family: 'SFMono-Regular', Consolas, Menlo, monospace; font-size: 10.5px; font-weight: 700; color: #c084fc; text-transform: uppercase; letter-spacing: 1.6px; margin-bottom: 8px;">ORDER SHIPPED</div>
      <h1 style="margin: 0 0 10px 0; font-size: 21px; font-weight: 800; color: #ffffff; letter-spacing: -0.3px;">Your order is on the way</h1>
      <p style="margin: 0 0 20px 0; font-size: 14px; color: #a1a1aa; line-height: 1.55;">
        ${escapeHtml(params.sellerName || 'The seller')} has shipped order #${escapeHtml(params.orderId.slice(0, 8))}.
      </p>
      <table border="0" cellpadding="0" cellspacing="0" width="100%" style="background-color: #111116; border: 1px solid #23232e; border-radius: 10px; padding: 6px 18px;">
        ${renderCardRow('Order ID', params.orderId)}
        ${params.carrier ? renderCardRow('Carrier', params.carrier) : ''}
        ${renderCardRow('Tracking #', params.trackingNumber, '#c084fc')}
      </table>
      ${renderCtaButton('Track Package', safeTrackingUrl, '#9333ea')}
    </div>`;

  return dispatchTransactionalEmail({
    templateType: 'order_shipped',
    endpoint: '/api/emails/order-shipped',
    to: params.to,
    from: 'Nexus Core Orders <orders@thenexuscoreapp.com>',
    subject: `Shipped: Order #${params.orderId.slice(0, 8)} (${params.trackingNumber})`,
    bodyHtml,
    preheader: `Tracking #${params.trackingNumber} for your Nexus Core order.`,
    appUrl,
    idempotencyKey: `order_shipped:${params.orderId}:${params.trackingNumber}`,
    metadata: { orderId: params.orderId, carrier: params.carrier, trackingNumber: params.trackingNumber },
  });
}

export async function sendRefundConfirmationEmail(params: {
  to: string;
  chargeId: string;
  amountCents: number;
  currency?: string;
  orderId?: string;
  appUrl?: string;
}): Promise<DispatchEmailResult> {
  const appUrl = sanitizeAppUrl(params.appUrl);
  const amountStr = formatMoney(params.amountCents, params.currency);

  const bodyHtml = `
    <div>
      <div style="font-family: 'SFMono-Regular', Consolas, Menlo, monospace; font-size: 10.5px; font-weight: 700; color: #f59e0b; text-transform: uppercase; letter-spacing: 1.6px; margin-bottom: 8px;">REFUND PROCESSED</div>
      <h1 style="margin: 0 0 10px 0; font-size: 21px; font-weight: 800; color: #ffffff; letter-spacing: -0.3px;">Refund of ${escapeHtml(amountStr)} issued</h1>
      <p style="margin: 0 0 20px 0; font-size: 14px; color: #a1a1aa; line-height: 1.55;">
        Your refund has been initiated and typically appears on your original payment method within 5–10 business days.
      </p>
      <table border="0" cellpadding="0" cellspacing="0" width="100%" style="background-color: #111116; border: 1px solid #23232e; border-radius: 10px; padding: 6px 18px;">
        ${params.orderId ? renderCardRow('Order ID', params.orderId) : ''}
        ${renderCardRow('Reference', params.chargeId)}
        ${renderCardRow('Amount Refunded', amountStr, '#f59e0b')}
      </table>
      ${renderCtaButton('Open Nexus Core', `${appUrl}/`, '#9333ea')}
    </div>`;

  return dispatchTransactionalEmail({
    templateType: 'refund_confirmation',
    endpoint: 'stripe-webhook:charge.refunded',
    to: params.to,
    from: 'Nexus Core Billing <billing@thenexuscoreapp.com>',
    subject: `Refund Processed (${amountStr}) — Nexus Core`,
    bodyHtml,
    preheader: `A refund of ${amountStr} has been issued.`,
    appUrl,
    idempotencyKey: `refund_confirm:${params.chargeId}:${params.amountCents}`,
    metadata: { chargeId: params.chargeId, orderId: params.orderId, amountCents: params.amountCents },
  });
}

export async function sendInvoicePaidEmail(params: {
  to: string;
  invoiceId: string;
  amountCents: number;
  currency?: string;
  planName?: string;
  hostedInvoiceUrl?: string | null;
  appUrl?: string;
}): Promise<DispatchEmailResult> {
  const appUrl = sanitizeAppUrl(params.appUrl);
  const amountStr = formatMoney(params.amountCents, params.currency);
  const ctaUrl =
    params.hostedInvoiceUrl && /^https?:\/\//i.test(params.hostedInvoiceUrl)
      ? params.hostedInvoiceUrl
      : `${appUrl}/`;

  const bodyHtml = `
    <div>
      <div style="font-family: 'SFMono-Regular', Consolas, Menlo, monospace; font-size: 10.5px; font-weight: 700; color: #c084fc; text-transform: uppercase; letter-spacing: 1.6px; margin-bottom: 8px;">PAYMENT RECEIPT</div>
      <h1 style="margin: 0 0 10px 0; font-size: 21px; font-weight: 800; color: #ffffff; letter-spacing: -0.3px;">Invoice paid — ${escapeHtml(amountStr)}</h1>
      <p style="margin: 0 0 20px 0; font-size: 14px; color: #a1a1aa; line-height: 1.55;">
        Your Nexus Core subscription payment succeeded. Thank you for keeping the underground running.
      </p>
      <table border="0" cellpadding="0" cellspacing="0" width="100%" style="background-color: #111116; border: 1px solid #23232e; border-radius: 10px; padding: 6px 18px;">
        ${renderCardRow('Invoice ID', params.invoiceId)}
        ${params.planName ? renderCardRow('Plan', params.planName) : ''}
        ${renderCardRow('Amount Paid', amountStr, '#34d399')}
      </table>
      ${renderCtaButton('View Invoice', ctaUrl, '#9333ea')}
    </div>`;

  return dispatchTransactionalEmail({
    templateType: 'invoice_paid',
    endpoint: 'stripe-webhook:invoice.paid',
    to: params.to,
    from: 'Nexus Core Billing <billing@thenexuscoreapp.com>',
    subject: `Payment Receipt (${amountStr}) — Nexus Core`,
    bodyHtml,
    preheader: `Your invoice (${amountStr}) has been paid.`,
    appUrl,
    idempotencyKey: `invoice_paid:${params.invoiceId}`,
    metadata: { invoiceId: params.invoiceId, amountCents: params.amountCents, planName: params.planName },
  });
}

export async function sendPayoutSettledEmail(params: {
  to: string;
  payoutId: string;
  amountCents: number;
  currency?: string;
  recipientName?: string;
  appUrl?: string;
}): Promise<DispatchEmailResult> {
  const appUrl = sanitizeAppUrl(params.appUrl);
  const amountStr = formatMoney(params.amountCents, params.currency);

  const bodyHtml = `
    <div>
      <div style="font-family: 'SFMono-Regular', Consolas, Menlo, monospace; font-size: 10.5px; font-weight: 700; color: #34d399; text-transform: uppercase; letter-spacing: 1.6px; margin-bottom: 8px;">PAYOUT SETTLED</div>
      <h1 style="margin: 0 0 10px 0; font-size: 21px; font-weight: 800; color: #ffffff; letter-spacing: -0.3px;">${escapeHtml(amountStr)} sent to your account</h1>
      <p style="margin: 0 0 20px 0; font-size: 14px; color: #a1a1aa; line-height: 1.55;">
        ${escapeHtml(params.recipientName || 'Your connected account')} received a settled Stripe payout from Nexus Core.
      </p>
      <table border="0" cellpadding="0" cellspacing="0" width="100%" style="background-color: #111116; border: 1px solid #23232e; border-radius: 10px; padding: 6px 18px;">
        ${renderCardRow('Payout ID', params.payoutId)}
        ${renderCardRow('Amount', amountStr, '#34d399')}
      </table>
      ${renderCtaButton('Open Payout Ledger', `${appUrl}/`, '#9333ea')}
    </div>`;

  return dispatchTransactionalEmail({
    templateType: 'payout_settled',
    endpoint: 'stripe-webhook:payout.paid',
    to: params.to,
    from: 'Nexus Core Payouts <payouts@thenexuscoreapp.com>',
    subject: `Payout Settled: ${amountStr} — Nexus Core`,
    bodyHtml,
    preheader: `Your payout of ${amountStr} has settled.`,
    appUrl,
    idempotencyKey: `payout_paid:${params.payoutId}`,
    metadata: { payoutId: params.payoutId, amountCents: params.amountCents },
  });
}

export async function sendBandClaimEmail(params: {
  event: 'submitted' | 'admin_alert' | 'approved' | 'rejected';
  to: string;
  bandName: string;
  claimId?: string;
  claimantEmail?: string;
  reason?: string;
  appUrl?: string;
}): Promise<DispatchEmailResult> {
  const appUrl = sanitizeAppUrl(params.appUrl);
  const copy = {
    submitted: {
      templateType: 'band_claim_submitted' as const,
      badge: 'CLAIM RECEIVED',
      heading: `We received your claim for ${params.bandName}`,
      body: 'Our moderation team will review your verification details and email you as soon as a decision is made.',
      subject: `Claim Received: ${params.bandName} — Nexus Core`,
      accent: '#a855f7',
    },
    admin_alert: {
      templateType: 'band_claim_admin_alert' as const,
      badge: 'ADMIN REVIEW REQUIRED',
      heading: `New band claim: ${params.bandName}`,
      body: `Claimant ${params.claimantEmail || 'unknown'} submitted a verification request for review.`,
      subject: `[Admin] New Band Claim: ${params.bandName}`,
      accent: '#f59e0b',
    },
    approved: {
      templateType: 'band_claim_approved' as const,
      badge: 'CLAIM APPROVED',
      heading: `You now manage ${params.bandName}`,
      body: 'Your verification claim has been approved. Sign in to Nexus Core to open your band workspace and manage your profile, discography, and store.',
      subject: `Claim Approved: ${params.bandName} — Nexus Core`,
      accent: '#34d399',
    },
    rejected: {
      templateType: 'band_claim_rejected' as const,
      badge: 'CLAIM UPDATE',
      heading: `Update on your claim for ${params.bandName}`,
      body: params.reason
        ? `We were unable to approve your claim at this time: ${params.reason}`
        : 'We were unable to verify your claim with the information provided. Please resubmit with additional proof if you are an official member.',
      subject: `Claim Update: ${params.bandName} — Nexus Core`,
      accent: '#ef4444',
    },
  }[params.event];

  const bodyHtml = `
    <div>
      <div style="font-family: 'SFMono-Regular', Consolas, Menlo, monospace; font-size: 10.5px; font-weight: 700; color: ${copy.accent}; text-transform: uppercase; letter-spacing: 1.6px; margin-bottom: 8px;">${copy.badge}</div>
      <h1 style="margin: 0 0 10px 0; font-size: 21px; font-weight: 800; color: #ffffff; letter-spacing: -0.3px;">${escapeHtml(copy.heading)}</h1>
      <p style="margin: 0 0 20px 0; font-size: 14px; color: #a1a1aa; line-height: 1.55;">
        ${escapeHtml(copy.body)}
      </p>
      ${renderCtaButton('Open Nexus Core', `${appUrl}/`, copy.accent)}
    </div>`;

  return dispatchTransactionalEmail({
    templateType: copy.templateType,
    endpoint: `bands:claim_${params.event}`,
    to: params.to,
    from: 'Nexus Core Claims <claims@thenexuscoreapp.com>',
    subject: copy.subject,
    bodyHtml,
    preheader: copy.heading,
    appUrl,
    idempotencyKey: params.claimId ? `band_claim:${params.event}:${params.claimId}:${params.to.toLowerCase()}` : undefined,
    metadata: { bandName: params.bandName, claimId: params.claimId, event: params.event },
  });
}
