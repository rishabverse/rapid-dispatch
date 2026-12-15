import { useQuery } from '@tanstack/react-query';
import { queryKeys } from '../../api/queryKeys';
import { getDailySummary } from '../../api/reports';

/** How often today's summary refreshes; past days do not change. */
export const SUMMARY_POLL_MS = 30_000;

/**
 * The daily summary for one IST day. Today's keeps refreshing (bookings move
 * through their statuses all day); a past day is fetched once. Booking
 * mutations also invalidate it, so an action shows up without waiting.
 */
export function useDailySummary(date: string, { today }: { today: boolean }) {
  return useQuery({
    queryKey: queryKeys.dailySummary(date),
    queryFn: ({ signal }) => getDailySummary(date, signal),
    refetchInterval: today ? SUMMARY_POLL_MS : false,
    staleTime: today ? 0 : Infinity,
  });
}
