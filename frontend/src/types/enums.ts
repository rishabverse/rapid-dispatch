// Copied from backend/src/types by `npm run types:sync`. Do not edit here:
// change the backend file, then sync. `npm run types:check` guards drift.

/**
 * Enumerations used by the API (zod schemas, SQL enums). The frontend mirrors them.
 * Must match the Postgres ENUM types in migrations/ (scoping doc 4.1).
 */

export const AMBULANCE_TYPES = ['BLS', 'ALS'] as const;
export type AmbulanceType = (typeof AMBULANCE_TYPES)[number];

export const AMBULANCE_STATUSES = ['available', 'busy'] as const;
export type AmbulanceStatus = (typeof AMBULANCE_STATUSES)[number];

export const BOOKING_PRIORITIES = ['critical', 'urgent', 'normal'] as const;
export type BookingPriority = (typeof BOOKING_PRIORITIES)[number];

/** Sort rank: lower comes first on the board (critical on top). */
export const PRIORITY_RANK: Readonly<Record<BookingPriority, number>> = {
  critical: 0,
  urgent: 1,
  normal: 2,
};

export const BOOKING_STATUSES = [
  'requested',
  'assigned',
  'en_route',
  'at_pickup',
  'to_hospital',
  'completed',
  'cancelled',
] as const;
export type BookingStatus = (typeof BOOKING_STATUSES)[number];

export const TERMINAL_STATUSES: readonly BookingStatus[] = ['completed', 'cancelled'];

/**
 * Statuses in which a booking holds an ambulance. Must match the WHERE clause
 * of the uq_one_active_booking_per_ambulance index.
 */
export const ON_TRIP_STATUSES: readonly BookingStatus[] = [
  'assigned',
  'en_route',
  'at_pickup',
  'to_hospital',
];

/**
 * Target wait, in minutes from request to an ambulance being assigned. Past
 * it the board flags the booking as over target; nothing is ever cancelled
 * automatically. Shared with the frontend through the types copy.
 */
export const WAIT_TARGET_MINUTES: Readonly<Record<BookingPriority, number>> = {
  critical: 2,
  urgent: 5,
  normal: 10,
};
