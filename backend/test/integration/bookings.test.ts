import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { Booking, BookingDetail } from '../../src/types/api.js';
import { bookingBody, useTestContext } from '../helpers/context.js';

const ctx = useTestContext();
const hospitalId = () => ctx.hospitals[0]!.id;

async function create(overrides: Parameters<typeof bookingBody>[1] = {}): Promise<BookingDetail> {
  const res = await ctx.api.post('/api/v1/bookings').send(bookingBody(hospitalId(), overrides));
  expect(res.status).toBe(201);
  return res.body;
}

describe('POST /bookings', () => {
  // T-20
  it('names the pickup area and keeps the address or landmark, trimmed', async () => {
    const res = await ctx.api.post('/api/v1/bookings').send(
      bookingBody(hospitalId(), {
        pickup: { latitude: 17.4933, longitude: 78.3915 },
        pickupAddress: '  Opp. JNTU gate 2 ',
      }),
    );
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ pickupArea: 'Kukatpally', pickupAddress: 'Opp. JNTU gate 2' });

    const listed = (await ctx.api.get('/api/v1/bookings')).body.data[0];
    expect(listed).toMatchObject({ pickupArea: 'Kukatpally', pickupAddress: 'Opp. JNTU gate 2' });

    const blank = await ctx.api
      .post('/api/v1/bookings')
      .send(bookingBody(hospitalId(), { pickupAddress: '   ' }));
    expect(blank.body.pickupAddress).toBeNull();
  });

  it('creates a requested booking with one history row', async () => {
    const res = await ctx.api.post('/api/v1/bookings').send(
      bookingBody(hospitalId(), {
        patientName: '  Ravi Kumar ',
        phone: '9876543210',
        priority: 'critical',
      }),
    );

    expect(res.status).toBe(201);
    expect(res.headers.location).toBe(`/api/v1/bookings/${res.body.id}`);
    expect(res.body).toMatchObject({
      patientName: 'Ravi Kumar',
      phone: '+919876543210',
      priority: 'critical',
      status: 'requested',
      ambulance: null,
      notes: null,
      hospital: { id: hospitalId(), name: ctx.hospitals[0]!.name },
    });
    expect(res.body.history).toEqual([
      {
        fromStatus: null,
        toStatus: 'requested',
        ambulanceId: null,
        reason: null,
        changedAt: res.body.createdAt,
      },
    ]);

    const { rows } = await ctx.pool.query(
      'SELECT count(*)::int AS n FROM booking_status_history WHERE booking_id = $1',
      [res.body.id],
    );
    expect(rows[0].n).toBe(1);
  });

  it.each(['9876543210', '+919876543210', '09876543210', '98765 43210', '+91 98765-43210'])(
    'normalises phone %j to +919876543210',
    async (phone) => {
      expect((await create({ phone })).phone).toBe('+919876543210');
    },
  );

  it('stores trimmed notes, and treats empty notes as none', async () => {
    expect((await create({ notes: '  Chest pain  ' })).notes).toBe('Chest pain');
    expect((await create({ notes: '' })).notes).toBeNull();
  });

  // T-21
  it.each<[string, Record<string, unknown>, string, string]>([
    ['bad phone', { phone: '12345' }, 'phone', 'valid 10-digit Indian mobile'],
    ['landline-like phone', { phone: '4012345678' }, 'phone', 'valid 10-digit Indian mobile'],
    ['short name', { patientName: ' R ' }, 'patientName', '2–100 characters'],
    ['long name', { patientName: 'x'.repeat(101) }, 'patientName', '2–100 characters'],
    [
      'pickup outside Hyderabad',
      { pickup: { latitude: 12.97, longitude: 77.59 } },
      'pickup',
      'within Hyderabad service area',
    ],
    [
      'pickup latitude as string',
      { pickup: { latitude: '17.4', longitude: 78.4 } },
      'pickup.latitude',
      'must be a number',
    ],
    ['unknown priority', { priority: 'high' }, 'priority', 'one of critical, urgent, normal'],
    ['malformed hospitalId', { hospitalId: 'abc' }, 'hospitalId', 'valid UUID'],
    ['notes too long', { notes: 'x'.repeat(501) }, 'notes', 'at most 500'],
    ['address too long', { pickupAddress: 'x'.repeat(201) }, 'pickupAddress', 'at most 200'],
    ['unknown key', { foo: 1 }, 'foo', 'Unrecognized key: foo'],
  ])('rejects %s with a field error', async (_case, overrides, field, message) => {
    const res = await ctx.api.post('/api/v1/bookings').send(bookingBody(hospitalId(), overrides));
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(res.body.error.details.fields[field]).toContain(message);
  });

  it('lists every missing field', async () => {
    const res = await ctx.api.post('/api/v1/bookings').send({});
    expect(res.status).toBe(400);
    expect(res.body.error.details.fields).toEqual({
      patientName: 'patientName is required',
      phone: 'phone is required',
      pickup: 'pickup is required',
      hospitalId: 'hospitalId is required',
      priority: 'priority is required',
    });
  });

  it('rejects a body that is not a JSON object', async () => {
    const res = await ctx.api.post('/api/v1/bookings').send([1, 2]);
    expect(res.status).toBe(400);
    expect(res.body.error.details.fields._body).toBe('Body must be a JSON object');
  });

  it('rejects malformed JSON', async () => {
    const res = await ctx.api
      .post('/api/v1/bookings')
      .set('content-type', 'application/json')
      .send('{"patientName": ');
    expect(res.status).toBe(400);
    expect(res.body.error).toEqual({
      code: 'VALIDATION_ERROR',
      message: 'Body is not valid JSON.',
    });
  });

  it('rejects a non-JSON body with 415', async () => {
    const res = await ctx.api
      .post('/api/v1/bookings')
      .set('content-type', 'text/plain')
      .send('hello');
    expect(res.status).toBe(415);
    expect(res.body.error.code).toBe('UNSUPPORTED_MEDIA_TYPE');
  });

  // T-22
  it('returns 404 for a hospital that does not exist, and writes nothing', async () => {
    const res = await ctx.api.post('/api/v1/bookings').send(bookingBody(randomUUID()));
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('HOSPITAL_NOT_FOUND');
    const { rows } = await ctx.pool.query('SELECT count(*)::int AS n FROM bookings');
    expect(rows[0].n).toBe(0);
  });
});

