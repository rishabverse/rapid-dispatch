import { afterEach, describe, expect, it, vi } from 'vitest';
import { smsText } from '../../src/domain/notifications.js';
import type { BookingDetail } from '../../src/types/api.js';
import { bookingBody, useTestContext } from '../helpers/context.js';

const ctx = useTestContext();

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

async function walk(id: string, ...statuses: string[]) {
  for (const status of statuses) expect((await patch(id, { status })).status).toBe(200);
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('patient SMS events (published after commit)', () => {
  it('publishes booking.assigned with the assignment, timed by its history row', async () => {
    const booking = await create({ priority: 'critical', patientName: 'Ravi Kumar' });
    expect(ctx.events.published).toEqual([]);

    const res = await assign(booking.id);
    expect(res.status).toBe(200);

    const assignedAt = res.body.history.at(-1).changedAt;
    expect(ctx.events.published).toEqual([
      {
        eventId: `booking.assigned:${booking.id}`,
        type: 'booking.assigned',
        version: 1,
        occurredAt: assignedAt,
        payload: {
          bookingId: booking.id,
          patientName: 'Ravi Kumar',
          phone: booking.phone,
          priority: 'critical',
          ambulance: { vehicleNumber: 'TS09EA1012', type: 'ALS' },
          hospital: { name: booking.hospital.name },
          etaMinutes: res.body.etaMinutes,
        },
      },
    ]);
  });

  it('publishes booking.completed once the trip completes, and nothing for the steps between', async () => {
    const booking = await create();
    await assign(booking.id);
    await walk(booking.id, 'en_route', 'at_pickup', 'to_hospital');
    expect(ctx.events.published.map((e) => e.type)).toEqual(['booking.assigned']);

    await walk(booking.id, 'completed');
    const completed = ctx.events.published[1]!;
    expect(completed.type).toBe('booking.completed');
    expect(completed.eventId).toBe(`booking.completed:${booking.id}`);
    expect(completed.payload.etaMinutes).toBeNull();
    expect(completed.payload.hospital.name).toBe(booking.hospital.name);
  });

  it('sends no SMS for a cancellation (Q7) or for a refused action', async () => {
    const booking = await create();
    await assign(booking.id);
    expect((await assign(booking.id)).status).toBe(409);
    expect((await patch(booking.id, { status: 'completed' })).status).toBe(409);
    await walk(booking.id, 'cancelled');
    expect(ctx.events.published.map((e) => e.type)).toEqual(['booking.assigned']);
  });

  it('texts a waiting patient once, the first time no ambulance is free', async () => {
    const booking = await create({ priority: 'critical', patientName: 'Ravi Kumar' });
    await ctx.pool.query(`UPDATE ambulances SET status = 'busy'`);

    expect((await assign(booking.id)).status).toBe(409);
    expect((await assign(booking.id)).status).toBe(409); // a retry: no second SMS
    expect(ctx.events.published.map((e) => e.type)).toEqual(['booking.waiting']);

    const res = await ctx.api.get(`/api/v1/bookings/${booking.id}`);
    expect(res.body.status).toBe('requested');
    expect(res.body.noAmbulanceSince).toEqual(expect.any(String));
    expect(ctx.events.published[0]).toMatchObject({
      eventId: `booking.waiting:${booking.id}`,
      occurredAt: res.body.noAmbulanceSince,
      payload: { ambulance: null, etaMinutes: null },
    });
    expect(res.body.notifications).toEqual([
      {
        event: 'booking.waiting',
        at: res.body.noAmbulanceSince,
        to: booking.phone,
        text: smsText(ctx.events.published[0]!),
      },
    ]);

    // Once a unit frees up and it is assigned, the assignment SMS follows.
    await ctx.pool.query(`UPDATE ambulances SET status = 'available'`);
    expect((await assign(booking.id)).status).toBe(200);
    const after = await ctx.api.get(`/api/v1/bookings/${booking.id}`);
    expect(after.body.notifications.map((n: { event: string }) => n.event)).toEqual([
      'booking.waiting',
      'booking.assigned',
    ]);
  });

  it('still answers 200 when the queue is down: the booking is right, only the SMS is lost', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(ctx.events, 'publish').mockRejectedValue(new Error('queue unreachable'));
    const booking = await create();

    const res = await assign(booking.id);
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('assigned');
    expect(error).toHaveBeenCalledWith(
      `[events] could not publish booking.assigned for booking ${booking.id}; the SMS is lost:`,
      'queue unreachable',
    );
  });
});

describe('GET /bookings/:id notifications (rebuilt from history)', () => {
  it('lists nothing before an ambulance is assigned', async () => {
    const booking = await create();
    expect(booking.notifications).toEqual([]);
    expect((await ctx.api.get(`/api/v1/bookings/${booking.id}`)).body.notifications).toEqual([]);
  });

  it('matches, word for word, the SMS the worker logs for the published events', async () => {
    const booking = await create({ patientName: 'Ravi Kumar', priority: 'critical' });
    await assign(booking.id);
    await walk(booking.id, 'en_route', 'at_pickup', 'to_hospital', 'completed');

    const res = await ctx.api.get(`/api/v1/bookings/${booking.id}`);
    const at = (status: string) =>
      res.body.history.find((h: { toStatus: string }) => h.toStatus === status).changedAt;
    const [assigned, completed] = ctx.events.published;
    expect(res.body.notifications).toEqual([
      {
        event: 'booking.assigned',
        at: at('assigned'),
        to: booking.phone,
        text: smsText(assigned!),
      },
      {
        event: 'booking.completed',
        at: at('completed'),
        to: booking.phone,
        text: smsText(completed!),
      },
    ]);
    expect(res.body.notifications[0].text).toMatch(
      /^RapidDispatch: Hi Ravi, ambulance TS09EA1012 \(ALS\) is on its way to you\. ETA ~\d+ min\. /,
    );
  });

  it('keeps the assignment SMS after a cancellation and adds none for it', async () => {
    const booking = await create();
    await assign(booking.id);
    await walk(booking.id, 'cancelled');
    const res = await ctx.api.get(`/api/v1/bookings/${booking.id}`);
    expect(res.body.notifications.map((n: { event: string }) => n.event)).toEqual([
      'booking.assigned',
    ]);
  });
});
