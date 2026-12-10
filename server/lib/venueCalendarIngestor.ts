import crypto from 'crypto';
import dns from 'dns';
import net from 'net';
import { Type } from '@google/genai';
import { getGemini } from './clients';
import { KnownBandEntry, normalizeBandToken } from '../routes/bands';

export const MAX_CALENDAR_RESPONSE_BYTES = 2 * 1024 * 1024; // 2 MB
export const MAX_GEMINI_FALLBACK_TEXT_CHARS = 15_000;
export const CALENDAR_FETCH_TIMEOUT_MS = 10_000;
const MAX_REDIRECT_HOPS = 3;

export type CalendarTierUsed =
  | 'tier1_ics'
  | 'tier1_squarespace_json'
  | 'tier2_jsonld'
  | 'tier3_aggregator_jsonld'
  | 'tier4_gemini_fallback'
  | 'none';

export type AggregatorPlatform = 'songkick' | 'bandsintown' | 'dice' | null;

export interface ExtractedCalendarEvent {
  title: string;
  date: string; // YYYY-MM-DD
  doorsTime?: string;
  headliner?: string;
  supportActs: string[];
  ticketUrl?: string;
  description?: string;
  status?: string;
}

export interface TaggedCalendarEvent extends ExtractedCalendarEvent {
  genreBucket: 'extreme_metal' | 'general';
  isHeavyScene: boolean;
  resolvedGenre: string;
  matchedBandIds: string[];
  matchedBandNames: string[];
  externalEventKey: string;
  deterministicShowId: string;
}

export interface CalendarSyncDeps {
  fetchImpl?: typeof fetch;
  dnsLookup?: (
    hostname: string,
    opts: { all: true }
  ) => Promise<Array<{ address: string; family: number }>>;
  getGeminiImpl?: typeof getGemini;
}

export interface CalendarIngestResult {
  sourceUrl: string;
  resolvedFeedUrl: string;
  tierUsed: CalendarTierUsed;
  aggregatorPlatform: AggregatorPlatform;
  events: ExtractedCalendarEvent[];
}

const HEAVY_SCENE_KEYWORDS = [
  'metal',
  'death metal',
  'brutal death',
  'black metal',
  'grindcore',
  'goregrind',
  'slam',
  'thrash',
  'doom',
  'sludge',
  'hardcore',
  'punk',
  'crust',
  'powerviolence',
  'metalcore',
  'deathcore',
  'stoner',
  'd-beat',
  'beatdown',
  'crossover',
  'osdm',
  'dsbm',
  'war metal',
  'noisecore',
];

const NON_METAL_GENERAL_KEYWORDS = [
  'country',
  'pop',
  'jazz',
  'r&b',
  'comedy',
  'stand-up',
  'trivia',
  'karaoke',
  'classical',
  'symphony',
  'acoustic',
  'folk',
  'bluegrass',
  'edm',
  'disco',
];

// ============================================================
// SSRF VALIDATION & SAFE EXTERNAL FETCH
// ============================================================

export function isPrivateOrReservedIp(ip: string): boolean {
  const clean = String(ip || '').trim().toLowerCase();
  if (!clean) return true;

  // Handle IPv4-mapped IPv6 addresses like ::ffff:127.0.0.1
  if (clean.startsWith('::ffff:')) {
    const mappedV4 = clean.slice('::ffff:'.length);
    if (net.isIPv4(mappedV4)) {
      return isPrivateOrReservedIp(mappedV4);
    }
  }

  if (net.isIPv4(clean)) {
    const parts = clean.split('.').map((p) => Number(p));
    if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
      return true;
    }
    const [a, b] = parts;
    if (a === 0) return true; // 0.0.0.0/8
    if (a === 10) return true; // 10.0.0.0/8
    if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
    if (a === 127) return true; // 127.0.0.0/8 loopback
    if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local / cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
    if (a === 192 && b === 0 && parts[2] === 0) return true; // 192.0.0.0/24
    if (a === 192 && b === 168) return true; // 192.168.0.0/16
    if (a === 198 && (b === 18 || b === 19)) return true; // 198.18.0.0/15
    if (a >= 224) return true; // multicast & reserved
    return false;
  }

  if (net.isIPv6(clean)) {
    if (clean === '::' || clean === '::1') return true;
    if (clean.startsWith('fc') || clean.startsWith('fd')) return true; // fc00::/7 ULA
    if (/^fe[89ab]/.test(clean)) return true; // fe80::/10 link-local
    if (clean.startsWith('ff')) return true; // multicast
    return false;
  }

  return true;
}

