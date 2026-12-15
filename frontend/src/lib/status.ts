import type { BookingPriority, BookingStatus } from '../types/enums';

/** The board's columns, left to right. Completed and cancelled leave the board. */
export const BOARD_COLUMNS = [
  'requested',
  'assigned',
  'en_route',
  'at_pickup',
  'to_hospital',
] as const satisfies readonly BookingStatus[];
export type BoardStatus = (typeof BOARD_COLUMNS)[number];

export const STATUS_LABEL: Record<BookingStatus, string> = {
  requested: 'Requested',
  assigned: 'Assigned',
  en_route: 'En route',
  at_pickup: 'At pickup',
  to_hospital: 'To hospital',
  completed: 'Completed',
  cancelled: 'Cancelled',
};

export const PRIORITY_LABEL: Record<BookingPriority, string> = {
  critical: 'Critical',
  urgent: 'Urgent',
  normal: 'Normal',
};

/**
 * The next step after each status, for PATCH /bookings/:id/status. Mirrors
 * backend/src/domain/stateMachine.ts; the API stays the judge and answers 409
 * INVALID_TRANSITION if the board was stale. `requested` moves on through the
 * assign endpoint instead.
 */
export const NEXT_STATUS: Partial<Record<BookingStatus, BookingStatus>> = {
  assigned: 'en_route',
  en_route: 'at_pickup',
  at_pickup: 'to_hospital',
  to_hospital: 'completed',
};

/** Label of the main button on a card, per status. */
export const ACTION_LABEL: Partial<Record<BookingStatus, string>> = {
  requested: 'Assign nearest',
  assigned: 'Mark en route',
  en_route: 'Arrived at pickup',
  at_pickup: 'Leave for hospital',
  to_hospital: 'Mark completed',
};

/** Cancelling is allowed until the patient is on the way to hospital. */
export function isCancellable(status: BookingStatus): boolean {
  return (
    status === 'requested' ||
    status === 'assigned' ||
    status === 'en_route' ||
    status === 'at_pickup'
  );
}
