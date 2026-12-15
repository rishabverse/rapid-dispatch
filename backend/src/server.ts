/**
 * API entry point: validate config, migrate + seed the database, then serve.
 */
import { createApp } from './app.js';
import { loadConfig } from './config/index.js';
import { runMigrations } from './db/migrate.js';
import { createPool } from './db/pool.js';
import { seed } from './db/seed.js';
import { createApiPublisher } from './events/index.js';

const config = loadConfig();
const pool = createPool(config.databaseUrl);

const applied = await runMigrations(pool);
const seeded = await seed(pool);
console.log(
  `[api] migrations applied: ${applied.length ? applied.join(', ') : 'none'}; ` +
    `seed: +${seeded.ambulancesInserted} ambulances, +${seeded.hospitalsInserted} hospitals`,
);

const queue = createApiPublisher(config.queue);
console.log(`[api] patient SMS events: ${queue.description}`);
const { events } = queue;

const app = createApp({ pool, webOrigins: config.webOrigins, eta: config.eta, events });
const server = app.listen(config.port, (error) => {
  if (error) {
    console.error('[api] failed to start', error);
    process.exit(1);
  }
  console.log(`[api] listening on http://localhost:${config.port}`);
});

/** Stop accepting requests, let in-flight ones finish, then close the pool. */
function shutdown(signal: string): void {
  console.log(`[api] ${signal} received, shutting down`);
  server.close(() => {
    Promise.allSettled([queue.close(), pool.end()]).finally(() => process.exit(0));
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}
process.once('SIGTERM', () => shutdown('SIGTERM'));
process.once('SIGINT', () => shutdown('SIGINT'));
