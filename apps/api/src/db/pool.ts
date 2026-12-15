import pg from 'pg';

export type { Pool, PoolClient } from 'pg';

export function createPool(connectionString: string): pg.Pool {
  const pool = new pg.Pool({ connectionString, max: 10 });
  // An idle client losing its connection must not crash the process.
  pool.on('error', (err) => {
    console.error('[db] idle client error', err);
  });
  return pool;
}
