import type { AmbulanceType, BookingPriority } from '@rapid-dispatch/shared';
import { haversineKm, type LatLng } from './geo.js';

/** An available ambulance, as read (and locked) by the assign transaction. */
export interface AmbulanceCandidate extends LatLng {
  id: string;
  vehicleNumber: string;
  type: AmbulanceType;
}

export interface BookingToAssign {
  priority: BookingPriority;
  pickup: LatLng;
}

export interface Selection {
  ambulance: AmbulanceCandidate;
  /** Straight-line km from the ambulance to the pickup point (unrounded). */
  distanceKm: number;
  /** Shown to the dispatcher so the choice is explainable. */
  selectionReason: string;
}

/**
 * Picks the ambulance for a booking (D-06, scoping doc 6.1). Pure: no I/O.
 *
 *   critical        -> nearest ALS, else nearest BLS
 *   urgent / normal -> nearest BLS, else nearest ALS (keeps scarce ALS free for critical calls)
 *
 * Returns null when there are no candidates (-> 409 NO_AMBULANCE_AVAILABLE).
 */
export function selectAmbulance(
  booking: BookingToAssign,
  candidates: readonly AmbulanceCandidate[],
): Selection | null {
  const preferred: AmbulanceType = booking.priority === 'critical' ? 'ALS' : 'BLS';
  const fallback: AmbulanceType = preferred === 'ALS' ? 'BLS' : 'ALS';

  const first = nearestOfType(booking.pickup, candidates, preferred);
  if (first) {
    const selectionReason =
      preferred === 'ALS'
        ? 'ALS preferred for critical'
        : `Nearest BLS for ${booking.priority} (ALS kept free for critical calls)`;
    return { ...first, selectionReason };
  }

  const second = nearestOfType(booking.pickup, candidates, fallback);
  if (second) {
    return { ...second, selectionReason: `No ${preferred} free, fell back to ${fallback}` };
  }

  return null;
}

function nearestOfType(
  pickup: LatLng,
  candidates: readonly AmbulanceCandidate[],
  type: AmbulanceType,
): Omit<Selection, 'selectionReason'> | null {
  let best: Omit<Selection, 'selectionReason'> | null = null;
  for (const ambulance of candidates) {
    if (ambulance.type !== type) continue;
    const distanceKm = haversineKm(pickup, ambulance);
    if (!best || isCloser(distanceKm, ambulance, best)) {
      best = { ambulance, distanceKm };
    }
  }
  return best;
}

/**
 * Compares at 1 m resolution; on a tie the lower vehicle number wins, so the
 * result never depends on the order rows came back from the database.
 */
function isCloser(
  distanceKm: number,
  ambulance: AmbulanceCandidate,
  best: Omit<Selection, 'selectionReason'>,
): boolean {
  const metres = Math.round(distanceKm * 1000);
  const bestMetres = Math.round(best.distanceKm * 1000);
  if (metres !== bestMetres) return metres < bestMetres;
  return ambulance.vehicleNumber < best.ambulance.vehicleNumber;
}
