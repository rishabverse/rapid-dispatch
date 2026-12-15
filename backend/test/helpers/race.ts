import type { Pool } from 'pg';

/** Waits until `n` sessions on this database are blocked waiting for a lock. */
export async function waitForBlockedSessions(pool: Pool, n: number): Promise<void> {
  for (let i = 0; i < 250; i++) {
    const { rows } = await pool.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM pg_stat_activity
        WHERE datname = current_database() AND wait_event_type = 'Lock'`,
    );
    if ((rows[0]?.n ?? 0) >= n) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error(`Timed out waiting for ${n} blocked sessions`);
}

/**
 * Forces a race instead of hoping for one: takes `lockSql` (e.g. a LOCK TABLE)
 * in a separate transaction, starts the requests, waits until `expectBlocked`
 * of them are stuck inside the database, then releases them all at once.
 */
export async function raceWhileLocked<T>(
  pool: Pool,
  lockSql: string,
  expectBlocked: number,
  fire: () => Promise<T>,
): Promise<T> {
  const blocker = await pool.connect();
  try {
    await blocker.query('BEGIN');
    await blocker.query(lockSql);
    const pending = fire();
    await waitForBlockedSessions(pool, expectBlocked);
    await blocker.query('COMMIT');
    return await pending;
  } finally {
    await blocker.query('ROLLBACK').catch(() => {});
    blocker.release();
  }
}
