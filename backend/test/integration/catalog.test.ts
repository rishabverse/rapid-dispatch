import { describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import type { Ambulance } from '../../src/types/api.js';
import { bookingBody, useTestContext, WEB_ORIGIN } from '../helpers/context.js';
import { createTestPool } from '../helpers/testDb.js';

const ctx = useTestContext();

describe('GET /ambulances', () => {
  it('lists the seeded fleet sorted by vehicle number, all available', async () => {
    const res = await ctx.api.get('/api/v1/ambulances');
    expect(res.status).toBe(200);
    const fleet: Ambulance[] = res.body.data;
    expect(fleet).toHaveLength(12);
    expect(fleet.map((a) => a.vehicleNumber)).toEqual(
      [...fleet.map((a) => a.vehicleNumber)].sort(),
    );
    expect(fleet.every((a) => a.status === 'available' && a.currentBookingId === null)).toBe(true);
    expect(fleet[0]).toMatchObject({
      vehicleNumber: 'TS09EA1001',
      type: 'ALS',
      baseArea: 'Gachibowli',
      location: { latitude: 17.4401, longitude: 78.3489 },
      locationArea: 'Gachibowli',
    });
  });

  it('filters by type and status', async () => {
    expect((await ctx.api.get('/api/v1/ambulances?type=ALS')).body.data).toHaveLength(5);
    expect(
      (await ctx.api.get('/api/v1/ambulances?type=BLS&status=available')).body.data,
    ).toHaveLength(7);
    expect((await ctx.api.get('/api/v1/ambulances?status=busy')).body.data).toHaveLength(0);
  });

  it('shows the booking a busy ambulance is serving', async () => {
    const booking = (await ctx.api.post('/api/v1/bookings').send(bookingBody(ctx.hospitals[0]!.id)))
      .body;
    // Assignment itself arrives in M5; put the rows in that state directly.
    await ctx.pool.query(
      `WITH a AS (UPDATE ambulances SET status = 'busy'
                   WHERE vehicle_number = 'TS09EA1002' RETURNING id)
       UPDATE bookings SET status = 'en_route', ambulance_id = (SELECT id FROM a) WHERE id = $1`,
      [booking.id],
    );
    const busy: Ambulance[] = (await ctx.api.get('/api/v1/ambulances?status=busy')).body.data;
    expect(busy).toHaveLength(1);
    expect(busy[0]).toMatchObject({ vehicleNumber: 'TS09EA1002', currentBookingId: booking.id });
  });

  it('rejects an unknown filter value', async () => {
    const res = await ctx.api.get('/api/v1/ambulances?type=XYZ');
    expect(res.status).toBe(400);
    expect(res.body.error).toMatchObject({
      code: 'INVALID_QUERY',
      details: { fields: { type: 'type must be one of BLS, ALS' } },
    });
  });
});

describe('GET /hospitals', () => {
  it('lists the 6 seeded hospitals sorted by name', async () => {
    const res = await ctx.api.get('/api/v1/hospitals');
    expect(res.status).toBe(200);
    const names = res.body.data.map((h: { name: string }) => h.name);
    expect(names).toHaveLength(6);
    expect(names).toEqual([...names].sort());
    expect(res.body.data[0]).toEqual({
      id: expect.any(String),
      name: 'Cantonment Hospital',
      area: 'Secunderabad',
      location: { latitude: 17.45, longitude: 78.5 },
    });
  });
});

describe('cross-cutting HTTP behaviour', () => {
  it('GET /health reports the database as up', async () => {
    const res = await ctx.api.get('/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok', db: 'up' });
  });

  it('unknown routes return 404 ROUTE_NOT_FOUND in the error envelope', async () => {
    const res = await ctx.api.delete('/api/v1/bookings');
    expect(res.status).toBe(404);
    expect(res.body).toEqual({
      error: { code: 'ROUTE_NOT_FOUND', message: 'No route for DELETE /api/v1/bookings' },
    });
  });

  it('redirects the brief’s unversioned paths to /api/v1 with 308, keeping the query', async () => {
    expect((await ctx.api.get('/api/v1/hospitals')).status).toBe(200);
    const get = await ctx.api.get('/bookings?status=requested&page=2');
    expect(get.status).toBe(308);
    expect(get.headers.location).toBe('/api/v1/bookings?status=requested&page=2');
    const assign = await ctx.api.post('/bookings/3f2b1c4e-0000-4000-8000-000000000000/assign');
    expect(assign.status).toBe(308);
    expect(assign.headers.location).toBe(
      '/api/v1/bookings/3f2b1c4e-0000-4000-8000-000000000000/assign',
    );
    expect((await ctx.api.patch('/bookings/x/status').send({ status: 'en_route' })).status).toBe(
      308,
    );
    for (const path of ['/ambulances', '/hospitals', '/reports/daily-summary']) {
      expect((await ctx.api.get(path)).headers.location).toBe(`/api/v1${path}`);
    }
  });

  it('follows the redirect for a POST, body included', async () => {
    const hospitals = await ctx.api.get('/api/v1/hospitals');
    const body = {
      patientName: 'Redirect Check',
      phone: '9876500099',
      pickup: { latitude: 17.4, longitude: 78.45 },
      priority: 'normal',
      hospitalId: hospitals.body.data[0].id,
    };
    const first = await ctx.api.post('/bookings').send(body);
    expect(first.status).toBe(308);
    const followed = await ctx.api.post(first.headers.location as string).send(body);
    expect(followed.status).toBe(201);
    expect(followed.body.patientName).toBe('Redirect Check');
  });

  it('still answers 404 for paths that are not the brief’s', async () => {
    const res = await ctx.api.get('/patients');
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('ROUTE_NOT_FOUND');
  });

  it('serves the docs under /api/v1 and redirects the old paths', async () => {
    const spec = await ctx.api.get('/api/v1/openapi.json');
    expect(spec.status).toBe(200);
    expect(spec.body.servers[0].url).toBe('/api/v1');
    expect((await ctx.api.get('/api/v1/docs/')).status).toBe(200);
    for (const [from, to] of [
      ['/', '/api/v1/docs'],
      ['/docs', '/api/v1/docs'],
      ['/openapi.json', '/api/v1/openapi.json'],
    ]) {
      const res = await ctx.api.get(from!);
      expect(res.status).toBe(301);
      expect(res.headers.location).toBe(to);
    }
  });

  it('rejects bodies over 10 kb with 413', async () => {
    const res = await ctx.api
      .post('/api/v1/bookings')
      .send(bookingBody(ctx.hospitals[0]!.id, { notes: 'x'.repeat(11_000) }));
    expect(res.status).toBe(413);
    expect(res.body.error.code).toBe('PAYLOAD_TOO_LARGE');
  });

  it('allows the dispatcher UI origin via CORS', async () => {
    const res = await ctx.api.get('/health').set('Origin', WEB_ORIGIN);
    expect(res.headers['access-control-allow-origin']).toBe(WEB_ORIGIN);
  });

  it('hides internal errors behind a generic 500 and reports 503 health', async () => {
    const deadPool = createTestPool();
    await deadPool.end();
    const api = request(createApp({ pool: deadPool, webOrigins: [], logRequests: false }));
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});

    const res = await api.get('/api/v1/hospitals');
    expect(res.status).toBe(500);
    expect(res.body).toEqual({
      error: { code: 'INTERNAL_ERROR', message: 'Something went wrong.' },
    });
    expect(logged).toHaveBeenCalledOnce();

    expect((await api.get('/health')).status).toBe(503);
    logged.mockRestore();
  });
});
