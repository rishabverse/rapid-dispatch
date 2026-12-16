import type { Booking } from '../types/api';
import { PRIORITY_RANK, type BookingStatus } from '../types/enums';

/**
 * Card order inside one board column: critical first, then urgent, then
 * normal, in every column. Within a priority:
 * - Requested: whoever asked first (the order auto-dispatch serves them in).
 * - Every other column: the most recent change on top (`updatedAt` is when
 *   the booking reached its current status).
 */
export function orderColumn(status: BookingStatus, cards: readonly Booking[]): Booking[] {
  const withinPriority =
    status === 'requested'
      ? (a: Booking, b: Booking) => a.createdAt.localeCompare(b.createdAt)
      : (a: Booking, b: Booking) => b.updatedAt.localeCompare(a.updatedAt);
  return [...cards].sort(
    (a, b) =>
      PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] ||
      withinPriority(a, b) ||
      a.id.localeCompare(b.id),
  );
}
