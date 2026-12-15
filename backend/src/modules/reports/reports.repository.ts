import type { Queryable } from '../../db/transaction.js';
import type { BookingPriority, BookingStatus } from '../../types/enums.js';
import { REPORT_TIMEZONE } from './reports.schemas.js';

/** Counts and pickup times for one (current status, priority) pair. */
export interface SummaryGroup {
  status: BookingStatus;
  priority: BookingPriority;
  bookings: number;
  /** Bookings in this group that reached at_pickup. */
  pickupSample: number;
  /** Sum over those of seconds from requested to first at_pickup. */
  pickupSeconds: number;
}

/**
 * Bookings created on `date` (an IST calendar day), grouped by current status
 * and priority. Time to pickup comes from the status history: the first
 * at_pickup row minus the requested row (created_at if that row is missing).
 * The day is a half-open range on created_at, so midnight belongs to one day.
 */
export async function summaryGroups(db: Queryable, date: string): Promise<SummaryGroup[]> {
  const { rows } = await db.query<SummaryGroup>(
    `WITH day AS (
       SELECT b.status,
              b.priority,
              COALESCE(
                (SELECT min(h.changed_at) FROM booking_status_history h
                  WHERE h.booking_id = b.id AND h.to_status = 'requested'),
                b.created_at) AS requested_at,
              (SELECT min(h.changed_at) FROM booking_status_history h
                WHERE h.booking_id = b.id AND h.to_status = 'at_pickup') AS pickup_at
         FROM bookings b
        WHERE b.created_at >= ($1::date)::timestamp AT TIME ZONE $2
          AND b.created_at <  ($1::date + 1)::timestamp AT TIME ZONE $2
     )
     SELECT status,
            priority,
            count(*)::int                                                   AS "bookings",
            count(pickup_at)::int                                           AS "pickupSample",
            COALESCE(sum(extract(epoch FROM pickup_at - requested_at)), 0)::float8
                                                                            AS "pickupSeconds"
       FROM day
      GROUP BY status, priority`,
    [date, REPORT_TIMEZONE],
  );
  return rows;
}
