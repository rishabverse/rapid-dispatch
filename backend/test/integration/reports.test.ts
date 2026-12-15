import { describe, expect, it } from 'vitest';
import { todayInIst } from '../../src/modules/reports/reports.schemas.js';
import type { DailySummary } from '../../src/types/api.js';
import type { BookingPriority, BookingStatus } from '../../src/types/enums.js';
import { bookingBody, useTestContext } from '../helpers/context.js';

const ctx = useTestContext();

interface Spec {
  priority: BookingPriority;
  status: BookingStatus;
  /** UTC instant the booking was created (and requested). */
  createdAt: string;
  /** Minutes after creation that it reached at_pickup, if it did. */
  pickupAfterMin?: number;
}

/**
 * Creates a booking through the API, then rewrites its timestamps, status and
 * history in SQL so the test controls the clock. Statuses that need an
 * ambulance get a different seeded one each.
 */
async function seed(specs: Spec[]): Promise<void> {
  const { rows: fleet } = await ctx.pool.query<{ id: string }>(
    'SELECT id FROM ambulances ORDER BY vehicle_number',
  );
  for (const [i, spec] of specs.entries()) {
    const res = await ctx.api
      .post('/api/v1/bookings')
      .send(bookingBody(ctx.hospitals[0]!.id, { priority: spec.priority }));
    expect(res.status).toBe(201);
    const id: string = res.body.id;
    const needsAmbulance = !['requested', 'cancelled'].includes(spec.status);
    await ctx.pool.query(
      `UPDATE bookings SET created_at = $2, status = $3, ambulance_id = $4 WHERE id = $1`,
      [id, spec.createdAt, spec.status, needsAmbulance ? fleet[i]!.id : null],
    );
    await ctx.pool.query(
      `UPDATE booking_status_history SET changed_at = $2 WHERE booking_id = $1`,
      [id, spec.createdAt],
    );
    if (spec.pickupAfterMin !== undefined) {
      await ctx.pool.query(
        `INSERT INTO booking_status_history (booking_id, from_status, to_status, changed_at)
         VALUES ($1, 'en_route', 'at_pickup', $2::timestamptz + make_interval(mins => $3))`,
        [id, spec.createdAt, spec.pickupAfterMin],
      );
    }
  }
}

async function summary(date?: string): Promise<DailySummary> {
  const res = await ctx.api.get('/api/v1/reports/daily-summary').query(date ? { date } : {});
  expect(res.status).toBe(200);
  return res.body;
}

describe('GET /reports/daily-summary', () => {
  it('counts a booking on the IST day it was created (23:59 vs 00:01 IST)', async () => {
    await seed([
      // 18:29 UTC = 23:59 IST on the 14th; 18:31 UTC = 00:01 IST on the 15th.
      { priority: 'normal', status: 'requested', createdAt: '2026-12-14T18:29:00Z' },
      { priority: 'urgent', status: 'requested', createdAt: '2026-12-14T18:31:00Z' },
    ]);
    const day14 = await summary('2026-12-14');
    const day15 = await summary('2026-12-15');
    expect(day14.totalBookings).toBe(1);
    expect(day14.byPriority.find((p) => p.priority === 'normal')!.bookings).toBe(1);
    expect(day15.totalBookings).toBe(1);
    expect(day15.byPriority.find((p) => p.priority === 'urgent')!.bookings).toBe(1);
  });

  it('counts current statuses and averages requested -> at_pickup over those that got there', async () => {
    const day = '2026-12-10';
    await seed([
      {
        priority: 'critical',
        status: 'completed',
        createdAt: '2026-12-10T04:00:00Z',
        pickupAfterMin: 6,
      },
      {
        priority: 'critical',
        status: 'at_pickup',
        createdAt: '2026-12-10T05:00:00Z',
        pickupAfterMin: 10,
      },
      {
        priority: 'urgent',
        status: 'to_hospital',
        createdAt: '2026-12-10T06:00:00Z',
        pickupAfterMin: 15,
      },
      { priority: 'urgent', status: 'cancelled', createdAt: '2026-12-10T07:00:00Z' },
      { priority: 'normal', status: 'requested', createdAt: '2026-12-10T08:00:00Z' },
    ]);

    expect(await summary(day)).toEqual({
      date: day,
      timezone: 'Asia/Kolkata',
      totalBookings: 5,
      byStatus: {
        requested: 1,
        assigned: 0,
        en_route: 0,
        at_pickup: 1,
        to_hospital: 1,
        completed: 1,
        cancelled: 1,
      },
      byPriority: [
        { priority: 'critical', bookings: 2, avgMinutesToPickup: 8, pickupSample: 2 },
        { priority: 'urgent', bookings: 2, avgMinutesToPickup: 15, pickupSample: 1 },
        { priority: 'normal', bookings: 1, avgMinutesToPickup: null, pickupSample: 0 },
      ],
      // (6 + 10 + 15) / 3 = 10.33 -> 10.3
      avgMinutesToPickup: 10.3,
      pickupSample: 3,
    });
  });

  it('returns zeros and null averages for a day without bookings', async () => {
    const s = await summary('2026-01-01');
    expect(s.totalBookings).toBe(0);
    expect(Object.values(s.byStatus).every((n) => n === 0)).toBe(true);
    expect(s.byPriority.map((p) => p.priority)).toEqual(['critical', 'urgent', 'normal']);
    expect(s.avgMinutesToPickup).toBeNull();
    expect(s.pickupSample).toBe(0);
  });

  it('defaults to today in IST', async () => {
    const res = await ctx.api.post('/api/v1/bookings').send(bookingBody(ctx.hospitals[0]!.id));
    expect(res.status).toBe(201);
    const s = await summary();
    expect(s.date).toBe(todayInIst());
    expect(s.totalBookings).toBe(1);
    expect(s.byStatus.requested).toBe(1);
  });

  it.each([
    ['date=2026-02-30', 'date must be a real calendar date'],
    ['date=16-12-2026', 'date must be a date as YYYY-MM-DD'],
    ['date=2999-01-01', 'date must not be in the future'],
  ])('rejects ?%s with 400 INVALID_QUERY', async (query, message) => {
    const res = await ctx.api.get(`/api/v1/reports/daily-summary?${query}`);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('INVALID_QUERY');
    expect(res.body.error.details.fields).toEqual({ date: message });
  });

  it('rejects unknown query parameters', async () => {
    const res = await ctx.api.get('/api/v1/reports/daily-summary?day=2026-12-10');
    expect(res.status).toBe(400);
    expect(res.body.error.details.fields).toHaveProperty('day');
  });
});