export async function assertSafeCalendarUrl(
  rawUrl: string,
  deps?: Pick<CalendarSyncDeps, 'dnsLookup'>
): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(String(rawUrl || '').trim());
  } catch {
    throw Object.assign(new Error('Invalid calendar source URL.'), { status: 400 });
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw Object.assign(new Error('Calendar URL must use http:// or https://.'), { status: 400 });
  }

  if (parsed.username || parsed.password) {
    throw Object.assign(new Error('Calendar URL must not include embedded credentials.'), {
      status: 400,
    });
  }

  const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!hostname) {
    throw Object.assign(new Error('Calendar URL hostname is required.'), { status: 400 });
  }

  if (
    hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal') ||
    hostname.endsWith('.localdomain') ||
    hostname === 'metadata.google.internal' ||
    hostname === '0.0.0.0'
  ) {
    throw Object.assign(new Error('Blocked private or internal calendar host.'), { status: 400 });
  }

  if (net.isIP(hostname)) {
    if (isPrivateOrReservedIp(hostname)) {
      throw Object.assign(new Error('Blocked private or reserved IP address.'), { status: 400 });
    }
    return parsed;
  }

  const lookupFn = deps?.dnsLookup || ((h: string, o: { all: true }) => dns.promises.lookup(h, o));
  let records: Array<{ address: string; family: number }>;
  try {
    records = await lookupFn(hostname, { all: true });
  } catch {
    throw Object.assign(new Error(`Unable to resolve calendar host: ${hostname}`), { status: 400 });
  }

  if (!Array.isArray(records) || records.length === 0) {
    throw Object.assign(new Error(`Unable to resolve calendar host: ${hostname}`), { status: 400 });
  }

  for (const rec of records) {
    if (isPrivateOrReservedIp(rec.address)) {
      throw Object.assign(new Error('Calendar host resolved to a private or reserved IP address.'), {
        status: 400,
      });
    }
  }

  return parsed;
}

interface SafeFetchResult {
  url: string;
  status: number;
  ok: boolean;
  contentType: string;
  body: string;
}

async function safeFetchText(
  rawUrl: string,
  deps?: CalendarSyncDeps,
  timeoutMs = CALENDAR_FETCH_TIMEOUT_MS
): Promise<SafeFetchResult> {
  const fetchImpl = deps?.fetchImpl || fetch;
  let currentUrl = (await assertSafeCalendarUrl(rawUrl, deps)).toString();

  for (let hop = 0; hop <= MAX_REDIRECT_HOPS; hop++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetchImpl(currentUrl, {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent': 'NexusCoreCalendarBot/1.0 (+https://nexuscore.app)',
          Accept:
            'text/calendar, application/ld+json, application/json, text/html;q=0.9, */*;q=0.5',
        },
      });

      // Handle redirects manually so each Location target is SSRF-validated
      if (
        response.status >= 300 &&
        response.status < 400 &&
        response.headers.get('location')
      ) {
        if (hop === MAX_REDIRECT_HOPS) {
          throw Object.assign(new Error('Too many redirects while fetching calendar source.'), {
            status: 502,
          });
        }
        const nextUrl = new URL(response.headers.get('location')!, currentUrl).toString();
        currentUrl = (await assertSafeCalendarUrl(nextUrl, deps)).toString();
        continue;
      }

      const contentType = String(response.headers.get('content-type') || '').toLowerCase();
      const contentLength = Number(response.headers.get('content-length') || 0);
      if (contentLength > MAX_CALENDAR_RESPONSE_BYTES) {
        throw Object.assign(new Error('Calendar response exceeds maximum allowed size (2 MB).'), {
          status: 413,
        });
      }

      const text = await response.text();
      if (Buffer.byteLength(text, 'utf8') > MAX_CALENDAR_RESPONSE_BYTES) {
        throw Object.assign(new Error('Calendar response exceeds maximum allowed size (2 MB).'), {
          status: 413,
        });
      }

      return {
        url: currentUrl,
        status: response.status,
        ok: response.ok,
        contentType,
        body: text,
      };
    } finally {
      clearTimeout(timer);
    }
  }

  throw Object.assign(new Error('Failed to fetch calendar source.'), { status: 502 });
}

// ============================================================
// DATE & TEXT NORMALIZATION HELPERS
// ============================================================

