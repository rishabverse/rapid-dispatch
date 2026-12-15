import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { AssignResponse, BookingDetail } from '../../src/types/api.js';
import { bookingBody, useTestContext } from '../helpers/context.js';

const ctx = useTestContext();

/** Kondapur: exactly where ALS TS09EA1012 is parked. Nearest BLS is TS09EA1002 (HITEC City). */
const KONDAPUR = { latitude: 17.4622, longitude: 78.3568 };

async function create(overrides: Parameters<typeof bookingBody>[1] = {}): Promise<BookingDetail> {
  const res = await ctx.api
    .post('/api/v1/bookings')
    .send(bookingBody(ctx.hospitals[0]!.id, { pickup: KONDAPUR, ...overrides }));
  expect(res.status).toBe(201);
  return res.body;
}

const assign = (id: string) => ctx.api.post(`/api/v1/bookings/${id}/assign`);
const patch = (id: string, body: object) =>
  ctx.api.patch(`/api/v1/bookings/${id}/status`).send(body);

async function ambulance(vehicleNumber: string) {
  const { rows } = await ctx.pool.query(
    'SELECT status, latitude, longitude FROM ambulances WHERE vehicle_number = $1',
    [vehicleNumber],
  );
  return rows[0];
}

async function busyCount(): Promise<number> {
  const { rows } = await ctx.pool.query(
    `SELECT count(*)::int AS n FROM ambulances WHERE status = 'busy'`,
  );
  return rows[0].n;
}

describe('POST /bookings/:id/assign', () => {
  // T-25
  it('assigns the nearest ALS to a critical booking and records it', async () => {
    const booking = await create({ priority: 'critical' });
    const res = await assign(booking.id);
    const body: AssignResponse = res.body;

    expect(res.status).toBe(200);
    expect(body.status).toBe('assigned');
    expect(body.assignment).toMatchObject({
      ambulance: { vehicleNumber: 'TS09EA1012', type: 'ALS' },
      distanceKm: 0,
      etaMinutes: 2,
      selectionReason: 'ALS preferred for critical',
    });
    expect(body.ambulance).toEqual(body.assignment.ambulance);
    expect(body.distanceKm).toBe(0);
    expect(body.etaMinutes).toBe(2);
    expect(body.history.map((h) => [h.fromStatus, h.toStatus, h.ambulanceId])).toEqual([
      [null, 'requested', null],
      ['requested', 'assigned', body.assignment.ambulance.id],
    ]);
    expect((await ambulance('TS09EA1012')).status).toBe('busy');
    expect(await busyCount()).toBe(1);
  });

  it('keeps the ALS free for a normal booking and sends the nearest BLS', async () => {
    const res = await assign((await create({ priority: 'normal' })).id);
    expect(res.body.assignment.ambulance).toMatchObject({
      vehicleNumber: 'TS09EA1002',
      type: 'BLS',
    });
    expect(res.body.assignment.selectionReason).toMatch(/ALS kept free/);
    expect(res.body.assignment.distanceKm).toBeGreaterThan(2);
    expect((await ambulance('TS09EA1012')).status).toBe('available');
  });

  // T-26
  it('rejects assigning an already-assigned booking with 409', async () => {
    const booking = await create();
    await assign(booking.id);
    const again = await assign(booking.id);
    expect(again.status).toBe(409);
    expect(again.body.error).toMatchObject({
      code: 'INVALID_TRANSITION',
      details: { from: 'assigned', to: 'assigned', allowedNext: ['en_route', 'cancelled'] },
    });
    expect(await busyCount()).toBe(1);
  });

  // T-27
  it('answers 409 NO_AMBULANCE_AVAILABLE when all are busy, and the booking stays requested', async () => {
    const booking = await create({ priority: 'critical' });
    await ctx.pool.query(`UPDATE ambulances SET status = 'busy'`);
    const res = await assign(booking.id);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('NO_AMBULANCE_AVAILABLE');

    const after = (await ctx.api.get(`/api/v1/bookings/${booking.id}`)).body as BookingDetail;
    expect(after.status).toBe('requested');
    expect(after.ambulance).toBeNull();
    expect(after.history).toHaveLength(1);
  });

  it('falls back to a BLS for a critical booking when no ALS is free', async () => {
    await ctx.pool.query(`UPDATE ambulances SET status = 'busy' WHERE type = 'ALS'`);
    const res = await assign((await create({ priority: 'critical' })).id);
    expect(res.body.assignment).toMatchObject({
      ambulance: { type: 'BLS' },
      selectionReason: 'No ALS free, fell back to BLS',
    });
  });

  it('returns 404 for an unknown booking and 400 for a malformed id', async () => {
    expect((await assign(randomUUID())).body.error.code).toBe('BOOKING_NOT_FOUND');
    expect((await assign('abc')).status).toBe(400);
  });
});

