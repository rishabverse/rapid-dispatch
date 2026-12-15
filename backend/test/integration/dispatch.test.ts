import request from 'supertest';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../src/app.js';
import { DEFAULT_ETA_OPTIONS } from '../../src/domain/eta.js';
import type { DomainEvent } from '../../src/domain/notifications.js';
import { createDispatcher, type Dispatcher } from '../../src/modules/dispatch/dispatcher.js';
import type { BookingDetail } from '../../src/types/api.js';
import { bookingBody, useTestContext, WEB_ORIGIN } from '../helpers/context.js';

const ctx = useTestContext();

/** Kondapur: exactly where ALS TS09EA1012 is parked. */
const KONDAPUR = { latitude: 17.4622, longitude: 78.3568 };

const log = { log: vi.fn(), error: vi.fn() };
let api: ReturnType<typeof request>;
let dispatcher: Dispatcher;

/** An app with auto-dispatch (no timer: tests kick or run it themselves). */
function makeDispatcher(graceSeconds: number): Dispatcher {
  const events = { publish: (e: DomainEvent) => ctx.events.publish(e) };
  return createDispatcher(ctx.pool, {
    eta: DEFAULT_ETA_OPTIONS,
    events,
    intervalMs: 0,
    graceSeconds,
    log,
  });
}

beforeAll(() => {
  dispatcher = makeDispatcher(0);
  const events = { publish: (e: DomainEvent) => ctx.events.publish(e) };
  api = request(
    createApp({
      pool: ctx.pool,
      webOrigins: [WEB_ORIGIN],
      logRequests: false,
      events,
      dispatch: dispatcher,
    }),
  );
});

async function create(overrides: Parameters<typeof bookingBody>[1] = {}): Promise<BookingDetail> {
  const res = await api
    .post('/api/v1/bookings')
    .send(bookingBody(ctx.hospitals[0]!.id, { pickup: KONDAPUR, ...overrides }));
  expect(res.status).toBe(201);
  return res.body;
}

const assign = (id: string) => api.post(`/api/v1/bookings/${id}/assign`);
const patch = (id: string, body: object) => api.patch(`/api/v1/bookings/${id}/status`).send(body);
const get = async (id: string): Promise<BookingDetail> =>
  (await api.get(`/api/v1/bookings/${id}`)).body;

/** One real trip on TS09EA1012, every other unit busy: the fleet is full. */
async function fullFleetWithOneTrip(): Promise<BookingDetail> {
  const trip = await create({ priority: 'critical', patientName: 'On Trip' });
  expect((await assign(trip.id)).body.assignment.ambulance.vehicleNumber).toBe('TS09EA1012');
  await ctx.pool.query(`UPDATE ambulances SET status = 'busy'`);
  return trip;
}

/** A booking that already found no ambulance (it is waiting). */
async function waiting(overrides: Parameters<typeof bookingBody>[1]): Promise<BookingDetail> {
  const b = await create(overrides);
  expect((await assign(b.id)).body.error.code).toBe('NO_AMBULANCE_AVAILABLE');
  return b;
}

describe('auto-dispatch', () => {
  it('gives a unit freed by a completed trip to the most urgent waiting booking', async () => {
    const trip = await fullFleetWithOneTrip();
    const normal = await waiting({ priority: 'normal', patientName: 'Asha Rao' }); // older
    const critical = await waiting({ priority: 'critical', patientName: 'Ravi Kumar' });

    for (const status of ['en_route', 'at_pickup', 'to_hospital', 'completed']) {
      expect((await patch(trip.id, { status })).status).toBe(200);
    }
    await dispatcher.idle();

    const ravi = await get(critical.id);
    expect(ravi.status).toBe('assigned');
    expect(ravi.ambulance?.vehicleNumber).toBe('TS09EA1012');
    expect(ravi.notifications.map((n) => n.event)).toEqual(['booking.waiting', 'booking.assigned']);
    expect((await get(normal.id)).status).toBe('requested');
    expect(ctx.events.published.filter((e) => e.type === 'booking.assigned').at(-1)).toMatchObject({
      payload: { bookingId: critical.id, ambulance: { vehicleNumber: 'TS09EA1012' } },
    });
    expect(log.log).toHaveBeenCalledWith(
      expect.stringMatching(
        new RegExp(`^\\[dispatch\\] auto-assigned TS09EA1012 \\(ALS\\) to booking ${critical.id}`),
      ),
    );
  });

  it('reassigns a unit freed by a cancellation', async () => {
    const trip = await fullFleetWithOneTrip();
    const next = await waiting({ priority: 'urgent' });

    expect((await patch(trip.id, { status: 'cancelled', reason: 'Duplicate call' })).status).toBe(
      200,
    );
    await dispatcher.idle();
    expect((await get(next.id)).ambulance?.vehicleNumber).toBe('TS09EA1012');
  });

  it('leaves everything as it is when nothing is free', async () => {
    await fullFleetWithOneTrip();
    const b = await waiting({ priority: 'critical' });
    const before = ctx.events.published.length;

    expect(await dispatcher.runOnce()).toBe(0);
    expect((await get(b.id)).status).toBe('requested');
    expect(ctx.events.published).toHaveLength(before); // no second waiting SMS
  });

  it('never double-assigns when passes overlap', async () => {
    const ids = await Promise.all(
      [1, 2, 3, 4, 5].map(async () => (await create({ priority: 'normal' })).id),
    );
    const [a, b, c] = await Promise.all([
      dispatcher.runOnce(),
      dispatcher.runOnce(),
      dispatcher.runOnce(),
    ]);
    expect(a + b + c).toBe(5);

    const bookings = await Promise.all(ids.map(get));
    expect(bookings.every((x) => x.status === 'assigned')).toBe(true);
    expect(new Set(bookings.map((x) => x.ambulance?.id)).size).toBe(5);
  });

  it('leaves a brand-new booking to its creator for the grace period', async () => {
    const graceful = makeDispatcher(60);
    const fresh = await create({ priority: 'critical' });
    expect(await graceful.runOnce()).toBe(0);
    expect((await get(fresh.id)).status).toBe('requested');

    // Once an assign has found nothing free, it is fair game at once.
    await ctx.pool.query(`UPDATE ambulances SET status = 'busy'`);
    await assign(fresh.id);
    await ctx.pool.query(`UPDATE ambulances SET status = 'available'`);
    expect(await graceful.runOnce()).toBe(1);
    expect((await get(fresh.id)).status).toBe('assigned');
  });
});
