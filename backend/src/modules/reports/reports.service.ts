import type { Pool } from 'pg';
import type { DailySummary, PrioritySummary } from '../../types/api.js';
import { BOOKING_PRIORITIES, BOOKING_STATUSES, type BookingStatus } from '../../types/enums.js';
import { summaryGroups, type SummaryGroup } from './reports.repository.js';
import { REPORT_TIMEZONE } from './reports.schemas.js';

/** Mean minutes to 1 decimal, or null without a sample. */
function avgMinutes(seconds: number, sample: number): number | null {
  return sample === 0 ? null : Math.round((seconds / sample / 60) * 10) / 10;
}

/** Folds the per-(status, priority) groups into the summary shape. Pure. */
export function buildDailySummary(date: string, groups: readonly SummaryGroup[]): DailySummary {
  const byStatus = Object.fromEntries(BOOKING_STATUSES.map((s) => [s, 0])) as Record<
    BookingStatus,
    number
  >;
  for (const g of groups) byStatus[g.status] += g.bookings;

  const byPriority: PrioritySummary[] = BOOKING_PRIORITIES.map((priority) => {
    const mine = groups.filter((g) => g.priority === priority);
    const sample = mine.reduce((n, g) => n + g.pickupSample, 0);
    const seconds = mine.reduce((n, g) => n + g.pickupSeconds, 0);
    return {
      priority,
      bookings: mine.reduce((n, g) => n + g.bookings, 0),
      avgMinutesToPickup: avgMinutes(seconds, sample),
      pickupSample: sample,
    };
  });

  const sample = groups.reduce((n, g) => n + g.pickupSample, 0);
  const seconds = groups.reduce((n, g) => n + g.pickupSeconds, 0);
  return {
    date,
    timezone: REPORT_TIMEZONE,
    totalBookings: groups.reduce((n, g) => n + g.bookings, 0),
    byStatus,
    byPriority,
    avgMinutesToPickup: avgMinutes(seconds, sample),
    pickupSample: sample,
  };
}

export async function dailySummary(pool: Pool, date: string): Promise<DailySummary> {
  return buildDailySummary(date, await summaryGroups(pool, date));
}
