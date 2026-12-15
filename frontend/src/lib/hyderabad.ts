import type { LatLng } from '../types/api';

/** Area shortcuts for the pickup fields (approximate centres). */
export const AREAS: readonly ({ name: string } & LatLng)[] = [
  { name: 'Ameerpet', latitude: 17.4375, longitude: 78.4483 },
  { name: 'Banjara Hills', latitude: 17.4126, longitude: 78.4482 },
  { name: 'Begumpet', latitude: 17.4447, longitude: 78.4664 },
  { name: 'Charminar', latitude: 17.3616, longitude: 78.4747 },
  { name: 'Dilsukhnagar', latitude: 17.3688, longitude: 78.5247 },
  { name: 'Gachibowli', latitude: 17.4401, longitude: 78.3489 },
  { name: 'HITEC City', latitude: 17.4435, longitude: 78.3772 },
  { name: 'Kondapur', latitude: 17.4622, longitude: 78.3568 },
  { name: 'Kukatpally', latitude: 17.4948, longitude: 78.3996 },
  { name: 'LB Nagar', latitude: 17.3457, longitude: 78.5522 },
  { name: 'Madhapur', latitude: 17.4483, longitude: 78.3915 },
  { name: 'Mehdipatnam', latitude: 17.3959, longitude: 78.4312 },
  { name: 'Secunderabad', latitude: 17.4399, longitude: 78.4983 },
  { name: 'Tolichowki', latitude: 17.399, longitude: 78.4207 },
  { name: 'Uppal', latitude: 17.4058, longitude: 78.5591 },
];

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
