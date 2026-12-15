import { z } from 'zod';

/** Days are IST calendar days (scoping doc Q9). */
export const REPORT_TIMEZONE = 'Asia/Kolkata';

/** Today's date in IST as YYYY-MM-DD. */
export function todayInIst(now: Date = new Date()): string {
  // en-CA formats as YYYY-MM-DD.
  return new Intl.DateTimeFormat('en-CA', { timeZone: REPORT_TIMEZONE }).format(now);
}

/** True for a real calendar date ("2026-02-30" is not). */
function isCalendarDate(value: string): boolean {
  const [y, m, d] = value.split('-').map(Number) as [number, number, number];
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

/** GET /reports/daily-summary?date=YYYY-MM-DD (default: today in IST). */
export const DailySummaryQuery = z.strictObject({
  date: z
    .string({ error: 'date must be a date as YYYY-MM-DD' })
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'date must be a date as YYYY-MM-DD')
    .refine(isCalendarDate, 'date must be a real calendar date')
    // String comparison works for YYYY-MM-DD.
    .refine((d) => d <= todayInIst(), 'date must not be in the future')
    .optional(),
});
export type DailySummaryQuery = z.output<typeof DailySummaryQuery>;
