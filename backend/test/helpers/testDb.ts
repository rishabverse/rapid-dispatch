import '../../src/config/envFile.js';
import type { Pool } from 'pg';
import { createPool } from '../../src/db/pool.js';
import { seed } from '../../src/db/seed.js';

export const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ?? 'postgres://rd:rd@localhost:5432/rapiddispatch_test';

/** Refuse to run destructive test setup against anything but a *_test database. */
export function assertTestDatabase(url: string): void {
  const name = new URL(url).pathname.replace(/^\//, '');
  if (!name.endsWith('_test')) {
    throw new Error(`Refusing to run integration tests against "${name}": name must end in _test`);
  }
}

export function createTestPool(): Pool {
  assertTestDatabase(TEST_DATABASE_URL);
  // Room for the concurrency tests: many requests held at once plus a watcher.
  return createPool(TEST_DATABASE_URL, 40);
}

/** Empty every table and load the standard fleet + hospitals again. */
export async function resetDatabase(pool: Pool): Promise<void> {
  await pool.query(
    'TRUNCATE booking_status_history, bookings, ambulances, hospitals RESTART IDENTITY CASCADE',
  );
  await seed(pool);
}
