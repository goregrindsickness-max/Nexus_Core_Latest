import type { Band, GuestListItem, GuestPassTier, Show } from '../types';

export const MASTER_VIP_LIST_ID = '__master_vip__';
export const DEFAULT_COMP_ALLOTMENT_CAP = 20;

export type CanonicalGuestPassTier = 'COMP' | 'VIP / AAA' | 'PRESS / PHOTO' | 'CREW';

export interface GuestTierMeta {
  key: CanonicalGuestPassTier;
  label: string;
  shortLabel: string;
  railClass: string;
  pillClass: string;
  activeButtonClass: string;
  inactiveButtonClass: string;
}

export const GUEST_TIER_ORDER: CanonicalGuestPassTier[] = [
  'COMP',
  'VIP / AAA',
  'PRESS / PHOTO',
  'CREW',
];

export const GUEST_TIER_META: Record<CanonicalGuestPassTier, GuestTierMeta> = {
  COMP: {
    key: 'COMP',
    label: 'COMP',
    shortLabel: 'COMP',
    railClass: 'bg-emerald-400 shadow-[0_0_10px_rgba(16,185,129,0.55)]',
    pillClass: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40',
    activeButtonClass:
      'bg-emerald-500/20 text-emerald-200 border-emerald-400/70 shadow-[0_0_14px_rgba(16,185,129,0.22)]',
    inactiveButtonClass:
      'bg-[#0b0e15] text-zinc-400 border-zinc-800 hover:border-emerald-500/40 hover:text-emerald-300',
  },
  'VIP / AAA': {
    key: 'VIP / AAA',
    label: 'VIP / AAA',
    shortLabel: 'VIP / AAA',
    railClass: 'bg-purple-400 shadow-[0_0_10px_rgba(168,85,247,0.6)]',
    pillClass: 'bg-purple-500/15 text-purple-300 border-purple-500/40',
    activeButtonClass:
      'bg-purple-500/20 text-purple-200 border-purple-400/70 shadow-[0_0_14px_rgba(168,85,247,0.25)]',
    inactiveButtonClass:
      'bg-[#0b0e15] text-zinc-400 border-zinc-800 hover:border-purple-500/40 hover:text-purple-300',
  },
  'PRESS / PHOTO': {
    key: 'PRESS / PHOTO',
    label: 'PRESS / PHOTO',
    shortLabel: 'PRESS',
    railClass: 'bg-cyan-400 shadow-[0_0_10px_rgba(6,182,212,0.55)]',
    pillClass: 'bg-cyan-500/15 text-cyan-300 border-cyan-500/40',
    activeButtonClass:
      'bg-cyan-500/20 text-cyan-200 border-cyan-400/70 shadow-[0_0_14px_rgba(6,182,212,0.22)]',
    inactiveButtonClass:
      'bg-[#0b0e15] text-zinc-400 border-zinc-800 hover:border-cyan-500/40 hover:text-cyan-300',
  },
  CREW: {
    key: 'CREW',
    label: 'CREW',
    shortLabel: 'CREW',
    railClass: 'bg-amber-400 shadow-[0_0_10px_rgba(245,158,11,0.55)]',
    pillClass: 'bg-amber-500/15 text-amber-300 border-amber-500/40',
    activeButtonClass:
      'bg-amber-500/20 text-amber-200 border-amber-400/70 shadow-[0_0_14px_rgba(245,158,11,0.22)]',
    inactiveButtonClass:
      'bg-[#0b0e15] text-zinc-400 border-zinc-800 hover:border-amber-500/40 hover:text-amber-300',
  },
};

export function normalizeGuestPassTier(tier?: GuestPassTier | string | null): CanonicalGuestPassTier {
  const raw = String(tier || '').trim().toUpperCase();
  if (raw === 'VIP / AAA' || raw === 'VIP' || raw === 'AAA') return 'VIP / AAA';
  if (raw === 'PRESS / PHOTO' || raw === 'PRESS' || raw === 'MEDIA' || raw === 'PHOTO') {
    return 'PRESS / PHOTO';
  }
  if (raw === 'CREW') return 'CREW';
  return 'COMP';
}

