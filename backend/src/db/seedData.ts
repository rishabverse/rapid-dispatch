import type { AmbulanceType } from '../types/enums.js';

/** Fictional fleet spread around Hyderabad (scoping doc 4.6): 5 ALS, 7 BLS. */
export interface SeedAmbulance {
  vehicleNumber: string;
  type: AmbulanceType;
  baseArea: string;
  latitude: number;
  longitude: number;
}

export interface SeedHospital {
  /** Fixed, so API examples and docs can refer to a real hospital on any machine. */
  id: string;
  name: string;
  area: string;
  latitude: number;
  longitude: number;
}

// Kept as one row per entry so it reads like the table in scoping doc 4.6.
// prettier-ignore
export const SEED_AMBULANCES: readonly SeedAmbulance[] = [
  { vehicleNumber: 'TS09EA1001', type: 'ALS', baseArea: 'Gachibowli', latitude: 17.4401, longitude: 78.3489 },
  { vehicleNumber: 'TS09EA1002', type: 'BLS', baseArea: 'HITEC City', latitude: 17.4435, longitude: 78.3772 },
  { vehicleNumber: 'TS09EA1003', type: 'BLS', baseArea: 'Kukatpally', latitude: 17.4948, longitude: 78.3996 },
  { vehicleNumber: 'TS09EA1004', type: 'ALS', baseArea: 'Ameerpet', latitude: 17.4375, longitude: 78.4483 },
  { vehicleNumber: 'TS09EA1005', type: 'BLS', baseArea: 'Banjara Hills', latitude: 17.4126, longitude: 78.4482 },
  { vehicleNumber: 'TS09EA1006', type: 'ALS', baseArea: 'Secunderabad', latitude: 17.4399, longitude: 78.4983 },
  { vehicleNumber: 'TS09EA1007', type: 'BLS', baseArea: 'Begumpet', latitude: 17.4447, longitude: 78.4664 },
  { vehicleNumber: 'TS09EA1008', type: 'BLS', baseArea: 'Charminar', latitude: 17.3616, longitude: 78.4747 },
  { vehicleNumber: 'TS09EA1009', type: 'ALS', baseArea: 'LB Nagar', latitude: 17.3457, longitude: 78.5522 },
  { vehicleNumber: 'TS09EA1010', type: 'BLS', baseArea: 'Uppal', latitude: 17.4058, longitude: 78.5591 },
  { vehicleNumber: 'TS09EA1011', type: 'BLS', baseArea: 'Mehdipatnam', latitude: 17.3959, longitude: 78.4312 },
  { vehicleNumber: 'TS09EA1012', type: 'ALS', baseArea: 'Kondapur', latitude: 17.4622, longitude: 78.3568 },
];

// prettier-ignore
export const SEED_HOSPITALS: readonly SeedHospital[] = [
  { id: 'a1b2c3d4-0000-4000-8000-000000000001', name: 'CityCare Hospital', area: 'Gachibowli', latitude: 17.4433, longitude: 78.361 },
  { id: 'a1b2c3d4-0000-4000-8000-000000000002', name: 'Lakeview Medical Centre', area: 'Banjara Hills', latitude: 17.4156, longitude: 78.4347 },
  { id: 'a1b2c3d4-0000-4000-8000-000000000003', name: 'Old City General Hospital', area: 'Charminar', latitude: 17.37, longitude: 78.48 },
  { id: 'a1b2c3d4-0000-4000-8000-000000000004', name: 'Northside Trauma Centre', area: 'Kukatpally', latitude: 17.485, longitude: 78.41 },
  { id: 'a1b2c3d4-0000-4000-8000-000000000005', name: 'Eastern Multispeciality', area: 'Uppal', latitude: 17.4, longitude: 78.55 },
  { id: 'a1b2c3d4-0000-4000-8000-000000000006', name: 'Cantonment Hospital', area: 'Secunderabad', latitude: 17.45, longitude: 78.5 },
];
