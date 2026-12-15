import type { BookingStatus } from './enums.js';

/**
 * The booking state machine (scoping doc 5.1): the single source of truth for
 * which status may follow which. Used by the API to validate changes and by the
 * UI to decide which buttons to show.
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
