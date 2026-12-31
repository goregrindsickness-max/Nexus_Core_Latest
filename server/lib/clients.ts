import path from 'path';
import fs from 'fs';
import Stripe from 'stripe';
import { Resend } from 'resend';
import { GoogleGenAI, Type } from '@google/genai';
import webpush from 'web-push';
import { getSupabaseService, getVaultSecret } from './supabaseAdmin';

export const uploadsDir = path.join(process.cwd(), 'public', 'uploads');
if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir, { recursive: true });
}

export const dataDir = path.resolve(process.cwd(), 'data');
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

export const SAFE_STATIC_UPLOAD_EXTENSIONS = new Set([
  '.jpg',
  '.jpeg',
  '.png',
  '.webp',
  '.gif',
  '.avif',
  '.mp4',
  '.webm',
  '.mp3',
  '.wav',
  '.ogg',
  '.pdf',
]);

export const INLINE_IMAGE_MIME_TO_EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/avif': 'avif',
};

export const MAX_IMAGE_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB
export const MAX_MEDIA_UPLOAD_BYTES = 50 * 1024 * 1024; // 50 MB

export function validateUploadMagicBytes(buffer: Buffer, ext: string): boolean {
  if (!buffer || buffer.length < 4) return false;
  const cleanExt = ext.toLowerCase().replace(/^\./, '');

  switch (cleanExt) {
    case 'jpg':
    case 'jpeg':
      return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
    case 'png':
      return (
        buffer.length >= 8 &&
        buffer[0] === 0x89 &&
        buffer[1] === 0x50 &&
        buffer[2] === 0x4e &&
        buffer[3] === 0x47 &&
        buffer[4] === 0x0d &&
        buffer[5] === 0x0a &&
        buffer[6] === 0x1a &&
        buffer[7] === 0x0a
      );
    case 'gif': {
      const hdr = buffer.subarray(0, 6).toString('ascii');
      return hdr === 'GIF87a' || hdr === 'GIF89a';
    }
    case 'webp':
      return (
        buffer.length >= 12 &&
        buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
        buffer.subarray(8, 12).toString('ascii') === 'WEBP'
      );
    case 'avif': {
      if (buffer.length < 12) return false;
      const box = buffer.subarray(4, 8).toString('ascii');
      const brand = buffer.subarray(8, Math.min(buffer.length, 32)).toString('ascii');
      return box === 'ftyp' && (brand.includes('avif') || brand.includes('avis') || brand.includes('mif1'));
    }
    case 'mp4':
    case 'm4v':
    case 'm4a':
    case 'mov': {
      if (buffer.length < 8) return false;
      const box = buffer.subarray(4, 8).toString('ascii');
      return ['ftyp', 'moov', 'mdat', 'wide', 'free', 'skip'].includes(box);
    }
    case 'webm':
      return buffer[0] === 0x1a && buffer[1] === 0x45 && buffer[2] === 0xdf && buffer[3] === 0xa3;
    case 'mp3': {
      const id3 = buffer.subarray(0, 3).toString('ascii') === 'ID3';
      const sync = buffer[0] === 0xff && (buffer[1] & 0xe0) === 0xe0;
      return id3 || sync;
    }
    case 'wav':
      return (
        buffer.length >= 12 &&
        buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
        buffer.subarray(8, 12).toString('ascii') === 'WAVE'
      );
    case 'ogg':
      return buffer.subarray(0, 4).toString('ascii') === 'OggS';
    case 'aac':
      return (
        (buffer[0] === 0xff && (buffer[1] === 0xf1 || buffer[1] === 0xf9)) ||
        buffer.subarray(0, 4).toString('ascii') === 'ADIF'
      );
    case 'flac':
      return buffer.subarray(0, 4).toString('ascii') === 'fLaC';
    case 'pdf':
      return buffer.subarray(0, 5).toString('ascii') === '%PDF-';
    default:
      return false;
  }
}

