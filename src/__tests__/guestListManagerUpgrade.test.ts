import { beforeEach, describe, expect, it } from 'vitest';
import type { Band, GuestListItem, Show } from '../types';
import {
  MASTER_VIP_LIST_ID,
  buildGuestPassQrPayload,
  computeGuestAllocationStats,
  extractBandRosterNames,
  filterGuestsForBand,
  formatGuestListForDoorClipboard,
  generateGuestPassToken,
  mergeGuestsIntoTargetList,
  normalizeGuestPassTier,
  parseGuestPassQrInput,
  readScopedCompCap,
  readScopedMasterVipList,
  readScopedShowGuestlist,
  resolveGuestPassShowMeta,
  validateGuestDispatchEmail,
  verifyAndCheckInGuestPassLocal,
  writeScopedCompCap,
  writeScopedMasterVipList,
  writeScopedShowGuestlist,
} from '../utils/guestListHelpers';

function createMemoryStorage() {
  const store = new Map<string, string>();
  return {
    getItem: (key: string) => (store.has(key) ? store.get(key)! : null),
    setItem: (key: string, value: string) => {
      store.set(key, String(value));
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
    clear: () => store.clear(),
  };
}

describe('Guest List Manager Upgrade helpers', () => {
  beforeEach(() => {
    const storage = createMemoryStorage();
    Object.defineProperty(globalThis, 'localStorage', {
      value: storage,
      configurable: true,
    });
    Object.defineProperty(globalThis, 'window', {
      value: { localStorage: storage },
      configurable: true,
    });
  });

  it('strictly isolates Master VIP, show guestlists, and comp caps by band_id', () => {
    const bandAGuests: GuestListItem[] = [
      { id: 'g1', name: 'Zed Vance', additional_count: 1, access_type: 'VIP / AAA' },
    ];
    const bandBGuests: GuestListItem[] = [
      { id: 'g2', name: 'Elena Rusk', additional_count: 0, access_type: 'PRESS / PHOTO' },
    ];

    writeScopedMasterVipList(bandAGuests, 'band_a');
    writeScopedMasterVipList(bandBGuests, 'band_b');
    writeScopedCompCap(MASTER_VIP_LIST_ID, 25, 'band_a');
    writeScopedCompCap(MASTER_VIP_LIST_ID, 12, 'band_b');

    expect(readScopedMasterVipList('band_a')).toHaveLength(1);
    expect(readScopedMasterVipList('band_a')[0].name).toBe('Zed Vance');
    expect(readScopedMasterVipList('band_a')[0].band_id).toBe('band_a');

    expect(readScopedMasterVipList('band_b')).toHaveLength(1);
    expect(readScopedMasterVipList('band_b')[0].name).toBe('Elena Rusk');

    expect(readScopedCompCap(MASTER_VIP_LIST_ID, 'band_a')).toBe(25);
    expect(readScopedCompCap(MASTER_VIP_LIST_ID, 'band_b')).toBe(12);

    writeScopedShowGuestlist('show_1', bandAGuests, 'band_a');
    expect(readScopedShowGuestlist('show_1', 'band_b')).toEqual([]);
    expect(readScopedShowGuestlist('show_1', 'band_a')).toHaveLength(1);

    const mixed: GuestListItem[] = [
      { id: '1', band_id: 'band_a', name: 'A', additional_count: 0 },
      { id: '2', band_id: 'band_b', name: 'B', additional_count: 0 },
    ];
    expect(filterGuestsForBand(mixed, 'band_a').map((g) => g.name)).toEqual(['A']);
  });

  it('computes Door Allocation HUD pacing states (under -> warning -> over) including +N and checked-in headcount', () => {
    const baseGuests: GuestListItem[] = [
      { id: '1', name: 'Alex', additional_count: 2, checked_in: true }, // 3 head, checked in
      { id: '2', name: 'Blair', additional_count: 1, checked_in: false }, // 2 head
    ];

    const under = computeGuestAllocationStats(baseGuests, 20);
    expect(under.totalHeadcount).toBe(5);
    expect(under.checkedInHeadcount).toBe(3);
    expect(under.checkedInRecords).toBe(1);
    expect(under.status).toBe('under');

    const warning = computeGuestAllocationStats(baseGuests, 6);
    expect(warning.remainingCap).toBe(1);
    expect(warning.status).toBe('warning');

    const over = computeGuestAllocationStats(baseGuests, 4);
    expect(over.overCapBy).toBe(1);
    expect(over.status).toBe('over');
  });

  it('normalizes legacy pass tiers cleanly to canonical pills', () => {
    expect(normalizeGuestPassTier('General')).toBe('COMP');
    expect(normalizeGuestPassTier('VIP')).toBe('VIP / AAA');
    expect(normalizeGuestPassTier('Media')).toBe('PRESS / PHOTO');
    expect(normalizeGuestPassTier('Press')).toBe('PRESS / PHOTO');
    expect(normalizeGuestPassTier('Crew')).toBe('CREW');
    expect(normalizeGuestPassTier('VIP / AAA')).toBe('VIP / AAA');
  });

  it('merges Master VIP guests into a target show without duplicating existing names/tiers', () => {
    const existing: GuestListItem[] = [
      {
        id: 'existing_1',
        band_id: 'band_1',
        name: 'Devon Hart',
        additional_count: 1,
        access_type: 'VIP / AAA',
        checked_in: true,
      },
    ];
    const master: GuestListItem[] = [
      {
        id: 'm1',
        name: 'Devon Hart',
        additional_count: 1,
        access_type: 'VIP',
        checked_in: true,
      },
      {
        id: 'm2',
        name: 'Sora Lin',
        additional_count: 0,
        access_type: 'PRESS / PHOTO',
        added_by: 'Morgan',
        checked_in: true,
      },
    ];

    const { merged, addedCount } = mergeGuestsIntoTargetList(existing, master, 'band_1');
    expect(addedCount).toBe(1);
    expect(merged).toHaveLength(2);
    expect(merged[1].name).toBe('Sora Lin');
    expect(merged[1].checked_in).toBe(false);
    expect(merged[1].band_id).toBe('band_1');
  });

  it('formats alphabetical door clipboard sheet with +N, pass tier, Added by, and headcount summary', () => {
    const text = formatGuestListForDoorClipboard({
      bandName: 'Nightfall',
      listTitle: 'Regency Ballroom',
      dateLabel: '2026-10-14',
      compCap: 20,
      guests: [
        { id: '1', name: 'Zane Mercer', additional_count: 1, access_type: 'VIP / AAA', added_by: 'Kira' },
        { id: '2', name: 'Amy Chen', additional_count: 0, access_type: 'General', checked_in: true },
      ],
    });

    const lines = text.split('\n');
    expect(lines[0]).toContain('NIGHTFALL — DOOR GUEST LIST');
    expect(lines[2]).toContain('TOTAL HEADCOUNT: 3 (2 ENTRIES) · CAP 20');
    expect(lines[4]).toBe('01. Amy Chen [COMP] [CHECKED IN]');
    expect(lines[5]).toBe('02. Zane Mercer (+1) [VIP / AAA] — via Kira');
  });

  it('extracts deduplicated band roster names from activeBand without hardcoded names', () => {
    const band: Band = {
      id: 'band_roster_test',
      name: 'Void Engine',
      logo_url: '',
      lineup: 'Nadia (Vocals), Tariq (Guitar), Nadia (Synths)',
    };
    expect(extractBandRosterNames(band)).toEqual(['Nadia', 'Tariq']);

    const emptyBand: Band = { id: 'empty_band', name: 'Solo Act', logo_url: '' };
    expect(extractBandRosterNames(emptyBand)).toEqual([]);
  });

  it('generates verifiable QR payloads encoding guest_id, show_id, and unique token', () => {
    const token = generateGuestPassToken('guest_901', 'show_505');
    expect(token).toMatch(/^NXG-/);

    const qrUrl = buildGuestPassQrPayload({
      origin: 'https://thenexuscoreapp.com',
      guestId: 'guest_901',
      showId: 'show_505',
      passToken: token,
      bandName: 'Dying Fetus',
      guestName: 'Alex Mercer',
      showDate: '2026-11-18',
      venueName: 'The Nile Theater (Mesa)',
      passType: 'VIP / AAA',
    });

    const parsedUrl = new URL(qrUrl);
    expect(parsedUrl.searchParams.get('guest_confirm')).toBe('1');
    expect(parsedUrl.searchParams.get('guest_id')).toBe('guest_901');
    expect(parsedUrl.searchParams.get('show_id')).toBe('show_505');
    expect(parsedUrl.searchParams.get('token')).toBe(token);

    const roundTrip = parseGuestPassQrInput(qrUrl);
    expect(roundTrip).toEqual({
      token,
      guestId: 'guest_901',
      showId: 'show_505',
    });
  });

  it('resolves real linked venue and gig date instead of ADVANCE / Master VIP Advance fallbacks', () => {
    const show: Show = {
      id: 'show_nile_1',
      created_at: '2026-01-01T00:00:00Z',
      name: 'Autumn Slaughter Tour',
      venue_name: 'The Nile Theater',
      city: 'Mesa',
      date: '2026-11-18',
      status: 'Active',
    };

    const meta = resolveGuestPassShowMeta({
      activeShow: show,
      guest: { id: 'g_1', name: 'Devon', additional_count: 0 },
      eligibleShows: [show],
      isMasterVipMode: false,
    });

    expect(meta.isLinkedToShow).toBe(true);
    expect(meta.showId).toBe('show_nile_1');
    expect(meta.venueName).toBe('The Nile Theater (Mesa)');
    expect(meta.showDate).toBe('2026-11-18');
  });

  it('blocks @example.com and invalid recipient emails while accepting real guest addresses', () => {
    expect(validateGuestDispatchEmail('').valid).toBe(false);
    expect(validateGuestDispatchEmail('alex@example.com').valid).toBe(false);
    expect(validateGuestDispatchEmail('vip@EXAMPLE.ORG').valid).toBe(false);
    expect(validateGuestDispatchEmail('user@test.com').valid).toBe(false);

    const valid = validateGuestDispatchEmail('fan@obsidian-records.net');
    expect(valid).toEqual({ valid: true, cleanEmail: 'fan@obsidian-records.net' });
  });

  it('flips guest status to checked_in on first QR verification and prevents duplicate reuse', () => {
    const token = 'NXG-SHOW1-GUEST1-AABBCC112233';
    const initialGuests: GuestListItem[] = [
      {
        id: 'guest_1',
        show_id: 'show_1',
        name: 'Kira Solis',
        additional_count: 1,
        access_type: 'VIP / AAA',
        pass_token: token,
        status: 'sent',
        checked_in: false,
      },
    ];

    const qrPayload = buildGuestPassQrPayload({
      origin: 'https://thenexuscoreapp.com',
      guestId: 'guest_1',
      showId: 'show_1',
      passToken: token,
    });

    // Wrong show rejection
    const wrongShow = verifyAndCheckInGuestPassLocal(initialGuests, qrPayload, 'show_999');
    expect(wrongShow.valid).toBe(false);
    expect(wrongShow.status).toBe('wrong_show');

    // First valid check-in flips status to checked_in
    const firstScan = verifyAndCheckInGuestPassLocal(initialGuests, qrPayload, 'show_1');
    expect(firstScan.valid).toBe(true);
    expect(firstScan.status).toBe('checked_in');
    expect(firstScan.guest?.checked_in).toBe(true);
    expect(firstScan.guest?.status).toBe('checked_in');
    expect(firstScan.guest?.checked_in_at).toBeTruthy();

    // Second scan on the same pass must be blocked
    const reuseAttempt = verifyAndCheckInGuestPassLocal(firstScan.updatedGuests, token, 'show_1');
    expect(reuseAttempt.valid).toBe(false);
    expect(reuseAttempt.status).toBe('already_scanned');
  });
});

