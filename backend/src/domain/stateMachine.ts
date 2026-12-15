import type { BookingStatus } from '../types/enums.js';

/**
 * The booking state machine (scoping doc 5): the single source of truth for
 * which status may follow which. Pure: no I/O, so it is fully unit-testable.
 * The frontend mirrors TRANSITIONS to decide which buttons to show.
 *
 *   requested -> assigned -> en_route -> at_pickup -> to_hospital -> completed
 *       |           |           |           |
 *       +-----------+-----------+-----------+------> cancelled
 */
export const TRANSITIONS: Readonly<Record<BookingStatus, readonly BookingStatus[]>> = {
  requested: ['assigned', 'cancelled'],
  assigned: ['en_route', 'cancelled'],
  en_route: ['at_pickup', 'cancelled'],
  at_pickup: ['to_hospital', 'cancelled'],
  to_hospital: ['completed'],
  completed: [],
  cancelled: [],
};

/** True if a booking in `from` may move directly to `to`. */
export function canTransition(from: BookingStatus, to: BookingStatus): boolean {
  return TRANSITIONS[from].includes(to);
}

/** The next forward step (never `cancelled`), or null once the booking is finished. */
export function nextStatus(from: BookingStatus): BookingStatus | null {
  return TRANSITIONS[from].find((s) => s !== 'cancelled') ?? null;
}

/** Statuses from which a booking can still be cancelled. */
export function isCancellable(from: BookingStatus): boolean {
  return canTransition(from, 'cancelled');
}

/** Result of checking a PATCH /bookings/:id/status request (scoping doc 5.2). */
export type StatusChangeCheck =
  | {
      ok: true;
      /** completed / cancelled: the ambulance (if any) becomes available again. */
      freesAmbulance: boolean;
      /** completed: publish booking.completed after commit. */
      publishesCompleted: boolean;
    }
  | {
      ok: false;
      code: 'USE_ASSIGN_ENDPOINT' | 'INVALID_TRANSITION';
      message: string;
      allowedNext: readonly BookingStatus[];
    };

export function checkStatusChange(from: BookingStatus, to: BookingStatus): StatusChangeCheck {
  const allowedNext = TRANSITIONS[from];

  // Assignment needs an ambulance, so it only happens through POST /assign.
  if (to === 'assigned') {
    return {
      ok: false,
      code: 'USE_ASSIGN_ENDPOINT',
      message: 'Use POST /bookings/:id/assign to assign an ambulance.',
      allowedNext,
    };
  }

  // Covers skipping, going backwards, late cancels, terminal states and
  // "same status again" (a double click), which is a 409, never a silent 200.
  if (!canTransition(from, to)) {
    return {
      ok: false,
      code: 'INVALID_TRANSITION',
      message: `Cannot move booking from '${from}' to '${to}'.`,
      allowedNext,
    };
  }

  return {
    ok: true,
    freesAmbulance: to === 'completed' || to === 'cancelled',
    publishesCompleted: to === 'completed',
  };
}
