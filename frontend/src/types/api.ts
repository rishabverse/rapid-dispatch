// Copied from backend/src/types by `npm run types:sync`. Do not edit here:
// change the backend file, then sync. `npm run types:check` guards drift.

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
  /** The named area nearest to `location`, e.g. "Gachibowli". */
  locationArea: string;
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
  /** Free-text address or landmark typed by the dispatcher, if any. */
  pickupAddress: string | null;
  /** The named area nearest to `pickup`, e.g. "Kukatpally". */
  pickupArea: string;
  priority: BookingPriority;
  status: BookingStatus;
  hospital: HospitalRef;
  ambulance: AmbulanceRef | null;
  distanceKm: number | null;
  etaMinutes: number | null;
  notes: string | null;
  /** First time an assign found no free ambulance (the booking is waiting for one). */
  noAmbulanceSince: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface StatusHistoryEntry {
  fromStatus: BookingStatus | null;
  toStatus: BookingStatus;
  ambulanceId: string | null;
  /** Free text given with the change, e.g. a cancellation reason. */
  reason: string | null;
  changedAt: string;
}

/**
 * An SMS the patient is sent: one per assignment and one for a completed
 * trip. Not stored: rebuilt from the status history with the same template
 * the notification worker uses.
 */
export interface PatientNotification {
  event: 'booking.waiting' | 'booking.assigned' | 'booking.completed';
  /** When the status change happened; the SMS is queued right after it. */
  at: string;
  /** E.164, the booking's phone. */
  to: string;
  text: string;
}

export interface BookingDetail extends Booking {
  history: StatusHistoryEntry[];
  /** Oldest first. */
  notifications: PatientNotification[];
}

/** Why and how an ambulance was chosen (POST /bookings/:id/assign). */
export interface Assignment {
  ambulance: AmbulanceRef;
  /** Straight-line km from the ambulance to the pickup, 2 decimals. */
  distanceKm: number;
  /** Rough estimate: road factor 1.4 at 25 km/h, minimum 2 minutes. */
  etaMinutes: number;
  selectionReason: string;
}

export interface AssignResponse extends BookingDetail {
  assignment: Assignment;
}

/** PATCH /bookings/:id/status body. */
export interface UpdateStatusRequest {
  status: BookingStatus;
  /** Only with status "cancelled". */
  reason?: string;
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
  /** Address or landmark, at most 200 characters. */
  pickupAddress?: string;
  hospitalId: string;
  priority: BookingPriority;
  notes?: string;
  /** Create even if the caller already has an active booking within 200 m. */
  confirmNewIncident?: boolean;
}

/** One priority's line in the daily summary. */
export interface PrioritySummary {
  priority: BookingPriority;
  bookings: number;
  /** Mean minutes from requested to first at_pickup, 1 decimal; null if none got there. */
  avgMinutesToPickup: number | null;
  /** How many of these bookings reached at_pickup (the average's sample size). */
  pickupSample: number;
}

/** GET /reports/daily-summary: bookings created on one IST calendar day. */
export interface DailySummary {
  /** YYYY-MM-DD, an IST calendar day. */
  date: string;
  timezone: 'Asia/Kolkata';
  totalBookings: number;
  /** Current status of that day's bookings; every status is present, zeros included. */
  byStatus: Record<BookingStatus, number>;
  /** critical, urgent, normal, in that order. */
  byPriority: PrioritySummary[];
  avgMinutesToPickup: number | null;
  pickupSample: number;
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