export function normalizeEventDate(raw?: string | number | null): string {
  if (raw === null || raw === undefined || raw === '') return '';
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    const ms = raw > 1e12 ? raw : raw * 1000;
    const d = new Date(ms);
    return Number.isNaN(d.getTime()) ? '' : d.toISOString().slice(0, 10);
  }

  const str = String(raw).trim();
  if (!str) return '';

  // YYYY-MM-DD prefix
  const isoMatch = str.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoMatch) {
    return `${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}`;
  }

  // ICS compact format: YYYYMMDD or YYYYMMDDTHHMMSS(Z)
  const icsMatch = str.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2}))?/);
  if (icsMatch) {
    return `${icsMatch[1]}-${icsMatch[2]}-${icsMatch[3]}`;
  }

  const parsed = Date.parse(str);
  if (Number.isFinite(parsed)) {
    return new Date(parsed).toISOString().slice(0, 10);
  }

  return '';
}

function extractTimeFromDateString(raw?: string | null): string | undefined {
  const str = String(raw || '').trim();
  if (!str) return undefined;

  // ISO time: 2026-12-18T19:30:00
  const isoTime = str.match(/T(\d{2}):(\d{2})/);
  if (isoTime) {
    return `${isoTime[1]}:${isoTime[2]}`;
  }

  // ICS time: 20261218T193000
  const icsTime = str.match(/T(\d{2})(\d{2})/);
  if (icsTime) {
    return `${icsTime[1]}:${icsTime[2]}`;
  }

  return undefined;
}

function resolveOptionalUrl(raw?: string | null, baseUrl?: string): string | undefined {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return undefined;
  try {
    const resolved = baseUrl ? new URL(trimmed, baseUrl) : new URL(trimmed);
    if (resolved.protocol === 'http:' || resolved.protocol === 'https:') {
      return resolved.toString();
    }
    return undefined;
  } catch {
    return undefined;
  }
}

function splitLineupFromTitle(title: string): { headliner: string; supportActs: string[] } {
  const cleanTitle = title.trim();
  if (!cleanTitle) return { headliner: '', supportActs: [] };

  // Patterns like "Band A w/ Band B, Band C" or "Band A with Band B + Band C"
  const withSplit = cleanTitle.split(/\s+(?:w\/|with|feat\.?|ft\.?|featuring)\s+/i);
  if (withSplit.length >= 2) {
    const headliner = withSplit[0].trim();
    const rest = withSplit
      .slice(1)
      .join(', ')
      .split(/\s*(?:,|\/|\+|\band\b|&)\s*/i)
      .map((s) => s.trim())
      .filter((s) => s.length > 0 && s.toLowerCase() !== headliner.toLowerCase());
    return { headliner, supportActs: rest };
  }

  // Patterns like "Band A / Band B / Band C"
  if (cleanTitle.includes(' / ')) {
    const parts = cleanTitle
      .split(' / ')
      .map((s) => s.trim())
      .filter(Boolean);
    if (parts.length > 1) {
      return { headliner: parts[0], supportActs: parts.slice(1) };
    }
  }

  return { headliner: cleanTitle, supportActs: [] };
}

function unescapeIcsText(val: string): string {
  return val
    .replace(/\\n/gi, '\n')
    .replace(/\\,/g, ',')
    .replace(/\\;/g, ';')
    .replace(/\\\\/g, '\\')
    .trim();
}

export function stripHtmlToCappedText(
  html: string,
  maxChars = MAX_GEMINI_FALLBACK_TEXT_CHARS
): string {
  const cleaned = String(html || '')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript\b[^>]*>[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<svg\b[^>]*>[\s\S]*?<\/svg>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/\s+/g, ' ')
    .trim();

  return cleaned.slice(0, Math.max(1, maxChars));
}

// ============================================================
// TIER 1: iCAL / ICS & SQUARESPACE JSON PARSERS
// ============================================================

export function parseIcsEvents(icsText: string, baseUrl?: string): ExtractedCalendarEvent[] {
  const raw = String(icsText || '');
  if (!raw.includes('BEGIN:VEVENT')) return [];

  // RFC 5545 line unfolding: CRLF/LF followed by single space or tab
  const unfolded = raw.replace(/\r?\n[ \t]/g, '');
  const blocks = unfolded.split(/BEGIN:VEVENT/i).slice(1);
  const events: ExtractedCalendarEvent[] = [];

  for (const block of blocks) {
    const endIdx = block.search(/END:VEVENT/i);
    const body = endIdx >= 0 ? block.slice(0, endIdx) : block;
    const lines = body.split(/\r?\n/);

    let summary = '';
    let dtStart = '';
    let description = '';
    let url = '';
    let status = '';

    for (const line of lines) {
      const colonIdx = line.indexOf(':');
      if (colonIdx <= 0) continue;
      const keyPart = line.slice(0, colonIdx).toUpperCase();
      const keyName = keyPart.split(';')[0].trim();
      const value = line.slice(colonIdx + 1).trim();

      if (keyName === 'SUMMARY' && !summary) summary = unescapeIcsText(value);
      else if (keyName === 'DTSTART' && !dtStart) dtStart = value;
      else if (keyName === 'DESCRIPTION' && !description) description = unescapeIcsText(value);
      else if (keyName === 'URL' && !url) url = value;
      else if (keyName === 'STATUS' && !status) status = value.toUpperCase();
    }

    if (status === 'CANCELLED') continue;
    const date = normalizeEventDate(dtStart);
    if (!summary || !date) continue;

    const { headliner, supportActs } = splitLineupFromTitle(summary);
    events.push({
      title: summary,
      date,
      doorsTime: extractTimeFromDateString(dtStart),
      headliner: headliner || summary,
      supportActs,
      ticketUrl: resolveOptionalUrl(url, baseUrl),
      description: description || undefined,
      status: status || 'Scheduled',
    });
  }

  return events;
}

