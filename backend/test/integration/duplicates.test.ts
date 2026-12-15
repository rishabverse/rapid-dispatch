import { describe, expect, it } from 'vitest';
import { bookingBody, useTestContext } from '../helpers/context.js';

const ctx = useTestContext();

const PHONE = '9876543210';
const HERE = { latitude: 17.4401, longitude: 78.3489 };
/** About 100 m north of HERE. */
const NEARBY = { latitude: 17.441, longitude: 78.3489 };
/** About 1.1 km north of HERE. */
const FAR = { latitude: 17.4501, longitude: 78.3489 };

function post(overrides: Parameters<typeof bookingBody>[1]) {
  return ctx.api.post('/bookings').send(bookingBody(ctx.hospitals[0]!.id, overrides));
}

/** Waits until `n` other sessions on this database are blocked on a lock. */
async function waitForBlockedSessions(n: number): Promise<void> {
  for (let i = 0; i < 100; i++) {
    const { rows } = await ctx.pool.query(
      `SELECT count(*)::int AS n FROM pg_stat_activity
        WHERE datname = current_database() AND wait_event_type = 'Lock'`,
    );
    if (rows[0].n >= n) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error(`Timed out waiting for ${n} blocked sessions`);
}

async function countBookings(): Promise<number> {
  const { rows } = await ctx.pool.query('SELECT count(*)::int AS n FROM bookings');
  return rows[0].n;
}

describe('POST /bookings duplicate check (same phone AND within 200 m of an active booking)', () => {
  it('rejects a repeat request with 409 POSSIBLE_DUPLICATE and lists the existing booking', async () => {
    const first = await post({ phone: PHONE, pickup: HERE });
    expect(first.status).toBe(201);

    const repeat = await post({ phone: '+91 98765-43210', pickup: NEARBY }); // same number, other format
    expect(repeat.status).toBe(409);
    expect(repeat.body.error.code).toBe('POSSIBLE_DUPLICATE');
    expect(repeat.body.error.message).toContain('confirmNewIncident');
    expect(repeat.body.error.details.duplicates).toEqual([
      {
        id: first.body.id,
        patientName: 'Ravi Kumar',
        status: 'requested',
        pickup: HERE,
        createdAt: first.body.createdAt,
        distanceMeters: 100,
      },
    ]);
    expect(await countBookings()).toBe(1);
  });

  it('creates it anyway when the dispatcher confirms a new incident', async () => {
    await post({ phone: PHONE, pickup: HERE });
    const confirmed = await post({ phone: PHONE, pickup: HERE, confirmNewIncident: true });
    expect(confirmed.status).toBe(201);
    expect(await countBookings()).toBe(2);
  });

  it('allows the same phone at a different location (e.g. booking for a relative)', async () => {
    await post({ phone: PHONE, pickup: HERE });
    expect((await post({ phone: PHONE, pickup: FAR })).status).toBe(201);
  });

  it('allows a different phone at the same spot (another caller)', async () => {
    await post({ phone: PHONE, pickup: HERE });
    expect((await post({ phone: '9123456780', pickup: HERE })).status).toBe(201);
  });

  it.each(['completed', 'cancelled'])(
    'allows a new request once the earlier booking is %s',
    async (status) => {
      const first = await post({ phone: PHONE, pickup: HERE });
      await ctx.pool.query(
        `UPDATE bookings SET status = $2,
                ambulance_id = (SELECT id FROM ambulances ORDER BY vehicle_number LIMIT 1)
          WHERE id = $1`,
        [first.body.id, status],
      );
      expect((await post({ phone: PHONE, pickup: HERE })).status).toBe(201);
    },
  );

  it('still flags an earlier booking that is already on its way', async () => {
    const first = await post({ phone: PHONE, pickup: HERE });
    await ctx.pool.query(
      `UPDATE bookings SET status = 'en_route',
              ambulance_id = (SELECT id FROM ambulances ORDER BY vehicle_number LIMIT 1)
        WHERE id = $1`,
      [first.body.id],
    );
    const repeat = await post({ phone: PHONE, pickup: HERE });
    expect(repeat.status).toBe(409);
    expect(repeat.body.error.details.duplicates[0].status).toBe('en_route');
  });

  it('lets exactly one of 5 identical simultaneous requests through', async () => {
    // Force the race: block inserts into bookings (reads still allowed) until
    // all 5 requests are waiting inside the database. Without the per-phone
    // lock, all 5 would pass the duplicate check before any insert lands.
    const blocker = await ctx.pool.connect();
    try {
      await blocker.query('BEGIN');
      await blocker.query('LOCK TABLE bookings IN SHARE MODE');

      const pending = Promise.all(
        Array.from({ length: 5 }, () => post({ phone: PHONE, pickup: HERE })),
      );
      await waitForBlockedSessions(5);
      await blocker.query('COMMIT');

      const statuses = (await pending).map((r) => r.status).sort();
      expect(statuses).toEqual([201, 409, 409, 409, 409]);
      expect(await countBookings()).toBe(1);
    } finally {
      await blocker.query('ROLLBACK').catch(() => {});
      blocker.release();
    }
  });

  it('rejects a non-boolean confirmNewIncident', async () => {
    const res = await post({ confirmNewIncident: 'yes' });
    expect(res.status).toBe(400);
    expect(res.body.error.details.fields.confirmNewIncident).toBe(
      'confirmNewIncident must be true or false',
    );
  });
});