describe('PATCH /bookings/:id/status', () => {
  async function assigned(priority = 'critical'): Promise<AssignResponse> {
    const res = await assign((await create({ priority })).id);
    expect(res.status).toBe(200);
    return res.body;
  }

  // T-28
  it('walks a booking to completed, frees the ambulance and moves it to the hospital', async () => {
    const booking = await assigned();
    for (const status of ['en_route', 'at_pickup', 'to_hospital']) {
      const res = await patch(booking.id, { status });
      expect(res.status).toBe(200);
      expect(res.body.status).toBe(status);
      expect((await ambulance('TS09EA1012')).status).toBe('busy');
    }
    const done = await patch(booking.id, { status: 'completed' });
    expect(done.status).toBe(200);
    expect(done.body.ambulance.vehicleNumber).toBe('TS09EA1012'); // kept for history
    expect(done.body.history.map((h: { toStatus: string }) => h.toStatus)).toEqual([
      'requested',
      'assigned',
      'en_route',
      'at_pickup',
      'to_hospital',
      'completed',
    ]);

    const hospital = ctx.hospitals[0]!;
    expect(await ambulance('TS09EA1012')).toEqual({
      status: 'available',
      latitude: hospital.location.latitude,
      longitude: hospital.location.longitude,
    });
  });

  // T-29
  it('rejects skipping a step with 409 and the allowed next statuses', async () => {
    const booking = await assigned();
    const res = await patch(booking.id, { status: 'at_pickup' });
    expect(res.status).toBe(409);
    expect(res.body.error).toEqual({
      code: 'INVALID_TRANSITION',
      message: "Cannot move booking from 'assigned' to 'at_pickup'.",
      details: { from: 'assigned', to: 'at_pickup', allowedNext: ['en_route', 'cancelled'] },
    });
  });

  it('rejects going backwards and repeating the current status (double click)', async () => {
    const booking = await assigned();
    await patch(booking.id, { status: 'en_route' });
    expect((await patch(booking.id, { status: 'assigned' })).body.error.code).toBe(
      'USE_ASSIGN_ENDPOINT',
    );
    expect((await patch(booking.id, { status: 'en_route' })).status).toBe(409);
  });

  // T-30
  it('sends "assigned" to the assign endpoint', async () => {
    const booking = await create();
    const res = await patch(booking.id, { status: 'assigned' });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('USE_ASSIGN_ENDPOINT');
  });

  // T-31
  it('cancels from at_pickup with a reason and frees the ambulance where it is', async () => {
    const booking = await assigned();
    await patch(booking.id, { status: 'en_route' });
    await patch(booking.id, { status: 'at_pickup' });
    const res = await patch(booking.id, { status: 'cancelled', reason: '  Patient refused  ' });

    expect(res.status).toBe(200);
    expect(res.body.status).toBe('cancelled');
    expect(res.body.history.at(-1)).toMatchObject({
      fromStatus: 'at_pickup',
      toStatus: 'cancelled',
      reason: 'Patient refused',
    });
    expect(await ambulance('TS09EA1012')).toEqual({
      status: 'available',
      latitude: KONDAPUR.latitude,
      longitude: KONDAPUR.longitude,
    });
  });

  it('cancels a requested booking (no ambulance to free)', async () => {
    const booking = await create();
    const res = await patch(booking.id, { status: 'cancelled' });
    expect(res.status).toBe(200);
    expect(res.body.ambulance).toBeNull();
    expect(await busyCount()).toBe(0);
  });

  // T-32
  it('refuses to cancel once the patient is on the way to hospital', async () => {
    const booking = await assigned();
    for (const status of ['en_route', 'at_pickup', 'to_hospital']) {
      await patch(booking.id, { status });
    }
    const res = await patch(booking.id, { status: 'cancelled' });
    expect(res.status).toBe(409);
    expect(res.body.error.details.allowedNext).toEqual(['completed']);
    expect(await busyCount()).toBe(1);
  });

  it('allows nothing after completed or cancelled', async () => {
    const booking = await create();
    await patch(booking.id, { status: 'cancelled' });
    for (const status of ['requested', 'en_route', 'completed', 'cancelled']) {
      const res = await patch(booking.id, { status });
      expect(res.status).toBe(409);
      expect(res.body.error.details.allowedNext).toEqual([]);
    }
  });

  it.each<[string, object, string, string]>([
    ['unknown status', { status: 'flying' }, 'status', 'status must be one of'],
    ['missing status', {}, 'status', 'status is required'],
    [
      'reason without cancelling',
      { status: 'en_route', reason: 'x' },
      'reason',
      'reason is only allowed when cancelling',
    ],
    ['empty reason', { status: 'cancelled', reason: '  ' }, 'reason', 'must not be empty'],
    ['unknown key', { status: 'en_route', next: true }, 'next', 'Unrecognized key'],
  ])('rejects %s with 400', async (_case, body, field, message) => {
    const booking = await create();
    const res = await patch(booking.id, body);
    expect(res.status).toBe(400);
    expect(res.body.error.details.fields[field]).toContain(message);
  });

  it('returns 404 for an unknown booking', async () => {
    const res = await patch(randomUUID(), { status: 'cancelled' });
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('BOOKING_NOT_FOUND');
  });
});