export function decodeValidatedBase64Image(
  dataUrl: string,
  maxBytes = MAX_IMAGE_UPLOAD_BYTES
): { ok: true; buffer: Buffer; ext: string; mimeType: string } | { ok: false; error: string } {
  const matches = String(dataUrl || '').match(/^data:([^;]+);base64,([\s\S]+)$/);
  if (!matches || matches.length !== 3) {
    return { ok: false, error: 'Invalid base64 image data URL.' };
  }
  const mimeType = matches[1].trim().toLowerCase();
  const ext = INLINE_IMAGE_MIME_TO_EXT[mimeType];
  if (!ext) {
    return {
      ok: false,
      error: `Unsupported image MIME type (${mimeType}). Only JPEG, PNG, WebP, GIF, and AVIF are allowed.`,
    };
  }
  const cleanBase64 = matches[2].replace(/\s+/g, '');
  const buffer = Buffer.from(cleanBase64, 'base64');
  if (buffer.length === 0) {
    return { ok: false, error: 'Empty image payload.' };
  }
  if (buffer.length > maxBytes) {
    return {
      ok: false,
      error: `Image exceeds maximum size limit of ${Math.round(maxBytes / (1024 * 1024))}MB.`,
    };
  }
  if (!validateUploadMagicBytes(buffer, ext)) {
    return {
      ok: false,
      error: 'Image file signature does not match declared MIME type.',
    };
  }
  return { ok: true, buffer, ext, mimeType };
}

export async function atomicWriteJsonFile(targetPath: string, data: any): Promise<void> {
  const dir = path.dirname(targetPath);
  if (!fs.existsSync(dir)) {
    await fs.promises.mkdir(dir, { recursive: true });
  }
  const tmpPath = `${targetPath}.${Date.now()}.${Math.random().toString(36).substring(2, 7)}.tmp`;
  const serialized = JSON.stringify(data, null, 2);
  await fs.promises.writeFile(tmpPath, serialized, 'utf8');
  await fs.promises.rename(tmpPath, targetPath);
}

// ============================================================
// STRIPE, RESEND, AND GEMINI CLIENT SINGLETONS
// ============================================================
let stripeClient: Stripe | null = null;
let stripeLastKeyUsed: string | null = null;

export function getStripe(): Stripe | null {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) {
    console.warn('STRIPE_SECRET_KEY is not set. Payment routes will not work.');
    return null;
  }
  if (!stripeClient || stripeLastKeyUsed !== key) {
    stripeClient = new Stripe(key);
    stripeLastKeyUsed = key;
  }
  return stripeClient;
}

export async function getStripeAsync(): Promise<Stripe | null> {
  const key = (await getVaultSecret('stripe_secret_key')) || process.env.STRIPE_SECRET_KEY;
  if (!key) {
    console.warn('STRIPE_SECRET_KEY is not set in Vault or env. Payment routes will not work.');
    return null;
  }
  if (!stripeClient || stripeLastKeyUsed !== key) {
    stripeClient = new Stripe(key);
    stripeLastKeyUsed = key;
  }
  return stripeClient;
}

let resendClient: Resend | null = null;

export function getResendApiKey(): string {
  return String(process.env.RESEND_API_KEY || '').trim();
}

function maskResendApiKey(key: string): string {
  if (!key) return 'Not configured';
  if (key.length <= 10) return '••••';
  return `${key.slice(0, 6)}••••${key.slice(-4)}`;
}

export function getResend(): Resend | null {
  if (!resendClient) {
    const key = getResendApiKey();
    if (!key) {
      console.warn('RESEND_API_KEY is not set. Email notifications will be simulated.');
      return null;
    }
    resendClient = new Resend(key);
  }
  return resendClient;
}

export interface ResendConnectivityResult {
  connected: boolean;
  resend_enabled: boolean;
  apiKeyPresent: boolean;
  apiKeyMasked: string;
  apiKeyLength: number;
  permissionScope: 'full_access' | 'sending_only' | 'unconfigured' | 'invalid';
  domains: any[];
  message: string;
  error?: string;
}