describe('GET /bookings', () => {
  /** Creates bookings with explicit, increasing created_at so the order is deterministic. */
  async function seedBookings(
    specs: Array<{ name: string; priority: string; status?: string }>,
  ): Promise<Map<string, string>> {
    const ids = new Map<string, string>();
    for (const [i, spec] of specs.entries()) {
      const booking = await create({ patientName: spec.name, priority: spec.priority });
      await ctx.pool.query(
        `UPDATE bookings SET created_at = now() - make_interval(mins => $2), status = $3
          WHERE id = $1`,
        [booking.id, 100 - i, spec.status ?? 'requested'],
      );
      ids.set(spec.name, booking.id);
    }
    return ids;
  }

  const names = (res: { body: { data: Booking[] } }) => res.body.data.map((b) => b.patientName);

  // T-23
  it('sorts critical first, then oldest first, with pagination metadata', async () => {
    await seedBookings([
      { name: 'Normal old', priority: 'normal' },
      { name: 'Critical new', priority: 'critical' },
      { name: 'Urgent', priority: 'urgent' },
      { name: 'Critical newer', priority: 'critical' },
      { name: 'Normal new', priority: 'normal' },
    ]);
    const res = await ctx.api.get('/api/v1/bookings');
    expect(res.status).toBe(200);
    expect(names(res)).toEqual([
      'Critical new',
      'Critical newer',
      'Urgent',
      'Normal old',
      'Normal new',
    ]);
    expect(res.body.pagination).toEqual({ page: 1, pageSize: 20, total: 5, totalPages: 1 });
  });

  it('paginates: page 2 of size 2', async () => {
    await seedBookings([
      { name: 'Pt A', priority: 'normal' },
      { name: 'Pt B', priority: 'normal' },
      { name: 'Pt C', priority: 'normal' },
      { name: 'Pt D', priority: 'normal' },
      { name: 'Pt E', priority: 'normal' },
    ]);
    const res = await ctx.api.get('/api/v1/bookings?page=2&pageSize=2');
    expect(names(res)).toEqual(['Pt C', 'Pt D']);
    expect(res.body.pagination).toEqual({ page: 2, pageSize: 2, total: 5, totalPages: 3 });
  });

  it('filters by status and priority lists', async () => {
    await seedBookings([
      { name: 'crit-req', priority: 'critical' },
      { name: 'urg-req', priority: 'urgent' },
      { name: 'norm-req', priority: 'normal' },
      { name: 'crit-done', priority: 'critical', status: 'cancelled' },
    ]);
    expect(names(await ctx.api.get('/api/v1/bookings?priority=critical,urgent'))).toEqual([
      'crit-req',
      'crit-done',
      'urg-req',
    ]);
    expect(names(await ctx.api.get('/api/v1/bookings?status=cancelled'))).toEqual(['crit-done']);
    expect(names(await ctx.api.get('/api/v1/bookings?status=requested&priority=normal'))).toEqual([
      'norm-req',
    ]);
  });

  it('active=true hides completed and cancelled bookings', async () => {
    await seedBookings([
      { name: 'open', priority: 'normal' },
      { name: 'done', priority: 'normal', status: 'cancelled' },
    ]);
    expect(names(await ctx.api.get('/api/v1/bookings?active=true'))).toEqual(['open']);
    expect(names(await ctx.api.get('/api/v1/bookings?active=false'))).toEqual(['open', 'done']);
  });

  describe('?q= search', () => {
    async function seedSearch() {
      await create({ patientName: 'Ravi Kumar', phone: '+919848022211' });
      await create({ patientName: 'Sana Begum', phone: '9000011047' });
      await create({ patientName: 'Kiran Ravindra', phone: '7012345678' });
    }
    const search = async (q: string) =>
      names(await ctx.api.get(`/api/v1/bookings?q=${encodeURIComponent(q)}`)).sort();

    it('matches part of the name, ignoring case', async () => {
      await seedSearch();
      expect(await search('ravi')).toEqual(['Kiran Ravindra', 'Ravi Kumar']);
      expect(await search('  BEGUM ')).toEqual(['Sana Begum']);
    });

    it('matches the phone however it is typed', async () => {
      await seedSearch();
      for (const q of ['98480', '98480 22211', '+91 98480-22211', '09848022211', '022211']) {
        expect(await search(q), q).toEqual(['Ravi Kumar']);
      }
    });

    it('treats % and _ literally and finds nothing for them', async () => {
      await seedSearch();
      expect(await search('%')).toEqual([]);
      expect(await search('R_vi')).toEqual([]);
    });

    it('combines with the other filters and counts only matches', async () => {
      await seedSearch();
      const ravi = (await ctx.api.get('/api/v1/bookings?q=ravi')).body.data as Booking[];
      await ctx.pool.query(`UPDATE bookings SET status = 'cancelled' WHERE id = $1`, [ravi[0]!.id]);
      const res = await ctx.api.get('/api/v1/bookings?q=ravi&active=true');
      expect(res.body.data).toHaveLength(1);
      expect(res.body.pagination.total).toBe(1);
    });
  });

  it('returns an empty page with total 0', async () => {
    const res = await ctx.api.get('/api/v1/bookings');
    expect(res.body).toEqual({
      data: [],
      pagination: { page: 1, pageSize: 20, total: 0, totalPages: 0 },
    });
  });

  it.each([
    ['status=flying', 'status'],
    ['priority=critical,high', 'priority'],
    ['page=0', 'page'],
    ['page=abc', 'page'],
    ['pageSize=101', 'pageSize'],
    ['active=yes', 'active'],
    ['sort=name', 'sort'],
    ['q=', 'q'],
    [`q=${'a'.repeat(101)}`, 'q'],
  ])('rejects ?%s with 400 INVALID_QUERY', async (query, field) => {
    const res = await ctx.api.get(`/api/v1/bookings?${query}`);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('INVALID_QUERY');
    expect(res.body.error.details.fields).toHaveProperty(field);
  });
});

describe('GET /bookings/:id', () => {
  // T-24
  it('returns 400 INVALID_ID for a malformed id', async () => {
    const res = await ctx.api.get('/api/v1/bookings/123');
    expect(res.status).toBe(400);
    expect(res.body.error).toMatchObject({
      code: 'INVALID_ID',
      details: { fields: { id: 'id must be a valid UUID' } },
    });
  });

  it('returns 404 BOOKING_NOT_FOUND for an unknown id', async () => {
    const res = await ctx.api.get(`/api/v1/bookings/${randomUUID()}`);
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('BOOKING_NOT_FOUND');
  });

  it('returns the booking with its history', async () => {
    const created = await create({ priority: 'urgent' });
    const res = await ctx.api.get(`/api/v1/bookings/${created.id}`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual(created);
  });
});
