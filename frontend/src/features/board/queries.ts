import { useQuery } from '@tanstack/react-query';
import { listBookings, type ListBookingsParams } from '../../api/bookings';
import { listAmbulances } from '../../api/catalog';
import { queryKeys } from '../../api/queryKeys';
import { POLL_MS } from '../../app/queryClient';

/** Most active bookings the board shows at once (the API's max page size). */
export const BOARD_PAGE_SIZE = 100;

/** Active bookings, critical first then oldest first (the API's order), polled. */
export function useActiveBookings(filters: Pick<ListBookingsParams, 'priority' | 'q'> = {}) {
  const params: ListBookingsParams = { active: true, pageSize: BOARD_PAGE_SIZE, ...filters };
  return useQuery({
    queryKey: queryKeys.bookingList(params),
    queryFn: ({ signal }) => listBookings(params, signal),
    refetchInterval: POLL_MS,
    placeholderData: (previous) => previous,
  });
}

/** The whole fleet, polled (KPI strip; the Fleet page in M8). */
export function useAmbulances() {
  return useQuery({
    queryKey: queryKeys.ambulances,
    queryFn: ({ signal }) => listAmbulances({}, signal),
    refetchInterval: POLL_MS,
  });
}
