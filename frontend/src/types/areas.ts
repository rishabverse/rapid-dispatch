// Copied from backend/src/types by `npm run types:sync`. Do not edit here:
// change the backend file, then sync. `npm run types:check` guards drift.

/**
 * Named areas of Hyderabad with approximate centres. The API names a pickup
 * or an ambulance's position after the nearest one ("Near Kukatpally"); the
 * dispatcher form offers them as pickup shortcuts. Reference data, shared
 * with the frontend through the types copy.
 */
export const HYDERABAD_AREAS: readonly { name: string; latitude: number; longitude: number }[] = [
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
