import { describe, expect, it } from 'vitest';
import {
  BOOKING_STATUSES,
  canTransition,
  isCancellable,
  nextStatus,
  type BookingStatus,
} from '@rapid-dispatch/shared';
import { checkStatusChange } from '../../src/domain/stateMachine.js';

/** The 9 legal moves from scoping doc 5.1, written out independently of TRANSITIONS. */
const LEGAL: ReadonlyArray<[BookingStatus, BookingStatus]> = [
  ['requested', 'assigned'],
  ['requested', 'cancelled'],
  ['assigned', 'en_route'],
  ['assigned', 'cancelled'],
  ['en_route', 'at_pickup'],
  ['en_route', 'cancelled'],
  ['at_pickup', 'to_hospital'],
  ['at_pickup', 'cancelled'],
  ['to_hospital', 'completed'],
];
const isLegal = (from: BookingStatus, to: BookingStatus) =>
  LEGAL.some(([f, t]) => f === from && t === to);

const ALL_PAIRS = BOOKING_STATUSES.flatMap((from) =>
  BOOKING_STATUSES.map((to) => [from, to] as const),
);

describe('canTransition (shared table)', () => {
  // T-01
  it.each(ALL_PAIRS)('%s -> %s matches the legal list', (from, to) => {
    expect(canTransition(from, to)).toBe(isLegal(from, to));
  });

  it('has exactly 9 legal moves out of 49 pairs', () => {
    expect(ALL_PAIRS.filter(([f, t]) => canTransition(f, t))).toHaveLength(9);
  });
});

describe('cancellation', () => {
  // T-02
  it.each<BookingStatus>(['requested', 'assigned', 'en_route', 'at_pickup'])(
    'is allowed from %s',
    (from) => {
      expect(isCancellable(from)).toBe(true);
      expect(checkStatusChange(from, 'cancelled').ok).toBe(true);
    },
  );

  // T-03
  it.each<BookingStatus>(['to_hospital', 'completed', 'cancelled'])(
    'is rejected from %s',
    (from) => {
      expect(isCancellable(from)).toBe(false);
      expect(checkStatusChange(from, 'cancelled')).toMatchObject({
        ok: false,
        code: 'INVALID_TRANSITION',
      });
    },
  );
});

describe('nextStatus', () => {
  // T-04
  it.each<[BookingStatus, BookingStatus | null]>([
    ['requested', 'assigned'],
    ['assigned', 'en_route'],
    ['en_route', 'at_pickup'],
    ['at_pickup', 'to_hospital'],
    ['to_hospital', 'completed'],
    ['completed', null],
    ['cancelled', null],
  ])('%s -> %s', (from, expected) => {
    expect(nextStatus(from)).toBe(expected);
  });
});

describe('checkStatusChange (PATCH /bookings/:id/status rules)', () => {
  it('sends assignment to the dedicated endpoint', () => {
    expect(checkStatusChange('requested', 'assigned')).toMatchObject({
      ok: false,
      code: 'USE_ASSIGN_ENDPOINT',
    });
  });

  it('rejects skipping a step and lists what is allowed', () => {
    expect(checkStatusChange('assigned', 'at_pickup')).toEqual({
      ok: false,
      code: 'INVALID_TRANSITION',
      message: "Cannot move booking from 'assigned' to 'at_pickup'.",
      allowedNext: ['en_route', 'cancelled'],
    });
  });

  it('rejects going backwards', () => {
    expect(checkStatusChange('at_pickup', 'en_route')).toMatchObject({
      ok: false,
      code: 'INVALID_TRANSITION',
    });
  });

  it('rejects the current status again (double click) instead of a silent no-op', () => {
    expect(checkStatusChange('en_route', 'en_route')).toMatchObject({
      ok: false,
      code: 'INVALID_TRANSITION',
    });
  });

  it('rejects any move out of a terminal status', () => {
    for (const to of BOOKING_STATUSES.filter((s) => s !== 'assigned')) {
      expect(checkStatusChange('completed', to).ok).toBe(false);
      expect(checkStatusChange('cancelled', to).ok).toBe(false);
    }
  });

  it('frees the ambulance and publishes on completion', () => {
    expect(checkStatusChange('to_hospital', 'completed')).toEqual({
      ok: true,
      freesAmbulance: true,
      publishesCompleted: true,
    });
  });

  it('frees the ambulance on cancel without publishing', () => {
    expect(checkStatusChange('at_pickup', 'cancelled')).toEqual({
      ok: true,
      freesAmbulance: true,
      publishesCompleted: false,
    });
  });

  it('keeps the ambulance busy on forward moves', () => {
    expect(checkStatusChange('assigned', 'en_route')).toEqual({
      ok: true,
      freesAmbulance: false,
      publishesCompleted: false,
    });
  });
});
