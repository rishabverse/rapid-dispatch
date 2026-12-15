import type { ListBookingsParams } from './bookings';

/**
 * TanStack Query keys in one place, so a mutation can invalidate exactly the
 * data it changed (e.g. an assign touches bookings and ambulances).
 */
export const queryKeys = {
  bookings: ['bookings'] as const,
  bookingList: (params: ListBookingsParams) => ['bookings', 'list', params] as const,
  booking: (id: string) => ['bookings', 'detail', id] as const,
  ambulances: ['ambulances'] as const,
  hospitals: ['hospitals'] as const,
  reports: ['reports'] as const,
  dailySummary: (date: string) => ['reports', 'daily-summary', date] as const,
};
