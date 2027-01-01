import { describe, expect, it } from 'vitest';
import {
  parseShowDateTimestamp,
  parseShowTimeMinutes,
  compareShowsChronologically,
  sortShowsChronologically,
} from '../utils/showChronologicalSort';

describe('showChronologicalSort', () => {
  const refNow = new Date(2027, 0, 1, 12, 0, 0, 0);

  it('parses mixed date formats safely and rejects invalid/missing dates', () => {
    const ymd = parseShowDateTimestamp('2027-05-14', { now: refNow });
    const mdy = parseShowDateTimestamp('05/14/2027', { now: refNow });
    const iso = parseShowDateTimestamp('2027-05-14T19:30:00', { now: refNow });
    const monthName = parseShowDateTimestamp('May 14, 2027', { now: refNow });

    expect(ymd).not.toBeNull();
    expect(mdy).toBe(ymd);
    expect(monthName).toBe(ymd);
    expect(iso).not.toBeNull();

    expect(parseShowDateTimestamp('', { now: refNow })).toBeNull();
    expect(parseShowDateTimestamp(null, { now: refNow })).toBeNull();
    expect(parseShowDateTimestamp('TBA', { now: refNow })).toBeNull();
    expect(parseShowDateTimestamp('Upcoming', { now: refNow })).toBeNull();
    expect(parseShowDateTimestamp('not-a-date', { now: refNow })).toBeNull();
    expect(parseShowDateTimestamp('2027-02-30', { now: refNow })).toBeNull();
    expect(parseShowDateTimestamp('02/30/2027', { now: refNow })).toBeNull();
  });

  it('parses 12h and 24h show/doors time formats into minutes since midnight', () => {
    expect(parseShowTimeMinutes('19:00')).toBe(1140);
    expect(parseShowTimeMinutes('Doors 7:30 PM')).toBe(1170);
    expect(parseShowTimeMinutes('9pm')).toBe(1260);
    expect(parseShowTimeMinutes('12:15 AM')).toBe(15);
    expect(parseShowTimeMinutes('12:00 PM')).toBe(720);
    expect(parseShowTimeMinutes('20:45:00')).toBe(1245);
    expect(parseShowTimeMinutes('')).toBeNull();
    expect(parseShowTimeMinutes('TBA')).toBeNull();
  });

  it('sorts mixed date formats ascending, applies time and title tie-breakers, and pushes missing dates last', () => {
    const input = [
      { id: 'undated-b', title: 'Zeta Night', date: 'TBA' },
      { id: 'iso-late', title: 'Late ISO', rawDate: '2027-06-02T22:00:00', show_time: '9:00 PM' },
      { id: 'mdy-early', title: 'Early US Date', date: '03/15/2027', doors_time: 'Doors 7:00 PM' },
      { id: 'same-day-alpha-b', title: 'Cryptic Dawn', rawDate: '2027-06-02', show_time: '19:30' },
      { id: 'invalid-date', title: 'Bad Date Show', rawDate: '2027-02-30' },
      { id: 'same-day-alpha-a', title: 'Abyssal Gate', rawDate: '2027-06-02', show_time: '7:30 PM' },
      { id: 'same-day-untimed', title: 'No Time Yet', rawDate: '2027-06-02' },
      { id: 'ymd-earliest', title: 'Opening Assault', rawDate: '2027-01-20', doors_time: '20:00' },
      { id: 'undated-a', title: 'Alpha Night', rawDate: '' },
    ];

    const snapshot = input.map((item) => item.id);
    const sorted = sortShowsChronologically(input, { now: refNow });

    // Input array is never mutated
    expect(input.map((item) => item.id)).toEqual(snapshot);

    expect(sorted.map((s) => s.id)).toEqual([
      'ymd-earliest',      // 2027-01-20
      'mdy-early',         // 2027-03-15
      'same-day-alpha-a',  // 2027-06-02 @ 19:30 ("Abyssal Gate")
      'same-day-alpha-b',  // 2027-06-02 @ 19:30 ("Cryptic Dawn")
      'iso-late',          // 2027-06-02 @ 21:00
      'same-day-untimed',  // 2027-06-02 (no time -> after timed shows on same date)
      'undated-a',         // missing date ("Alpha Night")
      'invalid-date',      // unparseable date ("Bad Date Show")
      'undated-b',         // placeholder date ("Zeta Night")
    ]);
  });

  it('orders Tonight and Tomorrow ahead of later dates when reference now is supplied', () => {
    const a = { id: 'future', rawDate: '2027-01-10', title: 'Later' };
    const b = { id: 'tmr', date: 'Tomorrow', title: 'Tomorrow Show' };
    const c = { id: 'tonight', date: 'Tonight', title: 'Tonight Show' };
    expect(
      [a, b, c].sort((x, y) => compareShowsChronologically(x, y, { now: refNow })).map((s) => s.id)
    ).toEqual(['tonight', 'tmr', 'future']);
  });
});