export function parseSquarespaceJsonEvents(
  jsonTextOrObj: string | Record<string, any>,
  baseUrl?: string
): ExtractedCalendarEvent[] {
  let data: any = jsonTextOrObj;
  if (typeof jsonTextOrObj === 'string') {
    try {
      data = JSON.parse(jsonTextOrObj);
    } catch {
      return [];
    }
  }
  if (!data || typeof data !== 'object') return [];

  const candidateLists: any[][] = [];
  if (Array.isArray(data.upcoming)) candidateLists.push(data.upcoming);
  if (Array.isArray(data.items)) candidateLists.push(data.items);
  if (Array.isArray(data.events)) candidateLists.push(data.events);
  if (Array.isArray(data.collection?.items)) candidateLists.push(data.collection.items);

  const rawItems = candidateLists.find((arr) => arr.length > 0) || [];
  const events: ExtractedCalendarEvent[] = [];

  for (const item of rawItems) {
    if (!item || typeof item !== 'object') continue;
    const title = String(item.title || item.name || '').trim();
    const date = normalizeEventDate(item.startDate ?? item.start_date ?? item.publishOn);
    if (!title || !date) continue;

    const { headliner, supportActs } = splitLineupFromTitle(title);
    const ticketUrl = resolveOptionalUrl(
      item.sourceUrl || item.ticketUrl || item.fullUrl || item.url,
      baseUrl
    );
    const doorsTime =
      typeof item.startDate === 'number'
        ? new Date(item.startDate > 1e12 ? item.startDate : item.startDate * 1000)
            .toISOString()
            .slice(11, 16)
        : extractTimeFromDateString(String(item.startDate || ''));

    events.push({
      title,
      date,
      doorsTime,
      headliner: headliner || title,
      supportActs,
      ticketUrl,
      description: stripHtmlToCappedText(String(item.excerpt || item.description || ''), 500) || undefined,
      status: 'Scheduled',
    });
  }

  return events;
}

// ============================================================
// TIER 2 & TIER 3: SCHEMA.ORG JSON-LD & AGGREGATOR EXTRACTORS
// ============================================================

export function detectAggregatorPlatform(rawUrl: string): AggregatorPlatform {
  try {
    const host = new URL(rawUrl).hostname.toLowerCase();
    if (host === 'songkick.com' || host.endsWith('.songkick.com')) return 'songkick';
    if (host === 'bandsintown.com' || host.endsWith('.bandsintown.com')) return 'bandsintown';
    if (host === 'dice.fm' || host.endsWith('.dice.fm')) return 'dice';
    return null;
  } catch {
    return null;
  }
}

