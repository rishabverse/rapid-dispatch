import type { BookingStatus } from '../types/enums.js';
import { haversineKm, type LatLng } from './geo.js';

/** A new request this close to an active booking from the same phone is a likely repeat. */
export const DUPLICATE_RADIUS_METERS = 200;

/** An active booking already raised from the caller's phone number. */
export interface CallerActiveBooking {
  id: string;
  patientName: string;
  status: BookingStatus;
  pickup: LatLng;
  createdAt: string;
}

export interface PossibleDuplicate extends CallerActiveBooking {
  distanceMeters: number;
}

/**
 * Of the caller's active bookings (same phone), returns those whose pickup is
 * within `radiusMeters` of the new pickup, nearest first. Pure: no I/O.
 *
 * Both conditions are needed: a different caller at the same spot (another
 * bystander) or the same caller elsewhere (booking for a relative) is not
 * flagged. Flagging never blocks for good: the dispatcher can confirm.
 */
export function findPossibleDuplicates(
  pickup: LatLng,
  callerActiveBookings: readonly CallerActiveBooking[],
  radiusMeters: number = DUPLICATE_RADIUS_METERS,
): PossibleDuplicate[] {
  return callerActiveBookings
    .map((b) => ({ ...b, distanceMeters: Math.round(haversineKm(pickup, b.pickup) * 1000) }))
    .filter((b) => b.distanceMeters <= radiusMeters)
    .sort((a, b) => a.distanceMeters - b.distanceMeters);
}