export function resolveGuestListBandScopeKey(activeBandId?: string): string {
  const clean = String(activeBandId || '').trim();
  return clean ? `band_${clean}` : 'default';
}

export function getScopedMasterVipStorageKey(activeBandId?: string): string {
  return `nexus_core_guestlist_master_vip_${resolveGuestListBandScopeKey(activeBandId)}`;
}

export function getScopedShowGuestlistsStorageKey(activeBandId?: string): string {
  return `nexus_core_guestlists_${resolveGuestListBandScopeKey(activeBandId)}`;
}

export function getScopedCompCapStorageKey(activeBandId?: string): string {
  return `nexus_core_guestlist_caps_${resolveGuestListBandScopeKey(activeBandId)}`;
}

export function filterGuestsForBand(
  guests: GuestListItem[] | undefined | null,
  activeBandId?: string
): GuestListItem[] {
  if (!Array.isArray(guests)) return [];
  const cleanBandId = String(activeBandId || '').trim();
  return guests.filter((g) => {
    if (!g || typeof g !== 'object' || !g.name) return false;
    if (cleanBandId && g.band_id && String(g.band_id) !== cleanBandId) {
      return false;
    }
    return true;
  });
}

export function readScopedMasterVipList(activeBandId?: string): GuestListItem[] {
  const key = getScopedMasterVipStorageKey(activeBandId);
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return filterGuestsForBand(parsed, activeBandId);
  } catch {
    return [];
  }
}

export function writeScopedMasterVipList(
  guests: GuestListItem[],
  activeBandId?: string
): void {
  const key = getScopedMasterVipStorageKey(activeBandId);
  const cleanBandId = String(activeBandId || '').trim();
  const scoped = guests.map((g) => ({
    ...g,
    ...(cleanBandId ? { band_id: cleanBandId } : {}),
  }));
  try {
    localStorage.setItem(key, JSON.stringify(scoped));
  } catch (err) {
    console.error('Failed saving Master VIP list:', err);
  }
}

export function readScopedShowGuestlist(
  showId: string,
  activeBandId?: string
): GuestListItem[] {
  if (!showId) return [];
  if (showId === MASTER_VIP_LIST_ID) {
    return readScopedMasterVipList(activeBandId);
  }

  const scopedKey = getScopedShowGuestlistsStorageKey(activeBandId);
  try {
    const raw = localStorage.getItem(scopedKey);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && Array.isArray(parsed[showId])) {
        return filterGuestsForBand(parsed[showId], activeBandId);
      }
    }
  } catch {
    // ignore
  }

  // Fallback read from legacy nexus_core_shows_extended only if band matches
  try {
    const extRaw = localStorage.getItem('nexus_core_shows_extended');
    if (extRaw) {
      const extMap = JSON.parse(extRaw);
      const entry = extMap?.[showId];
      const cleanBandId = String(activeBandId || '').trim();
      if (entry && Array.isArray(entry.guest_list)) {
        if (!cleanBandId || !entry.band_id || String(entry.band_id) === cleanBandId) {
          return filterGuestsForBand(entry.guest_list, activeBandId);
        }
      }
    }
  } catch {
    // ignore
  }

  return [];
}

