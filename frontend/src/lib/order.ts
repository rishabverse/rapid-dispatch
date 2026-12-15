import type { Booking } from '../types/api';
import { PRIORITY_RANK, type BookingStatus } from '../types/enums';

/**
 * Card order inside one board column.
 * - Requested: who gets an ambulance next. Critical first, then urgent, then
 *   normal; within a priority, whoever asked first (the order auto-dispatch
 *   serves them in).
 * - Every other column: the most recent change on top (`updatedAt` is when
 *   the booking reached its current status).
 */
export function orderColumn(status: BookingStatus, cards: readonly Booking[]): Booking[] {
  const sorted = [...cards];
  if (status === 'requested') {
    sorted.sort(
      (a, b) =>
        PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] ||
        a.createdAt.localeCompare(b.createdAt) ||
        a.id.localeCompare(b.id),
    );
  } else {
    sorted.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id));
  }
  return sorted;
}
