import type {
  AssignResponse,
  Booking,
  BookingDetail,
  CreateBookingRequest,
  PaginatedResponse,
  UpdateStatusRequest,
} from '../types/api';
import type { BookingPriority, BookingStatus } from '../types/enums';
import { ApiError, request } from './client';

export interface ListBookingsParams {
  status?: BookingStatus[];
  priority?: BookingPriority[];
  /** true: only bookings that are not completed or cancelled. */
  active?: boolean;
  /** Patient name or phone. */
  q?: string;
  page?: number;
  pageSize?: number;
}

export function listBookings(params: ListBookingsParams = {}, signal?: AbortSignal) {
  return request<PaginatedResponse<Booking>>('/bookings', {
    signal,
    query: {
      status: params.status?.join(','),
      priority: params.priority?.join(','),
      active: params.active,
      q: params.q?.trim(),
      page: params.page,
      pageSize: params.pageSize,
    },
  });
}

export function getBooking(id: string, signal?: AbortSignal) {
  return request<BookingDetail>(`/bookings/${encodeURIComponent(id)}`, { signal });
}

export function createBooking(body: CreateBookingRequest) {
  return request<BookingDetail>('/bookings', { method: 'POST', body });
}

export function assignBooking(id: string) {
  return request<AssignResponse>(`/bookings/${encodeURIComponent(id)}/assign`, { method: 'POST' });
}

export function updateBookingStatus(id: string, body: UpdateStatusRequest) {
  return request<BookingDetail>(`/bookings/${encodeURIComponent(id)}/status`, {
    method: 'PATCH',
    body,
  });
}

/**
 * An active booking from the same phone within 200 m, as listed in a
 * 409 POSSIBLE_DUPLICATE (mirrors backend/src/domain/duplicates.ts).
 */
export interface PossibleDuplicate {
  id: string;
  patientName: string;
  status: BookingStatus;
  pickup: { latitude: number; longitude: number };
  createdAt: string;
  distanceMeters: number;
}

/** The bookings a POSSIBLE_DUPLICATE error points at; empty for any other error. */
export function duplicatesOf(error: unknown): PossibleDuplicate[] {
  if (!(error instanceof ApiError) || error.code !== 'POSSIBLE_DUPLICATE') return [];
  const list = error.details.duplicates;
  return Array.isArray(list) ? (list as PossibleDuplicate[]) : [];
}