function isEventSchemaType(rawType: any): boolean {
  const types = Array.isArray(rawType) ? rawType : [rawType];
  return types.some((t) => {
    const norm = String(t || '')
      .toLowerCase()
      .replace(/^https?:\/\/schema\.org\//, '')
      .trim();
    return norm === 'musicevent' || norm === 'event' || norm === 'festival';
  });
}

function extractPerformerNames(performerField: any): string[] {
  if (!performerField) return [];
  const items = Array.isArray(performerField) ? performerField : [performerField];
  const names: string[] = [];
  for (const p of items) {
    if (typeof p === 'string' && p.trim()) {
      names.push(p.trim());
    } else if (p && typeof p === 'object' && typeof p.name === 'string' && p.name.trim()) {
      names.push(p.name.trim());
    }
  }
  return Array.from(new Set(names));
}

function extractOfferUrl(offersField: any, fallbackUrl: any, baseUrl?: string): string | undefined {
  const candidates: any[] = [];
  if (Array.isArray(offersField)) {
    for (const o of offersField) {
      if (o?.url) candidates.push(o.url);
    }
  } else if (offersField && typeof offersField === 'object' && offersField.url) {
    candidates.push(offersField.url);
  }
  if (fallbackUrl) candidates.push(fallbackUrl);

  for (const c of candidates) {
    const resolved = resolveOptionalUrl(String(c), baseUrl);
    if (resolved) return resolved;
  }
  return undefined;
}

function collectJsonLdEventNodes(node: any, out: any[], depth = 0): void {
  if (!node || depth > 12) return;
  if (Array.isArray(node)) {
    for (const item of node) {
      collectJsonLdEventNodes(item, out, depth + 1);
    }
    return;
  }
  if (typeof node !== 'object') return;

  if (isEventSchemaType(node['@type'])) {
    out.push(node);
  }
  if (Array.isArray(node['@graph'])) {
    collectJsonLdEventNodes(node['@graph'], out, depth + 1);
  }
  if (Array.isArray(node.itemListElement)) {
    for (const el of node.itemListElement) {
      collectJsonLdEventNodes(el?.item || el, out, depth + 1);
    }
  }
  if (Array.isArray(node.event)) {
    collectJsonLdEventNodes(node.event, out, depth + 1);
  }
  if (Array.isArray(node.events)) {
    collectJsonLdEventNodes(node.events, out, depth + 1);
  }
}

export function parseJsonLdEvents(html: string, baseUrl?: string): ExtractedCalendarEvent[] {
  const scriptRegex =
    /<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  const eventNodes: any[] = [];
  let match: RegExpExecArray | null;

  while ((match = scriptRegex.exec(html)) !== null) {
    const rawJson = (match[1] || '').trim();
    if (!rawJson) continue;
    try {
      const parsed = JSON.parse(rawJson);
      collectJsonLdEventNodes(parsed, eventNodes);
    } catch {
      // Skip malformed JSON-LD block and keep scanning others
    }
  }

  const events: ExtractedCalendarEvent[] = [];
  for (const node of eventNodes) {
    const statusRaw = String(node.eventStatus || '').toLowerCase();
    if (statusRaw.includes('cancelled') || statusRaw.includes('canceled')) continue;

    const title = String(node.name || '').trim();
    const date = normalizeEventDate(node.startDate);
    if (!title || !date) continue;

    const performers = extractPerformerNames(node.performer || node.performers);
    let headliner = performers[0] || '';
    let supportActs = performers.slice(1);
    if (!headliner) {
      const split = splitLineupFromTitle(title);
      headliner = split.headliner || title;
      supportActs = split.supportActs;
    }

    const doorsTime =
      extractTimeFromDateString(node.doorTime) || extractTimeFromDateString(node.startDate);
    const ticketUrl = extractOfferUrl(node.offers, node.url, baseUrl);
    const description =
      typeof node.description === 'string'
        ? stripHtmlToCappedText(node.description, 500)
        : undefined;

    events.push({
      title,
      date,
      doorsTime,
      headliner,
      supportActs,
      ticketUrl,
      description,
      status: 'Scheduled',
    });
  }

  return events;
}

// ============================================================
// TIER 4: GEMINI TEXT EXTRACTION FALLBACK
// ============================================================

export async function extractEventsWithGeminiFallback(
  html: string,
  venueName: string,
  baseUrl: string,
  deps?: Pick<CalendarSyncDeps, 'getGeminiImpl'>
): Promise<ExtractedCalendarEvent[]> {
  const plainText = stripHtmlToCappedText(html, MAX_GEMINI_FALLBACK_TEXT_CHARS);
  if (!plainText || plainText.length < 20) return [];

  const getGeminiFn = deps?.getGeminiImpl || getGemini;
  const ai = await getGeminiFn();
  if (!ai) {
    return [];
  }

  const currentYear = new Date().getFullYear();
  const prompt = `Extract all upcoming live music concerts/events listed on this venue calendar page for "${venueName}" (${baseUrl}).
Convert every date to YYYY-MM-DD (assume ${currentYear} if the year is omitted).
Return ONLY real scheduled events from the text below. Do not invent events.

PAGE TEXT:
${plainText}`;

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: prompt,
    config: {
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          events: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                title: { type: Type.STRING },
                date: { type: Type.STRING, description: 'YYYY-MM-DD' },
                doorsTime: { type: Type.STRING },
                headliner: { type: Type.STRING },
                supportActs: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                },
                ticketUrl: { type: Type.STRING },
              },
              required: ['title', 'date'],
            },
          },
        },
        required: ['events'],
      },
    },
  });

  const parsed = JSON.parse(response.text || '{}');
  const rawEvents = Array.isArray(parsed.events) ? parsed.events : [];
  const results: ExtractedCalendarEvent[] = [];

  for (const evt of rawEvents) {
    const title = String(evt?.title || evt?.headliner || '').trim();
    const date = normalizeEventDate(evt?.date);
    if (!title || !date) continue;

    const headliner = String(evt?.headliner || '').trim() || splitLineupFromTitle(title).headliner;
    const supportActs = Array.isArray(evt?.supportActs)
      ? evt.supportActs.map((s: any) => String(s || '').trim()).filter(Boolean)
      : [];

    results.push({
      title,
      date,
      doorsTime: typeof evt?.doorsTime === 'string' && evt.doorsTime.trim() ? evt.doorsTime.trim() : undefined,
      headliner: headliner || title,
      supportActs,
      ticketUrl: resolveOptionalUrl(evt?.ticketUrl, baseUrl),
      status: 'Scheduled',
    });
  }

  return results;
}

