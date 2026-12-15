import { describe, expect, it } from 'vitest';
import type { BookingDetail } from '../../src/types/api.js';
import { bookingBody, useTestContext } from '../helpers/context.js';
import { raceWhileLocked } from '../helpers/race.js';

/**
 * The key proof (scoping doc 11.4): one ambulance can never serve two active
 * bookings. Each race is forced, not hoped for: the requests are held inside
 * the database by a table lock until all of them are waiting, then released
 * together. Each test fails if the matching row lock is removed from the code.
 */
const ctx = useTestContext();

async function create(overrides: Parameters<typeof bookingBody>[1] = {}): Promise<BookingDetail> {
  const res = await ctx.api
    .post('/api/v1/bookings')
    .send(bookingBody(ctx.hospitals[0]!.id, overrides));
  expect(res.status).toBe(201);
  return res.body;
}

const assign = (id: string) => ctx.api.post(`/api/v1/bookings/${id}/assign`);
const patch = (id: string, status: string) =>
  ctx.api.patch(`/api/v1/bookings/${id}/status`).send({ status });

/** Invariant: no ambulance is on two active bookings, and busy <=> on exactly one. */
async function expectFleetConsistent(): Promise<void> {
  const { rows } = await ctx.pool.query(
    `SELECT a.vehicle_number, a.status, count(b.id)::int AS active
       FROM ambulances a
       LEFT JOIN bookings b
              ON b.ambulance_id = a.id
             AND b.status IN ('assigned', 'en_route', 'at_pickup', 'to_hospital')
      GROUP BY a.id`,
  );
  for (const r of rows) {
    expect(r.active, `${r.vehicle_number} active bookings`).toBeLessThanOrEqual(1);
    expect(r.status, `${r.vehicle_number} status`).toBe(r.active === 1 ? 'busy' : 'available');
  }
}

describe('concurrency', () => {
  // T-40
  it('10 simultaneous assigns on one booking: exactly one wins', async () => {
    const booking = await create({ priority: 'critical' });

    // EXCLUSIVE blocks the SELECT ... FOR UPDATE on the booking row.
    const results = await raceWhileLocked(
      ctx.pool,
      'LOCK TABLE bookings IN EXCLUSIVE MODE',
      10,
      () => Promise.all(Array.from({ length: 10 }, () => assign(booking.id))),
    );

    const ok = results.filter((r) => r.status === 200);
    const conflicts = results.filter((r) => r.status === 409);
    expect(ok).toHaveLength(1);
    expect(conflicts).toHaveLength(9);
    expect(new Set(conflicts.map((r) => r.body.error.code))).toEqual(
      new Set(['INVALID_TRANSITION']),
    );

    const { rows } = await ctx.pool.query(
      `SELECT count(*)::int AS n FROM ambulances WHERE status = 'busy'`,
    );
    expect(rows[0].n).toBe(1);
    expect((await ctx.api.get(`/api/v1/bookings/${booking.id}`)).body.history).toHaveLength(2);
    await expectFleetConsistent();
  });

  // T-41
  it('15 bookings, 12 ambulances, all assigned at once: 12 distinct ambulances, 3 refused', async () => {
    const bookings: BookingDetail[] = [];
    for (let i = 0; i < 15; i++) {
      bookings.push(await create({ priority: ['critical', 'urgent', 'normal'][i % 3] }));
    }

    // EXCLUSIVE on ambulances blocks their FOR UPDATE; plain reads still pass.
    const results = await raceWhileLocked(
      ctx.pool,
      'LOCK TABLE ambulances IN EXCLUSIVE MODE',
      15,
      () => Promise.all(bookings.map((b) => assign(b.id))),
    );

    const ok = results.filter((r) => r.status === 200);
    const refused = results.filter((r) => r.status === 409);
    expect(ok).toHaveLength(12);
    expect(refused.map((r) => r.body.error.code)).toEqual(Array(3).fill('NO_AMBULANCE_AVAILABLE'));

    const ambulanceIds = ok.map((r) => r.body.assignment.ambulance.id);
    expect(new Set(ambulanceIds).size).toBe(12);
    await expectFleetConsistent();
  });

  // T-42
  it('complete and cancel racing on a to_hospital booking: complete wins, ambulance freed once', async () => {
    const booking = await create();
    await assign(booking.id);
    for (const s of ['en_route', 'at_pickup', 'to_hospital']) await patch(booking.id, s);

    const [completed, cancelled] = await raceWhileLocked(
      ctx.pool,
      'LOCK TABLE bookings IN EXCLUSIVE MODE',
      2,
      () => Promise.all([patch(booking.id, 'completed'), patch(booking.id, 'cancelled')]),
    );
    expect(completed!.status).toBe(200);
    expect(cancelled!.status).toBe(409);

    const detail: BookingDetail = (await ctx.api.get(`/api/v1/bookings/${booking.id}`)).body;
    expect(detail.status).toBe('completed');
    expect(detail.history.filter((h) => h.toStatus === 'completed')).toHaveLength(1);
    await expectFleetConsistent();
  });

  it('to_hospital and cancel racing from at_pickup: exactly one applies, fleet stays consistent', async () => {
    const booking = await create();
    await assign(booking.id);
    for (const s of ['en_route', 'at_pickup']) await patch(booking.id, s);

    const results = await raceWhileLocked(
      ctx.pool,
      'LOCK TABLE bookings IN EXCLUSIVE MODE',
      2,
      () => Promise.all([patch(booking.id, 'to_hospital'), patch(booking.id, 'cancelled')]),
    );
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect((await ctx.api.get(`/api/v1/bookings/${booking.id}`)).body.history).toHaveLength(5);
    await expectFleetConsistent();
  });

  it('assign racing cancel on a requested booking never leaves an ambulance stuck busy', async () => {
    const booking = await create();
    await raceWhileLocked(ctx.pool, 'LOCK TABLE bookings IN EXCLUSIVE MODE', 2, () =>
      Promise.all([assign(booking.id), patch(booking.id, 'cancelled')]),
    );
    const detail: BookingDetail = (await ctx.api.get(`/api/v1/bookings/${booking.id}`)).body;
    // Either cancel ran first (assign then 409) or assign ran first (cancel then frees it).
    expect(detail.status).toBe('cancelled');
    await expectFleetConsistent();
  });

  // T-43
  it('the database refuses a second active booking on the same ambulance', async () => {
    const first = await create();
    const assigned = (await assign(first.id)).body;
    const second = await create();

    await expect(
      ctx.pool.query(`UPDATE bookings SET status = 'assigned', ambulance_id = $2 WHERE id = $1`, [
        second.id,
        assigned.assignment.ambulance.id,
      ]),
    ).rejects.toThrow(/uq_one_active_booking_per_ambulance/);
  });
});
