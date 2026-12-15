import { HYDERABAD_AREAS } from '../types/areas.js';
import { haversineKm, type LatLng } from './geo.js';

/** The named area whose centre is closest to `point` (straight-line distance). */
export function nearestArea(point: LatLng): string {
  let best = HYDERABAD_AREAS[0]!;
  let bestKm = Infinity;
  for (const area of HYDERABAD_AREAS) {
    const km = haversineKm(point, area);
    if (km < bestKm) {
      best = area;
      bestKm = km;
    }
  }
  return best.name;
}
