import pg from 'pg';

export type { Pool, PoolClient } from 'pg';

export function createPool(connectionString: string, max = 10): pg.Pool {
  // Fail fast (instead of hanging forever) if the database is unreachable.
  const pool = new pg.Pool({ connectionString, max, connectionTimeoutMillis: 5_000 });
  // An idle client losing its connection must not crash the process.
  pool.on('error', (err) => {
    console.error('[db] idle client error', err);
  });
  return pool;
}
