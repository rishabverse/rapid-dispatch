import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BookingDetail } from '../../src/types/api.js';
import { bookingBody, useTestContext } from '../helpers/context.js';

const ctx = useTestContext();

const KONDAPUR = { latitude: 17.4622, longitude: 78.3568 };

async function create(overrides: Parameters<typeof bookingBody>[1] = {}): Promise<BookingDetail> {
  const res = await ctx.api
    .post('/bookings')
    .send(bookingBody(ctx.hospitals[0]!.id, { pickup: KONDAPUR, ...overrides }));
  expect(res.status).toBe(201);
  return res.body;
}

const assign = (id: string) => ctx.api.post(`/bookings/${id}/assign`);
const patch = (id: string, body: object) => ctx.api.patch(`/bookings/${id}/status`).send(body);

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
