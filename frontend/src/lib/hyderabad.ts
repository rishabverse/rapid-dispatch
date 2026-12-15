import type { LatLng } from '../types/api';
import { HYDERABAD_AREAS } from '../types/areas';

/** Area shortcuts for the pickup fields: the API's own named areas (approximate centres). */
export const AREAS = HYDERABAD_AREAS;

/**
 * A random point in the city (inside the API's service area of
 * 17.2–17.65 N, 78.2–78.75 E), to 4 decimals (~11 m).
 */
export function randomPickup(random: () => number = Math.random): LatLng {
  const round = (n: number) => Math.round(n * 10_000) / 10_000;
  return {
    latitude: round(17.33 + random() * (17.52 - 17.33)),
    longitude: round(78.33 + random() * (78.57 - 78.33)),
  };
}