export async function checkResendConnectivity(): Promise<ResendConnectivityResult> {
  const key = getResendApiKey() || (await getVaultSecret('resend_api_key')).trim();
  if (!key) {
    return {
      connected: false,
      resend_enabled: false,
      apiKeyPresent: false,
      apiKeyMasked: 'Not configured',
      apiKeyLength: 0,
      permissionScope: 'unconfigured',
      domains: [],
      message: 'RESEND_API_KEY is not configured; email notifications run in simulated mode.',
    };
  }

  const masked = maskResendApiKey(key);
  try {
    const response = await fetch('https://api.resend.com/domains', {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${key}`,
        'Content-Type': 'application/json',
      },
      signal: AbortSignal.timeout(8000),
    });

    const rawText = await response.text();
    let parsed: any = null;
    try {
      parsed = rawText ? JSON.parse(rawText) : null;
    } catch {
      parsed = { message: rawText };
    }

    if (response.ok) {
      return {
        connected: true,
        resend_enabled: true,
        apiKeyPresent: true,
        apiKeyMasked: masked,
        apiKeyLength: key.length,
        permissionScope: 'full_access',
        domains: Array.isArray(parsed?.data) ? parsed.data : [],
        message: 'Resend API key is valid and connected (full access).',
      };
    }

    const errName = String(parsed?.name || '').toLowerCase();
    const errMessage = String(parsed?.message || '');
    // Sending-only keys are valid for email dispatch but intentionally cannot list domains.
    if (
      response.status === 401 &&
      (errName === 'restricted_api_key' || /only send emails|restricted/i.test(errMessage))
    ) {
      return {
        connected: true,
        resend_enabled: true,
        apiKeyPresent: true,
        apiKeyMasked: masked,
        apiKeyLength: key.length,
        permissionScope: 'sending_only',
        domains: [],
        message: 'Resend sending-only API key is active and ready to dispatch emails.',
      };
    }

    console.warn('[Resend Connectivity Notice]:', response.status, errMessage || errName);
    return {
      connected: false,
      resend_enabled: false,
      apiKeyPresent: true,
      apiKeyMasked: masked,
      apiKeyLength: key.length,
      permissionScope: 'invalid',
      domains: [],
      error: errMessage || `Resend returned HTTP ${response.status}.`,
      message: errMessage || 'Resend API key could not be verified.',
    };
  } catch (err: any) {
    console.warn('[Resend Connectivity Notice]: Network check failed:', err?.message || err);
    return {
      connected: false,
      resend_enabled: false,
      apiKeyPresent: true,
      apiKeyMasked: masked,
      apiKeyLength: key.length,
      permissionScope: 'invalid',
      domains: [],
      error: err?.message || 'Unable to reach Resend API.',
      message: err?.message || 'Unable to reach Resend API.',
    };
  }
}

export async function sendResendEmail(payload: {
  from: string;
  to: string | string[];
  subject: string;
  html: string;
}): Promise<{ data: any; error: any; simulated?: boolean }> {
  const key = getResendApiKey() || (await getVaultSecret('resend_api_key')).trim();
  if (!key) {
    return { data: null, error: null, simulated: true };
  }

  try {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${key}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(12000),
    });

    const rawText = await response.text();
    let parsed: any = null;
    try {
      parsed = rawText ? JSON.parse(rawText) : null;
    } catch {
      parsed = { message: rawText || `Resend HTTP ${response.status}` };
    }

    if (!response.ok) {
      const normalizedError =
        parsed && typeof parsed === 'object'
          ? { statusCode: response.status, ...parsed }
          : { statusCode: response.status, message: String(parsed || 'Resend email dispatch failed') };
      console.warn('[Resend Dispatch Warning]:', response.status, normalizedError.message || normalizedError.name);
      return { data: null, error: normalizedError };
    }

    return { data: parsed, error: null };
  } catch (err: any) {
    console.warn('[Resend Dispatch Warning]: Request failed:', err?.message || err);
    return {
      data: null,
      error: { statusCode: 500, name: 'network_error', message: err?.message || 'Failed to contact Resend API.' },
    };
  }
}

// In-memory Email Dispatch Log Store for Developer Dashboard Diagnostics
export interface EmailLogEntry {
  id: string;
  timestamp: string;
  endpoint: string;
  to: string;
  from: string;
  subject: string;
  status: 'SUCCESS' | 'SIMULATED' | 'FAILED';
  response: any;
}
export const emailLogs: EmailLogEntry[] = [];

export function recordEmailLog(
  endpoint: string,
  to: string,
  from: string,
  subject: string,
  status: 'SUCCESS' | 'SIMULATED' | 'FAILED',
  response: any
) {
  emailLogs.unshift({
    id: Math.random().toString(36).substring(2, 10).toUpperCase(),
    timestamp: new Date().toISOString(),
    endpoint,
    to,
    from,
    subject,
    status,
    response,
  });
  if (emailLogs.length > 50) emailLogs.pop();
}

export function getNexusEmailWrapper(
  bodyHtml: string,
  preheaderText = 'Official update from Nexus Core.',
  appUrl = 'https://thenexuscoreapp.com',
  options?: { badge?: string; accentHex?: string; logoUrl?: string }
): string {
  const safeAppUrl = /^https?:\/\//i.test(String(appUrl || '')) ? String(appUrl).replace(/\/+$/, '') : 'https://thenexuscoreapp.com';
  const badgeText = String(options?.badge || 'OFFICIAL DISPATCH').toUpperCase();
  const explicitLogoUrl = options?.logoUrl && /^https?:\/\//i.test(options.logoUrl) ? options.logoUrl : '';
  const accentHex = options?.accentHex && /^#[0-9a-f]{3,8}$/i.test(options.accentHex) ? options.accentHex : '#a855f7';

  const brandMarkHtml = explicitLogoUrl
    ? `<img src="${explicitLogoUrl}" alt="Nexus Core" width="40" height="40" style="display: block; width: 40px; height: 40px; border-radius: 10px; border: 1px solid rgba(168, 85, 247, 0.35);" />`
    : `<table border="0" cellpadding="0" cellspacing="0" role="presentation" style="border-collapse: separate;">
        <tr>
          <td width="40" height="40" align="center" valign="middle" bgcolor="#151022" style="width: 40px; height: 40px; background: linear-gradient(135deg, #1b1230 0%, #0d0d11 100%); background-color: #151022; border: 1px solid rgba(168, 85, 247, 0.55); border-radius: 10px; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; font-size: 20px; font-weight: 900; color: #f5f3ff; letter-spacing: -0.5px; line-height: 40px;">
            N
          </td>
        </tr>
      </table>`;

  return `
<!DOCTYPE html PUBLIC "-//W3C//DTD XHTML 1.0 Transitional//EN" "http://www.w3.org/TR/xhtml1/DTD/xhtml1-transitional.dtd">
<html xmlns="http://www.w3.org/1999/xhtml" lang="en">
<head>
  <meta http-equiv="Content-Type" content="text/html; charset=UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta name="color-scheme" content="dark" />
  <meta name="supported-color-schemes" content="dark" />
  <title>Nexus Core</title>
</head>
<body style="margin: 0; padding: 0; width: 100% !important; background-color: #070709; color: #e4e4e7; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; -webkit-font-smoothing: antialiased;">
  <!-- Hidden Preheader Text -->
  <div style="display: none; max-height: 0px; overflow: hidden; mso-hide: all;">
    ${preheaderText}&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;
  </div>

  <table border="0" cellpadding="0" cellspacing="0" width="100%" role="presentation" style="background-color: #070709; table-layout: fixed;">
    <tr>
      <td align="center" style="padding: 28px 12px 44px 12px;">
        
        <!-- Main Container Card (600px max) -->
        <table border="0" cellpadding="0" cellspacing="0" width="100%" role="presentation" style="max-width: 580px; background-color: #0d0d11; border: 1px solid #1e1e26; border-radius: 14px; overflow: hidden;">
          
          <!-- Top Accent Bar (Obsidian 2.0 Purple) -->
          <tr>
            <td height="3" style="background: linear-gradient(90deg, #581c87 0%, ${accentHex} 50%, #581c87 100%); background-color: ${accentHex}; font-size: 1px; line-height: 1px;">&nbsp;</td>
          </tr>

          <!-- Brand Header -->
          <tr>
            <td style="padding: 22px 28px; background-color: #0a0a0f; border-bottom: 1px solid #1b1b24;">
              <table border="0" cellpadding="0" cellspacing="0" width="100%" role="presentation">
                <tr>
                  <td align="left" valign="middle">
                    <table border="0" cellpadding="0" cellspacing="0" role="presentation">
                      <tr>
                        <td valign="middle" style="padding-right: 13px;">
                          ${brandMarkHtml}
                        </td>
                        <td valign="middle">
                          <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; font-size: 17px; font-weight: 900; letter-spacing: 2.5px; color: #ffffff; text-transform: uppercase; line-height: 1.15;">
                            NEXUS <span style="color: #c084fc;">CORE</span>
                          </div>
                          <div style="font-family: 'SFMono-Regular', Consolas, 'Liberation Mono', Menlo, monospace; font-size: 9px; font-weight: 600; letter-spacing: 1.6px; color: #71717a; text-transform: uppercase; margin-top: 3px;">
                            UNDERGROUND MUSIC PLATFORM
                          </div>
                        </td>
                      </tr>
                    </table>
                  </td>
                  <td align="right" valign="middle">
                    <span style="display: inline-block; padding: 4px 9px; background-color: rgba(168, 85, 247, 0.12); border: 1px solid rgba(168, 85, 247, 0.32); border-radius: 999px; font-family: 'SFMono-Regular', Consolas, monospace; font-size: 8.5px; font-weight: 700; color: #c084fc; letter-spacing: 1px; text-transform: uppercase; white-space: nowrap;">
                      ${badgeText}
                    </span>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Dynamic Body Content -->
          <tr>
            <td style="padding: 30px 28px; color: #d4d4d8; font-size: 14.5px; line-height: 1.65;">
              ${bodyHtml}
            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td style="padding: 20px 28px; background-color: #09090d; border-top: 1px solid #1b1b24;">
              <table border="0" cellpadding="0" cellspacing="0" width="100%" role="presentation">
                <tr>
                  <td align="left" valign="middle" style="font-family: 'SFMono-Regular', Consolas, monospace; font-size: 10px; color: #52525b; line-height: 1.6;">
                    <strong style="color: #a1a1aa; text-transform: uppercase; letter-spacing: 1.2px;">Nexus Core</strong><br />
                    Automated message &bull; Please do not reply directly to this email.
                  </td>
                  <td align="right" valign="middle" style="font-family: 'SFMono-Regular', Consolas, monospace; font-size: 10px; white-space: nowrap;">
                    <a href="${safeAppUrl}" style="color: #c084fc; text-decoration: none; font-weight: 600;">thenexuscoreapp.com</a>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

        </table>
        <!-- End Main Container Card -->

      </td>
    </tr>
  </table>
</body>
</html>
  `;
}

let geminiClient: GoogleGenAI | null = null;
let geminiLastKeyUsed: string | null = null;
let geminiQuotaExhaustedUntil = 0;

export function isGeminiQuotaOrBillingError(err: any): boolean {
  if (!err) return false;
  const status = err?.status || err?.code || err?.error?.code;
  const msg = String(err?.message || err?.error?.message || err || '').toLowerCase();
  return (
    status === 402 ||
    status === 429 ||
    status === 'RESOURCE_EXHAUSTED' ||
    msg.includes('402') ||
    msg.includes('resource_exhausted') ||
    msg.includes('prepayment credits are depleted') ||
    msg.includes('quota') ||
    msg.includes('billing')
  );
}

export function markGeminiQuotaExhausted(cooldownMs = 10 * 60 * 1000): void {
  geminiQuotaExhaustedUntil = Date.now() + cooldownMs;
}

export async function getGemini(): Promise<GoogleGenAI | null> {
  if (Date.now() < geminiQuotaExhaustedUntil) {
    return null;
  }
  const key = process.env.GEMINI_API_KEY || (await getVaultSecret('gemini_api_key'));
  if (!key) {
    return null;
  }
  if (!geminiClient || geminiLastKeyUsed !== key) {
    geminiClient = new GoogleGenAI({
      apiKey: key,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
    geminiLastKeyUsed = key;
  }
  return geminiClient;
}

// ============================================================
// BLACK BOOK VENUE ENRICHMENT HELPER
// ============================================================
export async function enrichVenueWithBlackBook(venueId: string, venueName: string, city: string, state: string) {
  try {
    const ai = await getGemini();
    const sb = getSupabaseService();
    if (!ai || !sb) return;

    console.log(`[BLACK BOOK AUTO-GROUNDING] Starting background enrichment for ${venueName} (${city}, ${state})...`);
    const prompt = `Search for official venue specs, capacity, address, booking contact, and technical production info for the music venue "${venueName}" in ${city}, ${state}.
Return strict JSON with:
- capacity: integer (estimate if exact not listed, default 300)
- address: street address string
- booking_email: booking email or contact URL
- website: official website URL
- sound_specs: summary of PA / console / stage specs
- load_in_notes: load-in / parking details for touring bands
- talent_buyer: name or company of talent buyer/promoter`;

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: prompt,
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            capacity: { type: Type.INTEGER },
            address: { type: Type.STRING },
            booking_email: { type: Type.STRING },
            website: { type: Type.STRING },
            sound_specs: { type: Type.STRING },
            load_in_notes: { type: Type.STRING },
            talent_buyer: { type: Type.STRING },
          },
        },
      },
    });

    if (response.text) {
      const enriched = JSON.parse(response.text);
      await sb.from('venues').update({
        capacity: enriched.capacity || 300,
        address: enriched.address || null,
        booking_email: enriched.booking_email || null,
        website: enriched.website || null,
        sound_specs: enriched.sound_specs || null,
        load_in_notes: enriched.load_in_notes || null,
        talent_buyer: enriched.talent_buyer || null,
        needs_enrichment: false,
        last_grounded_at: new Date().toISOString(),
      }).eq('id', venueId);
      console.log(`[BLACK BOOK AUTO-GROUNDING] Successfully enriched ${venueName}!`);
    }
  } catch (err: any) {
    if (isGeminiQuotaOrBillingError(err)) {
      markGeminiQuotaExhausted();
      return;
    }
    console.warn(`[BLACK BOOK AUTO-GROUNDING] Notice for ${venueName}:`, err?.message || err);
  }
}

// ============================================================
// WEB PUSH (VAPID) & SHOW RSVP REMINDER ENGINE
// ============================================================
const VAPID_KEYS_FILE = path.join(process.cwd(), 'data', 'vapid_keys.json');
const PUSH_SUBSCRIPTIONS_FILE = path.join(process.cwd(), 'data', 'push_subscriptions.json');

export interface VapidKeyPair {
  publicKey: string;
  privateKey: string;
}

export interface StoredPushSubscription {
  id: string;
  userId?: string;
  userEmail?: string;
  role?: string;
  subscription: webpush.PushSubscription;
  userAgent?: string;
  created_at: string;
  last_used_at: string;
}

let vapidKeysSingleton: VapidKeyPair | null = null;

export async function initVapidKeys(): Promise<VapidKeyPair> {
  if (vapidKeysSingleton) return vapidKeysSingleton;
  try {
    const vaultPrivKey = await getVaultSecret('vapid_private_key');
    if (process.env.VAPID_PUBLIC_KEY && (vaultPrivKey || process.env.VAPID_PRIVATE_KEY)) {
      vapidKeysSingleton = {
        publicKey: process.env.VAPID_PUBLIC_KEY,
        privateKey: vaultPrivKey || process.env.VAPID_PRIVATE_KEY!,
      };
    } else if (fs.existsSync(VAPID_KEYS_FILE)) {
      const raw = fs.readFileSync(VAPID_KEYS_FILE, 'utf-8');
      const parsed = JSON.parse(raw);
      if (parsed.publicKey && parsed.privateKey) {
        vapidKeysSingleton = parsed;
      }
    }
  } catch (e) {
    console.warn('[WEB PUSH] Could not read existing VAPID keys, generating new pair:', e);
  }

  if (!vapidKeysSingleton) {
    const generated = webpush.generateVAPIDKeys();
    try {
      const dir = path.dirname(VAPID_KEYS_FILE);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(VAPID_KEYS_FILE, JSON.stringify(generated, null, 2), 'utf-8');
    } catch (e) {
      console.warn('[WEB PUSH] Could not persist VAPID keys to file:', e);
    }
    vapidKeysSingleton = generated;
  }

  try {
    webpush.setVapidDetails(
      'mailto:dispatch@thenexuscoreapp.com',
      vapidKeysSingleton.publicKey,
      vapidKeysSingleton.privateKey
    );
    console.log('[WEB PUSH] VAPID Web Push gateway initialized successfully.');
  } catch (err) {
    console.error('[WEB PUSH] Failed to configure VAPID details:', err);
  }

  return vapidKeysSingleton;
}

export function getVapidKeys(): VapidKeyPair | null {
  return vapidKeysSingleton;
}

export function readPushSubscriptions(): StoredPushSubscription[] {
  try {
    if (fs.existsSync(PUSH_SUBSCRIPTIONS_FILE)) {
      return JSON.parse(fs.readFileSync(PUSH_SUBSCRIPTIONS_FILE, 'utf-8')) || [];
    }
  } catch (e) {
    console.warn('[WEB PUSH] Could not read subscriptions file:', e);
  }
  return [];
}

export function writePushSubscriptions(subs: StoredPushSubscription[]) {
  try {
    const dir = path.dirname(PUSH_SUBSCRIPTIONS_FILE);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(PUSH_SUBSCRIPTIONS_FILE, JSON.stringify(subs, null, 2), 'utf-8');
  } catch (e) {
    console.warn('[WEB PUSH] Could not write subscriptions file:', e);
  }
}

export async function syncPushSubscriptionToSupabase(entry: StoredPushSubscription) {
  const supabase = getSupabaseService();
  if (!supabase) return;
  try {
    await supabase.from('nexus_notifications').upsert({
      id: `push_sub_${entry.id}`,
      user_id: entry.userId || entry.userEmail || 'anonymous',
      type: 'push_subscription',
      title: 'Web Push Subscription Endpoint',
      message: entry.subscription.endpoint,
      data: entry,
      read: true,
      created_at: entry.created_at,
    }, { onConflict: 'id' });
  } catch (err: any) {
    console.warn('[WEB PUSH SUPABASE SYNC NOTICE]', err?.message || err);
  }
}

export async function deletePushSubscriptionFromSupabase(endpoint: string) {
  const supabase = getSupabaseService();
  if (!supabase) return;
  try {
    await supabase
      .from('nexus_notifications')
      .delete()
      .eq('type', 'push_subscription')
      .eq('message', endpoint);
  } catch (_) {}
}

export async function loadPushSubscriptionsAsync(): Promise<StoredPushSubscription[]> {
  const localSubs = readPushSubscriptions();
  const map = new Map<string, StoredPushSubscription>();
  localSubs.forEach((s) => {
    if (s?.subscription?.endpoint) {
      map.set(s.subscription.endpoint, s);
    }
  });

  const supabase = getSupabaseService();
  if (supabase) {
    try {
      const { data, error } = await supabase
        .from('nexus_notifications')
        .select('data')
        .eq('type', 'push_subscription');

      if (!error && Array.isArray(data)) {
        let addedFromCloud = false;
        data.forEach((row: any) => {
          const entry = row?.data as StoredPushSubscription;
          if (entry?.subscription?.endpoint && !map.has(entry.subscription.endpoint)) {
            map.set(entry.subscription.endpoint, entry);
            addedFromCloud = true;
          }
        });
        if (addedFromCloud) {
          writePushSubscriptions(Array.from(map.values()));
        }
      }
    } catch (_) {}
  }

  return Array.from(map.values());
}

const SHOW_RSVPS_FILE = path.join(process.cwd(), 'data', 'show_rsvps.json');

export interface ShowRsvp {
  id: string;
  show_id: string;
  user_id?: string;
  user_email?: string;
  show_title: string;
  show_date: string;
  venue_name?: string;
  city?: string;
  reminder_sent_24h?: boolean;
  created_at: string;
}

export function readShowRsvps(): ShowRsvp[] {
  try {
    if (fs.existsSync(SHOW_RSVPS_FILE)) {
      return JSON.parse(fs.readFileSync(SHOW_RSVPS_FILE, 'utf-8')) || [];
    }
  } catch (e) {
    console.warn('[SHOW RSVPS] Could not read file:', e);
  }
  return [];
}

export function writeShowRsvps(rsvps: ShowRsvp[]) {
  try {
    const dir = path.dirname(SHOW_RSVPS_FILE);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(SHOW_RSVPS_FILE, JSON.stringify(rsvps, null, 2), 'utf-8');
  } catch (e) {
    console.warn('[SHOW RSVPS] Could not write file:', e);
  }
}

export async function syncRsvpToSupabase(rsvp: ShowRsvp) {
  const supabase = getSupabaseService();
  if (supabase) {
    try {
      await supabase.from('show_rsvps').upsert({
        id: rsvp.id,
        show_id: rsvp.show_id,
        user_id: rsvp.user_id || null,
        user_email: rsvp.user_email || null,
        show_title: rsvp.show_title,
        show_date: rsvp.show_date,
        venue_name: rsvp.venue_name || null,
        city: rsvp.city || null,
        reminder_sent_24h: rsvp.reminder_sent_24h || false,
        created_at: rsvp.created_at,
      }, { onConflict: 'id' });
    } catch (err: any) {
      console.warn('[SHOW RSVPS SUPABASE SYNC NOTICE]', err?.message || err);
    }
  }
}

export async function checkAndSend24hShowReminders() {
  console.log('[SHOW REMINDERS SERVICE] Executing 24h VAPID push reminder check for show RSVPs...');
  let rsvps = readShowRsvps();

  const now = new Date();
  const tomorrow = new Date(now.getTime() + 24 * 60 * 60 * 1000);
  const dayAfterTomorrow = new Date(now.getTime() + 48 * 60 * 60 * 1000);
  const yesterday = new Date(now.getTime() - 24 * 60 * 60 * 1000);
  const tomorrowStr = tomorrow.toISOString().split('T')[0];
  const todayStr = now.toISOString().split('T')[0];
  const minWindowStr = yesterday.toISOString().split('T')[0];
  const maxWindowStr = dayAfterTomorrow.toISOString().split('T')[0];

  const supabase = getSupabaseService();
  if (supabase) {
    try {
      const { data: dbRsvps, error: dbErr } = await supabase
        .from('show_rsvps')
        .select('id, show_id, user_id, user_email, show_title, show_date, venue_name, city, reminder_sent_24h, created_at')
        .eq('reminder_sent_24h', false)
        .gte('show_date', minWindowStr)
        .lte('show_date', maxWindowStr)
        .limit(500);
      if (!dbErr && Array.isArray(dbRsvps)) {
        const map = new Map(rsvps.map((r) => [r.id, r]));
        dbRsvps.forEach((item: any) => {
          const itemKey = item.id || `rsvp_${item.show_id}_${item.user_id || item.user_email || 'anon'}`;
          map.set(itemKey, {
            id: itemKey,
            show_id: String(item.show_id),
            user_id: item.user_id,
            user_email: item.user_email,
            show_title: item.show_title || item.title || 'Live Concert',
            show_date: item.show_date || item.date || todayStr,
            venue_name: item.venue_name || item.venue,
            city: item.city,
            reminder_sent_24h: Boolean(item.reminder_sent_24h),
            created_at: item.created_at || new Date().toISOString(),
          });
        });
        rsvps = Array.from(map.values());
        writeShowRsvps(rsvps);
      }
    } catch (err: any) {
      console.warn('[SHOW REMINDERS SERVICE] Supabase query notice:', err?.message || err);
    }
  }

  let sentCount = 0;
  const { dispatchPushToUsers } = await import('./pushDispatcher');

  for (const rsvp of rsvps) {
    if (rsvp.reminder_sent_24h) continue;

    const rawDateStr = rsvp.show_date || '';
    const cleanDateStr = rawDateStr.split('T')[0];

    let is24hWindow = false;
    if (cleanDateStr === tomorrowStr || cleanDateStr === todayStr) {
      is24hWindow = true;
    } else {
      const showTimeMs = new Date(rawDateStr).getTime();
      if (!isNaN(showTimeMs)) {
        const hoursDiff = (showTimeMs - now.getTime()) / (1000 * 60 * 60);
        if (hoursDiff >= -2 && hoursDiff <= 32) {
          is24hWindow = true;
        }
      }
    }

    if (!is24hWindow) continue;
    if (!rsvp.user_id && !rsvp.user_email) continue;

    const dispatchResult = await dispatchPushToUsers({
      userIds: rsvp.user_id ? [String(rsvp.user_id)] : [],
      userEmails: rsvp.user_email ? [String(rsvp.user_email)] : [],
      title: `🔥 Concert Tomorrow: ${rsvp.show_title}`,
      body: `Reminder: You have an RSVP for ${rsvp.show_title}${rsvp.venue_name ? ` at ${rsvp.venue_name}` : ''}${rsvp.city ? ` (${rsvp.city})` : ''} tomorrow! Your digital pass is ready in your pit list.`,
      tag: `nexus-rsvp-24h-${rsvp.show_id}`,
      data: {
        type: 'show_reminder',
        targetId: String(rsvp.show_id),
        route: '/shows',
        targetTab: 'social',
        category: 'vip_guestlist_access',
        priority: 'P1',
        workspace: 'fan_only',
        showId: String(rsvp.show_id),
        showTitle: rsvp.show_title,
        venueName: rsvp.venue_name || '',
        city: rsvp.city || '',
      },
    });

    const targetedDevices = dispatchResult.delivered + dispatchResult.fcmSkipped;
    let emailedReminder = false;
    if (rsvp.user_email) {
      try {
        const { sendShowReminderEmail } = await import('../services/emailService');
        const emailRes = await sendShowReminderEmail({
          to: String(rsvp.user_email),
          showId: String(rsvp.show_id),
          showTitle: rsvp.show_title,
          showDate: rsvp.show_date,
          venueName: rsvp.venue_name,
          city: rsvp.city,
        });
        emailedReminder = emailRes.status === 'SUCCESS' || emailRes.status === 'SIMULATED';
      } catch (emailErr) {
        console.warn('[SHOW REMINDERS SERVICE] Email fallback warning:', emailErr);
      }
    }

    if (targetedDevices > 0 || emailedReminder) {
      rsvp.reminder_sent_24h = true;
      sentCount++;
      console.log(
        `[SHOW REMINDERS SERVICE SUCCESS] Sent 24h reminder (delivered=${dispatchResult.delivered}, fcmSkipped=${dispatchResult.fcmSkipped}, emailed=${emailedReminder}) for "${rsvp.show_title}" (ID: ${rsvp.show_id})`
      );

      if (targetedDevices > 0) {
        recordEmailLog(
          '/api/push/show-reminders-24h',
          rsvp.user_email || 'fan@nexuscore.app',
          'push-gateway@nexuscore.app',
          `24h Show Push Reminder: ${rsvp.show_title}`,
          'SUCCESS',
          {
            showId: rsvp.show_id,
            venue: rsvp.venue_name,
            devicesNotified: dispatchResult.delivered,
            fcmSkipped: dispatchResult.fcmSkipped,
          }
        );
      }

      if (supabase) {
        try {
          await supabase.from('show_rsvps').update({ reminder_sent_24h: true }).eq('show_id', rsvp.show_id);
        } catch (_) {}
      }
    }
  }

  writeShowRsvps(rsvps);
  return { checked: rsvps.length, remindersSent: sentCount, timestamp: new Date().toISOString() };
}
