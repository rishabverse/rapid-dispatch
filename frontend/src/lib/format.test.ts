import { describe, expect, it } from 'vitest';
import {
  formatAgo,
  formatCoords,
  formatDateTime,
  formatDay,
  formatMinutes,
  formatPhone,
  formatTime,
  isIsoDate,
  minutesSince,
  shiftDay,
  shortId,
  todayInIst,
} from './format';
import { isCancellable, NEXT_STATUS } from './status';

describe('format', () => {
  it('shortens ids to 8 characters', () => {
    expect(shortId('7c1ea94f-1234-4000-8000-000000000000')).toBe('7c1ea94f');
  });

  it('groups Indian mobile numbers and leaves others alone', () => {
    expect(formatPhone('+919848022211')).toBe('+91 98480 22211');
    expect(formatPhone('+14155550100')).toBe('+14155550100');
  });

  it('counts whole minutes and never goes negative', () => {
    const now = Date.parse('2026-12-16T10:10:30Z');
    expect(minutesSince('2026-12-16T10:05:00Z', now)).toBe(5);
    expect(minutesSince('2026-12-16T10:20:00Z', now)).toBe(0);
  });

  it.each([
    [0, 'just now'],
    [4, '4 min ago'],
    [65, '1 h 05 min ago'],
  ])('formatAgo(%i) = %s', (minutes, text) => {
    expect(formatAgo(minutes)).toBe(text);
  });

  it('shows coordinates to 4 decimals', () => {
    expect(formatCoords({ latitude: 17.44, longitude: 78.36201 })).toBe('17.4400, 78.3620');
  });

  it('shows times in IST whatever the browser zone', () => {
    expect(formatTime('2026-12-15T04:33:01Z')).toBe('10:03:01');
    expect(formatDateTime('2026-12-15T04:32:14Z')).toBe('15 Dec 2026, 10:02');
  });

  it('works out the IST calendar day, which turns over at 18:30 UTC', () => {
    expect(todayInIst(Date.parse('2026-12-14T18:29:00Z'))).toBe('2026-12-14');
    expect(todayInIst(Date.parse('2026-12-14T18:31:00Z'))).toBe('2026-12-15');
  });

  it('validates, steps and formats calendar days', () => {
    expect(isIsoDate('2026-12-14')).toBe(true);
    expect(isIsoDate('2028-02-29')).toBe(true);
    expect(isIsoDate('2026-02-30')).toBe(false);
    expect(isIsoDate('14-12-2026')).toBe(false);
    expect(isIsoDate('')).toBe(false);
    expect(shiftDay('2026-03-01', -1)).toBe('2026-02-28');
    expect(shiftDay('2026-12-31', 1)).toBe('2027-01-01');
    expect(formatDay('2026-12-14')).toBe('Mon, 14 Dec 2026');
    expect(formatDay('2026-12-14', { weekday: false })).toBe('14 Dec 2026');
    expect(formatMinutes(10.3)).toBe('10.3 min');
    expect(formatMinutes(null)).toBe('—');
  });
});

describe('status rules (mirror of the backend state machine)', () => {
  it('moves forward one step at a time; requested goes through assign', () => {
    expect(NEXT_STATUS.requested).toBeUndefined();
    expect(NEXT_STATUS.assigned).toBe('en_route');
    expect(NEXT_STATUS.to_hospital).toBe('completed');
    expect(NEXT_STATUS.completed).toBeUndefined();
  });

  it('allows cancel until the patient is on the way to hospital', () => {
    expect(isCancellable('at_pickup')).toBe(true);
    expect(isCancellable('to_hospital')).toBe(false);
    expect(isCancellable('cancelled')).toBe(false);
  });
});