// ============================================================
// 4-TIER ORCHESTRATOR
// ============================================================

function discoverAlternateIcsUrl(html: string, baseUrl: string): string | null {
  const linkMatch = html.match(
    /<link\b[^>]*type=["']text\/calendar["'][^>]*href=["']([^"']+)["'][^>]*>/i
  ) || html.match(
    /<link\b[^>]*href=["']([^"']+)["'][^>]*type=["']text\/calendar["'][^>]*>/i
  );
  if (linkMatch?.[1]) {
    return resolveOptionalUrl(linkMatch[1], baseUrl) || null;
  }
  return null;
}

function buildProbeUrl(baseUrl: string, paramKey: string, paramValue: string): string {
  const u = new URL(baseUrl);
  u.searchParams.set(paramKey, paramValue);
  return u.toString();
}

export async function ingestVenueCalendar(
  sourceUrl: string,
  venueName: string,
  deps?: CalendarSyncDeps
): Promise<CalendarIngestResult> {
  const validatedUrl = await assertSafeCalendarUrl(sourceUrl, deps);
  const normalizedUrl = validatedUrl.toString();
  const aggregatorPlatform = detectAggregatorPlatform(normalizedUrl);

  const primaryRes = await safeFetchText(normalizedUrl, deps);
  if (!primaryRes.ok) {
    throw Object.assign(
      new Error(`Calendar source returned HTTP ${primaryRes.status}.`),
      { status: 502 }
    );
  }

  const lowerUrl = primaryRes.url.toLowerCase();
  const isDirectIcs =
    lowerUrl.endsWith('.ics') ||
    lowerUrl.includes('ical=1') ||
    primaryRes.contentType.includes('text/calendar') ||
    primaryRes.body.trimStart().startsWith('BEGIN:VCALENDAR');

  // --- TIER 1 (Direct iCal / ICS) ---
  if (isDirectIcs) {
    const icsEvents = parseIcsEvents(primaryRes.body, primaryRes.url);
    return {
      sourceUrl: normalizedUrl,
      resolvedFeedUrl: primaryRes.url,
      tierUsed: icsEvents.length > 0 ? 'tier1_ics' : 'none',
      aggregatorPlatform,
      events: icsEvents,
    };
  }

  // --- TIER 1 (Direct Squarespace / JSON feed) ---
  const isDirectJson =
    primaryRes.contentType.includes('application/json') ||
    validatedUrl.searchParams.get('format') === 'json';
  if (isDirectJson) {
    const sqEvents = parseSquarespaceJsonEvents(primaryRes.body, primaryRes.url);
    if (sqEvents.length > 0) {
      return {
        sourceUrl: normalizedUrl,
        resolvedFeedUrl: primaryRes.url,
        tierUsed: 'tier1_squarespace_json',
        aggregatorPlatform,
        events: sqEvents,
      };
    }
  }

  // --- TIER 3 (Songkick / Bandsintown / Dice Public Venue Pages) ---
  if (aggregatorPlatform) {
    const aggEvents = parseJsonLdEvents(primaryRes.body, primaryRes.url);
    if (aggEvents.length > 0) {
      return {
        sourceUrl: normalizedUrl,
        resolvedFeedUrl: primaryRes.url,
        tierUsed: 'tier3_aggregator_jsonld',
        aggregatorPlatform,
        events: aggEvents,
      };
    }
  }

  // --- TIER 1 PROBES (WordPress /?ical=1, <link type="text/calendar">, Squarespace ?format=json) ---
  if (!aggregatorPlatform) {
    const altIcsUrl = discoverAlternateIcsUrl(primaryRes.body, primaryRes.url);
    const looksLikeWordPress =
      /wp-content|tribe-events|the-events-calendar|ical=1/i.test(primaryRes.body);
    const looksLikeSquarespace =
      /static1\.squarespace\.com|squarespace\.com|sqs-block/i.test(primaryRes.body);

    const icsCandidates: string[] = [];
    if (altIcsUrl) icsCandidates.push(altIcsUrl);
    if (looksLikeWordPress) {
      icsCandidates.push(buildProbeUrl(primaryRes.url, 'ical', '1'));
    }

    for (const candidateUrl of Array.from(new Set(icsCandidates))) {
      try {
        const probeRes = await safeFetchText(candidateUrl, deps, 6_000);
        if (
          probeRes.ok &&
          (probeRes.contentType.includes('text/calendar') ||
            probeRes.body.includes('BEGIN:VEVENT'))
        ) {
          const icsEvents = parseIcsEvents(probeRes.body, probeRes.url);
          if (icsEvents.length > 0) {
            return {
              sourceUrl: normalizedUrl,
              resolvedFeedUrl: probeRes.url,
              tierUsed: 'tier1_ics',
              aggregatorPlatform: null,
              events: icsEvents,
            };
          }
        }
      } catch {
        // Ignore probe failures and continue down tiers
      }
    }

    if (looksLikeSquarespace) {
      try {
        const sqUrl = buildProbeUrl(primaryRes.url, 'format', 'json');
        const probeRes = await safeFetchText(sqUrl, deps, 6_000);
        if (probeRes.ok) {
          const sqEvents = parseSquarespaceJsonEvents(probeRes.body, primaryRes.url);
          if (sqEvents.length > 0) {
            return {
              sourceUrl: normalizedUrl,
              resolvedFeedUrl: probeRes.url,
              tierUsed: 'tier1_squarespace_json',
              aggregatorPlatform: null,
              events: sqEvents,
            };
          }
        }
      } catch {
        // Continue to Tier 2
      }
    }
  }

  // --- TIER 2 (Schema.org JSON-LD MusicEvent / Event) ---
  const jsonLdEvents = parseJsonLdEvents(primaryRes.body, primaryRes.url);
  if (jsonLdEvents.length > 0) {
    return {
      sourceUrl: normalizedUrl,
      resolvedFeedUrl: primaryRes.url,
      tierUsed: aggregatorPlatform ? 'tier3_aggregator_jsonld' : 'tier2_jsonld',
      aggregatorPlatform,
      events: jsonLdEvents,
    };
  }

  // --- TIER 4 (Gemini Text Extraction Fallback, capped at 15,000 chars) ---
  const geminiEvents = await extractEventsWithGeminiFallback(
    primaryRes.body,
    venueName,
    primaryRes.url,
    deps
  );

  return {
    sourceUrl: normalizedUrl,
    resolvedFeedUrl: primaryRes.url,
    tierUsed: geminiEvents.length > 0 ? 'tier4_gemini_fallback' : 'none',
    aggregatorPlatform,
    events: geminiEvents,
  };
}

// ============================================================
// HEAVY-FIRST TAGGING & DETERMINISTIC IDEMPOTENT KEYING
// ============================================================

export function buildExternalEventKey(
  venueId: string,
  eventDate: string,
  title: string
): string {
  const normVenue = String(venueId || '').trim().toLowerCase();
  const normDate = normalizeEventDate(eventDate) || String(eventDate || '').trim();
  const normTitle = String(title || '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 96);
  return `${normVenue}::${normDate}::${normTitle || 'event'}`;
}

export function buildDeterministicCalendarShowId(externalEventKey: string): string {
  const hash = crypto
    .createHash('sha256')
    .update(externalEventKey)
    .digest('hex')
    .slice(0, 24);
  return `vcal_${hash}`;
}

function classifyHeavyGenreLabel(rawText: string): string {
  const lower = rawText.toLowerCase();
  if (/brutal\s*death|bdm/.test(lower)) return 'Brutal Death Metal';
  if (/slam/.test(lower)) return 'Slam';
  if (/tech(nical)?\s*death/.test(lower)) return 'Technical Death';
  if (/death\s*metal|deathcore|osdm/.test(lower)) return 'Death Metal';
  if (/black\s*metal|dsbm|war\s*metal|blackened/.test(lower)) return 'Black Metal';
  if (/grind(core)?|goregrind|mince|powerviolence/.test(lower)) return 'Grindcore';
  if (/doom|sludge|stoner|drone/.test(lower)) return 'Doom / Sludge';
  if (/thrash|speed\s*metal|crossover/.test(lower)) return 'Thrash';
  if (/hardcore|punk|crust|d-beat|beatdown/.test(lower)) return 'Hardcore / Punk';
  return 'Death Metal';
}

function isHeavyKeywordMatch(text: string): boolean {
  const lower = String(text || '').toLowerCase();
  return HEAVY_SCENE_KEYWORDS.some((kw) => lower.includes(kw));
}

function isGeneralNonMetalGenre(genre?: string | null): boolean {
  const lower = String(genre || '').toLowerCase();
  if (!lower) return false;
  if (isHeavyKeywordMatch(lower)) return false;
  return NON_METAL_GENERAL_KEYWORDS.some((kw) => lower.includes(kw));
}

/**
 * Cross-checks extracted performer names against public.bands and heavy-scene keywords.
 * Tags heavy/metal shows as genre_bucket = 'extreme_metal' and all other venue events as 'general'
 * so no venue event is dropped while preserving extreme-metal-first sorting.
 */
export function tagCalendarEventsForVenue(
  venueId: string,
  events: ExtractedCalendarEvent[],
  knownBands: KnownBandEntry[]
): TaggedCalendarEvent[] {
  const exactBandMap = new Map<string, KnownBandEntry>();
  for (const band of knownBands) {
    if (band.normalizedName && !exactBandMap.has(band.normalizedName)) {
      exactBandMap.set(band.normalizedName, band);
    }
  }

  const dedupedByKey = new Map<string, TaggedCalendarEvent>();

  for (const evt of events) {
    const cleanDate = normalizeEventDate(evt.date);
    const cleanTitle = String(evt.title || evt.headliner || '').trim();
    if (!cleanDate || !cleanTitle) continue;

    const performerTokens = [
      evt.headliner,
      ...(Array.isArray(evt.supportActs) ? evt.supportActs : []),
    ]
      .map((name) => normalizeBandToken(name))
      .filter(Boolean);

    const normalizedTitle = normalizeBandToken(cleanTitle);
    const matchedBands: KnownBandEntry[] = [];
    const seenBandIds = new Set<string>();

    // Exact performer match against public.bands
    for (const token of performerTokens) {
      const hit = exactBandMap.get(token);
      if (hit && !seenBandIds.has(hit.id || hit.normalizedName)) {
        seenBandIds.add(hit.id || hit.normalizedName);
        matchedBands.push(hit);
      }
    }

    // Substring word-boundary check in title for known bands (4+ chars to prevent false positives)
    if (matchedBands.length === 0 && normalizedTitle) {
      for (const band of knownBands) {
        if (band.normalizedName.length < 4) continue;
        const paddedTitle = ` ${normalizedTitle} `;
        const paddedBand = ` ${band.normalizedName} `;
        if (paddedTitle.includes(paddedBand)) {
          if (!seenBandIds.has(band.id || band.normalizedName)) {
            seenBandIds.add(band.id || band.normalizedName);
            matchedBands.push(band);
          }
        }
      }
    }

    const combinedBandGenres = matchedBands.map((b) => b.genre).filter(Boolean).join(' ');
    const fullHaystack = [
      cleanTitle,
      evt.headliner || '',
      ...(evt.supportActs || []),
      evt.description || '',
      combinedBandGenres,
    ].join(' ');

    const matchedKnownHeavyBand = matchedBands.some(
      (b) => !isGeneralNonMetalGenre(b.genre)
    );
    const keywordHeavyMatch = isHeavyKeywordMatch(fullHaystack);
    const isHeavyScene = matchedKnownHeavyBand || keywordHeavyMatch;

    const genreBucket: 'extreme_metal' | 'general' = isHeavyScene ? 'extreme_metal' : 'general';
    const resolvedGenre = isHeavyScene
      ? classifyHeavyGenreLabel(`${combinedBandGenres} ${fullHaystack}`)
      : matchedBands[0]?.genre || 'Live Music';

    const externalEventKey = buildExternalEventKey(venueId, cleanDate, cleanTitle);
    const deterministicShowId = buildDeterministicCalendarShowId(externalEventKey);

    if (!dedupedByKey.has(externalEventKey)) {
      dedupedByKey.set(externalEventKey, {
        ...evt,
        title: cleanTitle,
        date: cleanDate,
        headliner: evt.headliner || cleanTitle,
        supportActs: Array.isArray(evt.supportActs) ? evt.supportActs : [],
        genreBucket,
        isHeavyScene,
        resolvedGenre,
        matchedBandIds: matchedBands.map((b) => b.id).filter(Boolean),
        matchedBandNames: matchedBands.map((b) => b.name),
        externalEventKey,
        deterministicShowId,
      });
    }
  }

  return Array.from(dedupedByKey.values());
}
