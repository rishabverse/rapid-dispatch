import { useMutation, useQueryClient } from '@tanstack/react-query';
import { assignBooking, createBooking, updateBookingStatus } from '../../api/bookings';
import { queryKeys } from '../../api/queryKeys';
import type { BookingStatus } from '../../types/enums';
import type { CreateBookingRequest } from '../../types/api';

/**
 * Every booking action changes bookings and, usually, ambulances. Refetch both
 * when it settles, success or not: after a 409 the board must show what the
 * other dispatcher did.
 */
function useRefreshAfter() {
  const client = useQueryClient();
  return () =>
    Promise.all([
      client.invalidateQueries({ queryKey: queryKeys.bookings }),
      client.invalidateQueries({ queryKey: queryKeys.ambulances }),
      client.invalidateQueries({ queryKey: queryKeys.reports }),
    ]);
}

export function useAssignBooking() {
  const onSettled = useRefreshAfter();
  return useMutation({ mutationFn: (id: string) => assignBooking(id), onSettled });
}

export function useChangeStatus() {
  const onSettled = useRefreshAfter();
  return useMutation({
    mutationFn: ({ id, status, reason }: { id: string; status: BookingStatus; reason?: string }) =>
      updateBookingStatus(id, reason ? { status, reason } : { status }),
    onSettled,
  });
}

export function useCreateBooking() {
  const onSettled = useRefreshAfter();
  return useMutation({
    mutationFn: (body: CreateBookingRequest) => createBooking(body),
    onSettled,
  });
}
