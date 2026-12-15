import { runMigrations } from '../../src/db/migrate.js';
import { TEST_DATABASE_URL, createTestPool } from '../helpers/testDb.js';

/** Runs once before the integration project: check the DB is reachable, migrate it. */
export default async function setup(): Promise<void> {
  const pool = createTestPool();
  try {
    await pool.query('SELECT 1');
  } catch (err) {
    await pool.end();
    throw new Error(
      `Integration tests need Postgres at ${new URL(TEST_DATABASE_URL).host}. ` +
        'Start it with `npm run infra:up` (or run only `npm run test:unit`).',
      { cause: err },
    );
  }
  try {
    await runMigrations(pool);
  } finally {
    await pool.end();
  }
}