export function writeScopedShowGuestlist(
  showId: string,
  guests: GuestListItem[],
  activeBandId?: string
): void {
  if (!showId) return;
  if (showId === MASTER_VIP_LIST_ID) {
    writeScopedMasterVipList(guests, activeBandId);
    return;
  }

  const cleanBandId = String(activeBandId || '').trim();
  const scoped = guests.map((g) => ({
    ...g,
    ...(cleanBandId ? { band_id: cleanBandId } : {}),
  }));

  const scopedKey = getScopedShowGuestlistsStorageKey(activeBandId);
  try {
    const raw = localStorage.getItem(scopedKey);
    const map = raw ? JSON.parse(raw) : {};
    const nextMap = map && typeof map === 'object' ? { ...map, [showId]: scoped } : { [showId]: scoped };
    localStorage.setItem(scopedKey, JSON.stringify(nextMap));
  } catch (err) {
    console.error('Failed saving scoped show guestlist:', err);
  }

  // Mirror to nexus_core_shows_extended only when safe for this band
  try {
    const existing = localStorage.getItem('nexus_core_shows_extended');
    const extendedMap = existing ? JSON.parse(existing) : {};
    const prevExtra = extendedMap?.[showId] || {};
    if (!cleanBandId || !prevExtra.band_id || String(prevExtra.band_id) === cleanBandId) {
      extendedMap[showId] = {
        ...prevExtra,
        ...(cleanBandId ? { band_id: cleanBandId } : {}),
        guest_list: scoped,
      };
      localStorage.setItem('nexus_core_shows_extended', JSON.stringify(extendedMap));
    }
  } catch (err) {
    console.error('Failed mirroring guestlist update in extended storage:', err);
  }
}

export function readScopedCompCap(showId: string, activeBandId?: string): number {
  if (!showId) return DEFAULT_COMP_ALLOTMENT_CAP;
  const key = getScopedCompCapStorageKey(activeBandId);
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return DEFAULT_COMP_ALLOTMENT_CAP;
    const parsed = JSON.parse(raw);
    const val = Number(parsed?.[showId]);
    if (Number.isFinite(val) && val >= 1 && val <= 999) {
      return Math.round(val);
    }
  } catch {
    // ignore
  }
  return DEFAULT_COMP_ALLOTMENT_CAP;
}

export function writeScopedCompCap(
  showId: string,
  cap: number,
  activeBandId?: string
): number {
  const safeCap = Math.max(1, Math.min(999, Math.round(Number(cap) || DEFAULT_COMP_ALLOTMENT_CAP)));
  if (!showId) return safeCap;
  const key = getScopedCompCapStorageKey(activeBandId);
  try {
    const raw = localStorage.getItem(key);
    const parsed = raw ? JSON.parse(raw) : {};
    const next = parsed && typeof parsed === 'object' ? { ...parsed, [showId]: safeCap } : { [showId]: safeCap };
    localStorage.setItem(key, JSON.stringify(next));
  } catch {
    // ignore
  }
  return safeCap;
}

export type AllocationPacingStatus = 'under' | 'warning' | 'over';

export interface GuestAllocationStats {
  records: number;
  totalHeadcount: number;
  checkedInRecords: number;
  checkedInHeadcount: number;
  pendingRecords: number;
  compCap: number;
  remainingCap: number;
  overCapBy: number;
  percentUsed: number;
  checkedInPercent: number;
  status: AllocationPacingStatus;
}

export function computeGuestAllocationStats(
  guests: GuestListItem[],
  compCap: number = DEFAULT_COMP_ALLOTMENT_CAP
): GuestAllocationStats {
  const safeCap = Math.max(1, Math.round(compCap || DEFAULT_COMP_ALLOTMENT_CAP));
  let totalHeadcount = 0;
  let checkedInRecords = 0;
  let checkedInHeadcount = 0;

  guests.forEach((g) => {
    const head = 1 + Math.max(0, Number(g.additional_count) || 0);
    totalHeadcount += head;
    if (g.checked_in) {
      checkedInRecords += 1;
      checkedInHeadcount += head;
    }
  });

  const remainingCap = safeCap - totalHeadcount;
  const overCapBy = remainingCap < 0 ? Math.abs(remainingCap) : 0;
  const percentUsed = Math.min(100, Math.round((totalHeadcount / safeCap) * 100));
  const checkedInPercent =
    totalHeadcount > 0 ? Math.min(100, Math.round((checkedInHeadcount / totalHeadcount) * 100)) : 0;

  let status: AllocationPacingStatus = 'under';
  if (totalHeadcount > safeCap) {
    status = 'over';
  } else if (totalHeadcount >= Math.ceil(safeCap * 0.85) || remainingCap <= 2) {
    status = 'warning';
  }

  return {
    records: guests.length,
    totalHeadcount,
    checkedInRecords,
    checkedInHeadcount,
    pendingRecords: Math.max(0, guests.length - checkedInRecords),
    compCap: safeCap,
    remainingCap,
    overCapBy,
    percentUsed,
    checkedInPercent,
    status,
  };
}

