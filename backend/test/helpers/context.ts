import type { Pool } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach } from 'vitest';
import { createApp } from '../../src/app.js';
import { InMemoryQueue } from '../../src/events/memoryQueue.js';
import type { CreateBookingRequest, Hospital } from '../../src/types/api.js';
import { createTestPool, resetDatabase } from './testDb.js';

export const WEB_ORIGIN = 'http://localhost:5173';

export interface TestContext {
  pool: Pool;
  api: ReturnType<typeof request>;
  /** Seeded hospitals, sorted by name (refreshed before each test). */
  hospitals: Hospital[];
  /** The queue the app publishes to; replaced (emptied) before each test. */
  events: InMemoryQueue;
}

/**
 * Registers hooks for one integration test file: a pool on the test DB, an
 * in-process app, and a fresh, seeded database before every test.
 */
export function useTestContext(): TestContext {
  const ctx = {} as TestContext;

  beforeAll(() => {
    ctx.pool = createTestPool();
    // The app publishes through this indirection, so each test gets a fresh queue.
    const events = {
      publish: (e: Parameters<InMemoryQueue['publish']>[0]) => ctx.events.publish(e),
    };
    ctx.api = request(
      createApp({ pool: ctx.pool, webOrigins: [WEB_ORIGIN], logRequests: false, events }),
    );
  });

  beforeEach(async () => {
    ctx.events = new InMemoryQueue();
    await resetDatabase(ctx.pool);
    ctx.hospitals = (await ctx.api.get('/api/v1/hospitals')).body.data;
  });

  afterAll(async () => {
    await ctx.pool.end();
  });

  return ctx;
}

let phoneCounter = 0;

/**
 * A valid POST /bookings body; override any field. Each call gets its own
 * phone number, so unrelated test bookings never trip the duplicate check.
 */
export function bookingBody(
  hospitalId: string,
  overrides: Partial<Record<keyof CreateBookingRequest, unknown>> = {},
): Record<string, unknown> {
  return {
    patientName: 'Ravi Kumar',
    phone: `98765${String(phoneCounter++).padStart(5, '0')}`,
    pickup: { latitude: 17.4401, longitude: 78.3489 },
    hospitalId,
    priority: 'normal',
    ...overrides,
  };
}
