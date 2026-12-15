import type { AmbulanceStatus, AmbulanceType, BookingPriority, BookingStatus } from './enums.js';

/**
 * The API contract: JSON shapes the API sends and accepts (camelCase;
 * timestamps are ISO-8601 UTC strings). The frontend mirrors this file.
 */

export interface LatLng {
  latitude: number;
  longitude: number;
}

export interface HospitalRef {
  id: string;
  name: string;
}

export interface Hospital extends HospitalRef {
  area: string | null;
  location: LatLng;
}

export interface AmbulanceRef {
  id: string;
  vehicleNumber: string;
  type: AmbulanceType;
}

export interface Ambulance extends AmbulanceRef {
  status: AmbulanceStatus;
  location: LatLng;
  baseArea: string | null;
  /** The active booking this ambulance is serving, if busy. */
  currentBookingId: string | null;
  updatedAt: string;
}

export interface Booking {
  id: string;
  patientName: string;
  /** E.164, e.g. +919876543210 */
  phone: string;
  pickup: LatLng;
  priority: BookingPriority;
  status: BookingStatus;
  hospital: HospitalRef;
  ambulance: AmbulanceRef | null;
  distanceKm: number | null;
  etaMinutes: number | null;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface StatusHistoryEntry {
  fromStatus: BookingStatus | null;
  toStatus: BookingStatus;
  ambulanceId: string | null;
  changedAt: string;
}

export interface BookingDetail extends Booking {
  history: StatusHistoryEntry[];
}

export interface Pagination {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export interface ListResponse<T> {
  data: T[];
}

export interface PaginatedResponse<T> extends ListResponse<T> {
  pagination: Pagination;
}

export interface CreateBookingRequest {
  patientName: string;
  phone: string;
  pickup: LatLng;
  hospitalId: string;
  priority: BookingPriority;
  notes?: string;
  /** Create even if the caller already has an active booking within 200 m. */
  confirmNewIncident?: boolean;
}

export const ERROR_CODES = [
  'VALIDATION_ERROR',
  'INVALID_ID',
  'INVALID_QUERY',
  'BOOKING_NOT_FOUND',
  'HOSPITAL_NOT_FOUND',
  'ROUTE_NOT_FOUND',
  'POSSIBLE_DUPLICATE',
  'INVALID_TRANSITION',
  'USE_ASSIGN_ENDPOINT',
  'NO_AMBULANCE_AVAILABLE',
  'AMBULANCE_ALREADY_ASSIGNED',
  'PAYLOAD_TOO_LARGE',
  'UNSUPPORTED_MEDIA_TYPE',
  'INTERNAL_ERROR',
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];

/** Every error response has this body. */
export interface ApiErrorBody {
  error: {
    code: ErrorCode;
    message: string;
    details?: Record<string, unknown>;
  };
}