export function sortGuestsAlphabetically(guests: GuestListItem[]): GuestListItem[] {
  return [...guests].sort((a, b) =>
    (a.name || '').localeCompare(b.name || '', undefined, { sensitivity: 'base' })
  );
}

export function mergeGuestsIntoTargetList(
  existingGuests: GuestListItem[],
  sourceGuests: GuestListItem[],
  activeBandId?: string
): { merged: GuestListItem[]; addedCount: number } {
  const cleanBandId = String(activeBandId || '').trim();
  const seenKeys = new Set(
    existingGuests.map((g) => `${g.name.trim().toLowerCase()}::${normalizeGuestPassTier(g.access_type)}`)
  );

  const additions: GuestListItem[] = [];
  const baseTs = Date.now();

  sourceGuests.forEach((src, idx) => {
    const key = `${src.name.trim().toLowerCase()}::${normalizeGuestPassTier(src.access_type)}`;
    if (!seenKeys.has(key)) {
      seenKeys.add(key);
      additions.push({
        ...src,
        id: `g_${baseTs}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
        ...(cleanBandId ? { band_id: cleanBandId } : {}),
        checked_in: false,
        checked_in_at: undefined,
        is_synced: false,
      });
    }
  });

  return {
    merged: [...existingGuests, ...additions],
    addedCount: additions.length,
  };
}

export function formatGuestListForDoorClipboard(params: {
  bandName: string;
  listTitle: string;
  dateLabel?: string;
  guests: GuestListItem[];
  compCap?: number;
}): string {
  const { bandName, listTitle, dateLabel, guests, compCap } = params;
  const sorted = sortGuestsAlphabetically(guests);
  const stats = computeGuestAllocationStats(sorted, compCap);

  const headerParts = [
    `${(bandName || 'ARTIST').toUpperCase()} — DOOR GUEST LIST`,
    `${listTitle.toUpperCase()}${dateLabel ? ` (${dateLabel})` : ''}`,
    `TOTAL HEADCOUNT: ${stats.totalHeadcount} (${stats.records} ${stats.records === 1 ? 'ENTRY' : 'ENTRIES'})${compCap ? ` · CAP ${stats.compCap}` : ''}`,
  ];

  if (sorted.length === 0) {
    return [...headerParts, '', '(No guests listed yet)'].join('\n');
  }

  const lines = sorted.map((g, idx) => {
    const num = String(idx + 1).padStart(2, '0');
    const plus = g.additional_count > 0 ? ` (+${g.additional_count})` : '';
    const tier = normalizeGuestPassTier(g.access_type);
    const addedBy = g.added_by ? ` — via ${g.added_by}` : '';
    const status = g.checked_in ? ' [CHECKED IN]' : '';
    return `${num}. ${g.name}${plus} [${tier}]${addedBy}${status}`;
  });

  return [...headerParts, '', ...lines].join('\n');
}

export function extractBandRosterNames(activeBand?: Band | null, activeBandId?: string): string[] {
  const names: string[] = [];
  const seen = new Set<string>();

  const pushUnique = (raw: string) => {
    const clean = raw.replace(/^You\s*\((.+)\)$/i, '$1').trim();
    if (!clean || clean.toLowerCase() === 'undefined') return;
    const key = clean.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      names.push(clean);
    }
  };

  const parseEntry = (entry: any) => {
    if (!entry) return;
    if (typeof entry === 'string') {
      entry
        .split(/[\n,;]+/)
        .map((s) => s.trim())
        .filter(Boolean)
        .forEach((part) => {
          // Strip trailing "(Vocals)" / "- Guitar" role annotations only if short, or keep clean name
          const stripped = part.split(/\s+-\s+/)[0].replace(/\s*\([^)]*\)\s*$/, '').trim();
          pushUnique(stripped || part);
        });
      return;
    }
    if (typeof entry === 'object') {
      const candidate = entry.name || entry.member_name || entry.full_name || entry.display_name || '';
      if (candidate) pushUnique(String(candidate));
    }
  };

  const anyBand = activeBand as any;
  const candidates = [anyBand?.members, anyBand?.band_members, anyBand?.lineup];
  candidates.forEach((item) => {
    if (Array.isArray(item)) {
      item.forEach(parseEntry);
    } else if (typeof item === 'string' && item.trim()) {
      const trimmed = item.trim();
      if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
        try {
          const parsed = JSON.parse(trimmed);
          if (Array.isArray(parsed)) parsed.forEach(parseEntry);
          else parseEntry(parsed);
        } catch {
          parseEntry(trimmed);
        }
      } else {
        parseEntry(trimmed);
      }
    }
  });

  const resolvedBandId = String(activeBand?.id || activeBandId || '').trim();
  if (resolvedBandId && typeof window !== 'undefined') {
    try {
      const saved = localStorage.getItem(`nexus_core_team_members_${resolvedBandId}`);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) parsed.forEach(parseEntry);
      }
    } catch {
      // ignore
    }
  }

  return names;
}

export function isShowEligibleForBand(
  show: Show,
  bandName?: string,
  activeBandId?: string
): boolean {
  const currentBandName = (bandName || '').trim().toLowerCase();
  const currentBandId = (activeBandId || '').trim();

  if (currentBandId && show.band_id === currentBandId) {
    return true;
  }

  const isBandAddedToShow = (() => {
    if (
      currentBandId &&
      Array.isArray(show.collaborator_ids) &&
      show.collaborator_ids.includes(currentBandId)
    ) {
      return true;
    }

    if (!currentBandName) return false;

    const title = (show.name || '').toLowerCase();
    const festival = (show.festival_name || '').toLowerCase();
    if (title.includes(currentBandName) || festival.includes(currentBandName)) {
      return true;
    }

    if (
      typeof show.support_bands === 'string' &&
      show.support_bands.toLowerCase().includes(currentBandName)
    ) {
      return true;
    }

    if (Array.isArray(show.support_lineup)) {
      const matchInSupport = show.support_lineup.some((item: any) => {
        if (typeof item === 'string') return item.toLowerCase().includes(currentBandName);
        if (item && typeof item === 'object') {
          const nameStr = (item.name || item.band_name || item.act || '').toLowerCase();
          return nameStr.includes(currentBandName);
        }
        return false;
      });
      if (matchInSupport) return true;
    }

    const anyShow = show as any;
    if (Array.isArray(anyShow.acts)) {
      const matchActs = anyShow.acts.some((act: any) => {
        if (typeof act === 'string') return act.toLowerCase().includes(currentBandName);
        if (act && typeof act === 'object') {
          const nameStr = (act.name || act.band_name || act.title || '').toLowerCase();
          return nameStr.includes(currentBandName);
        }
        return false;
      });
      if (matchActs) return true;
    }

    if (typeof anyShow.lineup === 'string' && anyShow.lineup.toLowerCase().includes(currentBandName)) {
      return true;
    }

    if (
      typeof anyShow.headliner === 'string' &&
      anyShow.headliner.toLowerCase().includes(currentBandName)
    ) {
      return true;
    }

    return false;
  })();

  if (isBandAddedToShow) return true;

  const isCommunityOnly =
    show.is_community_submitted === true ||
    (typeof show.id === 'string' && show.id.startsWith('sh_comm_')) ||
    (show.band_id && (show.band_id === 'community_hub' || show.band_id.startsWith('community')));

  if (isCommunityOnly) return false;

  return !show.band_id || show.band_id === currentBandId;
}

const PLACEHOLDER_EMAIL_DOMAINS = new Set([
  'example.com',
  'example.org',
  'example.net',
  'test.com',
  'placeholder.com',
]);

export function isPlaceholderGuestEmail(email?: string | null): boolean {
  const clean = String(email || '').trim().toLowerCase();
  const atIdx = clean.lastIndexOf('@');
  if (atIdx < 0) return false;
  const domain = clean.slice(atIdx + 1);
  if (PLACEHOLDER_EMAIL_DOMAINS.has(domain)) return true;
  if (domain.endsWith('.example') || domain.endsWith('.invalid')) return true;
  return false;
}

export function validateGuestDispatchEmail(email?: string | null): {
  valid: boolean;
  cleanEmail: string;
  error?: string;
} {
  const cleanEmail = String(email || '').trim();
  if (!cleanEmail) {
    return {
      valid: false,
      cleanEmail: '',
      error: 'Enter the guest email address before dispatching an access pass.',
    };
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    return {
      valid: false,
      cleanEmail,
      error: 'Please enter a valid email address.',
    };
  }
  if (isPlaceholderGuestEmail(cleanEmail)) {
    return {
      valid: false,
      cleanEmail,
      error: 'Placeholder emails like @example.com are blocked. Enter a real guest email.',
    };
  }
  return { valid: true, cleanEmail };
}

export function generateGuestPassToken(guestId: string, showId?: string): string {
  const cleanGuest = String(guestId || 'guest')
    .replace(/[^a-zA-Z0-9]/g, '')
    .slice(-6)
    .toUpperCase() || 'GUEST';
  const cleanShow = String(showId && showId !== MASTER_VIP_LIST_ID ? showId : 'VIP')
    .replace(/[^a-zA-Z0-9]/g, '')
    .slice(-6)
    .toUpperCase() || 'SHOW';

  let randomPart = '';
  try {
    if (typeof globalThis !== 'undefined' && globalThis.crypto?.getRandomValues) {
      const bytes = new Uint8Array(6);
      globalThis.crypto.getRandomValues(bytes);
      randomPart = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('').toUpperCase();
    }
  } catch {
    // Fallback below if Web Crypto is unavailable
  }
  if (!randomPart) {
    randomPart = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`
      .replace(/[^a-zA-Z0-9]/g, '')
      .slice(-12)
      .toUpperCase();
  }
  return `NXG-${cleanShow}-${cleanGuest}-${randomPart}`;
}

export interface ResolvedGuestPassShowMeta {
  showId: string;
  venueName: string;
  showDate: string;
  isLinkedToShow: boolean;
}

export function resolveGuestPassShowMeta(params: {
  activeShow?: Show | null;
  guest?: GuestListItem | null;
  eligibleShows?: Show[];
  isMasterVipMode?: boolean;
}): ResolvedGuestPassShowMeta {
  const { activeShow, guest, eligibleShows = [], isMasterVipMode = false } = params;
  const linkedByGuestShowId =
    guest?.show_id && guest.show_id !== MASTER_VIP_LIST_ID
      ? eligibleShows.find((s) => s.id === guest.show_id)
      : undefined;

  const linkedShow =
    activeShow ||
    linkedByGuestShowId ||
    (!isMasterVipMode && eligibleShows.length > 0 ? eligibleShows[0] : undefined);

  if (linkedShow) {
    const venueParts = [
      linkedShow.venue_name,
      linkedShow.venue,
      linkedShow.festival_name,
      linkedShow.name,
    ]
      .map((v) => String(v || '').trim())
      .filter(Boolean);
    const primaryVenue = venueParts[0] || 'Linked Show';
    const cityLabel = linkedShow.city ? String(linkedShow.city).trim() : '';
    const venueName =
      cityLabel && !primaryVenue.toLowerCase().includes(cityLabel.toLowerCase())
        ? `${primaryVenue} (${cityLabel})`
        : primaryVenue;
    const showDate = String(linkedShow.date || linkedShow.show_date || '').trim() || 'Date TBD';

    return {
      showId: linkedShow.id,
      venueName,
      showDate,
      isLinkedToShow: true,
    };
  }

  return {
    showId: MASTER_VIP_LIST_ID,
    venueName: 'Master VIP / Advance List',
    showDate: 'Unlinked / Advance',
    isLinkedToShow: false,
  };
}

export function buildGuestPassQrPayload(params: {
  origin?: string;
  guestId: string;
  showId: string;
  passToken: string;
  bandName?: string;
  guestName?: string;
  showDate?: string;
  venueName?: string;
  passType?: string;
  email?: string;
}): string {
  const baseOrigin =
    (params.origin || (typeof window !== 'undefined' ? window.location.origin : 'https://thenexuscoreapp.com'))
      .replace(/\/+$/, '');
  const search = new URLSearchParams();
  search.set('guest_confirm', '1');
  search.set('guest_id', params.guestId);
  search.set('show_id', params.showId || MASTER_VIP_LIST_ID);
  search.set('token', params.passToken);
  if (params.guestName) search.set('guestName', params.guestName);
  if (params.bandName) search.set('band', params.bandName);
  if (params.showDate) search.set('date', params.showDate);
  if (params.venueName) search.set('venue', params.venueName);
  if (params.passType) search.set('pass_type', params.passType);
  if (params.email && !isPlaceholderGuestEmail(params.email)) search.set('email', params.email);
  return `${baseOrigin}/?${search.toString()}`;
}

export function parseGuestPassQrInput(rawInput: string): {
  token: string;
  guestId?: string;
  showId?: string;
} {
  const trimmed = String(rawInput || '').trim();
  if (!trimmed) return { token: '' };
  if (/^https?:\/\//i.test(trimmed) || trimmed.includes('guest_confirm=1') || trimmed.includes('token=')) {
    try {
      const normalizedUrl = trimmed.startsWith('http')
        ? trimmed
        : `https://nexuscore.local/${trimmed.replace(/^\/+/, '')}`;
      const parsed = new URL(normalizedUrl);
      const token = (parsed.searchParams.get('token') || '').trim();
      const guestId = (parsed.searchParams.get('guest_id') || '').trim() || undefined;
      const showId = (parsed.searchParams.get('show_id') || '').trim() || undefined;
      if (token || guestId) {
        return { token: token || trimmed, guestId, showId };
      }
    } catch {
      // Fallback to raw token string
    }
  }
  return { token: trimmed };
}

export function verifyAndCheckInGuestPassLocal(
  guests: GuestListItem[],
  rawQrOrToken: string,
  expectedShowId?: string
): {
  valid: boolean;
  status: 'checked_in' | 'already_scanned' | 'not_found' | 'wrong_show';
  message: string;
  guest?: GuestListItem;
  updatedGuests: GuestListItem[];
} {
  const parsed = parseGuestPassQrInput(rawQrOrToken);
  const cleanExpectedShow = String(expectedShowId || '').trim();

  if (
    cleanExpectedShow &&
    parsed.showId &&
    parsed.showId !== MASTER_VIP_LIST_ID &&
    cleanExpectedShow !== MASTER_VIP_LIST_ID &&
    parsed.showId !== cleanExpectedShow
  ) {
    return {
      valid: false,
      status: 'wrong_show',
      message: 'This pass belongs to a different show date.',
      updatedGuests: guests,
    };
  }

  const target = guests.find(
    (g) =>
      (parsed.token && g.pass_token && g.pass_token === parsed.token) ||
      (parsed.guestId && g.id === parsed.guestId)
  );

  if (!target) {
    return {
      valid: false,
      status: 'not_found',
      message: 'No matching guest access pass was found on this list.',
      updatedGuests: guests,
    };
  }

  if (target.checked_in || target.status === 'checked_in') {
    return {
      valid: false,
      status: 'already_scanned',
      message: `${target.name} was already checked in — pass reuse blocked.`,
      guest: target,
      updatedGuests: guests,
    };
  }

  const nowIso = new Date().toISOString();
  const updatedGuest: GuestListItem = {
    ...target,
    checked_in: true,
    checked_in_at: nowIso,
    status: 'checked_in',
  };

  return {
    valid: true,
    status: 'checked_in',
    message: `${target.name} verified & checked in.`,
    guest: updatedGuest,
    updatedGuests: guests.map((g) => (g.id === target.id ? updatedGuest : g)),
  };
}

