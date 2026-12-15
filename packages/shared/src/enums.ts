/**
 * Enumerations shared by the API (zod schemas, SQL enums) and the UI (dropdowns, badges).
 * Mirrors the Postgres ENUM types; see FEATURE_SCOPING section 4.1.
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
